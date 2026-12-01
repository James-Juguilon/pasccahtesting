import { del } from '@vercel/blob';
import { isBlobAssetUrl } from './normalize.js';

let deleteFromBlob = (urls) => del(urls);

/** Test hook: replace the function that really deletes files from Vercel Blob. */
export function setBlobDeleter(fn) {
  deleteFromBlob = fn ?? ((urls) => del(urls));
}

/**
 * Returns unused uploaded assets that are not protected by the current undo record.
 * Bundled models are never returned. Call inside the transaction after the change is written.
 */
export async function findOrphanedBlobs(connection, candidates, protectedUrls = []) {
  const unique = [...new Set(candidates.filter(isBlobAssetUrl))];
  if (unique.length === 0) return [];
  const [rows] = await connection.query(
    `SELECT model_path AS asset_url FROM archive_items WHERE model_path <> ''
     UNION SELECT media_url AS asset_url FROM item_hotspots WHERE media_url <> ''`,
  );
  const inUse = new Set([...rows.map((row) => row.asset_url), ...protectedUrls.filter(Boolean)]);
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
    console.error('Unable to delete unused assets from Vercel Blob:', error);
  }
}
