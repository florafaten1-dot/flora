import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc } from 'firebase/firestore';
import {
  buildProductIdFromSku,
  chunkArray,
  DEFAULT_BULK_SAVE_CHUNK_SIZE,
  toFirestoreProductPayload
} from '../src/lib/bulkProductUtils.js';
import {
  buildExcelTemplateBuffer,
  executeBulkProductSaveBatch,
  parseExcelOrCsvBuffer,
  type BulkSavePersistenceAdapter
} from '../src/lib/serverBulkProducts.js';
import type { Category, OccasionInfo, Product } from '../src/types/index.js';
import ExcelJS from 'exceljs';

const PROJECT_ID = 'gen-lang-client-0806768264';
const DATABASE_ID = 'ai-studio-florafaten-d54653d7-202b-4a38-81a7-c17e3e1962f6';
const SUPER_ADMIN_EMAIL = 'floraf.aten1@gmail.com';

const CATEGORIES: Category[] = [
  { id: 'cat-1', slug: 'bouquets', name: 'باقات ورد', nameEn: 'Bouquets', icon: 'flower', order: 1, isActive: true } as any,
  { id: 'cat-2', slug: 'vases', name: 'فازات فاخرة', nameEn: 'Luxury Vases', icon: 'flower', order: 2, isActive: true } as any
];

const OCCASIONS: OccasionInfo[] = [
  { id: 'romantic', name: 'رومانسية', nameEn: 'Romantic', emoji: '💖', description: '', badge: '', bgGradient: '' },
  { id: 'graduation', name: 'تخرج', nameEn: 'Graduation', emoji: '🎓', description: '', badge: '', bgGradient: '' }
];

async function generateBulkWorkbook(count: number, prefix: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('المنتجات');
  sheet.addRow([
    'SKU', 'اسم المنتج بالعربية', 'اسم المنتج بالإنجليزية', 'الوصف بالعربية',
    'السعر الأصلي', 'نسبة الخصم %', 'التصنيف', 'نوع الورد', 'المخزون',
    'الألوان', 'المقاسات', 'المناسبات', 'أسماء الصور', 'الحالة'
  ]);
  for (let i = 1; i <= count; i++) {
    const sku = `${prefix}-${String(i).padStart(3, '0')}`;
    sheet.addRow([
      sku,
      `منتج فلورا ${prefix} رقم ${i}`,
      `Flora ${prefix} Item ${i}`,
      `وصف فاخر للمنتج رقم ${i}`,
      180 + i,
      i % 4 === 0 ? 15 : '',
      i % 2 === 0 ? 'bouquets' : 'vases',
      i % 3 === 0 ? 'ستان' : 'طبيعي',
      12,
      'وردي، أبيض',
      'صغير:180 | كبير:280',
      'romantic, graduation',
      `${sku}_1.jpg, ${sku}_2.jpg`,
      i % 2 === 0 ? 'مسودة' : 'نشط'
    ]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function main() {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080
    }
  });

  let passed = 0;
  let failed = 0;

  async function run(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`PASS  ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`FAIL  ${name}\n  -> ${err?.message || err}`);
    }
  }

  try {
    // Seed 1 existing production-like product (must NEVER be deleted or overwritten)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'products', 'existing_prod_001'), {
        id: 'existing_prod_001',
        name: 'منتج حالي محمي',
        description: 'يجب عدم حذفه أو استبداله',
        price: 250,
        category: 'bouquets',
        image: 'https://example.com/existing.jpg',
        images: ['https://example.com/existing.jpg'],
        stock: 5,
        isActive: true,
        featured: true,
        flowerType: 'natural',
        sizes: [],
        addons: [],
        rating: 4.8,
        reviewsCount: 9,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z'
      });
    });

    const ownerCtx = testEnv.authenticatedContext('owner_uid', {
      email: SUPER_ADMIN_EMAIL,
      email_verified: true
    });
    const ownerDb = ownerCtx.firestore();
    const customerDb = testEnv.authenticatedContext('cust_uid', {
      email: 'customer@example.com',
      email_verified: true
    }).firestore();
    const guestDb = testEnv.unauthenticatedContext().firestore();

    await run('Template Excel buffer generates and parses cleanly with unzipper@0.12.5', async () => {
      const tpl = await buildExcelTemplateBuffer({ categories: CATEGORIES, occasions: OCCASIONS });
      const parsed = await parseExcelOrCsvBuffer({
        buffer: tpl,
        filename: 'template.xlsx',
        categories: CATEGORIES,
        occasions: OCCASIONS
      });
      assert.equal(parsed.drafts.length, 2);
    });

    await run('Guest and Customer are DENIED bulk product writes in real Firestore Rules', async () => {
      const sample = toFirestoreProductPayload(
        {
          rowKey: 'atk',
          sku: 'ATK-1',
          name: 'منتج مهاجم',
          nameEn: '',
          description: '',
          descriptionEn: '',
          price: 100,
          discountPercent: null,
          salePrice: null,
          category: 'bouquets',
          flowerType: 'natural',
          stock: 10,
          colors: [],
          sizes: [],
          occasions: [],
          seoKeywords: [],
          images: ['https://example.com/a.jpg'],
          imageFilenames: [],
          status: 'active',
          allowCardMessage: true
        },
        { mode: 'publish', categories: CATEGORIES }
      );
      await assertFails(setDoc(doc(guestDb, 'products', sample.id), sample));
      await assertFails(setDoc(doc(customerDb, 'products', sample.id), sample));
    });

    const adapterForOwner: BulkSavePersistenceAdapter = {
      listExistingProducts: async () => {
        const snap = await getDocs(collection(ownerDb, 'products'));
        return snap.docs.map((d) => d.data() as Product);
      },
      getProductById: async (id) => {
        const snap = await getDoc(doc(ownerDb, 'products', id));
        return snap.exists() ? (snap.data() as Product) : null;
      },
      saveProduct: async (id, product) => {
        await assertSucceeds(setDoc(doc(ownerDb, 'products', id), product));
      }
    };

    await run('60-product Excel import saves to REAL Firestore Emulator under isValidProduct rules & preserves existing doc', async () => {
      const buf = await generateBulkWorkbook(60, 'E60');
      const parsed = await parseExcelOrCsvBuffer({
        buffer: buf,
        filename: 'emu-60.xlsx',
        categories: CATEGORIES,
        occasions: OCCASIONS
      });
      const rows = parsed.drafts.map((d, idx) => ({
        ...d,
        images: [`https://example.com/e60-${idx + 1}.jpg`]
      }));
      const chunks = chunkArray(rows, DEFAULT_BULK_SAVE_CHUNK_SIZE);
      let created = 0;
      for (const chunk of chunks) {
        const res = await executeBulkProductSaveBatch({
          rows: chunk,
          mode: 'keep_row_status',
          overwriteExisting: false,
          categories: CATEGORIES,
          adapter: adapterForOwner
        });
        assert.equal(res.summary.failed, 0, JSON.stringify(res.results.filter((r) => r.status === 'failed').slice(0, 2)));
        created += res.summary.created;
      }
      assert.equal(created, 60);

      // Re-run exact same 60 with overwriteExisting=false -> 60 skipped
      let skipped = 0;
      for (const chunk of chunks) {
        const res = await executeBulkProductSaveBatch({
          rows: chunk,
          mode: 'publish',
          overwriteExisting: false,
          categories: CATEGORIES,
          adapter: adapterForOwner
        });
        skipped += res.summary.skippedDuplicate;
        assert.equal(res.summary.updated, 0);
      }
      assert.equal(skipped, 60);

      // Existing doc untouched
      const existingSnap = await getDoc(doc(ownerDb, 'products', 'existing_prod_001'));
      assert.equal(existingSnap.exists(), true);
      assert.equal(existingSnap.data()?.name, 'منتج حالي محمي');
    });

    await run('100-product Excel import saves to REAL Firestore Emulator with zero rule denials', async () => {
      const buf = await generateBulkWorkbook(100, 'E100');
      const parsed = await parseExcelOrCsvBuffer({
        buffer: buf,
        filename: 'emu-100.xlsx',
        categories: CATEGORIES,
        occasions: OCCASIONS
      });
      const rows = parsed.drafts.map((d, idx) => ({
        ...d,
        images: [`https://example.com/e100-${idx + 1}.jpg`]
      }));
      const chunks = chunkArray(rows, DEFAULT_BULK_SAVE_CHUNK_SIZE);
      let created = 0;
      for (const chunk of chunks) {
        const res = await executeBulkProductSaveBatch({
          rows: chunk,
          mode: 'draft',
          overwriteExisting: false,
          categories: CATEGORIES,
          adapter: adapterForOwner
        });
        assert.equal(res.summary.failed, 0);
        created += res.summary.created;
      }
      assert.equal(created, 100);

      const allSnap = await getDocs(collection(ownerDb, 'products'));
      // 1 existing + 60 + 100 = 161
      assert.equal(allSnap.size, 161);

      // Verify unknown field rejected by REAL firestore.rules
      await assertFails(
        setDoc(doc(ownerDb, 'products', buildProductIdFromSku('BAD-FIELD')), {
          id: buildProductIdFromSku('BAD-FIELD'),
          name: 'ممنوع',
          price: 100,
          category: 'bouquets',
          sku: 'SHOULD-BE-REJECTED'
        })
      );
    });
  } finally {
    await testEnv.cleanup();
  }

  console.log(`\nEmulator Bulk Products Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
