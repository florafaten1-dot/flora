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

// A deliberately separate Firebase Authentication identity. It does not carry IAM
// or shop staff privileges: Firestore Security Rules authorize only order operations.
interface OrderWorkerCredentials { uid: string; email: string; password: string }
let workerToken: { token: string; uid: string; expiresAtMs: number } | null = null;
let pendingWorkerToken: Promise<string> | null = null;
function getOrderWorkerCredentials(): OrderWorkerCredentials | null {
  try {
    const c = JSON.parse(process.env.FIREBASE_ORDER_WORKER_JSON || 'null');
    if (c && typeof c.uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(c.uid) &&
        typeof c.email === 'string' && c.email.endsWith('@florafaten.store') &&
        typeof c.password === 'string' && c.password.length >= 32 &&
        firebaseConfig.projectId && firebaseConfig.apiKey) return c;
  } catch { /* Missing or invalid secret means not configured. */ }
  return null;
}
export function isOrderWorkerUid(uid: string): boolean {
  return getOrderWorkerCredentials()?.uid === uid;
}
export function hasOrderFirestorePrivilege(): boolean {
  return hasServerFirestorePrivilege() || Boolean(getOrderWorkerCredentials());
}
async function getOrderWorkerIdToken(): Promise<string> {
  const c = getOrderWorkerCredentials();
  if (!c) throw new Error('Order worker is not configured');
  const now = Date.now();
  if (workerToken?.uid === c.uid && workerToken.expiresAtMs > now + 60_000) return workerToken.token;
  if (pendingWorkerToken) return pendingWorkerToken;
  pendingWorkerToken = (async () => {
    let response: Response;
    try {
      response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: c.email, password: c.password, returnSecureToken: true }),
        signal: AbortSignal.timeout(8000), redirect: 'error'
      });
    } catch { throw new Error('Order worker authentication unavailable'); }
    if (!response.ok) throw new Error(`Order worker authentication failed (${response.status})`);
    const data = await response.json();
    if (data.localId !== c.uid || typeof data.idToken !== 'string') throw new Error('Order worker identity mismatch');
    const exp = Number(data.expiresIn);
    if (!Number.isFinite(exp) || exp <= 60 || exp > 3600) throw new Error('Order worker token expiry invalid');
    let claims: any;
    try { const parts = data.idToken.split('.'); if (parts.length !== 3) throw new Error(); claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); }
    catch { throw new Error('Order worker token invalid'); }
    if (claims.sub !== c.uid || claims.aud !== firebaseConfig.projectId ||
        claims.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}` ||
        claims.firebase?.sign_in_provider !== 'password') throw new Error('Order worker token identity mismatch');
    // Firestore verifies the ID token signature and applies the exact UID rules.
    workerToken = { token: data.idToken, uid: c.uid, expiresAtMs: now + exp * 1000 };
    return workerToken.token;
  })();
  try { return await pendingWorkerToken; } finally { pendingWorkerToken = null; }
}

export function getFirestoreEmulatorHost(): string | null {
  const raw = process.env.FIRESTORE_EMULATOR_HOST?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return cleaned || null;
}

export function getAuthEmulatorHost(): string | null {
  const raw = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return cleaned || null;
}

export function hasServerFirestorePrivilege(): boolean {
  return Boolean((getEmailServiceAccount() || getFirestoreEmulatorHost()) && firebaseConfig.projectId);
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

export function getFirestoreRestOrigin(): string {
  const emuHost = getFirestoreEmulatorHost();
  return emuHost ? `http://${emuHost}` : 'https://firestore.googleapis.com';
}

export function getFirestoreDocResourcePath(collectionName: string, docId: string): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${projectId}/databases/${databaseId}/documents/${collectionName}/${docId}`;
}

export function getFirestoreRestBase(): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `${getFirestoreRestOrigin()}/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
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
  /** Opt-in only for the checkout, tracking, ordinary coupon and order-status endpoints. */
  useOrderWorker?: boolean;
}

async function resolveAuthHeader(ctx?: ServerAuthContext): Promise<string | null> {
  if (ctx?.preferServiceAccount !== false) {
    try {
      const saToken = await getFirestoreAdminAccessToken();
      if (saToken) return `Bearer ${saToken}`;
    } catch {
      // Fallback to emulator owner or caller token
    }
    if (getFirestoreEmulatorHost()) {
      return 'Bearer owner';
    }
  }
  if (ctx?.useOrderWorker === true && ctx.preferServiceAccount !== false && getOrderWorkerCredentials()) {
    return `Bearer ${await getOrderWorkerIdToken()}`;
  }
  const callerToken = ctx?.bearerToken || ctx?.userIdToken;
  if (callerToken) {
    return `Bearer ${callerToken}`;
  }
  if (getFirestoreEmulatorHost()) {
    return 'Bearer owner';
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

  if (res.status === 403 && ctx?.useOrderWorker) throw new Error('Order worker access denied');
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

export interface FirestoreQueryOptions {
  limit?: number;
  whereField?: string;
  whereOp?: 'EQUAL' | 'ARRAY_CONTAINS' | 'IN';
  whereValue?: string | boolean | number | Array<string | number>;
  orderByField?: string;
  orderDirection?: 'DESCENDING' | 'ASCENDING';
}

function buildStructuredQuery(collectionName: string, options?: FirestoreQueryOptions): Record<string, any> {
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

  return structuredQuery;
}

export async function listFirestoreCollectionServer<T = Record<string, any>>(
  collectionName: string,
  options?: FirestoreQueryOptions,
  ctx?: ServerAuthContext
): Promise<T[]> {
  if (!firebaseConfig.projectId) return [];
  const authHeader = await resolveAuthHeader(ctx);
  if (!authHeader) return [];

  const structuredQuery = buildStructuredQuery(collectionName, options);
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
    if (ctx?.useOrderWorker) throw new Error(`Order worker query failed (${res.status})`);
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

export class FirestoreTransactionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestoreTransactionConflictError';
  }
}

export class FirestoreTransactionPreconditionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FirestoreTransactionPreconditionError';
    this.code = code;
  }
}

export interface FirestoreAdminTransactionContext {
  get<D = Record<string, any>>(collectionName: string, docId: string): Promise<D | null>;
  query<D = Record<string, any>>(collectionName: string, options?: FirestoreQueryOptions): Promise<D[]>;
  create(collectionName: string, docId: string, data: Record<string, any>): void;
  set(collectionName: string, docId: string, data: Record<string, any>): void;
  update(collectionName: string, docId: string, updates: Record<string, any>): void;
  delete(collectionName: string, docId: string): void;
}

function extractRestErrorStatus(errBody: string): string {
  try {
    const parsed = JSON.parse(errBody);
    const status = parsed?.error?.status || parsed?.[0]?.error?.status;
    if (typeof status === 'string') return status;
  } catch {
    // Ignore non-JSON body
  }
  return '';
}

// The Firebase Auth principal must use the client SDK's optimistic transactions.
// The administrative REST beginTransaction endpoint requires IAM; do not grant IAM
// or weaken Firestore Security Rules. The SDK retries on document version conflicts.
let workerDbPromise: Promise<{ db: import('firebase/firestore/lite').Firestore; sdk: typeof import('firebase/firestore/lite') }> | null = null;
async function getOrderWorkerFirestore() {
  if (!workerDbPromise) {
    workerDbPromise = (async () => {
      const c = getOrderWorkerCredentials();
      if (!c) throw new Error('Order worker is not configured');
      const [appSdk, authSdk, sdk] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore/lite')]);
      const name = 'flora-restricted-order-worker';
      const app = appSdk.getApps().find(a => a.name === name) || appSdk.initializeApp(firebaseConfig, name);
      const auth = authSdk.getAuth(app);
      let user = auth.currentUser;
      if (!user || user.uid !== c.uid) user = (await authSdk.signInWithEmailAndPassword(auth, c.email, c.password)).user;
      const result = await user.getIdTokenResult();
      if (user.uid !== c.uid || result.claims.aud !== firebaseConfig.projectId ||
          result.claims.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}` || result.signInProvider !== 'password') {
        await authSdk.signOut(auth);
        throw new Error('Order worker identity mismatch');
      }
      return { db: sdk.getFirestore(app, firebaseConfig.firestoreDatabaseId || '(default)'), sdk };
    })().catch(() => { workerDbPromise = null; throw new Error('Order worker SDK authentication failed'); });
  }
  return workerDbPromise;
}

// Adapter is exported for a network-free unit test with a fake SDK transaction.
export function createOrderWorkerTransactionAdapter(
  tx: Pick<import('firebase/firestore/lite').Transaction, 'get' | 'set' | 'update'>,
  ref: (collection: string, id: string) => import('firebase/firestore/lite').DocumentReference
): FirestoreAdminTransactionContext {
  const allowedRead = new Set(['orders', 'products', 'packages', 'coupons', 'storeSettings']);
  const allowedUpdate = new Set(['orders', 'products', 'coupons']);
  const reads = new Map<string, boolean>();
  const key = (c: string, id: string) => `${c}/${id}`;
  const clean = (d: Record<string, any>): Record<string, any> => JSON.parse(JSON.stringify(d));
  return {
    async get<D = Record<string, any>>(collection: string, id: string): Promise<D | null> {
      if (!allowedRead.has(collection)) throw new Error('Order worker collection access denied');
      const snapshot = await tx.get(ref(collection, id));
      reads.set(key(collection, id), snapshot.exists());
      return snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.data()?.id ?? snapshot.id } as D) : null;
    },
    async query<D = Record<string, any>>(): Promise<D[]> { throw new Error('Order worker queries are restricted'); },
    create(collection: string, id: string, data: Record<string, any>) {
      if (collection === 'orders') {
        // The prior missing-document read binds the write to an exists=false precondition.
        if (reads.get(key(collection, id)) !== false) throw new Error('Order worker must read missing order before creating it');
      } else if (collection !== 'adminAuditLogs') throw new Error('Order worker create denied');
      // Audit records are create-only under Security Rules: existing IDs cannot be overwritten.
      tx.set(ref(collection, id), clean(data));
    },
    set() { throw new Error('Order worker unrestricted set denied'); },
    update(collection: string, id: string, data: Record<string, any>) {
      if (!allowedUpdate.has(collection) || reads.get(key(collection, id)) !== true) throw new Error('Order worker update denied');
      tx.update(ref(collection, id), clean(data));
    },
    delete() { throw new Error('Order worker delete denied'); }
  };
}

async function runOrderWorkerSdkTransaction<T>(fn: (tx: FirestoreAdminTransactionContext) => Promise<T>, maxAttempts: number): Promise<T> {
  const { db, sdk } = await getOrderWorkerFirestore();
  try {
    return await sdk.runTransaction(db, async tx => fn(createOrderWorkerTransactionAdapter(tx, (c, id) => sdk.doc(db, c, id))), { maxAttempts });
  } catch (e: any) {
    if (e?.code === 'aborted' || e?.code === 'failed-precondition') throw new FirestoreTransactionConflictError('تعارض متزامن أثناء حفظ الطلب. يرجى إعادة المحاولة.');
    if (e?.code === 'permission-denied') throw new Error('تعذر حفظ الطلب بأمان: قواعد قاعدة البيانات رفضت المعاملة.');
    throw e;
  }
}

export async function runFirestoreAdminTransaction<T>(
  fn: (tx: FirestoreAdminTransactionContext) => Promise<T>,
  options?: {
    maxAttempts?: number;
    ctx?: ServerAuthContext;
  }
): Promise<T> {
  if (!firebaseConfig.projectId) {
    throw new Error('إعدادات مشروع Firebase غير متوفرة على الخادم.');
  }

  const maxAttempts = Math.min(10, Math.max(1, options?.maxAttempts ?? 5));
  const authCtx: ServerAuthContext = options?.ctx ?? { preferServiceAccount: true };
  if (authCtx.useOrderWorker && authCtx.preferServiceAccount !== false && !hasServerFirestorePrivilege() && getOrderWorkerCredentials()) {
    return runOrderWorkerSdkTransaction(fn, maxAttempts);
  }
  const authHeader = await resolveAuthHeader(authCtx);
  if (!authHeader) {
    throw new Error('بوابة الخادم الموثوقة لقاعدة البيانات غير مهيأة (FIREBASE_SERVICE_ACCOUNT_JSON).');
  }

  const docsBase = getFirestoreRestBase();

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const beginRes = await fetch(`${docsBase}:beginTransaction`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ options: { readWrite: {} } }),
      signal: AbortSignal.timeout(8000)
    });

    if (!beginRes.ok) {
      const txt = await beginRes.text().catch(() => '');
      throw new Error(`Firestore beginTransaction failed (${beginRes.status}): ${txt.slice(0, 180)}`);
    }

    const beginJson = (await beginRes.json()) as { transaction?: string };
    const txId = beginJson.transaction;
    if (!txId) {
      throw new Error('Missing transaction token from Firestore beginTransaction.');
    }

    const writes: Array<Record<string, any>> = [];
    let shouldRollback = true;

    const txContext: FirestoreAdminTransactionContext = {
      async get<D = Record<string, any>>(collectionName: string, docId: string): Promise<D | null> {
        const res = await fetch(`${docsBase}:batchGet`, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            documents: [getFirestoreDocResourcePath(collectionName, docId)],
            transaction: txId
          }),
          signal: AbortSignal.timeout(8000)
        });
        if (res.status === 404) return null;
        if (res.status === 409) {
          throw new FirestoreTransactionConflictError('تعارض متزامن أثناء قراءة المستند.');
        }
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          const restStatus = extractRestErrorStatus(txt);
          if (restStatus === 'ABORTED') {
            throw new FirestoreTransactionConflictError('تعارض متزامن في المعاملة.');
          }
          throw new Error(`Firestore TX GET ${collectionName}/${docId} failed (${res.status}): ${txt.slice(0, 180)}`);
        }
        const entries = (await res.json().catch(() => [])) as Array<{
          found?: { name?: string; fields?: Record<string, any> };
          missing?: string;
        }>;
        const first = Array.isArray(entries) ? entries[0] : undefined;
        if (!first?.found) return null;
        return fromFirestoreRestDoc(first.found) as D;
      },

      async query<D = Record<string, any>>(collectionName: string, qOpts?: FirestoreQueryOptions): Promise<D[]> {
        const structuredQuery = buildStructuredQuery(collectionName, qOpts);
        const res = await fetch(`${docsBase}:runQuery`, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ structuredQuery, transaction: txId }),
          signal: AbortSignal.timeout(9000)
        });
        if (res.status === 409) {
          throw new FirestoreTransactionConflictError('تعارض متزامن أثناء الاستعلام.');
        }
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          const restStatus = extractRestErrorStatus(txt);
          if (restStatus === 'ABORTED') {
            throw new FirestoreTransactionConflictError('تعارض متزامن في الاستعلام.');
          }
          throw new Error(`Firestore TX QUERY ${collectionName} failed (${res.status}): ${txt.slice(0, 180)}`);
        }
        const rows = (await res.json().catch(() => [])) as Array<{
          document?: { name?: string; fields?: Record<string, any> };
        }>;
        const out: D[] = [];
        for (const row of rows) {
          if (row.document) {
            out.push(fromFirestoreRestDoc(row.document) as D);
          }
        }
        return out;
      },

      create(collectionName: string, docId: string, data: Record<string, any>) {
        writes.push({
          update: {
            name: getFirestoreDocResourcePath(collectionName, docId),
            fields: toFirestoreRestFields(data)
          },
          currentDocument: { exists: false }
        });
      },

      set(collectionName: string, docId: string, data: Record<string, any>) {
        writes.push({
          update: {
            name: getFirestoreDocResourcePath(collectionName, docId),
            fields: toFirestoreRestFields(data)
          }
        });
      },

      update(collectionName: string, docId: string, updates: Record<string, any>) {
        const fieldPaths = Object.keys(updates).filter((k) => updates[k] !== undefined);
        if (fieldPaths.length === 0) return;
        writes.push({
          update: {
            name: getFirestoreDocResourcePath(collectionName, docId),
            fields: toFirestoreRestFields(updates)
          },
          updateMask: { fieldPaths },
          currentDocument: { exists: true }
        });
      },

      delete(collectionName: string, docId: string) {
        writes.push({
          delete: getFirestoreDocResourcePath(collectionName, docId)
        });
      }
    };

    try {
      const result = await fn(txContext);

      if (writes.length === 0) {
        await fetch(`${docsBase}:rollback`, {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction: txId }),
          signal: AbortSignal.timeout(5000)
        }).catch(() => null);
        shouldRollback = false;
        return result;
      }

      const commitRes = await fetch(`${docsBase}:commit`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ transaction: txId, writes }),
        signal: AbortSignal.timeout(10000)
      });

      if (commitRes.ok) {
        shouldRollback = false;
        return result;
      }

      const errTxt = await commitRes.text().catch(() => '');
      const restStatus = extractRestErrorStatus(errTxt);
      shouldRollback = false;

      if (restStatus === 'ALREADY_EXISTS') {
        throw new FirestoreTransactionPreconditionError('ALREADY_EXISTS', 'السجل موجود مسبقاً (ALREADY_EXISTS).');
      }
      if (restStatus === 'FAILED_PRECONDITION') {
        throw new FirestoreTransactionPreconditionError('FAILED_PRECONDITION', 'تعذر تنفيذ التحديث لعدم تحقق شرط التزامن أو الوجود.');
      }

      if (commitRes.status === 409 || restStatus === 'ABORTED') {
        if (attempt < maxAttempts) {
          const backoffMs = 20 * attempt + Math.floor(Math.random() * 40);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw new FirestoreTransactionConflictError('تعذر إتمام العملية بسبب تضارب متزامن متكرر، يرجى المحاولة مجدداً.');
      }

      throw new Error(`Firestore TX commit failed (${commitRes.status}): ${errTxt.slice(0, 200)}`);
    } catch (err: any) {
      if (shouldRollback) {
        await fetch(`${docsBase}:rollback`, {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction: txId }),
          signal: AbortSignal.timeout(5000)
        }).catch(() => null);
      }

      if (err instanceof FirestoreTransactionConflictError && attempt < maxAttempts) {
        const backoffMs = 20 * attempt + Math.floor(Math.random() * 40);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }

      throw err;
    }
  }

  throw new FirestoreTransactionConflictError('تجاوزت المعاملة الحد الأقصى لمحاولات التزامن.');
}

