import { getPool } from '../lib/db.js';
import { route, sendJson } from '../lib/http.js';

export default route(async (req, res) => {
  await getPool().query('SELECT 1');
  sendJson(res, 200, { ok: true });
});
