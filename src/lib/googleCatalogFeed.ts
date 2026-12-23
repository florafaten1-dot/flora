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
export function catalogImageLink(p: Partial<Product>): string | null {
  if (!catalogProductIsPublished(p)) return null;
  const candidates = [p.image, ...(Array.isArray(p.images) ? p.images : [])];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    if (parseInlineCatalogImage(raw)) return `${CATALOG_ORIGIN}/api/catalog-image/${encodeURIComponent(p.id!)}`;
    try {
      const url = new URL(raw.startsWith('/') && !raw.startsWith('//') ? CATALOG_ORIGIN + raw : raw);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.hostname.includes('.')) return url.href;
    } catch { /* Ignore invalid image URLs. */ }
  }
  return null;
}
export function makeGoogleCatalogFeed(products: Partial<Product>[], now = new Date()): string {
  const items: string[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    if (!catalogProductIsPublished(p) || seen.has(p.id!) || typeof p.name !== 'string' || !p.name.trim() || !Number.isFinite(p.stock) || p.stock! < 0) continue;
    const image = catalogImageLink(p);
    const base = resolveProductDiscount(p as Product, now);
    // Match the default size actually selected on the product landing page.
    const pricing = resolveSizeOptionDiscount(base.currentPrice, base.originalPrice, p.sizes?.[0]);
    if (!image || !Number.isFinite(pricing.currentPrice) || pricing.currentPrice <= 0) continue;
    const original = pricing.hasDiscount && pricing.originalPrice !== null ? pricing.originalPrice : pricing.currentPrice;
    seen.add(p.id!);
    const tag = (name: string, value: unknown) => `<g:${name}>${escapeCatalogXml(value)}</g:${name}>`;
    items.push('<item>' + [
      tag('id', p.id), tag('title', p.name.trim().slice(0, 150)),
      tag('description', (p.description?.trim() || p.name).slice(0, 5000)),
      tag('link', `${CATALOG_ORIGIN}/product/${encodeURIComponent(p.id!)}`),
      tag('image_link', image), tag('availability', p.stock! > 0 ? 'in_stock' : 'out_of_stock'),
      tag('condition', 'new'), tag('price', `${original.toFixed(2)} SAR`),
      pricing.hasDiscount && original > pricing.currentPrice ? tag('sale_price', `${pricing.currentPrice.toFixed(2)} SAR`) : '',
      tag('brand', 'Flora Faten')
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
