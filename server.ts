import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore/lite';
import { SUPER_ADMIN_EMAIL } from './src/lib/constants.js';
import { isValidMakkahDeliveryDate, validateAndFormatSaudiPhone } from './src/lib/dateUtils.js';
import { parseDirectItemRoute } from './src/lib/shareLinks.js';
import {
  mergePackageCustomizations,
  mergeProductDiscountSchedule,
  resolveProductDiscount,
  resolveSizeOptionDiscount,
  roundCurrency
} from './src/lib/discountUtils.js';
import {
  buildCustomerReplyEmail,
  buildNewTicketAdminEmail,
  createSupportTicketInFirestore,
  getSupportTicketAsStaff,
  handleSupportChat,
  injectOpenGraphIntoHtml,
  loadStoreSettingsAndSupport,
  resolveItemOpenGraphMeta,
  sendTransactionalEmail,
  updateSupportTicketAsStaff,
  verifyCustomerOrderOwnership,
  verifyReviewerCompletedProductPurchase
} from './src/lib/serverSupport.js';
import {
  MAX_SERVER_REVIEW_IMAGE_BYTES,
  validateReviewImageBuffer
} from './src/lib/serverImageValidation.js';
import type {
  EmailCampaignRecord,
  EmailInboundRecord,
  EmailLogRecord,
  EmailSettings,
  EmailSubscriberRecord,
  EmailTemplateKey,
  EmailTemplateRecord,
  Order,
  Product,
  ProductReview,
  StoreSettings,
  SupportIssueType,
  SupportMessage,
  SupportTicket,
  SupportTicketStatus
} from './src/types/index.js';
import { firebaseServerConfig as firebaseConfig } from './src/lib/firebaseServerConfig.js';
import {
  buildSubscriberDocId,
  escapeEmailHtml,
  sanitizeEmailAddress,
  sanitizeEmailHtml,
  sanitizeHeaderText,
  stripHtmlToText
} from './src/lib/emailSanitizer.js';
import {
  buildManualOrCampaignEmail,
  buildTemplatedEmail,
  DEFAULT_EMAIL_TEMPLATES,
  FLORA_OFFICIAL_SITE
} from './src/lib/emailTemplates.js';
import {
  buildSignedUnsubscribeUrl,
  checkEmailRateLimit,
  computeEmailOverviewStats,
  createOfficialResendTransport,
  DEFAULT_EMAIL_SETTINGS,
  dispatchEmailWithCenter,
  executeMarketingCampaign,
  hashIdempotencyDocId,
  loadEmailSettingsServer,
  loadEmailTemplateServer,
  processEmailQueueBatch,
  processResendWebhookEvent,
  redactSensitiveError,
  resolveRuntimeEnvSummary,
  triggerNewReviewAdminNotification,
  triggerOrderCreatedEmails,
  triggerOrderStatusChangeEmails,
  triggerProductStockAlerts,
  triggerSupportTicketCreatedCustomerEmail,
  triggerWelcomeEmail,
  verifyUnsubscribeToken,
  WebhookVerificationError,
  writeEmailAuditLog
} from './src/lib/serverEmailService.js';
import {
  getFirestoreDocServer,
  hasServerFirestorePrivilege,
  listFirestoreCollectionServer,
  patchFirestoreDocServer,
  setFirestoreDocServer,
  type ServerAuthContext
} from './src/lib/serverFirestoreAdmin.js';

let dbInstance: Firestore | null = null;
try {
  if (firebaseConfig.projectId) {
    const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();
    dbInstance = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId || '(default)');
  }
} catch (initErr) {
  console.error(
    '[server] Deferred Firebase client initialization warning:',
    initErr instanceof Error ? initErr.message : initErr
  );
}

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
const PORT = process.env.PORT || 3000;

const jsonBody1mb = express.json({ limit: '1mb' });
const jsonBody8mb = express.json({ limit: '8mb' });
const rawWebhook2mb = express.raw({ type: 'application/json', limit: '2mb' });
app.use((req, res, next) => {
  if (req.path === '/api/email/webhook') {
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      return next();
    }
    return rawWebhook2mb(req, res, next);
  }
  if (req.path.startsWith('/api/reviews/')) {
    return jsonBody8mb(req, res, next);
  }
  return jsonBody1mb(req, res, next);
});
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

// ==========================================
// Server-Side Cryptographic Firebase Auth Verification
// ==========================================
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;
let googleClockOffsetMs = 0;
let inFlightCertsPromise: Promise<Record<string, string>> | null = null;

function updateGoogleClockOffsetFromResponse(response: Response) {
  const dateHeader = response.headers.get('date');
  if (!dateHeader) return;
  const googleTimeMs = Date.parse(dateHeader);
  if (Number.isFinite(googleTimeMs)) {
    googleClockOffsetMs = googleTimeMs - Date.now();
  }
}

function getTrustedNowSec(): number {
  // Only apply Google HTTPS Date offset if local system clock drifts > 60s from Google's signed TLS response
  const effectiveMs =
    Math.abs(googleClockOffsetMs) > 60_000 ? Date.now() + googleClockOffsetMs : Date.now();
  return Math.floor(effectiveMs / 1000);
}

class TokenVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenVerificationError';
  }
}

class UpstreamServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamServiceError';
  }
}

function getServerFirestore(): Firestore {
  if (dbInstance) return dbInstance;
  if (!firebaseConfig.projectId) {
    throw new UpstreamServiceError('إعدادات مشروع Firebase غير متوفرة على الخادم.');
  }
  const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();
  dbInstance = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId || '(default)');
  return dbInstance;
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  if (inFlightCertsPromise && !forceRefresh) {
    return inFlightCertsPromise;
  }

  const fetchTask = (async () => {
    let response: Response;
    try {
      response = await fetch(FIREBASE_CERTS_URL, {
        signal: AbortSignal.timeout(8000)
      });
    } catch (err: any) {
      throw new UpstreamServiceError(
        `تعذر الاتصال بخدمة شهادات التحقق من Google: ${err?.message || 'network error'}`
      );
    }

    if (!response.ok) {
      throw new UpstreamServiceError(
        `فشل جلب شهادات التحقق العامة من Google (HTTP ${response.status}).`
      );
    }

    updateGoogleClockOffsetFromResponse(response);

    const cacheControl = response.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

    cachedCerts = (await response.json()) as Record<string, string>;
    certsExpiresAt = Date.now() + maxAgeSec * 1000;
    return cachedCerts;
  })();

  inFlightCertsPromise = fetchTask;
  try {
    return await fetchTask;
  } finally {
    if (inFlightCertsPromise === fetchTask) {
      inFlightCertsPromise = null;
    }
  }
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, 'base64');
}

interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new TokenVerificationError('Missing Firebase ID token.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new TokenVerificationError('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: any;
  let payload: any;
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));
  } catch {
    throw new TokenVerificationError('Malformed Firebase ID token payload.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new TokenVerificationError('Unsupported Firebase ID token algorithm.');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    // Handle Google signing key rotation seamlessly by refreshing public certs once
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new TokenVerificationError('Firebase ID token signing key is unknown or expired.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureValid = verifier.verify(certPem, decodeBase64Url(signatureB64));
  if (!signatureValid) {
    throw new TokenVerificationError('Invalid Firebase ID token signature.');
  }

  const projectId = firebaseConfig.projectId;
  if (!projectId) {
    throw new UpstreamServiceError('إعدادات مشروع Firebase غير متوفرة على الخادم.');
  }
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) {
    throw new TokenVerificationError('Firebase ID token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new TokenVerificationError('Firebase ID token issuer mismatch.');
  }

  let nowSec = getTrustedNowSec();
  if (
    typeof payload.exp !== 'number' ||
    typeof payload.iat !== 'number' ||
    payload.exp <= nowSec ||
    payload.iat > nowSec + 300
  ) {
    // Re-sync trusted Google HTTPS clock once in case cached certs header is stale
    await getFirebasePublicCerts(true).catch(() => null);
    nowSec = getTrustedNowSec();
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new TokenVerificationError('Firebase ID token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new TokenVerificationError('Firebase ID token issued-at timestamp is invalid.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
    throw new TokenVerificationError('Firebase ID token subject (uid) is missing.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true
  };
}

function extractBearerToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice('Bearer '.length).trim() || null;
}

async function fetchUserProfileWithToken(
  idToken: string,
  uid: string
): Promise<{ role?: string; status?: string } | null> {
  const projectId = firebaseConfig.projectId;
  if (!projectId) {
    throw new UpstreamServiceError('إعدادات مشروع Firebase غير متوفرة على الخادم.');
  }
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8000)
    });
  } catch (err: any) {
    throw new UpstreamServiceError(
      `تعذر الاتصال بقاعدة بيانات Firestore للتحقق من الصلاحيات: ${err?.message || 'network error'}`
    );
  }

  if (res.status === 404) {
    return null;
  }

  if (res.status === 401) {
    throw new TokenVerificationError('جلسة Firebase Auth مرفوضة أو منتهية لدى Firestore (401).');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new UpstreamServiceError(
      `Firestore user profile lookup failed (${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const docJson = (await res.json()) as {
    fields?: {
      role?: { stringValue?: string };
      status?: { stringValue?: string };
    };
  };

  return {
    role: docJson.fields?.role?.stringValue?.trim().toLowerCase(),
    status: docJson.fields?.status?.stringValue?.trim().toLowerCase()
  };
}

async function verifyStaffAuthorization(
  idToken: string
): Promise<{ authorized: boolean; uid: string; email?: string; role: string; source: string }> {
  const decoded = await verifyFirebaseIdToken(idToken);

  if (
    decoded.emailVerified &&
    decoded.email &&
    decoded.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
  ) {
    return {
      authorized: true,
      uid: decoded.uid,
      email: decoded.email,
      role: 'owner',
      source: 'super_admin_email'
    };
  }

  const profile = await fetchUserProfileWithToken(idToken, decoded.uid);
  const profileStatus = profile?.status || 'active';

  if (profileStatus === 'suspended') {
    return {
      authorized: false,
      uid: decoded.uid,
      email: decoded.email,
      role: profile?.role || 'customer',
      source: 'suspended_profile'
    };
  }

  const role = profile?.role || 'customer';
  const isValidStaffRole = Boolean(profile && ['owner', 'admin', 'employee'].includes(role));

  return {
    authorized: isValidStaffRole,
    uid: decoded.uid,
    email: decoded.email,
    role,
    source: profile ? 'firestore_user_doc' : 'no_profile'
  };
}

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'flora-faten-api',
    runtime: 'node',
    nodeVersion: process.version,
    firebaseConfigured: Boolean(firebaseConfig.projectId),
    firebaseConnection: dbInstance
      ? 'initialized'
      : firebaseConfig.projectId
      ? 'configured'
      : 'unconfigured',
    timestamp: new Date().toISOString()
  });
});

// Server-Side Staff Role Verification Endpoint
app.post('/api/admin/verify', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      console.warn('[POST /api/admin/verify] 401 missing bearer token');
      return res.status(401).json({
        success: false,
        authorized: false,
        code: 'MISSING_TOKEN',
        error: 'يرجى تسجيل الدخول بحساب مصرح له.'
      });
    }

    const result = await verifyStaffAuthorization(token);
    if (!result.authorized) {
      console.warn(
        `[POST /api/admin/verify] 403 not staff uid=${result.uid.slice(0, 8)}... role=${result.role} source=${result.source}`
      );
      return res.status(403).json({
        success: false,
        authorized: false,
        code: 'FORBIDDEN_NOT_STAFF',
        role: result.role,
        error: 'عذراً، هذا الحساب لا يملك صلاحيات الوصول إلى لوحة التحكم الإدارية.'
      });
    }

    console.info(
      `[POST /api/admin/verify] 200 authorized uid=${result.uid.slice(0, 8)}... role=${result.role} source=${result.source}`
    );
    return res.status(200).json({
      success: true,
      authorized: true,
      uid: result.uid,
      email: result.email,
      role: result.role,
      source: result.source
    });
  } catch (error: any) {
    const msg = error?.message || 'فشل التحقق من الجلسة.';
    if (error instanceof TokenVerificationError) {
      console.warn(`[POST /api/admin/verify] 401 token error: ${msg}`);
      return res.status(401).json({
        success: false,
        authorized: false,
        code: 'INVALID_TOKEN',
        error: msg
      });
    }
    if (
      error instanceof UpstreamServiceError ||
      msg.includes('Firestore user profile lookup failed')
    ) {
      console.error(`[POST /api/admin/verify] 503 upstream error: ${msg}`);
      return res.status(503).json({
        success: false,
        authorized: false,
        code: 'UPSTREAM_UNAVAILABLE',
        error: msg
      });
    }
    console.error(`[POST /api/admin/verify] 500 internal error: ${msg}`);
    return res.status(500).json({
      success: false,
      authorized: false,
      code: 'INTERNAL_ERROR',
      error: 'حدث خطأ داخلي أثناء التحقق من صلاحيات الإدارة على الخادم.'
    });
  }
});

// ==========================================
// Server-Side Product Review Image & Purchase Security Endpoints
// ==========================================
app.post('/api/reviews/verify-image', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'يرجى تسجيل الدخول بحسابك أولاً للتحقق من الصور.'
      });
    }

    await verifyFirebaseIdToken(token);

    const rawData = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
    const declaredMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : undefined;
    if (!rawData) {
      return res.status(400).json({
        success: false,
        error: 'بيانات الصورة مفقودة.'
      });
    }

    const base64Body = rawData.includes(',') ? rawData.split(',').pop() || '' : rawData;
    if (!base64Body || !/^[A-Za-z0-9+/=\s]+$/.test(base64Body)) {
      return res.status(400).json({
        success: false,
        error: 'ترميز الصورة المرسل غير صالح.'
      });
    }

    const imageBuffer = Buffer.from(base64Body, 'base64');
    const result = validateReviewImageBuffer(imageBuffer, declaredMime);
    if (!result.valid) {
      return res.status(400).json({
        success: false,
        error: result.error || 'تعذر التحقق من سلامة الصورة على الخادم.'
      });
    }

    return res.status(200).json({
      success: true,
      detectedMime: result.detectedMime,
      width: result.width,
      height: result.height,
      sha256: result.sha256,
      byteLength: result.byteLength
    });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    console.error('[POST /api/reviews/verify-image] error:', error?.message || error);
    return res.status(500).json({
      success: false,
      error: 'تعذر إتمام فحص الصورة على الخادم.'
    });
  }
});

app.post('/api/reviews/verify-staging-image', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.'
      });
    }

    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      return res.status(403).json({
        success: false,
        error: 'هذا الحساب لا يملك صلاحيات اعتماد صور التقييمات.'
      });
    }

    const stagingUrl = typeof req.body?.stagingUrl === 'string' ? req.body.stagingUrl.trim() : '';
    const expectedAuthorUid =
      typeof req.body?.expectedAuthorUid === 'string' ? req.body.expectedAuthorUid.trim() : '';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(expectedAuthorUid)) {
      return res.status(400).json({
        success: false,
        error: 'معرّف صاحب التقييم غير صالح.'
      });
    }

    const bucket = firebaseConfig.storageBucket;
    if (!bucket) {
      return res.status(503).json({
        success: false,
        error: 'إعدادات Firebase Storage غير مكتملة على الخادم.'
      });
    }

    const requiredPrefix = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/reviewUploads%2F${encodeURIComponent(expectedAuthorUid)}%2F`;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(stagingUrl);
    } catch {
      return res.status(400).json({ success: false, error: 'رابط الصورة المؤقتة غير صالح.' });
    }

    if (
      parsedUrl.origin !== 'https://firebasestorage.googleapis.com' ||
      !stagingUrl.startsWith(requiredPrefix) ||
      stagingUrl.includes('..')
    ) {
      return res.status(400).json({
        success: false,
        error: 'مسار الصورة المؤقتة لا يطابق منطقة الحجر الآمنة الخاصة بالعميل.'
      });
    }

    const fetchHeaders: Record<string, string> = {};
    if (!parsedUrl.searchParams.has('token')) {
      fetchHeaders.Authorization = `Firebase ${token}`;
    }

    const storageRes = await fetch(parsedUrl.toString(), {
      headers: fetchHeaders,
      signal: AbortSignal.timeout(10000)
    });

    if (!storageRes.ok) {
      return res.status(400).json({
        success: false,
        error: `تعذر جلب صورة التقييم من منطقة الفحص الخاصة (${storageRes.status}).`
      });
    }

    const contentLengthHeader = Number(storageRes.headers.get('content-length') || 0);
    if (contentLengthHeader > MAX_SERVER_REVIEW_IMAGE_BYTES) {
      return res.status(400).json({
        success: false,
        error: 'حجم الصورة في منطقة الفحص يتجاوز الحد الأقصى المسموح به (5 ميجابايت).'
      });
    }

    const arrayBuf = await storageRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const contentTypeHeader = storageRes.headers.get('content-type') || undefined;
    const validation = validateReviewImageBuffer(buffer, contentTypeHeader);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: validation.error || 'فشل فحص ملف الصورة قبل النشر.'
      });
    }

    return res.status(200).json({
      success: true,
      detectedMime: validation.detectedMime,
      width: validation.width,
      height: validation.height,
      sha256: validation.sha256,
      byteLength: validation.byteLength,
      verifiedBase64: buffer.toString('base64')
    });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error instanceof UpstreamServiceError) {
      return res.status(503).json({ success: false, error: error.message });
    }
    console.error('[POST /api/reviews/verify-staging-image] error:', error?.message || error);
    return res.status(500).json({
      success: false,
      error: 'تعذر فحص الصورة المؤقتة على الخادم.'
    });
  }
});

app.post('/api/reviews/verify-purchase', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'يرجى تسجيل الدخول بحسابك أولاً للتحقق من سجل الشراء.'
      });
    }

    const decoded = await verifyFirebaseIdToken(token);
    const requestedReviewerUid =
      typeof req.body?.reviewerUid === 'string' ? req.body.reviewerUid.trim() : '';
    const targetUid = requestedReviewerUid || decoded.uid;
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid) || !/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
      return res.status(400).json({
        success: false,
        error: 'بيانات المستخدم أو المنتج غير صالحة.'
      });
    }

    if (targetUid !== decoded.uid) {
      const staffAuth = await verifyStaffAuthorization(token);
      if (!staffAuth.authorized) {
        return res.status(403).json({
          success: false,
          error: 'غير مصرح لك بالتحقق من مشتريات مستخدم آخر.'
        });
      }
    }

    const result = await verifyReviewerCompletedProductPurchase(token, targetUid, productId);
    return res.status(200).json({
      success: true,
      verified: result.verified,
      verifiedOrderId: result.verifiedOrderId || null,
      missingItemProductIds: result.missingItemProductIds,
      computedItemProductIds: result.computedItemProductIds
    });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error instanceof UpstreamServiceError) {
      return res.status(503).json({ success: false, error: error.message });
    }
    console.error('[POST /api/reviews/verify-purchase] error:', error?.message || error);
    return res.status(500).json({
      success: false,
      error: 'تعذر التحقق من سجل الشراء الموثّق.'
    });
  }
});

function getConfiguredStorageServiceAccount(): { client_email: string; private_key: string } | null {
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
        private_key: parsed.private_key
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function getGoogleCloudStorageAccessToken(sa: {
  client_email: string;
  private_key: string;
}): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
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
    throw new UpstreamServiceError(`فشل مصادقة حساب الخدمة لـ Storage (${tokenRes.status}).`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new UpstreamServiceError('لم يتم استلام رمز وصول لحساب الخدمة.');
  }
  return tokenJson.access_token;
}

app.post('/api/reviews/promote-image', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.' });
    }
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      return res.status(403).json({ success: false, error: 'هذا الحساب لا يملك صلاحيات اعتماد صور التقييمات.' });
    }

    const sa = getConfiguredStorageServiceAccount();
    if (!sa) {
      return res.status(501).json({
        success: false,
        code: 'STORAGE_SERVICE_ACCOUNT_UNCONFIGURED',
        error: 'بوابة الرفع الخادمية غير مفعلة حالياً (FIREBASE_SERVICE_ACCOUNT_JSON غير مضبوط).'
      });
    }

    const bucket = firebaseConfig.storageBucket;
    if (!bucket) {
      return res.status(503).json({ success: false, error: 'إعدادات Firebase Storage غير مكتملة على الخادم.' });
    }

    const publicPath = typeof req.body?.publicPath === 'string' ? req.body.publicPath.trim() : '';
    const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
    const declaredMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : undefined;

    if (!/^publicReviews\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{8,128}\.(jpg|png|webp)$/.test(publicPath)) {
      return res.status(400).json({ success: false, error: 'مسار نشر الصورة العام غير صالح.' });
    }

    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',').pop() || '' : base64Data;
    if (!cleanBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
      return res.status(400).json({ success: false, error: 'بيانات الصورة غير صالحة.' });
    }

    const imageBuffer = Buffer.from(cleanBase64, 'base64');
    const validation = validateReviewImageBuffer(imageBuffer, declaredMime);
    if (!validation.valid || !validation.detectedMime) {
      return res.status(400).json({ success: false, error: validation.error || 'ملف الصورة غير صالح.' });
    }

    const accessToken = await getGoogleCloudStorageAccessToken(sa);
    const downloadToken = crypto.randomUUID();
    const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(publicPath)}`;

    const uploadRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': validation.detectedMime,
        'X-Goog-Meta-firebaseStorageDownloadTokens': downloadToken
      },
      body: new Uint8Array(imageBuffer),
      signal: AbortSignal.timeout(15000)
    });

    if (!uploadRes.ok) {
      const errTxt = await uploadRes.text().catch(() => '');
      return res.status(502).json({
        success: false,
        error: `تعذر رفع الصورة المعتمدة عبر الخادم (${uploadRes.status}): ${errTxt.slice(0, 180)}`
      });
    }

    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(publicPath)}?alt=media&token=${encodeURIComponent(downloadToken)}`;
    return res.status(200).json({
      success: true,
      publicUrl,
      objectPath: publicPath
    });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error instanceof UpstreamServiceError) {
      return res.status(503).json({ success: false, error: error.message });
    }
    console.error('[POST /api/reviews/promote-image] error:', error?.message || error);
    return res.status(500).json({ success: false, error: 'تعذر نشر صورة التقييم عبر الخادم.' });
  }
});

app.post('/api/reviews/delete-storage-objects', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.' });
    }
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      return res.status(403).json({ success: false, error: 'هذا الحساب لا يملك صلاحيات حذف صور التقييمات.' });
    }

    const sa = getConfiguredStorageServiceAccount();
    if (!sa) {
      return res.status(501).json({
        success: false,
        code: 'STORAGE_SERVICE_ACCOUNT_UNCONFIGURED',
        error: 'بوابة الحذف الخادمية غير مفعلة حالياً.'
      });
    }

    const bucket = firebaseConfig.storageBucket;
    if (!bucket) {
      return res.status(503).json({ success: false, error: 'إعدادات Firebase Storage غير مكتملة على الخادم.' });
    }

    const paths = Array.isArray(req.body?.paths)
      ? req.body.paths
          .filter((p: unknown): p is string => typeof p === 'string')
          .map((p: string) => p.trim())
          .filter(
            (p: string) =>
              (p.startsWith('reviewUploads/') || p.startsWith('publicReviews/')) &&
              !p.includes('..')
          )
          .slice(0, 12)
      : [];

    if (paths.length === 0) {
      return res.status(200).json({ success: true, deleted: 0 });
    }

    const accessToken = await getGoogleCloudStorageAccessToken(sa);
    let deleted = 0;
    for (const objPath of paths) {
      const delUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objPath)}`;
      const delRes = await fetch(delUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8000)
      });
      if (delRes.ok || delRes.status === 404) {
        deleted += 1;
      }
    }

    return res.status(200).json({ success: true, deleted });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error instanceof UpstreamServiceError) {
      return res.status(503).json({ success: false, error: error.message });
    }
    console.error('[POST /api/reviews/delete-storage-objects] error:', error?.message || error);
    return res.status(500).json({ success: false, error: 'تعذر حذف كائنات التخزين عبر الخادم.' });
  }
});

// Trusted Server-Side Order Creation & Atomic Inventory / Package Deduction
app.post('/api/orders/create', async (req, res) => {
  try {
    const payload = req.body;

    // 0. If userId is supplied, verify caller's Firebase ID Token to prevent spoofing
    let verifiedUid: string | null = null;
    const token = extractBearerToken(req);
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        verifiedUid = decoded.uid;
      } catch {
        return res.status(401).json({
          success: false,
          error: 'جلسة الدخول غير صالحة أو منتهية. يرجى إعادة تسجيل الدخول.'
        });
      }
    }

    if (payload.userId) {
      if (!verifiedUid || verifiedUid !== payload.userId) {
        return res.status(403).json({
          success: false,
          error: 'غير مصرح لك بإنشاء طلب باسم مستخدم آخر.'
        });
      }
    }

    // 1. Strict Makkah delivery validation
    const forbiddenCities = [
      'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
      'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
      'jeddah', 'riyadh', 'dammam', 'taif', 'khobar'
    ];
    const deliveryCity = (payload.deliveryCity || '').toLowerCase();
    const deliveryDistrict = (payload.deliveryDistrict || '').toLowerCase();
    const deliveryAddress = (payload.deliveryAddress || '').toLowerCase();
    const combinedAddress = `${deliveryCity} ${deliveryDistrict} ${deliveryAddress}`;

    const containsForbiddenCity = forbiddenCities.some((city) => combinedAddress.includes(city));
    if (containsForbiddenCity || !deliveryCity.includes('مكة')) {
      return res.status(400).json({
        success: false,
        error: 'خدمة التوصيل لدى متجر فلورا فاتن متاحة حصرياً لجميع أحياء مكة المكرمة دون استثناء. لا يمكن إتمام الطلب لأي مدينة أخرى.'
      });
    }

    // 2. Validate items presence
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'سلة المشتريات فارغة. يرجى إضافة باقات إلى السلة قبل إتمام الطلب.'
      });
    }

    // 3. Validate delivery date in Makkah timezone (2 to 5 days strictly)
    if (!payload.deliveryDate || !isValidMakkahDeliveryDate(payload.deliveryDate)) {
      return res.status(400).json({
        success: false,
        error: 'تاريخ التوصيل المختار غير صالح. وفق سياسة المتجر، يجب أن يكون موعد التوصيل بين يومين إلى 5 أيام من تاريخ الطلب بتوقيت مكة المكرمة.'
      });
    }

    // 4. Fetch store settings for authoritative fee & discount schedule resolution (minOrderAmount default = 20 SAR)
    let minOrderAmount = 20;
    let freeDeliveryThreshold = 300;
    let deliveryFeeDefault = 20;
    let storeCities: any[] = [];
    let productDiscountsMap: Record<string, any> = {};
    let packageCustomizationsMap: Record<string, any> = {};

    const serverDb = getServerFirestore();

    let storeSettingsObj: Partial<StoreSettings> = {};
    try {
      const settingsSnap = await getDoc(doc(serverDb, 'storeSettings', 'general'));
      if (settingsSnap.exists()) {
        const sData = settingsSnap.data();
        storeSettingsObj = sData as Partial<StoreSettings>;
        if (typeof sData.minOrderAmount === 'number') minOrderAmount = sData.minOrderAmount;
        if (typeof sData.freeDeliveryThreshold === 'number') freeDeliveryThreshold = sData.freeDeliveryThreshold;
        if (typeof sData.deliveryFeeDefault === 'number') deliveryFeeDefault = sData.deliveryFeeDefault;
        if (Array.isArray(sData.cities)) storeCities = sData.cities;
        if (sData.productDiscounts && typeof sData.productDiscounts === 'object') {
          productDiscountsMap = sData.productDiscounts;
        }
        if (sData.packageCustomizations && typeof sData.packageCustomizations === 'object') {
          packageCustomizationsMap = sData.packageCustomizations;
        }
      }
    } catch {
      // Use defaults if settings fetch fails
    }

    // 5. Identifiers
    const timestamp = new Date().toISOString();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `FF-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${randomSuffix}`;
    const orderId = payload.customOrderId || `order_${Date.now()}_${randomSuffix}`;

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      return res.status(400).json({
        success: false,
        error: 'معرّف الطلب غير صالح.'
      });
    }

    const orderRef = doc(serverDb, 'orders', orderId);
    let createdOrder: any = null;

    // 6. Execute atomic transaction for idempotency, authoritative pricing, package expansion & stock deduction
    await runTransaction(serverDb, async (transaction) => {
      // A. Idempotency check FIRST
      const existingOrderSnap = await transaction.get(orderRef);
      if (existingOrderSnap.exists()) {
        const existingData = existingOrderSnap.data();
        const isMatchUser = Boolean(verifiedUid && existingData.userId === verifiedUid);
        const isMatchPhone = Boolean(
          !existingData.userId &&
          payload.customerPhone &&
          existingData.customerPhone === payload.customerPhone
        );

        if (!isMatchUser && !isMatchPhone) {
          throw new Error('تعارض في معرّف الطلب (Idempotency Key Conflict). يرجى المحاولة برقم طلب جديد.');
        }

        createdOrder = {
          id: existingData.id,
          orderNumber: existingData.orderNumber,
          status: existingData.status,
          total: existingData.total,
          deliveryDate: existingData.deliveryDate,
          isDuplicate: true
        };
        return;
      }

      // B. Pre-validate line inputs and collect unique Package IDs & Product IDs for reads-before-writes
      const uniquePackageIds = new Set<string>();
      const directProductIds = new Set<string>();

      for (const item of payload.items) {
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          throw new Error('الكمية المطلوبة غير صالحة.');
        }

        if (item.itemType === 'package') {
          const pkgId = item.packageId || item.productId;
          if (!pkgId || typeof pkgId !== 'string') {
            throw new Error('بيانات الباقة في السلة غير صالحة.');
          }
          uniquePackageIds.add(pkgId);
        } else {
          if (!item.productId || typeof item.productId !== 'string') {
            throw new Error('بيانات المنتج في السلة غير صالحة.');
          }
          directProductIds.add(item.productId);
        }
      }

      // C. Read all referenced Packages
      const packageMap = new Map<string, any>();
      for (const pkgId of uniquePackageIds) {
        const pkgRef = doc(serverDb, 'packages', pkgId);
        const pkgSnap = await transaction.get(pkgRef);
        if (!pkgSnap.exists()) {
          throw new Error(`عذراً، الباقة المطلوبة لم تعد متاحة في المتجر.`);
        }
        const rawPkgData = pkgSnap.data();
        if (rawPkgData.isActive !== true) {
          throw new Error(`عذراً، الباقة "${rawPkgData.name}" غير متاحة حالياً للطلب.`);
        }
        if (!Array.isArray(rawPkgData.items) || rawPkgData.items.length === 0) {
          throw new Error(`بيانات مكونات الباقة "${rawPkgData.name}" غير مكتملة.`);
        }
        const pkgData = mergePackageCustomizations(
          { ...rawPkgData, id: pkgId } as any,
          packageCustomizationsMap
        );
        packageMap.set(pkgId, pkgData);
        for (const comp of pkgData.items) {
          if (!comp.productId || !comp.quantity || comp.quantity <= 0) {
            throw new Error(`مكون غير صالح داخل الباقة "${pkgData.name}".`);
          }
          directProductIds.add(comp.productId);
        }
      }

      // D. Read all unique Products (individual + package components) in one pass
      const productMap = new Map<string, { ref: any; data: any }>();
      for (const prodId of directProductIds) {
        const prodRef = doc(serverDb, 'products', prodId);
        const prodSnap = await transaction.get(prodRef);
        if (!prodSnap.exists()) {
          throw new Error(`المنتج "${prodId}" لم يعد متاحاً في المتجر.`);
        }
        const rawProdData = prodSnap.data();
        if (rawProdData.isActive === false) {
          throw new Error(`عذراً، المنتج "${rawProdData.name}" مخفي أو غير متاح حالياً.`);
        }
        const prodData = mergeProductDiscountSchedule(
          { ...rawProdData, id: prodId } as any,
          productDiscountsMap
        );
        productMap.set(prodId, { ref: prodRef, data: prodData });
      }

      // E. Read coupon doc BEFORE any writes (if supplied)
      let couponSnap: any = null;
      let couponRef: any = null;
      if (payload.couponCode && typeof payload.couponCode === 'string') {
        couponRef = doc(serverDb, 'coupons', payload.couponCode.trim().toUpperCase());
        couponSnap = await transaction.get(couponRef);
      }

      // F. Aggregate demand across ALL direct items & package expansions + compute authoritative subtotal
      interface ProductDemand {
        totalQty: number;
        colorQty: Record<string, number>;
      }
      const demandByProduct = new Map<string, ProductDemand>();

      const addDemand = (productId: string, qty: number, colorId?: string) => {
        const entry = demandByProduct.get(productId) || { totalQty: 0, colorQty: {} };
        entry.totalQty += qty;
        if (colorId) {
          entry.colorQty[colorId] = (entry.colorQty[colorId] || 0) + qty;
        }
        demandByProduct.set(productId, entry);
      };

      let verifiedSubtotal = 0;
      const verifiedItems: any[] = [];

      for (const item of payload.items) {
        const qty = Number(item.quantity);

        if (item.itemType === 'package') {
          const pkgId = item.packageId || item.productId;
          const pkgData = packageMap.get(pkgId);
          const pkgBasePrice = Number(pkgData.price);
          const pkgBaseOrig =
            typeof pkgData.originalPrice === 'number' && pkgData.originalPrice > pkgBasePrice
              ? Number(pkgData.originalPrice)
              : null;

          let verifiedSize: any = null;
          if (item.selectedSize) {
            const matchSize = (pkgData.sizes || []).find(
              (s: any) => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name
            );
            if (matchSize) {
              verifiedSize = {
                id: matchSize.id,
                name: matchSize.name,
                ...(matchSize.capacity ? { capacity: matchSize.capacity } : {}),
                ...(typeof matchSize.price === 'number' && matchSize.price > 0 ? { price: matchSize.price } : {}),
                ...(typeof matchSize.originalPrice === 'number' && matchSize.originalPrice > 0
                  ? { originalPrice: matchSize.originalPrice }
                  : {}),
                priceDelta: typeof matchSize.priceDelta === 'number' ? Math.max(0, matchSize.priceDelta) : 0
              };
            }
          }

          const verifiedAddons: any[] = [];
          let addonsDelta = 0;
          if (Array.isArray(item.selectedAddons)) {
            for (const a of item.selectedAddons) {
              const matchAddon = (pkgData.addons || []).find(
                (addon: any) => addon.id === a.id || addon.name === a.name
              );
              if (matchAddon) {
                const addonPrice = typeof matchAddon.price === 'number' ? Math.max(0, matchAddon.price) : 0;
                verifiedAddons.push({
                  id: matchAddon.id,
                  name: matchAddon.name,
                  price: addonPrice,
                  icon: matchAddon.icon || ''
                });
                addonsDelta += addonPrice;
              }
            }
          }

          const sizePricing = resolveSizeOptionDiscount(pkgBasePrice, pkgBaseOrig, verifiedSize);
          const verifiedUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
          const verifiedOriginalPrice =
            sizePricing.originalPrice !== null
              ? roundCurrency(sizePricing.originalPrice + addonsDelta)
              : undefined;
          const itemTotal = roundCurrency(verifiedUnitPrice * qty);
          verifiedSubtotal = roundCurrency(verifiedSubtotal + itemTotal);

          const contentsSnapshot: any[] = [];
          for (const comp of pkgData.items) {
            const compEntry = productMap.get(comp.productId)!;
            const compData = compEntry.data;
            const totalDeducted = Number(comp.quantity) * qty;

            // Validate selected color on component if specified
            let verifiedCompColorName = comp.colorName;
            if (comp.colorId) {
              const colorsList = Array.isArray(compData.colors) ? compData.colors : [];
              const matchedColor = colorsList.find((c: any) => c.id === comp.colorId);
              if (!matchedColor || matchedColor.isActive === false) {
                throw new Error(
                  `عذراً، اللون المحدد ضمن باقة "${pkgData.name}" للمنتج "${compData.name}" غير متاح حالياً.`
                );
              }
              verifiedCompColorName = matchedColor.name;
            }

            addDemand(comp.productId, totalDeducted, comp.colorId);

            contentsSnapshot.push({
              productId: comp.productId,
              productName: compData.name,
              ...(comp.colorId ? { colorId: comp.colorId } : {}),
              ...(verifiedCompColorName ? { colorName: verifiedCompColorName } : {}),
              quantityPerPackage: Number(comp.quantity),
              totalQuantityDeducted: totalDeducted
            });
          }

          verifiedItems.push({
            itemType: 'package',
            productId: pkgId,
            packageId: pkgId,
            name: pkgData.name,
            image: pkgData.image || '',
            quantity: qty,
            unitPrice: verifiedUnitPrice,
            ...(verifiedOriginalPrice !== undefined ? { originalPrice: verifiedOriginalPrice } : {}),
            itemTotal,
            packageContentsSnapshot: contentsSnapshot,
            ...(verifiedSize ? { selectedSize: verifiedSize } : {}),
            selectedAddons: verifiedAddons,
            customRibbonText: item.customRibbonText || ''
          });
        } else {
          const prodEntry = productMap.get(item.productId)!;
          const prodData = prodEntry.data;

          // Authoritative color verification if product defines colors or item selected a color
          let verifiedColor: any = null;
          const productColors = Array.isArray(prodData.colors) ? prodData.colors : [];
          if (item.selectedColor?.id || item.selectedColor?.name) {
            const matchedColor = productColors.find(
              (c: any) =>
                (item.selectedColor.id && c.id === item.selectedColor.id) ||
                (item.selectedColor.name && c.name === item.selectedColor.name)
            );
            if (!matchedColor || matchedColor.isActive === false) {
              throw new Error(`عذراً، اللون المختار للمنتج "${prodData.name}" غير متاح حالياً.`);
            }
            verifiedColor = {
              id: matchedColor.id,
              name: matchedColor.name,
              ...(matchedColor.hex ? { hex: matchedColor.hex } : {})
            };
          } else if (productColors.length > 0) {
            throw new Error(`يرجى اختيار لون المنتج "${prodData.name}" قبل إتمام الطلب.`);
          }

          addDemand(item.productId, qty, verifiedColor?.id);

          const resolvedDiscount = resolveProductDiscount(prodData);

          // Authoritative size pricing (supports explicit size price + before-discount price OR legacy priceDelta)
          let verifiedSize: any = null;
          if (item.selectedSize) {
            const matchSize = (prodData.sizes || []).find(
              (s: any) => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name
            );
            if (matchSize) {
              verifiedSize = {
                id: matchSize.id,
                name: matchSize.name,
                ...(matchSize.capacity ? { capacity: matchSize.capacity } : {}),
                ...(typeof matchSize.price === 'number' && matchSize.price > 0 ? { price: matchSize.price } : {}),
                ...(typeof matchSize.originalPrice === 'number' && matchSize.originalPrice > 0
                  ? { originalPrice: matchSize.originalPrice }
                  : {}),
                priceDelta: typeof matchSize.priceDelta === 'number' ? Math.max(0, matchSize.priceDelta) : 0
              };
            }
          }

          // Authoritative addons pricing (strictly limited to product's enabled addons)
          const verifiedAddons: any[] = [];
          let addonsDelta = 0;
          if (Array.isArray(item.selectedAddons)) {
            for (const a of item.selectedAddons) {
              const matchAddon = (prodData.addons || []).find(
                (addon: any) => addon.id === a.id || addon.name === a.name
              );
              if (matchAddon) {
                const addonPrice = typeof matchAddon.price === 'number' ? Math.max(0, matchAddon.price) : 0;
                verifiedAddons.push({
                  id: matchAddon.id,
                  name: matchAddon.name,
                  price: addonPrice,
                  icon: matchAddon.icon || ''
                });
                addonsDelta += addonPrice;
              }
            }
          }

          const sizePricing = resolveSizeOptionDiscount(
            resolvedDiscount.currentPrice,
            resolvedDiscount.originalPrice,
            verifiedSize
          );
          const verifiedUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
          const verifiedOriginalPrice =
            sizePricing.originalPrice !== null
              ? roundCurrency(sizePricing.originalPrice + addonsDelta)
              : undefined;
          const itemTotal = roundCurrency(verifiedUnitPrice * qty);
          verifiedSubtotal = roundCurrency(verifiedSubtotal + itemTotal);

          verifiedItems.push({
            itemType: 'product',
            productId: item.productId,
            name: prodData.name,
            image: prodData.image || '',
            quantity: qty,
            unitPrice: verifiedUnitPrice,
            ...(verifiedOriginalPrice !== undefined ? { originalPrice: verifiedOriginalPrice } : {}),
            itemTotal,
            ...(verifiedSize ? { selectedSize: verifiedSize } : {}),
            ...(verifiedColor ? { selectedColor: verifiedColor } : {}),
            selectedAddons: verifiedAddons,
            customRibbonText: item.customRibbonText || ''
          });
        }
      }

      // G. Verify total stock & per-color stock for EVERY product before any write
      const productStockUpdates: { ref: any; newStock?: number; newColors?: any[] }[] = [];

      for (const [prodId, demand] of demandByProduct.entries()) {
        const { ref: prodRef, data: prodData } = productMap.get(prodId)!;
        const currentStock = prodData.stock;

        if (typeof currentStock === 'number' && currentStock < demand.totalQty) {
          throw new Error(
            `عذراً، الكمية المطلوبة من "${prodData.name}" تتجاوز المخزون المتاح (${currentStock} متبقي).`
          );
        }

        let updatedColors: any[] | undefined = undefined;
        if (Array.isArray(prodData.colors) && prodData.colors.length > 0 && Object.keys(demand.colorQty).length > 0) {
          updatedColors = prodData.colors.map((c: any) => {
            const neededForColor = demand.colorQty[c.id] || 0;
            if (neededForColor > 0) {
              const availColorStock = typeof c.stock === 'number' ? c.stock : 0;
              if (availColorStock < neededForColor) {
                throw new Error(
                  `عذراً، نفدت الكمية المطلوبة للون "${c.name}" من منتج "${prodData.name}" (المتاح: ${availColorStock}).`
                );
              }
              return { ...c, stock: Math.max(0, availColorStock - neededForColor) };
            }
            return c;
          });
        }

        productStockUpdates.push({
          ref: prodRef,
          newStock: typeof currentStock === 'number' ? Math.max(0, currentStock - demand.totalQty) : undefined,
          newColors: updatedColors
        });
      }

      // H. Authoritative discount calculation & coupon update prep
      let verifiedDiscount = 0;
      let shouldUpdateCoupon = false;
      let couponNextCount = 0;

      if (couponSnap && couponSnap.exists()) {
        const cData = couponSnap.data();
        const notExpired = !cData.expiresAt || new Date(cData.expiresAt) >= new Date();
        if (
          cData.isActive !== false &&
          notExpired &&
          (!cData.minOrderAmount || verifiedSubtotal >= cData.minOrderAmount)
        ) {
          if (cData.discountType === 'percentage') {
            verifiedDiscount = Math.round((verifiedSubtotal * cData.discountValue) / 100);
          } else {
            verifiedDiscount = cData.discountValue;
          }
          shouldUpdateCoupon = true;
          couponNextCount = (cData.usageCount || 0) + 1;
        }
      }

      const netProductsAmount = Math.max(0, verifiedSubtotal - verifiedDiscount);

      // I. Enforce authoritative minimum order amount (default 20 SAR)
      if (netProductsAmount < minOrderAmount) {
        throw new Error(
          `الحد الأدنى لقيمة المنتجات بعد الخصم هو ${minOrderAmount} ر.س. القيمة الحالية للمنتجات هي ${netProductsAmount} ر.س.`
        );
      }

      // J. Authoritative delivery fee (free if >= 300 SAR)
      const matchedCity = storeCities.find((c: any) => c.name === payload.deliveryCity);
      const rawDeliveryFee =
        matchedCity && typeof matchedCity.fee === 'number' ? matchedCity.fee : deliveryFeeDefault;
      const isFreeDelivery = netProductsAmount >= freeDeliveryThreshold;
      const verifiedDeliveryFee = isFreeDelivery ? 0 : rawDeliveryFee;

      // K. Inclusive 15% Saudi VAT extraction: Gross * 15 / 115
      const verifiedTax = Math.round(((netProductsAmount * 15) / 115) * 100) / 100;
      const verifiedTotal = netProductsAmount + verifiedDeliveryFee;

      // L. Apply all atomic writes (after all reads have completed!)
      for (const update of productStockUpdates) {
        const updateFields: Record<string, any> = {
          lastOrderId: orderId,
          updatedAt: timestamp
        };
        if (typeof update.newStock === 'number') {
          updateFields.stock = update.newStock;
        }
        if (update.newColors) {
          updateFields.colors = update.newColors;
        }
        transaction.update(update.ref, updateFields);
      }

      if (shouldUpdateCoupon && couponRef) {
        transaction.update(couponRef, {
          usageCount: couponNextCount,
          lastOrderId: orderId,
          updatedAt: timestamp
        });
      }

      const itemProductIds = Array.from(
        new Set([...Array.from(directProductIds), ...Array.from(uniquePackageIds)])
      ).slice(0, 200);

      const finalOrder = {
        id: orderId,
        orderNumber,
        userId: verifiedUid || null,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        customerEmail: payload.customerEmail || '',
        isGift: Boolean(payload.isGift),
        recipientName: payload.recipientName || '',
        recipientPhone: payload.recipientPhone || '',
        deliveryCity: payload.deliveryCity,
        deliveryDistrict: payload.deliveryDistrict,
        deliveryAddress: payload.deliveryAddress,
        deliveryDate: payload.deliveryDate,
        deliveryTimeSlot: payload.deliveryTimeSlot || '',
        giftCardMessage: payload.giftCardMessage || '',
        giftSenderName: payload.giftSenderName || '',
        surpriseRecipient: Boolean(payload.surpriseRecipient),
        items: verifiedItems,
        itemProductIds,
        subtotal: verifiedSubtotal,
        deliveryFee: verifiedDeliveryFee,
        discountAmount: verifiedDiscount,
        couponCode: payload.couponCode || null,
        tax: verifiedTax,
        total: verifiedTotal,
        status: 'new',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        createdAt: timestamp,
        updatedAt: timestamp
      };

      transaction.set(orderRef, finalOrder);
      createdOrder = finalOrder;
    });

    // Non-blocking order confirmation + admin alert via Flora Faten Email Center
    if (createdOrder && !createdOrder.isDuplicate) {
      try {
        const siteOrigin = process.env.APP_URL || extractSafeRequestOrigin(req);
        const authCtx: ServerAuthContext | undefined = token ? { userIdToken: token } : undefined;
        await triggerOrderCreatedEmails({
          order: createdOrder as Order,
          settings: storeSettingsObj,
          siteOrigin,
          authCtx
        });
      } catch (emailErr: any) {
        console.warn('[POST /api/orders/create] Non-blocking email dispatch warning:', emailErr?.message || emailErr);
      }
    }

    return res.status(200).json({
      success: true,
      order: createdOrder
    });
  } catch (error: any) {
    console.error('Order creation error:', error);
    return res.status(400).json({
      success: false,
      error: error.message || 'حدث خطأ أثناء معالجة الطلب.'
    });
  }
});

// ==========================================
// Customer Service AI Assistant & Support Ticket Endpoints
// ==========================================
const ALLOWED_ISSUE_TYPES: SupportIssueType[] = [
  'order_issue',
  'delivery_delay',
  'product_issue',
  'payment_issue',
  'website_issue',
  'other'
];

function validateSupportAttachmentUrl(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new Error('صيغة المرفق غير صالحة.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 680000) {
    throw new Error('حجم الصورة المرفقة كبير جداً (الحد الأقصى 650 كيلوبايت).');
  }
  if (/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new Error('نوع المرفق غير مدعوم. يُسمح فقط بصور JPEG أو PNG أو WebP.');
}

function buildTrustedAdminTicketUrl(req: express.Request, ticketId: string): string {
  const configuredOrigin = process.env.APP_URL?.trim();
  let origin = 'http://localhost:3000';
  if (configuredOrigin && /^https?:\/\/[a-zA-Z0-9.:-]+(\/.*)?$/i.test(configuredOrigin)) {
    origin = configuredOrigin.replace(/\/+$/, '');
  } else {
    const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const proto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : req.protocol || 'http';
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
    if (/^[a-zA-Z0-9.:-]+$/.test(hostHeader)) {
      origin = `${proto}://${hostHeader}`;
    }
  }
  return `${origin}/?tab=admin&adminTab=support&ticketId=${encodeURIComponent(ticketId)}`;
}

// 1. Grounded Gemini AI Customer Service Chat
app.post('/api/support/chat', async (req, res) => {
  try {
    const { message, history, language } = req.body || {};
    if (typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'يرجى كتابة رسالتك قبل الإرسال.'
      });
    }
    if (message.trim().length > 2000) {
      return res.status(400).json({
        success: false,
        error: 'الرسالة طويلة جداً (الحد الأقصى 2000 حرف).'
      });
    }

    const token = extractBearerToken(req);
    let authUser: { uid: string; email?: string; idToken: string } | null = null;
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        authUser = { uid: decoded.uid, email: decoded.email, idToken: token };
      } catch {
        return res.status(401).json({
          success: false,
          error: 'جلسة الدخول غير صالحة أو منتهية. يرجى إعادة تسجيل الدخول.'
        });
      }
    }

    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (h: any) =>
              h &&
              (h.role === 'user' || h.role === 'model') &&
              typeof h.text === 'string' &&
              h.text.trim().length > 0
          )
          .slice(-10)
          .map((h: any) => ({ role: h.role as 'user' | 'model', text: h.text }))
      : [];

    const result = await handleSupportChat({
      db: getServerFirestore(),
      message: message.trim(),
      history: safeHistory,
      language: language === 'en' ? 'en' : 'ar',
      authUser
    });

    return res.status(200).json(result);
  } catch (error: any) {
    const msg = error?.message || 'تعذر الاتصال بالمساعد الذكي حالياً.';
    const explicitStatus = typeof error?.statusCode === 'number' ? error.statusCode : null;
    const isUnavailable = explicitStatus === 503 || msg.includes('GEMINI_API_KEY') || msg.includes('متوقف مؤقتاً');
    const httpStatus = explicitStatus || (isUnavailable ? 503 : 500);
    return res.status(httpStatus).json({
      success: false,
      error: msg
    });
  }
});

// 2. Create Support Ticket + Send Server-Side Admin Email Notification
app.post('/api/support/tickets', async (req, res) => {
  try {
    const body = req.body || {};
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const customerEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim() : '';
    const rawPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const issueType: SupportIssueType = ALLOWED_ISSUE_TYPES.includes(body.issueType)
      ? body.issueType
      : 'other';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const orderNumber = typeof body.orderNumber === 'string' && body.orderNumber.trim()
      ? body.orderNumber.trim().slice(0, 64)
      : undefined;

    if (customerName.length < 2 || customerName.length > 150) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || customerEmail.length > 200) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }

    const saudiPhoneCheck = validateAndFormatSaudiPhone(rawPhone);
    const cleanedIntlPhone = rawPhone.replace(/[\s\-()]/g, '');
    const customerPhone = saudiPhoneCheck.isValid
      ? saudiPhoneCheck.formatted
      : /^\+?[0-9]{8,20}$/.test(cleanedIntlPhone)
        ? cleanedIntlPhone
        : '';
    if (!customerPhone) {
      return res.status(400).json({
        success: false,
        error: saudiPhoneCheck.error || 'يرجى إدخال رقم جوال صحيح.'
      });
    }

    if (subject.length < 2 || subject.length > 200) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة عنوان واضح للمشكلة.' });
    }
    if (description.length < 5 || description.length > 5000) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة تفاصيل المشكلة (5 أحرف على الأقل).' });
    }

    let attachmentUrl: string | undefined;
    try {
      attachmentUrl = validateSupportAttachmentUrl(body.attachmentUrl);
    } catch (attachErr: any) {
      return res.status(400).json({ success: false, error: attachErr.message });
    }

    // Verify optional Firebase ID Token & resolve verified order ownership (never leak unowned orders)
    const token = extractBearerToken(req);
    let verifiedUid: string | null = null;
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        verifiedUid = decoded.uid;
      } catch {
        return res.status(401).json({
          success: false,
          error: 'جلسة الدخول غير صالحة أو منتهية. يرجى إعادة تسجيل الدخول.'
        });
      }
    }

    let linkedOrderId: string | undefined;
    if (orderNumber && verifiedUid && token) {
      const ownedOrder = await verifyCustomerOrderOwnership(orderNumber, token, verifiedUid);
      if (ownedOrder) {
        linkedOrderId = ownedOrder.id;
      }
    }

    const nowIso = new Date().toISOString();
    const nowDate = new Date();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const yyyyMM = `${nowDate.getFullYear()}${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
    const ticketId = `tkt_${Date.now()}_${randomSuffix}`;
    const ticketNumber = `TKT-${yyyyMM}-${randomSuffix}`;

    const { supportSettings } = await loadStoreSettingsAndSupport(getServerFirestore());
    const adminRecipientEmail = supportSettings.supportEmail || 'floraf.aten1@gmail.com';
    const adminTicketUrl = buildTrustedAdminTicketUrl(req, ticketId);

    const ticket: SupportTicket = {
      id: ticketId,
      ticketNumber,
      userId: verifiedUid || null,
      customerName,
      customerEmail,
      customerPhone,
      ...(linkedOrderId ? { orderId: linkedOrderId } : {}),
      ...(orderNumber ? { orderNumber } : {}),
      issueType,
      subject,
      description,
      ...(attachmentUrl ? { attachmentUrl } : {}),
      status: 'new',
      messages: [],
      emailNotificationStatus: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const emailContent = buildNewTicketAdminEmail(ticket, adminTicketUrl);
    const emailResult = await sendTransactionalEmail({
      to: adminRecipientEmail,
      replyTo: customerEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text
    });

    ticket.emailNotificationStatus = emailResult.sent ? 'sent' : 'failed';
    ticket.emailProvider = emailResult.provider;
    if (emailResult.sentAt) {
      ticket.lastEmailSentAt = emailResult.sentAt;
    } else if (emailResult.error) {
      ticket.emailNotificationError = emailResult.error.slice(0, 1000);
    }

    await createSupportTicketInFirestore(ticket, verifiedUid && token ? token : null);

    // Non-blocking customer ticket receipt + email center log
    try {
      const siteOrigin = process.env.APP_URL || extractSafeRequestOrigin(req);
      const authCtx: ServerAuthContext | undefined = verifiedUid && token ? { userIdToken: token } : undefined;
      await triggerSupportTicketCreatedCustomerEmail({
        ticket,
        siteOrigin,
        authCtx
      });
    } catch (emailErr: any) {
      console.warn('[POST /api/support/tickets] Non-blocking customer receipt email warning:', emailErr?.message || emailErr);
    }

    return res.status(200).json({
      success: true,
      ticket
    });
  } catch (error: any) {
    console.error('Support ticket creation error:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'حدث خطأ أثناء حفظ تذكرة الدعم الفني.'
    });
  }
});

// 3. Staff Reply to Support Ticket + Customer Email Notification (Staff Only)
app.post('/api/support/tickets/:ticketId/reply', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(ticketId)) {
      return res.status(400).json({ success: false, error: 'معرّف التذكرة غير صالح.' });
    }

    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.' });
    }
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      return res.status(403).json({ success: false, error: 'هذا الحساب لا يملك صلاحيات الرد على تذاكر الدعم.' });
    }

    const replyMessage = typeof req.body?.replyMessage === 'string' ? req.body.replyMessage.trim() : '';
    if (replyMessage.length < 2 || replyMessage.length > 3000) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة نص الرد (حرفين على الأقل).' });
    }

    const nextStatusRaw = req.body?.nextStatus;
    const allowedNextStatuses: SupportTicketStatus[] = ['in_progress', 'replied', 'closed'];
    const nextStatus: SupportTicketStatus = allowedNextStatuses.includes(nextStatusRaw) ? nextStatusRaw : 'replied';

    const existingTicket = await getSupportTicketAsStaff(ticketId, token);
    if (!existingTicket) {
      return res.status(404).json({ success: false, error: 'التذكرة غير موجودة.' });
    }

    const { supportSettings } = await loadStoreSettingsAndSupport(getServerFirestore());
    const staffName =
      typeof req.body?.staffName === 'string' && req.body.staffName.trim()
        ? req.body.staffName.trim().slice(0, 120)
        : staffAuth.email || 'فريق خدمة عملاء Flora Faten';

    const emailContent = buildCustomerReplyEmail({
      ticket: existingTicket,
      replyMessage,
      staffName
    });

    const emailResult = await sendTransactionalEmail({
      to: existingTicket.customerEmail,
      replyTo: supportSettings.supportEmail || undefined,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text
    });

    const nowIso = new Date().toISOString();
    const newMessage: SupportMessage = {
      id: `msg_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
      senderRole: 'staff',
      senderName: staffName,
      message: replyMessage,
      createdAt: nowIso,
      emailSent: emailResult.sent,
      ...(emailResult.error ? { emailError: emailResult.error.slice(0, 500) } : {})
    };

    const updatedMessages = [...(Array.isArray(existingTicket.messages) ? existingTicket.messages : []), newMessage];
    const updatedTicket = await updateSupportTicketAsStaff(
      ticketId,
      {
        messages: updatedMessages,
        status: nextStatus,
        updatedAt: nowIso,
        closedAt: nextStatus === 'closed' ? nowIso : null
      } as Partial<SupportTicket>,
      token
    );

    try {
      const logId = hashIdempotencyDocId(`support-reply:${ticketId}:${newMessage.id}`);
      await setFirestoreDocServer(
        'emailLogs',
        logId,
        {
          id: logId,
          idempotencyKey: `support-reply:${ticketId}:${newMessage.id}`,
          ...(emailResult.messageId ? { resendEmailId: emailResult.messageId } : {}),
          provider: emailResult.provider === 'resend' ? 'resend' : 'none',
          templateKey: 'support_ticket_reply',
          category: 'support',
          priority: 'high',
          toEmail: existingTicket.customerEmail,
          recipientName: existingTicket.customerName,
          fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || 'support@mail.florafaten.store',
          subject: emailContent.subject,
          language: 'ar',
          status: emailResult.sent ? 'sent' : 'failed',
          ticketId,
          ...(emailResult.error ? { errorMessage: redactSensitiveError(emailResult.error) } : {}),
          attempts: 1,
          createdAt: nowIso,
          updatedAt: nowIso
        },
        { userIdToken: token }
      );
    } catch {
      // Non-blocking log persistence
    }

    return res.status(200).json({
      success: true,
      ticket: updatedTicket,
      emailSent: emailResult.sent,
      emailError: emailResult.error || null
    });
  } catch (error: any) {
    console.error('Support ticket reply error:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'حدث خطأ أثناء إرسال الرد.'
    });
  }
});

// 4. Resend Admin Email Notification for a Support Ticket (Staff Only)
app.post('/api/support/tickets/:ticketId/resend-email', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(ticketId)) {
      return res.status(400).json({ success: false, error: 'معرّف التذكرة غير صالح.' });
    }

    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.' });
    }
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      return res.status(403).json({ success: false, error: 'هذا الحساب لا يملك صلاحيات إعادة إرسال الإشعارات.' });
    }

    const existingTicket = await getSupportTicketAsStaff(ticketId, token);
    if (!existingTicket) {
      return res.status(404).json({ success: false, error: 'التذكرة غير موجودة.' });
    }

    const { supportSettings } = await loadStoreSettingsAndSupport(getServerFirestore());
    const adminRecipientEmail = supportSettings.supportEmail || 'floraf.aten1@gmail.com';
    const adminTicketUrl = buildTrustedAdminTicketUrl(req, ticketId);

    const emailContent = buildNewTicketAdminEmail(existingTicket, adminTicketUrl);
    const emailResult = await sendTransactionalEmail({
      to: adminRecipientEmail,
      replyTo: existingTicket.customerEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text
    });

    const nowIso = new Date().toISOString();
    const updatedTicket = await updateSupportTicketAsStaff(
      ticketId,
      {
        emailNotificationStatus: emailResult.sent ? 'sent' : 'failed',
        emailNotificationError: emailResult.sent ? null : (emailResult.error || 'فشل الإرسال').slice(0, 1000),
        emailProvider: emailResult.provider,
        ...(emailResult.sentAt ? { lastEmailSentAt: emailResult.sentAt } : {}),
        updatedAt: nowIso
      } as Partial<SupportTicket>,
      token
    );

    return res.status(200).json({
      success: true,
      ticket: updatedTicket,
      emailSent: emailResult.sent,
      emailError: emailResult.error || null
    });
  } catch (error: any) {
    console.error('Support ticket resend email error:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'حدث خطأ أثناء إعادة إرسال إشعار البريد.'
    });
  }
});

// ==========================================
// Flora Faten Email Center API (Resend + Webhooks + Inbound + Campaigns)
// ==========================================
function getClientIpKey(req: express.Request): string {
  const fwd = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim();
  return fwd || req.ip || 'unknown';
}

async function requireStaffAuth(
  req: express.Request,
  res: express.Response
): Promise<{ token: string; staff: { uid: string; email?: string; role: string } } | null> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ success: false, code: 'MISSING_TOKEN', error: 'يرجى تسجيل الدخول بحساب إداري مصرح له.' });
    return null;
  }
  try {
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) {
      res.status(403).json({ success: false, code: 'FORBIDDEN_NOT_STAFF', error: 'هذا الحساب لا يملك صلاحيات مركز البريد الإلكتروني.' });
      return null;
    }
    return { token, staff: { uid: staffAuth.uid, email: staffAuth.email, role: staffAuth.role } };
  } catch (err: any) {
    if (err instanceof TokenVerificationError) {
      res.status(401).json({ success: false, code: 'INVALID_TOKEN', error: err.message });
      return null;
    }
    if (err instanceof UpstreamServiceError) {
      res.status(503).json({ success: false, code: 'UPSTREAM_UNAVAILABLE', error: err.message });
      return null;
    }
    res.status(500).json({ success: false, code: 'AUTH_ERROR', error: 'تعذر التحقق من صلاحيات الإدارة.' });
    return null;
  }
}

async function loadPublicStoreSettingsFast(): Promise<Partial<StoreSettings>> {
  try {
    const snap = await getDoc(doc(getServerFirestore(), 'storeSettings', 'general'));
    return snap.exists() ? (snap.data() as Partial<StoreSettings>) : {};
  } catch {
    return {};
  }
}

// 1. Resend Webhook Endpoint (Raw body + Svix signature verification)
app.post('/api/email/webhook', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`webhook:${getClientIpKey(req)}`, 120, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({ success: false, error: 'Too many webhook requests' });
    }

    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : typeof req.body === 'string'
      ? req.body
      : '';

    if (!rawBody) {
      return res.status(400).json({ success: false, error: 'Empty webhook payload.' });
    }

    const svixId = String(req.headers['svix-id'] || '').trim();
    const svixTimestamp = String(req.headers['svix-timestamp'] || '').trim();
    const svixSignature = String(req.headers['svix-signature'] || '').trim();

    const result = await processResendWebhookEvent({
      rawBody,
      headers: {
        id: svixId,
        timestamp: svixTimestamp,
        signature: svixSignature
      }
    });

    return res.status(200).json({
      success: true,
      received: true,
      ...result
    });
  } catch (error: any) {
    if (error instanceof WebhookVerificationError) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_WEBHOOK_SIGNATURE',
        error: redactSensitiveError(error.message)
      });
    }
    console.error('[POST /api/email/webhook] error:', redactSensitiveError(error?.message || error));
    return res.status(500).json({
      success: false,
      error: 'تعذر معالجة حدث البريد الوارد.'
    });
  }
});

// 2. Signed Unsubscribe Endpoints (GET + POST)
async function handleUnsubscribeRequest(rawToken: string) {
  const verified = verifyUnsubscribeToken(rawToken);
  if (!verified) {
    return { valid: false as const };
  }
  const nowIso = new Date().toISOString();
  const subId = buildSubscriberDocId(verified.email);
  const existing = await getFirestoreDocServer<EmailSubscriberRecord>('emailSubscribers', subId).catch(() => null);

  const nextDoc: EmailSubscriberRecord = {
    id: subId,
    email: verified.email,
    userId: existing?.userId,
    name: existing?.name,
    language: existing?.language || 'ar',
    marketingOptIn: verified.scope === 'marketing' ? false : existing?.marketingOptIn ?? false,
    unsubscribed: verified.scope === 'marketing' ? true : existing?.unsubscribed ?? false,
    ...(verified.scope === 'marketing' ? { unsubscribedAt: nowIso } : {}),
    suppressedReason: existing?.suppressedReason,
    suppressedAt: existing?.suppressedAt,
    stockAlertProductIds: verified.scope === 'stock_alerts' ? [] : existing?.stockAlertProductIds || [],
    hasCompletedOrder: existing?.hasCompletedOrder ?? false,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  };
  await setFirestoreDocServer('emailSubscribers', subId, nextDoc).catch(() => false);

  const masked = verified.email.replace(/^(.{2})[^@]+(@.*)$/, '$1***$2');
  return {
    valid: true as const,
    emailMasked: masked,
    scope: verified.scope
  };
}

app.get('/api/email/unsubscribe', async (req, res) => {
  const rate = checkEmailRateLimit(`unsub:${getClientIpKey(req)}`, 30, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: 'تم تجاوز حد المحاولات. يرجى المحاولة لاحقاً.' });
  }
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const verified = verifyUnsubscribeToken(token);
  if (!verified) {
    return res.status(400).json({ success: false, error: 'رابط إلغاء الاشتراك غير صالح أو منتهي.' });
  }
  return res.status(200).json({
    success: true,
    emailMasked: verified.email.replace(/^(.{2})[^@]+(@.*)$/, '$1***$2'),
    scope: verified.scope
  });
});

app.post('/api/email/unsubscribe', async (req, res) => {
  const rate = checkEmailRateLimit(`unsub:${getClientIpKey(req)}`, 30, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: 'تم تجاوز حد المحاولات. يرجى المحاولة لاحقاً.' });
  }
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const outcome = await handleUnsubscribeRequest(token);
  if (!outcome.valid) {
    return res.status(400).json({ success: false, error: 'رابط إلغاء الاشتراك غير صالح أو تالف.' });
  }
  return res.status(200).json({
    success: true,
    emailMasked: outcome.emailMasked,
    scope: outcome.scope
  });
});

// 3. Customer Stock Alert Subscription & Email Preferences
app.post('/api/email/stock-alerts/subscribe', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`stock-alert:${getClientIpKey(req)}`, 20, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({ success: false, error: 'تم إرسال عدد كبير من الطلبات. يرجى الانتظار قليلاً.' });
    }

    const email = sanitizeEmailAddress(req.body?.email);
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const language = req.body?.language === 'en' ? 'en' : 'ar';

    if (!email) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
      return res.status(400).json({ success: false, error: 'معرّف المنتج غير صالح.' });
    }

    // Verify product actually exists
    const prodSnap = await getDoc(doc(getServerFirestore(), 'products', productId));
    if (!prodSnap.exists()) {
      return res.status(404).json({ success: false, error: 'المنتج المطلوب غير موجود.' });
    }

    let verifiedUid: string | undefined;
    const token = extractBearerToken(req);
    if (token) {
      const decoded = await verifyFirebaseIdToken(token).catch(() => null);
      if (decoded) verifiedUid = decoded.uid;
    }

    const subId = buildSubscriberDocId(email);
    const existing = await getFirestoreDocServer<EmailSubscriberRecord>('emailSubscribers', subId).catch(() => null);
    const existingProducts = Array.isArray(existing?.stockAlertProductIds) ? existing!.stockAlertProductIds : [];
    const nextProducts = Array.from(new Set([...existingProducts, productId])).slice(0, 50);
    const nowIso = new Date().toISOString();

    await setFirestoreDocServer('emailSubscribers', subId, {
      id: subId,
      email,
      userId: verifiedUid || existing?.userId,
      name: typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : existing?.name,
      language,
      marketingOptIn: existing?.marketingOptIn ?? false,
      unsubscribed: existing?.unsubscribed ?? false,
      suppressedReason: existing?.suppressedReason,
      suppressedAt: existing?.suppressedAt,
      stockAlertProductIds: nextProducts,
      hasCompletedOrder: existing?.hasCompletedOrder ?? false,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    });

    return res.status(200).json({
      success: true,
      message: 'تم تسجيل بريدك الإلكتروني بنجاح، وسنخبرك فور توفر المنتج مجددًا.'
    });
  } catch (error: any) {
    console.error('[POST /api/email/stock-alerts/subscribe] error:', redactSensitiveError(error?.message));
    return res.status(500).json({ success: false, error: 'تعذر حفظ تنبيه التوفر حالياً.' });
  }
});

app.post('/api/email/preferences', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول لتحديث تفضيلات البريد.' });
    }
    const decoded = await verifyFirebaseIdToken(token);
    const userDoc = await getFirestoreDocServer<{ email?: string; name?: string }>(
      'users',
      decoded.uid,
      { userIdToken: token }
    ).catch(() => null);

    const targetEmail = sanitizeEmailAddress(userDoc?.email || decoded.email || req.body?.email);
    if (!targetEmail) {
      return res.status(400).json({ success: false, error: 'لا يوجد بريد إلكتروني مرتبط بالحساب.' });
    }

    const marketingOptIn = Boolean(req.body?.marketingOptIn);
    const language = req.body?.language === 'en' ? 'en' : 'ar';
    const subId = buildSubscriberDocId(targetEmail);
    const nowIso = new Date().toISOString();

    const existing = await getFirestoreDocServer<EmailSubscriberRecord>('emailSubscribers', subId).catch(() => null);
    await setFirestoreDocServer('emailSubscribers', subId, {
      id: subId,
      email: targetEmail,
      userId: decoded.uid,
      name: userDoc?.name || existing?.name,
      language,
      marketingOptIn,
      unsubscribed: !marketingOptIn,
      ...(!marketingOptIn ? { unsubscribedAt: nowIso } : {}),
      suppressedReason: existing?.suppressedReason,
      suppressedAt: existing?.suppressedAt,
      stockAlertProductIds: existing?.stockAlertProductIds || [],
      hasCompletedOrder: existing?.hasCompletedOrder ?? false,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    });

    await patchFirestoreDocServer(
      'users',
      decoded.uid,
      { marketingOptIn, updatedAt: nowIso },
      { userIdToken: token }
    ).catch(() => false);

    return res.status(200).json({ success: true, marketingOptIn });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: 'تعذر تحديث تفضيلات البريد الإلكتروني.' });
  }
});

// 4. Server-Verified Event Triggers
app.post('/api/email/events/welcome', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`welcome:${getClientIpKey(req)}`, 15, 60_000);
    if (!rate.allowed) return res.status(429).json({ success: false, error: 'Rate limit exceeded' });

    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, error: 'Missing token' });

    const decoded = await verifyFirebaseIdToken(token);
    const userDoc = await getFirestoreDocServer<{ email?: string; name?: string }>(
      'users',
      decoded.uid,
      { userIdToken: token }
    ).catch(() => null);

    const cleanEmail = sanitizeEmailAddress(decoded.email || userDoc?.email);
    if (!cleanEmail) {
      return res.status(400).json({ success: false, error: 'No verified user email available.' });
    }

    const displayName =
      userDoc?.name ||
      (typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 120) : undefined);
    const language = req.body?.language === 'en' ? 'en' : 'ar';

    // Register subscriber baseline (opt-in defaults to false unless explicitly chosen at signup)
    const subId = buildSubscriberDocId(cleanEmail);
    const nowIso = new Date().toISOString();
    const existingSub = await getFirestoreDocServer<EmailSubscriberRecord>('emailSubscribers', subId).catch(() => null);
    if (!existingSub) {
      await setFirestoreDocServer('emailSubscribers', subId, {
        id: subId,
        email: cleanEmail,
        userId: decoded.uid,
        name: displayName,
        language,
        marketingOptIn: Boolean(req.body?.marketingOptIn),
        unsubscribed: false,
        stockAlertProductIds: [],
        hasCompletedOrder: false,
        createdAt: nowIso,
        updatedAt: nowIso
      }).catch(() => false);
    }

    const settings = await loadPublicStoreSettingsFast();
    const result = await triggerWelcomeEmail({
      uid: decoded.uid,
      email: cleanEmail,
      displayName,
      language,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: { userIdToken: token }
    });

    return res.status(200).json({ success: true, result });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: 'Failed to trigger welcome email.' });
  }
});

app.post('/api/email/events/order-status', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      return res.status(400).json({ success: false, error: 'معرّف الطلب غير صالح.' });
    }

    const order = await getFirestoreDocServer<Order>('orders', orderId, { userIdToken: auth.token });
    if (!order) {
      return res.status(404).json({ success: false, error: 'الطلب غير موجود.' });
    }

    const settings = await loadPublicStoreSettingsFast();
    const result = await triggerOrderStatusChangeEmails({
      order,
      settings,
      language: req.body?.language === 'en' ? 'en' : 'ar',
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: { userIdToken: auth.token }
    });

    if (order.status === 'completed' && order.customerEmail) {
      const cleanEmail = sanitizeEmailAddress(order.customerEmail);
      if (cleanEmail) {
        const subId = buildSubscriberDocId(cleanEmail);
        await patchFirestoreDocServer(
          'emailSubscribers',
          subId,
          { hasCompletedOrder: true, updatedAt: new Date().toISOString() },
          { userIdToken: auth.token }
        ).catch(() => false);
      }
    }

    return res.status(200).json({ success: true, result });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/events/stock-check', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
      return res.status(400).json({ success: false, error: 'معرّف المنتج غير صالح.' });
    }

    const product = await getFirestoreDocServer<Product>('products', productId, { userIdToken: auth.token });
    if (!product) {
      return res.status(404).json({ success: false, error: 'المنتج غير موجود.' });
    }

    const settings = await loadPublicStoreSettingsFast();
    const result = await triggerProductStockAlerts({
      product,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: { userIdToken: auth.token }
    });

    return res.status(200).json({ success: true, result });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/events/review-submitted', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, error: 'Missing token' });

    const decoded = await verifyFirebaseIdToken(token);
    const reviewId = typeof req.body?.reviewId === 'string' ? req.body.reviewId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(reviewId)) {
      return res.status(400).json({ success: false, error: 'معرّف التقييم غير صالح.' });
    }

    const review = await getFirestoreDocServer<ProductReview>('reviews', reviewId, { userIdToken: token });
    if (!review || review.userId !== decoded.uid) {
      return res.status(403).json({ success: false, error: 'غير مصرح بإطلاق إشعار لهذا التقييم.' });
    }

    const prod = await getFirestoreDocServer<Product>('products', review.productId, { userIdToken: token }).catch(() => null);
    const settings = await loadPublicStoreSettingsFast();
    const result = await triggerNewReviewAdminNotification({
      review,
      productName: prod?.name || review.productId,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: { userIdToken: token }
    });

    return res.status(200).json({ success: true, result });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: 'تعذر إرسال إشعار التقييم.' });
  }
});

// 5. Staff Email Center Management API (Strictly Staff-Only + Secret-Free Responses)
app.get('/api/email/admin/overview', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const [emailSettings, logs, inbound, auditLogs] = await Promise.all([
      loadEmailSettingsServer(ctx),
      listFirestoreCollectionServer<EmailLogRecord>(
        'emailLogs',
        { limit: 250, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
        ctx
      ).catch(() => []),
      listFirestoreCollectionServer<EmailInboundRecord>(
        'emailInbound',
        { limit: 100, orderByField: 'receivedAt', orderDirection: 'DESCENDING' },
        ctx
      ).catch(() => []),
      listFirestoreCollectionServer<any>(
        'emailAuditLogs',
        { limit: 25, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
        ctx
      ).catch(() => [])
    ]);

    const stats = computeEmailOverviewStats(logs, inbound, emailSettings);
    const envSummary = resolveRuntimeEnvSummary();

    return res.status(200).json({
      success: true,
      stats,
      settings: emailSettings,
      envSummary,
      recentAuditLogs: auditLogs
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.get('/api/email/admin/logs', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const logs = await listFirestoreCollectionServer<EmailLogRecord>(
      'emailLogs',
      { limit: 200, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
      ctx
    ).catch(() => []);
    return res.status(200).json({ success: true, logs });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/logs/:logId/retry', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const logId = req.params.logId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(logId)) {
      return res.status(400).json({ success: false, error: 'معرّف السجل غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const log = await getFirestoreDocServer<EmailLogRecord>('emailLogs', logId, ctx);
    if (!log) {
      return res.status(404).json({ success: false, error: 'السجل غير موجود.' });
    }
    if (log.status === 'bounced' || log.status === 'complained') {
      return res.status(400).json({
        success: false,
        error: 'ممنوع إعادة إرسال رسالة مرتدة أو مُبلغ عنها كسبام لحماية سمعة النطاق.'
      });
    }

    const queueItem = await getFirestoreDocServer<any>('emailQueue', logId, ctx).catch(() => null);
    const settings = await loadPublicStoreSettingsFast();
    const fallbackContent = buildManualOrCampaignEmail({
      language: log.language || 'ar',
      subject: log.subject,
      headline: log.subject,
      bodyHtmlOrText: queueItem?.text || `إعادة إرسال إشعار من متجر Flora Faten بخصوص: ${log.subject}`,
      customerName: log.recipientName,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req)
    });

    const outcome = await dispatchEmailWithCenter({
      idempotencyKey: `${log.idempotencyKey}:manual-retry:${Date.now()}`,
      templateKey: log.templateKey,
      category: log.category,
      priority: log.priority,
      alias: log.category === 'support' ? 'support' : log.category === 'marketing' ? 'offers' : 'orders',
      toEmail: log.toEmail,
      recipientName: log.recipientName,
      subject: queueItem?.subject || fallbackContent.subject,
      html: queueItem?.html || fallbackContent.html,
      text: queueItem?.text || fallbackContent.text,
      language: log.language || 'ar',
      orderId: log.orderId,
      orderNumber: log.orderNumber,
      ticketId: log.ticketId,
      authCtx: ctx
    });

    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'retry_email_log',
        targetId: logId,
        details: `To: ${log.toEmail} | Result: ${outcome.status}`
      },
      ctx
    );

    return res.status(200).json({ success: true, result: outcome });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/send-manual', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  const rate = checkEmailRateLimit(`manual-send:${auth.staff.uid}`, 20, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: 'تم تجاوز حد الإرسال اليدوي المؤقت.' });
  }

  try {
    if (req.body?.confirmed !== true) {
      return res.status(400).json({
        success: false,
        error: 'يجب تأكيد الإرسال الصريح قبل إرسال أي رسالة يدوية.'
      });
    }

    const toEmail = sanitizeEmailAddress(req.body?.toEmail);
    const subject = sanitizeHeaderText(req.body?.subject || '', 200);
    const headline = sanitizeHeaderText(req.body?.headline || subject, 200);
    const bodyText = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 20000) : '';
    const language = req.body?.language === 'en' ? 'en' : 'ar';
    const alias = ['orders', 'support', 'welcome', 'offers', 'notifications'].includes(req.body?.alias)
      ? req.body.alias
      : 'support';

    if (!toEmail || !subject || !bodyText) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال المستلم وعنوان الرسالة والمحتوى.' });
    }

    const ctx: ServerAuthContext = { userIdToken: auth.token };

    // Anti Open Relay Check: verify target belongs to a known store customer, order, subscriber, or ticket (or is the configured admin notification address)
    const emailSettings = await loadEmailSettingsServer(ctx);
    const isKnownAdmin = toEmail === sanitizeEmailAddress(emailSettings.adminNotificationEmail);
    let isKnownCustomer = isKnownAdmin;

    if (!isKnownCustomer) {
      const subDoc = await getFirestoreDocServer<EmailSubscriberRecord>(
        'emailSubscribers',
        buildSubscriberDocId(toEmail),
        ctx
      ).catch(() => null);
      if (subDoc) isKnownCustomer = true;
    }
    if (!isKnownCustomer) {
      const [matchedOrders, matchedUsers, matchedTickets] = await Promise.all([
        listFirestoreCollectionServer<Order>(
          'orders',
          { whereField: 'customerEmail', whereOp: 'EQUAL', whereValue: toEmail, limit: 1 },
          ctx
        ).catch(() => []),
        listFirestoreCollectionServer<any>(
          'users',
          { whereField: 'email', whereOp: 'EQUAL', whereValue: toEmail, limit: 1 },
          ctx
        ).catch(() => []),
        listFirestoreCollectionServer<SupportTicket>(
          'supportTickets',
          { whereField: 'customerEmail', whereOp: 'EQUAL', whereValue: toEmail, limit: 1 },
          ctx
        ).catch(() => [])
      ]);
      if (matchedOrders.length > 0 || matchedUsers.length > 0 || matchedTickets.length > 0) {
        isKnownCustomer = true;
      }
    }

    if (!isKnownCustomer) {
      return res.status(403).json({
        success: false,
        error: 'حماية Open Relay: يُسمح بالإرسال اليدوي فقط إلى عملاء المتجر المسجلين أو أصحاب الطلبات والتذاكر والمشتركين.'
      });
    }

    const settings = await loadPublicStoreSettingsFast();
    const rendered = buildManualOrCampaignEmail({
      language,
      subject,
      headline,
      bodyHtmlOrText: bodyText,
      customerName: typeof req.body?.recipientName === 'string' ? req.body.recipientName.trim() : undefined,
      ctaLabel: typeof req.body?.ctaLabel === 'string' ? req.body.ctaLabel.trim() : undefined,
      ctaUrl: typeof req.body?.ctaUrl === 'string' ? req.body.ctaUrl.trim() : undefined,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req)
    });

    const outcome = await dispatchEmailWithCenter({
      idempotencyKey: `manual:${auth.staff.uid}:${toEmail}:${Date.now()}`,
      templateKey: 'manual_message',
      category: 'manual',
      priority: 'normal',
      alias,
      toEmail,
      recipientName: typeof req.body?.recipientName === 'string' ? req.body.recipientName.trim() : undefined,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      language,
      orderNumber: typeof req.body?.orderNumber === 'string' ? req.body.orderNumber.trim() : undefined,
      authCtx: ctx
    });

    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'send_manual_email',
        targetId: outcome.logId,
        details: `To: ${toEmail} | Status: ${outcome.status}`
      },
      ctx
    );

    return res.status(200).json({ success: true, result: outcome });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.get('/api/email/admin/templates', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const stored = await listFirestoreCollectionServer<EmailTemplateRecord>('emailTemplates', { limit: 100 }, ctx).catch(() => []);
    const storedMap = new Map(stored.map((t) => [t.templateKey || t.id, t]));
    const templates = (Object.keys(DEFAULT_EMAIL_TEMPLATES) as EmailTemplateKey[]).map((key) => ({
      ...DEFAULT_EMAIL_TEMPLATES[key],
      ...(storedMap.get(key) || {}),
      id: key,
      templateKey: key
    }));
    return res.status(200).json({ success: true, templates });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.put('/api/email/admin/templates/:templateKey', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const key = req.params.templateKey as EmailTemplateKey;
    if (!DEFAULT_EMAIL_TEMPLATES[key]) {
      return res.status(404).json({ success: false, error: 'القالب المطلوب غير موجود.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const existing = await loadEmailTemplateServer(key, ctx);
    const body = req.body || {};

    const updated: EmailTemplateRecord = {
      ...DEFAULT_EMAIL_TEMPLATES[key],
      ...existing,
      id: key,
      templateKey: key,
      senderAlias: ['orders', 'support', 'welcome', 'offers', 'notifications'].includes(body.senderAlias)
        ? body.senderAlias
        : existing.senderAlias,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled,
      subjectAr: typeof body.subjectAr === 'string' ? sanitizeHeaderText(body.subjectAr, 240) : existing.subjectAr,
      subjectEn: typeof body.subjectEn === 'string' ? sanitizeHeaderText(body.subjectEn, 240) : existing.subjectEn,
      headlineAr: typeof body.headlineAr === 'string' ? sanitizeHeaderText(body.headlineAr, 240) : existing.headlineAr,
      headlineEn: typeof body.headlineEn === 'string' ? sanitizeHeaderText(body.headlineEn, 240) : existing.headlineEn,
      bodyAr: typeof body.bodyAr === 'string' ? body.bodyAr.trim().slice(0, 6000) : existing.bodyAr,
      bodyEn: typeof body.bodyEn === 'string' ? body.bodyEn.trim().slice(0, 6000) : existing.bodyEn,
      ctaLabelAr: typeof body.ctaLabelAr === 'string' ? sanitizeHeaderText(body.ctaLabelAr, 80) : existing.ctaLabelAr,
      ctaLabelEn: typeof body.ctaLabelEn === 'string' ? sanitizeHeaderText(body.ctaLabelEn, 80) : existing.ctaLabelEn,
      updatedByUid: auth.staff.uid,
      updatedAt: new Date().toISOString()
    };

    await setFirestoreDocServer('emailTemplates', key, updated, ctx);
    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'update_email_template',
        targetId: key,
        details: `Enabled: ${updated.enabled}`
      },
      ctx
    );

    return res.status(200).json({ success: true, template: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/templates/:templateKey/reset', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const key = req.params.templateKey as EmailTemplateKey;
    if (!DEFAULT_EMAIL_TEMPLATES[key]) {
      return res.status(404).json({ success: false, error: 'القالب المطلوب غير موجود.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const restored: EmailTemplateRecord = {
      ...DEFAULT_EMAIL_TEMPLATES[key],
      updatedByUid: auth.staff.uid,
      updatedAt: new Date().toISOString()
    };
    await setFirestoreDocServer('emailTemplates', key, restored, ctx);
    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'reset_email_template',
        targetId: key
      },
      ctx
    );
    return res.status(200).json({ success: true, template: restored });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.get('/api/email/admin/settings', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const settings = await loadEmailSettingsServer(ctx);
    const envSummary = resolveRuntimeEnvSummary();
    return res.status(200).json({ success: true, settings, envSummary });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.put('/api/email/admin/settings', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const current = await loadEmailSettingsServer(ctx);
    const envSummary = resolveRuntimeEnvSummary();
    const body = req.body || {};

    const requestedMode = body.mode === 'live' ? 'live' : 'mock';
    if (requestedMode === 'live' && !envSummary.envEnabled) {
      return res.status(400).json({
        success: false,
        error: 'لا يمكن تفعيل الوضع الحي (Live) قبل ضبط متغير البيئة EMAIL_ENABLED=true على الخادم وإكمال التحقق من النطاق.'
      });
    }

    const updated: EmailSettings = {
      ...current,
      id: 'general',
      enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
      mode: requestedMode,
      replyTo: sanitizeEmailAddress(body.replyTo) || current.replyTo,
      adminNotificationEmail: sanitizeEmailAddress(body.adminNotificationEmail) || current.adminNotificationEmail,
      senderDisplayName:
        typeof body.senderDisplayName === 'string' && body.senderDisplayName.trim()
          ? sanitizeHeaderText(body.senderDisplayName, 80)
          : current.senderDisplayName,
      senderAddresses: {
        orders: typeof body.senderAddresses?.orders === 'string' ? sanitizeHeaderText(body.senderAddresses.orders, 160) : current.senderAddresses.orders,
        support: typeof body.senderAddresses?.support === 'string' ? sanitizeHeaderText(body.senderAddresses.support, 160) : current.senderAddresses.support,
        welcome: typeof body.senderAddresses?.welcome === 'string' ? sanitizeHeaderText(body.senderAddresses.welcome, 160) : current.senderAddresses.welcome,
        offers: typeof body.senderAddresses?.offers === 'string' ? sanitizeHeaderText(body.senderAddresses.offers, 160) : current.senderAddresses.offers,
        notifications: typeof body.senderAddresses?.notifications === 'string' ? sanitizeHeaderText(body.senderAddresses.notifications, 160) : current.senderAddresses.notifications
      },
      adminNotifications: {
        newOrder: typeof body.adminNotifications?.newOrder === 'boolean' ? body.adminNotifications.newOrder : current.adminNotifications.newOrder,
        orderCancelled: typeof body.adminNotifications?.orderCancelled === 'boolean' ? body.adminNotifications.orderCancelled : current.adminNotifications.orderCancelled,
        lowStock: typeof body.adminNotifications?.lowStock === 'boolean' ? body.adminNotifications.lowStock : current.adminNotifications.lowStock,
        outOfStock: typeof body.adminNotifications?.outOfStock === 'boolean' ? body.adminNotifications.outOfStock : current.adminNotifications.outOfStock,
        newReviewPending: typeof body.adminNotifications?.newReviewPending === 'boolean' ? body.adminNotifications.newReviewPending : current.adminNotifications.newReviewPending,
        newSupportTicket: typeof body.adminNotifications?.newSupportTicket === 'boolean' ? body.adminNotifications.newSupportTicket : current.adminNotifications.newSupportTicket,
        emailSystemIssue: typeof body.adminNotifications?.emailSystemIssue === 'boolean' ? body.adminNotifications.emailSystemIssue : current.adminNotifications.emailSystemIssue,
        bounceRateSpike: typeof body.adminNotifications?.bounceRateSpike === 'boolean' ? body.adminNotifications.bounceRateSpike : current.adminNotifications.bounceRateSpike
      },
      lowStockThreshold:
        typeof body.lowStockThreshold === 'number' && body.lowStockThreshold >= 0 && body.lowStockThreshold <= 100
          ? Math.round(body.lowStockThreshold)
          : current.lowStockThreshold,
      dailyLimit:
        typeof body.dailyLimit === 'number' && body.dailyLimit >= 10 && body.dailyLimit <= 100000
          ? Math.round(body.dailyLimit)
          : current.dailyLimit,
      monthlyLimit:
        typeof body.monthlyLimit === 'number' && body.monthlyLimit >= 50 && body.monthlyLimit <= 1000000
          ? Math.round(body.monthlyLimit)
          : current.monthlyLimit,
      reservedCriticalQuota:
        typeof body.reservedCriticalQuota === 'number' && body.reservedCriticalQuota >= 0 && body.reservedCriticalQuota <= 1000
          ? Math.round(body.reservedCriticalQuota)
          : current.reservedCriticalQuota,
      bounceAlertThresholdPercent:
        typeof body.bounceAlertThresholdPercent === 'number' && body.bounceAlertThresholdPercent >= 1 && body.bounceAlertThresholdPercent <= 50
          ? Math.round(body.bounceAlertThresholdPercent)
          : current.bounceAlertThresholdPercent,
      updatedByUid: auth.staff.uid,
      updatedAt: new Date().toISOString()
    };

    await setFirestoreDocServer('emailSettings', 'general', updated, ctx);
    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'update_email_settings',
        targetId: 'general',
        details: `Mode: ${updated.mode}, Enabled: ${updated.enabled}`
      },
      ctx
    );

    return res.status(200).json({ success: true, settings: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/test-connection', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const envSummary = resolveRuntimeEnvSummary();
    if (!envSummary.hasApiKey) {
      return res.status(200).json({
        success: false,
        connected: false,
        hasApiKey: false,
        hasWebhookSecret: envSummary.hasWebhookSecret,
        envEnabled: envSummary.envEnabled,
        domains: [],
        message: 'مفتاح RESEND_API_KEY غير مضاف بعد في متغيرات البيئة الآمنة للخادم.'
      });
    }

    const transport = createOfficialResendTransport();
    const domainsRes = transport?.listDomains ? await transport.listDomains() : { domains: [], error: 'SDK error' };
    return res.status(200).json({
      success: !domainsRes.error,
      connected: !domainsRes.error,
      hasApiKey: true,
      hasWebhookSecret: envSummary.hasWebhookSecret,
      envEnabled: envSummary.envEnabled,
      domains: domainsRes.domains,
      message: domainsRes.error
        ? redactSensitiveError(domainsRes.error)
        : `تم الاتصال بنجاح بحساب Resend (${domainsRes.domains.length} نطاق مسجل).`
    });
  } catch (error: any) {
    return res.status(200).json({
      success: false,
      connected: false,
      message: redactSensitiveError(error?.message || 'فشل اختبار الاتصال مع Resend.')
    });
  }
});

app.get('/api/email/admin/domains', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  const envSummary = resolveRuntimeEnvSummary();
  if (!envSummary.hasApiKey) {
    return res.status(200).json({ success: true, configured: false, domains: [] });
  }
  const transport = createOfficialResendTransport();
  const outcome = transport?.listDomains ? await transport.listDomains() : { domains: [] };
  return res.status(200).json({
    success: !outcome.error,
    configured: true,
    domains: outcome.domains,
    error: outcome.error ? redactSensitiveError(outcome.error) : undefined
  });
});

app.get('/api/email/admin/inbound', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const inbound = await listFirestoreCollectionServer<EmailInboundRecord>(
      'emailInbound',
      { limit: 150, orderByField: 'receivedAt', orderDirection: 'DESCENDING' },
      ctx
    ).catch(() => []);
    return res.status(200).json({ success: true, inbound });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.patch('/api/email/admin/inbound/:inboundId', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const inboundId = req.params.inboundId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboundId)) {
      return res.status(400).json({ success: false, error: 'معرّف الرسالة الواردة غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() };
    if (typeof req.body?.isRead === 'boolean') updates.isRead = req.body.isRead;
    if (typeof req.body?.isArchived === 'boolean') updates.isArchived = req.body.isArchived;

    await patchFirestoreDocServer('emailInbound', inboundId, updates, ctx);
    return res.status(200).json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/inbound/:inboundId/reply', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const inboundId = req.params.inboundId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboundId)) {
      return res.status(400).json({ success: false, error: 'معرّف الرسالة غير صالح.' });
    }
    const replyText = typeof req.body?.replyText === 'string' ? req.body.replyText.trim().slice(0, 10000) : '';
    if (replyText.length < 2) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة نص الرد أولاً.' });
    }

    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const inbound = await getFirestoreDocServer<EmailInboundRecord>('emailInbound', inboundId, ctx);
    if (!inbound) {
      return res.status(404).json({ success: false, error: 'الرسالة الواردة غير موجودة.' });
    }

    const toEmail = sanitizeEmailAddress(inbound.replyTo || inbound.fromEmail);
    if (!toEmail) {
      return res.status(400).json({ success: false, error: 'عنوان المرسل غير صالح للرد.' });
    }

    const settings = await loadPublicStoreSettingsFast();
    const subject = sanitizeHeaderText(
      inbound.subject.startsWith('Re:') ? inbound.subject : `Re: ${inbound.subject}`,
      220
    );
    const rendered = buildManualOrCampaignEmail({
      language: 'ar',
      subject,
      headline: 'رد فريق خدمة عملاء Flora Faten',
      bodyHtmlOrText: replyText,
      customerName: inbound.fromName,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req)
    });

    const outcome = await dispatchEmailWithCenter({
      idempotencyKey: `inbound-reply:${inboundId}:${Date.now()}`,
      templateKey: 'support_ticket_reply',
      category: 'support',
      priority: 'high',
      alias: 'support',
      toEmail,
      recipientName: inbound.fromName,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      language: 'ar',
      ticketId: inbound.linkedTicketId,
      authCtx: ctx
    });

    const nowIso = new Date().toISOString();
    await patchFirestoreDocServer(
      'emailInbound',
      inboundId,
      { isRead: true, lastRepliedAt: nowIso, updatedAt: nowIso },
      ctx
    ).catch(() => false);

    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'reply_inbound_email',
        targetId: inboundId,
        details: `To: ${toEmail}`
      },
      ctx
    );

    return res.status(200).json({ success: true, result: outcome });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/inbound/:inboundId/link-ticket', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const inboundId = req.params.inboundId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboundId)) {
      return res.status(400).json({ success: false, error: 'معرّف الرسالة غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const inbound = await getFirestoreDocServer<EmailInboundRecord>('emailInbound', inboundId, ctx);
    if (!inbound) {
      return res.status(404).json({ success: false, error: 'الرسالة الواردة غير موجودة.' });
    }

    let ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId.trim() : '';
    let createdTicket: SupportTicket | null = null;
    const nowIso = new Date().toISOString();

    if (!ticketId) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const nowDate = new Date();
      const yyyyMM = `${nowDate.getFullYear()}${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
      ticketId = `tkt_${Date.now()}_${randomSuffix}`;
      createdTicket = {
        id: ticketId,
        ticketNumber: `TKT-${yyyyMM}-${randomSuffix}`,
        userId: null,
        customerName: inbound.fromName || inbound.fromEmail.split('@')[0] || 'عميل بريد',
        customerEmail: inbound.fromEmail,
        customerPhone: 'غير مرفق بالبريد',
        issueType: 'other',
        subject: inbound.subject || 'رسالة واردة عبر البريد الإلكتروني',
        description: inbound.textBody || stripHtmlToText(inbound.htmlSanitized),
        status: 'new',
        messages: [],
        emailNotificationStatus: 'sent',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await createSupportTicketInFirestore(createdTicket, auth.token);
    }

    await patchFirestoreDocServer(
      'emailInbound',
      inboundId,
      { linkedTicketId: ticketId, isRead: true, updatedAt: nowIso },
      ctx
    );

    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'link_inbound_to_ticket',
        targetId: inboundId,
        details: `Ticket: ${ticketId}`
      },
      ctx
    );

    return res.status(200).json({ success: true, ticketId, createdTicket });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.get('/api/email/admin/subscribers', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const subscribers = await listFirestoreCollectionServer<EmailSubscriberRecord>(
      'emailSubscribers',
      { limit: 300 },
      ctx
    ).catch(() => []);
    return res.status(200).json({ success: true, subscribers });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.patch('/api/email/admin/subscribers/:subId', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const subId = req.params.subId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(subId)) {
      return res.status(400).json({ success: false, error: 'معرّف المشترك غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const updates: Record<string, any> = { updatedAt: new Date().toISOString() };
    if (typeof req.body?.marketingOptIn === 'boolean') updates.marketingOptIn = req.body.marketingOptIn;
    if (typeof req.body?.unsubscribed === 'boolean') updates.unsubscribed = req.body.unsubscribed;
    await patchFirestoreDocServer('emailSubscribers', subId, updates, ctx);
    return res.status(200).json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.get('/api/email/admin/campaigns', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const campaigns = await listFirestoreCollectionServer<EmailCampaignRecord>(
      'emailCampaigns',
      { limit: 100, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
      ctx
    ).catch(() => []);
    return res.status(200).json({ success: true, campaigns });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/campaigns', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const body = req.body || {};
    const title = sanitizeHeaderText(body.title || '', 160);
    const subjectAr = sanitizeHeaderText(body.subjectAr || title, 220);
    const subjectEn = sanitizeHeaderText(body.subjectEn || subjectAr, 220);
    const headlineAr = sanitizeHeaderText(body.headlineAr || subjectAr, 220);
    const headlineEn = sanitizeHeaderText(body.headlineEn || subjectEn, 220);
    const bodyAr = typeof body.bodyAr === 'string' ? body.bodyAr.trim().slice(0, 12000) : '';
    const bodyEn = typeof body.bodyEn === 'string' ? body.bodyEn.trim().slice(0, 12000) : bodyAr;

    if (!title || !subjectAr || !bodyAr) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال اسم الحملة والعنوان والمحتوى.' });
    }

    const nowIso = new Date().toISOString();
    const id = `cmp_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const campaign: EmailCampaignRecord = {
      id,
      title,
      subjectAr,
      subjectEn,
      headlineAr,
      headlineEn,
      bodyAr,
      bodyEn,
      ctaLabelAr: typeof body.ctaLabelAr === 'string' ? sanitizeHeaderText(body.ctaLabelAr, 80) : 'تصفح العروض الآن',
      ctaUrl: typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 300) : FLORA_OFFICIAL_SITE,
      language: body.language === 'en' ? 'en' : 'ar',
      targetSegment: ['all_opted_in', 'past_buyers', 'new_subscribers'].includes(body.targetSegment)
        ? body.targetSegment
        : 'all_opted_in',
      status: 'draft',
      createdByUid: auth.staff.uid,
      stats: { totalTargets: 0, sent: 0, failed: 0, skippedSuppressed: 0 },
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await setFirestoreDocServer('emailCampaigns', id, campaign, ctx);
    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'create_email_campaign',
        targetId: id,
        details: title
      },
      ctx
    );

    return res.status(200).json({ success: true, campaign });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/campaigns/:campaignId/approve', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const campaignId = req.params.campaignId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(campaignId)) {
      return res.status(400).json({ success: false, error: 'معرّف الحملة غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const campaign = await getFirestoreDocServer<EmailCampaignRecord>('emailCampaigns', campaignId, ctx);
    if (!campaign) {
      return res.status(404).json({ success: false, error: 'الحملة غير موجودة.' });
    }
    if (campaign.status === 'completed' || campaign.status === 'sending') {
      return res.status(400).json({ success: false, error: 'تم إرسال هذه الحملة مسبقاً.' });
    }

    const nowIso = new Date().toISOString();
    const updated: EmailCampaignRecord = {
      ...campaign,
      status: 'approved',
      approvedByUid: auth.staff.uid,
      approvedByEmail: auth.staff.email,
      approvedAt: nowIso,
      updatedAt: nowIso
    };

    await setFirestoreDocServer('emailCampaigns', campaignId, updated, ctx);
    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'approve_email_campaign',
        targetId: campaignId,
        details: campaign.title
      },
      ctx
    );

    return res.status(200).json({ success: true, campaign: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/email/admin/campaigns/:campaignId/send', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    if (req.body?.confirmed !== true) {
      return res.status(400).json({ success: false, error: 'يجب تأكيد إرسال الحملة صراحةً.' });
    }
    const campaignId = req.params.campaignId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(campaignId)) {
      return res.status(400).json({ success: false, error: 'معرّف الحملة غير صالح.' });
    }
    const ctx: ServerAuthContext = { userIdToken: auth.token };
    const campaign = await getFirestoreDocServer<EmailCampaignRecord>('emailCampaigns', campaignId, ctx);
    if (!campaign) {
      return res.status(404).json({ success: false, error: 'الحملة غير موجودة.' });
    }
    if (!campaign.approvedByUid || (campaign.status !== 'approved' && campaign.status !== 'scheduled')) {
      return res.status(400).json({ success: false, error: 'يجب اعتماد الحملة إدارياً أولاً قبل إطلاق الإرسال.' });
    }

    const settings = await loadPublicStoreSettingsFast();
    const completed = await executeMarketingCampaign({
      campaign,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: ctx
    });

    await writeEmailAuditLog(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        action: 'send_email_campaign',
        targetId: campaignId,
        details: `Sent: ${completed.stats.sent}, Skipped: ${completed.stats.skippedSuppressed}`
      },
      ctx
    );

    return res.status(200).json({ success: true, campaign: completed });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

// 6. Queue Processor Endpoint (Cron Secret OR Staff Auth)
app.post('/api/email/queue/process', async (req, res) => {
  try {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
    const bearer = extractBearerToken(req);

    let authCtx: ServerAuthContext | undefined;
    if (cronSecret && (headerSecret === cronSecret || bearer === cronSecret)) {
      // Valid cron secret (requires service account in runtime)
    } else {
      const auth = await requireStaffAuth(req, res);
      if (!auth) return;
      authCtx = { userIdToken: auth.token };
    }

    const result = await processEmailQueueBatch({ authCtx });
    return res.status(200).json({ success: true, ...result });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

// Explicit JSON 404 fallback for any unmatched /api/* route (never return HTML for API errors)
app.all('/api/*', (_req, res) => {
  return res.status(404).json({
    success: false,
    code: 'API_ROUTE_NOT_FOUND',
    error: 'مسار API المطلوب غير موجود على الخادم.'
  });
});

// Global Express JSON error handler for /api/* (prevents plain-text/HTML 500 fallback on malformed JSON or middleware exceptions)
app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  console.error(`[API Error Middleware] HTTP ${status}:`, err?.message || err);
  res.status(status).json({
    success: false,
    code: status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR',
    error:
      status === 400
        ? 'صيغة البيانات المرسلة في الطلب غير صالحة.'
        : 'حدث خطأ داخلي في خادم التحقق من الصلاحيات.'
  });
});

function extractSafeRequestOrigin(req: express.Request): string | null {
  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const proto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : req.protocol || 'https';
  const hostHeader =
    (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
    req.get('host') ||
    '';
  if (!hostHeader || !/^[a-zA-Z0-9.:-]+$/.test(hostHeader)) return null;
  return `${proto}://${hostHeader}`;
}

function shouldRenderItemOpenGraph(req: express.Request) {
  if (req.method !== 'GET') return null;
  const reqPath = req.path || '/';
  if (
    reqPath.startsWith('/api/') ||
    reqPath.startsWith('/assets/') ||
    reqPath.startsWith('/@') ||
    reqPath.startsWith('/src/') ||
    reqPath.startsWith('/node_modules/')
  ) {
    return null;
  }
  const search = req.originalUrl.includes('?') ? `?${req.originalUrl.split('?')[1]}` : '';
  return parseDirectItemRoute(reqPath, search, '');
}

// Setup Vite in development or static serving in production
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction && !process.env.VERCEL) {
    const vitePkg = ['vi', 'te'].join('');
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });

    // Inject dynamic Open Graph meta tags for /product/:id, /package/:id, ?product=, ?package=
    app.use(async (req, res, next) => {
      const match = shouldRenderItemOpenGraph(req);
      if (!match) return next();

      try {
        const templatePath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(templatePath, 'utf-8');
        const meta = await resolveItemOpenGraphMeta({
          db: getServerFirestore(),
          match,
          requestOrigin: process.env.APP_URL || extractSafeRequestOrigin(req)
        });
        template = injectOpenGraphIntoHtml(template, meta);
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(transformed);
      } catch (err) {
        console.warn('Dev OpenGraph SSR fallback:', err);
        return next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', async (req, res) => {
      const match = shouldRenderItemOpenGraph(req);
      if (match) {
        try {
          const template = fs.readFileSync(distIndexPath, 'utf-8');
          const meta = await resolveItemOpenGraphMeta({
            db: getServerFirestore(),
            match,
            requestOrigin: process.env.APP_URL || extractSafeRequestOrigin(req)
          });
          const htmlWithOg = injectOpenGraphIntoHtml(template, meta);
          return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(htmlWithOg);
        } catch (err) {
          console.warn('Prod OpenGraph SSR fallback:', err);
        }
      }
      return res.sendFile(distIndexPath);
    });
  }

  // Pre-warm Google public signing keys & clock offset before first login verification
  getFirebasePublicCerts(false).catch((err) => {
    console.warn('Pre-warming Firebase public certs deferred:', err?.message || err);
  });

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

if (!process.env.VERCEL && !process.env.SKIP_SERVER_LISTEN) {
  startServer();
}

export default app;
