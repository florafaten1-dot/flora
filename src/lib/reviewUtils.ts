import type { Order, ProductReview, ReviewStatus } from '../types';

export const REVIEW_MAX_IMAGES = 4;
export const REVIEW_MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB per photo
export const REVIEW_MAX_COMMENT_LENGTH = 2000;
export const REVIEW_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const REVIEW_ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'] as const;
export const REVIEW_BLOCKED_EXTENSIONS = [
  'svg',
  'html',
  'htm',
  'php',
  'js',
  'mjs',
  'cjs',
  'ts',
  'exe',
  'sh',
  'bat',
  'cmd',
  'py',
  'rb',
  'pl',
  'asp',
  'aspx',
  'jsp',
  'xml'
] as const;

export const RATING_LABELS_AR: Record<number, string> = {
  1: 'سيئ جدًا',
  2: 'سيئ',
  3: 'متوسط',
  4: 'ممتاز',
  5: 'رائع'
};

export function getRatingDescriptionAr(rating: number): string {
  const normalized = Math.max(1, Math.min(5, Math.round(rating)));
  return RATING_LABELS_AR[normalized] || RATING_LABELS_AR[5];
}

export function isReviewApproved(review: Pick<ProductReview, 'status'>): boolean {
  return review.status === 'approved';
}

export function getNormalizedReviewStatus(review: Pick<ProductReview, 'status'>): ReviewStatus {
  if (review.status === 'pending' || review.status === 'rejected' || review.status === 'approved') {
    return review.status;
  }
  return 'pending';
}

export interface ProductReviewBreakdown {
  averageRating: number;
  totalCount: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function computeApprovedProductReviewStats(
  reviews: ProductReview[],
  productId: string
): ProductReviewBreakdown {
  const approved = reviews.filter(
    (rev) => rev.productId === productId && isReviewApproved(rev)
  );
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    5: 0,
    4: 0,
    3: 0,
    2: 0,
    1: 0
  };

  if (approved.length === 0) {
    return {
      averageRating: 0,
      totalCount: 0,
      distribution
    };
  }

  let totalSum = 0;
  for (const rev of approved) {
    const cleanStar = Math.max(1, Math.min(5, Math.round(Number(rev.rating) || 1))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    distribution[cleanStar] += 1;
    totalSum += cleanStar;
  }

  return {
    averageRating: Number((totalSum / approved.length).toFixed(1)),
    totalCount: approved.length,
    distribution
  };
}

export type ReviewSortMode = 'newest' | 'highest';

export function sortProductReviews(
  reviews: ProductReview[],
  sortMode: ReviewSortMode = 'newest'
): ProductReview[] {
  const copy = [...reviews];
  copy.sort((a, b) => {
    if (sortMode === 'highest') {
      const ratingDiff = (b.rating || 0) - (a.rating || 0);
      if (ratingDiff !== 0) return ratingDiff;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return copy;
}

export function hasCompletedPurchaseForProduct(
  orders: Order[],
  userId: string | undefined | null,
  productId: string
): { verified: boolean; orderId?: string } {
  if (!userId || !productId) {
    return { verified: false };
  }

  for (const ord of orders) {
    if (ord.status !== 'completed') continue;
    if (ord.userId !== userId) continue;

    const items = Array.isArray(ord.items) ? ord.items : [];
    const matched = items.some((item) => {
      if (item.productId === productId) return true;
      if (Array.isArray(item.packageContentsSnapshot)) {
        return item.packageContentsSnapshot.some((comp) => comp.productId === productId);
      }
      return false;
    });

    if (matched) {
      return { verified: true, orderId: ord.id };
    }
  }

  return { verified: false };
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  extension?: 'jpg' | 'jpeg' | 'png' | 'webp';
  normalizedMime?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export function validateReviewImageMetadata(params: {
  name: string;
  type: string;
  size: number;
}): FileValidationResult {
  const fileName = (params.name || '').trim();
  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (
    !ext ||
    (REVIEW_BLOCKED_EXTENSIONS as readonly string[]).includes(ext) ||
    !(REVIEW_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)
  ) {
    return {
      valid: false,
      error: `صيغة الملف "${fileName || 'غير معروف'}" غير مسموحة. يُسمح فقط بصور JPG أو PNG أو WebP.`
    };
  }

  const mime = (params.type || '').toLowerCase().trim();
  const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  if (!(REVIEW_ALLOWED_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    return {
      valid: false,
      error: `نوع الملف (${mime || 'غير معروف'}) غير مدعوم. يُسمح فقط بصور JPEG أو PNG أو WebP.`
    };
  }

  if (!Number.isFinite(params.size) || params.size <= 0) {
    return {
      valid: false,
      error: `الملف "${fileName}" فارغ أو تالف.`
    };
  }

  if (params.size > REVIEW_MAX_IMAGE_BYTES) {
    return {
      valid: false,
      error: `حجم الصورة "${fileName}" يتجاوز الحد الأقصى المسموح به (5 ميجابايت).`
    };
  }

  return {
    valid: true,
    extension: ext as 'jpg' | 'jpeg' | 'png' | 'webp',
    normalizedMime: normalizedMime as 'image/jpeg' | 'image/png' | 'image/webp'
  };
}

export function detectImageSignatureFromBytes(
  bytes: Uint8Array
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export async function validateReviewImageFile(file: File): Promise<FileValidationResult> {
  const metaCheck = validateReviewImageMetadata({
    name: file.name,
    type: file.type,
    size: file.size
  });
  if (!metaCheck.valid) return metaCheck;

  try {
    const headerBuffer = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);
    const detectedSignature = detectImageSignatureFromBytes(bytes);

    if (!detectedSignature) {
      return {
        valid: false,
        error: `تعذر التحقق من محتوى الصورة "${file.name}". يرجى اختيار صورة JPEG أو PNG أو WebP حقيقية وسليمة.`
      };
    }

    if (detectedSignature !== metaCheck.normalizedMime) {
      return {
        valid: false,
        error: `امتداد الملف "${file.name}" لا يطابق نوع الصورة الحقيقي.`
      };
    }

    return {
      ...metaCheck,
      normalizedMime: detectedSignature
    };
  } catch {
    return {
      valid: false,
      error: `تعذر قراءة الملف "${file.name}" للتحقق من سلامته.`
    };
  }
}

export function sanitizeReviewImageUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  const valid: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\/[^\s"'<>]+$/i.test(trimmed)) {
      valid.push(trimmed);
      if (valid.length >= REVIEW_MAX_IMAGES) break;
    }
  }
  return valid;
}

export function isFirebaseStorageReviewPublicUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  return /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/publicReviews%2F[^\s"'<>]+$/i.test(
    trimmed
  );
}

export function isFirebaseStorageReviewStagingUrl(url: unknown, expectedUid?: string): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (expectedUid) {
    const safeUid = expectedUid.replace(/[^a-zA-Z0-9_-]/g, '');
    return new RegExp(
      `^https://firebasestorage\\.googleapis\\.com/v0/b/[a-zA-Z0-9._-]+/o/reviewUploads%2F${safeUid}%2F[^\\s"'<>]+$`,
      'i'
    ).test(trimmed);
  }
  return /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/reviewUploads%2F[^\s"'<>]+$/i.test(
    trimmed
  );
}

export function sanitizePublicReviewImageUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  return urls.filter((u): u is string => isFirebaseStorageReviewPublicUrl(u)).slice(0, REVIEW_MAX_IMAGES);
}

export function sanitizeStagingReviewImageUrls(urls: unknown, expectedUid?: string): string[] {
  if (!Array.isArray(urls)) return [];
  return urls
    .filter((u): u is string => isFirebaseStorageReviewStagingUrl(u, expectedUid))
    .slice(0, REVIEW_MAX_IMAGES);
}

export function extractStorageObjectPathFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const match = url.trim().match(/^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-zA-Z0-9._-]+\/o\/([^?#]+)/i);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    if (decoded.startsWith('reviewUploads/') || decoded.startsWith('publicReviews/')) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export function isDuplicateReviewSubmission(params: {
  inFlightKeys: Set<string>;
  recentSubmissionTimestamps: Map<string, number>;
  submissionKey: string;
  cooldownMs?: number;
}): boolean {
  const { inFlightKeys, recentSubmissionTimestamps, submissionKey, cooldownMs = 5000 } = params;
  if (inFlightKeys.has(submissionKey)) return true;
  const lastAt = recentSubmissionTimestamps.get(submissionKey);
  if (lastAt && Date.now() - lastAt < cooldownMs) return true;
  return false;
}
