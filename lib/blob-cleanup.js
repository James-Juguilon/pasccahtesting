import { del } from '@vercel/blob';
import { isBlobModelUrl } from './normalize.js';

let deleteFromBlob = (urls) => del(urls);

/** Test hook: replace the function that really deletes files from Vercel Blob. */
export function setBlobDeleter(fn) {
  deleteFromBlob = fn ?? ((urls) => del(urls));
}

/**
 * From a list of model URLs that may no longer be needed, returns the Vercel Blob ones that
 * no archive item uses and that are not in the protected list (the current undo record).
 * Bundled models (3D ASSETS/...) are never returned, so they are never deleted.
 * Call this inside the transaction, after the database change has been written.
 */
export async function findOrphanedBlobs(connection, candidates, protectedUrls = []) {
  const unique = [...new Set(candidates.filter(isBlobModelUrl))];
  if (unique.length === 0) return [];
  const [rows] = await connection.query("SELECT DISTINCT model_path FROM archive_items WHERE model_path <> ''");
  const inUse = new Set([...rows.map((row) => row.model_path), ...protectedUrls.filter(Boolean)]);
  return unique.filter((url) => !inUse.has(url));
}

/**
 * Deletes files from Blob after the database change has been committed.
 * Best effort: a failure is logged and never makes the admin's save or delete fail.
 */
export async function deleteBlobs(urls) {
  if (urls.length === 0 || !process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    await deleteFromBlob(urls);
  } catch (error) {
    console.error('Unable to delete unused models from Vercel Blob:', error);
  }
}
