import type { Order, SupportSettings } from '../types/index.js';

export interface OrderDeliveryEstimate {
  orderNumber: string;
  status: string;
  statusLabelAr: string;
  hasConfirmedDeliveryDate: boolean;
  confirmedDeliveryDate?: string;
  deliveryTimeSlot?: string;
  estimatedMinDate?: string;
  estimatedMaxDate?: string;
  remainingWorkingDaysMin?: number;
  remainingWorkingDaysMax?: number;
  remainingCalendarDays?: number;
  isDelivered: boolean;
  isCancelled: boolean;
  isDelayed: boolean;
  isEstimated: boolean;
  summaryAr: string;
  summaryEn: string;
}

const DEFAULT_WORKING_DAY_INDICES = [0, 1, 2, 3, 4, 6]; // Sun..Thu + Sat (Friday off)

function toMakkahYmd(date: Date): { year: number; month: number; day: number; ymd: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short'
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const ymd = `${map.year}-${map.month}-${map.day}`;

  // Construct UTC midnight from Makkah YMD to get reliable 0..6 weekday
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return {
    year,
    month,
    day,
    ymd,
    weekday: utcDate.getUTCDay()
  };
}

function parseYmdToUtc(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function formatUtcYmd(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addBusinessDaysYmd(
  startYmd: string,
  businessDays: number,
  workingDayIndices: number[] = DEFAULT_WORKING_DAY_INDICES
): string {
  const validWorkingDays = Array.isArray(workingDayIndices) && workingDayIndices.length > 0
    ? new Set(workingDayIndices)
    : new Set(DEFAULT_WORKING_DAY_INDICES);

  const cursor = parseYmdToUtc(startYmd) || new Date();
  let remaining = Math.max(0, Math.floor(businessDays));
  let guard = 0;

  while (remaining > 0 && guard < 60) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (validWorkingDays.has(cursor.getUTCDay())) {
      remaining--;
    }
    guard++;
  }

  return formatUtcYmd(cursor);
}

export function countBusinessDaysBetweenYmd(
  fromYmd: string,
  toYmd: string,
  workingDayIndices: number[] = DEFAULT_WORKING_DAY_INDICES
): number {
  const fromDt = parseYmdToUtc(fromYmd);
  const toDt = parseYmdToUtc(toYmd);
  if (!fromDt || !toDt) return 0;

  if (toDt.getTime() === fromDt.getTime()) return 0;

  const validWorkingDays = Array.isArray(workingDayIndices) && workingDayIndices.length > 0
    ? new Set(workingDayIndices)
    : new Set(DEFAULT_WORKING_DAY_INDICES);

  const forward = toDt.getTime() > fromDt.getTime();
  const cursor = new Date(fromDt.getTime());
  let count = 0;
  let guard = 0;

  while (cursor.getTime() !== toDt.getTime() && guard < 180) {
    if (forward) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      if (validWorkingDays.has(cursor.getUTCDay())) count++;
    } else {
      if (validWorkingDays.has(cursor.getUTCDay())) count--;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    guard++;
  }

  return count;
}

export function getOrderStatusLabelAr(status: string): string {
  switch (status) {
    case 'new': return 'طلب جديد قيد المراجعة';
    case 'pending_payment': return 'بانتظار التأكيد';
    case 'paid': return 'تم التأكيد';
    case 'processing': return 'قيد التجهيز والتنسيق';
    case 'out_for_delivery': return 'خرج للتوصيل مع المندوب';
    case 'completed': return 'تم التسليم بنجاح';
    case 'cancelled': return 'ملغي';
    case 'refunded': return 'مسترجع';
    default: return status;
  }
}

export function getOrderStatusLabelEn(status: string): string {
  switch (status) {
    case 'new': return 'New Order Under Review';
    case 'pending_payment': return 'Awaiting Confirmation';
    case 'paid': return 'Confirmed';
    case 'processing': return 'Being Crafted & Prepared';
    case 'out_for_delivery': return 'Out for Delivery';
    case 'completed': return 'Delivered Successfully';
    case 'cancelled': return 'Cancelled';
    case 'refunded': return 'Refunded';
    default: return status;
  }
}

export function getOrderStatusLabel(status: string, language: 'ar' | 'en' = 'ar'): string {
  return language === 'en' ? getOrderStatusLabelEn(status) : getOrderStatusLabelAr(status);
}

export function calculateOrderDeliveryEstimate(
  order: Pick<Order, 'orderNumber' | 'status' | 'createdAt' | 'deliveryDate' | 'deliveryTimeSlot'>,
  supportSettings?: Partial<SupportSettings>,
  referenceNow: Date = new Date()
): OrderDeliveryEstimate {
  const workingDays =
    Array.isArray(supportSettings?.workingDayIndices) && supportSettings!.workingDayIndices.length > 0
      ? supportSettings!.workingDayIndices
      : DEFAULT_WORKING_DAY_INDICES;
  const minDays =
    typeof supportSettings?.estimatedDeliveryMinDays === 'number' && supportSettings.estimatedDeliveryMinDays >= 1
      ? supportSettings.estimatedDeliveryMinDays
      : 2;
  const maxDays =
    typeof supportSettings?.estimatedDeliveryMaxDays === 'number' && supportSettings.estimatedDeliveryMaxDays >= minDays
      ? supportSettings.estimatedDeliveryMaxDays
      : 5;

  const statusLabelAr = getOrderStatusLabelAr(order.status);

  if (order.status === 'completed') {
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabelAr,
      hasConfirmedDeliveryDate: Boolean(order.deliveryDate),
      confirmedDeliveryDate: order.deliveryDate || undefined,
      deliveryTimeSlot: order.deliveryTimeSlot || undefined,
      isDelivered: true,
      isCancelled: false,
      isDelayed: false,
      isEstimated: false,
      summaryAr: `تم تسليم الطلب ${order.orderNumber} بنجاح.`,
      summaryEn: `Order ${order.orderNumber} has been delivered.`
    };
  }

  if (order.status === 'cancelled' || order.status === 'refunded') {
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabelAr,
      hasConfirmedDeliveryDate: false,
      isDelivered: false,
      isCancelled: true,
      isDelayed: false,
      isEstimated: false,
      summaryAr: `الطلب ${order.orderNumber} بحالة (${statusLabelAr}).`,
      summaryEn: `Order ${order.orderNumber} is currently ${order.status}.`
    };
  }

  const todayMakkah = toMakkahYmd(referenceNow);
  const createdDate = order.createdAt ? new Date(order.createdAt) : referenceNow;
  const createdYmd = Number.isNaN(createdDate.getTime())
    ? todayMakkah.ymd
    : toMakkahYmd(createdDate).ymd;

  const hasConfirmedDate = Boolean(order.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(order.deliveryDate));

  if (hasConfirmedDate && order.deliveryDate) {
    const targetDt = parseYmdToUtc(order.deliveryDate)!;
    const todayDt = parseYmdToUtc(todayMakkah.ymd)!;
    const remainingCalendarDays = Math.round((targetDt.getTime() - todayDt.getTime()) / (1000 * 60 * 60 * 24));
    const remainingWorkingDays = countBusinessDaysBetweenYmd(todayMakkah.ymd, order.deliveryDate, workingDays);
    const isDelayed = remainingCalendarDays < 0;

    let remainingDescAr = '';
    let remainingDescEn = '';
    if (isDelayed) {
      remainingDescAr = `تجاوز موعد التسليم المحدد (${order.deliveryDate}) بـ ${Math.abs(remainingCalendarDays)} يوم، وننصحك بالتواصل مع الدعم الفني للمتابعة الفورية.`;
      remainingDescEn = `The scheduled delivery date (${order.deliveryDate}) passed by ${Math.abs(remainingCalendarDays)} day(s). Please contact technical support for immediate assistance.`;
    } else if (remainingCalendarDays === 0) {
      remainingDescAr = order.deliveryTimeSlot
        ? `موعد التسليم المتوقع هو اليوم (${order.deliveryDate}) خلال الفترة: ${order.deliveryTimeSlot}.`
        : `موعد التسليم المتوقع هو اليوم (${order.deliveryDate}) — لم يتم تحديد ساعة دقيقة بعد.`;
      remainingDescEn = order.deliveryTimeSlot
        ? `Expected delivery is today (${order.deliveryDate}), slot: ${order.deliveryTimeSlot}.`
        : `Expected delivery is today (${order.deliveryDate}); no specific hour is scheduled yet.`;
    } else {
      remainingDescAr = `متبقي ${remainingWorkingDays} يوم عمل (${remainingCalendarDays} يوم) حتى موعد التسليم (${order.deliveryDate})${order.deliveryTimeSlot ? ` خلال الفترة: ${order.deliveryTimeSlot}` : ''}.`;
      remainingDescEn = `${remainingWorkingDays} working day(s) (${remainingCalendarDays} calendar day(s)) remaining until delivery on ${order.deliveryDate}${order.deliveryTimeSlot ? ` (${order.deliveryTimeSlot})` : ''}.`;
    }

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabelAr,
      hasConfirmedDeliveryDate: true,
      confirmedDeliveryDate: order.deliveryDate,
      deliveryTimeSlot: order.deliveryTimeSlot || undefined,
      remainingWorkingDaysMin: remainingWorkingDays,
      remainingWorkingDaysMax: remainingWorkingDays,
      remainingCalendarDays,
      isDelivered: false,
      isCancelled: false,
      isDelayed,
      isEstimated: false,
      summaryAr: remainingDescAr,
      summaryEn: remainingDescEn
    };
  }

  // No confirmed delivery date -> compute estimated 2 to 5 business days window from order creation date
  const estimatedMinDate = addBusinessDaysYmd(createdYmd, minDays, workingDays);
  const estimatedMaxDate = addBusinessDaysYmd(createdYmd, maxDays, workingDays);
  const remMinWorking = Math.max(0, countBusinessDaysBetweenYmd(todayMakkah.ymd, estimatedMinDate, workingDays));
  const remMaxWorking = countBusinessDaysBetweenYmd(todayMakkah.ymd, estimatedMaxDate, workingDays);
  const isDelayed = remMaxWorking < 0;

  let summaryAr = '';
  let summaryEn = '';
  if (isDelayed) {
    summaryAr = `الموعد تقديري (بين ${minDays} إلى ${maxDays} أيام عمل من تاريخ الطلب ${createdYmd})، وقد تجاوز الإطار التقديري (${estimatedMaxDate}). نوصي بالتواصل مع الدعم الفني للمتابعة.`;
    summaryEn = `Estimated window (${minDays}-${maxDays} business days from ${createdYmd}) ended around ${estimatedMaxDate}. Please contact support for an update.`;
  } else {
    summaryAr = `الموعد تقديري (غير مؤكد بساعة محددة): متبقي تقريباً من ${remMinWorking} إلى ${remMaxWorking} أيام عمل (النافذة التقديرية بين ${estimatedMinDate} و ${estimatedMaxDate}).`;
    summaryEn = `Estimated window (no exact hour confirmed yet): approximately ${remMinWorking} to ${remMaxWorking} business days remaining (between ${estimatedMinDate} and ${estimatedMaxDate}).`;
  }

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabelAr,
    hasConfirmedDeliveryDate: false,
    estimatedMinDate,
    estimatedMaxDate,
    remainingWorkingDaysMin: Math.max(0, remMinWorking),
    remainingWorkingDaysMax: Math.max(0, remMaxWorking),
    isDelivered: false,
    isCancelled: false,
    isDelayed,
    isEstimated: true,
    summaryAr,
    summaryEn
  };
}
