<?php
declare(strict_types=1);

require_once __DIR__ . '/admin/auth.php';

final class ApiException extends RuntimeException
{
    public function __construct(string $message, public readonly int $status)
    {
        parent::__construct($message);
    }
}

function respond(int $status, array $payload): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    exit;
}

function readRequestBody(): array
{
    $rawBody = file_get_contents('php://input');
    if ($rawBody === false || $rawBody === '') {
        throw new ApiException('A JSON request body is required.', 400);
    }

    try {
        $body = json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        throw new ApiException('The request body must be valid JSON.', 400);
    }

    if (!is_array($body)) {
        throw new ApiException('The request body must be a JSON object.', 400);
    }
    return $body;
}

function characterLength(string $value): int
{
    $length = preg_match_all('/./us', $value);
    if ($length === false) {
        throw new ApiException('Text fields must be valid UTF-8.', 400);
    }
    return $length;
}

function normalizeHotspotVector(mixed $value, string $field): array
{
    if (!is_array($value) || !array_is_list($value) || count($value) !== 3) {
        throw new ApiException("Each hotspot needs a valid three-dimensional {$field}.", 400);
    }

    $vector = [];
    foreach ($value as $coordinate) {
        if ((!is_int($coordinate) && !is_float($coordinate))
            || !is_finite((float) $coordinate)
            || abs((float) $coordinate) > 10000) {
            throw new ApiException("Hotspot {$field} values must be finite numbers within the supported range.", 400);
        }
        $vector[] = (float) $coordinate;
    }

    return $vector;
}

function normalizeRecord(array $record, array $seedById, array $models): array
{
    $id = $record['id'] ?? null;
    $name = $record['name'] ?? null;
    $subtitle = $record['subtitle'] ?? null;
    $province = $record['province'] ?? null;
    $category = $record['category'] ?? null;
    $description = $record['description'] ?? null;
    $modelPath = $record['modelPath'] ?? '';
    $viewerSections = $record['viewerSections'] ?? [];
    $hotspots = $record['hotspots'] ?? [];

    if (!is_string($id) || !preg_match('/^[a-z0-9][a-z0-9-]{0,119}$/', $id)) {
        throw new ApiException('A valid item ID is required.', 400);
    }
    if (!is_string($name) || trim($name) === '' || characterLength(trim($name)) > 150
        || !is_string($subtitle) || trim($subtitle) === '' || characterLength(trim($subtitle)) > 180
        || !is_string($description) || trim($description) === '' || characterLength(trim($description)) > 4000) {
        throw new ApiException('Name, short description, and archive description are required and must be within their length limits.', 400);
    }
    if (!in_array($province, ['Abra', 'Apayao', 'Benguet', 'Ifugao', 'Kalinga', 'Mountain Province'], true)) {
        throw new ApiException('Choose a valid province.', 400);
    }
    if (!in_array($category, ['Artifact', 'Value'], true)) {
        throw new ApiException('Choose Artifact or Value as the category.', 400);
    }
    if (!is_array($viewerSections) || !array_is_list($viewerSections) || count($viewerSections) > 20) {
        throw new ApiException('An item can have up to 20 viewer content sections.', 400);
    }
    if (!is_string($modelPath) || ($modelPath !== '' && !in_array($modelPath, $models, true))) {
        throw new ApiException('The assigned model is not a valid project or uploaded asset.', 400);
    }
    if (!is_array($hotspots) || !array_is_list($hotspots) || count($hotspots) > 20) {
        throw new ApiException('An item can have up to 20 hotspots.', 400);
    }
    if ($hotspots !== [] && $modelPath === '') {
        throw new ApiException('Choose a 3D model before adding hotspots.', 400);
    }

    $normalizedHotspots = [];
    foreach ($hotspots as $hotspot) {
        if (!is_array($hotspot)
            || !is_string($hotspot['title'] ?? null)
            || trim($hotspot['title']) === ''
            || characterLength(trim($hotspot['title'])) > 120
            || !is_string($hotspot['description'] ?? null)
            || trim($hotspot['description']) === ''
            || characterLength(trim($hotspot['description'])) > 2000) {
            throw new ApiException('Each hotspot needs a title and description within their length limits.', 400);
        }

        $position = normalizeHotspotVector($hotspot['position'] ?? null, 'position');
        $normal = normalizeHotspotVector($hotspot['normal'] ?? null, 'surface normal');
        if (array_sum(array_map(static fn (float $coordinate): float => $coordinate ** 2, $normal)) < 0.000001) {
            throw new ApiException('Each hotspot needs a non-zero surface normal.', 400);
        }

        $normalizedHotspots[] = [
            'title' => trim($hotspot['title']),
            'description' => trim($hotspot['description']),
            'position' => $position,
            'normal' => $normal,
        ];
    }

    $normalizedViewerSections = [];
    foreach ($viewerSections as $section) {
        if (!is_array($section)
            || !is_string($section['title'] ?? null)
            || trim($section['title']) === ''
            || characterLength(trim($section['title'])) > 120
            || !is_string($section['content'] ?? null)
            || trim($section['content']) === ''
            || characterLength(trim($section['content'])) > 4000) {
            throw new ApiException('Each viewer content section needs a heading and content within their length limits.', 400);
        }

        $normalizedViewerSections[] = [
            'title' => trim($section['title']),
            'content' => trim($section['content']),
        ];
    }

    return [
        'id' => $id,
        'name' => trim($name),
        'subtitle' => trim($subtitle),
        'province' => $province,
        'category' => $category,
        'description' => trim($description),
        'viewerSections' => $normalizedViewerSections,
        'detailUrl' => $seedById[$id]['detailUrl'] ?? 'item-viewer.html?id=' . rawurlencode($id),
        'modelPath' => $modelPath,
        'hotspots' => $normalizedHotspots,
    ];
}

try {
    require_once __DIR__ . '/archive-database.php';
    $pdo = require __DIR__ . '/db.php';
    $seedContents = file_get_contents(__DIR__ . '/content-seed.json');
    if ($seedContents === false) {
        throw new RuntimeException('Unable to read the archive seed data.');
    }
    $seedRecords = json_decode($seedContents, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($seedRecords) || !array_is_list($seedRecords)) {
        throw new RuntimeException('The archive seed data has an invalid format.');
    }
    $seedById = [];
    foreach ($seedRecords as $seedRecord) {
        $seedById[$seedRecord['id']] = $seedRecord;
    }
    $modelDirectory = __DIR__ . '/uploads/models';
    $uploadedModelPaths = [];
    foreach (glob($modelDirectory . '/*.glb') ?: [] as $modelFile) {
        if (is_file($modelFile)) {
            $uploadedModelPaths[] = 'uploads/models/' . basename($modelFile);
        }
    }
    $modelPaths = array_values(array_unique([
        ...array_column($seedRecords, 'modelPath'),
        ...$uploadedModelPaths,
    ]));
    archiveInitialize($pdo, $seedRecords, $seedById, $modelPaths, 'normalizeRecord');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $state = archiveReadState($pdo);
        $response = [
            'records' => archiveLoadRecords($pdo),
            'legacyImportAllowed' => (bool) $state['legacy_import_allowed'],
            'undoRecord' => $state['undo_record'] === null
                ? null
                : json_decode($state['undo_record'], true, 512, JSON_THROW_ON_ERROR),
            'models' => $modelPaths,
        ];
        respond(200, $response);
    }

    requireSameOriginApi();
    requireAdminApi();

    $body = readRequestBody();

    if ($method === 'POST' && ($body['action'] ?? '') === 'undo') {
        $pdo->beginTransaction();
        $state = archiveReadState($pdo, true);
        $undoRecord = $state['undo_record'] === null
            ? null
            : json_decode($state['undo_record'], true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($undoRecord)) {
            throw new ApiException('There is no recent deletion to undo.', 409);
        }
        $exists = $pdo->prepare('SELECT 1 FROM archive_items WHERE id = ?');
        $exists->execute([$undoRecord['id']]);
        if ($exists->fetchColumn() !== false) {
            throw new ApiException('That item already exists in the archive and cannot be restored.', 409);
        }
        archiveInsertRecord($pdo, $undoRecord);
        archiveWriteState($pdo, true, false, null);
        $pdo->commit();
        $response = ['record' => $undoRecord];
    } elseif ($method === 'POST' && in_array($body['action'] ?? '', ['migrate', 'migration-complete'], true)) {
        $state = archiveReadState($pdo);
        if (!(bool) $state['legacy_import_allowed']) {
            throw new ApiException('Legacy browser data has already been migrated.', 409);
        }
        if (($body['action'] ?? '') === 'migrate') {
            $legacyRecords = $body['records'] ?? null;
            if (!is_array($legacyRecords) || count($legacyRecords) > 500) {
                throw new ApiException('Legacy archive data must be a list of at most 500 records.', 400);
            }
            $normalizedRecords = array_map(
                static fn ($record): array => is_array($record)
                    ? normalizeRecord($record, $seedById, $modelPaths)
                    : throw new ApiException('A legacy archive record is invalid.', 400),
                $legacyRecords,
            );
            $legacyIds = array_column($normalizedRecords, 'id');
            if (count(array_unique($legacyIds)) !== count($legacyIds)) {
                throw new ApiException('Legacy archive data contains duplicate item IDs.', 400);
            }
            $removedSeedRecords = array_values(array_filter(
                $seedRecords,
                static fn (array $record): bool => !in_array($record['id'], $legacyIds, true),
            ));
            $undoRecord = count($removedSeedRecords) === 1 ? $removedSeedRecords[0] : null;
        } else {
            $normalizedRecords = null;
            $undoRecord = $state['undo_record'] === null
                ? null
                : json_decode($state['undo_record'], true, 512, JSON_THROW_ON_ERROR);
        }

        $pdo->beginTransaction();
        $state = archiveReadState($pdo, true);
        if (!(bool) $state['legacy_import_allowed']) {
            throw new ApiException('Legacy browser data has already been migrated.', 409);
        }
        if ($normalizedRecords !== null) {
            $pdo->exec('DELETE FROM archive_items');
            foreach ($normalizedRecords as $record) {
                archiveInsertRecord($pdo, $record);
            }
        }
        archiveWriteState(
            $pdo,
            true,
            false,
            $undoRecord === null ? null : json_encode(
                $undoRecord,
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR,
            ),
        );
        $pdo->commit();
        $response = [
            'records' => archiveLoadRecords($pdo),
            'undoRecord' => $undoRecord,
            'models' => $modelPaths,
        ];
    } elseif ($method === 'POST' || $method === 'PUT') {
        $record = normalizeRecord($body, $seedById, $modelPaths);
        $pdo->beginTransaction();
        $state = archiveReadState($pdo, true);
        $exists = $pdo->prepare('SELECT 1 FROM archive_items WHERE id = ? FOR UPDATE');
        $exists->execute([$record['id']]);
        $recordExists = $exists->fetchColumn() !== false;
        if ($method === 'POST') {
            if ($recordExists) {
                throw new ApiException('An archive item with this ID already exists.', 409);
            }
            archiveInsertRecord($pdo, $record);
        } else {
            if (!$recordExists) {
                throw new ApiException('Archive item not found.', 404);
            }
            archiveUpdateRecord($pdo, $record);
        }
        archiveWriteState($pdo, true, false, $state['undo_record']);
        $pdo->commit();
        $response = ['record' => $record];
    } elseif ($method === 'DELETE') {
        $id = $body['id'] ?? null;
        if (!is_string($id)) {
            throw new ApiException('A valid item ID is required.', 400);
        }
        $pdo->beginTransaction();
        archiveReadState($pdo, true);
        $records = archiveLoadRecords($pdo);
        $deletedRecord = null;
        foreach ($records as $record) {
            if ($record['id'] === $id) {
                $deletedRecord = $record;
                break;
            }
        }
        if ($deletedRecord === null) {
            throw new ApiException('Archive item not found.', 404);
        }
        $pdo->prepare('DELETE FROM archive_items WHERE id = ?')->execute([$id]);
        archiveWriteState(
            $pdo,
            true,
            false,
            json_encode($deletedRecord, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        );
        $pdo->commit();
        $response = ['record' => $deletedRecord];
    } else {
        throw new ApiException('Unsupported API request method.', 405);
    }

    respond(200, $response);
} catch (ApiException $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    respond($error->status, ['error' => $error->getMessage()]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('PASCCAH archive API error: ' . $error->getMessage());
    respond(500, ['error' => 'The archive could not be loaded or saved. Check the database setup and PHP server log.']);
}
