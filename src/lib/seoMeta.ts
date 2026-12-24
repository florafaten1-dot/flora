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

export function applyStructuredDataJsonLd(
  elementId: string,
  payload: Record<string, unknown> | null
): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(elementId);
  if (!payload) {
    existing?.remove();
    return;
  }
  const script = (existing as HTMLScriptElement | null) ?? document.createElement('script');
  script.id = elementId;
  script.type = 'application/ld+json';
  // Prevent accidental closing script tags in JSON text
  script.textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
  if (!existing) {
    document.head.appendChild(script);
  }
}

export function buildProductJsonLd(params: {
  id: string;
  sku?: string;
  name: string;
  description: string;
  url: string;
  images: string[];
  price: number;
  inStock: boolean;
  rating?: number;
  reviewsCount?: number;
  category?: string;
}): Record<string, unknown> {
  const safeImages = params.images
    .map((u) => String(u ?? '').trim())
    .filter((u) => /^https:\/\//i.test(u))
    .slice(0, 10);

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: params.name.trim().slice(0, 150),
    description: params.description.trim().slice(0, 1000),
    sku: (params.sku?.trim() || params.id).slice(0, 70),
    brand: {
      '@type': 'Brand',
      name: 'Flora Faten'
    },
    url: params.url,
    offers: {
      '@type': 'Offer',
      url: params.url,
      priceCurrency: 'SAR',
      price: Number(params.price).toFixed(2),
      availability: params.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: {
        '@type': 'Organization',
        name: 'Flora Faten'
      }
    }
  };

  if (safeImages.length > 0) {
    schema.image = safeImages;
  }
  if (params.category?.trim()) {
    schema.category = params.category.trim().slice(0, 120);
  }
  // Only include aggregateRating when genuine customer reviews exist
  if (
    typeof params.reviewsCount === 'number' &&
    params.reviewsCount > 0 &&
    typeof params.rating === 'number' &&
    params.rating > 0 &&
    params.rating <= 5
  ) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(params.rating.toFixed(1)),
      reviewCount: Math.floor(params.reviewsCount)
    };
  }

  return schema;
}

