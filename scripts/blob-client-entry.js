// Bundled into vendor/vercel-blob-client.js (npm run build:blob-client) so the static admin page
// can upload GLB files straight to Vercel Blob without a build step on Vercel.
export { upload } from '@vercel/blob/client';
