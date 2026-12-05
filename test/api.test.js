// Integration tests: need a MySQL/MariaDB database loaded with schema.sql.
//   TEST_DB_PORT=3307 TEST_DB_NAME=pasccah_test TEST_DB_USER=pasc TEST_DB_PASSWORD=pw npm test
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || '3306';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'pasccah_test';
process.env.DB_USER = process.env.TEST_DB_USER || 'root';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
process.env.PASCCAH_ADMIN_USERNAME = 'admin-test';
process.env.PASCCAH_ADMIN_PASSWORD = 'correct horse battery staple';
process.env.SESSION_SECRET = 'x'.repeat(48);
process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore_secretsecretsecret';

const { getPool, closePool } = await import('../lib/db.js');
const { resetInitializedCache } = await import('../lib/archive-db.js');
const { sameOriginRequest, readJsonBody } = await import('../lib/http.js');
const { isBlobModelUrl } = await import('../lib/normalize.js');
const { setBlobDeleter } = await import('../lib/blob-cleanup.js');
const handlers = {
  archive: (await import('../api/archive.js')).default,
  login: (await import('../api/login.js')).default,
  logout: (await import('../api/logout.js')).default,
  session: (await import('../api/session.js')).default,
  'upload-model': (await import('../api/upload-model.js')).default,
  health: (await import('../api/health.js')).default,
};

const BLOB_URL = 'https://teststore.public.blob.vercel-storage.com/models/dungdung-AbC123.glb';
let server;
let base;
let cookie = '';

async function call(path, { method = 'GET', body, auth = true, origin = base, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (origin) requestHeaders.Origin = origin;
  if (auth && cookie) requestHeaders.Cookie = cookie;
  const response = await fetch(base + path, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, json, headers: response.headers, text };
}

async function login() {
  const result = await call('/api/login', {
    method: 'POST',
    auth: false,
    body: { username: 'admin-test', password: 'correct horse battery staple' },
  });
  assert.equal(result.status, 200);
  cookie = result.headers.get('set-cookie').split(';')[0];
}

const sampleRecord = (overrides = {}) => ({
  id: 'item-test-1',
  name: 'Dungdung-ay',
  subtitle: 'Ritual chant ☀ Ifugao',
  province: 'Ifugao',
  category: 'Value',
  description: 'Isang awit ng pasasalamat. Unicode: ñ, 日本, 🙂',
  viewerDescription: 'Viewer-only context for the 3D model.',
  modelPath: BLOB_URL,
  viewerSections: [{ title: 'History', content: 'Passed down orally.' }, { title: 'Use', content: 'Sung at harvest.' }],
  hotspots: [
    { title: 'Top', description: 'Upper part', position: [0.1, 1.25, -0.5], normal: [0, 1, 0] },
    { title: 'Side', description: 'Left side', position: [-1, 0, 0.333333], normal: [-1, 0, 0] },
  ],
  ...overrides,
});

before(async () => {
  server = createServer(async (req, res) => {
    const name = new URL(req.url, 'http://x').pathname.replace(/^\/api\//, '');
    const handler = handlers[name];
    if (!handler) { res.statusCode = 404; res.end('not found'); return; }
    // Mimic Vercel: JSON bodies arrive pre-parsed on req.body.
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    if (raw !== '') { try { req.body = JSON.parse(raw); } catch { req.body = raw; } }
    await handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closePool();
});

beforeEach(async () => {
  const pool = getPool();
  await pool.query('DELETE FROM viewer_sections');
  await pool.query('DELETE FROM item_hotspots');
  await pool.query('DELETE FROM archive_items');
  await pool.query('UPDATE archive_state SET initialized = 0, legacy_import_allowed = 1, undo_record = NULL WHERE id = 1');
  resetInitializedCache();
  cookie = '';
});

describe('database + first-run import', () => {
  it('health check reaches the database', async () => {
    const result = await call('/api/health');
    assert.deepEqual(result.json, { ok: true });
  });

  it('seeds 18 records on first GET with the PHP response shape', async () => {
    const { status, json, headers } = await call('/api/archive');
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(json).sort(), ['legacyImportAllowed', 'models', 'records', 'undoRecord']);
    assert.equal(json.records.length, 18);
    assert.equal(json.legacyImportAllowed, true);
    assert.equal(json.undoRecord, null);
    assert.equal(json.models.length, 18);
    assert.match(headers.get('cache-control'), /no-store/);
    const pasiking = json.records.find((record) => record.id === 'abra-pasiking');
    assert.deepEqual(pasiking, {
      id: 'abra-pasiking',
      name: 'Pasiking',
      subtitle: 'Traditional Backpack',
      province: 'Abra',
      category: 'Artifact',
      description: 'A traditional container used to carry crops, tools, and other supplies.',
      viewerSections: [],
      detailUrl: 'Archive/Abra/Artifacts/abra-pasiking.html',
      modelPath: '3D ASSETS/abra-pasiking.glb',
      hotspots: [],
    });
    // Ordered by province, then name.
    const provinces = json.records.map((record) => record.province);
    assert.deepEqual(provinces, [...provinces].sort((a, b) => a.localeCompare(b)));
    const abra = json.records.filter((record) => record.province === 'Abra').map((record) => record.name);
    assert.deepEqual(abra, [...abra].sort((a, b) => a.localeCompare(b)));
  });

  it('only imports once', async () => {
    await call('/api/archive');
    resetInitializedCache();
    const again = await call('/api/archive');
    assert.equal(again.json.records.length, 18);
  });
});

describe('auth', () => {
  it('rejects writes without a session, with a wrong origin, or with no origin', async () => {
    const noSession = await call('/api/archive', { method: 'POST', body: sampleRecord() });
    assert.equal(noSession.status, 401);
    assert.equal(noSession.json.error, 'Please log in to manage archive content.');
    await login();
    const badOrigin = await call('/api/archive', { method: 'POST', body: sampleRecord(), origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403);
    const noOrigin = await call('/api/archive', { method: 'POST', body: sampleRecord(), origin: '' });
    assert.equal(noOrigin.status, 403);
  });

  it('rejects wrong credentials and sets a hardened cookie on success', async () => {
    const wrong = await call('/api/login', { method: 'POST', auth: false, body: { username: 'admin-test', password: 'nope' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error, 'The username or password was not accepted.');
    const ok = await call('/api/login', {
      method: 'POST', auth: false,
      body: { username: 'admin-test', password: 'correct horse battery staple' },
    });
    assert.equal(ok.status, 200);
    const setCookie = ok.headers.get('set-cookie');
    assert.match(setCookie, /^pasccah_admin=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.doesNotMatch(setCookie, /Secure/); // plain http in this test
    const secure = await call('/api/login', {
      method: 'POST', auth: false, headers: { 'X-Forwarded-Proto': 'https' }, origin: base.replace('http:', 'https:'),
      body: { username: 'admin-test', password: 'correct horse battery staple' },
    });
    assert.match(secure.headers.get('set-cookie'), /; Secure/);
  });

  it('session endpoint reflects login, logout, and tampering', async () => {
    assert.equal((await call('/api/session')).json.authenticated, false);
    await login();
    assert.equal((await call('/api/session')).json.authenticated, true);
    const tampered = cookie.slice(0, -3) + (cookie.endsWith('aaa') ? 'bbb' : 'aaa');
    const forged = await call('/api/session', { auth: false, headers: { Cookie: tampered } });
    assert.equal(forged.json.authenticated, false);
    const loggedOut = await call('/api/logout', { method: 'POST' });
    assert.equal(loggedOut.status, 200);
    assert.match(loggedOut.headers.get('set-cookie'), /Max-Age=0/);
  });

  it('refuses GET on login', async () => {
    assert.equal((await call('/api/login')).status, 405);
  });
});

describe('archive CRUD', () => {
  beforeEach(login);

  it('creates a record with sections and hotspots and reads it back exactly', async () => {
    const record = sampleRecord({
      hotspots: [
        {
          title: 'Top',
          description: 'Upper part',
          type: 'audio',
          mediaUrl: 'https://teststore.public.blob.vercel-storage.com/hotspots/audio/chant-AbC123.mp3',
          position: [0.1, 1.25, -0.5],
          normal: [0, 1, 0],
        },
        {
          title: 'Side',
          description: 'Left side',
          type: 'video',
          mediaUrl: 'https://teststore.public.blob.vercel-storage.com/hotspots/video/dance-AbC123.mp4',
          position: [-1, 0, 0.333333],
          normal: [-1, 0, 0],
        },
      ],
    });
    const created = await call('/api/archive', { method: 'POST', body: record });
    assert.equal(created.status, 200);
    assert.equal(created.json.record.detailUrl, 'Archive/item-viewer.html?id=item-test-1');
    const state = (await call('/api/archive')).json;
    assert.equal(state.records.length, 19);
    assert.equal(state.legacyImportAllowed, false);
    assert.ok(state.models.includes(BLOB_URL));
    const saved = state.records.find((record) => record.id === 'item-test-1');
    assert.deepEqual(saved, created.json.record);
    assert.deepEqual(saved.hotspots[1].position, [-1, 0, 0.333333]);
    assert.equal(saved.hotspots[0].type, 'audio');
    assert.equal(saved.hotspots[0].mediaUrl, record.hotspots[0].mediaUrl);
    assert.equal(saved.hotspots[1].type, 'video');
    assert.equal(saved.hotspots[1].mediaUrl, record.hotspots[1].mediaUrl);
    assert.equal(saved.description, 'Isang awit ng pasasalamat. Unicode: ñ, 日本, 🙂');
    assert.equal(saved.viewerDescription, 'Viewer-only context for the 3D model.');
    assert.equal(saved.viewerSections[1].title, 'Use');
  });

  it('validates input with the original error messages', async () => {
    const cases = [
      [{ province: 'Manila' }, 400, 'Choose a valid province.'],
      [{ category: 'Other' }, 400, 'Choose Artifact or Value as the category.'],
      [{ id: 'Bad ID' }, 400, 'A valid item ID is required.'],
      [{ name: '   ' }, 400, 'Name, short description, and archive description are required and must be within their length limits.'],
      [{ name: 'x'.repeat(151) }, 400, 'Name, short description, and archive description are required and must be within their length limits.'],
      [{ modelPath: 'https://evil.example/models/x.glb' }, 400, 'The assigned model is not a valid project or uploaded asset.'],
      [{ modelPath: '' }, 400, 'Choose a 3D model before adding hotspots.'],
      [{ viewerSections: Array.from({ length: 21 }, () => ({ title: 'a', content: 'b' })) }, 400, 'An item can have up to 20 viewer content sections.'],
      [{ viewerSections: [{ title: '', content: 'b' }] }, 400, 'Each viewer content section needs a heading and content within their length limits.'],
      [{ hotspots: [{ title: 'a', description: 'b', position: [0, 0, 0], normal: [0, 0, 0] }] }, 400, 'Each hotspot needs a non-zero surface normal.'],
      [{ hotspots: [{ title: 'a', description: 'b', position: [0, 0, 'x'], normal: [0, 1, 0] }] }, 400, 'Hotspot position values must be finite numbers within the supported range.'],
      [{ hotspots: [{ title: 'a', description: 'b', position: [0, 0], normal: [0, 1, 0] }] }, 400, 'Each hotspot needs a valid three-dimensional position.'],
    ];
    for (const [override, status, message] of cases) {
      const result = await call('/api/archive', { method: 'POST', body: sampleRecord(override) });
      assert.equal(result.status, status, JSON.stringify(override).slice(0, 60));
      assert.equal(result.json.error, message);
    }
    const noBody = await call('/api/archive', { method: 'POST', body: [1] });
    assert.equal(noBody.json.error, 'The request body must be a JSON object.');
    assert.equal((await call('/api/archive')).json.records.length, 18); // nothing leaked in
  });

  it('accepts bundled models and rejects duplicates / unknown ids', async () => {
    const bundled = await call('/api/archive', {
      method: 'POST',
      body: sampleRecord({ id: 'item-bundled', modelPath: '3D ASSETS/abra-pasiking.glb', hotspots: [] }),
    });
    assert.equal(bundled.status, 200);
    const duplicate = await call('/api/archive', { method: 'POST', body: sampleRecord({ id: 'item-bundled', hotspots: [] }) });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.error, 'An archive item with this ID already exists.');
    const missing = await call('/api/archive', { method: 'PUT', body: sampleRecord({ id: 'item-nope' }) });
    assert.equal(missing.status, 404);
    assert.equal(missing.json.error, 'Archive item not found.');
  });

  it('updates a record and replaces its sections and hotspots', async () => {
    await call('/api/archive', { method: 'POST', body: sampleRecord() });
    const updated = await call('/api/archive', {
      method: 'PUT',
      body: sampleRecord({
        name: 'Dungdung-ay (revised)',
        viewerDescription: 'Updated model-side description.',
        viewerSections: [{ title: 'Only one', content: 'Now a single section.' }],
        hotspots: [],
      }),
    });
    assert.equal(updated.status, 200);
    const saved = (await call('/api/archive')).json.records.find((record) => record.id === 'item-test-1');
    assert.equal(saved.name, 'Dungdung-ay (revised)');
    assert.equal(saved.viewerDescription, 'Updated model-side description.');
    assert.deepEqual(saved.viewerSections, [{ title: 'Only one', content: 'Now a single section.' }]);
    assert.deepEqual(saved.hotspots, []);
    const [[{ n }]] = await getPool().query("SELECT COUNT(*) AS n FROM item_hotspots WHERE item_id = 'item-test-1'");
    assert.equal(Number(n), 0);
  });

  it('deletes, exposes the undo record, restores everything, and refuses a second undo', async () => {
    await call('/api/archive', { method: 'POST', body: sampleRecord() });
    const deleted = await call('/api/archive', { method: 'DELETE', body: { id: 'item-test-1' } });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.record.hotspots.length, 2);

    const after = (await call('/api/archive')).json;
    assert.equal(after.records.length, 18);
    assert.equal(after.undoRecord.id, 'item-test-1');
    assert.equal(after.undoRecord.viewerSections.length, 2);
    const [[{ n }]] = await getPool().query("SELECT (SELECT COUNT(*) FROM viewer_sections WHERE item_id='item-test-1') + (SELECT COUNT(*) FROM item_hotspots WHERE item_id='item-test-1') AS n");
    assert.equal(Number(n), 0);

    const undone = await call('/api/archive', { method: 'POST', body: { action: 'undo' } });
    assert.equal(undone.status, 200);
    assert.deepEqual(undone.json.record, deleted.json.record);
    const restored = (await call('/api/archive')).json;
    assert.equal(restored.records.length, 19);
    assert.equal(restored.undoRecord, null);
    assert.deepEqual(restored.records.find((record) => record.id === 'item-test-1'), deleted.json.record);

    const again = await call('/api/archive', { method: 'POST', body: { action: 'undo' } });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'There is no recent deletion to undo.');
    const missing = await call('/api/archive', { method: 'DELETE', body: { id: 'item-nope' } });
    assert.equal(missing.status, 404);
  });

  describe('unused Blob models are removed', () => {
    const BLOB_URL_2 = 'https://teststore.public.blob.vercel-storage.com/models/other-XyZ789.glb';
    const BLOB_URL_3 = 'https://teststore.public.blob.vercel-storage.com/models/third-Qw1234.glb';
    let deletedUrls;
    beforeEach(() => {
      deletedUrls = [];
      setBlobDeleter(async (urls) => { deletedUrls.push(...urls); });
    });
    after(() => setBlobDeleter(null));

    it('deletes the old file when an item model is replaced', async () => {
      await call('/api/archive', { method: 'POST', body: sampleRecord() });
      const result = await call('/api/archive', { method: 'PUT', body: sampleRecord({ modelPath: BLOB_URL_2 }) });
      assert.equal(result.status, 200);
      assert.deepEqual(deletedUrls, [BLOB_URL]);
    });

    it('keeps a file that another item still uses', async () => {
      await call('/api/archive', { method: 'POST', body: sampleRecord() });
      await call('/api/archive', { method: 'POST', body: sampleRecord({ id: 'item-test-2', name: 'Second' }) });
      await call('/api/archive', { method: 'PUT', body: sampleRecord({ modelPath: BLOB_URL_2 }) });
      assert.deepEqual(deletedUrls, []);
    });

    it('keeps a deleted item\'s file while undo is possible, then removes it', async () => {
      await call('/api/archive', { method: 'POST', body: sampleRecord() });
      await call('/api/archive', { method: 'POST', body: sampleRecord({ id: 'item-test-2', name: 'Second', modelPath: BLOB_URL_2 }) });

      await call('/api/archive', { method: 'DELETE', body: { id: 'item-test-1' } });
      assert.deepEqual(deletedUrls, []);

      // Deleting another item replaces the undo record, so the first item's file is released.
      await call('/api/archive', { method: 'DELETE', body: { id: 'item-test-2' } });
      assert.deepEqual(deletedUrls, [BLOB_URL]);
    });

    it('never deletes bundled models and survives a failing delete', async () => {
      const bundled = (await call('/api/archive')).json.records[0];
      await call('/api/archive', { method: 'PUT', body: { ...bundled, modelPath: '', hotspots: [] } });
      await call('/api/archive', { method: 'DELETE', body: { id: bundled.id } });
      await call('/api/archive', { method: 'POST', body: sampleRecord({ modelPath: BLOB_URL_3 }) });
      setBlobDeleter(async () => { throw new Error('blob down'); });
      const result = await call('/api/archive', { method: 'PUT', body: sampleRecord({ modelPath: '', hotspots: [] }) });
      assert.equal(result.status, 200);
      assert.deepEqual(deletedUrls, []);
    });
  });

  it('blocks legacy browser-data migration once the archive has been edited', async () => {
    await call('/api/archive', { method: 'POST', body: sampleRecord() });
    const migrate = await call('/api/archive', { method: 'POST', body: { action: 'migrate', records: [] } });
    assert.equal(migrate.status, 409);
    assert.equal(migrate.json.error, 'Legacy browser data has already been migrated.');
  });

  it('migrates legacy browser data on a fresh archive', async () => {
    const seed = (await call('/api/archive')).json.records;
    const records = seed.filter((record) => record.id !== 'abra-pasiking');
    const migrated = await call('/api/archive', { method: 'POST', body: { action: 'migrate', records } });
    assert.equal(migrated.status, 200);
    assert.equal(migrated.json.records.length, 17);
    assert.equal(migrated.json.undoRecord.id, 'abra-pasiking');
    assert.equal((await call('/api/archive')).json.legacyImportAllowed, false);
  });
});

describe('model upload tokens', () => {
  const tokenRequest = (pathname) => ({
    method: 'POST',
    body: { type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: false } },
  });

  it('requires an admin session', async () => {
    assert.equal((await call('/api/upload-model', tokenRequest('models/x.glb'))).status, 401);
  });

  it('issues tokens only for supported model and hotspot media paths', async () => {
    await login();
    const good = await call('/api/upload-model', tokenRequest('models/dungdung-ay.glb'));
    assert.equal(good.status, 200, good.text);
    assert.equal(good.json.type, 'blob.generate-client-token');
    assert.match(good.json.clientToken, /^vercel_blob_client_teststore_/);
    const audio = await call('/api/upload-model', tokenRequest('hotspots/audio/dungdung-ay.mp3'));
    assert.equal(audio.status, 200, audio.text);
    const video = await call('/api/upload-model', tokenRequest('hotspots/video/dance.webm'));
    assert.equal(video.status, 200, video.text);
    for (const bad of [
      'models/evil.exe',
      '../models/x.glb',
      'other/x.glb',
      'models/' + 'a'.repeat(61) + '.glb',
      'hotspots/audio/dance.mp4',
      'hotspots/video/song.mp3',
      'hotspots/image/file.png',
    ]) {
      const result = await call('/api/upload-model', tokenRequest(bad));
      assert.equal(result.status, 400, bad);
    }
    const otherOrigin = await call('/api/upload-model', { ...tokenRequest('models/x.glb'), origin: 'https://evil.example' });
    assert.equal(otherOrigin.status, 403);
  });
});

describe('helpers', () => {
  it('sameOriginRequest compares scheme and host', () => {
    const req = (headers) => ({ headers });
    assert.equal(sameOriginRequest(req({ origin: 'https://a.com', host: 'a.com', 'x-forwarded-proto': 'https' })), true);
    assert.equal(sameOriginRequest(req({ origin: 'http://a.com', host: 'a.com', 'x-forwarded-proto': 'https' })), false);
    assert.equal(sameOriginRequest(req({ origin: 'https://a.com.evil.io', host: 'a.com', 'x-forwarded-proto': 'https' })), false);
    assert.equal(sameOriginRequest(req({ origin: 'null', host: 'a.com' })), false);
    assert.equal(sameOriginRequest(req({ host: 'a.com' })), false);
    assert.equal(sameOriginRequest(req({ origin: 'http://localhost:3000', host: 'localhost:3000' })), true);
  });

  it('readJsonBody handles raw streams and bad input', async () => {
    const { Readable } = await import('node:stream');
    const stream = (text) => Object.assign(Readable.from([Buffer.from(text)]), { headers: {} });
    assert.deepEqual(await readJsonBody(stream('{"a":1}')), { a: 1 });
    await assert.rejects(readJsonBody(stream('')), { message: 'A JSON request body is required.' });
    await assert.rejects(readJsonBody(stream('{oops')), { message: 'The request body must be valid JSON.' });
  });

  it('isBlobModelUrl is strict', () => {
    assert.equal(isBlobModelUrl(BLOB_URL), true);
    assert.equal(isBlobModelUrl('http://teststore.public.blob.vercel-storage.com/models/a.glb'), false);
    assert.equal(isBlobModelUrl('https://evil.com/models/a.glb'), false);
    assert.equal(isBlobModelUrl('https://x.public.blob.vercel-storage.com.evil.com/models/a.glb'), false);
    assert.equal(isBlobModelUrl('https://x.public.blob.vercel-storage.com/models/a.glb?x=1'), false);
    assert.equal(isBlobModelUrl('https://x.public.blob.vercel-storage.com/other/a.glb'), false);
  });
});
