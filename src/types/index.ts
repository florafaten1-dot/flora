export type FlowerType = 'natural' | 'artificial' | 'mix' | (string & {});

export type FilterGroupId = 'sort' | 'categories' | 'occasions' | 'flowerTypes';

export interface FilterGroupConfig {
  id: FilterGroupId;
  label: string;
  labelEn: string;
  enabled: boolean;
  order: number;
}

export type SortOptionId = 'featured' | 'price_asc' | 'price_desc' | 'rating';

export interface SortOptionConfig {
  id: SortOptionId;
  label: string;
  labelEn: string;
  enabled: boolean;
  order: number;
}

export interface FlowerTypeOption {
  id: string;
  value: string;
  name: string;
  nameEn: string;
  emoji?: string;
  isActive: boolean;
  order: number;
}

export interface FilterSettings {
  groups: FilterGroupConfig[];
  sortOptions: SortOptionConfig[];
  flowerTypes: FlowerTypeOption[];
  hiddenCategorySlugs: string[];
}

export type BottomNavLinkType = 'page' | 'category' | 'occasion' | 'product' | 'package' | 'custom';

export interface BottomNavLink {
  id: string;
  groupId: string;
  label: string;
  labelEn: string;
  linkType: BottomNavLinkType;
  target: string;
  isActive: boolean;
  order: number;
  badge?: string;
}

export interface BottomNavGroup {
  id: string;
  title: string;
  titleEn: string;
  isActive: boolean;
  order: number;
}

export interface BottomNavSettings {
  enabled: boolean;
  title: string;
  titleEn: string;
  subtitle?: string;
  subtitleEn?: string;
  groups: BottomNavGroup[];
  links: BottomNavLink[];
}

export type AppLanguage = 'ar' | 'en';

export type TranslationStatus = 'idle' | 'pending' | 'translated' | 'partial' | 'deferred' | 'failed';

export type TranslationEntityType =
  | 'product'
  | 'package'
  | 'category'
  | 'occasion'
  | 'banner'
  | 'settings';

export interface TranslationMeta {
  status: TranslationStatus;
  model?: string;
  lastTranslatedAt?: string;
  lastAttemptAt?: string;
  lastError?: string;
  deferredReason?: string;
  fieldHashes?: Record<string, string>;
  manualOverrides?: string[];
}

export interface TranslationQuotaRecord {
  date: string; // YYYY-MM-DD (UTC)
  requestsUsed: number;
  dailyRequestLimit: number;
  charsUsed: number;
  dailyCharLimit: number;
  exhaustedUntil?: string | null;
  lastError?: string | null;
  updatedAt: string;
}

export interface TranslationJobEntityCounts {
  total: number;
  translated: number;
  pending: number;
  failed: number;
  deferred: number;
}

export interface TranslationJobRecord {
  id: string;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'deferred' | 'failed';
  totalItems: number;
  translatedItems: number;
  skippedItems: number;
  remainingItems: number;
  failedItems: number;
  deferredItems: number;
  progressPercent: number;
  forceOverwriteManual?: boolean;
  includeEntityTypes: TranslationEntityType[];
  processedKeys: string[];
  failedKeys: Array<{ entityType: TranslationEntityType; id: string; error: string }>;
  deferredKeys: Array<{ entityType: TranslationEntityType; id: string; reason: string }>;
  countsByType?: Record<string, TranslationJobEntityCounts>;
  lastError?: string | null;
  startedByUid?: string;
  startedByEmail?: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface ProductSize {
  id: string;
  name: string;
  nameEn?: string;
  capacity?: string; // السعة والمواصفات (مثال: 25 وردة، 40×35 سم، 30 قطعة)
  capacityEn?: string;
  price?: number; // السعر الفعلي / بعد الخصم لهذا الحجم
  originalPrice?: number; // السعر قبل الخصم لهذا الحجم (اختياري)
  priceDelta: number; // توافق خلفي مع الأحجام القياسية
}

export interface ProductAddon {
  id: string;
  name: string;
  nameEn?: string;
  price: number;
  icon?: string;
}

export interface ProductColor {
  id: string;
  name: string;
  nameEn?: string;
  hex?: string;
  stock: number;
  isActive?: boolean;
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface ProductReview {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  rating: number; // 1 to 5
  comment: string;
  /** Public approved image URLs stored under /publicReviews/ ONLY after staff moderation */
  images?: string[];
  /** Private staging image URLs stored under /reviewUploads/{userId}/ while review is pending */
  stagingImages?: string[];
  status?: ReviewStatus;
  verifiedPurchase?: boolean;
  verifiedOrderId?: string;
  clientSubmissionKey?: string;
  lastAuditLogId?: string;
  moderatedBy?: string;
  moderatedByName?: string;
  moderatedAt?: string;
  moderationNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ReviewAuditLog {
  id: string;
  reviewId: string;
  productId: string;
  productName?: string;
  action: 'approved' | 'rejected' | 'deleted';
  reviewRating?: number;
  reviewerName?: string;
  reason?: string;
  moderatorUid: string;
  moderatorName: string;
  createdAt: string;
}

export type DefaultOccasionType =
  | 'celebrations'
  | 'wedding'
  | 'graduation'
  | 'newborn'
  | 'apology'
  | 'gratitude'
  | 'romantic'
  | 'seasonal';

export type OccasionType = DefaultOccasionType | (string & {});

export interface OccasionInfo {
  id: OccasionType;
  name: string;
  nameEn: string;
  emoji: string;
  description: string;
  descriptionEn?: string;
  badge: string;
  badgeEn?: string;
  bgGradient: string;
  isActive?: boolean;
  order?: number;
  isDefault?: boolean;
  translationMeta?: TranslationMeta;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductDiscountConfig {
  discountEnabled: boolean;
  salePrice?: number;
  discountStartDate?: string;
  discountEndDate?: string;
  discountNoEndDate?: boolean;
  // Product video URL mirrored here because live Firestore rules may reject
  // `videoUrl` on the product document itself (see saveProduct fallback).
  videoUrl?: string;
  updatedAt?: string;
}

export interface PackageCustomizationConfig {
  sizes?: ProductSize[];
  addons?: ProductAddon[];
  updatedAt?: string;
}

export interface Product {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  careInstructions?: string;
  careInstructionsEn?: string;
  price: number;
  salePrice?: number;
  discountEnabled?: boolean;
  discountStartDate?: string;
  discountEndDate?: string;
  discountNoEndDate?: boolean;
  category: string;
  categoryName?: string;
  categoryNameEn?: string;
  image: string;
  images: string[];
  videoUrl?: string;
  stock: number;
  colors?: ProductColor[];
  isActive?: boolean;
  featured: boolean;
  isBestSeller?: boolean;
  isNew?: boolean;
  flowerType: FlowerType;
  sizes: ProductSize[];
  addons: ProductAddon[];
  occasions?: OccasionType[];
  rating: number;
  reviewsCount: number;
  allowCardMessage?: boolean;
  lastOrderId?: string;
  translationMeta?: TranslationMeta;
  createdAt: string;
  updatedAt: string;
}

export interface PackageContentItem {
  productId: string;
  productName?: string;
  productNameEn?: string;
  quantity: number;
  colorId?: string;
  colorName?: string;
  colorNameEn?: string;
}

export interface GiftPackage {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  image: string;
  images: string[];
  price: number;
  originalPrice?: number;
  items: PackageContentItem[];
  occasionIds: string[];
  sizes?: ProductSize[];
  addons?: ProductAddon[];
  isActive: boolean;
  displayOrder: number;
  allowCardMessage?: boolean;
  translationMeta?: TranslationMeta;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  nameEn?: string;
  slug: string;
  image: string;
  description: string;
  descriptionEn?: string;
  order: number;
  translationMeta?: TranslationMeta;
}

export interface PackageContentSnapshot {
  productId: string;
  productName: string;
  colorId?: string;
  colorName?: string;
  quantityPerPackage: number;
  totalQuantityDeducted: number;
  unitProductPrice?: number;
}

export interface OrderItem {
  itemType?: 'product' | 'package';
  productId: string;
  packageId?: string;
  name: string;
  image: string;
  unitPrice: number;
  originalPrice?: number;
  quantity: number;
  selectedSize?: ProductSize;
  selectedColor?: { id: string; name: string; hex?: string };
  selectedAddons?: ProductAddon[];
  packageContentsSnapshot?: PackageContentSnapshot[];
  customRibbonText?: string;
  itemTotal: number;
}

export type OrderStatus = 
  | 'new'
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'out_for_delivery'
  | 'completed'
  | 'cancelled'
  | 'refunded';

export type PaymentMethod = 'mada' | 'apple_pay' | 'visa' | 'cod';
export type PaymentStatus = 'unpaid' | 'paid';

export interface Order {
  id: string;
  orderNumber: string;
  userId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  isGift: boolean;
  recipientName?: string;
  recipientPhone?: string;
  recipientAddress?: string;
  fulfillmentMethod?: 'delivery' | 'pickup';
  deliveryCity: string;
  deliveryDistrict: string;
  deliveryAddress: string;
  deliveryAddressSnapshot?: Partial<CustomerAddress>;
  deliveryDate: string;
  deliveryTimeSlot: string;
  giftCardMessage?: string;
  giftSenderName?: string;
  surpriseRecipient?: boolean;
  items: OrderItem[];
  itemProductIds?: string[];
  subtotal: number;
  deliveryFee: number;
  discountAmount: number;
  couponCode?: string;
  affiliateCode?: string;
  affiliateId?: string;
  commissionAmount?: number;
  commissionStatus?: 'pending' | 'approved' | 'paid' | 'cancelled';
  tax: number;
  total: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  notes?: string;
  driverNotes?: string;
  locationUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CityOption {
  name: string;
  fee: number;
  active: boolean;
}

export type AnnouncementIconType = 'sparkles' | 'gift' | 'tag' | 'truck' | 'heart' | 'bell' | 'phone';
export type AnnouncementLinkType = 'none' | 'category' | 'product' | 'coupon' | 'page' | 'custom';
export type AnnouncementMode = 'marquee' | 'slideshow' | 'static';
export type AnnouncementSpeed = 'slow' | 'normal' | 'fast';

export interface AnnouncementItem {
  id: string;
  text: string;
  textEn?: string;
  badge?: string;
  badgeEn?: string;
  icon?: AnnouncementIconType;
  linkType?: AnnouncementLinkType;
  linkValue?: string;
  linkText?: string;
  linkTextEn?: string;
  isActive: boolean;
}

export interface AnnouncementSettings {
  enabled: boolean;
  mode: AnnouncementMode;
  speed: AnnouncementSpeed;
  durationSeconds: number; // For slideshow mode
  direction: 'rtl' | 'ltr';
  pauseOnHover: boolean;
  closable: boolean;
  showIcon: boolean;
  bgColorStart: string;
  bgColorEnd: string;
  textColor: string;
  accentColor: string;
  messages: AnnouncementItem[];
}

export interface StoreSettings {
  storeName: string;
  storeNameEn: string;
  tagline: string;
  taglineEn?: string;
  phone: string;
  whatsapp: string;
  email: string;
  facebookUrl?: string;
  youtubeUrl?: string;
  address: string;
  addressEn?: string;
  taxNumber: string;
  deliveryFeeDefault: number;
  freeDeliveryThreshold: number;
  minOrderAmount: number;
  logoUrl?: string;
  logoStoragePath?: string;
  publicSiteUrl?: string;
  announcementText: string;
  announcementTextEn?: string;
  announcementActive: boolean;
  announcementSettings?: AnnouncementSettings;
  bannerSliderSettings?: BannerSliderSettings;
  filterSettings?: FilterSettings;
  bottomNavSettings?: BottomNavSettings;
  supportSettings?: SupportSettings;
  productDiscounts?: Record<string, ProductDiscountConfig>;
  packageCustomizations?: Record<string, PackageCustomizationConfig>;
  cities: CityOption[];
  translationMeta?: TranslationMeta;
  updatedAt: string;
}

export interface SupportSettings {
  chatbotEnabled: boolean;
  botName: string;
  botNameEn: string;
  welcomeMessage: string;
  welcomeMessageEn: string;
  showSupportButton: boolean;
  supportEmail: string;
  deliveryScopeText: string;
  deliveryScopeTextEn?: string;
  workingDaysText: string;
  workingDaysTextEn?: string;
  workingDayIndices: number[]; // 0=Sun .. 6=Sat
  estimatedDeliveryMinDays: number;
  estimatedDeliveryMaxDays: number;
  paymentPolicyText: string;
  paymentPolicyTextEn?: string;
  taxPolicyText: string;
  taxPolicyTextEn?: string;
  extraKnowledgeNotes?: string;
  extraKnowledgeNotesEn?: string;
}

export type SupportIssueType =
  | 'order_issue'
  | 'delivery_delay'
  | 'product_issue'
  | 'payment_issue'
  | 'website_issue'
  | 'other';

export type SupportTicketStatus = 'new' | 'in_progress' | 'replied' | 'closed';

export interface SupportMessage {
  id: string;
  senderRole: 'customer' | 'staff';
  senderName: string;
  message: string;
  createdAt: string;
  emailSent?: boolean;
  emailError?: string;
}

export interface SupportInternalNote {
  id: string;
  ticketId: string;
  authorUid: string;
  authorName: string;
  note: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  userId?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  orderId?: string;
  orderNumber?: string;
  issueType: SupportIssueType;
  subject: string;
  description: string;
  attachmentUrl?: string;
  status: SupportTicketStatus;
  messages: SupportMessage[];
  emailNotificationStatus: 'pending' | 'sent' | 'failed';
  emailNotificationError?: string;
  emailProvider?: string;
  lastEmailSentAt?: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
}

export type BannerLinkType = 'none' | 'category' | 'product' | 'page' | 'custom';

export interface Banner {
  id: string;
  title: string;
  titleEn?: string;
  subtitle?: string;
  subtitleEn?: string;
  imageUrl: string; // High-res image for desktop
  mobileImageUrl?: string; // Optional optimized image for mobile
  altText: string;
  altTextEn?: string;
  linkType: BannerLinkType;
  linkValue?: string; // Target slug, product ID, page name, or URL
  buttonText?: string; // e.g. "تسوق الآن"
  buttonTextEn?: string;
  isActive: boolean;
  order: number;
  startDate?: string; // ISO date string
  endDate?: string; // ISO date string
  objectFit?: 'cover' | 'contain' | 'fill';
  translationMeta?: TranslationMeta;
  createdAt: string;
  updatedAt: string;
}

export interface BannerSliderSettings {
  autoPlay: boolean;
  intervalSeconds: number; // Default 3
  pauseOnHover: boolean;
  showArrows: boolean;
  showDots: boolean;
  transitionEffect: 'slide' | 'fade';
  aspectRatioDesktop: '21/9' | '16/7' | '16/9' | '3/1';
  aspectRatioMobile: '16/9' | '4/3' | '1/1' | '21/9';
  containerMaxWidth: 'full' | 'boxed';
}

export interface Coupon {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderAmount: number;
  isActive: boolean;
  usageCount: number;
  maxUses?: number;
  lastOrderId?: string;
  expiresAt?: string;
  updatedAt?: string;
}

export type UserRole = 'owner' | 'admin' | 'employee' | 'customer' | 'affiliate';

export interface CustomerAddress {
  id: string;
  label: string;
  city: string;
  district: string;
  street: string;
  buildingNumber: string;
  unitNumber?: string;
  shortAddress?: string;
  notes?: string;
  mapsUrl?: string;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  role: UserRole;
  status?: 'active' | 'suspended';
  emailVerified?: boolean;
  affiliateId?: string;
  wishlist?: string[];
  addresses?: CustomerAddress[];
  defaultAddress?: string;
  district?: string;
  photoURL?: string;
  marketingOptIn?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface AffiliateProfile {
  id: string; // Document ID (usually matches userId)
  userId: string;
  name: string;
  email: string;
  phone: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  referralCode: string; // e.g. "FATEN10"
  commissionType: 'percentage' | 'fixed';
  commissionValue: number; // e.g. 10 (%) or 15 (SAR)
  customerDiscountPercent: number; // e.g. 10%
  totalClicks: number;
  totalOrders: number;
  totalSales: number;
  totalEarnings: number;
  paidEarnings: number;
  pendingBalance: number;
  bankName?: string;
  accountHolder?: string;
  iban?: string;
  socialChannels?: string;
  notes?: string;
  appliedAt: string;
  approvedAt?: string;
}

export interface PayoutRequest {
  id: string;
  affiliateId: string;
  affiliateName: string;
  affiliateEmail: string;
  amount: number;
  bankName: string;
  accountHolder: string;
  iban: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  requestedAt: string;
  processedAt?: string;
  transactionReference?: string;
  adminNotes?: string;
}

export interface AffiliateTransaction {
  id: string;
  affiliateId: string;
  orderId: string;
  orderNumber: string;
  orderTotal: number;
  commissionAmount: number;
  status: 'pending' | 'approved' | 'paid' | 'cancelled';
  createdAt: string;
}

export interface CartItem {
  id: string; // unique item uuid (product/package + variations)
  itemType?: 'product' | 'package';
  product: Product; // For products directly, or synthetic display adapter for packages if needed
  giftPackage?: GiftPackage;
  quantity: number;
  selectedSize?: ProductSize;
  selectedColor?: ProductColor;
  selectedAddons: ProductAddon[];
  giftCardMessage?: string;
  unitPrice: number;
  originalUnitPrice?: number;
  totalPrice: number;
}

// ==========================================
// Flora Faten Email Center Types (Resend)
// ==========================================
export type EmailAliasKey = 'orders' | 'support' | 'welcome' | 'offers' | 'notifications';

export type EmailTemplateKey =
  | 'welcome'
  | 'order_confirmation'
  | 'order_accepted'
  | 'order_processing'
  | 'order_out_for_delivery'
  | 'order_completed'
  | 'order_cancelled'
  | 'order_status_updated'
  | 'review_reminder'
  | 'support_ticket_received'
  | 'support_ticket_reply'
  | 'back_in_stock'
  | 'marketing_offer'
  | 'admin_new_order'
  | 'admin_order_cancelled'
  | 'admin_low_stock'
  | 'admin_out_of_stock'
  | 'admin_new_review'
  | 'admin_new_ticket'
  | 'admin_email_system_issue'
  | 'admin_bounce_spike';

export type EmailDeliveryStatus =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'delivery_delayed'
  | 'bounced'
  | 'complained'
  | 'failed';

export type EmailPriority = 'high' | 'normal' | 'low';

export type EmailOperationMode = 'mock' | 'test' | 'live';

export interface EmailAdminNotificationToggles {
  newOrder: boolean;
  orderCancelled: boolean;
  lowStock: boolean;
  outOfStock: boolean;
  newReviewPending: boolean;
  newSupportTicket: boolean;
  emailSystemIssue: boolean;
  bounceRateSpike: boolean;
}

export interface EmailSenderAddresses {
  orders: string;
  support: string;
  welcome: string;
  offers: string;
  notifications: string;
}

export interface EmailSettings {
  id: string;
  enabled: boolean;
  mode: EmailOperationMode;
  replyTo: string;
  adminNotificationEmail: string;
  senderDisplayName: string;
  senderAddresses: EmailSenderAddresses;
  adminNotifications: EmailAdminNotificationToggles;
  lowStockThreshold: number;
  dailyLimit: number;
  monthlyLimit: number;
  reservedCriticalQuota: number;
  bounceAlertThresholdPercent: number;
  updatedAt: string;
  updatedBy?: string;
  updatedByUid?: string;
}

export interface EmailTemplateRecord {
  id: EmailTemplateKey;
  templateKey: EmailTemplateKey;
  audience: 'customer' | 'admin';
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  senderAlias: EmailAliasKey;
  enabled: boolean;
  subjectAr: string;
  subjectEn: string;
  headlineAr: string;
  headlineEn: string;
  bodyAr: string;
  bodyEn: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
  placeholders: string[];
  isCustomized?: boolean;
  updatedAt: string;
  updatedBy?: string;
  updatedByUid?: string;
}

export interface EmailLogRecord {
  id: string;
  idempotencyKey: string;
  resendEmailId?: string;
  provider: 'resend' | 'mock' | 'none';
  templateKey: EmailTemplateKey | 'manual_message';
  category: 'transactional' | 'support' | 'admin_alert' | 'marketing' | 'manual';
  priority: EmailPriority;
  toEmail: string;
  recipientName?: string;
  fromEmail: string;
  replyTo?: string;
  subject: string;
  language: 'ar' | 'en';
  status: EmailDeliveryStatus;
  orderId?: string;
  orderNumber?: string;
  ticketId?: string;
  campaignId?: string;
  bounceType?: 'hard' | 'soft' | null;
  errorMessage?: string;
  attempts: number;
  processedEventIds?: string[];
  lastEventAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailQueueRecord {
  id: string;
  idempotencyKey: string;
  templateKey: EmailTemplateKey | 'manual_message';
  category: 'transactional' | 'support' | 'admin_alert' | 'marketing' | 'manual';
  priority: EmailPriority;
  toEmail: string;
  fromEmail?: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  language: 'ar' | 'en';
  orderId?: string;
  orderNumber?: string;
  ticketId?: string;
  campaignId?: string;
  status: 'pending' | 'processing' | 'completed' | 'dead_letter';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailInboundRecord {
  id: string;
  resendEmailId: string;
  fromEmail: string;
  fromName?: string;
  toAddresses: string[];
  replyTo?: string;
  subject: string;
  textBody: string;
  htmlSanitized: string;
  attachmentsMeta?: Array<{ filename: string; contentType: string; size?: number }>;
  isRead: boolean;
  isArchived: boolean;
  linkedTicketId?: string;
  linkedTicketNumber?: string;
  replies?: Array<{
    id: string;
    staffUid: string;
    staffName: string;
    message: string;
    resendEmailId?: string;
    sentAt: string;
  }>;
  lastRepliedAt?: string;
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailSubscriberRecord {
  id: string;
  email: string;
  userId?: string | null;
  name?: string;
  language?: 'ar' | 'en';
  marketingOptIn: boolean;
  marketingOptInAt?: string;
  unsubscribed: boolean;
  unsubscribedAt?: string;
  stockAlertProductIds?: string[];
  suppressedReason?: 'hard_bounce' | 'complained' | null;
  suppressedAt?: string;
  hasCompletedOrder?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmailCampaignRecord {
  id: string;
  title: string;
  subjectAr: string;
  subjectEn: string;
  headlineAr: string;
  headlineEn: string;
  bodyAr: string;
  bodyEn: string;
  ctaLabelAr?: string;
  ctaUrl?: string;
  targetSegment: 'all_opted_in' | 'past_buyers' | 'new_subscribers';
  language: 'ar' | 'en';
  status: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'sending' | 'completed' | 'cancelled';
  approvedByUid?: string;
  approvedByEmail?: string;
  approvedAt?: string;
  scheduledFor?: string;
  sentAt?: string;
  stats: {
    totalTargets: number;
    sent: number;
    failed: number;
    skippedSuppressed: number;
  };
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailAuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action:
    | 'settings_updated'
    | 'update_email_settings'
    | 'template_updated'
    | 'update_email_template'
    | 'template_reset'
    | 'reset_email_template'
    | 'manual_send'
    | 'send_manual_email'
    | 'campaign_created'
    | 'create_email_campaign'
    | 'campaign_approved'
    | 'approve_email_campaign'
    | 'campaign_sent'
    | 'send_email_campaign'
    | 'retry_triggered'
    | 'retry_email_log'
    | 'queue_processed'
    | 'inbound_updated'
    | 'inbound_replied'
    | 'reply_inbound_email'
    | 'inbound_linked_ticket'
    | 'link_inbound_to_ticket'
    | 'subscriber_updated'
    | 'test_connection';
  targetId?: string;
  summary?: string;
  details?: string;
  createdAt: string;
}

export interface EmailOverviewStats {
  total: number;
  sent: number;
  delivered: number;
  delayed: number;
  bounced: number;
  complained: number;
  failed: number;
  queued: number;
  todaySent: number;
  monthSent: number;
  bounceRatePercent: number;
  dailyLimit: number;
  monthlyLimit: number;
  remainingToday: number;
  remainingMonth: number;
  inboundUnread: number;
}

