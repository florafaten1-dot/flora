/**
 * Privacy-limited, first-party Vercel Web Analytics for the public catalog.
 * No cookies, order/customer identifiers or custom event properties are sent.
 */
const STORE_ORIGIN = 'https://www.florafaten.store';
const PUBLIC_PATH = /^(?:\/(?:ar|en)?\/?|\/(?:(?:ar|en)\/)?(?:product|package)\/[a-zA-Z0-9_-]{1,128}\/?|\/(?:(?:ar|en)\/)?(?:products|packages)\/?)$/;

export function sanitizePublicAnalyticsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.origin !== STORE_ORIGIN || url.username || url.password || url.search || url.hash || !PUBLIC_PATH.test(url.pathname)) return null;
    // Query parameters and fragment identifiers may contain private data.
    return url.origin + url.pathname;
  } catch { return null; }
}

export function analyticsBeforeSend(event: { type?: string; url?: unknown }): { type: 'pageview'; url: string } | null {
  if (!event || event.type !== 'pageview') return null;
  const url = sanitizePublicAnalyticsUrl(event.url);
  return url ? { type: 'pageview', url } : null;
}

type AnalyticsWindow = Window & { va?: (...args: unknown[]) => void; vaq?: unknown[][] };

export function initFloraAnalytics(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.location.origin !== STORE_ORIGIN || !sanitizePublicAnalyticsUrl(window.location.href)) return;
  // Suppress analytics entirely if the referring URL has potentially private data.
  if (document.referrer) {
    try {
      const ref = new URL(document.referrer);
      if (ref.search || ref.hash || (ref.origin === STORE_ORIGIN ? !sanitizePublicAnalyticsUrl(ref.href) : ref.pathname !== '/')) return;
    } catch { return; }
  }
  if (document.getElementById('flora-vercel-analytics')) return;
  const w = window as AnalyticsWindow;
  w.va = w.va || ((...args: unknown[]) => { (w.vaq = w.vaq || []).push(args); });
  w.va('beforeSend', analyticsBeforeSend);
  const script = document.createElement('script');
  script.id = 'flora-vercel-analytics';
  script.defer = true;
  script.src = '/_vercel/insights/script.js';
  script.referrerPolicy = 'no-referrer';
  document.head.appendChild(script);
}
