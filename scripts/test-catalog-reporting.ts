import assert from 'node:assert/strict';
import { normalizeBulkDraftForSave, validateBulkProductDraft, matchImagesToDrafts, mapRowsToBulkDrafts } from '../src/lib/bulkProductUtils.js';
import { makeCatalogSitemap, makeGoogleCatalogFeed, parseInlineCatalogImage } from '../src/lib/googleCatalogFeed.js';
import { summarizeDailyOrders, upsertDailyReport } from '../src/lib/serverReporting.js';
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


const p = { id: 'prod_test', name: 'ورد & هدايا', description: 'وصف <جميل>', price: 25, stock: 20, isActive: true, image: 'https://www.florafaten.store/photo.jpg', sizes: [] } as Partial<Product>;
const xml = makeGoogleCatalogFeed([p, { ...p, id: 'draft', isActive: false }, { ...p, id: 'bad', image: 'javascript:bad' }]);
assert.match(xml, /<g:title>ورد &amp; هدايا<\/g:title>/);
assert.match(xml, /<g:description>وصف &lt;جميل&gt;<\/g:description>/);
assert.match(xml, /<g:price>25\.00 SAR<\/g:price>/);
assert.match(xml, /<g:availability>in_stock<\/g:availability>/);
assert.equal((xml.match(/<item>/g) || []).length, 1);
assert.match(makeGoogleCatalogFeed([{ ...p, stock: 0 }]), /out_of_stock/);
assert.match(makeGoogleCatalogFeed([{ ...p, sizes: [{id: 'std', name: 'قياسي', price: 30, priceDelta: 0}, {id: 'other', name: 'آخر', price: 20, priceDelta: 0}] }]), /30\.00 SAR/);
assert.equal(parseInlineCatalogImage('data:image/svg+xml;base64,AAAA'), null);
assert.ok(parseInlineCatalogImage('data:image/jpeg;base64,/9j/'));
assert.match(makeGoogleCatalogFeed([{ ...p, image: 'data:image/jpeg;base64,/9j/' }]), /\/api\/catalog-image\/prod_test/);
console.log('PASS: XML escaping, published products only, price, stock, default size and image URL');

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
