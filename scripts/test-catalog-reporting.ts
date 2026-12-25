import assert from 'node:assert/strict';
import { normalizeBulkDraftForSave, validateBulkProductDraft, matchImagesToDrafts, mapRowsToBulkDrafts } from '../src/lib/bulkProductUtils.js';
import { makeCatalogSitemap, makeGoogleCatalogFeed, parseInlineCatalogImage } from '../src/lib/googleCatalogFeed.js';
import { fetchReportingOrders, summarizeDailyOrders, upsertDailyReport } from '../src/lib/serverReporting.js';
import { buildProductJsonLd } from '../src/lib/seoMeta.js';
import type { Order, Product } from '../src/types/index.js';

const preview = 'blob:https://www.florafaten.store/temporary-test';
const draft = normalizeBulkDraftForSave({
  rowKey: 'test', sku: 'FF-TEST', name: 'باقة', description: 'ورد', price: 25, stock: 20,
  category: 'flowers', status: 'active', images: [preview], imageFilenames: ['FF-TEST_01.jpeg']
}, 'test');
const errors = (d = draft, pending?: (url: string) => boolean) =>
  validateBulkProductDraft(d, 0, { requireActiveImage: true, effectiveStatus: 'active', isPendingLocalImage: pending }).filter(e => e.severity === 'error');
assert.ok(errors().some(e => e.field === 'images'), 'Server rejects all blob previews by default');
assert.equal(errors(draft, url => url === preview).length, 0, 'Registered local file passes client preflight');
assert.ok(errors(draft, () => false).some(e => e.field === 'images'), 'Unregistered previews fail');
assert.ok(errors({ ...draft, images: ['javascript:alert(1)'] }, () => true).some(e => e.field === 'images'), 'Unsafe protocol remains rejected');
assert.ok(errors({ ...draft, stock: null }, () => true).some(e => e.field === 'stock'), 'Missing stock still fails');
assert.equal(matchImagesToDrafts([draft], [
  { filename: 'FF-TEST_01.jpeg', urlOrKey: 'a' },
  { filename: 'FF-TEST_02.jpeg', urlOrKey: 'b' }
]).assignments.test.length, 2);
console.log('PASS: pending preview, strict server validation, missing stock and multi-image matching');
const importedImageUrls = ['https://www.florafaten.store/catalog/batch01/FF-003_01.jpeg', '/catalog/batch01/FF-003_02.jpeg'];
const mapped = mapRowsToBulkDrafts([{ Images: importedImageUrls.join(' | ') + ' | FF-003_extra.jpeg' }], { Images: 'images' }, { categories: [], occasions: [] }).drafts[0];
assert.deepEqual(mapped.images, importedImageUrls);
assert.deepEqual(mapped.imageFilenames, ['FF-003_extra.jpeg']);
console.log('PASS: bulk import preserves HTTPS URLs, relative paths and multiple image filenames');


const p = {
  id: 'prod_test',
  sku: 'FF-001',
  name: 'ورد & هدايا',
  description: 'وصف <جميل>',
  price: 25,
  salePrice: 20,
  discountEnabled: true,
  stock: 20,
  isActive: true,
  flowerType: 'artificial',
  category: 'bouquets',
  categoryName: 'بوكيهات ورد ساتان',
  image: 'https://www.florafaten.store/photo.jpg',
  images: [
    'https://www.florafaten.store/photo.jpg',
    'https://www.florafaten.store/photo-2.jpg',
    'data:image/jpeg;base64,/9j/'
  ],
  colors: [{ id: 'c1', name: 'وردي', hex: '#E7A0B4', isActive: true, stock: 10 }],
  sizes: []
} as Partial<Product> & { sku?: string };
const xml = makeGoogleCatalogFeed([
  p,
  { ...p, id: 'draft', isActive: false },
  { ...p, id: 'bad', image: 'javascript:bad', images: [] }
]);
assert.match(xml, /<g:title>ورد &amp; هدايا<\/g:title>/);
assert.match(xml, /<g:description>وصف &lt;جميل&gt;<\/g:description>/);
assert.match(xml, /<g:mpn>FF-001<\/g:mpn>/);
assert.match(xml, /<g:identifier_exists>no<\/g:identifier_exists>/);
assert.match(xml, /<g:google_product_category>Home &amp; Garden &gt; Decor &gt; Artificial Flora<\/g:google_product_category>/);
assert.match(xml, /<g:product_type>بوكيهات ورد ساتان<\/g:product_type>/);
assert.match(xml, /<g:color>وردي<\/g:color>/);
assert.match(xml, /<g:additional_image_link>https:\/\/www\.florafaten\.store\/photo-2\.jpg<\/g:additional_image_link>/);
assert.match(xml, /<g:additional_image_link>https:\/\/www\.florafaten\.store\/api\/catalog-image\/prod_test\?index=3<\/g:additional_image_link>/);
assert.match(xml, /<g:price>25\.00 SAR<\/g:price>/);
assert.match(xml, /<g:sale_price>20\.00 SAR<\/g:sale_price>/);
assert.match(xml, /<g:availability>in_stock<\/g:availability>/);
assert.equal((xml.match(/<item>/g) || []).length, 1);
assert.match(makeGoogleCatalogFeed([{ ...p, stock: 0 }]), /out_of_stock/);
const sizedXml = makeGoogleCatalogFeed([{ ...p, discountEnabled: false, sizes: [{id: 'std', name: 'قياسي', price: 30, priceDelta: 0}, {id: 'other', name: 'آخر', price: 20, priceDelta: 0}] }]);
assert.match(sizedXml, /30\.00 SAR/);
assert.match(sizedXml, /<g:size>قياسي<\/g:size>/);
assert.match(makeGoogleCatalogFeed([{ ...p, flowerType: 'natural' }]), /Floral Arrangements/);
assert.equal(parseInlineCatalogImage('data:image/svg+xml;base64,AAAA'), null);
assert.ok(parseInlineCatalogImage('data:image/jpeg;base64,/9j/'));
assert.match(makeGoogleCatalogFeed([{ ...p, image: 'data:image/jpeg;base64,/9j/', images: [] }]), /\/api\/catalog-image\/prod_test</);
const jsonLdNoRating = buildProductJsonLd({
  id: 'prod_test',
  sku: 'FF-001',
  name: 'ورد ساتان',
  description: 'باقة فاخرة',
  url: 'https://www.florafaten.store/product/prod_test',
  images: ['https://www.florafaten.store/photo.jpg', 'javascript:alert(1)'],
  price: 20,
  inStock: true,
  rating: 5,
  reviewsCount: 0
});
assert.equal('aggregateRating' in jsonLdNoRating, false);
assert.deepEqual(jsonLdNoRating.image, ['https://www.florafaten.store/photo.jpg']);
const jsonLdRated = buildProductJsonLd({
  id: 'prod_test',
  name: 'ورد ساتان',
  description: 'باقة فاخرة',
  url: 'https://www.florafaten.store/product/prod_test',
  images: ['https://www.florafaten.store/photo.jpg'],
  price: 20,
  inStock: false,
  rating: 4.8,
  reviewsCount: 12
});
assert.deepEqual(jsonLdRated.aggregateRating, { '@type': 'AggregateRating', ratingValue: 4.8, reviewCount: 12 });
console.log('PASS: XML escaping, published products only, Merchant Center attributes, additional images, default size, and Product JSON-LD');

const sitemap = makeCatalogSitemap([p, p, { ...p, id: 'unavailable', stock: 0 }, { ...p, id: 'draft', isActive: false }, { ...p, id: 'not-explicitly-published', isActive: undefined }, { ...p, id: '../private' }]);
assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
assert.match(sitemap, /<loc>https:\/\/www\.florafaten\.store\/product\/prod_test<\/loc>/);
assert.match(sitemap, /<loc>https:\/\/www\.florafaten\.store\/product\/unavailable<\/loc>/);
assert.equal((sitemap.match(/<loc>/g) || []).length, 2);
assert.doesNotMatch(sitemap, /draft|private|not-explicitly-published/);
assert.equal((makeCatalogSitemap([]).match(/<loc>/g) || []).length, 0);
console.log('PASS: catalog sitemap uses unique published canonical URLs, retains out-of-stock products and excludes drafts and invalid IDs');

const mk = (id: string, createdAt: string, status: Order['status'], paymentStatus: Order['paymentStatus'], total: number) =>
  ({ id, createdAt, status, paymentStatus, total, customerPhone: 'not-copied' });
const rows = summarizeDailyOrders([
  mk('1', '2026-12-22T21:01:00Z', 'completed', 'paid', 25.15),
  mk('2', '2026-12-23T03:00:00Z', 'completed', 'paid', 10.25),
  mk('2', '2026-12-23T03:00:00Z', 'completed', 'paid', 10.25),
  mk('3', '2026-12-23T04:00:00Z', 'completed', 'unpaid', 100),
  mk('4', '2026-12-23T05:00:00Z', 'cancelled', 'unpaid', 100),
  mk('5', '2026-12-23T06:00:00Z', 'refunded', 'paid', 100)
], new Date('2026-12-23T12:00:00Z'), 2);
assert.equal(rows[0].report_date, '2026-12-22');
assert.equal(rows[1].report_date, '2026-12-23');
assert.equal(rows[1].orders_created, 5);
assert.equal(rows[1].completed_paid_orders, 2);
assert.equal(rows[1].gross_paid_sar, 35.4);
assert.equal(rows[1].cancelled_orders, 1);
assert.equal(rows[1].refunded_orders, 1);
assert.ok(!JSON.stringify(rows).includes('not-copied'));
const originalFetch = globalThis.fetch;
try {
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, 'https://test.supabase.co/rest/v1/flora_daily_sales?on_conflict=report_date');
    const payload = JSON.parse(String(options?.body));
    assert.deepEqual(payload, rows);
    assert.equal(options?.method, 'POST');
    return new Response(null, { status: 201 });
  };
  await upsertDailyReport({ origin: 'https://test.supabase.co', key: 'test-only' }, rows);
  assert.equal(calls, 1);
} finally { globalThis.fetch = originalFetch; }
console.log('PASS: Riyadh daily aggregation, no duplicate or unpaid revenue and aggregate-only SQL payload');


// Verify the new secret key format and caller-authorized, projection-only Firestore read.
const projectedOrder = {
  document: {
    name: 'projects/test/databases/test/documents/orders/order-1',
    fields: {
      createdAt: { timestampValue: '2026-12-23T03:00:00Z' },
      status: { stringValue: 'completed' },
      paymentStatus: { stringValue: 'paid' },
      total: { integerValue: '23' },
      customerPhone: { stringValue: 'not-copied' }
    }
  }
};
try {
  const reportBase = 'https://firestore.googleapis.com/v1/projects/test/databases/test/documents';
  globalThis.fetch = async (url, options) => {
    assert.equal(url, reportBase + ':runQuery');
    assert.equal(options?.method, 'POST');
    assert.equal((options?.headers as Record<string, string>).Authorization, 'Bearer verified-admin-test-token');
    assert.equal(options?.redirect, 'error');
    const query = JSON.parse(String(options?.body)).structuredQuery;
    assert.deepEqual(query.from, [{ collectionId: 'orders' }]);
    assert.deepEqual(query.select.fields.map((f: { fieldPath: string }) => f.fieldPath), ['createdAt', 'status', 'paymentStatus', 'total']);
    assert.equal(query.limit, 2001);
    return Response.json([projectedOrder]);
  };
  assert.deepEqual(await fetchReportingOrders(reportBase, 'verified-admin-test-token'), [{
    id: 'order-1', createdAt: '2026-12-23T03:00:00Z', status: 'completed', paymentStatus: 'paid', total: 23
  }]);
  globalThis.fetch = async () => Response.json([{ readTime: '2026-12-23T03:00:00Z' }]);
  assert.deepEqual(await fetchReportingOrders(reportBase, 'verified-admin-test-token'), []);
  globalThis.fetch = async () => new Response(null, { status: 403 });
  await assert.rejects(fetchReportingOrders(reportBase, 'verified-admin-test-token'));
  globalThis.fetch = async () => new Response('not-json');
  await assert.rejects(fetchReportingOrders(reportBase, 'verified-admin-test-token'));
  globalThis.fetch = async () => Response.json([{ error: { status: 'UNAVAILABLE' } }]);
  await assert.rejects(fetchReportingOrders(reportBase, 'verified-admin-test-token'));
  globalThis.fetch = async () => Response.json([]);
  await assert.rejects(fetchReportingOrders(reportBase, 'verified-admin-test-token'));
  globalThis.fetch = async () => Response.json([{ document: { name: projectedOrder.document.name, fields: {} } }]);
  await assert.rejects(fetchReportingOrders(reportBase, 'verified-admin-test-token'));
  await assert.rejects(fetchReportingOrders(reportBase, ''));
  globalThis.fetch = async (_url, options) => {
    const headers = options?.headers as Record<string, string>;
    assert.equal(headers.apikey, 'sb_secret_test-only');
    assert.equal(headers.Authorization, undefined);
    assert.equal(options?.redirect, 'error');
    return new Response(null, { status: 201 });
  };
  await upsertDailyReport({ origin: 'https://test.supabase.co', key: 'sb_secret_test-only' }, rows);
  globalThis.fetch = async (_url, options) => {
    const headers = options?.headers as Record<string, string>;
    assert.equal(headers.apikey, 'legacy-test-key');
    assert.equal(headers.Authorization, 'Bearer legacy-test-key');
    return new Response(null, { status: 201 });
  };
  await upsertDailyReport({ origin: 'https://test.supabase.co', key: 'legacy-test-key' }, rows);
  globalThis.fetch = async () => new Response(null, { status: 401 });
  await assert.rejects(upsertDailyReport({ origin: 'https://test.supabase.co', key: 'sb_secret_test-only' }, rows));
} finally { globalThis.fetch = originalFetch; }
console.log('PASS: restricted Firestore read with verified admin token, fail-closed errors, new/legacy Supabase key headers');
