import crypto from 'node:crypto';
import { firebaseServerConfig as firebaseConfig } from './firebaseServerConfig.js';

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  project_id?: string;
}

let cachedServiceAccessToken: { token: string; expiresAtMs: number } | null = null;

export function getEmailServiceAccount(): ServiceAccountCredentials | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.client_email === 'string' &&
      parsed.client_email &&
      typeof parsed?.private_key === 'string' &&
      parsed.private_key
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id : undefined
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function hasServerFirestorePrivilege(): boolean {
  return Boolean(getEmailServiceAccount() && firebaseConfig.projectId);
}

export async function getFirestoreAdminAccessToken(): Promise<string | null> {
  const sa = getEmailServiceAccount();
  if (!sa) return null;

  const nowMs = Date.now();
  if (cachedServiceAccessToken && cachedServiceAccessToken.expiresAtMs - 60_000 > nowMs) {
    return cachedServiceAccessToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600
    })
  ).toString('base64url');

  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(sa.private_key).toString('base64url');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`
    }).toString(),
    signal: AbortSignal.timeout(8000)
  });

  if (!tokenRes.ok) {
    throw new Error(`Firestore service account OAuth error (${tokenRes.status})`);
  }

  const json = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error('Missing access_token in Google OAuth response');
  }

  cachedServiceAccessToken = {
    token: json.access_token,
    expiresAtMs: nowMs + (Number(json.expires_in) || 3600) * 1000
  };
  return json.access_token;
}

export function getFirestoreRestBase(): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

export function toFirestoreRestValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map((v) => toFirestoreRestValue(v))
      }
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function toFirestoreRestFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreRestValue(v);
    }
  }
  return fields;
}

export function fromFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map(fromFirestoreRestValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreRestValue(v);
    }
    return out;
  }
  return null;
}

export function fromFirestoreRestDoc(docJson: { name?: string; fields?: Record<string, any> }): Record<string, any> {
  const out: Record<string, any> = {};
  const fields = docJson.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreRestValue(v);
  }
  if (docJson.name && !out.id) {
    out.id = docJson.name.split('/').pop();
  }
  return out;
}

export interface ServerAuthContext {
  bearerToken?: string | null;
  userIdToken?: string | null;
  preferServiceAccount?: boolean;
}

async function resolveAuthHeader(ctx?: ServerAuthContext): Promise<string | null> {
  if (ctx?.preferServiceAccount !== false) {
    try {
      const saToken = await getFirestoreAdminAccessToken();
      if (saToken) return `Bearer ${saToken}`;
    } catch {
      // Fallback to caller token if available
    }
  }
  const callerToken = ctx?.bearerToken || ctx?.userIdToken;
  if (callerToken) {
    return `Bearer ${callerToken}`;
  }
  return null;
}

export async function getFirestoreDocServer<T = Record<string, any>>(
  collectionName: string,
  docId: string,
  ctx?: ServerAuthContext
): Promise<T | null> {
  if (!firebaseConfig.projectId) return null;
  const authHeader = await resolveAuthHeader(ctx);
  if (!authHeader) return null;

  const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000)
  });

  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore GET ${collectionName}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`);
  }

  const json = (await res.json()) as { name?: string; fields?: Record<string, any> };
  return fromFirestoreRestDoc(json) as T;
}

export async function setFirestoreDocServer(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  ctx?: ServerAuthContext
): Promise<boolean> {
  if (!firebaseConfig.projectId) return false;
  const authHeader = await resolveAuthHeader(ctx);
  if (!authHeader) return false;

  const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreRestFields(data) }),
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore SET ${collectionName}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`);
  }
  return true;
}

export async function patchFirestoreDocServer(
  collectionName: string,
  docId: string,
  updates: Record<string, any>,
  ctx?: ServerAuthContext
): Promise<boolean> {
  if (!firebaseConfig.projectId) return false;
  const authHeader = await resolveAuthHeader(ctx);
  if (!authHeader) return false;

  const fieldPaths = Object.keys(updates).filter((k) => updates[k] !== undefined);
  if (fieldPaths.length === 0) return true;

  const params = new URLSearchParams();
  for (const fp of fieldPaths) {
    params.append('updateMask.fieldPaths', fp);
  }

  const url = `${getFirestoreRestBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?${params.toString()}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreRestFields(updates) }),
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore PATCH ${collectionName}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`);
  }
  return true;
}

export async function listFirestoreCollectionServer<T = Record<string, any>>(
  collectionName: string,
  options?: {
    limit?: number;
    whereField?: string;
    whereOp?: 'EQUAL' | 'ARRAY_CONTAINS';
    whereValue?: string | boolean | number;
    orderByField?: string;
    orderDirection?: 'DESCENDING' | 'ASCENDING';
  },
  ctx?: ServerAuthContext
): Promise<T[]> {
  if (!firebaseConfig.projectId) return [];
  const authHeader = await resolveAuthHeader(ctx);
  if (!authHeader) return [];

  const structuredQuery: Record<string, any> = {
    from: [{ collectionId: collectionName }],
    limit: options?.limit ?? 100
  };

  if (options?.whereField && options.whereValue !== undefined) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: options.whereField },
        op: options.whereOp || 'EQUAL',
        value: toFirestoreRestValue(options.whereValue)
      }
    };
  }

  if (options?.orderByField) {
    structuredQuery.orderBy = [
      {
        field: { fieldPath: options.orderByField },
        direction: options.orderDirection || 'DESCENDING'
      }
    ];
  }

  const url = `${getFirestoreRestBase()}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ structuredQuery }),
    signal: AbortSignal.timeout(9000)
  });

  if (!res.ok) {
    return [];
  }

  const rows = (await res.json().catch(() => [])) as Array<{
    document?: { name?: string; fields?: Record<string, any> };
  }>;
  const out: T[] = [];
  for (const row of rows) {
    if (row.document) {
      out.push(fromFirestoreRestDoc(row.document) as T);
    }
  }
  return out;
}
