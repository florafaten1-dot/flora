import type {
  AppLanguage,
  Banner,
  Category,
  GiftPackage,
  OccasionInfo,
  Product,
  ProductAddon,
  ProductColor,
  ProductSize,
  TranslationMeta
} from '../types/index.js';

/**
 * Picks the localized text for a field with safe fallback to Arabic original.
 * Never throws or returns empty when a translation has not been generated yet.
 */
export function pickLocalized(
  language: AppLanguage,
  arValue?: string | null,
  enValue?: string | null
): string {
  const ar = typeof arValue === 'string' ? arValue : '';
  const en = typeof enValue === 'string' ? enValue.trim() : '';
  if (language === 'en' && en.length > 0) {
    return en;
  }
  return ar;
}

export function getLocalizedProductName(product: Pick<Product, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, product.name, product.nameEn);
}

export function getLocalizedProductDescription(
  product: Pick<Product, 'description' | 'descriptionEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, product.description, product.descriptionEn);
}

export function getLocalizedProductCare(
  product: Pick<Product, 'careInstructions' | 'careInstructionsEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, product.careInstructions, product.careInstructionsEn);
}

export function getLocalizedCategoryName(category: Pick<Category, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, category.name, category.nameEn);
}

export function getLocalizedCategoryDescription(
  category: Pick<Category, 'description' | 'descriptionEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, category.description, category.descriptionEn);
}

export function getLocalizedOccasionName(occasion: Pick<OccasionInfo, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, occasion.name, occasion.nameEn);
}

export function getLocalizedOccasionDescription(
  occasion: Pick<OccasionInfo, 'description' | 'descriptionEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, occasion.description, occasion.descriptionEn);
}

export function getLocalizedOccasionBadge(
  occasion: Pick<OccasionInfo, 'badge' | 'badgeEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, occasion.badge, occasion.badgeEn);
}

export function getLocalizedPackageName(pkg: Pick<GiftPackage, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, pkg.name, pkg.nameEn);
}

export function getLocalizedPackageDescription(
  pkg: Pick<GiftPackage, 'description' | 'descriptionEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, pkg.description, pkg.descriptionEn);
}

export function getLocalizedBannerTitle(banner: Pick<Banner, 'title' | 'titleEn'>, language: AppLanguage): string {
  return pickLocalized(language, banner.title, banner.titleEn);
}

export function getLocalizedBannerSubtitle(
  banner: Pick<Banner, 'subtitle' | 'subtitleEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, banner.subtitle, banner.subtitleEn);
}

export function getLocalizedBannerAlt(banner: Pick<Banner, 'altText' | 'altTextEn'>, language: AppLanguage): string {
  return pickLocalized(language, banner.altText, banner.altTextEn);
}

export function getLocalizedBannerButton(
  banner: Pick<Banner, 'buttonText' | 'buttonTextEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, banner.buttonText, banner.buttonTextEn);
}

export function getLocalizedSizeName(size: Pick<ProductSize, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, size.name, size.nameEn);
}

export function getLocalizedSizeCapacity(
  size: Pick<ProductSize, 'capacity' | 'capacityEn'>,
  language: AppLanguage
): string {
  return pickLocalized(language, size.capacity, size.capacityEn);
}

export function getLocalizedAddonName(addon: Pick<ProductAddon, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, addon.name, addon.nameEn);
}

export function getLocalizedColorName(color: Pick<ProductColor, 'name' | 'nameEn'>, language: AppLanguage): string {
  return pickLocalized(language, color.name, color.nameEn);
}

export function getTranslationStatusBadgeAr(meta?: TranslationMeta | null): {
  label: string;
  tone: 'neutral' | 'pending' | 'success' | 'warning' | 'danger';
} {
  const status = meta?.status || 'idle';
  switch (status) {
    case 'pending':
      return { label: 'جاري الترجمة...', tone: 'pending' };
    case 'translated':
      return { label: 'تمت الترجمة', tone: 'success' };
    case 'partial':
      return { label: 'ترجمة جزئية', tone: 'warning' };
    case 'deferred':
      return { label: 'مؤجلة (الحصة المجانية)', tone: 'warning' };
    case 'failed':
      return { label: 'تعذرت الترجمة', tone: 'danger' };
    case 'idle':
    default:
      return { label: 'غير مترجم بعد', tone: 'neutral' };
  }
}

/**
 * Currency label helper respecting brand format.
 */
export function formatCurrencyLabel(amount: number, language: AppLanguage): string {
  const rounded = Number.isInteger(amount) ? String(amount) : Number(amount || 0).toFixed(2);
  return language === 'en' ? `${rounded} SAR` : `${rounded} ر.س`;
}

/**
 * Extracts explicit /ar or /en language prefix from pathname while keeping
 * existing unprefixed URLs (/, /product/:id, /package/:id) fully functional.
 */
export function extractLanguageFromPath(pathname: string): {
  lang: AppLanguage | null;
  strippedPath: string;
} {
  const raw = String(pathname || '/');
  if (raw === '/en' || raw === '/en/') {
    return { lang: 'en', strippedPath: '/' };
  }
  if (raw.startsWith('/en/')) {
    return { lang: 'en', strippedPath: raw.slice(3) || '/' };
  }
  if (raw === '/ar' || raw === '/ar/') {
    return { lang: 'ar', strippedPath: '/' };
  }
  if (raw.startsWith('/ar/')) {
    return { lang: 'ar', strippedPath: raw.slice(3) || '/' };
  }
  return { lang: null, strippedPath: raw };
}

/**
 * Checks whether a path should carry a /ar or /en prefix in public SEO URLs.
 * Admin and API routes are never language-prefixed.
 */
export function buildLocalizedPathname(pathname: string, language: AppLanguage): string {
  const { strippedPath } = extractLanguageFromPath(pathname);
  const clean = strippedPath.startsWith('/') ? strippedPath : `/${strippedPath}`;
  if (
    clean.startsWith('/api') ||
    clean.toLowerCase().startsWith('/admin') ||
    clean.toLowerCase().startsWith('/unsubscribe')
  ) {
    return clean;
  }
  return clean === '/' ? `/${language}` : `/${language}${clean}`;
}
