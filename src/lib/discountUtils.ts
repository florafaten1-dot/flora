import type {
  GiftPackage,
  PackageCustomizationConfig,
  Product,
  ProductAddon,
  ProductDiscountConfig,
  ProductSize
} from '../types/index.js';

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

export interface ResolvedSizeOptionPricing {
  currentPrice: number;
  originalPrice: number | null;
  hasDiscount: boolean;
  discountPercent: number;
  savingsAmount: number;
  isExplicitPrice: boolean;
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
    return override.videoUrl !== undefined
      ? { ...product, videoUrl: override.videoUrl || undefined }
      : product;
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

  if (override.videoUrl !== undefined) {
    merged.videoUrl = override.videoUrl || undefined;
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

/**
 * Resolves authoritative selling price and before-discount original price for a selected size.
 * - Supports explicit per-size pricing (`size.price` after discount + optional `size.originalPrice` before discount).
 * - Preserves full backward compatibility with legacy delta-based sizes (`basePrice + size.priceDelta`).
 */
export function resolveSizeOptionDiscount(
  baseCurrentPrice: number,
  baseOriginalPrice: number | null,
  size?: Partial<ProductSize> | null
): ResolvedSizeOptionPricing {
  const safeBaseCurrent = roundCurrency(Math.max(0, Number(baseCurrentPrice) || 0));
  const safeBaseOrig =
    typeof baseOriginalPrice === 'number' && Number.isFinite(baseOriginalPrice) && baseOriginalPrice > safeBaseCurrent
      ? roundCurrency(baseOriginalPrice)
      : null;

  if (!size) {
    const hasDiscount = safeBaseOrig !== null && safeBaseOrig > safeBaseCurrent;
    return {
      currentPrice: safeBaseCurrent,
      originalPrice: hasDiscount ? safeBaseOrig : null,
      hasDiscount,
      discountPercent: hasDiscount && safeBaseOrig !== null ? calculateDiscountPercent(safeBaseOrig, safeBaseCurrent) : 0,
      savingsAmount: hasDiscount && safeBaseOrig !== null ? roundCurrency(safeBaseOrig - safeBaseCurrent) : 0,
      isExplicitPrice: false
    };
  }

  const explicitPrice =
    typeof size.price === 'number' && Number.isFinite(size.price) && size.price > 0
      ? roundCurrency(size.price)
      : null;

  if (explicitPrice !== null) {
    const explicitOriginal =
      typeof size.originalPrice === 'number' && Number.isFinite(size.originalPrice) && size.originalPrice > explicitPrice
        ? roundCurrency(size.originalPrice)
        : null;
    const hasDiscount = explicitOriginal !== null;
    return {
      currentPrice: explicitPrice,
      originalPrice: explicitOriginal,
      hasDiscount,
      discountPercent: hasDiscount && explicitOriginal !== null ? calculateDiscountPercent(explicitOriginal, explicitPrice) : 0,
      savingsAmount: hasDiscount && explicitOriginal !== null ? roundCurrency(explicitOriginal - explicitPrice) : 0,
      isExplicitPrice: true
    };
  }

  const delta =
    typeof size.priceDelta === 'number' && Number.isFinite(size.priceDelta)
      ? roundCurrency(Math.max(0, size.priceDelta))
      : 0;
  const currentPrice = roundCurrency(Math.max(0, safeBaseCurrent + delta));
  const originalPrice = safeBaseOrig !== null ? roundCurrency(Math.max(0, safeBaseOrig + delta)) : null;
  const hasDiscount = originalPrice !== null && originalPrice > currentPrice;

  return {
    currentPrice,
    originalPrice: hasDiscount ? originalPrice : null,
    hasDiscount,
    discountPercent: hasDiscount && originalPrice !== null ? calculateDiscountPercent(originalPrice, currentPrice) : 0,
    savingsAmount: hasDiscount && originalPrice !== null ? roundCurrency(originalPrice - currentPrice) : 0,
    isExplicitPrice: false
  };
}

/**
 * Resolves representative / starting price & discount display across optional sizes for product/package cards.
 */
export function resolveItemPriceSummary(
  baseCurrentPrice: number,
  baseOriginalPrice: number | null,
  sizes?: Partial<ProductSize>[] | null
): {
  currentPrice: number;
  originalPrice: number | null;
  hasDiscount: boolean;
  discountPercent: number;
  hasMultipleSizes: boolean;
  hasExplicitSizePrices: boolean;
} {
  const list = Array.isArray(sizes) ? sizes : [];
  if (list.length === 0) {
    const base = resolveSizeOptionDiscount(baseCurrentPrice, baseOriginalPrice, null);
    return {
      currentPrice: base.currentPrice,
      originalPrice: base.originalPrice,
      hasDiscount: base.hasDiscount,
      discountPercent: base.discountPercent,
      hasMultipleSizes: false,
      hasExplicitSizePrices: false
    };
  }

  const resolvedOptions = list.map((s) => resolveSizeOptionDiscount(baseCurrentPrice, baseOriginalPrice, s));
  const hasExplicitSizePrices = resolvedOptions.some((o) => o.isExplicitPrice);

  // Pick lowest active size price (starting from) so discounted Small/Standard leads cleanly
  let chosen = resolvedOptions[0];
  for (const opt of resolvedOptions) {
    if (opt.currentPrice < chosen.currentPrice) {
      chosen = opt;
    }
  }

  return {
    currentPrice: chosen.currentPrice,
    originalPrice: chosen.originalPrice,
    hasDiscount: chosen.hasDiscount,
    discountPercent: chosen.discountPercent,
    hasMultipleSizes: list.length > 1,
    hasExplicitSizePrices
  };
}

/**
 * Validates and sanitizes custom sizes before persisting to Firestore (strips undefined).
 */
export function validateCustomSizesInput(
  sizes?: Partial<ProductSize>[] | null
): { valid: boolean; error?: string; normalizedSizes: ProductSize[] } {
  if (!Array.isArray(sizes) || sizes.length === 0) {
    return { valid: true, normalizedSizes: [] };
  }

  const normalized: ProductSize[] = [];
  for (let i = 0; i < sizes.length; i++) {
    const s = sizes[i] || {};
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    if (!name) {
      return {
        valid: false,
        error: `يرجى كتابة اسم الحجم رقم ${i + 1} (مثال: صغير أو كبير).`,
        normalizedSizes: []
      };
    }

    const capacity = typeof s.capacity === 'string' ? s.capacity.trim() : '';
    const hasExplicitPrice = typeof s.price === 'number' && Number.isFinite(s.price);
    const hasExplicitOriginal =
      typeof s.originalPrice === 'number' && Number.isFinite(s.originalPrice) && s.originalPrice > 0;

    if (hasExplicitPrice) {
      const price = roundCurrency(Number(s.price));
      if (price <= 0) {
        return {
          valid: false,
          error: `في الحجم "${name}": يجب أن يكون السعر بعد الخصم / السعر الحالي أكبر من 0 ر.س.`,
          normalizedSizes: []
        };
      }
      if (hasExplicitOriginal) {
        const orig = roundCurrency(Number(s.originalPrice));
        if (orig <= price) {
          return {
            valid: false,
            error: `في الحجم "${name}": يجب أن يكون السعر قبل الخصم أكبر من السعر بعد الخصم.`,
            normalizedSizes: []
          };
        }
        normalized.push(
          stripUndefinedDeep({
            id: (typeof s.id === 'string' && s.id.trim()) || `sz_${Date.now()}_${i}`,
            name,
            ...(capacity ? { capacity } : {}),
            price,
            originalPrice: orig,
            priceDelta: 0
          })
        );
      } else {
        normalized.push(
          stripUndefinedDeep({
            id: (typeof s.id === 'string' && s.id.trim()) || `sz_${Date.now()}_${i}`,
            name,
            ...(capacity ? { capacity } : {}),
            price,
            priceDelta: 0
          })
        );
      }
    } else if (typeof s.priceDelta === 'number' && Number.isFinite(s.priceDelta)) {
      normalized.push(
        stripUndefinedDeep({
          id: (typeof s.id === 'string' && s.id.trim()) || `sz_${Date.now()}_${i}`,
          name,
          ...(capacity ? { capacity } : {}),
          priceDelta: roundCurrency(Math.max(0, s.priceDelta))
        })
      );
    } else {
      return {
        valid: false,
        error: `في الحجم "${name}": يرجى إدخال سعر الحجم (أكبر من 0 ر.س).`,
        normalizedSizes: []
      };
    }
  }

  return { valid: true, normalizedSizes: normalized };
}

/**
 * Validates and sanitizes custom luxury add-ons & party favors before saving.
 */
export function validateCustomAddonsInput(
  addons?: Partial<ProductAddon>[] | null
): { valid: boolean; error?: string; normalizedAddons: ProductAddon[] } {
  if (!Array.isArray(addons) || addons.length === 0) {
    return { valid: true, normalizedAddons: [] };
  }

  const normalized: ProductAddon[] = [];
  for (let i = 0; i < addons.length; i++) {
    const a = addons[i] || {};
    const name = typeof a.name === 'string' ? a.name.trim() : '';
    if (!name) {
      return {
        valid: false,
        error: `يرجى كتابة اسم الإضافة / التوزيعة رقم ${i + 1}.`,
        normalizedAddons: []
      };
    }
    const price = roundCurrency(Number(a.price));
    if (!Number.isFinite(price) || price < 0) {
      return {
        valid: false,
        error: `في الإضافة "${name}": يرجى إدخال سعر صالح (0 أو أكبر).`,
        normalizedAddons: []
      };
    }
    const icon = typeof a.icon === 'string' ? a.icon.trim() : '';
    normalized.push(
      stripUndefinedDeep({
        id: (typeof a.id === 'string' && a.id.trim()) || `add_${Date.now()}_${i}`,
        name,
        price,
        ...(icon ? { icon } : { icon: '🎁' })
      })
    );
  }

  return { valid: true, normalizedAddons: normalized };
}

/**
 * Merges a GiftPackage document with optional packageCustomizations stored on storeSettings/general
 * so sizes and luxury addons work seamlessly with live Firestore rules.
 */
export function mergePackageCustomizations<T extends GiftPackage>(
  pkg: T,
  packageCustomizations?: Record<string, PackageCustomizationConfig> | null
): T {
  const override = packageCustomizations?.[pkg.id];
  if (!override) {
    return {
      ...pkg,
      sizes: Array.isArray(pkg.sizes) ? pkg.sizes : [],
      addons: Array.isArray(pkg.addons) ? pkg.addons : []
    };
  }

  const pkgUpdatedMs = Date.parse(pkg.updatedAt || '') || 0;
  const overrideUpdatedMs = Date.parse(override.updatedAt || '') || 0;
  const hasExplicitDocFields = Array.isArray(pkg.sizes) || Array.isArray(pkg.addons);

  if (hasExplicitDocFields && pkgUpdatedMs > overrideUpdatedMs) {
    return {
      ...pkg,
      sizes: Array.isArray(pkg.sizes) ? pkg.sizes : [],
      addons: Array.isArray(pkg.addons) ? pkg.addons : []
    };
  }

  return {
    ...pkg,
    sizes: Array.isArray(override.sizes) ? override.sizes : (Array.isArray(pkg.sizes) ? pkg.sizes : []),
    addons: Array.isArray(override.addons) ? override.addons : (Array.isArray(pkg.addons) ? pkg.addons : [])
  };
}

