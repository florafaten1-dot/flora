import type { Product } from '../types/index.js';
import { resolveProductDiscount, resolveSizeOptionDiscount } from './discountUtils.js';

export const CATALOG_ORIGIN = 'https://www.florafaten.store';
const MAX_INLINE_IMAGE_CHARS = 2_000_000;
const SAFE_ID = /^[A-Za-z0-9_-]{1,180}$/;

export function escapeCatalogXml(value: unknown): string {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
export function catalogProductIsPublished(p: Partial<Product>): boolean {
  return p.isActive === true && typeof p.id === 'string' && SAFE_ID.test(p.id);
}
export function parseInlineCatalogImage(raw: unknown): { mime: string; buffer: Buffer } | null {
  if (typeof raw !== 'string' || raw.length > MAX_INLINE_IMAGE_CHARS) return null;
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(raw);
  if (!m || m[2].length % 4 !== 0) return null;
  return { mime: m[1].toLowerCase().replace('image/jpg', 'image/jpeg'), buffer: Buffer.from(m[2], 'base64') };
}
export function catalogImageLinks(p: Partial<Product>): { primary: string | null; additional: string[] } {
  if (!catalogProductIsPublished(p)) return { primary: null, additional: [] };
  const candidates = [p.image, ...(Array.isArray(p.images) ? p.images : [])];
  const resolved: string[] = [];
  const seen = new Set<string>();
  const seenInlineRaw = new Set<string>();

  for (let i = 0; i < candidates.length; i++) {
    const raw = candidates[i];
    if (typeof raw !== 'string' || !raw.trim()) continue;
    let href: string | null = null;
    if (parseInlineCatalogImage(raw)) {
      if (seenInlineRaw.has(raw)) continue;
      seenInlineRaw.add(raw);
      const suffix = i === 0 ? '' : `?index=${i}`;
      href = `${CATALOG_ORIGIN}/api/catalog-image/${encodeURIComponent(p.id!)}${suffix}`;
    } else {
      try {
        const url = new URL(raw.startsWith('/') && !raw.startsWith('//') ? CATALOG_ORIGIN + raw : raw);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.hostname.includes('.')) {
          href = url.href;
        }
      } catch { /* Ignore invalid image URLs. */ }
    }
    if (!href || seen.has(href)) continue;
    seen.add(href);
    resolved.push(href);
    if (resolved.length >= 11) break; // 1 primary + up to 10 additional images
  }

  return {
    primary: resolved[0] ?? null,
    additional: resolved.slice(1, 11)
  };
}

export function catalogImageLink(p: Partial<Product>): string | null {
  return catalogImageLinks(p).primary;
}

function resolveGoogleProductCategory(p: Partial<Product>): string {
  const ft = String(p.flowerType ?? '').toLowerCase();
  if (ft === 'natural' || ft === 'mix') {
    return 'Home & Garden > Decor > Floral Arrangements';
  }
  return 'Home & Garden > Decor > Artificial Flora';
}

export function makeGoogleCatalogFeed(products: Partial<Product>[], now = new Date()): string {
  const items: string[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    if (!catalogProductIsPublished(p) || seen.has(p.id!) || typeof p.name !== 'string' || !p.name.trim() || !Number.isFinite(p.stock) || p.stock! < 0) continue;
    const { primary: image, additional } = catalogImageLinks(p);
    const base = resolveProductDiscount(p as Product, now);
    // Match the default size actually selected on the product landing page.
    const defaultSize = p.sizes?.[0];
    const pricing = resolveSizeOptionDiscount(base.currentPrice, base.originalPrice, defaultSize);
    if (!image || !Number.isFinite(pricing.currentPrice) || pricing.currentPrice <= 0) continue;
    const original = pricing.hasDiscount && pricing.originalPrice !== null ? pricing.originalPrice : pricing.currentPrice;
    seen.add(p.id!);
    const tag = (name: string, value: unknown) => `<g:${name}>${escapeCatalogXml(value)}</g:${name}>`;
    const rawSku = (p as Product & { sku?: unknown }).sku;
    const mpn = typeof rawSku === 'string' && rawSku.trim() ? rawSku.trim().slice(0, 70) : p.id!;
    const productType = (typeof p.categoryName === 'string' && p.categoryName.trim())
      ? p.categoryName.trim().slice(0, 150)
      : (typeof p.category === 'string' && p.category.trim() ? p.category.trim().slice(0, 150) : '');
    const activeColors = Array.isArray(p.colors)
      ? p.colors
          .filter((c) => c && c.isActive !== false && typeof c.name === 'string' && c.name.trim())
          .map((c) => c.name.trim())
      : [];
    const colorValue = activeColors.length > 0 ? Array.from(new Set(activeColors)).slice(0, 3).join('/').slice(0, 100) : '';
    const sizeValue = typeof defaultSize?.name === 'string' && defaultSize.name.trim()
      ? defaultSize.name.trim().slice(0, 100)
      : '';

    items.push('<item>' + [
      tag('id', p.id),
      tag('mpn', mpn),
      tag('title', p.name.trim().slice(0, 150)),
      tag('description', (p.description?.trim() || p.name).slice(0, 5000)),
      tag('link', `${CATALOG_ORIGIN}/product/${encodeURIComponent(p.id!)}`),
      tag('image_link', image),
      ...additional.map((extraImg) => tag('additional_image_link', extraImg)),
      tag('availability', p.stock! > 0 ? 'in_stock' : 'out_of_stock'),
      tag('condition', 'new'),
      tag('price', `${original.toFixed(2)} SAR`),
      pricing.hasDiscount && original > pricing.currentPrice ? tag('sale_price', `${pricing.currentPrice.toFixed(2)} SAR`) : '',
      tag('brand', 'Flora Faten'),
      tag('identifier_exists', 'no'),
      tag('google_product_category', resolveGoogleProductCategory(p)),
      productType ? tag('product_type', productType) : '',
      colorValue ? tag('color', colorValue) : '',
      sizeValue ? tag('size', sizeValue) : ''
    ].join('') + '</item>');
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Flora Faten</title><link>' + CATALOG_ORIGIN + '</link><description>منتجات فلورا فاتن المنشورة</description>' + items.join('\n') + '</channel></rss>';
}

/** Canonical, public product URLs. Do not expose drafts, invalid IDs or client-supplied hosts. */
export function makeCatalogSitemap(products: Partial<Product>[]): string {
  const ids = [...new Set(products.filter(catalogProductIsPublished).map(p => p.id!))].sort();
  if (ids.length > 50_000) throw new Error('Catalog sitemap exceeds URL limit');
  const urls = ids.map(id => '<url><loc>' + escapeCatalogXml(`${CATALOG_ORIGIN}/product/${encodeURIComponent(id)}`) + '</loc></url>');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join('\n') + '\n</urlset>';
}
