import { handleUpload } from '@vercel/blob/client';
import { requireAdmin } from '../lib/auth.js';
import {
  ApiError, readJsonBody, requireSameOrigin, route, sendJson,
} from '../lib/http.js';

const MAX_MODEL_SIZE = 104857600; // 100 MB
const TOKEN_LIFETIME_MS = 30 * 60 * 1000;

/**
 * GLB files go straight from the browser to Vercel Blob (Vercel functions cannot accept
 * request bodies this large). This endpoint only hands a short-lived upload token to a
 * logged-in admin, restricted to .glb files under models/ and 100 MB.
 */
export default route(async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    throw new ApiError('Upload a model using a POST request.', 405);
  }

  requireSameOrigin(req);
  await requireAdmin(req);
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new ApiError('Model storage is not configured. Connect a Vercel Blob store to this project.', 503);
  }

  const body = await readJsonBody(req);
  const result = await handleUpload({
    body,
    request: req,
    onBeforeGenerateToken: async (pathname) => {
      if (!/^models\/[A-Za-z0-9_-]{1,60}\.glb$/.test(pathname)) {
        throw new ApiError('Only binary glTF (.glb) models are supported.', 400);
      }
      return {
        allowedContentTypes: ['model/gltf-binary', 'application/octet-stream'],
        maximumSizeInBytes: MAX_MODEL_SIZE,
        addRandomSuffix: true,
        validUntil: Date.now() + TOKEN_LIFETIME_MS,
      };
    },
  });
  sendJson(res, 200, result);
});
