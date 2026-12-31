import type { Order, UserRole } from '../types/index.js';
import { SUPER_ADMIN_EMAIL } from './constants.js';

const CSV_FORMULA_PREFIX_RE = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (spreadsheet macro defensive escaping)
 * and enforces strict RFC-4180 CSV double-quote wrapping.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '""';
  }
  let text = String(value).replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (CSV_FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  const escaped = text.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildSafeCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','))
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function isAllowedRequestOriginHost(rawHost: string | null | undefined): boolean {
  const host = String(rawHost || '').trim().toLowerCase();
  if (!host || host.length > 255) return false;
  if (/[\s/@\\?#]/.test(host)) return false;

  if (
    host === 'www.florafaten.store' ||
    host === 'florafaten.store' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^localhost:\d{2,5}$/.test(host) ||
    /^127\.0\.0\.1:\d{2,5}$/.test(host)
  ) {
    return true;
  }

  // Allow official Vercel preview / deployment subdomains only
  if (/^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.vercel\.app(?::\d{2,5})?$/.test(host)) {
    return true;
  }

  return false;
}

export function resolveSafeOriginFromHeaders(options: {
  configuredAppUrl?: string | null;
  forwardedProto?: string | null;
  forwardedHost?: string | null;
  hostHeader?: string | null;
  fallbackProtocol?: string | null;
}): string {
  const configured = (options.configuredAppUrl || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        isAllowedRequestOriginHost(parsed.host)
      ) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed configured APP_URL and continue to verified headers/fallback
    }
  }

  const candidateHost =
    (options.forwardedHost || '').split(',')[0]?.trim() ||
    (options.hostHeader || '').split(',')[0]?.trim() ||
    '';

  if (isAllowedRequestOriginHost(candidateHost)) {
    const rawProto = (options.forwardedProto || '').split(',')[0]?.trim().toLowerCase();
    const isLocal =
      candidateHost.toLowerCase().startsWith('localhost') ||
      candidateHost.toLowerCase().startsWith('127.0.0.1');
    const proto =
      rawProto === 'https' || (isLocal && rawProto === 'http')
        ? rawProto
        : isLocal
        ? options.fallbackProtocol === 'http'
          ? 'http'
          : 'https'
        : 'https';
    return `${proto}://${candidateHost}`;
  }

  return 'https://www.florafaten.store';
}

export function canActorAssignRole(params: {
  actorRole: string;
  actorEmail?: string | null;
  targetCurrentRole?: string | null;
  targetEmail?: string | null;
  nextRole: string;
}): { allowed: boolean; reason?: string } {
  const superEmail = SUPER_ADMIN_EMAIL.toLowerCase();
  const actorRole = (params.actorRole || 'customer').trim().toLowerCase();
  const actorEmail = (params.actorEmail || '').trim().toLowerCase();
  const targetCurrentRole = (params.targetCurrentRole || 'customer').trim().toLowerCase();
  const targetEmail = (params.targetEmail || '').trim().toLowerCase();
  const nextRole = (params.nextRole || '').trim().toLowerCase();

  const validRoles: UserRole[] = ['customer', 'affiliate', 'employee', 'admin', 'owner'];
  if (!validRoles.includes(nextRole as UserRole)) {
    return { allowed: false, reason: 'الدور المطلوب غير صالح.' };
  }

  const isActorSuperAdmin = actorEmail !== '' && actorEmail === superEmail;
  const isTargetSuperAdmin = targetEmail !== '' && targetEmail === superEmail;

  if (isTargetSuperAdmin) {
    return { allowed: false, reason: 'حساب المالك الأعلى محمي ولا يمكن تعديل دوره.' };
  }

  if (nextRole === 'owner') {
    return { allowed: false, reason: 'رتبة المالك محصورة بالحساب الرسمي الرئيسي للمتجر.' };
  }

  if (isActorSuperAdmin || actorRole === 'owner') {
    if (targetCurrentRole === 'owner' && !isActorSuperAdmin) {
      return { allowed: false, reason: 'لا يمكن تعديل حساب مالك آخر.' };
    }
    return { allowed: true };
  }

  if (actorRole === 'admin') {
    if (targetCurrentRole === 'owner' || targetCurrentRole === 'admin') {
      return { allowed: false, reason: 'لا يملك المدير صلاحية تعديل صلاحيات مدراء أو مالك المتجر.' };
    }
    if (nextRole === 'admin') {
      return { allowed: false, reason: 'ترقية الحسابات إلى مدير متجر محصورة بمالك المتجر فقط.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'لا تملك صلاحية تعديل أدوار المستخدمين.' };
}

export function canActorModifyAccountStatus(params: {
  actorRole: string;
  actorEmail?: string | null;
  targetCurrentRole?: string | null;
  targetEmail?: string | null;
}): { allowed: boolean; reason?: string } {
  const superEmail = SUPER_ADMIN_EMAIL.toLowerCase();
  const actorRole = (params.actorRole || 'customer').trim().toLowerCase();
  const actorEmail = (params.actorEmail || '').trim().toLowerCase();
  const targetCurrentRole = (params.targetCurrentRole || 'customer').trim().toLowerCase();
  const targetEmail = (params.targetEmail || '').trim().toLowerCase();

  const isActorSuperAdmin = actorEmail !== '' && actorEmail === superEmail;
  const isTargetSuperAdmin = targetEmail !== '' && targetEmail === superEmail;

  if (isTargetSuperAdmin) {
    return { allowed: false, reason: 'لا يمكن تعطيل حساب المالك الأعلى للمتجر.' };
  }

  if (isActorSuperAdmin || actorRole === 'owner') {
    if (targetCurrentRole === 'owner' && !isActorSuperAdmin) {
      return { allowed: false, reason: 'لا يمكن تعديل حالة حساب مالك آخر.' };
    }
    return { allowed: true };
  }

  if (actorRole === 'admin') {
    if (targetCurrentRole === 'owner' || targetCurrentRole === 'admin') {
      return { allowed: false, reason: 'لا يملك المدير صلاحية تعطيل حساب مالك أو مدير آخر.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'لا تملك صلاحية تجميد أو تفعيل الحسابات.' };
}

export function normalizeDigitsForPhoneMatch(phone: string | null | undefined): string {
  const asciiDigits = String(phone || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
  return asciiDigits.replace(/\D+/g, '');
}

export function normalizeCanonicalSaudiPhone(phone: string | null | undefined): string | null {
  const raw = String(phone || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\s\-\(\)]/g, '');
  if (!raw) return null;

  let cleaned = raw;
  if (cleaned.startsWith('+966')) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('00966')) {
    cleaned = '0' + cleaned.slice(5);
  } else if (cleaned.startsWith('966')) {
    cleaned = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('5')) {
    cleaned = '0' + cleaned;
  }

  return /^05\d{8}$/.test(cleaned) ? cleaned : null;
}

export function strictSaudiPhoneMatches(
  suppliedPhone: string | null | undefined,
  storedPhone: string | null | undefined
): boolean {
  const canonicalSupplied = normalizeCanonicalSaudiPhone(suppliedPhone);
  const canonicalStored = normalizeCanonicalSaudiPhone(storedPhone);
  if (!canonicalSupplied || !canonicalStored) return false;
  return canonicalSupplied === canonicalStored;
}

export function maskIban(iban: string | null | undefined): string {
  const clean = String(iban || '').replace(/\s+/g, '').toUpperCase();
  if (!clean) return '—';
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}${'•'.repeat(Math.max(2, clean.length - 4))}${clean.slice(-2)}`;
  }
  const maskedLen = Math.min(14, Math.max(4, clean.length - 8));
  return `${clean.slice(0, 4)}${'•'.repeat(maskedLen)}${clean.slice(-4)}`;
}

export function maskOrderForGuestTracking(order: Partial<Order>) {
  return {
    id: order.id || '',
    orderNumber: order.orderNumber || '',
    status: order.status || 'new',
    createdAt: order.createdAt || '',
    updatedAt: order.updatedAt || order.createdAt || '',
    fulfillmentMethod: order.fulfillmentMethod === 'pickup' ? 'pickup' : 'delivery',
    deliveryCity: order.deliveryCity || 'مكة المكرمة',
    deliveryDistrict: order.deliveryDistrict || '',
    deliveryDate: order.deliveryDate || '',
    deliveryTimeSlot: order.deliveryTimeSlot || '',
    subtotal: Number(order.subtotal || 0),
    deliveryFee: Number(order.deliveryFee || 0),
    discountAmount: Number(order.discountAmount || 0),
    tax: Number(order.tax || 0),
    total: Number(order.total || 0),
    paymentMethod: order.paymentMethod || 'cod',
    paymentStatus: order.paymentStatus || 'unpaid',
    isGuestMasked: true,
    items: (order.items || []).map((item) => ({
      itemType: item.itemType,
      productId: item.productId,
      packageId: item.packageId,
      name: item.name,
      image: item.image || '',
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      itemTotal: item.itemTotal,
      selectedSize: item.selectedSize
        ? { id: item.selectedSize.id, name: item.selectedSize.name, capacity: item.selectedSize.capacity }
        : undefined,
      selectedColor: item.selectedColor
        ? { id: item.selectedColor.id, name: item.selectedColor.name, hex: item.selectedColor.hex }
        : undefined,
      selectedAddons: (item.selectedAddons || []).map((a) => ({ id: a.id, name: a.name, price: a.price }))
    }))
  };
}
