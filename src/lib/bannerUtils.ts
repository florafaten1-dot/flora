import { Banner, BannerLinkType } from '../types';

export const BANNER_ALLOWED_FIELDS = [
  'id',
  'title',
  'titleEn',
  'subtitle',
  'subtitleEn',
  'imageUrl',
  'mobileImageUrl',
  'altText',
  'altTextEn',
  'linkType',
  'linkValue',
  'buttonText',
  'buttonTextEn',
  'isActive',
  'order',
  'startDate',
  'endDate',
  'objectFit',
  'translationMeta',
  'createdAt',
  'updatedAt'
] as const;

const ALLOWED_LINK_TYPES: BannerLinkType[] = ['none', 'category', 'product', 'page', 'custom'];
const ALLOWED_OBJECT_FITS: Array<'cover' | 'contain' | 'fill'> = ['cover', 'contain', 'fill'];

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeOptionalDateString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = parseBannerScheduleDate(trimmed, 'start');
  if (!parsed) return undefined;
  return trimmed.slice(0, 64);
}

export function parseBannerScheduleDate(
  rawValue: string | undefined | null,
  boundary: 'start' | 'end'
): Date | null {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  // Date-only input (`YYYY-MM-DD`) should span the full local calendar day
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt =
      boundary === 'start'
        ? new Date(y, m - 1, d, 0, 0, 0, 0)
        : new Date(y, m - 1, d, 23, 59, 59, 999);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isBannerActiveAt(banner: Banner, referenceDate: Date = new Date()): boolean {
  if (!banner || banner.isActive !== true) return false;
  if (!banner.imageUrl || !banner.imageUrl.trim()) return false;

  const start = parseBannerScheduleDate(banner.startDate, 'start');
  if (start && start.getTime() > referenceDate.getTime()) {
    return false;
  }

  const end = parseBannerScheduleDate(banner.endDate, 'end');
  if (end && end.getTime() < referenceDate.getTime()) {
    return false;
  }

  return true;
}

export function normalizeBannerDoc(id: string, data: Partial<Banner>): Banner {
  const linkType: BannerLinkType =
    data.linkType && ALLOWED_LINK_TYPES.includes(data.linkType) ? data.linkType : 'none';
  const objectFit: 'cover' | 'contain' | 'fill' =
    data.objectFit && ALLOWED_OBJECT_FITS.includes(data.objectFit) ? data.objectFit : 'cover';

  const normalized: Banner = {
    id,
    title: clampString(data.title, 250),
    imageUrl: clampString(data.imageUrl, 2_000_000),
    altText: clampString(data.altText, 250) || clampString(data.title, 250) || 'بنر فلورا فاتن',
    linkType,
    isActive: data.isActive !== false,
    order:
      typeof data.order === 'number' && Number.isFinite(data.order)
        ? Math.min(1000, Math.max(0, Math.round(data.order)))
        : 0,
    objectFit,
    createdAt: clampString(data.createdAt, 64) || new Date().toISOString(),
    updatedAt: clampString(data.updatedAt, 64) || new Date().toISOString()
  };

  const subtitle = clampString(data.subtitle, 400);
  if (subtitle) normalized.subtitle = subtitle;

  const mobileImageUrl = clampString(data.mobileImageUrl, 2_000_000);
  if (mobileImageUrl) normalized.mobileImageUrl = mobileImageUrl;

  const linkValue = linkType === 'none' ? '' : clampString(data.linkValue, 500);
  if (linkValue) normalized.linkValue = linkValue;

  const buttonText = clampString(data.buttonText, 100);
  if (buttonText) normalized.buttonText = buttonText;

  const startDate = normalizeOptionalDateString(data.startDate);
  if (startDate) normalized.startDate = startDate;

  const endDate = normalizeOptionalDateString(data.endDate);
  if (endDate) normalized.endDate = endDate;

  const titleEn = clampString(data.titleEn, 250);
  if (titleEn) normalized.titleEn = titleEn;

  const subtitleEn = clampString(data.subtitleEn, 400);
  if (subtitleEn) normalized.subtitleEn = subtitleEn;

  const altTextEn = clampString(data.altTextEn, 250);
  if (altTextEn) normalized.altTextEn = altTextEn;

  const buttonTextEn = clampString(data.buttonTextEn, 100);
  if (buttonTextEn) normalized.buttonTextEn = buttonTextEn;

  if (data.translationMeta && typeof data.translationMeta === 'object') {
    normalized.translationMeta = data.translationMeta;
  }

  return normalized;
}

export function validateBannerScheduleRange(startDate?: string, endDate?: string): string | null {
  const start = parseBannerScheduleDate(startDate, 'start');
  const end = parseBannerScheduleDate(endDate, 'end');
  if (startDate?.trim() && !start) {
    return 'تاريخ بداية عرض البنر غير صالح.';
  }
  if (endDate?.trim() && !end) {
    return 'تاريخ انتهاء عرض البنر غير صالح.';
  }
  if (start && end && end.getTime() < start.getTime()) {
    return 'تاريخ انتهاء العرض يجب أن يكون مساويًا لتاريخ البداية أو بعده.';
  }
  return null;
}

export function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as Partial<T>;
}

export function buildBannerCreatePayload(
  bannerData: Omit<Banner, 'id' | 'createdAt' | 'updatedAt'>,
  options: {
    id: string;
    defaultOrder: number;
    now?: string;
  }
): { firestoreData: Record<string, unknown>; bannerState: Banner } {
  const imageUrl = clampString(bannerData.imageUrl, 2_000_000);
  if (!imageUrl) {
    throw new Error('يرجى رفع أو إدخال رابط صورة البنر للكمبيوتر قبل الحفظ.');
  }

  const rangeErr = validateBannerScheduleRange(bannerData.startDate, bannerData.endDate);
  if (rangeErr) {
    throw new Error(rangeErr);
  }

  const now = options.now || new Date().toISOString();
  const title = clampString(bannerData.title, 250);
  const altText = clampString(bannerData.altText, 250) || title || 'بنر فلورا فاتن';
  const linkType: BannerLinkType =
    bannerData.linkType && ALLOWED_LINK_TYPES.includes(bannerData.linkType)
      ? bannerData.linkType
      : 'none';
  const objectFit: 'cover' | 'contain' | 'fill' =
    bannerData.objectFit && ALLOWED_OBJECT_FITS.includes(bannerData.objectFit)
      ? bannerData.objectFit
      : 'cover';
  const order =
    typeof bannerData.order === 'number' && Number.isFinite(bannerData.order)
      ? Math.min(1000, Math.max(0, Math.round(bannerData.order)))
      : Math.min(1000, Math.max(0, Math.round(options.defaultOrder)));

  const bannerState: Banner = {
    id: options.id,
    title,
    imageUrl,
    altText,
    linkType,
    isActive: bannerData.isActive !== false,
    order,
    objectFit,
    createdAt: now,
    updatedAt: now
  };

  const subtitle = clampString(bannerData.subtitle, 400);
  if (subtitle) bannerState.subtitle = subtitle;

  const mobileImageUrl = clampString(bannerData.mobileImageUrl, 2_000_000);
  if (mobileImageUrl) bannerState.mobileImageUrl = mobileImageUrl;

  const linkValue = linkType === 'none' ? '' : clampString(bannerData.linkValue, 500);
  if (linkValue) bannerState.linkValue = linkValue;

  const buttonText = clampString(bannerData.buttonText, 100);
  if (buttonText) bannerState.buttonText = buttonText;

  const startDate = normalizeOptionalDateString(bannerData.startDate);
  if (startDate) bannerState.startDate = startDate;

  const endDate = normalizeOptionalDateString(bannerData.endDate);
  if (endDate) bannerState.endDate = endDate;

  const titleEn = clampString(bannerData.titleEn, 250);
  if (titleEn) bannerState.titleEn = titleEn;

  const subtitleEn = clampString(bannerData.subtitleEn, 400);
  if (subtitleEn) bannerState.subtitleEn = subtitleEn;

  const altTextEn = clampString(bannerData.altTextEn, 250);
  if (altTextEn) bannerState.altTextEn = altTextEn;

  const buttonTextEn = clampString(bannerData.buttonTextEn, 100);
  if (buttonTextEn) bannerState.buttonTextEn = buttonTextEn;

  if (bannerData.translationMeta && typeof bannerData.translationMeta === 'object') {
    bannerState.translationMeta = bannerData.translationMeta;
  }

  const firestoreData = stripUndefinedFields(bannerState as unknown as Record<string, unknown>);
  return { firestoreData, bannerState };
}

export function buildBannerUpdatePayload(
  updates: Partial<Banner>,
  options: {
    now?: string;
    deleteFieldSentinel: () => unknown;
    existingBanner?: Banner;
  }
): {
  firestoreUpdate: Record<string, unknown>;
  applyToBannerState: (prev: Banner) => Banner;
} {
  const now = options.now || new Date().toISOString();
  const nextStart =
    'startDate' in updates ? normalizeOptionalDateString(updates.startDate) : options.existingBanner?.startDate;
  const nextEnd =
    'endDate' in updates ? normalizeOptionalDateString(updates.endDate) : options.existingBanner?.endDate;

  const rangeErr = validateBannerScheduleRange(nextStart, nextEnd);
  if (rangeErr) {
    throw new Error(rangeErr);
  }

  const firestoreUpdate: Record<string, unknown> = {
    updatedAt: now
  };
  const stateAssign: Partial<Banner> = {
    updatedAt: now
  };
  const stateRemoveKeys = new Set<keyof Banner>();

  if ('title' in updates) {
    const title = clampString(updates.title, 250);
    firestoreUpdate.title = title;
    stateAssign.title = title;
  }

  if ('imageUrl' in updates) {
    const imageUrl = clampString(updates.imageUrl, 2_000_000);
    if (!imageUrl) {
      throw new Error('صورة البنر للكمبيوتر مطلوبة ولا يمكن أن تكون فارغة.');
    }
    firestoreUpdate.imageUrl = imageUrl;
    stateAssign.imageUrl = imageUrl;
  }

  if ('altText' in updates) {
    const fallbackTitle =
      'title' in updates ? clampString(updates.title, 250) : options.existingBanner?.title || '';
    const altText = clampString(updates.altText, 250) || fallbackTitle || 'بنر فلورا فاتن';
    firestoreUpdate.altText = altText;
    stateAssign.altText = altText;
  }

  if ('linkType' in updates) {
    const linkType: BannerLinkType =
      updates.linkType && ALLOWED_LINK_TYPES.includes(updates.linkType) ? updates.linkType : 'none';
    firestoreUpdate.linkType = linkType;
    stateAssign.linkType = linkType;
    if (linkType === 'none') {
      firestoreUpdate.linkValue = options.deleteFieldSentinel();
      stateRemoveKeys.add('linkValue');
    }
  }

  if ('objectFit' in updates) {
    const objectFit: 'cover' | 'contain' | 'fill' =
      updates.objectFit && ALLOWED_OBJECT_FITS.includes(updates.objectFit)
        ? updates.objectFit
        : 'cover';
    firestoreUpdate.objectFit = objectFit;
    stateAssign.objectFit = objectFit;
  }

  if ('isActive' in updates && updates.isActive !== undefined) {
    const isActive = Boolean(updates.isActive);
    firestoreUpdate.isActive = isActive;
    stateAssign.isActive = isActive;
  }

  if ('order' in updates && updates.order !== undefined) {
    const rawOrder = Number(updates.order);
    if (Number.isFinite(rawOrder)) {
      const order = Math.min(1000, Math.max(0, Math.round(rawOrder)));
      firestoreUpdate.order = order;
      stateAssign.order = order;
    }
  }

  const optionalStringMaxLens: Array<{
    key:
      | 'subtitle'
      | 'subtitleEn'
      | 'titleEn'
      | 'altTextEn'
      | 'buttonTextEn'
      | 'mobileImageUrl'
      | 'linkValue'
      | 'buttonText'
      | 'startDate'
      | 'endDate';
    maxLen: number;
    isDate?: boolean;
  }> = [
    { key: 'titleEn', maxLen: 250 },
    { key: 'subtitle', maxLen: 400 },
    { key: 'subtitleEn', maxLen: 400 },
    { key: 'altTextEn', maxLen: 250 },
    { key: 'buttonTextEn', maxLen: 100 },
    { key: 'mobileImageUrl', maxLen: 2_000_000 },
    { key: 'linkValue', maxLen: 500 },
    { key: 'buttonText', maxLen: 100 },
    { key: 'startDate', maxLen: 64, isDate: true },
    { key: 'endDate', maxLen: 64, isDate: true }
  ];

  for (const field of optionalStringMaxLens) {
    if (!(field.key in updates)) continue;
    if (field.key === 'linkValue' && stateAssign.linkType === 'none') continue;

    const rawVal = updates[field.key];
    const cleanVal = field.isDate
      ? normalizeOptionalDateString(rawVal)
      : clampString(rawVal, field.maxLen) || undefined;

    if (cleanVal) {
      firestoreUpdate[field.key] = cleanVal;
      (stateAssign as Record<string, unknown>)[field.key] = cleanVal;
      stateRemoveKeys.delete(field.key);
    } else {
      firestoreUpdate[field.key] = options.deleteFieldSentinel();
      delete (stateAssign as Record<string, unknown>)[field.key];
      stateRemoveKeys.add(field.key);
    }
  }

  if ('translationMeta' in updates) {
    if (updates.translationMeta && typeof updates.translationMeta === 'object') {
      firestoreUpdate.translationMeta = updates.translationMeta;
      stateAssign.translationMeta = updates.translationMeta;
      stateRemoveKeys.delete('translationMeta');
    } else {
      firestoreUpdate.translationMeta = options.deleteFieldSentinel();
      delete stateAssign.translationMeta;
      stateRemoveKeys.add('translationMeta');
    }
  }

  const cleanFirestoreUpdate = stripUndefinedFields(firestoreUpdate) as Record<string, unknown>;

  const applyToBannerState = (prev: Banner): Banner => {
    const merged: Banner = { ...prev, ...stateAssign };
    for (const key of stateRemoveKeys) {
      delete merged[key];
    }
    return merged;
  };

  return { firestoreUpdate: cleanFirestoreUpdate, applyToBannerState };
}

export function formatBannerFirestoreErrorAr(err: unknown, actionLabel = 'حفظ البنر'): string {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  let innerError = rawMessage;
  try {
    const parsed = JSON.parse(rawMessage) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      innerError = parsed.error;
    }
  } catch {
    // Plain error message
  }

  const lower = innerError.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `ليس لديك صلاحية تنفيذ (${actionLabel}). تأكد من تسجيل الدخول بحساب مدير أو مالك معتمد.`;
  }
  if (lower.includes('unsupported field value') || lower.includes('undefined')) {
    return `تعذر ${actionLabel} بسبب وجود قيمة غير صالحة في أحد الحقول. يرجى التحقق من البيانات والمحاولة مجددًا.`;
  }
  if (lower.includes('exceeds the maximum allowed size') || lower.includes('invalid-argument')) {
    return `حجم بيانات البنر يتجاوز الحد المسموح. يرجى تقليل حجم الصورة أو النصوص والمحاولة مجددًا.`;
  }
  if (lower.includes('network') || lower.includes('offline') || lower.includes('unavailable')) {
    return `تعذر الاتصال بقاعدة البيانات أثناء ${actionLabel}. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.`;
  }
  if (innerError && !innerError.startsWith('{') && /[\u0600-\u06FF]/.test(innerError)) {
    return innerError;
  }
  return `حدث خطأ أثناء ${actionLabel}. يرجى المحاولة مرة أخرى.`;
}
