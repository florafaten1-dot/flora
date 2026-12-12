import type { Product, ProductDiscountConfig } from '../types/index.js';

export type DiscountStatus =
  | 'active'
  | 'scheduled'
  | 'expired'
  | 'disabled'
  | 'invalid_price'
  | 'none';

export interface ResolvedProductDiscount {
  hasDiscount: boolean;
  currentPrice: number;
  originalPrice: number | null;
  discountPercent: number;
  savingsAmount: number;
  status: DiscountStatus;
}

export interface ProductDiscountValidationResult {
  valid: boolean;
  error?: string;
  normalizedPrice: number;
  normalizedSalePrice?: number;
  discountEnabled: boolean;
  discountStartDate?: string;
  discountEndDate?: string;
  discountNoEndDate: boolean;
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function formatCurrencyAmount(value: number): string {
  const rounded = roundCurrency(value);
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Calculates automatic discount percentage using:
 * ((originalPrice - salePrice) / originalPrice) * 100
 * Rounded to nearest integer in [1, 99] when valid.
 */
export function calculateDiscountPercent(originalPrice: number, salePrice: number): number {
  const orig = Number(originalPrice);
  const sale = Number(salePrice);
  if (!Number.isFinite(orig) || !Number.isFinite(sale) || orig <= 0 || sale <= 0 || sale >= orig) {
    return 0;
  }
  const raw = ((orig - sale) / orig) * 100;
  return Math.max(1, Math.min(99, Math.round(raw)));
}

export function normalizeDiscountDateValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const ms = parseDiscountBoundaryMs(trimmed, 'start');
  return ms === null ? undefined : trimmed;
}

/**
 * Parses YYYY-MM-DD in local day boundaries (00:00:00 for start, 23:59:59.999 for end)
 * or full ISO timestamps directly.
 */
export function parseDiscountBoundaryMs(
  rawValue: string | undefined | null,
  boundary: 'start' | 'end'
): number | null {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const monthIndex = Number(dateOnlyMatch[2]) - 1;
    const day = Number(dateOnlyMatch[3]);
    const dt =
      boundary === 'start'
        ? new Date(year, monthIndex, day, 0, 0, 0, 0)
        : new Date(year, monthIndex, day, 23, 59, 59, 999);
    const ms = dt.getTime();
    if (
      Number.isNaN(ms) ||
      dt.getFullYear() !== year ||
      dt.getMonth() !== monthIndex ||
      dt.getDate() !== day
    ) {
      return null;
    }
    return ms;
  }

  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export type DiscountResolvableProduct = Pick<
  Product,
  | 'price'
  | 'salePrice'
  | 'discountEnabled'
  | 'discountStartDate'
  | 'discountEndDate'
  | 'discountNoEndDate'
>;

/**
 * Resolves the authoritative discount and active selling price for a product at a given instant.
 * - Backward compatible with legacy products where `discountEnabled === undefined`:
 *   if `0 < salePrice < price` and schedule bounds (if any) allow `now`, discount is active.
 * - Strictly hides discounts when disabled, price/salePrice invalid, before startDate, or after endDate (unless discountNoEndDate is true).
 */
export function resolveProductDiscount(
  product: DiscountResolvableProduct | null | undefined,
  now: Date = new Date()
): ResolvedProductDiscount {
  const basePrice = roundCurrency(Math.max(0, Number(product?.price) || 0));
  const rawSale =
    typeof product?.salePrice === 'number' && Number.isFinite(product.salePrice)
      ? roundCurrency(product.salePrice)
      : 0;

  if (product?.discountEnabled === false) {
    return {
      hasDiscount: false,
      currentPrice: basePrice,
      originalPrice: null,
      discountPercent: 0,
      savingsAmount: 0,
      status: 'disabled'
    };
  }

  if (!(rawSale > 0 && rawSale < basePrice)) {
    return {
      hasDiscount: false,
      currentPrice: basePrice,
      originalPrice: null,
      discountPercent: 0,
      savingsAmount: 0,
      status: product?.discountEnabled === true || rawSale > 0 ? 'invalid_price' : 'none'
    };
  }

  const nowMs = now.getTime();
  const startMs = parseDiscountBoundaryMs(product?.discountStartDate, 'start');
  if (startMs !== null && nowMs < startMs) {
    return {
      hasDiscount: false,
      currentPrice: basePrice,
      originalPrice: null,
      discountPercent: 0,
      savingsAmount: 0,
      status: 'scheduled'
    };
  }

  if (product?.discountNoEndDate !== true) {
    const endMs = parseDiscountBoundaryMs(product?.discountEndDate, 'end');
    if (endMs !== null && nowMs > endMs) {
      return {
        hasDiscount: false,
        currentPrice: basePrice,
        originalPrice: null,
        discountPercent: 0,
        savingsAmount: 0,
        status: 'expired'
      };
    }
  }

  const savingsAmount = roundCurrency(basePrice - rawSale);
  const discountPercent = calculateDiscountPercent(basePrice, rawSale);

  return {
    hasDiscount: true,
    currentPrice: rawSale,
    originalPrice: basePrice,
    discountPercent,
    savingsAmount,
    status: 'active'
  };
}

/**
 * Validates admin discount form inputs before saving to database.
 */
export function validateProductDiscountInput(input: {
  price: number;
  salePrice?: number;
  discountEnabled?: boolean;
  discountStartDate?: string;
  discountEndDate?: string;
  discountNoEndDate?: boolean;
}): ProductDiscountValidationResult {
  const normalizedPrice = roundCurrency(Number(input.price));
  if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
    return {
      valid: false,
      error: 'يجب أن يكون السعر الأصلي للمنتج أكبر من 0 ر.س.',
      normalizedPrice: 0,
      discountEnabled: false,
      discountNoEndDate: true
    };
  }

  const discountEnabled = input.discountEnabled === true;
  const discountNoEndDate = input.discountNoEndDate !== false;
  const normalizedStart = normalizeDiscountDateValue(input.discountStartDate);
  const normalizedEnd = normalizeDiscountDateValue(input.discountEndDate);
  const rawSale =
    typeof input.salePrice === 'number' && Number.isFinite(input.salePrice)
      ? roundCurrency(input.salePrice)
      : undefined;

  if (!discountEnabled) {
    return {
      valid: true,
      normalizedPrice,
      normalizedSalePrice:
        rawSale !== undefined && rawSale > 0 && rawSale < normalizedPrice ? rawSale : undefined,
      discountEnabled: false,
      discountStartDate: normalizedStart,
      discountEndDate: discountNoEndDate ? undefined : normalizedEnd,
      discountNoEndDate
    };
  }

  if (rawSale === undefined || !Number.isFinite(rawSale) || rawSale <= 0) {
    return {
      valid: false,
      error: 'يرجى إدخال سعر البيع بعد الخصم بحيث يكون أكبر من 0 ر.س.',
      normalizedPrice,
      discountEnabled: true,
      discountNoEndDate
    };
  }

  if (rawSale >= normalizedPrice) {
    return {
      valid: false,
      error: 'يجب أن يكون سعر البيع بعد الخصم أقل من السعر الأصلي قبل الخصم.',
      normalizedPrice,
      discountEnabled: true,
      discountNoEndDate
    };
  }

  if (input.discountStartDate && input.discountStartDate.trim() && !normalizedStart) {
    return {
      valid: false,
      error: 'صيغة تاريخ بداية الخصم غير صالحة.',
      normalizedPrice,
      discountEnabled: true,
      discountNoEndDate
    };
  }

  if (!discountNoEndDate) {
    if (!normalizedEnd) {
      return {
        valid: false,
        error: 'يرجى تحديد تاريخ انتهاء الخصم أو تفعيل خيار "خصم بدون تاريخ انتهاء".',
        normalizedPrice,
        discountEnabled: true,
        discountNoEndDate: false
      };
    }

    if (normalizedStart) {
      const startMs = parseDiscountBoundaryMs(normalizedStart, 'start');
      const endMs = parseDiscountBoundaryMs(normalizedEnd, 'end');
      if (startMs !== null && endMs !== null && endMs < startMs) {
        return {
          valid: false,
          error: 'يجب أن يكون تاريخ انتهاء الخصم مساويًا أو لاحقًا لتاريخ البداية.',
          normalizedPrice,
          discountEnabled: true,
          discountNoEndDate: false
        };
      }
    }
  }

  return {
    valid: true,
    normalizedPrice,
    normalizedSalePrice: rawSale,
    discountEnabled: true,
    discountStartDate: normalizedStart,
    discountEndDate: discountNoEndDate ? undefined : normalizedEnd,
    discountNoEndDate
  };
}

/**
 * Merges a product document with an optional discount schedule map stored on storeSettings/general
 * so discount schedules work seamlessly even before Firestore rules add extra keys on `products`.
 */
export function mergeProductDiscountSchedule<T extends Product>(
  product: T,
  productDiscounts?: Record<string, ProductDiscountConfig> | null
): T {
  const override = productDiscounts?.[product.id];
  if (!override) return product;

  const productUpdatedMs = Date.parse(product.updatedAt || '') || 0;
  const overrideUpdatedMs = Date.parse(override.updatedAt || '') || 0;
  const hasExplicitProductSchedule =
    product.discountEnabled !== undefined ||
    product.discountStartDate !== undefined ||
    product.discountEndDate !== undefined ||
    product.discountNoEndDate !== undefined;

  // Prefer product doc fields only if product doc already carries explicit schedule AND is strictly newer than override
  if (hasExplicitProductSchedule && productUpdatedMs > overrideUpdatedMs) {
    return product;
  }

  const merged: T = {
    ...product,
    discountEnabled:
      override.discountEnabled !== undefined
        ? override.discountEnabled
        : product.discountEnabled,
    discountNoEndDate:
      override.discountNoEndDate !== undefined
        ? override.discountNoEndDate
        : product.discountNoEndDate
  };

  if (typeof override.salePrice === 'number' && override.salePrice > 0) {
    merged.salePrice = override.salePrice;
  } else if (override.discountEnabled === false) {
    delete merged.salePrice;
  }

  if (override.discountStartDate) {
    merged.discountStartDate = override.discountStartDate;
  }
  if (override.discountNoEndDate === true) {
    delete merged.discountEndDate;
  } else if (override.discountEndDate) {
    merged.discountEndDate = override.discountEndDate;
  }

  return merged;
}

export function buildStoreProductDiscountConfig(
  validation: ProductDiscountValidationResult,
  updatedAt: string
): ProductDiscountConfig {
  const cfg: ProductDiscountConfig = {
    discountEnabled: validation.discountEnabled,
    discountNoEndDate: validation.discountNoEndDate,
    updatedAt
  };
  if (validation.normalizedSalePrice !== undefined && validation.normalizedSalePrice > 0) {
    cfg.salePrice = validation.normalizedSalePrice;
  }
  if (validation.discountStartDate) {
    cfg.discountStartDate = validation.discountStartDate;
  }
  if (!validation.discountNoEndDate && validation.discountEndDate) {
    cfg.discountEndDate = validation.discountEndDate;
  }
  return cfg;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export const PRODUCT_RULES_ALLOWED_KEYS = new Set<string>([
  'id', 'name', 'nameEn', 'description', 'price', 'salePrice', 'category', 'categoryName',
  'image', 'images', 'stock', 'colors', 'isActive', 'featured', 'isBestSeller', 'isNew',
  'flowerType', 'sizes', 'addons', 'occasions', 'rating', 'reviewsCount',
  'allowCardMessage', 'lastOrderId', 'createdAt', 'updatedAt'
]);

export function toLegacyRulesCompatibleProduct(fullProduct: Record<string, any>): Record<string, any> {
  const safe: Record<string, any> = {};
  for (const [k, v] of Object.entries(fullProduct)) {
    if (v !== undefined && PRODUCT_RULES_ALLOWED_KEYS.has(k)) {
      safe[k] = v;
    }
  }
  return safe;
}
