import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import { PNG } from 'pngjs';
import {
  buildProductIdFromSku,
  type BulkColumnMapping,
  type BulkProductDraft,
  chunkArray,
  computeDiscountPercentFromPrices,
  computeSalePriceFromDiscount,
  DEFAULT_BULK_SAVE_CHUNK_SIZE,
  detectBulkDuplicates,
  FIRESTORE_PRODUCT_ALLOWED_KEYS,
  mapRowsToBulkDrafts,
  matchCategorySlug,
  matchImagesToDrafts,
  normalizeBulkDraftForSave,
  parseCsvRows,
  resolveRowHeaderField,
  sanitizeImportedCellValue,
  sanitizeSpreadsheetCell,
  suggestColumnMapping,
  toFirestoreProductPayload,
  validateBulkProductDraft
} from '../src/lib/bulkProductUtils.js';
import {
  extractImagesFromZipBuffer,
  isUnsafeZipPath
} from '../src/lib/zipImageExtractor.js';
import {
  analyzeProductImagesWithGemini,
  buildExcelTemplateBuffer,
  executeBulkProductSaveBatch,
  inspectXlsxZipSafety,
  parseExcelOrCsvBuffer,
  sanitizeXlsxBufferForTabularImport,
  type BulkSavePersistenceAdapter
} from '../src/lib/serverBulkProducts.js';
import { findProductByIdOrSlug, getPermanentProductUrl } from '../src/lib/shareLinks.js';
import { resolveItemPriceSummary, resolveProductDiscount } from '../src/lib/discountUtils.js';
import { filterAndSortProducts } from '../src/lib/catalogFilters.js';
import { extractTranslatableFields } from '../src/lib/serverTranslation.js';
import type { Category, OccasionInfo, Product } from '../src/types/index.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`FAIL  ${name}\n  -> ${err?.message || err}`);
  }
}

const CATEGORIES: Category[] = [
  { id: 'cat-1', slug: 'bouquets', name: 'باقات ورد', nameEn: 'Bouquets', icon: 'flower', order: 1, isActive: true } as any,
  { id: 'cat-2', slug: 'vases', name: 'فازات فاخرة', nameEn: 'Luxury Vases', icon: 'flower', order: 2, isActive: true } as any
];

const OCCASIONS: OccasionInfo[] = [
  { id: 'romantic', name: 'رومانسية', nameEn: 'Romantic', emoji: '💖', description: '', badge: '', bgGradient: '' },
  { id: 'graduation', name: 'تخرج', nameEn: 'Graduation', emoji: '🎓', description: '', badge: '', bgGradient: '' }
];

function createTinyPngBuffer(width = 8, height = 8): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      png.data[idx] = 173;
      png.data[idx + 1] = 100;
      png.data[idx + 2] = 125;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function makeInMemoryAdapter(initialProducts: Product[] = [], failOnceIds = new Set<string>()) {
  const store = new Map<string, Product>();
  initialProducts.forEach((p) => store.set(p.id, p));
  const discounts: Record<string, any> = {};
  const saveCalls: string[] = [];

  const adapter: BulkSavePersistenceAdapter = {
    listExistingProducts: async () => Array.from(store.values()),
    getProductById: async (id) => store.get(id) ?? null,
    saveProduct: async (id, product) => {
      saveCalls.push(id);
      if (failOnceIds.has(id)) {
        failOnceIds.delete(id);
        throw new Error(`Simulated transient network drop for ${id}`);
      }
      store.set(id, product);
    },
    mergeProductDiscounts: async (updates) => {
      Object.assign(discounts, updates);
    }
  };
  return { store, discounts, saveCalls, adapter };
}

async function buildBatchXlsxBuffer(count: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('المنتجات');
  sheet.addRow([
    'SKU',
    'اسم المنتج بالعربية',
    'اسم المنتج بالإنجليزية',
    'الوصف بالعربية',
    'السعر الأصلي',
    'نسبة الخصم %',
    'التصنيف',
    'نوع الورد',
    'المخزون',
    'الألوان',
    'المقاسات',
    'المناسبات',
    'أسماء الصور',
    'الكلمات المفتاحية SEO',
    'الحالة'
  ]);
  for (let i = 1; i <= count; i++) {
    const sku = `FF-${String(i).padStart(3, '0')}`;
    sheet.addRow([
      sku,
      `باقة فلورا رقم ${i}`,
      `Flora Bouquet ${i}`,
      `وصف فاخر للباقة رقم ${i}`,
      i % 3 === 0 ? '٢٨٠' : 150 + i, // mixes Arabic-Indic digits!
      i % 5 === 0 ? 15 : '',
      i % 2 === 0 ? 'bouquets' : 'فازات فاخرة',
      i % 4 === 0 ? 'ستان' : 'طبيعي',
      10 + (i % 20),
      'أحمر، وردي، أبيض',
      'صغير:180 | كبير:280:320',
      'رومانسية، تخرج',
      `${sku}_1.jpg, ${sku}_2.jpg`,
      'ورد, هدايا مكة',
      i % 2 === 0 ? 'مسودة' : 'نشط'
    ]);
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

async function main() {
  console.log('=== Flora Faten Smart Bulk Products Test Suite ===\n');

  await test('Excel RTL template generates cleanly with 2 sheets and sample headers', async () => {
    const buf = await buildExcelTemplateBuffer({ categories: CATEGORIES, occasions: OCCASIONS });
    assert.ok(buf.length > 2000);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    assert.equal(wb.worksheets.length, 2);
    assert.equal(wb.worksheets[0].views[0]?.rightToLeft, true);
    assert.ok(wb.worksheets[0].rowCount >= 3);
  });

  await test('CSV parsing handles UTF-8 BOM, quoted commas, and formula-injection sanitization', () => {
    const csv = `\uFEFFSKU,اسم المنتج بالعربية,السعر,التصنيف,المخزون\nFF-CSV-1,"باقة ورد, فاخرة",220,bouquets,5`;
    const parsed = parseCsvRows(csv);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0]['اسم المنتج بالعربية'], 'باقة ورد, فاخرة');
    assert.equal(sanitizeSpreadsheetCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(sanitizeSpreadsheetCell('+123'), "'+123");
    assert.equal(sanitizeSpreadsheetCell('باقة عادية'), 'باقة عادية');
  });

  await test('60-product Excel round-trip parse & validation', async () => {
    const buf = await buildBatchXlsxBuffer(60);
    const parsed = await parseExcelOrCsvBuffer({
      buffer: buf,
      filename: 'bulk-60.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(parsed.drafts.length, 60);
    assert.equal(parsed.truncated, false);
    assert.equal(parsed.drafts[2].price, 280); // Arabic-Indic digit ٢٨٠ parsed properly
    assert.equal(parsed.drafts[4].discountPercent, 15);
    assert.equal(parsed.drafts[4].salePrice, computeSalePriceFromDiscount(parsed.drafts[4].price, 15));
    assert.equal(parsed.drafts[0].imageFilenames.length, 2);
    assert.deepEqual(parsed.drafts[0].occasions, ['romantic', 'graduation']);
  });

  await test('Multi-image SKU & filename matching avoids prefix collisions (FF-1 vs FF-10)', () => {
    const drafts: BulkProductDraft[] = [
      {
        rowKey: 'r1',
        sku: 'FF-1',
        name: 'منتج 1',
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: 100,
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 5,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [],
        imageFilenames: [],
        status: 'draft',
        allowCardMessage: true
      },
      {
        rowKey: 'r10',
        sku: 'FF-10',
        name: 'منتج 10',
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: 200,
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 5,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [],
        imageFilenames: ['custom-hero.webp'],
        status: 'draft',
        allowCardMessage: true
      }
    ];
    const { assignments, unmatched } = matchImagesToDrafts(drafts, [
      { filename: 'FF-10_1.jpg', urlOrKey: 'https://example.com/10_1.jpg' },
      { filename: 'FF-10_2.jpg', urlOrKey: 'https://example.com/10_2.jpg' },
      { filename: 'custom-hero.webp', urlOrKey: 'https://example.com/hero.webp' },
      { filename: 'FF-1.png', urlOrKey: 'https://example.com/1.png' },
      { filename: 'mystery.jpg', urlOrKey: 'https://example.com/mystery.jpg' }
    ]);
    assert.equal(assignments.r1.length, 1);
    assert.equal(assignments.r10.length, 3);
    assert.equal(unmatched.length, 1);
    assert.equal(unmatched[0].filename, 'mystery.jpg');
  });

  await test('Validation rejects missing price, salePrice >= price, unsafe image URL, and missing image on active publish', () => {
    const bad: BulkProductDraft = {
      rowKey: 'bad1',
      sku: 'FF-BAD',
      name: '',
      nameEn: '',
      description: '',
      descriptionEn: '',
      price: 100,
      discountPercent: null,
      salePrice: 120,
      category: 'nonexistent',
      flowerType: '',
      stock: -2,
      colors: [],
      sizes: [],
      occasions: [],
      seoKeywords: [],
      images: ['javascript:alert(1)'],
      imageFilenames: [],
      status: 'active',
      allowCardMessage: true
    };
    const errs = validateBulkProductDraft(bad, 0, {
      requireActiveImage: true,
      validCategorySlugs: new Set(['bouquets'])
    }).filter((e) => e.severity === 'error');
    const fields = new Set(errs.map((e) => e.field));
    assert.ok(fields.has('name'));
    assert.ok(fields.has('salePrice'));
    assert.ok(fields.has('category'));
    assert.ok(fields.has('stock'));
    assert.ok(fields.has('images'));
  });

  await test('toFirestoreProductPayload strictly emits ONLY firestore.rules isValidProduct keys (no sku/seoKeywords/undefined)', () => {
    const allowed = new Set<string>(FIRESTORE_PRODUCT_ALLOWED_KEYS);
    const draft: BulkProductDraft = {
      rowKey: 'rk_allow',
      sku: 'FF-999',
      name: 'باقة فاخرة',
      nameEn: 'Luxury Bouquet',
      description: 'وصف',
      descriptionEn: 'Desc',
      price: 200,
      discountPercent: 20,
      salePrice: 160,
      category: 'bouquets',
      flowerType: 'natural',
      stock: 12,
      colors: [{ id: 'c1', name: 'أحمر', hex: '#B91C1C', stock: 12, isActive: true }],
      sizes: [{ id: 's1', name: 'كبير', price: 250, originalPrice: 300, priceDelta: 0 }],
      occasions: ['romantic'],
      seoKeywords: ['ورد', 'مكة'],
      images: ['https://example.com/a.jpg'],
      imageFilenames: ['a.jpg'],
      status: 'active',
      allowCardMessage: true
    };
    const payload = toFirestoreProductPayload(draft, { mode: 'publish', categories: CATEGORIES }) as Record<string, any>;
    assert.equal(payload.id, buildProductIdFromSku('FF-999'));
    assert.equal('sku' in payload, false);
    assert.equal('seoKeywords' in payload, false);
    for (const [k, v] of Object.entries(payload)) {
      assert.ok(allowed.has(k), `Unexpected Firestore key: ${k}`);
      assert.notEqual(v, undefined, `Undefined value for key: ${k}`);
    }
    assert.equal(payload.salePrice, 160);
    assert.equal(payload.discountEnabled, true);
    assert.equal(computeDiscountPercentFromPrices(200, 160), 20);
  });

  await test('Duplicate detection catches intra-batch and existing store collisions', () => {
    const existing = [
      { id: buildProductIdFromSku('FF-EXIST'), name: 'باقة الجوري الحمراء', nameEn: 'Red Roses' }
    ];
    const drafts: BulkProductDraft[] = [
      {
        rowKey: 'd1',
        sku: 'FF-EXIST',
        name: 'باقة جديدة',
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: 100,
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 1,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [],
        imageFilenames: [],
        status: 'draft',
        allowCardMessage: true
      },
      {
        rowKey: 'd2',
        sku: 'FF-DUP',
        name: 'باقة مكررة',
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: 100,
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 1,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [],
        imageFilenames: [],
        status: 'draft',
        allowCardMessage: true
      },
      {
        rowKey: 'd3',
        sku: 'FF-DUP',
        name: 'باقه مكرره', // normalized Arabic match
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: 100,
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 1,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [],
        imageFilenames: [],
        status: 'draft',
        allowCardMessage: true
      }
    ];
    const dups = detectBulkDuplicates(drafts, existing);
    assert.ok(dups.some((d) => d.reason === 'sku_in_store' && d.rowKey === 'd1'));
    assert.ok(dups.some((d) => d.reason === 'sku_in_batch' && d.rowKey === 'd3'));
    assert.ok(dups.some((d) => d.reason === 'name_in_batch' && d.rowKey === 'd3'));
  });

  await test('60-product chunked bulk save is strictly idempotent and refuses silent overwrite', async () => {
    const buf = await buildBatchXlsxBuffer(60);
    const parsed = await parseExcelOrCsvBuffer({
      buffer: buf,
      filename: 'batch60.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    const draftsWithImages = parsed.drafts.map((d, i) => ({
      ...d,
      images: [`https://storage.googleapis.com/flora-test/item-${i + 1}.jpg`]
    }));

    const { store, adapter } = makeInMemoryAdapter();
    const chunks = chunkArray(draftsWithImages, DEFAULT_BULK_SAVE_CHUNK_SIZE);
    assert.equal(chunks.length, 6);

    let totalCreated = 0;
    for (const chunk of chunks) {
      const res = await executeBulkProductSaveBatch({
        rows: chunk,
        mode: 'draft',
        overwriteExisting: false,
        categories: CATEGORIES,
        adapter
      });
      totalCreated += res.summary.created;
      assert.equal(res.summary.failed, 0);
    }
    assert.equal(totalCreated, 60);
    assert.equal(store.size, 60);

    // Re-running exact same 60 with overwriteExisting=false MUST skip all 60
    let totalSkipped = 0;
    for (const chunk of chunks) {
      const res = await executeBulkProductSaveBatch({
        rows: chunk,
        mode: 'publish',
        overwriteExisting: false,
        categories: CATEGORIES,
        adapter
      });
      totalSkipped += res.summary.skippedDuplicate;
      assert.equal(res.summary.updated, 0);
      assert.equal(res.summary.created, 0);
    }
    assert.equal(totalSkipped, 60);
    assert.equal(store.size, 60);
    // Ensure original draft status was NOT overwritten
    for (const p of store.values()) {
      assert.equal(p.isActive, false);
    }
  });

  await test('100-product chunked bulk save handles partial network failures + retry-failed-only cleanly', async () => {
    const buf = await buildBatchXlsxBuffer(100);
    const parsed = await parseExcelOrCsvBuffer({
      buffer: buf,
      filename: 'batch100.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    const drafts = parsed.drafts.map((d, i) => ({
      ...d,
      images: [`https://storage.googleapis.com/flora-test/b100-${i + 1}.jpg`]
    }));

    // Simulate transient network failures on 5 items across different chunks
    const failingIds = new Set([
      buildProductIdFromSku('FF-007'),
      buildProductIdFromSku('FF-023'),
      buildProductIdFromSku('FF-051'),
      buildProductIdFromSku('FF-078'),
      buildProductIdFromSku('FF-100')
    ]);
    const { store, adapter, discounts } = makeInMemoryAdapter([], failingIds);
    const chunks = chunkArray(drafts, DEFAULT_BULK_SAVE_CHUNK_SIZE);
    assert.equal(chunks.length, 10);

    const allResults = [];
    for (const chunk of chunks) {
      const res = await executeBulkProductSaveBatch({
        rows: chunk,
        mode: 'publish',
        overwriteExisting: false,
        categories: CATEGORIES,
        adapter
      });
      allResults.push(...res.results);
    }
    const failedKeys = new Set(allResults.filter((r) => r.status === 'failed').map((r) => r.rowKey));
    assert.equal(failedKeys.size, 5);
    assert.equal(store.size, 95);

    // Retry failed items ONLY
    const retryRows = drafts.filter((d) => failedKeys.has(d.rowKey));
    const retryRes = await executeBulkProductSaveBatch({
      rows: retryRows,
      mode: 'publish',
      overwriteExisting: false,
      categories: CATEGORIES,
      adapter
    });
    assert.equal(retryRes.summary.created, 5);
    assert.equal(retryRes.summary.failed, 0);
    assert.equal(store.size, 100);
    assert.equal(Object.keys(discounts).length, 20); // every 5th product in 100 had 15% discount
  });

  await test('Authorized overwrite preserves createdAt, rating, and reviewsCount', async () => {
    const existingId = buildProductIdFromSku('FF-KEEP-1');
    const existingProd: Product = {
      id: existingId,
      name: 'باقة قديمة',
      description: 'قديم',
      price: 150,
      category: 'bouquets',
      image: 'https://example.com/old.jpg',
      images: ['https://example.com/old.jpg'],
      stock: 4,
      featured: true,
      flowerType: 'natural',
      sizes: [],
      addons: [],
      rating: 4.9,
      reviewsCount: 17,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z'
    };
    const { store, adapter } = makeInMemoryAdapter([existingProd]);
    const res = await executeBulkProductSaveBatch({
      rows: [
        {
          rowKey: 'upd1',
          sku: 'FF-KEEP-1',
          name: 'باقة محدثة',
          nameEn: 'Updated Bouquet',
          description: 'وصف محدث',
          descriptionEn: '',
          price: 210,
          discountPercent: null,
          salePrice: null,
          category: 'bouquets',
          flowerType: 'natural',
          stock: 9,
          colors: [],
          sizes: [],
          occasions: [],
          seoKeywords: [],
          images: ['https://example.com/new.jpg'],
          imageFilenames: [],
          status: 'active',
          allowCardMessage: true
        }
      ],
      mode: 'publish',
      overwriteExisting: true,
      categories: CATEGORIES,
      adapter
    });
    assert.equal(res.summary.updated, 1);
    const saved = store.get(existingId)!;
    assert.equal(saved.name, 'باقة محدثة');
    assert.equal(saved.createdAt, '2025-01-01T00:00:00.000Z');
    assert.equal(saved.rating, 4.9);
    assert.equal(saved.reviewsCount, 17);
  });

  await test('AI image analysis supports grouped PNGs, blocks SVG, strips invalid categories, never invents price/stock', async () => {
    const pngBuf = createTinyPngBuffer();
    const pngDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;

    // Reject SVG spoof
    await assert.rejects(
      () =>
        analyzeProductImagesWithGemini({
          groupId: 'g-bad',
          images: [
            {
              filename: 'evil.svg',
              dataUrlOrBase64: `data:image/svg+xml;base64,${Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64')}`
            }
          ],
          categories: CATEGORIES,
          occasions: OCCASIONS,
          aiCallFn: async () => ({ model: 'mock', parsed: {} })
        })
    );

    // Grouped multi-image analysis succeeds in ONE call
    let callCount = 0;
    const suggestion = await analyzeProductImagesWithGemini({
      groupId: 'g-ok',
      images: [
        { filename: 'angle1.png', dataUrlOrBase64: pngDataUrl },
        { filename: 'angle2.png', dataUrlOrBase64: pngDataUrl }
      ],
      categories: CATEGORIES,
      occasions: OCCASIONS,
      aiCallFn: async (params) => {
        callCount++;
        assert.equal(params.images.length, 2);
        return {
          model: 'gemini-helium',
          parsed: {
            nameAr: 'باقة وردي فاخر',
            nameEn: 'Luxury Pink Bouquet',
            descriptionAr: 'باقة منسقة بأناقة فائقة بألوان وردية هادئة.',
            descriptionEn: 'Elegantly arranged soft pink bouquet.',
            suggestedCategorySlug: 'fake-category-xyz', // should be stripped!
            flowerType: 'satin',
            flowerTypeConfidence: 'uncertain',
            suggestedColors: ['وردي', 'أبيض'],
            suggestedOccasionIds: ['romantic', 'nonexistent'],
            seoKeywords: ['باقة وردي', 'فلورا فاتن'],
            price: 999, // ignored!
            stock: 50, // ignored!
            notes: 'يتعذر الجزم بنوع القماش من الزاوية فقط'
          }
        };
      }
    });
    assert.equal(callCount, 1);
    assert.equal(suggestion.suggestedCategorySlug, ''); // unknown category stripped
    assert.deepEqual(suggestion.suggestedOccasionIds, ['romantic']); // unknown occasion stripped
    assert.equal(suggestion.flowerType, ''); // STRICT: never invents flowerType
    assert.equal(suggestion.flowerTypeConfidence, 'uncertain');
    assert.equal('price' in suggestion, false);
    assert.equal('stock' in suggestion, false);
    assert.ok(suggestion.notes.includes('نوع الورد'));
  });

  await test('Excel/CSV security rejects fake XLSX, macros (.xlsm), binary CSV, oversized formula payloads, and path traversal ZIPs', async () => {
    // Fake non-ZIP XLSX
    assert.equal(inspectXlsxZipSafety(Buffer.from('not a real zip file')).valid, false);
    // Real template passes safety scanner
    const goodTpl = await buildExcelTemplateBuffer({ categories: CATEGORIES, occasions: OCCASIONS });
    assert.equal(inspectXlsxZipSafety(goodTpl).valid, true);

    // Crafted malicious ZIP Central Directory with path traversal entry "../evil.xml"
    const entryName = Buffer.from('../evil.xml', 'utf8');
    const localHeader = Buffer.alloc(30 + entryName.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    const cd = Buffer.alloc(46 + entryName.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(entryName.length, 28);
    entryName.copy(cd, 46);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(localHeader.length, 16);
    const maliciousZip = Buffer.concat([localHeader, cd, eocd]);
    assert.equal(inspectXlsxZipSafety(maliciousZip).valid, false);

    // Crafted ZIP bomb entry (1MB compressed -> 40MB uncompressed)
    const bombName = Buffer.from('xl/worksheets/sheet1.xml', 'utf8');
    const bombLocal = Buffer.alloc(30 + bombName.length);
    bombLocal.writeUInt32LE(0x04034b50, 0);
    const bombCd = Buffer.alloc(46 + bombName.length);
    bombCd.writeUInt32LE(0x02014b50, 0);
    bombCd.writeUInt32LE(1024 * 100, 20);
    bombCd.writeUInt32LE(40 * 1024 * 1024, 24);
    bombCd.writeUInt16LE(bombName.length, 28);
    bombName.copy(bombCd, 46);
    const bombEocd = Buffer.alloc(22);
    bombEocd.writeUInt32LE(0x06054b50, 0);
    bombEocd.writeUInt16LE(1, 10);
    bombEocd.writeUInt32LE(bombCd.length, 12);
    bombEocd.writeUInt32LE(bombLocal.length, 16);
    assert.equal(inspectXlsxZipSafety(Buffer.concat([bombLocal, bombCd, bombEocd])).valid, false);

    // Macro .xlsm rejected
    await assert.rejects(() =>
      parseExcelOrCsvBuffer({ buffer: goodTpl, filename: 'attack.xlsm', categories: CATEGORIES, occasions: OCCASIONS })
    );
    // Binary null-byte CSV rejected
    await assert.rejects(() =>
      parseExcelOrCsvBuffer({ buffer: Buffer.from('SKU,Name\nA,B\0evil'), filename: 'bad.csv', categories: CATEGORIES, occasions: OCCASIONS })
    );
    // Dangerous formula neutralized
    assert.equal(sanitizeImportedCellValue("=CMD|' /C calc'!A0"), '');
    assert.equal(sanitizeImportedCellValue('=WEBSERVICE("https://evil.com")'), '');
  });

  await test('60+ images match smoothly across 30 multi-image products', async () => {
    const buf = await buildBatchXlsxBuffer(30);
    const parsed = await parseExcelOrCsvBuffer({ buffer: buf, filename: '30.xlsx', categories: CATEGORIES, occasions: OCCASIONS });
    const sixtyImages = [];
    for (let i = 1; i <= 30; i++) {
      const sku = `FF-${String(i).padStart(3, '0')}`;
      sixtyImages.push({ filename: `${sku}_1.jpg`, urlOrKey: `https://example.com/${sku}_1.jpg` });
      sixtyImages.push({ filename: `${sku}_2.jpg`, urlOrKey: `https://example.com/${sku}_2.jpg` });
    }
    assert.equal(sixtyImages.length, 60);
    const { assignments, unmatched } = matchImagesToDrafts(parsed.drafts, sixtyImages);
    assert.equal(unmatched.length, 0);
    assert.equal(Object.values(assignments).filter((arr) => arr.length === 2).length, 30);
  });

  await test('Imported bulk products integrate cleanly with product routes, share links, discounts, catalog filters, and translation extraction', () => {
    const imported = toFirestoreProductPayload(
      {
        rowKey: 'compat_1',
        sku: 'FF-COMPAT-1',
        name: 'باقة التوافق الفاخرة',
        nameEn: '',
        description: 'باقة ورد طبيعي فاخرة مع تغليف مذهل لمناسباتكم الخاصة.',
        descriptionEn: '',
        price: 200,
        discountPercent: 25,
        salePrice: 150,
        category: 'bouquets',
        flowerType: 'natural',
        stock: 8,
        colors: [{ id: 'c1', name: 'وردي', hex: '#D97B93', stock: 8, isActive: true }],
        sizes: [{ id: 's1', name: 'كبير', price: 240, originalPrice: 300, priceDelta: 0 }],
        occasions: ['romantic'],
        seoKeywords: ['ورد', 'مكة'],
        images: ['https://www.florafaten.store/sample.jpg'],
        imageFilenames: [],
        status: 'active',
        allowCardMessage: true
      },
      { mode: 'publish', categories: CATEGORIES }
    );

    // 1. Product routing & share links (AR & EN)
    const arUrl = getPermanentProductUrl(imported.id, 'https://www.florafaten.store', undefined, 'ar');
    const enUrl = getPermanentProductUrl(imported.id, 'https://www.florafaten.store', undefined, 'en');
    assert.ok(arUrl.includes(`/product/${imported.id}`));
    assert.ok(enUrl.includes(`/en/product/${imported.id}`));
    assert.equal(findProductByIdOrSlug([imported], imported.id)?.id, imported.id);

    // 2. Discounts & pricing
    const disc = resolveProductDiscount(imported);
    assert.equal(disc.hasDiscount, true);
    assert.equal(disc.currentPrice, 150);
    assert.equal(disc.discountPercent, 25);
    const summary = resolveItemPriceSummary(disc.currentPrice, disc.originalPrice, imported.sizes);
    assert.equal(summary.currentPrice > 0, true);

    // 3. Catalog filtering by category, occasion, flowerType
    const filtered = filterAndSortProducts({
      products: [imported],
      selectedCategory: 'bouquets',
      selectedOccasion: 'romantic',
      selectedFlowerType: 'natural',
      searchQuery: 'التوافق',
      sortBy: 'featured',
      orders: [],
      reviews: []
    });
    assert.equal(filtered.length, 1);

    // 4. Translation field extraction compatibility (AR -> EN auto-translate ready)
    const fields = extractTranslatableFields('product', imported as Record<string, any>);
    assert.ok(fields.some((f) => f.logicalKey === 'name' && f.arText === imported.name));
    assert.ok(fields.some((f) => f.logicalKey === 'description' && f.arText === imported.description));
  });

  // Helper: build minimal valid OOXML ZIP files for openpyxl / Excel regression testing
  function makeZip(files: Array<{ name: string; data: Buffer }>): Buffer {
    const locals: Buffer[] = [];
    const cds: Buffer[] = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, 'utf8');
      const comp = zlib.deflateRawSync(f.data);
      const crc = ((zlib as any).crc32 ? (zlib as any).crc32(f.data) : 0) >>> 0;
      const local = Buffer.alloc(30 + nameBuf.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0, 6);
      local.writeUInt16LE(8, 8);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(comp.length, 18);
      local.writeUInt32LE(f.data.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);
      const cd = Buffer.alloc(46 + nameBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(8, 10);
      cd.writeUInt32LE(crc, 16);
      cd.writeUInt32LE(comp.length, 20);
      cd.writeUInt32LE(f.data.length, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      nameBuf.copy(cd, 46);
      locals.push(local, comp);
      cds.push(cd);
      offset += local.length + comp.length;
    }
    const cdBuf = Buffer.concat(cds);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  }

  function makeMinimalProductZipParts(opts: {
    sheetExtraXml?: string;
    sheetRelsXml?: string;
    extraEntries?: Array<{ name: string; data: Buffer }>;
    contentTypesExtra?: string;
  }): Buffer {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  ${opts.contentTypesExtra || ''}
</Types>`;
    const rootRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
    const wbXml = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Products" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
    const wbRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>SKU</t></is></c>
      <c r="B1" t="inlineStr"><is><t>اسم المنتج بالعربية</t></is></c>
      <c r="C1" t="inlineStr"><is><t>السعر الأصلي</t></is></c>
      <c r="D1" t="inlineStr"><is><t>المخزون</t></is></c>
      <c r="E1" t="inlineStr"><is><t>التصنيف</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>FF-IMG-001</t></is></c>
      <c r="B2" t="inlineStr"><is><t>باقة جوري ملكية</t></is></c>
      <c r="C2"><v>240</v></c>
      <c r="D2"><v>10</v></c>
      <c r="E2" t="inlineStr"><is><t>bouquets</t></is></c>
    </row>
    <row r="3">
      <c r="A3" t="inlineStr"><is><t>FF-IMG-002</t></is></c>
      <c r="B3" t="inlineStr"><is><t>فازة أبيض ناعم</t></is></c>
      <c r="C3"><v>310</v></c>
      <c r="D3"><v>6</v></c>
      <c r="E3" t="inlineStr"><is><t>vases</t></is></c>
    </row>
  </sheetData>
  ${opts.sheetExtraXml || ''}
</worksheet>`;
    const entries: Array<{ name: string; data: Buffer }> = [
      { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
      { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
      { name: 'xl/workbook.xml', data: Buffer.from(wbXml, 'utf8') },
      { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(wbRels, 'utf8') },
      { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') }
    ];
    if (opts.sheetRelsXml) {
      entries.push({ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: Buffer.from(opts.sheetRelsXml, 'utf8') });
    }
    if (opts.extraEntries) {
      entries.push(...opts.extraEntries);
    }
    return makeZip(entries);
  }

  await test('ExcelJS openpyxl default-namespace <wsDr> crash (anchors) is reproduced & fixed cleanly', async () => {
    const png = new PNG({ width: 2, height: 2 });
    const pngBuf = PNG.sync.write(png);
    const openpyxlBuf = makeMinimalProductZipParts({
      sheetExtraXml: '<drawing r:id="rId1"/>',
      sheetRelsXml: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="/xl/drawings/drawing1.xml"/>
</Relationships>`,
      contentTypesExtra: '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>',
      extraEntries: [
        {
          name: 'xl/drawings/drawing1.xml',
          // Exact openpyxl pattern: default namespace without `xdr:` prefix causes ExcelJS model.drawings[name] === undefined
          data: Buffer.from(
            `<?xml version="1.0" encoding="UTF-8"?>
<wsDr xmlns="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <oneCellAnchor><from><col>5</col><colOff>0</colOff><row>1</row><rowOff>0</rowOff></from><ext cx="100000" cy="100000"/><pic><nvPicPr><cNvPr id="1" name="Picture 1"/><cNvPicPr/></nvPicPr><blipFill><a:blip r:embed="rId1"/></blipFill><spPr/></pic><clientData/></oneCellAnchor>
</wsDr>`,
            'utf8'
          )
        },
        {
          name: 'xl/drawings/_rels/drawing1.xml.rels',
          data: Buffer.from(
            `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="/xl/media/image1.png"/>
</Relationships>`,
            'utf8'
          )
        },
        { name: 'xl/media/image1.png', data: pngBuf }
      ]
    });

    // Confirm raw ExcelJS literally fails with "Cannot read properties of undefined (reading 'anchors')"
    let rawError = '';
    try {
      const rawWb = new ExcelJS.Workbook();
      await rawWb.xlsx.load(openpyxlBuf as any);
    } catch (e: any) {
      rawError = String(e?.message || e);
    }
    assert.ok(rawError.includes('anchors'), `Expected raw ExcelJS anchors error, got: ${rawError}`);

    // Now prove our parser handles it cleanly and detects embedded images
    const parsed = await parseExcelOrCsvBuffer({
      buffer: openpyxlBuf,
      filename: 'openpyxl-with-images.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(parsed.drafts.length, 2);
    assert.equal(parsed.drafts[0].sku, 'FF-IMG-001');
    assert.equal(parsed.drafts[0].name, 'باقة جوري ملكية');
    assert.equal(parsed.drafts[0].price, 240);
    assert.equal(parsed.drafts[1].sku, 'FF-IMG-002');
    assert.equal(parsed.embeddedImagesCount, 1);
    assert.equal(parsed.hasDrawings, true);
    assert.ok(parsed.warnings.some((w) => w.rowKey === '__file__' && w.message.includes('SKU')));

    // Verify multiple separately uploaded images link cleanly to the imported products via SKU
    const { assignments, unmatched } = matchImagesToDrafts(parsed.drafts, [
      { filename: 'FF-IMG-001_1.png', urlOrKey: 'https://example.com/1a.png' },
      { filename: 'FF-IMG-001_2.jpg', urlOrKey: 'https://example.com/1b.jpg' },
      { filename: 'FF-IMG-001-alt.webp', urlOrKey: 'https://example.com/1c.webp' },
      { filename: 'FF-IMG-002.png', urlOrKey: 'https://example.com/2a.png' }
    ]);
    assert.equal(unmatched.length, 0);
    assert.equal(assignments[parsed.drafts[0].rowKey]?.length, 3);
    assert.equal(assignments[parsed.drafts[1].rowKey]?.length, 1);
  });

  await test('Excel parser handles missing drawing XML, non-alphanumeric drawing_1.xml, dangling tablePart, and real ExcelJS embedded PNGs', async () => {
    // Case A: Missing drawing1.xml referenced by sheet1.xml
    const missingDrawingBuf = makeMinimalProductZipParts({
      sheetExtraXml: '<drawing r:id="rId1"/><legacyDrawing r:id="rId2"/><tableParts count="1"><tablePart r:id="rId9"/></tableParts>',
      sheetRelsXml: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="drawings/drawing_1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/>
  <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table99.xml"/>
</Relationships>`
    });
    const parsedA = await parseExcelOrCsvBuffer({
      buffer: missingDrawingBuf,
      filename: 'missing-drawing.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(parsedA.drafts.length, 2);
    assert.equal(parsedA.drafts[0].sku, 'FF-IMG-001');

    // Case B: Genuine ExcelJS workbook with embedded PNG images
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('المنتجات');
    sheet.addRow(['SKU', 'اسم المنتج بالعربية', 'السعر الأصلي', 'المخزون', 'التصنيف']);
    sheet.addRow(['FF-EMB-1', 'بوكيه التوليب الوردي', 195, 7, 'bouquets']);
    sheet.addRow(['FF-EMB-2', 'باقة الأوركيد', 280, 4, 'bouquets']);
    const pngBuf = PNG.sync.write(new PNG({ width: 16, height: 16 }));
    const imgId = wb.addImage({ buffer: pngBuf as any, extension: 'png' });
    sheet.addImage(imgId, 'F2:F2');
    sheet.addImage(imgId, 'F3:F3');
    const embeddedBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsedB = await parseExcelOrCsvBuffer({
      buffer: embeddedBuf,
      filename: 'excel-with-embedded-png.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(parsedB.drafts.length, 2);
    assert.equal(parsedB.embeddedImagesCount, 1);
    assert.equal(parsedB.hasDrawings, true);
    assert.equal(sanitizeXlsxBufferForTabularImport(embeddedBuf).strippedPartsCount >= 3, true);
  });

  await test('Corrupted XLSX yields clear Arabic error and never exposes raw ExcelJS anchors message', async () => {
    const brokenZip = makeZip([
      { name: '[Content_Types].xml', data: Buffer.from('<invalid-xml', 'utf8') },
      { name: 'xl/workbook.xml', data: Buffer.from('<workbook><broken', 'utf8') }
    ]);
    let message = '';
    try {
      await parseExcelOrCsvBuffer({
        buffer: brokenZip,
        filename: 'broken.xlsx',
        categories: CATEGORIES,
        occasions: OCCASIONS
      });
    } catch (e: any) {
      message = String(e?.message || e);
    }
    assert.ok(message.length > 0);
    assert.ok(!message.includes('Cannot read properties'));
    assert.ok(/[\u0600-\u06FF]/.test(message), `Expected Arabic error message, got: ${message}`);
  });

  await test('Excel template round-trip matches 100% of headers and delivers every field including uniform price without sizes', async () => {
    const tplBuf = await buildExcelTemplateBuffer({ categories: CATEGORIES, occasions: OCCASIONS });
    const parsed = await parseExcelOrCsvBuffer({
      buffer: tplBuf,
      filename: 'flora-faten-bulk-template.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });

    assert.ok(parsed.rawHeaders.length >= 16);
    assert.ok(parsed.rawRows.length >= 2);

    // Every single template header MUST resolve unambiguously to a known field
    const seenFields = new Set<string>();
    for (const h of parsed.rawHeaders) {
      const mapped = resolveRowHeaderField(h);
      assert.ok(mapped, `Template header failed to match any field: "${h}"`);
      assert.equal(seenFields.has(mapped), false, `Duplicate field mapping "${mapped}" for header "${h}"`);
      seenFields.add(mapped);
      assert.equal(parsed.suggestedMapping[h], mapped);
    }

    assert.equal(parsed.drafts.length, 2);

    // Sample Row 1 (with sizes, occasions, discount, careInstructions, slug category)
    const r1 = parsed.drafts[0];
    assert.ok(r1.sku);
    assert.ok(r1.name.length > 0);
    assert.ok(r1.nameEn.length > 0);
    assert.ok(r1.description.length > 0);
    assert.ok((r1.careInstructions || '').length > 0);
    assert.ok(r1.price !== null && r1.price > 0);
    assert.equal(r1.category, 'bouquets');
    assert.equal(r1.flowerType, 'natural');
    assert.ok(r1.stock !== null && r1.stock >= 0);
    assert.ok(r1.sizes.length >= 1);
    assert.ok(r1.images.length === 0 && r1.imageFilenames.length >= 1);
    assert.ok(r1.seoKeywords.length >= 1);

    // Sample Row 2 (Arabic category name, satin flower type, UNIFORM PRICE without sizes, empty occasions)
    const r2 = parsed.drafts[1];
    assert.equal(r2.sku, 'FF-EX-002');
    assert.ok(r2.name.length > 0);
    assert.equal(r2.category, 'bouquets');
    assert.equal(r2.flowerType, 'satin');
    assert.ok(r2.price !== null && r2.price > 0);
    assert.ok(r2.stock !== null && r2.stock >= 0);
    assert.deepEqual(r2.sizes, []);
    assert.deepEqual(r2.occasions, []);
  });

  await test('Arabic/English header variants with units, bilingual separators, and "سعر البيع" map to exact fields', () => {
    const headers = [
      'كود الصنف',
      'اسم المنتج / Product Name',
      'سعر البيع (ر.س)',
      'سعر العرض',
      'القسم (Category)',
      'الخامة',
      'المخزون (عدد)',
      'المناسبة',
      'الاسم بالإنجليزية'
    ];
    const mapping = suggestColumnMapping(headers);
    assert.equal(mapping['كود الصنف'], 'sku');
    assert.equal(mapping['اسم المنتج / Product Name'], 'name');
    assert.equal(mapping['سعر البيع (ر.س)'], 'price');
    assert.equal(mapping['سعر العرض'], 'salePrice');
    assert.equal(mapping['القسم (Category)'], 'category');
    assert.equal(mapping['الخامة'], 'flowerType');
    assert.equal(mapping['المخزون (عدد)'], 'stock');
    assert.equal(mapping['المناسبة'], 'occasions');
    assert.equal(mapping['الاسم بالإنجليزية'], 'nameEn');
  });

  await test('Manual explicitColumnMapping imports completely non-standard column headers accurately', () => {
    const rawRows = [
      {
        'عنوان_الصنف': 'فازة اللوتس الملكية',
        'ثمن_القطعة': '390',
        'نوع_القسم': 'فازة فاخرة',
        'تفاصيل_الورد': 'صناعي',
        'عدد_متاح': '7',
        'رمز_خاص': 'LOTUS-9'
      }
    ];
    const manualMapping: BulkColumnMapping = {
      'عنوان_الصنف': 'name',
      'ثمن_القطعة': 'price',
      'نوع_القسم': 'category',
      'تفاصيل_الورد': 'flowerType',
      'عدد_متاح': 'stock',
      'رمز_خاص': 'sku'
    };
    const { drafts, warnings } = mapRowsToBulkDrafts(rawRows, manualMapping, {
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(warnings.length, 0);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].sku, 'LOTUS-9');
    assert.equal(drafts[0].name, 'فازة اللوتس الملكية');
    assert.equal(drafts[0].price, 390);
    assert.equal(drafts[0].category, 'vases');
    assert.equal(drafts[0].flowerType, 'artificial');
    assert.equal(drafts[0].stock, 7);
    assert.deepEqual(drafts[0].sizes, []);
    assert.deepEqual(drafts[0].occasions, []);
  });

  await test('Category matching resolves ID, slug, AR/EN name, definite article, and Arabic singular/plural', () => {
    assert.equal(matchCategorySlug('cat-1', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('bouquets', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('باقات ورد', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('باقة ورد', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('الباقات', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('Bouquets', CATEGORIES), 'bouquets');
    assert.equal(matchCategorySlug('فازة فاخرة', CATEGORIES), 'vases');
    assert.equal(matchCategorySlug('Luxury Vases', CATEGORIES), 'vases');
    assert.equal(matchCategorySlug('قسم غير موجود إطلاقاً', CATEGORIES), '');
  });

  await test('Importer never invents default price/stock/sizes/flowerType and never auto-selects all occasions', () => {
    const rawRows = [
      {
        'SKU': 'NO-DEF-1',
        'اسم المنتج': 'باقة بدون سعر أو مخزون',
        'المناسبات': 'الكل'
      },
      {
        'SKU': 'NO-DEF-2',
        'اسم المنتج': 'باقة أخرى',
        'المناسبات': 'all'
      },
      {
        'SKU': 'NO-DEF-3',
        'اسم المنتج': 'باقة ثالثة',
        'المناسبات': 'جميع المناسبات'
      }
    ];
    const mapping = suggestColumnMapping(['SKU', 'اسم المنتج', 'المناسبات']);
    const { drafts } = mapRowsToBulkDrafts(rawRows, mapping, {
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    for (const d of drafts) {
      assert.equal(d.price, null);
      assert.equal(d.stock, null);
      assert.equal(d.category, '');
      assert.equal(d.flowerType, '');
      assert.deepEqual(d.sizes, []);
      assert.deepEqual(d.occasions, []);
      const errs = validateBulkProductDraft(d, 0, { validCategorySlugs: new Set(['bouquets', 'vases']) }).filter(
        (e) => e.severity === 'error'
      );
      const fields = new Set(errs.map((e) => e.field));
      assert.ok(fields.has('price'));
      assert.ok(fields.has('category'));
      assert.ok(fields.has('stock'));
    }
  });

  // Helper: build ZIP with optional custom flags / forged declared uncompressedSize
  function makeCustomZip(
    files: Array<{
      name: string;
      data: Buffer;
      gpFlags?: number;
      method?: 0 | 8;
      declaredUncompressedOverride?: number;
    }>
  ): Buffer {
    const locals: Buffer[] = [];
    const cds: Buffer[] = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, 'utf8');
      const method = f.method ?? 8;
      const gpFlags = f.gpFlags ?? 0;
      const comp = method === 0 ? f.data : zlib.deflateRawSync(f.data);
      const crc = ((zlib as any).crc32 ? (zlib as any).crc32(f.data) : 0) >>> 0;
      const declaredUncomp = f.declaredUncompressedOverride ?? f.data.length;

      const local = Buffer.alloc(30 + nameBuf.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(gpFlags, 6);
      local.writeUInt16LE(method, 8);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(comp.length, 18);
      local.writeUInt32LE(declaredUncomp, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);

      const cd = Buffer.alloc(46 + nameBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(gpFlags, 8);
      cd.writeUInt16LE(method, 10);
      cd.writeUInt32LE(crc, 16);
      cd.writeUInt32LE(comp.length, 20);
      cd.writeUInt32LE(declaredUncomp, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      nameBuf.copy(cd, 46);

      locals.push(local, comp);
      cds.push(cd);
      offset += local.length + comp.length;
    }
    const cdBuf = Buffer.concat(cds);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  }

  function toArrayBuffer(buf: Buffer): ArrayBuffer {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  }

  function createTinyJpegBuffer(): Buffer {
    return Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
    ]);
  }

  function createTinyWebpBuffer(): Buffer {
    const b = Buffer.alloc(24);
    b.write('RIFF', 0, 'ascii');
    b.writeUInt32LE(16, 4);
    b.write('WEBP', 8, 'ascii');
    b.write('VP8 ', 12, 'ascii');
    b.writeUInt32LE(4, 16);
    return b;
  }

  await test('ZIP archive with 150 images (PNG/JPEG/WebP, filename + folder SKU) links 100% to 60 products with zero collisions', async () => {
    const xlsxBuf = await buildBatchXlsxBuffer(60);
    const parsed = await parseExcelOrCsvBuffer({
      buffer: xlsxBuf,
      filename: 'bulk-60-for-zip.xlsx',
      categories: CATEGORIES,
      occasions: OCCASIONS
    });
    assert.equal(parsed.drafts.length, 60);

    const png = createTinyPngBuffer(10, 10);
    const jpg = createTinyJpegBuffer();
    const webp = createTinyWebpBuffer();

    // 60 products * 2 images = 120 + 30 extra images (1 for products 1..30) = 150 images total
    const zipEntries: Array<{ name: string; data: Buffer }> = [];
    for (let i = 1; i <= 60; i++) {
      const sku = `FF-${String(i).padStart(3, '0')}`;
      // First 20 products use nested SKU folders (e.g., products/FF-001/front.png)
      if (i <= 20) {
        zipEntries.push({ name: `products/${sku}/front.png`, data: png });
        zipEntries.push({ name: `products/${sku}/detail.jpg`, data: jpg });
      } else {
        zipEntries.push({ name: `${sku}_1.png`, data: png });
        zipEntries.push({ name: `${sku}_2.webp`, data: webp });
      }
      if (i <= 30) {
        zipEntries.push({ name: `${sku}-angle3.jpg`, data: jpg });
      }
    }
    assert.equal(zipEntries.length, 150);

    const zipBuf = makeCustomZip(zipEntries);
    const progressEvents: number[] = [];
    const extracted = await extractImagesFromZipBuffer(toArrayBuffer(zipBuf), {
      onProgress: (p) => progressEvents.push(p.percent)
    });

    assert.equal(extracted.images.length, 150);
    assert.equal(extracted.rejected.length, 0);
    assert.ok(progressEvents.length >= 2 && progressEvents[progressEvents.length - 1] === 100);

    const matched = matchImagesToDrafts(
      parsed.drafts,
      extracted.images.map((img, idx) => ({
        filename: img.filename,
        folderPath: img.folderPath,
        urlOrKey: `img_${idx}`
      }))
    );

    assert.equal(matched.unmatched.length, 0);
    let totalAssigned = 0;
    for (let i = 1; i <= 60; i++) {
      const d = parsed.drafts[i - 1];
      const count = matched.assignments[d.rowKey]?.length ?? 0;
      const expected = i <= 30 ? 3 : 2;
      assert.equal(count, expected, `Expected ${expected} images for ${d.sku}, got ${count}`);
      totalAssigned += count;
    }
    assert.equal(totalAssigned, 150);

    // Extra collision guard: FF-1 vs FF-10 via folder name
    const collisionDrafts = [parsed.drafts[0], parsed.drafts[9]].map((d, idx) => ({
      ...d,
      rowKey: idx === 0 ? 'rk_1' : 'rk_10',
      sku: idx === 0 ? 'FF-1' : 'FF-10',
      imageFilenames: []
    }));
    const colMatch = matchImagesToDrafts(collisionDrafts, [
      { filename: 'hero.png', folderPath: 'batch/FF-10', urlOrKey: 'u10' },
      { filename: 'hero.png', folderPath: 'batch/FF-1', urlOrKey: 'u1' }
    ]);
    assert.deepEqual(colMatch.assignments.rk_10.map((e) => e.urlOrKey), ['u10']);
    assert.deepEqual(colMatch.assignments.rk_1.map((e) => e.urlOrKey), ['u1']);
    assert.equal(colMatch.unmatched.length, 0);
  });

  await test('ZIP security blocks Path Traversal, encrypted entries, disguised SVG/PHP, .exe/.zip, and ignores OS junk', async () => {
    assert.equal(isUnsafeZipPath('../evil.png'), true);
    assert.equal(isUnsafeZipPath('/etc/passwd.jpg'), true);
    assert.equal(isUnsafeZipPath('C:\\win\\a.png'), true);
    assert.equal(isUnsafeZipPath('valid/FF-001/a.png'), false);

    const png = createTinyPngBuffer(8, 8);
    const mixedZip = makeCustomZip([
      { name: 'FF-OK_1.png', data: png },
      { name: '__MACOSX/._FF-OK_1.png', data: Buffer.from('junk') },
      { name: 'products/.DS_Store', data: Buffer.from('junk') },
      { name: '../zip-slip.png', data: png },
      { name: 'encrypted.png', data: png, gpFlags: 0x01 },
      { name: 'fake-svg.jpg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') },
      { name: 'shell.jpg', data: Buffer.from('<?php echo system($_GET["c"]); ?>') },
      { name: 'malware.exe', data: Buffer.from('MZfakeexe') },
      { name: 'nested.zip', data: makeCustomZip([{ name: 'a.png', data: png }]) }
    ]);

    const res = await extractImagesFromZipBuffer(toArrayBuffer(mixedZip));
    assert.equal(res.images.length, 1);
    assert.equal(res.images[0].filename, 'FF-OK_1.png');
    assert.equal(res.ignoredSystemCount, 2);
    assert.equal(res.rejected.length, 6);
    assert.ok(res.rejected.some((r) => r.reason.includes('Path Traversal')));
    assert.ok(res.rejected.some((r) => r.reason.includes('مشفّر')));
    assert.ok(res.rejected.some((r) => r.reason.includes('امتداد خطير')));
    assert.ok(res.rejected.some((r) => r.reason.includes('ليس صورة حقيقية')));
  });

  await test('ZIP security blocks Zip Bomb with high compression ratio AND forged declared size via streaming cap', async () => {
    // Case A: Declared high compression ratio
    const zero2Mb = Buffer.alloc(2 * 1024 * 1024, 0);
    const ratioBomb = makeCustomZip([{ name: 'bomb.png', data: zero2Mb }]);
    let errA = '';
    try {
      await extractImagesFromZipBuffer(toArrayBuffer(ratioBomb));
    } catch (e: any) {
      errA = String(e?.message || e);
    }
    assert.ok(errA.includes('Zip Bomb'), `Expected Zip Bomb rejection (ratio), got: ${errA}`);

    // Case B: Forged small declared uncompressed size (1024 bytes) hiding a 6MB zero stream
    const zero6Mb = Buffer.alloc(6 * 1024 * 1024, 0);
    const forgedBomb = makeCustomZip([
      { name: 'forged.png', data: zero6Mb, declaredUncompressedOverride: 1024 }
    ]);
    let errB = '';
    try {
      await extractImagesFromZipBuffer(toArrayBuffer(forgedBomb));
    } catch (e: any) {
      errB = String(e?.message || e);
    }
    assert.ok(errB.includes('Zip Bomb'), `Expected Zip Bomb rejection (streaming cap), got: ${errB}`);
  });

  await test('Unified validation blocks publishing draft rows missing original price or images and joins all errors', async () => {
    const { store, adapter } = makeInMemoryAdapter();
    const res = await executeBulkProductSaveBatch({
      mode: 'publish',
      overwriteExisting: true,
      categories: CATEGORIES,
      adapter,
      rows: [
        {
          rowKey: 'no_price_row',
          sku: 'FF-NOPRICE',
          name: 'باقة بدون سعر',
          nameEn: '',
          description: '',
          descriptionEn: '',
          price: null,
          discountPercent: null,
          salePrice: null,
          category: 'bouquets',
          flowerType: 'natural',
          stock: 5,
          colors: [],
          sizes: [],
          occasions: [],
          seoKeywords: [],
          images: [],
          imageFilenames: [],
          status: 'draft', // MUST still be rejected when mode === 'publish'!
          allowCardMessage: true
        },
        {
          rowKey: 'zero_price_row',
          sku: 'FF-ZERO',
          name: 'باقة سعرها صفر',
          nameEn: '',
          description: '',
          descriptionEn: '',
          price: 0,
          discountPercent: null,
          salePrice: null,
          category: '',
          flowerType: '',
          stock: null,
          colors: [],
          sizes: [],
          occasions: [],
          seoKeywords: [],
          images: [],
          imageFilenames: [],
          status: 'draft',
          allowCardMessage: true
        }
      ]
    });
    assert.equal(store.size, 0);
    assert.equal(res.summary.failed, 2);
    assert.equal(res.results[0].status, 'failed');
    assert.ok(res.results[0].error?.includes('السعر الأصلي'));
    assert.ok(res.results[0].error?.includes('صورة واحدة على الأقل'));
    assert.ok(res.results[0].error?.includes(' | '));
    assert.ok(res.results[1].error?.includes('السعر الأصلي'));
    assert.ok(res.results[1].error?.includes('تصنيف المنتج'));
    assert.ok(res.results[1].error?.includes('المخزون'));
  });

  await test('Arabic-Indic digit normalization & retry-failed-only preserves succeeded rows without duplicates', async () => {
    const normalized = normalizeBulkDraftForSave(
      {
        sku: ' ff-ar-1 ',
        name: 'باقة أرقام عربية',
        price: '٢٧٥' as any,
        discountPercent: '١٠' as any,
        stock: '١٢' as any,
        category: 'bouquets',
        images: ['https://example.com/ar.jpg'],
        status: 'draft'
      },
      'rk_ar'
    );
    assert.equal(normalized.price, 275);
    assert.equal(normalized.discountPercent, 10);
    assert.equal(normalized.salePrice, computeSalePriceFromDiscount(275, 10));
    assert.equal(normalized.stock, 12);

    const badPriceNorm = normalizeBulkDraftForSave(
      { price: 'abc' as any, stock: 'xyz' as any },
      'rk_bad'
    );
    assert.equal(badPriceNorm.price, null);
    assert.equal(badPriceNorm.stock, null);

    // 60 products with 3 transient failures -> retry failed ONLY -> zero duplicates
    const failOnceIds = new Set([
      buildProductIdFromSku('FF-R-005'),
      buildProductIdFromSku('FF-R-025'),
      buildProductIdFromSku('FF-R-055')
    ]);
    const { store, saveCalls, adapter } = makeInMemoryAdapter([], failOnceIds);
    const batch60: BulkProductDraft[] = Array.from({ length: 60 }, (_, idx) => {
      const n = idx + 1;
      return {
        rowKey: `rk_${n}`,
        sku: `FF-R-${String(n).padStart(3, '0')}`,
        name: `باقة رقم ${n}`,
        nameEn: '',
        description: '',
        descriptionEn: '',
        price: '٢٠٠' as any, // raw Arabic-Indic string sent to server
        discountPercent: null,
        salePrice: null,
        category: 'bouquets',
        flowerType: 'natural',
        stock: '٨' as any,
        colors: [],
        sizes: [],
        occasions: [],
        seoKeywords: [],
        images: [`https://example.com/${n}.jpg`],
        imageFilenames: [],
        status: 'active',
        allowCardMessage: true
      };
    });

    const chunks = chunkArray(batch60, DEFAULT_BULK_SAVE_CHUNK_SIZE);
    let firstCreated = 0;
    const failedKeys = new Set<string>();
    for (const chunk of chunks) {
      const firstPass = await executeBulkProductSaveBatch({
        mode: 'publish',
        overwriteExisting: false,
        rows: chunk,
        categories: CATEGORIES,
        adapter
      });
      firstCreated += firstPass.summary.created;
      for (const r of firstPass.results) {
        if (r.status === 'failed') failedKeys.add(r.rowKey);
      }
    }
    assert.equal(firstCreated, 57);
    assert.equal(failedKeys.size, 3);
    assert.equal(store.size, 57);

    const failedDraftsOnly = batch60.filter((d) => failedKeys.has(d.rowKey));
    assert.equal(failedDraftsOnly.length, 3);

    const retryPass = await executeBulkProductSaveBatch({
      mode: 'publish',
      overwriteExisting: false,
      rows: failedDraftsOnly,
      categories: CATEGORIES,
      adapter
    });
    assert.equal(retryPass.summary.created, 3);
    assert.equal(retryPass.summary.failed, 0);
    assert.equal(store.size, 60);
    assert.equal(saveCalls.length, 63); // 60 first pass + 3 retry ONLY (no re-saves of succeeded items)
    assert.equal(store.get(buildProductIdFromSku('FF-R-005'))?.price, 200);
    assert.equal(store.get(buildProductIdFromSku('FF-R-005'))?.stock, 8);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
