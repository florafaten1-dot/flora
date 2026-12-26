import crypto from 'node:crypto';
import { Resend } from 'resend';
import type {
  EmailAliasKey,
  EmailAuditLogRecord,
  EmailCampaignRecord,
  EmailDeliveryStatus,
  EmailInboundRecord,
  EmailLogRecord,
  EmailOverviewStats,
  EmailPriority,
  EmailQueueRecord,
  EmailSettings,
  EmailSubscriberRecord,
  EmailTemplateKey,
  EmailTemplateRecord,
  Order,
  Product,
  ProductReview,
  StoreSettings,
  SupportTicket
} from '../types/index.js';
import {
  buildSubscriberDocId,
  escapeEmailHtml,
  sanitizeEmailAddress,
  sanitizeEmailHtml,
  sanitizeFromHeader,
  sanitizeHeaderText,
  stripHtmlToText
} from './emailSanitizer.js';
import {
  buildBackInStockProductEmail,
  buildManualOrCampaignEmail,
  buildOrderConfirmationEmail,
  buildOrderStatusTemplateKey,
  buildReviewAdminEmail,
  buildSupportTicketEmailPair,
  buildTemplatedEmail,
  DEFAULT_EMAIL_TEMPLATES,
  FLORA_OFFICIAL_SITE,
  getOrderStatusLabelEn
} from './emailTemplates.js';
import { getOrderStatusLabelAr } from './deliveryEstimate.js';
import { resolveProductDiscount } from './discountUtils.js';
import {
  getFirestoreDocServer,
  hasServerFirestorePrivilege,
  listFirestoreCollectionServer,
  patchFirestoreDocServer,
  setFirestoreDocServer,
  type ServerAuthContext
} from './serverFirestoreAdmin.js';
import {
  getPermanentProductUrl,
  resolvePublicStoreBaseUrl
} from './shareLinks.js';

export interface ResendSendPayload {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

export interface EmailTransport {
  name: 'resend' | 'mock';
  sendEmail: (payload: ResendSendPayload) => Promise<{ id?: string; error?: string }>;
  listDomains?: () => Promise<{ domains: Array<{ id?: string; name: string; status: string; region?: string }>; error?: string }>;
  getInboundEmail?: (emailId: string) => Promise<{
    subject?: string;
    from?: string;
    to?: string[];
    reply_to?: string[];
    html?: string | null;
    text?: string | null;
    attachments?: Array<{ filename?: string; content_type?: string; size?: number }>;
    created_at?: string;
    error?: string;
  }>;
  verifyWebhook?: (params: {
    payload: string;
    headers: { id: string; timestamp: string; signature: string };
    webhookSecret: string;
  }) => any;
}

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookVerificationError';
  }
}

export class EmailRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailRateLimitError';
  }
}

export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  id: 'general',
  enabled: false,
  mode: 'mock',
  replyTo: 'support@mail.florafaten.store',
  adminNotificationEmail: 'floraf.aten1@gmail.com',
  senderDisplayName: 'Flora Faten Boutique',
  senderAddresses: {
    orders: 'Flora Faten Orders <orders@mail.florafaten.store>',
    support: 'Flora Faten Support <support@mail.florafaten.store>',
    welcome: 'Flora Faten <welcome@mail.florafaten.store>',
    offers: 'Flora Faten Offers <offers@mail.florafaten.store>',
    notifications: 'Flora Faten <notifications@mail.florafaten.store>'
  },
  adminNotifications: {
    newOrder: true,
    orderCancelled: true,
    lowStock: true,
    outOfStock: true,
    newReviewPending: true,
    newSupportTicket: true,
    emailSystemIssue: true,
    bounceRateSpike: true
  },
  lowStockThreshold: 5,
  dailyLimit: 100,
  monthlyLimit: 3000,
  reservedCriticalQuota: 20,
  bounceAlertThresholdPercent: 5,
  updatedAt: '2026-12-14T00:00:00.000Z'
};

// Ephemeral in-memory rate limit buckets & recent webhook dedupe cache (safe per isolate)
const rateBuckets = new Map<string, { count: number; resetAtMs: number }>();
const recentProcessedWebhookIds = new Set<string>();
const ephemeralUnsubscribeSecret = crypto.randomBytes(32).toString('hex');

const STATUS_RANK: Record<EmailDeliveryStatus, number> = {
  queued: 0,
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  failed: 4,
  bounced: 5,
  complained: 6
};

export function redactSensitiveError(msg: unknown): string {
  const str = String(msg || '').slice(0, 500);
  return str
    .replace(/re_[A-Za-z0-9_-]{8,}/g, 're_***REDACTED***')
    .replace(/whsec_[A-Za-z0-9_+/=-]{6,}/g, 'whsec_***REDACTED***')
    .replace(/SG\.[A-Za-z0-9_.-]{8,}/g, 'SG.***REDACTED***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***REDACTED***');
}

export function checkEmailRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const current = rateBuckets.get(bucketKey);
  if (!current || now >= current.resetAtMs) {
    rateBuckets.set(bucketKey, { count: 1, resetAtMs: now + windowMs });
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), retryAfterSec: 0 };
  }
  if (current.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - now) / 1000))
    };
  }
  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - current.count),
    retryAfterSec: 0
  };
}

export function resetRateLimitBucketsForTest() {
  rateBuckets.clear();
  recentProcessedWebhookIds.clear();
}

export function hashIdempotencyDocId(idempotencyKey: string): string {
  const digest = crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 32);
  return `eml_${digest}`;
}

export function isEnvEmailEnabled(): boolean {
  const val = process.env.EMAIL_ENABLED?.trim().toLowerCase();
  return val === 'true' || val === '1' || val === 'yes';
}

export function resolveRuntimeEnvSummary() {
  const hasApiKey = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasWebhookSecret = Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim());
  const envEnabled = isEnvEmailEnabled();
  const replyTo = sanitizeEmailAddress(process.env.RESEND_REPLY_TO) || DEFAULT_EMAIL_SETTINGS.replyTo;
  const adminEmail =
    sanitizeEmailAddress(process.env.ADMIN_NOTIFICATION_EMAIL) ||
    DEFAULT_EMAIL_SETTINGS.adminNotificationEmail;
  const defaultFrom = sanitizeFromHeader(
    process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM,
    DEFAULT_EMAIL_SETTINGS.senderAddresses.notifications
  );

  return {
    hasApiKey,
    hasWebhookSecret,
    envEnabled,
    hasServiceAccount: hasServerFirestorePrivilege(),
    defaultFrom,
    replyTo,
    adminEmail
  };
}

export function createOfficialResendTransport(apiKey?: string): EmailTransport | null {
  const key = (apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  if (!key) return null;
  const client = new Resend(key);

  return {
    name: 'resend',
    sendEmail: async (payload) => {
      try {
        const res = await client.emails.send(
          {
            from: payload.from,
            to: payload.to,
            subject: payload.subject,
            html: payload.html,
            text: payload.text,
            ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
            ...(payload.headers ? { headers: payload.headers } : {})
          },
          payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : undefined
        );
        if (res.error) {
          return { error: redactSensitiveError(res.error.message || 'Resend API error') };
        }
        return { id: res.data?.id };
      } catch (err: any) {
        return { error: redactSensitiveError(err?.message || 'Resend network error') };
      }
    },
    listDomains: async () => {
      try {
        const res = await client.domains.list();
        if (res.error) {
          return { domains: [], error: redactSensitiveError(res.error.message) };
        }
        const list = Array.isArray((res.data as any)?.data) ? (res.data as any).data : [];
        return {
          domains: list.map((d: any) => ({
            id: d.id,
            name: String(d.name || ''),
            status: String(d.status || 'unknown'),
            region: d.region ? String(d.region) : undefined
          }))
        };
      } catch (err: any) {
        return { domains: [], error: redactSensitiveError(err?.message || 'Failed to list domains') };
      }
    },
    getInboundEmail: async (emailId: string) => {
      try {
        const receivingApi = (client.emails as any)?.receiving;
        if (receivingApi && typeof receivingApi.get === 'function') {
          const res = await receivingApi.get(emailId);
          if (res?.error) {
            return { error: redactSensitiveError(res.error.message) };
          }
          return res?.data || {};
        }
        // Fallback direct REST call with official key if receiving SDK method unavailable
        const resp = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(8000)
        });
        if (!resp.ok) {
          return { error: `Resend inbound fetch HTTP ${resp.status}` };
        }
        return await resp.json();
      } catch (err: any) {
        return { error: redactSensitiveError(err?.message || 'Failed to fetch inbound email') };
      }
    },
    verifyWebhook: ({ payload, headers, webhookSecret }) => {
      return client.webhooks.verify({
        payload,
        headers,
        webhookSecret
      });
    }
  };
}

function getUnsubscribeSecret(): string {
  return process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim() || ephemeralUnsubscribeSecret;
}

export function createUnsubscribeToken(email: string, scope: 'marketing' | 'stock_alerts' = 'marketing'): string {
  const cleanEmail = sanitizeEmailAddress(email) || email.trim().toLowerCase();
  const payloadObj = {
    email: cleanEmail,
    scope,
    iat: Math.floor(Date.now() / 1000)
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getUnsubscribeSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): { email: string; scope: 'marketing' | 'stock_alerts' } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getUnsubscribeSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const cleanEmail = sanitizeEmailAddress(parsed?.email);
    if (!cleanEmail) return null;
    const scope = parsed?.scope === 'stock_alerts' ? 'stock_alerts' : 'marketing';
    return { email: cleanEmail, scope };
  } catch {
    return null;
  }
}

export function buildSignedUnsubscribeUrl(
  email: string,
  baseOrigin?: string | null,
  scope: 'marketing' | 'stock_alerts' = 'marketing'
): string {
  const base = resolvePublicStoreBaseUrl(FLORA_OFFICIAL_SITE, baseOrigin).replace(/\/+$/, '');
  const token = createUnsubscribeToken(email, scope);
  return `${base}/unsubscribe?token=${encodeURIComponent(token)}`;
}

export async function loadEmailSettingsServer(ctx?: ServerAuthContext): Promise<EmailSettings> {
  const env = resolveRuntimeEnvSummary();
  let stored: Partial<EmailSettings> | null = null;
  try {
    stored = await getFirestoreDocServer<EmailSettings>('emailSettings', 'general', ctx);
  } catch {
    stored = null;
  }

  if (ctx?.useOrderWorker && !stored) throw new Error('تعذر قراءة إعدادات بريد الطلبات الآمنة.');

  const merged: EmailSettings = {
    ...DEFAULT_EMAIL_SETTINGS,
    ...(stored || {}),
    senderAddresses: {
      ...DEFAULT_EMAIL_SETTINGS.senderAddresses,
      ...(stored?.senderAddresses || {})
    },
    adminNotifications: {
      ...DEFAULT_EMAIL_SETTINGS.adminNotifications,
      ...(stored?.adminNotifications || {})
    },
    replyTo: stored?.replyTo || env.replyTo,
    adminNotificationEmail: stored?.adminNotificationEmail || env.adminEmail
  };

  // Strict env gate: live mode requires EMAIL_ENABLED=true
  if (!env.envEnabled && merged.mode === 'live') {
    merged.mode = 'mock';
  }
  merged.enabled = Boolean(stored?.enabled ?? env.envEnabled) && (env.envEnabled || merged.mode === 'mock');
  return merged;
}

export async function loadEmailTemplateServer(
  templateKey: EmailTemplateKey,
  ctx?: ServerAuthContext
): Promise<EmailTemplateRecord> {
  const base = DEFAULT_EMAIL_TEMPLATES[templateKey];
  try {
    const stored = await getFirestoreDocServer<EmailTemplateRecord>('emailTemplates', templateKey, ctx);
    if (stored) {
      return { ...base, ...stored, id: templateKey, templateKey };
    }
  } catch {
    // Fallback to default
  }
  return base;
}

export async function writeEmailAuditLog(
  entry: Omit<EmailAuditLogRecord, 'id' | 'createdAt'>,
  ctx?: ServerAuthContext
): Promise<void> {
  const nowIso = new Date().toISOString();
  const id = `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await setFirestoreDocServer(
    'emailAuditLogs',
    id,
    {
      ...entry,
      id,
      createdAt: nowIso
    },
    ctx
  ).catch(() => false);
}

export function resolveSenderAddress(
  alias: EmailAliasKey,
  emailSettings: EmailSettings
): string {
  const envDefault = process.env.RESEND_FROM_EMAIL?.trim();
  const configured = emailSettings.senderAddresses?.[alias];
  const fallback = DEFAULT_EMAIL_TEMPLATES[alias === 'orders' ? 'order_confirmation' : 'welcome']
    ? DEFAULT_EMAIL_SETTINGS.senderAddresses[alias]
    : DEFAULT_EMAIL_SETTINGS.senderAddresses.notifications;
  return sanitizeFromHeader(configured || envDefault, fallback);
}

export function resolveReplyToAddress(
  emailSettings: EmailSettings,
  explicitReplyTo?: string
): string | undefined {
  if (explicitReplyTo) {
    const clean = sanitizeEmailAddress(explicitReplyTo);
    if (clean) return clean;
  }
  const envReply = sanitizeEmailAddress(process.env.RESEND_REPLY_TO);
  const cfgReply = sanitizeEmailAddress(emailSettings.replyTo);
  return cfgReply || envReply || undefined;
}

export interface DispatchEmailInput {
  idempotencyKey: string;
  templateKey: EmailTemplateKey | 'manual_message';
  category: 'transactional' | 'support' | 'admin_alert' | 'marketing' | 'manual';
  priority: EmailPriority;
  alias: EmailAliasKey;
  toEmail: string;
  recipientName?: string;
  subject: string;
  html: string;
  text: string;
  language: 'ar' | 'en';
  replyTo?: string;
  orderId?: string;
  orderNumber?: string;
  ticketId?: string;
  campaignId?: string;
  unsubscribeUrl?: string;
  /** Optional override for test mode / mock transport */
  transport?: EmailTransport | null;
  /** Optional explicit auth context */
  authCtx?: ServerAuthContext;
  /** Skip suppression check only for essential transactional receipts if needed (hard_bounce/complained always blocked!) */
  enforceMarketingOptIn?: boolean;
  skipQueueOnFailure?: boolean;
}

export interface DispatchEmailResult {
  sent: boolean;
  queued: boolean;
  deduplicated: boolean;
  suppressed: boolean;
  provider: 'resend' | 'mock' | 'none';
  status: EmailDeliveryStatus;
  logId: string;
  messageId?: string;
  error?: string;
}

export async function dispatchEmailWithCenter(
  input: DispatchEmailInput
): Promise<DispatchEmailResult> {
  const cleanTo = sanitizeEmailAddress(input.toEmail);
  const logId = hashIdempotencyDocId(input.idempotencyKey);
  const nowIso = new Date().toISOString();

  if (!cleanTo) {
    return {
      sent: false,
      queued: false,
      deduplicated: false,
      suppressed: false,
      provider: 'none',
      status: 'failed',
      logId,
      error: 'عنوان البريد الإلكتروني للمستلم غير صالح.'
    };
  }

  const emailSettings = await loadEmailSettingsServer(input.authCtx);

  // 1. Idempotency check in Firestore (prevents duplicates across refreshes & retries)
  try {
    const existingLog = await getFirestoreDocServer<EmailLogRecord>('emailLogs', logId, input.authCtx);
    if (existingLog && existingLog.status !== 'failed') {
      return {
        sent: existingLog.status === 'sent' || existingLog.status === 'delivered',
        queued: existingLog.status === 'queued',
        deduplicated: true,
        suppressed: false,
        provider: existingLog.provider,
        status: existingLog.status,
        logId,
        messageId: existingLog.resendEmailId
      };
    }
  } catch {
    // Non-fatal if DB read unavailable
  }

  // 2. Suppression & Unsubscribe Guard (strictly blocks hard_bounce, complained, and opted-out marketing)
  try {
    const subId = buildSubscriberDocId(cleanTo);
    const subscriber = await getFirestoreDocServer<EmailSubscriberRecord>(
      'emailSubscribers',
      subId,
      input.authCtx
    );
    if (subscriber) {
      if (subscriber.suppressedReason === 'hard_bounce' || subscriber.suppressedReason === 'complained') {
        const suppressedLog: EmailLogRecord = {
          id: logId,
          idempotencyKey: input.idempotencyKey,
          provider: 'none',
          templateKey: input.templateKey,
          category: input.category,
          priority: input.priority,
          toEmail: cleanTo,
          recipientName: input.recipientName,
          fromEmail: resolveSenderAddress(input.alias, emailSettings),
          subject: sanitizeHeaderText(input.subject, 240),
          language: input.language,
          status: subscriber.suppressedReason === 'complained' ? 'complained' : 'bounced',
          orderId: input.orderId,
          orderNumber: input.orderNumber,
          ticketId: input.ticketId,
          campaignId: input.campaignId,
          errorMessage: `تم حظر الإرسال تلقائياً بسبب ${subscriber.suppressedReason}`,
          attempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        await setFirestoreDocServer('emailLogs', logId, suppressedLog, input.authCtx).catch(() => false);
        return {
          sent: false,
          queued: false,
          deduplicated: false,
          suppressed: true,
          provider: 'none',
          status: suppressedLog.status,
          logId,
          error: 'تم حظر الإرسال لهذا البريد لوجود ارتداد نهائي أو بلاغ سبام سابق.'
        };
      }

      if (input.enforceMarketingOptIn && (subscriber.unsubscribed || !subscriber.marketingOptIn)) {
        return {
          sent: false,
          queued: false,
          deduplicated: false,
          suppressed: true,
          provider: 'none',
          status: 'failed',
          logId,
          error: 'العميل ألغى اشتراكه أو لم يوافق على الرسائل التسويقية.'
        };
      }
    }
  } catch {
    // Proceed safely
  }

  const fromEmail = resolveSenderAddress(input.alias, emailSettings);
  const replyTo = resolveReplyToAddress(emailSettings, input.replyTo);
  const safeSubject = sanitizeHeaderText(input.subject, 240);

  // 3. Respect Quota Reservation (Order & Support emails always get priority over Marketing)
  if (input.category === 'marketing') {
    const recentLogs = await listFirestoreCollectionServer<EmailLogRecord>(
      'emailLogs',
      { limit: 250, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
      input.authCtx
    ).catch(() => []);
    const todayPrefix = nowIso.slice(0, 10);
    const todaySentCount = recentLogs.filter(
      (l) => l.createdAt?.startsWith(todayPrefix) && (l.status === 'sent' || l.status === 'delivered')
    ).length;
    const marketingCeiling = Math.max(0, emailSettings.dailyLimit - emailSettings.reservedCriticalQuota);
    if (todaySentCount >= marketingCeiling) {
      return {
        sent: false,
        queued: false,
        deduplicated: false,
        suppressed: false,
        provider: 'none',
        status: 'failed',
        logId,
        error: 'تم بلوغ الحد اليومي المحجوز للرسائل التسويقية لحماية حصة إشعارات الطلبات.'
      };
    }
  }

  // 4. Determine active transport (Explicit mock transport > Official Resend SDK when enabled > Disabled/Mock fallback)
  const envEnabled = isEnvEmailEnabled();
  const effectiveTransport: EmailTransport | null =
    input.transport !== undefined
      ? input.transport
      : envEnabled && emailSettings.enabled && emailSettings.mode === 'live'
      ? createOfficialResendTransport()
      : null;

  const isMockMode =
    input.transport?.name === 'mock' ||
    (emailSettings.enabled && emailSettings.mode === 'mock');

  // Safe disabled default when EMAIL_ENABLED=false and not explicitly testing in mock mode
  if (!effectiveTransport && !isMockMode) {
    const disabledErr = envEnabled
      ? 'نظام البريد متوقف مؤقتاً من إعدادات مركز البريد أو مفتاح RESEND_API_KEY غير مهيأ.'
      : 'إرسال البريد الحقيقي معطل افتراضياً (EMAIL_ENABLED=false) لحين إكمال التحقق من النطاق واعتماد التشغيل.';

    const failLog: EmailLogRecord = {
      id: logId,
      idempotencyKey: input.idempotencyKey,
      provider: 'none',
      templateKey: input.templateKey,
      category: input.category,
      priority: input.priority,
      toEmail: cleanTo,
      recipientName: input.recipientName,
      fromEmail,
      ...(replyTo ? { replyTo } : {}),
      subject: safeSubject,
      language: input.language,
      status: 'failed',
      ...(input.orderId ? { orderId: input.orderId } : {}),
      ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
      ...(input.ticketId ? { ticketId: input.ticketId } : {}),
      ...(input.campaignId ? { campaignId: input.campaignId } : {}),
      errorMessage: disabledErr,
      attempts: 1,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await setFirestoreDocServer('emailLogs', logId, failLog, input.authCtx).catch(() => false);
    return {
      sent: false,
      queued: false,
      deduplicated: false,
      suppressed: false,
      provider: 'none',
      status: 'failed',
      logId,
      error: disabledErr
    };
  }

  // 5. Mock / Test Mode simulated send (never sends external email)
  if (!effectiveTransport && isMockMode) {
    const mockMsgId = `mock_${crypto.randomBytes(6).toString('hex')}`;
    const mockLog: EmailLogRecord = {
      id: logId,
      idempotencyKey: input.idempotencyKey,
      resendEmailId: mockMsgId,
      provider: 'mock',
      templateKey: input.templateKey,
      category: input.category,
      priority: input.priority,
      toEmail: cleanTo,
      recipientName: input.recipientName,
      fromEmail,
      ...(replyTo ? { replyTo } : {}),
      subject: safeSubject,
      language: input.language,
      status: 'sent',
      ...(input.orderId ? { orderId: input.orderId } : {}),
      ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
      ...(input.ticketId ? { ticketId: input.ticketId } : {}),
      ...(input.campaignId ? { campaignId: input.campaignId } : {}),
      attempts: 1,
      lastEventAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await setFirestoreDocServer('emailLogs', logId, mockLog, input.authCtx).catch(() => false);
    return {
      sent: true,
      queued: false,
      deduplicated: false,
      suppressed: false,
      provider: 'mock',
      status: 'sent',
      logId,
      messageId: mockMsgId
    };
  }

  // 6. Execute real Resend SDK (or injected test transport)
  const headers: Record<string, string> = {};
  if (input.unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${input.unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }

  const sendOutcome = await effectiveTransport!.sendEmail({
    from: fromEmail,
    to: [cleanTo],
    subject: safeSubject,
    html: input.html,
    text: input.text,
    replyTo,
    idempotencyKey: input.idempotencyKey,
    headers: Object.keys(headers).length > 0 ? headers : undefined
  });

  if (sendOutcome.error || !sendOutcome.id) {
    const safeError = redactSensitiveError(sendOutcome.error || 'تعذر الإرسال عبر Resend.');
    // Restricted order identity cannot create arbitrary queued messages. Failures remain visible for the owner.
    const shouldQueue = !input.skipQueueOnFailure && input.authCtx?.useOrderWorker !== true;

    const failedOrQueuedLog: EmailLogRecord = {
      id: logId,
      idempotencyKey: input.idempotencyKey,
      provider: effectiveTransport!.name,
      templateKey: input.templateKey,
      category: input.category,
      priority: input.priority,
      toEmail: cleanTo,
      recipientName: input.recipientName,
      fromEmail,
      ...(replyTo ? { replyTo } : {}),
      subject: safeSubject,
      language: input.language,
      status: shouldQueue ? 'queued' : 'failed',
      ...(input.orderId ? { orderId: input.orderId } : {}),
      ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
      ...(input.ticketId ? { ticketId: input.ticketId } : {}),
      ...(input.campaignId ? { campaignId: input.campaignId } : {}),
      errorMessage: safeError,
      attempts: 1,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await setFirestoreDocServer('emailLogs', logId, failedOrQueuedLog, input.authCtx).catch(() => false);

    if (shouldQueue) {
      const nextRetryIso = new Date(Date.now() + 5 * 60_000).toISOString();
      const queueItem: EmailQueueRecord = {
        id: logId,
        idempotencyKey: input.idempotencyKey,
        templateKey: input.templateKey,
        category: input.category,
        priority: input.priority,
        toEmail: cleanTo,
        fromEmail,
        ...(replyTo ? { replyTo } : {}),
        subject: safeSubject,
        html: input.html,
        text: input.text,
        language: input.language,
        ...(input.orderId ? { orderId: input.orderId } : {}),
        ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
        ...(input.ticketId ? { ticketId: input.ticketId } : {}),
        ...(input.campaignId ? { campaignId: input.campaignId } : {}),
        status: 'pending',
        attempts: 1,
        maxAttempts: 4,
        nextAttemptAt: nextRetryIso,
        lastError: safeError,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await setFirestoreDocServer('emailQueue', logId, queueItem, input.authCtx).catch(() => false);
    }

    // Trigger Admin system failure notification (skip recursion if this IS already a system alert)
    if (!input.authCtx?.useOrderWorker && input.templateKey !== 'admin_email_system_issue' && emailSettings.adminNotifications.emailSystemIssue) {
      void notifyAdminEmailSystemIssue({
        templateKey: String(input.templateKey),
        targetEmail: cleanTo,
        errorSummary: safeError,
        errorCode: 'DISPATCH_ERROR',
        transport: input.transport,
        authCtx: input.authCtx
      }).catch(() => {});
    }

    return {
      sent: false,
      queued: shouldQueue,
      deduplicated: false,
      suppressed: false,
      provider: effectiveTransport!.name,
      status: shouldQueue ? 'queued' : 'failed',
      logId,
      error: safeError
    };
  }

  const successLog: EmailLogRecord = {
    id: logId,
    idempotencyKey: input.idempotencyKey,
    resendEmailId: sendOutcome.id,
    provider: effectiveTransport!.name,
    templateKey: input.templateKey,
    category: input.category,
    priority: input.priority,
    toEmail: cleanTo,
    recipientName: input.recipientName,
    fromEmail,
    ...(replyTo ? { replyTo } : {}),
    subject: safeSubject,
    language: input.language,
    status: 'sent',
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
    ...(input.ticketId ? { ticketId: input.ticketId } : {}),
    ...(input.campaignId ? { campaignId: input.campaignId } : {}),
    attempts: 1,
    lastEventAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  await setFirestoreDocServer('emailLogs', logId, successLog, input.authCtx).catch(() => false);

  return {
    sent: true,
    queued: false,
    deduplicated: false,
    suppressed: false,
    provider: effectiveTransport!.name,
    status: 'sent',
    logId,
    messageId: sendOutcome.id
  };
}

// ==========================================
// Event-Driven Notification Helpers
// ==========================================
export async function triggerWelcomeEmail(params: {
  uid: string;
  email: string;
  displayName?: string;
  language?: 'ar' | 'en';
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<DispatchEmailResult> {
  const tpl = await loadEmailTemplateServer('welcome', params.authCtx);
  if (!tpl.enabled) {
    return {
      sent: false,
      queued: false,
      deduplicated: false,
      suppressed: false,
      provider: 'none',
      status: 'failed',
      logId: hashIdempotencyDocId(`welcome:${params.uid}`),
      error: 'قالب الترحيب معطل من لوحة التحكم.'
    };
  }

  const baseUrl = resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const rendered = buildTemplatedEmail({
    templateKey: 'welcome',
    templateOverride: tpl,
    language: params.language || 'ar',
    customerName: params.displayName || undefined,
    ctaUrl: baseUrl,
    settings: params.settings,
    siteOrigin: baseUrl,
    variables: {
      customerName: params.displayName || (params.language === 'en' ? 'Dear Guest' : 'عميلنا العزيز'),
      storeUrl: baseUrl
    }
  });

  return dispatchEmailWithCenter({
    idempotencyKey: `welcome:${params.uid}`,
    templateKey: 'welcome',
    category: 'transactional',
    priority: 'normal',
    alias: tpl.senderAlias || 'welcome',
    toEmail: params.email,
    recipientName: params.displayName,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    language: params.language || 'ar',
    transport: params.transport,
    authCtx: params.authCtx
  });
}

export async function triggerOrderCreatedEmails(params: {
  order: Order;
  settings?: Partial<StoreSettings>;
  language?: 'ar' | 'en';
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<{ customerResult?: DispatchEmailResult; adminResult?: DispatchEmailResult }> {
  const { order, settings } = params;
  const lang = params.language || 'ar';
  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  const out: { customerResult?: DispatchEmailResult; adminResult?: DispatchEmailResult } = {};

  // 1. Customer Order Confirmation (strictly using server-saved order object!)
  if (order.customerEmail && sanitizeEmailAddress(order.customerEmail)) {
    const confirmTpl = await loadEmailTemplateServer('order_confirmation', params.authCtx);
    if (confirmTpl.enabled) {
      const rendered = buildOrderConfirmationEmail({
        order,
        settings,
        template: confirmTpl,
        language: lang,
        siteOrigin: params.siteOrigin
      });
      out.customerResult = await dispatchEmailWithCenter({
        idempotencyKey: `order-confirm:${order.id}`,
        templateKey: 'order_confirmation',
        category: 'transactional',
        priority: 'high',
        alias: confirmTpl.senderAlias || 'orders',
        toEmail: order.customerEmail,
        recipientName: order.customerName,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        language: lang,
        orderId: order.id,
        orderNumber: order.orderNumber,
        transport: params.transport,
        authCtx: params.authCtx
      });
    }
  }

  // 2. Admin New Order Notification
  if (emailSettings.adminNotifications.newOrder) {
    const adminTpl = await loadEmailTemplateServer('admin_new_order', params.authCtx);
    if (adminTpl.enabled) {
      const baseUrl = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
      const adminUrl = `${baseUrl.replace(/\/+$/, '')}/?tab=admin`;
      const addressSummary = `${order.deliveryCity} - ${order.deliveryDistrict}`;
      const renderedAdmin = buildTemplatedEmail({
        templateKey: 'admin_new_order',
        templateOverride: adminTpl,
        language: 'ar',
        ctaUrl: adminUrl,
        settings,
        siteOrigin: baseUrl,
        variables: {
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          orderTotal: order.total,
          deliveryAddress: addressSummary
        }
      });

      out.adminResult = await dispatchEmailWithCenter({
        idempotencyKey: `admin-new-order:${order.id}`,
        templateKey: 'admin_new_order',
        category: 'admin_alert',
        priority: 'high',
        alias: adminTpl.senderAlias || 'orders',
        toEmail: emailSettings.adminNotificationEmail,
        subject: renderedAdmin.subject,
        html: renderedAdmin.html,
        text: renderedAdmin.text,
        language: 'ar',
        replyTo: sanitizeEmailAddress(order.customerEmail) || undefined,
        orderId: order.id,
        orderNumber: order.orderNumber,
        transport: params.transport,
        authCtx: params.authCtx
      });
    }
  }

  return out;
}

export async function triggerOrderStatusChangeEmails(params: {
  order: Order;
  settings?: Partial<StoreSettings>;
  language?: 'ar' | 'en';
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<{ statusResult?: DispatchEmailResult; reviewReminderResult?: DispatchEmailResult; adminCancelResult?: DispatchEmailResult }> {
  const { order, settings } = params;
  const lang = params.language || 'ar';
  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  const baseUrl = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const trackingUrl = `${baseUrl.replace(/\/+$/, '')}/?tab=track&order=${encodeURIComponent(order.orderNumber)}`;
  const results: {
    statusResult?: DispatchEmailResult;
    reviewReminderResult?: DispatchEmailResult;
    adminCancelResult?: DispatchEmailResult;
  } = {};

  const statusTemplateKey = buildOrderStatusTemplateKey(order.status);

  // 1. Customer Status Email
  if (order.customerEmail && sanitizeEmailAddress(order.customerEmail)) {
    const tpl = await loadEmailTemplateServer(statusTemplateKey, params.authCtx);
    if (tpl.enabled) {
      const rendered = buildTemplatedEmail({
        templateKey: statusTemplateKey,
        templateOverride: tpl,
        language: lang,
        customerName: order.customerName,
        ctaUrl: trackingUrl,
        settings,
        siteOrigin: baseUrl,
        variables: {
          customerName: order.customerName,
          orderNumber: order.orderNumber,
          deliveryDate: order.deliveryDate || '',
          deliveryAddress: `${order.deliveryCity} - ${order.deliveryDistrict}`,
          statusLabel: lang === 'en' ? getOrderStatusLabelEn(order.status) : getOrderStatusLabelAr(order.status),
          trackingUrl
        }
      });

      results.statusResult = await dispatchEmailWithCenter({
        idempotencyKey: `order-status:${order.id}:${order.status}`,
        templateKey: statusTemplateKey,
        category: 'transactional',
        priority: 'high',
        alias: tpl.senderAlias || 'orders',
        toEmail: order.customerEmail,
        recipientName: order.customerName,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        language: lang,
        orderId: order.id,
        orderNumber: order.orderNumber,
        transport: params.transport,
        authCtx: params.authCtx
      });
    }

    // 2. Post-completion Review Reminder Email
    if (order.status === 'completed') {
      const reviewTpl = await loadEmailTemplateServer('review_reminder', params.authCtx);
      if (reviewTpl.enabled) {
        const firstItem = Array.isArray(order.items) && order.items[0] ? order.items[0] : null;
        const firstProductUrl = firstItem
          ? getPermanentProductUrl(firstItem.productId, baseUrl)
          : baseUrl;
        const renderedReview = buildTemplatedEmail({
          templateKey: 'review_reminder',
          templateOverride: reviewTpl,
          language: lang,
          customerName: order.customerName,
          ctaUrl: firstProductUrl,
          settings,
          siteOrigin: baseUrl,
          variables: {
            customerName: order.customerName,
            orderNumber: order.orderNumber,
            productName: firstItem?.name || (lang === 'en' ? 'Your Bouquet' : 'باقتك من Flora Faten'),
            productUrl: firstProductUrl
          }
        });

        results.reviewReminderResult = await dispatchEmailWithCenter({
          idempotencyKey: `order-review-reminder:${order.id}`,
          templateKey: 'review_reminder',
          category: 'transactional',
          priority: 'normal',
          alias: reviewTpl.senderAlias || 'notifications',
          toEmail: order.customerEmail,
          recipientName: order.customerName,
          subject: renderedReview.subject,
          html: renderedReview.html,
          text: renderedReview.text,
          language: lang,
          orderId: order.id,
          orderNumber: order.orderNumber,
          transport: params.transport,
          authCtx: params.authCtx
        });
      }
    }
  }

  // 3. Admin Cancellation Notification
  if (order.status === 'cancelled' && emailSettings.adminNotifications.orderCancelled) {
    const cancelAdminTpl = await loadEmailTemplateServer('admin_order_cancelled', params.authCtx);
    if (cancelAdminTpl.enabled) {
      const renderedAdmin = buildTemplatedEmail({
        templateKey: 'admin_order_cancelled',
        templateOverride: cancelAdminTpl,
        language: 'ar',
        ctaUrl: `${baseUrl.replace(/\/+$/, '')}/?tab=admin`,
        settings,
        siteOrigin: baseUrl,
        variables: {
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          orderTotal: order.total
        }
      });

      results.adminCancelResult = await dispatchEmailWithCenter({
        idempotencyKey: `admin-order-cancelled:${order.id}`,
        templateKey: 'admin_order_cancelled',
        category: 'admin_alert',
        priority: 'high',
        alias: cancelAdminTpl.senderAlias || 'orders',
        toEmail: emailSettings.adminNotificationEmail,
        subject: renderedAdmin.subject,
        html: renderedAdmin.html,
        text: renderedAdmin.text,
        language: 'ar',
        orderId: order.id,
        orderNumber: order.orderNumber,
        transport: params.transport,
        authCtx: params.authCtx
      });
    }
  }

  return results;
}

export async function triggerProductStockAlerts(params: {
  product: Product;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<{ adminAlertsSent: number; backInStockSent: number }> {
  const { product, settings } = params;
  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  const baseUrl = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const adminUrl = `${baseUrl.replace(/\/+$/, '')}/?tab=admin`;
  let adminAlertsSent = 0;
  let backInStockSent = 0;

  const colors = Array.isArray(product.colors) ? product.colors : [];
  const depletedColors = colors.filter((c) => c.isActive !== false && Number(c.stock) <= 0);
  const threshold = Number(emailSettings.lowStockThreshold ?? 5);

  // 1. Out of stock (product or any active color)
  if ((Number(product.stock) <= 0 || depletedColors.length > 0) && emailSettings.adminNotifications.outOfStock) {
    const outTpl = await loadEmailTemplateServer('admin_out_of_stock', params.authCtx);
    if (outTpl.enabled) {
      const colorNote =
        depletedColors.length > 0
          ? ` (الألوان النافدة: ${depletedColors.map((c) => c.name).join('، ')})`
          : '';
      const rendered = buildTemplatedEmail({
        templateKey: 'admin_out_of_stock',
        templateOverride: outTpl,
        language: 'ar',
        ctaUrl: adminUrl,
        settings,
        siteOrigin: baseUrl,
        variables: {
          productName: product.name,
          colorNote
        }
      });
      const stamp = new Date().toISOString().slice(0, 13);
      const res = await dispatchEmailWithCenter({
        idempotencyKey: `admin-out-stock:${product.id}:${depletedColors.map((c) => c.id).join(',')}:${stamp}`,
        templateKey: 'admin_out_of_stock',
        category: 'admin_alert',
        priority: 'normal',
        alias: outTpl.senderAlias || 'notifications',
        toEmail: emailSettings.adminNotificationEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        language: 'ar',
        transport: params.transport,
        authCtx: params.authCtx
      });
      if (res.sent) adminAlertsSent += 1;
    }
  } else if (Number(product.stock) > 0 && Number(product.stock) <= threshold && emailSettings.adminNotifications.lowStock) {
    const lowTpl = await loadEmailTemplateServer('admin_low_stock', params.authCtx);
    if (lowTpl.enabled) {
      const rendered = buildTemplatedEmail({
        templateKey: 'admin_low_stock',
        templateOverride: lowTpl,
        language: 'ar',
        ctaUrl: adminUrl,
        settings,
        siteOrigin: baseUrl,
        variables: {
          productName: product.name,
          remainingStock: product.stock
        }
      });
      const stamp = new Date().toISOString().slice(0, 13);
      const res = await dispatchEmailWithCenter({
        idempotencyKey: `admin-low-stock:${product.id}:${product.stock}:${stamp}`,
        templateKey: 'admin_low_stock',
        category: 'admin_alert',
        priority: 'normal',
        alias: lowTpl.senderAlias || 'notifications',
        toEmail: emailSettings.adminNotificationEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        language: 'ar',
        transport: params.transport,
        authCtx: params.authCtx
      });
      if (res.sent) adminAlertsSent += 1;
    }
  }

  // 2. Back in stock alerts to waiting subscribers when stock > 0
  if (Number(product.stock) > 0 && product.isActive !== false) {
    const subscribers = await listFirestoreCollectionServer<EmailSubscriberRecord>(
      'emailSubscribers',
      {
        whereField: 'stockAlertProductIds',
        whereOp: 'ARRAY_CONTAINS',
        whereValue: product.id,
        limit: 100
      },
      params.authCtx
    ).catch(() => []);

    const stockTpl = await loadEmailTemplateServer('back_in_stock', params.authCtx);
    if (stockTpl.enabled && subscribers.length > 0) {
      const restockKeyStamp = product.updatedAt || new Date().toISOString().slice(0, 10);
      for (const sub of subscribers) {
        if (!sub.email || sub.suppressedReason) continue;
        const lang = sub.language === 'en' ? 'en' : 'ar';
        const unsubUrl = buildSignedUnsubscribeUrl(sub.email, baseUrl, 'stock_alerts');
        const rendered = buildBackInStockProductEmail({
          product,
          subscriberName: sub.name,
          language: lang,
          settings,
          templateOverride: stockTpl,
          unsubscribeUrl: unsubUrl,
          siteOrigin: baseUrl
        });
        const sendRes = await dispatchEmailWithCenter({
          idempotencyKey: `back-in-stock:${product.id}:${sub.id}:${restockKeyStamp}`,
          templateKey: 'back_in_stock',
          category: 'transactional',
          priority: 'normal',
          alias: stockTpl.senderAlias || 'notifications',
          toEmail: sub.email,
          recipientName: sub.name,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          language: lang,
          unsubscribeUrl: unsubUrl,
          transport: params.transport,
          authCtx: params.authCtx
        });
        if (sendRes.sent) {
          backInStockSent += 1;
          const remainingIds = (sub.stockAlertProductIds || []).filter((id) => id !== product.id);
          await patchFirestoreDocServer(
            'emailSubscribers',
            sub.id,
            {
              stockAlertProductIds: remainingIds,
              updatedAt: new Date().toISOString()
            },
            params.authCtx
          ).catch(() => false);
        }
      }
    }
  }

  return { adminAlertsSent, backInStockSent };
}

export async function triggerNewReviewAdminNotification(params: {
  review: ProductReview;
  productName: string;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<DispatchEmailResult | null> {
  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  if (!emailSettings.adminNotifications.newReviewPending) return null;

  const tpl = await loadEmailTemplateServer('admin_new_review', params.authCtx);
  if (!tpl.enabled) return null;

  const baseUrl = resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const rendered = buildReviewAdminEmail({
    review: params.review,
    productName: params.productName,
    adminUrl: `${baseUrl.replace(/\/+$/, '')}/?tab=admin`,
    settings: params.settings,
    templateOverride: tpl,
    siteOrigin: baseUrl
  });

  return dispatchEmailWithCenter({
    idempotencyKey: `admin-new-review:${params.review.id}`,
    templateKey: 'admin_new_review',
    category: 'admin_alert',
    priority: 'normal',
    alias: tpl.senderAlias || 'notifications',
    toEmail: emailSettings.adminNotificationEmail,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    language: 'ar',
    transport: params.transport,
    authCtx: params.authCtx
  });
}

export async function triggerSupportTicketCreatedCustomerEmail(params: {
  ticket: SupportTicket;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<DispatchEmailResult | null> {
  const tpl = await loadEmailTemplateServer('support_ticket_received', params.authCtx);
  if (!tpl.enabled) return null;
  const rendered = buildSupportTicketEmailPair({
    ticket: params.ticket,
    adminUrl: '',
    settings: params.settings,
    templateOverride: tpl,
    siteOrigin: params.siteOrigin
  });

  return dispatchEmailWithCenter({
    idempotencyKey: `support-ticket-received:${params.ticket.id}`,
    templateKey: 'support_ticket_received',
    category: 'support',
    priority: 'high',
    alias: tpl.senderAlias || 'support',
    toEmail: params.ticket.customerEmail,
    recipientName: params.ticket.customerName,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    language: 'ar',
    ticketId: params.ticket.id,
    transport: params.transport,
    authCtx: params.authCtx
  });
}

export async function notifyAdminEmailSystemIssue(params: {
  templateKey: string;
  targetEmail: string;
  errorSummary: string;
  errorCode: string;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<DispatchEmailResult | null> {
  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  if (!emailSettings.adminNotifications.emailSystemIssue) return null;

  const tpl = await loadEmailTemplateServer('admin_email_system_issue', params.authCtx);
  if (!tpl.enabled) return null;

  const masked = params.targetEmail.replace(/^(.{2})[^@]+(@.*)$/, '$1***$2');
  const rendered = buildTemplatedEmail({
    templateKey: 'admin_email_system_issue',
    templateOverride: tpl,
    language: 'ar',
    ctaUrl: `${FLORA_OFFICIAL_SITE}/?tab=admin&adminTab=email_center`,
    variables: {
      errorCode: params.errorCode,
      templateKey: params.templateKey,
      targetMasked: masked,
      errorSummary: redactSensitiveError(params.errorSummary)
    }
  });

  const hourWindow = new Date().toISOString().slice(0, 13);
  return dispatchEmailWithCenter({
    idempotencyKey: `admin-email-issue:${params.errorCode}:${hourWindow}`,
    templateKey: 'admin_email_system_issue',
    category: 'admin_alert',
    priority: 'high',
    alias: 'notifications',
    toEmail: emailSettings.adminNotificationEmail,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    language: 'ar',
    transport: params.transport,
    authCtx: params.authCtx,
    skipQueueOnFailure: true
  });
}

// ==========================================
// Webhook Processor (Svix Raw Body + Dedup + Out-of-Order + Inbound)
// ==========================================
export interface ProcessWebhookResult {
  handled: boolean;
  duplicate: boolean;
  eventType: string;
  resendEmailId?: string;
  logUpdated?: boolean;
  inboundSaved?: boolean;
}

export async function processResendWebhookEvent(params: {
  rawBody: string;
  headers: {
    id: string;
    timestamp: string;
    signature: string;
  };
  webhookSecret?: string;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<ProcessWebhookResult> {
  const secret = (params.webhookSecret ?? process.env.RESEND_WEBHOOK_SECRET ?? '').trim();
  if (!secret) {
    throw new WebhookVerificationError('سر توقيع Resend Webhook غير مهيأ على الخادم.');
  }
  if (!params.headers.id || !params.headers.timestamp || !params.headers.signature) {
    throw new WebhookVerificationError('ترويسات التحقق Svix مفقودة.');
  }

  // Deduplicate immediate delivery repeats
  if (recentProcessedWebhookIds.has(params.headers.id)) {
    return { handled: true, duplicate: true, eventType: 'duplicate' };
  }

  let verifiedEvent: any;
  try {
    if (params.transport?.verifyWebhook) {
      verifiedEvent = params.transport.verifyWebhook({
        payload: params.rawBody,
        headers: params.headers,
        webhookSecret: secret
      });
    } else {
      const verifierClient = new Resend(process.env.RESEND_API_KEY?.trim() || 're_webhook_verify_only');
      verifiedEvent = verifierClient.webhooks.verify({
        payload: params.rawBody,
        headers: {
          id: params.headers.id,
          timestamp: params.headers.timestamp,
          signature: params.headers.signature
        },
        webhookSecret: secret
      });
    }
  } catch (err: any) {
    throw new WebhookVerificationError(
      redactSensitiveError(err?.message || 'فشل التحقق من توقيع Resend Webhook.')
    );
  }

  recentProcessedWebhookIds.add(params.headers.id);
  if (recentProcessedWebhookIds.size > 500) {
    const first = recentProcessedWebhookIds.values().next().value;
    if (first) recentProcessedWebhookIds.delete(first);
  }

  const eventType = String(verifiedEvent?.type || '');
  const data = verifiedEvent?.data || {};
  const resendEmailId = typeof data.email_id === 'string' ? data.email_id : undefined;
  const nowIso = new Date().toISOString();

  // 1. Handle Resend Inbound (`email.received`)
  if (eventType === 'email.received' && resendEmailId) {
    const docId = `inb_${resendEmailId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const existingInbound = await getFirestoreDocServer<EmailInboundRecord>('emailInbound', docId, params.authCtx).catch(() => null);
    if (existingInbound) {
      return { handled: true, duplicate: true, eventType, resendEmailId, inboundSaved: false };
    }

    const activeTransport = params.transport || createOfficialResendTransport();
    const fetchedBody = activeTransport?.getInboundEmail
      ? await activeTransport.getInboundEmail(resendEmailId)
      : {};

    const rawHtml = typeof fetchedBody?.html === 'string' ? fetchedBody.html : '';
    const sanitizedHtml = rawHtml
      ? sanitizeEmailHtml(rawHtml)
      : `<p>${escapeEmailHtml(typeof fetchedBody?.text === 'string' ? fetchedBody.text : '')}</p>`;
    const textBody =
      typeof fetchedBody?.text === 'string' && fetchedBody.text.trim()
        ? fetchedBody.text.trim().slice(0, 30000)
        : stripHtmlToText(sanitizedHtml).slice(0, 30000);

    const rawFrom = String(fetchedBody?.from || data.from || 'unknown@example.com');
    const nameMatch = rawFrom.match(/^([^<>]{1,100})<([^<>]+)>$/);
    const fromEmail = sanitizeEmailAddress(rawFrom) || 'unknown@invalid.local';
    const fromName = nameMatch ? nameMatch[1].replace(/"/g, '').trim() : undefined;

    const toAddresses = Array.isArray(data.to)
      ? data.to.map((addr: unknown) => sanitizeEmailAddress(addr)).filter((v: string | null): v is string => Boolean(v))
      : [];

    const inboundDoc: EmailInboundRecord = {
      id: docId,
      resendEmailId,
      fromEmail,
      ...(fromName ? { fromName } : {}),
      toAddresses,
      ...(Array.isArray(fetchedBody?.reply_to) && fetchedBody.reply_to[0]
        ? { replyTo: sanitizeEmailAddress(fetchedBody.reply_to[0]) || undefined }
        : {}),
      subject: sanitizeHeaderText(fetchedBody?.subject || data.subject || '(بدون عنوان)', 240),
      textBody,
      htmlSanitized: sanitizedHtml,
      attachmentsMeta: Array.isArray(data.attachments || fetchedBody?.attachments)
        ? (data.attachments || fetchedBody?.attachments).slice(0, 10).map((a: any) => ({
            filename: sanitizeHeaderText(a?.filename || 'attachment', 120),
            contentType: sanitizeHeaderText(a?.content_type || 'application/octet-stream', 80),
            ...(typeof a?.size === 'number' ? { size: a.size } : {})
          }))
        : [],
      isRead: false,
      isArchived: false,
      receivedAt: String(data.created_at || fetchedBody?.created_at || nowIso),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await setFirestoreDocServer('emailInbound', docId, inboundDoc, params.authCtx).catch(() => false);
    return {
      handled: true,
      duplicate: false,
      eventType,
      resendEmailId,
      inboundSaved: true
    };
  }

  // 2. Map Outbound Status Webhook Events with Out-of-Order Guard
  const statusMap: Record<string, EmailDeliveryStatus> = {
    'email.sent': 'sent',
    'email.delivered': 'delivered',
    'email.delivery_delayed': 'delivery_delayed',
    'email.bounced': 'bounced',
    'email.complained': 'complained',
    'email.failed': 'failed'
  };
  const nextStatus = statusMap[eventType];
  if (!nextStatus || !resendEmailId) {
    return { handled: true, duplicate: false, eventType, resendEmailId, logUpdated: false };
  }

  const matchedLogs = await listFirestoreCollectionServer<EmailLogRecord>(
    'emailLogs',
    { whereField: 'resendEmailId', whereOp: 'EQUAL', whereValue: resendEmailId, limit: 5 },
    params.authCtx
  ).catch(() => []);

  let logUpdated = false;
  for (const log of matchedLogs) {
    const processed = Array.isArray(log.processedEventIds) ? log.processedEventIds : [];
    if (processed.includes(params.headers.id)) {
      return { handled: true, duplicate: true, eventType, resendEmailId, logUpdated: false };
    }

    const currentRank = STATUS_RANK[log.status] ?? 0;
    const nextRank = STATUS_RANK[nextStatus] ?? 0;
    const resolvedStatus = nextRank >= currentRank ? nextStatus : log.status;
    const bounceType =
      eventType === 'email.bounced'
        ? String(data?.bounce?.type || '').toLowerCase() === 'soft'
          ? 'soft'
          : 'hard'
        : log.bounceType ?? null;

    await patchFirestoreDocServer(
      'emailLogs',
      log.id,
      {
        status: resolvedStatus,
        ...(bounceType ? { bounceType } : {}),
        ...(data?.failed?.reason || data?.bounce?.message
          ? { errorMessage: redactSensitiveError(data?.failed?.reason || data?.bounce?.message) }
          : {}),
        processedEventIds: [...processed.slice(-24), params.headers.id],
        lastEventAt: String(verifiedEvent?.created_at || nowIso),
        updatedAt: nowIso
      },
      params.authCtx
    ).catch(() => false);
    logUpdated = true;

    // Suppress future emails on Hard Bounce or Spam Complaint
    if (
      (eventType === 'email.complained' || (eventType === 'email.bounced' && bounceType === 'hard')) &&
      log.toEmail
    ) {
      const subId = buildSubscriberDocId(log.toEmail);
      const suppressedReason = eventType === 'email.complained' ? 'complained' : 'hard_bounce';
      await setFirestoreDocServer(
        'emailSubscribers',
        subId,
        {
          id: subId,
          email: log.toEmail,
          marketingOptIn: false,
          unsubscribed: true,
          unsubscribedAt: nowIso,
          suppressedReason,
          suppressedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        },
        params.authCtx
      ).catch(() => false);
    }
  }

  // Monitor bounce rate spike & system failure alerts
  if (eventType === 'email.failed') {
    await notifyAdminEmailSystemIssue({
      templateKey: matchedLogs[0]?.templateKey || 'resend_webhook',
      targetEmail: matchedLogs[0]?.toEmail || String(data.to?.[0] || 'unknown'),
      errorSummary: String(data?.failed?.reason || 'Resend email.failed webhook event'),
      errorCode: 'WEBHOOK_EMAIL_FAILED',
      transport: params.transport,
      authCtx: params.authCtx
    }).catch(() => {});
  }

  if (eventType === 'email.bounced' || eventType === 'email.complained') {
    const emailSettings = await loadEmailSettingsServer(params.authCtx);
    if (emailSettings.adminNotifications.bounceRateSpike) {
      const recent = await listFirestoreCollectionServer<EmailLogRecord>(
        'emailLogs',
        { limit: 100, orderByField: 'createdAt', orderDirection: 'DESCENDING' },
        params.authCtx
      ).catch(() => []);
      if (recent.length >= 10) {
        const badCount = recent.filter((r) => r.status === 'bounced' || r.status === 'complained').length;
        const pct = Math.round((badCount / recent.length) * 100);
        if (pct >= emailSettings.bounceAlertThresholdPercent) {
          const tpl = await loadEmailTemplateServer('admin_bounce_spike', params.authCtx);
          if (tpl.enabled) {
            const rendered = buildTemplatedEmail({
              templateKey: 'admin_bounce_spike',
              templateOverride: tpl,
              language: 'ar',
              ctaUrl: `${FLORA_OFFICIAL_SITE}/?tab=admin&adminTab=email_center`,
              variables: {
                bouncePercent: pct,
                thresholdPercent: emailSettings.bounceAlertThresholdPercent
              }
            });
            await dispatchEmailWithCenter({
              idempotencyKey: `admin-bounce-spike:${nowIso.slice(0, 13)}`,
              templateKey: 'admin_bounce_spike',
              category: 'admin_alert',
              priority: 'high',
              alias: 'notifications',
              toEmail: emailSettings.adminNotificationEmail,
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
              language: 'ar',
              transport: params.transport,
              authCtx: params.authCtx,
              skipQueueOnFailure: true
            }).catch(() => {});
          }
        }
      }
    }
  }

  return {
    handled: true,
    duplicate: false,
    eventType,
    resendEmailId,
    logUpdated
  };
}

// ==========================================
// Queue Processor & Campaign Execution (Vercel Serverless Safe)
// ==========================================
export async function processEmailQueueBatch(params?: {
  limit?: number;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<{ processed: number; succeeded: number; rescheduled: number; deadLettered: number }> {
  const maxBatch = Math.min(25, Math.max(1, params?.limit ?? 10));
  const pending = await listFirestoreCollectionServer<EmailQueueRecord>(
    'emailQueue',
    { whereField: 'status', whereOp: 'EQUAL', whereValue: 'pending', limit: 60 },
    params?.authCtx
  ).catch(() => []);

  const nowMs = Date.now();
  const priorityOrder: Record<EmailPriority, number> = { high: 0, normal: 1, low: 2 };
  const dueItems = pending
    .filter((item) => new Date(item.nextAttemptAt || 0).getTime() <= nowMs)
    .sort((a, b) => {
      const pDiff = (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    })
    .slice(0, maxBatch);

  let processed = 0;
  let succeeded = 0;
  let rescheduled = 0;
  let deadLettered = 0;

  for (const item of dueItems) {
    processed += 1;
    const nowIso = new Date().toISOString();
    const res = await dispatchEmailWithCenter({
      idempotencyKey: `${item.idempotencyKey}:retry:${item.attempts + 1}`,
      templateKey: item.templateKey,
      category: item.category,
      priority: item.priority,
      alias: item.category === 'support' ? 'support' : item.category === 'marketing' ? 'offers' : 'orders',
      toEmail: item.toEmail,
      subject: item.subject,
      html: item.html,
      text: item.text,
      language: item.language,
      replyTo: item.replyTo,
      orderId: item.orderId,
      orderNumber: item.orderNumber,
      ticketId: item.ticketId,
      campaignId: item.campaignId,
      transport: params?.transport,
      authCtx: params?.authCtx,
      skipQueueOnFailure: true
    });

    if (res.sent) {
      succeeded += 1;
      await patchFirestoreDocServer(
        'emailQueue',
        item.id,
        { status: 'completed', attempts: item.attempts + 1, updatedAt: nowIso },
        params?.authCtx
      ).catch(() => false);
      await patchFirestoreDocServer(
        'emailLogs',
        item.id,
        { status: 'sent', resendEmailId: res.messageId, attempts: item.attempts + 1, updatedAt: nowIso },
        params?.authCtx
      ).catch(() => false);
    } else if (res.suppressed || item.attempts + 1 >= item.maxAttempts) {
      deadLettered += 1;
      await patchFirestoreDocServer(
        'emailQueue',
        item.id,
        {
          status: 'dead_letter',
          attempts: item.attempts + 1,
          lastError: res.error || 'Exceeded max retries',
          updatedAt: nowIso
        },
        params?.authCtx
      ).catch(() => false);
    } else {
      rescheduled += 1;
      const backoffMinutes = Math.pow(2, item.attempts + 1) * 5;
      await patchFirestoreDocServer(
        'emailQueue',
        item.id,
        {
          status: 'pending',
          attempts: item.attempts + 1,
          nextAttemptAt: new Date(Date.now() + backoffMinutes * 60_000).toISOString(),
          lastError: res.error || 'Retry scheduled',
          updatedAt: nowIso
        },
        params?.authCtx
      ).catch(() => false);
    }
  }

  return { processed, succeeded, rescheduled, deadLettered };
}

export async function executeMarketingCampaign(params: {
  campaign: EmailCampaignRecord;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  transport?: EmailTransport | null;
  authCtx?: ServerAuthContext;
}): Promise<EmailCampaignRecord> {
  const { campaign, settings } = params;
  if (!campaign.approvedByUid || (campaign.status !== 'approved' && campaign.status !== 'scheduled')) {
    throw new Error('يُمنع إرسال أي حملة تسويقية قبل اعتمادها صراحة من الإدارة.');
  }

  const emailSettings = await loadEmailSettingsServer(params.authCtx);
  const allSubscribers = await listFirestoreCollectionServer<EmailSubscriberRecord>(
    'emailSubscribers',
    { limit: 500 },
    params.authCtx
  ).catch(() => []);

  const eligible = allSubscribers.filter((sub) => {
    if (!sub.email || sub.unsubscribed || !sub.marketingOptIn || sub.suppressedReason) {
      return false;
    }
    if (campaign.targetSegment === 'past_buyers' && !sub.hasCompletedOrder) {
      return false;
    }
    return true;
  });

  const skippedSuppressed = allSubscribers.length - eligible.length;
  const nowIso = new Date().toISOString();
  const baseUrl = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  let sent = 0;
  let failed = 0;

  for (const sub of eligible) {
    const lang = campaign.language || sub.language || 'ar';
    const isEn = lang === 'en';
    const unsubUrl = buildSignedUnsubscribeUrl(sub.email, baseUrl, 'marketing');
    const rendered = buildManualOrCampaignEmail({
      language: lang,
      subject: isEn ? campaign.subjectEn : campaign.subjectAr,
      headline: isEn ? campaign.headlineEn : campaign.headlineAr,
      bodyHtmlOrText: isEn ? campaign.bodyEn : campaign.bodyAr,
      customerName: sub.name,
      ctaLabel: campaign.ctaLabelAr || (isEn ? 'Explore Offers' : 'تصفح العروض الآن'),
      ctaUrl: campaign.ctaUrl || baseUrl,
      unsubscribeUrl: unsubUrl,
      settings,
      siteOrigin: baseUrl
    });

    const res = await dispatchEmailWithCenter({
      idempotencyKey: `campaign:${campaign.id}:${sub.id}`,
      templateKey: 'marketing_offer',
      category: 'marketing',
      priority: 'low',
      alias: 'offers',
      toEmail: sub.email,
      recipientName: sub.name,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      language: lang,
      campaignId: campaign.id,
      unsubscribeUrl: unsubUrl,
      enforceMarketingOptIn: true,
      transport: params.transport,
      authCtx: params.authCtx,
      skipQueueOnFailure: true
    });

    if (res.sent) sent += 1;
    else failed += 1;
  }

  const updatedCampaign: EmailCampaignRecord = {
    ...campaign,
    status: 'completed',
    sentAt: nowIso,
    updatedAt: nowIso,
    stats: {
      totalTargets: eligible.length,
      sent,
      failed,
      skippedSuppressed
    }
  };

  await setFirestoreDocServer('emailCampaigns', campaign.id, updatedCampaign, params.authCtx).catch(() => false);
  return updatedCampaign;
}

export function computeEmailOverviewStats(
  logs: EmailLogRecord[],
  inbound: EmailInboundRecord[],
  emailSettings: EmailSettings
): EmailOverviewStats {
  const nowIso = new Date().toISOString();
  const todayPrefix = nowIso.slice(0, 10);
  const monthPrefix = nowIso.slice(0, 7);

  let sent = 0;
  let delivered = 0;
  let delayed = 0;
  let bounced = 0;
  let complained = 0;
  let failed = 0;
  let queued = 0;
  let todaySent = 0;
  let monthSent = 0;

  for (const l of logs) {
    if (l.status === 'sent') sent += 1;
    else if (l.status === 'delivered') delivered += 1;
    else if (l.status === 'delivery_delayed') delayed += 1;
    else if (l.status === 'bounced') bounced += 1;
    else if (l.status === 'complained') complained += 1;
    else if (l.status === 'failed') failed += 1;
    else if (l.status === 'queued') queued += 1;

    const countedAsSent = l.status === 'sent' || l.status === 'delivered' || l.status === 'delivery_delayed';
    if (countedAsSent && l.createdAt?.startsWith(todayPrefix)) todaySent += 1;
    if (countedAsSent && l.createdAt?.startsWith(monthPrefix)) monthSent += 1;
  }

  const total = logs.length;
  const bounceRatePercent =
    total > 0 ? Math.round(((bounced + complained) / total) * 1000) / 10 : 0;

  return {
    total,
    sent,
    delivered,
    delayed,
    bounced,
    complained,
    failed,
    queued,
    todaySent,
    monthSent,
    bounceRatePercent,
    dailyLimit: emailSettings.dailyLimit,
    monthlyLimit: emailSettings.monthlyLimit,
    remainingToday: Math.max(0, emailSettings.dailyLimit - todaySent),
    remainingMonth: Math.max(0, emailSettings.monthlyLimit - monthSent),
    inboundUnread: inbound.filter((i) => !i.isRead && !i.isArchived).length
  };
}

