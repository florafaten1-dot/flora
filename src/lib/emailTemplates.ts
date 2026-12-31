import type {
  EmailTemplateKey,
  EmailTemplateRecord,
  Order,
  Product,
  ProductReview,
  StoreSettings,
  SupportTicket
} from '../types/index.js';
import { calculateOrderDeliveryEstimate, getOrderStatusLabelAr } from './deliveryEstimate.js';
import { resolveProductDiscount } from './discountUtils.js';
import {
  escapeEmailHtml,
  interpolateTemplateVariables,
  sanitizeEmailHtml,
  sanitizeSafeEmailUrl,
  stripHtmlToText
} from './emailSanitizer.js';
import {
  getPermanentPackageUrl,
  getPermanentProductUrl,
  resolvePublicStoreBaseUrl
} from './shareLinks.js';

export const FLORA_WHATSAPP_DISPLAY = '0545672435';
export const FLORA_WHATSAPP_LINK = 'https://wa.me/966545672435';
export const FLORA_OFFICIAL_SITE = 'https://www.florafaten.store';

export interface RenderedEmailContent {
  subject: string;
  html: string;
  text: string;
}

export function resolveOfficialEmailLogoUrl(
  settings?: Partial<StoreSettings>,
  baseOrigin?: string | null
): string {
  const siteBase = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, baseOrigin);
  const logoCandidate = settings?.logoUrl?.trim();
  if (logoCandidate && /^https?:\/\//i.test(logoCandidate) && !logoCandidate.includes('unsplash.com')) {
    return logoCandidate;
  }
  return `${siteBase.replace(/\/+$/, '')}/flora-faten-logo.jpg`;
}

export function getOrderStatusLabelEn(status: Order['status']): string {
  switch (status) {
    case 'new':
      return 'Order Received';
    case 'pending_payment':
      return 'Pending Confirmation';
    case 'paid':
      return 'Accepted & Confirmed';
    case 'processing':
      return 'Preparing Your Bouquet';
    case 'out_for_delivery':
      return 'Out for Delivery';
    case 'completed':
      return 'Completed & Delivered';
    case 'cancelled':
      return 'Cancelled';
    case 'refunded':
      return 'Refunded';
    default:
      return String(status || '');
  }
}

export const DEFAULT_EMAIL_TEMPLATES: Record<EmailTemplateKey, EmailTemplateRecord> = {
  welcome: {
    id: 'welcome',
    templateKey: 'welcome',
    audience: 'customer',
    nameAr: 'رسالة الترحيب بالعميل الجديد',
    nameEn: 'Welcome Email',
    descriptionAr: 'تُرسل تلقائياً عند إنشاء حساب جديد في متجر Flora Faten.',
    senderAlias: 'welcome',
    enabled: true,
    subjectAr: 'أهلاً بك في عائلة Flora Faten 🌸',
    subjectEn: 'Welcome to Flora Faten Boutique 🌸',
    headlineAr: 'يسعدنا انضمامك إلى متجر Flora Faten للزهور والهدايا',
    headlineEn: 'Welcome to Flora Faten Luxury Flowers & Gifts',
    bodyAr:
      'مرحباً {{customerName}}، تم إنشاء حسابك بنجاح في متجر Flora Faten. يمكنك الآن حفظ عناوين التوصيل داخل مكة المكرمة لإتمام طلباتك بسرعة، تتبع طلباتك لحظة بلحظة، حفظ مفضلتك، والاستمتاع بأرقى تنسيقات الزهور والهدايا الفاخرة.',
    bodyEn:
      'Hello {{customerName}}, your Flora Faten account is ready. You can now save your Makkah delivery addresses for faster checkout, track your orders, keep your favorites, and explore our curated luxury bouquets.',
    ctaLabelAr: 'تصفح المتجر الآن',
    ctaLabelEn: 'Explore Store',
    placeholders: ['customerName', 'storeUrl'],
    updatedAt: '2026-12-23T00:00:00.000Z'
  },
  order_confirmation: {
    id: 'order_confirmation',
    templateKey: 'order_confirmation',
    audience: 'customer',
    nameAr: 'تأكيد استلام الطلب',
    nameEn: 'Order Confirmation',
    descriptionAr: 'تُرسل فور إنشاء الطلب مع كافة التفاصيل والمنتجات والضريبة ورابط التتبع.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'تأكيد طلبك #{{orderNumber}} من Flora Faten 🌸',
    subjectEn: 'Order Confirmed #{{orderNumber}} — Flora Faten 🌸',
    headlineAr: 'تم استلام طلبك بنجاح وبكل حب',
    headlineEn: 'Your Order Has Been Received',
    bodyAr:
      'مرحباً {{customerName}}، شكراً لاختيارك Flora Faten. تم تسجيل طلبك رقم {{orderNumber}} وسيتواصل فريقنا لتجهيز باقتك بعناية وتوصيلها داخل مكة المكرمة.',
    bodyEn:
      'Hello {{customerName}}, thank you for choosing Flora Faten. Order #{{orderNumber}} has been received and our team will prepare it with care for delivery in Makkah.',
    ctaLabelAr: 'متابعة حالة الطلب',
    ctaLabelEn: 'Track Your Order',
    placeholders: ['customerName', 'orderNumber', 'orderTotal', 'deliveryDate', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_accepted: {
    id: 'order_accepted',
    templateKey: 'order_accepted',
    audience: 'customer',
    nameAr: 'قبول الطلب',
    nameEn: 'Order Accepted',
    descriptionAr: 'تُرسل عند قبول وتأكيد الطلب من الإدارة.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'تم قبول وتأكيد طلبك #{{orderNumber}} ✅',
    subjectEn: 'Your Order #{{orderNumber}} Is Confirmed ✅',
    headlineAr: 'تم اعتماد طلبك لدى فريق Flora Faten',
    headlineEn: 'Your Order Has Been Accepted',
    bodyAr:
      'مرحباً {{customerName}}، يسعدنا إبلاغك بأنه تم قبول واعتماد طلبك رقم {{orderNumber}} وجدولته للتنسيق والتسليم في الموعد المحدد ({{deliveryDate}}).',
    bodyEn:
      'Hello {{customerName}}, great news! Order #{{orderNumber}} has been confirmed and scheduled for preparation and delivery ({{deliveryDate}}).',
    ctaLabelAr: 'عرض تفاصيل الطلب',
    ctaLabelEn: 'View Order Details',
    placeholders: ['customerName', 'orderNumber', 'deliveryDate', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_processing: {
    id: 'order_processing',
    templateKey: 'order_processing',
    audience: 'customer',
    nameAr: 'تجهيز الطلب',
    nameEn: 'Order Processing',
    descriptionAr: 'تُرسل عند انتقال الطلب إلى مرحلة التجهيز والتنسيق.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'جاري تنسيق وتجهيز باقتك — طلب #{{orderNumber}} 💐',
    subjectEn: 'Preparing Your Bouquet — Order #{{orderNumber}} 💐',
    headlineAr: 'أنامِل منسقينا تجهز طلبك الآن بعناية فائقة',
    headlineEn: 'Our Florists Are Crafting Your Order',
    bodyAr:
      'مرحباً {{customerName}}، بدأ فريق Flora Faten بتنسيق وتجهيز طلبك رقم {{orderNumber}} باستخدام أجود أنواع الزهور والتغليف الفاخر.',
    bodyEn:
      'Hello {{customerName}}, our floral designers have begun crafting and packaging your order #{{orderNumber}} with fresh blooms.',
    ctaLabelAr: 'تتبع تجهيز الطلب',
    ctaLabelEn: 'Track Preparation',
    placeholders: ['customerName', 'orderNumber', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_out_for_delivery: {
    id: 'order_out_for_delivery',
    templateKey: 'order_out_for_delivery',
    audience: 'customer',
    nameAr: 'خروج الطلب للتوصيل',
    nameEn: 'Out For Delivery',
    descriptionAr: 'تُرسل فور تسليم الطلب لمندوب التوصيل في مكة المكرمة.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'طلبك #{{orderNumber}} في الطريق إليك 🚚',
    subjectEn: 'Your Order #{{orderNumber}} Is Out for Delivery 🚚',
    headlineAr: 'المندوب في طريقه لتسليم باقتك داخل مكة المكرمة',
    headlineEn: 'Your Delivery Is on the Way',
    bodyAr:
      'مرحباً {{customerName}}، خرج طلبك رقم {{orderNumber}} مع مندوب التوصيل متجهاً إلى {{deliveryAddress}}. يرجى إبقاء الجوال متاحاً لتسهيل التسليم والدفع عند الاستلام.',
    bodyEn:
      'Hello {{customerName}}, order #{{orderNumber}} is now out for delivery to {{deliveryAddress}}. Please keep your phone available for Cash on Delivery.',
    ctaLabelAr: 'متابعة التوصيل',
    ctaLabelEn: 'Track Delivery',
    placeholders: ['customerName', 'orderNumber', 'deliveryAddress', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_completed: {
    id: 'order_completed',
    templateKey: 'order_completed',
    audience: 'customer',
    nameAr: 'اكتمال الطلب',
    nameEn: 'Order Completed',
    descriptionAr: 'تُرسل عند تسليم الطلب واكتماله بنجاح.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'تم تسليم طلبك #{{orderNumber}} بنجاح 🌸',
    subjectEn: 'Order #{{orderNumber}} Delivered Successfully 🌸',
    headlineAr: 'نتمنى أن تنال باقتكِ إعجابك وتصنع لحظة سعيدة',
    headlineEn: 'Thank You — Order Completed',
    bodyAr:
      'مرحباً {{customerName}}، تم تسليم واكتمال طلبك رقم {{orderNumber}} بنجاح. نسعد دائماً بخدمتك في Flora Faten Boutique ونتشرف بعودتك مجدداً.',
    bodyEn:
      'Hello {{customerName}}, your order #{{orderNumber}} has been delivered and completed. Thank you for trusting Flora Faten Boutique.',
    ctaLabelAr: 'استعراض الطلب',
    ctaLabelEn: 'View Order',
    placeholders: ['customerName', 'orderNumber', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_cancelled: {
    id: 'order_cancelled',
    templateKey: 'order_cancelled',
    audience: 'customer',
    nameAr: 'إلغاء الطلب',
    nameEn: 'Order Cancelled',
    descriptionAr: 'تُرسل للعميل عند إلغاء الطلب أو استرجاعه.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'إشعار حول طلبك رقم #{{orderNumber}} في Flora Faten',
    subjectEn: 'Update Regarding Order #{{orderNumber}}',
    headlineAr: 'تم تحديث حالة طلبك إلى ملغي',
    headlineEn: 'Order Cancellation Notice',
    bodyAr:
      'مرحباً {{customerName}}، نود إشعارك بأن الطلب رقم {{orderNumber}} قد تم إلغاؤه. في حال كان لديك أي استفسار أو رغبة في إعادة الطلب، يسعدنا تواصلك معنا عبر واتساب خدمة العملاء.',
    bodyEn:
      'Hello {{customerName}}, please note that order #{{orderNumber}} has been cancelled. If you have any questions, our support team is ready to assist via WhatsApp.',
    ctaLabelAr: 'تصفح المتجر',
    ctaLabelEn: 'Visit Store',
    placeholders: ['customerName', 'orderNumber', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  order_status_updated: {
    id: 'order_status_updated',
    templateKey: 'order_status_updated',
    audience: 'customer',
    nameAr: 'تحديث حالة الطلب العام',
    nameEn: 'Order Status Updated',
    descriptionAr: 'قالب مرن لأي تغيير إداري في حالة الطلب.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: 'تحديث جديد على طلبك #{{orderNumber}} — {{statusLabel}}',
    subjectEn: 'Status Update for Order #{{orderNumber}} — {{statusLabel}}',
    headlineAr: 'تم تحديث حالة طلبك في Flora Faten',
    headlineEn: 'Your Order Status Has Changed',
    bodyAr:
      'مرحباً {{customerName}}، تغيرت حالة طلبك رقم {{orderNumber}} إلى: {{statusLabel}}. يمكنك متابعة التفاصيل المحدثة عبر الرابط أدناه.',
    bodyEn:
      'Hello {{customerName}}, the status of order #{{orderNumber}} is now: {{statusLabel}}. Follow the latest progress below.',
    ctaLabelAr: 'متابعة الطلب',
    ctaLabelEn: 'Track Order',
    placeholders: ['customerName', 'orderNumber', 'statusLabel', 'trackingUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  review_reminder: {
    id: 'review_reminder',
    templateKey: 'review_reminder',
    audience: 'customer',
    nameAr: 'تذكير بتقييم المنتج بعد اكتمال الطلب',
    nameEn: 'Product Review Reminder',
    descriptionAr: 'تُرسل للعميل بعد اكتمال الطلب لدعوته لتقييم تجربته.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: 'رأيك يهمنا ✨ شاركنا تقييمك لطلبك #{{orderNumber}}',
    subjectEn: 'How Was Your Bouquet? Share Your Review ✨',
    headlineAr: 'شاركنا انطباعك عن باقتك من Flora Faten',
    headlineEn: 'Share Your Flora Faten Experience',
    bodyAr:
      'مرحباً {{customerName}}، نأمل أن تكون باقتك من طلب #{{orderNumber}} قد أسعدتك! تقييمك الصادق يساعد العملاء الآخرين ويرتقي بجودة خدماتنا.',
    bodyEn:
      'Hello {{customerName}}, we hope your order #{{orderNumber}} brought joy! Please take a moment to rate the products you received.',
    ctaLabelAr: 'أضف تقييمك الآن',
    ctaLabelEn: 'Write a Review',
    placeholders: ['customerName', 'orderNumber', 'productName', 'productUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  support_ticket_received: {
    id: 'support_ticket_received',
    templateKey: 'support_ticket_received',
    audience: 'customer',
    nameAr: 'تأكيد استلام تذكرة الدعم',
    nameEn: 'Support Ticket Received',
    descriptionAr: 'تُرسل تلقائياً للعميل لتأكيد استلام تذكرة الدعم الفني.',
    senderAlias: 'support',
    enabled: true,
    subjectAr: 'تم استلام تذكرتك رقم {{ticketNumber}} — خدمة عملاء Flora Faten',
    subjectEn: 'We Received Your Support Ticket ({{ticketNumber}})',
    headlineAr: 'تذكرتك قيد المراجعة لدى فريق خدمة العملاء',
    headlineEn: 'Support Request Confirmation',
    bodyAr:
      'مرحباً {{customerName}}، تم استلام رسالتك بخصوص "{{ticketSubject}}" بنجاح تحت الرقم المرجعي {{ticketNumber}}. سيتولى فريقنا الرد عليك في أقرب وقت.',
    bodyEn:
      'Hello {{customerName}}, we received your support ticket regarding "{{ticketSubject}}" (#{{ticketNumber}}). Our support specialists will reply shortly.',
    ctaLabelAr: 'فتح المتجر والدعم',
    ctaLabelEn: 'Visit Support Center',
    placeholders: ['customerName', 'ticketNumber', 'ticketSubject'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  support_ticket_reply: {
    id: 'support_ticket_reply',
    templateKey: 'support_ticket_reply',
    audience: 'customer',
    nameAr: 'الرد على تذكرة الدعم',
    nameEn: 'Support Ticket Reply',
    descriptionAr: 'تُرسل للعميل عند قيام موظف الدعم بالرد على التذكرة.',
    senderAlias: 'support',
    enabled: true,
    subjectAr: 'رد جديد على تذكرتك {{ticketNumber}} — Flora Faten',
    subjectEn: 'New Reply on Ticket {{ticketNumber}} — Flora Faten',
    headlineAr: 'لديك رد جديد من فريق خدمة عملاء Flora Faten',
    headlineEn: 'Update on Your Support Ticket',
    bodyAr:
      'مرحباً {{customerName}}، قام {{staffName}} بالرد على تذكرتك ({{ticketNumber}} — {{ticketSubject}}):\n\n{{replyMessage}}',
    bodyEn:
      'Hello {{customerName}}, {{staffName}} has replied to your ticket ({{ticketNumber}} — {{ticketSubject}}):\n\n{{replyMessage}}',
    ctaLabelAr: 'متابعة التذكرة',
    ctaLabelEn: 'View Support Window',
    placeholders: ['customerName', 'ticketNumber', 'ticketSubject', 'staffName', 'replyMessage'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  back_in_stock: {
    id: 'back_in_stock',
    templateKey: 'back_in_stock',
    audience: 'customer',
    nameAr: 'إشعار توفر المنتج مجددًا',
    nameEn: 'Back In Stock Alert',
    descriptionAr: 'تُرسل للعميل المشترك عند إعادة توفر المنتج أو اللون في المخزون.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: 'عادت من جديد 🌸 "{{productName}}" متوفرة الآن في Flora Faten!',
    subjectEn: 'Back in Stock 🌸 "{{productName}}" Is Available Now!',
    headlineAr: 'الباقة التي طلبتِ التنبيه عند توفرها عادت للمخزون!',
    headlineEn: 'Your Waitlisted Floral Item Is Back!',
    bodyAr:
      'مرحباً {{customerName}}، يسعدنا إبلاغك بإعادة توفر "{{productName}}" الآن بكمية محدودة في متجر Flora Faten. اطلبيها الآن قبل نفادها.',
    bodyEn:
      'Hello {{customerName}}, "{{productName}}" is back in stock at Flora Faten Boutique. Order now while supplies last.',
    ctaLabelAr: 'اطلبي المنتج الآن',
    ctaLabelEn: 'Shop This Product',
    placeholders: ['customerName', 'productName', 'productPrice', 'productUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  marketing_offer: {
    id: 'marketing_offer',
    templateKey: 'marketing_offer',
    audience: 'customer',
    nameAr: 'رسائل العروض والخصومات للمشتركين',
    nameEn: 'Promotional Offers Campaign',
    descriptionAr: 'قالب حملات العروض الحصرية والمناسبات للمشتركين الموافقين فقط.',
    senderAlias: 'offers',
    enabled: true,
    subjectAr: 'عرض خاص من Flora Faten ✨ {{offerHeadline}}',
    subjectEn: 'Exclusive Offer from Flora Faten ✨ {{offerHeadline}}',
    headlineAr: '{{offerHeadline}}',
    headlineEn: '{{offerHeadline}}',
    bodyAr:
      'مرحباً {{customerName}}، يسعدنا مشاركتكِ أحدث عروض وباقات Flora Faten المصممة خصيصاً لإسعاد أحبابك داخل مكة المكرمة.\n\n{{offerBody}}',
    bodyEn:
      'Hello {{customerName}}, discover exclusive seasonal floral offers and curated gift packages from Flora Faten.\n\n{{offerBody}}',
    ctaLabelAr: 'اكتشف العروض الآن',
    ctaLabelEn: 'Explore Offers',
    placeholders: ['customerName', 'offerHeadline', 'offerBody', 'ctaUrl'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_new_order: {
    id: 'admin_new_order',
    templateKey: 'admin_new_order',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: وصول طلب جديد',
    nameEn: 'Admin: New Order',
    descriptionAr: 'تنبيه فوري للإدارة عند تسجيل طلب جديد في المتجر.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: '[طلب جديد #{{orderNumber}}] بقيمة {{orderTotal}} ر.س — {{customerName}}',
    subjectEn: '[New Order #{{orderNumber}}] {{orderTotal}} SAR — {{customerName}}',
    headlineAr: 'تم استلام طلب جديد في متجر Flora Faten',
    headlineEn: 'New Store Order Received',
    bodyAr:
      'تم تسجيل طلب جديد برقم {{orderNumber}} من العميل {{customerName}} ({{customerPhone}}) بقيمة إجمالية {{orderTotal}} ر.س للتوصيل إلى {{deliveryAddress}}.',
    bodyEn:
      'Order #{{orderNumber}} placed by {{customerName}} ({{customerPhone}}) for {{orderTotal}} SAR to {{deliveryAddress}}.',
    ctaLabelAr: 'مراجعة الطلب في لوحة الإدارة',
    ctaLabelEn: 'Open Order in Admin',
    placeholders: ['orderNumber', 'customerName', 'customerPhone', 'orderTotal', 'deliveryAddress'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_order_cancelled: {
    id: 'admin_order_cancelled',
    templateKey: 'admin_order_cancelled',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: إلغاء طلب',
    nameEn: 'Admin: Order Cancelled',
    descriptionAr: 'تنبيه الإدارة عند تغيير حالة طلب إلى ملغي.',
    senderAlias: 'orders',
    enabled: true,
    subjectAr: '[إلغاء طلب #{{orderNumber}}] — {{customerName}}',
    subjectEn: '[Order Cancelled #{{orderNumber}}] — {{customerName}}',
    headlineAr: 'تم إلغاء الطلب #{{orderNumber}}',
    headlineEn: 'Order Cancelled Notice',
    bodyAr:
      'تم تحديث حالة الطلب رقم {{orderNumber}} للعميل {{customerName}} (قيمة {{orderTotal}} ر.س) إلى "ملغي".',
    bodyEn: 'Order #{{orderNumber}} for {{customerName}} ({{orderTotal}} SAR) was marked cancelled.',
    ctaLabelAr: 'عرض الطلبات',
    ctaLabelEn: 'View Orders',
    placeholders: ['orderNumber', 'customerName', 'orderTotal'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_low_stock: {
    id: 'admin_low_stock',
    templateKey: 'admin_low_stock',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: انخفاض مخزون منتج',
    nameEn: 'Admin: Low Stock Alert',
    descriptionAr: 'تنبيه الإدارة عند وصول مخزون منتج إلى الحد الحرج.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: '[تنبيه مخزون منخفض] {{productName}} ({{remainingStock}} متبقي)',
    subjectEn: '[Low Stock Alert] {{productName}} ({{remainingStock}} left)',
    headlineAr: 'انخفاض كمية المخزون لمنتج في المتجر',
    headlineEn: 'Low Inventory Warning',
    bodyAr:
      'تنبيه: المنتج "{{productName}}" وصلت كميته المتاحة إلى {{remainingStock}} قطع فقط. يرجى التزويد في أقرب وقت.',
    bodyEn: 'Alert: "{{productName}}" inventory has dropped to {{remainingStock}} units.',
    ctaLabelAr: 'إدارة المخزون',
    ctaLabelEn: 'Manage Inventory',
    placeholders: ['productName', 'remainingStock'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_out_of_stock: {
    id: 'admin_out_of_stock',
    templateKey: 'admin_out_of_stock',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: نفاد مخزون منتج أو لون',
    nameEn: 'Admin: Out of Stock Alert',
    descriptionAr: 'تنبيه الإدارة فور نفاد كمية منتج أو أحد ألوانه.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: '[نفاد المخزون ⚠️] {{productName}}',
    subjectEn: '[Out of Stock ⚠️] {{productName}}',
    headlineAr: 'نفاد الكمية بالكامل لمنتج أو لون في المتجر',
    headlineEn: 'Product / Variant Out of Stock',
    bodyAr:
      'تنبيه عاجل: نفدت الكمية المتاحة من "{{productName}}"{{colorNote}}. تم إيقاف إضافته للسلة تلقائياً حتى يتم إعادة التزويد.',
    bodyEn: 'Urgent: "{{productName}}"{{colorNote}} has reached 0 stock.',
    ctaLabelAr: 'تزويد المخزون الآن',
    ctaLabelEn: 'Restock Product',
    placeholders: ['productName', 'colorNote'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_new_review: {
    id: 'admin_new_review',
    templateKey: 'admin_new_review',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: تقييم جديد بانتظار الاعتماد',
    nameEn: 'Admin: New Pending Review',
    descriptionAr: 'تنبيه الإدارة عند إضافة تقييم عميل جديد يحتاج مراجعة واعتماد.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: '[تقييم جديد بانتظار الاعتماد] {{productName}} ({{rating}}/5 ⭐)',
    subjectEn: '[Pending Review] {{productName}} ({{rating}}/5 ⭐)',
    headlineAr: 'تقييم عميل جديد ينتظر المراجعة في لوحة الإدارة',
    headlineEn: 'New Product Review Awaiting Approval',
    bodyAr:
      'أضاف العميل {{customerName}} تقييماً جديداً للمنتج "{{productName}}" بتقييم {{rating}} من 5:\n"{{comment}}"',
    bodyEn:
      '{{customerName}} submitted a {{rating}}/5 review for "{{productName}}":\n"{{comment}}"',
    ctaLabelAr: 'مراجعة واعتماد التقييم',
    ctaLabelEn: 'Moderate Review',
    placeholders: ['customerName', 'productName', 'rating', 'comment'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_new_ticket: {
    id: 'admin_new_ticket',
    templateKey: 'admin_new_ticket',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: وصول تذكرة دعم جديدة',
    nameEn: 'Admin: New Support Ticket',
    descriptionAr: 'تنبيه الإدارة فور فتح العميل لتذكرة دعم فني جديدة.',
    senderAlias: 'support',
    enabled: true,
    subjectAr: '[تذكرة دعم جديدة {{ticketNumber}}] {{ticketSubject}}',
    subjectEn: '[New Ticket {{ticketNumber}}] {{ticketSubject}}',
    headlineAr: 'تذكرة دعم فني جديدة بانتظار الرد',
    headlineEn: 'New Support Ticket Received',
    bodyAr:
      'وردت تذكرة دعم جديدة رقم {{ticketNumber}} من {{customerName}} ({{customerEmail}} - {{customerPhone}}) بعنوان: {{ticketSubject}}.',
    bodyEn:
      'New support ticket {{ticketNumber}} from {{customerName}} ({{customerEmail}}): {{ticketSubject}}.',
    ctaLabelAr: 'فتح التذكرة في لوحة الإدارة',
    ctaLabelEn: 'Open Support Ticket',
    placeholders: ['ticketNumber', 'customerName', 'customerEmail', 'customerPhone', 'ticketSubject'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_email_system_issue: {
    id: 'admin_email_system_issue',
    templateKey: 'admin_email_system_issue',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: عطل في نظام البريد',
    nameEn: 'Admin: Email Delivery Error',
    descriptionAr: 'تنبيه فوري عند فشل إرسال متكرر أو مشكلة في Resend.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: '[تنبيه نظام البريد ⚠️] تعذر إرسال رسالة ({{errorCode}})',
    subjectEn: '[Email System Alert ⚠️] Delivery Failure ({{errorCode}})',
    headlineAr: 'تنبيه تشغيلي في نظام البريد الإلكتروني',
    headlineEn: 'Email System Operational Alert',
    bodyAr:
      'رصد النظام تعذراً في إرسال البريد ({{templateKey}} إلى {{targetMasked}}). السبب: {{errorSummary}}.',
    bodyEn:
      'Email dispatch failure detected ({{templateKey}} -> {{targetMasked}}). Reason: {{errorSummary}}.',
    ctaLabelAr: 'فتح مركز البريد الإلكتروني',
    ctaLabelEn: 'Open Email Center',
    placeholders: ['errorCode', 'templateKey', 'targetMasked', 'errorSummary'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  },
  admin_bounce_spike: {
    id: 'admin_bounce_spike',
    templateKey: 'admin_bounce_spike',
    audience: 'admin',
    nameAr: 'إشعار الإدارة: ارتفاع معدل الارتداد أو الشكاوى',
    nameEn: 'Admin: Bounce Rate Spike',
    descriptionAr: 'تنبيه عند تجاوز نسبة الرسائل المرتدة للحد المسموح به.',
    senderAlias: 'notifications',
    enabled: true,
    subjectAr: '[تحذير جودة الإرسال] ارتفاع معدل الرسائل المرتدة ({{bouncePercent}}%)',
    subjectEn: '[Deliverability Warning] Bounce Rate Spike ({{bouncePercent}}%)',
    headlineAr: 'ارتفاع ملحوظ في معدل ارتداد الرسائل',
    headlineEn: 'High Email Bounce / Complaint Rate Detected',
    bodyAr:
      'بلغت نسبة الرسائل المرتدة أو الشكاوى {{bouncePercent}}% من إجمالي الإرسال الأخير (الحد الآمن: {{thresholdPercent}}%). يُرجى مراجعة قائمة المشتركين وسجل الإرسال.',
    bodyEn:
      'Bounce/complaint rate reached {{bouncePercent}}% (threshold {{thresholdPercent}}%). Please review subscriber hygiene in Email Center.',
    ctaLabelAr: 'مراجعة سجلات البريد',
    ctaLabelEn: 'Inspect Email Logs',
    placeholders: ['bouncePercent', 'thresholdPercent'],
    updatedAt: '2026-12-14T00:00:00.000Z'
  }
};

export interface BrandedEmailShellParams {
  language: 'ar' | 'en';
  title: string;
  headline: string;
  customerName?: string;
  bodyHtml: string;
  bodyText: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryCtaLabel?: string;
  secondaryCtaUrl?: string;
  logoUrl?: string;
  storeName?: string;
  siteUrl?: string;
  unsubscribeUrl?: string;
  extraSectionsHtml?: string;
  extraSectionsText?: string;
}

/**
 * Luxury Email Frame compatible with Gmail, Apple Mail, and Outlook desktop/mobile.
 * Uses semantic table layouts + inline styles + RTL/LTR support.
 */
export function renderFloraEmailLayout(params: BrandedEmailShellParams): RenderedEmailContent {
  const isEn = params.language === 'en';
  const dir = isEn ? 'ltr' : 'rtl';
  const align = isEn ? 'left' : 'right';
  const storeName = params.storeName || (isEn ? 'Flora Faten Boutique' : 'Flora Faten Boutique | فلورا فاتن');
  const siteUrl = sanitizeSafeEmailUrl(params.siteUrl || FLORA_OFFICIAL_SITE);
  const logoUrl = sanitizeSafeEmailUrl(params.logoUrl || `${FLORA_OFFICIAL_SITE}/flora-faten-logo.jpg`);
  const ctaUrl = params.ctaUrl ? sanitizeSafeEmailUrl(params.ctaUrl) : '';
  const secondaryUrl = params.secondaryCtaUrl ? sanitizeSafeEmailUrl(params.secondaryCtaUrl) : '';

  const greetingLine = params.customerName
    ? isEn
      ? `Dear ${escapeEmailHtml(params.customerName)},`
      : `أهلاً بكِ ${escapeEmailHtml(params.customerName)}،`
    : '';

  const html = `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'ar'}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeEmailHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FFF7FA;font-family:Tahoma,'Segoe UI',Arial,sans-serif;color:#2D141E;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF7FA;padding:24px 12px;" dir="${dir}">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#FFFFFF;border:1px solid #F3D4DF;border-radius:20px;overflow:hidden;">
          <!-- Gold Accent Top Bar -->
          <tr>
            <td style="height:4px;background-color:#C9A46A;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <!-- Official Logo & Brand Header -->
          <tr>
            <td align="center" style="padding:28px 24px 20px;background-color:#FFFDFE;border-bottom:1px solid #F8DDE6;">
              <a href="${escapeEmailHtml(siteUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
                <img src="${escapeEmailHtml(logoUrl)}" alt="${escapeEmailHtml(storeName)}" width="84" height="84" style="display:block;width:84px;height:84px;object-fit:cover;border-radius:50%;border:2px solid #C9A46A;margin:0 auto 12px;" />
              </a>
              <div style="font-size:18px;font-weight:bold;color:#8C465F;letter-spacing:0.4px;margin:0;">${escapeEmailHtml(storeName)}</div>
              <div style="font-size:12px;color:#C9A46A;margin-top:4px;font-weight:bold;">${isEn ? 'Luxury Flowers & Gifts · Makkah' : 'زهور وهدايا فاخرة · مكة المكرمة'}</div>
            </td>
          </tr>
          <!-- Headline Banner -->
          <tr>
            <td align="${align}" style="padding:24px 28px 12px;">
              <h1 style="margin:0;font-size:20px;line-height:1.45;color:#2D141E;font-weight:bold;">${escapeEmailHtml(params.headline)}</h1>
            </td>
          </tr>
          <!-- Body Content -->
          <tr>
            <td align="${align}" style="padding:4px 28px 20px;font-size:14px;line-height:1.85;color:#4A2030;">
              ${greetingLine ? `<p style="margin:0 0 12px;font-weight:bold;color:#8C465F;">${greetingLine}</p>` : ''}
              <div>${params.bodyHtml}</div>
            </td>
          </tr>
          ${
            params.extraSectionsHtml
              ? `<tr><td align="${align}" style="padding:0 28px 20px;">${params.extraSectionsHtml}</td></tr>`
              : ''
          }
          ${
            ctaUrl && params.ctaLabel
              ? `<tr>
                  <td align="center" style="padding:6px 28px 26px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                      <tr>
                        <td align="center" bgcolor="#AD647D" style="border-radius:12px;background-color:#AD647D;">
                          <a href="${escapeEmailHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:12px;border:1px solid #8C465F;">
                            ${escapeEmailHtml(params.ctaLabel)}
                          </a>
                        </td>
                        ${
                          secondaryUrl && params.secondaryCtaLabel
                            ? `<td style="width:12px;">&nbsp;</td>
                               <td align="center" bgcolor="#FFF9FA" style="border-radius:12px;background-color:#FFF9FA;border:1px solid #C9A46A;">
                                 <a href="${escapeEmailHtml(secondaryUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 20px;font-size:13px;font-weight:bold;color:#8C465F;text-decoration:none;border-radius:12px;">
                                   ${escapeEmailHtml(params.secondaryCtaLabel)}
                                 </a>
                               </td>`
                            : ''
                        }
                      </tr>
                    </table>
                  </td>
                </tr>`
              : ''
          }
          <!-- WhatsApp Support Strip -->
          <tr>
            <td align="center" style="padding:16px 24px;background-color:#FFF9FA;border-top:1px solid #F8DDE6;border-bottom:1px solid #F8DDE6;">
              <div style="font-size:13px;color:#5D2B3D;margin-bottom:6px;">
                ${isEn ? 'Need help or have a question? Contact us directly on WhatsApp:' : 'هل لديك استفسار؟ يسعدنا خدمتك مباشرة عبر واتساب خدمة العملاء:'}
              </div>
              <a href="${FLORA_WHATSAPP_LINK}" target="_blank" rel="noopener noreferrer" style="display:inline-block;font-size:14px;font-weight:bold;color:#8C465F;text-decoration:none;border-bottom:1px solid #C9A46A;padding-bottom:2px;" dir="ltr">
                WhatsApp: ${FLORA_WHATSAPP_DISPLAY}
              </a>
            </td>
          </tr>
          <!-- Official Footer -->
          <tr>
            <td align="center" style="padding:20px 24px;background-color:#FFFFFF;font-size:12px;line-height:1.7;color:#7A5463;">
              <div style="font-weight:bold;color:#8C465F;">${escapeEmailHtml(storeName)}</div>
              <div>
                <a href="${escapeEmailHtml(siteUrl)}" target="_blank" rel="noopener noreferrer" style="color:#AD647D;text-decoration:none;">${escapeEmailHtml(siteUrl)}</a>
              </div>
              <div style="font-size:11px;color:#9A7B87;margin-top:6px;">
                ${isEn ? 'Makkah Al-Mukarramah · Kingdom of Saudi Arabia' : 'مكة المكرمة · المملكة العربية السعودية'}
              </div>
              ${
                params.unsubscribeUrl
                  ? `<div style="margin-top:10px;font-size:11px;">
                       <a href="${escapeEmailHtml(sanitizeSafeEmailUrl(params.unsubscribeUrl))}" target="_blank" rel="noopener noreferrer" style="color:#9A7B87;text-decoration:underline;">
                         ${isEn ? 'Unsubscribe from promotional emails' : 'إلغاء الاشتراك من رسائل العروض والتنبيهات التسويقية'}
                       </a>
                     </div>`
                  : ''
              }
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    storeName,
    '==============================',
    params.headline,
    '',
    params.customerName ? (isEn ? `Hello ${params.customerName},` : `مرحباً ${params.customerName}،`) : '',
    params.bodyText,
    params.extraSectionsText || '',
    ctaUrl && params.ctaLabel ? `\n${params.ctaLabel}: ${ctaUrl}` : '',
    secondaryUrl && params.secondaryCtaLabel ? `${params.secondaryCtaLabel}: ${secondaryUrl}` : '',
    '',
    isEn ? `Customer Care WhatsApp: ${FLORA_WHATSAPP_DISPLAY} (${FLORA_WHATSAPP_LINK})` : `واتساب خدمة العملاء: ${FLORA_WHATSAPP_DISPLAY} (${FLORA_WHATSAPP_LINK})`,
    siteUrl,
    params.unsubscribeUrl
      ? isEn
        ? `Unsubscribe: ${params.unsubscribeUrl}`
        : `إلغاء الاشتراك: ${params.unsubscribeUrl}`
      : ''
  ].filter(Boolean);

  return {
    subject: params.title,
    html,
    text: textParts.join('\n')
  };
}

/**
 * Rich, server-trusted Order Confirmation template containing every field required by Section 6:
 * customerName, orderNumber, createdAt, status, product images, product/package names,
 * selected colors & sizes/addons, actual quantities & unit/line prices, discount, deliveryFee,
 * total, included VAT (15%), delivery address, COD payment method, estimated delivery, tracking URL.
 */
export function buildOrderConfirmationEmail(params: {
  order: Order;
  settings?: Partial<StoreSettings>;
  template?: EmailTemplateRecord;
  language?: 'ar' | 'en';
  siteOrigin?: string | null;
}): RenderedEmailContent {
  const { order, settings, template } = params;
  const lang = params.language === 'en' ? 'en' : 'ar';
  const isEn = lang === 'en';
  const baseUrl = resolvePublicStoreBaseUrl(settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const logoUrl = resolveOfficialEmailLogoUrl(settings, baseUrl);
  const trackingUrl = `${baseUrl.replace(/\/+$/, '')}/?tab=track&order=${encodeURIComponent(order.orderNumber)}`;

  const tpl = template || DEFAULT_EMAIL_TEMPLATES.order_confirmation;
  const estimate = calculateOrderDeliveryEstimate(order, settings?.supportSettings);
  const statusLabel = isEn ? getOrderStatusLabelEn(order.status) : getOrderStatusLabelAr(order.status);
  const createdFormatted = new Date(order.createdAt || Date.now()).toLocaleString(
    isEn ? 'en-US' : 'ar-SA',
    { timeZone: 'Asia/Riyadh' }
  );
  const minWorkingDays = estimate.remainingWorkingDaysMin ?? 2;
  const maxWorkingDays = estimate.remainingWorkingDaysMax ?? 5;
  const deliveryWindowText = order.deliveryDate
    ? `${order.deliveryDate}${order.deliveryTimeSlot ? ` (${order.deliveryTimeSlot})` : ''} · ${
        isEn ? 'Within 2 to 5 days' : 'خلال 2 إلى 5 أيام'
      }`
    : estimate.isEstimated
    ? isEn
      ? `Estimated ${minWorkingDays}-${maxWorkingDays} business days`
      : `تقديري خلال ${minWorkingDays} إلى ${maxWorkingDays} أيام عمل`
    : isEn
    ? estimate.summaryEn
    : estimate.summaryAr;

  const vars: Record<string, string | number> = {
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    orderTotal: order.total,
    deliveryDate: deliveryWindowText,
    trackingUrl,
    statusLabel
  };

  const subject = interpolateTemplateVariables(isEn ? tpl.subjectEn : tpl.subjectAr, vars, false);
  const headline = interpolateTemplateVariables(isEn ? tpl.headlineEn : tpl.headlineAr, vars, false);
  const rawBody = interpolateTemplateVariables(isEn ? tpl.bodyEn : tpl.bodyAr, vars, true);
  const ctaLabel = isEn ? tpl.ctaLabelEn || 'Track Your Order' : tpl.ctaLabelAr || 'متابعة حالة الطلب';

  const itemsRowsHtml = (order.items || [])
    .map((item) => {
      const itemLink =
        item.itemType === 'package'
          ? getPermanentPackageUrl(item.packageId || item.productId, baseUrl)
          : getPermanentProductUrl(item.productId, baseUrl);
      const safeImg = sanitizeSafeEmailUrl(item.image, '');
      const colorText = item.selectedColor?.name
        ? `${isEn ? 'Color' : 'اللون'}: ${escapeEmailHtml(item.selectedColor.name)}`
        : '';
      const sizeText = item.selectedSize?.name
        ? `${isEn ? 'Size' : 'الحجم'}: ${escapeEmailHtml(item.selectedSize.name)}${
            item.selectedSize.capacity ? ` (${escapeEmailHtml(item.selectedSize.capacity)})` : ''
          }`
        : '';
      const addonsText =
        Array.isArray(item.selectedAddons) && item.selectedAddons.length > 0
          ? `${isEn ? 'Add-ons' : 'الإضافات'}: ${item.selectedAddons
              .map((a) => escapeEmailHtml(a.name))
              .join(isEn ? ', ' : '، ')}`
          : '';
      const metaParts = [colorText, sizeText, addonsText].filter(Boolean);
      const originalHtml =
        typeof item.originalPrice === 'number' && item.originalPrice > item.unitPrice
          ? `<span style="text-decoration:line-through;color:#9A7B87;font-size:11px;margin-${isEn ? 'left' : 'right'}:6px;">${item.originalPrice} ${isEn ? 'SAR' : 'ر.س'}</span>`
          : '';

      return `
        <tr>
          <td style="padding:12px 8px;border-bottom:1px solid #F8DDE6;vertical-align:top;width:64px;">
            ${
              safeImg
                ? `<a href="${escapeEmailHtml(itemLink)}" target="_blank" rel="noopener noreferrer"><img src="${escapeEmailHtml(safeImg)}" alt="${escapeEmailHtml(item.name)}" width="56" height="56" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:10px;border:1px solid #F3D4DF;" /></a>`
                : `<div style="width:56px;height:56px;border-radius:10px;background-color:#FFF0F4;border:1px solid #F3D4DF;text-align:center;line-height:56px;font-size:20px;">🌸</div>`
            }
          </td>
          <td style="padding:12px 8px;border-bottom:1px solid #F8DDE6;vertical-align:top;">
            <a href="${escapeEmailHtml(itemLink)}" target="_blank" rel="noopener noreferrer" style="font-size:13px;font-weight:bold;color:#2D141E;text-decoration:none;">
              ${escapeEmailHtml(item.name)}
            </a>
            ${
              metaParts.length > 0
                ? `<div style="font-size:11px;color:#8C465F;margin-top:4px;">${metaParts.join(' · ')}</div>`
                : ''
            }
            <div style="font-size:11px;color:#7A5463;margin-top:4px;">
              ${isEn ? 'Qty' : 'الكمية'}: ${Number(item.quantity)} × ${Number(item.unitPrice)} ${isEn ? 'SAR' : 'ر.س'} ${originalHtml}
            </div>
          </td>
          <td align="${isEn ? 'right' : 'left'}" style="padding:12px 8px;border-bottom:1px solid #F8DDE6;vertical-align:top;font-size:13px;font-weight:bold;color:#AD647D;white-space:nowrap;">
            ${Number(item.itemTotal)} ${isEn ? 'SAR' : 'ر.س'}
          </td>
        </tr>`;
    })
    .join('');

  const sar = isEn ? 'SAR' : 'ر.س';
  const isPickupOrder = order.fulfillmentMethod === 'pickup';
  const fulfillmentLabel = isPickupOrder
    ? isEn
      ? 'Store pickup — Al-Hamra, Makkah (customer collects, no delivery fee)'
      : 'الاستلام من المتجر — حي الحمراء، مكة المكرمة (العميلة ستأتي بنفسها، دون رسوم توصيل)'
    : isEn
      ? 'Delivery inside Makkah'
      : 'توصيل داخل مكة المكرمة';
  const fullAddress = `${order.deliveryCity} - ${order.deliveryDistrict} - ${order.deliveryAddress}`;

  const extraSectionsHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF9FA;border:1px solid #F8DDE6;border-radius:14px;margin-bottom:16px;">
      <tr>
        <td style="padding:14px 16px;font-size:12px;line-height:1.8;color:#4A2030;">
          <div><strong>${isEn ? 'Order Number:' : 'رقم الطلب:'}</strong> <span dir="ltr" style="font-family:monospace;color:#8C465F;font-weight:bold;">${escapeEmailHtml(order.orderNumber)}</span></div>
          <div><strong>${isEn ? 'Order Date:' : 'تاريخ الطلب:'}</strong> ${escapeEmailHtml(createdFormatted)}</div>
          <div><strong>${isEn ? 'Order Status:' : 'حالة الطلب:'}</strong> ${escapeEmailHtml(statusLabel)}</div>
          <div><strong>${isEn ? 'Fulfillment:' : 'طريقة الاستلام:'}</strong> ${escapeEmailHtml(fulfillmentLabel)}</div>
          <div><strong>${isPickupOrder ? (isEn ? 'Pickup Location:' : 'موقع الاستلام:') : isEn ? 'Delivery Address:' : 'عنوان التوصيل:'}</strong> ${escapeEmailHtml(fullAddress)}</div>
          <div><strong>${isEn ? 'Expected Delivery:' : 'المدة المتوقعة للتوصيل:'}</strong> ${escapeEmailHtml(deliveryWindowText)}</div>
          <div><strong>${isEn ? 'Payment Method:' : 'طريقة الدفع:'}</strong> ${isEn ? 'Cash on Delivery (COD)' : 'الدفع عند الاستلام'}</div>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #F8DDE6;border-radius:14px;overflow:hidden;margin-bottom:16px;">
      <thead>
        <tr style="background-color:#FFF0F4;">
          <th colspan="2" align="${isEn ? 'left' : 'right'}" style="padding:10px 12px;font-size:12px;color:#8C465F;">${isEn ? 'Order Items' : 'تفاصيل المنتجات والباقات'}</th>
          <th align="${isEn ? 'right' : 'left'}" style="padding:10px 12px;font-size:12px;color:#8C465F;">${isEn ? 'Total' : 'المجموع'}</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRowsHtml}
      </tbody>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFDFE;border:1px solid #F3D4DF;border-radius:14px;">
      <tr>
        <td style="padding:14px 16px;font-size:12px;color:#4A2030;">
          <table role="presentation" width="100%" cellpadding="4" cellspacing="0" border="0">
            <tr>
              <td>${isEn ? 'Subtotal:' : 'المجموع الفرعي:'}</td>
              <td align="${isEn ? 'right' : 'left'}" style="font-weight:bold;">${Number(order.subtotal)} ${sar}</td>
            </tr>
            ${
              Number(order.discountAmount) > 0
                ? `<tr>
                     <td style="color:#059669;">${isEn ? 'Discount Applied:' : 'قيمة الخصومات:'}</td>
                     <td align="${isEn ? 'right' : 'left'}" style="color:#059669;font-weight:bold;">-${Number(order.discountAmount)} ${sar}</td>
                   </tr>`
                : ''
            }
            <tr>
              <td>${isEn ? 'Delivery Fee:' : 'رسوم التوصيل:'}</td>
              <td align="${isEn ? 'right' : 'left'}" style="font-weight:bold;">${Number(order.deliveryFee) === 0 ? (isEn ? 'Free' : 'مجاناً') : `${Number(order.deliveryFee)} ${sar}`}</td>
            </tr>
            <tr>
              <td style="color:#7A5463;">${isEn ? 'VAT (15% included):' : 'ضريبة القيمة المضافة (15% متضمنة في السعر):'}</td>
              <td align="${isEn ? 'right' : 'left'}" style="color:#7A5463;">${Number(order.tax || 0)} ${sar}</td>
            </tr>
            <tr>
              <td style="padding-top:10px;border-top:1px solid #F8DDE6;font-size:15px;font-weight:bold;color:#8C465F;">${isEn ? 'Order Total:' : 'إجمالي الطلب:'}</td>
              <td align="${isEn ? 'right' : 'left'}" style="padding-top:10px;border-top:1px solid #F8DDE6;font-size:15px;font-weight:bold;color:#AD647D;">${Number(order.total)} ${sar}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  const itemsText = (order.items || [])
    .map(
      (item) =>
        `- ${item.name} × ${item.quantity} = ${item.itemTotal} ${sar}` +
        (item.selectedColor?.name ? ` (${item.selectedColor.name})` : '') +
        (item.selectedSize?.name ? ` [${item.selectedSize.name}]` : '')
    )
    .join('\n');

  const extraSectionsText = [
    `${isEn ? 'Order Number' : 'رقم الطلب'}: ${order.orderNumber}`,
    `${isEn ? 'Date' : 'التاريخ'}: ${createdFormatted}`,
    `${isEn ? 'Status' : 'الحالة'}: ${statusLabel}`,
    `${isEn ? 'Fulfillment' : 'طريقة الاستلام'}: ${fulfillmentLabel}`,
    `${isPickupOrder ? (isEn ? 'Pickup Location' : 'موقع الاستلام') : isEn ? 'Delivery Address' : 'عنوان التوصيل'}: ${fullAddress}`,
    `${isEn ? 'Expected Delivery' : 'المدة المتوقعة للتوصيل'}: ${deliveryWindowText}`,
    `${isEn ? 'Payment Method' : 'طريقة الدفع'}: ${isEn ? 'Cash on Delivery' : 'الدفع عند الاستلام'}`,
    '',
    itemsText,
    '',
    `${isEn ? 'Subtotal' : 'المجموع الفرعي'}: ${order.subtotal} ${sar}`,
    Number(order.discountAmount) > 0
      ? `${isEn ? 'Discount' : 'الخصم'}: -${order.discountAmount} ${sar}`
      : '',
    `${isEn ? 'Delivery Fee' : 'رسوم التوصيل'}: ${order.deliveryFee === 0 ? (isEn ? 'Free' : 'مجاناً') : `${order.deliveryFee} ${sar}`}`,
    `${isEn ? 'VAT (15% included)' : 'الضريبة المتضمنة (15%)'}: ${order.tax || 0} ${sar}`,
    `${isEn ? 'Total' : 'الإجمالي'}: ${order.total} ${sar}`
  ]
    .filter(Boolean)
    .join('\n');

  return renderFloraEmailLayout({
    language: lang,
    title: subject,
    headline,
    customerName: order.customerName,
    bodyHtml: `<p style="margin:0;white-space:pre-line;">${rawBody}</p>`,
    bodyText: stripHtmlToText(rawBody),
    ctaLabel,
    ctaUrl: trackingUrl,
    logoUrl,
    storeName: isEn ? settings?.storeNameEn || 'Flora Faten Boutique' : settings?.storeName,
    siteUrl: baseUrl,
    extraSectionsHtml,
    extraSectionsText
  });
}

export function buildTemplatedEmail(params: {
  templateKey: EmailTemplateKey;
  templateOverride?: Partial<EmailTemplateRecord>;
  variables: Record<string, string | number | undefined | null>;
  customerName?: string;
  language?: 'ar' | 'en';
  ctaUrl?: string;
  secondaryCtaLabel?: string;
  secondaryCtaUrl?: string;
  unsubscribeUrl?: string;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
  extraSectionsHtml?: string;
  extraSectionsText?: string;
}): RenderedEmailContent {
  const baseTpl = DEFAULT_EMAIL_TEMPLATES[params.templateKey];
  const tpl = { ...baseTpl, ...(params.templateOverride || {}) };
  const lang = params.language === 'en' ? 'en' : 'ar';
  const isEn = lang === 'en';
  const baseUrl = resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const logoUrl = resolveOfficialEmailLogoUrl(params.settings, baseUrl);

  const subject = interpolateTemplateVariables(isEn ? tpl.subjectEn : tpl.subjectAr, params.variables, false);
  const headline = interpolateTemplateVariables(isEn ? tpl.headlineEn : tpl.headlineAr, params.variables, false);
  const rawBodyText = interpolateTemplateVariables(isEn ? tpl.bodyEn : tpl.bodyAr, params.variables, false);
  const bodyEscapedHtml = interpolateTemplateVariables(isEn ? tpl.bodyEn : tpl.bodyAr, params.variables, true);
  const ctaLabel = isEn ? tpl.ctaLabelEn : tpl.ctaLabelAr;

  return renderFloraEmailLayout({
    language: lang,
    title: subject,
    headline,
    customerName: params.customerName,
    bodyHtml: `<p style="margin:0;white-space:pre-line;">${bodyEscapedHtml}</p>`,
    bodyText: rawBodyText,
    ctaLabel,
    ctaUrl: params.ctaUrl || baseUrl,
    secondaryCtaLabel: params.secondaryCtaLabel,
    secondaryCtaUrl: params.secondaryCtaUrl,
    unsubscribeUrl: params.unsubscribeUrl,
    logoUrl,
    storeName: isEn ? params.settings?.storeNameEn || 'Flora Faten Boutique' : params.settings?.storeName,
    siteUrl: baseUrl,
    extraSectionsHtml: params.extraSectionsHtml,
    extraSectionsText: params.extraSectionsText
  });
}

export function buildOrderStatusTemplateKey(status: Order['status']): EmailTemplateKey {
  switch (status) {
    case 'paid':
      return 'order_accepted';
    case 'processing':
      return 'order_processing';
    case 'out_for_delivery':
      return 'order_out_for_delivery';
    case 'completed':
      return 'order_completed';
    case 'cancelled':
    case 'refunded':
      return 'order_cancelled';
    default:
      return 'order_status_updated';
  }
}

export function buildBackInStockProductEmail(params: {
  product: Product;
  subscriberName?: string;
  language?: 'ar' | 'en';
  settings?: Partial<StoreSettings>;
  templateOverride?: Partial<EmailTemplateRecord>;
  unsubscribeUrl?: string;
  siteOrigin?: string | null;
}): RenderedEmailContent {
  const isEn = params.language === 'en';
  const baseUrl = resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const productUrl = getPermanentProductUrl(params.product.id, baseUrl);
  const discount = resolveProductDiscount(params.product);
  const prodName = isEn && params.product.nameEn ? params.product.nameEn : params.product.name;
  const safeImg = sanitizeSafeEmailUrl(params.product.image, '');

  const extraSectionsHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF9FA;border:1px solid #F8DDE6;border-radius:14px;">
      <tr>
        <td style="padding:14px;width:96px;vertical-align:middle;">
          ${
            safeImg
              ? `<img src="${escapeEmailHtml(safeImg)}" alt="${escapeEmailHtml(prodName)}" width="84" height="84" style="display:block;width:84px;height:84px;object-fit:cover;border-radius:12px;border:1px solid #C9A46A;" />`
              : ''
          }
        </td>
        <td style="padding:14px;vertical-align:middle;">
          <div style="font-size:15px;font-weight:bold;color:#2D141E;">${escapeEmailHtml(prodName)}</div>
          <div style="font-size:14px;font-weight:bold;color:#AD647D;margin-top:4px;">
            ${discount.currentPrice} ${isEn ? 'SAR' : 'ر.س'}
            ${
              discount.hasDiscount && discount.originalPrice
                ? `<span style="text-decoration:line-through;color:#9A7B87;font-size:12px;margin-${isEn ? 'left' : 'right'}:8px;">${discount.originalPrice} ${isEn ? 'SAR' : 'ر.س'}</span>`
                : ''
            }
          </div>
        </td>
      </tr>
    </table>
  `;

  return buildTemplatedEmail({
    templateKey: 'back_in_stock',
    templateOverride: params.templateOverride,
    language: params.language,
    customerName: params.subscriberName,
    ctaUrl: productUrl,
    unsubscribeUrl: params.unsubscribeUrl,
    settings: params.settings,
    siteOrigin: baseUrl,
    extraSectionsHtml,
    extraSectionsText: `${prodName} - ${discount.currentPrice} ${isEn ? 'SAR' : 'ر.س'}\n${productUrl}`,
    variables: {
      customerName: params.subscriberName || (isEn ? 'Valued Customer' : 'عميلتنا العزيزة'),
      productName: prodName,
      productPrice: discount.currentPrice,
      productUrl
    }
  });
}

export function buildManualOrCampaignEmail(params: {
  language: 'ar' | 'en';
  subject: string;
  headline: string;
  bodyHtmlOrText: string;
  customerName?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  unsubscribeUrl?: string;
  settings?: Partial<StoreSettings>;
  siteOrigin?: string | null;
}): RenderedEmailContent {
  const baseUrl = resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin);
  const logoUrl = resolveOfficialEmailLogoUrl(params.settings, baseUrl);
  const cleanHtml = sanitizeEmailHtml(params.bodyHtmlOrText).includes('<')
    ? sanitizeEmailHtml(params.bodyHtmlOrText)
    : `<p style="margin:0;white-space:pre-line;">${escapeEmailHtml(params.bodyHtmlOrText)}</p>`;

  return renderFloraEmailLayout({
    language: params.language,
    title: params.subject,
    headline: params.headline,
    customerName: params.customerName,
    bodyHtml: cleanHtml,
    bodyText: stripHtmlToText(cleanHtml),
    ctaLabel: params.ctaLabel,
    ctaUrl: params.ctaUrl,
    unsubscribeUrl: params.unsubscribeUrl,
    logoUrl,
    storeName: params.language === 'en' ? params.settings?.storeNameEn || 'Flora Faten Boutique' : params.settings?.storeName,
    siteUrl: baseUrl
  });
}

export function buildSupportTicketEmailPair(params: {
  ticket: SupportTicket;
  adminUrl: string;
  settings?: Partial<StoreSettings>;
  templateOverride?: Partial<EmailTemplateRecord>;
  siteOrigin?: string | null;
}): RenderedEmailContent {
  return buildTemplatedEmail({
    templateKey: 'support_ticket_received',
    templateOverride: params.templateOverride,
    language: 'ar',
    customerName: params.ticket.customerName,
    ctaUrl: params.adminUrl ? resolvePublicStoreBaseUrl(params.settings?.publicSiteUrl || FLORA_OFFICIAL_SITE, params.siteOrigin) : undefined,
    settings: params.settings,
    siteOrigin: params.siteOrigin,
    variables: {
      customerName: params.ticket.customerName,
      ticketNumber: params.ticket.ticketNumber,
      ticketSubject: params.ticket.subject
    }
  });
}

export function buildReviewAdminEmail(params: {
  review: ProductReview;
  productName: string;
  adminUrl: string;
  settings?: Partial<StoreSettings>;
  templateOverride?: Partial<EmailTemplateRecord>;
  siteOrigin?: string | null;
}): RenderedEmailContent {
  return buildTemplatedEmail({
    templateKey: 'admin_new_review',
    templateOverride: params.templateOverride,
    language: 'ar',
    ctaUrl: params.adminUrl,
    settings: params.settings,
    siteOrigin: params.siteOrigin,
    variables: {
      customerName: params.review.userName,
      productName: params.productName,
      rating: params.review.rating,
      comment: params.review.comment
    }
  });
}
