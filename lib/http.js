export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

/**
 * Wraps an API handler so thrown ApiErrors become JSON error responses and
 * anything unexpected is logged and returned as a generic 500.
 */
export function route(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      console.error('PASCCAH API error:', error);
      sendJson(res, 500, {
        error: 'The archive could not be loaded or saved. Check the database setup and the Vercel function logs.',
      });
    }
  };
}

async function readStream(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** Reads a JSON object body. Works with Vercel's pre-parsed req.body and with raw Node requests. */
export async function readJsonBody(req) {
  let body = req.body;
  if (body === undefined || body === null) {
    body = await readStream(req);
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    if (body === '') throw new ApiError('A JSON request body is required.', 400);
    try {
      body = JSON.parse(body);
    } catch {
      throw new ApiError('The request body must be valid JSON.', 400);
    }
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError('The request body must be a JSON object.', 400);
  }
  return body;
}

export function requestScheme(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return forwarded === 'https' ? 'https' : 'http';
}

/** Browsers always send Origin on POST/PUT/DELETE; it must match this site's host. */
export function sameOriginRequest(req) {
  const origin = String(req.headers.origin || '');
  const host = String(req.headers.host || '').toLowerCase();
  if (origin === '' || host === '') return false;

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.username || originUrl.password || originUrl.pathname !== '/'
    || originUrl.search || originUrl.hash) {
    return false;
  }
  return originUrl.protocol === `${requestScheme(req)}:` && originUrl.host.toLowerCase() === host;
}

export function requireSameOrigin(req) {
  if (!sameOriginRequest(req)) {
    throw new ApiError('This request must come from the same site.', 403);
  }
}
