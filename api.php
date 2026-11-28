<?php
declare(strict_types=1);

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

function writeDatabase($handle, array $database): void
{
    $encoded = json_encode($database, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    rewind($handle);
    if (!ftruncate($handle, 0) || fwrite($handle, $encoded) === false || !fflush($handle)) {
        throw new RuntimeException('Unable to persist archive records.');
    }
}

function readDatabase($handle): array
{
    rewind($handle);
    $contents = stream_get_contents($handle);
    if ($contents === false) {
        throw new RuntimeException('Unable to read archive records.');
    }

    if ($contents === '') {
        $seed = json_decode(
            file_get_contents(__DIR__ . '/content-seed.json'),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );
        $database = ['records' => $seed, 'legacyImportAllowed' => true, 'undoRecord' => null];
        writeDatabase($handle, $database);
        return $database;
    }

    $database = json_decode($contents, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($database)
        || !isset($database['records'])
        || !is_array($database['records'])
        || !isset($database['legacyImportAllowed'])
        || !is_bool($database['legacyImportAllowed'])
        || (!array_key_exists('undoRecord', $database) && $database['legacyImportAllowed'])
        || (isset($database['undoRecord']) && !is_array($database['undoRecord']))) {
        throw new RuntimeException('The saved archive data has an invalid format.');
    }
    return $database;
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
    $viewerDescription = $record['viewerDescription'] ?? '';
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
    if (!is_string($viewerDescription) || characterLength($viewerDescription) > 4000) {
        throw new ApiException('Viewer content must be 4,000 characters or fewer.', 400);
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
        'viewerDescription' => trim($viewerDescription),
        'viewerSections' => $normalizedViewerSections,
        'detailUrl' => $seedById[$id]['detailUrl'] ?? 'item-viewer.html?id=' . rawurlencode($id),
        'modelPath' => $modelPath,
        'hotspots' => $normalizedHotspots,
    ];
}

$seedRecords = json_decode(
    file_get_contents(__DIR__ . '/content-seed.json'),
    true,
    512,
    JSON_THROW_ON_ERROR,
);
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
$storageDirectory = __DIR__ . '/storage';
if (!is_dir($storageDirectory) && !mkdir($storageDirectory, 0775, true) && !is_dir($storageDirectory)) {
    respond(500, ['error' => 'Unable to create the archive storage directory.']);
}

$handle = fopen($storageDirectory . '/archive-records.json', 'c+');
if ($handle === false) {
    respond(500, ['error' => 'Unable to open the archive storage file.']);
}
if (!flock($handle, LOCK_EX)) {
    fclose($handle);
    respond(500, ['error' => 'Unable to lock the archive storage file.']);
}

try {
    $database = readDatabase($handle);
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $response = [
            'records' => $database['records'],
            'legacyImportAllowed' => $database['legacyImportAllowed'],
            'undoRecord' => $database['undoRecord'] ?? null,
            'models' => $modelPaths,
        ];
        flock($handle, LOCK_UN);
        fclose($handle);
        respond(200, $response);
    }

    $body = readRequestBody();

    if ($method === 'POST' && ($body['action'] ?? '') === 'undo') {
        $undoRecord = $database['undoRecord'] ?? null;
        if (!is_array($undoRecord)) {
            throw new ApiException('There is no recent deletion to undo.', 409);
        }
        if (in_array($undoRecord['id'], array_column($database['records'], 'id'), true)) {
            throw new ApiException('That item already exists in the archive and cannot be restored.', 409);
        }
        $database['records'][] = $undoRecord;
        $database['undoRecord'] = null;
        $database['legacyImportAllowed'] = false;
        writeDatabase($handle, $database);
        $response = ['record' => $undoRecord];
    } elseif ($method === 'POST' && in_array($body['action'] ?? '', ['migrate', 'migration-complete'], true)) {
        if (!$database['legacyImportAllowed']) {
            throw new ApiException('Legacy browser data has already been migrated.', 409);
        }
        if (($body['action'] ?? '') === 'migrate') {
            $legacyRecords = $body['records'] ?? null;
            if (!is_array($legacyRecords) || count($legacyRecords) > 500) {
                throw new ApiException('Legacy archive data must be a list of at most 500 records.', 400);
            }
            $database['records'] = array_map(
                static fn ($record): array => is_array($record)
                    ? normalizeRecord($record, $seedById, $modelPaths)
                    : throw new ApiException('A legacy archive record is invalid.', 400),
                $legacyRecords,
            );
            $legacyIds = array_column($database['records'], 'id');
            $removedSeedRecords = array_values(array_filter(
                $seedRecords,
                static fn (array $record): bool => !in_array($record['id'], $legacyIds, true),
            ));
            $database['undoRecord'] = count($removedSeedRecords) === 1 ? $removedSeedRecords[0] : null;
        }
        $database['legacyImportAllowed'] = false;
        writeDatabase($handle, $database);
        $response = [
            'records' => $database['records'],
            'undoRecord' => $database['undoRecord'],
            'models' => $modelPaths,
        ];
    } elseif ($method === 'POST' || $method === 'PUT') {
        $record = normalizeRecord($body, $seedById, $modelPaths);
        $index = array_search($record['id'], array_column($database['records'], 'id'), true);

        if ($method === 'POST') {
            if ($index !== false) {
                throw new ApiException('An archive item with this ID already exists.', 409);
            }
            $database['records'][] = $record;
        } else {
            if ($index === false) {
                throw new ApiException('Archive item not found.', 404);
            }
            $database['records'][$index] = $record;
        }
        $database['legacyImportAllowed'] = false;
        writeDatabase($handle, $database);
        $response = ['record' => $record];
    } elseif ($method === 'DELETE') {
        $id = $body['id'] ?? null;
        if (!is_string($id)) {
            throw new ApiException('A valid item ID is required.', 400);
        }
        $index = array_search($id, array_column($database['records'], 'id'), true);
        if ($index === false) {
            throw new ApiException('Archive item not found.', 404);
        }
        $deletedRecord = $database['records'][$index];
        array_splice($database['records'], $index, 1);
        $database['undoRecord'] = $deletedRecord;
        $database['legacyImportAllowed'] = false;
        writeDatabase($handle, $database);
        $response = ['record' => $deletedRecord];
    } else {
        throw new ApiException('Unsupported API request method.', 405);
    }

    flock($handle, LOCK_UN);
    fclose($handle);
    respond(200, $response);
} catch (ApiException $error) {
    flock($handle, LOCK_UN);
    fclose($handle);
    respond($error->status, ['error' => $error->getMessage()]);
} catch (Throwable $error) {
    flock($handle, LOCK_UN);
    fclose($handle);
    error_log('PASCCAH archive API error: ' . $error->getMessage());
    respond(500, ['error' => 'The archive could not be loaded or saved. Check the PHP server log.']);
}
