import { getPool, withTransaction } from '../lib/db.js';
import { requireAdmin } from '../lib/auth.js';
import {
  ApiError, readJsonBody, requireSameOrigin, route, sendJson,
} from '../lib/http.js';
import { deleteBlobs, findOrphanedBlobs } from '../lib/blob-cleanup.js';
import { normalizeRecord } from '../lib/normalize.js';
import { getSeed } from '../lib/seed.js';
import {
  deleteAllRecords, deleteRecord, initializeArchive, insertRecord, listModelPaths, loadRecords,
  loadUsedModelPaths, makeModelValidator, parseUndoRecord, readState, updateRecord, writeState,
} from '../lib/archive-db.js';

function recordBlobUrls(record) {
  if (!record) return [];
  return [
    record.modelPath,
    ...(record.hotspots || []).map((hotspot) => hotspot.mediaUrl),
  ].filter(Boolean);
}

export default route(async (req, res) => {
  const method = req.method || 'GET';
  const pool = getPool();
  const seed = getSeed();

  if (method === 'GET') {
    await initializeArchive(pool, seed);
    const state = await readState(pool);
    const [records, usedModels] = await Promise.all([loadRecords(pool), loadUsedModelPaths(pool)]);
    sendJson(res, 200, {
      records,
      legacyImportAllowed: Boolean(state.legacy_import_allowed),
      undoRecord: parseUndoRecord(state),
      models: listModelPaths(seed, usedModels),
    });
    return;
  }

  if (!['POST', 'PUT', 'DELETE'].includes(method)) {
    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    throw new ApiError('Unsupported API request method.', 405);
  }

  requireSameOrigin(req);
  await requireAdmin(req);
  const body = await readJsonBody(req);
  await initializeArchive(pool, seed);

  const usedModels = await loadUsedModelPaths(pool);
  const allowModel = makeModelValidator(seed, usedModels);
  let response;

  if (method === 'POST' && body.action === 'undo') {
    response = await withTransaction(pool, async (connection) => {
      const state = await readState(connection, true);
      const undoRecord = parseUndoRecord(state);
      if (undoRecord === null || typeof undoRecord !== 'object') {
        throw new ApiError('There is no recent deletion to undo.', 409);
      }
      const [existing] = await connection.execute('SELECT 1 FROM archive_items WHERE id = ?', [undoRecord.id]);
      if (existing.length > 0) {
        throw new ApiError('That item already exists in the archive and cannot be restored.', 409);
      }
      await insertRecord(connection, undoRecord);
      await writeState(connection, { initialized: true, legacyImportAllowed: false, undoRecord: null });
      return { record: undoRecord };
    });
  } else if (method === 'POST' && ['migrate', 'migration-complete'].includes(body.action)) {
    const earlyState = await readState(pool);
    if (!earlyState.legacy_import_allowed) {
      throw new ApiError('Legacy browser data has already been migrated.', 409);
    }

    let normalizedRecords = null;
    let undoRecord;
    if (body.action === 'migrate') {
      const legacyRecords = body.records;
      if (!Array.isArray(legacyRecords) || legacyRecords.length > 500) {
        throw new ApiError('Legacy archive data must be a list of at most 500 records.', 400);
      }
      normalizedRecords = legacyRecords.map((record) => {
        if (record === null || typeof record !== 'object' || Array.isArray(record)) {
          throw new ApiError('A legacy archive record is invalid.', 400);
        }
        return normalizeRecord(record, seed.byId, allowModel);
      });
      const legacyIds = normalizedRecords.map((record) => record.id);
      if (new Set(legacyIds).size !== legacyIds.length) {
        throw new ApiError('Legacy archive data contains duplicate item IDs.', 400);
      }
      const removedSeedRecords = seed.records.filter((record) => !legacyIds.includes(record.id));
      undoRecord = removedSeedRecords.length === 1 ? removedSeedRecords[0] : null;
    } else {
      undoRecord = parseUndoRecord(earlyState);
    }

    response = await withTransaction(pool, async (connection) => {
      const state = await readState(connection, true);
      if (!state.legacy_import_allowed) {
        throw new ApiError('Legacy browser data has already been migrated.', 409);
      }
      if (normalizedRecords !== null) {
        await deleteAllRecords(connection);
        for (const record of normalizedRecords) await insertRecord(connection, record);
      }
      await writeState(connection, {
        initialized: true,
        legacyImportAllowed: false,
        undoRecord: undoRecord === null ? null : JSON.stringify(undoRecord),
      });
      return {
        records: await loadRecords(connection),
        undoRecord,
        models: listModelPaths(seed, await loadUsedModelPaths(connection)),
      };
    });
  } else if (method === 'POST' || method === 'PUT') {
    const record = normalizeRecord(body, seed.byId, allowModel);
    let orphanedModels = [];
    response = await withTransaction(pool, async (connection) => {
      const state = await readState(connection, true);
      const [existing] = await connection.execute(
        'SELECT model_path FROM archive_items WHERE id = ? FOR UPDATE',
        [record.id],
      );
      const recordExists = existing.length > 0;
      let existingHotspots = [];
      if (recordExists) {
        [existingHotspots] = await connection.execute(
          'SELECT media_url FROM item_hotspots WHERE item_id = ?',
          [record.id],
        );
      }
      if (method === 'POST') {
        if (recordExists) throw new ApiError('An archive item with this ID already exists.', 409);
        await insertRecord(connection, record);
      } else {
        if (!recordExists) throw new ApiError('Archive item not found.', 404);
        await updateRecord(connection, record);
        // Replaced models or hotspot media are kept if another item or undo record uses them.
        orphanedModels = await findOrphanedBlobs(
          connection,
          [existing[0].model_path, ...existingHotspots.map((hotspot) => hotspot.media_url)],
          recordBlobUrls(parseUndoRecord(state)),
        );
      }
      await writeState(connection, {
        initialized: true,
        legacyImportAllowed: false,
        undoRecord: state.undo_record,
      });
      return { record };
    });
    await deleteBlobs(orphanedModels);
  } else {
    const { id } = body;
    if (typeof id !== 'string') {
      throw new ApiError('A valid item ID is required.', 400);
    }
    let orphanedModels = [];
    response = await withTransaction(pool, async (connection) => {
      const state = await readState(connection, true);
      const [deletedRecord] = await loadRecords(connection, id);
      if (!deletedRecord) throw new ApiError('Archive item not found.', 404);
      await deleteRecord(connection, id);
      await writeState(connection, {
        initialized: true,
        legacyImportAllowed: false,
        undoRecord: JSON.stringify(deletedRecord),
      });
      // The deleted item stays restorable; the previous undo record is being replaced.
      orphanedModels = await findOrphanedBlobs(
        connection,
        recordBlobUrls(parseUndoRecord(state)),
        recordBlobUrls(deletedRecord),
      );
      return { record: deletedRecord };
    });
    await deleteBlobs(orphanedModels);
  }

  sendJson(res, 200, response);
});
