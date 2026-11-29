import { readFileSync } from 'node:fs';

let cached;

/** Loads content-seed.json once per warm instance. vercel.json includes the file in the function bundle. */
export function getSeed() {
  if (cached) return cached;
  const records = JSON.parse(readFileSync(new URL('../content-seed.json', import.meta.url), 'utf8'));
  if (!Array.isArray(records)) {
    throw new Error('The archive seed data has an invalid format.');
  }
  const byId = {};
  for (const record of records) byId[record.id] = record;
  cached = { records, byId, modelPaths: records.map((record) => record.modelPath) };
  return cached;
}
