import { isAdminAuthenticated } from '../lib/auth.js';
import { route, sendJson } from '../lib/http.js';

/** Lets the admin pages ask whether the visitor is logged in without triggering a 401. */
export default route(async (req, res) => {
  sendJson(res, 200, { authenticated: await isAdminAuthenticated(req) });
});
