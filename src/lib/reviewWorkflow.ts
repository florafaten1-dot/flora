import {
  Product,
  ProductReview,
  ReviewAuditLog
} from '../types';
import {
  REVIEW_MAX_COMMENT_LENGTH,
  REVIEW_MAX_IMAGES,
  computeApprovedProductReviewStats,
  extractStorageObjectPathFromUrl,
  isDuplicateReviewSubmission,
  sanitizePublicReviewImageUrls,
  sanitizeStagingReviewImageUrls,
  validateReviewImageFile
} from './reviewUtils';
import { sanitizeSlugId } from './urlSafety';

export interface ReviewBatchWriter {
  update: (path: string, data: Record<string, any>) => void;
  set: (path: string, data: Record<string, any>) => void;
  delete: (path: string) => void;
  commit: () => Promise<void>;
}

export interface ReviewWorkflowDeps {
  currentUser: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    getIdToken: () => Promise<string>;
  } | null;
  userProfileDisplayName?: string;
  isStaff: boolean;
  serverStaffVerified: boolean;
  products: Product[];
  reviews: ProductReview[];
  inFlightKeys: Set<string>;
  recentSubmissions: Map<string, number>;
  deleteFieldSentinel: () => any;
  fetchFn?: typeof fetch;
  blobToBase64?: (blob: Blob) => Promise<string>;
  base64ToBlob?: (b64: string, mime: string) => Blob;
  reencodeWithoutExif?: (
    blob: Blob,
    mime: 'image/jpeg' | 'image/png' | 'image/webp'
  ) => Promise<Blob>;
  validateImageFile?: typeof validateReviewImageFile;
  uploadStorageObject: (
    objectPath: string,
    blob: Blob,
    contentType: string
  ) => Promise<string>;
  deleteStorageObject: (objectPath: string) => Promise<void>;
  setReviewDoc: (reviewId: string, review: ProductReview) => Promise<void>;
  getReviewDoc: (reviewId: string) => Promise<ProductReview | null>;
  createBatch: () => ReviewBatchWriter;
  onReviewAdded?: (review: ProductReview) => void;
  onModerationCommitted?: (params: {
    nextReviews: ProductReview[];
    productId: string;
    stats: { averageRating: number; totalCount: number };
    auditLog: ReviewAuditLog;
  }) => void;
  createRandomToken?: () => string;
  nowIso?: () => string;
}

const defaultRandomToken = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;

export async function cleanupReviewStorageUrlsBestEffort(
  deps: Pick<ReviewWorkflowDeps, 'deleteStorageObject' | 'currentUser' | 'fetchFn'>,
  urls: Array<string | undefined>
): Promise<{ attempted: number; failedPaths: string[] }> {
  const paths = Array.from(
    new Set(urls.map((u) => extractStorageObjectPathFromUrl(u)).filter((p): p is string => Boolean(p)))
  );
  const failedPaths: string[] = [];

  await Promise.all(
    paths.map(async (objPath) => {
      try {
        await deps.deleteStorageObject(objPath);
      } catch (err: any) {
        failedPaths.push(objPath);
        console.warn(`Best-effort storage cleanup failed for ${objPath}:`, err?.code || err?.message);
      }
    })
  );

  // Optional server-side service-account fallback cleanup if client SDK could not remove files
  if (failedPaths.length > 0 && deps.currentUser && deps.fetchFn) {
    try {
      const idToken = await deps.currentUser.getIdToken();
      await deps.fetchFn('/api/reviews/delete-storage-objects', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ paths: failedPaths })
      });
    } catch {
      // Non-fatal: already logged
    }
  }

  return { attempted: paths.length, failedPaths };
}

export async function uploadReviewImagesWorkflow(
  deps: ReviewWorkflowDeps,
  productId: string,
  files: File[]
): Promise<string[]> {
  if (!deps.currentUser) {
    throw new Error('يرجى تسجيل الدخول أولاً قبل رفع صور التقييم.');
  }
  if (!Array.isArray(files) || files.length === 0) return [];
  if (files.length > REVIEW_MAX_IMAGES) {
    throw new Error(`يُسمح برفع ${REVIEW_MAX_IMAGES} صور كحد أقصى لكل تقييم.`);
  }

  const safeProdId = sanitizeSlugId(productId || 'product');
  if (!safeProdId) {
    throw new Error('معرّف المنتج غير صالح.');
  }

  const fetchImpl = deps.fetchFn || fetch;
  const validateFile = deps.validateImageFile || validateReviewImageFile;
  const tokenFactory = deps.createRandomToken || defaultRandomToken;
  const idToken = await deps.currentUser.getIdToken();
  const uploadedStagingUrls: string[] = [];

  try {
    for (const file of files) {
      const validation = await validateFile(file);
      if (!validation.valid || !validation.extension || !validation.normalizedMime) {
        throw new Error(validation.error || 'ملف الصورة غير صالح.');
      }

      if (!deps.blobToBase64 || !deps.reencodeWithoutExif) {
        throw new Error('أدوات معالجة الصور غير متوفرة في بيئة المتصفح.');
      }

      const rawBase64 = await deps.blobToBase64(file);
      const verifyRes = await fetchImpl('/api/reviews/verify-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          base64Data: rawBase64,
          mimeType: validation.normalizedMime
        })
      });
      const verifyPayload = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !verifyPayload?.success) {
        throw new Error(verifyPayload?.error || 'فشل التحقق الأمني من ملف الصورة على الخادم.');
      }

      const verifiedMime = (verifyPayload.detectedMime || validation.normalizedMime) as
        | 'image/jpeg'
        | 'image/png'
        | 'image/webp';
      const safeExt =
        verifiedMime === 'image/png' ? 'png' : verifiedMime === 'image/webp' ? 'webp' : 'jpg';

      const cleanBlob = await deps.reencodeWithoutExif(file, verifiedMime);
      const fileName = `${tokenFactory()}.${safeExt}`;
      const stagingPath = `reviewUploads/${deps.currentUser.uid}/${safeProdId}/${fileName}`;

      try {
        const downloadUrl = await deps.uploadStorageObject(stagingPath, cleanBlob, verifiedMime);
        uploadedStagingUrls.push(downloadUrl);
      } catch (storageErr: any) {
        if (storageErr?.code === 'storage/unauthorized') {
          throw new Error(
            'صلاحية رفع صور التقييمات في منطقة الفحص الخاصة (reviewUploads) بانتظار اعتماد تحديث storage.rules من الإدارة.'
          );
        }
        throw storageErr;
      }
    }

    return uploadedStagingUrls;
  } catch (uploadErr) {
    if (uploadedStagingUrls.length > 0) {
      await cleanupReviewStorageUrlsBestEffort(deps, uploadedStagingUrls);
    }
    throw uploadErr;
  }
}

export async function addProductReviewWorkflow(
  deps: ReviewWorkflowDeps,
  reviewData: {
    productId: string;
    rating: number;
    comment?: string;
    userName: string;
    files?: File[];
    clientSubmissionKey?: string;
  }
): Promise<ProductReview> {
  if (!deps.currentUser) {
    throw new Error('يرجى تسجيل الدخول بحسابك أولاً لإرسال تقييم موثوق.');
  }

  const targetProduct = deps.products.find((p) => p.id === reviewData.productId);
  if (!targetProduct) {
    throw new Error('المنتج المحدد غير موجود.');
  }

  const cleanRating = Math.round(Number(reviewData.rating));
  if (!Number.isInteger(cleanRating) || cleanRating < 1 || cleanRating > 5) {
    throw new Error('يرجى اختيار تقييم صحيح بين نجمة واحدة وخمس نجوم.');
  }

  const cleanComment = (reviewData.comment || '').trim().slice(0, REVIEW_MAX_COMMENT_LENGTH);
  const submissionKey =
    reviewData.clientSubmissionKey?.trim() ||
    `${deps.currentUser.uid}:${reviewData.productId}:${cleanRating}:${cleanComment}`;

  if (
    isDuplicateReviewSubmission({
      inFlightKeys: deps.inFlightKeys,
      recentSubmissionTimestamps: deps.recentSubmissions,
      submissionKey
    })
  ) {
    throw new Error('تم استلام هذا التقييم مسبقاً أو قيد الإرسال حالياً، يرجى الانتظار.');
  }

  deps.inFlightKeys.add(submissionKey);
  let stagingImages: string[] = [];
  let firestoreCommitted = false;

  try {
    if (Array.isArray(reviewData.files) && reviewData.files.length > 0) {
      const newlyUploaded = await uploadReviewImagesWorkflow(deps, reviewData.productId, reviewData.files);
      stagingImages = sanitizeStagingReviewImageUrls(newlyUploaded, deps.currentUser.uid);
    }

    const tokenFactory = deps.createRandomToken || defaultRandomToken;
    const nowIso = deps.nowIso ? deps.nowIso() : new Date().toISOString();
    const reviewId = `rev_${Date.now()}_${tokenFactory().slice(0, 8)}`;
    const safeDisplayName =
      reviewData.userName.trim().slice(0, 120) ||
      deps.userProfileDisplayName ||
      deps.currentUser.displayName ||
      'عميل فلورا فاتن';

    const newReview: ProductReview = {
      id: reviewId,
      productId: reviewData.productId,
      userId: deps.currentUser.uid,
      userName: safeDisplayName,
      rating: cleanRating,
      comment: cleanComment,
      images: [],
      ...(stagingImages.length > 0 ? { stagingImages } : {}),
      status: 'pending',
      verifiedPurchase: false,
      clientSubmissionKey: submissionKey,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await deps.setReviewDoc(reviewId, newReview);
    firestoreCommitted = true;

    deps.recentSubmissions.set(submissionKey, Date.now());
    deps.onReviewAdded?.(newReview);
    return newReview;
  } catch (error) {
    if (!firestoreCommitted && stagingImages.length > 0) {
      await cleanupReviewStorageUrlsBestEffort(deps, stagingImages);
    }
    throw error;
  } finally {
    deps.inFlightKeys.delete(submissionKey);
  }
}

export async function moderateProductReviewWorkflow(
  deps: ReviewWorkflowDeps,
  reviewId: string,
  status: 'approved' | 'rejected',
  moderationNote?: string
): Promise<ReviewAuditLog> {
  if (!deps.isStaff || !deps.serverStaffVerified || !deps.currentUser) {
    throw new Error('غير مصرح لك بإدارة تقييمات العملاء أو لم يكتمل التحقق الخادمي لصلاحيات الإدارة.');
  }

  let targetReview = deps.reviews.find((r) => r.id === reviewId) || null;
  if (!targetReview) {
    targetReview = await deps.getReviewDoc(reviewId);
  }
  if (!targetReview) {
    throw new Error('التقييم غير موجود.');
  }

  const fetchImpl = deps.fetchFn || fetch;
  const tokenFactory = deps.createRandomToken || defaultRandomToken;
  const nowIso = deps.nowIso ? deps.nowIso() : new Date().toISOString();
  const moderatorName =
    deps.userProfileDisplayName || deps.currentUser.displayName || deps.currentUser.email || 'إدارة فلورا فاتن';
  const cleanNote = moderationNote?.trim().slice(0, 500);
  const idToken = await deps.currentUser.getIdToken();

  const promotedUrls: string[] = [];
  let batchCommitted = false;

  try {
    let nextPublicImages = sanitizePublicReviewImageUrls(targetReview.images);
    let nextStagingImages = sanitizeStagingReviewImageUrls(
      targetReview.stagingImages,
      targetReview.userId
    );
    let verifiedPurchase = false;
    let verifiedOrderId: string | undefined = undefined;
    let backfillOrderProductIds: string[] | null = null;
    const pathsToCleanupAfterCommit: string[] = [];

    if (status === 'approved') {
      const purchaseRes = await fetchImpl('/api/reviews/verify-purchase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          reviewerUid: targetReview.userId,
          productId: targetReview.productId
        })
      });
      const purchasePayload = await purchaseRes.json().catch(() => ({}));
      if (!purchaseRes.ok || !purchasePayload?.success) {
        throw new Error(purchasePayload?.error || 'تعذر التحقق من سجل الشراء الموثّق على الخادم.');
      }
      verifiedPurchase = Boolean(purchasePayload.verified);
      verifiedOrderId =
        verifiedPurchase && typeof purchasePayload.verifiedOrderId === 'string' && purchasePayload.verifiedOrderId
          ? purchasePayload.verifiedOrderId
          : undefined;
      if (
        verifiedPurchase &&
        verifiedOrderId &&
        purchasePayload.missingItemProductIds === true &&
        Array.isArray(purchasePayload.computedItemProductIds)
      ) {
        backfillOrderProductIds = purchasePayload.computedItemProductIds;
      }

      if (nextStagingImages.length > 0) {
        const safeProdId = sanitizeSlugId(targetReview.productId || 'product');

        for (let idx = 0; idx < nextStagingImages.length; idx++) {
          const stagingUrl = nextStagingImages[idx];
          const inspectRes = await fetchImpl('/api/reviews/verify-staging-image', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({
              stagingUrl,
              expectedAuthorUid: targetReview.userId
            })
          });
          const inspectPayload = await inspectRes.json().catch(() => ({}));
          if (!inspectRes.ok || !inspectPayload?.success || !inspectPayload?.verifiedBase64) {
            throw new Error(inspectPayload?.error || 'فشل الفحص الأمني لصورة التقييم قبل النشر.');
          }

          const detectedMime = (inspectPayload.detectedMime || 'image/jpeg') as
            | 'image/jpeg'
            | 'image/png'
            | 'image/webp';
          const ext =
            detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';

          let cleanBlob: Blob;
          let cleanBase64ForPromote: string = inspectPayload.verifiedBase64;
          if (deps.base64ToBlob && deps.reencodeWithoutExif && deps.blobToBase64) {
            const decodedBlob = deps.base64ToBlob(inspectPayload.verifiedBase64, detectedMime);
            cleanBlob = await deps.reencodeWithoutExif(decodedBlob, detectedMime);
            cleanBase64ForPromote = await deps.blobToBase64(cleanBlob);
          } else if (deps.base64ToBlob) {
            cleanBlob = deps.base64ToBlob(inspectPayload.verifiedBase64, detectedMime);
          } else {
            throw new Error('أدوات تحويل الصور غير متوفرة.');
          }

          const publicPath = `publicReviews/${safeProdId}/${tokenFactory()}_${idx}.${ext}`;
          let promotedViaServer = false;

          try {
            const promoteRes = await fetchImpl('/api/reviews/promote-image', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`
              },
              body: JSON.stringify({
                publicPath,
                base64Data: cleanBase64ForPromote,
                mimeType: detectedMime
              })
            });
            if (promoteRes.ok) {
              const promoteJson = await promoteRes.json().catch(() => ({}));
              if (promoteJson?.success && typeof promoteJson?.publicUrl === 'string') {
                promotedUrls.push(promoteJson.publicUrl);
                pathsToCleanupAfterCommit.push(stagingUrl);
                promotedViaServer = true;
              }
            } else if (promoteRes.status !== 501) {
              const promoteErr = await promoteRes.json().catch(() => ({}));
              throw new Error(promoteErr?.error || 'تعذر نشر صورة التقييم عبر الخادم.');
            }
          } catch (serverErr: any) {
            if (serverErr?.message && !serverErr.message.includes('Failed to fetch')) {
              throw serverErr;
            }
          }

          if (!promotedViaServer) {
            try {
              const pubUrl = await deps.uploadStorageObject(publicPath, cleanBlob, detectedMime);
              promotedUrls.push(pubUrl);
              pathsToCleanupAfterCommit.push(stagingUrl);
            } catch (storageErr: any) {
              if (storageErr?.code === 'storage/unauthorized') {
                throw new Error(
                  'تعذر نشر صورة التقييم إلى المسار العام (publicReviews) في Firebase Storage. يرجى التأكد من تحديث قواعد Storage أو اعتماد التقييم بحساب المالك الرئيسي.'
                );
              }
              throw storageErr;
            }
          }
        }

        nextPublicImages = sanitizePublicReviewImageUrls([...nextPublicImages, ...promotedUrls]);
        nextStagingImages = [];
      }
    } else {
      pathsToCleanupAfterCommit.push(...nextStagingImages, ...nextPublicImages);
      nextPublicImages = [];
      nextStagingImages = [];
    }

    const logId = `revlog_${Date.now()}_${tokenFactory().slice(0, 8)}`;
    const localUpdates: Partial<ProductReview> = {
      status,
      images: nextPublicImages,
      stagingImages: nextStagingImages,
      verifiedPurchase,
      ...(verifiedOrderId ? { verifiedOrderId } : {}),
      lastAuditLogId: logId,
      moderatedBy: deps.currentUser.uid,
      moderatedByName: moderatorName,
      moderatedAt: nowIso,
      updatedAt: nowIso,
      ...(cleanNote ? { moderationNote: cleanNote } : {})
    };

    const mergeReview = (r: ProductReview) => {
      const merged = { ...r, ...localUpdates };
      if (!verifiedOrderId) {
        delete merged.verifiedOrderId;
      }
      return merged;
    };

    const hasExistingInState = deps.reviews.some((r) => r.id === reviewId);
    const nextReviewsList = hasExistingInState
      ? deps.reviews.map((r) => (r.id === reviewId ? mergeReview(r) : r))
      : [mergeReview(targetReview), ...deps.reviews];

    const stats = computeApprovedProductReviewStats(nextReviewsList, targetReview.productId);
    const prod = deps.products.find((p) => p.id === targetReview.productId);
    const fullLog: ReviewAuditLog = {
      id: logId,
      reviewId,
      productId: targetReview.productId,
      ...(prod?.name ? { productName: prod.name } : {}),
      action: status,
      reviewRating: targetReview.rating,
      reviewerName: targetReview.userName,
      ...(cleanNote ? { reason: cleanNote } : {}),
      moderatorUid: deps.currentUser.uid,
      moderatorName,
      createdAt: nowIso
    };

    const firestoreUpdates: Record<string, any> = {
      status,
      images: nextPublicImages,
      stagingImages: nextStagingImages,
      verifiedPurchase,
      verifiedOrderId: verifiedOrderId ? verifiedOrderId : deps.deleteFieldSentinel(),
      lastAuditLogId: logId,
      moderatedBy: deps.currentUser.uid,
      moderatedByName: moderatorName,
      moderatedAt: nowIso,
      updatedAt: nowIso,
      ...(cleanNote ? { moderationNote: cleanNote } : {})
    };

    const batch = deps.createBatch();
    batch.update(`reviews/${reviewId}`, firestoreUpdates);
    batch.update(`products/${targetReview.productId}`, {
      rating: stats.averageRating,
      reviewsCount: stats.totalCount,
      updatedAt: nowIso
    });
    if (verifiedOrderId && backfillOrderProductIds) {
      batch.update(`orders/${verifiedOrderId}`, {
        itemProductIds: backfillOrderProductIds,
        updatedAt: nowIso
      });
    }
    batch.set(`reviewAuditLogs/${logId}`, fullLog);
    await batch.commit();
    batchCommitted = true;

    if (pathsToCleanupAfterCommit.length > 0) {
      void cleanupReviewStorageUrlsBestEffort(deps, pathsToCleanupAfterCommit);
    }

    deps.onModerationCommitted?.({
      nextReviews: nextReviewsList,
      productId: targetReview.productId,
      stats: { averageRating: stats.averageRating, totalCount: stats.totalCount },
      auditLog: fullLog
    });

    return fullLog;
  } catch (error) {
    if (!batchCommitted && promotedUrls.length > 0) {
      await cleanupReviewStorageUrlsBestEffort(deps, promotedUrls);
    }
    throw error;
  }
}

export async function deleteProductReviewWorkflow(
  deps: ReviewWorkflowDeps,
  reviewId: string,
  reason?: string
): Promise<ReviewAuditLog> {
  if (!deps.isStaff || !deps.serverStaffVerified || !deps.currentUser) {
    throw new Error('غير مصرح لك بحذف تقييمات العملاء أو لم يكتمل التحقق الخادمي لصلاحيات الإدارة.');
  }

  let targetReview = deps.reviews.find((r) => r.id === reviewId) || null;
  if (!targetReview) {
    targetReview = await deps.getReviewDoc(reviewId);
  }
  if (!targetReview) {
    throw new Error('التقييم غير موجود.');
  }

  const nowIso = deps.nowIso ? deps.nowIso() : new Date().toISOString();
  const nextReviewsList = deps.reviews.filter((r) => r.id !== reviewId);
  const stats = computeApprovedProductReviewStats(nextReviewsList, targetReview.productId);
  const prod = deps.products.find((p) => p.id === targetReview.productId);
  const moderatorName =
    deps.userProfileDisplayName || deps.currentUser.displayName || deps.currentUser.email || 'إدارة فلورا فاتن';
  // Deterministic log ID bound to reviewId so Firestore Rules can enforce atomic audit log presence on delete
  const logId = `revdel_${reviewId}`;
  const cleanReason = reason?.trim().slice(0, 500) || 'حذف تقييم مخالف بواسطة الإدارة';

  const fullLog: ReviewAuditLog = {
    id: logId,
    reviewId,
    productId: targetReview.productId,
    ...(prod?.name ? { productName: prod.name } : {}),
    action: 'deleted',
    reviewRating: targetReview.rating,
    reviewerName: targetReview.userName,
    reason: cleanReason,
    moderatorUid: deps.currentUser.uid,
    moderatorName,
    createdAt: nowIso
  };

  const batch = deps.createBatch();
  batch.delete(`reviews/${reviewId}`);
  batch.update(`products/${targetReview.productId}`, {
    rating: stats.averageRating,
    reviewsCount: stats.totalCount,
    updatedAt: nowIso
  });
  batch.set(`reviewAuditLogs/${logId}`, fullLog);
  await batch.commit();

  void cleanupReviewStorageUrlsBestEffort(deps, [
    ...(targetReview.stagingImages || []),
    ...(targetReview.images || [])
  ]);

  deps.onModerationCommitted?.({
    nextReviews: nextReviewsList,
    productId: targetReview.productId,
    stats: { averageRating: stats.averageRating, totalCount: stats.totalCount },
    auditLog: fullLog
  });

  return fullLog;
}
