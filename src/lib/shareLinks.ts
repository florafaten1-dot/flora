import type { GiftPackage, Product } from '../types/index.js';
import { resolveProductDiscount } from './discountUtils.js';

export const DEFAULT_PUBLIC_STORE_URL = 'https://www.florafaten.store';

/**
 * Checks whether a hostname or URL belongs to a local or temporary dev environment
 * that must never be emitted into customer share links or QR codes.
 */
export function isLocalOrDevUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.startsWith('ais-dev-')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Validates and normalizes an official store base URL (origin only, no trailing slash).
 * Returns null if invalid or local/dev.
 */
export function normalizePublicSiteUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate) return null;

  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isLocalOrDevUrl(parsed.origin)) {
      return null;
    }
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Resolves the authoritative official storefront origin for share links, QR codes,
 * and Open Graph metadata. Strictly never returns localhost or 127.0.0.1.
 */
export function resolvePublicStoreBaseUrl(
  configuredPublicSiteUrl?: string | null,
  runtimeOrigin?: string | null
): string {
  const fromSettings = normalizePublicSiteUrl(configuredPublicSiteUrl);
  if (fromSettings) return fromSettings;

  const fromRuntime = normalizePublicSiteUrl(runtimeOrigin);
  if (fromRuntime) return fromRuntime;

  if (typeof window !== 'undefined' && window.location?.origin) {
    const fromBrowser = normalizePublicSiteUrl(window.location.origin);
    if (fromBrowser) return fromBrowser;
  }

  return DEFAULT_PUBLIC_STORE_URL;
}

/**
 * Builds the permanent canonical URL for a product based on its immutable ID.
 */
export function getPermanentProductUrl(
  productId: string,
  configuredPublicSiteUrl?: string | null,
  runtimeOrigin?: string | null,
  language?: 'ar' | 'en'
): string {
  const base = resolvePublicStoreBaseUrl(configuredPublicSiteUrl, runtimeOrigin);
  const idPart = encodeURIComponent(String(productId || '').trim());
  return language === 'en' ? `${base}/en/product/${idPart}` : `${base}/product/${idPart}`;
}

/**
 * Builds the permanent canonical URL for a package based on its immutable ID.
 */
export function getPermanentPackageUrl(
  packageId: string,
  configuredPublicSiteUrl?: string | null,
  runtimeOrigin?: string | null,
  language?: 'ar' | 'en'
): string {
  const base = resolvePublicStoreBaseUrl(configuredPublicSiteUrl, runtimeOrigin);
  const idPart = encodeURIComponent(String(packageId || '').trim());
  return language === 'en' ? `${base}/en/package/${idPart}` : `${base}/package/${idPart}`;
}

export interface DirectItemRouteMatch {
  type: 'product' | 'package';
  id: string;
}

export function buildProductSlug(product: Pick<Product, 'id' | 'name' | 'nameEn'>): string {
  const source = String(product.nameEn || product.name || product.id || '').trim().toLowerCase();
  const normalized = source
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
  return normalized || String(product.id || '').trim();
}

export function findProductByIdOrSlug<T extends Pick<Product, 'id' | 'name' | 'nameEn'>>(
  products: T[],
  idOrSlug: string
): T | undefined {
  const needle = String(idOrSlug || '').trim();
  if (!needle) return undefined;
  const byId = products.find((p) => p.id === needle);
  if (byId) return byId;
  const needleLower = needle.toLowerCase();
  return products.find((p) => buildProductSlug(p).toLowerCase() === needleLower);
}

/**
 * Parses direct product or package routes across:
 * - Clean canonical paths: /product/:id, /product/:slug, /package/:id
 * - Query params: ?product=:id, ?package=:id
 * - Legacy hash paths: #/product/:id, #/package/:id
 */
export function parseDirectItemRoute(
  pathname: string,
  search: string = '',
  hash: string = ''
): DirectItemRouteMatch | null {
  const safeDecode = (val: string): string => {
    try {
      return decodeURIComponent(val).trim();
    } catch {
      return val.trim();
    }
  };

  const isSafeRouteParam = (val: string): boolean => {
    if (!val || val.length > 160) return false;
    if (/[<>'"`\\/\s]/.test(val) || val.includes('..')) return false;
    return /^[\p{L}\p{N}_-]+$/u.test(val);
  };

  // 1. Canonical pathname (/product/:id, /package/:id, /ar/product/:id, /en/product/:id, etc.)
  const cleanPath = (pathname || '').replace(/\/+$/, '');
  const pathMatch = cleanPath.match(/^(?:\/(?:ar|en))?\/(product|package)\/([^/?#]+)$/i);
  if (pathMatch) {
    const type = pathMatch[1].toLowerCase() as 'product' | 'package';
    const id = safeDecode(pathMatch[2]);
    if (isSafeRouteParam(id)) {
      return { type, id };
    }
  }

  // 2. Query parameters (?product=:id or ?package=:id)
  try {
    const params = new URLSearchParams(search || '');
    const qProduct = params.get('product');
    if (qProduct && isSafeRouteParam(qProduct.trim())) {
      return { type: 'product', id: qProduct.trim() };
    }
    const qPackage = params.get('package');
    if (qPackage && isSafeRouteParam(qPackage.trim())) {
      return { type: 'package', id: qPackage.trim() };
    }
  } catch {
    // ignore malformed query string
  }

  // 3. Hash routes (#/product/:id or #/package/:id)
  if (hash) {
    const hashMatch = hash.match(/#?\/?(product|package)\/([^/?&#]+)/i);
    if (hashMatch) {
      const type = hashMatch[1].toLowerCase() as 'product' | 'package';
      const id = safeDecode(hashMatch[2]);
      if (isSafeRouteParam(id)) {
        return { type, id };
      }
    }
  }

  return null;
}

/**
 * Resolves the strictly current active price for a product.
 * Never returns crossed-out or stale prices if discount is disabled, expired, scheduled for future,
 * or salePrice is absent/invalid/greater than base price.
 */
export function resolveCurrentProductPrice(
  product: Pick<
    Product,
    | 'price'
    | 'salePrice'
    | 'discountEnabled'
    | 'discountStartDate'
    | 'discountEndDate'
    | 'discountNoEndDate'
  >
): {
  currentPrice: number;
  originalPrice: number | null;
  hasDiscount: boolean;
} {
  const resolved = resolveProductDiscount(product);
  return {
    currentPrice: resolved.currentPrice,
    originalPrice: resolved.originalPrice,
    hasDiscount: resolved.hasDiscount
  };
}

/**
 * Resolves the strictly current active price for a gift package.
 */
export function resolveCurrentPackagePrice(pkg: Pick<GiftPackage, 'price' | 'originalPrice'>): {
  currentPrice: number;
  originalPrice: number | null;
  hasDiscount: boolean;
} {
  const currentPrice = Number(pkg.price) || 0;
  const orig = typeof pkg.originalPrice === 'number' ? Number(pkg.originalPrice) : 0;
  if (orig > currentPrice) {
    return { currentPrice, originalPrice: orig, hasDiscount: true };
  }
  return { currentPrice, originalPrice: null, hasDiscount: false };
}

export function truncateDescription(text: string | undefined, maxLen = 115): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

export interface BuiltSharePayload {
  title: string;
  text: string;
  whatsAppText: string;
  whatsAppHref: string;
  url: string;
}

/**
 * Builds consistent luxury share copy containing item name, optional concise description,
 * strictly the CURRENT price (no expired discounts or old price leaks), and permanent URL.
 */
export function buildShareMessage(params: {
  type: 'product' | 'package';
  name: string;
  shortDescription?: string;
  currentPrice: number;
  url: string;
  language?: 'ar' | 'en';
}): BuiltSharePayload {
  const { type, name, shortDescription, currentPrice, url, language = 'ar' } = params;
  const snippet = truncateDescription(shortDescription, 110);
  const priceRounded = Math.round(Number(currentPrice) * 100) / 100;

  if (language === 'en') {
    const label = type === 'package' ? 'Curated Gift Package' : 'Luxury Bouquet';
    const title = `${name} | Flora Faten Boutique`;
    const lines = [
      `🌸 ${name} (${label})`,
      ...(snippet ? [snippet] : []),
      `Current Price: ${priceRounded} SAR`,
      url
    ];
    const whatsAppText = lines.join('\n');
    const text = snippet
      ? `${name} — ${snippet}\nPrice: ${priceRounded} SAR`
      : `${name} — ${priceRounded} SAR`;

    return {
      title,
      text,
      whatsAppText,
      whatsAppHref: `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsAppText)}`,
      url
    };
  }

  const label = type === 'package' ? 'باقة هدايا منسقة من Flora Faten' : 'منتج مميز من Flora Faten';
  const title = `${name} | متجر فلورا فاتن`;
  const lines = [
    `🌸 ${name}`,
    ...(snippet ? [snippet] : [label]),
    `السعر الحالي: ${priceRounded} ر.س`,
    `رابط الطلب المباشر:`,
    url
  ];
  const whatsAppText = lines.join('\n');
  const text = snippet
    ? `${name}\n${snippet}\nالسعر: ${priceRounded} ر.س`
    : `${name} — السعر: ${priceRounded} ر.س`;

  return {
    title,
    text,
    whatsAppText,
    whatsAppHref: `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsAppText)}`,
    url
  };
}
