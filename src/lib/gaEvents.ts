/**
 * Google Analytics 4 events for Flora Faten.
 * The gtag.js tag itself is loaded in index.html (G-RWH258SRJY).
 * No customer names, phone numbers, emails or addresses are ever sent.
 */
type GtagWindow = Window & {
  gtag?: (...args: unknown[]) => void;
  dataLayer?: unknown[];
};

export interface GAItem {
  item_id: string;
  item_name: string;
  price: number;
  quantity: number;
}

export function trackGAEvent(eventName: string, params: Record<string, unknown> = {}): void {
  if (typeof window === 'undefined') return;
  const w = window as GtagWindow;
  if (typeof w.gtag === 'function') {
    w.gtag('event', eventName, params);
  } else if (Array.isArray(w.dataLayer)) {
    w.dataLayer.push(['event', eventName, params]);
  }
}

let whatsappTrackingStarted = false;

/** Fire `whatsapp_click` whenever a visitor taps any WhatsApp link. */
export function initWhatsAppClickTracking(): void {
  if (whatsappTrackingStarted || typeof document === 'undefined') return;
  whatsappTrackingStarted = true;
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.href || '';
      if (/(^|\.)wa\.me\/|api\.whatsapp\.com\/|web\.whatsapp\.com\//i.test(href)) {
        trackGAEvent('whatsapp_click', {
          link_url: href.split('?')[0],
          page_path: window.location.pathname
        });
      }
    },
    true
  );
}
