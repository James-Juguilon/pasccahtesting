import { readFile } from 'node:fs/promises';
import { withTransaction } from './db.js';
import { isBlobModelUrl, normalizeRecord } from './normalize.js';

const LEGACY_UPLOAD_PATH = /^uploads\/models\/[A-Za-z0-9_-]+\.glb$/;

export async function readState(connection, lock = false) {
  const [rows] = await connection.query(
    `SELECT initialized, legacy_import_allowed, undo_record FROM archive_state WHERE id = 1${lock ? ' FOR UPDATE' : ''}`,
  );
  if (rows.length === 0) {
    throw new Error('The archive_state table is not initialized. Import schema.sql (or database.sql) first.');
  }
  return rows[0];
}

export async function writeState(connection, { initialized, legacyImportAllowed, undoRecord }) {
  await connection.execute(
    'UPDATE archive_state SET initialized = ?, legacy_import_allowed = ?, undo_record = ? WHERE id = 1',
    [initialized ? 1 : 0, legacyImportAllowed ? 1 : 0, undoRecord ?? null],
  );
}

export function parseUndoRecord(state) {
  return state.undo_record === null || state.undo_record === undefined ? null : JSON.parse(state.undo_record);
}

async function insertChildren(connection, record) {
  for (const [index, section] of record.viewerSections.entries()) {
    await connection.execute(
      'INSERT INTO viewer_sections (item_id, section_order, title, content) VALUES (?, ?, ?, ?)',
      [record.id, index, section.title, section.content],
    );
  }
  for (const [index, hotspot] of record.hotspots.entries()) {
    await connection.execute(
      `INSERT INTO item_hotspots
       (item_id, hotspot_order, title, description, hotspot_type, media_url,
        position_x, position_y, position_z, normal_x, normal_y, normal_z)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [record.id, index, hotspot.title, hotspot.description, hotspot.type || 'number', hotspot.mediaUrl || '',
        ...hotspot.position, ...hotspot.normal],
    );
  }
}

export async function insertRecord(connection, record) {
  await connection.execute(
    `INSERT INTO archive_items
     (id, name, subtitle, province, category, description, viewer_description, detail_url, model_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [record.id, record.name, record.subtitle, record.province, record.category,
      record.description, record.viewerDescription, record.detailUrl, record.modelPath],
  );
  await insertChildren(connection, record);
}

export async function updateRecord(connection, record) {
  await connection.execute(
    `UPDATE archive_items
     SET name = ?, subtitle = ?, province = ?, category = ?, description = ?, viewer_description = ?,
       detail_url = ?, model_path = ?
     WHERE id = ?`,
    [record.name, record.subtitle, record.province, record.category, record.description,
      record.viewerDescription, record.detailUrl, record.modelPath, record.id],
  );
  await connection.execute('DELETE FROM viewer_sections WHERE item_id = ?', [record.id]);
  await connection.execute('DELETE FROM item_hotspots WHERE item_id = ?', [record.id]);
  await insertChildren(connection, record);
}

/** Deletes children explicitly so it also works on databases that do not enforce ON DELETE CASCADE. */
export async function deleteRecord(connection, id) {
  await connection.execute('DELETE FROM viewer_sections WHERE item_id = ?', [id]);
  await connection.execute('DELETE FROM item_hotspots WHERE item_id = ?', [id]);
  await connection.execute('DELETE FROM archive_items WHERE id = ?', [id]);
}

export async function deleteAllRecords(connection) {
  await connection.query('DELETE FROM viewer_sections');
  await connection.query('DELETE FROM item_hotspots');
  await connection.query('DELETE FROM archive_items');
}

/** Loads every record (or just one) with its viewer sections and hotspots in display order. */
export async function loadRecords(connection, onlyId = null) {
  const where = onlyId === null ? '' : ' WHERE id = ?';
  const params = onlyId === null ? [] : [onlyId];
  const [items] = await connection.execute(
    `SELECT id, name, subtitle, province, category, description, viewer_description, detail_url, model_path
     FROM archive_items${where} ORDER BY province, name`,
    params,
  );

  const records = items.map((item) => ({
    id: item.id,
    name: item.name,
    subtitle: item.subtitle,
    province: item.province,
    category: item.category,
    description: item.description,
    viewerDescription: item.viewer_description || '',
    viewerSections: [],
    detailUrl: item.detail_url,
    modelPath: item.model_path,
    hotspots: [],
  }));
  if (records.length === 0) return [];
  const byId = new Map(records.map((record) => [record.id, record]));

  const childWhere = onlyId === null ? '' : ' WHERE item_id = ?';
  const [sections] = await connection.execute(
    `SELECT item_id, title, content FROM viewer_sections${childWhere} ORDER BY item_id, section_order`,
    params,
  );
  for (const section of sections) {
    byId.get(section.item_id)?.viewerSections.push({ title: section.title, content: section.content });
  }

  const [hotspots] = await connection.execute(
    `SELECT item_id, title, description, hotspot_type, media_url,
      position_x, position_y, position_z, normal_x, normal_y, normal_z
     FROM item_hotspots${childWhere} ORDER BY item_id, hotspot_order`,
    params,
  );
  for (const hotspot of hotspots) {
    byId.get(hotspot.item_id)?.hotspots.push({
      title: hotspot.title,
      description: hotspot.description,
      type: hotspot.hotspot_type || 'number',
      mediaUrl: hotspot.media_url || '',
      position: [Number(hotspot.position_x), Number(hotspot.position_y), Number(hotspot.position_z)],
      normal: [Number(hotspot.normal_x), Number(hotspot.normal_y), Number(hotspot.normal_z)],
    });
  }
  return records;
}

/** Model paths already in use (e.g. uploaded blobs or not-yet-migrated legacy paths). */
export async function loadUsedModelPaths(connection) {
  const [rows] = await connection.query(
    "SELECT DISTINCT model_path FROM archive_items WHERE model_path <> '' ORDER BY model_path",
  );
  return rows.map((row) => row.model_path);
}

/**
 * Decides which model paths may be assigned to a record: bundled seed models,
 * models already used by the archive, and models uploaded to Vercel Blob.
 */
export function makeModelValidator(seed, usedModelPaths) {
  const known = new Set([...seed.modelPaths, ...usedModelPaths]);
  return (path) => known.has(path) || isBlobModelUrl(path);
}

export function listModelPaths(seed, usedModelPaths) {
  return [...new Set([...seed.modelPaths, ...usedModelPaths])];
}

let initialized = false;
let archiveSchemaReady = false;

/** Test hook: forget that this database was already initialized. */
export function resetInitializedCache() {
  initialized = false;
  archiveSchemaReady = false;
}

async function ensureArchiveSchemaColumns(pool) {
  if (archiveSchemaReady) return;
  const [archiveColumns] = await pool.query('SHOW COLUMNS FROM archive_items');
  const archiveFields = new Set(archiveColumns.map((column) => column.Field));
  if (!archiveFields.has('viewer_description')) {
    try {
      await pool.query("ALTER TABLE archive_items ADD COLUMN viewer_description VARCHAR(4000) NOT NULL DEFAULT ''");
    } catch (error) {
      if (error.code !== 'ER_DUP_FIELDNAME') throw error;
    }
  }
  const [hotspotColumns] = await pool.query('SHOW COLUMNS FROM item_hotspots');
  const hotspotFields = new Set(hotspotColumns.map((column) => column.Field));
  if (!hotspotFields.has('hotspot_type')) {
    try {
      await pool.query("ALTER TABLE item_hotspots ADD COLUMN hotspot_type VARCHAR(16) NOT NULL DEFAULT 'number'");
    } catch (error) {
      if (error.code !== 'ER_DUP_FIELDNAME') throw error;
    }
  }
  if (!hotspotFields.has('media_url')) {
    try {
      await pool.query("ALTER TABLE item_hotspots ADD COLUMN media_url VARCHAR(1000) NOT NULL DEFAULT ''");
    } catch (error) {
      if (error.code !== 'ER_DUP_FIELDNAME') throw error;
    }
  }
  archiveSchemaReady = true;
}

/**
 * First-run setup, once per database: imports storage/archive-records.json when it exists
 * (local development), otherwise the bundled content-seed.json.
 */
export async function initializeArchive(pool, seed) {
  await ensureArchiveSchemaColumns(pool);
  if (initialized) return;

  const [rows] = await pool.query('SELECT initialized FROM archive_state WHERE id = 1');
  if (rows.length === 0) {
    throw new Error('The archive_state table is not initialized. Import schema.sql (or database.sql) first.');
  }
  if (Number(rows[0].initialized) === 1) {
    initialized = true;
    return;
  }

  await withTransaction(pool, async (connection) => {
    const state = await readState(connection, true);
    if (Number(state.initialized) === 1) return;

    let records = seed.records;
    let legacyImportAllowed = true;
    let undoRecord = null;
    try {
      const legacy = JSON.parse(await readFile(new URL('../storage/archive-records.json', import.meta.url), 'utf8'));
      if (!legacy || !Array.isArray(legacy.records)) {
        throw new Error('The existing archive data has an invalid format and was not imported.');
      }
      records = legacy.records;
      legacyImportAllowed = legacy.legacyImportAllowed ?? true;
      undoRecord = legacy.undoRecord ?? null;
      if (typeof legacyImportAllowed !== 'boolean' || (undoRecord !== null && typeof undoRecord !== 'object')) {
        throw new Error('The existing archive state has an invalid format and was not imported.');
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    const allowModel = (path) => seed.modelPaths.includes(path) || LEGACY_UPLOAD_PATH.test(path) || isBlobModelUrl(path);
    const seen = new Set();
    const normalized = records.map((record) => {
      const clean = normalizeRecord(record, seed.byId, allowModel);
      if (seen.has(clean.id)) {
        throw new Error('Duplicate archive record IDs were found during database migration.');
      }
      seen.add(clean.id);
      return clean;
    });
    for (const record of normalized) await insertRecord(connection, record);

    const cleanUndo = undoRecord === null ? null : normalizeRecord(undoRecord, seed.byId, allowModel);
    await writeState(connection, {
      initialized: true,
      legacyImportAllowed,
      undoRecord: cleanUndo === null ? null : JSON.stringify(cleanUndo),
    });
  });
  initialized = true;
}
