<?php
declare(strict_types=1);

function archiveReadState(PDO $pdo, bool $lock = false): array
{
    $query = 'SELECT initialized, legacy_import_allowed, undo_record FROM archive_state WHERE id = 1';
    if ($lock) {
        $query .= ' FOR UPDATE';
    }

    $state = $pdo->query($query)->fetch();
    if (!is_array($state)) {
        throw new RuntimeException('The archive_state table is not initialized. Import database.sql first.');
    }
    return $state;
}

function archiveWriteState(PDO $pdo, bool $initialized, bool $legacyImportAllowed, ?string $undoRecord): void
{
    $statement = $pdo->prepare(
        'UPDATE archive_state
         SET initialized = ?, legacy_import_allowed = ?, undo_record = ?
         WHERE id = 1'
    );
    $statement->execute([
        $initialized ? 1 : 0,
        $legacyImportAllowed ? 1 : 0,
        $undoRecord,
    ]);
}

function archiveInsertRecord(PDO $pdo, array $record): void
{
    $statement = $pdo->prepare(
        'INSERT INTO archive_items (id, name, subtitle, province, category, description, detail_url, model_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $statement->execute([
        $record['id'],
        $record['name'],
        $record['subtitle'],
        $record['province'],
        $record['category'],
        $record['description'],
        $record['detailUrl'],
        $record['modelPath'],
    ]);

    archiveInsertChildren($pdo, $record);
}

function archiveInsertChildren(PDO $pdo, array $record): void
{
    $sectionStatement = $pdo->prepare(
        'INSERT INTO viewer_sections (item_id, section_order, title, content) VALUES (?, ?, ?, ?)'
    );
    foreach ($record['viewerSections'] as $index => $section) {
        $sectionStatement->execute([$record['id'], $index, $section['title'], $section['content']]);
    }

    $hotspotStatement = $pdo->prepare(
        'INSERT INTO item_hotspots
         (item_id, hotspot_order, title, description, position_x, position_y, position_z, normal_x, normal_y, normal_z)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($record['hotspots'] as $index => $hotspot) {
        $hotspotStatement->execute([
            $record['id'],
            $index,
            $hotspot['title'],
            $hotspot['description'],
            ...$hotspot['position'],
            ...$hotspot['normal'],
        ]);
    }
}

function archiveUpdateRecord(PDO $pdo, array $record): void
{
    $statement = $pdo->prepare(
        'UPDATE archive_items
         SET name = ?, subtitle = ?, province = ?, category = ?, description = ?, detail_url = ?, model_path = ?
         WHERE id = ?'
    );
    $statement->execute([
        $record['name'],
        $record['subtitle'],
        $record['province'],
        $record['category'],
        $record['description'],
        $record['detailUrl'],
        $record['modelPath'],
        $record['id'],
    ]);

    $pdo->prepare('DELETE FROM viewer_sections WHERE item_id = ?')->execute([$record['id']]);
    $pdo->prepare('DELETE FROM item_hotspots WHERE item_id = ?')->execute([$record['id']]);
    archiveInsertChildren($pdo, $record);
}

function archiveLoadRecords(PDO $pdo): array
{
    $records = $pdo->query(
        'SELECT id, name, subtitle, province, category, description, detail_url, model_path
         FROM archive_items ORDER BY province, name'
    )->fetchAll();
    if ($records === []) {
        return [];
    }

    $recordIndexes = [];
    foreach ($records as $index => &$record) {
        $record['detailUrl'] = $record['detail_url'];
        $record['modelPath'] = $record['model_path'];
        unset($record['detail_url'], $record['model_path']);
        $record['viewerSections'] = [];
        $record['hotspots'] = [];
        $recordIndexes[$record['id']] = $index;
    }
    unset($record);

    $sections = $pdo->query(
        'SELECT item_id, title, content FROM viewer_sections ORDER BY item_id, section_order'
    )->fetchAll();
    foreach ($sections as $section) {
        $index = $recordIndexes[$section['item_id']];
        $records[$index]['viewerSections'][] = [
            'title' => $section['title'],
            'content' => $section['content'],
        ];
    }

    $hotspots = $pdo->query(
        'SELECT item_id, title, description, position_x, position_y, position_z, normal_x, normal_y, normal_z
         FROM item_hotspots ORDER BY item_id, hotspot_order'
    )->fetchAll();
    foreach ($hotspots as $hotspot) {
        $index = $recordIndexes[$hotspot['item_id']];
        $records[$index]['hotspots'][] = [
            'title' => $hotspot['title'],
            'description' => $hotspot['description'],
            'position' => [
                (float) $hotspot['position_x'],
                (float) $hotspot['position_y'],
                (float) $hotspot['position_z'],
            ],
            'normal' => [
                (float) $hotspot['normal_x'],
                (float) $hotspot['normal_y'],
                (float) $hotspot['normal_z'],
            ],
        ];
    }

    return array_values($records);
}

function archiveInitialize(
    PDO $pdo,
    array $seedRecords,
    array $seedById,
    array $modelPaths,
    callable $normalizeRecord,
): void {
    $pdo->beginTransaction();
    try {
        $state = archiveReadState($pdo, true);
        if ((int) $state['initialized'] === 1) {
            $pdo->commit();
            return;
        }

        $legacyFile = __DIR__ . '/storage/archive-records.json';
        if (is_file($legacyFile)) {
            $contents = file_get_contents($legacyFile);
            if ($contents === false) {
                throw new RuntimeException('Unable to read the existing archive data for database migration.');
            }
            $legacyData = json_decode($contents, true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($legacyData)
                || !isset($legacyData['records'])
                || !is_array($legacyData['records'])
                || !array_is_list($legacyData['records'])) {
                throw new RuntimeException('The existing archive data has an invalid format and was not imported.');
            }
            $records = $legacyData['records'];
            $legacyImportAllowed = $legacyData['legacyImportAllowed'] ?? true;
            $undoRecord = $legacyData['undoRecord'] ?? null;
        } else {
            $records = $seedRecords;
            $legacyImportAllowed = true;
            $undoRecord = null;
        }

        if (!is_bool($legacyImportAllowed) || ($undoRecord !== null && !is_array($undoRecord))) {
            throw new RuntimeException('The existing archive state has an invalid format and was not imported.');
        }

        $normalizedRecords = [];
        $seenIds = [];
        foreach ($records as $record) {
            if (!is_array($record)) {
                throw new RuntimeException('An existing archive record is invalid and was not imported.');
            }
            $normalized = $normalizeRecord($record, $seedById, $modelPaths);
            if (isset($seenIds[$normalized['id']])) {
                throw new RuntimeException('Duplicate archive record IDs were found during database migration.');
            }
            $seenIds[$normalized['id']] = true;
            $normalizedRecords[] = $normalized;
        }

        foreach ($normalizedRecords as $record) {
            archiveInsertRecord($pdo, $record);
        }
        if (is_array($undoRecord)) {
            $undoRecord = $normalizeRecord($undoRecord, $seedById, $modelPaths);
        }
        archiveWriteState(
            $pdo,
            true,
            $legacyImportAllowed,
            $undoRecord === null ? null : json_encode(
                $undoRecord,
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR,
            ),
        );
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
}
