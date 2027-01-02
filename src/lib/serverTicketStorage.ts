import { reportingConfig } from './serverReporting.js';

// Fallback ticket store in a PRIVATE Supabase Storage bucket (existing free
// store project, service key stays on the server). Live Firestore rules
// reject ticket creation until the updated firestore.rules are published
// from the Firebase Console; until then tickets saved here still appear in
// the admin panel and in the customer's own ticket list via the server.
export const SUPPORT_TICKET_BUCKET = 'support-tickets-private';

function storageHeaders(key: string, json = true): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  if (json) headers['Content-Type'] = 'application/json';
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
  return headers;
}

async function ensurePrivateBucket(origin: string, key: string): Promise<void> {
  const res = await fetch(origin + '/storage/v1/bucket', {
    method: 'POST',
    headers: storageHeaders(key),
    body: JSON.stringify({
      id: SUPPORT_TICKET_BUCKET,
      name: SUPPORT_TICKET_BUCKET,
      public: false,
      file_size_limit: 1024 * 1024,
      allowed_mime_types: ['application/json']
    }),
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  });
  if (res.ok || res.status === 400 || res.status === 409) return;
  throw new Error('Supabase ticket bucket ensure failed: ' + res.status);
}

function ticketPath(ticketId: string): string {
  return `${ticketId}.json`;
}

export async function saveTicketToFallbackStore(ticket: { id: string }): Promise<boolean> {
  const config = reportingConfig();
  if (!config) return false;
  await ensurePrivateBucket(config.origin, config.key);
  const res = await fetch(
    `${config.origin}/storage/v1/object/${SUPPORT_TICKET_BUCKET}/${ticketPath(ticket.id)}`,
    {
      method: 'POST',
      headers: { ...storageHeaders(config.key), 'x-upsert': 'true' },
      body: JSON.stringify(ticket),
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    }
  );
  if (!res.ok) throw new Error('Supabase ticket save failed: ' + res.status);
  return true;
}

export async function getTicketFromFallbackStore<T = any>(ticketId: string): Promise<T | null> {
  const config = reportingConfig();
  if (!config) return null;
  const res = await fetch(
    `${config.origin}/storage/v1/object/${SUPPORT_TICKET_BUCKET}/${ticketPath(ticketId)}`,
    {
      headers: storageHeaders(config.key, false),
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    }
  );
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error('Supabase ticket read failed: ' + res.status);
  return (await res.json()) as T;
}

export async function listTicketsFromFallbackStore<T = any>(limit = 200): Promise<T[]> {
  const config = reportingConfig();
  if (!config) return [];
  await ensurePrivateBucket(config.origin, config.key);
  const res = await fetch(`${config.origin}/storage/v1/object/list/${SUPPORT_TICKET_BUCKET}`, {
    method: 'POST',
    headers: storageHeaders(config.key),
    body: JSON.stringify({ prefix: '', limit, offset: 0, sortBy: { column: 'created_at', order: 'desc' } }),
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  });
  if (!res.ok) throw new Error('Supabase ticket list failed: ' + res.status);
  const objects = (await res.json()) as Array<{ name?: string }>;
  const tickets: T[] = [];
  for (const obj of objects) {
    if (!obj.name || !obj.name.endsWith('.json')) continue;
    const ticket = await getTicketFromFallbackStore<T>(obj.name.replace(/\.json$/, '')).catch(() => null);
    if (ticket) tickets.push(ticket);
  }
  return tickets;
}
