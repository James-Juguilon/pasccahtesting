#!/usr/bin/env node
/**
 * One-time migration of models uploaded under the PHP/XAMPP setup.
 *
 * For every archive item whose model_path is "uploads/models/<file>.glb" it uploads the local
 * file to Vercel Blob, then rewrites the item's model_path (and the stored undo record) to the
 * new blob URL.
 *
 * Usage:
 *   node --env-file=.env.local scripts/migrate-models.js --dry-run
 *   node --env-file=.env.local scripts/migrate-models.js [--dir ./uploads/models]
 *
 * Needs the DB_* variables and BLOB_READ_WRITE_TOKEN. Safe to re-run: items already pointing at
 * a blob URL are skipped.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { put } from '@vercel/blob';
import { closePool, getPool } from '../lib/db.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const dirIndex = args.indexOf('--dir');
const modelDir = path.resolve(dirIndex !== -1 ? args[dirIndex + 1] : 'uploads/models');
const LEGACY_PREFIX = 'uploads/models/';

if (!dryRun && !process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('BLOB_READ_WRITE_TOKEN is not set. Add it to .env.local (or use --dry-run).');
  process.exit(1);
}

const pool = getPool();
const migrated = new Map(); // legacy path -> blob URL
const summary = { uploaded: 0, updated: 0, missing: 0, failed: 0 };

async function uploadModel(legacyPath) {
  if (migrated.has(legacyPath)) return migrated.get(legacyPath);
  const fileName = path.basename(legacyPath);
  const localFile = path.join(modelDir, fileName);

  let contents;
  try {
    contents = await readFile(localFile);
  } catch {
    console.warn(`  MISSING  ${localFile}`);
    summary.missing += 1;
    return null;
  }

  if (dryRun) {
    console.log(`  would upload ${fileName} (${(contents.length / 1048576).toFixed(1)} MB)`);
    return null;
  }

  try {
    const blob = await put(`models/${fileName}`, contents, {
      access: 'public',
      contentType: 'model/gltf-binary',
      addRandomSuffix: false,
      allowOverwrite: true,
      multipart: contents.length > 50 * 1024 * 1024,
    });
    console.log(`  uploaded ${fileName} -> ${blob.url}`);
    summary.uploaded += 1;
    migrated.set(legacyPath, blob.url);
    return blob.url;
  } catch (error) {
    console.error(`  FAILED   ${fileName}: ${error instanceof Error ? error.message : error}`);
    summary.failed += 1;
    return null;
  }
}

try {
  const [items] = await pool.query(
    "SELECT id, name, model_path FROM archive_items WHERE model_path LIKE 'uploads/models/%' ORDER BY name",
  );
  console.log(`${dryRun ? '[dry run] ' : ''}${items.length} item(s) use legacy uploaded models.`);

  for (const item of items) {
    console.log(`- ${item.name} (${item.id}): ${item.model_path}`);
    const url = await uploadModel(item.model_path);
    if (url === null) continue;
    await pool.execute('UPDATE archive_items SET model_path = ? WHERE id = ?', [url, item.id]);
    summary.updated += 1;
  }

  // The undo record (last deleted item) also stores a model path.
  const [[state]] = await pool.query('SELECT undo_record FROM archive_state WHERE id = 1');
  if (state?.undo_record) {
    const undo = JSON.parse(state.undo_record);
    if (typeof undo.modelPath === 'string' && undo.modelPath.startsWith(LEGACY_PREFIX)) {
      console.log(`- undo record (${undo.name}): ${undo.modelPath}`);
      const url = await uploadModel(undo.modelPath);
      if (url !== null) {
        undo.modelPath = url;
        await pool.execute('UPDATE archive_state SET undo_record = ? WHERE id = 1', [JSON.stringify(undo)]);
        summary.updated += 1;
      }
    }
  }

  console.log(`\nDone. uploaded=${summary.uploaded} updated=${summary.updated} missing=${summary.missing} failed=${summary.failed}`);
  if (dryRun) console.log('Dry run only: nothing was uploaded or changed.');
  process.exitCode = summary.failed > 0 ? 1 : 0;
} finally {
  await closePool();
}
