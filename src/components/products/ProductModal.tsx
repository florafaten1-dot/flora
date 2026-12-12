import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Heart, 
  ShoppingBag, 
  Star, 
  Sparkles, 
  Gift, 
  Check, 
  Plus, 
  Minus, 
  Truck, 
  ShieldCheck, 
  MessageSquare,
  Flower2,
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
  Lock
} from 'lucide-react';
import { Product, ProductSize, ProductAddon, ProductColor } from '../../types';
import { useStore } from '../../context/StoreContext';
import {
  buildShareMessage,
  getPermanentProductUrl,
  resolveCurrentProductPrice
} from '../../lib/shareLinks';
import { resolveProductDiscount, roundCurrency } from '../../lib/discountUtils';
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

interface ProductModalProps {
  product: Product | null;
  onClose: () => void;
  onOpenCart: () => void;
}

interface ReviewPhotoPreview {
  file: File;
  previewUrl: string;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  product,
  onClose,
  onOpenCart
}) => {
  const { 
    visibleProducts,
    reviews,
    addToCart, 
    isInWishlist, 
    toggleWishlist,
    getProductReviews,
    addProductReview,
    verifyMyProductPurchase,
    loginWithGoogle,
    currentUser,
    userProfile,
    settings,
    language
  } = useStore();

  // Track live active product with updated rating & reviewsCount
  const liveProduct = product
    ? visibleProducts.find(p => p.id === product.id) || (product.isActive !== false ? product : null)
    : null;
  const liveProductId = liveProduct?.id || '';
  const productReviews = React.useMemo(
    () => (liveProductId ? getProductReviews(liveProductId) : []),
    [liveProductId, getProductReviews, reviews]
  );

  // Active view tab inside modal
  const [activeTab, setActiveTab] = useState<'details' | 'reviews'>('details');
  const reviewFormRef = useRef<HTMLFormElement | null>(null);
  const reviewFileInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef<boolean>(false);

  // Active selected image from gallery
  const galleryImages = React.useMemo(() => {
    if (!liveProduct) return [];
    return Array.from(new Set([liveProduct.image, ...(liveProduct.images || [])])).filter(Boolean);
  }, [liveProduct]);
  const [selectedImage, setSelectedImage] = useState<string>(liveProduct?.image || '');

  // Active colors if configured
  const activeColors = React.useMemo(
    () => (liveProduct?.colors || []).filter(c => c.isActive !== false),
    [liveProduct?.colors]
  );

  // Selected variations
  const [selectedColor, setSelectedColor] = useState<ProductColor | undefined>(() => {
    const firstAvailable = activeColors.find(c => c.stock > 0);
    return firstAvailable || activeColors[0];
  });
  const [selectedSize, setSelectedSize] = useState<ProductSize | undefined>(
    liveProduct?.sizes && liveProduct.sizes.length > 0 ? liveProduct.sizes[0] : undefined
  );
  const [selectedAddons, setSelectedAddons] = useState<ProductAddon[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [giftCardMessage, setGiftCardMessage] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [addedSuccess, setAddedSuccess] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareItemTarget | null>(null);

  const availableStock = selectedColor
    ? selectedColor.stock
    : activeColors.length > 0
    ? 0
    : (liveProduct?.stock || 0);

  const { currentPrice: liveSharePrice } = liveProduct
    ? resolveCurrentProductPrice(liveProduct)
    : { currentPrice: 0 };
  const permanentProductUrl = liveProduct
    ? getPermanentProductUrl(liveProduct.id, settings.publicSiteUrl)
    : '';
  const productSharePayload = buildShareMessage({
    type: 'product',
    name: liveProduct?.name || '',
    shortDescription: liveProduct?.description || '',
    currentPrice: liveSharePrice,
    url: permanentProductUrl,
    language
  });

  const handleOpenShareModal = () => {
    if (!liveProduct) return;
    setShareTarget({
      type: 'product',
      id: liveProduct.id,
      name: liveProduct.name,
      description: liveProduct.description,
      currentPrice: liveSharePrice,
      imageUrl: liveProduct.image
    });
  };

  // Review Form State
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
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
    reviewerName?: string;
  } | null>(null);

  const reviewPreviewsRef = useRef<ReviewPhotoPreview[]>([]);
  reviewPreviewsRef.current = reviewPreviews;

  useEffect(() => {
    return () => {
      reviewPreviewsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  // Reset variation & review state when product changes
  useEffect(() => {
    if (!liveProduct) return;
    setSelectedImage(liveProduct.image);
    const nextColors = (liveProduct.colors || []).filter(c => c.isActive !== false);
    const firstAvailColor = nextColors.find(c => c.stock > 0) || nextColors[0];
    setSelectedColor(firstAvailColor);
    setSelectedSize(liveProduct.sizes && liveProduct.sizes.length > 0 ? liveProduct.sizes[0] : undefined);
    setSelectedAddons([]);
    setQuantity(1);
    setShareTarget(null);
    setGiftCardMessage('');
    setRecipientName('');
    setActiveTab('details');
    setReviewError(null);
    setReviewSubmitSuccess(false);
    setSelectedRatingFilter('all');
    setReviewSortBy('newest');
    setLightboxState(null);
    setReviewPreviews((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setSelectedReviewFiles([]);
  }, [liveProductId]);

  // Clamp quantity when available stock changes
  useEffect(() => {
    if (availableStock > 0 && quantity > availableStock) {
      setQuantity(availableStock);
    }
  }, [availableStock, quantity]);

  // Complementary suggested items (Cross-sell: chocolates, balloons, teddy, complementary gifts)
  const [addedCompId, setAddedCompId] = useState<string | null>(null);
  const suggestedComplementaryProducts = React.useMemo(() => {
    if (!liveProduct) return [];
    return visibleProducts
      .filter(p => 
        p.id !== liveProduct.id && 
        p.stock > 0 &&
        (!p.colors || p.colors.length === 0) &&
        (p.category === 'chocolates-treats' || p.category === 'balloons-party' || p.category === 'occasions-gifts' || p.category === liveProduct.category)
      )
      .slice(0, 2);
  }, [visibleProducts, liveProduct]);

  const handleAddComplementary = (compProduct: Product) => {
    addToCart(compProduct, 1);
    setAddedCompId(compProduct.id);
    setTimeout(() => setAddedCompId(null), 2500);
  };

  // Filtered & sorted reviews (strictly approved public reviews)
  const displayedReviews = React.useMemo(() => {
    const filtered =
      selectedRatingFilter === 'all'
        ? productReviews
        : productReviews.filter((r) => r.rating === selectedRatingFilter);
    return sortProductReviews(filtered, reviewSortBy);
  }, [productReviews, selectedRatingFilter, reviewSortBy]);

  // Authenticated customer's own private pending/rejected reviews for this product
  const myPrivateReviews = React.useMemo(() => {
    if (!currentUser || !liveProductId) return [];
    return reviews.filter(
      (r) =>
        r.productId === liveProductId &&
        r.userId === currentUser.uid &&
        r.status !== 'approved'
    );
  }, [reviews, currentUser, liveProductId]);

  // Pre-fill user name if logged in
  useEffect(() => {
    if (userProfile?.displayName) {
      setUserNameInput(userProfile.displayName);
    } else if (currentUser?.displayName) {
      setUserNameInput(currentUser.displayName);
    }
  }, [userProfile, currentUser]);

  // Non-blocking customer self-verification check for verified purchase eligibility badge
  useEffect(() => {
    let cancelled = false;
    if (!currentUser || !liveProductId || activeTab !== 'reviews') {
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
  }, [currentUser, liveProductId, activeTab, verifyMyProductPurchase]);

  if (!liveProduct) return null;

  // Dynamic price calculation with active discount validation & schedule check
  const resolvedDiscount = resolveProductDiscount(liveProduct);
  const basePrice = resolvedDiscount.currentPrice;
  const sizeDelta = selectedSize?.priceDelta || 0;
  const addonsTotal = selectedAddons.reduce((sum, item) => sum + item.price, 0);
  const unitPrice = roundCurrency(basePrice + sizeDelta + addonsTotal);
  const totalPrice = roundCurrency(unitPrice * quantity);

  // Toggle addons
  const handleToggleAddon = (addon: ProductAddon) => {
    setSelectedAddons(prev => 
      prev.some(a => a.id === addon.id)
        ? prev.filter(a => a.id !== addon.id)
        : [...prev, addon]
    );
  };

  const handleAddToCart = () => {
    if (availableStock <= 0) return;
    const fullCardText = giftCardMessage.trim() 
      ? `${recipientName ? `إلى: ${recipientName}\n` : ''}${giftCardMessage}`
      : undefined;

    addToCart(liveProduct, Math.min(quantity, availableStock), selectedSize, selectedAddons, fullCardText, selectedColor);
    setAddedSuccess(true);
    setTimeout(() => {
      setAddedSuccess(false);
    }, 2500);
  };

  const handleOpenReviewsTabAndFocusForm = () => {
    setActiveTab('reviews');
    setTimeout(() => {
      reviewFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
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
      setReviewError(`يمكنك إرفاق ${REVIEW_MAX_IMAGES} صور كحد أقصى في التقييم الواحد.`);
      return;
    }

    const candidates = inputFiles.slice(0, remainingSlots);
    const validFiles: File[] = [];
    const newPreviews: ReviewPhotoPreview[] = [];

    for (const file of candidates) {
      const check = await validateReviewImageFile(file);
      if (!check.valid) {
        setReviewError(check.error || 'ملف الصورة غير صالح.');
        continue;
      }
      validFiles.push(file);
      newPreviews.push({
        file,
        previewUrl: URL.createObjectURL(file)
      });
    }

    if (inputFiles.length > remainingSlots) {
      setReviewError(`تم اختيار أول ${remainingSlots} صور فقط؛ الحد الأقصى هو ${REVIEW_MAX_IMAGES} صور للتقييم.`);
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
      setReviewError(err?.message || 'تعذر تسجيل الدخول عبر Google حالياً.');
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  // Submit new review
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmittingReview) return;
    setReviewError(null);
    setReviewSubmitSuccess(false);

    if (!currentUser) {
      setReviewError('يرجى تسجيل الدخول بحساب Google أولاً لإرسال التقييم وحفظ صورك بأمان.');
      return;
    }

    const cleanName = userNameInput.trim();
    if (!cleanName || cleanName.length < 2) {
      setReviewError('يرجى كتابة اسمك الكريم (حرفان على الأقل) لإتمام التقييم.');
      return;
    }

    const cleanComment = commentInput.trim();
    const submissionKey = `${liveProduct.id}:${currentUser.uid}:${ratingInput}:${cleanComment.slice(0, 32)}:${selectedReviewFiles.map(f => f.name).join(',')}`;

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
        setReviewError('صلاحيات قواعد الأمان في Firebase لم تُفعّل بعد لحفظ التقييمات الجديدة أو الصور، يرجى المحاولة لاحقاً.');
      } else {
        setReviewError(err?.message || 'تعذر إرسال التقييم حالياً، يرجى المحاولة مرة أخرى.');
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmittingReview(false);
    }
  };

  // Calculate real approved average rating (ZERO fake 5.0 fallback)
  const reviewStats = computeApprovedProductReviewStats(reviews, liveProduct.id);
  const totalReviewsCount =
    reviewStats.totalCount > 0 ? reviewStats.totalCount : (liveProduct.reviewsCount || 0);
  const avgRatingNumber =
    reviewStats.totalCount > 0
      ? reviewStats.averageRating
      : (totalReviewsCount > 0 ? Number(liveProduct.rating || 0) : 0);
  const ratingCounts = reviewStats.distribution;

  const activeStarCount = hoverRating > 0 ? hoverRating : ratingInput;
  const activeRatingLabel = `${'⭐'.repeat(activeStarCount)} ${getRatingDescriptionAr(activeStarCount)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-xs overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-[#F8DDE6] overflow-hidden my-8 max-h-[92vh] flex flex-col md:flex-row">
        
        {/* Action Buttons: Close & Share */}
        <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
          {/* Share Product Button */}
          <button
            type="button"
            onClick={handleOpenShareModal}
            className="w-10 h-10 rounded-full bg-white/95 text-[#AD647D] hover:bg-[#FFF0F4] border border-[#F8DDE6] transition flex items-center justify-center shadow-md cursor-pointer group"
            title="مشاركة المنتج أو تحميل رمز QR"
            aria-label="مشاركة المنتج"
          >
            <Share2 className="w-4 h-4 group-hover:scale-110 transition-transform" />
          </button>

          {/* Close Button */}
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/95 text-[#AD647D] hover:bg-[#F8DDE6] border border-[#F8DDE6] transition flex items-center justify-center shadow-md cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Left Column: Image Gallery & Badges */}
        <div className="w-full md:w-1/2 bg-[#FFF9FA] p-5 sm:p-6 flex flex-col justify-between relative border-b md:border-b-0 md:border-l border-[#F8DDE6]">
          <div>
            <div className="relative aspect-4/5 rounded-2xl overflow-hidden shadow-xs border border-[#F8DDE6] bg-white">
              {selectedImage ? (
                <img
                  src={selectedImage}
                  alt={liveProduct.name}
                  className="w-full h-full object-cover transition-all duration-500"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#FFF5F8] via-[#FDF0F4] to-[#FCE6EE] select-none">
                  <div className="w-16 h-16 rounded-2xl bg-white/90 shadow-xs flex items-center justify-center mb-3 text-[#C9A46A] border border-pink-100">
                    <Sparkles className="w-8 h-8" />
                  </div>
                  <span className="font-extrabold text-[#4A2030] text-sm mb-1">{liveProduct.name}</span>
                  <span className="text-xs text-[#AD647D] bg-white/80 px-3 py-1 rounded-full border border-pink-100 shadow-2xs font-medium">
                    بانتظار إضافة الصورة
                  </span>
                </div>
              )}

              {/* Floating Badges */}
              <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10 items-end">
                <span className="bg-[#AD647D] text-white text-xs font-bold px-3 py-1 rounded-full shadow-md">
                  {liveProduct.flowerType === 'natural' 
                    ? '🌸 ورود طبيعية هولندية قطف يومي' 
                    : liveProduct.flowerType === 'artificial'
                    ? '✨ ورود صناعية فاخرة دائمة'
                    : '🌿 تشكيلة مختارة فاخرة'}
                </span>

                {resolvedDiscount.hasDiscount && (
                  <span className="bg-[#A63A50] text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-md">
                    خصم {resolvedDiscount.discountPercent}%
                  </span>
                )}

                {liveProduct.isBestSeller && (
                  <span className="bg-gradient-to-r from-[#C9A46A] to-[#DFBA80] text-white text-xs font-bold px-2.5 py-0.5 rounded-full shadow-md flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> الأكثر طلباً
                  </span>
                )}
              </div>

              {/* In Wishlist Indicator */}
              <button
                onClick={() => toggleWishlist(liveProduct.id)}
                className="absolute bottom-3 left-3 w-10 h-10 rounded-full bg-white/90 shadow-md flex items-center justify-center text-[#AD647D] hover:text-rose-500 transition cursor-pointer"
                aria-label="إضافة للمفضلة"
              >
                <Heart className={`w-5 h-5 ${isInWishlist(liveProduct.id) ? 'fill-rose-500 text-rose-500' : ''}`} />
              </button>
            </div>

            {/* Thumbnail Strip if multiple images exist */}
            {galleryImages.length > 1 && (
              <div className="flex items-center gap-2 mt-3 overflow-x-auto pb-1 no-scrollbar">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImage(imgUrl)}
                    className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                      selectedImage === imgUrl ? 'border-[#AD647D] ring-2 ring-[#AD647D]/30 scale-105' : 'border-[#F8DDE6] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={imgUrl} alt={`${liveProduct.name} ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {/* Quick Average Review Summary on image column */}
            <div className="p-3 bg-white rounded-2xl border border-[#F8DDE6] flex items-center justify-between shadow-2xs">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 text-[#C9A46A]">
                  <Star className={`w-4 h-4 ${totalReviewsCount > 0 ? 'fill-[#C9A46A]' : ''}`} />
                  <span className="text-sm font-black text-[#2D141E] tabular-nums">
                    {totalReviewsCount > 0 ? avgRatingNumber.toFixed(1) : '0.0'}
                  </span>
                </div>
                <span className="text-xs text-[#5D2B3D]/70 font-medium">
                  {totalReviewsCount > 0 ? `تقييم العملاء (${totalReviewsCount})` : 'لا توجد تقييمات معتمدة بعد'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenReviewsTabAndFocusForm}
                className="text-xs font-bold text-[#AD647D] hover:underline cursor-pointer"
              >
                {totalReviewsCount > 0 ? 'عرض الآراء' : 'قيّم تجربتك'}
              </button>
            </div>

            {/* Guarantee Badges */}
            <div className="grid grid-cols-2 gap-2 text-[11px] text-[#5D2B3D]">
              <div className="p-2.5 rounded-xl bg-white border border-[#F8DDE6] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#AD647D] shrink-0" />
                <span>تجهيز وتوصيل مجدول (2 - 5 أيام) بمكة</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#F8DDE6] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C9A46A] shrink-0" />
                <span>ضمان نضارة الزهور 100%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Tab Navigation & Content */}
        <div className="w-full md:w-1/2 p-4 sm:p-6 overflow-y-auto flex flex-col justify-between space-y-5 min-w-0">
          
          <div>
            {/* Header info */}
            <div className="flex items-center justify-between text-xs text-[#C9A46A] font-semibold">
              <span>{liveProduct.categoryName || 'فلورا فاتن'}</span>
              
              {/* Clickable Star Rating that switches to reviews */}
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'reviews' ? 'details' : 'reviews')}
                className="flex items-center gap-1.5 bg-[#FFF0F4] hover:bg-[#F8DDE6] px-2.5 py-1 rounded-xl text-[#AD647D] transition cursor-pointer"
              >
                <Star className={`w-3.5 h-3.5 text-[#C9A46A] ${totalReviewsCount > 0 ? 'fill-[#C9A46A]' : ''}`} />
                <span className="font-bold tabular-nums">
                  {totalReviewsCount > 0 ? avgRatingNumber.toFixed(1) : '0.0'}
                </span>
                <span className="text-[10px] text-[#5D2B3D]/70 font-normal tabular-nums">
                  ({totalReviewsCount} تقييم)
                </span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 mt-1 flex-wrap">
              <h2 className="text-xl font-bold text-[#2D141E] font-serif-lux flex-1 min-w-[200px]">
                {liveProduct.name}
              </h2>

              {/* Share Actions Strip */}
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={productSharePayload.whatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 transition"
                  title="مشاركة عبر الواتساب"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                  <span>واتساب</span>
                </a>

                <button
                  type="button"
                  onClick={handleOpenShareModal}
                  className="px-2.5 py-1 rounded-full bg-[#FFF0F4] text-[#AD647D] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                  title="مشاركة الرابط أو عرض رمز QR"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <QrCode className="w-3 h-3 text-[#C9A46A]" />
                  <span>مشاركة و QR</span>
                </button>
              </div>
            </div>

            {/* Navigation Tabs (Details vs Reviews) */}
            <div className="flex border-b border-[#F8DDE6] mt-4 gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className={`pb-2 px-3 text-xs font-bold transition flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  activeTab === 'details'
                    ? 'border-[#AD647D] text-[#AD647D]'
                    : 'border-transparent text-gray-500 hover:text-[#4A2030]'
                }`}
              >
                <Flower2 className="w-3.5 h-3.5" />
                <span>تفاصيل الباقة وتخصيصها</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('reviews')}
                className={`pb-2 px-3 text-xs font-bold transition flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  activeTab === 'reviews'
                    ? 'border-[#AD647D] text-[#AD647D]'
                    : 'border-transparent text-gray-500 hover:text-[#4A2030]'
                }`}
              >
                <Star className="w-3.5 h-3.5 fill-current" />
                <span>التقييمات والآراء</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  activeTab === 'reviews' ? 'bg-[#AD647D] text-white' : 'bg-gray-100 text-gray-600'
                }`}>
                  {totalReviewsCount}
                </span>
              </button>
            </div>

            {/* TAB 1: PRODUCT DETAILS & CUSTOMIZATION */}
            {activeTab === 'details' && (
              <div className="mt-4 space-y-5 animate-fadeIn">
                {/* Product Description */}
                <p className="text-xs sm:text-sm text-[#5D2B3D]/85 leading-relaxed">
                  {liveProduct.description}
                </p>

                {/* Pricing & Stock Status Banner */}
                <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="text-[10px] text-gray-500 font-bold block">السعر الأساسي للباقة</span>
                    <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                      <span className="text-xl sm:text-2xl font-black text-[#AD647D]">
                        {resolvedDiscount.currentPrice}
                      </span>
                      <span className="text-xs font-bold text-[#AD647D]">ر.س</span>
                      {resolvedDiscount.hasDiscount && resolvedDiscount.originalPrice !== null && (
                        <span className="text-xs sm:text-sm text-gray-400 line-through mr-1">
                          {resolvedDiscount.originalPrice} ر.س
                        </span>
                      )}
                    </div>
                    {resolvedDiscount.hasDiscount && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="bg-[#A63A50] text-white text-[10px] font-black px-2 py-0.5 rounded-full">
                          خصم {resolvedDiscount.discountPercent}%
                        </span>
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          وفّري {resolvedDiscount.savingsAmount} ر.س
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="text-left">
                    {availableStock > 0 ? (
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/60 inline-flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>متوفر ({availableStock} قطعة)</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200/60">
                        نفدت الكمية حالياً
                      </span>
                    )}
                  </div>
                </div>

                {/* Color Selection */}
                {activeColors.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-[#AD647D] mb-2 flex items-center justify-between">
                      <span>اختر اللون المفضل:</span>
                      <span className="text-[11px] text-[#C9A46A] font-semibold">
                        {selectedColor ? selectedColor.name : 'يرجى تحديد اللون'}
                      </span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {activeColors.map((c) => {
                        const isSelected = selectedColor?.id === c.id;
                        const isOut = c.stock <= 0;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            disabled={isOut}
                            onClick={() => setSelectedColor(c)}
                            className={`px-3 py-2 rounded-2xl border text-xs flex items-center gap-2 transition cursor-pointer ${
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
                            <span>{c.name}</span>
                            <span className={`text-[10px] ${isOut ? 'text-rose-500' : 'text-gray-400'}`}>
                              {isOut ? '(نفد)' : `(${c.stock})`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sizes Selection */}
                {liveProduct.sizes && liveProduct.sizes.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-[#AD647D] mb-2 flex items-center justify-between">
                      <span>اختر حجم الباقة أو التنسيق:</span>
                      <span className="text-[11px] text-[#C9A46A] font-semibold">
                        {selectedSize ? selectedSize.name : 'الحجم الافتراضي'}
                      </span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {liveProduct.sizes.map((s) => {
                        const isSelected = selectedSize?.id === s.id;
                        const sizeTotalPrice = basePrice + s.priceDelta;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setSelectedSize(s)}
                            className={`p-3 rounded-2xl border text-xs text-right transition-all flex flex-col justify-between gap-1 cursor-pointer ${
                              isSelected
                                ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-xs ring-2 ring-[#AD647D]/20'
                                : 'border-[#F8DDE6] hover:bg-pink-50/40 text-[#4A2030]'
                            }`}
                          >
                            <div className="flex items-center justify-between w-full">
                              <span className="font-bold">{s.name}</span>
                              <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                isSelected ? 'border-[#AD647D] bg-[#AD647D] text-white' : 'border-gray-300'
                              }`}>
                                {isSelected && <Check className="w-2.5 h-2.5" />}
                              </div>
                            </div>
                            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-pink-100/50">
                              <span className="text-gray-500 font-normal">
                                {s.priceDelta > 0 ? `+${s.priceDelta} ر.س` : 'بدون زيادة'}
                              </span>
                              <span className="font-black text-[#AD647D]">
                                {sizeTotalPrice} ر.س
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Addons Selection */}
                {liveProduct.addons && liveProduct.addons.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-[#AD647D] mb-2 flex items-center justify-between">
                      <span>إضافات فاخرة وتوزيعات مع الباقة:</span>
                      <span className="text-[10px] text-gray-500 font-normal">
                        {selectedAddons.length > 0 ? `تم تحديد (${selectedAddons.length})` : 'اختياري'}
                      </span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {liveProduct.addons.map((addon) => {
                        const isChecked = selectedAddons.some(a => a.id === addon.id);
                        return (
                          <div
                            key={addon.id}
                            onClick={() => handleToggleAddon(addon)}
                            className={`p-2.5 rounded-2xl border text-xs flex items-center justify-between cursor-pointer transition-all ${
                              isChecked
                                ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-2xs'
                                : 'border-[#F8DDE6] hover:bg-[#FFF9FA] text-[#4A2030]'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <div className={`w-5 h-5 rounded-lg flex items-center justify-center border transition ${
                                isChecked ? 'bg-[#AD647D] border-[#AD647D] text-white' : 'border-gray-300 bg-white'
                              }`}>
                                {isChecked && <Check className="w-3.5 h-3.5" />}
                              </div>
                              <span className="text-xs">{addon.icon || '🎁'} {addon.name}</span>
                            </div>
                            <span className="font-black text-[#C9A46A] text-[11px] shrink-0">
                              +{addon.price} ر.س
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Gift Card Message Section */}
                <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                    <div className="flex items-center gap-1.5">
                      <Gift className="w-4 h-4 text-[#C9A46A]" />
                      <span>رسالة كرت الإهداء (مجاناً بختم شمعي أنيق):</span>
                    </div>
                    <span className="text-[10px] text-[#C9A46A] font-normal">هدية مجانية ⚜️</span>
                  </div>

                  <input
                    type="text"
                    placeholder="اسم المستلم (مثال: نورة، أمي الغالية، عروستنا...)"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D] transition shadow-2xs"
                  />

                  <textarea
                    rows={2}
                    placeholder="اكتب عبارة الإهداء من القلب..."
                    value={giftCardMessage}
                    onChange={(e) => setGiftCardMessage(e.target.value)}
                    className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D] transition resize-none shadow-2xs"
                  />

                  {/* Wax Seal Card Preview */}
                  {giftCardMessage.trim() && (
                    <div className="p-3.5 bg-gradient-to-br from-[#FFFDFD] to-[#FFF5F7] rounded-xl border border-dashed border-[#C9A46A] text-center font-serif-lux text-xs relative shadow-xs animate-fadeIn">
                      <div className="text-[10px] text-[#C9A46A] font-bold tracking-widest uppercase mb-1">
                        ⚜️ كرت الإهداء الملكي المختوم ⚜️
                      </div>
                      {recipientName && (
                        <div className="font-bold text-[#AD647D] mb-1">إلى / {recipientName}</div>
                      )}
                      <p className="italic text-[#4A2030] leading-relaxed font-medium">"{giftCardMessage}"</p>
                      <div className="text-[9px] text-[#AD647D]/60 mt-1 font-sans">
                        مختوم يدوياً بالشمع الوردي الفاخر مع باقتك 💌
                      </div>
                    </div>
                  )}
                </div>

                {/* Calculation Transparency Breakdown Box */}
                <div className="p-3 bg-white rounded-2xl border border-[#F8DDE6] text-xs space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between text-gray-500 text-[11px]">
                    <span>سعر الباقة الأساسي:</span>
                    <div className="flex items-center gap-1.5">
                      {resolvedDiscount.hasDiscount && resolvedDiscount.originalPrice !== null && (
                        <span className="text-[10px] text-gray-400 line-through">
                          {resolvedDiscount.originalPrice} ر.س
                        </span>
                      )}
                      <span className="font-bold text-[#2D141E]">{basePrice} ر.س</span>
                    </div>
                  </div>
                  {resolvedDiscount.hasDiscount && (
                    <div className="flex items-center justify-between text-emerald-700 text-[11px] font-bold">
                      <span>التوفير من العرض (خصم {resolvedDiscount.discountPercent}%):</span>
                      <span>-{resolvedDiscount.savingsAmount} ر.س</span>
                    </div>
                  )}
                  {selectedSize && selectedSize.priceDelta > 0 && (
                    <div className="flex items-center justify-between text-gray-500 text-[11px]">
                      <span>فرق حجم الباقة ({selectedSize.name}):</span>
                      <span className="font-bold text-[#C9A46A]">+{selectedSize.priceDelta} ر.س</span>
                    </div>
                  )}
                  {selectedAddons.length > 0 && (
                    <div className="flex items-center justify-between text-gray-500 text-[11px]">
                      <span>الإضافات الفاخرة ({selectedAddons.length}):</span>
                      <span className="font-bold text-[#C9A46A]">+{addonsTotal} ر.س</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[#AD647D] font-bold pt-1.5 border-t border-[#F8DDE6]/60">
                    <span>سعر الباقة المفردة بالتخصيص:</span>
                    <span>{unitPrice} ر.س</span>
                  </div>
                </div>

                {/* SUGGESTED COMPLEMENTARY PRODUCTS (Chocolates, Balloons, Vases, Gift Sets) */}
                {suggestedComplementaryProducts.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-pink-100">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#AD647D] flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5 text-[#C9A46A]" />
                        <span>منتجات مكملة ومقترحة مع هذه الباقة:</span>
                      </span>
                      <span className="text-[10px] text-gray-400">إضافة فورية للسلة</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {suggestedComplementaryProducts.map((comp) => {
                        const isAdded = addedCompId === comp.id;
                        const compDiscount = resolveProductDiscount(comp);
                        return (
                          <div 
                            key={comp.id}
                            className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-2.5 flex items-center justify-between gap-2.5 hover:border-[#E7A0B4] transition shadow-2xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {comp.image ? (
                                <img 
                                  src={comp.image} 
                                  alt={comp.name} 
                                  className="w-11 h-11 rounded-xl object-cover shrink-0 border border-pink-100" 
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-xl bg-pink-50 border border-pink-100 shrink-0 flex items-center justify-center text-[#C9A46A]">
                                  <Sparkles className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <h5 className="text-[11px] font-bold text-[#2D141E] truncate">{comp.name}</h5>
                                <div className="flex items-center gap-1 flex-wrap">
                                  <span className="text-[11px] font-black text-[#AD647D]">
                                    {compDiscount.currentPrice} ر.س
                                  </span>
                                  {compDiscount.hasDiscount && compDiscount.originalPrice !== null && (
                                    <>
                                      <span className="text-[10px] text-gray-400 line-through">
                                        {compDiscount.originalPrice} ر.س
                                      </span>
                                      <span className="text-[9px] font-black bg-[#A63A50] text-white px-1.5 py-0.2 rounded-full">
                                        خصم {compDiscount.discountPercent}%
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleAddComplementary(comp)}
                              className={`shrink-0 text-[10px] font-bold px-2.5 py-1.5 rounded-xl transition flex items-center gap-1 cursor-pointer ${
                                isAdded 
                                  ? 'bg-emerald-600 text-white' 
                                  : 'bg-white border border-[#F8DDE6] text-[#AD647D] hover:bg-[#AD647D] hover:text-white'
                              }`}
                            >
                              {isAdded ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>تمت الإضافة!</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  <span>أضف للسلة</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Banner calling customer to reviews */}
                <button
                  type="button"
                  onClick={handleOpenReviewsTabAndFocusForm}
                  className="w-full p-3 bg-gradient-to-r from-pink-50 to-[#FFF9FA] rounded-2xl border border-pink-100 flex items-center justify-between cursor-pointer hover:border-[#E7A0B4] transition text-right"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <Star className={`w-4 h-4 text-[#C9A46A] ${totalReviewsCount > 0 ? 'fill-[#C9A46A]' : ''}`} />
                    <span className="font-bold text-[#2D141E]">
                      {totalReviewsCount > 0
                        ? `تقييم العملاء: ${avgRatingNumber.toFixed(1)} من 5`
                        : 'قيّم تجربتك مع هذه الباقة'}
                    </span>
                    <span className="text-[11px] text-[#5D2B3D]/70 tabular-nums">
                      ({totalReviewsCount} تقييم)
                    </span>
                  </div>
                  <span className="text-xs text-[#AD647D] font-bold">
                    {totalReviewsCount > 0 ? 'قيّم تجربتك أو اقرأ الآراء ←' : 'أضف أول تقييم ←'}
                  </span>
                </button>
              </div>
            )}

            {/* TAB 2: REVIEWS & RATINGS */}
            {activeTab === 'reviews' && (
              <div className="mt-4 space-y-6 animate-fadeIn">
                
                {/* 1. Rating Overview & Breakdown (Real approved ratings only) */}
                <div className="bg-[#FFF9FA] p-4 rounded-2xl border border-[#F8DDE6]">
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {/* Big Score */}
                    <div className="text-center sm:text-right shrink-0">
                      <div className="text-3xl sm:text-4xl font-black text-[#2D141E] flex items-center justify-center sm:justify-start gap-1 font-serif-lux tabular-nums">
                        <span>{avgRatingNumber.toFixed(1)}</span>
                        <span className="text-sm font-medium text-[#5D2B3D]/60">/ 5</span>
                      </div>
                      <div className="flex items-center justify-center sm:justify-start gap-1 my-1">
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
                          ? `بناءً على ${totalReviewsCount} تقييم معتمد`
                          : 'لا توجد تقييمات معتمدة بعد'}
                      </span>
                    </div>

                    {/* Honest Breakdown Bars */}
                    <div className="flex-1 w-full space-y-1.5 border-t sm:border-t-0 sm:border-r border-[#F8DDE6] pt-3 sm:pt-0 sm:pr-4">
                      {[5, 4, 3, 2, 1].map((stars) => {
                        const count = ratingCounts[stars as keyof typeof ratingCounts] || 0;
                        const pct = reviewStats.totalCount > 0
                          ? Math.round((count / reviewStats.totalCount) * 100)
                          : 0;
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
                            <span className="w-8 text-left text-gray-400 text-[10px] tabular-nums">{pct}%</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Private notice for current user's own pending/rejected submissions */}
                {myPrivateReviews.length > 0 && (
                  <div className="space-y-2">
                    {myPrivateReviews.map((myRev) => (
                      <div
                        key={`own-priv-${myRev.id}`}
                        className={`p-3 rounded-2xl border text-xs flex items-start gap-2.5 ${
                          myRev.status === 'rejected'
                            ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                            : 'bg-amber-50/80 border-amber-200 text-amber-900'
                        }`}
                      >
                        <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="font-bold">
                            {myRev.status === 'rejected'
                              ? 'تقييمك السابق لم يُعتمد للنشر العام'
                              : `تقييمك (${myRev.rating} نجوم) بانتظار مراجعة واعتماد الإدارة`}
                          </div>
                          {myRev.moderationNote && (
                            <p className="text-[11px] opacity-85">ملاحظة الإدارة: {myRev.moderationNote}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 2. Add New Review Form («قيّم تجربتك») */}
                <form 
                  ref={reviewFormRef}
                  onSubmit={handleReviewSubmit}
                  className="bg-white p-4 sm:p-5 rounded-2xl border border-[#F8DDE6] shadow-2xs space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-pink-100 pb-2.5">
                    <div className="flex items-center gap-2 text-sm font-black text-[#AD647D] font-serif-lux">
                      <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                      <h3>قيّم تجربتك</h3>
                    </div>
                    <span className="text-[10px] text-[#5D2B3D]/70 font-semibold">
                      يُراجع من الإدارة قبل النشر
                    </span>
                  </div>

                  {/* Sign-In Prompt if guest */}
                  {!currentUser && (
                    <div className="p-3 rounded-xl bg-[#FFF9FA] border border-[#F8DDE6] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 text-xs text-[#4A2030]">
                        <Lock className="w-4 h-4 text-[#AD647D] shrink-0" />
                        <span>للحفاظ على مصداقية التقييمات والصور، سجّل الدخول لإرسال تقييمك.</span>
                      </div>
                      <button
                        type="button"
                        disabled={isGoogleSigningIn}
                        onClick={handleInlineGoogleLogin}
                        className="px-3 py-1.5 rounded-xl bg-white border border-[#AD647D]/30 hover:bg-[#FFF0F4] text-[#AD647D] text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {isGoogleSigningIn ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول بـ Google'}
                      </button>
                    </div>
                  )}

                  {currentUser && hasCompletedPurchaseForProduct && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>تم التحقق من وجود طلب مكتمل لك لهذا المنتج؛ سيُمنح تقييمك شارة «شراء موثّق» عند الاعتماد.</span>
                    </div>
                  )}

                  {/* Interactive 1-5 Gold Stars Selector */}
                  <div>
                    <label className="block text-xs font-bold text-[#2D141E] mb-2">
                      اختر تقييمك بالنجوم:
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
                              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-transform duration-150 hover:scale-115 active:scale-95 focus:outline-hidden cursor-pointer"
                              aria-label={`${star} نجوم - ${getRatingDescriptionAr(star)}`}
                              aria-pressed={ratingInput === star}
                            >
                              <Star 
                                className={`w-6 h-6 transition-all duration-150 ${
                                  filled
                                    ? 'fill-[#C9A46A] text-[#C9A46A] drop-shadow-2xs' 
                                    : 'text-gray-300'
                                }`} 
                              />
                            </button>
                          );
                        })}
                      </div>

                      <span className="text-xs font-bold text-[#AD647D] bg-[#FFF0F4] px-3 py-1.5 rounded-xl border border-[#F8DDE6] animate-fadeIn">
                        {activeRatingLabel}
                      </span>
                    </div>
                  </div>

                  {/* Customer Name */}
                  <div>
                    <label className="block text-xs font-bold text-[#2D141E] mb-1">
                      اسمك الكريم:
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={userNameInput}
                        onChange={(e) => setUserNameInput(e.target.value)}
                        placeholder="مثال: سارة الشريف"
                        required
                        maxLength={80}
                        className="w-full text-xs bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 pr-8 pl-3 focus:outline-hidden focus:border-[#AD647D] text-[#2D141E]"
                      />
                      <UserIcon className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-3" />
                    </div>
                  </div>

                  {/* Optional Review Comment */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-[#2D141E]">
                        تعليقك عن المنتج:
                      </label>
                      <span className="text-[10px] text-[#5D2B3D]/60 font-medium">اختياري</span>
                    </div>
                    <textarea
                      rows={3}
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      placeholder="شاركنا تجربتك مع جمال الباقة، نضارة الزهور، والتغليف (اختياري)..."
                      maxLength={2000}
                      className="w-full text-xs bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-3 focus:outline-hidden focus:border-[#AD647D] text-[#2D141E] resize-none"
                    />
                  </div>

                  {/* Real Customer Photos Multi-Upload */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#2D141E] flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#AD647D]" />
                        <span>إرفاق صور حقيقية للمنتج (اختياري):</span>
                      </label>
                      <span className="text-[10px] text-[#5D2B3D]/70 tabular-nums">
                        {selectedReviewFiles.length} / {REVIEW_MAX_IMAGES} صور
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
                        className="w-full py-3 px-4 rounded-xl border border-dashed border-[#E7A0B4] bg-[#FFF9FA] hover:bg-[#FFF0F4] text-[#AD647D] text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-4 h-4 text-[#C9A46A]" />
                        <span>اختيار صورة أو عدة صور (JPG, PNG, WebP · حتى 5MB)</span>
                      </button>
                    )}

                    {/* Photo Previews Before Submit */}
                    {reviewPreviews.length > 0 && (
                      <div className="grid grid-cols-4 gap-2 pt-1">
                        {reviewPreviews.map((item, idx) => (
                          <div
                            key={`${item.file.name}-${idx}`}
                            className="relative aspect-square rounded-xl overflow-hidden border border-[#F8DDE6] bg-[#FFF9FA] group"
                          >
                            <img
                              src={item.previewUrl}
                              alt={`معاينة ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveReviewPhoto(idx)}
                              className="absolute top-1 left-1 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center transition cursor-pointer shadow-xs"
                              title="حذف الصورة قبل الإرسال"
                              aria-label="حذف الصورة"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Alerts */}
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
                        شكراً لمشاركتك! تم استلام تقييمك بنجاح، وسيتم عرضه في صفحة المنتج فور مراجعته واعتماده من إدارة فلورا فاتن 🌸
                      </span>
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isSubmittingReview || !currentUser}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] hover:brightness-105 text-white text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-55 disabled:cursor-not-allowed"
                  >
                    {isSubmittingReview ? (
                      <span>جاري رفع الصور وحفظ التقييم...</span>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>إرسال التقييم</span>
                      </>
                    )}
                  </button>
                </form>

                {/* 3. Customer Reviews List with Sort & Star Filter */}
                <div className="space-y-3">
                  <div className="flex flex-col gap-2.5 border-b border-pink-100 pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-[#2D141E] flex items-center gap-1.5">
                        <span>آراء العملاء المعتمدة ({productReviews.length}):</span>
                        {selectedRatingFilter !== 'all' && (
                          <span className="text-[10px] text-[#AD647D] font-medium">
                            (معروض {displayedReviews.length} من أصل {productReviews.length})
                          </span>
                        )}
                      </h4>

                      {/* Sort Controls */}
                      {productReviews.length > 1 && (
                        <div className="flex items-center gap-1 text-[10px]">
                          <ArrowUpDown className="w-3 h-3 text-[#AD647D]" />
                          <button
                            type="button"
                            onClick={() => setReviewSortBy('newest')}
                            className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                              reviewSortBy === 'newest'
                                ? 'bg-[#AD647D] text-white'
                                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
                            }`}
                          >
                            الأحدث أولًا
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewSortBy('highest')}
                            className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                              reviewSortBy === 'highest'
                                ? 'bg-[#AD647D] text-white'
                                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
                            }`}
                          >
                            الأعلى تقييمًا
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Star Filter Buttons (Shows all star counts cleanly, including 1-star) */}
                    {productReviews.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                        <button
                          type="button"
                          onClick={() => setSelectedRatingFilter('all')}
                          className={`px-2.5 py-1 rounded-xl text-[10px] font-bold transition whitespace-nowrap cursor-pointer ${
                            selectedRatingFilter === 'all'
                              ? 'bg-[#AD647D] text-white shadow-2xs'
                              : 'bg-white border border-[#F8DDE6] text-gray-600 hover:bg-pink-50'
                          }`}
                        >
                          الكل ({productReviews.length})
                        </button>
                        {[5, 4, 3, 2, 1].map((starNum) => {
                          const count = ratingCounts[starNum as keyof typeof ratingCounts] || 0;
                          if (count === 0) return null;
                          return (
                            <button
                              key={starNum}
                              type="button"
                              onClick={() => setSelectedRatingFilter(starNum)}
                              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold transition whitespace-nowrap flex items-center gap-0.5 cursor-pointer ${
                                selectedRatingFilter === starNum
                                  ? 'bg-[#AD647D] text-white shadow-2xs'
                                  : 'bg-white border border-[#F8DDE6] text-gray-600 hover:bg-pink-50'
                              }`}
                            >
                              <span>{starNum}</span>
                              <Star className="w-2.5 h-2.5 fill-[#C9A46A] text-[#C9A46A]" />
                              <span>({count})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {productReviews.length === 0 ? (
                    <div className="p-6 text-center bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6] space-y-2">
                      <MessageSquare className="w-8 h-8 text-[#E7A0B4] mx-auto opacity-70" />
                      <p className="text-xs font-bold text-[#2D141E]">
                        لا توجد تقييمات معتمدة بعد لهذه الباقة
                      </p>
                      <p className="text-[11px] text-[#5D2B3D]/70 max-w-xs mx-auto">
                        كن أول عميل يشارك رأيه وتجربته وصوره مع هذه الباقة!
                      </p>
                    </div>
                  ) : displayedReviews.length === 0 ? (
                    <div className="p-6 text-center bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6] space-y-2">
                      <p className="text-xs font-bold text-[#2D141E]">
                        لا توجد تقييمات بدرجة ({selectedRatingFilter} نجوم) حالياً
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectedRatingFilter('all')}
                        className="text-xs text-[#AD647D] font-bold hover:underline cursor-pointer"
                      >
                        عرض جميع التقييمات ({productReviews.length})
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {displayedReviews.map((rev) => {
                        const reviewImages = Array.isArray(rev.images) ? rev.images.filter(Boolean) : [];
                        return (
                          <div 
                            key={rev.id} 
                            className="p-3.5 rounded-2xl bg-white border border-[#F8DDE6] shadow-2xs space-y-2.5"
                          >
                            {/* Review Header (Public safe: NO userEmail or userId exposed) */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] text-[#AD647D] font-bold text-xs flex items-center justify-center shadow-2xs shrink-0">
                                  {rev.userName.charAt(0)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs font-bold text-[#2D141E] truncate">
                                      {rev.userName}
                                    </span>
                                    {rev.verifiedPurchase && (
                                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5">
                                        <Check className="w-2.5 h-2.5" /> شراء موثّق
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-gray-400 flex items-center gap-1 mt-0.5">
                                    <Clock className="w-2.5 h-2.5" />
                                    {new Date(rev.createdAt).toLocaleDateString('ar-SA', {
                                      year: 'numeric',
                                      month: 'short',
                                      day: 'numeric'
                                    })}
                                  </span>
                                </div>
                              </div>

                              {/* Stars */}
                              <div className="flex items-center gap-0.5 shrink-0" title={getRatingDescriptionAr(rev.rating)}>
                                {[1, 2, 3, 4, 5].map((s) => (
                                  <Star 
                                    key={s} 
                                    className={`w-3.5 h-3.5 ${
                                      s <= rev.rating 
                                        ? 'fill-[#C9A46A] text-[#C9A46A]' 
                                        : 'text-gray-200'
                                    }`} 
                                  />
                                ))}
                              </div>
                            </div>

                            {/* Optional Comment Text */}
                            {rev.comment && (
                              <p className="text-xs text-[#4A2030] leading-relaxed pt-1.5 border-t border-pink-50/70">
                                {rev.comment}
                              </p>
                            )}

                            {/* Attached Customer Photos (Zoomable Lightbox) */}
                            {reviewImages.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                {reviewImages.map((imgUrl, imgIdx) => (
                                  <button
                                    key={`${rev.id}-img-${imgIdx}`}
                                    type="button"
                                    onClick={() =>
                                      setLightboxState({
                                        images: reviewImages,
                                        index: imgIdx,
                                        reviewerName: rev.userName
                                      })
                                    }
                                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden border border-[#F8DDE6] hover:border-[#C9A46A] transition hover:scale-105 cursor-zoom-in bg-[#FFF9FA]"
                                    aria-label={`عرض صورة التقييم ${imgIdx + 1}`}
                                  >
                                    <img
                                      src={imgUrl}
                                      alt={`صورة تقييم ${rev.userName} ${imgIdx + 1}`}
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
            )}

          </div>

          {/* Bottom Bar: Quantity, Dynamic Price & Add to Cart */}
          <div className="pt-4 border-t border-[#F8DDE6] space-y-3 bg-white sticky bottom-0 z-10">
            <div className="flex items-center justify-between">
              {/* Quantity Stepper */}
              <div className="flex items-center gap-2 border border-[#F8DDE6] rounded-2xl p-1 bg-[#FFF9FA]">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="w-8 h-8 rounded-xl bg-white text-[#AD647D] hover:bg-[#AD647D] hover:text-white transition flex items-center justify-center cursor-pointer shadow-2xs"
                  aria-label="تقليل الكمية"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-7 text-center text-xs font-black text-[#2D141E]">{quantity}</span>
                <button
                  type="button"
                  disabled={availableStock <= 0 || quantity >= availableStock}
                  onClick={() => setQuantity(Math.min(availableStock || 1, quantity + 1))}
                  className="w-8 h-8 rounded-xl bg-white text-[#AD647D] hover:bg-[#AD647D] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center cursor-pointer shadow-2xs"
                  aria-label="زيادة الكمية"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Live Final Calculated Total Price */}
              <div className="text-left">
                <span className="text-[10px] text-gray-500 font-medium block">
                  {quantity > 1 ? `الإجمالي لـ ${quantity} قطع` : 'السعر النهائي المحسوب'}
                </span>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-black text-[#AD647D]">{totalPrice}</span>
                  <span className="text-xs font-bold text-[#AD647D]">ر.س</span>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleAddToCart}
                disabled={availableStock <= 0}
                className={`flex-1 py-3.5 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition shadow-md active:scale-95 cursor-pointer ${
                  addedSuccess
                    ? 'bg-emerald-600 text-white animate-pulse'
                    : availableStock <= 0
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                    : 'bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#8C465F] hover:brightness-105 text-white'
                }`}
              >
                {addedSuccess ? (
                  <>
                    <Check className="w-4 h-4 text-white" />
                    <span>تمت الإضافة للسلة بنجاح! 🌸</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>{availableStock <= 0 ? 'نفدت الكمية حالياً' : 'إضافة إلى السلة'}</span>
                  </>
                )}
              </button>

              {addedSuccess && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCart();
                  }}
                  className="py-3.5 px-4 rounded-2xl bg-[#C9A46A] hover:bg-[#B38F56] text-white font-bold text-xs sm:text-sm transition shadow-md cursor-pointer animate-fadeIn shrink-0"
                >
                  عرض السلة
                </button>
              )}
            </div>
          </div>

        </div>

      </div>

      <ShareItemModal item={shareTarget} onClose={() => setShareTarget(null)} />
      {lightboxState && (
        <ReviewImageLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          reviewerName={lightboxState.reviewerName}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
};
