import type { AppLanguage } from '../types';
import { DEFAULT_PUBLIC_STORE_URL, resolvePublicStoreBaseUrl } from './shareLinks';

function upsertMeta(selector: string, attrs: Record<string, string>) {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
}

function upsertLink(rel: string, href: string, hreflang?: string) {
  if (typeof document === 'undefined') return;
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.querySelector(selector);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    if (hreflang) el.setAttribute('hreflang', hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyBilingualSeoTags(params: {
  language: AppLanguage;
  title: string;
  description: string;
  canonicalUrl: string;
  arUrl: string;
  enUrl: string;
  configuredPublicSiteUrl?: string;
}) {
  if (typeof document === 'undefined') return;
  const { language, title, description, canonicalUrl, arUrl, enUrl } = params;
  const isEn = language === 'en';
  document.documentElement.lang = isEn ? 'en' : 'ar';
  document.documentElement.dir = isEn ? 'ltr' : 'rtl';
  document.title = title;

  upsertMeta('meta[name="description"]', { name: 'description', content: description });
  upsertMeta('meta[property="og:title"]', { property: 'og:title', content: title });
  upsertMeta('meta[property="og:description"]', { property: 'og:description', content: description });
  upsertMeta('meta[property="og:url"]', { property: 'og:url', content: canonicalUrl });
  upsertMeta('meta[property="og:locale"]', { property: 'og:locale', content: isEn ? 'en_US' : 'ar_SA' });
  upsertMeta('meta[property="og:locale:alternate"]', {
    property: 'og:locale:alternate',
    content: isEn ? 'ar_SA' : 'en_US'
  });
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: title });
  upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: description });

  upsertLink('canonical', canonicalUrl);
  upsertLink('alternate', arUrl, 'ar');
  upsertLink('alternate', enUrl, 'en');
  upsertLink('alternate', arUrl, 'x-default');
}

export function getDefaultStoreSeo(
  language: AppLanguage,
  configuredPublicSiteUrl?: string
): {
  title: string;
  description: string;
  canonicalUrl: string;
  arUrl: string;
  enUrl: string;
} {
  const base = resolvePublicStoreBaseUrl(configuredPublicSiteUrl) || DEFAULT_PUBLIC_STORE_URL;
  const arUrl = `${base}/ar`;
  const enUrl = `${base}/en`;
  if (language === 'en') {
    return {
      title: 'Flora Faten | Luxury Satin Roses & Gifts in Makkah',
      description:
        'Flora Faten boutique in Makkah Al-Mukarramah. Handcrafted luxury satin rose bouquets, curated gift boxes & scheduled delivery within Makkah only.',
      canonicalUrl: enUrl,
      arUrl,
      enUrl
    };
  }
  return {
    title: 'Flora Faten | فلورا فاتن - بوكيهات ورد ساتان وهدايا فاخرة في مكة المكرمة',
    description:
      'متجر فلورا فاتن (Flora Faten) بمكة المكرمة | بوكيهات ورد ساتان فاخر مصنوع يدويًا وتوزيعات راقية لا تذبل لهدايا التخرج والحب وتنسيقات المناسبات مع توصيل داخل مكة المكرمة فقط.',
    canonicalUrl: `${base}/`,
    arUrl,
    enUrl
  };
}
