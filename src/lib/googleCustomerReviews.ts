// Google Customer Reviews: only genuine confirmed orders are eligible.
export const GOOGLE_CUSTOMER_REVIEWS_MERCHANT_ID = 5941480794;

export interface GoogleReviewOrder {
  id: string;
  orderNumber: string;
  customerEmail?: string;
  deliveryDate: string;
  deliveryCity: string;
}

export interface GoogleReviewPayload {
  merchant_id: number;
  order_id: string;
  email: string;
  delivery_country: 'SA';
  estimated_delivery_date: string;
}

export function isGoogleReviewsStoreOrigin(location: Pick<Location, 'protocol' | 'hostname'>): boolean {
  return location.protocol === 'https:' &&
    (location.hostname === 'www.florafaten.store' || location.hostname === 'florafaten.store');
}

export function isGoogleReviewEmail(email: string): boolean {
  return email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function createGoogleReviewPayload(order: GoogleReviewOrder, email = order.customerEmail || ''): GoogleReviewPayload | null {
  const address = email.trim();
  const date = order.deliveryDate;
  const orderId = order.id?.trim();
  if (!orderId || !order.orderNumber?.trim() || !isGoogleReviewEmail(address) ||
      !order.deliveryCity?.includes('مكة') || typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  // Use the persisted document ID, which is unique even if display order numbers collide.
  return {
    merchant_id: GOOGLE_CUSTOMER_REVIEWS_MERCHANT_ID,
    order_id: orderId,
    email: address,
    delivery_country: 'SA',
    estimated_delivery_date: date
  };
}

type SurveyRenderer = { render: (payload: GoogleReviewPayload) => void };
type GoogleApi = {
  load: (module: 'surveyoptin', callback: () => void) => void;
  surveyoptin?: SurveyRenderer;
};
type ReviewWindow = Window & {
  gapi?: GoogleApi;
  floraGoogleReviewsReady?: () => void;
};

let rendererPromise: Promise<SurveyRenderer> | undefined;
const displayedOrderIds = new Set<string>();

// Load the official Google platform script only on the successful checkout screen.
// A bounded timeout protects checkout from blocked scripts and network failures.
export function loadGoogleReviewRenderer(): Promise<SurveyRenderer> {
  if (typeof window === 'undefined' || !isGoogleReviewsStoreOrigin(window.location)) {
    return Promise.reject(new Error('Google reviews are limited to the authorized storefront.'));
  }
  if (rendererPromise) return rendererPromise;
  const w = window as ReviewWindow;
  let script: HTMLScriptElement | undefined;
  rendererPromise = new Promise<SurveyRenderer>((resolve, reject) => {
    let settled = false;
    const finish = (renderer?: SurveyRenderer) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      delete w.floraGoogleReviewsReady;
      if (renderer) resolve(renderer);
      else {
        script?.remove();
        reject(new Error('Google Customer Reviews unavailable.'));
      }
    };
    const timeout = window.setTimeout(() => finish(), 12000);
    const loadModule = () => {
      if (settled) return;
      try {
        if (!w.gapi || typeof w.gapi.load !== 'function') return finish();
        w.gapi.load('surveyoptin', () => {
          const renderer = w.gapi?.surveyoptin;
          finish(renderer && typeof renderer.render === 'function' ? renderer : undefined);
        });
      } catch { finish(); }
    };
    if (typeof w.gapi?.load === 'function') {
      loadModule();
    } else {
      w.floraGoogleReviewsReady = loadModule;
      script = document.createElement('script');
      script.src = 'https://apis.google.com/js/platform.js?onload=floraGoogleReviewsReady';
      script.async = true;
      script.defer = true;
      script.onerror = () => finish();
      document.body.appendChild(script);
    }
  }).catch((error: unknown) => {
    rendererPromise = undefined;
    throw error;
  });
  return rendererPromise;
}

export function displayGoogleReviewOnce(renderer: SurveyRenderer, payload: GoogleReviewPayload): void {
  if (displayedOrderIds.has(payload.order_id)) return;
  renderer.render(payload);
  displayedOrderIds.add(payload.order_id);
}
