import type {
  Category,
  FlowerType,
  OccasionInfo,
  Product,
  ProductColor,
  ProductSize
} from '../types/index.js';
import {
  calculateDiscountPercent,
  roundCurrency,
  stripUndefinedDeep,
  validateCustomAddonsInput,
  validateCustomSizesInput,
  validateProductDiscountInput
} from './discountUtils.js';

export type BulkProductStatus = 'draft' | 'active';

export interface BulkProductDraft {
  /** Stable client-side key for React rendering, retry tracking, and deterministic ID fallback */
  rowKey: string;
  /** Optional 1-indexed source row number from Excel/CSV */
  sourceRowNumber?: number;
  /** Optional SKU (mapped into deterministic Firestore doc ID; never written as unknown Firestore field) */
  sku: string;
  /** Optional explicit Firestore product ID (when editing/overwriting an existing product) */
  existingProductId?: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  careInstructions?: string;
  careInstructionsEn?: string;
  /** Kept blank string when unconfirmed (e.g. AI image analysis must never invent prices) */
  price: number | null;
  discountPercent: number | null;
  salePrice: number | null;
  category: string;
  flowerType: FlowerType | '';
  flowerTypeConfidence?: 'confirmed' | 'uncertain' | '';
  /** Kept null when unconfirmed (e.g. AI image analysis must never invent stock) */
  stock: number | null;
  /** Comma-separated or structured colors */
  colors: ProductColor[];
  /** Custom sizes */
  sizes: ProductSize[];
  /** Matched occasion IDs */
  occasions: string[];
  /** Local-only SEO keywords suggested by AI or entered in Excel (never written as unknown Firestore key) */
  seoKeywords: string[];
  /** Public HTTPS URLs or already-uploaded store URLs */
  images: string[];
  /** Expected image filenames from Excel/CSV for automatic matching */
  imageFilenames: string[];
  /** Draft (isActive=false) or Published (isActive=true) */
  status: BulkProductStatus;
  allowCardMessage: boolean;
  aiGenerated?: boolean;
  aiNotes?: string;
}

export interface BulkRowValidationError {
  rowKey: string;
  rowNumber: number;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface BulkDuplicateMatch {
  rowKey: string;
  rowNumber: number;
  reason: 'sku_in_batch' | 'name_in_batch' | 'id_in_store' | 'sku_in_store' | 'name_in_store';
  matchedProductId?: string;
  matchedProductName?: string;
  message: string;
}

export interface BulkSaveRowResult {
  rowKey: string;
  productId: string;
  name: string;
  sku?: string;
  status: 'created' | 'updated' | 'skipped_duplicate' | 'failed';
  error?: string;
}

export interface BulkAiSuggestion {
  groupId: string;
  filenames: string[];
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  suggestedCategorySlug: string;
  flowerType: FlowerType | '';
  flowerTypeConfidence: 'confirmed' | 'uncertain';
  suggestedColors: string[];
  suggestedOccasionIds: string[];
  seoKeywords: string[];
  notes: string;
  model?: string;
}

export interface BulkFlowerTypeOption {
  value: string;
  label: string;
  labelEn?: string;
}

/** Allowed keys inside Firestore `products/{id}` strictly matching `firestore.rules` `isValidProduct`. */
export const FIRESTORE_PRODUCT_ALLOWED_KEYS = [
  'id',
  'name',
  'nameEn',
  'description',
  'descriptionEn',
  'careInstructions',
  'careInstructionsEn',
  'price',
  'salePrice',
  'discountEnabled',
  'discountStartDate',
  'discountEndDate',
  'discountNoEndDate',
  'category',
  'categoryName',
  'categoryNameEn',
  'image',
  'images',
  'stock',
  'colors',
  'isActive',
  'featured',
  'isBestSeller',
  'isNew',
  'flowerType',
  'sizes',
  'addons',
  'occasions',
  'rating',
  'reviewsCount',
  'allowCardMessage',
  'lastOrderId',
  'translationMeta',
  'createdAt',
  'updatedAt'
] as const;

export const MAX_BULK_IMPORT_ROWS = 300;
export const MAX_BULK_IMPORT_COLUMNS = 40;
export const MAX_BULK_CELL_CHARS = 4000;
export const MAX_CSV_LINE_CHARS = 16000;
export const MAX_BULK_SAVE_CHUNK_SIZE = 20;
export const DEFAULT_BULK_SAVE_CHUNK_SIZE = 10;
export const MAX_IMAGES_PER_PRODUCT = 20;
export const MAX_AI_IMAGES_PER_GROUP = 5;
export const MAX_BULK_IMAGES_BATCH = 250;

const ARABIC_INDIC_DIGIT_MAP = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGIT_MAP = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigits(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_INDIC_DIGIT_MAP.indexOf(ch)))
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGIT_MAP.indexOf(ch)));
}

export function normalizeSku(raw: unknown): string {
  const converted = normalizeDigits(raw).trim().toUpperCase();
  if (!converted) return '';
  return converted
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

/**
 * Normalizes a safe deterministic Firestore document ID matching `^[a-zA-Z0-9_-]{1,128}$`.
 * - If `sku` is provided, derives `prod_sku_<normalized-sku>` so retries and re-imports are idempotent.
 * - Otherwise derives a stable key from `existingProductId` or `rowKey`.
 */
export function buildProductIdFromSku(
  sku?: string,
  fallbackRowKey?: string,
  existingProductId?: string
): string {
  if (existingProductId && /^[a-zA-Z0-9_-]{1,128}$/.test(existingProductId.trim())) {
    return existingProductId.trim();
  }
  const cleanSku = normalizeSku(sku).toLowerCase();
  if (cleanSku) {
    return `prod_sku_${cleanSku}`.slice(0, 128);
  }
  const cleanFallback = String(fallbackRowKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (cleanFallback) {
    return `prod_bulk_${cleanFallback}`.slice(0, 128);
  }
  return `prod_bulk_${Date.now()}_${Math.floor(Math.random() * 100000)}`.slice(0, 128);
}

export function normalizeArabicSearchText(raw: unknown): string {
  return normalizeDigits(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const cleaned = normalizeDigits(raw)
    .replace(/[,٬،]/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function parseNullableInteger(raw: unknown): number | null {
  const num = parseNullableNumber(raw);
  if (num === null) return null;
  return Math.round(num);
}

export function computeSalePriceFromDiscount(
  originalPrice: number | null,
  discountPercent: number | null
): number | null {
  if (
    originalPrice === null ||
    !Number.isFinite(originalPrice) ||
    originalPrice <= 0 ||
    discountPercent === null ||
    !Number.isFinite(discountPercent) ||
    discountPercent <= 0 ||
    discountPercent >= 100
  ) {
    return null;
  }
  const discounted = roundCurrency(originalPrice * (1 - discountPercent / 100));
  if (discounted <= 0 || discounted >= originalPrice) return null;
  return discounted;
}

export function computeDiscountPercentFromPrices(
  originalPrice: number | null,
  salePrice: number | null
): number | null {
  if (
    originalPrice === null ||
    salePrice === null ||
    !Number.isFinite(originalPrice) ||
    !Number.isFinite(salePrice) ||
    originalPrice <= 0 ||
    salePrice <= 0 ||
    salePrice >= originalPrice
  ) {
    return null;
  }
  const pct = calculateDiscountPercent(originalPrice, salePrice);
  return pct > 0 ? pct : null;
}

export function splitMultiValueCell(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  const text = String(raw ?? '').trim();
  if (!text) return [];
  return text
    .split(/[,،;|/\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseColorNameList(raw: unknown, defaultStock = 0): ProductColor[] {
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'object' && raw[0] !== null) {
    return raw
      .map((item: any, idx: number) => {
        const name = String(item?.name ?? '').trim().slice(0, 60);
        if (!name) return null;
        const hex = typeof item?.hex === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.hex.trim())
          ? item.hex.trim()
          : undefined;
        const stock = parseNullableInteger(item?.stock);
        const color: ProductColor = {
          id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `clr_${idx + 1}`,
          name,
          ...(item?.nameEn ? { nameEn: String(item.nameEn).trim().slice(0, 60) } : {}),
          ...(hex ? { hex } : {}),
          stock: stock !== null && stock >= 0 ? Math.min(stock, 100000) : Math.max(0, defaultStock),
          isActive: item?.isActive !== false
        };
        return color;
      })
      .filter((c): c is ProductColor => Boolean(c))
      .slice(0, 30);
  }

  const parts = splitMultiValueCell(raw);
  const seen = new Set<string>();
  const out: ProductColor[] = [];
  parts.forEach((part) => {
    // Support optional "اسم اللون:#HEX" or "اسم اللون:الكمية"
    const [rawName, rawMeta] = part.split(':').map((s) => s.trim());
    const name = rawName.slice(0, 60);
    if (!name) return;
    const norm = normalizeArabicSearchText(name);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    let hex: string | undefined;
    let stock = Math.max(0, defaultStock);
    if (rawMeta) {
      if (/^#[0-9a-fA-F]{3,8}$/.test(rawMeta)) {
        hex = rawMeta;
      } else {
        const parsedStock = parseNullableInteger(rawMeta);
        if (parsedStock !== null && parsedStock >= 0) stock = Math.min(parsedStock, 100000);
      }
    }
    const guessedHex = hex || guessColorHex(name);
    out.push({
      id: `clr_${out.length + 1}`,
      name,
      ...(guessedHex ? { hex: guessedHex } : {}),
      stock,
      isActive: true
    });
  });
  return out.slice(0, 30);
}

const KNOWN_COLOR_HEX: Array<{ patterns: string[]; hex: string }> = [
  { patterns: ['احمر', 'red', 'عنابي', 'burgundy', 'جوري'], hex: '#B91C1C' },
  { patterns: ['وردي', 'زهري', 'بينك', 'pink', 'فوشيا', 'rose'], hex: '#D97B93' },
  { patterns: ['ابيض', 'اوف وايت', 'عاجي', 'white', 'ivory', 'cream'], hex: '#FAF8F5' },
  { patterns: ['اسود', 'black'], hex: '#1F2937' },
  { patterns: ['ذهبي', 'gold'], hex: '#C9A46A' },
  { patterns: ['فضي', 'silver', 'رمادي', 'gray', 'grey'], hex: '#9CA3AF' },
  { patterns: ['بنفسجي', 'موف', 'لافندر', 'purple', 'lavender', 'lilac'], hex: '#8B5CF6' },
  { patterns: ['ازرق', 'سماوي', 'كحلي', 'blue', 'navy'], hex: '#3B82F6' },
  { patterns: ['اخضر', 'زيتي', 'نعناعي', 'green', 'sage', 'mint'], hex: '#2F6F4E' },
  { patterns: ['اصفر', 'yellow', 'ليموني'], hex: '#EAB308' },
  { patterns: ['برتقالي', 'مشمشي', 'خوخي', 'orange', 'peach', 'coral'], hex: '#F97316' },
  { patterns: ['بيج', 'نيود', 'بني', 'beige', 'nude', 'brown'], hex: '#C4A484' }
];

export function guessColorHex(colorName: string): string | undefined {
  const norm = normalizeArabicSearchText(colorName);
  if (!norm) return undefined;
  for (const entry of KNOWN_COLOR_HEX) {
    if (entry.patterns.some((p) => norm.includes(normalizeArabicSearchText(p)))) {
      return entry.hex;
    }
  }
  return undefined;
}

export function parseSizesCell(raw: unknown): ProductSize[] {
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'object' && raw[0] !== null) {
    const res = validateCustomSizesInput(raw as Partial<ProductSize>[]);
    return res.valid ? res.normalizedSizes.slice(0, 20) : [];
  }
  const text = String(raw ?? '').trim();
  if (!text) return [];
  // Supports format: "صغير:150|كبير:280" or "صغير:150:200|كبير:280" (name:price[:originalPrice])
  const segments = text.split(/[|;\n,،]+/).map((s) => s.trim()).filter(Boolean);
  const out: ProductSize[] = [];
  segments.forEach((seg, idx) => {
    const [rawName, rawPrice, rawOrig] = seg.split(':').map((p) => p.trim());
    const name = rawName?.slice(0, 60);
    if (!name) return;
    const price = parseNullableNumber(rawPrice);
    const orig = parseNullableNumber(rawOrig);
    if (price !== null && price > 0) {
      const size: ProductSize = {
        id: `sz_${idx + 1}`,
        name,
        price: roundCurrency(price),
        ...(orig !== null && orig > price ? { originalPrice: roundCurrency(orig) } : {}),
        priceDelta: 0
      };
      out.push(size);
    } else {
      out.push({
        id: `sz_${idx + 1}`,
        name,
        priceDelta: 0
      });
    }
  });
  return out.slice(0, 20);
}

export function formatColorsToCell(colors?: ProductColor[]): string {
  if (!Array.isArray(colors) || colors.length === 0) return '';
  return colors.map((c) => c.name).filter(Boolean).join('، ');
}

export function formatSizesToCell(sizes?: ProductSize[]): string {
  if (!Array.isArray(sizes) || sizes.length === 0) return '';
  return sizes
    .map((s) => {
      if (typeof s.price === 'number' && s.price > 0) {
        return s.originalPrice && s.originalPrice > s.price
          ? `${s.name}:${s.price}:${s.originalPrice}`
          : `${s.name}:${s.price}`;
      }
      return s.name;
    })
    .filter(Boolean)
    .join(' | ');
}

export function isSafeProductImageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2_000_000) return false;
  if (/^https:\/\//i.test(trimmed)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) return true;
  if (trimmed.startsWith('/')) return true;
  return false;
}

function stripArabicDefiniteArticle(norm: string): string {
  return norm
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .join(' ');
}

const ARABIC_CATEGORY_TOKEN_PAIRS: Record<string, string> = {
  باقه: 'باقات',
  باقات: 'باقه',
  فازه: 'فازات',
  فازات: 'فازه',
  بوكيه: 'بوكيهات',
  بوكيهات: 'بوكيه',
  هديه: 'هدايا',
  هدايا: 'هديه',
  صندوق: 'صناديق',
  صناديق: 'صندوق',
  سله: 'سلال',
  سلال: 'سله',
  بكج: 'بكجات',
  بكجات: 'بكج'
};

function buildArabicCategoryVariants(raw: string): string[] {
  const norm = normalizeArabicSearchText(raw);
  if (!norm) return [];
  const noAl = stripArabicDefiniteArticle(norm);
  const variants = new Set<string>([norm, noAl]);

  for (const base of [norm, noAl]) {
    const tokens = base.split(' ').filter(Boolean);
    tokens.forEach((tok, idx) => {
      const bareTok = stripArabicDefiniteArticle(tok);
      const swap = ARABIC_CATEGORY_TOKEN_PAIRS[tok] || ARABIC_CATEGORY_TOKEN_PAIRS[bareTok];
      if (swap) {
        const nextTokens = [...tokens];
        nextTokens[idx] = swap;
        variants.add(nextTokens.join(' '));
      }
    });
  }
  return Array.from(variants).filter(Boolean);
}

export function matchCategorySlug(raw: unknown, categories: Category[]): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  const norm = normalizeArabicSearchText(text);
  const variants = buildArabicCategoryVariants(text);
  if (!norm) return '';

  // 1. Exact id or slug match
  for (const cat of categories) {
    if (cat.slug?.toLowerCase() === lower || cat.id?.toLowerCase() === lower) {
      return cat.slug || cat.id;
    }
  }

  // 2. Exact normalized Arabic or English name match (including definite article & plural/singular variants)
  for (const cat of categories) {
    const catArVariants = buildArabicCategoryVariants(cat.name || '');
    const catEnNorm = normalizeArabicSearchText(cat.nameEn || '');
    const slugNorm = normalizeArabicSearchText(cat.slug || '');
    const idNorm = normalizeArabicSearchText(cat.id || '');
    if (
      (catEnNorm && catEnNorm === norm) ||
      (slugNorm && slugNorm === norm) ||
      (idNorm && idNorm === norm) ||
      variants.some((v) => catArVariants.includes(v))
    ) {
      return cat.slug || cat.id;
    }
  }

  // 3. Unambiguous substring match (ONLY if exactly one category matches and input is meaningful)
  if (norm.length >= 3) {
    const hits = categories.filter((cat) => {
      const cAr = stripArabicDefiniteArticle(normalizeArabicSearchText(cat.name || ''));
      const cEn = normalizeArabicSearchText(cat.nameEn || '');
      const inputNoAl = stripArabicDefiniteArticle(norm);
      return (
        (cAr && cAr.length >= 3 && (inputNoAl.includes(cAr) || cAr.includes(inputNoAl))) ||
        (cEn && cEn.length >= 3 && (norm.includes(cEn) || cEn.includes(norm)))
      );
    });
    if (hits.length === 1) {
      return hits[0].slug || hits[0].id;
    }
  }

  return '';
}

export function matchFlowerTypeValue(
  raw: unknown,
  flowerTypes: BulkFlowerTypeOption[] = [
    { value: 'natural', label: 'طبيعي', labelEn: 'Natural' },
    { value: 'artificial', label: 'صناعي', labelEn: 'Artificial' },
    { value: 'satin', label: 'ستان', labelEn: 'Satin' }
  ]
): FlowerType | '' {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  const norm = normalizeArabicSearchText(text);
  const noAl = stripArabicDefiniteArticle(norm);

  for (const ft of flowerTypes) {
    if (ft.value.toLowerCase() === lower) return ft.value as FlowerType;
  }
  for (const ft of flowerTypes) {
    const lblAr = stripArabicDefiniteArticle(normalizeArabicSearchText(ft.label || ''));
    const lblEn = normalizeArabicSearchText(ft.labelEn || '');
    if ((lblAr && (lblAr === noAl || norm === normalizeArabicSearchText(ft.label))) || (lblEn && lblEn === norm)) {
      return ft.value as FlowerType;
    }
  }
  if (
    noAl.includes('طبيعي') ||
    noAl.includes('فريش') ||
    norm.includes('fresh') ||
    norm.includes('natural')
  ) {
    return 'natural';
  }
  if (
    noAl.includes('ستان') ||
    noAl.includes('ساتان') ||
    noAl.includes('شريط') ||
    noAl.includes('شرائط') ||
    norm.includes('satin') ||
    norm.includes('ribbon')
  ) {
    return (flowerTypes.some((f) => f.value === 'satin') ? 'satin' : 'artificial') as FlowerType;
  }
  if (
    noAl.includes('صناعي') ||
    noAl.includes('دائم') ||
    noAl.includes('حرير') ||
    norm.includes('artificial') ||
    norm.includes('silk') ||
    norm.includes('faux')
  ) {
    return 'artificial';
  }
  if (noAl.includes('مجفف') || norm.includes('dried') || norm.includes('preserved')) {
    const found = flowerTypes.find((f) => f.value === 'dried' || f.value === 'preserved');
    return (found ? found.value : '') as FlowerType | '';
  }
  return '';
}

const IGNORED_OCCASION_TOKENS = new Set([
  'all',
  'كل',
  'الكل',
  'جميع',
  'جميع المناسبات',
  'كل المناسبات',
  'none',
  'لا يوجد',
  'غير محدد',
  'n a',
  'na'
]);

export function matchOccasionIds(raw: unknown, occasions: OccasionInfo[]): string[] {
  const parts = splitMultiValueCell(raw);
  if (parts.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const lower = part.toLowerCase();
    const norm = normalizeArabicSearchText(part);
    const noAl = stripArabicDefiniteArticle(norm);
    // Never auto-select all occasions when a cell contains "all" / "الكل" / "none"
    if (!norm || IGNORED_OCCASION_TOKENS.has(norm) || IGNORED_OCCASION_TOKENS.has(noAl)) {
      continue;
    }
    const match = occasions.find((occ) => {
      const oAr = normalizeArabicSearchText(occ.name);
      const oArNoAl = stripArabicDefiniteArticle(oAr);
      const oEn = normalizeArabicSearchText(occ.nameEn || '');
      return (
        occ.id.toLowerCase() === lower ||
        oAr === norm ||
        (oArNoAl && oArNoAl === noAl) ||
        (oEn && oEn === norm)
      );
    });
    if (match && !seen.has(match.id)) {
      seen.add(match.id);
      out.push(match.id);
    }
  }
  return out.slice(0, 30);
}

export function normalizeStatusCell(raw: unknown): BulkProductStatus {
  const norm = normalizeArabicSearchText(raw);
  if (!norm) return 'draft';
  if (
    norm === 'active' ||
    norm === 'published' ||
    norm === 'publish' ||
    norm === 'live' ||
    norm === 'نشط' ||
    norm === 'منشور' ||
    norm === 'نشر' ||
    norm === 'متاح' ||
    norm === 'true' ||
    norm === '1'
  ) {
    return 'active';
  }
  return 'draft';
}

export type BulkImportFieldKey = keyof NormalizedRawRow;

export interface BulkImportFieldDef {
  key: BulkImportFieldKey;
  labelAr: string;
  labelEn: string;
  required?: boolean;
  hint?: string;
}

export const BULK_IMPORT_FIELDS: BulkImportFieldDef[] = [
  { key: 'sku', labelAr: 'رمز المنتج (SKU)', labelEn: 'SKU', hint: 'لمنع التكرار ومطابقة الصور' },
  { key: 'name', labelAr: 'اسم المنتج بالعربية', labelEn: 'Arabic Name', required: true },
  { key: 'nameEn', labelAr: 'اسم المنتج بالإنجليزية', labelEn: 'English Name' },
  { key: 'description', labelAr: 'الوصف بالعربية', labelEn: 'Arabic Description' },
  { key: 'descriptionEn', labelAr: 'الوصف بالإنجليزية', labelEn: 'English Description' },
  { key: 'careInstructions', labelAr: 'تعليمات العناية بالعربية', labelEn: 'Care Instructions (AR)' },
  { key: 'careInstructionsEn', labelAr: 'تعليمات العناية بالإنجليزية', labelEn: 'Care Instructions (EN)' },
  { key: 'price', labelAr: 'السعر الأصلي (ر.س)', labelEn: 'Original Price (SAR)', required: true },
  { key: 'discountPercent', labelAr: 'نسبة الخصم %', labelEn: 'Discount %' },
  { key: 'salePrice', labelAr: 'السعر بعد الخصم (ر.س)', labelEn: 'Sale Price (SAR)' },
  { key: 'category', labelAr: 'التصنيف (الاسم أو المعرّف)', labelEn: 'Category', required: true },
  { key: 'flowerType', labelAr: 'نوع الورد', labelEn: 'Flower Type' },
  { key: 'stock', labelAr: 'المخزون (الكمية)', labelEn: 'Stock Quantity', required: true },
  { key: 'colors', labelAr: 'الألوان', labelEn: 'Colors' },
  { key: 'sizes', labelAr: 'المقاسات (اختياري — للسعر الموحد اتركه فارغاً)', labelEn: 'Sizes (Optional)' },
  { key: 'occasions', labelAr: 'المناسبات (اختياري)', labelEn: 'Occasions (Optional)' },
  { key: 'images', labelAr: 'أسماء / روابط الصور', labelEn: 'Images / Filenames' },
  { key: 'seoKeywords', labelAr: 'الكلمات المفتاحية SEO', labelEn: 'SEO Keywords' },
  { key: 'status', labelAr: 'الحالة (مسودة / نشط)', labelEn: 'Status (draft / active)' }
];

export type BulkColumnMapping = Record<string, BulkImportFieldKey | ''>;

const COLUMN_HEADER_ALIASES: Record<keyof NormalizedRawRow, string[]> = {
  sku: [
    'sku',
    'sku code',
    'item sku',
    'product sku',
    'رمز sku',
    'كود sku',
    'رمز المنتج',
    'كود المنتج',
    'كود الصنف',
    'رقم المنتج',
    'رقم الصنف',
    'الكود',
    'الرمز',
    'code',
    'product code',
    'item code',
    'product id',
    'ref',
    'reference'
  ],
  name: [
    'name',
    'namear',
    'name_ar',
    'product name',
    'product_name',
    'product name ar',
    'product_name_ar',
    'arabic name',
    'name ar',
    'title',
    'title ar',
    'arabic title',
    'item name',
    'الاسم',
    'الاسم عربي',
    'الاسم بالعربي',
    'الاسم بالعربية',
    'اسم المنتج',
    'اسم المنتج عربي',
    'اسم المنتج بالعربي',
    'اسم المنتج بالعربية',
    'اسم الباقة',
    'اسم الباقة بالعربية',
    'اسم الصنف',
    'عنوان المنتج',
    'المنتج'
  ],
  nameEn: [
    'nameen',
    'name_en',
    'product name en',
    'product_name_en',
    'english name',
    'name en',
    'title en',
    'english title',
    'الاسم انجليزي',
    'الاسم بالانجليزي',
    'الاسم بالانجليزية',
    'اسم المنتج انجليزي',
    'اسم المنتج بالانجليزي',
    'اسم المنتج بالانجليزية',
    'اسم الباقة بالانجليزية'
  ],
  description: [
    'description',
    'descriptionar',
    'description_ar',
    'short description',
    'long description',
    'arabic description',
    'details',
    'product description',
    'الوصف',
    'الوصف عربي',
    'الوصف بالعربي',
    'الوصف بالعربية',
    'وصف المنتج',
    'وصف المنتج بالعربية',
    'وصف قصير',
    'تفاصيل المنتج',
    'التفاصيل'
  ],
  descriptionEn: [
    'descriptionen',
    'description_en',
    'english description',
    'description en',
    'product description en',
    'الوصف انجليزي',
    'الوصف بالانجليزي',
    'الوصف بالانجليزية',
    'وصف المنتج بالانجليزية'
  ],
  careInstructions: [
    'careinstructions',
    'care instructions',
    'care',
    'تعليمات العناية',
    'العناية',
    'طريقة العناية',
    'ارشادات العناية'
  ],
  careInstructionsEn: [
    'careinstructionsen',
    'care instructions en',
    'care en',
    'تعليمات العناية بالانجليزية'
  ],
  price: [
    'price',
    'originalprice',
    'original_price',
    'baseprice',
    'base_price',
    'unitprice',
    'unit_price',
    'regularprice',
    'regular_price',
    'selling price',
    'price sar',
    'unit price',
    'السعر',
    'السعر الاصلي',
    'السعر الاساسي',
    'السعر الموحد',
    'سعر المنتج',
    'سعر البيع',
    'سعر الوحدة',
    'سعر القطعة',
    'السعر قبل الخصم',
    'سعر قبل الخصم',
    'السعر ريال',
    'السعر رس'
  ],
  discountPercent: [
    'discountpercent',
    'discount_percent',
    'discount percentage',
    'discount',
    'الخصم',
    'نسبة الخصم',
    'نسبة الخصم %',
    'خصم %',
    'خصم'
  ],
  salePrice: [
    'saleprice',
    'sale_price',
    'discounted price',
    'offer price',
    'promo price',
    'final price',
    'السعر بعد الخصم',
    'سعر بعد الخصم',
    'سعر العرض',
    'سعر الخصم',
    'السعر النهائي'
  ],
  category: [
    'category',
    'categoryslug',
    'category_slug',
    'categoryid',
    'category_id',
    'categoryname',
    'category_name',
    'section',
    'collection',
    'department',
    'التصنيف',
    'تصنيف المنتج',
    'اسم التصنيف',
    'معرف التصنيف',
    'القسم',
    'الفئة',
    'فئة المنتج',
    'slug'
  ],
  flowerType: [
    'flowertype',
    'flower_type',
    'flower type ar',
    'flower',
    'rose type',
    'arrangement type',
    'material',
    'نوع الورد',
    'نوع الزهور',
    'نوع الزهرة',
    'نوع التنسيق',
    'نوع الورود',
    'الخامة',
    'خامة الورد'
  ],
  stock: [
    'stock',
    'quantity',
    'qty',
    'inventory',
    'stock_qty',
    'stock_quantity',
    'available qty',
    'available',
    'count',
    'units',
    'المخزون',
    'المخزون المتوفر',
    'الكمية',
    'الكمية المتوفرة',
    'الكمية بالمخزون',
    'الرصيد',
    'الرصيد المتاح',
    'المتوفر',
    'العدد'
  ],
  colors: [
    'colors',
    'color',
    'available colors',
    'الالوان',
    'الألوان',
    'اللون',
    'الوان المنتج',
    'الالوان المتوفرة'
  ],
  sizes: [
    'sizes',
    'size',
    'available sizes',
    'variants',
    'المقاسات',
    'الاحجام',
    'الأحجام',
    'الحجم',
    'المقاس',
    'المقاسات المتوفرة'
  ],
  occasions: [
    'occasions',
    'occasion',
    'occasion_ids',
    'events',
    'المناسبات',
    'المناسبة',
    'المناسبات المناسبة',
    'مناسب ل'
  ],
  images: [
    'images',
    'image',
    'image url',
    'image urls',
    'imageurls',
    'imagefilenames',
    'image_filenames',
    'image_urls',
    'photo',
    'photos',
    'filename',
    'filenames',
    'picture',
    'الصور',
    'الصورة',
    'اسماء الصور',
    'أسماء الصور',
    'روابط الصور',
    'رابط الصورة',
    'ملفات الصور'
  ],
  seoKeywords: [
    'seokeywords',
    'seo_keywords',
    'keywords',
    'tags',
    'seo',
    'الكلمات المفتاحية',
    'كلمات مفتاحية',
    'الكلمات المفتاحية seo',
    'كلمات البحث'
  ],
  status: [
    'status',
    'isactive',
    'is_active',
    'state',
    'published',
    'الحالة',
    'حالة النشر',
    'حالة المنتج'
  ]
};

interface NormalizedRawRow {
  sku?: unknown;
  name?: unknown;
  nameEn?: unknown;
  description?: unknown;
  descriptionEn?: unknown;
  careInstructions?: unknown;
  careInstructionsEn?: unknown;
  price?: unknown;
  discountPercent?: unknown;
  salePrice?: unknown;
  category?: unknown;
  flowerType?: unknown;
  stock?: unknown;
  colors?: unknown;
  sizes?: unknown;
  occasions?: unknown;
  images?: unknown;
  seoKeywords?: unknown;
  status?: unknown;
}

function normalizeHeaderKey(header: string): string {
  return normalizeArabicSearchText(header).replace(/\s+/g, ' ').trim();
}

function stripHeaderHintsAndUnits(rawHeader: string): string {
  return String(rawHeader ?? '')
    .replace(/\((?!\s*(?:ar|en|عربي|عربية|انجليزي|إنجليزي|انجليزية|إنجليزية|بالعربي|بالعربية|بالانجليزي|بالانجليزية)\s*\))[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[*•:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchExactHeaderAlias(candidate: string): keyof NormalizedRawRow | null {
  const cleaned = normalizeHeaderKey(candidate);
  const compact = cleaned.replace(/[\s_-]+/g, '');
  if (!cleaned) return null;
  for (const [field, aliases] of Object.entries(COLUMN_HEADER_ALIASES) as Array<
    [keyof NormalizedRawRow, string[]]
  >) {
    for (const alias of aliases) {
      const aClean = normalizeHeaderKey(alias);
      if (cleaned === aClean || compact === aClean.replace(/[\s_-]+/g, '')) {
        return field;
      }
    }
  }
  return null;
}

export function resolveRowHeaderField(rawHeader: string): keyof NormalizedRawRow | null {
  const trimmed = String(rawHeader ?? '').trim();
  if (!trimmed) return null;

  // 1. Exact match on full header
  const direct = matchExactHeaderAlias(trimmed);
  if (direct) return direct;

  // 2. Strip units/hints inside parentheses like "السعر (ر.س)" or "المخزون (اختياري)"
  const stripped = stripHeaderHintsAndUnits(trimmed);
  if (stripped && stripped !== trimmed) {
    const strippedHit = matchExactHeaderAlias(stripped);
    if (strippedHit) return strippedHit;
  }

  // 3. Try bilingual split segments like "اسم المنتج / Product Name" or "Price - السعر"
  const segments = trimmed.split(/\s*[\/|—–-]\s*/).map((s) => s.trim()).filter((s) => s.length >= 2);
  if (segments.length > 1) {
    for (const seg of segments) {
      const segHit = matchExactHeaderAlias(seg) || matchExactHeaderAlias(stripHeaderHintsAndUnits(seg));
      if (segHit) return segHit;
    }
  }

  return null;
}

/**
 * Generates an initial best-effort column mapping from Excel/CSV headers.
 * Prevents two columns from auto-mapping to the same target field unless edited manually.
 */
export function suggestColumnMapping(headers: string[]): BulkColumnMapping {
  const mapping: BulkColumnMapping = {};
  const claimedFields = new Set<BulkImportFieldKey>();

  for (const header of headers) {
    const clean = String(header ?? '').trim();
    if (!clean) continue;
    const hit = resolveRowHeaderField(clean);
    if (hit && !claimedFields.has(hit)) {
      mapping[clean] = hit;
      claimedFields.add(hit);
    } else {
      mapping[clean] = '';
    }
  }

  return mapping;
}

export function normalizeImportedRow(
  rawRow: Record<string, unknown>,
  rowIndex: number,
  options: {
    categories: Category[];
    occasions: OccasionInfo[];
    flowerTypes?: BulkFlowerTypeOption[];
    explicitColumnMapping?: BulkColumnMapping;
  }
): { draft: BulkProductDraft; warnings: BulkRowValidationError[] } {
  const mapped: NormalizedRawRow = {};
  const warnings: BulkRowValidationError[] = [];
  const rowNumber = rowIndex + 2; // +1 for 1-based, +1 for header row

  if (options.explicitColumnMapping) {
    for (const [rawKey, value] of Object.entries(rawRow || {})) {
      const field = options.explicitColumnMapping[rawKey];
      if (!field) continue;
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        mapped[field] = value;
      } else if (mapped[field] === undefined) {
        mapped[field] = value;
      }
    }
  } else {
    for (const [rawKey, value] of Object.entries(rawRow || {})) {
      const field = resolveRowHeaderField(rawKey);
      if (field && (mapped[field] === undefined || mapped[field] === '')) {
        mapped[field] = value;
      }
    }
  }

  const sku = normalizeSku(mapped.sku);
  const rowKey = sku ? `sku_${sku.toLowerCase()}_${rowIndex}` : `row_${Date.now()}_${rowIndex}`;

  const rawPrice = parseNullableNumber(mapped.price);
  let rawDiscount = parseNullableNumber(mapped.discountPercent);
  let rawSale = parseNullableNumber(mapped.salePrice);

  if (rawDiscount !== null && (rawDiscount < 0 || rawDiscount >= 100)) {
    warnings.push({
      rowKey,
      rowNumber,
      field: 'discountPercent',
      message: 'نسبة الخصم يجب أن تكون بين 1% و 99%.',
      severity: 'warning'
    });
    rawDiscount = null;
  }

  if (rawPrice !== null && rawPrice > 0) {
    if (rawSale !== null && rawSale > 0 && rawSale < rawPrice) {
      rawDiscount = computeDiscountPercentFromPrices(rawPrice, rawSale);
    } else if (rawDiscount !== null && rawDiscount > 0) {
      rawSale = computeSalePriceFromDiscount(rawPrice, rawDiscount);
    }
  }

  // Image paths are URLs, so unlike colors and occasions, "/" is not a separator.
  // Keep the comma/semicolon within a single raster data URL intact.
  const rawImages = Array.isArray(mapped.images)
    ? mapped.images.map((entry) => String(entry ?? '').trim()).filter(Boolean)
    : String(mapped.images ?? '').split(/[|،\n]+/).flatMap((part) =>
        /^data:image\//i.test(part.trim()) ? [part.trim()] : part.split(/[,;]+/).map((entry) => entry.trim())
      ).filter(Boolean);
  const urls: string[] = [];
  const filenames: string[] = [];
  for (const entry of rawImages) {
    if (/^https?:\/\//i.test(entry) || /^data:image\//i.test(entry) || entry.startsWith('/')) {
      urls.push(entry);
    } else {
      filenames.push(entry);
    }
  }

  const matchedCategory = matchCategorySlug(mapped.category, options.categories);
  if (mapped.category && String(mapped.category).trim() && !matchedCategory) {
    warnings.push({
      rowKey,
      rowNumber,
      field: 'category',
      message: `التصنيف «${String(mapped.category).trim()}» غير مطابق لأي تصنيف حالي — يرجى اختياره يدوياً.`,
      severity: 'warning'
    });
  }

  const matchedFlower = matchFlowerTypeValue(mapped.flowerType, options.flowerTypes);
  if (mapped.flowerType && String(mapped.flowerType).trim() && !matchedFlower) {
    warnings.push({
      rowKey,
      rowNumber,
      field: 'flowerType',
      message: `نوع الورد «${String(mapped.flowerType).trim()}» غير معروف — يرجى مراجعته.`,
      severity: 'warning'
    });
  }

  const parsedStock = parseNullableInteger(mapped.stock);

  const draft: BulkProductDraft = {
    rowKey,
    sourceRowNumber: rowNumber,
    sku,
    name: String(mapped.name ?? '').trim().slice(0, 200),
    nameEn: String(mapped.nameEn ?? '').trim().slice(0, 200),
    description: String(mapped.description ?? '').trim().slice(0, 4000),
    descriptionEn: String(mapped.descriptionEn ?? '').trim().slice(0, 4000),
    ...(mapped.careInstructions ? { careInstructions: String(mapped.careInstructions).trim().slice(0, 2000) } : {}),
    ...(mapped.careInstructionsEn ? { careInstructionsEn: String(mapped.careInstructionsEn).trim().slice(0, 2000) } : {}),
    // Never invent default prices, stock, sizes, or occasions
    price: rawPrice !== null ? roundCurrency(rawPrice) : null,
    discountPercent: rawDiscount,
    salePrice: rawSale !== null ? roundCurrency(rawSale) : null,
    category: matchedCategory,
    flowerType: matchedFlower,
    flowerTypeConfidence: matchedFlower ? 'confirmed' : '',
    stock: parsedStock,
    colors: parseColorNameList(mapped.colors, 0),
    sizes: parseSizesCell(mapped.sizes),
    occasions: matchOccasionIds(mapped.occasions, options.occasions),
    seoKeywords: splitMultiValueCell(mapped.seoKeywords).slice(0, 30),
    images: urls.slice(0, MAX_IMAGES_PER_PRODUCT),
    imageFilenames: filenames.slice(0, MAX_IMAGES_PER_PRODUCT),
    status: normalizeStatusCell(mapped.status),
    allowCardMessage: true
  };

  return { draft, warnings };
}

export function mapRowsToBulkDrafts(
  rawRows: Record<string, unknown>[],
  mapping: BulkColumnMapping,
  options: {
    categories: Category[];
    occasions: OccasionInfo[];
    flowerTypes?: BulkFlowerTypeOption[];
  }
): { drafts: BulkProductDraft[]; warnings: BulkRowValidationError[] } {
  const drafts: BulkProductDraft[] = [];
  const warnings: BulkRowValidationError[] = [];
  rawRows.forEach((row, idx) => {
    const res = normalizeImportedRow(row, idx, {
      categories: options.categories,
      occasions: options.occasions,
      flowerTypes: options.flowerTypes,
      explicitColumnMapping: mapping
    });
    drafts.push(res.draft);
    warnings.push(...res.warnings);
  });
  return { drafts, warnings };
}

/** Neutralizes dangerous spreadsheet formula payloads when importing cells. */
export function sanitizeImportedCellValue(value: string): string {
  const s = String(value ?? '').trim().slice(0, MAX_BULK_CELL_CHARS);
  if (/^=\s*(cmd|powershell|system|exec|webservice|importxml|importdata|importrange|hyperlink|dde|call)\b/i.test(s)) {
    return '';
  }
  if (/^[=+\t\r]/.test(s) && !/^\+\d[\d\s().-]{4,}$/.test(s)) {
    return s.replace(/^[=+\t\r]+/, '').trim();
  }
  if (/^@/.test(s)) {
    return s.slice(1).trim();
  }
  return s;
}

/**
 * RFC-4180 aware hardened CSV parser (handles quoted commas, newlines inside quotes, UTF-8 BOM,
 * blocks binary/null bytes, excessive line length, and column flooding).
 */
export function parseCsvRows(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const raw = String(csvText ?? '');
  if (raw.includes('\0')) {
    throw new Error('ملف CSV يحتوي على بيانات ثنائية غير صالحة.');
  }
  const clean = raw.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let lineChars = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    lineChars++;
    if (lineChars > MAX_CSV_LINE_CHARS) {
      throw new Error('أحد صفوف ملف CSV يتجاوز الطول الأقصى المسموح به.');
    }
    if (cell.length > MAX_BULK_CELL_CHARS + 1024) {
      throw new Error('إحدى خلايا ملف CSV تتجاوز الحد الأقصى المسموح به من الأحرف.');
    }

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === '\t') {
      if (row.length >= MAX_BULK_IMPORT_COLUMNS) {
        throw new Error(`عدد الأعمدة في ملف CSV يتجاوز الحد الأقصى (${MAX_BULK_IMPORT_COLUMNS} عموداً).`);
      }
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      matrix.push(row);
      row = [];
      cell = '';
      lineChars = 0;
      i++;
      if (matrix.length > MAX_BULK_IMPORT_ROWS + 1) break;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      matrix.push(row);
      row = [];
      cell = '';
      lineChars = 0;
      if (matrix.length > MAX_BULK_IMPORT_ROWS + 1) break;
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '') && matrix.length <= MAX_BULK_IMPORT_ROWS + 1) {
    matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].slice(0, MAX_BULK_IMPORT_COLUMNS).map((h) => sanitizeImportedCellValue(h));
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r];
    if (!line.some((c) => c.trim() !== '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = sanitizeImportedCellValue(line[idx] ?? '');
    });
    rows.push(obj);
    if (rows.length >= MAX_BULK_IMPORT_ROWS) break;
  }

  return { headers, rows };
}

/** Prevents spreadsheet formula injection when exporting user-edited values to CSV/Excel. */
export function sanitizeSpreadsheetCell(value: string): string {
  const s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

/**
 * Normalizes numeric and array fields on a draft right before validation or server submission,
 * ensuring Arabic-Indic digits, string numbers from Excel/UI, and blank values stay exact.
 */
export function normalizeBulkDraftForSave(rawDraft: Partial<BulkProductDraft>, fallbackRowKey = 'row'): BulkProductDraft {
  const rowKey = String(rawDraft?.rowKey || fallbackRowKey);
  const cleanSku = normalizeSku(rawDraft?.sku);
  const parsedPrice = parseNullableNumber(rawDraft?.price);
  const parsedDiscount = parseNullableNumber(rawDraft?.discountPercent);
  const parsedSale = parseNullableNumber(rawDraft?.salePrice);
  const parsedStock = parseNullableInteger(rawDraft?.stock);

  const price = parsedPrice !== null && Number.isFinite(parsedPrice) ? roundCurrency(parsedPrice) : null;
  let discountPercent =
    parsedDiscount !== null && Number.isFinite(parsedDiscount) && parsedDiscount > 0 && parsedDiscount < 100
      ? Math.round(parsedDiscount)
      : null;
  let salePrice =
    parsedSale !== null && Number.isFinite(parsedSale) && parsedSale > 0 ? roundCurrency(parsedSale) : null;

  if (price !== null && price > 0) {
    if (salePrice !== null && salePrice < price) {
      discountPercent = computeDiscountPercentFromPrices(price, salePrice);
    } else if (discountPercent !== null) {
      salePrice = computeSalePriceFromDiscount(price, discountPercent);
    }
  }

  return {
    rowKey,
    ...(rawDraft?.sourceRowNumber !== undefined ? { sourceRowNumber: rawDraft.sourceRowNumber } : {}),
    ...(rawDraft?.existingProductId ? { existingProductId: rawDraft.existingProductId } : {}),
    sku: cleanSku,
    name: String(rawDraft?.name ?? '').trim(),
    nameEn: String(rawDraft?.nameEn ?? '').trim(),
    description: String(rawDraft?.description ?? '').trim(),
    descriptionEn: String(rawDraft?.descriptionEn ?? '').trim(),
    ...(rawDraft?.careInstructions !== undefined ? { careInstructions: String(rawDraft.careInstructions ?? '').trim() } : {}),
    ...(rawDraft?.careInstructionsEn !== undefined ? { careInstructionsEn: String(rawDraft.careInstructionsEn ?? '').trim() } : {}),
    price,
    discountPercent,
    salePrice,
    category: String(rawDraft?.category ?? '').trim(),
    flowerType: (rawDraft?.flowerType || '') as FlowerType | '',
    ...(rawDraft?.flowerTypeConfidence !== undefined ? { flowerTypeConfidence: rawDraft.flowerTypeConfidence } : {}),
    stock: parsedStock,
    colors: Array.isArray(rawDraft?.colors) ? rawDraft.colors : [],
    sizes: Array.isArray(rawDraft?.sizes) ? rawDraft.sizes : [],
    occasions: Array.isArray(rawDraft?.occasions) ? rawDraft.occasions : [],
    seoKeywords: Array.isArray(rawDraft?.seoKeywords) ? rawDraft.seoKeywords : [],
    images: Array.isArray(rawDraft?.images) ? rawDraft.images : [],
    imageFilenames: Array.isArray(rawDraft?.imageFilenames) ? rawDraft.imageFilenames : [],
    status: rawDraft?.status === 'active' ? 'active' : 'draft',
    allowCardMessage: rawDraft?.allowCardMessage !== false,
    ...(rawDraft?.aiGenerated !== undefined ? { aiGenerated: rawDraft.aiGenerated } : {}),
    ...(rawDraft?.aiNotes !== undefined ? { aiNotes: rawDraft.aiNotes } : {})
  };
}

export function validateBulkProductDraft(
  draft: BulkProductDraft,
  rowIndex: number,
  options?: {
    requireActiveImage?: boolean;
    validCategorySlugs?: Set<string>;
    /** Client-only: accept a blob preview exclusively when backed by an already validated local File. Never set on the server. */
    isPendingLocalImage?: (url: string) => boolean;
    /** Effective target publish status (`publish` overrides a draft row's own status). */
    effectiveStatus?: BulkProductStatus;
  }
): BulkRowValidationError[] {
  const errors: BulkRowValidationError[] = [];
  const rowNumber = draft.sourceRowNumber ?? rowIndex + 1;
  const targetStatus: BulkProductStatus = options?.effectiveStatus ?? draft.status;
  const push = (field: string, message: string, severity: 'error' | 'warning' = 'error') => {
    errors.push({ rowKey: draft.rowKey, rowNumber, field, message, severity });
  };

  const name = draft.name.trim();
  if (!name) {
    push('name', 'اسم المنتج بالعربية مطلوب.');
  } else if (name.length > 200) {
    push('name', 'اسم المنتج بالعربية يجب ألا يتجاوز 200 حرف.');
  }

  if (draft.nameEn && draft.nameEn.trim().length > 200) {
    push('nameEn', 'اسم المنتج بالإنجليزية يجب ألا يتجاوز 200 حرف.');
  }

  if (draft.description && draft.description.trim().length > 4000) {
    push('description', 'الوصف بالعربية يجب ألا يتجاوز 4000 حرف.');
  }

  if (draft.price === null || !Number.isFinite(draft.price) || draft.price <= 0) {
    push('price', 'السعر الأصلي مطلوب ويجب أن يكون أكبر من 0 ر.س.');
  } else if (draft.price > 100000) {
    push('price', 'السعر الأصلي يجب ألا يتجاوز 100,000 ر.س.');
  }

  const effectiveSalePrice =
    draft.salePrice !== null && Number.isFinite(draft.salePrice)
      ? roundCurrency(draft.salePrice)
      : draft.discountPercent !== null && draft.price !== null
      ? computeSalePriceFromDiscount(draft.price, draft.discountPercent)
      : null;

  if (draft.price !== null && draft.price > 0 && effectiveSalePrice !== null) {
    const discCheck = validateProductDiscountInput({
      price: draft.price,
      salePrice: effectiveSalePrice,
      discountEnabled: true,
      discountNoEndDate: true
    });
    if (!discCheck.valid) {
      push('salePrice', discCheck.error || 'سعر الخصم غير صالح.');
    }
  }

  if (!draft.category || !draft.category.trim()) {
    push('category', 'يجب اختيار تصنيف المنتج.');
  } else if (
    options?.validCategorySlugs &&
    options.validCategorySlugs.size > 0 &&
    !options.validCategorySlugs.has(draft.category.trim())
  ) {
    push('category', `التصنيف «${draft.category}» غير موجود في المتجر.`);
  }

  if (draft.stock === null || !Number.isFinite(draft.stock)) {
    push('stock', 'كمية المخزون مطلوبة (0 أو أكثر).');
  } else if (draft.stock < 0 || draft.stock > 100000 || !Number.isInteger(draft.stock)) {
    push('stock', 'المخزون يجب أن يكون عدداً صحيحاً بين 0 و 100,000.');
  }

  if (draft.sizes.length > 20) {
    push('sizes', 'الحد الأقصى للمقاسات هو 20 مقاساً.');
  } else if (draft.sizes.length > 0) {
    const sizesVal = validateCustomSizesInput(draft.sizes);
    if (!sizesVal.valid) {
      push('sizes', sizesVal.error || 'بيانات المقاسات غير صالحة.');
    }
  }

  if (draft.colors.length > 30) {
    push('colors', 'الحد الأقصى للألوان هو 30 لوناً.');
  }

  if (draft.occasions.length > 30) {
    push('occasions', 'الحد الأقصى للمناسبات هو 30 مناسبة.');
  }

  if (draft.images.length > MAX_IMAGES_PER_PRODUCT) {
    push('images', `الحد الأقصى للصور لكل منتج هو ${MAX_IMAGES_PER_PRODUCT} صورة.`);
  }

  for (const img of draft.images) {
    const isRegisteredPreview = typeof img === 'string' && img.startsWith('blob:') && options?.isPendingLocalImage?.(img) === true;
    if (!isRegisteredPreview && !isSafeProductImageUrl(img)) {
      push('images', 'أحد روابط الصور غير صالح أو يستخدم بروتوكولاً غير آمن.');
      break;
    }
  }

  if (targetStatus === 'active' && options?.requireActiveImage && draft.images.length === 0) {
    push('images', 'لا يمكن نشر منتج بدون صورة واحدة على الأقل — احفظه كمسودة أو أضف صورة.');
  } else if (draft.images.length === 0 && targetStatus === 'draft') {
    push('images', 'بدون صورة حالياً — يُنصح بإرفاق صورة قبل النشر.', 'warning');
  }

  if (draft.flowerTypeConfidence === 'uncertain' && draft.flowerType) {
    push('flowerType', 'نوع الورد مقترح بالذكاء الاصطناعي ويحتاج تأكيدك.', 'warning');
  }

  return errors;
}

export function detectBulkDuplicates(
  drafts: BulkProductDraft[],
  existingProducts: Array<Pick<Product, 'id' | 'name' | 'nameEn'>>
): BulkDuplicateMatch[] {
  const matches: BulkDuplicateMatch[] = [];
  const seenSku = new Map<string, number>();
  const seenName = new Map<string, number>();

  const existingById = new Map<string, Pick<Product, 'id' | 'name' | 'nameEn'>>();
  const existingByName = new Map<string, Pick<Product, 'id' | 'name' | 'nameEn'>>();

  for (const prod of existingProducts) {
    if (!prod?.id) continue;
    existingById.set(prod.id.toLowerCase(), prod);
    const normName = normalizeArabicSearchText(prod.name);
    if (normName && !existingByName.has(normName)) {
      existingByName.set(normName, prod);
    }
  }

  drafts.forEach((draft, idx) => {
    const rowNumber = draft.sourceRowNumber ?? idx + 1;
    const cleanSku = normalizeSku(draft.sku);
    const targetId = buildProductIdFromSku(cleanSku, draft.rowKey, draft.existingProductId).toLowerCase();
    const normName = normalizeArabicSearchText(draft.name);

    // 1. Existing store checks
    const storeIdHit = existingById.get(targetId);
    if (storeIdHit) {
      matches.push({
        rowKey: draft.rowKey,
        rowNumber,
        reason: cleanSku ? 'sku_in_store' : 'id_in_store',
        matchedProductId: storeIdHit.id,
        matchedProductName: storeIdHit.name,
        message: cleanSku
          ? `الرمز SKU «${cleanSku}» مطابق لمنتج موجود في المتجر: «${storeIdHit.name}».`
          : `معرّف المنتج موجود بالفعل في المتجر: «${storeIdHit.name}».`
      });
    } else if (normName && existingByName.has(normName)) {
      const storeNameHit = existingByName.get(normName)!;
      matches.push({
        rowKey: draft.rowKey,
        rowNumber,
        reason: 'name_in_store',
        matchedProductId: storeNameHit.id,
        matchedProductName: storeNameHit.name,
        message: `اسم المنتج مطابق لمنتج موجود في المتجر: «${storeNameHit.name}».`
      });
    }

    // 2. Intra-batch checks
    if (cleanSku) {
      if (seenSku.has(cleanSku)) {
        matches.push({
          rowKey: draft.rowKey,
          rowNumber,
          reason: 'sku_in_batch',
          message: `الرمز SKU «${cleanSku}» مكرر مع الصف رقم ${seenSku.get(cleanSku)}.`
        });
      } else {
        seenSku.set(cleanSku, rowNumber);
      }
    }

    if (normName) {
      if (seenName.has(normName)) {
        matches.push({
          rowKey: draft.rowKey,
          rowNumber,
          reason: 'name_in_batch',
          message: `اسم المنتج «${draft.name}» مكرر مع الصف رقم ${seenName.get(normName)}.`
        });
      } else {
        seenName.set(normName, rowNumber);
      }
    }
  });

  return matches;
}

function stripFilenameExtension(filename: string): string {
  return String(filename || '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .trim();
}

export interface MatchableImageEntry {
  filename: string;
  urlOrKey: string;
  /** Optional relative folder path inside ZIP or selected directory (e.g., `FF-001/angle2`) */
  folderPath?: string;
}

/**
 * Matches uploaded images to bulk product drafts by:
 * 1. Exact listed `imageFilenames` match (case-insensitive, with or without extension)
 * 2. SKU match on filename stem (exact or prefix `SKU_1.jpg`, `SKU-2.webp`, `SKU (1).png`)
 * 3. Immediate parent folder name SKU match (e.g. ZIP folder `FF-001/front.jpg`)
 * Supports multiple images per product without duplicating the same URL.
 */
export function matchImagesToDrafts<T extends MatchableImageEntry>(
  drafts: BulkProductDraft[],
  images: T[]
): {
  assignments: Record<string, T[]>;
  unmatched: T[];
} {
  const assignments: Record<string, T[]> = {};
  const used = new Set<number>();

  drafts.forEach((d) => {
    assignments[d.rowKey] = [];
  });

  // Pass 1: Match explicitly listed filenames
  images.forEach((img, imgIdx) => {
    const rawBase = img.filename.replace(/^.*[\\/]/, '').toLowerCase();
    const stem = stripFilenameExtension(rawBase).toLowerCase();
    for (const draft of drafts) {
      const hasExplicitMatch = draft.imageFilenames.some((wanted) => {
        const wRaw = wanted.replace(/^.*[\\/]/, '').toLowerCase();
        const wStem = stripFilenameExtension(wRaw).toLowerCase();
        return wRaw === rawBase || (wStem && wStem === stem);
      });
      if (hasExplicitMatch) {
        assignments[draft.rowKey].push(img);
        used.add(imgIdx);
        break;
      }
    }
  });

  // Sort longest SKU first to prevent "FF-1" stealing "FF-10_1.jpg"
  const skuCandidates = [...drafts]
    .map((d) => ({ draft: d, sku: normalizeSku(d.sku) }))
    .filter((x) => Boolean(x.sku))
    .sort((a, b) => b.sku.length - a.sku.length);

  // Pass 2: Match remaining images by SKU prefix/exact stem
  images.forEach((img, imgIdx) => {
    if (used.has(imgIdx)) return;
    const stem = stripFilenameExtension(img.filename).toUpperCase().replace(/\s+/g, '-');
    if (!stem) return;

    for (const { draft, sku } of skuCandidates) {
      const escaped = sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`^${escaped}(?:[_\\-\\s(][a-zA-Z0-9_\\-()]{1,24})?$`, 'i');
      if (stem === sku || pattern.test(stem)) {
        assignments[draft.rowKey].push(img);
        used.add(imgIdx);
        break;
      }
    }
  });

  // Pass 3: Match remaining images by parent folder name SKU (e.g. `FF-001/1.jpg`)
  images.forEach((img, imgIdx) => {
    if (used.has(imgIdx) || !img.folderPath) return;
    const folderSegments = img.folderPath
      .replace(/\\/g, '/')
      .split('/')
      .map((s) => s.trim().toUpperCase().replace(/\s+/g, '-'))
      .filter(Boolean)
      .reverse();

    for (const seg of folderSegments) {
      let hit = false;
      for (const { draft, sku } of skuCandidates) {
        if (seg === sku) {
          assignments[draft.rowKey].push(img);
          used.add(imgIdx);
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
  });

  const unmatched = images.filter((_, idx) => !used.has(idx));
  return { assignments, unmatched };
}

/**
 * Converts a validated BulkProductDraft into a strict Firestore `products/{id}` payload
 * containing ONLY allowlisted keys permitted by `firestore.rules` `isValidProduct`.
 * Zero `undefined` values, zero `sku` / `seoKeywords` leakage.
 */
export function toFirestoreProductPayload(
  draft: BulkProductDraft,
  options: {
    productId?: string;
    mode: 'keep_row_status' | 'draft' | 'publish';
    categories: Category[];
    existingProduct?: Partial<Product> | null;
    nowIso?: string;
  }
): Product {
  const nowIso = options.nowIso || new Date().toISOString();
  const productId =
    options.productId || buildProductIdFromSku(draft.sku, draft.rowKey, draft.existingProductId);

  const matchedCat = options.categories.find(
    (c) => c.slug === draft.category || c.id === draft.category
  );

  const normalizedPrice = roundCurrency(Number(draft.price ?? 0));
  const rawSalePrice =
    draft.salePrice !== null && Number.isFinite(draft.salePrice)
      ? roundCurrency(draft.salePrice)
      : draft.discountPercent !== null && draft.price !== null
      ? computeSalePriceFromDiscount(normalizedPrice, draft.discountPercent)
      : null;

  const hasValidDiscount =
    rawSalePrice !== null && rawSalePrice > 0 && rawSalePrice < normalizedPrice;

  const discountResult = validateProductDiscountInput({
    price: normalizedPrice,
    salePrice: hasValidDiscount ? rawSalePrice! : undefined,
    discountEnabled: hasValidDiscount,
    discountNoEndDate: true
  });

  const cleanImages = Array.from(
    new Set(draft.images.map((u) => u.trim()).filter((u) => isSafeProductImageUrl(u)))
  ).slice(0, MAX_IMAGES_PER_PRODUCT);

  const sizesResult = validateCustomSizesInput(draft.sizes);
  const addonsResult = validateCustomAddonsInput(options.existingProduct?.addons || []);

  const isActive =
    options.mode === 'draft'
      ? false
      : options.mode === 'publish'
      ? true
      : draft.status === 'active';

  const normalizedColors: ProductColor[] = draft.colors
    .map((c, idx) => ({
      id: (c.id || `clr_${idx + 1}`).slice(0, 64),
      name: String(c.name || '').trim().slice(0, 60),
      ...(c.nameEn ? { nameEn: String(c.nameEn).trim().slice(0, 60) } : {}),
      ...(c.hex && /^#[0-9a-fA-F]{3,8}$/.test(c.hex) ? { hex: c.hex } : {}),
      stock: Math.max(0, Math.min(100000, Math.round(Number(c.stock) || 0))),
      isActive: c.isActive !== false
    }))
    .filter((c) => Boolean(c.name))
    .slice(0, 30);

  const payload: Record<string, any> = {
    id: productId,
    name: draft.name.trim().slice(0, 200),
    nameEn: draft.nameEn.trim().slice(0, 200),
    description: draft.description.trim().slice(0, 4000),
    descriptionEn: draft.descriptionEn.trim().slice(0, 4000),
    careInstructions: (draft.careInstructions ?? options.existingProduct?.careInstructions ?? '').trim().slice(0, 2000),
    careInstructionsEn: (draft.careInstructionsEn ?? options.existingProduct?.careInstructionsEn ?? '').trim().slice(0, 2000),
    price: discountResult.normalizedPrice,
    salePrice: discountResult.discountEnabled ? discountResult.normalizedSalePrice ?? null : null,
    discountEnabled: discountResult.discountEnabled,
    discountNoEndDate: discountResult.discountNoEndDate,
    category: (matchedCat?.slug || draft.category).trim().slice(0, 128),
    categoryName: (matchedCat?.name || options.existingProduct?.categoryName || '').trim().slice(0, 120),
    categoryNameEn: (matchedCat?.nameEn || options.existingProduct?.categoryNameEn || '').trim().slice(0, 120),
    image: cleanImages[0] || '',
    images: cleanImages,
    stock: Math.max(0, Math.min(100000, Math.round(Number(draft.stock ?? 0)))),
    colors: normalizedColors,
    isActive,
    featured: Boolean(options.existingProduct?.featured ?? false),
    isBestSeller: Boolean(options.existingProduct?.isBestSeller ?? false),
    isNew: Boolean(options.existingProduct?.isNew ?? true),
    flowerType: (draft.flowerType || options.existingProduct?.flowerType || 'natural') as FlowerType,
    sizes: sizesResult.valid ? sizesResult.normalizedSizes.slice(0, 20) : [],
    addons: addonsResult.valid ? addonsResult.normalizedAddons.slice(0, 30) : [],
    occasions: Array.from(new Set(draft.occasions.map((o) => String(o).trim()).filter(Boolean))).slice(0, 30),
    rating: Number(options.existingProduct?.rating ?? 0),
    reviewsCount: Number(options.existingProduct?.reviewsCount ?? 0),
    allowCardMessage: draft.allowCardMessage !== false,
    createdAt: options.existingProduct?.createdAt || nowIso,
    updatedAt: nowIso
  };

  if (options.existingProduct?.translationMeta) {
    payload.translationMeta = options.existingProduct.translationMeta;
  }
  if (options.existingProduct?.lastOrderId) {
    payload.lastOrderId = options.existingProduct.lastOrderId;
  }

  // Defense-in-depth: strictly enforce Firestore allowlist
  const allowedSet = new Set<string>(FIRESTORE_PRODUCT_ALLOWED_KEYS);
  const filtered: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (allowedSet.has(k) && v !== undefined) {
      filtered[k] = v;
    }
  }

  return stripUndefinedDeep(filtered) as Product;
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
}

export function createEmptyBulkDraft(index = 0): BulkProductDraft {
  return {
    rowKey: `draft_${Date.now()}_${index}_${Math.floor(Math.random() * 10000)}`,
    sku: '',
    name: '',
    nameEn: '',
    description: '',
    descriptionEn: '',
    price: null,
    discountPercent: null,
    salePrice: null,
    category: '',
    flowerType: '',
    flowerTypeConfidence: '',
    stock: null,
    colors: [],
    sizes: [],
    occasions: [],
    seoKeywords: [],
    images: [],
    imageFilenames: [],
    status: 'draft',
    allowCardMessage: true
  };
}
