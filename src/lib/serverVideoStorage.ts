import { reportingConfig } from './serverReporting.js';

// Free Supabase Storage (existing store project, Free plan: 1 GB storage,
// 50 MB per file) replaces Firebase Storage for product videos, so no
// Blaze upgrade or billing account is needed. The service key stays on
// the server: it only mints a short-lived signed upload URL for one
// admin-chosen path, and the browser PUTs the file straight to Supabase.
export const PRODUCT_VIDEO_BUCKET = 'product-videos';
export const PRODUCT_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const PRODUCT_VIDEO_MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime'
};

function storageHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
  return headers;
}

async function ensureBucket(origin: string, key: string): Promise<void> {
  const res = await fetch(origin + '/storage/v1/bucket', {
    method: 'POST',
    headers: storageHeaders(key),
    body: JSON.stringify({
      id: PRODUCT_VIDEO_BUCKET,
      name: PRODUCT_VIDEO_BUCKET,
      public: true,
      file_size_limit: PRODUCT_VIDEO_MAX_BYTES,
      allowed_mime_types: Object.values(PRODUCT_VIDEO_MIME_BY_EXT)
    }),
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  });
  // 200 = created now; 400/409 = bucket already exists. Anything else is fatal.
  if (res.ok || res.status === 400 || res.status === 409) return;
  throw new Error('Supabase bucket ensure failed: ' + res.status);
}

export async function createProductVideoSignedUpload(ext: string): Promise<{
  uploadUrl: string;
  publicUrl: string;
  path: string;
} | null> {
  const contentType = PRODUCT_VIDEO_MIME_BY_EXT[ext];
  if (!contentType) return null;
  const config = reportingConfig();
  if (!config) return null;
  await ensureBucket(config.origin, config.key);
  const path = `video_${Date.now()}_${Math.random().toString(36).slice(2, 12)}.${ext}`;
  const res = await fetch(
    `${config.origin}/storage/v1/object/upload/sign/${PRODUCT_VIDEO_BUCKET}/${path}`,
    {
      method: 'POST',
      headers: storageHeaders(config.key),
      body: '{}',
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    }
  );
  if (!res.ok) throw new Error('Supabase signed upload failed: ' + res.status);
  const data = (await res.json()) as { url?: string };
  if (!data.url || !data.url.includes('token=')) throw new Error('Supabase signed upload: no token');
  return {
    uploadUrl: config.origin + '/storage/v1' + data.url,
    publicUrl: `${config.origin}/storage/v1/object/public/${PRODUCT_VIDEO_BUCKET}/${path}`,
    path
  };
}
