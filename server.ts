import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, collection, getDocs, doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore/lite';
import { inventoryDelta, restoreInventory, cancellationReservation, type InventoryReservation } from './src/lib/orderInventory.js';
import { fetchReportingOrders, reportingConfig, summarizeDailyOrders, upsertDailyReport } from './src/lib/serverReporting.js';
import { createProductVideoSignedUpload, PRODUCT_VIDEO_MAX_BYTES } from './src/lib/serverVideoStorage.js';
import { catalogProductIsPublished, makeCatalogSitemap, makeGoogleCatalogFeed, parseInlineCatalogImage } from './src/lib/googleCatalogFeed.js';
import { SUPER_ADMIN_EMAIL } from './src/lib/constants.js';
import { isValidMakkahDeliveryDate, validateAndFormatSaudiPhone } from './src/lib/dateUtils.js';
import { parseDirectItemRoute, resolvePublicStoreBaseUrl } from './src/lib/shareLinks.js';
import { BLOG_POSTS, parseBlogRoute, getBlogPost, blogPostSeoTitle, BLOG_LIST_SEO_TITLE, BLOG_LIST_SEO_DESCRIPTION } from './src/lib/blogPosts.js';
import { isSafeNavigationUrl } from './src/lib/urlSafety.js';
import { extractLanguageFromPath } from './src/lib/i18nHelpers.js';
import {
  getCollectionForEntityType,
  getOrInitializeBatchJob,
  getTranslationQuotaStatus,
  pauseBatchTranslationJob,
  runBatchTranslationStep,
  scanCatalogTranslationOverview,
  translateEntityRecord
} from './src/lib/serverTranslation.js';
import {
  analyzeProductImagesWithGemini,
  buildExcelTemplateBuffer,
  executeBulkProductSaveBatch,
  MAX_EXCEL_FILE_BYTES,
  parseExcelOrCsvBuffer
} from './src/lib/serverBulkProducts.js';
import type { BulkFlowerTypeOption } from './src/lib/bulkProductUtils.js';
import {
  canActorAssignRole,
  canActorModifyAccountStatus,
  maskOrderForGuestTracking,
  normalizeCanonicalSaudiPhone,
  normalizeDigitsForPhoneMatch,
  resolveSafeOriginFromHeaders,
  strictSaudiPhoneMatches
} from './src/lib/securityUtils.js';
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
  getTicketFromFallbackStore,
  listTicketsFromFallbackStore,
  saveTicketToFallbackStore
} from './src/lib/serverTicketStorage.js';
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
  SupportTicketStatus,
  TranslationEntityType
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
  FirestoreTransactionConflictError,
  FirestoreTransactionPreconditionError,
  getAuthEmulatorHost,
  getFirestoreDocServer,
  getFirestoreEmulatorHost,
  getFirestoreRestBase,
  hasServerFirestorePrivilege,
  hasOrderFirestorePrivilege,
  isOrderWorkerUid,
  listFirestoreCollectionServer,
  patchFirestoreDocServer,
  runFirestoreAdminTransaction,
  setFirestoreDocServer,
  type ServerAuthContext
} from './src/lib/serverFirestoreAdmin.js';

let dbInstance: Firestore | null = null;
try {
  if (firebaseConfig.projectId) {
    const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();
    dbInstance = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId || '(default)');
    const emuHost = getFirestoreEmulatorHost();
    if (emuHost) {
      const [h, p] = emuHost.split(':');
      connectFirestoreEmulator(dbInstance, h || '127.0.0.1', Number(p) || 8080);
    }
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
app.disable('x-powered-by');
const PORT = process.env.PORT || 3000;

export function timingSafeCompareSecret(candidate: string | null | undefined, expected: string | null | undefined): boolean {
  if (!candidate || !expected) return false;
  const aDigest = crypto.createHash('sha256').update(String(candidate), 'utf8').digest();
  const bDigest = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}

const HAS_LOCAL_EMULATOR =
  process.env.VERCEL !== '1' &&
  Boolean(
    process.env.FIRESTORE_EMULATOR_HOST?.trim() ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() ||
      process.env.FIREBASE_STORAGE_EMULATOR_HOST?.trim()
  );

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:" + (HAS_LOCAL_EMULATOR ? ' http://127.0.0.1:* http://localhost:*' : ''),
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebasestorage.googleapis.com https://*.firebasestorage.app wss://*.firebaseio.com https://apis.google.com https://www.google.com" +
    (HAS_LOCAL_EMULATOR ? ' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*' : ''),
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'"
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  if (req.secure || proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

const jsonBody1mb = express.json({ limit: '1mb' });
const jsonBody8mb = express.json({ limit: '8mb' });
const jsonBody12mb = express.json({ limit: '12mb' });
const rawWebhook2mb = express.raw({ type: 'application/json', limit: '2mb' });
app.use((req, res, next) => {
  if (req.path === '/api/email/webhook') {
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      return next();
    }
    return rawWebhook2mb(req, res, next);
  }
  if (req.path.startsWith('/api/admin/products/')) {
    return jsonBody12mb(req, res, next);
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

  const authEmulatorHost = getAuthEmulatorHost();
  if (authEmulatorHost && header.alg === 'none') {
    const projectId = firebaseConfig.projectId;
    if (!projectId || payload.aud !== projectId) {
      throw new TokenVerificationError('Firebase Emulator ID token audience mismatch.');
    }
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
      throw new TokenVerificationError('Firebase Emulator ID token issuer mismatch.');
    }
    const nowSecEmu = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp <= nowSecEmu) {
      throw new TokenVerificationError('Firebase Emulator ID token has expired.');
    }
    if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
      throw new TokenVerificationError('Firebase Emulator ID token subject (uid) is missing.');
    }
    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true
    };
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

  if (isOrderWorkerUid(payload.sub)) throw new TokenVerificationError('This identity is reserved for server orders.');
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
  const url = `${getFirestoreRestBase()}/users/${encodeURIComponent(uid)}`;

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
    const rate = checkEmailRateLimit(`verify-img:${getClientIpKey(req)}`, 20, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'تم إرسال عدد كبير من صور التحقق خلال وقت قصير. يرجى الانتظار قليلاً.'
      });
    }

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
    const rate = checkEmailRateLimit(`verify-purchase:${getClientIpKey(req)}`, 30, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'تم تجاوز حد طلبات التحقق مؤقتاً. يرجى المحاولة بعد قليل.'
      });
    }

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
    const rate = checkEmailRateLimit(`order-create:${getClientIpKey(req)}`, 15, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'تم إرسال عدة طلبات خلال وقت قصير. يرجى الانتظار قليلاً ثم المحاولة مجدداً.'
      });
    }

    const payload = req.body || {};

    // 0. If userId is supplied, verify caller's Firebase ID Token to prevent spoofing
    let verifiedUid: string | null = null;
    let verifiedOwner = false;
    const token = extractBearerToken(req);
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        verifiedUid = decoded.uid;
        verifiedOwner = decoded.emailVerified && decoded.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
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

    // 0.5 Validate customer contact fields and string caps
    const cleanCustomerName = typeof payload.customerName === 'string' ? payload.customerName.trim().slice(0, 150) : '';
    if (cleanCustomerName.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إدخال اسم العميل بشكل صحيح (حرفين على الأقل).'
      });
    }

    const rawCustomerPhone = typeof payload.customerPhone === 'string' ? payload.customerPhone.trim() : '';
    const phoneCheck = validateAndFormatSaudiPhone(rawCustomerPhone);
    if (!phoneCheck.isValid) {
      return res.status(400).json({
        success: false,
        error: phoneCheck.error || 'رقم الجوال المدخل غير صالح.'
      });
    }
    const formattedCustomerPhone = phoneCheck.formatted;

    const rawEmail = typeof payload.customerEmail === 'string' ? payload.customerEmail.trim() : '';
    let cleanCustomerEmail = '';
    if (rawEmail) {
      const sanitized = sanitizeEmailAddress(rawEmail);
      if (!sanitized) {
        return res.status(400).json({
          success: false,
          error: 'صيغة البريد الإلكتروني غير صالحة.'
        });
      }
      cleanCustomerEmail = sanitized;
    }

    // 1. Strict Makkah delivery validation
    const forbiddenCities = [
      'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
      'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
      'jeddah', 'riyadh', 'dammam', 'taif', 'khobar'
    ];
    const isPickupOrder = payload.fulfillmentMethod === 'pickup';
    const cleanDeliveryCity = isPickupOrder
      ? 'مكة المكرمة - حي الحمراء (الاستلام من المتجر)'
      : typeof payload.deliveryCity === 'string'
        ? payload.deliveryCity.trim().slice(0, 150)
        : '';
    const cleanDeliveryDistrict = isPickupOrder
      ? 'حي الحمراء'
      : typeof payload.deliveryDistrict === 'string'
        ? payload.deliveryDistrict.trim().slice(0, 150)
        : '';
    const cleanDeliveryAddress = isPickupOrder
      ? 'الاستلام من المتجر — حي الحمراء، مكة المكرمة'
      : typeof payload.deliveryAddress === 'string'
        ? payload.deliveryAddress.trim().slice(0, 500)
        : '';
    const deliveryCity = cleanDeliveryCity.toLowerCase();
    const deliveryDistrict = cleanDeliveryDistrict.toLowerCase();
    const deliveryAddress = cleanDeliveryAddress.toLowerCase();
    const combinedAddress = `${deliveryCity} ${deliveryDistrict} ${deliveryAddress}`;

    const containsForbiddenCity = forbiddenCities.some((city) => combinedAddress.includes(city));
    if (containsForbiddenCity || !deliveryCity.includes('مكة') || cleanDeliveryDistrict.length < 2 || cleanDeliveryAddress.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'خدمة التوصيل لدى متجر فلورا فاتن متاحة حصرياً لجميع أحياء مكة المكرمة دون استثناء. لا يمكن إتمام الطلب لأي مدينة أخرى.'
      });
    }

    // 2. Validate items presence & upper bound
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'سلة المشتريات فارغة. يرجى إضافة باقات إلى السلة قبل إتمام الطلب.'
      });
    }
    if (payload.items.length > 50) {
      return res.status(400).json({
        success: false,
        error: 'تجاوزت السلة الحد الأقصى لعدد الأصناف في الطلب الواحد (50 صنفاً).'
      });
    }

    // 3. Validate delivery date in Makkah timezone (2 to 5 days strictly)
    if (!payload.deliveryDate || !isValidMakkahDeliveryDate(payload.deliveryDate)) {
      return res.status(400).json({
        success: false,
        error: 'تاريخ التوصيل المختار غير صالح. وفق سياسة المتجر، يجب أن يكون موعد التوصيل بين يومين إلى 5 أيام من تاريخ الطلب بتوقيت مكة المكرمة.'
      });
    }

    // 4. Require authoritative server-side database privilege for transactional order creation
    if (!hasOrderFirestorePrivilege()) {
      return res.status(503).json({
        success: false,
        code: 'ORDER_SERVICE_UNCONFIGURED',
        error: 'بوابة إنشاء الطلبات الموثوقة على الخادم غير مهيأة حالياً. يرجى المحاولة لاحقاً.'
      });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true, useOrderWorker: true };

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

    const rawCouponCode =
      typeof payload.couponCode === 'string' && payload.couponCode.trim()
        ? payload.couponCode.trim().toUpperCase().slice(0, 64)
        : '';
    const rawAffiliateCode =
      typeof payload.affiliateCode === 'string' && payload.affiliateCode.trim()
        ? payload.affiliateCode.trim().toUpperCase().slice(0, 64)
        : '';

    let createdOrder: any = null;
    let storeSettingsObj: Partial<StoreSettings> = {};

    // 6. Execute atomic Firestore REST transaction (reads-before-writes + idempotency + authoritative pricing + stock + coupon + affiliate)
    try {
      await runFirestoreAdminTransaction(
        async (tx) => {
          let minOrderAmount = 0;
          let freeDeliveryThreshold = 120;
          let deliveryFeeDefault = 20;
          let storeCities: any[] = [];
          let productDiscountsMap: Record<string, any> = {};
          let packageCustomizationsMap: Record<string, any> = {};

          const sData = await tx.get<Record<string, any>>('storeSettings', 'general');
          if (sData) {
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

          // A. Idempotency check FIRST
          const existingData = await tx.get<Record<string, any>>('orders', orderId);
          if (existingData) {
            const isMatchUser = Boolean(verifiedUid && existingData.userId === verifiedUid);
            const isMatchGuestOrder = Boolean(
              !existingData.userId &&
              existingData.customerPhone === formattedCustomerPhone &&
              existingData.customerName === cleanCustomerName &&
              existingData.deliveryDate === payload.deliveryDate &&
              Array.isArray(existingData.items) &&
              existingData.items.length === payload.items.length
            );

            if (!isMatchUser && !isMatchGuestOrder) {
              throw new Error('تعارض في معرّف الطلب (Idempotency Key Conflict). يرجى المحاولة برقم طلب جديد.');
            }

            createdOrder = {
              ...existingData,
              isDuplicate: true
            };
            return;
          }

          // B. Pre-validate line inputs and collect unique Package IDs & Product IDs
          const uniquePackageIds = new Set<string>();
          const directProductIds = new Set<string>();

          for (const item of payload.items) {
            const qty = Number(item.quantity);
            if (!Number.isInteger(qty) || qty <= 0 || qty > 100) {
              throw new Error('الكمية المطلوبة غير صالحة (يجب أن تكون بين 1 و 100).');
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
            const rawPkgData = await tx.get<Record<string, any>>('packages', pkgId);
            if (!rawPkgData) {
              throw new Error(`عذراً، الباقة المطلوبة لم تعد متاحة في المتجر.`);
            }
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

          // D. Read all unique Products
          const productMap = new Map<string, any>();
          for (const prodId of directProductIds) {
            const rawProdData = await tx.get<Record<string, any>>('products', prodId);
            if (!rawProdData) {
              throw new Error(`المنتج "${prodId}" لم يعد متاحاً في المتجر.`);
            }
            if (rawProdData.isActive === false) {
              throw new Error(`عذراً، المنتج "${rawProdData.name}" مخفي أو غير متاح حالياً.`);
            }
            const prodData = mergeProductDiscountSchedule(
              { ...rawProdData, id: prodId } as any,
              productDiscountsMap
            );
            productMap.set(prodId, prodData);
          }

          // E. Read coupon doc & affiliate doc BEFORE any writes
          const couponData =
            rawCouponCode && /^[A-Z0-9_-]{2,64}$/.test(rawCouponCode)
              ? await tx.get<Record<string, any>>('coupons', rawCouponCode)
              : null;

          const affiliateLookupCode =
            !couponData && rawCouponCode
              ? rawCouponCode
              : rawAffiliateCode;

          let affiliateDoc: Record<string, any> | null = null;
          let affiliateFromCouponField = false;
          if (affiliateLookupCode && /^[A-Z0-9_-]{2,64}$/.test(affiliateLookupCode)) {
            // The limited identity must never read private affiliate bank details.
            if (!hasServerFirestorePrivilege()) throw new Error('تعذر التحقق من كود المسوق حالياً. يرجى المحاولة لاحقاً.');
            const affMatches = await tx.query<Record<string, any>>('affiliates', {
              whereField: 'referralCode',
              whereOp: 'EQUAL',
              whereValue: affiliateLookupCode,
              limit: 1
            });
            const matchedAff = affMatches[0];
            if (matchedAff && matchedAff.status === 'approved') {
              affiliateDoc = matchedAff;
              affiliateFromCouponField = Boolean(!couponData && rawCouponCode && matchedAff.referralCode === rawCouponCode);
            }
          }

          // Block affiliate self-referral cleanly
          if (affiliateDoc && verifiedUid && affiliateDoc.userId === verifiedUid) {
            if (affiliateFromCouponField) {
              throw new Error('عذراً، لا يمكن استخدام كود الإحالة الخاص بك على طلباتك الشخصية.');
            }
            affiliateDoc = null;
          }

          // F. Aggregate demand & compute authoritative subtotal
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
                const compData = productMap.get(comp.productId)!;
                const totalDeducted = Number(comp.quantity) * qty;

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
                customRibbonText: typeof item.customRibbonText === 'string' ? item.customRibbonText.trim().slice(0, 120) : ''
              });
            } else {
              const prodData = productMap.get(item.productId)!;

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
                customRibbonText: typeof item.customRibbonText === 'string' ? item.customRibbonText.trim().slice(0, 120) : ''
              });
            }
          }

          // G. Verify total stock & per-color stock BEFORE any write
          const inventoryReservation: InventoryReservation = Object.create(null);
          const productStockUpdates: { prodId: string; newStock?: number; newColors?: any[] }[] = [];

          for (const [prodId, demand] of demandByProduct.entries()) {
            const prodData = productMap.get(prodId)!;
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
              prodId,
              newStock: typeof currentStock === 'number' ? Math.max(0, currentStock - demand.totalQty) : undefined,
              newColors: updatedColors
            });
          }

          for (const update of productStockUpdates) {
            inventoryReservation[update.prodId] = inventoryDelta(productMap.get(update.prodId)!, update);
          }

          // H. Authoritative discount & affiliate commission computation
          let verifiedDiscount = 0;
          let shouldUpdateCoupon = false;
          let couponNextCount = 0;
          let appliedAffiliateId: string | undefined;
          let appliedAffiliateCode: string | undefined;
          let appliedCommissionAmount = 0;

          if (couponData) {
            const notExpired = !couponData.expiresAt || new Date(couponData.expiresAt) >= new Date();
            const withinUsageCap =
              typeof couponData.maxUses !== 'number' ||
              couponData.maxUses <= 0 ||
              (couponData.usageCount || 0) < couponData.maxUses;
            if (
              couponData.isActive !== false &&
              notExpired &&
              withinUsageCap &&
              (!couponData.minOrderAmount || verifiedSubtotal >= couponData.minOrderAmount)
            ) {
              if (couponData.discountType === 'percentage') {
                const safePct = Math.min(100, Math.max(0, Number(couponData.discountValue) || 0));
                verifiedDiscount = Math.round((verifiedSubtotal * safePct) / 100);
              } else {
                verifiedDiscount = Math.min(verifiedSubtotal, Math.max(0, Number(couponData.discountValue) || 0));
              }
              shouldUpdateCoupon = true;
              couponNextCount = (couponData.usageCount || 0) + 1;
            }
          } else if (affiliateDoc) {
            appliedAffiliateId = affiliateDoc.id;
            appliedAffiliateCode = affiliateDoc.referralCode || affiliateLookupCode;
            if (affiliateFromCouponField && verifiedSubtotal >= 50) {
              const custDiscPct = Math.min(50, Math.max(0, Number(affiliateDoc.customerDiscountPercent ?? 10)));
              verifiedDiscount = Math.round((verifiedSubtotal * custDiscPct) / 100);
            }
          }

          const netProductsAmount = roundCurrency(Math.max(0, verifiedSubtotal - verifiedDiscount));

          // I. Enforce authoritative minimum order amount (default 20 SAR)
          if (netProductsAmount < minOrderAmount) {
            throw new Error(
              `الحد الأدنى لقيمة المنتجات بعد الخصم هو ${minOrderAmount} ر.س. القيمة الحالية للمنتجات هي ${netProductsAmount} ر.س.`
            );
          }

          if (affiliateDoc && appliedAffiliateId) {
            const commType = affiliateDoc.commissionType === 'fixed' ? 'fixed' : 'percentage';
            const commVal = Math.max(0, Number(affiliateDoc.commissionValue || 0));
            appliedCommissionAmount =
              commType === 'fixed'
                ? roundCurrency(Math.min(netProductsAmount, commVal))
                : roundCurrency((netProductsAmount * Math.min(50, commVal)) / 100);
          }

          // J. Authoritative delivery fee (free if net products reach the configured threshold)
          const matchedCity = storeCities.find((c: any) => c.name === payload.deliveryCity);
          const rawDeliveryFee =
            matchedCity && typeof matchedCity.fee === 'number' ? matchedCity.fee : deliveryFeeDefault;
          const isFreeDelivery = netProductsAmount >= freeDeliveryThreshold;
          const verifiedDeliveryFee = isPickupOrder || isFreeDelivery ? 0 : rawDeliveryFee;

          // K. Inclusive 15% Saudi VAT extraction & total
          const verifiedTax = Math.round(((netProductsAmount * 15) / 115) * 100) / 100;
          const verifiedTotal = roundCurrency(netProductsAmount + verifiedDeliveryFee);

          // L. Queue all atomic transaction writes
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
            tx.update('products', update.prodId, updateFields);
          }

          if (shouldUpdateCoupon && rawCouponCode) {
            tx.update('coupons', rawCouponCode, {
              usageCount: couponNextCount,
              lastOrderId: orderId,
              updatedAt: timestamp
            });
          }

          const itemProductIds = Array.from(
            new Set([...Array.from(directProductIds), ...Array.from(uniquePackageIds)])
          ).slice(0, 200);

          const isGiftOrder = Boolean(payload.isGift);
          const rawRecipientName =
            isGiftOrder && typeof payload.recipientName === 'string'
              ? payload.recipientName.trim().slice(0, 150)
              : cleanCustomerName;
          const rawRecipientPhone =
            isGiftOrder && typeof payload.recipientPhone === 'string' && payload.recipientPhone.trim()
              ? payload.recipientPhone.trim().slice(0, 30)
              : formattedCustomerPhone;
          const rawRecipientAddress =
            isGiftOrder && typeof payload.recipientAddress === 'string' && payload.recipientAddress.trim()
              ? payload.recipientAddress.trim().slice(0, 500)
              : '';

          const rawSnap = payload.deliveryAddressSnapshot;
          const safeAddressSnapshot =
            rawSnap && typeof rawSnap === 'object' && !Array.isArray(rawSnap)
              ? {
                  label: typeof rawSnap.label === 'string' ? rawSnap.label.trim().slice(0, 60) : '',
                  city: cleanDeliveryCity,
                  district: cleanDeliveryDistrict,
                  street: typeof rawSnap.street === 'string' ? rawSnap.street.trim().slice(0, 150) : '',
                  buildingNumber: typeof rawSnap.buildingNumber === 'string' ? rawSnap.buildingNumber.trim().slice(0, 40) : '',
                  ...(typeof rawSnap.unitNumber === 'string' && rawSnap.unitNumber.trim()
                    ? { unitNumber: rawSnap.unitNumber.trim().slice(0, 40) }
                    : {}),
                  ...(typeof rawSnap.shortAddress === 'string' && rawSnap.shortAddress.trim()
                    ? { shortAddress: rawSnap.shortAddress.trim().toUpperCase().slice(0, 20) }
                    : {}),
                  ...(typeof rawSnap.notes === 'string' && rawSnap.notes.trim()
                    ? { notes: rawSnap.notes.trim().slice(0, 300) }
                    : {}),
                  ...(typeof rawSnap.mapsUrl === 'string' && /^https?:\/\//i.test(rawSnap.mapsUrl.trim())
                    ? { mapsUrl: rawSnap.mapsUrl.trim().slice(0, 500) }
                    : {})
                }
              : undefined;

          const finalOrder: Record<string, any> = {
            id: orderId,
            orderNumber,
            userId: verifiedUid || null,
            customerName: cleanCustomerName,
            customerPhone: formattedCustomerPhone,
            customerEmail: cleanCustomerEmail,
            isGift: isGiftOrder,
            recipientName: rawRecipientName,
            recipientPhone: rawRecipientPhone,
            ...(rawRecipientAddress ? { recipientAddress: rawRecipientAddress } : {}),
            deliveryCity: cleanDeliveryCity,
            deliveryDistrict: cleanDeliveryDistrict,
            deliveryAddress: cleanDeliveryAddress,
            ...(safeAddressSnapshot ? { deliveryAddressSnapshot: safeAddressSnapshot } : {}),
            deliveryDate: payload.deliveryDate,
            deliveryTimeSlot: typeof payload.deliveryTimeSlot === 'string' ? payload.deliveryTimeSlot.trim().slice(0, 100) : '',
            giftCardMessage: isGiftOrder && typeof payload.giftCardMessage === 'string'
              ? payload.giftCardMessage.trim().slice(0, 1000)
              : (typeof payload.giftCardMessage === 'string' ? payload.giftCardMessage.trim().slice(0, 1000) : ''),
            giftSenderName: isGiftOrder && typeof payload.giftSenderName === 'string'
              ? payload.giftSenderName.trim().slice(0, 150)
              : '',
            surpriseRecipient: isGiftOrder ? Boolean(payload.surpriseRecipient) : false,
            fulfillmentMethod: isPickupOrder ? 'pickup' : 'delivery',
            ...(typeof payload.notes === 'string' && payload.notes.trim()
              ? { notes: payload.notes.trim().slice(0, 500) }
              : {}),
            items: verifiedItems,
            inventoryReservation,
            itemProductIds,
            subtotal: verifiedSubtotal,
            deliveryFee: verifiedDeliveryFee,
            discountAmount: verifiedDiscount,
            couponCode: shouldUpdateCoupon ? rawCouponCode : null,
            ...(appliedAffiliateId ? {
              affiliateId: appliedAffiliateId,
              affiliateCode: appliedAffiliateCode,
              commissionAmount: appliedCommissionAmount,
              commissionStatus: 'pending'
            } : {}),
            tax: verifiedTax,
            total: verifiedTotal,
            status: 'new',
            paymentMethod: 'cod',
            paymentStatus: 'unpaid',
            createdAt: timestamp,
            updatedAt: timestamp
          };

          tx.create('orders', orderId, finalOrder);
          createdOrder = finalOrder;
        },
        { maxAttempts: 6, ctx: adminCtx }
      );
    } catch (txErr: any) {
      if (txErr instanceof FirestoreTransactionPreconditionError && txErr.code === 'ALREADY_EXISTS') {
        const racedOrder = await getFirestoreDocServer<Record<string, any>>('orders', orderId, adminCtx).catch(() => null);
        if (
          racedOrder &&
          ((verifiedUid && racedOrder.userId === verifiedUid) ||
            (!racedOrder.userId &&
              racedOrder.customerPhone === formattedCustomerPhone &&
              racedOrder.customerName === cleanCustomerName &&
              racedOrder.deliveryDate === payload.deliveryDate))
        ) {
          createdOrder = { ...racedOrder, isDuplicate: true };
        } else {
          throw new Error('تعارض في معرّف الطلب. يرجى المحاولة برقم طلب جديد.');
        }
      } else {
        throw txErr;
      }
    }

    // Non-blocking order confirmation + admin alert via Flora Faten Email Center
    // Bounded after the transaction commits, independent of order success.
    if (createdOrder && !createdOrder.isDuplicate) {
      const siteOrigin = process.env.APP_URL || extractSafeRequestOrigin(req);
      const authCtx: ServerAuthContext = verifiedOwner && token ? { userIdToken: token } : { preferServiceAccount: true, useOrderWorker: true };
      const emailPromise = triggerOrderCreatedEmails({
        order: createdOrder as Order,
        settings: storeSettingsObj,
        siteOrigin,
        authCtx
      }).catch((emailErr: any) => {
        console.warn('[POST /api/orders/create] Non-blocking email dispatch warning:', emailErr?.message || emailErr);
      });
      await Promise.race([
        emailPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 8000))
      ]);
    }

    return res.status(200).json({
      success: true,
      order: createdOrder
    });
  } catch (error: any) {
    console.error('Order creation error:', error);
    const httpStatus = error instanceof FirestoreTransactionConflictError ? 409 : 400;
    return res.status(httpStatus).json({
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
  const dataMatch = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const declaredMime = dataMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataMatch[1].toLowerCase();
    const buf = Buffer.from(dataMatch[2], 'base64');
    const check = validateReviewImageBuffer(buf, declaredMime);
    if (!check.valid) {
      throw new Error(check.error || 'ملف الصورة المرفق غير صالح أو محتواه لا يطابق صيغة الصورة.');
    }
    return trimmed;
  }
  throw new Error('نوع المرفق غير مدعوم. يُسمح فقط بصور JPEG أو PNG أو WebP.');
}

function buildTrustedAdminTicketUrl(req: express.Request, ticketId: string): string {
  const origin = resolveSafeOriginFromHeaders({
    configuredAppUrl: process.env.APP_URL,
    forwardedProto: req.headers['x-forwarded-proto'] as string | undefined,
    forwardedHost: req.headers['x-forwarded-host'] as string | undefined,
    hostHeader: req.get('host'),
    fallbackProtocol: req.protocol
  });
  return `${origin}/?tab=admin&adminTab=support&ticketId=${encodeURIComponent(ticketId)}`;
}

// ==========================================
// Server-Side Coupon Validation, Masked Order Tracking, RBAC & Affiliate Actions
// ==========================================
async function writeAdminAuditLogServer(
  entry: {
    actorUid: string;
    actorEmail?: string;
    actorRole: string;
    action: string;
    targetCollection: string;
    targetId: string;
    details?: string;
  },
  ctx: ServerAuthContext
) {
  const nowIso = new Date().toISOString();
  const id = `adm_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
  await setFirestoreDocServer(
    'adminAuditLogs',
    id,
    {
      id,
      actorUid: entry.actorUid,
      ...(entry.actorEmail ? { actorEmail: entry.actorEmail } : {}),
      actorRole: entry.actorRole,
      action: entry.action,
      targetCollection: entry.targetCollection,
      targetId: entry.targetId,
      ...(entry.details ? { details: entry.details.slice(0, 500) } : {}),
      createdAt: nowIso
    },
    ctx
  ).catch(() => false);
}

app.post('/api/coupons/validate', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`coupon:${getClientIpKey(req)}`, 25, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        valid: false,
        message: 'تمت محاولة إدخال أكواد كثيرة مؤقتاً. يرجى الانتظار قليلاً.'
      });
    }

    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const subtotal = Number(req.body?.subtotal || 0);
    if (!/^[A-Z0-9_-]{2,64}$/.test(rawCode)) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'صيغة كود الخصم غير صالحة.'
      });
    }

    let cData: any = null;
    let couponId = rawCode;
    if (hasOrderFirestorePrivilege()) {
      cData = await getFirestoreDocServer<any>('coupons', rawCode, { preferServiceAccount: true, useOrderWorker: true }).catch(() => null);
    }
    if (!cData) {
      const serverDb = getServerFirestore();
      const couponSnap = await getDoc(doc(serverDb, 'coupons', rawCode)).catch(() => null);
      if (couponSnap && couponSnap.exists()) {
        cData = couponSnap.data();
        couponId = couponSnap.id;
      }
    }

    if (cData) {
      if (cData.isActive === false) {
        return res.status(200).json({ success: true, valid: false, message: 'كود الخصم متوقف حالياً.' });
      }
      if (cData.expiresAt && new Date(cData.expiresAt) < new Date()) {
        return res.status(200).json({ success: true, valid: false, message: 'انتهت صلاحية كود الخصم.' });
      }
      if (typeof cData.maxUses === 'number' && cData.maxUses > 0 && (cData.usageCount || 0) >= cData.maxUses) {
        return res.status(200).json({ success: true, valid: false, message: 'تم استنفاد الحد الأقصى لاستخدام هذا الكود.' });
      }
      const minOrderAmount = typeof cData.minOrderAmount === 'number' ? Math.max(0, cData.minOrderAmount) : 0;
      if (subtotal < minOrderAmount) {
        return res.status(200).json({
          success: true,
          valid: false,
          message: `الحد الأدنى لاستخدام هذا الكود هو ${minOrderAmount} ر.س`
        });
      }
      const discountType = cData.discountType === 'fixed' ? 'fixed' : 'percentage';
      const rawVal = Number(cData.discountValue) || 0;
      const discountValue = discountType === 'percentage' ? Math.min(100, Math.max(0, rawVal)) : Math.max(0, rawVal);

      return res.status(200).json({
        success: true,
        valid: true,
        message: 'تم تفعيل كود الخصم بنجاح! 🎉',
        coupon: {
          id: couponId,
          code: cData.code || rawCode,
          discountType,
          discountValue,
          minOrderAmount,
          isActive: true,
          usageCount: Number(cData.usageCount || 0)
        }
      });
    }

    if (hasServerFirestorePrivilege()) {
      const matchedAffs = await listFirestoreCollectionServer<any>(
        'affiliates',
        { whereField: 'referralCode', whereOp: 'EQUAL', whereValue: rawCode, limit: 1 }
      ).catch(() => []);
      const aff = matchedAffs[0];
      if (aff && aff.status === 'approved') {
        const discountPercent = Math.min(50, Math.max(1, Number(aff.customerDiscountPercent || 10)));
        if (subtotal < 50) {
          return res.status(200).json({
            success: true,
            valid: false,
            message: 'الحد الأدنى لاستخدام كود المسوق هو 50 ر.س'
          });
        }
        return res.status(200).json({
          success: true,
          valid: true,
          message: `تم تطبيق كود المسوق بخصم ${discountPercent}%! 🎉`,
          coupon: {
            id: `aff_coupon_${aff.id}`,
            code: rawCode,
            discountType: 'percentage',
            discountValue: discountPercent,
            minOrderAmount: 50,
            isActive: true,
            usageCount: 0
          },
          affiliate: {
            id: aff.id,
            name: aff.name || '',
            referralCode: rawCode,
            customerDiscountPercent: discountPercent
          }
        });
      }
    }

    return res.status(200).json({
      success: true,
      valid: false,
      message: 'كود الخصم غير صالح أو منتهي الصلاحية'
    });
  } catch (error: any) {
    console.error('[POST /api/coupons/validate] error:', error?.message || error);
    return res.status(500).json({
      success: false,
      valid: false,
      message: 'تعذر التحقق من كود الخصم حالياً.'
    });
  }
});

const GENERIC_TRACK_NOT_FOUND_MSG = 'تعذر العثور على طلب يطابق رقم الطلب ورقم جوال العميل المدخلين.';

app.post('/api/orders/track', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`track:${getClientIpKey(req)}`, 20, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        found: false,
        error: 'تم تجاوز حد البحث عن الطلبات مؤقتاً. يرجى الانتظار دقيقة.'
      });
    }

    const rawTerm = typeof req.body?.orderNumberOrId === 'string' ? req.body.orderNumberOrId.trim().slice(0, 128) : '';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 32) : '';
    if (!rawTerm) {
      return res.status(400).json({ success: false, found: false, error: 'يرجى إدخال رقم الطلب.' });
    }

    const token = extractBearerToken(req);
    let authUser: { uid: string; isStaff: boolean; token: string } | null = null;
    if (token) {
      try {
        const staffResult = await verifyStaffAuthorization(token);
        authUser = {
          uid: staffResult.uid,
          isStaff: staffResult.authorized,
          token
        };
      } catch {
        return res.status(401).json({
          success: false,
          found: false,
          error: 'جلسة الدخول غير صالحة أو منتهية.'
        });
      }
    }

    const normalizedTermUpper = rawTerm.toUpperCase();

    if (authUser?.isStaff) {
      const ctx: ServerAuthContext = { userIdToken: authUser.token, preferServiceAccount: false };
      let found: Order | null = null;
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(rawTerm)) {
        found = await getFirestoreDocServer<Order>('orders', rawTerm, ctx).catch(() => null);
      }
      if (!found) {
        const list = await listFirestoreCollectionServer<Order>(
          'orders',
          { whereField: 'orderNumber', whereOp: 'EQUAL', whereValue: normalizedTermUpper, limit: 1 },
          ctx
        ).catch(() => []);
        found = list[0] || null;
      }
      return res.status(200).json({
        success: true,
        found: Boolean(found),
        order: found,
        ...(found ? {} : { error: GENERIC_TRACK_NOT_FOUND_MSG })
      });
    }

    // Strict Non-Staff (Guest OR Signed-in Customer):
    // 1. Always require full valid Saudi customer phone number (no last-4, no recipientPhone, no order-existence hint).
    const canonicalPhone = normalizeCanonicalSaudiPhone(rawPhone);
    if (!canonicalPhone) {
      return res.status(200).json({
        success: true,
        found: false,
        order: null,
        error: GENERIC_TRACK_NOT_FOUND_MSG
      });
    }

    if (!hasOrderFirestorePrivilege()) {
      // Fallback for signed-in own orders when SA is absent
      if (authUser) {
        const ctx: ServerAuthContext = { userIdToken: authUser.token, preferServiceAccount: false };
        const ownOrders = await listFirestoreCollectionServer<Order>(
          'orders',
          { whereField: 'userId', whereOp: 'EQUAL', whereValue: authUser.uid, limit: 50 },
          ctx
        ).catch(() => []);
        const matchedOwn = ownOrders.find(
          (o) =>
            (o.id?.toLowerCase() === rawTerm.toLowerCase() ||
              o.orderNumber?.toUpperCase() === normalizedTermUpper) &&
            strictSaudiPhoneMatches(rawPhone, o.customerPhone)
        );
        if (matchedOwn) {
          return res.status(200).json({ success: true, found: true, order: maskOrderForGuestTracking(matchedOwn) });
        }
      }
      return res.status(200).json({
        success: true,
        found: false,
        order: null,
        error: GENERIC_TRACK_NOT_FOUND_MSG
      });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true, useOrderWorker: true };
    let candidate: Order | null = null;
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(rawTerm)) {
      candidate = await getFirestoreDocServer<Order>('orders', rawTerm, adminCtx).catch(() => null);
    }
    if (!candidate) {
      const list = await listFirestoreCollectionServer<Order>(
        'orders',
        { whereField: 'orderNumber', whereOp: 'EQUAL', whereValue: normalizedTermUpper, limit: 1 },
        adminCtx
      ).catch(() => []);
      candidate = list[0] || null;
    }

    // Prevent cross-user leakage & verify full customerPhone match — uniform generic failure on ALL mismatches
    const isCrossUserAttempt = Boolean(authUser && candidate?.userId && candidate.userId !== authUser.uid);
    const isCustomerPhoneMatch = Boolean(candidate && strictSaudiPhoneMatches(rawPhone, candidate.customerPhone));

    if (!candidate || isCrossUserAttempt || !isCustomerPhoneMatch) {
      return res.status(200).json({
        success: true,
        found: false,
        order: null,
        error: GENERIC_TRACK_NOT_FOUND_MSG
      });
    }

    return res.status(200).json({
      success: true,
      found: true,
      order: maskOrderForGuestTracking(candidate)
    });
  } catch (error: any) {
    console.error('[POST /api/orders/track] error:', error?.message || error);
    return res.status(500).json({
      success: false,
      found: false,
      error: 'تعذر تتبع الطلب حالياً.'
    });
  }
});

// Authoritative Staff Order Status Update + Idempotent Affiliate Commission Credit/Reversal
const ALLOWED_ORDER_STATUSES = [
  'new',
  'pending_payment',
  'paid',
  'processing',
  'out_for_delivery',
  'completed',
  'cancelled',
  'refunded'
] as const;

app.post('/api/orders/status', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    const language = req.body?.language === 'en' ? 'en' : 'ar';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      return res.status(400).json({ success: false, error: 'معرّف الطلب غير صالح.' });
    }
    if (!(ALLOWED_ORDER_STATUSES as readonly string[]).includes(nextStatus)) {
      return res.status(400).json({ success: false, error: 'حالة الطلب المطلوبة غير صالحة.' });
    }
    if (!hasOrderFirestorePrivilege()) {
      return res.status(503).json({
        success: false,
        error: 'بوابة تحديث الطلبات على الخادم غير مهيأة حالياً.'
      });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true, useOrderWorker: true };
    const nowIso = new Date().toISOString();

    let updatedOrderSnapshot: Record<string, any> | null = null;
    let previousStatus = 'new';

    await runFirestoreAdminTransaction(
      async (tx) => {
        const order = await tx.get<Record<string, any>>('orders', orderId);
        if (!order) {
          throw new Error('ORDER_NOT_FOUND');
        }

        previousStatus = String(order.status || 'new');
        if (previousStatus === nextStatus) {
          updatedOrderSnapshot = order;
          return;
        }
        const reservation = cancellationReservation(order, nextStatus);
        const restoration: { id: string; fields: Record<string, any> }[] = [];
        if (reservation) {
          for (const [id, delta] of Object.entries(reservation)) {
            const product = await tx.get<Record<string, any>>('products', id);
            if (!product) throw new Error('INVENTORY_REVIEW_REQUIRED');
            restoration.push({ id, fields: restoreInventory(product, delta) });
          }
        }
        const updates: Record<string, any> = {
          status: nextStatus,
          ...(reservation ? { inventoryRestoredAt: nowIso } : {}),
          updatedAt: nowIso
        };

        const affId = typeof order.affiliateId === 'string' && order.affiliateId ? order.affiliateId : null;
        const commission = roundCurrency(Math.max(0, Number(order.commissionAmount || 0)));
        const netOrderSales = roundCurrency(Math.max(0, Number(order.subtotal || 0) - Number(order.discountAmount || 0)));
        const ledgerId = `afftx_${orderId}`;

        let affDoc: Record<string, any> | null = null;
        let ledgerDoc: Record<string, any> | null = null;

        if (affId && commission > 0) {
          if (!hasServerFirestorePrivilege()) throw new Error('تعذر تعديل طلب مرتبط بعمولة مسوق حتى تفعيل الهوية المالية المخصصة.');
          affDoc = await tx.get<Record<string, any>>('affiliates', affId);
          ledgerDoc = await tx.get<Record<string, any>>('affiliateTransactions', ledgerId);
        }

        if (affId && commission > 0) {
          if (nextStatus === 'completed' || nextStatus === 'paid') {
            updates.commissionStatus = 'approved';
            if (affDoc && (!ledgerDoc || ledgerDoc.status === 'reversed')) {
              tx.update('affiliates', affId, {
                totalOrders: Number(affDoc.totalOrders || 0) + 1,
                totalSales: roundCurrency(Number(affDoc.totalSales || 0) + netOrderSales),
                totalEarnings: roundCurrency(Number(affDoc.totalEarnings || 0) + commission),
                pendingBalance: roundCurrency(Number(affDoc.pendingBalance || 0) + commission),
                updatedAt: nowIso
              });
              tx.set('affiliateTransactions', ledgerId, {
                id: ledgerId,
                affiliateId: affId,
                orderId,
                orderNumber: order.orderNumber || orderId,
                orderNetAmount: netOrderSales,
                commissionAmount: commission,
                status: 'credited',
                creditedAt: nowIso,
                updatedAt: nowIso
              });
              const commAuditId = `adm_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
              tx.create('adminAuditLogs', commAuditId, {
                id: commAuditId,
                actorUid: auth.staff.uid,
                ...(auth.staff.email ? { actorEmail: auth.staff.email } : {}),
                actorRole: auth.staff.role,
                action: 'approve_affiliate_commission',
                targetCollection: 'affiliateTransactions',
                targetId: ledgerId,
                details: `Order=${order.orderNumber || orderId}, Affiliate=${affId}, Commission=${commission}`,
                createdAt: nowIso
              });
            }
          } else if (nextStatus === 'cancelled' || nextStatus === 'refunded') {
            updates.commissionStatus = 'cancelled';
            if (affDoc && ledgerDoc && ledgerDoc.status === 'credited') {
              const revSales = Number(ledgerDoc.orderNetAmount ?? netOrderSales);
              const revComm = Number(ledgerDoc.commissionAmount ?? commission);
              tx.update('affiliates', affId, {
                totalOrders: Math.max(0, Number(affDoc.totalOrders || 0) - 1),
                totalSales: Math.max(0, roundCurrency(Number(affDoc.totalSales || 0) - revSales)),
                totalEarnings: Math.max(0, roundCurrency(Number(affDoc.totalEarnings || 0) - revComm)),
                pendingBalance: Math.max(0, roundCurrency(Number(affDoc.pendingBalance || 0) - revComm)),
                updatedAt: nowIso
              });
              tx.update('affiliateTransactions', ledgerId, {
                status: 'reversed',
                reversedAt: nowIso,
                updatedAt: nowIso
              });
              const revAuditId = `adm_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
              tx.create('adminAuditLogs', revAuditId, {
                id: revAuditId,
                actorUid: auth.staff.uid,
                ...(auth.staff.email ? { actorEmail: auth.staff.email } : {}),
                actorRole: auth.staff.role,
                action: 'reverse_affiliate_commission',
                targetCollection: 'affiliateTransactions',
                targetId: ledgerId,
                details: `Order=${order.orderNumber || orderId}, Affiliate=${affId}, Reversed=${revComm}`,
                createdAt: nowIso
              });
            }
          }
        }

        for (const entry of restoration) {
          if (Object.keys(entry.fields).length) {
            tx.update('products', entry.id, { ...entry.fields, lastOrderId: orderId, updatedAt: nowIso });
          }
        }
        tx.update('orders', orderId, updates);

        const auditId = `adm_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
        tx.create('adminAuditLogs', auditId, {
          id: auditId,
          actorUid: auth.staff.uid,
          ...(auth.staff.email ? { actorEmail: auth.staff.email } : {}),
          actorRole: auth.staff.role,
          action: 'update_order_status',
          targetCollection: 'orders',
          targetId: orderId,
          previousValue: previousStatus,
          newValue: nextStatus,
          details: `Order=${order.orderNumber || orderId}`,
          createdAt: nowIso
        });

        updatedOrderSnapshot = { ...order, ...updates };
      },
      { maxAttempts: 5, ctx: adminCtx }
    );

    if (updatedOrderSnapshot && previousStatus !== nextStatus) {
      const siteOrigin = process.env.APP_URL || extractSafeRequestOrigin(req);
      await Promise.race([
        triggerOrderStatusChangeEmails({
          order: updatedOrderSnapshot as Order,
          language,
          siteOrigin,
          authCtx: auth.staff.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && auth.staff.role === 'owner'
            ? { userIdToken: auth.token }
            : { preferServiceAccount: true, useOrderWorker: true }
        }).catch(() => {}),
        new Promise<void>(resolve => setTimeout(resolve, 8000))
      ]);
    }

    return res.status(200).json({
      success: true,
      order: updatedOrderSnapshot
    });
  } catch (error: any) {
    if (['INVENTORY_REVIEW_REQUIRED', 'INVALID_INVENTORY_RESERVATION'].includes(error?.message)) {
      return res.status(409).json({ success: false, error: 'هذا الطلب يحتاج مراجعة المخزون يدوياً قبل الإلغاء؛ لم تتغير حالته أو كمياته.' });
    }
    if (error?.message === 'CANCELLED_ORDER_TERMINAL') {
      return res.status(409).json({ success: false, error: 'الطلب الملغى لا يمكن إعادة تنشيطه؛ أنشئ طلباً جديداً.' });
    }
    if (error?.message === 'ORDER_NOT_FOUND') {
      return res.status(404).json({ success: false, error: 'الطلب غير موجود.' });
    }
    const status = error instanceof FirestoreTransactionConflictError ? 409 : 500;
    return res.status(status).json({
      success: false,
      error: redactSensitiveError(error?.message) || 'تعذر تحديث حالة الطلب.'
    });
  }
});

app.post('/api/admin/users/role', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;

  try {
    const targetUid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
    const nextRole = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : '';
    const nextStatus =
      req.body?.status === 'active' || req.body?.status === 'suspended' ? req.body.status : undefined;

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
      return res.status(400).json({ success: false, error: 'معرّف المستخدم غير صالح.' });
    }

    const ctx: ServerAuthContext = { userIdToken: auth.token, preferServiceAccount: false };
    const targetUser = await getFirestoreDocServer<any>('users', targetUid, ctx);
    if (!targetUser) {
      return res.status(404).json({ success: false, error: 'حساب المستخدم غير موجود.' });
    }

    const roleCheck = canActorAssignRole({
      actorRole: auth.staff.role,
      actorEmail: auth.staff.email,
      targetCurrentRole: targetUser.role,
      targetEmail: targetUser.email,
      nextRole
    });
    if (!roleCheck.allowed) {
      return res.status(403).json({ success: false, error: roleCheck.reason || 'غير مصرح بهذا التعديل.' });
    }

    if (nextStatus) {
      const statusCheck = canActorModifyAccountStatus({
        actorRole: auth.staff.role,
        actorEmail: auth.staff.email,
        targetCurrentRole: targetUser.role,
        targetEmail: targetUser.email
      });
      if (!statusCheck.allowed) {
        return res.status(403).json({ success: false, error: statusCheck.reason || 'غير مصرح بتعديل الحالة.' });
      }
    }

    const updates: Record<string, any> = {
      role: nextRole,
      updatedAt: new Date().toISOString()
    };
    if (nextStatus) updates.status = nextStatus;

    await patchFirestoreDocServer('users', targetUid, updates, ctx);
    await writeAdminAuditLogServer(
      {
        actorUid: auth.staff.uid,
        actorEmail: auth.staff.email,
        actorRole: auth.staff.role,
        action: 'update_user_role',
        targetCollection: 'users',
        targetId: targetUid,
        details: `${targetUser.role} -> ${nextRole}${nextStatus ? ` (status=${nextStatus})` : ''}`
      },
      ctx
    );

    return res.status(200).json({ success: true, uid: targetUid, role: nextRole, status: nextStatus || targetUser.status || 'active' });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) || 'تعذر تحديث صلاحية المستخدم.' });
  }
});

app.post('/api/affiliates/track-click', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`aff-click:${getClientIpKey(req)}`, 30, 60_000);
    if (!rate.allowed) {
      return res.status(200).json({ success: true, tracked: false });
    }
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9_-]{2,64}$/.test(rawCode) || !hasServerFirestorePrivilege()) {
      return res.status(200).json({ success: true, tracked: false });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true };
    const matched = await listFirestoreCollectionServer<any>(
      'affiliates',
      { whereField: 'referralCode', whereOp: 'EQUAL', whereValue: rawCode, limit: 1 },
      adminCtx
    ).catch(() => []);
    const aff = matched[0];
    if (!aff || aff.status !== 'approved') {
      return res.status(200).json({ success: true, tracked: false });
    }

    await patchFirestoreDocServer(
      'affiliates',
      aff.id,
      { totalClicks: Number(aff.totalClicks || 0) + 1, updatedAt: new Date().toISOString() },
      adminCtx
    ).catch(() => false);

    return res.status(200).json({ success: true, tracked: true });
  } catch {
    return res.status(200).json({ success: true, tracked: false });
  }
});

app.post('/api/affiliates/payout-request', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`payout-req:${getClientIpKey(req)}`, 10, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({ success: false, error: 'تم إرسال طلبات سحب كثيرة مؤقتاً. يرجى الانتظار.' });
    }

    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول أولاً.' });
    }
    const decoded = await verifyFirebaseIdToken(token);

    if (!hasServerFirestorePrivilege()) {
      return res.status(503).json({
        success: false,
        error: 'بوابة طلبات السحب الموثوقة على الخادم غير مهيأة حالياً.'
      });
    }

    const amount = roundCurrency(Number(req.body?.amount));
    const bankName = typeof req.body?.bankName === 'string' ? req.body.bankName.trim().slice(0, 120) : '';
    const accountHolder = typeof req.body?.accountHolder === 'string' ? req.body.accountHolder.trim().slice(0, 150) : '';
    const iban = typeof req.body?.iban === 'string' ? req.body.iban.replace(/\s+/g, '').toUpperCase().slice(0, 64) : '';
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(req.body.idempotencyKey.trim())
        ? req.body.idempotencyKey.trim()
        : null;

    if (!Number.isFinite(amount) || amount < 50 || amount > 100000) {
      return res.status(400).json({ success: false, error: 'الحد الأدنى لطلب السحب هو 50 ر.س.' });
    }
    if (!bankName || bankName.length < 2 || !accountHolder || accountHolder.length < 2 || !/^SA\d{22}$/.test(iban)) {
      return res.status(400).json({
        success: false,
        error: 'يرجى استكمال اسم البنك وصاحب الحساب ورقم الآيبان السعودي الصحيح (SA متبوعاً بـ 22 رقماً).'
      });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true };
    const affId = `aff_${decoded.uid}`;
    const payoutId = idempotencyKey ? `payout_${idempotencyKey}` : `payout_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;

    const createdPayout = await runFirestoreAdminTransaction(
      async (tx) => {
        if (idempotencyKey) {
          const existingIdem = await tx.get<Record<string, any>>('payouts', payoutId);
          if (existingIdem) {
            if (existingIdem.affiliateId !== affId) {
              throw new Error('AUTH_FORBIDDEN_PAYOUT');
            }
            return existingIdem;
          }
        }

        const affiliate = await tx.get<Record<string, any>>('affiliates', affId);
        if (!affiliate || affiliate.status !== 'approved') {
          throw new Error('AFFILIATE_NOT_APPROVED');
        }

        const existingPayouts = await tx.query<Record<string, any>>('payouts', {
          whereField: 'affiliateId',
          whereOp: 'EQUAL',
          whereValue: affId,
          limit: 100
        });

        const outstandingRequested = existingPayouts
          .filter((p) => p.status === 'pending' || p.status === 'approved')
          .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

        const availableBalance = roundCurrency(Math.max(0, Number(affiliate.pendingBalance || 0) - outstandingRequested));
        if (amount > availableBalance) {
          throw new Error(`EXCEEDS_BALANCE:${availableBalance}`);
        }

        const nowIso = new Date().toISOString();
        const newPayout = {
          id: payoutId,
          affiliateId: affId,
          affiliateName: affiliate.name || accountHolder,
          affiliateEmail: affiliate.email || decoded.email || '',
          amount,
          bankName,
          accountHolder,
          iban,
          status: 'pending',
          requestedAt: nowIso
        };

        tx.create('payouts', payoutId, newPayout);
        // Serialize concurrent payout requests by writing affiliates/{affId} within the same atomic transaction
        tx.update('affiliates', affId, { updatedAt: nowIso });
        return newPayout;
      },
      { maxAttempts: 6, ctx: adminCtx }
    );

    return res.status(200).json({ success: true, payout: createdPayout });
  } catch (error: any) {
    if (error instanceof TokenVerificationError) {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error?.message === 'AFFILIATE_NOT_APPROVED' || error?.message === 'AUTH_FORBIDDEN_PAYOUT') {
      return res.status(403).json({ success: false, error: 'حساب التسويق بالعمولة غير معتمد أو غير مصرح به.' });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('EXCEEDS_BALANCE:')) {
      const avail = error.message.split(':')[1] || '0';
      return res.status(400).json({
        success: false,
        error: `المبلغ يتجاوز الرصيد المتاح بعد احتساب طلبات السحب المعلقة (${avail} ر.س).`
      });
    }
    if (error instanceof FirestoreTransactionConflictError) {
      return res.status(409).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) || 'تعذر تسجيل طلب السحب.' });
  }
});

app.post('/api/affiliates/manage', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;

  try {
    const affiliateId = typeof req.body?.affiliateId === 'string' ? req.body.affiliateId.trim() : '';
    const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(affiliateId)) {
      return res.status(400).json({ success: false, error: 'معرّف المسوق غير صالح.' });
    }

    const ctx: ServerAuthContext = { userIdToken: auth.token, preferServiceAccount: false };
    const existing = await getFirestoreDocServer<any>('affiliates', affiliateId, ctx);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'ملف المسوق غير موجود.' });
    }

    const nowIso = new Date().toISOString();
    if (action === 'approve') {
      const commissionType = req.body?.commissionType === 'fixed' ? 'fixed' : 'percentage';
      const rawComm = Number(req.body?.commissionValue);
      const commissionValue =
        commissionType === 'percentage'
          ? Math.min(50, Math.max(1, Number.isFinite(rawComm) ? rawComm : 10))
          : Math.min(1000, Math.max(1, Number.isFinite(rawComm) ? rawComm : 10));
      const rawDisc = Number(req.body?.customerDiscountPercent);
      const customerDiscountPercent = Math.min(50, Math.max(0, Number.isFinite(rawDisc) ? rawDisc : 10));
      const referralCode = String(req.body?.referralCode || existing.referralCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');

      if (referralCode.length < 2 || referralCode.length > 40) {
        return res.status(400).json({ success: false, error: 'كود الإحالة يجب أن يتكون من أحرف إنجليزية وأرقام فقط.' });
      }

      await patchFirestoreDocServer(
        'affiliates',
        affiliateId,
        {
          status: 'approved',
          commissionType,
          commissionValue,
          customerDiscountPercent,
          referralCode,
          approvedAt: nowIso,
          updatedAt: nowIso
        },
        ctx
      );

      if (existing.userId && /^[a-zA-Z0-9_-]{1,128}$/.test(existing.userId)) {
        const targetUser = await getFirestoreDocServer<any>('users', existing.userId, ctx).catch(() => null);
        if (targetUser && targetUser.role === 'customer' && targetUser.email?.toLowerCase() !== SUPER_ADMIN_EMAIL.toLowerCase()) {
          await patchFirestoreDocServer('users', existing.userId, { role: 'affiliate', updatedAt: nowIso }, ctx).catch(() => false);
        }
      }

      await writeAdminAuditLogServer(
        {
          actorUid: auth.staff.uid,
          actorEmail: auth.staff.email,
          actorRole: auth.staff.role,
          action: 'approve_affiliate',
          targetCollection: 'affiliates',
          targetId: affiliateId,
          details: `Code=${referralCode}, Comm=${commissionValue}(${commissionType}), Disc=${customerDiscountPercent}%`
        },
        ctx
      );
      return res.status(200).json({ success: true });
    }

    if (action === 'reject') {
      const notes = typeof req.body?.notes === 'string' && req.body.notes.trim()
        ? req.body.notes.trim().slice(0, 500)
        : 'تم رفض الطلب من قبل الإدارة';
      await patchFirestoreDocServer(
        'affiliates',
        affiliateId,
        { status: 'rejected', notes, updatedAt: nowIso },
        ctx
      );
      await writeAdminAuditLogServer(
        {
          actorUid: auth.staff.uid,
          actorEmail: auth.staff.email,
          actorRole: auth.staff.role,
          action: 'reject_affiliate',
          targetCollection: 'affiliates',
          targetId: affiliateId,
          details: notes
        },
        ctx
      );
      return res.status(200).json({ success: true });
    }

    if (action === 'update') {
      const rawUpdates = req.body?.updates || {};
      const allowedUpdates: Record<string, any> = { updatedAt: nowIso };
      if (rawUpdates.status && ['pending', 'approved', 'rejected', 'suspended'].includes(rawUpdates.status)) {
        allowedUpdates.status = rawUpdates.status;
      }
      if (rawUpdates.commissionType === 'percentage' || rawUpdates.commissionType === 'fixed') {
        allowedUpdates.commissionType = rawUpdates.commissionType;
      }
      if (typeof rawUpdates.commissionValue === 'number' && Number.isFinite(rawUpdates.commissionValue)) {
        allowedUpdates.commissionValue = Math.min(1000, Math.max(0, rawUpdates.commissionValue));
      }
      if (typeof rawUpdates.customerDiscountPercent === 'number' && Number.isFinite(rawUpdates.customerDiscountPercent)) {
        allowedUpdates.customerDiscountPercent = Math.min(50, Math.max(0, rawUpdates.customerDiscountPercent));
      }
      if (typeof rawUpdates.notes === 'string') {
        allowedUpdates.notes = rawUpdates.notes.trim().slice(0, 500);
      }

      await patchFirestoreDocServer('affiliates', affiliateId, allowedUpdates, ctx);
      await writeAdminAuditLogServer(
        {
          actorUid: auth.staff.uid,
          actorEmail: auth.staff.email,
          actorRole: auth.staff.role,
          action: 'update_affiliate',
          targetCollection: 'affiliates',
          targetId: affiliateId,
          details: Object.keys(allowedUpdates).join(',')
        },
        ctx
      );
      return res.status(200).json({ success: true });
    }

    return res.status(400).json({ success: false, error: 'إجراء غير معروف.' });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) || 'تعذر تنفيذ إجراء المسوق.' });
  }
});

app.post('/api/payouts/process', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;

  try {
    const payoutId = typeof req.body?.payoutId === 'string' ? req.body.payoutId.trim() : '';
    const nextStatus = req.body?.status;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
    const transactionRef = typeof req.body?.transactionRef === 'string' ? req.body.transactionRef.trim().slice(0, 120) : '';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(payoutId) || !['approved', 'paid', 'rejected'].includes(nextStatus)) {
      return res.status(400).json({ success: false, error: 'بيانات معالجة الدفعة غير صالحة.' });
    }
    if (!hasServerFirestorePrivilege()) {
      return res.status(503).json({
        success: false,
        error: 'بوابة معالجة السحوبات على الخادم غير مهيأة حالياً.'
      });
    }

    const adminCtx: ServerAuthContext = { preferServiceAccount: true };
    const nowIso = new Date().toISOString();

    await runFirestoreAdminTransaction(
      async (tx) => {
        const payout = await tx.get<Record<string, any>>('payouts', payoutId);
        if (!payout) {
          throw new Error('PAYOUT_NOT_FOUND');
        }

        if (payout.status === 'paid' || payout.status === 'rejected') {
          throw new Error('PAYOUT_ALREADY_FINALIZED');
        }

        const amount = roundCurrency(Math.max(0, Number(payout.amount) || 0));
        if (nextStatus === 'paid' && payout.affiliateId) {
          const aff = await tx.get<Record<string, any>>('affiliates', payout.affiliateId);
          if (!aff) {
            throw new Error('AFFILIATE_NOT_FOUND');
          }
          const currentPending = roundCurrency(Number(aff.pendingBalance || 0));
          if (currentPending < amount) {
            throw new Error(`INSUFFICIENT_PENDING_BALANCE:${currentPending}`);
          }
          tx.update('affiliates', aff.id, {
            pendingBalance: roundCurrency(currentPending - amount),
            paidEarnings: roundCurrency(Number(aff.paidEarnings || 0) + amount),
            updatedAt: nowIso
          });
        }

        tx.update('payouts', payoutId, {
          status: nextStatus,
          processedAt: nowIso,
          adminNotes: notes,
          transactionReference: transactionRef
        });

        const auditId = `adm_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
        tx.create('adminAuditLogs', auditId, {
          id: auditId,
          actorUid: auth.staff.uid,
          ...(auth.staff.email ? { actorEmail: auth.staff.email } : {}),
          actorRole: auth.staff.role,
          action: `process_payout_${nextStatus}`,
          targetCollection: 'payouts',
          targetId: payoutId,
          details: `Affiliate=${payout.affiliateId}, Amount=${amount}${transactionRef ? `, Ref=${transactionRef}` : ''}`,
          createdAt: nowIso
        });
      },
      { maxAttempts: 5, ctx: adminCtx }
    );

    return res.status(200).json({ success: true });
  } catch (error: any) {
    if (error?.message === 'PAYOUT_NOT_FOUND') {
      return res.status(404).json({ success: false, error: 'طلب السحب غير موجود.' });
    }
    if (error?.message === 'PAYOUT_ALREADY_FINALIZED') {
      return res.status(400).json({ success: false, error: 'تمت تسوية أو إغلاق طلب السحب هذا مسبقاً.' });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('INSUFFICIENT_PENDING_BALANCE:')) {
      return res.status(400).json({ success: false, error: 'رصيد المسوق المعلق غير كافٍ لإتمام هذه الدفعة.' });
    }
    if (error instanceof FirestoreTransactionConflictError) {
      return res.status(409).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) || 'تعذر معالجة طلب السحب.' });
  }
});

// 1. Grounded Gemini AI Customer Service Chat
app.post('/api/support/chat', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`support-chat:${getClientIpKey(req)}`, 30, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'تم إرسال عدد كبير من الرسائل خلال وقت قصير. يرجى الانتظار قليلاً.'
      });
    }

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

// Tickets live in Firestore when live rules allow it; until the updated
// firestore.rules are published, a private Supabase bucket is the fallback
// store so tickets still reach the admin panel and the customer.
async function getTicketAnywhere(ticketId: string, staffToken: string): Promise<SupportTicket | null> {
  const fromFirestore = await getSupportTicketAsStaff(ticketId, staffToken).catch(() => null);
  if (fromFirestore) return fromFirestore;
  return getTicketFromFallbackStore<SupportTicket>(ticketId).catch(() => null);
}

async function updateTicketAnywhere(
  ticketId: string,
  existing: SupportTicket,
  updates: Partial<SupportTicket>,
  staffToken: string
): Promise<SupportTicket> {
  try {
    return await updateSupportTicketAsStaff(ticketId, updates, staffToken);
  } catch {
    const merged = { ...existing, ...updates } as SupportTicket;
    await saveTicketToFallbackStore(merged);
    return merged;
  }
}

app.get('/api/support/tickets-list', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول أولًا.' });
    const staffAuth = await verifyStaffAuthorization(token);
    const tickets = await listTicketsFromFallbackStore<SupportTicket>().catch(() => []);
    if (staffAuth.authorized) {
      return res.status(200).json({ success: true, tickets });
    }
    const decoded = await verifyFirebaseIdToken(token).catch(() => null);
    if (!decoded) return res.status(401).json({ success: false, error: 'جلسة الدخول غير صالحة.' });
    return res.status(200).json({
      success: true,
      tickets: tickets.filter((t) => t.userId && t.userId === decoded.uid)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error?.message || 'تعذر جلب التذاكر.' });
  }
});

app.post('/api/support/tickets', async (req, res) => {
  try {
    const rate = checkEmailRateLimit(`support-ticket:${getClientIpKey(req)}`, 15, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'تم إرسال عدة تذاكر خلال وقت قصير. يرجى الانتظار قليلاً.'
      });
    }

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

    const isCustomOrderRequest = subject.startsWith('طلب خاص');
    if (!verifiedUid && !isCustomOrderRequest) {
      return res.status(401).json({
        success: false,
        error: 'سجّل دخولك أولًا للتواصل مع الدعم الفني، حتى ترتبط التذكرة بحسابك وتتابع المحادثة داخل المتجر.'
      });
    }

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

    let ticketStored = true;
    try {
      await createSupportTicketInFirestore(ticket, verifiedUid && token ? token : null);
    } catch (storeErr: any) {
      console.error('[POST /api/support/tickets] Firestore save failed:', storeErr?.message || storeErr);
      ticketStored = await saveTicketToFallbackStore(ticket).catch(() => false);
      if (!ticketStored && !emailResult.sent) {
        return res.status(500).json({
          success: false,
          error: 'تعذر حفظ التذكرة وإرسال البريد حاليًا. يرجى المحاولة لاحقًا أو التواصل عبر واتساب المتجر.'
        });
      }
      // The store was notified by email with the full details and a direct
      // ticket link; do not tell the customer it failed when Flora got it.
    }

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
      ticket,
      stored: ticketStored,
      emailSent: emailResult.sent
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

    const existingTicket = await getTicketAnywhere(ticketId, token);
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
    const updatedTicket = await updateTicketAnywhere(
      ticketId,
      existingTicket,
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


app.post('/api/support/tickets/:ticketId/follow-up', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(ticketId)) {
      return res.status(400).json({ success: false, error: 'معرّف التذكرة غير صالح.' });
    }
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول أولًا.' });
    const decoded = await verifyFirebaseIdToken(token).catch(() => null);
    if (!decoded) return res.status(401).json({ success: false, error: 'جلسة الدخول غير صالحة.' });
    const existing = await getTicketFromFallbackStore<SupportTicket>(ticketId).catch(() => null);
    if (!existing || existing.userId !== decoded.uid) {
      return res.status(404).json({ success: false, error: 'لم يتم العثور على التذكرة ضمن حسابك.' });
    }
    if (existing.status === 'closed') {
      return res.status(400).json({ success: false, error: 'التذكرة مغلقة حاليًا.' });
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 2 || message.length > 3000) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة رسالة واضحة.' });
    }
    const nowIso = new Date().toISOString();
    const updated: SupportTicket = {
      ...existing,
      messages: [...(existing.messages || []), {
        id: `msg_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
        senderRole: 'customer',
        senderName: existing.customerName,
        message,
        createdAt: nowIso
      }],
      status: existing.status === 'replied' ? 'in_progress' : 'new',
      updatedAt: nowIso
    };
    await saveTicketToFallbackStore(updated);
    return res.status(200).json({ success: true, ticket: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error?.message || 'تعذر إرسال المتابعة.' });
  }
});

app.post('/api/support/tickets/:ticketId/status', async (req, res) => {
  try {
    const ticketId = req.params.ticketId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(ticketId)) {
      return res.status(400).json({ success: false, error: 'معرّف التذكرة غير صالح.' });
    }
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول بحساب إداري.' });
    const staffAuth = await verifyStaffAuthorization(token);
    if (!staffAuth.authorized) return res.status(403).json({ success: false, error: 'غير مصرح.' });
    const status = req.body?.status;
    if (!['new', 'in_progress', 'replied', 'closed'].includes(status)) {
      return res.status(400).json({ success: false, error: 'حالة غير صالحة.' });
    }
    const existing = await getTicketFromFallbackStore<SupportTicket>(ticketId).catch(() => null);
    if (!existing) return res.status(404).json({ success: false, error: 'التذكرة غير موجودة.' });
    const nowIso = new Date().toISOString();
    const updated: SupportTicket = {
      ...existing,
      status,
      updatedAt: nowIso,
      closedAt: status === 'closed' ? nowIso : undefined
    };
    await saveTicketToFallbackStore(updated);
    return res.status(200).json({ success: true, ticket: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error?.message || 'تعذر تحديث الحالة.' });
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

    const existingTicket = await getTicketAnywhere(ticketId, token);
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
    const updatedTicket = await updateTicketAnywhere(
      ticketId,
      existingTicket,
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
      res.status(403).json({ success: false, code: 'FORBIDDEN_NOT_STAFF', error: 'هذا الحساب لا يملك صلاحيات الوصول الإداري.' });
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

async function requireAdminOrOwnerAuth(
  req: express.Request,
  res: express.Response
): Promise<{ token: string; staff: { uid: string; email?: string; role: string } } | null> {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return null;
  if (auth.staff.role !== 'owner' && auth.staff.role !== 'admin') {
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ADMIN_ONLY',
      error: 'هذا الإجراء متاح فقط لمالك المتجر أو مدير النظام.'
    });
    return null;
  }
  return auth;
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
export async function handleUnsubscribeRequest(
  rawToken: string,
  persistDoc?: (subId: string, doc: EmailSubscriberRecord) => Promise<boolean>
) {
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

  const isCustomPersist = typeof persistDoc === 'function';
  const writer =
    persistDoc || ((id: string, doc: EmailSubscriberRecord) => setFirestoreDocServer('emailSubscribers', id, doc));
  let persisted = true;
  if (hasServerFirestorePrivilege() || isCustomPersist) {
    try {
      const saved = await writer(subId, nextDoc);
      if (!saved) {
        persisted = false;
      }
    } catch (err: any) {
      console.error('[handleUnsubscribeRequest] Firestore persistence error:', redactSensitiveError(err?.message || err));
      persisted = false;
    }
  }

  if (!persisted) {
    return { valid: true as const, persistenceFailed: true as const };
  }

  const masked = verified.email.replace(/^(.{2})[^@]+(@.*)$/, '$1***$2');
  return {
    valid: true as const,
    persistenceFailed: false as const,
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
  if (outcome.persistenceFailed) {
    return res.status(503).json({
      success: false,
      error: 'تعذر حفظ إلغاء الاشتراك في قاعدة البيانات حالياً. يرجى المحاولة مرة أخرى.'
    });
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
    const uidRate = checkEmailRateLimit(`welcome:uid:${decoded.uid}`, 5, 60_000);
    if (!uidRate.allowed) return res.status(429).json({ success: false, error: 'Rate limit exceeded' });

    const userDoc = await getFirestoreDocServer<{ email?: string; displayName?: string; name?: string }>(
      'users',
      decoded.uid,
      { userIdToken: token }
    ).catch(() => null);

    const cleanEmail = sanitizeEmailAddress(decoded.email || userDoc?.email);
    if (!cleanEmail) {
      return res.status(400).json({ success: false, error: 'No verified user email available.' });
    }

    const rawDisplayName =
      userDoc?.displayName ||
      userDoc?.name ||
      (typeof req.body?.displayName === 'string' ? req.body.displayName : '');
    const displayName = rawDisplayName
      ? rawDisplayName.replace(/[\r\n\0\x00-\x1F\x7F]+/g, ' ').trim().slice(0, 120) || undefined
      : undefined;
    const language = req.body?.language === 'en' ? 'en' : 'ar';

    // Register or safely link subscriber baseline (never overwrites existing opt-in or unsubscribe choices)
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
    } else if (!existingSub.userId || (!existingSub.name && displayName)) {
      await setFirestoreDocServer('emailSubscribers', subId, {
        ...existingSub,
        userId: existingSub.userId || decoded.uid,
        name: existingSub.name || displayName,
        updatedAt: nowIso
      }).catch(() => false);
    }

    const settings = await loadPublicStoreSettingsFast();
    const welcomePromise = triggerWelcomeEmail({
      uid: decoded.uid,
      email: cleanEmail,
      displayName,
      language,
      settings,
      siteOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
      authCtx: { userIdToken: token }
    });
    const result = await Promise.race([
      welcomePromise,
      new Promise<{
        sent: false;
        queued: true;
        deduplicated: false;
        suppressed: false;
        provider: 'none';
        status: 'queued';
        logId: string;
        error: string;
      }>((resolve) =>
        setTimeout(
          () =>
            resolve({
              sent: false,
              queued: true,
              deduplicated: false,
              suppressed: false,
              provider: 'none',
              status: 'queued',
              logId: `welcome_timeout_${decoded.uid}`,
              error: 'Welcome email dispatch exceeded timeout and continued asynchronously.'
            }),
          6000
        )
      )
    ]);

    return res.status(200).json({
      success: true,
      result,
      welcomeEmailSent: Boolean(result.sent),
      welcomeEmailQueued: Boolean(result.queued)
    });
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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

    const rawCtaUrl = typeof req.body?.ctaUrl === 'string' ? req.body.ctaUrl.trim() : '';
    if (rawCtaUrl && !isSafeNavigationUrl(rawCtaUrl)) {
      return res.status(400).json({ success: false, error: 'رابط الزر المرفق غير آمن أو غير صالح.' });
    }

    const settings = await loadPublicStoreSettingsFast();
    const rendered = buildManualOrCampaignEmail({
      language,
      subject,
      headline,
      bodyHtmlOrText: bodyText,
      customerName: typeof req.body?.recipientName === 'string' ? req.body.recipientName.trim() : undefined,
      ctaLabel: typeof req.body?.ctaLabel === 'string' ? req.body.ctaLabel.trim() : undefined,
      ctaUrl: rawCtaUrl || undefined,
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
    const sendOnly = /restricted to only send emails/i.test(domainsRes.error || '');
    return res.status(200).json({
      success: !domainsRes.error,
      ...(sendOnly ? { sendingKeyRestricted: true } : {}),
      connected: !domainsRes.error,
      hasApiKey: true,
      hasWebhookSecret: envSummary.hasWebhookSecret,
      envEnabled: envSummary.envEnabled,
      domains: domainsRes.domains,
      message: sendOnly
        ? 'المفتاح مخصص للإرسال فقط (صلاحيات محدودة وآمنة). لا يمكنه عرض النطاقات؛ أرسل رسالة اختبارية من إنشاء رسالة للتحقق من الإرسال.'
        : domainsRes.error ? redactSensitiveError(domainsRes.error)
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
    const rawCampaignCtaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 300) : '';

    if (rawCampaignCtaUrl && !isSafeNavigationUrl(rawCampaignCtaUrl)) {
      return res.status(400).json({ success: false, error: 'رابط الدعوة للإجراء (CTA URL) غير آمن أو غير صالح.' });
    }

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
      ctaUrl: rawCampaignCtaUrl || FLORA_OFFICIAL_SITE,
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
  const auth = await requireAdminOrOwnerAuth(req, res);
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
    if (
      cronSecret &&
      (timingSafeCompareSecret(headerSecret, cronSecret) || timingSafeCompareSecret(bearer, cronSecret))
    ) {
      // Valid cron secret (requires service account in runtime)
    } else {
      const auth = await requireAdminOrOwnerAuth(req, res);
      if (!auth) return;
      authCtx = { userIdToken: auth.token };
    }

    const result = await processEmailQueueBatch({ authCtx });
    return res.status(200).json({ success: true, ...result });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

// ==========================================
// AI Translation Endpoints (FREE-TIER Gemini API, Staff/Admin ONLY)
// ==========================================
const VALID_TRANSLATION_TYPES = new Set<TranslationEntityType>([
  'product',
  'package',
  'category',
  'occasion',
  'banner',
  'settings'
]);

// ==========================================
// Smart Bulk Products Admin APIs (Staff Only)
// ==========================================
async function loadBulkCatalogMetadata(authCtx: ServerAuthContext): Promise<{
  categories: any[];
  occasions: any[];
  flowerTypes: BulkFlowerTypeOption[];
}> {
  const [categories, occasions, filterSettings] = await Promise.all([
    listFirestoreCollectionServer<any>('categories', { limit: 200 }, authCtx).catch(() => []),
    listFirestoreCollectionServer<any>('occasions', { limit: 200 }, authCtx).catch(() => []),
    getFirestoreDocServer<Record<string, any>>('storeSettings', 'filterSettings', authCtx).catch(() => null)
  ]);

  const rawFlowerTypes = Array.isArray(filterSettings?.flowerTypes) ? filterSettings.flowerTypes : [];
  const flowerTypes: BulkFlowerTypeOption[] =
    rawFlowerTypes.length > 0
      ? rawFlowerTypes
          .filter((f: any) => f && typeof f.value === 'string' && f.value.trim())
          .map((f: any) => ({
            value: String(f.value).trim(),
            label: String(f.name || f.label || f.value).trim(),
            ...((f.nameEn || f.labelEn) ? { labelEn: String(f.nameEn || f.labelEn).trim() } : {})
          }))
      : [
          { value: 'natural', label: 'طبيعي', labelEn: 'Natural' },
          { value: 'artificial', label: 'صناعي', labelEn: 'Artificial' },
          { value: 'satin', label: 'ستان', labelEn: 'Satin' }
        ];

  return { categories, occasions, flowerTypes };
}

app.get('/api/admin/products/bulk-template', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;
  try {
    const authCtx: ServerAuthContext = { userIdToken: auth.token };
    const { categories, occasions, flowerTypes } = await loadBulkCatalogMetadata(authCtx);
    const buffer = await buildExcelTemplateBuffer({ categories, occasions, flowerTypes });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="flora-faten-bulk-template.xlsx"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: redactSensitiveError(err?.message || 'تعذر إنشاء قالب Excel.')
    });
  }
});

app.post('/api/admin/products/bulk-parse', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;
  try {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename.trim().slice(0, 180) : '';
    const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
    if (!filename || !fileBase64) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إرفاق ملف Excel (.xlsx) أو CSV (.csv) صالح.'
      });
    }
    const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > MAX_EXCEL_FILE_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميجابايت).'
      });
    }
    const authCtx: ServerAuthContext = { userIdToken: auth.token };
    const { categories, occasions, flowerTypes } = await loadBulkCatalogMetadata(authCtx);
    const parsed = await parseExcelOrCsvBuffer({
      buffer,
      filename,
      categories,
      occasions,
      flowerTypes
    });
    return res.status(200).json({ success: true, ...parsed });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: redactSensitiveError(err?.message || 'تعذر قراءة الملف المرفوع.')
    });
  }
});

app.post('/api/admin/products/analyze-images', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  const rate = checkEmailRateLimit(`bulk-ai-img:${auth.staff.uid}`, 30, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      stopBatch: true,
      error: 'تم الوصول للحد المؤقت لطلبات تحليل الصور في الدقيقة. تم إيقاف الدفعة لحين انتهاء المهلة.'
    });
  }

  try {
    const groupId = typeof req.body?.groupId === 'string' ? req.body.groupId.trim().slice(0, 120) : `grp_${Date.now()}`;
    const images = Array.isArray(req.body?.images) ? req.body.images : [];
    const authCtx: ServerAuthContext = { userIdToken: auth.token };
    const { categories, occasions, flowerTypes } = await loadBulkCatalogMetadata(authCtx);

    const suggestion = await analyzeProductImagesWithGemini({
      groupId,
      images,
      categories,
      occasions,
      flowerTypes
    });
    return res.status(200).json({ success: true, suggestion });
  } catch (err: any) {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 400;
    return res.status(status).json({
      success: false,
      ...(err?.code ? { code: String(err.code) } : {}),
      ...(err?.stopBatch ? { stopBatch: true } : {}),
      error: redactSensitiveError(err?.message || 'تعذر تحليل الصور بالذكاء الاصطناعي.')
    });
  }
});

app.post('/api/admin/products/bulk-save', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const rawMode = String(req.body?.mode || 'draft');
    const mode: 'keep_row_status' | 'draft' | 'publish' =
      rawMode === 'publish' ? 'publish' : rawMode === 'keep_row_status' ? 'keep_row_status' : 'draft';
    const overwriteExisting = req.body?.overwriteExisting === true;
    const autoTranslate = req.body?.autoTranslate === true;

    const authCtx: ServerAuthContext = { userIdToken: auth.token };
    const { categories } = await loadBulkCatalogMetadata(authCtx);

    const outcome = await executeBulkProductSaveBatch({
      rows,
      mode,
      overwriteExisting,
      categories,
      authContext: authCtx
    });

    // Optional non-blocking auto-translation for newly saved items missing English text
    if (autoTranslate) {
      const toTranslate = outcome.results
        .filter((r) => r.status === 'created' || r.status === 'updated')
        .slice(0, 5);
      for (const item of toTranslate) {
        const srcRow = rows.find((x: any) => String(x?.rowKey || '') === item.rowKey);
        if (srcRow && srcRow.name && !String(srcRow.nameEn || '').trim()) {
          getFirestoreDocServer<Record<string, any>>('products', item.productId, authCtx)
            .then((savedRecord) => {
              if (!savedRecord) return;
              return translateEntityRecord({
                entityType: 'product',
                entityId: item.productId,
                record: savedRecord,
                userBearerToken: auth.token
              });
            })
            .catch(() => undefined);
        }
      }
    }

    return res.status(200).json({ success: true, ...outcome });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: redactSensitiveError(err?.message || 'تعذر حفظ دفعة المنتجات.')
    });
  }
});

app.get('/api/admin/translate/status', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;
  try {
    const [quota, overview, activeJob] = await Promise.all([
      getTranslationQuotaStatus(auth.token),
      scanCatalogTranslationOverview(auth.token),
      getFirestoreDocServer('translationJobs', 'active_backfill', { bearerToken: auth.token }).catch(() => null)
    ]);
    return res.status(200).json({
      success: true,
      quota,
      overview: {
        totalItems: overview.totalItems,
        translatedItems: overview.translatedItems,
        pendingItems: overview.pendingItems,
        failedItems: overview.failedItems,
        deferredItems: overview.deferredItems,
        progressPercent: overview.progressPercent,
        countsByType: overview.countsByType
      },
      job: activeJob
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/admin/translate/entity', async (req, res) => {
  const auth = await requireStaffAuth(req, res);
  if (!auth) return;

  const rate = checkEmailRateLimit(`translate-entity:${auth.staff.uid}`, 20, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'تم تجاوز الحد المسموح به لطلبات الترجمة في الدقيقة. يرجى الانتظار قليلاً.'
    });
  }

  try {
    const entityType = String(req.body?.entityType || '').trim() as TranslationEntityType;
    const entityId = String(req.body?.entityId || '').trim();
    const forceRetranslate = Boolean(req.body?.forceRetranslate);
    const forceOverwriteManual =
      Boolean(req.body?.forceOverwriteManual) &&
      (auth.staff.role === 'owner' || auth.staff.role === 'admin');

    if (!VALID_TRANSLATION_TYPES.has(entityType)) {
      return res.status(400).json({ success: false, code: 'INVALID_ENTITY_TYPE', error: 'نوع المحتوى غير صالح.' });
    }
    if (!entityId || entityId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(entityId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ENTITY_ID', error: 'معرف المحتوى غير صالح.' });
    }
    if (entityType === 'banner' && auth.staff.role !== 'owner' && auth.staff.role !== 'admin') {
      return res.status(403).json({ success: false, code: 'FORBIDDEN_ADMIN_ONLY', error: 'ترجمة البنرات متاحة للمدير أو المالك فقط.' });
    }
    if (entityType === 'settings' && auth.staff.role !== 'owner' && auth.staff.role !== 'admin') {
      return res.status(403).json({ success: false, code: 'FORBIDDEN_ADMIN_ONLY', error: 'ترجمة إعدادات المتجر متاحة للمدير أو المالك فقط.' });
    }

    const collectionName = getCollectionForEntityType(entityType);
    const docData = await getFirestoreDocServer<Record<string, any>>(collectionName, entityId, { bearerToken: auth.token });
    if (!docData) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', error: 'لم يتم العثور على السجل المطلوب للترجمة.' });
    }

    const result = await translateEntityRecord({
      entityType,
      entityId,
      record: { ...docData, id: entityId },
      forceRetranslate,
      forceOverwriteManual,
      userBearerToken: auth.token,
      persist: true
    });

    return res.status(result.deferred ? 429 : 200).json({
      success: result.status !== 'failed',
      ...result
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/admin/translate/batch/start', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;

  const rate = checkEmailRateLimit(`translate-batch-start:${auth.staff.uid}`, 10, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, code: 'RATE_LIMITED', error: 'طلبات متكررة، يرجى الانتظار دقيقة.' });
  }

  try {
    const rawTypes = Array.isArray(req.body?.entityTypes)
      ? req.body.entityTypes.map(String).filter((t: string) => VALID_TRANSLATION_TYPES.has(t as TranslationEntityType))
      : undefined;
    const job = await getOrInitializeBatchJob({
      includeEntityTypes: rawTypes?.length ? (rawTypes as TranslationEntityType[]) : undefined,
      forceOverwriteManual: Boolean(req.body?.forceOverwriteManual),
      reset: Boolean(req.body?.reset),
      startedByUid: auth.staff.uid,
      startedByEmail: auth.staff.email,
      userBearerToken: auth.token
    });
    return res.status(200).json({ success: true, job });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/admin/translate/batch/run', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;

  const rate = checkEmailRateLimit(`translate-batch-run:${auth.staff.uid}`, 12, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, code: 'RATE_LIMITED', error: 'يرجى التمهل بين الدفعات للحفاظ على الحصة المجانية.' });
  }

  try {
    const maxItems = Math.max(1, Math.min(8, Number(req.body?.maxItems || 4)));
    const result = await runBatchTranslationStep({
      maxItems,
      forceOverwriteManual: Boolean(req.body?.forceOverwriteManual),
      userBearerToken: auth.token
    });
    const quota = await getTranslationQuotaStatus(auth.token);
    return res.status(200).json({ success: true, ...result, quota });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

app.post('/api/admin/translate/batch/pause', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;
  try {
    const job = await pauseBatchTranslationJob(auth.token);
    return res.status(200).json({ success: true, job });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: redactSensitiveError(error?.message) });
  }
});

// Dynamic Bilingual Sitemap (/sitemap.xml) preserving existing Arabic URLs + adding /ar, /en, products & packages
app.get('/sitemap.xml', async (req, res) => {
  try {
    const origin = resolvePublicStoreBaseUrl(undefined, process.env.APP_URL || extractSafeRequestOrigin(req));
    const staticRoutes = [
      { path: '', changefreq: 'daily', priority: '1.0' },
      { path: '?tab=products', changefreq: 'daily', priority: '0.9' },
      { path: '?tab=packages', changefreq: 'daily', priority: '0.9' },
      { path: '?tab=about', changefreq: 'monthly', priority: '0.7' },
      { path: '?tab=contact', changefreq: 'monthly', priority: '0.7' },
      { path: '?tab=faq', changefreq: 'monthly', priority: '0.8' },
      { path: '?tab=privacy', changefreq: 'yearly', priority: '0.6' },
      { path: '?tab=terms', changefreq: 'yearly', priority: '0.6' },
      { path: '?tab=delivery-policy', changefreq: 'monthly', priority: '0.7' },
      { path: '?tab=tracking', changefreq: 'weekly', priority: '0.6' }
    ];

    const xmlEscape = (s: string) =>
      String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const urlBlocks: string[] = [];
    const pushPair = (arUrl: string, enUrl: string, changefreq: string, priority: string) => {
      urlBlocks.push(
        `<url><loc>${xmlEscape(arUrl)}</loc><xhtml:link rel="alternate" hreflang="ar" href="${xmlEscape(arUrl)}"/><xhtml:link rel="alternate" hreflang="en" href="${xmlEscape(enUrl)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(arUrl)}"/><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`
      );
      urlBlocks.push(
        `<url><loc>${xmlEscape(enUrl)}</loc><xhtml:link rel="alternate" hreflang="ar" href="${xmlEscape(arUrl)}"/><xhtml:link rel="alternate" hreflang="en" href="${xmlEscape(enUrl)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(arUrl)}"/><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`
      );
    };

    for (const r of staticRoutes) {
      const arUrl = r.path ? `${origin}/${r.path}` : `${origin}/`;
      const enUrl = r.path ? `${origin}/en${r.path}` : `${origin}/en`;
      pushPair(arUrl, enUrl, r.changefreq, r.priority);
    }

    pushPair(`${origin}/blog`, `${origin}/en/blog`, 'daily', '0.8');
    for (const post of BLOG_POSTS) {
      pushPair(`${origin}/blog/${post.slug}`, `${origin}/en/blog/${post.slug}`, 'weekly', '0.7');
    }

    try {
      const [productsSnap, packagesSnap] = await Promise.all([
        getDocs(collection(getServerFirestore(), 'products')).catch(() => null),
        getDocs(collection(getServerFirestore(), 'packages')).catch(() => null)
      ]);
      const products = productsSnap ? productsSnap.docs.map(d => ({ ...d.data(), id: d.id })) : [];
      const packages = packagesSnap ? packagesSnap.docs.map(d => ({ ...d.data(), id: d.id })) : [];
      for (const p of products) {
        if (p?.id && p.isActive !== false) {
          const id = encodeURIComponent(String(p.id));
          pushPair(`${origin}/product/${id}`, `${origin}/en/product/${id}`, 'weekly', '0.8');
        }
      }
      for (const pkg of packages) {
        if (pkg?.id && pkg.isActive !== false) {
          const id = encodeURIComponent(String(pkg.id));
          pushPair(`${origin}/package/${id}`, `${origin}/en/package/${id}`, 'weekly', '0.8');
        }
      }
    } catch {
      // Serve static bilingual routes even if DB list is unavailable
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urlBlocks.join('\n')}\n</urlset>`;
    return res.status(200).set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }).end(xml);
  } catch {
    return res.status(500).end();
  }
});

// Optional, manual administrator-triggered SQL aggregate sync. Never copies customer records.
app.post('/api/admin/reporting/sync', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;
  const config = reportingConfig();
  if (!config) {
    return res.status(503).json({ success: false, code: 'REPORTING_NOT_CONFIGURED', error: 'ربط SQL الآمن غير مهيأ بعد.' });
  }
  try {
    const limit = 2001;
    // Read-only, projected Firestore query using the verified administrator's token.
    // Fail closed on query errors; never write a zero report based on failed reads.
    const orders = await fetchReportingOrders(getFirestoreRestBase(), auth.token, limit);
    if (orders.length >= limit) {
      return res.status(409).json({ success: false, code: 'REPORT_TOO_LARGE', error: 'يلزم تقسيم قراءة الطلبات قبل المزامنة لتجنب تقرير ناقص.' });
    }
    const rows = summarizeDailyOrders(orders);
    await upsertDailyReport(config, rows);
    return res.json({ success: true, rows });
  } catch {
    return res.status(503).json({ success: false, code: 'REPORTING_SYNC_FAILED', error: 'تعذرت مزامنة التقرير. لم يُغيّر أي طلب في Firebase.' });
  }
});

// Admin-only signed upload URL for a product video on free Supabase Storage.
// The service key never leaves the server; the browser PUTs the file directly.
app.post('/api/admin/product-video/sign', async (req, res) => {
  const auth = await requireAdminOrOwnerAuth(req, res);
  if (!auth) return;
  const ext = typeof req.body?.ext === 'string' ? req.body.ext.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const size = Number(req.body?.size);
  if (!Number.isFinite(size) || size <= 0 || size > PRODUCT_VIDEO_MAX_BYTES) {
    return res.status(400).json({ success: false, code: 'VIDEO_TOO_LARGE', error: 'حجم الفيديو يتجاوز الحد الأقصى (50 ميجابايت).' });
  }
  try {
    const signed = await createProductVideoSignedUpload(ext);
    if (!signed) {
      return res.status(503).json({ success: false, code: 'VIDEO_STORAGE_NOT_CONFIGURED', error: 'تخزين الفيديو المجاني غير مهيأ بعد، أو صيغة الفيديو غير مدعومة (MP4 أو WebM أو MOV).' });
    }
    return res.json({ success: true, uploadUrl: signed.uploadUrl, publicUrl: signed.publicUrl });
  } catch {
    return res.status(503).json({ success: false, code: 'VIDEO_STORAGE_UNAVAILABLE', error: 'تعذر تجهيز رفع الفيديو الآن. أعيدي المحاولة، أو الصقي رابط فيديو مباشر في الحقل.' });
  }
});

// Dynamic root-level sitemap routed through the serverless API in production.
app.get(['/catalog-sitemap.xml', '/api/catalog-sitemap.xml'], async (_req, res) => {
  try {
    const snap = await getDocs(collection(getServerFirestore(), 'products'));
    const products = snap.docs.map(d => ({ ...d.data(), id: d.id } as Product));
    return res.status(200).type('application/xml').send(makeCatalogSitemap(products));
  } catch {
    return res.status(503).type('text/plain').send('Catalog sitemap temporarily unavailable');
  }
});

// Public catalog feed: only active public product data, no customer/order information.
app.get('/api/google-shopping-feed.xml', async (_req, res) => {
  try {
    const snap = await getDocs(collection(getServerFirestore(), 'products'));
    const products = snap.docs.map(d => ({ ...d.data(), id: d.id } as Product));
    return res.status(200).type('application/xml').send(makeGoogleCatalogFeed(products));
  } catch {
    return res.status(503).json({ success: false, code: 'CATALOG_UNAVAILABLE' });
  }
});

app.get('/api/catalog-image/:productId', async (req, res) => {
  const id = String(req.params.productId);
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) return res.sendStatus(404);
  const rawIndex = req.query.index;
  const hasIndex = rawIndex !== undefined && rawIndex !== '';
  const requestedIndex = hasIndex ? Number(rawIndex) : null;
  if (hasIndex && (!Number.isInteger(requestedIndex) || requestedIndex! < 0 || requestedIndex! > 20)) {
    return res.sendStatus(404);
  }
  try {
    const snap = await getDoc(doc(getServerFirestore(), 'products', id));
    if (!snap.exists()) return res.sendStatus(404);
    const product = { ...snap.data(), id } as Product;
    if (!catalogProductIsPublished(product)) return res.sendStatus(404);
    const candidates = [product.image, ...(Array.isArray(product.images) ? product.images : [])];
    const startIdx = requestedIndex !== null ? requestedIndex : 0;
    const endIdx = requestedIndex !== null ? requestedIndex + 1 : candidates.length;
    for (let i = startIdx; i < endIdx && i < candidates.length; i++) {
      const parsed = parseInlineCatalogImage(candidates[i]);
      if (!parsed) continue;
      const validation = validateReviewImageBuffer(parsed.buffer, parsed.mime);
      if (!validation.valid || !validation.detectedMime) continue;
      return res.set('X-Content-Type-Options', 'nosniff').type(validation.detectedMime).send(parsed.buffer);
    }
    return res.sendStatus(404);
  } catch {
    return res.sendStatus(503);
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
  return resolveSafeOriginFromHeaders({
    configuredAppUrl: process.env.APP_URL,
    forwardedProto: req.headers['x-forwarded-proto'] as string | undefined,
    forwardedHost: req.headers['x-forwarded-host'] as string | undefined,
    hostHeader: req.get('host'),
    fallbackProtocol: req.protocol
  });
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


// On Vercel the SPA catch-all rewrite would serve static index.html for
// product/package pages, so the server-side title/meta never reaches Google.
// vercel.json routes those paths to this handler instead; it injects the same
// title the browser sets, and falls back to the plain template on any error.
// Blog pages get the same server-side title/meta injection as product pages,
// reading from src/lib/blogPosts.ts so new daily articles need no server change.
app.get(/^\/(?:(?:ar|en)\/)?blog(?:\/[a-z0-9-]+)?\/?$/i, async (req, res, next) => {
  const route = parseBlogRoute(req.path || '');
  if (!route) return next();
  const origin = resolvePublicStoreBaseUrl(undefined, process.env.APP_URL || extractSafeRequestOrigin(req));
  let template: string | null = null;
  for (const candidate of [
    path.resolve(__dirname, 'dist/index.html'),
    path.resolve(__dirname, 'index.html')
  ]) {
    try {
      template = fs.readFileSync(candidate, 'utf-8');
      break;
    } catch {}
  }
  if (!template && origin) {
    try {
      const fetched = await fetch(`${origin.replace(/\/+$/, '')}/index.html`, {
        signal: AbortSignal.timeout(5000)
      });
      if (fetched.ok) template = await fetched.text();
    } catch {}
  }
  if (!template) return next();
  try {
    const post = route.type === 'post' ? getBlogPost(route.slug) : undefined;
    const blogPath = route.type === 'post' ? `/blog/${route.slug}` : '/blog';
    template = injectOpenGraphIntoHtml(template, {
      title: post ? blogPostSeoTitle(post) : BLOG_LIST_SEO_TITLE,
      description: post ? post.description : BLOG_LIST_SEO_DESCRIPTION,
      url: `${origin}${blogPath}`,
      image: post?.image,
      ogType: post ? 'article' : 'website',
      language: 'ar',
      arUrl: `${origin}${blogPath}`,
      enUrl: `${origin}/en${blogPath}`
    } as Parameters<typeof injectOpenGraphIntoHtml>[1]);
  } catch (err) {
    console.warn('Blog OpenGraph SSR fallback:', err);
  }
  return res
    .status(200)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate'
    })
    .end(template);
});

app.get(/^\/(?:(?:ar|en)\/)?(?:product|package)\/[^/]+$/i, async (req, res, next) => {
  const match = shouldRenderItemOpenGraph(req);
  if (!match) return next();
  const origin = process.env.APP_URL || extractSafeRequestOrigin(req);
  let template: string | null = null;
  for (const candidate of [
    path.resolve(__dirname, 'dist/index.html'),
    path.resolve(__dirname, 'index.html')
  ]) {
    try {
      template = fs.readFileSync(candidate, 'utf-8');
      break;
    } catch {}
  }
  if (!template && origin) {
    try {
      const fetched = await fetch(`${origin.replace(/\/+$/, '')}/index.html`, {
        signal: AbortSignal.timeout(5000)
      });
      if (fetched.ok) template = await fetched.text();
    } catch {}
  }
  if (!template) return next();
  try {
    const pathLang = extractLanguageFromPath(req.path || '/').lang;
    const lang: 'ar' | 'en' = pathLang === 'en' ? 'en' : 'ar';
    const meta = await Promise.race([
      resolveItemOpenGraphMeta({
        db: getServerFirestore(),
        match,
        requestOrigin: origin,
        language: lang
      }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('open graph meta timeout')), 5000)
      )
    ]);
    template = injectOpenGraphIntoHtml(template, meta);
  } catch (err) {
    console.warn('Item OpenGraph SSR fallback:', err);
  }
  return res
    .status(200)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate'
    })
    .end(template);
});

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

    // Inject dynamic Open Graph meta tags for /product/:id, /package/:id, /en/product/:id, /en/package/:id, ?product=, ?package=
    app.use(async (req, res, next) => {
      const match = shouldRenderItemOpenGraph(req);
      if (!match) return next();

      try {
        const templatePath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(templatePath, 'utf-8');
        const pathLang = extractLanguageFromPath(req.path || '/').lang;
        const lang: 'ar' | 'en' = pathLang === 'en' ? 'en' : 'ar';
        const meta = await resolveItemOpenGraphMeta({
          db: getServerFirestore(),
          match,
          requestOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
          language: lang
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
          const pathLang = extractLanguageFromPath(req.path || '/').lang;
          const lang: 'ar' | 'en' = pathLang === 'en' ? 'en' : 'ar';
          const meta = await resolveItemOpenGraphMeta({
            db: getServerFirestore(),
            match,
            requestOrigin: process.env.APP_URL || extractSafeRequestOrigin(req),
            language: lang
          });
          const htmlWithOg = injectOpenGraphIntoHtml(template, meta);
          return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(htmlWithOg);
        } catch (err) {
          console.warn('Prod OpenGraph SSR fallback:', err);
        }
      }
      const pathLang = extractLanguageFromPath(req.path || '/').lang;
      if (pathLang === 'en') {
        try {
          const template = fs.readFileSync(distIndexPath, 'utf-8');
          const origin = resolvePublicStoreBaseUrl(undefined, process.env.APP_URL || extractSafeRequestOrigin(req));
          const enHtml = injectOpenGraphIntoHtml(template, {
            title: 'Flora Faten | Luxury Satin Roses & Gifts in Makkah',
            description: 'Handcrafted satin rose bouquets and luxury gifts in Makkah Al-Mukarramah. Scheduled delivery within Makkah only.',
            url: `${origin}/en`,
            ogType: 'website',
            language: 'en',
            arUrl: `${origin}/ar`,
            enUrl: `${origin}/en`
          });
          return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(enHtml);
        } catch {
          // Fallback to static index.html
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


