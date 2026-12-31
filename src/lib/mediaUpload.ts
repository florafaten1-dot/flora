import { detectImageSignatureFromBytes } from './reviewUtils';

export type AdminMediaFolder =
  | 'store'
  | 'products'
  | 'banners'
  | 'packages'
  | 'categories'
  | 'branding'
  | 'public';

export const ALLOWED_STORE_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
export const ALLOWED_STORE_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const BANNER_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface StoreImageValidationResult {
  valid: boolean;
  error?: string;
  extension?: 'png' | 'jpg' | 'webp';
  normalizedMime?: 'image/png' | 'image/jpeg' | 'image/webp';
}

export interface StorageErrorClassification {
  code: string;
  userMessageAr: string;
  isPermissionError: boolean;
  isBucketNotFoundError: boolean;
  isNetworkOrTimeoutError: boolean;
  retryable: boolean;
}

export interface UploadProgressInfo {
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
}

export interface ResumableUploadTaskLike {
  on: (
    event: 'state_changed',
    next: (snapshot: { bytesTransferred: number; totalBytes: number }) => void,
    error: (err: unknown) => void,
    complete: () => void
  ) => void;
  cancel: () => boolean;
  snapshot: { ref: unknown };
}

export interface MediaUploadTransport {
  bucketName: string;
  uploadResumable: (
    storagePath: string,
    blob: Blob,
    metadata: { contentType: string; customMetadata?: Record<string, string> }
  ) => ResumableUploadTaskLike;
  getDownloadURL: (ref: unknown) => Promise<string>;
  deleteObjectByPath?: (storagePath: string) => Promise<void>;
  compressForInlineFallback?: (file: Blob, preferredMime: 'image/png' | 'image/jpeg' | 'image/webp') => Promise<string>;
}

export interface StoreMediaUploadResult {
  url: string;
  storagePath: string;
  storageProvider: 'firebase_storage' | 'firestore_inline_fallback';
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  byteLength: number;
  warningAr?: string;
}

export function validateAdminImageMetadata(params: {
  name: string;
  type: string;
  size: number;
  maxBytes?: number;
}): StoreImageValidationResult {
  const maxBytes = params.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxMB = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
  const fileName = (params.name || '').trim();
  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (!(ALLOWED_STORE_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      valid: false,
      error: `صيغة الملف "${fileName || 'غير معروف'}" غير مدعومة. الصيغ المسموحة فقط: PNG أو JPG أو JPEG أو WebP.`
    };
  }

  const rawMime = (params.type || '').toLowerCase().trim();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!(ALLOWED_STORE_IMAGE_MIMES as readonly string[]).includes(normalizedMime)) {
    return {
      valid: false,
      error: `نوع الصورة (${rawMime || 'غير معروف'}) غير مدعوم. يُسمح فقط بصور PNG أو JPG أو JPEG أو WebP.`
    };
  }

  if (!Number.isFinite(params.size) || params.size <= 0) {
    return {
      valid: false,
      error: `ملف الصورة "${fileName}" فارغ أو تالف.`
    };
  }

  if (params.size > maxBytes) {
    return {
      valid: false,
      error: `حجم الصورة "${fileName}" يتجاوز الحد الأقصى المسموح به (${maxMB} ميجابايت).`
    };
  }

  const normalizedExt: 'png' | 'jpg' | 'webp' =
    normalizedMime === 'image/png' ? 'png' : normalizedMime === 'image/webp' ? 'webp' : 'jpg';

  return {
    valid: true,
    extension: normalizedExt,
    normalizedMime: normalizedMime as 'image/png' | 'image/jpeg' | 'image/webp'
  };
}

export async function validateAdminImageFile(
  file: File,
  maxBytes: number = DEFAULT_MAX_IMAGE_BYTES
): Promise<StoreImageValidationResult> {
  const metaCheck = validateAdminImageMetadata({
    name: file.name,
    type: file.type,
    size: file.size,
    maxBytes
  });
  if (!metaCheck.valid) return metaCheck;

  try {
    const headerBuffer = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);
    const detected = detectImageSignatureFromBytes(bytes);

    if (!detected) {
      return {
        valid: false,
        error: `تعذر التحقق من محتوى الصورة "${file.name}". يرجى اختيار ملف PNG أو JPG أو WebP حقيقي وسليم.`
      };
    }

    if (detected !== metaCheck.normalizedMime) {
      return {
        valid: false,
        error: `امتداد الملف "${file.name}" لا يطابق نوع الصورة الحقيقي.`
      };
    }

    const safeExt: 'png' | 'jpg' | 'webp' =
      detected === 'image/png' ? 'png' : detected === 'image/webp' ? 'webp' : 'jpg';

    return {
      valid: true,
      extension: safeExt,
      normalizedMime: detected
    };
  } catch {
    return {
      valid: false,
      error: `تعذر قراءة ملف الصورة "${file.name}". يرجى المحاولة مرة أخرى.`
    };
  }
}

export function buildSafeStoragePath(params: {
  folder: AdminMediaFolder;
  extension: 'png' | 'jpg' | 'webp';
  prefix?: string;
}): string {
  const allowedFolders: AdminMediaFolder[] = [
    'store',
    'products',
    'banners',
    'packages',
    'categories',
    'branding',
    'public'
  ];
  const folder = allowedFolders.includes(params.folder) ? params.folder : 'public';
  const cleanPrefix = (params.prefix || 'asset').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'asset';
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).substring(2, 10);
  return `${folder}/${cleanPrefix}_${Date.now()}_${randomSuffix}.${params.extension}`;
}

export function classifyFirebaseStorageError(
  err: unknown,
  bucketName?: string
): StorageErrorClassification {
  const anyErr = err as { code?: string; message?: string; serverResponse?: string; status_?: number } | null;
  const code = String(anyErr?.code || '').trim();
  const message = String(anyErr?.message || err || '');
  const serverResponse = String(anyErr?.serverResponse || '');
  const combined = `${code} ${message} ${serverResponse}`.toLowerCase();

  if (
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    combined.includes('unauthorized') ||
    combined.includes('permission denied') ||
    combined.includes('403') ||
    combined.includes('401')
  ) {
    return {
      code: code || 'storage/unauthorized',
      userMessageAr:
        'ليس لديك صلاحية رفع الصور في لوحة الإدارة. يرجى التأكد من تسجيل الدخول بحساب مدير أو مالك مصرح له.',
      isPermissionError: true,
      isBucketNotFoundError: false,
      isNetworkOrTimeoutError: false,
      retryable: false
    };
  }

  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    combined.includes('specified bucket does not exist') ||
    combined.includes('bucket not found') ||
    (code === 'storage/unknown' && (combined.includes('not found') || combined.includes('404')))
  ) {
    const bucketLabel = bucketName ? ` (${bucketName})` : '';
    return {
      code: code || 'storage/bucket-not-found',
      userMessageAr: `حاوية التخزين السحابية في Firebase Storage${bucketLabel} غير مُفعّلة أو غير موجودة حالياً (Not Found).`,
      isPermissionError: false,
      isBucketNotFoundError: true,
      isNetworkOrTimeoutError: false,
      retryable: false
    };
  }

  if (
    code === 'storage/canceled' ||
    code === 'storage/retry-limit-exceeded' ||
    combined.includes('upload_timeout') ||
    combined.includes('timeout') ||
    combined.includes('network') ||
    combined.includes('offline') ||
    combined.includes('failed to fetch')
  ) {
    return {
      code: code || 'storage/network-timeout',
      userMessageAr: 'انتهت مهلة الاتصال أو انقطعت الشبكة أثناء رفع الصورة. يرجى التحقق من الإنترنت وإعادة المحاولة.',
      isPermissionError: false,
      isBucketNotFoundError: false,
      isNetworkOrTimeoutError: true,
      retryable: true
    };
  }

  if (code === 'storage/quota-exceeded') {
    return {
      code,
      userMessageAr: 'تم تجاوز المساحة التخزينية المتاحة في Firebase Storage.',
      isPermissionError: false,
      isBucketNotFoundError: false,
      isNetworkOrTimeoutError: false,
      retryable: false
    };
  }

  return {
    code: code || 'storage/upload-failed',
    userMessageAr: 'تعذر رفع الصورة إلى الخادم السحابي. يرجى المحاولة مرة أخرى.',
    isPermissionError: false,
    isBucketNotFoundError: false,
    isNetworkOrTimeoutError: false,
    retryable: true
  };
}

export async function uploadStoreMediaAsset(params: {
  file: File;
  folder: AdminMediaFolder;
  prefix?: string;
  maxBytes?: number;
  uploadedByEmail?: string;
  isAuthorizedStaff: boolean;
  allowInlineFallbackWhenBucketMissing?: boolean;
  timeoutMs?: number;
  onProgress?: (progress: UploadProgressInfo) => void;
  transport: MediaUploadTransport;
}): Promise<StoreMediaUploadResult> {
  if (!params.isAuthorizedStaff) {
    throw new Error(
      'غير مصرح لك برفع الشعارات أو صور المتجر. هذه الصلاحية متاحة للإدارة المعتمدة فقط.'
    );
  }

  const maxBytes =
    params.maxBytes ?? (params.folder === 'banners' ? BANNER_MAX_IMAGE_BYTES : DEFAULT_MAX_IMAGE_BYTES);
  const validation = await validateAdminImageFile(params.file, maxBytes);
  if (!validation.valid || !validation.extension || !validation.normalizedMime) {
    throw new Error(validation.error || 'ملف الصورة غير صالح.');
  }

  const storagePath = buildSafeStoragePath({
    folder: params.folder,
    extension: validation.extension,
    prefix: params.prefix
  });

  const timeoutMs = params.timeoutMs ?? 25_000;
  params.onProgress?.({ percent: 0, bytesTransferred: 0, totalBytes: params.file.size });

  try {
    const task = params.transport.uploadResumable(storagePath, params.file, {
      contentType: validation.normalizedMime,
      customMetadata: {
        uploadedBy: params.uploadedByEmail || 'staff',
        app: 'Flora Faten Store'
      }
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const resetTimer = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try {
            task.cancel();
          } catch {}
          reject(Object.assign(new Error('UPLOAD_TIMEOUT'), { code: 'storage/retry-limit-exceeded' }));
        }, timeoutMs);
      };

      resetTimer();

      task.on(
        'state_changed',
        (snapshot) => {
          if (settled) return;
          resetTimer();
          const total = snapshot.totalBytes || params.file.size || 1;
          const pct = Math.min(99, Math.max(0, Math.round((snapshot.bytesTransferred / total) * 100)));
          params.onProgress?.({
            percent: pct,
            bytesTransferred: snapshot.bytesTransferred,
            totalBytes: total
          });
        },
        (uploadErr) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          reject(uploadErr);
        },
        () => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve();
        }
      );
    });

    const downloadUrl = await params.transport.getDownloadURL(task.snapshot.ref);
    if (!downloadUrl || typeof downloadUrl !== 'string') {
      throw new Error('تعذر الحصول على رابط التحميل بعد الرفع.');
    }

    params.onProgress?.({
      percent: 100,
      bytesTransferred: params.file.size,
      totalBytes: params.file.size
    });

    return {
      url: downloadUrl,
      storagePath,
      storageProvider: 'firebase_storage',
      mimeType: validation.normalizedMime,
      byteLength: params.file.size
    };
  } catch (err) {
    const classified = classifyFirebaseStorageError(err, params.transport.bucketName);

    // Fail closed on permission errors or when fallback is disabled. A missing/unenabled
    // Storage bucket surfaces as bucket-not-found, storage/unknown, or an upload timeout
    // depending on the SDK path, so any non-permission failure falls back to the
    // compressed inline copy instead of blocking the admin.
    if (
      classified.isPermissionError ||
      params.allowInlineFallbackWhenBucketMissing !== true ||
      !params.transport.compressForInlineFallback
    ) {
      const wrapped = new Error(classified.userMessageAr);
      (wrapped as any).storageCode = classified.code;
      (wrapped as any).retryable = classified.retryable;
      throw wrapped;
    }

    // Verified staff + verified missing Storage bucket (404): optimize cleanly for Firestore persistence
    const compressedDataUrl = await params.transport.compressForInlineFallback(
      params.file,
      validation.normalizedMime
    );
    params.onProgress?.({
      percent: 100,
      bytesTransferred: params.file.size,
      totalBytes: params.file.size
    });

    return {
      url: compressedDataUrl,
      storagePath: '',
      storageProvider: 'firestore_inline_fallback',
      mimeType: validation.normalizedMime,
      byteLength: compressedDataUrl.length,
      warningAr:
        `تعذر الرفع إلى التخزين السحابي، فتم ضغط الصورة وحفظها مباشرة في قاعدة بيانات المتجر. الصورة ستظهر للعملاء، وللرفع السحابي فعّلي Firebase Storage من وحدة تحكم Firebase.`
    };
  }
}

export async function compressImageToSafeDataUrlInBrowser(
  blob: Blob,
  preferredMime: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const MAX_INLINE_CHARS = 480_000;
        const dimensions = [1200, 900, 720, 540, 380];
        const outputMime = preferredMime === 'image/png' ? 'image/webp' : preferredMime;

        for (const maxDim of dimensions) {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
          canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('تعذر تهيئة أداة معالجة الصورة في المتصفح.');
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          for (const q of [0.88, 0.78, 0.66, 0.54]) {
            const dataUrl = canvas.toDataURL(outputMime, q);
            if (dataUrl.length <= MAX_INLINE_CHARS) {
              URL.revokeObjectURL(objectUrl);
              resolve(dataUrl);
              return;
            }
          }
        }

        URL.revokeObjectURL(objectUrl);
        reject(new Error('حجم الصورة كبير جداً بعد الضغط. يرجى اختيار صورة أصغر.'));
      } catch (e) {
        URL.revokeObjectURL(objectUrl);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('تعذر قراءة الصورة المختارة.'));
    };
    img.src = objectUrl;
  });
}
