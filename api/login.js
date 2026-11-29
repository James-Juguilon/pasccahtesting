import {
  createSessionToken, credentialsMatch, isAuthConfigured, setSessionCookie,
} from '../lib/auth.js';
import {
  ApiError, readJsonBody, requireSameOrigin, route, sendJson,
} from '../lib/http.js';

const FAILED_LOGIN_DELAY_MS = 750;

export default route(async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    throw new ApiError('Use a POST request to log in.', 405);
  }

  requireSameOrigin(req);
  if (!isAuthConfigured()) {
    throw new ApiError('Admin login is not configured on this server.', 503);
  }

  const { username, password } = await readJsonBody(req);
  if (!credentialsMatch(username, password)) {
    // Slows down password guessing; serverless instances share no memory, so this is a speed bump only.
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS));
    throw new ApiError('The username or password was not accepted.', 401);
  }

  setSessionCookie(req, res, await createSessionToken());
  sendJson(res, 200, { ok: true });
});
