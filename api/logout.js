import { clearSessionCookie } from '../lib/auth.js';
import {
  ApiError, requireSameOrigin, route, sendJson,
} from '../lib/http.js';

export default route(async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    throw new ApiError('Use a POST request to log out.', 405);
  }

  requireSameOrigin(req);
  clearSessionCookie(req, res);
  sendJson(res, 200, { ok: true });
});
