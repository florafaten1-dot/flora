import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut, 
  User,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
  linkWithCredential
} from 'firebase/auth';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  getDocs,
  getDoc,
  query,
  where,
  writeBatch,
  runTransaction,
  deleteField
} from 'firebase/firestore';
import { 
  auth, 
  authPersistenceReady,
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
  db, 
  storage,
  storageRef,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
  googleProvider, 
  SUPER_ADMIN_EMAIL, 
  handleFirestoreError, 
  OperationType 
} from '../lib/firebase';
import type { FloraLoadingPhase } from '../components/common/FloraLoadingScreen';
import { normalizeOptionalSaudiPhone, sanitizeProfileUpdatePayload } from '../lib/authHelpers';
import i18n from '../i18n';
import { buildLocalizedPathname, extractLanguageFromPath } from '../lib/i18nHelpers';
import type { TranslationEntityType } from '../types';
import firebaseConfig from '../../firebase-applet-config.json';
import { 
  Product, 
  ProductColor,
  GiftPackage,
  OccasionInfo,
  PackageContentItem,
  Category, 
  Order, 
  StoreSettings, 
  Coupon, 
  CartItem, 
  UserProfile, 
  UserRole,
  OrderStatus, 
  ProductSize, 
  ProductAddon,
  ProductReview,
  AffiliateProfile,
  PayoutRequest,
  AffiliateTransaction,
  Banner,
  BannerSliderSettings,
  FilterSettings,
  BottomNavSettings,
  SupportSettings,
  SupportTicket,
  SupportTicketStatus,
  SupportMessage,
  SupportInternalNote,
  ReviewAuditLog
} from '../types';
import { 
  STORE_OCCASIONS,
  INITIAL_CATEGORIES, 
  INITIAL_SETTINGS, 
  DEFAULT_ANNOUNCEMENT_SETTINGS,
  INITIAL_BANNERS,
  DEFAULT_BANNER_SLIDER_SETTINGS,
  DEFAULT_FILTER_SETTINGS,
  DEFAULT_BOTTOM_NAV_SETTINGS,
  DEFAULT_SUPPORT_SETTINGS
} from '../lib/initialData';
import { isValidMakkahDeliveryDate } from '../lib/dateUtils';
import { isSafeNavigationUrl, sanitizeSlugId } from '../lib/urlSafety';
import {
  isReviewApproved,
  validateReviewImageFile
} from '../lib/reviewUtils';
import {
  BANNER_MAX_IMAGE_BYTES,
  DEFAULT_MAX_IMAGE_BYTES,
  StoreMediaUploadResult,
  UploadProgressInfo,
  classifyFirebaseStorageError,
  compressImageToSafeDataUrlInBrowser,
  uploadStoreMediaAsset
} from '../lib/mediaUpload';
import {
  ReviewWorkflowDeps,
  addProductReviewWorkflow,
  deleteProductReviewWorkflow,
  moderateProductReviewWorkflow,
  uploadReviewImagesWorkflow
} from '../lib/reviewWorkflow';
import {
  buildBannerCreatePayload,
  buildBannerUpdatePayload,
  isBannerActiveAt,
  normalizeBannerDoc
} from '../lib/bannerUtils';
import {
  buildStoreProductDiscountConfig,
  mergePackageCustomizations,
  mergeProductDiscountSchedule,
  resolveProductDiscount,
  resolveSizeOptionDiscount,
  roundCurrency,
  stripUndefinedDeep,
  toLegacyRulesCompatibleProduct,
  validateCustomAddonsInput,
  validateCustomSizesInput,
  validateProductDiscountInput
} from '../lib/discountUtils';

async function blobToBase64Data(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة بيانات الصورة.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function reencodeImageBlobWithoutExif(
  inputBlob: Blob,
  targetMime: 'image/jpeg' | 'image/png' | 'image/webp'
): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return inputBlob;
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(inputBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
          URL.revokeObjectURL(objectUrl);
          resolve(inputBlob);
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(
          (cleanBlob) => {
            URL.revokeObjectURL(objectUrl);
            resolve(cleanBlob && cleanBlob.size > 0 ? cleanBlob : inputBlob);
          },
          targetMime,
          targetMime === 'image/png' ? undefined : 0.92
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(inputBlob);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(inputBlob);
    };
    img.src = objectUrl;
  });
}

interface StoreContextType {
  // Auth
  currentUser: User | null;
  userProfile: UserProfile | null;
  isOwner: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  serverStaffVerified: boolean;
  adminVerifyLoading: boolean;
  adminVerifyError: string | null;
  verifyAdminAccess: (forceTokenRefresh?: boolean) => Promise<boolean>;
  interactiveAuthSeq: number;
  isAffiliate: boolean;
  authLoading: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, pass: string, rememberMe?: boolean) => Promise<void>;
  registerWithEmail: (
    email: string,
    pass: string,
    fullName: string,
    phone?: string
  ) => Promise<{ verificationSent: boolean; welcomeEmailSent: boolean; welcomeEmailQueued: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  sendEmailVerificationLink: () => Promise<void>;
  reloadCurrentUser: () => Promise<boolean>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  changeAccountEmail: (currentPassword: string, newEmail: string) => Promise<void>;
  linkEmailPasswordAccount: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUserProfile: (data: Partial<UserProfile>) => Promise<void>;

  // Users management (for Owner & Admins)
  allUsers: UserProfile[];
  updateUserRole: (uid: string, role: UserRole, status?: 'active' | 'suspended') => Promise<void>;

  // Catalog, Packages, Occasions & Banners
  products: Product[];
  visibleProducts: Product[];
  packages: GiftPackage[];
  visiblePackages: GiftPackage[];
  occasions: OccasionInfo[];
  activeOccasions: OccasionInfo[];
  categories: Category[];
  visibleCategories: Category[];
  filterSettings: FilterSettings;
  bottomNavSettings: BottomNavSettings;
  supportSettings: SupportSettings;
  supportTickets: SupportTicket[];
  banners: Banner[];
  activeBanners: Banner[];
  settings: StoreSettings;
  bannerSliderSettings: BannerSliderSettings;
  addBanner: (bannerData: Omit<Banner, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateBanner: (id: string, updates: Partial<Banner>) => Promise<void>;
  deleteBanner: (id: string) => Promise<void>;
  reorderBanners: (orderedBanners: Banner[]) => Promise<void>;
  uploadBannerImage: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ) => Promise<string>;
  updateBannerSliderSettings: (settings: Partial<BannerSliderSettings>) => Promise<void>;
  updateFilterSettings: (next: FilterSettings) => Promise<void>;
  updateBottomNavSettings: (next: BottomNavSettings) => Promise<void>;
  toggleCategoryVisibility: (categorySlug: string, isVisible: boolean) => Promise<void>;
  reorderCategories: (orderedCategories: Category[]) => Promise<void>;
  reassignProductsCategory: (fromSlug: string, toSlug: string) => Promise<number>;

  // Language & AI Auto-Translation
  language: 'ar' | 'en';
  setLanguage: (lang: 'ar' | 'en') => void;
  toggleLanguage: () => void;
  triggerAutoTranslate: (
    entityType: TranslationEntityType,
    entityId: string,
    opts?: { forceRetranslate?: boolean; forceOverwriteManual?: boolean }
  ) => Promise<{ success: boolean; status?: string; error?: string; deferred?: boolean }>;
  coupons: Coupon[];
  orders: Order[];
  reviews: ProductReview[];
  reviewAuditLogs: ReviewAuditLog[];
  getProductReviews: (productId: string) => ProductReview[];
  verifyMyProductPurchase: (productId: string) => Promise<{ verified: boolean; verifiedOrderId: string | null }>;
  uploadReviewImages: (productId: string, files: File[]) => Promise<string[]>;
  addProductReview: (reviewData: {
    productId: string;
    rating: number;
    comment?: string;
    userName: string;
    images?: string[];
    files?: File[];
    clientSubmissionKey?: string;
  }) => Promise<ProductReview>;
  loadingData: boolean;
  loadingPhase: FloraLoadingPhase;
  packagesLoading: boolean;
  connectionError: string | null;
  retryStoreConnection: () => void;

  // Cart
  cart: CartItem[];
  addToCart: (
    product: Product, 
    quantity?: number, 
    selectedSize?: ProductSize, 
    selectedAddons?: ProductAddon[],
    giftCardMessage?: string,
    selectedColor?: ProductColor
  ) => void;
  addPackageToCart: (
    pkg: GiftPackage,
    quantity?: number,
    giftCardMessage?: string,
    selectedSize?: ProductSize,
    selectedAddons?: ProductAddon[]
  ) => void;
  removeFromCart: (cartItemId: string) => void;
  updateQuantity: (cartItemId: string, quantity: number) => void;
  clearCart: () => void;
  cartTotalCount: number;
  cartSubtotal: number;

  // Wishlist
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;
  clearWishlist: () => Promise<void>;

  // Product Comparison (Max 3 items)
  compareList: string[];
  addToCompare: (productId: string) => { success: boolean; message: string };
  removeFromCompare: (productId: string) => void;
  clearCompare: () => void;
  isInCompare: (productId: string) => boolean;

  // Best Sellers Helper
  getBestSellerProducts: (limit?: number) => Product[];

  // Checkout & Coupon & Affiliation
  appliedCoupon: Coupon | null;
  appliedAffiliate: AffiliateProfile | null;
  activeReferralCode: string | null;
  applyCoupon: (code: string) => Promise<{ success: boolean; message: string }>;
  removeCoupon: () => void;
  createOrder: (orderPayload: Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt'>, customOrderId?: string) => Promise<Order>;
  trackOrder: (orderNumberOrId: string, phone?: string) => Promise<{ order: Order | null; error?: string }>;

  // Affiliate & Creators Program
  affiliates: AffiliateProfile[];
  payouts: PayoutRequest[];
  currentAffiliateProfile: AffiliateProfile | null;
  applyForAffiliate: (application: {
    name: string;
    phone: string;
    socialChannels: string;
    bankName?: string;
    accountHolder?: string;
    iban?: string;
    notes?: string;
  }) => Promise<void>;
  approveAffiliate: (
    affiliateId: string, 
    commissionType: 'percentage' | 'fixed', 
    commissionValue: number, 
    customerDiscountPercent: number, 
    referralCode: string
  ) => Promise<void>;
  rejectAffiliate: (affiliateId: string, notes?: string) => Promise<void>;
  updateAffiliate: (affiliateId: string, updates: Partial<AffiliateProfile>) => Promise<void>;
  requestPayout: (amount: number, bankName: string, accountHolder: string, iban: string) => Promise<void>;
  processPayout: (
    payoutId: string, 
    status: 'approved' | 'paid' | 'rejected', 
    notes?: string, 
    transactionRef?: string
  ) => Promise<void>;

  // Management (Admin)
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  saveProduct: (product: Partial<Product> & { name: string; price: number; category: string }) => Promise<string>;
  toggleProductActive: (productId: string, isActive: boolean) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  savePackage: (pkg: Partial<GiftPackage> & { name: string; price: number; items: PackageContentItem[]; occasionIds: string[] }) => Promise<string>;
  togglePackageActive: (packageId: string, isActive: boolean) => Promise<void>;
  deletePackage: (packageId: string) => Promise<void>;
  reorderPackages: (orderedPackages: GiftPackage[]) => Promise<void>;
  uploadPackageImage: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ) => Promise<string>;
  saveOccasion: (occasion: Partial<OccasionInfo> & { name: string }) => Promise<string>;
  deleteOccasion: (occasionId: string) => Promise<void>;
  saveCategory: (category: Partial<Category> & { name: string; slug: string }) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  saveSettings: (newSettings: StoreSettings) => Promise<void>;
  uploadStoreLogo: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ) => Promise<string>;
  removeStoreLogo: () => Promise<void>;
  saveCoupon: (coupon: Partial<Coupon> & { code: string; discountValue: number }) => Promise<void>;
  deleteCoupon: (couponId: string) => Promise<void>;
  moderateProductReview: (
    reviewId: string,
    status: 'approved' | 'rejected',
    moderationNote?: string
  ) => Promise<void>;
  deleteProductReview: (reviewId: string, reason?: string) => Promise<void>;
  uploadProductImage: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ) => Promise<string>;
  uploadProductVideo: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void }
  ) => Promise<string>;
  uploadCategoryImage: (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ) => Promise<string>;
  clearAllMockImages: () => Promise<{ productsCleaned: number; categoriesCleaned: number; bannersCleaned: number }>;
  resetToInitialData: () => Promise<void>;

  // Customer Support & AI Assistant Management
  updateSupportSettings: (next: SupportSettings) => Promise<void>;
  updateSupportTicketStatus: (ticketId: string, status: SupportTicketStatus) => Promise<void>;
  addSupportInternalNote: (ticketId: string, note: string) => Promise<void>;
  deleteSupportInternalNote: (ticketId: string, noteId: string) => Promise<void>;
  sendCustomerTicketFollowUp: (ticketId: string, message: string) => Promise<void>;
  uploadSupportAttachment: (file: File) => Promise<string>;
}

const StoreContext = createContext<StoreContextType | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Auth State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [serverStaffVerified, setServerStaffVerified] = useState(false);
  const [adminVerifyLoading, setAdminVerifyLoading] = useState(false);
  const [adminVerifyError, setAdminVerifyError] = useState<string | null>(null);
  const [interactiveAuthSeq, setInteractiveAuthSeq] = useState(0);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const verifySeqRef = React.useRef(0);
  const verifyAbortRef = React.useRef<AbortController | null>(null);
  const inFlightVerifyRef = React.useRef<{ uid: string; promise: Promise<boolean> } | null>(null);
  const lastVerifiedUidRef = React.useRef<string | null>(null);
  const profileSyncInFlightRef = React.useRef<{ uid: string; promise: Promise<UserProfile | null> } | null>(null);

  // Firestore Real-time Collections
  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [rawPackages, setRawPackages] = useState<GiftPackage[]>([]);
  const [customOccasions, setCustomOccasions] = useState<OccasionInfo[]>([]);
  const [categories, setCategories] = useState<Category[]>(INITIAL_CATEGORIES);
  const [banners, setBanners] = useState<Banner[]>(INITIAL_BANNERS);
  const [language, setLanguageState] = useState<'ar' | 'en'>(() => {
    try {
      if (typeof window !== 'undefined') {
        const pathLang = extractLanguageFromPath(window.location.pathname).lang;
        if (pathLang === 'en' || pathLang === 'ar') return pathLang;
        const queryLang = new URLSearchParams(window.location.search).get('lang');
        if (queryLang === 'en' || queryLang === 'ar') return queryLang;
      }
      return (localStorage.getItem('flora_lang') as 'ar' | 'en') || 'ar';
    } catch {
      return 'ar';
    }
  });

  useEffect(() => {
    try {
      document.documentElement.dir = language === 'en' ? 'ltr' : 'rtl';
      document.documentElement.lang = language === 'en' ? 'en' : 'ar';
      if (i18n.language !== language) {
        i18n.changeLanguage(language).catch(() => {});
      }
    } catch {}
  }, [language]);

  const setLanguage = useCallback((next: 'ar' | 'en') => {
    setLanguageState(next);
    try {
      localStorage.setItem('flora_lang', next);
      i18n.changeLanguage(next).catch(() => {});
      if (typeof window !== 'undefined') {
        const currentUrl = new URL(window.location.href);
        const isAdminRoute =
          currentUrl.searchParams.get('tab') === 'admin' ||
          currentUrl.pathname.toLowerCase().includes('/admin');
        if (!isAdminRoute) {
          const nextPath =
            next === 'en'
              ? buildLocalizedPathname(currentUrl.pathname, 'en')
              : extractLanguageFromPath(currentUrl.pathname).strippedPath || '/';
          if (nextPath !== currentUrl.pathname) {
            currentUrl.pathname = nextPath;
            window.history.replaceState(window.history.state, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
          }
        }
      }
    } catch {}
  }, []);

  const toggleLanguage = () => {
    const next = language === 'ar' ? 'en' : 'ar';
    setLanguage(next);
  };

  const triggerAutoTranslate = useCallback(
    async (
      entityType: TranslationEntityType,
      entityId: string,
      opts: { forceRetranslate?: boolean; forceOverwriteManual?: boolean } = {}
    ): Promise<{ success: boolean; status?: string; error?: string; deferred?: boolean }> => {
      try {
        if (!auth.currentUser) {
          return { success: false, error: 'يجب تسجيل الدخول بحساب إداري.' };
        }
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch('/api/admin/translate/entity', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({
            entityType,
            entityId,
            forceRetranslate: Boolean(opts.forceRetranslate),
            forceOverwriteManual: Boolean(opts.forceOverwriteManual)
          })
        });
        const data = await res.json().catch(() => ({}));
        return {
          success: Boolean(data?.success),
          status: data?.status,
          error: data?.error,
          deferred: Boolean(data?.deferred)
        };
      } catch (err: any) {
        return { success: false, error: err?.message || 'تعذر الاتصال بخدمة الترجمة.' };
      }
    },
    []
  );
  const [settings, setSettings] = useState<StoreSettings>(INITIAL_SETTINGS);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [firestoreSupportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [fallbackSupportTickets, setFallbackSupportTickets] = useState<SupportTicket[]>([]);
  const supportTickets = useMemo(() => {
    const byId = new Map<string, SupportTicket>();
    for (const t of fallbackSupportTickets) byId.set(t.id, t);
    for (const t of firestoreSupportTickets) byId.set(t.id, t);
    return [...byId.values()].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [firestoreSupportTickets, fallbackSupportTickets]);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewAuditLogs, setReviewAuditLogs] = useState<ReviewAuditLog[]>([]);
  const inFlightReviewKeysRef = React.useRef<Set<string>>(new Set());
  const recentReviewSubmissionsRef = React.useRef<Map<string, number>>(new Map());
  const [affiliates, setAffiliates] = useState<AffiliateProfile[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadingPhase, setLoadingPhase] = useState<FloraLoadingPhase>('connecting');
  const [packagesLoading, setPackagesLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionRetrySeq, setConnectionRetrySeq] = useState(0);
  const hasLoadedCatalogRef = React.useRef(false);
  const initialProductsArrivedRef = React.useRef(false);
  const languageRef = React.useRef<'ar' | 'en'>(language);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const retryStoreConnection = useCallback(() => {
    setConnectionError(null);
    setLoadingPhase(hasLoadedCatalogRef.current ? 'updating' : 'connecting');
    if (!hasLoadedCatalogRef.current) {
      initialProductsArrivedRef.current = false;
      setLoadingData(true);
    }
    setPackagesLoading(true);
    setConnectionRetrySeq((prev) => prev + 1);
  }, []);

  // Automatically resume connection if browser comes back online while waiting for initial load or after error
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      if (!hasLoadedCatalogRef.current || connectionError) {
        setConnectionError(null);
        setLoadingPhase('updating');
        if (!hasLoadedCatalogRef.current) {
          initialProductsArrivedRef.current = false;
          setLoadingData(true);
        }
        setPackagesLoading(true);
        setConnectionRetrySeq((prev) => prev + 1);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [connectionError]);

  // Referral tracking state
  const [activeReferralCode, setActiveReferralCode] = useState<string | null>(() => {
    try {
      return localStorage.getItem('flora_ref') || null;
    } catch {
      return null;
    }
  });
  const [appliedAffiliate, setAppliedAffiliate] = useState<AffiliateProfile | null>(null);

  // Cart & Wishlist
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('florafaten_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [wishlist, setWishlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('florafaten_wishlist');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [compareList, setCompareList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('florafaten_compare');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('florafaten_cart', JSON.stringify(cart));
    } catch (e) {
      console.error(e);
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem('florafaten_wishlist', JSON.stringify(wishlist));
    } catch (e) {
      console.error(e);
    }
  }, [wishlist]);

  useEffect(() => {
    try {
      localStorage.setItem('florafaten_compare', JSON.stringify(compareList));
    } catch (e) {
      console.error(e);
    }
  }, [compareList]);

  // Check URL for referral parameter on mount: ?ref=CODE or ?aff=CODE
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refParam = params.get('ref') || params.get('aff');
      if (refParam) {
        const code = refParam.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!code || code.length < 2) return;
        setActiveReferralCode(code);
        localStorage.setItem('flora_ref', code);
        fetch('/api/affiliates/track-click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code })
        }).catch(() => {});
      }
    } catch (e) {
      console.warn('Referral check error:', e);
    }
  }, []);

  const buildSanitizedUserProfile = (
    user: User,
    base: Partial<UserProfile>,
    roleOverride?: UserRole,
    statusOverride?: 'active' | 'suspended'
  ): UserProfile => {
    const rawWishlist = Array.isArray(base.wishlist) ? base.wishlist.filter((id) => typeof id === 'string').slice(0, 200) : [];
    const safeDisplayName = (base.displayName || user.displayName || 'عميل فلورا فاتن').toString().slice(0, 150);
    const safePhone = (base.phone || user.phoneNumber || '').toString().slice(0, 30);
    const safeEmail = (user.email || base.email || '').toString().slice(0, 200);
    const sanitized: UserProfile = {
      uid: user.uid,
      email: safeEmail,
      displayName: safeDisplayName,
      phone: safePhone,
      role: roleOverride || base.role || 'customer',
      status: statusOverride || base.status || 'active',
      emailVerified: Boolean(user.emailVerified || base.emailVerified),
      wishlist: rawWishlist,
      createdAt: typeof base.createdAt === 'string' && base.createdAt ? base.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (typeof base.marketingOptIn === 'boolean') sanitized.marketingOptIn = base.marketingOptIn;
    if (typeof base.affiliateId === 'string' && base.affiliateId) sanitized.affiliateId = base.affiliateId;
    if (Array.isArray(base.addresses)) sanitized.addresses = base.addresses;
    if (typeof base.defaultAddress === 'string') sanitized.defaultAddress = base.defaultAddress;
    if (typeof base.district === 'string') sanitized.district = base.district;
    if (typeof (base as any).photoURL === 'string') (sanitized as any).photoURL = (base as any).photoURL;
    return sanitized;
  };

  const syncAuthenticatedUserProfile = useCallback(async (user: User): Promise<UserProfile | null> => {
    if (profileSyncInFlightRef.current?.uid === user.uid) {
      return profileSyncInFlightRef.current.promise;
    }

    const syncTask = (async (): Promise<UserProfile | null> => {
      const userDocRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userDocRef);
      const isSuper = Boolean(
        user.emailVerified &&
        user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
      );

      if (snap.exists()) {
        const existing = snap.data() as UserProfile;
        // Sync / merge wishlist between guest and user profile
        if (existing.wishlist && Array.isArray(existing.wishlist)) {
          setWishlist(prev => {
            const merged = Array.from(new Set([...existing.wishlist!, ...prev])).slice(0, 200);
            try {
              localStorage.setItem('florafaten_wishlist', JSON.stringify(merged));
            } catch {}
            if (merged.length !== existing.wishlist!.length) {
              updateDoc(userDocRef, { wishlist: merged, updatedAt: new Date().toISOString() }).catch(console.warn);
            }
            return merged;
          });
        } else {
          setWishlist(prev => {
            const trimmed = prev.slice(0, 200);
            if (trimmed.length > 0) {
              updateDoc(userDocRef, { wishlist: trimmed, updatedAt: new Date().toISOString() }).catch(console.warn);
            }
            return prev;
          });
        }

        if (
          isSuper &&
          (existing.role !== 'owner' || existing.status === 'suspended' || !existing.emailVerified || existing.uid !== user.uid)
        ) {
          const sanitizedOwner = buildSanitizedUserProfile(user, existing, 'owner', 'active');
          await setDoc(userDocRef, sanitizedOwner);
          setUserProfile(sanitizedOwner);
          return sanitizedOwner;
        }

        if (!existing.emailVerified && user.emailVerified) {
          const nextVerified = { ...existing, emailVerified: true, updatedAt: new Date().toISOString() };
          updateDoc(userDocRef, { emailVerified: true, updatedAt: nextVerified.updatedAt }).catch(console.warn);
          setUserProfile(nextVerified);
          return nextVerified;
        }

        const normalizedExisting: UserProfile = { ...existing, uid: existing.uid || user.uid };
        setUserProfile(normalizedExisting);
        return normalizedExisting;
      }

      const currentGuestWishlist = (() => {
        try {
          const s = localStorage.getItem('florafaten_wishlist');
          const parsed = s ? JSON.parse(s) : [];
          return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
        } catch {
          return [];
        }
      })();

      const newProfile = buildSanitizedUserProfile(
        user,
        { wishlist: currentGuestWishlist },
        isSuper ? 'owner' : 'customer',
        'active'
      );
      await setDoc(userDocRef, newProfile);
      setUserProfile(newProfile);
      if (auth.currentUser?.email) {
        auth.currentUser
          .getIdToken()
          .then((idToken) =>
            fetch('/api/email/events/welcome', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({ displayName: newProfile.displayName, language })
            })
          )
          .catch(() => {});
      }
      return newProfile;
    })();

    profileSyncInFlightRef.current = { uid: user.uid, promise: syncTask };
    try {
      return await syncTask;
    } finally {
      if (profileSyncInFlightRef.current?.promise === syncTask) {
        profileSyncInFlightRef.current = null;
      }
    }
  }, [language]);

  // Bounded promise timeout helper to prevent indefinite UI hang
  const withTimeout = useCallback(<T,>(promise: Promise<T>, timeoutMs: number, code: string): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(code)), timeoutMs);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }, []);

  // Firebase Auth listener (Zero waterfall blocking for verified SuperAdmin + hard safety timeout)
  useEffect(() => {
    let mounted = true;
    const authSafetyTimer = setTimeout(() => {
      if (mounted) setAuthLoading(false);
    }, 10000);

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearTimeout(authSafetyTimer);
      if (!mounted) return;
      setCurrentUser(user);
      if (user) {
        const isSuperEmail = Boolean(
          user.emailVerified &&
          user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
        );

        const loadUserProfile = async () => {
          await withTimeout(syncAuthenticatedUserProfile(user), 8000, 'AUTH_PROFILE_TIMEOUT').catch((err) => {
            console.warn('Error loading user profile:', err);
            return null;
          });
        };

        if (isSuperEmail) {
          // Owner email & emailVerified are already known synchronously from Firebase Auth;
          // release authLoading immediately so server verification + auto-redirect begin without Firestore waterfall lag.
          setAuthLoading(false);
          void loadUserProfile();
          return;
        }

        try {
          await loadUserProfile();
        } finally {
          if (mounted) setAuthLoading(false);
        }
      } else {
        verifySeqRef.current += 1;
        verifyAbortRef.current?.abort();
        verifyAbortRef.current = null;
        inFlightVerifyRef.current = null;
        lastVerifiedUidRef.current = null;
        profileSyncInFlightRef.current = null;
        setUserProfile(null);
        setServerStaffVerified(false);
        setAdminVerifyLoading(false);
        setAdminVerifyError(null);
        setAuthLoading(false);
      }
    });

    return () => {
      mounted = false;
      clearTimeout(authSafetyTimer);
      unsubscribe();
    };
  }, [syncAuthenticatedUserProfile, withTimeout]);

  // Real-time Firestore Listeners
  useEffect(() => {
    let unsubs: (() => void)[] = [];
    let isCancelled = false;

    const getConnectionFailureMessage = (isOffline: boolean) => {
      if (languageRef.current === 'en') {
        return isOffline
          ? 'No internet connection detected. Please check your network and press Retry.'
          : 'Unable to reach the Flora Faten cloud database in time. Please check your connection and retry.';
      }
      return isOffline
        ? 'يبدو أنك غير متصل بالإنترنت حالياً. يرجى التحقق من الشبكة ثم الضغط على «إعادة المحاولة».'
        : 'تعذر الاتصال بقاعدة بيانات Flora Faten السحابية في الوقت المتوقع. يرجى الضغط على «إعادة المحاولة».';
    };

    const isInitiallyOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const watchdogMs = isInitiallyOffline ? 3500 : 12000;

    const connectionWatchdog = setTimeout(() => {
      if (isCancelled || initialProductsArrivedRef.current) return;
      if (!hasLoadedCatalogRef.current) {
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        setConnectionError(getConnectionFailureMessage(offlineNow));
      }
      setLoadingData(false);
    }, watchdogMs);

    const markConnectedStoreHydrating = () => {
      if (!initialProductsArrivedRef.current) {
        setLoadingPhase((prev) => (prev === 'updating' ? 'updating' : 'loading_store'));
      }
    };

    const initAndSubscribe = async () => {
      try {
        // 1. Settings
        const settingsRef = doc(db, 'storeSettings', 'general');
        const unsubSettings = onSnapshot(settingsRef, async (docSnap) => {
          markConnectedStoreHydrating();
          if (docSnap.exists()) {
            const data = docSnap.data() as StoreSettings;
            // Build rich announcement settings with backward compatibility
            const announcementSettings = data.announcementSettings || {
              ...DEFAULT_ANNOUNCEMENT_SETTINGS,
              enabled: data.announcementActive !== undefined ? data.announcementActive : DEFAULT_ANNOUNCEMENT_SETTINGS.enabled,
              messages: data.announcementText ? [
                {
                  id: 'ann-init',
                  text: data.announcementText,
                  badge: 'فلورا فاتن',
                  icon: 'sparkles' as const,
                  isActive: true
                },
                ...DEFAULT_ANNOUNCEMENT_SETTINGS.messages.slice(1)
              ] : DEFAULT_ANNOUNCEMENT_SETTINGS.messages
            };

            const mergedFilterSettings: FilterSettings = {
              groups: data.filterSettings?.groups?.length
                ? data.filterSettings.groups
                : DEFAULT_FILTER_SETTINGS.groups,
              sortOptions: data.filterSettings?.sortOptions?.length
                ? data.filterSettings.sortOptions
                : DEFAULT_FILTER_SETTINGS.sortOptions,
              flowerTypes: data.filterSettings?.flowerTypes?.length
                ? data.filterSettings.flowerTypes
                : DEFAULT_FILTER_SETTINGS.flowerTypes,
              hiddenCategorySlugs: Array.isArray(data.filterSettings?.hiddenCategorySlugs)
                ? data.filterSettings.hiddenCategorySlugs
                : []
            };

            const mergedBottomNavSettings: BottomNavSettings = {
              ...DEFAULT_BOTTOM_NAV_SETTINGS,
              ...(data.bottomNavSettings || {}),
              groups: data.bottomNavSettings?.groups?.length
                ? data.bottomNavSettings.groups
                : DEFAULT_BOTTOM_NAV_SETTINGS.groups,
              links: Array.isArray(data.bottomNavSettings?.links)
                ? data.bottomNavSettings.links
                : DEFAULT_BOTTOM_NAV_SETTINGS.links
            };

            const mergedSupportSettings: SupportSettings = {
              ...DEFAULT_SUPPORT_SETTINGS,
              ...(data.supportSettings || {}),
              workingDayIndices:
                Array.isArray(data.supportSettings?.workingDayIndices) && data.supportSettings.workingDayIndices.length > 0
                  ? data.supportSettings.workingDayIndices
                  : DEFAULT_SUPPORT_SETTINGS.workingDayIndices
            };

            const mergedSettings: StoreSettings = {
              ...INITIAL_SETTINGS,
              ...data,
              announcementSettings,
              filterSettings: mergedFilterSettings,
              bottomNavSettings: mergedBottomNavSettings,
              supportSettings: mergedSupportSettings
            };

            setSettings(mergedSettings);
          } else {
            setSettings(INITIAL_SETTINGS);
          }
        }, (err) => console.warn('Settings snapshot:', err));
        unsubs.push(unsubSettings);

        // 2. Categories
        const categoriesRef = collection(db, 'categories');
        const unsubCategories = onSnapshot(categoriesRef, async (querySnap) => {
          markConnectedStoreHydrating();
          if (!querySnap.empty) {
            const catList: Category[] = [];
            querySnap.forEach((d) => {
              const data = d.data() as Category;
              catList.push({ ...data, id: d.id, image: data.image || '' });
            });
            catList.sort((a, b) => (a.order || 0) - (b.order || 0));
            setCategories(catList);
          } else {
            setCategories([]);
          }
        }, (err) => console.warn('Categories snapshot:', err));
        unsubs.push(unsubCategories);

        // 3. Products (Preserve all images without stripping, no mock seeding)
        const productsRef = collection(db, 'products');
        const unsubProducts = onSnapshot(productsRef, async (querySnap) => {
          initialProductsArrivedRef.current = true;
          hasLoadedCatalogRef.current = true;
          clearTimeout(connectionWatchdog);
          setConnectionError(null);
          setLoadingPhase('loading_store');
          if (!querySnap.empty) {
            const prodList: Product[] = [];
            querySnap.forEach((d) => {
              const data = d.data() as Product;
              prodList.push({
                ...data,
                id: d.id,
                image: data.image || '',
                images: data.images || []
              });
            });
            setRawProducts(prodList);
          } else {
            setRawProducts([]);
          }
          setLoadingData(false);
        }, (err) => {
          console.warn('Products snapshot:', err);
          clearTimeout(connectionWatchdog);
          if (!hasLoadedCatalogRef.current) {
            const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
            setConnectionError(getConnectionFailureMessage(offlineNow));
          }
          setLoadingData(false);
        });
        unsubs.push(unsubProducts);

        // 4. Banners collection (Preserve all existing banners and normalize safely)
        const bannersRef = collection(db, 'banners');
        const unsubBanners = onSnapshot(bannersRef, async (querySnap) => {
          if (!querySnap.empty) {
            const bList: Banner[] = [];
            querySnap.forEach((d) => {
              const data = d.data() as Banner;
              bList.push(normalizeBannerDoc(d.id, data));
            });
            bList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            setBanners(bList);
          } else {
            setBanners([]);
          }
        }, (err) => console.warn('Banners snapshot:', err));
        unsubs.push(unsubBanners);

      } catch (err) {
        console.error('Firestore initialization error:', err);
        clearTimeout(connectionWatchdog);
        if (!hasLoadedCatalogRef.current) {
          const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
          setConnectionError(getConnectionFailureMessage(offlineNow));
        }
        setLoadingData(false);
      }
    };

    initAndSubscribe();

    return () => {
      isCancelled = true;
      clearTimeout(connectionWatchdog);
      unsubs.forEach((unsub) => unsub());
    };
  }, [connectionRetrySeq]);

  // Strict Role resolution against Firestore user profile & verified SuperAdmin email
  const isEmailSuperAdmin = Boolean(
    currentUser?.emailVerified &&
    currentUser?.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
  );
  const isSuspendedUser = !isEmailSuperAdmin && userProfile?.status === 'suspended';
  const effectiveProfileRole = userProfile?.role || null;
  const isOwner = !isSuspendedUser && (isEmailSuperAdmin || effectiveProfileRole === 'owner');
  const isAdmin = !isSuspendedUser && (isOwner || effectiveProfileRole === 'admin');
  const isStaff = !isSuspendedUser && (isOwner || isAdmin || effectiveProfileRole === 'employee');

  const verifyAdminAccess = useCallback(async (forceTokenRefresh = false): Promise<boolean> => {
    if (!currentUser) {
      verifySeqRef.current += 1;
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = null;
      inFlightVerifyRef.current = null;
      lastVerifiedUidRef.current = null;
      setServerStaffVerified(false);
      setAdminVerifyLoading(false);
      setAdminVerifyError(null);
      return false;
    }

    if (!forceTokenRefresh && serverStaffVerified && lastVerifiedUidRef.current === currentUser.uid) {
      return true;
    }

    if (!forceTokenRefresh && inFlightVerifyRef.current && inFlightVerifyRef.current.uid === currentUser.uid) {
      return inFlightVerifyRef.current.promise;
    }

    const VERIFY_TIMEOUT_MS = 15_000;
    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    const requestSeq = ++verifySeqRef.current;

    const runVerification = async (): Promise<boolean> => {
      let timedOut = false;
      const deadline = Date.now() + VERIFY_TIMEOUT_MS;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, VERIFY_TIMEOUT_MS);

      setAdminVerifyLoading(true);
      setAdminVerifyError(null);

      try {
        const remainingMs = () => Math.max(500, deadline - Date.now());

        const requestVerify = async (idToken: string) =>
          fetch('/api/admin/verify', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({})
          });

        const abortableDelay = (ms: number) =>
          new Promise<void>((resolve, reject) => {
            if (controller.signal.aborted) {
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            const t = setTimeout(() => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve();
            }, ms);
            const onAbort = () => {
              clearTimeout(t);
              reject(new DOMException('Aborted', 'AbortError'));
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });

        let idToken = await withTimeout(
          currentUser.getIdToken(forceTokenRefresh),
          remainingMs(),
          'VERIFY_TIMEOUT'
        );
        let res = await requestVerify(idToken);

        // If token was rejected as stale/unverified (401), force-refresh Firebase ID token once and retry
        if (res.status === 401 && !forceTokenRefresh && deadline - Date.now() > 1500) {
          idToken = await withTimeout(
            currentUser.getIdToken(true),
            remainingMs(),
            'VERIFY_TIMEOUT'
          );
          res = await requestVerify(idToken);
        }

        // If upstream returned transient 502/503/504 (e.g. warmup or brief upstream hiccup), retry once if time permits
        if ((res.status === 502 || res.status === 503 || res.status === 504) && deadline - Date.now() > 2500) {
          await abortableDelay(650);
          res = await requestVerify(idToken);
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const rawText = await withTimeout(res.text().catch(() => ''), remainingMs(), 'VERIFY_TIMEOUT');
        if (requestSeq !== verifySeqRef.current) return false;

        let data: Record<string, any> | null = null;
        if (rawText) {
          try {
            const parsed = JSON.parse(rawText);
            if (parsed && typeof parsed === 'object') {
              data = parsed;
            }
          } catch {
            data = null;
          }
        }

        if (!res.ok) {
          lastVerifiedUidRef.current = null;
          setServerStaffVerified(false);
          const serverErrorMsg = typeof data?.error === 'string' && data.error.trim() ? data.error.trim() : '';

          console.warn('[AdminVerify] Failed HTTP response', {
            status: res.status,
            contentType,
            redirected: res.redirected,
            hasJsonBody: Boolean(data),
            code: data?.code || null
          });

          if (serverErrorMsg) {
            setAdminVerifyError(
              serverErrorMsg.includes(`HTTP ${res.status}`)
                ? serverErrorMsg
                : `${serverErrorMsg} (HTTP ${res.status})`
            );
          } else if (res.status === 404) {
            setAdminVerifyError(
              'مسار التحقق من الصلاحيات (/api/admin/verify) غير متاح على الخادم الحالي (HTTP 404). يرجى التأكد من توجيه مسارات /api/* إلى خادم التطبيق ثم الضغط على إعادة المحاولة.'
            );
          } else if (res.status === 403) {
            setAdminVerifyError(
              'رفض الخادم أو وسيط المعاينة طلب التحقق من الصلاحيات (HTTP 403). تأكد من أن الحساب مضاف كموظف/مدير في قاعدة البيانات أو أعد تسجيل الدخول.'
            );
          } else if (res.status === 502 || res.status === 503 || res.status === 504) {
            setAdminVerifyError(
              `خدمة التحقق أو قاعدة البيانات غير متاحة مؤقتاً (HTTP ${res.status}). يرجى إعادة المحاولة بعد لحظات.`
            );
          } else if (res.status === 500) {
            if (rawText.includes('FUNCTION_INVOCATION_FAILED')) {
              setAdminVerifyError(
                'فشل تشغيل دالة الخادم (/api/admin/verify) على مزود الاستضافة قبل تنفيذ Express (HTTP 500 FUNCTION_INVOCATION_FAILED). يرجى تحديث النشر بالنسخة المُصلحة من api/index.ts وserver.ts.'
              );
            } else {
              setAdminVerifyError('حدث خطأ داخلي في خادم التحقق من الصلاحيات (HTTP 500).');
            }
          } else {
            setAdminVerifyError(`تعذر التحقق من صلاحيات الإدارة على الخادم (HTTP ${res.status}).`);
          }
          return false;
        }

        if (!data) {
          lastVerifiedUidRef.current = null;
          setServerStaffVerified(false);
          console.warn('[AdminVerify] Expected JSON but received non-JSON 200 response', {
            status: res.status,
            contentType,
            redirected: res.redirected
          });
          setAdminVerifyError(
            `تم اعتراض طلب التحقق أو إرجاع صفحة HTML بدلاً من استجابة الخادم JSON (HTTP ${res.status}). تأكد من إعدادات الـ Proxy لمسار /api/admin/verify ثم أعد المحاولة.`
          );
          return false;
        }

        const verified = Boolean(data.success && data.authorized);
        lastVerifiedUidRef.current = verified ? currentUser.uid : null;
        setServerStaffVerified(verified);
        if (!verified) {
          setAdminVerifyError(
            typeof data?.error === 'string' && data.error
              ? data.error
              : 'هذا الحساب غير مصرح له بالدخول إلى لوحة الإدارة.'
          );
        }
        return verified;
      } catch (err: any) {
        if (requestSeq !== verifySeqRef.current) return false;
        console.warn('[AdminVerify] Network/timeout error', err);
        lastVerifiedUidRef.current = null;
        setServerStaffVerified(false);

        const isTimeoutAbort =
          timedOut ||
          err?.name === 'AbortError' ||
          err?.message === 'VERIFY_TIMEOUT';

        if (isTimeoutAbort) {
          setAdminVerifyError(
            'انتهت مهلة التحقق من صلاحيات الإدارة (15 ثانية) دون استجابة من الخادم. يرجى التحقق من اتصال الإنترنت وعمل مسار /api/admin/verify ثم الضغط على إعادة المحاولة.'
          );
        } else {
          setAdminVerifyError(
            'تعذر الاتصال بخادم التحقق من الصلاحيات (/api/admin/verify). يرجى التحقق من الشبكة وإعادة المحاولة.'
          );
        }
        return false;
      } finally {
        clearTimeout(timeoutId);
        if (verifyAbortRef.current === controller) {
          verifyAbortRef.current = null;
        }
        if (requestSeq === verifySeqRef.current) {
          setAdminVerifyLoading(false);
        }
      }
    };

    const verifyPromise = runVerification().finally(() => {
      if (inFlightVerifyRef.current?.promise === verifyPromise) {
        inFlightVerifyRef.current = null;
        setAdminVerifyLoading(false);
      }
    });
    inFlightVerifyRef.current = { uid: currentUser.uid, promise: verifyPromise };
    return verifyPromise;
  }, [currentUser, serverStaffVerified, withTimeout]);

  useEffect(() => {
    if (isStaff && currentUser) {
      verifyAdminAccess();
    } else {
      verifySeqRef.current += 1;
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = null;
      inFlightVerifyRef.current = null;
      lastVerifiedUidRef.current = null;
      setServerStaffVerified(false);
      setAdminVerifyLoading(false);
      setAdminVerifyError(null);
    }
  }, [isStaff, currentUser, verifyAdminAccess]);

  // Role-aware Packages & Occasions Real-time Listeners
  useEffect(() => {
    setPackagesLoading(true);
    const pkgWatchdog = setTimeout(() => {
      setPackagesLoading(false);
    }, 12000);

    const packagesRef = isStaff
      ? collection(db, 'packages')
      : query(collection(db, 'packages'), where('isActive', '==', true));

    const unsubPackages = onSnapshot(packagesRef, (querySnap) => {
      clearTimeout(pkgWatchdog);
      const pkgList: GiftPackage[] = [];
      querySnap.forEach((d) => {
        const data = d.data() as GiftPackage;
        pkgList.push({
          ...data,
          id: d.id,
          image: data.image || '',
          images: data.images || [],
          items: Array.isArray(data.items) ? data.items : [],
          occasionIds: Array.isArray(data.occasionIds) ? data.occasionIds : []
        });
      });
      pkgList.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
      setRawPackages(pkgList);
      setPackagesLoading(false);
    }, (err) => {
      clearTimeout(pkgWatchdog);
      console.warn('Packages snapshot:', err);
      setPackagesLoading(false);
    });

    const occasionsRef = isStaff
      ? collection(db, 'occasions')
      : query(collection(db, 'occasions'), where('isActive', '==', true));

    const unsubOccasions = onSnapshot(occasionsRef, (querySnap) => {
      const occList: OccasionInfo[] = [];
      querySnap.forEach((d) => {
        const data = d.data() as OccasionInfo;
        occList.push({ ...data, id: d.id });
      });
      setCustomOccasions(occList);
    }, (err) => console.warn('Occasions snapshot:', err));

    return () => {
      clearTimeout(pkgWatchdog);
      unsubPackages();
      unsubOccasions();
    };
  }, [isStaff, connectionRetrySeq]);

  const products = React.useMemo(
    () => rawProducts.map((p) => mergeProductDiscountSchedule(p, settings.productDiscounts)),
    [rawProducts, settings.productDiscounts]
  );

  const packages = React.useMemo(
    () => rawPackages.map((pkg) => mergePackageCustomizations(pkg, settings.packageCustomizations)),
    [rawPackages, settings.packageCustomizations]
  );

  // Reconcile persisted cart items against live product prices/discounts, package sizes, and addons
  useEffect(() => {
    if (products.length === 0 && packages.length === 0) return;
    setCart((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((item) => {
        if (item.itemType === 'package') {
          const pkgId = item.giftPackage?.id || item.product.id;
          const livePkg = packages.find((p) => p.id === pkgId);
          if (!livePkg) return item;

          const matchedSize = item.selectedSize
            ? (livePkg.sizes || []).find((s) => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
            : undefined;
          const matchedAddons = (item.selectedAddons || [])
            .map((a) => (livePkg.addons || []).find((la) => la.id === a.id || la.name === a.name))
            .filter((x): x is ProductAddon => Boolean(x));

          const baseOrig =
            typeof livePkg.originalPrice === 'number' && livePkg.originalPrice > livePkg.price
              ? livePkg.originalPrice
              : null;
          const sizePricing = resolveSizeOptionDiscount(livePkg.price, baseOrig, matchedSize);
          const addonsDelta = matchedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
          const nextUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
          const nextOriginalUnitPrice =
            sizePricing.originalPrice !== null
              ? roundCurrency(sizePricing.originalPrice + addonsDelta)
              : undefined;
          const nextTotalPrice = roundCurrency(nextUnitPrice * item.quantity);

          if (
            item.unitPrice !== nextUnitPrice ||
            item.originalUnitPrice !== nextOriginalUnitPrice ||
            item.totalPrice !== nextTotalPrice ||
            item.giftPackage?.updatedAt !== livePkg.updatedAt ||
            matchedAddons.length !== (item.selectedAddons || []).length
          ) {
            changed = true;
            const updatedItem: CartItem = {
              ...item,
              giftPackage: livePkg,
              selectedSize: matchedSize,
              selectedAddons: matchedAddons,
              unitPrice: nextUnitPrice,
              totalPrice: nextTotalPrice
            };
            if (nextOriginalUnitPrice !== undefined) {
              updatedItem.originalUnitPrice = nextOriginalUnitPrice;
            } else {
              delete updatedItem.originalUnitPrice;
            }
            return updatedItem;
          }
          return item;
        }

        const liveProd = products.find((p) => p.id === item.product.id);
        if (!liveProd) return item;

        const resolved = resolveProductDiscount(liveProd);
        const matchedSize = item.selectedSize
          ? (liveProd.sizes || []).find((s) => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
          : undefined;
        const matchedAddons = (item.selectedAddons || [])
          .map((a) => (liveProd.addons || []).find((la) => la.id === a.id || la.name === a.name))
          .filter((x): x is ProductAddon => Boolean(x));
        const sizePricing = resolveSizeOptionDiscount(resolved.currentPrice, resolved.originalPrice, matchedSize);
        const addonsDelta = matchedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
        const nextUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
        const nextOriginalUnitPrice =
          sizePricing.originalPrice !== null
            ? roundCurrency(sizePricing.originalPrice + addonsDelta)
            : undefined;
        const nextTotalPrice = roundCurrency(nextUnitPrice * item.quantity);

        if (
          item.unitPrice !== nextUnitPrice ||
          item.originalUnitPrice !== nextOriginalUnitPrice ||
          item.totalPrice !== nextTotalPrice ||
          item.product.updatedAt !== liveProd.updatedAt ||
          item.product.discountEnabled !== liveProd.discountEnabled ||
          item.product.salePrice !== liveProd.salePrice ||
          matchedAddons.length !== (item.selectedAddons || []).length
        ) {
          changed = true;
          const updatedItem: CartItem = {
            ...item,
            product: liveProd,
            selectedSize: matchedSize,
            selectedAddons: matchedAddons,
            unitPrice: nextUnitPrice,
            totalPrice: nextTotalPrice
          };
          if (nextOriginalUnitPrice !== undefined) {
            updatedItem.originalUnitPrice = nextOriginalUnitPrice;
          } else {
            delete updatedItem.originalUnitPrice;
          }
          return updatedItem;
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [products, packages]);

  // Visible / Active catalog projections
  const visibleProducts = React.useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );

  const visiblePackages = React.useMemo(
    () => packages.filter((pkg) => pkg.isActive === true).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    [packages]
  );

  const occasions = React.useMemo(() => {
    const byId = new Map<string, OccasionInfo>();
    STORE_OCCASIONS.forEach((o, idx) => {
      byId.set(o.id, { ...o, isActive: o.isActive ?? true, order: o.order ?? idx + 1, isDefault: true });
    });
    customOccasions.forEach((c) => {
      const existing = byId.get(c.id);
      byId.set(c.id, existing ? { ...existing, ...c } : c);
    });
    return Array.from(byId.values()).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }, [customOccasions]);

  const activeOccasions = React.useMemo(
    () => occasions.filter((o) => o.isActive !== false),
    [occasions]
  );

  const filterSettings: FilterSettings = React.useMemo(() => ({
    groups: settings.filterSettings?.groups?.length
      ? [...settings.filterSettings.groups].sort((a, b) => a.order - b.order)
      : DEFAULT_FILTER_SETTINGS.groups,
    sortOptions: settings.filterSettings?.sortOptions?.length
      ? [...settings.filterSettings.sortOptions].sort((a, b) => a.order - b.order)
      : DEFAULT_FILTER_SETTINGS.sortOptions,
    flowerTypes: settings.filterSettings?.flowerTypes?.length
      ? [...settings.filterSettings.flowerTypes].sort((a, b) => a.order - b.order)
      : DEFAULT_FILTER_SETTINGS.flowerTypes,
    hiddenCategorySlugs: Array.isArray(settings.filterSettings?.hiddenCategorySlugs)
      ? settings.filterSettings.hiddenCategorySlugs
      : []
  }), [settings.filterSettings]);

  const bottomNavSettings: BottomNavSettings = React.useMemo(() => ({
    ...DEFAULT_BOTTOM_NAV_SETTINGS,
    ...(settings.bottomNavSettings || {}),
    groups: settings.bottomNavSettings?.groups?.length
      ? [...settings.bottomNavSettings.groups].sort((a, b) => a.order - b.order)
      : DEFAULT_BOTTOM_NAV_SETTINGS.groups,
    links: Array.isArray(settings.bottomNavSettings?.links)
      ? [...settings.bottomNavSettings.links].sort((a, b) => a.order - b.order)
      : DEFAULT_BOTTOM_NAV_SETTINGS.links
  }), [settings.bottomNavSettings]);

  const supportSettings: SupportSettings = React.useMemo(() => ({
    ...DEFAULT_SUPPORT_SETTINGS,
    ...(settings.supportSettings || {}),
    supportEmail: settings.supportSettings?.supportEmail || settings.email || DEFAULT_SUPPORT_SETTINGS.supportEmail,
    workingDayIndices:
      Array.isArray(settings.supportSettings?.workingDayIndices) && settings.supportSettings.workingDayIndices.length > 0
        ? settings.supportSettings.workingDayIndices
        : DEFAULT_SUPPORT_SETTINGS.workingDayIndices
  }), [settings.supportSettings, settings.email]);

  const visibleCategories = React.useMemo(() => {
    const hiddenSet = new Set(filterSettings.hiddenCategorySlugs || []);
    return [...categories]
      .filter((c) => !hiddenSet.has(c.slug))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [categories, filterSettings.hiddenCategorySlugs]);

  // Staff & Authenticated Users Real-time Firestore Listeners (Secure RBAC)
  useEffect(() => {
    let unsubs: (() => void)[] = [];

    if (isStaff) {
      // 1. Staff can view all orders
      const ordersRef = collection(db, 'orders');
      const unsubOrders = onSnapshot(ordersRef, (querySnap) => {
        const ordList: Order[] = [];
        querySnap.forEach((d) => ordList.push({ ...d.data(), id: d.id } as Order));
        ordList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setOrders(ordList);
      }, (err) => console.warn('Staff orders snapshot:', err));
      unsubs.push(unsubOrders);

      if (isAdmin) {
        // 2. Owner/Admin ONLY can view all affiliates
        const affiliatesRef = collection(db, 'affiliates');
        const unsubAffiliates = onSnapshot(affiliatesRef, (querySnap) => {
          const affList: AffiliateProfile[] = [];
          querySnap.forEach((d) => affList.push({ ...d.data(), id: d.id } as AffiliateProfile));
          setAffiliates(affList);
        }, (err) => console.warn('Admin affiliates snapshot:', err));
        unsubs.push(unsubAffiliates);

        // 3. Owner/Admin ONLY can view all payouts
        const payoutsRef = collection(db, 'payouts');
        const unsubPayouts = onSnapshot(payoutsRef, (querySnap) => {
          const payList: PayoutRequest[] = [];
          querySnap.forEach((d) => payList.push({ ...d.data(), id: d.id } as PayoutRequest));
          payList.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
          setPayouts(payList);
        }, (err) => console.warn('Admin payouts snapshot:', err));
        unsubs.push(unsubPayouts);
      } else if (currentUser) {
        // Non-admin staff (employees) only listen to their own affiliate profile/payouts if any
        const ownAffQuery = query(collection(db, 'affiliates'), where('userId', '==', currentUser.uid));
        unsubs.push(
          onSnapshot(ownAffQuery, (querySnap) => {
            const affList: AffiliateProfile[] = [];
            querySnap.forEach((d) => affList.push({ ...d.data(), id: d.id } as AffiliateProfile));
            setAffiliates(affList);
          }, (err) => console.warn('Staff own affiliates snapshot:', err))
        );
        const ownPayQuery = query(
          collection(db, 'payouts'),
          where('affiliateId', 'in', [currentUser.uid, `aff_${currentUser.uid}`])
        );
        unsubs.push(
          onSnapshot(ownPayQuery, (querySnap) => {
            const payList: PayoutRequest[] = [];
            querySnap.forEach((d) => payList.push({ ...d.data(), id: d.id } as PayoutRequest));
            payList.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
            setPayouts(payList);
          }, (err) => console.warn('Staff own payouts snapshot:', err))
        );
      }

      // 4. Staff can view users
      const usersRef = collection(db, 'users');
      const unsubUsers = onSnapshot(usersRef, (querySnap) => {
        const uList: UserProfile[] = [];
        querySnap.forEach((d) => uList.push({ ...d.data(), uid: d.id } as UserProfile));
        setAllUsers(uList);
      }, (err) => console.warn('Staff users snapshot:', err));
      unsubs.push(unsubUsers);

      // 5. Staff can view all support tickets
      const ticketsRef = collection(db, 'supportTickets');
      const unsubTickets = onSnapshot(ticketsRef, (querySnap) => {
        const tList: SupportTicket[] = [];
        querySnap.forEach((d) => tList.push({ ...d.data(), id: d.id } as SupportTicket));
        tList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setSupportTickets(tList);
      }, (err) => console.warn('Staff supportTickets snapshot:', err));
      unsubs.push(unsubTickets);

      // 6. Only verified staff load full coupons catalog
      const couponsRef = collection(db, 'coupons');
      const unsubCoupons = onSnapshot(couponsRef, (querySnap) => {
        const coupList: Coupon[] = [];
        querySnap.forEach((d) => coupList.push({ ...d.data(), id: d.id } as Coupon));
        setCoupons(coupList);
      }, (err) => console.warn('Staff coupons snapshot:', err));
      unsubs.push(unsubCoupons);
    } else if (currentUser) {
      setCoupons([]);
      setAllUsers([]);

      // Authenticated user: listen ONLY to their own affiliate profile & payouts
      const userAffiliateQuery = query(collection(db, 'affiliates'), where('userId', '==', currentUser.uid));
      const unsubUserAffiliates = onSnapshot(userAffiliateQuery, (querySnap) => {
        const affList: AffiliateProfile[] = [];
        querySnap.forEach((d) => affList.push({ ...d.data(), id: d.id } as AffiliateProfile));
        setAffiliates(affList);
      }, (err) => console.warn('User affiliates snapshot:', err));
      unsubs.push(unsubUserAffiliates);

      const userPayoutsQuery = query(
        collection(db, 'payouts'),
        where('affiliateId', 'in', [currentUser.uid, `aff_${currentUser.uid}`])
      );
      const unsubUserPayouts = onSnapshot(userPayoutsQuery, (querySnap) => {
        const payList: PayoutRequest[] = [];
        querySnap.forEach((d) => payList.push({ ...d.data(), id: d.id } as PayoutRequest));
        payList.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
        setPayouts(payList);
      }, (err) => console.warn('User payouts snapshot:', err));
      unsubs.push(unsubUserPayouts);

      // Authenticated customer: listen ONLY to their own orders
      const userOrdersQuery = query(collection(db, 'orders'), where('userId', '==', currentUser.uid));
      const unsubUserOrders = onSnapshot(userOrdersQuery, (querySnap) => {
        const ordList: Order[] = [];
        querySnap.forEach((d) => ordList.push({ ...d.data(), id: d.id } as Order));
        ordList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setOrders(ordList);
      }, (err) => console.warn('User orders snapshot:', err));
      unsubs.push(unsubUserOrders);

      // Authenticated customer: listen ONLY to their own support tickets
      const userTicketsQuery = query(collection(db, 'supportTickets'), where('userId', '==', currentUser.uid));
      const unsubUserTickets = onSnapshot(userTicketsQuery, (querySnap) => {
        const tList: SupportTicket[] = [];
        querySnap.forEach((d) => tList.push({ ...d.data(), id: d.id } as SupportTicket));
        tList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setSupportTickets(tList);
      }, (err) => console.warn('User supportTickets snapshot:', err));
      unsubs.push(unsubUserTickets);
    } else {
      setCoupons([]);
      setAffiliates([]);
      setPayouts([]);
      setAllUsers([]);
      setSupportTickets([]);
      // Guest visitor: load their own saved orders from local storage
      try {
        const guestSaved = JSON.parse(localStorage.getItem('florafaten_my_orders') || '[]');
        if (Array.isArray(guestSaved)) {
          setOrders(guestSaved);
        }
      } catch {}
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [isStaff, isAdmin, currentUser]);
  // Fallback tickets (private server store) merge with Firestore tickets
  // until the updated Firestore rules are published live.
  useEffect(() => {
    if (!currentUser) {
      setFallbackSupportTickets([]);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const idToken = await currentUser.getIdToken();
        const res = await fetch('/api/support/tickets-list', {
          headers: { Authorization: `Bearer ${idToken}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.tickets)) {
          setFallbackSupportTickets(data.tickets as SupportTicket[]);
        }
      } catch {
        // Firestore tickets remain the primary source.
      }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [currentUser, isStaff]);


  // Role-Scoped Real-Time Product Reviews & Moderation Audit Logs Listeners
  useEffect(() => {
    const unsubs: (() => void)[] = [];

    if (isStaff && serverStaffVerified) {
      const allReviewsRef = collection(db, 'reviews');
      const unsubAllReviews = onSnapshot(
        allReviewsRef,
        (querySnap) => {
          const revList: ProductReview[] = [];
          querySnap.forEach((d) => revList.push({ ...d.data(), id: d.id } as ProductReview));
          revList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          setReviews(revList);
        },
        (err) => console.warn('Staff reviews snapshot:', err)
      );
      unsubs.push(unsubAllReviews);

      const reviewLogsRef = collection(db, 'reviewAuditLogs');
      const unsubReviewLogs = onSnapshot(
        reviewLogsRef,
        (querySnap) => {
          const lList: ReviewAuditLog[] = [];
          querySnap.forEach((d) => lList.push({ ...d.data(), id: d.id } as ReviewAuditLog));
          lList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          setReviewAuditLogs(lList);
        },
        (err) => console.warn('Staff reviewAuditLogs snapshot:', err)
      );
      unsubs.push(unsubReviewLogs);
    } else {
      setReviewAuditLogs([]);
      let approvedList: ProductReview[] = [];
      let ownList: ProductReview[] = [];

      const publishMergedReviews = () => {
        const mergedMap = new Map<string, ProductReview>();
        for (const r of approvedList) mergedMap.set(r.id, r);
        for (const r of ownList) mergedMap.set(r.id, r);
        const merged = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setReviews(merged);
      };

      const approvedReviewsQuery = query(collection(db, 'reviews'), where('status', '==', 'approved'));
      const unsubApproved = onSnapshot(
        approvedReviewsQuery,
        (querySnap) => {
          const list: ProductReview[] = [];
          querySnap.forEach((d) => list.push({ ...d.data(), id: d.id } as ProductReview));
          approvedList = list;
          publishMergedReviews();
        },
        (err) => console.warn('Public approved reviews snapshot:', err)
      );
      unsubs.push(unsubApproved);

      if (currentUser) {
        const ownReviewsQuery = query(collection(db, 'reviews'), where('userId', '==', currentUser.uid));
        const unsubOwn = onSnapshot(
          ownReviewsQuery,
          (querySnap) => {
            const list: ProductReview[] = [];
            querySnap.forEach((d) => list.push({ ...d.data(), id: d.id } as ProductReview));
            ownList = list;
            publishMergedReviews();
          },
          (err) => console.warn('User own reviews snapshot:', err)
        );
        unsubs.push(unsubOwn);
      }
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [isStaff, serverStaffVerified, currentUser]);

  // Current user's affiliate profile (matched by userId or email)
  const currentAffiliateProfile = React.useMemo(() => {
    if (!currentUser) return null;
    return affiliates.find(a => 
      a.userId === currentUser.uid || 
      (currentUser.email && a.email?.toLowerCase() === currentUser.email?.toLowerCase())
    ) || null;
  }, [currentUser, affiliates]);

  const isAffiliate = userProfile?.role === 'affiliate' || currentAffiliateProfile?.status === 'approved';

  // Google Login (Strictly customer for regular users; verified SuperAdmin/existing staff preserved)
  const loginWithGoogle = async () => {
    try {
      auth.languageCode = language === 'en' ? 'en' : 'ar';
      // Trigger signInWithPopup synchronously on user click so Safari/mobile browsers do not block the popup;
      // browserLocalPersistence is already initialized eagerly at startup via authPersistenceReady.
      const res = await signInWithPopup(auth, googleProvider);
      void setPersistence(auth, browserLocalPersistence).catch(() => {});
      setInteractiveAuthSeq((prev) => prev + 1);
      const isSuperEmail = Boolean(
        res.user.emailVerified &&
        res.user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
      );
      if (isSuperEmail) {
        void withTimeout(syncAuthenticatedUserProfile(res.user), 10000, 'AUTH_PROFILE_TIMEOUT').catch(console.warn);
      } else {
        await withTimeout(syncAuthenticatedUserProfile(res.user), 10000, 'AUTH_PROFILE_TIMEOUT').catch(console.warn);
      }
    } catch (error: any) {
      console.error('Google Sign In error:', error);
      throw error;
    }
  };

  // Email and Password Login
  const loginWithEmail = async (email: string, pass: string, rememberMe = true) => {
    try {
      auth.languageCode = language === 'en' ? 'en' : 'ar';
      await authPersistenceReady;
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);
      setInteractiveAuthSeq((prev) => prev + 1);
      const isSuperEmail = Boolean(
        cred.user.emailVerified &&
        cred.user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
      );
      if (isSuperEmail) {
        void withTimeout(syncAuthenticatedUserProfile(cred.user), 10000, 'AUTH_PROFILE_TIMEOUT').catch(console.warn);
      } else {
        await withTimeout(syncAuthenticatedUserProfile(cred.user), 10000, 'AUTH_PROFILE_TIMEOUT').catch(console.warn);
      }
    } catch (error: any) {
      console.error('Email sign in error:', error);
      throw error;
    }
  };

  // Register with Email and Password (strictly customer role by default; never stores passwords)
  const registerWithEmail = async (
    email: string,
    pass: string,
    fullName: string,
    phone = ''
  ): Promise<{ verificationSent: boolean; welcomeEmailSent: boolean; welcomeEmailQueued: boolean }> => {
    try {
      auth.languageCode = language === 'en' ? 'en' : 'ar';
      await authPersistenceReady;
      await setPersistence(auth, browserLocalPersistence);

      const cleanEmail = email.trim();
      const cleanName = fullName.trim().slice(0, 150);
      const phoneCheck = normalizeOptionalSaudiPhone(phone);
      const cleanPhone = phoneCheck.valid ? phoneCheck.value.slice(0, 30) : '';

      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
      const user = cred.user;
      setInteractiveAuthSeq((prev) => prev + 1);

      // Update display name in Firebase Auth (non-fatal if transient delay)
      try {
        await updateProfile(user, { displayName: cleanName });
      } catch (profileErr) {
        console.warn('Auth displayName update warning:', profileErr);
      }

      // Create profile document linked to Firebase UID (always 'customer' for unverified signups)
      const isSuper = Boolean(
        user.emailVerified &&
        cleanEmail.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
      );
      const newProf: UserProfile = {
        uid: user.uid,
        email: user.email || cleanEmail,
        displayName: cleanName,
        phone: cleanPhone,
        role: isSuper ? 'owner' : 'customer',
        status: 'active',
        emailVerified: user.emailVerified,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'users', user.uid), newProf);
      setUserProfile(newProf);

      // Send verification email and honestly report status
      let verificationSent = false;
      try {
        await sendEmailVerification(user);
        verificationSent = true;
      } catch (e) {
        console.warn('Verification email sending error:', e);
      }

      // Bounded Welcome email dispatch via Flora Faten Email Center (never hangs registration)
      let welcomeEmailSent = false;
      let welcomeEmailQueued = false;
      try {
        const idToken = await withTimeout(user.getIdToken(), 4000, 'WELCOME_TOKEN_TIMEOUT');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const resp = await fetch('/api/email/events/welcome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ displayName: cleanName, language, marketingOptIn: false }),
            signal: controller.signal
          });
          if (resp.ok) {
            const payload = await resp.json().catch(() => null);
            welcomeEmailSent = Boolean(payload?.welcomeEmailSent ?? payload?.result?.sent);
            welcomeEmailQueued = Boolean(payload?.welcomeEmailQueued ?? payload?.result?.queued);
          }
        } finally {
          clearTimeout(timer);
        }
      } catch (welcomeErr) {
        console.warn('Welcome email dispatch warning:', welcomeErr);
      }

      return { verificationSent, welcomeEmailSent, welcomeEmailQueued };
    } catch (error: any) {
      console.error('Register error:', error);
      throw error;
    }
  };

  // Password Reset
  const sendPasswordReset = async (email: string) => {
    try {
      auth.languageCode = language === 'en' ? 'en' : 'ar';
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error: any) {
      console.error('Password reset error:', error);
      throw error;
    }
  };

  // Send Email Verification
  const sendEmailVerificationLink = async () => {
    if (!auth.currentUser) {
      throw new Error('NO_AUTHENTICATED_USER');
    }
    try {
      auth.languageCode = language === 'en' ? 'en' : 'ar';
      await sendEmailVerification(auth.currentUser);
    } catch (error: any) {
      console.error('Send email verification error:', error);
      throw error;
    }
  };

  // Reload Firebase Auth user state to reflect newly verified email immediately
  const reloadCurrentUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const verified = Boolean(auth.currentUser.emailVerified);
    const refreshedEmail = auth.currentUser.email || undefined;
    setCurrentUser(auth.currentUser);
    if (userProfile) {
      const updates: Record<string, unknown> = {};
      if (verified && !userProfile.emailVerified) {
        updates.emailVerified = true;
      }
      if (Object.keys(updates).length > 0) {
        const updatedAt = new Date().toISOString();
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
          ...updates,
          updatedAt
        }).catch(console.warn);
        setUserProfile((prev) =>
          prev
            ? {
                ...prev,
                ...(verified ? { emailVerified: true } : {}),
                ...(refreshedEmail ? { email: refreshedEmail } : {}),
                updatedAt
              }
            : prev
        );
      }
    }
    return verified;
  };

  // Change password (requires recent re-authentication with current password)
  const changePassword = async (currentPassword: string, newPassword: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('NO_AUTHENTICATED_USER');
    }
    auth.languageCode = language === 'en' ? 'en' : 'ar';
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
  };

  // Change email address safely (re-authenticates user and sends verification link to new email)
  const changeAccountEmail = async (currentPassword: string, newEmail: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('NO_AUTHENTICATED_USER');
    }
    auth.languageCode = language === 'en' ? 'en' : 'ar';
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    if (hasPasswordProvider) {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
    }
    await verifyBeforeUpdateEmail(user, newEmail.trim());
  };

  // Link Email/Password credentials to an existing Google-signed-in account safely
  const linkEmailPasswordAccount = async (email: string, password: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('NO_AUTHENTICATED_USER');
    }
    auth.languageCode = language === 'en' ? 'en' : 'ar';
    const credential = EmailAuthProvider.credential(email.trim(), password);
    await linkWithCredential(user, credential);
    await user.reload().catch(() => {});
    setCurrentUser(auth.currentUser);
  };

  const logout = async () => {
    try {
      verifySeqRef.current += 1;
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = null;
      inFlightVerifyRef.current = null;
      lastVerifiedUidRef.current = null;
      profileSyncInFlightRef.current = null;
      await signOut(auth);
    } catch (error) {
      console.error('Sign Out error:', error);
    } finally {
      setServerStaffVerified(false);
      setAdminVerifyLoading(false);
      setAdminVerifyError(null);
      setUserProfile(null);
    }
  };

  const updateUserProfile = async (data: Partial<UserProfile>) => {
    const user = auth.currentUser;
    if (!user || currentUser?.uid !== user.uid) throw new Error('auth/requires-recent-login');
    const safeData = sanitizeProfileUpdatePayload(data);
    // Email verification comes only from Firebase Auth, not form input.
    delete safeData.emailVerified;
    const updatedAt = new Date().toISOString();
    const ref = doc(db, 'users', user.uid);
    const saved = await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const existing = snap.data() as UserProfile;
        tx.update(ref, { ...safeData, updatedAt });
        return { ...existing, ...safeData, uid: user.uid, updatedAt } as UserProfile;
      }
      // A previously interrupted profile initialization must not make the form unsavable.
      const profile = buildSanitizedUserProfile(user, safeData as Partial<UserProfile>,
        user.emailVerified && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ? 'owner' : 'customer', 'active');
      tx.set(ref, profile);
      return profile;
    });
    if (auth.currentUser?.uid === user.uid) setUserProfile(saved);
  };

  // Update user role (by Owner or Admin via verified server endpoint)
  const updateUserRole = async (uid: string, role: UserRole, status?: 'active' | 'suspended') => {
    if (!currentUser) {
      throw new Error('يرجى تسجيل الدخول بحساب الإدارة أولاً.');
    }
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/admin/users/role', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ uid, role, status })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر تحديث صلاحية المستخدم.');
    }
    setAllUsers(prev => prev.map(u => u.uid === uid ? { ...u, role: data.role || role, status: data.status || status || u.status } : u));
  };

  // Cart operations
  const addToCart = (
    product: Product, 
    quantity = 1, 
    selectedSize?: ProductSize, 
    selectedAddons: ProductAddon[] = [],
    giftCardMessage?: string,
    selectedColor?: ProductColor
  ) => {
    if (product.isActive === false) return;
    const liveProd = visibleProducts.find(p => p.id === product.id) || product;
    if (liveProd.isActive === false) return;

    const activeColors = (liveProd.colors || []).filter(c => c.isActive !== false);
    const matchedColor = selectedColor
      ? activeColors.find(c => c.id === selectedColor.id) || selectedColor
      : undefined;
    if (activeColors.length > 0 && (!matchedColor || matchedColor.stock <= 0)) return;
    const maxStock = matchedColor
      ? Math.max(0, Number(matchedColor.stock || 0))
      : Math.max(0, Number(liveProd.stock || 0));
    if (maxStock <= 0) return;

    const requestedQty = Math.max(1, Math.min(Math.floor(quantity) || 1, maxStock));
    const liveSizes = liveProd.sizes || [];
    const matchedSize = selectedSize
      ? liveSizes.find(s => s.id === selectedSize.id || s.name === selectedSize.name) || selectedSize
      : liveSizes.length > 0
      ? liveSizes[0]
      : undefined;
    const liveAddons = liveProd.addons || [];
    const matchedAddons = selectedAddons
      .map(a => liveAddons.find(la => la.id === a.id || la.name === a.name))
      .filter((x): x is ProductAddon => Boolean(x));

    const variationKey = `prod_${liveProd.id}_${matchedColor?.id || 'default'}_${matchedSize?.id || 'standard'}_${matchedAddons.map(a => a.id).sort().join('-')}`;
    const resolvedDiscount = resolveProductDiscount(liveProd);
    const sizePricing = resolveSizeOptionDiscount(
      resolvedDiscount.currentPrice,
      resolvedDiscount.originalPrice,
      matchedSize
    );
    const addonsDelta = matchedAddons.reduce((sum, a) => sum + a.price, 0);
    const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
    const originalUnitPrice =
      sizePricing.originalPrice !== null
        ? roundCurrency(sizePricing.originalPrice + addonsDelta)
        : undefined;

    setCart(prev => {
      const existingIndex = prev.findIndex(item => item.id === variationKey);
      if (existingIndex > -1) {
        const updated = [...prev];
        const newQty = Math.min(updated[existingIndex].quantity + requestedQty, maxStock);
        updated[existingIndex] = {
          ...updated[existingIndex],
          product: liveProd,
          ...(matchedColor ? { selectedColor: matchedColor } : {}),
          selectedSize: matchedSize,
          selectedAddons: matchedAddons,
          quantity: newQty,
          unitPrice,
          ...(originalUnitPrice !== undefined ? { originalUnitPrice } : {}),
          totalPrice: roundCurrency(newQty * unitPrice),
          giftCardMessage: giftCardMessage || updated[existingIndex].giftCardMessage
        };
        return updated;
      } else {
        const newItem: CartItem = {
          id: variationKey,
          itemType: 'product',
          product: liveProd,
          quantity: requestedQty,
          selectedSize: matchedSize,
          selectedColor: matchedColor,
          selectedAddons: matchedAddons,
          giftCardMessage,
          unitPrice,
          ...(originalUnitPrice !== undefined ? { originalUnitPrice } : {}),
          totalPrice: roundCurrency(unitPrice * requestedQty)
        };
        return [...prev, newItem];
      }
    });
  };

  const addPackageToCart = (
    pkg: GiftPackage,
    quantity = 1,
    giftCardMessage?: string,
    selectedSize?: ProductSize,
    selectedAddons: ProductAddon[] = []
  ) => {
    const livePkg = visiblePackages.find(p => p.id === pkg.id) || pkg;
    if (!livePkg.isActive) return;

    const liveSizes = livePkg.sizes || [];
    const matchedSize = selectedSize
      ? liveSizes.find(s => s.id === selectedSize.id || s.name === selectedSize.name) || selectedSize
      : liveSizes.length > 0
      ? liveSizes[0]
      : undefined;
    const liveAddons = livePkg.addons || [];
    const matchedAddons = selectedAddons
      .map(a => liveAddons.find(la => la.id === a.id || la.name === a.name))
      .filter((x): x is ProductAddon => Boolean(x));

    const safeQty = Math.max(1, Math.floor(quantity) || 1);
    const variationKey = `pkg_${livePkg.id}_${matchedSize?.id || 'standard'}_${matchedAddons.map(a => a.id).sort().join('-')}`;

    const baseOrig =
      typeof livePkg.originalPrice === 'number' && livePkg.originalPrice > livePkg.price
        ? livePkg.originalPrice
        : null;
    const sizePricing = resolveSizeOptionDiscount(livePkg.price, baseOrig, matchedSize);
    const addonsDelta = matchedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
    const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
    const originalUnitPrice =
      sizePricing.originalPrice !== null
        ? roundCurrency(sizePricing.originalPrice + addonsDelta)
        : undefined;

    // Adapter product object so CartDrawer and Order rendering remain seamless
    const adapterProduct: Product = {
      id: livePkg.id,
      name: livePkg.name,
      nameEn: livePkg.nameEn,
      description: livePkg.description,
      price: sizePricing.originalPrice && sizePricing.originalPrice > sizePricing.currentPrice ? sizePricing.originalPrice : sizePricing.currentPrice,
      salePrice: sizePricing.hasDiscount ? sizePricing.currentPrice : undefined,
      category: 'packages',
      categoryName: 'الباقات المنسقة',
      image: livePkg.image || '',
      images: livePkg.images || [],
      stock: 99,
      isActive: livePkg.isActive,
      featured: false,
      flowerType: 'mix',
      sizes: livePkg.sizes || [],
      addons: livePkg.addons || [],
      rating: 5.0,
      reviewsCount: 0,
      allowCardMessage: livePkg.allowCardMessage ?? true,
      createdAt: livePkg.createdAt,
      updatedAt: livePkg.updatedAt
    };

    setCart(prev => {
      const existingIndex = prev.findIndex(item => item.id === variationKey);
      if (existingIndex > -1) {
        const updated = [...prev];
        const newQty = updated[existingIndex].quantity + safeQty;
        updated[existingIndex] = {
          ...updated[existingIndex],
          giftPackage: livePkg,
          selectedSize: matchedSize,
          selectedAddons: matchedAddons,
          quantity: newQty,
          unitPrice,
          ...(originalUnitPrice !== undefined ? { originalUnitPrice } : {}),
          totalPrice: roundCurrency(newQty * unitPrice),
          giftCardMessage: giftCardMessage || updated[existingIndex].giftCardMessage
        };
        return updated;
      } else {
        const newItem: CartItem = {
          id: variationKey,
          itemType: 'package',
          product: adapterProduct,
          giftPackage: livePkg,
          quantity: safeQty,
          selectedSize: matchedSize,
          selectedAddons: matchedAddons,
          giftCardMessage,
          unitPrice,
          ...(originalUnitPrice !== undefined ? { originalUnitPrice } : {}),
          totalPrice: roundCurrency(unitPrice * safeQty)
        };
        return [...prev, newItem];
      }
    });
  };

  const removeFromCart = (cartItemId: string) => {
    setCart(prev => prev.filter(item => item.id !== cartItemId));
  };

  const updateQuantity = (cartItemId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(cartItemId);
      return;
    }
    setCart(prev =>
      prev.flatMap(item => {
        if (item.id !== cartItemId) return [item];
        if (item.itemType === 'package') {
          const safeQty = Math.max(1, Math.floor(quantity) || 1);
          const pkgId = item.giftPackage?.id || item.product.id;
          const livePkg = visiblePackages.find(p => p.id === pkgId);
          if (!livePkg) {
            return [{
              ...item,
              quantity: safeQty,
              totalPrice: roundCurrency(item.unitPrice * safeQty)
            }];
          }
          const matchedSize = item.selectedSize
            ? (livePkg.sizes || []).find(s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
            : undefined;
          const matchedAddons = (item.selectedAddons || [])
            .map(a => (livePkg.addons || []).find(la => la.id === a.id || la.name === a.name))
            .filter((x): x is ProductAddon => Boolean(x));
          const baseOrig =
            typeof livePkg.originalPrice === 'number' && livePkg.originalPrice > livePkg.price
              ? livePkg.originalPrice
              : null;
          const sizePricing = resolveSizeOptionDiscount(livePkg.price, baseOrig, matchedSize);
          const addonsDelta = matchedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
          const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
          const originalUnitPrice =
            sizePricing.originalPrice !== null
              ? roundCurrency(sizePricing.originalPrice + addonsDelta)
              : undefined;
          const nextItem: CartItem = {
            ...item,
            giftPackage: livePkg,
            selectedSize: matchedSize,
            selectedAddons: matchedAddons,
            quantity: safeQty,
            unitPrice,
            totalPrice: roundCurrency(unitPrice * safeQty)
          };
          if (originalUnitPrice !== undefined) {
            nextItem.originalUnitPrice = originalUnitPrice;
          } else {
            delete nextItem.originalUnitPrice;
          }
          return [nextItem];
        }

        const liveProd = visibleProducts.find(p => p.id === item.product.id);
        if (!liveProd || liveProd.isActive === false) {
          return [{
            ...item,
            quantity,
            totalPrice: roundCurrency(item.unitPrice * quantity)
          }];
        }

        const liveColor = item.selectedColor
          ? (liveProd.colors || []).find(c => c.id === item.selectedColor?.id && c.isActive !== false)
          : undefined;
        const maxStock = item.selectedColor
          ? Math.max(0, Number(liveColor?.stock ?? 0))
          : Math.max(0, Number(liveProd.stock ?? 0));
        if (maxStock <= 0) {
          return [];
        }
        const safeQty = Math.min(Math.max(1, Math.floor(quantity) || 1), maxStock);
        const resolvedDiscount = resolveProductDiscount(liveProd);
        const matchedSize = item.selectedSize
          ? (liveProd.sizes || []).find(s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
          : undefined;
        const matchedAddons = (item.selectedAddons || [])
          .map(a => (liveProd.addons || []).find(la => la.id === a.id || la.name === a.name))
          .filter((x): x is ProductAddon => Boolean(x));
        const sizePricing = resolveSizeOptionDiscount(resolvedDiscount.currentPrice, resolvedDiscount.originalPrice, matchedSize);
        const addonsDelta = matchedAddons.reduce((sum, a) => sum + a.price, 0);
        const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
        const originalUnitPrice =
          sizePricing.originalPrice !== null
            ? roundCurrency(sizePricing.originalPrice + addonsDelta)
            : undefined;

        const nextItem: CartItem = {
          ...item,
          product: liveProd,
          ...(liveColor ? { selectedColor: liveColor } : {}),
          selectedSize: matchedSize,
          selectedAddons: matchedAddons,
          quantity: safeQty,
          unitPrice,
          totalPrice: roundCurrency(unitPrice * safeQty)
        };
        if (originalUnitPrice !== undefined) {
          nextItem.originalUnitPrice = originalUnitPrice;
        } else {
          delete nextItem.originalUnitPrice;
        }
        return [nextItem];
      })
    );
  };

  // Reconcile persisted cart items against live product/package prices whenever catalog refreshes
  useEffect(() => {
    if (loadingData || (visibleProducts.length === 0 && visiblePackages.length === 0)) return;
    setCart(prev => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map(item => {
        if (item.itemType === 'package') {
          const pkgId = item.giftPackage?.id || item.product.id;
          const livePkg = visiblePackages.find(p => p.id === pkgId);
          if (!livePkg) return item;

          const matchedSize = item.selectedSize
            ? (livePkg.sizes || []).find(s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
            : undefined;
          const matchedAddons = (item.selectedAddons || [])
            .map(a => (livePkg.addons || []).find(la => la.id === a.id || la.name === a.name))
            .filter((x): x is ProductAddon => Boolean(x));
          const baseOrig =
            typeof livePkg.originalPrice === 'number' && livePkg.originalPrice > livePkg.price
              ? livePkg.originalPrice
              : null;
          const sizePricing = resolveSizeOptionDiscount(livePkg.price, baseOrig, matchedSize);
          const addonsDelta = matchedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
          const liveUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
          const liveOrigPrice =
            sizePricing.originalPrice !== null
              ? roundCurrency(sizePricing.originalPrice + addonsDelta)
              : undefined;
          const liveTotalPrice = roundCurrency(liveUnitPrice * item.quantity);

          if (
            item.unitPrice !== liveUnitPrice ||
            item.originalUnitPrice !== liveOrigPrice ||
            item.totalPrice !== liveTotalPrice
          ) {
            changed = true;
            const updatedItem: CartItem = {
              ...item,
              giftPackage: livePkg,
              selectedSize: matchedSize,
              selectedAddons: matchedAddons,
              unitPrice: liveUnitPrice,
              totalPrice: liveTotalPrice
            };
            if (liveOrigPrice !== undefined) {
              updatedItem.originalUnitPrice = liveOrigPrice;
            } else {
              delete updatedItem.originalUnitPrice;
            }
            return updatedItem;
          }
          return item;
        }

        const liveProd = visibleProducts.find(p => p.id === item.product.id);
        if (!liveProd) return item;

        const resolvedDiscount = resolveProductDiscount(liveProd);
        const matchedSize = item.selectedSize
          ? (liveProd.sizes || []).find(s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name)
          : undefined;
        const matchedAddons = (item.selectedAddons || [])
          .map(a => (liveProd.addons || []).find(la => la.id === a.id || la.name === a.name))
          .filter((x): x is ProductAddon => Boolean(x));
        const sizePricing = resolveSizeOptionDiscount(resolvedDiscount.currentPrice, resolvedDiscount.originalPrice, matchedSize);
        const addonsDelta = matchedAddons.reduce((sum, a) => sum + a.price, 0);
        const liveUnitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
        const liveOrigPrice =
          sizePricing.originalPrice !== null
            ? roundCurrency(sizePricing.originalPrice + addonsDelta)
            : undefined;
        const liveTotalPrice = roundCurrency(liveUnitPrice * item.quantity);

        if (
          item.unitPrice !== liveUnitPrice ||
          item.originalUnitPrice !== liveOrigPrice ||
          item.totalPrice !== liveTotalPrice
        ) {
          changed = true;
          const updatedItem: CartItem = {
            ...item,
            product: liveProd,
            selectedSize: matchedSize,
            selectedAddons: matchedAddons,
            unitPrice: liveUnitPrice,
            totalPrice: liveTotalPrice
          };
          if (liveOrigPrice !== undefined) {
            updatedItem.originalUnitPrice = liveOrigPrice;
          } else {
            delete updatedItem.originalUnitPrice;
          }
          return updatedItem;
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [loadingData, visibleProducts, visiblePackages]);

  const clearCart = () => {
    setCart([]);
    setAppliedCoupon(null);
    setAppliedAffiliate(null);
  };

  const cartTotalCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.totalPrice, 0);

  // Wishlist with Guest & Firebase User Synchronization
  const toggleWishlist = async (productId: string) => {
    const nextWishlist = wishlist.includes(productId)
      ? wishlist.filter(id => id !== productId)
      : [...wishlist, productId];

    setWishlist(nextWishlist);
    try {
      localStorage.setItem('florafaten_wishlist', JSON.stringify(nextWishlist));
    } catch (e) {
      console.warn('Local storage error for wishlist', e);
    }

    if (currentUser?.uid) {
      try {
        const userDocRef = doc(db, 'users', currentUser.uid);
        await updateDoc(userDocRef, {
          wishlist: nextWishlist
        });
      } catch (err) {
        console.warn('Could not sync wishlist to Firestore for user', err);
      }
    }
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);

  const clearWishlist = async () => {
    setWishlist([]);
    try {
      localStorage.removeItem('florafaten_wishlist');
    } catch (e) {}

    if (currentUser?.uid) {
      try {
        const userDocRef = doc(db, 'users', currentUser.uid);
        await updateDoc(userDocRef, {
          wishlist: []
        });
      } catch (err) {
        console.warn('Could not clear wishlist on Firestore:', err);
      }
    }
  };

  // Product Comparison System (Maximum 3 items)
  const addToCompare = (productId: string): { success: boolean; message: string } => {
    if (compareList.includes(productId)) {
      return { success: false, message: 'المنتج مضاف بالفعل إلى المقارنة' };
    }
    if (compareList.length >= 3) {
      return { success: false, message: 'يمكنك مقارنة 3 باقات كحد أقصى في المرة الواحدة' };
    }
    const updated = [...compareList, productId];
    setCompareList(updated);
    try {
      localStorage.setItem('florafaten_compare', JSON.stringify(updated));
    } catch (e) {}
    return { success: true, message: 'تمت إضافة الباقة إلى جدول المقارنة بنجاح ⚖️' };
  };

  const removeFromCompare = (productId: string) => {
    const updated = compareList.filter(id => id !== productId);
    setCompareList(updated);
    try {
      localStorage.setItem('florafaten_compare', JSON.stringify(updated));
    } catch (e) {}
  };

  const clearCompare = () => {
    setCompareList([]);
    try {
      localStorage.removeItem('florafaten_compare');
    } catch (e) {}
  };

  const isInCompare = (productId: string) => compareList.includes(productId);

  // Best Sellers Helper: Computes real best sellers from completed orders (active products only)
  const getBestSellerProducts = useCallback((limit: number = 6): Product[] => {
    const completedOrders = orders.filter(o => o.status === 'completed');
    if (completedOrders.length > 0) {
      const counts: Record<string, number> = {};
      for (const ord of completedOrders) {
        if (ord.items && Array.isArray(ord.items)) {
          for (const item of ord.items) {
            if (item.itemType !== 'package') {
              counts[item.productId] = (counts[item.productId] || 0) + item.quantity;
            }
          }
        }
      }
      const sortedIds = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
      const matched = sortedIds
        .map(id => visibleProducts.find(p => p.id === id))
        .filter((p): p is Product => Boolean(p));

      if (matched.length >= 2) {
        return matched.slice(0, limit);
      }
    }

    // High quality fallback: curated active items flagged as isBestSeller or featured by boutique management
    const curated = visibleProducts.filter(p => p.isBestSeller || p.featured);
    return (curated.length > 0 ? curated : visibleProducts).slice(0, limit);
  }, [orders, visibleProducts]);

  // Coupons & Affiliate attribution in cart (validated server-side)
  const applyCoupon = async (code: string): Promise<{ success: boolean; message: string }> => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      return { success: false, message: 'يرجى إدخال كود الخصم.' };
    }

    try {
      const response = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed, subtotal: cartSubtotal })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.valid && data.coupon) {
        setAppliedCoupon(data.coupon as Coupon);
        setAppliedAffiliate((data.affiliate as AffiliateProfile) || null);
        return {
          success: true,
          message: data.message || 'تم تفعيل كود الخصم بنجاح! 🎉'
        };
      }
      return {
        success: false,
        message: data?.message || 'كود الخصم غير صالح أو منتهي الصلاحية'
      };
    } catch {
      return {
        success: false,
        message: 'تعذر التحقق من كود الخصم حالياً. يرجى المحاولة مجدداً.'
      };
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setAppliedAffiliate(null);
  };

  // Order Creation (strictly routed through /api/orders/create with server atomic validation & package expansion)
  const createOrder = async (
    orderPayload: Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt'>,
    customOrderId?: string
  ): Promise<Order> => {
    // 0. Strict Makkah delivery zone enforcement
    const forbiddenCities = ['جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر', 'jeddah', 'riyadh', 'dammam'];
    const deliveryCityLower = (orderPayload.deliveryCity || '').toLowerCase();
    const deliveryDistrictLower = (orderPayload.deliveryDistrict || '').toLowerCase();
    const deliveryAddressLower = (orderPayload.deliveryAddress || '').toLowerCase();
    const combinedAddress = `${deliveryCityLower} ${deliveryDistrictLower} ${deliveryAddressLower}`;

    const containsForbiddenCity = forbiddenCities.some(city => combinedAddress.includes(city));
    if (containsForbiddenCity || !deliveryCityLower.includes('مكة')) {
      throw new Error('خدمة التوصيل لدى متجر فلورا فاتن متاحة حصرياً لجميع أحياء مكة المكرمة دون استثناء. لا يمكن إتمام الطلب لأي مدينة أخرى.');
    }

    // 1. Validate delivery date in Makkah timezone (2 to 5 days strictly)
    if (!orderPayload.deliveryDate || !isValidMakkahDeliveryDate(orderPayload.deliveryDate)) {
      throw new Error('تاريخ التوصيل المختار غير صالح. وفق سياسة المتجر، يجب أن يكون موعد التوصيل بين يومين إلى 5 أيام من تاريخ الطلب بتوقيت مكة المكرمة.');
    }

    // 2. Validate items presence
    if (!orderPayload.items || orderPayload.items.length === 0) {
      throw new Error('سلة المشتريات فارغة. يرجى إضافة باقات أو منتجات إلى السلة قبل إتمام الطلب.');
    }

    // 3. Client-side pre-flight calculation & active check (authoritative check runs on server)
    let verifiedSubtotal = 0;
    const preparedItems: any[] = [];

    for (const item of orderPayload.items) {
      if (item.itemType === 'package') {
        const pkgId = item.packageId || item.productId;
        const realPkg = visiblePackages.find(p => p.id === pkgId);
        if (!realPkg) {
          throw new Error(`الباقة "${item.name}" لم تعد متاحة حالياً في المتجر.`);
        }
        let verifiedSize: ProductSize | undefined = undefined;
        if (item.selectedSize) {
          const matchSize = (realPkg.sizes || []).find(
            s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name
          );
          if (matchSize) {
            verifiedSize = stripUndefinedDeep({
              id: matchSize.id,
              name: matchSize.name,
              ...(matchSize.capacity ? { capacity: matchSize.capacity } : {}),
              ...(typeof matchSize.price === 'number' && matchSize.price > 0 ? { price: matchSize.price } : {}),
              ...(typeof matchSize.originalPrice === 'number' && matchSize.originalPrice > 0
                ? { originalPrice: matchSize.originalPrice }
                : {}),
              priceDelta: typeof matchSize.priceDelta === 'number' ? Math.max(0, matchSize.priceDelta) : 0
            });
          }
        }
        const verifiedAddons: ProductAddon[] = [];
        let addonsDelta = 0;
        if (Array.isArray(item.selectedAddons)) {
          for (const a of item.selectedAddons) {
            const matchAddon = (realPkg.addons || []).find(addon => addon.id === a.id || addon.name === a.name);
            if (matchAddon) {
              const addonPrice = typeof matchAddon.price === 'number' ? Math.max(0, matchAddon.price) : 0;
              verifiedAddons.push({
                id: matchAddon.id,
                name: matchAddon.name,
                price: addonPrice,
                icon: matchAddon.icon || ''
              });
              addonsDelta += addonPrice;
            }
          }
        }
        const pkgBaseOrig =
          typeof realPkg.originalPrice === 'number' && realPkg.originalPrice > realPkg.price
            ? realPkg.originalPrice
            : null;
        const sizePricing = resolveSizeOptionDiscount(realPkg.price, pkgBaseOrig, verifiedSize);
        const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
        const originalPrice =
          sizePricing.originalPrice !== null
            ? roundCurrency(sizePricing.originalPrice + addonsDelta)
            : undefined;
        const itemTotal = roundCurrency(unitPrice * item.quantity);
        verifiedSubtotal = roundCurrency(verifiedSubtotal + itemTotal);
        preparedItems.push({
          ...item,
          itemType: 'package',
          productId: pkgId,
          packageId: pkgId,
          name: realPkg.name,
          image: realPkg.image || item.image || '',
          ...(verifiedSize ? { selectedSize: verifiedSize } : {}),
          selectedAddons: verifiedAddons,
          unitPrice,
          ...(originalPrice !== undefined ? { originalPrice } : {}),
          itemTotal
        });
      } else {
        const realProduct = visibleProducts.find(p => p.id === item.productId);
        if (!realProduct) {
          throw new Error(`المنتج "${item.name}" لم يعد متاحاً حالياً في المتجر.`);
        }
        if (item.selectedColor) {
          const liveColor = (realProduct.colors || []).find(
            c => c.id === item.selectedColor?.id && c.isActive !== false
          );
          if (!liveColor) {
            throw new Error(`اللون "${item.selectedColor.name}" للمنتج "${realProduct.name}" لم يعد متاحاً حالياً.`);
          }
          if (liveColor.stock < item.quantity) {
            throw new Error(`عذراً، الكمية المطلوبة من "${realProduct.name} (${liveColor.name})" غير متوفرة حالياً (المتاح: ${liveColor.stock}).`);
          }
        } else if (realProduct.stock !== undefined && realProduct.stock < item.quantity) {
          throw new Error(`عذراً، الكمية المطلوبة من "${realProduct.name}" غير متوفرة حالياً (المتاح: ${realProduct.stock}).`);
        }
        const discountInfo = resolveProductDiscount(realProduct);
        let verifiedSize: ProductSize | undefined = undefined;
        if (item.selectedSize) {
          const matchSize = (realProduct.sizes || []).find(s => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name);
          if (matchSize) {
            verifiedSize = stripUndefinedDeep({
              id: matchSize.id,
              name: matchSize.name,
              ...(matchSize.capacity ? { capacity: matchSize.capacity } : {}),
              ...(typeof matchSize.price === 'number' && matchSize.price > 0 ? { price: matchSize.price } : {}),
              ...(typeof matchSize.originalPrice === 'number' && matchSize.originalPrice > 0
                ? { originalPrice: matchSize.originalPrice }
                : {}),
              priceDelta: typeof matchSize.priceDelta === 'number' ? Math.max(0, matchSize.priceDelta) : 0
            });
          }
        }

        const verifiedAddons: ProductAddon[] = [];
        let addonsDelta = 0;
        if (Array.isArray(item.selectedAddons)) {
          for (const a of item.selectedAddons) {
            const matchAddon = (realProduct.addons || []).find(addon => addon.id === a.id || addon.name === a.name);
            if (matchAddon) {
              const addonPrice = typeof matchAddon.price === 'number' ? Math.max(0, matchAddon.price) : 0;
              verifiedAddons.push({
                id: matchAddon.id,
                name: matchAddon.name,
                price: addonPrice,
                icon: matchAddon.icon || ''
              });
              addonsDelta += addonPrice;
            }
          }
        }

        const sizePricing = resolveSizeOptionDiscount(
          discountInfo.currentPrice,
          discountInfo.originalPrice,
          verifiedSize
        );
        const unitPrice = roundCurrency(sizePricing.currentPrice + addonsDelta);
        const originalPrice =
          sizePricing.originalPrice !== null
            ? roundCurrency(sizePricing.originalPrice + addonsDelta)
            : undefined;
        const itemTotal = roundCurrency(unitPrice * item.quantity);
        verifiedSubtotal = roundCurrency(verifiedSubtotal + itemTotal);

        preparedItems.push({
          ...item,
          itemType: 'product',
          name: realProduct.name,
          image: realProduct.image || '',
          ...(verifiedSize ? { selectedSize: verifiedSize } : {}),
          selectedAddons: verifiedAddons,
          unitPrice,
          ...(originalPrice !== undefined ? { originalPrice } : {}),
          itemTotal
        });
      }
    }

    let verifiedDiscount = 0;
    if (orderPayload.couponCode && appliedCoupon && appliedCoupon.code.toUpperCase() === orderPayload.couponCode.toUpperCase()) {
      if (verifiedSubtotal >= appliedCoupon.minOrderAmount) {
        if (appliedCoupon.discountType === 'percentage') {
          verifiedDiscount = Math.round((verifiedSubtotal * appliedCoupon.discountValue) / 100);
        } else {
          verifiedDiscount = appliedCoupon.discountValue;
        }
      }
    } else if (appliedAffiliate) {
      const pct = appliedAffiliate.customerDiscountPercent || 10;
      verifiedDiscount = Math.round((verifiedSubtotal * pct) / 100);
    }

    const netProductsAmount = Math.max(0, verifiedSubtotal - verifiedDiscount);
    const minOrder = settings.minOrderAmount ?? 20;
    if (netProductsAmount < minOrder) {
      throw new Error(`الحد الأدنى لقيمة المنتجات بعد الخصم هو ${minOrder} ر.س. القيمة الحالية هي ${netProductsAmount} ر.س.`);
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (currentUser) {
      try {
        const idToken = await withTimeout(currentUser.getIdToken(), 5000, 'AUTH_TOKEN_TIMEOUT');
        headers.Authorization = `Bearer ${idToken}`;
      } catch {
        throw new Error('تعذر التحقق من جلسة الدخول في الوقت المحدد. يرجى تحديث الصفحة أو إعادة تسجيل الدخول ثم المحاولة مجدداً.');
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);
    let apiRes: Response;
    try {
      apiRes = await fetch('/api/orders/create', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          ...orderPayload,
          affiliateCode:
            orderPayload.affiliateCode || appliedAffiliate?.referralCode || activeReferralCode || undefined,
          userId: currentUser?.uid || null,
          items: preparedItems,
          customOrderId
        })
      });
    } catch (fetchErr: any) {
      if (fetchErr?.name === 'AbortError') {
        throw new Error('استغرقت معالجة الطلب وقتاً أطول من المعتاد. يرجى التحقق من اتصال الإنترنت ثم المحاولة مجدداً (لن يتم تكرار طلبك).');
      }
      throw new Error('تعذر الاتصال بخادم المتجر لإتمام الطلب. يرجى التحقق من الإنترنت والمحاولة مرة أخرى.');
    } finally {
      clearTimeout(timeoutId);
    }

    const data = await apiRes.json().catch(() => ({}));
    if (!apiRes.ok || !data.success || !data.order) {
      throw new Error(data.error || 'تعذر إتمام الطلب عبر الخادم. يرجى المحاولة مرة أخرى.');
    }

    const committedOrder = data.order as Order;

    try {
      const myOrders = JSON.parse(localStorage.getItem('florafaten_my_orders') || '[]');
      localStorage.setItem(
        'florafaten_my_orders',
        JSON.stringify([committedOrder, ...myOrders.filter((o: any) => o.id !== committedOrder.id)].slice(0, 20))
      );
      setOrders(prev => [committedOrder, ...prev.filter(o => o.id !== committedOrder.id)]);
    } catch {}

    clearCart();
    return committedOrder;
  };

  // Dedicated single-order tracking lookup via verified server endpoint
  const trackOrder = async (
    orderNumberOrId: string,
    phone?: string
  ): Promise<{ order: Order | null; error?: string }> => {
    const term = orderNumberOrId.trim();
    if (!term) return { order: null };

    // Only bypass phone check when an authenticated owner/staff/customer inspects an exact loaded order they own
    if (isStaff || currentUser) {
      const inMem = orders.find(
        (o) =>
          (o.orderNumber?.toLowerCase() === term.toLowerCase() ||
            o.id?.toLowerCase() === term.toLowerCase()) &&
          (isStaff || (currentUser && o.userId === currentUser.uid))
      );
      if (inMem) return { order: inMem };
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentUser) {
        try {
          const idToken = await currentUser.getIdToken();
          headers.Authorization = `Bearer ${idToken}`;
        } catch {
          // Proceed as guest if token refresh fails
        }
      }

      const response = await fetch('/api/orders/track', {
        method: 'POST',
        headers,
        body: JSON.stringify({ orderNumberOrId: term, phone: phone?.trim() || '' })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.found && data.order) {
        return { order: data.order as Order };
      }
      return {
        order: null,
        error: typeof data.error === 'string' ? data.error : undefined
      };
    } catch (e) {
      console.warn('Track order lookup error:', e);
      return { order: null, error: 'تعذر الاتصال بخدمة تتبع الطلبات حالياً.' };
    }
  };

  // Affiliate Program Actions
  const applyForAffiliate = async (application: {
    name: string;
    phone: string;
    socialChannels: string;
    bankName?: string;
    accountHolder?: string;
    iban?: string;
    notes?: string;
  }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً لتقديم طلب الانضمام');
    const affId = `aff_${currentUser.uid}`;
    const timestamp = new Date().toISOString();
    // Generate suggested code from name
    const cleanName = application.name.split(' ')[0].replace(/[^a-zA-Z0-9\u0621-\u064A]/g, '');
    const suggestedCode = `${cleanName || 'FATEN'}${Math.floor(10 + Math.random() * 90)}`.toUpperCase();

    const newAffiliate: AffiliateProfile = {
      id: affId,
      userId: currentUser.uid,
      name: application.name,
      email: currentUser.email || '',
      phone: application.phone,
      status: 'pending',
      referralCode: suggestedCode,
      commissionType: 'percentage',
      commissionValue: 10,
      customerDiscountPercent: 10,
      totalClicks: 0,
      totalOrders: 0,
      totalSales: 0,
      totalEarnings: 0,
      paidEarnings: 0,
      pendingBalance: 0,
      bankName: application.bankName || '',
      accountHolder: application.accountHolder || application.name,
      iban: application.iban || '',
      socialChannels: application.socialChannels,
      notes: application.notes || '',
      appliedAt: timestamp
    };

    try {
      await setDoc(doc(db, 'affiliates', affId), newAffiliate);
    } catch (err) {
      console.error('Apply for affiliate error:', err);
      throw err;
    }
  };

  const approveAffiliate = async (
    affiliateId: string, 
    commissionType: 'percentage' | 'fixed', 
    commissionValue: number, 
    customerDiscountPercent: number, 
    referralCode: string
  ) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول بحساب الإدارة أولاً.');
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/affiliates/manage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        affiliateId,
        action: 'approve',
        commissionType,
        commissionValue,
        customerDiscountPercent,
        referralCode
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر اعتماد طلب المسوق.');
    }
  };

  const rejectAffiliate = async (affiliateId: string, notes?: string) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول بحساب الإدارة أولاً.');
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/affiliates/manage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        affiliateId,
        action: 'reject',
        notes
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر رفض طلب المسوق.');
    }
  };

  const updateAffiliate = async (affiliateId: string, updates: Partial<AffiliateProfile>) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول بحساب الإدارة أولاً.');
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/affiliates/manage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        affiliateId,
        action: 'update',
        updates
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر تحديث بيانات المسوق.');
    }
  };

  const requestPayout = async (amount: number, bankName: string, accountHolder: string, iban: string) => {
    if (!currentUser || !currentAffiliateProfile) throw new Error('لا يوجد حساب مسوق مرتبط');
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/affiliates/payout-request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        amount,
        bankName,
        accountHolder,
        iban
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر تسجيل طلب السحب.');
    }
  };

  const processPayout = async (
    payoutId: string, 
    status: 'approved' | 'paid' | 'rejected', 
    notes?: string, 
    transactionRef?: string
  ) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول بحساب الإدارة أولاً.');
    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/payouts/process', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        payoutId,
        status,
        notes,
        transactionRef
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر معالجة طلب السحب.');
    }
  };

  // Management functions (Server-authoritative order status + idempotent affiliate ledger updates)
  const updateOrderStatus = async (orderId: string, status: OrderStatus) => {
    const actor = currentUser || auth.currentUser;
    if (!actor) {
      throw new Error('يرجى تسجيل الدخول بحساب الإدارة أو الموظف أولاً.');
    }
    const idToken = await actor.getIdToken();
    const response = await fetch('/api/orders/status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ orderId, status, language })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'تعذر تحديث حالة الطلب حالياً.');
    }
    if (data.order) {
      const updatedOrder = data.order as Order;
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...updatedOrder } : o)));
    }
  };

  const deleteOrder = async (orderId: string) => {
    try {
      await deleteDoc(doc(db, 'orders', orderId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `orders/${orderId}`);
      throw error;
    }
  };

  const saveProduct = async (productData: Partial<Product> & { name: string; price: number; category: string }): Promise<string> => {
    const isNew = !productData.id;
    const prodId = productData.id || `prod_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const timestamp = new Date().toISOString();

    const inferredDiscountEnabled =
      productData.discountEnabled !== undefined
        ? Boolean(productData.discountEnabled)
        : Boolean(
            typeof productData.salePrice === 'number' &&
              productData.salePrice > 0 &&
              productData.salePrice < Number(productData.price)
          );

    const discountValidation = validateProductDiscountInput({
      price: Number(productData.price),
      salePrice: productData.salePrice,
      discountEnabled: inferredDiscountEnabled,
      discountStartDate: productData.discountStartDate,
      discountEndDate: productData.discountEndDate,
      discountNoEndDate: productData.discountNoEndDate ?? !productData.discountEndDate
    });

    if (!discountValidation.valid) {
      throw new Error(discountValidation.error || 'بيانات التسعير والخصم غير صالحة.');
    }

    const cleanImg = (productData.image && !productData.image.includes('unsplash.com')) ? productData.image : '';
    const cleanImgs = (productData.images || []).filter(i => i && !i.includes('unsplash.com'));

    const normalizedColors = Array.isArray(productData.colors)
      ? productData.colors.map(c => ({
          id: c.id || `clr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: c.name.trim(),
          ...(c.nameEn ? { nameEn: c.nameEn.trim() } : {}),
          ...(c.hex ? { hex: c.hex } : {}),
          stock: Math.max(0, Number(c.stock) || 0),
          isActive: c.isActive ?? true
        }))
      : [];

    // When colors exist and caller didn't compute overall stock explicitly, compute active color sum
    const computedStock = normalizedColors.length > 0 && productData.stock === undefined
      ? normalizedColors.filter(c => c.isActive !== false).reduce((sum, c) => sum + c.stock, 0)
      : (productData.stock !== undefined ? Number(productData.stock) : 10);

    const sizesValidation = validateCustomSizesInput(productData.sizes || []);
    if (!sizesValidation.valid) {
      throw new Error(sizesValidation.error || 'بيانات الأحجام غير صالحة.');
    }

    const addonsValidation = validateCustomAddonsInput(productData.addons || []);
    if (!addonsValidation.valid) {
      throw new Error(addonsValidation.error || 'بيانات الإضافات الفاخرة غير صالحة.');
    }

    const prevProd = rawProducts.find((p) => p.id === prodId);
    const fullProductRaw: Record<string, any> = {
      id: prodId,
      name: productData.name,
      nameEn: productData.nameEn ?? prevProd?.nameEn ?? '',
      description: productData.description || '',
      descriptionEn: productData.descriptionEn ?? prevProd?.descriptionEn ?? '',
      ...((productData.careInstructions ?? prevProd?.careInstructions)
        ? { careInstructions: productData.careInstructions ?? prevProd?.careInstructions }
        : {}),
      ...((productData.careInstructionsEn ?? prevProd?.careInstructionsEn)
        ? { careInstructionsEn: productData.careInstructionsEn ?? prevProd?.careInstructionsEn }
        : {}),
      price: discountValidation.normalizedPrice,
      discountEnabled: discountValidation.discountEnabled,
      discountNoEndDate: discountValidation.discountNoEndDate,
      category: productData.category,
      categoryName: categories.find(c => c.slug === productData.category)?.name || 'عام',
      ...((productData.categoryNameEn ?? categories.find(c => c.slug === productData.category)?.nameEn ?? prevProd?.categoryNameEn)
        ? { categoryNameEn: productData.categoryNameEn ?? categories.find(c => c.slug === productData.category)?.nameEn ?? prevProd?.categoryNameEn }
        : {}),
      image: cleanImg,
      images: cleanImgs.length ? cleanImgs : (cleanImg ? [cleanImg] : []),
      ...(((productData.videoUrl ?? prevProd?.videoUrl) || '').trim()
        ? { videoUrl: ((productData.videoUrl ?? prevProd?.videoUrl) || '').trim() }
        : {}),
      stock: computedStock,
      colors: normalizedColors,
      isActive: productData.isActive ?? true,
      featured: productData.featured ?? false,
      isBestSeller: productData.isBestSeller ?? false,
      isNew: productData.isNew ?? isNew,
      flowerType: productData.flowerType || 'natural',
      sizes: sizesValidation.normalizedSizes,
      addons: addonsValidation.normalizedAddons,
      occasions: Array.isArray(productData.occasions) ? productData.occasions : [],
      rating: typeof productData.rating === 'number' ? productData.rating : 0,
      reviewsCount: typeof productData.reviewsCount === 'number' ? productData.reviewsCount : 0,
      allowCardMessage: productData.allowCardMessage ?? true,
      ...((productData.translationMeta ?? prevProd?.translationMeta)
        ? { translationMeta: productData.translationMeta ?? prevProd?.translationMeta }
        : {}),
      createdAt: productData.createdAt || timestamp,
      updatedAt: timestamp
    };

    if (discountValidation.discountEnabled && discountValidation.normalizedSalePrice) {
      fullProductRaw.salePrice = discountValidation.normalizedSalePrice;
    }
    if (discountValidation.discountStartDate) {
      fullProductRaw.discountStartDate = discountValidation.discountStartDate;
    }
    if (!discountValidation.discountNoEndDate && discountValidation.discountEndDate) {
      fullProductRaw.discountEndDate = discountValidation.discountEndDate;
    }

    const fullProduct = stripUndefinedDeep(fullProductRaw);
    const discountCfg = stripUndefinedDeep({
      ...buildStoreProductDiscountConfig(discountValidation, timestamp),
      // Mirror videoUrl into storeSettings: live Firestore rules reject the
      // full product document, and the legacy fallback strips videoUrl, so
      // without this mirror the video never persists.
      videoUrl: ((productData.videoUrl ?? prevProd?.videoUrl) || '').trim()
    });

    const persistDiscountSettingsEntry = async () => {
      const nextProductDiscounts = {
        ...(settings.productDiscounts || {}),
        [prodId]: discountCfg
      };
      await setDoc(
        doc(db, 'storeSettings', 'general'),
        stripUndefinedDeep({
          storeName: settings.storeName || INITIAL_SETTINGS.storeName,
          productDiscounts: nextProductDiscounts,
          updatedAt: timestamp
        }),
        { merge: true }
      );
      setSettings((prev) => ({
        ...prev,
        productDiscounts: nextProductDiscounts
      }));
    };

    try {
      const notifyStockChange = () => {
        if (auth.currentUser) {
          auth.currentUser
            .getIdToken()
            .then((idToken) =>
              fetch('/api/email/events/stock-check', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
                body: JSON.stringify({ productId: prodId })
              })
            )
            .catch(() => {});
        }
      };

      await setDoc(doc(db, 'products', prodId), fullProduct);
      // Always mirror discount schedule + videoUrl into storeSettings so the
      // video survives even when live rules strip it from the product doc.
      await persistDiscountSettingsEntry().catch(() => {});
      notifyStockChange();
      // Non-blocking background AI translation (never blocks saving the Arabic product)
      void triggerAutoTranslate('product', prodId);
      return prodId;
    } catch (error: any) {
      const code = String(error?.code || '');
      const msg = String(error?.message || '').toLowerCase();
      if (code.includes('permission-denied') || msg.includes('permission')) {
        // Fallback for live Firestore rules where `products` document allowlist does not yet include `discount*` fields:
        // write rules-compatible product document (with original `price` + active `salePrice` only)
        // and store full discount schedule metadata inside `storeSettings/general.productDiscounts`.
        try {
          const rulesSafeProduct = toLegacyRulesCompatibleProduct(fullProduct);
          await setDoc(doc(db, 'products', prodId), rulesSafeProduct);
          await persistDiscountSettingsEntry();
          if (auth.currentUser) {
            auth.currentUser
              .getIdToken()
              .then((idToken) =>
                fetch('/api/email/events/stock-check', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
                  body: JSON.stringify({ productId: prodId })
                })
              )
              .catch(() => {});
          }
          return prodId;
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.WRITE, `products/${prodId}`);
          throw fallbackErr;
        }
      }
      handleFirestoreError(error, OperationType.WRITE, `products/${prodId}`);
      throw error;
    }
  };

  const toggleProductActive = async (productId: string, isActive: boolean) => {
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'products', productId), {
        isActive,
        updatedAt: now
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
      throw error;
    }
  };

  const deleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      if (settings.productDiscounts?.[productId]) {
        const nextProductDiscounts = { ...(settings.productDiscounts || {}) };
        delete nextProductDiscounts[productId];
        await setDoc(
          doc(db, 'storeSettings', 'general'),
          {
            storeName: settings.storeName || INITIAL_SETTINGS.storeName,
            productDiscounts: nextProductDiscounts,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
      throw error;
    }
  };

  // Packages Management CRUD
  const savePackage = async (
    pkgData: Partial<GiftPackage> & { name: string; price: number; items: PackageContentItem[]; occasionIds: string[] }
  ): Promise<string> => {
    const pkgId = pkgData.id || `pkg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const timestamp = new Date().toISOString();

    const sizesValidation = validateCustomSizesInput(pkgData.sizes || []);
    if (!sizesValidation.valid) {
      throw new Error(sizesValidation.error || 'بيانات الأحجام للباقة غير صالحة.');
    }

    const addonsValidation = validateCustomAddonsInput(pkgData.addons || []);
    if (!addonsValidation.valid) {
      throw new Error(addonsValidation.error || 'بيانات الإضافات الفاخرة للباقة غير صالحة.');
    }

    const cleanImages = (pkgData.images || []).filter(Boolean);
    const mainImage = pkgData.image || cleanImages[0] || '';

    // Strictly conform to live firestore.rules `isValidPackage` allowlist,
    // while storing custom sizes & luxury addons safely in `storeSettings/general.packageCustomizations`.
    const fullPackageRaw: Record<string, any> = {
      id: pkgId,
      name: pkgData.name.trim(),
      nameEn: (pkgData.nameEn || '').trim(),
      description: (pkgData.description || '').trim(),
      descriptionEn: (pkgData.descriptionEn || '').trim(),
      image: mainImage,
      images: cleanImages.length > 0 ? cleanImages : (mainImage ? [mainImage] : []),
      price: Number(pkgData.price),
      items: pkgData.items.map(it => ({
        productId: it.productId,
        ...(it.productName ? { productName: it.productName } : {}),
        ...(it.productNameEn ? { productNameEn: it.productNameEn } : {}),
        quantity: Math.max(1, Number(it.quantity) || 1),
        ...(it.colorId ? { colorId: it.colorId } : {}),
        ...(it.colorName ? { colorName: it.colorName } : {})
      })),
      occasionIds: Array.isArray(pkgData.occasionIds) ? pkgData.occasionIds : [],
      isActive: pkgData.isActive ?? true,
      displayOrder: pkgData.displayOrder ?? (packages.length + 1),
      allowCardMessage: pkgData.allowCardMessage ?? true,
      createdAt: pkgData.createdAt || timestamp,
      updatedAt: timestamp
    };

    if (typeof pkgData.originalPrice === 'number' && pkgData.originalPrice > 0) {
      fullPackageRaw.originalPrice = Number(pkgData.originalPrice);
    }

    const fullPackage = stripUndefinedDeep(fullPackageRaw);
    const nextCustomizations = stripUndefinedDeep({
      ...(settings.packageCustomizations || {}),
      [pkgId]: {
        sizes: sizesValidation.normalizedSizes,
        addons: addonsValidation.normalizedAddons,
        updatedAt: timestamp
      }
    });

    try {
      await setDoc(doc(db, 'packages', pkgId), fullPackage);
      await setDoc(
        doc(db, 'storeSettings', 'general'),
        stripUndefinedDeep({
          storeName: settings.storeName || INITIAL_SETTINGS.storeName,
          packageCustomizations: nextCustomizations,
          updatedAt: timestamp
        }),
        { merge: true }
      );
      setSettings((prev) => ({
        ...prev,
        packageCustomizations: nextCustomizations
      }));
      void triggerAutoTranslate('package', pkgId);
      return pkgId;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `packages/${pkgId}`);
      throw error;
    }
  };

  const togglePackageActive = async (packageId: string, isActive: boolean) => {
    try {
      await updateDoc(doc(db, 'packages', packageId), {
        isActive,
        updatedAt: new Date().toISOString()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `packages/${packageId}`);
      throw error;
    }
  };

  const deletePackage = async (packageId: string) => {
    try {
      await deleteDoc(doc(db, 'packages', packageId));
      if (settings.packageCustomizations?.[packageId]) {
        const nextCustomizations = { ...(settings.packageCustomizations || {}) };
        delete nextCustomizations[packageId];
        await setDoc(
          doc(db, 'storeSettings', 'general'),
          {
            storeName: settings.storeName || INITIAL_SETTINGS.storeName,
            packageCustomizations: nextCustomizations,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `packages/${packageId}`);
      throw error;
    }
  };

  const reorderPackages = async (orderedPackages: GiftPackage[]) => {
    try {
      const now = new Date().toISOString();
      await Promise.all(
        orderedPackages.map((pkg, idx) =>
          updateDoc(doc(db, 'packages', pkg.id), {
            displayOrder: idx + 1,
            updatedAt: now
          })
        )
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'packages/reorder');
      throw error;
    }
  };

  // Occasions Management CRUD
  const saveOccasion = async (occasionData: Partial<OccasionInfo> & { name: string }): Promise<string> => {
    const rawId = occasionData.id
      ? occasionData.id.replace(/[^a-zA-Z0-9_-]/g, '_')
      : sanitizeSlugId(occasionData.nameEn || occasionData.name, 'occ');
    const occasionId = rawId.startsWith('occ') || occasionData.id ? rawId : `occ_${rawId}`;
    const timestamp = new Date().toISOString();

    const prevOcc = customOccasions.find((o) => o.id === occasionId);
    const fullOccasion: OccasionInfo = {
      id: occasionId,
      name: occasionData.name.trim(),
      nameEn: (occasionData.nameEn ?? prevOcc?.nameEn ?? occasionData.name).trim(),
      emoji: (occasionData.emoji || '💐').trim(),
      description: (occasionData.description || '').trim(),
      ...((occasionData.descriptionEn ?? prevOcc?.descriptionEn)
        ? { descriptionEn: occasionData.descriptionEn ?? prevOcc?.descriptionEn }
        : {}),
      badge: (occasionData.badge || 'مناسبة خاصة').trim(),
      ...((occasionData.badgeEn ?? prevOcc?.badgeEn)
        ? { badgeEn: occasionData.badgeEn ?? prevOcc?.badgeEn }
        : {}),
      bgGradient: occasionData.bgGradient || 'from-pink-500/15 via-rose-400/10 to-amber-200/15',
      isActive: occasionData.isActive ?? true,
      order: occasionData.order ?? (occasions.length + 1),
      isDefault: occasionData.isDefault ?? false,
      ...((occasionData.translationMeta ?? prevOcc?.translationMeta)
        ? { translationMeta: occasionData.translationMeta ?? prevOcc?.translationMeta }
        : {}),
      createdAt: occasionData.createdAt || timestamp,
      updatedAt: timestamp
    };

    try {
      await setDoc(doc(db, 'occasions', occasionId), fullOccasion);
      void triggerAutoTranslate('occasion', occasionId);
      return occasionId;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `occasions/${occasionId}`);
      throw error;
    }
  };

  const deleteOccasion = async (occasionId: string) => {
    try {
      await deleteDoc(doc(db, 'occasions', occasionId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `occasions/${occasionId}`);
      throw error;
    }
  };

  const saveCategory = async (categoryData: Partial<Category> & { name: string; slug: string }) => {
    const cleanSlug = sanitizeSlugId(categoryData.slug || categoryData.nameEn || categoryData.name, 'cat');
    const catId = categoryData.id
      ? categoryData.id.replace(/[^a-zA-Z0-9_-]/g, '_')
      : `cat_${cleanSlug}`;
    const prevCat = categories.find((c) => c.id === catId);
    const cleanCatImg = (categoryData.image && !categoryData.image.includes('unsplash.com')) ? categoryData.image : '';
    const fullCategory: Category = {
      id: catId,
      name: categoryData.name.trim(),
      nameEn: (categoryData.nameEn ?? prevCat?.nameEn ?? '').trim(),
      slug: cleanSlug,
      image: cleanCatImg,
      description: (categoryData.description || '').trim(),
      ...((categoryData.descriptionEn ?? prevCat?.descriptionEn)
        ? { descriptionEn: categoryData.descriptionEn ?? prevCat?.descriptionEn }
        : {}),
      order: Number(categoryData.order ?? (categories.length + 1)),
      ...((categoryData.translationMeta ?? prevCat?.translationMeta)
        ? { translationMeta: categoryData.translationMeta ?? prevCat?.translationMeta }
        : {})
    };

    try {
      await setDoc(doc(db, 'categories', catId), fullCategory);
      void triggerAutoTranslate('category', catId);
      // Sync categoryName on linked products if name was updated
      const linkedProducts = products.filter(p => p.category === cleanSlug && p.categoryName !== fullCategory.name);
      if (linkedProducts.length > 0) {
        await Promise.all(
          linkedProducts.map(p =>
            updateDoc(doc(db, 'products', p.id), {
              categoryName: fullCategory.name,
              updatedAt: new Date().toISOString()
            }).catch(() => {})
          )
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `categories/${catId}`);
      throw error;
    }
  };

  const deleteCategory = async (categoryId: string) => {
    const targetCategory = categories.find(c => c.id === categoryId);
    if (targetCategory) {
      const linkedProducts = products.filter(p => p.category === targetCategory.slug);
      if (linkedProducts.length > 0) {
        throw new Error(`لا يمكن حذف تصنيف "${targetCategory.name}" لأنه مرتبط بـ ${linkedProducts.length} منتج. يرجى نقل المنتجات إلى تصنيف آخر أو إخفاء التصنيف بدلاً من الحذف.`);
      }
    }
    try {
      await deleteDoc(doc(db, 'categories', categoryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `categories/${categoryId}`);
      throw error;
    }
  };

  const reorderCategories = async (orderedCategories: Category[]) => {
    try {
      await Promise.all(
        orderedCategories.map((cat, idx) =>
          updateDoc(doc(db, 'categories', cat.id), {
            order: idx + 1
          })
        )
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'categories/reorder');
      throw error;
    }
  };

  const reassignProductsCategory = async (fromSlug: string, toSlug: string): Promise<number> => {
    const targetCat = categories.find(c => c.slug === toSlug);
    if (!targetCat) {
      throw new Error('التصنيف المستهدف غير موجود');
    }
    const matching = products.filter(p => p.category === fromSlug);
    if (matching.length === 0) return 0;

    const now = new Date().toISOString();
    await Promise.all(
      matching.map(p =>
        updateDoc(doc(db, 'products', p.id), {
          category: targetCat.slug,
          categoryName: targetCat.name,
          updatedAt: now
        })
      )
    );
    return matching.length;
  };

  const saveSettings = async (newSettings: StoreSettings) => {
    try {
      const announcementActive = newSettings.announcementSettings !== undefined
        ? newSettings.announcementSettings.enabled
        : (newSettings.announcementActive ?? true);
      
      const firstActiveMsg = newSettings.announcementSettings?.messages?.find(m => m.isActive)?.text;
      const announcementText = firstActiveMsg || newSettings.announcementText || INITIAL_SETTINGS.announcementText;

      const payload: StoreSettings = {
        ...newSettings,
        announcementActive,
        announcementText,
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'storeSettings', 'general'), payload);
      void triggerAutoTranslate('settings', 'general');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'storeSettings/general');
      throw error;
    }
  };

  const buildStoreMediaTransport = () => ({
    bucketName: firebaseConfig.storageBucket || '',
    uploadResumable: (
      storagePath: string,
      blob: Blob,
      metadata: { contentType: string; customMetadata?: Record<string, string> }
    ) => uploadBytesResumable(storageRef(storage, storagePath), blob, metadata),
    getDownloadURL: (refObj: unknown) => getDownloadURL(refObj as any),
    deleteObjectByPath: async (storagePath: string) => {
      await deleteObject(storageRef(storage, storagePath));
    },
    compressForInlineFallback: compressImageToSafeDataUrlInBrowser
  });

  const uploadStoreLogo = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    const previousLogoStoragePath = settings.logoStoragePath;

    const uploadResult = await uploadStoreMediaAsset({
      file,
      folder: 'store',
      prefix: 'logo',
      maxBytes: DEFAULT_MAX_IMAGE_BYTES,
      uploadedByEmail: currentUser?.email || undefined,
      isAuthorizedStaff: Boolean(isStaff && serverStaffVerified && currentUser),
      allowInlineFallbackWhenBucketMissing: true,
      onProgress: options?.onProgress,
      transport: buildStoreMediaTransport()
    });

    options?.onResult?.(uploadResult);

    // Persist in central storeSettings document BEFORE touching any previous logo
    const updatedSettings: StoreSettings = {
      ...settings,
      logoUrl: uploadResult.url,
      logoStoragePath: uploadResult.storagePath,
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'storeSettings', 'general'), updatedSettings);
      setSettings(updatedSettings);
    } catch (firestoreErr) {
      if (uploadResult.storagePath) {
        await deleteObject(storageRef(storage, uploadResult.storagePath)).catch(() => {});
      }
      handleFirestoreError(firestoreErr, OperationType.WRITE, 'storeSettings/general');
      throw firestoreErr;
    }

    // Only delete old logo object AFTER replacement upload + Firestore persistence succeeded
    if (
      uploadResult.storageProvider === 'firebase_storage' &&
      previousLogoStoragePath &&
      previousLogoStoragePath !== uploadResult.storagePath
    ) {
      void deleteObject(storageRef(storage, previousLogoStoragePath)).catch((cleanupErr) => {
        console.warn('Previous store logo cleanup warning:', cleanupErr);
      });
    }

    return uploadResult.url;
  };

  const removeStoreLogo = async (): Promise<void> => {
    if (!isStaff || !serverStaffVerified || !currentUser) {
      throw new Error('غير مصرح لك بحذف شعار المتجر.');
    }
    try {
      if (settings.logoStoragePath) {
        try {
          const fileRef = storageRef(storage, settings.logoStoragePath);
          await deleteObject(fileRef);
        } catch (storageErr) {
          console.warn('Could not delete old logo from storage, proceeding with settings update:', storageErr);
        }
      }

      const updatedSettings: StoreSettings = {
        ...settings,
        logoUrl: '',
        logoStoragePath: '',
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'storeSettings', 'general'), updatedSettings);
      setSettings(updatedSettings);
    } catch (error) {
      console.error('Failed to remove store logo:', error);
      throw error;
    }
  };

  const saveCoupon = async (couponData: Partial<Coupon> & { code: string; discountValue: number }) => {
    const couponId = couponData.code.trim().toUpperCase();
    const fullCoupon: Coupon = stripUndefinedDeep({
      id: couponId,
      code: couponData.code.toUpperCase(),
      discountType: couponData.discountType || 'percentage',
      discountValue: Number(couponData.discountValue),
      minOrderAmount: Number(couponData.minOrderAmount ?? 0),
      isActive: couponData.isActive ?? true,
      usageCount: couponData.usageCount || 0,
      ...(couponData.expiresAt ? { expiresAt: couponData.expiresAt } : {}),
      ...(typeof couponData.maxUses === 'number' ? { maxUses: couponData.maxUses } : {}),
      updatedAt: new Date().toISOString()
    });

    try {
      await setDoc(doc(db, 'coupons', couponId), fullCoupon);
      if (couponData.id && couponData.id !== couponId) {
        await deleteDoc(doc(db, 'coupons', couponData.id)).catch(() => undefined);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `coupons/${couponId}`);
      throw error;
    }
  };

  const deleteCoupon = async (couponId: string) => {
    try {
      await deleteDoc(doc(db, 'coupons', couponId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `coupons/${couponId}`);
      throw error;
    }
  };

  // Public storefront product reviews: ONLY approved reviews (never expose pending/rejected)
  const getProductReviews = (productId: string): ProductReview[] => {
    return reviews.filter((r) => r.productId === productId && isReviewApproved(r));
  };

  // Optional non-blocking customer self-check against server completed orders
  const verifyMyProductPurchase = async (
    productId: string
  ): Promise<{ verified: boolean; verifiedOrderId: string | null }> => {
    if (!currentUser || !productId) {
      return { verified: false, verifiedOrderId: null };
    }
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/reviews/verify-purchase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ productId })
      });
      if (!res.ok) {
        return { verified: false, verifiedOrderId: null };
      }
      const data = await res.json().catch(() => null);
      return {
        verified: Boolean(data?.success && data?.verified),
        verifiedOrderId: typeof data?.verifiedOrderId === 'string' ? data.verifiedOrderId : null
      };
    } catch {
      return { verified: false, verifiedOrderId: null };
    }
  };

  const buildReviewWorkflowDeps = (): ReviewWorkflowDeps => ({
    currentUser,
    userProfileDisplayName: userProfile?.displayName,
    isStaff,
    serverStaffVerified,
    products,
    reviews,
    inFlightKeys: inFlightReviewKeysRef.current,
    recentSubmissions: recentReviewSubmissionsRef.current,
    deleteFieldSentinel: () => deleteField(),
    fetchFn: fetch,
    blobToBase64: blobToBase64Data,
    base64ToBlob,
    reencodeWithoutExif: reencodeImageBlobWithoutExif,
    validateImageFile: validateReviewImageFile,
    uploadStorageObject: async (objectPath, blob, contentType) => {
      const snap = await uploadBytes(storageRef(storage, objectPath), blob, { contentType });
      return getDownloadURL(snap.ref);
    },
    deleteStorageObject: async (objectPath) => {
      await deleteObject(storageRef(storage, objectPath));
    },
    setReviewDoc: async (reviewId, review) => {
      await setDoc(doc(db, 'reviews', reviewId), review);
    },
    getReviewDoc: async (reviewId) => {
      const snap = await getDoc(doc(db, 'reviews', reviewId));
      return snap.exists() ? ({ ...(snap.data() as ProductReview), id: snap.id }) : null;
    },
    createBatch: () => {
      const batch = writeBatch(db);
      const docRefFromPath = (pathStr: string) => {
        const parts = pathStr.split('/').filter(Boolean);
        return doc(db, parts[0], ...parts.slice(1));
      };
      return {
        update: (pathStr, data) => {
          batch.update(docRefFromPath(pathStr), data);
        },
        set: (pathStr, data) => {
          batch.set(docRefFromPath(pathStr), data);
        },
        delete: (pathStr) => {
          batch.delete(docRefFromPath(pathStr));
        },
        commit: () => batch.commit()
      };
    },
    onReviewAdded: (newReview) => {
      setReviews((prev) => [newReview, ...prev.filter((r) => r.id !== newReview.id)]);
    },
    onModerationCommitted: ({ nextReviews, productId, stats, auditLog }) => {
      setReviews(nextReviews);
      setRawProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, rating: stats.averageRating, reviewsCount: stats.totalCount }
            : p
        )
      );
      setReviewAuditLogs((prev) => [auditLog, ...prev]);
    }
  });

  const uploadReviewImages = async (productId: string, files: File[]): Promise<string[]> => {
    return uploadReviewImagesWorkflow(buildReviewWorkflowDeps(), productId, files);
  };

  const addProductReview = async (reviewData: {
    productId: string;
    rating: number;
    comment?: string;
    userName: string;
    images?: string[];
    files?: File[];
    clientSubmissionKey?: string;
  }): Promise<ProductReview> => {
    try {
      const createdReview = await addProductReviewWorkflow(buildReviewWorkflowDeps(), {
        productId: reviewData.productId,
        rating: reviewData.rating,
        comment: reviewData.comment,
        userName: reviewData.userName,
        files: reviewData.files,
        clientSubmissionKey: reviewData.clientSubmissionKey
      });
      if (createdReview?.id && auth.currentUser) {
        auth.currentUser
          .getIdToken()
          .then((idToken) =>
            fetch('/api/email/events/review-submitted', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({ reviewId: createdReview.id })
            })
          )
          .catch(() => {});
      }
      return createdReview;
    } catch (error: any) {
      if (error?.code && String(error.code).includes('firestore')) {
        handleFirestoreError(error, OperationType.CREATE, 'reviews');
      }
      throw error;
    }
  };

  const moderateProductReview = async (
    reviewId: string,
    status: 'approved' | 'rejected',
    moderationNote?: string
  ) => {
    try {
      await moderateProductReviewWorkflow(
        buildReviewWorkflowDeps(),
        reviewId,
        status,
        moderationNote
      );
    } catch (error: any) {
      if (error?.code && String(error.code).includes('permission-denied')) {
        handleFirestoreError(error, OperationType.UPDATE, `reviews/${reviewId}`);
      }
      throw error;
    }
  };

  const deleteProductReview = async (reviewId: string, reason?: string) => {
    try {
      await deleteProductReviewWorkflow(buildReviewWorkflowDeps(), reviewId, reason);
    } catch (error: any) {
      if (error?.code && String(error.code).includes('permission-denied')) {
        handleFirestoreError(error, OperationType.DELETE, `reviews/${reviewId}`);
      }
      throw error;
    }
  };

  // Active Banners (scheduled + active, with valid non-empty image)
  const activeBanners = React.useMemo(() => {
    const now = new Date();
    return banners
      .filter((b) => isBannerActiveAt(b, now))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [banners]);

  const bannerSliderSettings: BannerSliderSettings = React.useMemo(() => {
    return {
      ...DEFAULT_BANNER_SLIDER_SETTINGS,
      ...(settings.bannerSliderSettings || {})
    };
  }, [settings.bannerSliderSettings]);

  const addBanner = async (bannerData: Omit<Banner, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> => {
    try {
      const bannerId = `banner_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const { firestoreData, bannerState } = buildBannerCreatePayload(bannerData, {
        id: bannerId,
        defaultOrder: banners.length + 1
      });
      await setDoc(doc(db, 'banners', bannerId), firestoreData);
      setBanners((prev) => {
        const next = prev.some((b) => b.id === bannerId)
          ? prev.map((b) => (b.id === bannerId ? bannerState : b))
          : [...prev, bannerState];
        return next.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      });
      void triggerAutoTranslate('banner', bannerId);
      return bannerId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'banners');
      throw error;
    }
  };

  const updateBanner = async (id: string, updates: Partial<Banner>): Promise<void> => {
    try {
      const existingBanner = banners.find((b) => b.id === id);
      const { firestoreUpdate, applyToBannerState } = buildBannerUpdatePayload(updates, {
        deleteFieldSentinel: () => deleteField(),
        existingBanner
      });
      await updateDoc(doc(db, 'banners', id), firestoreUpdate);
      setBanners((prev) =>
        prev
          .map((b) => (b.id === id ? applyToBannerState(b) : b))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      );
      if (updates.title !== undefined || updates.subtitle !== undefined || updates.altText !== undefined || updates.buttonText !== undefined) {
        void triggerAutoTranslate('banner', id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `banners/${id}`);
      throw error;
    }
  };

  const deleteBanner = async (id: string): Promise<void> => {
    try {
      await deleteDoc(doc(db, 'banners', id));
      setBanners(prev => prev.filter(b => b.id !== id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `banners/${id}`);
      throw error;
    }
  };

  const reorderBanners = async (orderedBanners: Banner[]): Promise<void> => {
    try {
      const now = new Date().toISOString();
      const promises = orderedBanners.map((b, idx) => {
        const nextOrder = Math.min(1000, Math.max(0, idx + 1));
        return updateDoc(doc(db, 'banners', b.id), {
          order: nextOrder,
          updatedAt: now
        });
      });
      await Promise.all(promises);
      setBanners(
        orderedBanners.map((b, idx) => ({
          ...b,
          order: Math.min(1000, Math.max(0, idx + 1)),
          updatedAt: now
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'banners/reorder');
      throw error;
    }
  };

  const uploadImageFile = async (
    file: File,
    folder: 'banners' | 'products' | 'packages' | 'categories',
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    const maxBytes = folder === 'banners' ? BANNER_MAX_IMAGE_BYTES : DEFAULT_MAX_IMAGE_BYTES;
    const res = await uploadStoreMediaAsset({
      file,
      folder,
      prefix: folder.slice(0, 6),
      maxBytes,
      uploadedByEmail: currentUser?.email || undefined,
      isAuthorizedStaff: Boolean(isStaff && serverStaffVerified && currentUser),
      allowInlineFallbackWhenBucketMissing: true,
      onProgress: options?.onProgress,
      transport: buildStoreMediaTransport()
    });
    options?.onResult?.(res);
    return res.url;
  };

  const uploadBannerImage = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    return uploadImageFile(file, 'banners', options);
  };

  const uploadProductImage = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    return uploadImageFile(file, 'products', options);
  };

  const uploadProductVideo = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void }
  ): Promise<string> => {
    if (!isStaff || !serverStaffVerified || !currentUser) {
      throw new Error('غير مصرح لك برفع فيديوهات المنتجات. سجّلي الدخول بحساب إدارة المتجر.');
    }
    const ext = (file.name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    const mimeByExt: Record<string, string> = {
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime'
    };
    const contentType = mimeByExt[ext];
    if (!contentType || (file.type && !file.type.startsWith('video/'))) {
      throw new Error('صيغة الفيديو غير مدعومة. الصيغ المسموحة: MP4 أو WebM أو MOV.');
    }
    const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
    if (!file.size || file.size > MAX_VIDEO_BYTES) {
      throw new Error('حجم الفيديو يتجاوز الحد الأقصى (50 ميجابايت). اختاري فيديو أقصر أو مضغوطًا.');
    }
    options?.onProgress?.({ percent: 0, bytesTransferred: 0, totalBytes: file.size });
    try {
      // Free Supabase Storage via a server-signed URL; no secret in the browser
      // and no Firebase Blaze upgrade needed.
      const idToken = await currentUser.getIdToken();
      const signRes = await fetch('/api/admin/product-video/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ ext, size: file.size })
      });
      const signData = await signRes.json().catch(() => null);
      if (!signRes.ok || !signData?.uploadUrl || !signData?.publicUrl) {
        throw new Error(signData?.error || 'تعذر تجهيز رفع الفيديو الآن.');
      }
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', signData.uploadUrl);
        xhr.setRequestHeader('Content-Type', contentType);
        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return;
          options?.onProgress?.({
            percent: Math.min(99, Math.round((event.loaded / event.total) * 100)),
            bytesTransferred: event.loaded,
            totalBytes: event.total
          });
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('upload ' + xhr.status)));
        xhr.onerror = () => reject(new Error('upload network error'));
        xhr.send(file);
      });
      options?.onProgress?.({ percent: 100, bytesTransferred: file.size, totalBytes: file.size });
      return signData.publicUrl as string;
    } catch (err) {
      if (err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) throw err;
      throw new Error('تعذر رفع الفيديو إلى التخزين المجاني. أعيدي المحاولة، أو الصقي رابط فيديو مباشر في الحقل.');
    }
  };

  const uploadPackageImage = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    return uploadImageFile(file, 'packages', options);
  };

  const uploadCategoryImage = async (
    file: File,
    options?: { onProgress?: (progress: UploadProgressInfo) => void; onResult?: (res: StoreMediaUploadResult) => void }
  ): Promise<string> => {
    return uploadImageFile(file, 'categories', options);
  };

  // Safe image protection: preserve all product, category, and banner images from automatic or unintended deletion
  const clearAllMockImages = async () => {
    return { productsCleaned: 0, categoriesCleaned: 0, bannersCleaned: 0 };
  };

  const updateBannerSliderSettings = async (sliderSettings: Partial<BannerSliderSettings>): Promise<void> => {
    try {
      const merged: BannerSliderSettings = {
        ...DEFAULT_BANNER_SLIDER_SETTINGS,
        ...(settings.bannerSliderSettings || {}),
        ...sliderSettings
      };
      const newSettings: StoreSettings = {
        ...settings,
        bannerSliderSettings: merged,
        updatedAt: new Date().toISOString()
      };
      await saveSettings(newSettings);
      setSettings(newSettings);
    } catch (error) {
      console.error('Failed to update banner slider settings:', error);
      throw error;
    }
  };

  const updateFilterSettings = async (next: FilterSettings): Promise<void> => {
    const newSettings: StoreSettings = {
      ...settings,
      filterSettings: next,
      updatedAt: new Date().toISOString()
    };
    await saveSettings(newSettings);
    setSettings(newSettings);
  };

  const toggleCategoryVisibility = async (categorySlug: string, isVisible: boolean): Promise<void> => {
    const currentHidden = filterSettings.hiddenCategorySlugs || [];
    const nextHidden = isVisible
      ? currentHidden.filter(slug => slug !== categorySlug)
      : Array.from(new Set([...currentHidden, categorySlug]));
    await updateFilterSettings({
      ...filterSettings,
      hiddenCategorySlugs: nextHidden
    });
  };

  const updateBottomNavSettings = async (next: BottomNavSettings): Promise<void> => {
    // Reject unsafe URL schemes on any custom link before persisting
    for (const link of next.links) {
      if (link.linkType === 'custom' && !isSafeNavigationUrl(link.target)) {
        throw new Error(`الرابط "${link.label}" يحتوي على صيغة رابط غير آمنة أو غير صالحة`);
      }
    }

    const newSettings: StoreSettings = {
      ...settings,
      bottomNavSettings: next,
      updatedAt: new Date().toISOString()
    };
    await saveSettings(newSettings);
    setSettings(newSettings);
  };

  // Safe guard: Disabled auto-seeding mock data to prevent overwriting production data
  const resetToInitialData = async () => {
    console.warn('resetToInitialData is permanently disabled in production to protect real catalog data.');
  };

  // ==========================================
  // Customer Support & AI Assistant Management
  // ==========================================
  const updateSupportSettings = async (next: SupportSettings): Promise<void> => {
    const newSettings: StoreSettings = {
      ...settings,
      supportSettings: next,
      updatedAt: new Date().toISOString()
    };
    await saveSettings(newSettings);
    setSettings(newSettings);
  };

  const updateSupportTicketStatus = async (ticketId: string, status: SupportTicketStatus): Promise<void> => {
    if (!isStaff) {
      throw new Error('غير مصرح لك بتعديل حالة التذكرة.');
    }
    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'supportTickets', ticketId), {
        status,
        updatedAt: nowIso,
        closedAt: status === 'closed' ? nowIso : null
      });
    } catch (error) {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const res = idToken
        ? await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ status })
          }).catch(() => null)
        : null;
      if (!res?.ok) {
        handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
        throw error;
      }
      const data = await res.json().catch(() => null);
      if (data?.ticket) {
        setFallbackSupportTickets((prev) =>
          prev.map((t) => (t.id === ticketId ? (data.ticket as SupportTicket) : t))
        );
      }
    }
  };

  const addSupportInternalNote = async (ticketId: string, note: string): Promise<void> => {
    if (!isStaff || !currentUser) {
      throw new Error('الملاحظات الداخلية متاحة لطاقم الإدارة فقط.');
    }
    const trimmed = note.trim();
    if (!trimmed) return;
    const noteId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const payload: SupportInternalNote = {
      id: noteId,
      ticketId,
      authorUid: currentUser.uid,
      authorName: userProfile?.displayName || currentUser.email || 'فريق الإدارة',
      note: trimmed,
      createdAt: new Date().toISOString()
    };
    try {
      await setDoc(doc(db, 'supportTickets', ticketId, 'internalNotes', noteId), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `supportTickets/${ticketId}/internalNotes/${noteId}`);
      throw error;
    }
  };

  const deleteSupportInternalNote = async (ticketId: string, noteId: string): Promise<void> => {
    if (!isStaff) {
      throw new Error('غير مصرح لك بحذف الملاحظات الداخلية.');
    }
    try {
      await deleteDoc(doc(db, 'supportTickets', ticketId, 'internalNotes', noteId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `supportTickets/${ticketId}/internalNotes/${noteId}`);
      throw error;
    }
  };

  const sendCustomerTicketFollowUp = async (ticketId: string, message: string): Promise<void> => {
    if (!currentUser) {
      throw new Error('يرجى تسجيل الدخول لإرسال متابعة على التذكرة.');
    }
    const target = supportTickets.find((t) => t.id === ticketId);
    if (!target || target.userId !== currentUser.uid) {
      throw new Error('لم يتم العثور على التذكرة ضمن حسابك.');
    }
    if (target.status === 'closed') {
      throw new Error('التذكرة مغلقة حالياً. يمكنك فتح تذكرة دعم جديدة.');
    }
    const trimmed = message.trim();
    if (trimmed.length < 2) return;

    const nowIso = new Date().toISOString();
    const msg: SupportMessage = {
      id: `msg_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
      senderRole: 'customer',
      senderName: userProfile?.displayName || target.customerName || 'العميل',
      message: trimmed,
      createdAt: nowIso
    };

    const nextStatus: SupportTicketStatus = target.status === 'replied' ? 'in_progress' : 'new';
    try {
      await updateDoc(doc(db, 'supportTickets', ticketId), {
        messages: [...(target.messages || []), msg],
        status: nextStatus,
        updatedAt: nowIso
      });
    } catch {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/follow-up`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ message: trimmed })
      });
      if (!res.ok) throw new Error('تعذر إرسال المتابعة حاليًا.');
      const data = await res.json().catch(() => null);
      if (data?.ticket) {
        setFallbackSupportTickets((prev) =>
          prev.map((t) => (t.id === ticketId ? (data.ticket as SupportTicket) : t))
        );
      }
    }
  };

  const uploadSupportAttachment = async (file: File): Promise<string> => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimes.includes(file.type)) {
      throw new Error('يرجى اختيار صورة بصيغة JPEG أو PNG أو WebP فقط.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('حجم الصورة يجب ألا يتجاوز 5 ميجابايت.');
    }

    if (currentUser) {
      try {
        const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
        const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
        const filePath = `support/${currentUser.uid}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${safeExt}`;
        const fileRef = storageRef(storage, filePath);
        const snap = await uploadBytes(fileRef, file, { contentType: file.type });
        return await getDownloadURL(snap.ref);
      } catch (storageErr) {
        console.warn('Support attachment storage upload failed, falling back to compressed image:', storageErr);
      }
    }

    // Guest or storage fallback: compress safely onto canvas so payload stays <= 500KB
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1100;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('تعذر معالجة الصورة في المتصفح.'));
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          if (dataUrl.length > 620000) {
            const smallerUrl = canvas.toDataURL('image/jpeg', 0.55);
            if (smallerUrl.length > 650000) {
              reject(new Error('الصورة كبيرة جداً حتى بعد الضغط. يرجى اختيار صورة أصغر.'));
              return;
            }
            resolve(smallerUrl);
          } else {
            resolve(dataUrl);
          }
        };
        img.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
        img.src = reader.result as string;
      };
      reader.onerror = () => reject(new Error('فشل قراءة الملف.'));
      reader.readAsDataURL(file);
    });
  };

  return (
    <StoreContext.Provider value={{
      currentUser,
      userProfile,
      isOwner,
      isAdmin,
      isStaff,
      serverStaffVerified,
      adminVerifyLoading,
      adminVerifyError,
      verifyAdminAccess,
      interactiveAuthSeq,
      isAffiliate,
      authLoading,
      loginWithGoogle,
      loginWithEmail,
      registerWithEmail,
      sendPasswordReset,
      sendEmailVerificationLink,
      reloadCurrentUser,
      changePassword,
      changeAccountEmail,
      linkEmailPasswordAccount,
      logout,
      updateUserProfile,
      allUsers,
      updateUserRole,
      products,
      visibleProducts,
      packages,
      visiblePackages,
      occasions,
      activeOccasions,
      categories,
      visibleCategories,
      filterSettings,
      bottomNavSettings,
      supportSettings,
      supportTickets,
      banners,
      activeBanners,
      settings,
      bannerSliderSettings,
      addBanner,
      updateBanner,
      deleteBanner,
      reorderBanners,
      uploadBannerImage,
      updateBannerSliderSettings,
      updateFilterSettings,
      updateBottomNavSettings,
      toggleCategoryVisibility,
      reorderCategories,
      reassignProductsCategory,
      language,
      setLanguage,
      toggleLanguage,
      triggerAutoTranslate,
      coupons,
      orders,
      loadingData,
      loadingPhase,
      packagesLoading,
      connectionError,
      retryStoreConnection,
      cart,
      addToCart,
      addPackageToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      cartTotalCount,
      cartSubtotal,
      wishlist,
      toggleWishlist,
      isInWishlist,
      clearWishlist,
      compareList,
      addToCompare,
      removeFromCompare,
      clearCompare,
      isInCompare,
      getBestSellerProducts,
      appliedCoupon,
      appliedAffiliate,
      activeReferralCode,
      applyCoupon,
      removeCoupon,
      createOrder,
      trackOrder,
      affiliates,
      payouts,
      currentAffiliateProfile,
      applyForAffiliate,
      approveAffiliate,
      rejectAffiliate,
      updateAffiliate,
      requestPayout,
      processPayout,
      updateOrderStatus,
      deleteOrder,
      saveProduct,
      toggleProductActive,
      deleteProduct,
      savePackage,
      togglePackageActive,
      deletePackage,
      reorderPackages,
      uploadPackageImage,
      saveOccasion,
      deleteOccasion,
      saveCategory,
      deleteCategory,
      saveSettings,
      uploadStoreLogo,
      removeStoreLogo,
      saveCoupon,
      deleteCoupon,
      reviews,
      reviewAuditLogs,
      getProductReviews,
      verifyMyProductPurchase,
      uploadReviewImages,
      addProductReview,
      moderateProductReview,
      deleteProductReview,
      uploadProductImage,
      uploadProductVideo,
      uploadCategoryImage,
      clearAllMockImages,
      resetToInitialData,
      updateSupportSettings,
      updateSupportTicketStatus,
      addSupportInternalNote,
      deleteSupportInternalNote,
      sendCustomerTicketFollowUp,
      uploadSupportAttachment
    }}>
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};

