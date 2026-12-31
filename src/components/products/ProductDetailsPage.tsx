import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Heart,
  ShoppingBag,
  Zap,
  Star,
  Sparkles,
  Gift,
  Check,
  Plus,
  Minus,
  Truck,
  ShieldCheck,
  MessageSquare,
  Send,
  User as UserIcon,
  Clock,
  CheckCircle2,
  AlertCircle,
  Share2,
  QrCode,
  MessageCircle,
  Upload,
  Trash2,
  Image as ImageIcon,
  ArrowUpDown,
  Lock,
  ChevronRight,
  ChevronLeft,
  ZoomIn,
  Scale,
  Home
} from 'lucide-react';
import { Product, ProductSize, ProductAddon, ProductColor } from '../../types';
import { useStore } from '../../context/StoreContext';
import {
  buildShareMessage,
  getPermanentProductUrl,
  resolveCurrentProductPrice
} from '../../lib/shareLinks';
import { resolveProductDiscount, resolveSizeOptionDiscount, roundCurrency } from '../../lib/discountUtils';
import {
  computeApprovedProductReviewStats,
  getRatingDescriptionAr,
  REVIEW_MAX_IMAGES,
  ReviewSortMode,
  sortProductReviews,
  validateReviewImageFile
} from '../../lib/reviewUtils';
import { ShareItemModal, ShareItemTarget } from '../common/ShareItemModal';
import { ReviewImageLightbox } from './ReviewImageLightbox';
import { ProductCard } from './ProductCard';

interface ProductDetailsPageProps {
  product: Product;
  previousTabLabel?: string;
  onBack: () => void;
  onNavigateHome?: () => void;
  onNavigateCategory?: (categorySlug: string) => void;
  onOpenProduct: (product: Product) => void;
  onOpenCart: () => void;
  onBuyNow: () => void;
}

interface ReviewPhotoPreview {
  file: File;
  previewUrl: string;
}

export const ProductDetailsPage: React.FC<ProductDetailsPageProps> = ({
  product,
  previousTabLabel,
  onBack,
  onNavigateHome,
  onNavigateCategory,
  onOpenProduct,
  onOpenCart,
  onBuyNow
}) => {
  const {
    visibleProducts,
    reviews,
    addToCart,
    isInWishlist,
    toggleWishlist,
    isInCompare,
    addToCompare,
    removeFromCompare,
    getProductReviews,
    addProductReview,
    verifyMyProductPurchase,
    loginWithGoogle,
    currentUser,
    userProfile,
    settings,
    language
  } = useStore();

  const isEn = language === 'en';

  // Always track live updated product from Firestore store context
  const liveProduct =
    visibleProducts.find((p) => p.id === product.id) ||
    (product.isActive !== false ? product : null);
  const liveProductId = liveProduct?.id || '';

  const productReviews = React.useMemo(
    () => (liveProductId ? getProductReviews(liveProductId) : []),
    [liveProductId, getProductReviews, reviews]
  );

  const reviewSectionRef = useRef<HTMLElement | null>(null);
  const reviewFormRef = useRef<HTMLFormElement | null>(null);
  const reviewFileInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef<boolean>(false);

  // Gallery images
  const galleryImages = React.useMemo(() => {
    if (!liveProduct) return [];
    return Array.from(new Set([liveProduct.image, ...(liveProduct.images || [])])).filter(Boolean);
  }, [liveProduct]);

  const [selectedImageIndex, setSelectedImageIndex] = useState<number>(0);

  // Active colors
  const activeColors = React.useMemo(
    () => (liveProduct?.colors || []).filter((c) => c.isActive !== false),
    [liveProduct?.colors]
  );

  const [selectedColor, setSelectedColor] = useState<ProductColor | undefined>(() => {
    const firstAvailable = activeColors.find((c) => c.stock > 0);
    return firstAvailable || activeColors[0];
  });
  const [selectedSize, setSelectedSize] = useState<ProductSize | undefined>(
    liveProduct?.sizes && liveProduct.sizes.length > 0 ? liveProduct.sizes[0] : undefined
  );
  const [selectedAddons, setSelectedAddons] = useState<ProductAddon[]>([]);
  const [quantity, setQuantity] = useState<number>(1);
  const [giftCardMessage, setGiftCardMessage] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [addedSuccess, setAddedSuccess] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareItemTarget | null>(null);
  const [productLightboxIndex, setProductLightboxIndex] = useState<number | null>(null);

  // Synchronize live color, size, and addon options whenever liveProduct updates
  const resolvedSelectedColor = React.useMemo(() => {
    if (!selectedColor) return undefined;
    return activeColors.find((c) => c.id === selectedColor.id) || selectedColor;
  }, [activeColors, selectedColor]);

  const liveSizes = liveProduct?.sizes || [];
  const resolvedSelectedSize = React.useMemo(() => {
    if (liveSizes.length === 0) return undefined;
    return (selectedSize && liveSizes.find((s) => s.id === selectedSize.id)) || liveSizes[0];
  }, [liveSizes, selectedSize]);

  const liveAddons = liveProduct?.addons || [];
  const resolvedSelectedAddons = React.useMemo(
    () =>
      selectedAddons
        .map((a) => liveAddons.find((la) => la.id === a.id))
        .filter((item): item is ProductAddon => Boolean(item)),
    [selectedAddons, liveAddons]
  );

  const availableStock = resolvedSelectedColor
    ? Math.max(0, Number(resolvedSelectedColor.stock || 0))
    : activeColors.length > 0
    ? 0
    : Math.max(0, Number(liveProduct?.stock || 0));

  // Review Form & List State
  const [ratingInput, setRatingInput] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [userNameInput, setUserNameInput] = useState<string>('');
  const [commentInput, setCommentInput] = useState<string>('');
  const [selectedReviewFiles, setSelectedReviewFiles] = useState<File[]>([]);
  const [reviewPreviews, setReviewPreviews] = useState<ReviewPhotoPreview[]>([]);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState<boolean>(false);
  const [reviewSubmitSuccess, setReviewSubmitSuccess] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [hasCompletedPurchaseForProduct, setHasCompletedPurchaseForProduct] = useState<boolean>(false);
  const [selectedRatingFilter, setSelectedRatingFilter] = useState<number | 'all'>('all');
  const [reviewSortBy, setReviewSortBy] = useState<ReviewSortMode>('newest');
  const [reviewLightboxState, setReviewLightboxState] = useState<{
    images: string[];
    index: number;
    reviewerName?: string;
  } | null>(null);
  const [stockAlertEmail, setStockAlertEmail] = useState<string>(() => currentUser?.email || '');
  const [stockAlertLoading, setStockAlertLoading] = useState(false);
  const [stockAlertSuccess, setStockAlertSuccess] = useState<string | null>(null);
  const [stockAlertError, setStockAlertError] = useState<string | null>(null);

  const reviewPreviewsRef = useRef<ReviewPhotoPreview[]>([]);
  reviewPreviewsRef.current = reviewPreviews;

  useEffect(() => {
    return () => {
      reviewPreviewsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  // Reset state whenever navigating to a different product page
  useEffect(() => {
    if (!liveProduct) return;
    setSelectedImageIndex(0);
    const nextColors = (liveProduct.colors || []).filter((c) => c.isActive !== false);
    const firstAvailColor = nextColors.find((c) => c.stock > 0) || nextColors[0];
    setSelectedColor(firstAvailColor);
    setSelectedSize(liveProduct.sizes && liveProduct.sizes.length > 0 ? liveProduct.sizes[0] : undefined);
    setSelectedAddons([]);
    setQuantity(1);
    setAddedSuccess(false);
    setActionError(null);
    setShareTarget(null);
    setProductLightboxIndex(null);
    setGiftCardMessage('');
    setRecipientName('');
    setReviewError(null);
    setReviewSubmitSuccess(false);
    setSelectedRatingFilter('all');
    setReviewSortBy('newest');
    setReviewLightboxState(null);
    setReviewPreviews((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setSelectedReviewFiles([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [liveProductId]);

  // Clamp quantity to available stock
  useEffect(() => {
    if (availableStock > 0 && quantity > availableStock) {
      setQuantity(availableStock);
    }
  }, [availableStock, quantity]);

  // Pre-fill authenticated reviewer name
  useEffect(() => {
    if (userProfile?.displayName) {
      setUserNameInput(userProfile.displayName);
    } else if (currentUser?.displayName) {
      setUserNameInput(currentUser.displayName);
    }
  }, [userProfile, currentUser]);

  // Check verified purchase eligibility on page mount for signed-in customer
  useEffect(() => {
    let cancelled = false;
    if (!currentUser || !liveProductId) {
      setHasCompletedPurchaseForProduct(false);
      return;
    }
    void verifyMyProductPurchase(liveProductId)
      .then((res) => {
        if (!cancelled) {
          setHasCompletedPurchaseForProduct(Boolean(res?.verified));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasCompletedPurchaseForProduct(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser, liveProductId, verifyMyProductPurchase]);

  // Related / Similar products (same category first, then complementary / active items)
  const relatedProducts = React.useMemo(() => {
    if (!liveProduct) return [];
    const sameCategory = visibleProducts.filter(
      (p) => p.id !== liveProduct.id && p.stock > 0 && p.category === liveProduct.category
    );
    const complementary = visibleProducts.filter(
      (p) =>
        p.id !== liveProduct.id &&
        p.stock > 0 &&
        p.category !== liveProduct.category &&
        (p.featured ||
          p.isBestSeller ||
          p.category === 'chocolates-treats' ||
          p.category === 'balloons-party' ||
          p.category === 'occasions-gifts')
    );
    const fallbackOthers = visibleProducts.filter(
      (p) =>
        p.id !== liveProduct.id &&
        p.stock > 0 &&
        !sameCategory.some((sc) => sc.id === p.id) &&
        !complementary.some((cp) => cp.id === p.id)
    );
    return [...sameCategory, ...complementary, ...fallbackOthers].slice(0, 4);
  }, [visibleProducts, liveProduct]);

  // Filtered & sorted public approved reviews
  const displayedReviews = React.useMemo(() => {
    const filtered =
      selectedRatingFilter === 'all'
        ? productReviews
        : productReviews.filter((r) => r.rating === selectedRatingFilter);
    return sortProductReviews(filtered, reviewSortBy);
  }, [productReviews, selectedRatingFilter, reviewSortBy]);

  // Authenticated customer's own pending/rejected submissions
  const myPrivateReviews = React.useMemo(() => {
    if (!currentUser || !liveProductId) return [];
    return reviews.filter(
      (r) =>
        r.productId === liveProductId &&
        r.userId === currentUser.uid &&
        r.status !== 'approved'
    );
  }, [reviews, currentUser, liveProductId]);

  if (!liveProduct) return null;

  const displayName = isEn && liveProduct.nameEn ? liveProduct.nameEn : liveProduct.name;
  const displayDesc = isEn && liveProduct.descriptionEn ? liveProduct.descriptionEn : liveProduct.description;
  const displayCategoryName = isEn && liveProduct.categoryNameEn
    ? liveProduct.categoryNameEn
    : (liveProduct.categoryName || liveProduct.category);
  const currencyLabel = isEn ? 'SAR' : 'ر.س';
  const activeImage = galleryImages[selectedImageIndex] || galleryImages[0] || '';

  const { currentPrice: liveSharePrice } = resolveCurrentProductPrice(liveProduct);
  const permanentProductUrl = getPermanentProductUrl(liveProduct.id, settings.publicSiteUrl, undefined, language);
  const productSharePayload = buildShareMessage({
    type: 'product',
    name: displayName,
    shortDescription: displayDesc || '',
    currentPrice: liveSharePrice,
    url: permanentProductUrl,
    language
  });

  // Authoritative live discount & pricing breakdown (including selected size's before/after discount price)
  const resolvedDiscount = resolveProductDiscount(liveProduct);
  const sizeDiscountPricing = resolveSizeOptionDiscount(
    resolvedDiscount.currentPrice,
    resolvedDiscount.originalPrice,
    resolvedSelectedSize
  );
  const basePrice = sizeDiscountPricing.currentPrice;
  const addonsTotal = resolvedSelectedAddons.reduce((sum, item) => sum + item.price, 0);
  const unitPrice = roundCurrency(basePrice + addonsTotal);
  const totalPrice = roundCurrency(unitPrice * quantity);

  const inWishlist = isInWishlist(liveProduct.id);
  const inCompare = isInCompare(liveProduct.id);

  // Review stats (strictly approved real ratings)
  const reviewStats = computeApprovedProductReviewStats(reviews, liveProduct.id);
  const totalReviewsCount =
    reviewStats.totalCount > 0 ? reviewStats.totalCount : liveProduct.reviewsCount || 0;
  const avgRatingNumber =
    reviewStats.totalCount > 0
      ? reviewStats.averageRating
      : totalReviewsCount > 0
      ? Number(liveProduct.rating || 0)
      : 0;
  const ratingCounts = reviewStats.distribution;

  const activeStarCount = hoverRating > 0 ? hoverRating : ratingInput;
  const ratingLabelEn: Record<number, string> = {
    1: 'Very Poor',
    2: 'Poor',
    3: 'Average',
    4: 'Excellent',
    5: 'Wonderful'
  };
  const activeRatingLabel = isEn
    ? `${'⭐'.repeat(activeStarCount)} ${ratingLabelEn[activeStarCount] || ''}`
    : `${'⭐'.repeat(activeStarCount)} ${getRatingDescriptionAr(activeStarCount)}`;

  const handleToggleAddon = (addon: ProductAddon) => {
    setSelectedAddons((prev) =>
      prev.some((a) => a.id === addon.id) ? prev.filter((a) => a.id !== addon.id) : [...prev, addon]
    );
  };

  const validateAndBuildCartPayload = () => {
    if (liveProduct.isActive === false) {
      setActionError(isEn ? 'This product is currently unavailable.' : 'عذراً، هذا المنتج غير متاح حالياً.');
      return null;
    }
    if (activeColors.length > 0 && !resolvedSelectedColor) {
      setActionError(isEn ? 'Please select an available color first.' : 'يرجى اختيار لون متوفر للمتابعة.');
      return null;
    }
    if (availableStock <= 0) {
      setActionError(isEn ? 'This product is currently out of stock.' : 'عذراً، نفدت الكمية المتاحة حالياً.');
      return null;
    }
    const safeQty = Math.max(1, Math.min(quantity, availableStock));
    const fullCardText = giftCardMessage.trim()
      ? `${recipientName ? `${isEn ? 'To' : 'إلى'}: ${recipientName}\n` : ''}${giftCardMessage}`
      : undefined;
    return { safeQty, fullCardText };
  };

  const handleAddToCart = () => {
    setActionError(null);
    const valid = validateAndBuildCartPayload();
    if (!valid) return;

    addToCart(
      liveProduct,
      valid.safeQty,
      resolvedSelectedSize,
      resolvedSelectedAddons,
      valid.fullCardText,
      resolvedSelectedColor
    );
    setAddedSuccess(true);
    setTimeout(() => {
      setAddedSuccess(false);
    }, 3000);
  };

  const handleBuyNowClick = () => {
    setActionError(null);
    const valid = validateAndBuildCartPayload();
    if (!valid) return;

    addToCart(
      liveProduct,
      valid.safeQty,
      resolvedSelectedSize,
      resolvedSelectedAddons,
      valid.fullCardText,
      resolvedSelectedColor
    );
    onBuyNow();
  };

  const handleOpenShareModal = () => {
    setShareTarget({
      type: 'product',
      id: liveProduct.id,
      name: displayName,
      description: displayDesc,
      currentPrice: liveSharePrice,
      imageUrl: liveProduct.image
    });
  };

  const handleScrollToReviews = (focusForm = false) => {
    const target = focusForm ? reviewFormRef.current || reviewSectionRef.current : reviewSectionRef.current;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePrevImage = () => {
    if (galleryImages.length <= 1) return;
    setSelectedImageIndex((prev) => (prev - 1 + galleryImages.length) % galleryImages.length);
  };

  const handleNextImage = () => {
    if (galleryImages.length <= 1) return;
    setSelectedImageIndex((prev) => (prev + 1) % galleryImages.length);
  };

  const handleReviewFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setReviewError(null);
    const inputFiles = Array.from(e.target.files || []);
    if (e.target) {
      e.target.value = '';
    }
    if (inputFiles.length === 0) return;

    const remainingSlots = REVIEW_MAX_IMAGES - selectedReviewFiles.length;
    if (remainingSlots <= 0) {
      setReviewError(
        isEn
          ? `You can attach up to ${REVIEW_MAX_IMAGES} photos per review.`
          : `يمكنك إرفاق ${REVIEW_MAX_IMAGES} صور كحد أقصى في التقييم الواحد.`
      );
      return;
    }

    const candidates = inputFiles.slice(0, remainingSlots);
    const validFiles: File[] = [];
    const newPreviews: ReviewPhotoPreview[] = [];

    for (const file of candidates) {
      const check = await validateReviewImageFile(file);
      if (!check.valid) {
        setReviewError(check.error || (isEn ? 'Invalid image file.' : 'ملف الصورة غير صالح.'));
        continue;
      }
      validFiles.push(file);
      newPreviews.push({
        file,
        previewUrl: URL.createObjectURL(file)
      });
    }

    if (inputFiles.length > remainingSlots) {
      setReviewError(
        isEn
          ? `Selected first ${remainingSlots} images only; maximum is ${REVIEW_MAX_IMAGES}.`
          : `تم اختيار أول ${remainingSlots} صور فقط؛ الحد الأقصى هو ${REVIEW_MAX_IMAGES} صور للتقييم.`
      );
    }

    if (validFiles.length > 0) {
      setSelectedReviewFiles((prev) => [...prev, ...validFiles]);
      setReviewPreviews((prev) => [...prev, ...newPreviews]);
    }
  };

  const handleRemoveReviewPhoto = (indexToRemove: number) => {
    setReviewPreviews((prev) => {
      const target = prev[indexToRemove];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, idx) => idx !== indexToRemove);
    });
    setSelectedReviewFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleInlineGoogleLogin = async () => {
    setReviewError(null);
    try {
      setIsGoogleSigningIn(true);
      await loginWithGoogle();
    } catch (err: any) {
      setReviewError(err?.message || (isEn ? 'Google sign-in failed.' : 'تعذر تسجيل الدخول عبر Google حالياً.'));
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmittingReview) return;
    setReviewError(null);
    setReviewSubmitSuccess(false);

    if (!currentUser) {
      setReviewError(
        isEn
          ? 'Please sign in with Google first to submit your review securely.'
          : 'يرجى تسجيل الدخول بحساب Google أولاً لإرسال التقييم وحفظ صورك بأمان.'
      );
      return;
    }

    const cleanName = userNameInput.trim();
    if (!cleanName || cleanName.length < 2) {
      setReviewError(
        isEn
          ? 'Please enter your name (at least 2 characters).'
          : 'يرجى كتابة اسمك الكريم (حرفان على الأقل) لإتمام التقييم.'
      );
      return;
    }

    const cleanComment = commentInput.trim();
    const submissionKey = `${liveProduct.id}:${currentUser.uid}:${ratingInput}:${cleanComment.slice(0, 32)}:${selectedReviewFiles.map((f) => f.name).join(',')}`;

    try {
      submitLockRef.current = true;
      setIsSubmittingReview(true);

      await addProductReview({
        productId: liveProduct.id,
        rating: ratingInput,
        comment: cleanComment,
        userName: cleanName,
        files: selectedReviewFiles,
        clientSubmissionKey: submissionKey
      });

      setCommentInput('');
      setReviewPreviews((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });
      setSelectedReviewFiles([]);
      setReviewSubmitSuccess(true);
      setTimeout(() => {
        setReviewSubmitSuccess(false);
      }, 7000);
    } catch (err: any) {
      console.error('Error submitting review:', err);
      const code = String(err?.code || '');
      if (code.includes('permission-denied') || code.includes('unauthorized')) {
        setReviewError(
          isEn
            ? 'Firebase security permissions are not enabled for submitting reviews yet.'
            : 'صلاحيات قواعد الأمان في Firebase لم تُفعّل بعد لحفظ التقييمات الجديدة أو الصور، يرجى المحاولة لاحقاً.'
        );
      } else {
        setReviewError(
          err?.message || (isEn ? 'Could not submit review right now.' : 'تعذر إرسال التقييم حالياً، يرجى المحاولة مرة أخرى.')
        );
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmittingReview(false);
    }
  };

  const BackIcon = isEn ? ArrowLeft : ArrowRight;
  const BreadcrumbChevron = isEn ? ChevronRight : ChevronLeft;

  return (
    <div
      data-testid="product-details-page"
      className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 lg:pb-14 animate-fadeIn overflow-x-hidden"
    >
      {/* Top Navigation Bar: Back Button, Breadcrumb, Share */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F8DDE6]/80">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-wrap">
          <button
            type="button"
            data-testid="product-back-button"
            onClick={onBack}
            className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#FFF9FA] hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer shadow-2xs shrink-0"
          >
            <BackIcon className="w-4 h-4 shrink-0" />
            <span>
              {previousTabLabel || (isEn ? 'Back to Store' : 'الرجوع للمتجر')}
            </span>
          </button>

          {/* Breadcrumb */}
          <nav
            aria-label={isEn ? 'Breadcrumb' : 'مسار التصفح'}
            className="hidden sm:flex items-center gap-1.5 text-xs text-[#5D2B3D]/70 min-w-0"
          >
            <button
              type="button"
              onClick={onNavigateHome || onBack}
              className="hover:text-[#AD647D] transition flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{isEn ? 'Home' : 'الرئيسية'}</span>
            </button>
            <BreadcrumbChevron className="w-3.5 h-3.5 opacity-50 shrink-0" />
            {liveProduct.category && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateCategory?.(liveProduct.category)}
                  className="hover:text-[#AD647D] transition cursor-pointer shrink-0 font-semibold text-[#C9A46A]"
                >
                  {displayCategoryName}
                </button>
                <BreadcrumbChevron className="w-3.5 h-3.5 opacity-50 shrink-0" />
              </>
            )}
            <span className="font-bold text-[#2D141E] truncate max-w-[240px]">
              {displayName}
            </span>
          </nav>
        </div>

        {/* Share & WhatsApp Strip */}
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={productSharePayload.whatsAppHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 transition"
            title={isEn ? 'Share via WhatsApp' : 'مشاركة عبر الواتساب'}
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden xs:inline">{isEn ? 'WhatsApp' : 'واتساب'}</span>
          </a>

          <button
            type="button"
            onClick={handleOpenShareModal}
            className="min-h-[40px] px-3 py-1.5 rounded-full bg-[#FFF0F4] text-[#AD647D] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            title={isEn ? 'Share product link or QR code' : 'مشاركة الرابط أو عرض رمز QR'}
          >
            <Share2 className="w-3.5 h-3.5" />
            <QrCode className="w-3.5 h-3.5 text-[#C9A46A]" />
            <span>{isEn ? 'Share' : 'مشاركة'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Section: Mobile Single Column -> Desktop Sticky Gallery + Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 mt-5 sm:mt-7 items-start">
        
        {/* COLUMN 1: Media Gallery */}
        <div className="lg:col-span-6 lg:sticky lg:top-24 min-w-0 space-y-3.5">
          <div className="relative aspect-[4/5] sm:aspect-square rounded-3xl overflow-hidden border border-[#F8DDE6] bg-[#FFF9FA] shadow-sm group">
            {activeImage ? (
              <img
                src={activeImage}
                alt={displayName}
                onClick={() => setProductLightboxIndex(selectedImageIndex)}
                className="w-full h-full object-cover cursor-zoom-in transition-transform duration-500 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#FFF5F8] via-[#FDF0F4] to-[#FCE6EE] select-none">
                <div className="w-16 h-16 rounded-2xl bg-white/90 shadow-xs flex items-center justify-center mb-3 text-[#C9A46A] border border-pink-100">
                  <Sparkles className="w-8 h-8" />
                </div>
                <span className="font-extrabold text-[#4A2030] text-sm mb-1">{displayName}</span>
                <span className="text-xs text-[#AD647D] bg-white/80 px-3 py-1 rounded-full border border-pink-100 font-medium">
                  {isEn ? 'Image coming soon' : 'بانتظار إضافة الصورة'}
                </span>
              </div>
            )}

            {/* Top-Right Status Badges (Discount, Flower Type, Best Seller) */}
            <div className="absolute top-3.5 right-3.5 z-10 flex flex-col items-end gap-1.5 pointer-events-none">
              <span className="bg-white/95 backdrop-blur-md text-[#AD647D] text-[11px] font-bold px-3 py-1 rounded-full border border-[#F8DDE6] shadow-xs">
                {liveProduct.flowerType === 'natural'
                  ? isEn ? '🌸 Fresh Dutch Blooms' : '🌸 ورود طبيعية هولندية قطف يومي'
                  : liveProduct.flowerType === 'artificial'
                  ? isEn ? '✨ Eternal Silk Florals' : '✨ ورود صناعية فاخرة دائمة'
                  : isEn ? '🌿 Curated Luxury Mix' : '🌿 تشكيلة مختارة فاخرة'}
              </span>

              {resolvedDiscount.hasDiscount && (
                <span className="bg-[#A63A50] text-white text-xs font-black px-3 py-1 rounded-full shadow-md tabular-nums">
                  {isEn ? `-${resolvedDiscount.discountPercent}% OFF` : `خصم ${resolvedDiscount.discountPercent}%`}
                </span>
              )}

              {liveProduct.isBestSeller && (
                <span className="bg-gradient-to-r from-[#C9A46A] to-[#DFBA80] text-white text-[11px] font-bold px-3 py-1 rounded-full shadow-md flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{isEn ? 'Best Seller' : 'الأكثر طلباً'}</span>
                </span>
              )}
            </div>

            {/* Bottom Controls: Zoom & Wishlist */}
            <div className="absolute bottom-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between pointer-events-none">
              <button
                type="button"
                onClick={() => toggleWishlist(liveProduct.id)}
                className={`pointer-events-auto w-11 h-11 rounded-full shadow-md flex items-center justify-center transition cursor-pointer ${
                  inWishlist
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/95 text-[#AD647D] hover:text-rose-500 border border-[#F8DDE6]'
                }`}
                aria-label={inWishlist ? (isEn ? 'Remove from wishlist' : 'إزالة من المفضلة') : (isEn ? 'Add to wishlist' : 'إضافة للمفضلة')}
              >
                <Heart className={`w-5 h-5 ${inWishlist ? 'fill-current' : ''}`} />
              </button>

              {activeImage && (
                <button
                  type="button"
                  onClick={() => setProductLightboxIndex(selectedImageIndex)}
                  className="pointer-events-auto min-h-[42px] px-3.5 py-2 rounded-full bg-white/95 backdrop-blur-xs text-[#2D141E] hover:bg-[#FFF0F4] hover:text-[#AD647D] border border-[#F8DDE6] shadow-md flex items-center gap-1.5 text-xs font-bold transition cursor-pointer"
                  aria-label={isEn ? 'Zoom product image' : 'تكبير صورة المنتج'}
                >
                  <ZoomIn className="w-4 h-4 text-[#C9A46A]" />
                  <span>{isEn ? 'Zoom' : 'تكبير الصورة'}</span>
                </button>
              )}
            </div>

            {/* Prev / Next Gallery Arrows when multiple images exist */}
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrevImage}
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 hover:bg-[#AD647D] text-[#AD647D] hover:text-white border border-[#F8DDE6] shadow-md flex items-center justify-center transition cursor-pointer"
                  aria-label={isEn ? 'Previous image' : 'الصورة السابقة'}
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNextImage}
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 hover:bg-[#AD647D] text-[#AD647D] hover:text-white border border-[#F8DDE6] shadow-md flex items-center justify-center transition cursor-pointer"
                  aria-label={isEn ? 'Next image' : 'الصورة التالية'}
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="absolute top-3.5 left-3.5 z-10 bg-black/55 backdrop-blur-xs text-white text-[11px] font-bold px-2.5 py-1 rounded-full tabular-nums">
                  {selectedImageIndex + 1} / {galleryImages.length}
                </span>
              </>
            )}
          </div>

          {/* Thumbnail Strip */}
          {galleryImages.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
              {galleryImages.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setSelectedImageIndex(idx)}
                  className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 transition shrink-0 cursor-pointer bg-white ${
                    selectedImageIndex === idx
                      ? 'border-[#AD647D] ring-2 ring-[#AD647D]/25 scale-[1.03]'
                      : 'border-[#F8DDE6] opacity-75 hover:opacity-100'
                  }`}
                  aria-label={`${displayName} ${idx + 1}`}
                >
                  <img src={imgUrl} alt={`${displayName} ${idx + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {liveProduct.videoUrl && (
            <div className="rounded-3xl overflow-hidden border border-[#F8DDE6] bg-black shadow-sm">
              <video
                src={liveProduct.videoUrl}
                controls
                playsInline
                preload="metadata"
                poster={activeImage || undefined}
                className="w-full max-h-[520px] object-contain"
                aria-label={isEn ? 'Product video' : 'فيديو المنتج'}
              />
            </div>
          )}

          {/* Guarantees Strip (Desktop visible cleanly under gallery; visible on mobile cleanly too) */}
          <div className="grid grid-cols-2 gap-2.5 text-[11px] sm:text-xs text-[#5D2B3D]">
            <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center gap-2.5">
              <Truck className="w-4 h-4 text-[#AD647D] shrink-0" />
              <span>{isEn ? 'Makkah Delivery (2–5 Days)' : 'تجهيز وتوصيل مجدول (2 - 5 أيام) بمكة'}</span>
            </div>
            <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#C9A46A] shrink-0" />
              <span>{isEn ? '100% Freshness Guarantee' : 'ضمان نضارة الزهور 100%'}</span>
            </div>
          </div>
        </div>

        {/* COLUMN 2: Info, Price, Variants, Quantity & Purchase CTAs */}
        <div className="lg:col-span-6 min-w-0 space-y-5">
          {/* Category + Rating Scroll Trigger */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => liveProduct.category && onNavigateCategory?.(liveProduct.category)}
              className="text-xs font-bold text-[#C9A46A] hover:underline cursor-pointer"
            >
              {isEn && liveProduct.categoryNameEn
                ? liveProduct.categoryNameEn
                : (liveProduct.categoryName || (isEn ? 'Flora Faten Boutique' : 'فلورا فاتن'))}
            </button>

            <button
              type="button"
              onClick={() => handleScrollToReviews(false)}
              className="min-h-[36px] flex items-center gap-1.5 bg-[#FFF0F4] hover:bg-[#F8DDE6] px-3 py-1 rounded-full text-xs text-[#AD647D] transition cursor-pointer border border-[#F8DDE6]"
            >
              <Star className={`w-3.5 h-3.5 text-[#C9A46A] ${totalReviewsCount > 0 ? 'fill-[#C9A46A]' : ''}`} />
              <span className="font-black tabular-nums">
                {totalReviewsCount > 0 ? avgRatingNumber.toFixed(1) : '0.0'}
              </span>
              <span className="text-[11px] text-[#5D2B3D]/70 tabular-nums">
                {isEn ? `(${totalReviewsCount} reviews)` : `(${totalReviewsCount} تقييم)`}
              </span>
            </button>
          </div>

          {/* Product Title */}
          <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux leading-snug">
            {displayName}
          </h1>

          {/* Pricing + Discount Badge + Stock Availability Box */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between gap-3 flex-wrap shadow-2xs">
            <div className="space-y-1.5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl sm:text-3xl font-black text-[#AD647D] tabular-nums">
                  {sizeDiscountPricing.currentPrice}
                </span>
                <span className="text-xs sm:text-sm font-bold text-[#AD647D]">
                  {currencyLabel}
                </span>
                {sizeDiscountPricing.hasDiscount && sizeDiscountPricing.originalPrice !== null && (
                  <span className="text-sm sm:text-base text-gray-400 line-through tabular-nums">
                    {sizeDiscountPricing.originalPrice} {currencyLabel}
                  </span>
                )}
              </div>

              {(sizeDiscountPricing.hasDiscount || resolvedSelectedSize?.capacity) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {sizeDiscountPricing.hasDiscount && (
                    <>
                      <span className="bg-[#A63A50] text-white text-[11px] font-black px-2.5 py-0.5 rounded-full tabular-nums">
                        {isEn
                          ? `Save ${sizeDiscountPricing.discountPercent}%`
                          : `خصم ${sizeDiscountPricing.discountPercent}%`}
                      </span>
                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full tabular-nums">
                        {isEn
                          ? `You save ${sizeDiscountPricing.savingsAmount} SAR`
                          : `وفّري ${sizeDiscountPricing.savingsAmount} ر.س`}
                      </span>
                    </>
                  )}
                  {resolvedSelectedSize?.capacity && (
                    <span className="bg-white text-[#5D2B3D] border border-[#F8DDE6] text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                      {isEn
                        ? `Capacity: ${resolvedSelectedSize.capacityEn || resolvedSelectedSize.capacity}`
                        : `السعة: ${resolvedSelectedSize.capacity}`}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div>
              {availableStock > 0 ? (
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-full border border-emerald-200/70 inline-flex items-center gap-1.5 tabular-nums">
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    {isEn ? `In Stock (${availableStock})` : `متوفر (${availableStock} قطعة)`}
                  </span>
                </span>
              ) : (
                <span className="text-xs font-bold text-rose-700 bg-rose-50 px-3 py-1.5 rounded-full border border-rose-200/70 inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? 'Out of Stock' : 'نفدت الكمية حالياً'}</span>
                </span>
              )}
            </div>
          </div>

          {/* Full Product Description */}
          <div className="p-4 rounded-2xl bg-white border border-[#F8DDE6]/80">
            <h2 className="text-xs font-bold text-[#AD647D] mb-1.5">
              {isEn ? 'Description & Floral Craft' : 'وصف الباقة والتفاصيل'}
            </h2>
            <p className="text-sm text-[#4A2030]/90 leading-relaxed whitespace-pre-line">
              {displayDesc}
            </p>
          </div>

          {/* Color Variants Selector */}
          {activeColors.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                <span>{isEn ? 'Choose Color:' : 'اختر اللون المفضل:'}</span>
                <span className="text-[11px] text-[#C9A46A] font-semibold">
                  {resolvedSelectedColor
                    ? (isEn && resolvedSelectedColor.nameEn ? resolvedSelectedColor.nameEn : resolvedSelectedColor.name)
                    : (isEn ? 'Select a color' : 'يرجى تحديد اللون')}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeColors.map((c) => {
                  const isSelected = resolvedSelectedColor?.id === c.id;
                  const isOut = c.stock <= 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isOut}
                      onClick={() => setSelectedColor(c)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-2xl border text-xs flex items-center gap-2 transition cursor-pointer ${
                        isOut
                          ? 'border-gray-200 bg-gray-50 text-gray-400 opacity-60 cursor-not-allowed line-through'
                          : isSelected
                          ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold ring-2 ring-[#AD647D]/20 shadow-xs'
                          : 'border-[#F8DDE6] bg-white hover:bg-[#FFF9FA] text-[#4A2030]'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border border-black/15 shrink-0 shadow-inner"
                        style={{ backgroundColor: c.hex || '#E7A0B4' }}
                      />
                      <span>{isEn && c.nameEn ? c.nameEn : c.name}</span>
                      <span className={`text-[10px] tabular-nums ${isOut ? 'text-rose-500' : 'text-gray-400'}`}>
                        {isOut ? (isEn ? '(Sold out)' : '(نفد)') : `(${c.stock})`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sizes Selection (with Capacity & Per-Size Before/After Discount Price) */}
          {liveSizes.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                <span>{isEn ? 'Choose Size & Capacity:' : 'اختر الحجم والسعة المناسبة:'}</span>
                <span className="text-[11px] text-[#C9A46A] font-semibold">
                  {resolvedSelectedSize
                    ? `${isEn && resolvedSelectedSize.nameEn ? resolvedSelectedSize.nameEn : resolvedSelectedSize.name}${
                        resolvedSelectedSize.capacity
                          ? ` (${isEn && resolvedSelectedSize.capacityEn ? resolvedSelectedSize.capacityEn : resolvedSelectedSize.capacity})`
                          : ''
                      }`
                    : isEn
                    ? 'Standard'
                    : 'الحجم الافتراضي'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {liveSizes.map((s) => {
                  const isSelected = resolvedSelectedSize?.id === s.id;
                  const optPricing = resolveSizeOptionDiscount(
                    resolvedDiscount.currentPrice,
                    resolvedDiscount.originalPrice,
                    s
                  );
                  const sizeLabel = isEn && s.nameEn ? s.nameEn : s.name;
                  const sizeCap = isEn && s.capacityEn ? s.capacityEn : s.capacity;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSize(s)}
                      className={`min-h-[68px] p-3 rounded-2xl border text-xs text-start transition-all flex flex-col justify-between gap-1.5 cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-xs ring-2 ring-[#AD647D]/20'
                          : 'border-[#F8DDE6] bg-white hover:bg-pink-50/40 text-[#4A2030]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="min-w-0">
                          <span className="font-extrabold block">{sizeLabel}</span>
                          {sizeCap && (
                            <span className="text-[10px] font-semibold text-gray-500 block mt-0.5">
                              {isEn ? `Capacity: ${sizeCap}` : `السعة: ${sizeCap}`}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {optPricing.hasDiscount && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#A63A50] text-white text-[9px] font-black tabular-nums">
                              {isEn ? `-${optPricing.discountPercent}%` : `خصم ${optPricing.discountPercent}%`}
                            </span>
                          )}
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              isSelected ? 'border-[#AD647D] bg-[#AD647D] text-white' : 'border-gray-300'
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5" />}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-pink-100/60 tabular-nums w-full">
                        {optPricing.hasDiscount && optPricing.originalPrice !== null ? (
                          <span className="text-gray-400 line-through font-normal">
                            {optPricing.originalPrice} {currencyLabel}
                          </span>
                        ) : !optPricing.isExplicitPrice && s.priceDelta > 0 ? (
                          <span className="text-gray-500 font-normal">
                            +{s.priceDelta} {currencyLabel}
                          </span>
                        ) : (
                          <span className="text-gray-400 font-normal">
                            {isEn ? 'Size price' : 'سعر الحجم'}
                          </span>
                        )}
                        <span className="font-black text-[#AD647D]">
                          {optPricing.currentPrice} {currencyLabel}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Luxury Addons Selection (Strictly only shown when enabled with addons) */}
          {liveAddons.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                <span>{isEn ? 'Luxury Add-ons & Party Favors:' : 'إضافات فاخرة وتوزيعات مع الباقة:'}</span>
                <span className="text-[11px] text-gray-500 font-normal">
                  {resolvedSelectedAddons.length > 0
                    ? isEn ? `${resolvedSelectedAddons.length} selected` : `تم تحديد (${resolvedSelectedAddons.length})`
                    : isEn ? 'Optional' : 'اختياري'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {liveAddons.map((addon) => {
                  const isChecked = resolvedSelectedAddons.some((a) => a.id === addon.id);
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      onClick={() => handleToggleAddon(addon)}
                      className={`min-h-[46px] p-2.5 rounded-2xl border text-xs flex items-center justify-between cursor-pointer transition-all text-start ${
                        isChecked
                          ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-2xs'
                          : 'border-[#F8DDE6] bg-white hover:bg-[#FFF9FA] text-[#4A2030]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-5 h-5 rounded-lg flex items-center justify-center border transition shrink-0 ${
                            isChecked ? 'bg-[#AD647D] border-[#AD647D] text-white' : 'border-gray-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <span>{addon.icon || '🎁'} {isEn && addon.nameEn ? addon.nameEn : addon.name}</span>
                      </div>
                      <span className="font-black text-[#C9A46A] text-[11px] shrink-0 tabular-nums">
                        +{addon.price} {currencyLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Complimentary Wax-Seal Gift Card */}
          <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
              <div className="flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-[#C9A46A]" />
                <span>
                  {isEn
                    ? 'Complimentary Wax-Sealed Gift Card:'
                    : 'رسالة كرت الإهداء (مجاناً بختم شمعي أنيق):'}
                </span>
              </div>
              <span className="text-[10px] text-[#C9A46A] font-semibold">
                {isEn ? 'Free ⚜️' : 'هدية مجانية ⚜️'}
              </span>
            </div>

            <input
              type="text"
              placeholder={isEn ? 'Recipient name (e.g., Sarah, Mom...)' : 'اسم المستلم (مثال: نورة، أمي الغالية...)'}
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl py-2.5 px-3 focus:outline-hidden focus:border-[#AD647D] transition"
            />

            <textarea
              rows={2}
              placeholder={isEn ? 'Write your personal gift message...' : 'اكتب عبارة الإهداء من القلب...'}
              value={giftCardMessage}
              onChange={(e) => setGiftCardMessage(e.target.value)}
              className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl py-2.5 px-3 focus:outline-hidden focus:border-[#AD647D] transition resize-none"
            />

            {giftCardMessage.trim() && (
              <div className="p-3.5 bg-gradient-to-br from-[#FFFDFD] to-[#FFF5F7] rounded-xl border border-dashed border-[#C9A46A] text-center font-serif-lux text-xs shadow-xs animate-fadeIn">
                <div className="text-[10px] text-[#C9A46A] font-bold tracking-widest uppercase mb-1">
                  ⚜️ {isEn ? 'Royal Wax-Sealed Gift Card' : 'كرت الإهداء الملكي المختوم'} ⚜️
                </div>
                {recipientName && (
                  <div className="font-bold text-[#AD647D] mb-1">
                    {isEn ? `To: ${recipientName}` : `إلى / ${recipientName}`}
                  </div>
                )}
                <p className="italic text-[#4A2030] leading-relaxed font-medium">"{giftCardMessage}"</p>
              </div>
            )}
          </div>

          {/* Transparent Unit Price Breakdown */}
          <div className="p-3.5 bg-white rounded-2xl border border-[#F8DDE6] text-xs space-y-1.5 shadow-2xs">
            <div className="flex items-center justify-between text-gray-500 text-[11px]">
              <span>
                {resolvedSelectedSize
                  ? isEn
                    ? `Selected size (${resolvedSelectedSize.nameEn || resolvedSelectedSize.name}):`
                    : `سعر الحجم المختار (${resolvedSelectedSize.name}${resolvedSelectedSize.capacity ? ` — ${resolvedSelectedSize.capacity}` : ''}):`
                  : isEn
                  ? 'Base price:'
                  : 'سعر الباقة الأساسي:'}
              </span>
              <div className="flex items-center gap-1.5 tabular-nums">
                {sizeDiscountPricing.hasDiscount && sizeDiscountPricing.originalPrice !== null && (
                  <span className="text-[10px] text-gray-400 line-through">
                    {sizeDiscountPricing.originalPrice} {currencyLabel}
                  </span>
                )}
                <span className="font-bold text-[#2D141E]">{basePrice} {currencyLabel}</span>
              </div>
            </div>
            {sizeDiscountPricing.hasDiscount && (
              <div className="flex items-center justify-between text-emerald-700 text-[11px] font-bold tabular-nums">
                <span>
                  {isEn
                    ? `Offer savings (${sizeDiscountPricing.discountPercent}% off):`
                    : `التوفير من العرض (خصم ${sizeDiscountPricing.discountPercent}%):`}
                </span>
                <span>-{sizeDiscountPricing.savingsAmount} {currencyLabel}</span>
              </div>
            )}
            {resolvedSelectedAddons.length > 0 && (
              <div className="flex items-center justify-between text-gray-500 text-[11px] tabular-nums">
                <span>
                  {isEn
                    ? `Add-ons (${resolvedSelectedAddons.length}):`
                    : `الإضافات الفاخرة والتوزيعات (${resolvedSelectedAddons.length}):`}
                </span>
                <span className="font-bold text-[#C9A46A]">+{addonsTotal} {currencyLabel}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-[#AD647D] font-bold pt-1.5 border-t border-[#F8DDE6]/60 tabular-nums">
              <span>{isEn ? 'Configured unit price:' : 'سعر القطعة بالتخصيص:'}</span>
              <span>{unitPrice} {currencyLabel}</span>
            </div>
          </div>

          {/* Quantity & Action Buttons Box */}
          <div className="p-4 sm:p-5 rounded-3xl bg-white border border-[#F8DDE6] shadow-sm space-y-4">
            {actionError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-4 flex-wrap">
              {/* Touch-friendly Quantity Picker */}
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5D2B3D] block">
                  {isEn ? 'Quantity' : 'الكمية'}
                </span>
                <div className="flex items-center gap-2 border border-[#F8DDE6] rounded-2xl p-1 bg-[#FFF9FA]">
                  <button
                    type="button"
                    data-testid="qty-decrease"
                    disabled={quantity <= 1 || availableStock <= 0}
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="w-10 h-10 rounded-xl bg-white text-[#AD647D] hover:bg-[#AD647D] hover:text-white disabled:opacity-40 transition flex items-center justify-center cursor-pointer shadow-2xs"
                    aria-label={isEn ? 'Decrease quantity' : 'تقليل الكمية'}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span
                    data-testid="qty-value"
                    className="w-9 text-center text-sm font-black text-[#2D141E] tabular-nums"
                  >
                    {quantity}
                  </span>
                  <button
                    type="button"
                    data-testid="qty-increase"
                    disabled={availableStock <= 0 || quantity >= availableStock}
                    onClick={() => setQuantity(Math.min(availableStock || 1, quantity + 1))}
                    className="w-10 h-10 rounded-xl bg-white text-[#AD647D] hover:bg-[#AD647D] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center cursor-pointer shadow-2xs"
                    aria-label={isEn ? 'Increase quantity' : 'زيادة الكمية'}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Total Price */}
              <div className={isEn ? 'text-right' : 'text-left'}>
                <span className="text-[11px] text-gray-500 font-semibold block">
                  {quantity > 1
                    ? isEn ? `Total for ${quantity} items` : `الإجمالي لـ ${quantity} قطع`
                    : isEn ? 'Final Total' : 'الإجمالي النهائي'}
                </span>
                <div className="flex items-baseline gap-1.5 justify-end tabular-nums">
                  <span className="text-2xl sm:text-3xl font-black text-[#AD647D]">{totalPrice}</span>
                  <span className="text-xs sm:text-sm font-bold text-[#AD647D]">{currencyLabel}</span>
                </div>
              </div>
            </div>

            {/* Primary CTAs: Add to Cart + Buy Now */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="add-to-cart-button"
                onClick={handleAddToCart}
                disabled={availableStock <= 0}
                className={`min-h-[50px] py-3.5 px-5 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition shadow-md active:scale-98 cursor-pointer ${
                  addedSuccess
                    ? 'bg-emerald-600 text-white'
                    : availableStock <= 0
                    ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                    : 'bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#8C465F] hover:brightness-105 text-white'
                }`}
              >
                {addedSuccess ? (
                  <>
                    <Check className="w-4 h-4 text-white" />
                    <span>{isEn ? 'Added to Cart!' : 'تمت الإضافة للسلة بنجاح! 🌸'}</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>
                      {availableStock <= 0
                        ? isEn ? 'Out of Stock' : 'نفدت الكمية حالياً'
                        : isEn ? 'Add to Cart' : 'إضافة إلى السلة'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="buy-now-button"
                onClick={handleBuyNowClick}
                disabled={availableStock <= 0}
                className={`min-h-[50px] py-3.5 px-5 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition shadow-md active:scale-98 cursor-pointer border ${
                  availableStock <= 0
                    ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                    : 'bg-gradient-to-r from-[#2D141E] via-[#4A2030] to-[#2D141E] hover:brightness-110 text-white border-[#C9A46A]/60'
                }`}
              >
                <Zap className="w-4 h-4 text-[#C9A46A]" />
                <span>{isEn ? 'Buy Now' : 'الشراء الآن'}</span>
              </button>
            </div>

            {availableStock <= 0 && (
              <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-2.5 animate-fadeIn">
                <div className="flex items-center gap-2 text-xs font-bold text-[#AD647D]">
                  <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                  <span>
                    {isEn ? 'Notify me when back in stock' : 'أخبرني عند توفر المنتج مجددًا'}
                  </span>
                </div>
                {stockAlertSuccess ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{stockAlertSuccess}</span>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!stockAlertEmail.trim() || stockAlertLoading) return;
                      setStockAlertLoading(true);
                      setStockAlertError(null);
                      try {
                        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
                        if (currentUser) {
                          const idToken = await currentUser.getIdToken().catch(() => null);
                          if (idToken) headers.Authorization = `Bearer ${idToken}`;
                        }
                        const res = await fetch('/api/email/stock-alerts/subscribe', {
                          method: 'POST',
                          headers,
                          body: JSON.stringify({
                            email: stockAlertEmail.trim(),
                            productId: liveProduct.id,
                            name: userProfile?.displayName || currentUser?.displayName || undefined,
                            language
                          })
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok || !data.success) {
                          throw new Error(data.error || 'تعذر تسجيل التنبيه.');
                        }
                        setStockAlertSuccess(
                          isEn
                            ? 'Subscribed! We will email you once it returns to stock.'
                            : data.message || 'تم تسجيل بريدك وسنخبرك فور توفر المنتج.'
                        );
                      } catch (err: any) {
                        setStockAlertError(err?.message || 'حدث خطأ أثناء التسجيل.');
                      } finally {
                        setStockAlertLoading(false);
                      }
                    }}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={stockAlertEmail}
                      onChange={(e) => setStockAlertEmail(e.target.value)}
                      placeholder={isEn ? 'Enter your email...' : 'أدخل بريدك الإلكتروني...'}
                      className="flex-1 bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs text-right focus:outline-hidden focus:border-[#AD647D]"
                    />
                    <button
                      type="submit"
                      disabled={stockAlertLoading}
                      className="px-4 py-2 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {stockAlertLoading
                        ? isEn
                          ? 'Saving...'
                          : 'جاري الحفظ...'
                        : isEn
                        ? 'Notify Me'
                        : 'نبّهني عند التوفر'}
                    </button>
                  </form>
                )}
                {stockAlertError && (
                  <p className="text-[11px] text-rose-600 font-semibold">{stockAlertError}</p>
                )}
              </div>
            )}

            {addedSuccess && (
              <button
                type="button"
                onClick={onOpenCart}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-[#FFF0F4] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-[#AD647D] font-bold text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-2 animate-fadeIn"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{isEn ? 'View Shopping Cart & Checkout' : 'عرض سلة التسوق وإتمام الطلب'}</span>
              </button>
            )}

            {/* Secondary Wishlist & Compare Actions */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => toggleWishlist(liveProduct.id)}
                className={`min-h-[44px] py-2.5 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  inWishlist
                    ? 'bg-rose-50 border-rose-200 text-rose-600'
                    : 'bg-[#FFF9FA] border-[#F8DDE6] text-[#5D2B3D] hover:bg-[#FFF0F4] hover:text-[#AD647D]'
                }`}
              >
                <Heart className={`w-4 h-4 ${inWishlist ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span>
                  {inWishlist
                    ? isEn ? 'Saved in Wishlist' : 'في المفضلة'
                    : isEn ? 'Add to Wishlist' : 'إضافة إلى المفضلة'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => (inCompare ? removeFromCompare(liveProduct.id) : addToCompare(liveProduct.id))}
                className={`min-h-[44px] py-2.5 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  inCompare
                    ? 'bg-amber-50 border-[#C9A46A]/60 text-[#9B7A43]'
                    : 'bg-[#FFF9FA] border-[#F8DDE6] text-[#5D2B3D] hover:bg-[#FFF0F4] hover:text-[#AD647D]'
                }`}
              >
                <Scale className="w-4 h-4 text-[#C9A46A]" />
                <span>
                  {inCompare
                    ? isEn ? 'In Compare List' : 'مضاف للمقارنة'
                    : isEn ? 'Compare' : 'مقارنة الباقة'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: CUSTOMER REVIEWS & «قيّم تجربتك» */}
      <section
        ref={reviewSectionRef}
        id="product-reviews-section"
        className="mt-12 sm:mt-16 pt-8 sm:pt-10 border-t border-[#F8DDE6] space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold text-[#C9A46A] uppercase tracking-wider">
              {isEn ? 'Verified Customer Feedback' : 'تجارب وآراء عميلات فلورا فاتن'}
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-[#2D141E] font-serif-lux mt-0.5">
              {isEn ? 'Customer Reviews & Ratings' : 'التقييمات والآراء'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => handleScrollToReviews(true)}
            className="min-h-[40px] self-start sm:self-auto px-4 py-2 rounded-full bg-[#FFF0F4] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-xs font-bold text-[#AD647D] transition cursor-pointer"
          >
            {isEn ? 'Write a Review' : 'أضف تقييمك الآن'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Rating Breakdown + Add Review Form */}
          <div className="lg:col-span-5 space-y-5 min-w-0">
            {/* Rating Overview Card */}
            <div className="bg-[#FFF9FA] p-5 rounded-3xl border border-[#F8DDE6]">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="text-center sm:text-start shrink-0">
                  <div className="text-4xl font-black text-[#2D141E] flex items-center justify-center sm:justify-start gap-1 font-serif-lux tabular-nums">
                    <span>{avgRatingNumber.toFixed(1)}</span>
                    <span className="text-sm font-medium text-[#5D2B3D]/60">/ 5</span>
                  </div>
                  <div className="flex items-center justify-center sm:justify-start gap-1 my-1.5">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <Star
                        key={starVal}
                        className={`w-4 h-4 ${
                          totalReviewsCount > 0 && starVal <= Math.round(avgRatingNumber)
                            ? 'fill-[#C9A46A] text-[#C9A46A]'
                            : 'text-gray-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-[#5D2B3D]/70 block tabular-nums">
                    {totalReviewsCount > 0
                      ? isEn ? `Based on ${totalReviewsCount} approved reviews` : `بناءً على ${totalReviewsCount} تقييم معتمد`
                      : isEn ? 'No approved reviews yet' : 'لا توجد تقييمات معتمدة بعد'}
                  </span>
                </div>

                {/* Breakdown Bars */}
                <div className="flex-1 w-full space-y-1.5 border-t sm:border-t-0 sm:border-s border-[#F8DDE6] pt-3 sm:pt-0 sm:ps-4">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = ratingCounts[stars as keyof typeof ratingCounts] || 0;
                    const pct = reviewStats.totalCount > 0 ? Math.round((count / reviewStats.totalCount) * 100) : 0;
                    return (
                      <div key={stars} className="flex items-center gap-2 text-[11px]">
                        <span className="w-10 text-gray-500 font-medium flex items-center gap-0.5 tabular-nums">
                          {stars} <Star className="w-2.5 h-2.5 fill-[#C9A46A] text-[#C9A46A]" />
                        </span>
                        <div className="flex-1 h-2 bg-pink-100/60 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#E7A0B4] to-[#C9A46A] rounded-full transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-8 text-end text-gray-400 text-[10px] tabular-nums">{pct}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Customer's own private pending/rejected reviews */}
            {myPrivateReviews.length > 0 && (
              <div className="space-y-2">
                {myPrivateReviews.map((myRev) => (
                  <div
                    key={`own-priv-${myRev.id}`}
                    className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                      myRev.status === 'rejected'
                        ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                        : 'bg-amber-50/80 border-amber-200 text-amber-900'
                    }`}
                  >
                    <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold">
                        {myRev.status === 'rejected'
                          ? isEn ? 'Your previous review was not approved' : 'تقييمك السابق لم يُعتمد للنشر العام'
                          : isEn
                          ? `Your review (${myRev.rating} stars) is awaiting moderation`
                          : `تقييمك (${myRev.rating} نجوم) بانتظار مراجعة واعتماد الإدارة`}
                      </div>
                      {myRev.moderationNote && (
                        <p className="text-[11px] opacity-85">
                          {isEn ? `Note: ${myRev.moderationNote}` : `ملاحظة الإدارة: ${myRev.moderationNote}`}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* «قيّم تجربتك» Review Form */}
            <form
              ref={reviewFormRef}
              onSubmit={handleReviewSubmit}
              className="bg-white p-5 rounded-3xl border border-[#F8DDE6] shadow-2xs space-y-4"
            >
              <div className="flex items-center justify-between border-b border-pink-100 pb-2.5">
                <div className="flex items-center gap-2 text-sm font-black text-[#AD647D] font-serif-lux">
                  <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                  <h3>{isEn ? 'Rate Your Experience' : 'قيّم تجربتك'}</h3>
                </div>
                <span className="text-[10px] text-[#5D2B3D]/70 font-semibold">
                  {isEn ? 'Reviewed before publishing' : 'يُراجع من الإدارة قبل النشر'}
                </span>
              </div>

              {!currentUser && (
                <div className="p-3 rounded-xl bg-[#FFF9FA] border border-[#F8DDE6] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#4A2030]">
                    <Lock className="w-4 h-4 text-[#AD647D] shrink-0" />
                    <span>
                      {isEn
                        ? 'Sign in with Google to submit a verified review & photos.'
                        : 'للحفاظ على مصداقية التقييمات والصور، سجّل الدخول لإرسال تقييمك.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isGoogleSigningIn}
                    onClick={handleInlineGoogleLogin}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#AD647D]/30 hover:bg-[#FFF0F4] text-[#AD647D] text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {isGoogleSigningIn
                      ? isEn ? 'Signing in...' : 'جاري تسجيل الدخول...'
                      : isEn ? 'Sign in with Google' : 'تسجيل الدخول بـ Google'}
                  </button>
                </div>
              )}

              {currentUser && hasCompletedPurchaseForProduct && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {isEn
                      ? 'Completed purchase verified — your review will receive a Verified Purchase badge once approved.'
                      : 'تم التحقق من وجود طلب مكتمل لك لهذا المنتج؛ سيُمنح تقييمك شارة «شراء موثّق» عند الاعتماد.'}
                  </span>
                </div>
              )}

              {/* Star Selector */}
              <div>
                <label className="block text-xs font-bold text-[#2D141E] mb-2">
                  {isEn ? 'Select star rating:' : 'اختر تقييمك بالنجوم:'}
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1 bg-[#FFF9FA] px-2.5 py-1.5 rounded-xl border border-[#F8DDE6]">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = star <= activeStarCount;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRatingInput(star)}
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-transform duration-150 hover:scale-110 active:scale-95 focus:outline-hidden cursor-pointer"
                          aria-label={`${star} - ${getRatingDescriptionAr(star)}`}
                          aria-pressed={ratingInput === star}
                        >
                          <Star
                            className={`w-6 h-6 transition-all duration-150 ${
                              filled ? 'fill-[#C9A46A] text-[#C9A46A] drop-shadow-2xs' : 'text-gray-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs font-bold text-[#AD647D] bg-[#FFF0F4] px-3 py-1.5 rounded-xl border border-[#F8DDE6]">
                    {activeRatingLabel}
                  </span>
                </div>
              </div>

              {/* Customer Name */}
              <div>
                <label className="block text-xs font-bold text-[#2D141E] mb-1">
                  {isEn ? 'Your Name:' : 'اسمك الكريم:'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={userNameInput}
                    onChange={(e) => setUserNameInput(e.target.value)}
                    placeholder={isEn ? 'e.g., Sarah Al-Sharif' : 'مثال: سارة الشريف'}
                    required
                    maxLength={80}
                    className={`w-full text-xs bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 ${
                      isEn ? 'pl-8 pr-3' : 'pr-8 pl-3'
                    } focus:outline-hidden focus:border-[#AD647D] text-[#2D141E]`}
                  />
                  <UserIcon
                    className={`w-3.5 h-3.5 text-gray-400 absolute top-3 ${isEn ? 'left-2.5' : 'right-2.5'}`}
                  />
                </div>
              </div>

              {/* Comment */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-[#2D141E]">
                    {isEn ? 'Your Comment:' : 'تعليقك عن المنتج:'}
                  </label>
                  <span className="text-[10px] text-[#5D2B3D]/60 font-medium">
                    {isEn ? 'Optional' : 'اختياري'}
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Share your thoughts on freshness, arrangement, and packaging (optional)...'
                      : 'شاركنا تجربتك مع جمال الباقة، نضارة الزهور، والتغليف (اختياري)...'
                  }
                  maxLength={2000}
                  className="w-full text-xs bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-3 focus:outline-hidden focus:border-[#AD647D] text-[#2D141E] resize-none"
                />
              </div>

              {/* Photo Multi-Upload */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-[#2D141E] flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#AD647D]" />
                    <span>{isEn ? 'Attach real product photos (optional):' : 'إرفاق صور حقيقية للمنتج (اختياري):'}</span>
                  </label>
                  <span className="text-[10px] text-[#5D2B3D]/70 tabular-nums">
                    {selectedReviewFiles.length} / {REVIEW_MAX_IMAGES}
                  </span>
                </div>

                <input
                  ref={reviewFileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleReviewFileSelect}
                  className="hidden"
                />

                {selectedReviewFiles.length < REVIEW_MAX_IMAGES && (
                  <button
                    type="button"
                    onClick={() => reviewFileInputRef.current?.click()}
                    className="w-full min-h-[44px] py-3 px-4 rounded-xl border border-dashed border-[#E7A0B4] bg-[#FFF9FA] hover:bg-[#FFF0F4] text-[#AD647D] text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#C9A46A]" />
                    <span>
                      {isEn
                        ? 'Choose photo(s) (JPG, PNG, WebP · up to 5MB)'
                        : 'اختيار صورة أو عدة صور (JPG, PNG, WebP · حتى 5MB)'}
                    </span>
                  </button>
                )}

                {reviewPreviews.length > 0 && (
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {reviewPreviews.map((item, idx) => (
                      <div
                        key={`${item.file.name}-${idx}`}
                        className="relative aspect-square rounded-xl overflow-hidden border border-[#F8DDE6] bg-[#FFF9FA]"
                      >
                        <img
                          src={item.previewUrl}
                          alt={`${isEn ? 'Preview' : 'معاينة'} ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveReviewPhoto(idx)}
                          className="absolute top-1 left-1 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center transition cursor-pointer shadow-xs"
                          title={isEn ? 'Remove image' : 'حذف الصورة قبل الإرسال'}
                          aria-label={isEn ? 'Remove image' : 'حذف الصورة'}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {reviewError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{reviewError}</span>
                </div>
              )}

              {reviewSubmitSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2 animate-fadeIn">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Thank you! Your review has been received and will appear after moderation.'
                      : 'شكراً لمشاركتك! تم استلام تقييمك بنجاح، وسيتم عرضه في صفحة المنتج فور مراجعته واعتماده من إدارة فلورا فاتن 🌸'}
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmittingReview || !currentUser}
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] hover:brightness-105 text-white text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-55 disabled:cursor-not-allowed"
              >
                {isSubmittingReview ? (
                  <span>{isEn ? 'Uploading & Saving...' : 'جاري رفع الصور وحفظ التقييم...'}</span>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Submit Review' : 'إرسال التقييم'}</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Approved Reviews List */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="flex flex-col gap-2.5 border-b border-pink-100 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#2D141E] flex items-center gap-1.5">
                  <span>
                    {isEn ? `Approved Customer Reviews (${productReviews.length}):` : `آراء العملاء المعتمدة (${productReviews.length}):`}
                  </span>
                  {selectedRatingFilter !== 'all' && (
                    <span className="text-[11px] text-[#AD647D] font-medium">
                      {isEn
                        ? `(Showing ${displayedReviews.length} of ${productReviews.length})`
                        : `(معروض ${displayedReviews.length} من أصل ${productReviews.length})`}
                    </span>
                  )}
                </h3>

                {productReviews.length > 1 && (
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#AD647D]" />
                    <button
                      type="button"
                      onClick={() => setReviewSortBy('newest')}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                        reviewSortBy === 'newest'
                          ? 'bg-[#AD647D] text-white'
                          : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
                      }`}
                    >
                      {isEn ? 'Newest' : 'الأحدث أولًا'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewSortBy('highest')}
                      className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                        reviewSortBy === 'highest'
                          ? 'bg-[#AD647D] text-white'
                          : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
                      }`}
                    >
                      {isEn ? 'Highest Rated' : 'الأعلى تقييمًا'}
                    </button>
                  </div>
                )}
              </div>

              {productReviews.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedRatingFilter('all')}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                      selectedRatingFilter === 'all'
                        ? 'bg-[#AD647D] text-white shadow-2xs'
                        : 'bg-white border border-[#F8DDE6] text-gray-600 hover:bg-pink-50'
                    }`}
                  >
                    {isEn ? `All (${productReviews.length})` : `الكل (${productReviews.length})`}
                  </button>
                  {[5, 4, 3, 2, 1].map((starNum) => {
                    const count = ratingCounts[starNum as keyof typeof ratingCounts] || 0;
                    if (count === 0) return null;
                    return (
                      <button
                        key={starNum}
                        type="button"
                        onClick={() => setSelectedRatingFilter(starNum)}
                        className={`px-3 py-1 rounded-xl text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                          selectedRatingFilter === starNum
                            ? 'bg-[#AD647D] text-white shadow-2xs'
                            : 'bg-white border border-[#F8DDE6] text-gray-600 hover:bg-pink-50'
                        }`}
                      >
                        <span>{starNum}</span>
                        <Star className="w-3 h-3 fill-[#C9A46A] text-[#C9A46A]" />
                        <span>({count})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {productReviews.length === 0 ? (
              <div className="p-8 text-center bg-[#FFF9FA] rounded-3xl border border-dashed border-[#F8DDE6] space-y-2">
                <MessageSquare className="w-9 h-9 text-[#E7A0B4] mx-auto opacity-75" />
                <p className="text-sm font-bold text-[#2D141E]">
                  {isEn ? 'No approved reviews yet' : 'لا توجد تقييمات معتمدة بعد لهذه الباقة'}
                </p>
                <p className="text-xs text-[#5D2B3D]/70 max-w-xs mx-auto">
                  {isEn
                    ? 'Be the first customer to share your experience and photos!'
                    : 'كن أول عميل يشارك رأيه وتجربته وصوره مع هذه الباقة!'}
                </p>
              </div>
            ) : displayedReviews.length === 0 ? (
              <div className="p-8 text-center bg-[#FFF9FA] rounded-3xl border border-dashed border-[#F8DDE6] space-y-2">
                <p className="text-sm font-bold text-[#2D141E]">
                  {isEn
                    ? `No ${selectedRatingFilter}-star reviews currently`
                    : `لا توجد تقييمات بدرجة (${selectedRatingFilter} نجوم) حالياً`}
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedRatingFilter('all')}
                  className="text-xs text-[#AD647D] font-bold hover:underline cursor-pointer"
                >
                  {isEn ? `Show all reviews (${productReviews.length})` : `عرض جميع التقييمات (${productReviews.length})`}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {displayedReviews.map((rev) => {
                  const reviewImages = Array.isArray(rev.images) ? rev.images.filter(Boolean) : [];
                  return (
                    <div
                      key={rev.id}
                      className="p-4 rounded-2xl bg-white border border-[#F8DDE6] shadow-2xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] text-[#AD647D] font-bold text-xs flex items-center justify-center shadow-2xs shrink-0">
                            {rev.userName.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold text-[#2D141E] truncate">
                                {rev.userName}
                              </span>
                              {rev.verifiedPurchase && (
                                <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-0.5">
                                  <Check className="w-2.5 h-2.5" /> {isEn ? 'Verified Purchase' : 'شراء موثّق'}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-400 flex items-center gap-1 mt-0.5">
                              <Clock className="w-2.5 h-2.5" />
                              {new Date(rev.createdAt).toLocaleDateString(isEn ? 'en-US' : 'ar-SA', {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric'
                              })}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0" title={getRatingDescriptionAr(rev.rating)}>
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-3.5 h-3.5 ${
                                s <= rev.rating ? 'fill-[#C9A46A] text-[#C9A46A]' : 'text-gray-200'
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      {rev.comment && (
                        <p className="text-xs sm:text-sm text-[#4A2030] leading-relaxed pt-2 border-t border-pink-50/70">
                          {rev.comment}
                        </p>
                      )}

                      {reviewImages.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {reviewImages.map((imgUrl, imgIdx) => (
                            <button
                              key={`${rev.id}-img-${imgIdx}`}
                              type="button"
                              onClick={() =>
                                setReviewLightboxState({
                                  images: reviewImages,
                                  index: imgIdx,
                                  reviewerName: rev.userName
                                })
                              }
                              className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden border border-[#F8DDE6] hover:border-[#C9A46A] transition hover:scale-105 cursor-zoom-in bg-[#FFF9FA]"
                              aria-label={`${isEn ? 'View review photo' : 'عرض صورة التقييم'} ${imgIdx + 1}`}
                            >
                              <img
                                src={imgUrl}
                                alt={`${rev.userName} ${imgIdx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SECTION 3: SIMILAR & RELATED PRODUCTS */}
      {relatedProducts.length > 0 && (
        <section
          data-testid="related-products-section"
          className="mt-12 sm:mt-16 pt-8 sm:pt-10 border-t border-[#F8DDE6] space-y-6"
        >
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold text-[#C9A46A] uppercase tracking-wider">
                {isEn ? 'Curated Recommendations' : 'اختيارات مميزة قد تعجبك'}
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-[#2D141E] font-serif-lux mt-0.5">
                {isEn ? 'Similar & Complementary Products' : 'المنتجات المشابهة والمقترحة'}
              </h2>
            </div>

            {liveProduct.category && onNavigateCategory && (
              <button
                type="button"
                onClick={() => onNavigateCategory(liveProduct.category)}
                className="text-xs font-bold text-[#AD647D] hover:underline cursor-pointer shrink-0"
              >
                {isEn ? 'View Category →' : 'استعراض القسم ←'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-5">
            {relatedProducts.map((relProduct) => (
              <ProductCard
                key={relProduct.id}
                product={relProduct}
                onOpenDetails={onOpenProduct}
              />
            ))}
          </div>
        </section>
      )}

      {/* Share & QR Modal */}
      <ShareItemModal item={shareTarget} onClose={() => setShareTarget(null)} />

      {/* Product Gallery Lightbox */}
      {productLightboxIndex !== null && galleryImages.length > 0 && (
        <ReviewImageLightbox
          images={galleryImages}
          initialIndex={productLightboxIndex}
          title={displayName}
          onClose={() => setProductLightboxIndex(null)}
        />
      )}

      {/* Customer Review Photo Lightbox */}
      {reviewLightboxState && (
        <ReviewImageLightbox
          images={reviewLightboxState.images}
          initialIndex={reviewLightboxState.index}
          reviewerName={reviewLightboxState.reviewerName}
          onClose={() => setReviewLightboxState(null)}
        />
      )}
    </div>
  );
};
