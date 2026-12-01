import { handleUpload } from '@vercel/blob/client';
import { requireAdmin } from '../lib/auth.js';
import {
  ApiError, readJsonBody, requireSameOrigin, route, sendJson,
} from '../lib/http.js';

const MAX_UPLOAD_SIZE = 104857600; // 100 MB
const TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const MEDIA_TYPES = {
  audio: {
    mp3: ['audio/mpeg', 'audio/mp3', 'application/octet-stream'],
    wav: ['audio/wav', 'audio/x-wav', 'application/octet-stream'],
    ogg: ['audio/ogg', 'application/ogg', 'application/octet-stream'],
    m4a: ['audio/mp4', 'audio/x-m4a', 'application/octet-stream'],
    aac: ['audio/aac', 'audio/x-aac', 'application/octet-stream'],
    flac: ['audio/flac', 'audio/x-flac', 'application/octet-stream'],
  },
  video: {
    mp4: ['video/mp4', 'application/octet-stream'],
    webm: ['video/webm', 'application/octet-stream'],
    mov: ['video/quicktime', 'application/octet-stream'],
    ogv: ['video/ogg', 'application/ogg', 'application/octet-stream'],
    m4v: ['video/mp4', 'application/octet-stream'],
  },
};

/**
 * GLB files go straight from the browser to Vercel Blob (Vercel functions cannot accept
 * request bodies this large). This endpoint only hands short-lived upload tokens to a
 * logged-in admin, restricted to GLB models or supported hotspot audio/video files.
 */
export default route(async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    throw new ApiError('Upload a file using a POST request.', 405);
  }

  requireSameOrigin(req);
  await requireAdmin(req);
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new ApiError('File storage is not configured. Connect a Vercel Blob store to this project.', 503);
  }

  const body = await readJsonBody(req);
  const result = await handleUpload({
    body,
    request: req,
    onBeforeGenerateToken: async (pathname) => {
      if (/^models\/[A-Za-z0-9_-]{1,60}\.glb$/i.test(pathname)) {
        return {
          allowedContentTypes: ['model/gltf-binary', 'application/octet-stream'],
          maximumSizeInBytes: MAX_UPLOAD_SIZE,
          addRandomSuffix: true,
          validUntil: Date.now() + TOKEN_LIFETIME_MS,
        };
      }
      const mediaPath = /^hotspots\/(audio|video)\/[A-Za-z0-9_-]{1,60}\.([a-z0-9]+)$/i.exec(pathname);
      const mediaTypes = mediaPath ? MEDIA_TYPES[mediaPath[1].toLowerCase()] : null;
      const allowedContentTypes = mediaTypes?.[mediaPath[2].toLowerCase()];
      if (!allowedContentTypes) {
        throw new ApiError('Upload a supported audio or video file for a hotspot.', 400);
      }
      return {
        allowedContentTypes,
        maximumSizeInBytes: MAX_UPLOAD_SIZE,
        addRandomSuffix: true,
        validUntil: Date.now() + TOKEN_LIFETIME_MS,
      };
    },
  });
  sendJson(res, 200, result);
});
