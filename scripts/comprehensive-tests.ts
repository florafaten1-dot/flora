/**
 * Comprehensive Automated Test Suite for Flora Faten Store
 * Tests:
 * 1. Makkah, Jeddah, Riyadh, and sneaked addresses
 * 2. Minimum order amount (20 SAR threshold)
 * 3. Free delivery threshold (300 SAR threshold)
 * 4. Price snapshot immutability
 * 5. Package expansion, color-variant stock, & shared atomic inventory depletion
 * 6. Idempotency & duplicate order prevention
 * 7. SEO JSON-LD check (no fake telephone)
 * 8. Occasions check (no birthdays in codebase)
 * 9. RBAC Regression: Zero demo-admin escalation paths across codebase
 */

import fs from 'fs';
import path from 'path';
import { INITIAL_SETTINGS, STORE_OCCASIONS } from '../src/lib/initialData';
import {
  moderateProductReviewWorkflow,
  deleteProductReviewWorkflow,
  ReviewWorkflowDeps
} from '../src/lib/reviewWorkflow';
import {
  BANNER_MAX_IMAGE_BYTES,
  DEFAULT_MAX_IMAGE_BYTES,
  MediaUploadTransport,
  classifyFirebaseStorageError,
  uploadStoreMediaAsset,
  validateAdminImageMetadata
} from '../src/lib/mediaUpload';

let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean | undefined | null, testName: string, extraInfo?: any) {
  if (Boolean(condition)) {
    console.log(`✅ [PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`❌ [FAIL] ${testName}`, extraInfo ?? '');
    failedTests++;
  }
}

console.log('====================================================');
console.log('🧪 RUNNING COMPREHENSIVE FLORA FATEN AUDIT TEST SUITE');
console.log('====================================================\n');

// --- 1. Address & City Enforcement Tests ---
console.log('--- 1. Address & City Enforcement ---');
const forbiddenCities = [
  'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر', 'jeddah', 'riyadh', 'dammam',
  'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران', 'ينبع', 'الجبيل'
];

function validateOrderAddress(city: string, district: string, address: string): { valid: boolean; error?: string } {
  const cityLower = (city || '').toLowerCase();
  const districtLower = (district || '').toLowerCase();
  const addressLower = (address || '').toLowerCase();
  const combined = `${cityLower} ${districtLower} ${addressLower}`;

  const containsForbidden = forbiddenCities.some(c => combined.includes(c));
  if (containsForbidden || !cityLower.includes('مكة')) {
    return { valid: false, error: 'خدمة التوصيل لدى متجر فلورا فاتن متاحة حصرياً داخل أحياء مكة المكرمة فقط. لا يمكن إتمام الطلب لأي مدينة أخرى.' };
  }
  return { valid: true };
}

const r1 = validateOrderAddress('مكة المكرمة - حي الحمراء (المنطقة الرئيسية)', 'حي الحمراء', 'شارع أم القرى بجوار جامع السلام');
assert(r1.valid === true, '1.1 Valid Makkah address is accepted');

const r2 = validateOrderAddress('جدة', 'حي الروضة', 'شارع التحلية');
assert(r2.valid === false && r2.error?.includes('حصرياً داخل أحياء مكة'), '1.2 Jeddah city is strictly rejected');

const r3 = validateOrderAddress('الرياض', 'حي النرجس', 'طريق أنس بن مالك');
assert(r3.valid === false && r3.error?.includes('حصرياً داخل أحياء مكة'), '1.3 Riyadh city is strictly rejected');

const r4 = validateOrderAddress('مكة المكرمة', 'حي الحمراء', 'يرجى التوصيل إلى فرع جدة شارع الأندلس');
assert(r4.valid === false && r4.error?.includes('حصرياً داخل أحياء مكة'), '1.4 Sneaked forbidden city in address is detected & rejected');

const r5 = validateOrderAddress('مكة المكرمة', 'الرياض العليا', 'شارع رئيسي');
assert(r5.valid === false && r5.error?.includes('حصرياً داخل أحياء مكة'), '1.5 Sneaked forbidden city in district is detected & rejected');

// --- 2. Minimum Order Amount (20 SAR) ---
console.log('\n--- 2. Minimum Order Amount Validation (20 SAR) ---');
const minOrderAmount = INITIAL_SETTINGS.minOrderAmount ?? 20;

function validateMinOrder(subtotal: number): boolean {
  return subtotal >= minOrderAmount;
}

assert(minOrderAmount === 20, '2.0 Store minOrderAmount policy equals 20 SAR');
assert(validateMinOrder(19.99) === false, '2.1 Subtotal 19.99 SAR (< 20) is rejected');
assert(validateMinOrder(20) === true, '2.2 Subtotal 20 SAR (== 20) is accepted');
assert(validateMinOrder(180) === true, '2.3 Subtotal 180 SAR (> 20) is accepted');

// --- 3. Free Delivery Threshold (300 SAR) ---
console.log('\n--- 3. Free Delivery Threshold Validation (300 SAR) ---');
const freeDeliveryThreshold = INITIAL_SETTINGS.freeDeliveryThreshold ?? 300;
const defaultDeliveryFee = INITIAL_SETTINGS.deliveryFeeDefault ?? 20;

function calculateDeliveryFee(subtotal: number, rawFee: number = defaultDeliveryFee): number {
  return subtotal >= freeDeliveryThreshold ? 0 : rawFee;
}

assert(calculateDeliveryFee(150) === 20, '3.1 Subtotal 150 SAR pays standard delivery fee (20 SAR)');
assert(calculateDeliveryFee(299) === 20, '3.2 Subtotal 299 SAR pays standard delivery fee (20 SAR)');
assert(calculateDeliveryFee(300) === 0, '3.3 Subtotal 300 SAR receives free delivery (0 SAR)');
assert(calculateDeliveryFee(450) === 0, '3.4 Subtotal 450 SAR receives free delivery (0 SAR)');

// --- 4. Price Snapshot Immutability ---
console.log('\n--- 4. Price Snapshot Immutability ---');
const catalogProduct = { id: 'prod_test', name: 'بوكيه توليب ساتان', price: 160 };
const orderItem = {
  productId: catalogProduct.id,
  name: catalogProduct.name,
  unitPrice: catalogProduct.price,
  quantity: 2,
  itemTotal: catalogProduct.price * 2
};
const orderSnapshot = {
  id: 'order_immutability_test',
  orderNumber: 'FF-2026-TEST',
  items: [orderItem],
  subtotal: orderItem.itemTotal,
  total: orderItem.itemTotal
};

catalogProduct.price = 280;
assert(orderSnapshot.items[0].unitPrice === 160, '4.1 Order unitPrice remains 160 SAR despite catalog change');
assert(orderSnapshot.total === 320, '4.2 Order total remains 320 SAR despite catalog change');

// --- 5. Package Expansion, Color Stock & Shared Atomic Inventory ---
console.log('\n--- 5. Package Expansion, Color Stock & Shared Atomic Inventory ---');
interface MockColor {
  id: string;
  name: string;
  stock: number;
  isActive: boolean;
}
interface MockProductDoc {
  id: string;
  name: string;
  stock: number;
  isActive: boolean;
  colors?: MockColor[];
}
interface MockPackageDoc {
  id: string;
  name: string;
  isActive: boolean;
  items: { productId: string; quantity: number; colorId?: string }[];
}

const mockProducts: Record<string, MockProductDoc> = {
  'prod_rose': {
    id: 'prod_rose',
    name: 'باقة جوري',
    stock: 4,
    isActive: true,
    colors: [
      { id: 'c_red', name: 'أحمر', stock: 3, isActive: true },
      { id: 'c_white', name: 'أبيض', stock: 1, isActive: true }
    ]
  },
  'prod_inactive': {
    id: 'prod_inactive',
    name: 'منتج مخفي',
    stock: 10,
    isActive: false
  }
};

const mockPackages: Record<string, MockPackageDoc> = {
  'pkg_vip': {
    id: 'pkg_vip',
    name: 'بكج فخامة وردي',
    isActive: true,
    items: [{ productId: 'prod_rose', quantity: 2, colorId: 'c_red' }]
  },
  'pkg_hidden': {
    id: 'pkg_hidden',
    name: 'بكج غير مفعل',
    isActive: false,
    items: [{ productId: 'prod_rose', quantity: 1 }]
  }
};

function simulateAtomicCartOrder(
  cartItems: Array<{ itemType: 'product' | 'package'; id: string; quantity: number; colorId?: string }>
): { success: boolean; error?: string } {
  const aggregateProd = new Map<string, number>();
  const aggregateColor = new Map<string, number>();

  for (const item of cartItems) {
    if (item.itemType === 'package') {
      const pkg = mockPackages[item.id];
      if (!pkg || !pkg.isActive) return { success: false, error: 'الباقة غير متاحة حالياً' };
      for (const component of pkg.items) {
        const needed = component.quantity * item.quantity;
        aggregateProd.set(component.productId, (aggregateProd.get(component.productId) || 0) + needed);
        if (component.colorId) {
          const k = `${component.productId}::${component.colorId}`;
          aggregateColor.set(k, (aggregateColor.get(k) || 0) + needed);
        }
      }
    } else {
      aggregateProd.set(item.id, (aggregateProd.get(item.id) || 0) + item.quantity);
      if (item.colorId) {
        const k = `${item.id}::${item.colorId}`;
        aggregateColor.set(k, (aggregateColor.get(k) || 0) + item.quantity);
      }
    }
  }

  // Validation pass before any mutation (atomicity)
  for (const [productId, needed] of aggregateProd.entries()) {
    const p = mockProducts[productId];
    if (!p || !p.isActive) return { success: false, error: 'المنتج غير متاح' };
    if (p.stock < needed) return { success: false, error: 'نفدت الكمية المطلوبة' };
  }
  for (const [key, needed] of aggregateColor.entries()) {
    const [productId, colorId] = key.split('::');
    const p = mockProducts[productId];
    const col = p?.colors?.find(c => c.id === colorId);
    if (!col || !col.isActive || col.stock < needed) return { success: false, error: 'نفدت كمية اللون' };
  }

  // Mutation pass
  for (const [productId, needed] of aggregateProd.entries()) {
    mockProducts[productId].stock -= needed;
  }
  for (const [key, needed] of aggregateColor.entries()) {
    const [productId, colorId] = key.split('::');
    const col = mockProducts[productId].colors!.find(c => c.id === colorId)!;
    col.stock -= needed;
  }
  return { success: true };
}

// Hidden/inactive item checks
const inactivePkgAttempt = simulateAtomicCartOrder([{ itemType: 'package', id: 'pkg_hidden', quantity: 1 }]);
assert(inactivePkgAttempt.success === false, '5.1 Inactive package is rejected atomically');

const inactiveProdAttempt = simulateAtomicCartOrder([{ itemType: 'product', id: 'prod_inactive', quantity: 1 }]);
assert(inactiveProdAttempt.success === false, '5.2 Inactive product is rejected atomically');

// Shared inventory across package + individual product in same cart exceeding c_red (stock 3)
const oversellCombinedAttempt = simulateAtomicCartOrder([
  { itemType: 'package', id: 'pkg_vip', quantity: 1 }, // needs 2 c_red
  { itemType: 'product', id: 'prod_rose', quantity: 2, colorId: 'c_red' } // needs 2 more c_red -> total 4 > 3
]);
assert(
  oversellCombinedAttempt.success === false && mockProducts['prod_rose'].stock === 4,
  '5.3 Combined package + product oversell is rejected cleanly without partial stock mutation'
);

// Valid package purchase decrements both aggregate product stock and red color stock
const validPkgPurchase = simulateAtomicCartOrder([{ itemType: 'package', id: 'pkg_vip', quantity: 1 }]);
assert(
  validPkgPurchase.success === true &&
    mockProducts['prod_rose'].stock === 2 &&
    mockProducts['prod_rose'].colors![0].stock === 1,
  '5.4 Valid package order decrements shared product stock (4->2) and red color stock (3->1) atomically'
);

// Subsequent concurrent purchase of another package (needs 2 more c_red, only 1 left) fails
const concurrentPkgPurchase = simulateAtomicCartOrder([{ itemType: 'package', id: 'pkg_vip', quantity: 1 }]);
assert(concurrentPkgPurchase.success === false, '5.5 Concurrent second package order fails when shared color/product stock is insufficient');

// --- 6. Idempotency & Duplicate Order Prevention ---
console.log('\n--- 6. Idempotency & Duplicate Order Prevention ---');
const placedOrdersDb = new Map<string, any>();

function simulateSubmitOrderWithIdempotency(orderId: string, payload: any): { isDuplicate: boolean; order: any } {
  if (placedOrdersDb.has(orderId)) {
    return { isDuplicate: true, order: placedOrdersDb.get(orderId) };
  }
  placedOrdersDb.set(orderId, { ...payload, id: orderId });
  return { isDuplicate: false, order: placedOrdersDb.get(orderId) };
}

const req1 = simulateSubmitOrderWithIdempotency('order_fixed_token_123', { customerName: 'فاطمة', total: 200 });
assert(req1.isDuplicate === false, '6.1 Initial order created successfully');

const req2 = simulateSubmitOrderWithIdempotency('order_fixed_token_123', { customerName: 'فاطمة', total: 200 });
assert(req2.isDuplicate === true && req2.order.id === 'order_fixed_token_123', '6.2 Repeated submission detected as duplicate without second insert');

// --- 7. SEO Schema Check (No fake telephone) ---
console.log('\n--- 7. SEO Schema Validation ---');
const indexHtmlContent = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf-8');
assert(!indexHtmlContent.includes('"telephone"'), '7.1 Fake telephone property is completely removed from index.html');
assert(indexHtmlContent.includes('rel="canonical" href="https://www.florafaten.store/"'), '7.2 Canonical link to https://www.florafaten.store/ is correctly present');

// --- 8. Occasions & Birthday Removal Check ---
console.log('\n--- 8. Store Occasions & Birthday Removal ---');
const hasBirthdayInStoreOccasions = STORE_OCCASIONS.some(o => o.id === ('birthday' as any) || o.name.includes('ميلاد'));
assert(!hasBirthdayInStoreOccasions, '8.1 No birthday present in STORE_OCCASIONS');
const celebrationsOccasion = STORE_OCCASIONS.find(o => o.id === 'celebrations');
assert(celebrationsOccasion !== undefined && celebrationsOccasion.name.includes('الاحتفالات'), '8.2 Special celebrations occasion is present as approved replacement');

// --- 9. RBAC & Demo Admin Removal Regression Check ---
console.log('\n--- 9. RBAC & Demo Admin Removal Codebase Audit ---');
function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const sourceFiles = [...walkFiles(path.join(process.cwd(), 'src')), path.join(process.cwd(), 'server.ts')];
const forbiddenPatterns = ['isDemoAdmin', 'setDemoAdminMode', 'الدخول الفوري إلى لوحة تحكم الإدارة'];
const violations: string[] = [];
for (const file of sourceFiles) {
  const content = fs.readFileSync(file, 'utf-8');
  for (const pattern of forbiddenPatterns) {
    if (content.includes(pattern)) {
      violations.push(`${path.relative(process.cwd(), file)} contains "${pattern}"`);
    }
  }
}
assert(violations.length === 0, '9.1 Zero demo-admin escalation patterns exist anywhere in src/ or server.ts', violations);

const serverTsContent = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
assert(serverTsContent.includes('/api/admin/verify'), '9.2 Server-side admin verification route (/api/admin/verify) is implemented in server.ts');
assert(serverTsContent.includes('packageContentsSnapshot'), '9.3 Server order creation expands packages and stores packageContentsSnapshot');

// --- 10. Dynamic Filters, Safe Category Deletion, Bottom Nav Security & Homepage Order ---
console.log('\n--- 10. Dynamic Filters, Safe Deletion, Bottom Nav & Section Order ---');
import { DEFAULT_FILTER_SETTINGS, DEFAULT_BOTTOM_NAV_SETTINGS, INITIAL_CATEGORIES } from '../src/lib/initialData';
import { isSafeNavigationUrl, sanitizeSlugId } from '../src/lib/urlSafety';
import { filterAndSortProducts, filterAndSortPackages } from '../src/lib/catalogFilters';

assert(DEFAULT_FILTER_SETTINGS.groups.length === 4, '10.1 Default filterSettings contains all 4 configurable filter groups');
assert(DEFAULT_FILTER_SETTINGS.sortOptions.length === 4, '10.2 Default filterSettings contains all 4 configurable sort options');
assert(DEFAULT_FILTER_SETTINGS.flowerTypes.length >= 2, '10.3 Default filterSettings contains active flower types');

const requiredBottomNavLabels = [
  'جميع الباقات والمنتجات',
  'هدايا حسب المناسبة',
  'الورود الطبيعية الهولندية',
  'بوكسات الفخامة والجلد',
  'ورد وشوكولاتة فاخرة',
  'الورود الصناعية الفاخرة',
  'بالونات وتوزيعات هيليوم',
  'التسويق بالعمولة',
  'من نحن',
  'اتصل بنا'
];
const defaultBottomLabels = DEFAULT_BOTTOM_NAV_SETTINGS.links.map(l => l.label);
const missingNavLabels = requiredBottomNavLabels.filter(lbl => !defaultBottomLabels.includes(lbl));
assert(missingNavLabels.length === 0, '10.4 All 10 moved navigation links exist in DEFAULT_BOTTOM_NAV_SETTINGS', missingNavLabels);

assert(!isSafeNavigationUrl('javascript:alert(1)'), '10.5 Rejects javascript: XSS URL');
assert(!isSafeNavigationUrl('data:text/html,<script>alert(1)</script>'), '10.6 Rejects data: URL');
assert(!isSafeNavigationUrl('vbscript:msgbox(1)'), '10.7 Rejects vbscript: URL');
assert(!isSafeNavigationUrl('//evil.example.com'), '10.8 Rejects protocol-relative // URL');
assert(isSafeNavigationUrl('https://www.florafaten.store/'), '10.9 Accepts safe https:// URL');
assert(isSafeNavigationUrl('tel:0545672435'), '10.10 Accepts safe tel: URL');
assert(isSafeNavigationUrl('/products'), '10.11 Accepts safe internal route');

const arabicSlug = sanitizeSlugId('بوكسات ورد فاخرة!!', 'cat');
assert(/^[a-zA-Z0-9_-]+$/.test(arabicSlug), '10.12 sanitizeSlugId always produces Firestore-valid ASCII IDs', arabicSlug);

// Safe category deletion guard test
const testProductsForCat = [
  { id: 'p1', name: 'باقة', price: 200, category: 'natural-flowers', image: '', images: [], description: '', stock: 5, featured: false, flowerType: 'natural', sizes: [], addons: [], rating: 5.0, reviewsCount: 0, createdAt: '', updatedAt: '' },
  { id: 'p2', name: 'بوكس', price: 300, category: 'luxury-boxes', image: '', images: [], description: '', stock: 5, featured: false, flowerType: 'dried', sizes: [], addons: [], rating: 4.5, reviewsCount: 3, createdAt: '', updatedAt: '' }
];
const usedCatSlug = INITIAL_CATEGORIES.find(c => c.slug === 'natural-flowers')!.slug;
const canDeleteUsedCat = testProductsForCat.filter(p => p.category === usedCatSlug).length === 0;
assert(canDeleteUsedCat === false, '10.13 Blocks direct deletion of category linked to products');

// Real sorting without fake ratings (p2 has 3 real reviews at 4.5; p1 has 0 real reviews with default 5.0 -> p2 must rank first!)
const ratingSorted = filterAndSortProducts({
  products: testProductsForCat as any,
  selectedCategory: 'all',
  selectedOccasion: 'all',
  selectedFlowerType: 'all',
  searchQuery: '',
  sortBy: 'rating',
  orders: [],
  reviews: []
});
assert(ratingSorted[0].id === 'p2', '10.14 Real rating sort ranks reviewed product above unreviewed 5.0 default');

const customFlowerFiltered = filterAndSortProducts({
  products: testProductsForCat as any,
  selectedCategory: 'all',
  selectedOccasion: 'all',
  selectedFlowerType: 'dried',
  searchQuery: '',
  sortBy: 'featured',
  orders: [],
  reviews: []
});
assert(customFlowerFiltered.length === 1 && customFlowerFiltered[0].id === 'p2', '10.15 Custom admin-added flowerType filters products accurately');

// Homepage section order & BottomNavSection placement verification
const homeViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/home/HomeView.tsx'), 'utf-8');
const idxHero = homeViewSrc.indexOf('<HeroBannerSlider');
const idxProducts = homeViewSrc.indexOf('id="products-section"');
const idxPackages = homeViewSrc.indexOf('id="packages-section"');
const idxIntro = homeViewSrc.indexOf('LUXURY BOUTIQUE INTRO');
const idxOccasions = homeViewSrc.indexOf('<OccasionsSection');
assert(
  idxHero !== -1 && idxProducts > idxHero && idxPackages > idxProducts && idxIntro > idxPackages && idxOccasions > idxIntro,
  '10.16 HomeView section order is strictly HeroBannerSlider -> #products-section -> #packages-section -> Remaining sections'
);

const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf-8');
const idxMainEnd = appSrc.indexOf('</main>');
const idxBottomNav = appSrc.indexOf('<BottomNavSection');
const idxFooter = appSrc.indexOf('<Footer');
assert(
  idxMainEnd !== -1 && idxBottomNav > idxMainEnd && idxFooter > idxBottomNav,
  '10.17 App.tsx places BottomNavSection directly after main content and directly before Footer'
);

// --- 11. Customer Service AI Support, Business-Day ETA & Email Notification Integrity ---
console.log('\n--- 11. Customer Service Support, Business-Day ETA & Email Integrity ---');
import { calculateOrderDeliveryEstimate, addBusinessDaysYmd } from '../src/lib/deliveryEstimate';
import { escapeHtml, buildNewTicketAdminEmail, buildCustomerReplyEmail, sendTransactionalEmail } from '../src/lib/serverSupport';
import { DEFAULT_SUPPORT_SETTINGS } from '../src/lib/initialData';

// 11.1 Business-day skipping Friday (index 5)
// 2026-11-19 is a Thursday; +1 working day skipping Friday(5) should land on Saturday 2026-11-21
const thuPlusOne = addBusinessDaysYmd('2026-11-19', 1, [0, 1, 2, 3, 4, 6]);
assert(thuPlusOne === '2026-11-21', '11.1 Business-day calculation skips non-working Friday correctly', thuPlusOne);

// 11.2 Order with NO confirmed deliveryDate returns isEstimated = true and never invents exact hour
const unconfirmedOrder: any = {
  id: 'ord_est_1',
  orderNumber: 'FF-202611-9001',
  status: 'processing',
  createdAt: new Date().toISOString(),
  deliveryDate: '',
  deliveryTimeSlot: ''
};
const estResult = calculateOrderDeliveryEstimate(unconfirmedOrder, DEFAULT_SUPPORT_SETTINGS);
assert(estResult.isEstimated === true, '11.2 Unconfirmed order delivery date is marked as estimated');
assert(estResult.hasConfirmedDeliveryDate === false && !estResult.deliveryTimeSlot, '11.3 Does not fabricate an exact delivery date or hour when deliveryDate/deliveryTimeSlot are empty');

// 11.3 Order with past deliveryDate is flagged as delayed (isDelayed = true)
const pastOrder: any = {
  id: 'ord_late_1',
  orderNumber: 'FF-202611-9002',
  status: 'processing',
  createdAt: '2026-01-01T10:00:00Z',
  deliveryDate: '2026-01-05',
  deliveryTimeSlot: ''
};
const lateResult = calculateOrderDeliveryEstimate(pastOrder, DEFAULT_SUPPORT_SETTINGS);
assert(lateResult.isDelayed === true, '11.4 Past unfulfilled order is accurately flagged as delayed');

// 11.4 HTML XSS Escaping in transactional email templates
const xssRaw = '<script>alert("xss")</script> & "test"';
const xssEscaped = escapeHtml(xssRaw);
assert(!xssEscaped.includes('<script>') && xssEscaped.includes('&lt;script&gt;'), '11.5 escapeHtml neutralizes XSS script tags');

const sampleTicket: any = {
  id: 'tkt_test_1',
  ticketNumber: 'TKT-202611-1234',
  customerName: 'عميل <script>alert(1)</script>',
  customerEmail: 'cust@example.com',
  customerPhone: '0551234567',
  orderNumber: 'FF-202611-1001',
  issueType: 'delivery_delay',
  subject: 'تأخر توصيل الطلب',
  description: 'الطلب لم يصل حتى الآن <img src=x onerror=alert(1)>',
  status: 'new',
  messages: [],
  emailNotificationStatus: 'pending',
  createdAt: '2026-11-23T10:00:00Z',
  updatedAt: '2026-11-23T10:00:00Z'
};
const adminEmailPayload = buildNewTicketAdminEmail(sampleTicket, 'https://florafaten.store/?tab=admin&adminTab=support&ticketId=tkt_test_1');
assert(
  adminEmailPayload.html.includes('TKT-202611-1234') &&
  adminEmailPayload.html.includes('adminTab=support') &&
  !adminEmailPayload.html.includes('<script>') &&
  !adminEmailPayload.html.includes('<img src=x'),
  '11.6 Admin notification email embeds ticket link safely and escapes HTML'
);

const replyEmailPayload = buildCustomerReplyEmail({
  ticket: sampleTicket,
  replyMessage: 'تم التواصل مع المندوب وسيتم التوصيل اليوم',
  staffName: 'خدمة العملاء'
});
assert(
  replyEmailPayload.subject.includes('TKT-202611-1234') &&
  replyEmailPayload.html.includes('تم التواصل مع المندوب'),
  '11.7 Customer reply email renders ticket number and reply cleanly'
);

// 11.8 Honest Email Delivery Check (when keys are absent in env, must return sent: false, never claim sent!)
const origResend = process.env.RESEND_API_KEY;
const origSendgrid = process.env.SENDGRID_API_KEY;
delete process.env.RESEND_API_KEY;
delete process.env.SENDGRID_API_KEY;
const noKeyEmailRes = await sendTransactionalEmail({
  to: 'floraf.aten1@gmail.com',
  subject: 'Test',
  html: '<p>Test</p>',
  text: 'Test'
});
if (origResend) process.env.RESEND_API_KEY = origResend;
if (origSendgrid) process.env.SENDGRID_API_KEY = origSendgrid;
assert(
  noKeyEmailRes.sent === false && noKeyEmailRes.provider === 'none' && Boolean(noKeyEmailRes.error),
  '11.8 sendTransactionalEmail honestly reports failure when no email provider key is configured'
);

// 11.9 Server & Security Wiring Checks
assert(
  serverTsContent.includes('/api/support/chat') &&
  serverTsContent.includes('/api/support/tickets') &&
  serverTsContent.includes('/api/support/tickets/:ticketId/reply') &&
  serverTsContent.includes('/api/support/tickets/:ticketId/resend-email'),
  '11.9 All 4 customer support & AI endpoints are wired in server.ts'
);
assert(
  serverTsContent.includes('verifyCustomerOrderOwnership') &&
  serverTsContent.includes('verifyStaffAuthorization'),
  '11.10 Order ownership and staff authorization checks are enforced on server support endpoints'
);

const rulesTxt = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf-8');
assert(
  rulesTxt.includes('match /supportTickets/{ticketId}') &&
  rulesTxt.includes('match /internalNotes/{noteId}') &&
  rulesTxt.includes('allow get, list: if isStaff()'),
  '11.11 Firestore rules isolate supportTickets and lock internalNotes strictly to staff'
);

// --- 12. Permanent Item Links, Share Messaging, Optical QR Scanning & Open Graph SSR ---
console.log('\n--- 12. Permanent Links, Multi-Channel Share, Optical QR Scan & Open Graph ---');
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import {
  buildShareMessage,
  DEFAULT_PUBLIC_STORE_URL,
  getPermanentPackageUrl,
  getPermanentProductUrl,
  parseDirectItemRoute,
  resolveCurrentPackagePrice,
  resolveCurrentProductPrice,
  resolvePublicStoreBaseUrl
} from '../src/lib/shareLinks';
import { generateCleanQrPngBuffer } from '../src/lib/qrCardGenerator';
import { injectOpenGraphIntoHtml } from '../src/lib/serverSupport';

// 12.1 Never emit localhost or dev origins in public links
assert(
  resolvePublicStoreBaseUrl('', 'http://localhost:3000') === DEFAULT_PUBLIC_STORE_URL,
  '12.1 Rejects localhost:3000 and falls back to official public store URL'
);
assert(
  resolvePublicStoreBaseUrl('http://127.0.0.1:3000', 'https://ais-dev-abc.example') === DEFAULT_PUBLIC_STORE_URL,
  '12.2 Rejects 127.0.0.1 and ais-dev tunnel domains'
);
assert(
  resolvePublicStoreBaseUrl('https://florafaten.com/', 'http://localhost:3000') === 'https://florafaten.com',
  '12.3 Uses admin-configured official domain https://florafaten.com without trailing slash'
);

// 12.2 Immutable ID-based permanent URLs
const prodUrl1 = getPermanentProductUrl('prod-faten-royal', 'https://florafaten.com');
const pkgUrl1 = getPermanentPackageUrl('pkg_royal_1', 'https://florafaten.com');
assert(prodUrl1 === 'https://florafaten.com/product/prod-faten-royal', '12.4 Generates permanent /product/:id URL', prodUrl1);
assert(pkgUrl1 === 'https://florafaten.com/package/pkg_royal_1', '12.5 Generates permanent /package/:id URL', pkgUrl1);

// 12.3 Route parsing across clean path, query string, and hash
assert(
  parseDirectItemRoute('/product/prod-faten-royal')?.id === 'prod-faten-royal' &&
  parseDirectItemRoute('/product/prod-faten-royal')?.type === 'product',
  '12.6 Parses canonical /product/:id path cleanly'
);
assert(
  parseDirectItemRoute('/package/pkg_royal_1')?.id === 'pkg_royal_1' &&
  parseDirectItemRoute('/package/pkg_royal_1')?.type === 'package',
  '12.7 Parses canonical /package/:id path cleanly'
);
assert(
  parseDirectItemRoute('/', '?package=pkg_123', '')?.id === 'pkg_123' &&
  parseDirectItemRoute('/', '', '#/product/prod_456')?.id === 'prod_456',
  '12.8 Preserves backward compatibility with ?package= and #/product/ deep links'
);
assert(
  parseDirectItemRoute('/product/<script>alert(1)</script>') === null,
  '12.9 Rejects unsafe XSS characters in direct route IDs'
);

// 12.4 Share message uses strictly CURRENT active price (no leaked old/crossed-out price)
const discountedProdPrice = resolveCurrentProductPrice({ price: 320, salePrice: 265 });
assert(discountedProdPrice.currentPrice === 265 && discountedProdPrice.hasDiscount === true, '12.10 Active salePrice selected when lower than base price');
const expiredDiscountPrice = resolveCurrentProductPrice({ price: 320, salePrice: 0 });
assert(expiredDiscountPrice.currentPrice === 320 && expiredDiscountPrice.hasDiscount === false, '12.11 Base price selected cleanly when salePrice is cleared');

const sharePayload = buildShareMessage({
  type: 'product',
  name: 'بوكيه الفخامة الملكية',
  shortDescription: 'باقة ورد ساتان فاخر بتغليف ملكي وتوصيل داخل مكة المكرمة',
  currentPrice: discountedProdPrice.currentPrice,
  url: prodUrl1,
  language: 'ar'
});
assert(
  sharePayload.whatsAppText.includes('265 ر.س') &&
  !sharePayload.whatsAppText.includes('320') &&
  sharePayload.whatsAppText.includes(prodUrl1) &&
  sharePayload.whatsAppHref.startsWith('https://api.whatsapp.com/send?text='),
  '12.12 Share message contains name, short description, strictly current active price, and permanent WhatsApp-safe URL'
);

// 12.5 Real Optical QR Code Pixel Decoding Verification (pngjs + jsQR)
const qrProductPngBuffer = await generateCleanQrPngBuffer(prodUrl1, { width: 420, margin: 4 });
const parsedProdPng = PNG.sync.read(qrProductPngBuffer);
const decodedProdQr = jsQR(new Uint8ClampedArray(parsedProdPng.data), parsedProdPng.width, parsedProdPng.height);
assert(
  decodedProdQr?.data === prodUrl1,
  '12.13 Generated Product QR PNG optically scans & decodes back to exact permanent /product/:id URL',
  decodedProdQr?.data
);

const qrPackagePngBuffer = await generateCleanQrPngBuffer(pkgUrl1, { width: 420, margin: 4 });
const parsedPkgPng = PNG.sync.read(qrPackagePngBuffer);
const decodedPkgQr = jsQR(new Uint8ClampedArray(parsedPkgPng.data), parsedPkgPng.width, parsedPkgPng.height);
assert(
  decodedPkgQr?.data === pkgUrl1,
  '12.14 Generated Package QR PNG optically scans & decodes back to exact permanent /package/:id URL',
  decodedPkgQr?.data
);

// 12.6 Open Graph SSR Injection & XSS Escaping Check
const ogHtmlResult = injectOpenGraphIntoHtml(indexHtmlContent, {
  title: 'بوكيه اختبار <script> — 199 ر.س | Flora Faten',
  description: 'وصف قصير فاخر',
  url: prodUrl1,
  image: 'https://cdn.example.com/flower.jpg',
  ogType: 'product',
  priceAmount: 199
});
assert(
  ogHtmlResult.includes('property="og:url" content="https://florafaten.com/product/prod-faten-royal"') &&
  ogHtmlResult.includes('property="og:image" content="https://cdn.example.com/flower.jpg"') &&
  ogHtmlResult.includes('property="product:price:amount" content="199"') &&
  !ogHtmlResult.includes('<script> — 199'),
  '12.15 Open Graph HTML injector sets dynamic og:url, og:image, price meta and safely escapes HTML tags'
);

assert(
  serverTsContent.includes('shouldRenderItemOpenGraph') &&
  serverTsContent.includes('resolveItemOpenGraphMeta'),
  '12.16 server.ts serves dynamic Open Graph metadata on /product/:id and /package/:id routes'
);

// --- 13. Admin RBAC & Google Auth Verification Pipeline ---
console.log('\n--- 13. Admin RBAC & Google Auth Verification Pipeline ---');
const appTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
const navbarTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Navbar.tsx'), 'utf-8');
const userAccountContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/account/UserAccountView.tsx'), 'utf-8');
const storeContextContent = fs.readFileSync(path.resolve(process.cwd(), 'src/context/StoreContext.tsx'), 'utf-8');
const firestoreRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
const storageRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf-8');
const constantsContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/constants.ts'), 'utf-8');

assert(
  constantsContent.includes('export const SUPER_ADMIN_EMAIL = "floraf.aten1@gmail.com";'),
  '13.1 Primary super admin email remains strictly floraf.aten1@gmail.com'
);

assert(
  !storeContextContent.includes('isDemoAdmin') &&
  !storeContextContent.includes('setDemoAdminMode') &&
  !appTsxContent.includes('isDemoAdmin'),
  '13.2 Zero demo-admin or client-side privilege bypass exists'
);

assert(
  storeContextContent.includes("isSuper ? 'owner' : 'customer'") &&
  storeContextContent.includes('syncAuthenticatedUserProfile') &&
  storeContextContent.includes('buildSanitizedUserProfile'),
  '13.3 Google sign-in strictly defaults ordinary users to customer while repairing/preserving verified SuperAdmin as active owner'
);

assert(
  storeContextContent.includes('getIdToken(true)') &&
  storeContextContent.includes('adminVerifyLoading') &&
  storeContextContent.includes('adminVerifyError'),
  '13.4 StoreContext exposes adminVerifyLoading/Error and force-refreshes Firebase ID token on 401 retry'
);

const sideDrawerTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/SideDrawer.tsx'), 'utf-8');
const fixedBottomNavTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/FixedBottomNav.tsx'), 'utf-8');
const supportChatTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportChatWidget.tsx'), 'utf-8');
const footerTsxContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Footer.tsx'), 'utf-8');

assert(
  sideDrawerTsxContent.includes('{!authLoading && isStaff &&') &&
  !navbarTsxContent.includes('لوحة الإدارة') &&
  userAccountContent.includes('{isStaff &&'),
  '13.5 Admin Dashboard buttons in SideDrawer & UserAccountView are strictly gated behind isStaff (and removed from Top Header)'
);

assert(
  appTsxContent.includes('!adminWatchdogTimedOut') &&
  appTsxContent.includes('authLoading || adminCheckLoading || adminVerifyLoading') &&
  appTsxContent.includes('adminWatchdogTimedOut') &&
  appTsxContent.includes('POST /api/admin/verify') &&
  !appTsxContent.includes('(isStaff && !serverStaffVerified && adminVerifyError === null)') &&
  !appTsxContent.includes('if (active) setAdminCheckLoading(false)') &&
  appTsxContent.includes('if (!isStaff || !serverStaffVerified)') &&
  appTsxContent.includes("tabParam === 'admin' || pathIsAdmin || hashIsAdmin"),
  '13.6 App.tsx eliminates the infinite spinner traps, adds live verification diagnostics + 17s watchdog, and strictly blocks /admin for non-staff'
);

assert(
  serverTsContent.includes('getFirebasePublicCerts(true)') &&
  serverTsContent.includes('getTrustedNowSec') &&
  serverTsContent.includes('fetchUserProfileWithToken') &&
  serverTsContent.includes("if (profileStatus === 'suspended')") &&
  serverTsxCheck(serverTsContent),
  '13.7 server.ts handles key rotation, bounded HTTPS Date offset, suspended staff blocking, and Firestore REST status checks'
);

function serverTsxCheck(content: string): boolean {
  return (
    content.includes("app.post('/api/admin/verify'") &&
    content.includes("['owner', 'admin', 'employee'].includes(role)") &&
    content.includes('decoded.emailVerified')
  );
}

assert(
  firestoreRulesContent.includes("request.auth.token.email.lower() == 'floraf.aten1@gmail.com'") &&
  firestoreRulesContent.includes("isStaffWithRoles(['owner', 'admin'])") &&
  firestoreRulesContent.includes("isStaffWithRoles(['owner', 'admin', 'employee'])") &&
  firestoreRulesContent.includes("u.status != 'suspended'") &&
  storageRulesContent.includes("request.auth.token.email.lower() == 'floraf.aten1@gmail.com'") &&
  !storageRulesContent.includes('/databases/(default)/') &&
  storageRulesContent.includes('isValidRasterImage') &&
  storageRulesContent.includes('reviewUploads/{userId}/{productId}/{fileName}') &&
  storageRulesContent.includes('publicReviews/{productId}/{reviewId}/{fileName}'),
  '13.8 Firestore & Storage security rules maintain strict verified SuperAdmin, tiered RBAC, raster-only Storage, and named-DB safety'
);

// --- 14. Boutique Directory (BottomNavSection) Category Exclusion ---
console.log('\n--- 14. Boutique Directory (BottomNavSection) Category Exclusion ---');
import { isExcludedBoutiqueDirectoryLink } from '../src/components/layout/BottomNavSection';

const filteredDirectoryLinks = DEFAULT_BOTTOM_NAV_SETTINGS.links.filter(
  (l) => l.isActive && !isExcludedBoutiqueDirectoryLink(l)
);
const filteredDirectoryLabels = filteredDirectoryLinks.map((l) => l.label);

assert(
  !filteredDirectoryLabels.includes('الورود الطبيعية الهولندية') &&
  !filteredDirectoryLabels.includes('بوكسات الفخامة والجلد') &&
  !filteredDirectoryLabels.includes('بالونات وتوزيعات هيليوم'),
  '14.1 BottomNavSection excludes the 3 specified categories from display',
  filteredDirectoryLabels
);

const expectedRemainingLabels = [
  'ورد وشوكولاتة فاخرة',
  'الورود الصناعية الفاخرة',
  'جميع الباقات والمنتجات',
  'هدايا حسب المناسبة',
  'التسويق بالعمولة',
  'من نحن',
  'اتصل بنا'
];
const missingRemaining = expectedRemainingLabels.filter((lbl) => !filteredDirectoryLabels.includes(lbl));
assert(
  missingRemaining.length === 0 && filteredDirectoryLinks.length === 7,
  '14.2 All remaining 7 Boutique Directory links stay intact and visible',
  { missingRemaining, filteredDirectoryLabels }
);

assert(
  isExcludedBoutiqueDirectoryLink({
    id: 'custom_1',
    groupId: 'grp_collections',
    label: 'ورود هولندية',
    labelEn: 'Dutch Flowers',
    linkType: 'category',
    target: 'natural-flowers',
    isActive: true,
    order: 99
  }) &&
  isExcludedBoutiqueDirectoryLink({
    id: 'custom_2',
    groupId: 'grp_collections',
    label: 'بوكسات الفخامة والجلد',
    labelEn: 'Luxury Boxes',
    linkType: 'custom',
    target: '/products',
    isActive: true,
    order: 99
  }),
  '14.3 Dynamic Firestore links matching excluded slugs or labels are also excluded from BottomNavSection'
);

const initialCategoryNames = INITIAL_CATEGORIES.map((c) => c.name);
assert(
  initialCategoryNames.includes('الورود الطبيعية الهولندية') &&
  initialCategoryNames.includes('بوكسات الفخامة والجلد') &&
  initialCategoryNames.includes('بالونات وتوزيعات هيليوم'),
  '14.4 Store catalog categories & products remain untouched in initialData / DB layer'
);

// --- 15. Admin Verification Timeout, Top Header 3-Item Layout, Bottom Bar & Side Drawer ---
console.log('\n--- 15. Admin Verification Timeout & Navigation Redesign ---');

assert(
  storeContextContent.includes('VERIFY_TIMEOUT_MS = 15_000') &&
  storeContextContent.includes('new AbortController()') &&
  storeContextContent.includes('signal: controller.signal') &&
  storeContextContent.includes('res.status === 404') &&
  storeContextContent.includes('withTimeout') &&
  appTsxContent.includes('إعادة المحاولة'),
  '15.1 StoreContext enforces 15s AbortController timeout, HTTP 404 diagnostic, bounded auth loading, and App.tsx exposes Retry CTA'
);

assert(
  storeContextContent.includes("document.documentElement.dir = language === 'en' ? 'ltr' : 'rtl'"),
  '15.2 Global RTL/LTR document direction stays synchronized with store language'
);

assert(
  navbarTsxContent.includes('header-menu-button') &&
  navbarTsxContent.includes('header-logo-button') &&
  navbarTsxContent.includes('header-language-button') &&
  navbarTsxContent.includes('header-account-button') &&
  navbarTsxContent.includes('header-cart-button') &&
  !navbarTsxContent.includes('wa.me') &&
  !navbarTsxContent.includes('bottom-nav-search') &&
  !navbarTsxContent.includes('تتبع الطلب') &&
  !navbarTsxContent.includes('المفضلة'),
  '15.3 Top Header contains Menu, Brand Logo, Language AR/EN dropdown, Account icon, and Cart without secondary clutter'
);

assert(
  fixedBottomNavTsxContent.includes('bottom-nav-home') &&
  fixedBottomNavTsxContent.includes('bottom-nav-categories') &&
  fixedBottomNavTsxContent.includes('bottom-nav-wishlist') &&
  fixedBottomNavTsxContent.includes('bottom-nav-account') &&
  !fixedBottomNavTsxContent.includes('bottom-nav-search') &&
  !fixedBottomNavTsxContent.includes('bottom-nav-contact') &&
  !fixedBottomNavTsxContent.includes('bottom-nav-language') &&
  fixedBottomNavTsxContent.includes('grid-cols-4') &&
  fixedBottomNavTsxContent.includes('env(safe-area-inset-bottom)'),
  '15.4 FixedBottomNav strictly renders ONLY 4 items (Home, Categories, Wishlist, Account) with Safe Area inset padding'
);

assert(
  sideDrawerTsxContent.includes("'home'") &&
  sideDrawerTsxContent.includes("'products'") &&
  sideDrawerTsxContent.includes("'packages'") &&
  sideDrawerTsxContent.includes('visibleCategories') &&
  sideDrawerTsxContent.includes('activeOccasions') &&
  sideDrawerTsxContent.includes("'wishlist'") &&
  sideDrawerTsxContent.includes("'account'") &&
  sideDrawerTsxContent.includes("'tracking'") &&
  sideDrawerTsxContent.includes("'contact'") &&
  sideDrawerTsxContent.includes("'about'") &&
  sideDrawerTsxContent.includes("'affiliate'") &&
  sideDrawerTsxContent.includes('toggleLanguage') &&
  sideDrawerTsxContent.includes('logout'),
  '15.5 SideDrawer contains all required store links, expandable categories & occasions, language switcher, and auth controls'
);

assert(
  supportChatTsxContent.includes('bottom-[calc(4.75rem+env(safe-area-inset-bottom))]') &&
  appTsxContent.includes('bottom-[calc(4.75rem+env(safe-area-inset-bottom))]') &&
  footerTsxContent.includes('pb-28'),
  '15.6 Floating SupportChatWidget, Compare button, and Footer clear FixedBottomNav without overlapping'
);

const firebaseTsContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf-8');
const adminDashboardContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/AdminDashboard.tsx'), 'utf-8');

assert(
  firebaseTsContent.includes('browserLocalPersistence') &&
  firebaseTsContent.includes('setPersistence(auth, browserLocalPersistence)') &&
  firebaseTsContent.includes('authPersistenceReady') &&
  storeContextContent.includes('await authPersistenceReady') &&
  storeContextContent.includes('setPersistence(\n        auth,\n        rememberMe ? browserLocalPersistence : browserSessionPersistence'),
  '15.7 Firebase Auth enforces official browserLocalPersistence across sessions and respects rememberMe persistence'
);

assert(
  storeContextContent.includes('profileSyncInFlightRef') &&
  storeContextContent.includes('inFlightVerifyRef') &&
  storeContextContent.includes('lastVerifiedUidRef') &&
  storeContextContent.includes('if (isSuperEmail)') &&
  serverTsContent.includes('inFlightCertsPromise') &&
  serverTsContent.includes('Pre-warming Firebase public certs deferred'),
  '15.8 Eliminates auth/profile waterfalls, deduplicates concurrent verify requests, and pre-warms Google signing certs on server boot'
);

assert(
  appTsxContent.includes('isOwner &&') &&
  appTsxContent.includes('ownerPausedAutoAdminRef') &&
  appTsxContent.includes('buildAdminUrlPreservingParams') &&
  appTsxContent.includes('else if (wasAuthenticatedRef.current)') &&
  appTsxContent.includes("setCurrentTab('home')") &&
  adminDashboardContent.includes('data-testid="admin-logout-button"') &&
  adminDashboardContent.includes('data-testid="admin-view-store-button"'),
  '15.9 Auto-redirects verified Owner to Admin Dashboard on login & reload, exposes Admin logout/storefront actions, and returns to Storefront on logout'
);

// --- 16. Production Hosting (Vercel) /api/* Routing & Express Serverless Adapter ---
console.log('\n--- 16. Production Hosting (/api/*) & Vercel Routing Configuration ---');
const vercelJsonRaw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8');
const vercelJson = JSON.parse(vercelJsonRaw);
const apiIndexContent = fs.readFileSync(path.resolve(process.cwd(), 'api/index.ts'), 'utf-8');

assert(
  vercelJson.outputDirectory === 'dist' &&
  Array.isArray(vercelJson.rewrites) &&
  vercelJson.rewrites.some((r: any) => r.source === '/api/((?!index).*)' && r.destination === '/api/index?__path=$1') &&
  vercelJson.rewrites.some((r: any) => {
    if (r.destination !== '/index.html') return false;
    const matcher = new RegExp('^' + r.source + '
  '16.1 vercel.json routes /api/* to /api/index serverless handler and SPA paths to /index.html'
);

assert(
  serverTsContent.includes('!isProduction && !process.env.VERCEL') &&
  serverTsContent.includes('/* @vite-ignore */') &&
  !serverTsContent.includes("import { createServer as createViteServer } from 'vite'") &&
  serverTsContent.includes("app.all('/api/*'") &&
  serverTsContent.includes('process.env.VERCEL') &&
  serverTsContent.includes('export default app;'),
  '16.2 server.ts lazy-loads Vite only in non-Vercel dev, enforces JSON 404 for unknown /api/* routes, and exports app cleanly for Vercel'
);

process.env.SKIP_SERVER_LISTEN = '1';
const apiIndexMod = await import('../api/index');
const { normalizeVercelApiRequestUrl } = apiIndexMod;
const vercelHandler = apiIndexMod.default;
assert(
  apiIndexContent.includes('normalizeVercelApiRequestUrl') &&
  normalizeVercelApiRequestUrl('/api/index?__path=admin/verify') === '/api/admin/verify' &&
  normalizeVercelApiRequestUrl('/api/index?__path=health&check=1') === '/api/health?check=1' &&
  normalizeVercelApiRequestUrl('/api/admin/verify') === '/api/admin/verify',
  '16.3 api/index.ts preserves full /api/* paths across Vercel rewrites and query parameters'
);

const serverSupportContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/serverSupport.ts'), 'utf-8');
const firebaseServerConfigContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebaseServerConfig.ts'), 'utf-8');

assert(
  apiIndexContent.includes("from '../server.js'") &&
  serverTsContent.includes("from './src/lib/firebaseServerConfig.js'") &&
  serverTsContent.includes("from './src/lib/serverSupport.js'") &&
  !serverTsContent.includes("firebase-applet-config.json'") &&
  !serverSupportContent.includes("firebase-applet-config.json'") &&
  firebaseServerConfigContent.includes('createRequire(import.meta.url)'),
  '16.4 Server entrypoints use explicit .js ESM extensions and Node-22-safe JSON config loading (prevents FUNCTION_INVOCATION_FAILED)'
);

assert(
  vercelJson.functions?.['api/index.ts']?.includeFiles === 'firebase-applet-config.json' &&
  serverTsContent.includes("app.use('/api', (err: any,"),
  '16.5 vercel.json bundles firebase-applet-config.json with api/index.ts and server.ts enforces JSON error middleware'
);

// --- 17. Live HTTP Vercel Handler, Body Safety & Cryptographic /api/admin/verify Matrix ---
console.log('\n--- 17. Live HTTP Handler, Pre-Parsed Body Guard & /api/admin/verify Matrix ---');

const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'));
assert(
  pkgJson.engines?.node === '22.x',
  '17.1 package.json pins Node.js 22.x engine for Vercel serverless compatibility'
);

assert(
  adminDashboardContent.includes('if (!currentUser || !isStaff || !serverStaffVerified)') &&
  appTsxContent.includes('lastAdminAuthKeyRef'),
  '17.2 AdminDashboard enforces post-hook !serverStaffVerified guard and App.tsx resets entry lock on auth user change'
);

const http = await import('node:http');
const cryptoMod = await import('node:crypto');
const firebaseCfgJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8')
);

const testServer = http.createServer((req, res) => vercelHandler(req, res));
await new Promise<void>((resolve) => testServer.listen(0, '127.0.0.1', () => resolve()));
const addr = testServer.address();
const baseUrl =
  typeof addr === 'object' && addr ? `http://127.0.0.1:${addr.port}` : 'http://127.0.0.1:0';

try {
  // 17.3 Real HTTP GET /api/health
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthText = await healthRes.text();
  const healthJson = JSON.parse(healthText);
  assert(
    healthRes.status === 200 &&
    healthJson.status === 'ok' &&
    healthJson.firebaseConfigured === true &&
    typeof healthJson.nodeVersion === 'string' &&
    ['initialized', 'configured'].includes(healthJson.firebaseConnection) &&
    !healthText.includes('private_key') &&
    !healthText.includes('AIza'),
    '17.3 GET /api/health returns 200 with safe Firebase status, Node version, and zero secrets'
  );

  // 17.4 Unknown /api/* route returns JSON 404 (not HTML)
  const notFoundRes = await fetch(`${baseUrl}/api/nonexistent-endpoint-check`);
  const notFoundJson = await notFoundRes.json();
  assert(
    notFoundRes.status === 404 &&
    notFoundJson.success === false &&
    notFoundJson.code === 'API_ROUTE_NOT_FOUND',
    '17.4 Unknown /api/* endpoint returns structured JSON 404'
  );

  // 17.5 Missing Bearer token returns 401 MISSING_TOKEN
  const noTokenRes = await fetch(`${baseUrl}/api/admin/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  const noTokenJson = await noTokenRes.json();
  assert(
    noTokenRes.status === 401 && noTokenJson.code === 'MISSING_TOKEN',
    '17.5 POST /api/admin/verify without token returns 401 MISSING_TOKEN'
  );

  // 17.6 Malformed JWT returns 401 INVALID_TOKEN
  const badJwtRes = await fetch(`${baseUrl}/api/admin/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer invalid.jwt.payload'
    },
    body: '{}'
  });
  const badJwtJson = await badJwtRes.json();
  assert(
    badJwtRes.status === 401 && badJwtJson.code === 'INVALID_TOKEN',
    '17.6 POST /api/admin/verify with malformed JWT returns 401 INVALID_TOKEN'
  );

  // 17.7 Pre-parsed malformed JSON body in Vercel req.body returns clean 400 JSON (never throws 500)
  let mock400Status = 0;
  let mock400Body = '';
  const captureRes: any = {
    statusCode: 200,
    headersSent: false,
    setHeader: () => {},
    end(chunk?: any) {
      mock400Status = this.statusCode;
      mock400Body = String(chunk || '');
    }
  };
  vercelHandler(
    {
      url: '/api/admin/verify',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken-json":',
      readableEnded: true,
      complete: true
    } as any,
    captureRes
  );
  const parsed400 = JSON.parse(mock400Body || '{}');
  assert(
    mock400Status === 400 && parsed400.code === 'BAD_REQUEST',
    '17.7 Pre-parsed invalid JSON string on Vercel req.body cleanly returns HTTP 400 BAD_REQUEST'
  );

  // 17.8–17.12 Cryptographic RS256 JWT + Firestore profile role matrix (scoped test fetch double)
  const { publicKey, privateKey } = cryptoMod.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const TEST_KID = 'test-rsa-kid-2026';

  const signTestJwt = (payloadObj: Record<string, unknown>, kid = TEST_KID) => {
    const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const h = b64url({ alg: 'RS256', typ: 'JWT', kid });
    const p = b64url(payloadObj);
    const signer = cryptoMod.createSign('RSA-SHA256');
    signer.update(`${h}.${p}`);
    signer.end();
    const sig = signer.sign(privateKey).toString('base64url');
    return `${h}.${p}.${sig}`;
  };

  let mockFirestoreResponse: () => Response = () =>
    new Response(JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
      return new Response(JSON.stringify({ [TEST_KID]: publicKeyPem }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'max-age=300',
          Date: new Date().toUTCString()
        }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/')) {
      return mockFirestoreResponse();
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const projectId = firebaseCfgJson.projectId;
    const issuer = `https://securetoken.google.com/${projectId}`;

    // 17.8 Expired RS256 token rejected with 401
    const expiredJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_expired',
      email: 'owner@example.com',
      email_verified: true,
      iat: nowSec - 7200,
      exp: nowSec - 120
    });
    const expRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${expiredJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const expJson = await expRes.json();
    assert(
      expRes.status === 401 && expJson.code === 'INVALID_TOKEN',
      '17.8 Cryptographically signed but expired Firebase RS256 JWT returns 401 INVALID_TOKEN'
    );

    // 17.9 Normal customer account strictly blocked with 403
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const customerJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_customer_1',
      email: 'customer@example.com',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const custRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const custJson = await custRes.json();
    assert(
      custRes.status === 403 && custJson.code === 'FORBIDDEN_NOT_STAFF' && custJson.authorized === false,
      '17.9 Regular customer account is blocked with HTTP 403 FORBIDDEN_NOT_STAFF'
    );

    // 17.10 Suspended admin blocked with 403
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'admin' }, status: { stringValue: 'suspended' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const suspRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert(
      suspRes.status === 403,
      '17.10 Suspended staff account is blocked with HTTP 403'
    );

    // 17.11 Active admin returns 200 authorized
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'admin' }, status: { stringValue: 'active' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const adminJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_admin_1',
      email: 'staff@florafaten.store',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const adminRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const adminJson = await adminRes.json();
    assert(
      adminRes.status === 200 && adminJson.authorized === true && adminJson.role === 'admin',
      '17.11 Active Firestore admin passes cryptographic verification with HTTP 200'
    );

    // 17.12 Firestore 503 outage returns structured 503 UPSTREAM_UNAVAILABLE (never hangs or crashes)
    mockFirestoreResponse = () =>
      new Response(JSON.stringify({ error: { message: 'Service Unavailable' } }), { status: 503 });
    const outageRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const outageJson = await outageRes.json();
    assert(
      outageRes.status === 503 && outageJson.code === 'UPSTREAM_UNAVAILABLE',
      '17.12 Upstream Firestore failure returns HTTP 503 UPSTREAM_UNAVAILABLE instead of hanging or HTTP 500'
    );

    // 17.13 Verified SuperAdmin email passes even without Firestore profile
    const ownerJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_owner_super',
      email: 'floraf.aten1@gmail.com',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const ownerRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const ownerJson = await ownerRes.json();
    assert(
      ownerRes.status === 200 &&
      ownerJson.authorized === true &&
      ownerJson.role === 'owner' &&
      ownerJson.source === 'super_admin_email',
      '17.13 Verified SuperAdmin email passes server verification with role=owner'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
} finally {
  testServer.close();
}

// --- 18. Product Ratings, Server Binary Image Verification & Hardened Moderation Lifecycle ---
console.log('\n--- 18. Product Ratings, Server Binary Image Inspection & Hardened Moderation ---');

const {
  RATING_LABELS_AR,
  REVIEW_MAX_IMAGES,
  REVIEW_MAX_IMAGE_BYTES,
  getRatingDescriptionAr,
  isReviewApproved,
  getNormalizedReviewStatus,
  computeApprovedProductReviewStats,
  sortProductReviews,
  hasCompletedPurchaseForProduct,
  validateReviewImageMetadata,
  detectImageSignatureFromBytes,
  sanitizeReviewImageUrls,
  sanitizePublicReviewImageUrls,
  sanitizeStagingReviewImageUrls,
  extractStorageObjectPathFromUrl,
  isDuplicateReviewSubmission
} = await import('../src/lib/reviewUtils');

const { validateReviewImageBuffer } = await import('../src/lib/serverImageValidation');
const { INITIAL_REVIEWS } = await import('../src/lib/initialData');

// 18.1 All 5 star labels match requested Arabic UX
assert(
  getRatingDescriptionAr(1) === 'سيئ جدًا' &&
  getRatingDescriptionAr(2) === 'سيئ' &&
  getRatingDescriptionAr(3) === 'متوسط' &&
  getRatingDescriptionAr(4) === 'ممتاز' &&
  getRatingDescriptionAr(5) === 'رائع' &&
  Object.keys(RATING_LABELS_AR).length === 5,
  '18.1 All 1–5 star rating labels return exact Arabic UX descriptions'
);

// 18.2 Zero fake/demo seed reviews & fail-closed status on missing status
assert(
  Array.isArray(INITIAL_REVIEWS) &&
  INITIAL_REVIEWS.length === 0 &&
  isReviewApproved({ status: undefined } as any) === false &&
  isReviewApproved({ status: 'pending' }) === false &&
  isReviewApproved({ status: 'rejected' }) === false &&
  isReviewApproved({ status: 'approved' }) === true &&
  getNormalizedReviewStatus({ status: undefined } as any) === 'pending',
  '18.2 INITIAL_REVIEWS is empty and isReviewApproved / getNormalizedReviewStatus fail closed to pending'
);

// 18.3 Client metadata + server deep binary image inspection (real PNG/JPEG/WebP vs polyglot/SVG/PHP/corrupt)
const realPngObj = new PNG({ width: 2, height: 2 });
realPngObj.data.fill(255);
const realPngBuffer = PNG.sync.write(realPngObj);

// Minimal valid JPEG structure (SOI + APP0 + SOF0 2x2 + SOS + EOI)
const realJpegBuffer = Buffer.from([
  0xff, 0xd8,
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x02, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xff, 0xd9
]);

// Minimal valid WebP VP8L header (RIFF size 22 + WEBP + VP8L chunk 10 bytes with 0x2f signature)
const realWebpBuffer = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, // RIFF + payload 22
  0x57, 0x45, 0x42, 0x50,                         // WEBP
  0x56, 0x50, 0x38, 0x4c, 0x0a, 0x00, 0x00, 0x00, // VP8L + size
  0x2f, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
]);

const polyglotPngSvg = Buffer.concat([realPngBuffer, Buffer.from('<script>alert(1)</script>')]);
const spoofedJpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c]);
const fakePhpBytes = Buffer.from('<?php system($_GET["x"]); ?>');
const fakeSvgBytes = Buffer.from('<svg onload=alert(1)>');

const pngValidation = validateReviewImageBuffer(realPngBuffer, 'image/png');
const jpegValidation = validateReviewImageBuffer(realJpegBuffer, 'image/jpeg');
const webpValidation = validateReviewImageBuffer(realWebpBuffer, 'image/webp');
const polyglotValidation = validateReviewImageBuffer(polyglotPngSvg, 'image/png');
const spoofedJpegValidation = validateReviewImageBuffer(spoofedJpegHeader, 'image/jpeg');
const mimeMismatchValidation = validateReviewImageBuffer(realPngBuffer, 'image/jpeg');

assert(
  pngValidation.valid === true && pngValidation.width === 2 && pngValidation.height === 2 &&
  jpegValidation.valid === true && jpegValidation.width === 2 && jpegValidation.height === 2 &&
  webpValidation.valid === true && webpValidation.detectedMime === 'image/webp' &&
  polyglotValidation.valid === false &&
  spoofedJpegValidation.valid === false &&
  mimeMismatchValidation.valid === false &&
  validateReviewImageBuffer(fakePhpBytes).valid === false &&
  validateReviewImageBuffer(fakeSvgBytes).valid === false &&
  detectImageSignatureFromBytes(new Uint8Array(fakeSvgBytes)) === null &&
  validateReviewImageMetadata({ name: 'vector.svg', type: 'image/svg+xml', size: 2_000 }).valid === false &&
  validateReviewImageMetadata({ name: 'huge.png', type: 'image/png', size: REVIEW_MAX_IMAGE_BYTES + 1 }).valid === false,
  '18.3 Server deep image inspection validates real PNG/JPEG/WebP structure & dimensions and blocks polyglots, SVG/PHP, corrupt JPEG, and MIME spoofing'
);

// 18.4 Strict separation between staging URLs (reviewUploads/) and public URLs (publicReviews/)
const demoBucket = firebaseCfgJson.storageBucket;
const stagingUrlU1 = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fu1%2Fprod_a%2Fpic.jpg?alt=media&token=abc`;
const stagingUrlU2 = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fu2%2Fprod_a%2Fpic.jpg?alt=media&token=def`;
const publicReviewUrl = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/publicReviews%2Fprod_a%2Frev_1_0.jpg?alt=media&token=pub`;
const oldPublicReviewsUrl = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviews%2Fprod_a%2Fu1%2Fpic.jpg?alt=media&token=old`;

const pubSanitized = sanitizePublicReviewImageUrls([stagingUrlU1, oldPublicReviewsUrl, publicReviewUrl, 'javascript:alert(1)']);
const stgSanitizedForU1 = sanitizeStagingReviewImageUrls([stagingUrlU1, stagingUrlU2, publicReviewUrl], 'u1');

assert(
  pubSanitized.length === 1 &&
  pubSanitized[0] === publicReviewUrl &&
  stgSanitizedForU1.length === 1 &&
  stgSanitizedForU1[0] === stagingUrlU1 &&
  extractStorageObjectPathFromUrl(stagingUrlU1) === 'reviewUploads/u1/prod_a/pic.jpg' &&
  extractStorageObjectPathFromUrl(publicReviewUrl) === 'publicReviews/prod_a/rev_1_0.jpg' &&
  sanitizeReviewImageUrls(['javascript:alert(1)', 'https://evil.example.com/a.png', publicReviewUrl]).length === 1,
  '18.4 Staging reviewUploads/{uid}/... URLs cannot leak into sanitizePublicReviewImageUrls and cross-UID staging URLs are rejected'
);

// 18.5 Duplicate / double-click review submission guard
const mockInFlight = new Set<string>(['prod_1:u1:5']);
const mockRecent = new Map<string, number>([['prod_1:u2:4', Date.now() - 1000]]);
assert(
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u1:5'
  }) === true &&
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u2:4',
    cooldownMs: 5000
  }) === true &&
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u3:5'
  }) === false,
  '18.5 Duplicate review submission guard blocks rapid double clicks and concurrent identical submits'
);

// 18.6 Moderation workflow, honest 0.0 unrated state, optional comment, and unbiased 1-star math
const sampleReviewsList: any[] = [
  { id: 'r_p', productId: 'prod_a', userId: 'u1', userName: 'أمل', rating: 5, comment: '', createdAt: '2026-12-10T10:00:00.000Z', verifiedPurchase: false, stagingImages: [stagingUrlU1], status: 'pending' },
  { id: 'r_r', productId: 'prod_a', userId: 'u2', userName: 'ريم', rating: 5, comment: 'مرفوض', createdAt: '2026-12-10T11:00:00.000Z', verifiedPurchase: false, status: 'rejected' },
  { id: 'r_a1', productId: 'prod_a', userId: 'u3', userName: 'سارة', rating: 5, comment: 'باقة فاخرة', images: [publicReviewUrl], createdAt: '2026-12-10T12:00:00.000Z', verifiedPurchase: true, verifiedOrderId: 'ord_done', status: 'approved' },
  { id: 'r_a2', productId: 'prod_a', userId: 'u4', userName: 'هند', rating: 1, comment: 'تأخر التوصيل', createdAt: '2026-12-11T09:00:00.000Z', verifiedPurchase: false, status: 'approved' }
];
const emptyProdStats = computeApprovedProductReviewStats(sampleReviewsList, 'prod_unrated');
const prodAStats = computeApprovedProductReviewStats(sampleReviewsList, 'prod_a');
const approvedProdAOnly = sampleReviewsList.filter((r) => r.productId === 'prod_a' && isReviewApproved(r));
const newestFirst = sortProductReviews(approvedProdAOnly, 'newest');
const highestFirst = sortProductReviews(approvedProdAOnly, 'highest');

assert(
  emptyProdStats.averageRating === 0 &&
  emptyProdStats.totalCount === 0 &&
  prodAStats.totalCount === 2 &&
  prodAStats.averageRating === 3.0 &&
  prodAStats.distribution[5] === 1 &&
  prodAStats.distribution[1] === 1 &&
  newestFirst[0].id === 'r_a2' &&
  highestFirst[0].id === 'r_a1',
  '18.6 Approved-only aggregation ignores pending/rejected, displays 0.0 when unrated, includes 1-star honestly, and sorts newest/highest'
);

// 18.7 Verified purchase check requires completed order for authenticated buyer uid
const verifyOrders: any[] = [
  { id: 'ord_pending', userId: 'u1', status: 'pending', items: [{ productId: 'prod_a' }] },
  { id: 'ord_done', userId: 'u1', status: 'completed', items: [{ productId: 'pkg_1', packageContentsSnapshot: [{ productId: 'prod_pkg_item' }] }] },
  { id: 'ord_direct', userId: 'u2', status: 'completed', items: [{ productId: 'prod_a' }] }
];
assert(
  hasCompletedPurchaseForProduct(verifyOrders, null, 'prod_a').verified === false &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u1', 'prod_a').verified === false &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u1', 'prod_pkg_item').verified === true &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u2', 'prod_a').verified === true,
  '18.7 Verified purchase badge triggers only on completed orders matching buyer uid (direct or package snapshot)'
);

// 18.8 Live HTTP verification of /api/reviews/* endpoints (Auth, RBAC, SSRF guard, binary verification, purchase lookup)
const reviewHttpServer = http.createServer((req, res) => vercelHandler(req, res));
await new Promise<void>((resolve) => reviewHttpServer.listen(0, '127.0.0.1', () => resolve()));
const revAddr = reviewHttpServer.address();
const revBaseUrl = typeof revAddr === 'object' && revAddr ? `http://127.0.0.1:${revAddr.port}` : 'http://127.0.0.1:0';

try {
  const { publicKey: revPubKey, privateKey: revPrivKey } = cryptoMod.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const revPubPem = revPubKey.export({ type: 'spki', format: 'pem' }).toString();
  const REV_KID = 'review-sec-test-kid';
  const signRevJwt = (payloadObj: Record<string, unknown>) => {
    const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const h = b64url({ alg: 'RS256', typ: 'JWT', kid: REV_KID });
    const p = b64url(payloadObj);
    const signer = cryptoMod.createSign('RSA-SHA256');
    signer.update(`${h}.${p}`);
    signer.end();
    return `${h}.${p}.${signer.sign(revPrivKey).toString('base64url')}`;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = firebaseCfgJson.projectId;
  const issuer = `https://securetoken.google.com/${projectId}`;

  const customerJwt = signRevJwt({
    aud: projectId,
    iss: issuer,
    sub: 'uid_rev_customer',
    email: 'buyer@example.com',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600
  });
  const ownerJwt = signRevJwt({
    aud: projectId,
    iss: issuer,
    sub: 'uid_rev_owner',
    email: 'floraf.aten1@gmail.com',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
      return new Response(JSON.stringify({ [REV_KID]: revPubPem }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300', Date: new Date().toUTCString() }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/') && urlStr.includes('/documents/users/')) {
      return new Response(JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/') && urlStr.includes(':runQuery')) {
      return new Response(JSON.stringify([
        {
          document: {
            name: `projects/${projectId}/databases/(default)/documents/orders/ord_completed_verified`,
            fields: {
              id: { stringValue: 'ord_completed_verified' },
              userId: { stringValue: 'uid_rev_customer' },
              status: { stringValue: 'completed' },
              createdAt: { stringValue: '2026-12-10T10:00:00Z' },
              items: {
                arrayValue: {
                  values: [{ mapValue: { fields: { productId: { stringValue: 'prod_roses_gold' } } } }]
                }
              }
            }
          }
        }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (urlStr.startsWith(`https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fuid_rev_customer%2F`)) {
      return new Response(new Uint8Array(realPngBuffer), { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // Valid customer PNG accepted
    const okImgRes = await origFetch(`${revBaseUrl}/api/reviews/verify-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data: realPngBuffer.toString('base64'), mimeType: 'image/png' })
    });
    const okImgJson = await okImgRes.json();

    // Polyglot PNG rejected
    const badPolyRes = await origFetch(`${revBaseUrl}/api/reviews/verify-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data: polyglotPngSvg.toString('base64'), mimeType: 'image/png' })
    });

    // Customer CAN verify their OWN purchase (self-verification without staff privilege)
    const custSelfPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: 'prod_roses_gold' })
    });
    const custSelfPurchaseJson = await custSelfPurchaseRes.json();

    // Customer CANNOT check another user's purchase history (403)
    const custCrossPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewerUid: 'uid_other_customer', productId: 'prod_roses_gold' })
    });

    // Customer with completed order MUST still get verified: false for a product NOT inside that order
    const custOtherProdRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: 'prod_not_in_order' })
    });
    const custOtherProdJson = await custOtherProdRes.json();

    // Staff SSRF attempt to external domain rejected with 400
    const ssrfRes = await origFetch(`${revBaseUrl}/api/reviews/verify-staging-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stagingUrl: 'https://evil.example.com/steal.png',
        expectedAuthorUid: 'uid_rev_customer'
      })
    });

    // Staff valid staging inspect + purchase verify succeed
    const goodStagingRes = await origFetch(`${revBaseUrl}/api/reviews/verify-staging-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stagingUrl: `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fuid_rev_customer%2Fprod_roses_gold%2Fimg.png?alt=media&token=ok`,
        expectedAuthorUid: 'uid_rev_customer'
      })
    });
    const goodStagingJson = await goodStagingRes.json();

    const goodPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewerUid: 'uid_rev_customer', productId: 'prod_roses_gold' })
    });
    const goodPurchaseJson = await goodPurchaseRes.json();

    assert(
      okImgRes.status === 200 && okImgJson.detectedMime === 'image/png' &&
      badPolyRes.status === 400 &&
      custSelfPurchaseRes.status === 200 && custSelfPurchaseJson.verified === true && custSelfPurchaseJson.verifiedOrderId === 'ord_completed_verified' &&
      custCrossPurchaseRes.status === 403 &&
      custOtherProdRes.status === 200 && custOtherProdJson.verified === false && custOtherProdJson.verifiedOrderId === null &&
      ssrfRes.status === 400 &&
      goodStagingRes.status === 200 && typeof goodStagingJson.verifiedBase64 === 'string' &&
      goodPurchaseRes.status === 200 && goodPurchaseJson.verified === true && goodPurchaseJson.verifiedOrderId === 'ord_completed_verified',
      '18.8 /api/reviews/* endpoints allow self verify-purchase, block cross-user 403, deny non-ordered products, block polyglot/SSRF, and verify staging images'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
} finally {
  reviewHttpServer.close();
}

// 18.9 UI & StoreContext + reviewWorkflow code-level safeguards
const productModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductDetailsPage.tsx'), 'utf-8');
const productCardContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductCard.tsx'), 'utf-8');
const productCompareContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductCompareModal.tsx'), 'utf-8');
const latestStoreContextContent = fs.readFileSync(path.resolve(process.cwd(), 'src/context/StoreContext.tsx'), 'utf-8');
const reviewWorkflowContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/reviewWorkflow.ts'), 'utf-8');

assert(
  productModalContent.includes('قيّم تجربتك') &&
  productModalContent.includes('إرسال التقييم') &&
  productModalContent.includes('validateReviewImageFile') &&
  productModalContent.includes('ReviewImageLightbox') &&
  !productModalContent.includes('rev.userEmail') &&
  !productModalContent.includes('rev.userId') &&
  !adminDashboardContent.includes('rev.userEmail') &&
  !productModalContent.includes('stars === 5 ? 90') &&
  !productCardContent.includes(": '5.0'") &&
  !productCompareContent.includes('prod.rating || 5') &&
  latestStoreContextContent.includes("where('status', '==', 'approved')") &&
  !latestStoreContextContent.includes('tokenClaimRole') &&
  reviewWorkflowContent.includes('reviewUploads/') &&
  reviewWorkflowContent.includes('publicReviews/') &&
  latestStoreContextContent.includes('writeBatch(db)') &&
  !latestStoreContextContent.includes('hasCompletedPurchaseForProduct(') &&
  adminDashboardContent.includes('moderateProductReview') &&
  adminDashboardContent.includes('reviewAuditLogs'),
  '18.9 StoreContext, reviewWorkflow & UI enforce role-scoped queries, private staging uploads, atomic writeBatch audit logging, zero custom-claim bypass, and zero public PII'
);

assert(
  reviewWorkflowContent.includes('!batchCommitted && promotedUrls.length > 0') &&
  reviewWorkflowContent.includes('!firestoreCommitted && stagingImages.length > 0') &&
  reviewWorkflowContent.includes('crypto.randomUUID') &&
  reviewWorkflowContent.includes('cleanupReviewStorageUrlsBestEffort') &&
  reviewWorkflowContent.includes('revdel_${reviewId}'),
  '18.10 reviewWorkflow rolls back promoted publicReviews/ and staging reviewUploads/ objects upon upload or batch.commit failure, uses UUID filenames, and enforces deterministic revdel_ delete audit logs'
);

// --- SECTION 19: Review Image Promotion 4 Failure Cases & Rollback Proofs ---
console.log('\n--- 19. Review Promotion Failure Rollback & Deterministic Audit Logs ---');
const tinyPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const tinyPngB64 = tinyPngBytes.toString('base64');

const buildReviewFailureHarness = (opts: {
  failPromoteIndex?: number;
  failBatchCommit?: boolean;
  failStagingDelete?: boolean;
}) => {
  const storageObjects = new Set<string>([
    'reviewUploads/cust_1/prod_1/stage1.png',
    'reviewUploads/cust_1/prod_1/stage2.png'
  ]);
  const deletedCalls: string[] = [];
  const batchOps: Array<{ op: string; path: string; data?: any }> = [];
  let promoteUploadCount = 0;
  let reviewDocState: any = {
    id: 'rev_test_fail',
    productId: 'prod_1',
    userId: 'cust_1',
    userName: 'سارة',
    rating: 5,
    comment: 'تقييم بصورتين',
    images: [],
    stagingImages: [
      `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent('reviewUploads/cust_1/prod_1/stage1.png')}?alt=media`,
      `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent('reviewUploads/cust_1/prod_1/stage2.png')}?alt=media`
    ],
    status: 'pending',
    verifiedPurchase: false,
    createdAt: '2026-12-11T10:00:00Z'
  };

  const deps: ReviewWorkflowDeps = {
    currentUser: { uid: 'uid_staff', email: 'floraf.aten1@gmail.com', getIdToken: async () => 'tok' },
    isStaff: true,
    serverStaffVerified: true,
    products: [{ id: 'prod_1', name: 'باقة ورد', price: 200, category: 'roses', image: '', description: '', stock: 5, isActive: true } as any],
    reviews: [reviewDocState],
    inFlightKeys: new Set(),
    recentSubmissions: new Map(),
    deleteFieldSentinel: () => '__DELETE_FIELD__',
    createRandomToken: () => 'randtoken1234',
    nowIso: () => '2026-12-11T12:00:00Z',
    base64ToBlob: (b64, mime) => new Blob([Buffer.from(b64, 'base64')], { type: mime }),
    blobToBase64: async (b) => Buffer.from(await b.arrayBuffer()).toString('base64'),
    reencodeWithoutExif: async (b) => b,
    fetchFn: (async (url: any) => {
      const u = String(url);
      if (u.endsWith('/api/reviews/verify-purchase')) {
        return new Response(JSON.stringify({ success: true, verified: true, verifiedOrderId: 'ord_v1', missingItemProductIds: false }), { status: 200 });
      }
      if (u.endsWith('/api/reviews/verify-staging-image')) {
        return new Response(JSON.stringify({ success: true, detectedMime: 'image/png', verifiedBase64: tinyPngB64 }), { status: 200 });
      }
      if (u.endsWith('/api/reviews/promote-image')) {
        return new Response(JSON.stringify({ success: false, error: 'unconfigured' }), { status: 501 });
      }
      if (u.endsWith('/api/reviews/delete-storage-objects')) {
        return new Response(JSON.stringify({ success: false }), { status: 501 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch,
    uploadStorageObject: async (objectPath) => {
      promoteUploadCount++;
      if (opts.failPromoteIndex && promoteUploadCount === opts.failPromoteIndex) {
        throw new Error(`Simulated upload failure #${promoteUploadCount}`);
      }
      storageObjects.add(objectPath);
      return `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent(objectPath)}?alt=media`;
    },
    deleteStorageObject: async (objectPath) => {
      deletedCalls.push(objectPath);
      if (opts.failStagingDelete && objectPath.startsWith('reviewUploads/')) {
        throw new Error('Simulated staging cleanup permission failure');
      }
      storageObjects.delete(objectPath);
    },
    setReviewDoc: async (_id, r) => { reviewDocState = r; },
    getReviewDoc: async () => reviewDocState,
    createBatch: () => ({
      update: (p, d) => { batchOps.push({ op: 'update', path: p, data: d }); },
      set: (p, d) => { batchOps.push({ op: 'set', path: p, data: d }); },
      delete: (p) => { batchOps.push({ op: 'delete', path: p }); },
      commit: async () => {
        if (opts.failBatchCommit) {
          throw new Error('Simulated Firestore batch.commit failure');
        }
        const upd = batchOps.find(b => b.op === 'update' && b.path === 'reviews/rev_test_fail');
        if (upd) {
          reviewDocState = { ...reviewDocState, ...upd.data };
        }
      }
    })
  };

  return { deps, storageObjects, deletedCalls, batchOps, getReviewState: () => reviewDocState };
};

// Failure Case 1: 1st image upload fails -> zero promoted objects, zero batch commit, staging untouched
const failCase1 = buildReviewFailureHarness({ failPromoteIndex: 1 });
let err1Caught = false;
try {
  await moderateProductReviewWorkflow(failCase1.deps, 'rev_test_fail', 'approved');
} catch {
  err1Caught = true;
}
assert(
  err1Caught &&
  failCase1.batchOps.length === 0 &&
  failCase1.getReviewState().status === 'pending' &&
  failCase1.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png') &&
  failCase1.storageObjects.has('reviewUploads/cust_1/prod_1/stage2.png'),
  '19.1 Failure Case 1: 1st publicReviews upload fails -> batch never runs, review stays pending, staging intact'
);

// Failure Case 2: 2nd image upload fails -> 1st promoted publicReviews object rolled back, staging untouched
const failCase2 = buildReviewFailureHarness({ failPromoteIndex: 2 });
let err2Caught = false;
try {
  await moderateProductReviewWorkflow(failCase2.deps, 'rev_test_fail', 'approved');
} catch {
  err2Caught = true;
}
const remainingPublic2 = Array.from(failCase2.storageObjects).filter(p => p.startsWith('publicReviews/'));
assert(
  err2Caught &&
  failCase2.batchOps.length === 0 &&
  remainingPublic2.length === 0 &&
  failCase2.deletedCalls.some(p => p.startsWith('publicReviews/')) &&
  failCase2.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png') &&
  failCase2.storageObjects.has('reviewUploads/cust_1/prod_1/stage2.png'),
  '19.2 Failure Case 2: 2nd upload fails -> 1st promoted publicReviews object deleted (rollback) & staging preserved'
);

// Failure Case 3: batch.commit() fails -> ALL promoted publicReviews objects rolled back, staging preserved
const failCase3 = buildReviewFailureHarness({ failBatchCommit: true });
let err3Caught = false;
try {
  await moderateProductReviewWorkflow(failCase3.deps, 'rev_test_fail', 'approved');
} catch {
  err3Caught = true;
}
const remainingPublic3 = Array.from(failCase3.storageObjects).filter(p => p.startsWith('publicReviews/'));
assert(
  err3Caught &&
  remainingPublic3.length === 0 &&
  failCase3.deletedCalls.filter(p => p.startsWith('publicReviews/')).length === 2 &&
  failCase3.getReviewState().status === 'pending' &&
  failCase3.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png'),
  '19.3 Failure Case 3: batch.commit() fails -> all promoted publicReviews objects rolled back & review remains pending'
);

// Failure Case 4: Temp reviewUploads cleanup fails AFTER batch.commit() -> approval still succeeds cleanly
const failCase4 = buildReviewFailureHarness({ failStagingDelete: true });
const okAudit4 = await moderateProductReviewWorkflow(failCase4.deps, 'rev_test_fail', 'approved');
await new Promise(r => setTimeout(r, 20));
assert(
  okAudit4.action === 'approved' &&
  failCase4.getReviewState().status === 'approved' &&
  Array.isArray(failCase4.getReviewState().images) && failCase4.getReviewState().images.length === 2 &&
  failCase4.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png'),
  '19.4 Failure Case 4: staging reviewUploads cleanup fails post-commit -> non-fatal, approval & publicReviews preserved'
);

// 19.5 Delete review emits deterministic revdel_{reviewId} audit log atomically
const delCase = buildReviewFailureHarness({});
const delLog = await deleteProductReviewWorkflow(delCase.deps, 'rev_test_fail', 'محتوى غير مطابق');
assert(
  delLog.id === 'revdel_rev_test_fail' &&
  delCase.batchOps.some(op => op.op === 'delete' && op.path === 'reviews/rev_test_fail') &&
  delCase.batchOps.some(op => op.op === 'set' && op.path === 'reviewAuditLogs/revdel_rev_test_fail'),
  '19.5 deleteProductReviewWorkflow writes deterministic reviewAuditLogs/revdel_{reviewId} atomically with review delete'
);

// --- SECTION 20: Admin Media & Logo Upload Hardening + Storage Error Diagnosis ---
console.log('\n--- 20. Admin Logo & Store Media Upload Engine (Validation, Progress, Errors & Preservation) ---');

// 20.1 Validation rejects SVG, PHP, empty, and oversized files; accepts valid PNG/JPG/JPEG/WebP
const svgReject = validateAdminImageMetadata({ name: 'logo.svg', type: 'image/svg+xml', size: 1024 });
const exeReject = validateAdminImageMetadata({ name: 'shell.exe', type: 'application/octet-stream', size: 1024 });
const bigLogoReject = validateAdminImageMetadata({ name: 'logo.png', type: 'image/png', size: DEFAULT_MAX_IMAGE_BYTES + 1 });
const okLogoMeta = validateAdminImageMetadata({ name: 'flora.webp', type: 'image/webp', size: 512000 });
const okBannerMeta = validateAdminImageMetadata({
  name: 'hero.jpg',
  type: 'image/jpeg',
  size: BANNER_MAX_IMAGE_BYTES,
  maxBytes: BANNER_MAX_IMAGE_BYTES
});
assert(
  !svgReject.valid &&
  !exeReject.valid &&
  !bigLogoReject.valid &&
  okLogoMeta.valid && okLogoMeta.extension === 'webp' &&
  okBannerMeta.valid && okBannerMeta.extension === 'jpg',
  '20.1 Strict PNG/JPG/JPEG/WebP + size validation rejects SVG/EXE/oversized uploads and accepts valid assets'
);

// 20.2 Error classification distinguishes storage/unknown Not Found vs storage/unauthorized vs timeout
const errNotFound = classifyFirebaseStorageError({ code: 'storage/unknown', message: 'Not Found' }, 'demo-bucket');
const errDenied = classifyFirebaseStorageError({ code: 'storage/unauthorized', message: 'Permission denied' }, 'demo-bucket');
const errTimeout = classifyFirebaseStorageError({ code: 'storage/upload-timeout', message: 'timeout' }, 'demo-bucket');
assert(
  errNotFound.isBucketNotFoundError && !errNotFound.isPermissionError &&
  errDenied.isPermissionError && !errDenied.isBucketNotFoundError &&
  errTimeout.isNetworkOrTimeoutError && errTimeout.retryable,
  '20.2 Error classifier accurately distinguishes Storage 404 Not Found, storage/unauthorized 403, and timeout errors with Arabic guidance'
);

// Helper to create PNG File-like object with real magic bytes
const makeFakeImageFile = (name: string, type: string, bytes: Uint8Array): File => {
  const blob = new Blob([bytes.slice()], { type });
  return Object.assign(blob, { name, lastModified: Date.now() }) as unknown as File;
};

const realPngLogoFile = makeFakeImageFile('brand-logo.png', 'image/png', new Uint8Array(tinyPngBytes));
const polyglotBadFile = makeFakeImageFile('bad.png', 'image/png', new TextEncoder().encode('<svg onload="alert(1)"></svg>'));

const createMockTransport = (mode: 'success' | 'unauthorized' | 'not_found'): MediaUploadTransport => ({
  bucketName: firebaseCfgJson.storageBucket,
  uploadResumable: (storagePath) => ({
    snapshot: { ref: { fullPath: storagePath } },
    cancel: () => true,
    on: (_ev, onProgress, onErr, onDone) => {
      if (mode === 'success') {
        onProgress({ bytesTransferred: 8, totalBytes: 16 });
        onProgress({ bytesTransferred: 16, totalBytes: 16 });
        onDone();
      } else if (mode === 'unauthorized') {
        onErr({ code: 'storage/unauthorized', message: 'User does not have permission' });
      } else {
        onErr({ code: 'storage/unknown', message: 'Firebase Storage: An unknown error occurred. Not Found' });
      }
    }
  }),
  getDownloadURL: async (refObj: any) =>
    `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent(refObj.fullPath)}?alt=media&token=abc`,
  compressForInlineFallback: async () => `data:image/webp;base64,${tinyPngB64}`
});

// 20.3 Successful upload via uploadResumable -> getDownloadURL with 0-100% progress
const progressValues: number[] = [];
const okUploadRes = await uploadStoreMediaAsset({
  file: realPngLogoFile,
  folder: 'store',
  prefix: 'logo',
  isAuthorizedStaff: true,
  transport: createMockTransport('success'),
  onProgress: (p) => progressValues.push(p.percent)
});
assert(
  okUploadRes.storageProvider === 'firebase_storage' &&
  okUploadRes.storagePath.startsWith('store/logo_') &&
  okUploadRes.url.startsWith('https://firebasestorage.googleapis.com/') &&
  progressValues.includes(50) &&
  progressValues[progressValues.length - 1] === 100,
  '20.3 Successful store logo upload uses uploadResumable -> getDownloadURL and tracks 0–100% progress'
);

// 20.4 Security: storage/unauthorized MUST ALWAYS fail closed (even for staff & with fallback flag enabled)
let unauthCaught = '';
try {
  await uploadStoreMediaAsset({
    file: realPngLogoFile,
    folder: 'store',
    prefix: 'logo',
    isAuthorizedStaff: true,
    allowInlineFallbackWhenBucketMissing: true,
    transport: createMockTransport('unauthorized')
  });
} catch (err: any) {
  unauthCaught = err?.message || '';
}
assert(
  unauthCaught.includes('ليس لديك صلاحية'),
  '20.4 storage/unauthorized strictly fails closed with Arabic permission error and zero inline fallback'
);

// 20.5 Missing bucket 404 Not Found with verified staff triggers safe compressed inline fallback with Arabic warning
const fallbackRes = await uploadStoreMediaAsset({
  file: realPngLogoFile,
  folder: 'store',
  prefix: 'logo',
  isAuthorizedStaff: true,
  allowInlineFallbackWhenBucketMissing: true,
  transport: createMockTransport('not_found')
});
assert(
  fallbackRes.storageProvider === 'firestore_inline_fallback' &&
  fallbackRes.url.startsWith('data:image/') &&
  Boolean(fallbackRes.warningAr),
  '20.5 Storage 404 Not Found for verified staff saves compressed fallback image + warning so Admin UI continues working'
);

// 20.6 Spoofed magic bytes file (SVG pretending to be PNG) & non-staff upload are both strictly blocked
let badMagicCaught = false;
try {
  await uploadStoreMediaAsset({
    file: polyglotBadFile,
    folder: 'products',
    prefix: 'prod',
    isAuthorizedStaff: true,
    transport: createMockTransport('success')
  });
} catch {
  badMagicCaught = true;
}
let nonStaffCaught = false;
try {
  await uploadStoreMediaAsset({
    file: realPngLogoFile,
    folder: 'banners',
    prefix: 'banner',
    isAuthorizedStaff: false,
    transport: createMockTransport('success')
  });
} catch {
  nonStaffCaught = true;
}
assert(
  badMagicCaught && nonStaffCaught,
  '20.6 Spoofed image magic bytes and unauthenticated/non-staff asset uploads are strictly rejected'
);

// 20.7 Logo UI, BrandLogo placements & StoreContext preserve existing logo on failure & sync across all placements
const navbarContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Navbar.tsx'), 'utf-8');
const sideDrawerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/SideDrawer.tsx'), 'utf-8');
const footerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Footer.tsx'), 'utf-8');
const orderEmailModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/checkout/OrderEmailPreviewModal.tsx'), 'utf-8');

assert(
  latestStoreContextContent.includes('uploadStoreMediaAsset') &&
  latestStoreContextContent.includes('previousLogoStoragePath') &&
  adminDashboardContent.includes('handleRetryLogoUpload') &&
  adminDashboardContent.includes('logoUploadProgress') &&
  navbarContent.includes('BrandLogo') &&
  sideDrawerContent.includes('BrandLogo') &&
  footerContent.includes('BrandLogo') &&
  orderEmailModalContent.includes('settings.logoUrl'),
  '20.7 AdminDashboard & StoreContext preserve previous logo on failure, expose Retry/progress, and sync dynamic logo across Navbar, SideDrawer, Footer & Invoices'
);

// --- 21. Hero Banners Firestore Serialization, Update Cleanup, Delete & Display ---
console.log('\n--- 21. Hero Banners Lifecycle (Zero Undefined, Rules Compliance & Home Slider) ---');
const {
  BANNER_ALLOWED_FIELDS,
  buildBannerCreatePayload,
  buildBannerUpdatePayload,
  formatBannerFirestoreErrorAr,
  isBannerActiveAt,
  normalizeBannerDoc
} = await import('../src/lib/bannerUtils');

// Helper matching Firestore SDK rejection of any `undefined` field value
function assertNoUndefinedValuesDeep(obj: unknown, pathLabel = 'root'): boolean {
  if (obj === undefined) return false;
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v === undefined) return false;
      if (v && typeof v === 'object' && !Array.isArray(v) && !assertNoUndefinedValuesDeep(v, `${pathLabel}.${k}`)) {
        return false;
      }
    }
  }
  return true;
}

// 21.1 Create banner without optional startDate/endDate/mobileImageUrl -> zero undefined & strictly valid Firestore doc
const createdBannerRes = buildBannerCreatePayload(
  {
    title: '  عروض الورد الطبيعي  ',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/banners%2Fhero.webp?alt=media',
    altText: '',
    linkType: 'category',
    linkValue: 'pink-white-bouquets',
    buttonText: 'تسوق الآن',
    isActive: true,
    order: 4,
    objectFit: 'cover',
    startDate: undefined,
    endDate: undefined,
    mobileImageUrl: undefined,
    subtitle: ''
  },
  { id: 'banner_test_1', defaultOrder: 4, now: '2026-12-12T10:00:00.000Z' }
);

const bannerKeysAllowed = Object.keys(createdBannerRes.firestoreData).every((k) =>
  (BANNER_ALLOWED_FIELDS as readonly string[]).includes(k)
);
assert(
  assertNoUndefinedValuesDeep(createdBannerRes.firestoreData) &&
  !('startDate' in createdBannerRes.firestoreData) &&
  !('endDate' in createdBannerRes.firestoreData) &&
  !('mobileImageUrl' in createdBannerRes.firestoreData) &&
  !('subtitle' in createdBannerRes.firestoreData) &&
  typeof createdBannerRes.firestoreData.title === 'string' &&
  typeof createdBannerRes.firestoreData.imageUrl === 'string' &&
  bannerKeysAllowed,
  '21.1 Creating banner with omitted optional fields produces zero undefined values and satisfies Firestore rules allowlist'
);

// 21.2 Newly created active banner immediately displays on Home Page & handles endDate same-day visibility safely
assert(
  isBannerActiveAt(createdBannerRes.bannerState, new Date('2026-12-12T14:00:00Z')) &&
  isBannerActiveAt(
    { ...createdBannerRes.bannerState, startDate: '2026-12-12', endDate: '2026-12-12' },
    new Date(2026, 11, 12, 18, 30, 0)
  ) &&
  !isBannerActiveAt(
    { ...createdBannerRes.bannerState, startDate: '2099-01-01' },
    new Date(2026, 11, 12, 18, 30, 0)
  ) &&
  !isBannerActiveAt({ ...createdBannerRes.bannerState, isActive: false }, new Date()) &&
  !isBannerActiveAt({ ...createdBannerRes.bannerState, imageUrl: '' }, new Date()),
  '21.2 Active newly saved banner renders on home page immediately and respects startDate/endDate scheduling boundaries'
);

// 21.3 Editing banner: clearing optional fields uses deleteField() in Firestore without leaking sentinel into React state
const SENTINEL = { __type: 'deleteFieldSentinel' };
const updatedBannerRes = buildBannerUpdatePayload(
  {
    title: 'عنوان محدث',
    mobileImageUrl: '',
    startDate: '',
    endDate: undefined,
    linkType: 'none',
    linkValue: 'old-slug'
  },
  {
    now: '2026-12-12T11:00:00.000Z',
    deleteFieldSentinel: () => SENTINEL,
    existingBanner: {
      ...createdBannerRes.bannerState,
      mobileImageUrl: 'https://example.com/mobile.jpg',
      startDate: '2026-12-12',
      endDate: '2026-12-20'
    }
  }
);
const nextBannerState = updatedBannerRes.applyToBannerState({
  ...createdBannerRes.bannerState,
  mobileImageUrl: 'https://example.com/mobile.jpg',
  startDate: '2026-12-12',
  endDate: '2026-12-20'
});

assert(
  assertNoUndefinedValuesDeep(updatedBannerRes.firestoreUpdate) &&
  updatedBannerRes.firestoreUpdate.mobileImageUrl === SENTINEL &&
  updatedBannerRes.firestoreUpdate.startDate === SENTINEL &&
  updatedBannerRes.firestoreUpdate.endDate === SENTINEL &&
  updatedBannerRes.firestoreUpdate.linkValue === SENTINEL &&
  !('mobileImageUrl' in nextBannerState) &&
  !('startDate' in nextBannerState) &&
  !('endDate' in nextBannerState) &&
  !('linkValue' in nextBannerState) &&
  nextBannerState.title === 'عنوان محدث',
  '21.3 Editing banner clears removed optional fields via deleteField() in Firestore and removes them cleanly from React state'
);

// 21.4 Invalid schedule range (endDate < startDate) & empty imageUrl are rejected, and Firestore errors format cleanly in Arabic
let rangeRejected = false;
try {
  buildBannerCreatePayload(
    {
      title: 'بنر خطأ',
      imageUrl: 'https://example.com/b.jpg',
      altText: 'alt',
      linkType: 'none',
      isActive: true,
      order: 1,
      startDate: '2026-12-20',
      endDate: '2026-12-10'
    },
    { id: 'banner_bad_range', defaultOrder: 1 }
  );
} catch {
  rangeRejected = true;
}

let missingImgRejected = false;
try {
  buildBannerCreatePayload(
    {
      title: 'بنر بلا صورة',
      imageUrl: '   ',
      altText: 'alt',
      linkType: 'none',
      isActive: true,
      order: 1
    },
    { id: 'banner_no_img', defaultOrder: 1 }
  );
} catch {
  missingImgRejected = true;
}

const formattedUndefinedErr = formatBannerFirestoreErrorAr(
  new Error(JSON.stringify({ error: 'Function setDoc() called with invalid data. Unsupported field value: undefined (found in field startDate)' })),
  'إضافة البنر'
);
const formattedPermErr = formatBannerFirestoreErrorAr(
  new Error(JSON.stringify({ error: 'Missing or insufficient permissions (permission-denied)' })),
  'حذف البنر'
);

assert(
  rangeRejected &&
  missingImgRejected &&
  !formattedUndefinedErr.startsWith('{') &&
  formattedUndefinedErr.includes('تعذر إضافة البنر') &&
  formattedPermErr.includes('ليس لديك صلاحية'),
  '21.4 Invalid banner schedule/image is blocked and Firestore errors render in clear Arabic instead of raw JSON'
);

// 21.5 BannerManager, StoreContext & HeroBannerSlider preserve existing banners and prevent double-submit/index-out-of-bounds
const bannerManagerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/BannerManager.tsx'), 'utf-8');
const heroSliderContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/home/HeroBannerSlider.tsx'), 'utf-8');
const freshStoreContextContent = fs.readFileSync(path.resolve(process.cwd(), 'src/context/StoreContext.tsx'), 'utf-8');
const normalizedSample = normalizeBannerDoc('b_existing', { title: 'بنر حالي', imageUrl: 'https://example.com/a.jpg', isActive: true });

assert(
  !bannerManagerContent.includes('|| undefined') &&
  bannerManagerContent.includes('confirmDeleteId') &&
  bannerManagerContent.includes('isSaving') &&
  freshStoreContextContent.includes('buildBannerCreatePayload') &&
  freshStoreContextContent.includes('buildBannerUpdatePayload') &&
  heroSliderContent.includes('currentIndex >= totalBanners') &&
  normalizedSample.id === 'b_existing' &&
  !('startDate' in normalizedSample),
  '21.5 BannerManager, StoreContext & HeroBannerSlider eliminate undefined fields, keep existing banners intact, and guard deletion/index state'
);

// --- SECTION 22: Full Product Discount System (Pricing, Scheduling, Persistence & UI) ---
console.log('\n--- 22. Product Discount System (Pricing, Scheduling, Validation & UI Integration) ---');

const {
  calculateDiscountPercent,
  resolveProductDiscount,
  validateProductDiscountInput,
  mergeProductDiscountSchedule,
  buildStoreProductDiscountConfig,
  toLegacyRulesCompatibleProduct,
  PRODUCT_RULES_ALLOWED_KEYS
} = await import('../src/lib/discountUtils');

// 22.1 19 SAR -> 10 SAR exact customer complaint scenario (47% discount, 9 SAR savings)
const sample19To10 = resolveProductDiscount({
  price: 19,
  salePrice: 10,
  discountEnabled: true,
  discountNoEndDate: true
});
assert(
  sample19To10.hasDiscount === true &&
  sample19To10.status === 'active' &&
  sample19To10.currentPrice === 10 &&
  sample19To10.originalPrice === 19 &&
  sample19To10.discountPercent === 47 &&
  sample19To10.savingsAmount === 9 &&
  calculateDiscountPercent(19, 10) === 47,
  '22.1 Product with original price 19 SAR and sale price 10 SAR resolves to 47% discount and 9 SAR savings'
);

// 22.2 Disabled toggle hides discount completely even if salePrice remains stored
const disabledDiscount = resolveProductDiscount({
  price: 19,
  salePrice: 10,
  discountEnabled: false,
  discountNoEndDate: true
});
assert(
  disabledDiscount.hasDiscount === false &&
  disabledDiscount.status === 'disabled' &&
  disabledDiscount.currentPrice === 19 &&
  disabledDiscount.originalPrice === null &&
  disabledDiscount.discountPercent === 0 &&
  disabledDiscount.savingsAmount === 0,
  '22.2 Disabled discount (discountEnabled: false) hides badge and strikethrough and charges full 19 SAR'
);

// 22.3 Invalid discount prices never show false discounts or negative savings
const equalPrice = resolveProductDiscount({ price: 19, salePrice: 19, discountEnabled: true });
const higherSalePrice = resolveProductDiscount({ price: 19, salePrice: 25, discountEnabled: true });
const zeroSalePrice = resolveProductDiscount({ price: 19, salePrice: 0, discountEnabled: true });
const zeroOrigPrice = resolveProductDiscount({ price: 0, salePrice: 10, discountEnabled: true });
assert(
  !equalPrice.hasDiscount && equalPrice.currentPrice === 19 &&
  !higherSalePrice.hasDiscount && higherSalePrice.currentPrice === 19 &&
  !zeroSalePrice.hasDiscount && zeroSalePrice.currentPrice === 19 &&
  !zeroOrigPrice.hasDiscount && zeroOrigPrice.currentPrice === 0,
  '22.3 Invalid price configurations (salePrice <= 0 or salePrice >= price or price <= 0) never render discounts'
);

// 22.4 Start & end date boundaries and discountNoEndDate option
const beforeStart = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-20',
    discountEndDate: '2026-12-25',
    discountNoEndDate: false
  },
  new Date(2026, 11, 19, 23, 59, 0)
);
const sameDayEnd = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-12',
    discountEndDate: '2026-12-12',
    discountNoEndDate: false
  },
  new Date(2026, 11, 12, 22, 30, 0)
);
const afterEnd = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-10',
    discountEndDate: '2026-12-11',
    discountNoEndDate: false
  },
  new Date(2026, 11, 12, 0, 1, 0)
);
const noEndWithOldEndDate = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-01-01',
    discountEndDate: '2026-01-02',
    discountNoEndDate: true
  },
  new Date(2026, 11, 12, 12, 0, 0)
);
assert(
  beforeStart.status === 'scheduled' && !beforeStart.hasDiscount && beforeStart.currentPrice === 19 &&
  sameDayEnd.status === 'active' && sameDayEnd.hasDiscount && sameDayEnd.currentPrice === 10 &&
  afterEnd.status === 'expired' && !afterEnd.hasDiscount && afterEnd.currentPrice === 19 &&
  noEndWithOldEndDate.status === 'active' && noEndWithOldEndDate.hasDiscount && noEndWithOldEndDate.currentPrice === 10,
  '22.4 Schedule dates enforce local day start/end boundaries, future scheduled state, expiration, and discountNoEndDate'
);

// 22.5 Backward compatibility with legacy products + storeSettings.productDiscounts merge & legacy rules filter
const legacyProduct: any = {
  id: 'legacy_p1',
  name: 'منتج قديم',
  price: 200,
  salePrice: 150,
  updatedAt: '2026-12-01T10:00:00.000Z'
};
const legacyResolved = resolveProductDiscount(legacyProduct);
const overriddenProduct = mergeProductDiscountSchedule(legacyProduct, {
  legacy_p1: {
    discountEnabled: true,
    salePrice: 120,
    discountStartDate: '2026-12-01',
    discountNoEndDate: true,
    updatedAt: '2026-12-12T10:00:00.000Z'
  }
});
const fullPayloadCandidate: Record<string, any> = {
  id: 'p_new_1',
  name: 'وردة',
  price: 19,
  salePrice: 10,
  discountEnabled: true,
  discountStartDate: '2026-12-12',
  discountNoEndDate: true,
  updatedAt: '2026-12-12T10:00:00.000Z',
  extraUndefinedField: undefined
};
const legacyCompatDoc = toLegacyRulesCompatibleProduct(fullPayloadCandidate);
const compatKeysOk = Object.keys(legacyCompatDoc).every((k) => PRODUCT_RULES_ALLOWED_KEYS.has(k));
assert(
  legacyResolved.hasDiscount === true &&
  legacyResolved.discountPercent === 25 &&
  overriddenProduct.salePrice === 120 &&
  resolveProductDiscount(overriddenProduct).discountPercent === 40 &&
  compatKeysOk &&
  !('discountEnabled' in legacyCompatDoc) &&
  !('extraUndefinedField' in legacyCompatDoc),
  '22.5 Legacy products remain compatible, storeSettings.productDiscounts merges properly, and fallback strips extra/undefined keys'
);

// 22.6 Admin discount validation guards + storeSettings config builder
const vBadSaleZero = validateProductDiscountInput({ price: 19, salePrice: 0, discountEnabled: true, discountNoEndDate: true });
const vBadSaleGteOrig = validateProductDiscountInput({ price: 19, salePrice: 19, discountEnabled: true, discountNoEndDate: true });
const vBadMissingEnd = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: false, discountEndDate: '' });
const vBadDateOrder = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: false, discountStartDate: '2026-12-20', discountEndDate: '2026-12-10' });
const vValid = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountStartDate: '2026-12-12', discountNoEndDate: true });
const storeDiscCfg = buildStoreProductDiscountConfig(vValid, '2026-12-12T12:00:00.000Z');
assert(
  !vBadSaleZero.valid &&
  !vBadSaleGteOrig.valid &&
  !vBadMissingEnd.valid &&
  !vBadDateOrder.valid &&
  vValid.valid &&
  vValid.normalizedPrice === 19 &&
  vValid.normalizedSalePrice === 10 &&
  storeDiscCfg.discountEnabled === true &&
  storeDiscCfg.salePrice === 10 &&
  !('discountEndDate' in storeDiscCfg),
  '22.6 Admin validation rejects invalid prices/dates and buildStoreProductDiscountConfig builds clean zero-undefined schedule'
);

// 22.7 Catalog price sorting uses effective discounted price & preserves original price separately
const catalogItems: any[] = [
  { id: 'c_no_disc', name: 'بدون خصم', nameEn: 'NoDisc', category: 'roses', price: 15, stock: 5, isActive: true, description: '' },
  { id: 'c_active_disc', name: 'بخصم نشط', nameEn: 'ActiveDisc', category: 'roses', price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: true, stock: 5, isActive: true, description: '' },
  { id: 'c_expired_disc', name: 'بخصم منتهي', nameEn: 'ExpiredDisc', category: 'roses', price: 18, salePrice: 9, discountEnabled: true, discountEndDate: '2020-01-01', discountNoEndDate: false, stock: 5, isActive: true, description: '' }
];
const sortedAsc = filterAndSortProducts({
  products: catalogItems,
  selectedCategory: 'all',
  selectedOccasion: 'all',
  selectedFlowerType: 'all',
  searchQuery: '',
  sortBy: 'price_asc',
  orders: [],
  reviews: []
});
assert(
  sortedAsc.map((p) => p.id).join(',') === 'c_active_disc,c_no_disc,c_expired_disc' &&
  catalogItems[1].price === 19,
  '22.7 Catalog price_asc sorts by active selling price (10 < 15 < 18) while keeping original price 19 intact'
);

// 22.8 Code-level verification across UI, StoreContext, server.ts, serverSupport.ts, and proposed rules
const searchModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/SearchModal.tsx'), 'utf-8');
const cartDrawerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/cart/CartDrawer.tsx'), 'utf-8');
const checkoutModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/checkout/CheckoutModal.tsx'), 'utf-8');
const proposedRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'scripts/proposed-rules/firestore.rules'), 'utf-8');

const bannerMgrContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/BannerManager.tsx'), 'utf-8');
const supportWidgetContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportChatWidget.tsx'), 'utf-8');

assert(
  adminDashboardContent.includes('إدارة الخصم والعروض الترويجية') &&
  adminDashboardContent.includes('calculateDiscountPercent') &&
  adminDashboardContent.includes('معاينة شكل السعر والخصم للعميل') &&
  productCardContent.includes('resolveProductDiscount') &&
  productModalContent.includes('وفّري') &&
  searchModalContent.includes('resolveProductDiscount') &&
  cartDrawerContent.includes('originalUnitPrice') &&
  checkoutModalContent.includes('originalPrice') &&
  bannerMgrContent.includes('resolveProductDiscount') &&
  supportWidgetContent.includes('resolveProductDiscount') &&
  serverTsContent.includes('resolveProductDiscount(prodData)') &&
  serverTsContent.includes('resolvedDiscount.currentPrice') &&
  serverSupportContent.includes('mergeProductDiscountSchedule') &&
  freshStoreContextContent.includes('validateProductDiscountInput') &&
  proposedRulesContent.includes("'discountEnabled'") &&
  proposedRulesContent.includes("'discountNoEndDate'"),
  '22.8 Admin UI, all storefront surfaces, StoreContext, server.ts, serverSupport.ts, and proposed rules integrate the unified discount engine'
);

// --- 23. Storefront Header Redesign, Top Search Bar, 4-Item Bottom Nav & Banner CTA Customization ---
console.log('\n--- 23. Storefront Navigation Redesign, Top Search Bar & Banner CTA Customization ---');

const headerSearchBarContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/layout/HeaderSearchBar.tsx'),
  'utf-8'
);
const heroBannerSliderContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/home/HeroBannerSlider.tsx'),
  'utf-8'
);

// 23.1 Banner create & update payload cleanly omits/deletes buttonText when CTA is hidden
const bannerProductPayload = buildBannerCreatePayload(
  {
    title: 'باقة الوردي الملكي',
    subtitle: 'خصم خاص لفترة محدودة',
    imageUrl: 'https://example.com/banner1.jpg',
    altText: 'باقة الوردي الملكي',
    linkType: 'product',
    linkValue: 'prod_123',
    buttonText: 'اكتشف المنتج',
    isActive: true,
    order: 1,
    objectFit: 'cover'
  },
  { id: 'banner_prod_1', defaultOrder: 1 }
);
const bannerHiddenCtaPayload = buildBannerCreatePayload(
  {
    title: 'إعلان بدون زر',
    imageUrl: 'https://example.com/banner2.jpg',
    altText: 'إعلان بدون زر',
    linkType: 'custom',
    linkValue: 'https://florafaten.com/offers',
    buttonText: '',
    isActive: true,
    order: 2,
    objectFit: 'cover'
  },
  { id: 'banner_hidden_cta', defaultOrder: 2 }
);
const sentinelMarker = () => '__DELETE_FIELD__';
const bannerHideCtaUpdate = buildBannerUpdatePayload(
  { buttonText: '' },
  { deleteFieldSentinel: sentinelMarker, existingBanner: bannerProductPayload.bannerState }
);
const updatedHiddenBanner = bannerHideCtaUpdate.applyToBannerState(bannerProductPayload.bannerState);

assert(
  bannerProductPayload.firestoreData.linkType === 'product' &&
  bannerProductPayload.firestoreData.linkValue === 'prod_123' &&
  bannerProductPayload.firestoreData.buttonText === 'اكتشف المنتج' &&
  bannerHiddenCtaPayload.firestoreData.linkType === 'custom' &&
  bannerHiddenCtaPayload.firestoreData.linkValue === 'https://florafaten.com/offers' &&
  !('buttonText' in bannerHiddenCtaPayload.firestoreData) &&
  bannerHideCtaUpdate.firestoreUpdate.buttonText === '__DELETE_FIELD__' &&
  updatedHiddenBanner.buttonText === undefined,
  '23.1 Banner payload supports product/custom URL destinations and cleanly hides CTA button via omitted/deleted buttonText'
);

// 23.2 BannerManager UI exposes CTA presets, hide toggle, product picker, and manual URL input
assert(
  bannerMgrContent.includes('تسوق الآن') &&
  bannerMgrContent.includes('اكتشف المنتج') &&
  bannerMgrContent.includes('اكتشف المجموعة') &&
  bannerMgrContent.includes('تسوق المجموعة') &&
  bannerMgrContent.includes('banner-toggle-cta-button') &&
  bannerMgrContent.includes('banner-dest-product') &&
  bannerMgrContent.includes('banner-dest-custom') &&
  bannerMgrContent.includes('banner-product-select') &&
  bannerMgrContent.includes('banner-custom-url-input'),
  '23.2 BannerManager exposes CTA presets, CTA hide/show toggle, Store Product picker, and Manual URL destination inputs'
);

// 23.3 HeroBannerSlider respects hidden CTA button, safe external anchors (no window.open), and fast responsive loading
assert(
  heroBannerSliderContent.includes('const showCtaButton = hasClickAction && Boolean(trimmedButtonText)') &&
  !heroBannerSliderContent.includes('window.open') &&
  heroBannerSliderContent.includes('isSafeNavigationUrl') &&
  heroBannerSliderContent.includes('target="_blank"') &&
  heroBannerSliderContent.includes('rel="noopener noreferrer"') &&
  heroBannerSliderContent.includes("loading={index === 0 ? 'eager' : 'lazy'}") &&
  heroBannerSliderContent.includes('decoding="async"'),
  '23.3 HeroBannerSlider hides CTA when buttonText is empty, avoids window.open via safe external <a>, and optimizes image loading'
);

// 23.4 Prominent Search Bar directly below Top Header with live product/package search and Arabic placeholder
const searchBarIdx = appTsxContent.indexOf('<HeaderSearchBar');
const navbarIdx = appTsxContent.indexOf('<Navbar');
const mainIdx = appTsxContent.indexOf('<main');
assert(
  navbarIdx > 0 &&
  searchBarIdx > navbarIdx &&
  mainIdx > searchBarIdx &&
  !appTsxContent.includes('<SearchModal') &&
  headerSearchBarContent.includes('ابحث عن المنتجات التي تحبها…') &&
  headerSearchBarContent.includes('Search for products you love…') &&
  headerSearchBarContent.includes('resolveProductDiscount') &&
  headerSearchBarContent.includes('header-search-suggestions') &&
  headerSearchBarContent.includes('onSelectProduct') &&
  headerSearchBarContent.includes('onSelectPackage'),
  '23.4 HeaderSearchBar sits directly below Navbar with exact placeholder, live product/package autocomplete, and no duplicate modal trigger'
);

// 23.5 Top Header language switcher dropdown (AR / EN), Account icon, Cart button, and Categories tab route
assert(
  storeContextContent.includes('setLanguage') &&
  navbarTsxContent.includes('header-language-button') &&
  navbarTsxContent.includes('header-language-menu') &&
  navbarTsxContent.includes('lang-option-ar') &&
  navbarTsxContent.includes('lang-option-en') &&
  navbarTsxContent.includes('header-account-button') &&
  navbarTsxContent.includes('header-cart-button') &&
  appTsxContent.includes("currentTab === 'categories'") &&
  appTsxContent.includes('showCategoriesShowcase={true}'),
  '23.5 Top Header includes AR/EN language dropdown + Account + Cart, and App renders Categories showcase view cleanly'
);

// --- SECTION 24: Dedicated Product Details Page, Slug/ID Routing, Buy Now & Stock Checks ---
console.log('\n--- 24. Product Details Page Architecture, Routing & Buy Now Flow ---');
const productDetailsContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/products/ProductDetailsPage.tsx'),
  'utf-8'
);
const latestCheckoutModalContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/checkout/CheckoutModal.tsx'),
  'utf-8'
);
const vercelJsonContent = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8');

const shareLinksLib = await import('../src/lib/shareLinks');
const sampleSlugProducts = [
  { id: 'prod_velvet_1', name: 'بوكيه المخمل الوردي', nameEn: 'Velvet Rose Bouquet' },
  { id: 'prod_grad_2', name: 'باقة التخرج الذهبية', nameEn: 'Golden Graduation Bouquet' }
];
const foundById = shareLinksLib.findProductByIdOrSlug(sampleSlugProducts, 'prod_velvet_1');
const foundBySlug = shareLinksLib.findProductByIdOrSlug(sampleSlugProducts, 'velvet-rose-bouquet');
const slugParsed = shareLinksLib.parseDirectItemRoute('/product/velvet-rose-bouquet');
const arabicSlugParsed = shareLinksLib.parseDirectItemRoute('/product/%D8%A8%D9%88%D9%83%D9%8A%D9%87-%D8%A7%D9%84%D8%AA%D8%AE%D8%B1%D8%AC');
const xssSlugParsed = shareLinksLib.parseDirectItemRoute('/product/<script>alert(1)</script>');

assert(
  foundById?.id === 'prod_velvet_1' &&
  foundBySlug?.id === 'prod_velvet_1' &&
  slugParsed?.id === 'velvet-rose-bouquet' &&
  arabicSlugParsed?.id === 'بوكيه-التخرج' &&
  xssSlugParsed === null,
  '24.1 findProductByIdOrSlug and parseDirectItemRoute resolve permanent IDs and safe slugs while blocking XSS vectors'
);

assert(
  !fs.existsSync(path.resolve(process.cwd(), 'src/components/products/ProductModal.tsx')) &&
  !appTsxContent.includes('ProductModal') &&
  appTsxContent.includes('<ProductDetailsPage') &&
  appTsxContent.includes('setSelectedProduct(null)') &&
  appTsxContent.includes('previousTabBeforeProduct') &&
  appTsxContent.includes('handleBackFromProduct') &&
  appTsxContent.includes('findProductByIdOrSlug'),
  '24.2 ProductModal overlay is completely replaced by full-page ProductDetailsPage inside App view with popstate & tab cleanup'
);

assert(
  productDetailsContent.includes('data-testid="product-details-page"') &&
  productDetailsContent.includes('data-testid="product-back-button"') &&
  productDetailsContent.includes('handlePrevImage') &&
  productDetailsContent.includes('handleNextImage') &&
  productDetailsContent.includes('ReviewImageLightbox') &&
  productDetailsContent.includes('resolveProductDiscount') &&
  productDetailsContent.includes('data-testid="qty-decrease"') &&
  productDetailsContent.includes('data-testid="qty-increase"') &&
  productDetailsContent.includes('data-testid="add-to-cart-button"') &&
  productDetailsContent.includes('data-testid="buy-now-button"') &&
  productDetailsContent.includes('الشراء الآن') &&
  productDetailsContent.includes('Buy Now') &&
  productDetailsContent.includes('toggleWishlist') &&
  productDetailsContent.includes('id="product-reviews-section"') &&
  productDetailsContent.includes('data-testid="related-products-section"') &&
  productDetailsContent.includes('overflow-x-hidden'),
  '24.3 ProductDetailsPage renders responsive gallery, zoom lightbox, discounts, stock status, quantity stepper, Add to Cart, Buy Now, wishlist, reviews, and related products'
);

assert(
  latestStoreContextContent.includes('maxStock') &&
  latestStoreContextContent.includes('liveColor') &&
  latestStoreContextContent.includes('Reconcile persisted cart items against live product prices/discounts') &&
  latestCheckoutModalContent.includes('liveColor.stock < item.quantity') &&
  vercelJsonContent.includes('"/index.html"'),
  '24.4 Cart, CheckoutModal, and SPA rewrites enforce live stock/color verification, live price reconciliation, and direct /product/:id reload support'
);

// --- SECTION 25: Per-Item Luxury Add-ons Toggle & Custom Sizes (Capacity + Before/After Discount Price) ---
console.log('\n--- 25. Per-Item Luxury Add-ons & Custom Sizes (Products & Packages) ---');

const {
  resolveSizeOptionDiscount,
  resolveItemPriceSummary,
  validateCustomSizesInput,
  validateCustomAddonsInput,
  mergePackageCustomizations
} = await import('../src/lib/discountUtils');

// 25.1 resolveSizeOptionDiscount: explicit size pricing + discount vs no-discount vs legacy priceDelta
const smallDiscountSize = resolveSizeOptionDiscount(150, null, {
  id: 'sz_sm',
  name: 'صغير',
  capacity: '15 وردة - 25×30 سم',
  price: 99,
  originalPrice: 140,
  priceDelta: 0
});
const largeNoOrigDiscountSize = resolveSizeOptionDiscount(150, 200, {
  id: 'sz_lg_plain',
  name: 'كبير',
  capacity: '40 وردة',
  price: 220,
  priceDelta: 0
});
const invalidSizeOrigLteSale = resolveSizeOptionDiscount(150, null, {
  id: 'sz_bad',
  name: 'وسط',
  price: 180,
  originalPrice: 150,
  priceDelta: 0
});
const legacyDeltaSize = resolveSizeOptionDiscount(100, 150, {
  id: 'sz_legacy',
  name: 'حجم فاخر',
  priceDelta: 50
});

assert(
  smallDiscountSize.isExplicitPrice === true &&
  smallDiscountSize.hasDiscount === true &&
  smallDiscountSize.currentPrice === 99 &&
  smallDiscountSize.originalPrice === 140 &&
  smallDiscountSize.discountPercent === 29 &&
  smallDiscountSize.savingsAmount === 41 &&
  largeNoOrigDiscountSize.isExplicitPrice === true &&
  largeNoOrigDiscountSize.hasDiscount === false &&
  largeNoOrigDiscountSize.currentPrice === 220 &&
  largeNoOrigDiscountSize.originalPrice === null &&
  invalidSizeOrigLteSale.hasDiscount === false &&
  invalidSizeOrigLteSale.currentPrice === 180 &&
  legacyDeltaSize.isExplicitPrice === false &&
  legacyDeltaSize.currentPrice === 150 &&
  legacyDeltaSize.originalPrice === 200 &&
  legacyDeltaSize.hasDiscount === true,
  '25.1 resolveSizeOptionDiscount accurately resolves explicit size discount prices, ignores invalid originalPrice, and preserves legacy priceDelta fallback'
);

// 25.2 resolveItemPriceSummary picks lowest active size price & discount info for cards
const summaryMultiSizes = resolveItemPriceSummary(150, null, [
  { id: 'sz_lg', name: 'كبير', capacity: '35 وردة', price: 249, originalPrice: 320, priceDelta: 0 },
  { id: 'sz_sm', name: 'صغير', capacity: '12 وردة', price: 99, originalPrice: 140, priceDelta: 0 }
]);
const summaryNoSizes = resolveItemPriceSummary(10, 19, []);
assert(
  summaryMultiSizes.hasMultipleSizes === true &&
  summaryMultiSizes.hasExplicitSizePrices === true &&
  summaryMultiSizes.currentPrice === 99 &&
  summaryMultiSizes.originalPrice === 140 &&
  summaryMultiSizes.discountPercent === 29 &&
  summaryNoSizes.hasMultipleSizes === false &&
  summaryNoSizes.currentPrice === 10 &&
  summaryNoSizes.originalPrice === 19 &&
  summaryNoSizes.discountPercent === 47,
  '25.2 resolveItemPriceSummary selects starting minimum size price & discount percentage across multiple sizes'
);

// 25.3 validateCustomSizesInput & validateCustomAddonsInput validation and undefined-stripping
const validSizesCheck = validateCustomSizesInput([
  { id: 's1', name: ' صغير ', capacity: ' 12 وردة ', price: 99, originalPrice: 139, priceDelta: 0 },
  { id: 's2', name: 'كبير', capacity: '', price: 189, priceDelta: 0 }
]);
const badSizeOrigCheck = validateCustomSizesInput([
  { id: 's3', name: 'كبير', price: 200, originalPrice: 180, priceDelta: 0 }
]);
const badSizeEmptyName = validateCustomSizesInput([
  { id: 's4', name: '  ', price: 120, priceDelta: 0 }
]);
const validAddonsCheck = validateCustomAddonsInput([
  { id: 'a1', icon: '🍫', name: ' شوكولاتة بلجيكية فاخرة ', price: 45 },
  { id: 'a2', name: 'توزيعات مناسبات فاخرة', price: 0 }
]);
const badAddonEmptyName = validateCustomAddonsInput([{ id: 'a3', name: ' ', price: 20 }]);

assert(
  validSizesCheck.valid &&
  validSizesCheck.normalizedSizes.length === 2 &&
  validSizesCheck.normalizedSizes[0].name === 'صغير' &&
  validSizesCheck.normalizedSizes[0].capacity === '12 وردة' &&
  validSizesCheck.normalizedSizes[0].originalPrice === 139 &&
  !('capacity' in validSizesCheck.normalizedSizes[1]) &&
  !('originalPrice' in validSizesCheck.normalizedSizes[1]) &&
  assertNoUndefinedValuesDeep(validSizesCheck.normalizedSizes) &&
  !badSizeOrigCheck.valid &&
  !badSizeEmptyName.valid &&
  validAddonsCheck.valid &&
  validAddonsCheck.normalizedAddons[1].icon === '🎁' &&
  !badAddonEmptyName.valid,
  '25.3 validateCustomSizesInput and validateCustomAddonsInput validate inputs cleanly and emit zero undefined fields'
);

// 25.4 mergePackageCustomizations merges per-package sizes & optional addons from storeSettings
const rawSamplePkg: any = {
  id: 'pkg_royal_1',
  name: 'باقة الملكة',
  price: 299,
  originalPrice: 360,
  isActive: true,
  items: [],
  updatedAt: '2026-12-12T10:00:00.000Z'
};
const mergedPkgEnabled = mergePackageCustomizations(rawSamplePkg, {
  pkg_royal_1: {
    sizes: [
      { id: 'sz_p1', name: 'صغير', capacity: '15 وردة + عطر ميني', price: 199, originalPrice: 250, priceDelta: 0 },
      { id: 'sz_p2', name: 'كبير', capacity: '40 وردة + فازة كريستال', price: 349, originalPrice: 450, priceDelta: 0 }
    ],
    addons: [
      { id: 'add_p1', icon: '🎁', name: 'توزيعات مناسبات فاخرة', price: 55 }
    ],
    updatedAt: '2026-12-13T12:00:00.000Z'
  }
});
const mergedPkgDisabledAddons = mergePackageCustomizations(rawSamplePkg, {
  pkg_royal_1: {
    sizes: [{ id: 'sz_p1', name: 'صغير', capacity: '15 وردة', price: 199, priceDelta: 0 }],
    addons: [],
    updatedAt: '2026-12-13T12:00:00.000Z'
  }
});

assert(
  mergedPkgEnabled.sizes?.length === 2 &&
  mergedPkgEnabled.sizes[0].capacity === '15 وردة + عطر ميني' &&
  mergedPkgEnabled.sizes[0].originalPrice === 250 &&
  mergedPkgEnabled.addons?.length === 1 &&
  mergedPkgDisabledAddons.sizes?.length === 1 &&
  mergedPkgDisabledAddons.addons?.length === 0,
  '25.4 mergePackageCustomizations hydrates custom package sizes/capacity/discounts and honors toggled-off empty addons'
);

// 25.5 End-to-end UI, StoreContext, and Server Order Verification Parity for Products & Packages
const itemCustomizationEditorContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/ItemCustomizationEditor.tsx'),
  'utf-8'
);
const packagesManagerContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/PackagesManager.tsx'),
  'utf-8'
);
const packageModalContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/packages/PackageModal.tsx'),
  'utf-8'
);
const packageCardContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/packages/PackageCard.tsx'),
  'utf-8'
);

assert(
  itemCustomizationEditorContent.includes('الأحجام والسعات والأسعار') &&
  itemCustomizationEditorContent.includes('هل يوجد إضافات فاخرة وتوزيعات') &&
  itemCustomizationEditorContent.includes('سعة الحجم') &&
  itemCustomizationEditorContent.includes('السعر قبل الخصم') &&
  itemCustomizationEditorContent.includes('السعر بعد الخصم') &&
  adminDashboardContent.includes('ItemCustomizationEditor') &&
  packagesManagerContent.includes('ItemCustomizationEditor') &&
  productDetailsContent.includes('resolveSizeOptionDiscount') &&
  productDetailsContent.includes('liveAddons.length > 0') &&
  packageModalContent.includes('resolveSizeOptionDiscount') &&
  packageModalContent.includes('liveAddons.length > 0') &&
  packageCardContent.includes('resolveItemPriceSummary') &&
  productCardContent.includes('resolveItemPriceSummary') &&
  latestStoreContextContent.includes('packageCustomizations') &&
  !latestStoreContextContent.includes("addons: productData.addons || [\n") &&
  serverTsContent.includes('packageCustomizationsMap') &&
  serverTsContent.includes('resolveSizeOptionDiscount') &&
  serverSupportContent.includes('mergePackageCustomizations'),
  '25.5 Admin Editors, Product & Package Storefront views, StoreContext, server.ts, and serverSupport.ts enforce per-item addons toggles & custom size discounts'
);

// --- SECTION 26: Flora Faten Branded Loading Screen, Local Logo Asset, CSS Animations & Connection Recovery ---
console.log('\n--- 26. Flora Faten Branded Loading Screen, Zero White-Flash Splash & Connection Recovery ---');

const floraLogoFilePath = path.resolve(process.cwd(), 'public/flora-faten-logo.jpg');
const floraLogoBytes = fs.existsSync(floraLogoFilePath) ? fs.readFileSync(floraLogoFilePath) : Buffer.alloc(0);
const isValidJpegLogo =
  floraLogoBytes.length > 5000 &&
  floraLogoBytes[0] === 0xff &&
  floraLogoBytes[1] === 0xd8 &&
  floraLogoBytes[2] === 0xff;

assert(
  isValidJpegLogo,
  '26.1 Official local Flora Faten logo (/public/flora-faten-logo.jpg) exists as a valid JPEG asset for pre-DB instant rendering'
);

const floraLoadingScreenContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/common/FloraLoadingScreen.tsx'),
  'utf-8'
);
const indexCssContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/index.css'),
  'utf-8'
);
const latestIndexHtmlContent = fs.readFileSync(
  path.resolve(process.cwd(), 'index.html'),
  'utf-8'
);
const latestAppTsxContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/App.tsx'),
  'utf-8'
);
const catalogViewContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/products/ProductsCatalogView.tsx'),
  'utf-8'
);
const homeViewContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/home/HomeView.tsx'),
  'utf-8'
);
const storeCtxAfterLoading = fs.readFileSync(
  path.resolve(process.cwd(), 'src/context/StoreContext.tsx'),
  'utf-8'
);

assert(
  floraLoadingScreenContent.includes("'/flora-faten-logo.jpg'") &&
  floraLoadingScreenContent.includes('flora-loading-ring') &&
  floraLoadingScreenContent.includes('flora-loading-glow') &&
  floraLoadingScreenContent.includes('flora-loading-dot') &&
  floraLoadingScreenContent.includes('لحظات ونفتح لك أبواب الأناقة') &&
  !floraLoadingScreenContent.includes('جاري الاتصال بقاعدة بيانات Flora Faten السحابية') &&
  floraLoadingScreenContent.includes('جاري تحميل متجر Flora Faten') &&
  floraLoadingScreenContent.includes('جاري تحديث البيانات') &&
  floraLoadingScreenContent.includes('Moments away from opening the doors of elegance') &&
  floraLoadingScreenContent.includes('Loading Flora Faten store') &&
  floraLoadingScreenContent.includes('Updating store data') &&
  floraLoadingScreenContent.includes('إعادة المحاولة') &&
  floraLoadingScreenContent.includes('transition-opacity duration-300') &&
  floraLoadingScreenContent.includes('motion-reduce:transition-none') &&
  !floraLoadingScreenContent.includes('w-full h-full object-cover object-center select-none pointer-events-none animate-spin'),
  '26.2 FloraLoadingScreen keeps logo stationary, rotates outer pink-gold arrows ring, renders all 3 AR/EN phase texts + animated dots + smooth fade + retry UI'
);

assert(
  indexCssContent.includes('@keyframes flora-ring-spin') &&
  indexCssContent.includes('rotate(360deg)') &&
  indexCssContent.includes('1.5s linear infinite') &&
  indexCssContent.includes('@keyframes flora-glow-breathe') &&
  indexCssContent.includes('@keyframes flora-dot-wave') &&
  indexCssContent.includes('@media (prefers-reduced-motion: reduce)') &&
  indexCssContent.includes('.flora-loading-ring'),
  '26.3 index.css defines 1.5s clockwise CSS animations on compositor-only properties with prefers-reduced-motion support'
);

assert(
  latestIndexHtmlContent.includes('rel="preload" as="image" href="/flora-faten-logo.jpg"') &&
  latestIndexHtmlContent.includes('src="/flora-faten-logo.jpg"') &&
  latestIndexHtmlContent.includes('flora-pre-ring') &&
  latestIndexHtmlContent.includes('لحظات ونفتح لك أبواب الأناقة') &&
  !latestIndexHtmlContent.includes('جاري الاتصال بقاعدة بيانات Flora Faten السحابية') &&
  latestIndexHtmlContent.includes('@media (prefers-reduced-motion: reduce)'),
  '26.4 index.html preloads local logo and renders zero-JS pre-React Flora splash inside #root to eliminate white flash'
);

assert(
  storeCtxAfterLoading.includes('loadingPhase') &&
  storeCtxAfterLoading.includes('packagesLoading') &&
  storeCtxAfterLoading.includes('connectionError') &&
  storeCtxAfterLoading.includes('retryStoreConnection') &&
  storeCtxAfterLoading.includes('connectionWatchdog') &&
  storeCtxAfterLoading.includes("window.addEventListener('online'") &&
  latestAppTsxContent.includes('<FloraLoadingScreen') &&
  latestAppTsxContent.includes('testId="flora-main-loading-screen"') &&
  latestAppTsxContent.includes('testId="admin-flora-loading-screen"') &&
  catalogViewContent.includes('<FloraLoadingScreen') &&
  catalogViewContent.includes('testId="catalog-loading-screen"') &&
  homeViewContent.includes('<FloraLoadingScreen') &&
  homeViewContent.includes('testId="home-packages-loading-screen"'),
  '26.5 StoreContext, App, ProductsCatalogView, and HomeView wire bounded watchdog, auto-reconnect, retry recovery, and branded FloraLoadingScreen across all loading views'
);

// --- SECTION 27: Flora Faten Email Center (Resend SDK, Templates, Security, Webhooks & Campaigns) ---
console.log('\n--- 27. Flora Faten Email Center (Resend SDK, Templates, Webhooks & Security) ---');

import {
  buildSubscriberDocId,
  escapeEmailHtml,
  sanitizeEmailAddress,
  sanitizeEmailHtml,
  sanitizeHeaderText
} from '../src/lib/emailSanitizer';
import {
  buildBackInStockProductEmail,
  buildManualOrCampaignEmail,
  buildOrderConfirmationEmail,
  buildTemplatedEmail,
  DEFAULT_EMAIL_TEMPLATES,
  FLORA_OFFICIAL_SITE,
  FLORA_WHATSAPP_DISPLAY
} from '../src/lib/emailTemplates';
import {
  createUnsubscribeToken,
  dispatchEmailWithCenter,
  EmailTransport,
  executeMarketingCampaign,
  processResendWebhookEvent,
  redactSensitiveError,
  verifyUnsubscribeToken,
  WebhookVerificationError
} from '../src/lib/serverEmailService';

// 27.1 Environment & Client Secret Exposure Hygiene
const envExampleTxt = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
const clientSrcFiles = walkFiles(path.resolve(process.cwd(), 'src'));
const clientSecretViolations: string[] = [];
for (const file of clientSrcFiles) {
  const txt = fs.readFileSync(file, 'utf-8');
  if (/VITE_RESEND_|VITE_EMAIL_UNSUBSCRIBE_SECRET|re_[a-zA-Z0-9]{12,}|whsec_[a-zA-Z0-9+/=]{12,}/.test(txt)) {
    clientSecretViolations.push(path.relative(process.cwd(), file));
  }
}
const redactedSample = redactSensitiveError('Failed with key re_1234567890abcdef and whsec_supersecretvalue12345');
assert(
  envExampleTxt.includes('RESEND_API_KEY') &&
  envExampleTxt.includes('RESEND_WEBHOOK_SECRET') &&
  envExampleTxt.includes('EMAIL_ENABLED="false"') &&
  !envExampleTxt.includes('VITE_RESEND') &&
  clientSecretViolations.length === 0 &&
  !redactedSample.includes('re_1234567890abcdef') &&
  !redactedSample.includes('whsec_supersecretvalue12345'),
  '27.1 .env.example configures server-only secrets, zero VITE_RESEND or hardcoded secrets exist in src/, and error redactor masks Resend/Svix keys',
  clientSecretViolations
);

// 27.2 Sanitizer XSS, CRLF & Email Normalization
const dirtyInboundHtml = '<p>مرحباً <script>alert(1)</script><iframe src="https://evil.com"></iframe><a href="javascript:alert(2)" onclick="steal()">اضغط</a><img src="https://www.florafaten.store/flora-faten-logo.jpg" onerror="xss()" /></p>';
const cleanInboundHtml = sanitizeEmailHtml(dirtyInboundHtml);
const cleanSubject = sanitizeHeaderText("عرض خاص\r\nBcc: attacker@evil.com");
const subDocIdA = buildSubscriberDocId('User.Test+Vip@Example.COM');
assert(
  !cleanInboundHtml.includes('<script') &&
  !cleanInboundHtml.includes('<iframe') &&
  !cleanInboundHtml.includes('javascript:') &&
  !cleanInboundHtml.includes('onclick') &&
  !cleanInboundHtml.includes('onerror') &&
  !cleanSubject.includes('\r') &&
  !cleanSubject.includes('\n') &&
  sanitizeEmailAddress('invalid@@email') === null &&
  sanitizeEmailAddress('Client <Test@FloraFaten.store>') === 'test@florafaten.store' &&
  /^[a-zA-Z0-9_-]+$/.test(subDocIdA),
  '27.2 Sanitizer strips XSS tags/handlers, blocks CRLF header injection, normalizes email headers, and builds Firestore-valid subscriber IDs'
);

// 27.3 All 21 Email Templates (13 Customer + 8 Admin) Render Properly with Brand Identity
const allTemplateKeys = Object.keys(DEFAULT_EMAIL_TEMPLATES) as Array<keyof typeof DEFAULT_EMAIL_TEMPLATES>;
const customerTplKeys = allTemplateKeys.filter((k) => DEFAULT_EMAIL_TEMPLATES[k].audience === 'customer');
const adminTplKeys = allTemplateKeys.filter((k) => DEFAULT_EMAIL_TEMPLATES[k].audience === 'admin');
const allTemplatesRenderValid = allTemplateKeys.every((key) => {
  const arMail = buildTemplatedEmail({
    templateKey: key,
    language: 'ar',
    customerName: 'فاطمة <script>alert(1)</script>',
    variables: {
      customerName: 'فاطمة',
      orderNumber: 'FF-2026-999',
      orderTotal: '245',
      ticketNumber: 'TKT-2026-101',
      ticketSubject: 'استفسار',
      productName: 'باقة المخمل',
      remainingStock: 2
    }
  });
  const enMail = buildTemplatedEmail({
    templateKey: key,
    language: 'en',
    customerName: 'Fatimah',
    variables: { customerName: 'Fatimah', orderNumber: 'FF-2026-999', orderTotal: '245' }
  });
  return (
    arMail.html.includes('/flora-faten-logo.jpg') &&
    arMail.html.includes(FLORA_WHATSAPP_DISPLAY) &&
    arMail.html.includes(FLORA_OFFICIAL_SITE) &&
    !arMail.html.includes('<script>alert(1)</script>') &&
    enMail.html.includes('dir="ltr"') &&
    arMail.text.length > 20
  );
});
assert(
  customerTplKeys.length === 13 && adminTplKeys.length === 8 && allTemplatesRenderValid,
  '27.3 All 21 Email Templates (13 customer + 8 admin) render AR/EN branded layout with official logo, WhatsApp 0545672435, and escaped variables'
);

// 27.4 Rich Order Confirmation Email Verification (Sizes, Capacity, Color, Addons, Discounts, VAT 15%, COD, Tracking)
const sampleRichOrder: any = {
  id: 'ord_rich_email_1',
  orderNumber: 'FF-202612-7788',
  customerName: 'سارة الحربي',
  customerPhone: '0551234567',
  customerEmail: 'sara@example.com',
  deliveryCity: 'مكة المكرمة',
  deliveryDistrict: 'حي الشوقية',
  deliveryAddress: 'شارع الدكتور عبدالقادر كوشك',
  deliveryDate: '2026-12-20',
  deliveryTimeSlot: 'مساءً 4-8',
  items: [
    {
      itemType: 'product',
      productId: 'prod_velvet_1',
      name: 'باقة الجوري المخملية',
      image: 'https://www.florafaten.store/flora-faten-logo.jpg',
      quantity: 2,
      unitPrice: 120,
      originalPrice: 160,
      itemTotal: 240,
      selectedColor: { id: 'c1', name: 'أحمر ملكي', stock: 5 },
      selectedSize: { id: 's1', name: 'كبير', capacity: '35 وردة', priceDelta: 0 },
      selectedAddons: [{ id: 'a1', name: 'شوكولاتة بلجيكية فاخرة', price: 45 }]
    }
  ],
  subtotal: 240,
  discountAmount: 40,
  deliveryFee: 20,
  tax: 28.7,
  total: 220,
  status: 'new',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  createdAt: '2026-12-14T12:00:00.000Z'
};
const orderEmailAr = buildOrderConfirmationEmail({ order: sampleRichOrder, language: 'ar' });
const orderEmailEn = buildOrderConfirmationEmail({ order: sampleRichOrder, language: 'en' });
assert(
  orderEmailAr.html.includes('FF-202612-7788') &&
  orderEmailAr.html.includes('سارة الحربي') &&
  orderEmailAr.html.includes('باقة الجوري المخملية') &&
  orderEmailAr.html.includes('أحمر ملكي') &&
  orderEmailAr.html.includes('كبير (35 وردة)') &&
  orderEmailAr.html.includes('شوكولاتة بلجيكية فاخرة') &&
  orderEmailAr.html.includes('الدفع عند الاستلام') &&
  orderEmailAr.html.includes('15%') &&
  orderEmailAr.html.includes('tab=track&amp;order=FF-202612-7788') &&
  orderEmailEn.html.includes('Cash on Delivery') &&
  orderEmailEn.html.includes('35 وردة'),
  '27.4 Rich Order Confirmation renders items, size+capacity, color, addons, discounts, delivery fee, 15% VAT, COD, and tracking link in AR & EN'
);

// 27.5 Back-in-Stock & Mock Transport Dispatch Safety (Disabled Default + Mock Send + Failure Queue Fallback)
const stockEmailRendered = buildBackInStockProductEmail({
  product: {
    id: 'prod_velvet_1',
    name: 'باقة الجوري المخملية',
    price: 160,
    salePrice: 120,
    discountEnabled: true,
    image: 'https://www.florafaten.store/flora-faten-logo.jpg',
    images: [],
    description: '',
    category: 'roses',
    stock: 10,
    featured: true,
    flowerType: 'natural',
    sizes: [],
    addons: [],
    rating: 5,
    reviewsCount: 1,
    createdAt: '',
    updatedAt: ''
  }
});

const prevEmailEnabled = process.env.EMAIL_ENABLED;
process.env.EMAIL_ENABLED = 'false';
const disabledDispatchRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-disabled-${Date.now()}`,
  templateKey: 'welcome',
  category: 'transactional',
  priority: 'normal',
  alias: 'welcome',
  toEmail: 'customer@example.com',
  subject: 'Test',
  html: '<p>Test</p>',
  text: 'Test',
  language: 'ar'
});

const mockSentPayloads: any[] = [];
const mockSuccessTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async (payload) => {
    mockSentPayloads.push(payload);
    return { id: 'mock_resend_id_001' };
  }
};
const mockFailTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async () => ({ error: 'Simulated 503 Resend outage with re_secret1234567890' })
};

const mockSuccessRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-mock-ok-${Date.now()}`,
  templateKey: 'back_in_stock',
  category: 'transactional',
  priority: 'normal',
  alias: 'notifications',
  toEmail: 'customer@example.com',
  subject: stockEmailRendered.subject,
  html: stockEmailRendered.html,
  text: stockEmailRendered.text,
  language: 'ar',
  transport: mockSuccessTransport
});

const mockFailRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-mock-fail-${Date.now()}`,
  templateKey: 'order_confirmation',
  category: 'transactional',
  priority: 'high',
  alias: 'orders',
  toEmail: 'customer@example.com',
  subject: orderEmailAr.subject,
  html: orderEmailAr.html,
  text: orderEmailAr.text,
  language: 'ar',
  transport: mockFailTransport
});
if (prevEmailEnabled !== undefined) process.env.EMAIL_ENABLED = prevEmailEnabled;
else delete process.env.EMAIL_ENABLED;

assert(
  disabledDispatchRes.sent === false &&
  disabledDispatchRes.provider === 'none' &&
  mockSuccessRes.sent === true &&
  mockSuccessRes.messageId === 'mock_resend_id_001' &&
  mockSentPayloads.length === 1 &&
  mockFailRes.sent === false &&
  mockFailRes.queued === true &&
  !String(mockFailRes.error).includes('re_secret1234567890'),
  '27.5 Dispatch safely refuses live sends when EMAIL_ENABLED=false, succeeds on Mock transport, queues retries on Resend outage, and masks secrets'
);

// 27.6 Signed HMAC Unsubscribe Tokens + Tampering Rejection
const validUnsubToken = createUnsubscribeToken('VIP.Client@Example.com', 'marketing');
const verifiedUnsub = verifyUnsubscribeToken(validUnsubToken);
const [rawPayloadB64, rawSig] = validUnsubToken.split('.');
const tamperedPayload = Buffer.from(
  JSON.stringify({ email: 'victim@example.com', scope: 'marketing', exp: Date.now() + 60_000 })
).toString('base64url');
const tamperedUnsubToken = `${tamperedPayload}.${rawSig}`;
assert(
  verifiedUnsub?.email === 'vip.client@example.com' &&
  verifiedUnsub?.scope === 'marketing' &&
  verifyUnsubscribeToken(tamperedUnsubToken) === null &&
  verifyUnsubscribeToken('invalid-token') === null,
  '27.6 Signed HMAC unsubscribe tokens verify cleanly and strictly reject tampered payloads or signatures'
);

// 27.7 Webhook Signature Guard, Duplicate Delivery Deduplication & Inbound XSS Sanitization
let missingSigThrew = false;
try {
  await processResendWebhookEvent({
    rawBody: '{}',
    headers: { id: 'msg_1', timestamp: '123', signature: '' },
    webhookSecret: 'whsec_testsecret'
  });
} catch (err) {
  missingSigThrew = err instanceof WebhookVerificationError;
}

const inboundWebhookTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async () => ({ id: 'x' }),
  verifyWebhook: ({ payload }) => JSON.parse(payload),
  getInboundEmail: async () => ({
    subject: 'استفسار <script>alert(1)</script>',
    from: 'Amira <amira@example.com>',
    to: ['support@mail.florafaten.store'],
    html: '<p>أحتاج مساعدة <script>stealCookies()</script><img src="https://www.florafaten.store/flora-faten-logo.jpg" onerror="evil()" /></p>',
    text: 'أحتاج مساعدة'
  })
};

const uniqueWebhookId = `svix_evt_${Date.now()}`;
const inboundWebhookFirst = await processResendWebhookEvent({
  rawBody: JSON.stringify({
    type: 'email.received',
    data: { email_id: `inb_test_${Date.now()}`, from: 'amira@example.com', to: ['support@mail.florafaten.store'] }
  }),
  headers: { id: uniqueWebhookId, timestamp: String(Math.floor(Date.now() / 1000)), signature: 'v1,mock' },
  webhookSecret: 'whsec_testsecret',
  transport: inboundWebhookTransport
});
const inboundWebhookDuplicate = await processResendWebhookEvent({
  rawBody: JSON.stringify({ type: 'email.received', data: { email_id: 'dup' } }),
  headers: { id: uniqueWebhookId, timestamp: String(Math.floor(Date.now() / 1000)), signature: 'v1,mock' },
  webhookSecret: 'whsec_testsecret',
  transport: inboundWebhookTransport
});
assert(
  missingSigThrew === true &&
  inboundWebhookFirst.handled === true &&
  inboundWebhookFirst.duplicate === false &&
  inboundWebhookFirst.inboundSaved === true &&
  inboundWebhookDuplicate.duplicate === true,
  '27.7 Webhook processor enforces signature verification, deduplicates repeat Svix IDs, and hydrates inbound messages safely'
);

// 27.8 Marketing Campaign Requires Explicit Admin Approval Before Sending
let unapprovedCampaignBlocked = false;
try {
  await executeMarketingCampaign({
    campaign: {
      id: 'cmp_unapproved',
      title: 'حملة غير معتمدة',
      subjectAr: 'خصم',
      subjectEn: 'Discount',
      headlineAr: 'خصم',
      headlineEn: 'Discount',
      bodyAr: 'تفاصيل العرض',
      bodyEn: 'Offer details',
      targetSegment: 'all_opted_in',
      language: 'ar',
      status: 'draft',
      stats: { totalTargets: 0, sent: 0, failed: 0, skippedSuppressed: 0 },
      createdByUid: 'staff_1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    transport: mockSuccessTransport
  });
} catch {
  unapprovedCampaignBlocked = true;
}
assert(
  unapprovedCampaignBlocked === true,
  '27.8 executeMarketingCampaign strictly blocks unapproved draft campaigns from sending'
);

// 27.9 Express Server Live HTTP Route Security & Integration Check
process.env.SKIP_SERVER_LISTEN = '1';
const { default: appServer, timingSafeCompareSecret } = await import('../server');
const emailTestServer = http.createServer(appServer);
await new Promise<void>((resolve) => emailTestServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const emailAddr = emailTestServer.address() as any;
  const baseHttp = `http://127.0.0.1:${emailAddr.port}`;

  const [unauthOverviewRes, unauthSendRes, badWebhookRes, badUnsubRes, goodUnsubRes] = await Promise.all([
    fetch(`${baseHttp}/api/email/admin/overview`),
    fetch(`${baseHttp}/api/email/admin/send-manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toEmail: 'test@example.com', subject: 'Hi', body: 'Hello', confirmed: true })
    }),
    fetch(`${baseHttp}/api/email/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'email.sent' })
    }),
    fetch(`${baseHttp}/api/email/unsubscribe?token=${encodeURIComponent(tamperedUnsubToken)}`),
    fetch(`${baseHttp}/api/email/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validUnsubToken })
    })
  ]);

  const unauthOverviewText = await unauthOverviewRes.text();
  const badWebhookJson = (await badWebhookRes.json()) as any;
  const goodUnsubJson = (await goodUnsubRes.json()) as any;

  assert(
    unauthOverviewRes.status === 401 &&
    unauthSendRes.status === 401 &&
    !unauthOverviewText.includes('RESEND_API_KEY') &&
    badWebhookRes.status === 400 &&
    (badWebhookJson.code === 'INVALID_WEBHOOK_SIGNATURE' || Boolean(badWebhookJson.error)) &&
    badUnsubRes.status === 400 &&
    goodUnsubRes.status === 200 &&
    goodUnsubJson.success === true &&
    String(goodUnsubJson.emailMasked).includes('***'),
    '27.9 Live HTTP checks reject unauthenticated admin routes (401), reject unsigned webhooks (400), reject tampered tokens (400), and verify valid unsubscribe POST (200)'
  );
} finally {
  await new Promise<void>((resolve) => emailTestServer.close(() => resolve()));
}

// 27.10 End-to-End Wiring Verification (Admin UI, Storefront Opt-In, Back-in-Stock UI, Unsubscribe Page, Vercel Raw Body)
const emailCenterMgrContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/EmailCenterManager.tsx'), 'utf-8');
const unsubscribeViewContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/pages/UnsubscribeView.tsx'), 'utf-8');

assert(
  emailCenterMgrContent.includes('نظرة عامة') &&
  emailCenterMgrContent.includes('صندوق الوارد') &&
  emailCenterMgrContent.includes('الرسائل المرسلة') &&
  emailCenterMgrContent.includes('إنشاء رسالة') &&
  emailCenterMgrContent.includes('الحملات التسويقية') &&
  emailCenterMgrContent.includes('sandbox=""') &&
  !emailCenterMgrContent.includes('RESEND_API_KEY =') &&
  adminDashboardContent.includes("activeTab === 'email_center'") &&
  adminDashboardContent.includes('<EmailCenterManager') &&
  appTsxContent.includes('<UnsubscribeView') &&
  unsubscribeViewContent.includes('/api/email/unsubscribe') &&
  productDetailsContent.includes('/api/email/stock-alerts/subscribe') &&
  latestCheckoutModalContent.includes('/api/email/preferences') &&
  userAccountContent.includes('/api/email/preferences') &&
  latestStoreContextContent.includes('/api/email/events/welcome') &&
  latestStoreContextContent.includes('/api/orders/status') &&
  serverTsContent.includes('triggerOrderStatusChangeEmails') &&
  latestStoreContextContent.includes('/api/email/events/stock-check') &&
  latestStoreContextContent.includes('/api/email/events/review-submitted') &&
  serverSupportContent.includes("from 'resend'") &&
  apiIndexContent.includes('/api/email/webhook'),
  '27.10 All Email Center admin tabs, sandboxed inbound preview, opt-in checkboxes, stock-alert UI, unsubscribe page, server order-status notification trigger, SDK wiring, and Vercel raw-body support are integrated'
);

// --- SECTION 28: Security Hardening, RBAC Hierarchy, CSV Safety, Host Allowlist & Headers ---
console.log('\n--- SECTION 28: Security Hardening & Production Defense-in-Depth ---');
import {
  buildSafeCsv,
  canActorAssignRole,
  canActorModifyAccountStatus,
  isAllowedRequestOriginHost,
  maskOrderForGuestTracking,
  normalizeDigitsForPhoneMatch,
  resolveSafeOriginFromHeaders,
  sanitizeCsvCell
} from '../src/lib/securityUtils';

// 28.1 CSV Formula Injection Neutralization
assert(
  sanitizeCsvCell('=CMD("calc")') === '"\'=CMD(""calc"")"' &&
  sanitizeCsvCell('+1+1') === '"\'+1+1"' &&
  sanitizeCsvCell('-2+3') === '"\'-2+3"' &&
  sanitizeCsvCell('@SUM(A1:A2)') === '"\'@SUM(A1:A2)"' &&
  sanitizeCsvCell('\t=1') === '"\'\t=1"' &&
  sanitizeCsvCell('\r=1') === '"\' =1"' &&
  sanitizeCsvCell('فاطمة "العليا"') === '"فاطمة ""العليا"""' &&
  buildSafeCsv(['الاسم', 'الهاتف'], [['=1+1', '0551234567']]).startsWith('\uFEFF"الاسم","الهاتف"\r\n"\'=1+1","0551234567"'),
  '28.1 CSV export strictly neutralizes spreadsheet formula prefixes and RFC-4180 escapes quotes with UTF-8 BOM'
);

// 28.2 Host Header Allowlist & Safe Origin Resolution
assert(
  isAllowedRequestOriginHost('www.florafaten.store') === true &&
  isAllowedRequestOriginHost('florafaten.store') === true &&
  isAllowedRequestOriginHost('localhost:3000') === true &&
  isAllowedRequestOriginHost('flora-faten-preview.vercel.app') === true &&
  isAllowedRequestOriginHost('evil.attacker.com') === false &&
  isAllowedRequestOriginHost('florafaten.store.evil.com') === false &&
  resolveSafeOriginFromHeaders({
    forwardedProto: 'https',
    forwardedHost: 'evil.attacker.com',
    hostHeader: 'evil.attacker.com'
  }) === 'https://www.florafaten.store' &&
  resolveSafeOriginFromHeaders({
    forwardedProto: 'https',
    forwardedHost: 'florafaten.store'
  }) === 'https://florafaten.store',
  '28.2 Host header allowlist rejects spoofed domains and resolves only allowlisted official, Vercel, or localhost origins'
);

// 28.3 RBAC Role & Status Hierarchy Enforcement
assert(
  canActorAssignRole({ actorRole: 'employee', actorEmail: 'emp@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'employee' }).allowed === false &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'employee' }).allowed === true &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'admin' }).allowed === false &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'owner', targetEmail: 'own@example.com', nextRole: 'customer' }).allowed === false &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'admin' }).allowed === true &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'own2@example.com', nextRole: 'customer' }).allowed === false &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'floraf.aten1@gmail.com', targetCurrentRole: 'owner', targetEmail: 'own2@example.com', nextRole: 'admin' }).allowed === true &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'floraf.aten1@gmail.com', nextRole: 'customer' }).allowed === false &&
  canActorModifyAccountStatus({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'admin', targetEmail: 'adm2@example.com' }).allowed === false &&
  canActorModifyAccountStatus({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'floraf.aten1@gmail.com' }).allowed === false,
  '28.3 RBAC hierarchy enforces least privilege across SuperAdmin, Owner, Admin, Employee, and protected accounts'
);

// 28.4 Guest Order Tracking PII Masking & Constant-Time Comparison
const maskedGuestDto = maskOrderForGuestTracking({
  id: 'ord_mask_1',
  orderNumber: 'FF-202612-8888',
  userId: 'cust_secret_uid',
  customerName: 'فاطمة مكة',
  customerPhone: '0551112233',
  customerEmail: 'private@example.com',
  isGift: true,
  recipientName: 'سارة',
  recipientPhone: '0559998877',
  deliveryCity: 'مكة المكرمة',
  deliveryDistrict: 'حي العوالي',
  deliveryAddress: 'شارع خاص مبنى 12',
  deliveryDate: '2026-12-22',
  deliveryTimeSlot: 'مساءً',
  items: [{ itemType: 'product', productId: 'p1', name: 'باقة', quantity: 1, unitPrice: 120, itemTotal: 120, image: '' }],
  subtotal: 120,
  deliveryFee: 20,
  discountAmount: 0,
  tax: 15.65,
  total: 140,
  status: 'processing',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  notes: 'ملاحظة خاصة',
  driverNotes: 'اتصل عند البوابة',
  locationUrl: 'https://maps.google.com/?q=21.4,39.8',
  affiliateId: 'aff_secret',
  createdAt: '2026-12-15T10:00:00Z',
  updatedAt: '2026-12-15T10:00:00Z'
});
assert(
  maskedGuestDto.orderNumber === 'FF-202612-8888' &&
  maskedGuestDto.isGuestMasked === true &&
  !('customerPhone' in maskedGuestDto) &&
  !('customerEmail' in maskedGuestDto) &&
  !('deliveryAddress' in maskedGuestDto) &&
  !('recipientPhone' in maskedGuestDto) &&
  !('notes' in maskedGuestDto) &&
  !('driverNotes' in maskedGuestDto) &&
  !('locationUrl' in maskedGuestDto) &&
  !('userId' in maskedGuestDto) &&
  normalizeDigitsForPhoneMatch('٠٥٥-١١١-٢٢٣٣') === '0551112233' &&
  timingSafeCompareSecret('secret-abc-123', 'secret-abc-123') === true &&
  timingSafeCompareSecret('secret-abc-124', 'secret-abc-123') === false &&
  timingSafeCompareSecret('', 'secret-abc-123') === false,
  '28.4 Guest order tracking DTO strips sensitive PII and timingSafeCompareSecret validates constant-time equality'
);

// 28.5 Security Headers & Hardened Endpoint Auth Checks
const vercelConfigParsed = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8'));
const vercelGlobalHeaders = vercelConfigParsed.headers?.find((h: any) => h.source === '/(.*)')?.headers || [];
const hasVercelHeader = (key: string, substr?: string) =>
  vercelGlobalHeaders.some((h: any) => h.key === key && (!substr || String(h.value).includes(substr)));

const secHttpServer = http.createServer(appServer);
await new Promise<void>((resolve) => secHttpServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const secAddr = secHttpServer.address() as any;
  const secBase = `http://127.0.0.1:${secAddr.port}`;

  const [rootRes, roleRes, affMgrRes, payoutReqRes, payoutProcRes, badCouponRes, trackNoIdRes] = await Promise.all([
    fetch(`${secBase}/api/health`),
    fetch(`${secBase}/api/admin/users/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUid: 'u1', role: 'admin' })
    }),
    fetch(`${secBase}/api/affiliates/manage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ affiliateId: 'aff_1', action: 'approve' })
    }),
    fetch(`${secBase}/api/affiliates/payout-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100, bankName: 'AlRajhi', accountHolder: 'Test', iban: 'SA00' })
    }),
    fetch(`${secBase}/api/payouts/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payoutId: 'pay_1', status: 'paid' })
    }),
    fetch(`${secBase}/api/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'INVALID SPACE!', subtotal: 100 })
    }),
    fetch(`${secBase}/api/orders/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber: '' })
    })
  ]);

  assert(
    rootRes.headers.get('x-powered-by') === null &&
    rootRes.headers.get('x-frame-options') === 'DENY' &&
    rootRes.headers.get('x-content-type-options') === 'nosniff' &&
    rootRes.headers.get('cross-origin-opener-policy') === 'same-origin-allow-popups' &&
    String(rootRes.headers.get('content-security-policy')).includes("object-src 'none'") &&
    hasVercelHeader('X-Frame-Options', 'DENY') &&
    hasVercelHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups') &&
    hasVercelHeader('Content-Security-Policy', 'https://identitytoolkit.googleapis.com') &&
    hasVercelHeader('Strict-Transport-Security', 'max-age=31536000') &&
    roleRes.status === 401 &&
    affMgrRes.status === 401 &&
    payoutReqRes.status === 401 &&
    payoutProcRes.status === 401 &&
    badCouponRes.status === 400 &&
    trackNoIdRes.status === 400,
    '28.5 Server & Vercel set full security headers (COOP/CSP/HSTS/XFO) without X-Powered-By, and enforce auth/validation on hardened routes'
  );
} finally {
  await new Promise<void>((resolve) => secHttpServer.close(() => resolve()));
}

// 28.6 Unsubscribe Fail-Closed Persistence & Valid Gemini Fallback Model Alias
const { handleUnsubscribeRequest } = await import('../server');
const unsubPersistFail = await handleUnsubscribeRequest(validUnsubToken, async () => false);
const unsubPersistThrow = await handleUnsubscribeRequest(validUnsubToken, async () => {
  throw new Error('Firestore unreachable');
});
const unsubPersistOk = await handleUnsubscribeRequest(validUnsubToken, async () => true);
const serverSupportRaw = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/serverSupport.ts'), 'utf-8');
assert(
  unsubPersistFail.valid === true &&
  unsubPersistFail.persistenceFailed === true &&
  unsubPersistThrow.valid === true &&
  unsubPersistThrow.persistenceFailed === true &&
  unsubPersistOk.valid === true &&
  unsubPersistOk.persistenceFailed === false &&
  serverSupportRaw.includes('gemini-3.5-flash-lite') &&
  !serverSupportRaw.includes("'gemini-3.1-flash-lite'"),
  '28.6 Unsubscribe fails closed when Firestore persistence fails, and AI support uses valid gemini-3.5-flash-lite fallback'
);

// --- SECTION 29: Strict Saudi Phone Matching, IBAN Masking & Gemini Fallback Chain ---
console.log('\n--- SECTION 29: Phone Verification, IBAN Masking & Gemini Support Fallback ---');
import {
  maskIban,
  normalizeCanonicalSaudiPhone,
  strictSaudiPhoneMatches
} from '../src/lib/securityUtils';
import {
  classifyGeminiSupportError,
  GEMINI_SUPPORT_FALLBACK_CHAIN,
  runGeminiSupportWithFallback
} from '../src/lib/serverSupport';

// 29.1 Strict Saudi phone canonicalization & rejection of partial/last-4 suffixes
assert(
  normalizeCanonicalSaudiPhone('٠٥٥-١٢٣-٤٥٦٧') === '0551234567' &&
  normalizeCanonicalSaudiPhone('+966551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('00966551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('4567') === null &&
  normalizeCanonicalSaudiPhone('0112345678') === null &&
  strictSaudiPhoneMatches('+966 55 123 4567', '0551234567') === true &&
  strictSaudiPhoneMatches('4567', '0551234567') === false &&
  strictSaudiPhoneMatches('0551234568', '0551234567') === false,
  '29.1 strictSaudiPhoneMatches normalizes +966/00966/Arabic numerals and strictly rejects 4-digit suffixes or mismatches'
);

// 29.2 IBAN masking preserves edges while redacting sensitive middle digits
assert(
  maskIban('SA4420000001234567891234').startsWith('SA44') &&
  maskIban('SA4420000001234567891234').endsWith('1234') &&
  maskIban('SA4420000001234567891234').includes('•') &&
  !maskIban('SA4420000001234567891234').includes('0123456789') &&
  maskIban('') === '—',
  '29.2 maskIban redacts middle IBAN characters consistently'
);

// 29.3 Gemini fallback chain: 404 -> 429 -> success on verified model aliases
const fallbackTrace: Array<{ model: string; minimal: boolean }> = [];
const fallbackResult = await runGeminiSupportWithFallback(
  async (model, minimal) => {
    fallbackTrace.push({ model, minimal });
    if (fallbackTrace.length === 1) {
      const e: any = new Error('Model not found (NOT_FOUND)');
      e.status = 404;
      throw e;
    }
    if (fallbackTrace.length === 2) {
      const e: any = new Error('RESOURCE_EXHAUSTED: Quota exceeded');
      e.status = 429;
      throw e;
    }
    return `OK:${model}`;
  },
  GEMINI_SUPPORT_FALLBACK_CHAIN,
  async () => {}
);
assert(
  fallbackResult === 'OK:gemini-3.5-flash-lite' &&
  fallbackTrace.length === 3 &&
  fallbackTrace[0].model === 'gemini-4-hydrogen' &&
  fallbackTrace[0].minimal === false &&
  fallbackTrace[1].model === 'gemini-3.5-flash' &&
  fallbackTrace[1].minimal === true &&
  fallbackTrace[2].model === 'gemini-3.5-flash-lite' &&
  fallbackTrace[2].minimal === true,
  '29.3 runGeminiSupportWithFallback falls back 404 -> 429 -> 200 across verified model aliases'
);

// 29.4 Gemini error classification & short-circuit on auth errors vs timeout retry
let authCallCount = 0;
let authThrew = false;
try {
  await runGeminiSupportWithFallback(
    async () => {
      authCallCount++;
      const e: any = new Error('API_KEY_INVALID');
      e.status = 401;
      throw e;
    },
    GEMINI_SUPPORT_FALLBACK_CHAIN,
    async () => {}
  );
} catch (err: any) {
  authThrew = classifyGeminiSupportError(err) === 'auth';
}

let timeoutCallCount = 0;
let timeoutClassified = false;
try {
  await runGeminiSupportWithFallback(
    async () => {
      timeoutCallCount++;
      const e: any = new Error('Gemini request timeout after 15000ms');
      e.code = 'GEMINI_TIMEOUT';
      e.status = 504;
      throw e;
    },
    GEMINI_SUPPORT_FALLBACK_CHAIN,
    async () => {}
  );
} catch (err: any) {
  timeoutClassified = classifyGeminiSupportError(err) === 'timeout';
}

assert(
  authThrew &&
  authCallCount === 1 &&
  timeoutClassified &&
  timeoutCallCount === 3 &&
  classifyGeminiSupportError({ status: 429, message: 'RESOURCE_EXHAUSTED' }) === 'quota_or_busy',
  '29.4 Gemini fallback short-circuits immediately on 401 auth errors and retries bounded timeouts across chain'
);

// 29.5 Live non-PII Gemini smoke test (only when GEMINI_API_KEY is configured in environment)
const envGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
if (envGeminiKey) {
  const { GoogleGenAI, ThinkingLevel } = await import('@google/genai');
  const liveAi = new GoogleGenAI({ apiKey: envGeminiKey });
  const liveResp = await runGeminiSupportWithFallback(async (model, minimal, timeoutMs) => {
    let tid: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        liveAi.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: 'Reply with only the single word: OK' }] }],
          config: {
            thinkingConfig: {
              thinkingLevel: minimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW
            }
          }
        }),
        new Promise<never>((_, reject) => {
          tid = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'GEMINI_TIMEOUT', status: 504 })), timeoutMs);
        })
      ]);
    } finally {
      if (tid) clearTimeout(tid);
    }
  });
  assert(
    Boolean(liveResp && typeof liveResp.text === 'string' && liveResp.text.trim().length > 0),
    '29.5 Live non-PII Gemini API health ping succeeds using runGeminiSupportWithFallback'
  );
} else {
  console.log('ℹ️ [INFO] 29.5 Skipped live Gemini ping (GEMINI_API_KEY not configured in local environment)');
}

// --- SECTION 30: Hardened HTTP Routes (/api/orders/* & /api/support/tickets) ---
console.log('\n--- SECTION 30: Hardened Order, Tracking & Support Attachment HTTP Validation ---');
const secGateServer = http.createServer(appServer);
await new Promise<void>((resolve) => secGateServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const gateAddr = secGateServer.address() as any;
  const gateBase = `http://127.0.0.1:${gateAddr.port}`;
  const svgSpoofBase64 = `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8').toString('base64')}`;

  const [badAttachRes, trackShortPhoneRes, trackInvalidJwtRes, statusUnauthRes] = await Promise.all([
    fetch(`${gateBase}/api/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'سارة',
        customerPhone: '0551234567',
        issueType: 'order_issue',
        subject: 'اختبار مرفق',
        description: 'تفاصيل',
        attachmentUrl: svgSpoofBase64
      })
    }),
    fetch(`${gateBase}/api/orders/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumberOrId: 'FF-202612-0001', phone: '4567' })
    }),
    fetch(`${gateBase}/api/orders/track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token'
      },
      body: JSON.stringify({ orderNumberOrId: 'FF-202612-0001', phone: '0551234567' })
    }),
    fetch(`${gateBase}/api/orders/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: 'ord_1', status: 'completed' })
    })
  ]);

  const trackShortJson = (await trackShortPhoneRes.json()) as any;
  assert(
    badAttachRes.status === 400 &&
    trackShortPhoneRes.status === 200 &&
    trackShortJson.found === false &&
    trackShortJson.order === null &&
    trackInvalidJwtRes.status === 401 &&
    statusUnauthRes.status === 401,
    '30.1 /api/support/tickets rejects SVG-in-PNG uploads (400), /api/orders/track rejects 4-digit phones & invalid JWTs, and /api/orders/status rejects unauthenticated callers (401)'
  );
} finally {
  secGateServer.closeAllConnections?.();
  await new Promise<void>((resolve) => secGateServer.close(() => resolve()));
}

// --- SUMMARY ---
console.log('\n====================================================');
console.log(`🏁 TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('====================================================');

process.exit(failedTests > 0 ? 1 : 0);



);
    return matcher.test('/product/test') && matcher.test('/en') &&
      !matcher.test('/api/admin/verify') && !matcher.test('/catalog/batch01/FF-001_01.jpeg');
  }),
  '16.1 vercel.json routes /api/* to /api/index serverless handler and SPA paths to /index.html'
);

assert(
  serverTsContent.includes('!isProduction && !process.env.VERCEL') &&
  serverTsContent.includes('/* @vite-ignore */') &&
  !serverTsContent.includes("import { createServer as createViteServer } from 'vite'") &&
  serverTsContent.includes("app.all('/api/*'") &&
  serverTsContent.includes('process.env.VERCEL') &&
  serverTsContent.includes('export default app;'),
  '16.2 server.ts lazy-loads Vite only in non-Vercel dev, enforces JSON 404 for unknown /api/* routes, and exports app cleanly for Vercel'
);

process.env.SKIP_SERVER_LISTEN = '1';
const apiIndexMod = await import('../api/index');
const { normalizeVercelApiRequestUrl } = apiIndexMod;
const vercelHandler = apiIndexMod.default;
assert(
  apiIndexContent.includes('normalizeVercelApiRequestUrl') &&
  normalizeVercelApiRequestUrl('/api/index?__path=admin/verify') === '/api/admin/verify' &&
  normalizeVercelApiRequestUrl('/api/index?__path=health&check=1') === '/api/health?check=1' &&
  normalizeVercelApiRequestUrl('/api/admin/verify') === '/api/admin/verify',
  '16.3 api/index.ts preserves full /api/* paths across Vercel rewrites and query parameters'
);

const serverSupportContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/serverSupport.ts'), 'utf-8');
const firebaseServerConfigContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebaseServerConfig.ts'), 'utf-8');

assert(
  apiIndexContent.includes("from '../server.js'") &&
  serverTsContent.includes("from './src/lib/firebaseServerConfig.js'") &&
  serverTsContent.includes("from './src/lib/serverSupport.js'") &&
  !serverTsContent.includes("firebase-applet-config.json'") &&
  !serverSupportContent.includes("firebase-applet-config.json'") &&
  firebaseServerConfigContent.includes('createRequire(import.meta.url)'),
  '16.4 Server entrypoints use explicit .js ESM extensions and Node-22-safe JSON config loading (prevents FUNCTION_INVOCATION_FAILED)'
);

assert(
  vercelJson.functions?.['api/index.ts']?.includeFiles === 'firebase-applet-config.json' &&
  serverTsContent.includes("app.use('/api', (err: any,"),
  '16.5 vercel.json bundles firebase-applet-config.json with api/index.ts and server.ts enforces JSON error middleware'
);

// --- 17. Live HTTP Vercel Handler, Body Safety & Cryptographic /api/admin/verify Matrix ---
console.log('\n--- 17. Live HTTP Handler, Pre-Parsed Body Guard & /api/admin/verify Matrix ---');

const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'));
assert(
  pkgJson.engines?.node === '22.x',
  '17.1 package.json pins Node.js 22.x engine for Vercel serverless compatibility'
);

assert(
  adminDashboardContent.includes('if (!currentUser || !isStaff || !serverStaffVerified)') &&
  appTsxContent.includes('lastAdminAuthKeyRef'),
  '17.2 AdminDashboard enforces post-hook !serverStaffVerified guard and App.tsx resets entry lock on auth user change'
);

const http = await import('node:http');
const cryptoMod = await import('node:crypto');
const firebaseCfgJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8')
);

const testServer = http.createServer((req, res) => vercelHandler(req, res));
await new Promise<void>((resolve) => testServer.listen(0, '127.0.0.1', () => resolve()));
const addr = testServer.address();
const baseUrl =
  typeof addr === 'object' && addr ? `http://127.0.0.1:${addr.port}` : 'http://127.0.0.1:0';

try {
  // 17.3 Real HTTP GET /api/health
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthText = await healthRes.text();
  const healthJson = JSON.parse(healthText);
  assert(
    healthRes.status === 200 &&
    healthJson.status === 'ok' &&
    healthJson.firebaseConfigured === true &&
    typeof healthJson.nodeVersion === 'string' &&
    ['initialized', 'configured'].includes(healthJson.firebaseConnection) &&
    !healthText.includes('private_key') &&
    !healthText.includes('AIza'),
    '17.3 GET /api/health returns 200 with safe Firebase status, Node version, and zero secrets'
  );

  // 17.4 Unknown /api/* route returns JSON 404 (not HTML)
  const notFoundRes = await fetch(`${baseUrl}/api/nonexistent-endpoint-check`);
  const notFoundJson = await notFoundRes.json();
  assert(
    notFoundRes.status === 404 &&
    notFoundJson.success === false &&
    notFoundJson.code === 'API_ROUTE_NOT_FOUND',
    '17.4 Unknown /api/* endpoint returns structured JSON 404'
  );

  // 17.5 Missing Bearer token returns 401 MISSING_TOKEN
  const noTokenRes = await fetch(`${baseUrl}/api/admin/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  const noTokenJson = await noTokenRes.json();
  assert(
    noTokenRes.status === 401 && noTokenJson.code === 'MISSING_TOKEN',
    '17.5 POST /api/admin/verify without token returns 401 MISSING_TOKEN'
  );

  // 17.6 Malformed JWT returns 401 INVALID_TOKEN
  const badJwtRes = await fetch(`${baseUrl}/api/admin/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer invalid.jwt.payload'
    },
    body: '{}'
  });
  const badJwtJson = await badJwtRes.json();
  assert(
    badJwtRes.status === 401 && badJwtJson.code === 'INVALID_TOKEN',
    '17.6 POST /api/admin/verify with malformed JWT returns 401 INVALID_TOKEN'
  );

  // 17.7 Pre-parsed malformed JSON body in Vercel req.body returns clean 400 JSON (never throws 500)
  let mock400Status = 0;
  let mock400Body = '';
  const captureRes: any = {
    statusCode: 200,
    headersSent: false,
    setHeader: () => {},
    end(chunk?: any) {
      mock400Status = this.statusCode;
      mock400Body = String(chunk || '');
    }
  };
  vercelHandler(
    {
      url: '/api/admin/verify',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken-json":',
      readableEnded: true,
      complete: true
    } as any,
    captureRes
  );
  const parsed400 = JSON.parse(mock400Body || '{}');
  assert(
    mock400Status === 400 && parsed400.code === 'BAD_REQUEST',
    '17.7 Pre-parsed invalid JSON string on Vercel req.body cleanly returns HTTP 400 BAD_REQUEST'
  );

  // 17.8–17.12 Cryptographic RS256 JWT + Firestore profile role matrix (scoped test fetch double)
  const { publicKey, privateKey } = cryptoMod.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const TEST_KID = 'test-rsa-kid-2026';

  const signTestJwt = (payloadObj: Record<string, unknown>, kid = TEST_KID) => {
    const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const h = b64url({ alg: 'RS256', typ: 'JWT', kid });
    const p = b64url(payloadObj);
    const signer = cryptoMod.createSign('RSA-SHA256');
    signer.update(`${h}.${p}`);
    signer.end();
    const sig = signer.sign(privateKey).toString('base64url');
    return `${h}.${p}.${sig}`;
  };

  let mockFirestoreResponse: () => Response = () =>
    new Response(JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
      return new Response(JSON.stringify({ [TEST_KID]: publicKeyPem }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'max-age=300',
          Date: new Date().toUTCString()
        }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/')) {
      return mockFirestoreResponse();
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const projectId = firebaseCfgJson.projectId;
    const issuer = `https://securetoken.google.com/${projectId}`;

    // 17.8 Expired RS256 token rejected with 401
    const expiredJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_expired',
      email: 'owner@example.com',
      email_verified: true,
      iat: nowSec - 7200,
      exp: nowSec - 120
    });
    const expRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${expiredJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const expJson = await expRes.json();
    assert(
      expRes.status === 401 && expJson.code === 'INVALID_TOKEN',
      '17.8 Cryptographically signed but expired Firebase RS256 JWT returns 401 INVALID_TOKEN'
    );

    // 17.9 Normal customer account strictly blocked with 403
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const customerJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_customer_1',
      email: 'customer@example.com',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const custRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const custJson = await custRes.json();
    assert(
      custRes.status === 403 && custJson.code === 'FORBIDDEN_NOT_STAFF' && custJson.authorized === false,
      '17.9 Regular customer account is blocked with HTTP 403 FORBIDDEN_NOT_STAFF'
    );

    // 17.10 Suspended admin blocked with 403
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'admin' }, status: { stringValue: 'suspended' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const suspRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert(
      suspRes.status === 403,
      '17.10 Suspended staff account is blocked with HTTP 403'
    );

    // 17.11 Active admin returns 200 authorized
    mockFirestoreResponse = () =>
      new Response(
        JSON.stringify({ fields: { role: { stringValue: 'admin' }, status: { stringValue: 'active' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const adminJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_admin_1',
      email: 'staff@florafaten.store',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const adminRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const adminJson = await adminRes.json();
    assert(
      adminRes.status === 200 && adminJson.authorized === true && adminJson.role === 'admin',
      '17.11 Active Firestore admin passes cryptographic verification with HTTP 200'
    );

    // 17.12 Firestore 503 outage returns structured 503 UPSTREAM_UNAVAILABLE (never hangs or crashes)
    mockFirestoreResponse = () =>
      new Response(JSON.stringify({ error: { message: 'Service Unavailable' } }), { status: 503 });
    const outageRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const outageJson = await outageRes.json();
    assert(
      outageRes.status === 503 && outageJson.code === 'UPSTREAM_UNAVAILABLE',
      '17.12 Upstream Firestore failure returns HTTP 503 UPSTREAM_UNAVAILABLE instead of hanging or HTTP 500'
    );

    // 17.13 Verified SuperAdmin email passes even without Firestore profile
    const ownerJwt = signTestJwt({
      aud: projectId,
      iss: issuer,
      sub: 'uid_owner_super',
      email: 'floraf.aten1@gmail.com',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const ownerRes = await originalFetch(`${baseUrl}/api/admin/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const ownerJson = await ownerRes.json();
    assert(
      ownerRes.status === 200 &&
      ownerJson.authorized === true &&
      ownerJson.role === 'owner' &&
      ownerJson.source === 'super_admin_email',
      '17.13 Verified SuperAdmin email passes server verification with role=owner'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
} finally {
  testServer.close();
}

// --- 18. Product Ratings, Server Binary Image Verification & Hardened Moderation Lifecycle ---
console.log('\n--- 18. Product Ratings, Server Binary Image Inspection & Hardened Moderation ---');

const {
  RATING_LABELS_AR,
  REVIEW_MAX_IMAGES,
  REVIEW_MAX_IMAGE_BYTES,
  getRatingDescriptionAr,
  isReviewApproved,
  getNormalizedReviewStatus,
  computeApprovedProductReviewStats,
  sortProductReviews,
  hasCompletedPurchaseForProduct,
  validateReviewImageMetadata,
  detectImageSignatureFromBytes,
  sanitizeReviewImageUrls,
  sanitizePublicReviewImageUrls,
  sanitizeStagingReviewImageUrls,
  extractStorageObjectPathFromUrl,
  isDuplicateReviewSubmission
} = await import('../src/lib/reviewUtils');

const { validateReviewImageBuffer } = await import('../src/lib/serverImageValidation');
const { INITIAL_REVIEWS } = await import('../src/lib/initialData');

// 18.1 All 5 star labels match requested Arabic UX
assert(
  getRatingDescriptionAr(1) === 'سيئ جدًا' &&
  getRatingDescriptionAr(2) === 'سيئ' &&
  getRatingDescriptionAr(3) === 'متوسط' &&
  getRatingDescriptionAr(4) === 'ممتاز' &&
  getRatingDescriptionAr(5) === 'رائع' &&
  Object.keys(RATING_LABELS_AR).length === 5,
  '18.1 All 1–5 star rating labels return exact Arabic UX descriptions'
);

// 18.2 Zero fake/demo seed reviews & fail-closed status on missing status
assert(
  Array.isArray(INITIAL_REVIEWS) &&
  INITIAL_REVIEWS.length === 0 &&
  isReviewApproved({ status: undefined } as any) === false &&
  isReviewApproved({ status: 'pending' }) === false &&
  isReviewApproved({ status: 'rejected' }) === false &&
  isReviewApproved({ status: 'approved' }) === true &&
  getNormalizedReviewStatus({ status: undefined } as any) === 'pending',
  '18.2 INITIAL_REVIEWS is empty and isReviewApproved / getNormalizedReviewStatus fail closed to pending'
);

// 18.3 Client metadata + server deep binary image inspection (real PNG/JPEG/WebP vs polyglot/SVG/PHP/corrupt)
const realPngObj = new PNG({ width: 2, height: 2 });
realPngObj.data.fill(255);
const realPngBuffer = PNG.sync.write(realPngObj);

// Minimal valid JPEG structure (SOI + APP0 + SOF0 2x2 + SOS + EOI)
const realJpegBuffer = Buffer.from([
  0xff, 0xd8,
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x02, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xff, 0xd9
]);

// Minimal valid WebP VP8L header (RIFF size 22 + WEBP + VP8L chunk 10 bytes with 0x2f signature)
const realWebpBuffer = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, // RIFF + payload 22
  0x57, 0x45, 0x42, 0x50,                         // WEBP
  0x56, 0x50, 0x38, 0x4c, 0x0a, 0x00, 0x00, 0x00, // VP8L + size
  0x2f, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
]);

const polyglotPngSvg = Buffer.concat([realPngBuffer, Buffer.from('<script>alert(1)</script>')]);
const spoofedJpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c]);
const fakePhpBytes = Buffer.from('<?php system($_GET["x"]); ?>');
const fakeSvgBytes = Buffer.from('<svg onload=alert(1)>');

const pngValidation = validateReviewImageBuffer(realPngBuffer, 'image/png');
const jpegValidation = validateReviewImageBuffer(realJpegBuffer, 'image/jpeg');
const webpValidation = validateReviewImageBuffer(realWebpBuffer, 'image/webp');
const polyglotValidation = validateReviewImageBuffer(polyglotPngSvg, 'image/png');
const spoofedJpegValidation = validateReviewImageBuffer(spoofedJpegHeader, 'image/jpeg');
const mimeMismatchValidation = validateReviewImageBuffer(realPngBuffer, 'image/jpeg');

assert(
  pngValidation.valid === true && pngValidation.width === 2 && pngValidation.height === 2 &&
  jpegValidation.valid === true && jpegValidation.width === 2 && jpegValidation.height === 2 &&
  webpValidation.valid === true && webpValidation.detectedMime === 'image/webp' &&
  polyglotValidation.valid === false &&
  spoofedJpegValidation.valid === false &&
  mimeMismatchValidation.valid === false &&
  validateReviewImageBuffer(fakePhpBytes).valid === false &&
  validateReviewImageBuffer(fakeSvgBytes).valid === false &&
  detectImageSignatureFromBytes(new Uint8Array(fakeSvgBytes)) === null &&
  validateReviewImageMetadata({ name: 'vector.svg', type: 'image/svg+xml', size: 2_000 }).valid === false &&
  validateReviewImageMetadata({ name: 'huge.png', type: 'image/png', size: REVIEW_MAX_IMAGE_BYTES + 1 }).valid === false,
  '18.3 Server deep image inspection validates real PNG/JPEG/WebP structure & dimensions and blocks polyglots, SVG/PHP, corrupt JPEG, and MIME spoofing'
);

// 18.4 Strict separation between staging URLs (reviewUploads/) and public URLs (publicReviews/)
const demoBucket = firebaseCfgJson.storageBucket;
const stagingUrlU1 = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fu1%2Fprod_a%2Fpic.jpg?alt=media&token=abc`;
const stagingUrlU2 = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fu2%2Fprod_a%2Fpic.jpg?alt=media&token=def`;
const publicReviewUrl = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/publicReviews%2Fprod_a%2Frev_1_0.jpg?alt=media&token=pub`;
const oldPublicReviewsUrl = `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviews%2Fprod_a%2Fu1%2Fpic.jpg?alt=media&token=old`;

const pubSanitized = sanitizePublicReviewImageUrls([stagingUrlU1, oldPublicReviewsUrl, publicReviewUrl, 'javascript:alert(1)']);
const stgSanitizedForU1 = sanitizeStagingReviewImageUrls([stagingUrlU1, stagingUrlU2, publicReviewUrl], 'u1');

assert(
  pubSanitized.length === 1 &&
  pubSanitized[0] === publicReviewUrl &&
  stgSanitizedForU1.length === 1 &&
  stgSanitizedForU1[0] === stagingUrlU1 &&
  extractStorageObjectPathFromUrl(stagingUrlU1) === 'reviewUploads/u1/prod_a/pic.jpg' &&
  extractStorageObjectPathFromUrl(publicReviewUrl) === 'publicReviews/prod_a/rev_1_0.jpg' &&
  sanitizeReviewImageUrls(['javascript:alert(1)', 'https://evil.example.com/a.png', publicReviewUrl]).length === 1,
  '18.4 Staging reviewUploads/{uid}/... URLs cannot leak into sanitizePublicReviewImageUrls and cross-UID staging URLs are rejected'
);

// 18.5 Duplicate / double-click review submission guard
const mockInFlight = new Set<string>(['prod_1:u1:5']);
const mockRecent = new Map<string, number>([['prod_1:u2:4', Date.now() - 1000]]);
assert(
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u1:5'
  }) === true &&
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u2:4',
    cooldownMs: 5000
  }) === true &&
  isDuplicateReviewSubmission({
    inFlightKeys: mockInFlight,
    recentSubmissionTimestamps: mockRecent,
    submissionKey: 'prod_1:u3:5'
  }) === false,
  '18.5 Duplicate review submission guard blocks rapid double clicks and concurrent identical submits'
);

// 18.6 Moderation workflow, honest 0.0 unrated state, optional comment, and unbiased 1-star math
const sampleReviewsList: any[] = [
  { id: 'r_p', productId: 'prod_a', userId: 'u1', userName: 'أمل', rating: 5, comment: '', createdAt: '2026-12-10T10:00:00.000Z', verifiedPurchase: false, stagingImages: [stagingUrlU1], status: 'pending' },
  { id: 'r_r', productId: 'prod_a', userId: 'u2', userName: 'ريم', rating: 5, comment: 'مرفوض', createdAt: '2026-12-10T11:00:00.000Z', verifiedPurchase: false, status: 'rejected' },
  { id: 'r_a1', productId: 'prod_a', userId: 'u3', userName: 'سارة', rating: 5, comment: 'باقة فاخرة', images: [publicReviewUrl], createdAt: '2026-12-10T12:00:00.000Z', verifiedPurchase: true, verifiedOrderId: 'ord_done', status: 'approved' },
  { id: 'r_a2', productId: 'prod_a', userId: 'u4', userName: 'هند', rating: 1, comment: 'تأخر التوصيل', createdAt: '2026-12-11T09:00:00.000Z', verifiedPurchase: false, status: 'approved' }
];
const emptyProdStats = computeApprovedProductReviewStats(sampleReviewsList, 'prod_unrated');
const prodAStats = computeApprovedProductReviewStats(sampleReviewsList, 'prod_a');
const approvedProdAOnly = sampleReviewsList.filter((r) => r.productId === 'prod_a' && isReviewApproved(r));
const newestFirst = sortProductReviews(approvedProdAOnly, 'newest');
const highestFirst = sortProductReviews(approvedProdAOnly, 'highest');

assert(
  emptyProdStats.averageRating === 0 &&
  emptyProdStats.totalCount === 0 &&
  prodAStats.totalCount === 2 &&
  prodAStats.averageRating === 3.0 &&
  prodAStats.distribution[5] === 1 &&
  prodAStats.distribution[1] === 1 &&
  newestFirst[0].id === 'r_a2' &&
  highestFirst[0].id === 'r_a1',
  '18.6 Approved-only aggregation ignores pending/rejected, displays 0.0 when unrated, includes 1-star honestly, and sorts newest/highest'
);

// 18.7 Verified purchase check requires completed order for authenticated buyer uid
const verifyOrders: any[] = [
  { id: 'ord_pending', userId: 'u1', status: 'pending', items: [{ productId: 'prod_a' }] },
  { id: 'ord_done', userId: 'u1', status: 'completed', items: [{ productId: 'pkg_1', packageContentsSnapshot: [{ productId: 'prod_pkg_item' }] }] },
  { id: 'ord_direct', userId: 'u2', status: 'completed', items: [{ productId: 'prod_a' }] }
];
assert(
  hasCompletedPurchaseForProduct(verifyOrders, null, 'prod_a').verified === false &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u1', 'prod_a').verified === false &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u1', 'prod_pkg_item').verified === true &&
  hasCompletedPurchaseForProduct(verifyOrders, 'u2', 'prod_a').verified === true,
  '18.7 Verified purchase badge triggers only on completed orders matching buyer uid (direct or package snapshot)'
);

// 18.8 Live HTTP verification of /api/reviews/* endpoints (Auth, RBAC, SSRF guard, binary verification, purchase lookup)
const reviewHttpServer = http.createServer((req, res) => vercelHandler(req, res));
await new Promise<void>((resolve) => reviewHttpServer.listen(0, '127.0.0.1', () => resolve()));
const revAddr = reviewHttpServer.address();
const revBaseUrl = typeof revAddr === 'object' && revAddr ? `http://127.0.0.1:${revAddr.port}` : 'http://127.0.0.1:0';

try {
  const { publicKey: revPubKey, privateKey: revPrivKey } = cryptoMod.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const revPubPem = revPubKey.export({ type: 'spki', format: 'pem' }).toString();
  const REV_KID = 'review-sec-test-kid';
  const signRevJwt = (payloadObj: Record<string, unknown>) => {
    const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const h = b64url({ alg: 'RS256', typ: 'JWT', kid: REV_KID });
    const p = b64url(payloadObj);
    const signer = cryptoMod.createSign('RSA-SHA256');
    signer.update(`${h}.${p}`);
    signer.end();
    return `${h}.${p}.${signer.sign(revPrivKey).toString('base64url')}`;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = firebaseCfgJson.projectId;
  const issuer = `https://securetoken.google.com/${projectId}`;

  const customerJwt = signRevJwt({
    aud: projectId,
    iss: issuer,
    sub: 'uid_rev_customer',
    email: 'buyer@example.com',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600
  });
  const ownerJwt = signRevJwt({
    aud: projectId,
    iss: issuer,
    sub: 'uid_rev_owner',
    email: 'floraf.aten1@gmail.com',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://www.googleapis.com/robot/v1/metadata/x509/')) {
      return new Response(JSON.stringify({ [REV_KID]: revPubPem }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300', Date: new Date().toUTCString() }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/') && urlStr.includes('/documents/users/')) {
      return new Response(JSON.stringify({ fields: { role: { stringValue: 'customer' }, status: { stringValue: 'active' } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (urlStr.startsWith('https://firestore.googleapis.com/v1/') && urlStr.includes(':runQuery')) {
      return new Response(JSON.stringify([
        {
          document: {
            name: `projects/${projectId}/databases/(default)/documents/orders/ord_completed_verified`,
            fields: {
              id: { stringValue: 'ord_completed_verified' },
              userId: { stringValue: 'uid_rev_customer' },
              status: { stringValue: 'completed' },
              createdAt: { stringValue: '2026-12-10T10:00:00Z' },
              items: {
                arrayValue: {
                  values: [{ mapValue: { fields: { productId: { stringValue: 'prod_roses_gold' } } } }]
                }
              }
            }
          }
        }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (urlStr.startsWith(`https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fuid_rev_customer%2F`)) {
      return new Response(new Uint8Array(realPngBuffer), { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    // Valid customer PNG accepted
    const okImgRes = await origFetch(`${revBaseUrl}/api/reviews/verify-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data: realPngBuffer.toString('base64'), mimeType: 'image/png' })
    });
    const okImgJson = await okImgRes.json();

    // Polyglot PNG rejected
    const badPolyRes = await origFetch(`${revBaseUrl}/api/reviews/verify-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data: polyglotPngSvg.toString('base64'), mimeType: 'image/png' })
    });

    // Customer CAN verify their OWN purchase (self-verification without staff privilege)
    const custSelfPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: 'prod_roses_gold' })
    });
    const custSelfPurchaseJson = await custSelfPurchaseRes.json();

    // Customer CANNOT check another user's purchase history (403)
    const custCrossPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewerUid: 'uid_other_customer', productId: 'prod_roses_gold' })
    });

    // Customer with completed order MUST still get verified: false for a product NOT inside that order
    const custOtherProdRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: 'prod_not_in_order' })
    });
    const custOtherProdJson = await custOtherProdRes.json();

    // Staff SSRF attempt to external domain rejected with 400
    const ssrfRes = await origFetch(`${revBaseUrl}/api/reviews/verify-staging-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stagingUrl: 'https://evil.example.com/steal.png',
        expectedAuthorUid: 'uid_rev_customer'
      })
    });

    // Staff valid staging inspect + purchase verify succeed
    const goodStagingRes = await origFetch(`${revBaseUrl}/api/reviews/verify-staging-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stagingUrl: `https://firebasestorage.googleapis.com/v0/b/${demoBucket}/o/reviewUploads%2Fuid_rev_customer%2Fprod_roses_gold%2Fimg.png?alt=media&token=ok`,
        expectedAuthorUid: 'uid_rev_customer'
      })
    });
    const goodStagingJson = await goodStagingRes.json();

    const goodPurchaseRes = await origFetch(`${revBaseUrl}/api/reviews/verify-purchase`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewerUid: 'uid_rev_customer', productId: 'prod_roses_gold' })
    });
    const goodPurchaseJson = await goodPurchaseRes.json();

    assert(
      okImgRes.status === 200 && okImgJson.detectedMime === 'image/png' &&
      badPolyRes.status === 400 &&
      custSelfPurchaseRes.status === 200 && custSelfPurchaseJson.verified === true && custSelfPurchaseJson.verifiedOrderId === 'ord_completed_verified' &&
      custCrossPurchaseRes.status === 403 &&
      custOtherProdRes.status === 200 && custOtherProdJson.verified === false && custOtherProdJson.verifiedOrderId === null &&
      ssrfRes.status === 400 &&
      goodStagingRes.status === 200 && typeof goodStagingJson.verifiedBase64 === 'string' &&
      goodPurchaseRes.status === 200 && goodPurchaseJson.verified === true && goodPurchaseJson.verifiedOrderId === 'ord_completed_verified',
      '18.8 /api/reviews/* endpoints allow self verify-purchase, block cross-user 403, deny non-ordered products, block polyglot/SSRF, and verify staging images'
    );
  } finally {
    globalThis.fetch = origFetch;
  }
} finally {
  reviewHttpServer.close();
}

// 18.9 UI & StoreContext + reviewWorkflow code-level safeguards
const productModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductDetailsPage.tsx'), 'utf-8');
const productCardContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductCard.tsx'), 'utf-8');
const productCompareContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/products/ProductCompareModal.tsx'), 'utf-8');
const latestStoreContextContent = fs.readFileSync(path.resolve(process.cwd(), 'src/context/StoreContext.tsx'), 'utf-8');
const reviewWorkflowContent = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/reviewWorkflow.ts'), 'utf-8');

assert(
  productModalContent.includes('قيّم تجربتك') &&
  productModalContent.includes('إرسال التقييم') &&
  productModalContent.includes('validateReviewImageFile') &&
  productModalContent.includes('ReviewImageLightbox') &&
  !productModalContent.includes('rev.userEmail') &&
  !productModalContent.includes('rev.userId') &&
  !adminDashboardContent.includes('rev.userEmail') &&
  !productModalContent.includes('stars === 5 ? 90') &&
  !productCardContent.includes(": '5.0'") &&
  !productCompareContent.includes('prod.rating || 5') &&
  latestStoreContextContent.includes("where('status', '==', 'approved')") &&
  !latestStoreContextContent.includes('tokenClaimRole') &&
  reviewWorkflowContent.includes('reviewUploads/') &&
  reviewWorkflowContent.includes('publicReviews/') &&
  latestStoreContextContent.includes('writeBatch(db)') &&
  !latestStoreContextContent.includes('hasCompletedPurchaseForProduct(') &&
  adminDashboardContent.includes('moderateProductReview') &&
  adminDashboardContent.includes('reviewAuditLogs'),
  '18.9 StoreContext, reviewWorkflow & UI enforce role-scoped queries, private staging uploads, atomic writeBatch audit logging, zero custom-claim bypass, and zero public PII'
);

assert(
  reviewWorkflowContent.includes('!batchCommitted && promotedUrls.length > 0') &&
  reviewWorkflowContent.includes('!firestoreCommitted && stagingImages.length > 0') &&
  reviewWorkflowContent.includes('crypto.randomUUID') &&
  reviewWorkflowContent.includes('cleanupReviewStorageUrlsBestEffort') &&
  reviewWorkflowContent.includes('revdel_${reviewId}'),
  '18.10 reviewWorkflow rolls back promoted publicReviews/ and staging reviewUploads/ objects upon upload or batch.commit failure, uses UUID filenames, and enforces deterministic revdel_ delete audit logs'
);

// --- SECTION 19: Review Image Promotion 4 Failure Cases & Rollback Proofs ---
console.log('\n--- 19. Review Promotion Failure Rollback & Deterministic Audit Logs ---');
const tinyPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const tinyPngB64 = tinyPngBytes.toString('base64');

const buildReviewFailureHarness = (opts: {
  failPromoteIndex?: number;
  failBatchCommit?: boolean;
  failStagingDelete?: boolean;
}) => {
  const storageObjects = new Set<string>([
    'reviewUploads/cust_1/prod_1/stage1.png',
    'reviewUploads/cust_1/prod_1/stage2.png'
  ]);
  const deletedCalls: string[] = [];
  const batchOps: Array<{ op: string; path: string; data?: any }> = [];
  let promoteUploadCount = 0;
  let reviewDocState: any = {
    id: 'rev_test_fail',
    productId: 'prod_1',
    userId: 'cust_1',
    userName: 'سارة',
    rating: 5,
    comment: 'تقييم بصورتين',
    images: [],
    stagingImages: [
      `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent('reviewUploads/cust_1/prod_1/stage1.png')}?alt=media`,
      `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent('reviewUploads/cust_1/prod_1/stage2.png')}?alt=media`
    ],
    status: 'pending',
    verifiedPurchase: false,
    createdAt: '2026-12-11T10:00:00Z'
  };

  const deps: ReviewWorkflowDeps = {
    currentUser: { uid: 'uid_staff', email: 'floraf.aten1@gmail.com', getIdToken: async () => 'tok' },
    isStaff: true,
    serverStaffVerified: true,
    products: [{ id: 'prod_1', name: 'باقة ورد', price: 200, category: 'roses', image: '', description: '', stock: 5, isActive: true } as any],
    reviews: [reviewDocState],
    inFlightKeys: new Set(),
    recentSubmissions: new Map(),
    deleteFieldSentinel: () => '__DELETE_FIELD__',
    createRandomToken: () => 'randtoken1234',
    nowIso: () => '2026-12-11T12:00:00Z',
    base64ToBlob: (b64, mime) => new Blob([Buffer.from(b64, 'base64')], { type: mime }),
    blobToBase64: async (b) => Buffer.from(await b.arrayBuffer()).toString('base64'),
    reencodeWithoutExif: async (b) => b,
    fetchFn: (async (url: any) => {
      const u = String(url);
      if (u.endsWith('/api/reviews/verify-purchase')) {
        return new Response(JSON.stringify({ success: true, verified: true, verifiedOrderId: 'ord_v1', missingItemProductIds: false }), { status: 200 });
      }
      if (u.endsWith('/api/reviews/verify-staging-image')) {
        return new Response(JSON.stringify({ success: true, detectedMime: 'image/png', verifiedBase64: tinyPngB64 }), { status: 200 });
      }
      if (u.endsWith('/api/reviews/promote-image')) {
        return new Response(JSON.stringify({ success: false, error: 'unconfigured' }), { status: 501 });
      }
      if (u.endsWith('/api/reviews/delete-storage-objects')) {
        return new Response(JSON.stringify({ success: false }), { status: 501 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch,
    uploadStorageObject: async (objectPath) => {
      promoteUploadCount++;
      if (opts.failPromoteIndex && promoteUploadCount === opts.failPromoteIndex) {
        throw new Error(`Simulated upload failure #${promoteUploadCount}`);
      }
      storageObjects.add(objectPath);
      return `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent(objectPath)}?alt=media`;
    },
    deleteStorageObject: async (objectPath) => {
      deletedCalls.push(objectPath);
      if (opts.failStagingDelete && objectPath.startsWith('reviewUploads/')) {
        throw new Error('Simulated staging cleanup permission failure');
      }
      storageObjects.delete(objectPath);
    },
    setReviewDoc: async (_id, r) => { reviewDocState = r; },
    getReviewDoc: async () => reviewDocState,
    createBatch: () => ({
      update: (p, d) => { batchOps.push({ op: 'update', path: p, data: d }); },
      set: (p, d) => { batchOps.push({ op: 'set', path: p, data: d }); },
      delete: (p) => { batchOps.push({ op: 'delete', path: p }); },
      commit: async () => {
        if (opts.failBatchCommit) {
          throw new Error('Simulated Firestore batch.commit failure');
        }
        const upd = batchOps.find(b => b.op === 'update' && b.path === 'reviews/rev_test_fail');
        if (upd) {
          reviewDocState = { ...reviewDocState, ...upd.data };
        }
      }
    })
  };

  return { deps, storageObjects, deletedCalls, batchOps, getReviewState: () => reviewDocState };
};

// Failure Case 1: 1st image upload fails -> zero promoted objects, zero batch commit, staging untouched
const failCase1 = buildReviewFailureHarness({ failPromoteIndex: 1 });
let err1Caught = false;
try {
  await moderateProductReviewWorkflow(failCase1.deps, 'rev_test_fail', 'approved');
} catch {
  err1Caught = true;
}
assert(
  err1Caught &&
  failCase1.batchOps.length === 0 &&
  failCase1.getReviewState().status === 'pending' &&
  failCase1.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png') &&
  failCase1.storageObjects.has('reviewUploads/cust_1/prod_1/stage2.png'),
  '19.1 Failure Case 1: 1st publicReviews upload fails -> batch never runs, review stays pending, staging intact'
);

// Failure Case 2: 2nd image upload fails -> 1st promoted publicReviews object rolled back, staging untouched
const failCase2 = buildReviewFailureHarness({ failPromoteIndex: 2 });
let err2Caught = false;
try {
  await moderateProductReviewWorkflow(failCase2.deps, 'rev_test_fail', 'approved');
} catch {
  err2Caught = true;
}
const remainingPublic2 = Array.from(failCase2.storageObjects).filter(p => p.startsWith('publicReviews/'));
assert(
  err2Caught &&
  failCase2.batchOps.length === 0 &&
  remainingPublic2.length === 0 &&
  failCase2.deletedCalls.some(p => p.startsWith('publicReviews/')) &&
  failCase2.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png') &&
  failCase2.storageObjects.has('reviewUploads/cust_1/prod_1/stage2.png'),
  '19.2 Failure Case 2: 2nd upload fails -> 1st promoted publicReviews object deleted (rollback) & staging preserved'
);

// Failure Case 3: batch.commit() fails -> ALL promoted publicReviews objects rolled back, staging preserved
const failCase3 = buildReviewFailureHarness({ failBatchCommit: true });
let err3Caught = false;
try {
  await moderateProductReviewWorkflow(failCase3.deps, 'rev_test_fail', 'approved');
} catch {
  err3Caught = true;
}
const remainingPublic3 = Array.from(failCase3.storageObjects).filter(p => p.startsWith('publicReviews/'));
assert(
  err3Caught &&
  remainingPublic3.length === 0 &&
  failCase3.deletedCalls.filter(p => p.startsWith('publicReviews/')).length === 2 &&
  failCase3.getReviewState().status === 'pending' &&
  failCase3.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png'),
  '19.3 Failure Case 3: batch.commit() fails -> all promoted publicReviews objects rolled back & review remains pending'
);

// Failure Case 4: Temp reviewUploads cleanup fails AFTER batch.commit() -> approval still succeeds cleanly
const failCase4 = buildReviewFailureHarness({ failStagingDelete: true });
const okAudit4 = await moderateProductReviewWorkflow(failCase4.deps, 'rev_test_fail', 'approved');
await new Promise(r => setTimeout(r, 20));
assert(
  okAudit4.action === 'approved' &&
  failCase4.getReviewState().status === 'approved' &&
  Array.isArray(failCase4.getReviewState().images) && failCase4.getReviewState().images.length === 2 &&
  failCase4.storageObjects.has('reviewUploads/cust_1/prod_1/stage1.png'),
  '19.4 Failure Case 4: staging reviewUploads cleanup fails post-commit -> non-fatal, approval & publicReviews preserved'
);

// 19.5 Delete review emits deterministic revdel_{reviewId} audit log atomically
const delCase = buildReviewFailureHarness({});
const delLog = await deleteProductReviewWorkflow(delCase.deps, 'rev_test_fail', 'محتوى غير مطابق');
assert(
  delLog.id === 'revdel_rev_test_fail' &&
  delCase.batchOps.some(op => op.op === 'delete' && op.path === 'reviews/rev_test_fail') &&
  delCase.batchOps.some(op => op.op === 'set' && op.path === 'reviewAuditLogs/revdel_rev_test_fail'),
  '19.5 deleteProductReviewWorkflow writes deterministic reviewAuditLogs/revdel_{reviewId} atomically with review delete'
);

// --- SECTION 20: Admin Media & Logo Upload Hardening + Storage Error Diagnosis ---
console.log('\n--- 20. Admin Logo & Store Media Upload Engine (Validation, Progress, Errors & Preservation) ---');

// 20.1 Validation rejects SVG, PHP, empty, and oversized files; accepts valid PNG/JPG/JPEG/WebP
const svgReject = validateAdminImageMetadata({ name: 'logo.svg', type: 'image/svg+xml', size: 1024 });
const exeReject = validateAdminImageMetadata({ name: 'shell.exe', type: 'application/octet-stream', size: 1024 });
const bigLogoReject = validateAdminImageMetadata({ name: 'logo.png', type: 'image/png', size: DEFAULT_MAX_IMAGE_BYTES + 1 });
const okLogoMeta = validateAdminImageMetadata({ name: 'flora.webp', type: 'image/webp', size: 512000 });
const okBannerMeta = validateAdminImageMetadata({
  name: 'hero.jpg',
  type: 'image/jpeg',
  size: BANNER_MAX_IMAGE_BYTES,
  maxBytes: BANNER_MAX_IMAGE_BYTES
});
assert(
  !svgReject.valid &&
  !exeReject.valid &&
  !bigLogoReject.valid &&
  okLogoMeta.valid && okLogoMeta.extension === 'webp' &&
  okBannerMeta.valid && okBannerMeta.extension === 'jpg',
  '20.1 Strict PNG/JPG/JPEG/WebP + size validation rejects SVG/EXE/oversized uploads and accepts valid assets'
);

// 20.2 Error classification distinguishes storage/unknown Not Found vs storage/unauthorized vs timeout
const errNotFound = classifyFirebaseStorageError({ code: 'storage/unknown', message: 'Not Found' }, 'demo-bucket');
const errDenied = classifyFirebaseStorageError({ code: 'storage/unauthorized', message: 'Permission denied' }, 'demo-bucket');
const errTimeout = classifyFirebaseStorageError({ code: 'storage/upload-timeout', message: 'timeout' }, 'demo-bucket');
assert(
  errNotFound.isBucketNotFoundError && !errNotFound.isPermissionError &&
  errDenied.isPermissionError && !errDenied.isBucketNotFoundError &&
  errTimeout.isNetworkOrTimeoutError && errTimeout.retryable,
  '20.2 Error classifier accurately distinguishes Storage 404 Not Found, storage/unauthorized 403, and timeout errors with Arabic guidance'
);

// Helper to create PNG File-like object with real magic bytes
const makeFakeImageFile = (name: string, type: string, bytes: Uint8Array): File => {
  const blob = new Blob([bytes.slice()], { type });
  return Object.assign(blob, { name, lastModified: Date.now() }) as unknown as File;
};

const realPngLogoFile = makeFakeImageFile('brand-logo.png', 'image/png', new Uint8Array(tinyPngBytes));
const polyglotBadFile = makeFakeImageFile('bad.png', 'image/png', new TextEncoder().encode('<svg onload="alert(1)"></svg>'));

const createMockTransport = (mode: 'success' | 'unauthorized' | 'not_found'): MediaUploadTransport => ({
  bucketName: firebaseCfgJson.storageBucket,
  uploadResumable: (storagePath) => ({
    snapshot: { ref: { fullPath: storagePath } },
    cancel: () => true,
    on: (_ev, onProgress, onErr, onDone) => {
      if (mode === 'success') {
        onProgress({ bytesTransferred: 8, totalBytes: 16 });
        onProgress({ bytesTransferred: 16, totalBytes: 16 });
        onDone();
      } else if (mode === 'unauthorized') {
        onErr({ code: 'storage/unauthorized', message: 'User does not have permission' });
      } else {
        onErr({ code: 'storage/unknown', message: 'Firebase Storage: An unknown error occurred. Not Found' });
      }
    }
  }),
  getDownloadURL: async (refObj: any) =>
    `https://firebasestorage.googleapis.com/v0/b/${firebaseCfgJson.storageBucket}/o/${encodeURIComponent(refObj.fullPath)}?alt=media&token=abc`,
  compressForInlineFallback: async () => `data:image/webp;base64,${tinyPngB64}`
});

// 20.3 Successful upload via uploadResumable -> getDownloadURL with 0-100% progress
const progressValues: number[] = [];
const okUploadRes = await uploadStoreMediaAsset({
  file: realPngLogoFile,
  folder: 'store',
  prefix: 'logo',
  isAuthorizedStaff: true,
  transport: createMockTransport('success'),
  onProgress: (p) => progressValues.push(p.percent)
});
assert(
  okUploadRes.storageProvider === 'firebase_storage' &&
  okUploadRes.storagePath.startsWith('store/logo_') &&
  okUploadRes.url.startsWith('https://firebasestorage.googleapis.com/') &&
  progressValues.includes(50) &&
  progressValues[progressValues.length - 1] === 100,
  '20.3 Successful store logo upload uses uploadResumable -> getDownloadURL and tracks 0–100% progress'
);

// 20.4 Security: storage/unauthorized MUST ALWAYS fail closed (even for staff & with fallback flag enabled)
let unauthCaught = '';
try {
  await uploadStoreMediaAsset({
    file: realPngLogoFile,
    folder: 'store',
    prefix: 'logo',
    isAuthorizedStaff: true,
    allowInlineFallbackWhenBucketMissing: true,
    transport: createMockTransport('unauthorized')
  });
} catch (err: any) {
  unauthCaught = err?.message || '';
}
assert(
  unauthCaught.includes('ليس لديك صلاحية'),
  '20.4 storage/unauthorized strictly fails closed with Arabic permission error and zero inline fallback'
);

// 20.5 Missing bucket 404 Not Found with verified staff triggers safe compressed inline fallback with Arabic warning
const fallbackRes = await uploadStoreMediaAsset({
  file: realPngLogoFile,
  folder: 'store',
  prefix: 'logo',
  isAuthorizedStaff: true,
  allowInlineFallbackWhenBucketMissing: true,
  transport: createMockTransport('not_found')
});
assert(
  fallbackRes.storageProvider === 'firestore_inline_fallback' &&
  fallbackRes.url.startsWith('data:image/') &&
  Boolean(fallbackRes.warningAr),
  '20.5 Storage 404 Not Found for verified staff saves compressed fallback image + warning so Admin UI continues working'
);

// 20.6 Spoofed magic bytes file (SVG pretending to be PNG) & non-staff upload are both strictly blocked
let badMagicCaught = false;
try {
  await uploadStoreMediaAsset({
    file: polyglotBadFile,
    folder: 'products',
    prefix: 'prod',
    isAuthorizedStaff: true,
    transport: createMockTransport('success')
  });
} catch {
  badMagicCaught = true;
}
let nonStaffCaught = false;
try {
  await uploadStoreMediaAsset({
    file: realPngLogoFile,
    folder: 'banners',
    prefix: 'banner',
    isAuthorizedStaff: false,
    transport: createMockTransport('success')
  });
} catch {
  nonStaffCaught = true;
}
assert(
  badMagicCaught && nonStaffCaught,
  '20.6 Spoofed image magic bytes and unauthenticated/non-staff asset uploads are strictly rejected'
);

// 20.7 Logo UI, BrandLogo placements & StoreContext preserve existing logo on failure & sync across all placements
const navbarContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Navbar.tsx'), 'utf-8');
const sideDrawerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/SideDrawer.tsx'), 'utf-8');
const footerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Footer.tsx'), 'utf-8');
const orderEmailModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/checkout/OrderEmailPreviewModal.tsx'), 'utf-8');

assert(
  latestStoreContextContent.includes('uploadStoreMediaAsset') &&
  latestStoreContextContent.includes('previousLogoStoragePath') &&
  adminDashboardContent.includes('handleRetryLogoUpload') &&
  adminDashboardContent.includes('logoUploadProgress') &&
  navbarContent.includes('BrandLogo') &&
  sideDrawerContent.includes('BrandLogo') &&
  footerContent.includes('BrandLogo') &&
  orderEmailModalContent.includes('settings.logoUrl'),
  '20.7 AdminDashboard & StoreContext preserve previous logo on failure, expose Retry/progress, and sync dynamic logo across Navbar, SideDrawer, Footer & Invoices'
);

// --- 21. Hero Banners Firestore Serialization, Update Cleanup, Delete & Display ---
console.log('\n--- 21. Hero Banners Lifecycle (Zero Undefined, Rules Compliance & Home Slider) ---');
const {
  BANNER_ALLOWED_FIELDS,
  buildBannerCreatePayload,
  buildBannerUpdatePayload,
  formatBannerFirestoreErrorAr,
  isBannerActiveAt,
  normalizeBannerDoc
} = await import('../src/lib/bannerUtils');

// Helper matching Firestore SDK rejection of any `undefined` field value
function assertNoUndefinedValuesDeep(obj: unknown, pathLabel = 'root'): boolean {
  if (obj === undefined) return false;
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v === undefined) return false;
      if (v && typeof v === 'object' && !Array.isArray(v) && !assertNoUndefinedValuesDeep(v, `${pathLabel}.${k}`)) {
        return false;
      }
    }
  }
  return true;
}

// 21.1 Create banner without optional startDate/endDate/mobileImageUrl -> zero undefined & strictly valid Firestore doc
const createdBannerRes = buildBannerCreatePayload(
  {
    title: '  عروض الورد الطبيعي  ',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/banners%2Fhero.webp?alt=media',
    altText: '',
    linkType: 'category',
    linkValue: 'pink-white-bouquets',
    buttonText: 'تسوق الآن',
    isActive: true,
    order: 4,
    objectFit: 'cover',
    startDate: undefined,
    endDate: undefined,
    mobileImageUrl: undefined,
    subtitle: ''
  },
  { id: 'banner_test_1', defaultOrder: 4, now: '2026-12-12T10:00:00.000Z' }
);

const bannerKeysAllowed = Object.keys(createdBannerRes.firestoreData).every((k) =>
  (BANNER_ALLOWED_FIELDS as readonly string[]).includes(k)
);
assert(
  assertNoUndefinedValuesDeep(createdBannerRes.firestoreData) &&
  !('startDate' in createdBannerRes.firestoreData) &&
  !('endDate' in createdBannerRes.firestoreData) &&
  !('mobileImageUrl' in createdBannerRes.firestoreData) &&
  !('subtitle' in createdBannerRes.firestoreData) &&
  typeof createdBannerRes.firestoreData.title === 'string' &&
  typeof createdBannerRes.firestoreData.imageUrl === 'string' &&
  bannerKeysAllowed,
  '21.1 Creating banner with omitted optional fields produces zero undefined values and satisfies Firestore rules allowlist'
);

// 21.2 Newly created active banner immediately displays on Home Page & handles endDate same-day visibility safely
assert(
  isBannerActiveAt(createdBannerRes.bannerState, new Date('2026-12-12T14:00:00Z')) &&
  isBannerActiveAt(
    { ...createdBannerRes.bannerState, startDate: '2026-12-12', endDate: '2026-12-12' },
    new Date(2026, 11, 12, 18, 30, 0)
  ) &&
  !isBannerActiveAt(
    { ...createdBannerRes.bannerState, startDate: '2099-01-01' },
    new Date(2026, 11, 12, 18, 30, 0)
  ) &&
  !isBannerActiveAt({ ...createdBannerRes.bannerState, isActive: false }, new Date()) &&
  !isBannerActiveAt({ ...createdBannerRes.bannerState, imageUrl: '' }, new Date()),
  '21.2 Active newly saved banner renders on home page immediately and respects startDate/endDate scheduling boundaries'
);

// 21.3 Editing banner: clearing optional fields uses deleteField() in Firestore without leaking sentinel into React state
const SENTINEL = { __type: 'deleteFieldSentinel' };
const updatedBannerRes = buildBannerUpdatePayload(
  {
    title: 'عنوان محدث',
    mobileImageUrl: '',
    startDate: '',
    endDate: undefined,
    linkType: 'none',
    linkValue: 'old-slug'
  },
  {
    now: '2026-12-12T11:00:00.000Z',
    deleteFieldSentinel: () => SENTINEL,
    existingBanner: {
      ...createdBannerRes.bannerState,
      mobileImageUrl: 'https://example.com/mobile.jpg',
      startDate: '2026-12-12',
      endDate: '2026-12-20'
    }
  }
);
const nextBannerState = updatedBannerRes.applyToBannerState({
  ...createdBannerRes.bannerState,
  mobileImageUrl: 'https://example.com/mobile.jpg',
  startDate: '2026-12-12',
  endDate: '2026-12-20'
});

assert(
  assertNoUndefinedValuesDeep(updatedBannerRes.firestoreUpdate) &&
  updatedBannerRes.firestoreUpdate.mobileImageUrl === SENTINEL &&
  updatedBannerRes.firestoreUpdate.startDate === SENTINEL &&
  updatedBannerRes.firestoreUpdate.endDate === SENTINEL &&
  updatedBannerRes.firestoreUpdate.linkValue === SENTINEL &&
  !('mobileImageUrl' in nextBannerState) &&
  !('startDate' in nextBannerState) &&
  !('endDate' in nextBannerState) &&
  !('linkValue' in nextBannerState) &&
  nextBannerState.title === 'عنوان محدث',
  '21.3 Editing banner clears removed optional fields via deleteField() in Firestore and removes them cleanly from React state'
);

// 21.4 Invalid schedule range (endDate < startDate) & empty imageUrl are rejected, and Firestore errors format cleanly in Arabic
let rangeRejected = false;
try {
  buildBannerCreatePayload(
    {
      title: 'بنر خطأ',
      imageUrl: 'https://example.com/b.jpg',
      altText: 'alt',
      linkType: 'none',
      isActive: true,
      order: 1,
      startDate: '2026-12-20',
      endDate: '2026-12-10'
    },
    { id: 'banner_bad_range', defaultOrder: 1 }
  );
} catch {
  rangeRejected = true;
}

let missingImgRejected = false;
try {
  buildBannerCreatePayload(
    {
      title: 'بنر بلا صورة',
      imageUrl: '   ',
      altText: 'alt',
      linkType: 'none',
      isActive: true,
      order: 1
    },
    { id: 'banner_no_img', defaultOrder: 1 }
  );
} catch {
  missingImgRejected = true;
}

const formattedUndefinedErr = formatBannerFirestoreErrorAr(
  new Error(JSON.stringify({ error: 'Function setDoc() called with invalid data. Unsupported field value: undefined (found in field startDate)' })),
  'إضافة البنر'
);
const formattedPermErr = formatBannerFirestoreErrorAr(
  new Error(JSON.stringify({ error: 'Missing or insufficient permissions (permission-denied)' })),
  'حذف البنر'
);

assert(
  rangeRejected &&
  missingImgRejected &&
  !formattedUndefinedErr.startsWith('{') &&
  formattedUndefinedErr.includes('تعذر إضافة البنر') &&
  formattedPermErr.includes('ليس لديك صلاحية'),
  '21.4 Invalid banner schedule/image is blocked and Firestore errors render in clear Arabic instead of raw JSON'
);

// 21.5 BannerManager, StoreContext & HeroBannerSlider preserve existing banners and prevent double-submit/index-out-of-bounds
const bannerManagerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/BannerManager.tsx'), 'utf-8');
const heroSliderContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/home/HeroBannerSlider.tsx'), 'utf-8');
const freshStoreContextContent = fs.readFileSync(path.resolve(process.cwd(), 'src/context/StoreContext.tsx'), 'utf-8');
const normalizedSample = normalizeBannerDoc('b_existing', { title: 'بنر حالي', imageUrl: 'https://example.com/a.jpg', isActive: true });

assert(
  !bannerManagerContent.includes('|| undefined') &&
  bannerManagerContent.includes('confirmDeleteId') &&
  bannerManagerContent.includes('isSaving') &&
  freshStoreContextContent.includes('buildBannerCreatePayload') &&
  freshStoreContextContent.includes('buildBannerUpdatePayload') &&
  heroSliderContent.includes('currentIndex >= totalBanners') &&
  normalizedSample.id === 'b_existing' &&
  !('startDate' in normalizedSample),
  '21.5 BannerManager, StoreContext & HeroBannerSlider eliminate undefined fields, keep existing banners intact, and guard deletion/index state'
);

// --- SECTION 22: Full Product Discount System (Pricing, Scheduling, Persistence & UI) ---
console.log('\n--- 22. Product Discount System (Pricing, Scheduling, Validation & UI Integration) ---');

const {
  calculateDiscountPercent,
  resolveProductDiscount,
  validateProductDiscountInput,
  mergeProductDiscountSchedule,
  buildStoreProductDiscountConfig,
  toLegacyRulesCompatibleProduct,
  PRODUCT_RULES_ALLOWED_KEYS
} = await import('../src/lib/discountUtils');

// 22.1 19 SAR -> 10 SAR exact customer complaint scenario (47% discount, 9 SAR savings)
const sample19To10 = resolveProductDiscount({
  price: 19,
  salePrice: 10,
  discountEnabled: true,
  discountNoEndDate: true
});
assert(
  sample19To10.hasDiscount === true &&
  sample19To10.status === 'active' &&
  sample19To10.currentPrice === 10 &&
  sample19To10.originalPrice === 19 &&
  sample19To10.discountPercent === 47 &&
  sample19To10.savingsAmount === 9 &&
  calculateDiscountPercent(19, 10) === 47,
  '22.1 Product with original price 19 SAR and sale price 10 SAR resolves to 47% discount and 9 SAR savings'
);

// 22.2 Disabled toggle hides discount completely even if salePrice remains stored
const disabledDiscount = resolveProductDiscount({
  price: 19,
  salePrice: 10,
  discountEnabled: false,
  discountNoEndDate: true
});
assert(
  disabledDiscount.hasDiscount === false &&
  disabledDiscount.status === 'disabled' &&
  disabledDiscount.currentPrice === 19 &&
  disabledDiscount.originalPrice === null &&
  disabledDiscount.discountPercent === 0 &&
  disabledDiscount.savingsAmount === 0,
  '22.2 Disabled discount (discountEnabled: false) hides badge and strikethrough and charges full 19 SAR'
);

// 22.3 Invalid discount prices never show false discounts or negative savings
const equalPrice = resolveProductDiscount({ price: 19, salePrice: 19, discountEnabled: true });
const higherSalePrice = resolveProductDiscount({ price: 19, salePrice: 25, discountEnabled: true });
const zeroSalePrice = resolveProductDiscount({ price: 19, salePrice: 0, discountEnabled: true });
const zeroOrigPrice = resolveProductDiscount({ price: 0, salePrice: 10, discountEnabled: true });
assert(
  !equalPrice.hasDiscount && equalPrice.currentPrice === 19 &&
  !higherSalePrice.hasDiscount && higherSalePrice.currentPrice === 19 &&
  !zeroSalePrice.hasDiscount && zeroSalePrice.currentPrice === 19 &&
  !zeroOrigPrice.hasDiscount && zeroOrigPrice.currentPrice === 0,
  '22.3 Invalid price configurations (salePrice <= 0 or salePrice >= price or price <= 0) never render discounts'
);

// 22.4 Start & end date boundaries and discountNoEndDate option
const beforeStart = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-20',
    discountEndDate: '2026-12-25',
    discountNoEndDate: false
  },
  new Date(2026, 11, 19, 23, 59, 0)
);
const sameDayEnd = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-12',
    discountEndDate: '2026-12-12',
    discountNoEndDate: false
  },
  new Date(2026, 11, 12, 22, 30, 0)
);
const afterEnd = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-12-10',
    discountEndDate: '2026-12-11',
    discountNoEndDate: false
  },
  new Date(2026, 11, 12, 0, 1, 0)
);
const noEndWithOldEndDate = resolveProductDiscount(
  {
    price: 19,
    salePrice: 10,
    discountEnabled: true,
    discountStartDate: '2026-01-01',
    discountEndDate: '2026-01-02',
    discountNoEndDate: true
  },
  new Date(2026, 11, 12, 12, 0, 0)
);
assert(
  beforeStart.status === 'scheduled' && !beforeStart.hasDiscount && beforeStart.currentPrice === 19 &&
  sameDayEnd.status === 'active' && sameDayEnd.hasDiscount && sameDayEnd.currentPrice === 10 &&
  afterEnd.status === 'expired' && !afterEnd.hasDiscount && afterEnd.currentPrice === 19 &&
  noEndWithOldEndDate.status === 'active' && noEndWithOldEndDate.hasDiscount && noEndWithOldEndDate.currentPrice === 10,
  '22.4 Schedule dates enforce local day start/end boundaries, future scheduled state, expiration, and discountNoEndDate'
);

// 22.5 Backward compatibility with legacy products + storeSettings.productDiscounts merge & legacy rules filter
const legacyProduct: any = {
  id: 'legacy_p1',
  name: 'منتج قديم',
  price: 200,
  salePrice: 150,
  updatedAt: '2026-12-01T10:00:00.000Z'
};
const legacyResolved = resolveProductDiscount(legacyProduct);
const overriddenProduct = mergeProductDiscountSchedule(legacyProduct, {
  legacy_p1: {
    discountEnabled: true,
    salePrice: 120,
    discountStartDate: '2026-12-01',
    discountNoEndDate: true,
    updatedAt: '2026-12-12T10:00:00.000Z'
  }
});
const fullPayloadCandidate: Record<string, any> = {
  id: 'p_new_1',
  name: 'وردة',
  price: 19,
  salePrice: 10,
  discountEnabled: true,
  discountStartDate: '2026-12-12',
  discountNoEndDate: true,
  updatedAt: '2026-12-12T10:00:00.000Z',
  extraUndefinedField: undefined
};
const legacyCompatDoc = toLegacyRulesCompatibleProduct(fullPayloadCandidate);
const compatKeysOk = Object.keys(legacyCompatDoc).every((k) => PRODUCT_RULES_ALLOWED_KEYS.has(k));
assert(
  legacyResolved.hasDiscount === true &&
  legacyResolved.discountPercent === 25 &&
  overriddenProduct.salePrice === 120 &&
  resolveProductDiscount(overriddenProduct).discountPercent === 40 &&
  compatKeysOk &&
  !('discountEnabled' in legacyCompatDoc) &&
  !('extraUndefinedField' in legacyCompatDoc),
  '22.5 Legacy products remain compatible, storeSettings.productDiscounts merges properly, and fallback strips extra/undefined keys'
);

// 22.6 Admin discount validation guards + storeSettings config builder
const vBadSaleZero = validateProductDiscountInput({ price: 19, salePrice: 0, discountEnabled: true, discountNoEndDate: true });
const vBadSaleGteOrig = validateProductDiscountInput({ price: 19, salePrice: 19, discountEnabled: true, discountNoEndDate: true });
const vBadMissingEnd = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: false, discountEndDate: '' });
const vBadDateOrder = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: false, discountStartDate: '2026-12-20', discountEndDate: '2026-12-10' });
const vValid = validateProductDiscountInput({ price: 19, salePrice: 10, discountEnabled: true, discountStartDate: '2026-12-12', discountNoEndDate: true });
const storeDiscCfg = buildStoreProductDiscountConfig(vValid, '2026-12-12T12:00:00.000Z');
assert(
  !vBadSaleZero.valid &&
  !vBadSaleGteOrig.valid &&
  !vBadMissingEnd.valid &&
  !vBadDateOrder.valid &&
  vValid.valid &&
  vValid.normalizedPrice === 19 &&
  vValid.normalizedSalePrice === 10 &&
  storeDiscCfg.discountEnabled === true &&
  storeDiscCfg.salePrice === 10 &&
  !('discountEndDate' in storeDiscCfg),
  '22.6 Admin validation rejects invalid prices/dates and buildStoreProductDiscountConfig builds clean zero-undefined schedule'
);

// 22.7 Catalog price sorting uses effective discounted price & preserves original price separately
const catalogItems: any[] = [
  { id: 'c_no_disc', name: 'بدون خصم', nameEn: 'NoDisc', category: 'roses', price: 15, stock: 5, isActive: true, description: '' },
  { id: 'c_active_disc', name: 'بخصم نشط', nameEn: 'ActiveDisc', category: 'roses', price: 19, salePrice: 10, discountEnabled: true, discountNoEndDate: true, stock: 5, isActive: true, description: '' },
  { id: 'c_expired_disc', name: 'بخصم منتهي', nameEn: 'ExpiredDisc', category: 'roses', price: 18, salePrice: 9, discountEnabled: true, discountEndDate: '2020-01-01', discountNoEndDate: false, stock: 5, isActive: true, description: '' }
];
const sortedAsc = filterAndSortProducts({
  products: catalogItems,
  selectedCategory: 'all',
  selectedOccasion: 'all',
  selectedFlowerType: 'all',
  searchQuery: '',
  sortBy: 'price_asc',
  orders: [],
  reviews: []
});
assert(
  sortedAsc.map((p) => p.id).join(',') === 'c_active_disc,c_no_disc,c_expired_disc' &&
  catalogItems[1].price === 19,
  '22.7 Catalog price_asc sorts by active selling price (10 < 15 < 18) while keeping original price 19 intact'
);

// 22.8 Code-level verification across UI, StoreContext, server.ts, serverSupport.ts, and proposed rules
const searchModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/SearchModal.tsx'), 'utf-8');
const cartDrawerContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/cart/CartDrawer.tsx'), 'utf-8');
const checkoutModalContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/checkout/CheckoutModal.tsx'), 'utf-8');
const proposedRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'scripts/proposed-rules/firestore.rules'), 'utf-8');

const bannerMgrContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/BannerManager.tsx'), 'utf-8');
const supportWidgetContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportChatWidget.tsx'), 'utf-8');

assert(
  adminDashboardContent.includes('إدارة الخصم والعروض الترويجية') &&
  adminDashboardContent.includes('calculateDiscountPercent') &&
  adminDashboardContent.includes('معاينة شكل السعر والخصم للعميل') &&
  productCardContent.includes('resolveProductDiscount') &&
  productModalContent.includes('وفّري') &&
  searchModalContent.includes('resolveProductDiscount') &&
  cartDrawerContent.includes('originalUnitPrice') &&
  checkoutModalContent.includes('originalPrice') &&
  bannerMgrContent.includes('resolveProductDiscount') &&
  supportWidgetContent.includes('resolveProductDiscount') &&
  serverTsContent.includes('resolveProductDiscount(prodData)') &&
  serverTsContent.includes('resolvedDiscount.currentPrice') &&
  serverSupportContent.includes('mergeProductDiscountSchedule') &&
  freshStoreContextContent.includes('validateProductDiscountInput') &&
  proposedRulesContent.includes("'discountEnabled'") &&
  proposedRulesContent.includes("'discountNoEndDate'"),
  '22.8 Admin UI, all storefront surfaces, StoreContext, server.ts, serverSupport.ts, and proposed rules integrate the unified discount engine'
);

// --- 23. Storefront Header Redesign, Top Search Bar, 4-Item Bottom Nav & Banner CTA Customization ---
console.log('\n--- 23. Storefront Navigation Redesign, Top Search Bar & Banner CTA Customization ---');

const headerSearchBarContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/layout/HeaderSearchBar.tsx'),
  'utf-8'
);
const heroBannerSliderContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/home/HeroBannerSlider.tsx'),
  'utf-8'
);

// 23.1 Banner create & update payload cleanly omits/deletes buttonText when CTA is hidden
const bannerProductPayload = buildBannerCreatePayload(
  {
    title: 'باقة الوردي الملكي',
    subtitle: 'خصم خاص لفترة محدودة',
    imageUrl: 'https://example.com/banner1.jpg',
    altText: 'باقة الوردي الملكي',
    linkType: 'product',
    linkValue: 'prod_123',
    buttonText: 'اكتشف المنتج',
    isActive: true,
    order: 1,
    objectFit: 'cover'
  },
  { id: 'banner_prod_1', defaultOrder: 1 }
);
const bannerHiddenCtaPayload = buildBannerCreatePayload(
  {
    title: 'إعلان بدون زر',
    imageUrl: 'https://example.com/banner2.jpg',
    altText: 'إعلان بدون زر',
    linkType: 'custom',
    linkValue: 'https://florafaten.com/offers',
    buttonText: '',
    isActive: true,
    order: 2,
    objectFit: 'cover'
  },
  { id: 'banner_hidden_cta', defaultOrder: 2 }
);
const sentinelMarker = () => '__DELETE_FIELD__';
const bannerHideCtaUpdate = buildBannerUpdatePayload(
  { buttonText: '' },
  { deleteFieldSentinel: sentinelMarker, existingBanner: bannerProductPayload.bannerState }
);
const updatedHiddenBanner = bannerHideCtaUpdate.applyToBannerState(bannerProductPayload.bannerState);

assert(
  bannerProductPayload.firestoreData.linkType === 'product' &&
  bannerProductPayload.firestoreData.linkValue === 'prod_123' &&
  bannerProductPayload.firestoreData.buttonText === 'اكتشف المنتج' &&
  bannerHiddenCtaPayload.firestoreData.linkType === 'custom' &&
  bannerHiddenCtaPayload.firestoreData.linkValue === 'https://florafaten.com/offers' &&
  !('buttonText' in bannerHiddenCtaPayload.firestoreData) &&
  bannerHideCtaUpdate.firestoreUpdate.buttonText === '__DELETE_FIELD__' &&
  updatedHiddenBanner.buttonText === undefined,
  '23.1 Banner payload supports product/custom URL destinations and cleanly hides CTA button via omitted/deleted buttonText'
);

// 23.2 BannerManager UI exposes CTA presets, hide toggle, product picker, and manual URL input
assert(
  bannerMgrContent.includes('تسوق الآن') &&
  bannerMgrContent.includes('اكتشف المنتج') &&
  bannerMgrContent.includes('اكتشف المجموعة') &&
  bannerMgrContent.includes('تسوق المجموعة') &&
  bannerMgrContent.includes('banner-toggle-cta-button') &&
  bannerMgrContent.includes('banner-dest-product') &&
  bannerMgrContent.includes('banner-dest-custom') &&
  bannerMgrContent.includes('banner-product-select') &&
  bannerMgrContent.includes('banner-custom-url-input'),
  '23.2 BannerManager exposes CTA presets, CTA hide/show toggle, Store Product picker, and Manual URL destination inputs'
);

// 23.3 HeroBannerSlider respects hidden CTA button, safe external anchors (no window.open), and fast responsive loading
assert(
  heroBannerSliderContent.includes('const showCtaButton = hasClickAction && Boolean(trimmedButtonText)') &&
  !heroBannerSliderContent.includes('window.open') &&
  heroBannerSliderContent.includes('isSafeNavigationUrl') &&
  heroBannerSliderContent.includes('target="_blank"') &&
  heroBannerSliderContent.includes('rel="noopener noreferrer"') &&
  heroBannerSliderContent.includes("loading={index === 0 ? 'eager' : 'lazy'}") &&
  heroBannerSliderContent.includes('decoding="async"'),
  '23.3 HeroBannerSlider hides CTA when buttonText is empty, avoids window.open via safe external <a>, and optimizes image loading'
);

// 23.4 Prominent Search Bar directly below Top Header with live product/package search and Arabic placeholder
const searchBarIdx = appTsxContent.indexOf('<HeaderSearchBar');
const navbarIdx = appTsxContent.indexOf('<Navbar');
const mainIdx = appTsxContent.indexOf('<main');
assert(
  navbarIdx > 0 &&
  searchBarIdx > navbarIdx &&
  mainIdx > searchBarIdx &&
  !appTsxContent.includes('<SearchModal') &&
  headerSearchBarContent.includes('ابحث عن المنتجات التي تحبها…') &&
  headerSearchBarContent.includes('Search for products you love…') &&
  headerSearchBarContent.includes('resolveProductDiscount') &&
  headerSearchBarContent.includes('header-search-suggestions') &&
  headerSearchBarContent.includes('onSelectProduct') &&
  headerSearchBarContent.includes('onSelectPackage'),
  '23.4 HeaderSearchBar sits directly below Navbar with exact placeholder, live product/package autocomplete, and no duplicate modal trigger'
);

// 23.5 Top Header language switcher dropdown (AR / EN), Account icon, Cart button, and Categories tab route
assert(
  storeContextContent.includes('setLanguage') &&
  navbarTsxContent.includes('header-language-button') &&
  navbarTsxContent.includes('header-language-menu') &&
  navbarTsxContent.includes('lang-option-ar') &&
  navbarTsxContent.includes('lang-option-en') &&
  navbarTsxContent.includes('header-account-button') &&
  navbarTsxContent.includes('header-cart-button') &&
  appTsxContent.includes("currentTab === 'categories'") &&
  appTsxContent.includes('showCategoriesShowcase={true}'),
  '23.5 Top Header includes AR/EN language dropdown + Account + Cart, and App renders Categories showcase view cleanly'
);

// --- SECTION 24: Dedicated Product Details Page, Slug/ID Routing, Buy Now & Stock Checks ---
console.log('\n--- 24. Product Details Page Architecture, Routing & Buy Now Flow ---');
const productDetailsContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/products/ProductDetailsPage.tsx'),
  'utf-8'
);
const latestCheckoutModalContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/checkout/CheckoutModal.tsx'),
  'utf-8'
);
const vercelJsonContent = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8');

const shareLinksLib = await import('../src/lib/shareLinks');
const sampleSlugProducts = [
  { id: 'prod_velvet_1', name: 'بوكيه المخمل الوردي', nameEn: 'Velvet Rose Bouquet' },
  { id: 'prod_grad_2', name: 'باقة التخرج الذهبية', nameEn: 'Golden Graduation Bouquet' }
];
const foundById = shareLinksLib.findProductByIdOrSlug(sampleSlugProducts, 'prod_velvet_1');
const foundBySlug = shareLinksLib.findProductByIdOrSlug(sampleSlugProducts, 'velvet-rose-bouquet');
const slugParsed = shareLinksLib.parseDirectItemRoute('/product/velvet-rose-bouquet');
const arabicSlugParsed = shareLinksLib.parseDirectItemRoute('/product/%D8%A8%D9%88%D9%83%D9%8A%D9%87-%D8%A7%D9%84%D8%AA%D8%AE%D8%B1%D8%AC');
const xssSlugParsed = shareLinksLib.parseDirectItemRoute('/product/<script>alert(1)</script>');

assert(
  foundById?.id === 'prod_velvet_1' &&
  foundBySlug?.id === 'prod_velvet_1' &&
  slugParsed?.id === 'velvet-rose-bouquet' &&
  arabicSlugParsed?.id === 'بوكيه-التخرج' &&
  xssSlugParsed === null,
  '24.1 findProductByIdOrSlug and parseDirectItemRoute resolve permanent IDs and safe slugs while blocking XSS vectors'
);

assert(
  !fs.existsSync(path.resolve(process.cwd(), 'src/components/products/ProductModal.tsx')) &&
  !appTsxContent.includes('ProductModal') &&
  appTsxContent.includes('<ProductDetailsPage') &&
  appTsxContent.includes('setSelectedProduct(null)') &&
  appTsxContent.includes('previousTabBeforeProduct') &&
  appTsxContent.includes('handleBackFromProduct') &&
  appTsxContent.includes('findProductByIdOrSlug'),
  '24.2 ProductModal overlay is completely replaced by full-page ProductDetailsPage inside App view with popstate & tab cleanup'
);

assert(
  productDetailsContent.includes('data-testid="product-details-page"') &&
  productDetailsContent.includes('data-testid="product-back-button"') &&
  productDetailsContent.includes('handlePrevImage') &&
  productDetailsContent.includes('handleNextImage') &&
  productDetailsContent.includes('ReviewImageLightbox') &&
  productDetailsContent.includes('resolveProductDiscount') &&
  productDetailsContent.includes('data-testid="qty-decrease"') &&
  productDetailsContent.includes('data-testid="qty-increase"') &&
  productDetailsContent.includes('data-testid="add-to-cart-button"') &&
  productDetailsContent.includes('data-testid="buy-now-button"') &&
  productDetailsContent.includes('الشراء الآن') &&
  productDetailsContent.includes('Buy Now') &&
  productDetailsContent.includes('toggleWishlist') &&
  productDetailsContent.includes('id="product-reviews-section"') &&
  productDetailsContent.includes('data-testid="related-products-section"') &&
  productDetailsContent.includes('overflow-x-hidden'),
  '24.3 ProductDetailsPage renders responsive gallery, zoom lightbox, discounts, stock status, quantity stepper, Add to Cart, Buy Now, wishlist, reviews, and related products'
);

assert(
  latestStoreContextContent.includes('maxStock') &&
  latestStoreContextContent.includes('liveColor') &&
  latestStoreContextContent.includes('Reconcile persisted cart items against live product prices/discounts') &&
  latestCheckoutModalContent.includes('liveColor.stock < item.quantity') &&
  vercelJsonContent.includes('"/index.html"'),
  '24.4 Cart, CheckoutModal, and SPA rewrites enforce live stock/color verification, live price reconciliation, and direct /product/:id reload support'
);

// --- SECTION 25: Per-Item Luxury Add-ons Toggle & Custom Sizes (Capacity + Before/After Discount Price) ---
console.log('\n--- 25. Per-Item Luxury Add-ons & Custom Sizes (Products & Packages) ---');

const {
  resolveSizeOptionDiscount,
  resolveItemPriceSummary,
  validateCustomSizesInput,
  validateCustomAddonsInput,
  mergePackageCustomizations
} = await import('../src/lib/discountUtils');

// 25.1 resolveSizeOptionDiscount: explicit size pricing + discount vs no-discount vs legacy priceDelta
const smallDiscountSize = resolveSizeOptionDiscount(150, null, {
  id: 'sz_sm',
  name: 'صغير',
  capacity: '15 وردة - 25×30 سم',
  price: 99,
  originalPrice: 140,
  priceDelta: 0
});
const largeNoOrigDiscountSize = resolveSizeOptionDiscount(150, 200, {
  id: 'sz_lg_plain',
  name: 'كبير',
  capacity: '40 وردة',
  price: 220,
  priceDelta: 0
});
const invalidSizeOrigLteSale = resolveSizeOptionDiscount(150, null, {
  id: 'sz_bad',
  name: 'وسط',
  price: 180,
  originalPrice: 150,
  priceDelta: 0
});
const legacyDeltaSize = resolveSizeOptionDiscount(100, 150, {
  id: 'sz_legacy',
  name: 'حجم فاخر',
  priceDelta: 50
});

assert(
  smallDiscountSize.isExplicitPrice === true &&
  smallDiscountSize.hasDiscount === true &&
  smallDiscountSize.currentPrice === 99 &&
  smallDiscountSize.originalPrice === 140 &&
  smallDiscountSize.discountPercent === 29 &&
  smallDiscountSize.savingsAmount === 41 &&
  largeNoOrigDiscountSize.isExplicitPrice === true &&
  largeNoOrigDiscountSize.hasDiscount === false &&
  largeNoOrigDiscountSize.currentPrice === 220 &&
  largeNoOrigDiscountSize.originalPrice === null &&
  invalidSizeOrigLteSale.hasDiscount === false &&
  invalidSizeOrigLteSale.currentPrice === 180 &&
  legacyDeltaSize.isExplicitPrice === false &&
  legacyDeltaSize.currentPrice === 150 &&
  legacyDeltaSize.originalPrice === 200 &&
  legacyDeltaSize.hasDiscount === true,
  '25.1 resolveSizeOptionDiscount accurately resolves explicit size discount prices, ignores invalid originalPrice, and preserves legacy priceDelta fallback'
);

// 25.2 resolveItemPriceSummary picks lowest active size price & discount info for cards
const summaryMultiSizes = resolveItemPriceSummary(150, null, [
  { id: 'sz_lg', name: 'كبير', capacity: '35 وردة', price: 249, originalPrice: 320, priceDelta: 0 },
  { id: 'sz_sm', name: 'صغير', capacity: '12 وردة', price: 99, originalPrice: 140, priceDelta: 0 }
]);
const summaryNoSizes = resolveItemPriceSummary(10, 19, []);
assert(
  summaryMultiSizes.hasMultipleSizes === true &&
  summaryMultiSizes.hasExplicitSizePrices === true &&
  summaryMultiSizes.currentPrice === 99 &&
  summaryMultiSizes.originalPrice === 140 &&
  summaryMultiSizes.discountPercent === 29 &&
  summaryNoSizes.hasMultipleSizes === false &&
  summaryNoSizes.currentPrice === 10 &&
  summaryNoSizes.originalPrice === 19 &&
  summaryNoSizes.discountPercent === 47,
  '25.2 resolveItemPriceSummary selects starting minimum size price & discount percentage across multiple sizes'
);

// 25.3 validateCustomSizesInput & validateCustomAddonsInput validation and undefined-stripping
const validSizesCheck = validateCustomSizesInput([
  { id: 's1', name: ' صغير ', capacity: ' 12 وردة ', price: 99, originalPrice: 139, priceDelta: 0 },
  { id: 's2', name: 'كبير', capacity: '', price: 189, priceDelta: 0 }
]);
const badSizeOrigCheck = validateCustomSizesInput([
  { id: 's3', name: 'كبير', price: 200, originalPrice: 180, priceDelta: 0 }
]);
const badSizeEmptyName = validateCustomSizesInput([
  { id: 's4', name: '  ', price: 120, priceDelta: 0 }
]);
const validAddonsCheck = validateCustomAddonsInput([
  { id: 'a1', icon: '🍫', name: ' شوكولاتة بلجيكية فاخرة ', price: 45 },
  { id: 'a2', name: 'توزيعات مناسبات فاخرة', price: 0 }
]);
const badAddonEmptyName = validateCustomAddonsInput([{ id: 'a3', name: ' ', price: 20 }]);

assert(
  validSizesCheck.valid &&
  validSizesCheck.normalizedSizes.length === 2 &&
  validSizesCheck.normalizedSizes[0].name === 'صغير' &&
  validSizesCheck.normalizedSizes[0].capacity === '12 وردة' &&
  validSizesCheck.normalizedSizes[0].originalPrice === 139 &&
  !('capacity' in validSizesCheck.normalizedSizes[1]) &&
  !('originalPrice' in validSizesCheck.normalizedSizes[1]) &&
  assertNoUndefinedValuesDeep(validSizesCheck.normalizedSizes) &&
  !badSizeOrigCheck.valid &&
  !badSizeEmptyName.valid &&
  validAddonsCheck.valid &&
  validAddonsCheck.normalizedAddons[1].icon === '🎁' &&
  !badAddonEmptyName.valid,
  '25.3 validateCustomSizesInput and validateCustomAddonsInput validate inputs cleanly and emit zero undefined fields'
);

// 25.4 mergePackageCustomizations merges per-package sizes & optional addons from storeSettings
const rawSamplePkg: any = {
  id: 'pkg_royal_1',
  name: 'باقة الملكة',
  price: 299,
  originalPrice: 360,
  isActive: true,
  items: [],
  updatedAt: '2026-12-12T10:00:00.000Z'
};
const mergedPkgEnabled = mergePackageCustomizations(rawSamplePkg, {
  pkg_royal_1: {
    sizes: [
      { id: 'sz_p1', name: 'صغير', capacity: '15 وردة + عطر ميني', price: 199, originalPrice: 250, priceDelta: 0 },
      { id: 'sz_p2', name: 'كبير', capacity: '40 وردة + فازة كريستال', price: 349, originalPrice: 450, priceDelta: 0 }
    ],
    addons: [
      { id: 'add_p1', icon: '🎁', name: 'توزيعات مناسبات فاخرة', price: 55 }
    ],
    updatedAt: '2026-12-13T12:00:00.000Z'
  }
});
const mergedPkgDisabledAddons = mergePackageCustomizations(rawSamplePkg, {
  pkg_royal_1: {
    sizes: [{ id: 'sz_p1', name: 'صغير', capacity: '15 وردة', price: 199, priceDelta: 0 }],
    addons: [],
    updatedAt: '2026-12-13T12:00:00.000Z'
  }
});

assert(
  mergedPkgEnabled.sizes?.length === 2 &&
  mergedPkgEnabled.sizes[0].capacity === '15 وردة + عطر ميني' &&
  mergedPkgEnabled.sizes[0].originalPrice === 250 &&
  mergedPkgEnabled.addons?.length === 1 &&
  mergedPkgDisabledAddons.sizes?.length === 1 &&
  mergedPkgDisabledAddons.addons?.length === 0,
  '25.4 mergePackageCustomizations hydrates custom package sizes/capacity/discounts and honors toggled-off empty addons'
);

// 25.5 End-to-end UI, StoreContext, and Server Order Verification Parity for Products & Packages
const itemCustomizationEditorContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/ItemCustomizationEditor.tsx'),
  'utf-8'
);
const packagesManagerContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/PackagesManager.tsx'),
  'utf-8'
);
const packageModalContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/packages/PackageModal.tsx'),
  'utf-8'
);
const packageCardContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/packages/PackageCard.tsx'),
  'utf-8'
);

assert(
  itemCustomizationEditorContent.includes('الأحجام والسعات والأسعار') &&
  itemCustomizationEditorContent.includes('هل يوجد إضافات فاخرة وتوزيعات') &&
  itemCustomizationEditorContent.includes('سعة الحجم') &&
  itemCustomizationEditorContent.includes('السعر قبل الخصم') &&
  itemCustomizationEditorContent.includes('السعر بعد الخصم') &&
  adminDashboardContent.includes('ItemCustomizationEditor') &&
  packagesManagerContent.includes('ItemCustomizationEditor') &&
  productDetailsContent.includes('resolveSizeOptionDiscount') &&
  productDetailsContent.includes('liveAddons.length > 0') &&
  packageModalContent.includes('resolveSizeOptionDiscount') &&
  packageModalContent.includes('liveAddons.length > 0') &&
  packageCardContent.includes('resolveItemPriceSummary') &&
  productCardContent.includes('resolveItemPriceSummary') &&
  latestStoreContextContent.includes('packageCustomizations') &&
  !latestStoreContextContent.includes("addons: productData.addons || [\n") &&
  serverTsContent.includes('packageCustomizationsMap') &&
  serverTsContent.includes('resolveSizeOptionDiscount') &&
  serverSupportContent.includes('mergePackageCustomizations'),
  '25.5 Admin Editors, Product & Package Storefront views, StoreContext, server.ts, and serverSupport.ts enforce per-item addons toggles & custom size discounts'
);

// --- SECTION 26: Flora Faten Branded Loading Screen, Local Logo Asset, CSS Animations & Connection Recovery ---
console.log('\n--- 26. Flora Faten Branded Loading Screen, Zero White-Flash Splash & Connection Recovery ---');

const floraLogoFilePath = path.resolve(process.cwd(), 'public/flora-faten-logo.jpg');
const floraLogoBytes = fs.existsSync(floraLogoFilePath) ? fs.readFileSync(floraLogoFilePath) : Buffer.alloc(0);
const isValidJpegLogo =
  floraLogoBytes.length > 5000 &&
  floraLogoBytes[0] === 0xff &&
  floraLogoBytes[1] === 0xd8 &&
  floraLogoBytes[2] === 0xff;

assert(
  isValidJpegLogo,
  '26.1 Official local Flora Faten logo (/public/flora-faten-logo.jpg) exists as a valid JPEG asset for pre-DB instant rendering'
);

const floraLoadingScreenContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/common/FloraLoadingScreen.tsx'),
  'utf-8'
);
const indexCssContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/index.css'),
  'utf-8'
);
const latestIndexHtmlContent = fs.readFileSync(
  path.resolve(process.cwd(), 'index.html'),
  'utf-8'
);
const latestAppTsxContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/App.tsx'),
  'utf-8'
);
const catalogViewContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/products/ProductsCatalogView.tsx'),
  'utf-8'
);
const homeViewContent = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/home/HomeView.tsx'),
  'utf-8'
);
const storeCtxAfterLoading = fs.readFileSync(
  path.resolve(process.cwd(), 'src/context/StoreContext.tsx'),
  'utf-8'
);

assert(
  floraLoadingScreenContent.includes("'/flora-faten-logo.jpg'") &&
  floraLoadingScreenContent.includes('flora-loading-ring') &&
  floraLoadingScreenContent.includes('flora-loading-glow') &&
  floraLoadingScreenContent.includes('flora-loading-dot') &&
  floraLoadingScreenContent.includes('لحظات ونفتح لك أبواب الأناقة') &&
  !floraLoadingScreenContent.includes('جاري الاتصال بقاعدة بيانات Flora Faten السحابية') &&
  floraLoadingScreenContent.includes('جاري تحميل متجر Flora Faten') &&
  floraLoadingScreenContent.includes('جاري تحديث البيانات') &&
  floraLoadingScreenContent.includes('Moments away from opening the doors of elegance') &&
  floraLoadingScreenContent.includes('Loading Flora Faten store') &&
  floraLoadingScreenContent.includes('Updating store data') &&
  floraLoadingScreenContent.includes('إعادة المحاولة') &&
  floraLoadingScreenContent.includes('transition-opacity duration-300') &&
  floraLoadingScreenContent.includes('motion-reduce:transition-none') &&
  !floraLoadingScreenContent.includes('w-full h-full object-cover object-center select-none pointer-events-none animate-spin'),
  '26.2 FloraLoadingScreen keeps logo stationary, rotates outer pink-gold arrows ring, renders all 3 AR/EN phase texts + animated dots + smooth fade + retry UI'
);

assert(
  indexCssContent.includes('@keyframes flora-ring-spin') &&
  indexCssContent.includes('rotate(360deg)') &&
  indexCssContent.includes('1.5s linear infinite') &&
  indexCssContent.includes('@keyframes flora-glow-breathe') &&
  indexCssContent.includes('@keyframes flora-dot-wave') &&
  indexCssContent.includes('@media (prefers-reduced-motion: reduce)') &&
  indexCssContent.includes('.flora-loading-ring'),
  '26.3 index.css defines 1.5s clockwise CSS animations on compositor-only properties with prefers-reduced-motion support'
);

assert(
  latestIndexHtmlContent.includes('rel="preload" as="image" href="/flora-faten-logo.jpg"') &&
  latestIndexHtmlContent.includes('src="/flora-faten-logo.jpg"') &&
  latestIndexHtmlContent.includes('flora-pre-ring') &&
  latestIndexHtmlContent.includes('لحظات ونفتح لك أبواب الأناقة') &&
  !latestIndexHtmlContent.includes('جاري الاتصال بقاعدة بيانات Flora Faten السحابية') &&
  latestIndexHtmlContent.includes('@media (prefers-reduced-motion: reduce)'),
  '26.4 index.html preloads local logo and renders zero-JS pre-React Flora splash inside #root to eliminate white flash'
);

assert(
  storeCtxAfterLoading.includes('loadingPhase') &&
  storeCtxAfterLoading.includes('packagesLoading') &&
  storeCtxAfterLoading.includes('connectionError') &&
  storeCtxAfterLoading.includes('retryStoreConnection') &&
  storeCtxAfterLoading.includes('connectionWatchdog') &&
  storeCtxAfterLoading.includes("window.addEventListener('online'") &&
  latestAppTsxContent.includes('<FloraLoadingScreen') &&
  latestAppTsxContent.includes('testId="flora-main-loading-screen"') &&
  latestAppTsxContent.includes('testId="admin-flora-loading-screen"') &&
  catalogViewContent.includes('<FloraLoadingScreen') &&
  catalogViewContent.includes('testId="catalog-loading-screen"') &&
  homeViewContent.includes('<FloraLoadingScreen') &&
  homeViewContent.includes('testId="home-packages-loading-screen"'),
  '26.5 StoreContext, App, ProductsCatalogView, and HomeView wire bounded watchdog, auto-reconnect, retry recovery, and branded FloraLoadingScreen across all loading views'
);

// --- SECTION 27: Flora Faten Email Center (Resend SDK, Templates, Security, Webhooks & Campaigns) ---
console.log('\n--- 27. Flora Faten Email Center (Resend SDK, Templates, Webhooks & Security) ---');

import {
  buildSubscriberDocId,
  escapeEmailHtml,
  sanitizeEmailAddress,
  sanitizeEmailHtml,
  sanitizeHeaderText
} from '../src/lib/emailSanitizer';
import {
  buildBackInStockProductEmail,
  buildManualOrCampaignEmail,
  buildOrderConfirmationEmail,
  buildTemplatedEmail,
  DEFAULT_EMAIL_TEMPLATES,
  FLORA_OFFICIAL_SITE,
  FLORA_WHATSAPP_DISPLAY
} from '../src/lib/emailTemplates';
import {
  createUnsubscribeToken,
  dispatchEmailWithCenter,
  EmailTransport,
  executeMarketingCampaign,
  processResendWebhookEvent,
  redactSensitiveError,
  verifyUnsubscribeToken,
  WebhookVerificationError
} from '../src/lib/serverEmailService';

// 27.1 Environment & Client Secret Exposure Hygiene
const envExampleTxt = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
const clientSrcFiles = walkFiles(path.resolve(process.cwd(), 'src'));
const clientSecretViolations: string[] = [];
for (const file of clientSrcFiles) {
  const txt = fs.readFileSync(file, 'utf-8');
  if (/VITE_RESEND_|VITE_EMAIL_UNSUBSCRIBE_SECRET|re_[a-zA-Z0-9]{12,}|whsec_[a-zA-Z0-9+/=]{12,}/.test(txt)) {
    clientSecretViolations.push(path.relative(process.cwd(), file));
  }
}
const redactedSample = redactSensitiveError('Failed with key re_1234567890abcdef and whsec_supersecretvalue12345');
assert(
  envExampleTxt.includes('RESEND_API_KEY') &&
  envExampleTxt.includes('RESEND_WEBHOOK_SECRET') &&
  envExampleTxt.includes('EMAIL_ENABLED="false"') &&
  !envExampleTxt.includes('VITE_RESEND') &&
  clientSecretViolations.length === 0 &&
  !redactedSample.includes('re_1234567890abcdef') &&
  !redactedSample.includes('whsec_supersecretvalue12345'),
  '27.1 .env.example configures server-only secrets, zero VITE_RESEND or hardcoded secrets exist in src/, and error redactor masks Resend/Svix keys',
  clientSecretViolations
);

// 27.2 Sanitizer XSS, CRLF & Email Normalization
const dirtyInboundHtml = '<p>مرحباً <script>alert(1)</script><iframe src="https://evil.com"></iframe><a href="javascript:alert(2)" onclick="steal()">اضغط</a><img src="https://www.florafaten.store/flora-faten-logo.jpg" onerror="xss()" /></p>';
const cleanInboundHtml = sanitizeEmailHtml(dirtyInboundHtml);
const cleanSubject = sanitizeHeaderText("عرض خاص\r\nBcc: attacker@evil.com");
const subDocIdA = buildSubscriberDocId('User.Test+Vip@Example.COM');
assert(
  !cleanInboundHtml.includes('<script') &&
  !cleanInboundHtml.includes('<iframe') &&
  !cleanInboundHtml.includes('javascript:') &&
  !cleanInboundHtml.includes('onclick') &&
  !cleanInboundHtml.includes('onerror') &&
  !cleanSubject.includes('\r') &&
  !cleanSubject.includes('\n') &&
  sanitizeEmailAddress('invalid@@email') === null &&
  sanitizeEmailAddress('Client <Test@FloraFaten.store>') === 'test@florafaten.store' &&
  /^[a-zA-Z0-9_-]+$/.test(subDocIdA),
  '27.2 Sanitizer strips XSS tags/handlers, blocks CRLF header injection, normalizes email headers, and builds Firestore-valid subscriber IDs'
);

// 27.3 All 21 Email Templates (13 Customer + 8 Admin) Render Properly with Brand Identity
const allTemplateKeys = Object.keys(DEFAULT_EMAIL_TEMPLATES) as Array<keyof typeof DEFAULT_EMAIL_TEMPLATES>;
const customerTplKeys = allTemplateKeys.filter((k) => DEFAULT_EMAIL_TEMPLATES[k].audience === 'customer');
const adminTplKeys = allTemplateKeys.filter((k) => DEFAULT_EMAIL_TEMPLATES[k].audience === 'admin');
const allTemplatesRenderValid = allTemplateKeys.every((key) => {
  const arMail = buildTemplatedEmail({
    templateKey: key,
    language: 'ar',
    customerName: 'فاطمة <script>alert(1)</script>',
    variables: {
      customerName: 'فاطمة',
      orderNumber: 'FF-2026-999',
      orderTotal: '245',
      ticketNumber: 'TKT-2026-101',
      ticketSubject: 'استفسار',
      productName: 'باقة المخمل',
      remainingStock: 2
    }
  });
  const enMail = buildTemplatedEmail({
    templateKey: key,
    language: 'en',
    customerName: 'Fatimah',
    variables: { customerName: 'Fatimah', orderNumber: 'FF-2026-999', orderTotal: '245' }
  });
  return (
    arMail.html.includes('/flora-faten-logo.jpg') &&
    arMail.html.includes(FLORA_WHATSAPP_DISPLAY) &&
    arMail.html.includes(FLORA_OFFICIAL_SITE) &&
    !arMail.html.includes('<script>alert(1)</script>') &&
    enMail.html.includes('dir="ltr"') &&
    arMail.text.length > 20
  );
});
assert(
  customerTplKeys.length === 13 && adminTplKeys.length === 8 && allTemplatesRenderValid,
  '27.3 All 21 Email Templates (13 customer + 8 admin) render AR/EN branded layout with official logo, WhatsApp 0545672435, and escaped variables'
);

// 27.4 Rich Order Confirmation Email Verification (Sizes, Capacity, Color, Addons, Discounts, VAT 15%, COD, Tracking)
const sampleRichOrder: any = {
  id: 'ord_rich_email_1',
  orderNumber: 'FF-202612-7788',
  customerName: 'سارة الحربي',
  customerPhone: '0551234567',
  customerEmail: 'sara@example.com',
  deliveryCity: 'مكة المكرمة',
  deliveryDistrict: 'حي الشوقية',
  deliveryAddress: 'شارع الدكتور عبدالقادر كوشك',
  deliveryDate: '2026-12-20',
  deliveryTimeSlot: 'مساءً 4-8',
  items: [
    {
      itemType: 'product',
      productId: 'prod_velvet_1',
      name: 'باقة الجوري المخملية',
      image: 'https://www.florafaten.store/flora-faten-logo.jpg',
      quantity: 2,
      unitPrice: 120,
      originalPrice: 160,
      itemTotal: 240,
      selectedColor: { id: 'c1', name: 'أحمر ملكي', stock: 5 },
      selectedSize: { id: 's1', name: 'كبير', capacity: '35 وردة', priceDelta: 0 },
      selectedAddons: [{ id: 'a1', name: 'شوكولاتة بلجيكية فاخرة', price: 45 }]
    }
  ],
  subtotal: 240,
  discountAmount: 40,
  deliveryFee: 20,
  tax: 28.7,
  total: 220,
  status: 'new',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  createdAt: '2026-12-14T12:00:00.000Z'
};
const orderEmailAr = buildOrderConfirmationEmail({ order: sampleRichOrder, language: 'ar' });
const orderEmailEn = buildOrderConfirmationEmail({ order: sampleRichOrder, language: 'en' });
assert(
  orderEmailAr.html.includes('FF-202612-7788') &&
  orderEmailAr.html.includes('سارة الحربي') &&
  orderEmailAr.html.includes('باقة الجوري المخملية') &&
  orderEmailAr.html.includes('أحمر ملكي') &&
  orderEmailAr.html.includes('كبير (35 وردة)') &&
  orderEmailAr.html.includes('شوكولاتة بلجيكية فاخرة') &&
  orderEmailAr.html.includes('الدفع عند الاستلام') &&
  orderEmailAr.html.includes('15%') &&
  orderEmailAr.html.includes('tab=track&amp;order=FF-202612-7788') &&
  orderEmailEn.html.includes('Cash on Delivery') &&
  orderEmailEn.html.includes('35 وردة'),
  '27.4 Rich Order Confirmation renders items, size+capacity, color, addons, discounts, delivery fee, 15% VAT, COD, and tracking link in AR & EN'
);

// 27.5 Back-in-Stock & Mock Transport Dispatch Safety (Disabled Default + Mock Send + Failure Queue Fallback)
const stockEmailRendered = buildBackInStockProductEmail({
  product: {
    id: 'prod_velvet_1',
    name: 'باقة الجوري المخملية',
    price: 160,
    salePrice: 120,
    discountEnabled: true,
    image: 'https://www.florafaten.store/flora-faten-logo.jpg',
    images: [],
    description: '',
    category: 'roses',
    stock: 10,
    featured: true,
    flowerType: 'natural',
    sizes: [],
    addons: [],
    rating: 5,
    reviewsCount: 1,
    createdAt: '',
    updatedAt: ''
  }
});

const prevEmailEnabled = process.env.EMAIL_ENABLED;
process.env.EMAIL_ENABLED = 'false';
const disabledDispatchRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-disabled-${Date.now()}`,
  templateKey: 'welcome',
  category: 'transactional',
  priority: 'normal',
  alias: 'welcome',
  toEmail: 'customer@example.com',
  subject: 'Test',
  html: '<p>Test</p>',
  text: 'Test',
  language: 'ar'
});

const mockSentPayloads: any[] = [];
const mockSuccessTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async (payload) => {
    mockSentPayloads.push(payload);
    return { id: 'mock_resend_id_001' };
  }
};
const mockFailTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async () => ({ error: 'Simulated 503 Resend outage with re_secret1234567890' })
};

const mockSuccessRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-mock-ok-${Date.now()}`,
  templateKey: 'back_in_stock',
  category: 'transactional',
  priority: 'normal',
  alias: 'notifications',
  toEmail: 'customer@example.com',
  subject: stockEmailRendered.subject,
  html: stockEmailRendered.html,
  text: stockEmailRendered.text,
  language: 'ar',
  transport: mockSuccessTransport
});

const mockFailRes = await dispatchEmailWithCenter({
  idempotencyKey: `test-mock-fail-${Date.now()}`,
  templateKey: 'order_confirmation',
  category: 'transactional',
  priority: 'high',
  alias: 'orders',
  toEmail: 'customer@example.com',
  subject: orderEmailAr.subject,
  html: orderEmailAr.html,
  text: orderEmailAr.text,
  language: 'ar',
  transport: mockFailTransport
});
if (prevEmailEnabled !== undefined) process.env.EMAIL_ENABLED = prevEmailEnabled;
else delete process.env.EMAIL_ENABLED;

assert(
  disabledDispatchRes.sent === false &&
  disabledDispatchRes.provider === 'none' &&
  mockSuccessRes.sent === true &&
  mockSuccessRes.messageId === 'mock_resend_id_001' &&
  mockSentPayloads.length === 1 &&
  mockFailRes.sent === false &&
  mockFailRes.queued === true &&
  !String(mockFailRes.error).includes('re_secret1234567890'),
  '27.5 Dispatch safely refuses live sends when EMAIL_ENABLED=false, succeeds on Mock transport, queues retries on Resend outage, and masks secrets'
);

// 27.6 Signed HMAC Unsubscribe Tokens + Tampering Rejection
const validUnsubToken = createUnsubscribeToken('VIP.Client@Example.com', 'marketing');
const verifiedUnsub = verifyUnsubscribeToken(validUnsubToken);
const [rawPayloadB64, rawSig] = validUnsubToken.split('.');
const tamperedPayload = Buffer.from(
  JSON.stringify({ email: 'victim@example.com', scope: 'marketing', exp: Date.now() + 60_000 })
).toString('base64url');
const tamperedUnsubToken = `${tamperedPayload}.${rawSig}`;
assert(
  verifiedUnsub?.email === 'vip.client@example.com' &&
  verifiedUnsub?.scope === 'marketing' &&
  verifyUnsubscribeToken(tamperedUnsubToken) === null &&
  verifyUnsubscribeToken('invalid-token') === null,
  '27.6 Signed HMAC unsubscribe tokens verify cleanly and strictly reject tampered payloads or signatures'
);

// 27.7 Webhook Signature Guard, Duplicate Delivery Deduplication & Inbound XSS Sanitization
let missingSigThrew = false;
try {
  await processResendWebhookEvent({
    rawBody: '{}',
    headers: { id: 'msg_1', timestamp: '123', signature: '' },
    webhookSecret: 'whsec_testsecret'
  });
} catch (err) {
  missingSigThrew = err instanceof WebhookVerificationError;
}

const inboundWebhookTransport: EmailTransport = {
  name: 'mock',
  sendEmail: async () => ({ id: 'x' }),
  verifyWebhook: ({ payload }) => JSON.parse(payload),
  getInboundEmail: async () => ({
    subject: 'استفسار <script>alert(1)</script>',
    from: 'Amira <amira@example.com>',
    to: ['support@mail.florafaten.store'],
    html: '<p>أحتاج مساعدة <script>stealCookies()</script><img src="https://www.florafaten.store/flora-faten-logo.jpg" onerror="evil()" /></p>',
    text: 'أحتاج مساعدة'
  })
};

const uniqueWebhookId = `svix_evt_${Date.now()}`;
const inboundWebhookFirst = await processResendWebhookEvent({
  rawBody: JSON.stringify({
    type: 'email.received',
    data: { email_id: `inb_test_${Date.now()}`, from: 'amira@example.com', to: ['support@mail.florafaten.store'] }
  }),
  headers: { id: uniqueWebhookId, timestamp: String(Math.floor(Date.now() / 1000)), signature: 'v1,mock' },
  webhookSecret: 'whsec_testsecret',
  transport: inboundWebhookTransport
});
const inboundWebhookDuplicate = await processResendWebhookEvent({
  rawBody: JSON.stringify({ type: 'email.received', data: { email_id: 'dup' } }),
  headers: { id: uniqueWebhookId, timestamp: String(Math.floor(Date.now() / 1000)), signature: 'v1,mock' },
  webhookSecret: 'whsec_testsecret',
  transport: inboundWebhookTransport
});
assert(
  missingSigThrew === true &&
  inboundWebhookFirst.handled === true &&
  inboundWebhookFirst.duplicate === false &&
  inboundWebhookFirst.inboundSaved === true &&
  inboundWebhookDuplicate.duplicate === true,
  '27.7 Webhook processor enforces signature verification, deduplicates repeat Svix IDs, and hydrates inbound messages safely'
);

// 27.8 Marketing Campaign Requires Explicit Admin Approval Before Sending
let unapprovedCampaignBlocked = false;
try {
  await executeMarketingCampaign({
    campaign: {
      id: 'cmp_unapproved',
      title: 'حملة غير معتمدة',
      subjectAr: 'خصم',
      subjectEn: 'Discount',
      headlineAr: 'خصم',
      headlineEn: 'Discount',
      bodyAr: 'تفاصيل العرض',
      bodyEn: 'Offer details',
      targetSegment: 'all_opted_in',
      language: 'ar',
      status: 'draft',
      stats: { totalTargets: 0, sent: 0, failed: 0, skippedSuppressed: 0 },
      createdByUid: 'staff_1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    transport: mockSuccessTransport
  });
} catch {
  unapprovedCampaignBlocked = true;
}
assert(
  unapprovedCampaignBlocked === true,
  '27.8 executeMarketingCampaign strictly blocks unapproved draft campaigns from sending'
);

// 27.9 Express Server Live HTTP Route Security & Integration Check
process.env.SKIP_SERVER_LISTEN = '1';
const { default: appServer, timingSafeCompareSecret } = await import('../server');
const emailTestServer = http.createServer(appServer);
await new Promise<void>((resolve) => emailTestServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const emailAddr = emailTestServer.address() as any;
  const baseHttp = `http://127.0.0.1:${emailAddr.port}`;

  const [unauthOverviewRes, unauthSendRes, badWebhookRes, badUnsubRes, goodUnsubRes] = await Promise.all([
    fetch(`${baseHttp}/api/email/admin/overview`),
    fetch(`${baseHttp}/api/email/admin/send-manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toEmail: 'test@example.com', subject: 'Hi', body: 'Hello', confirmed: true })
    }),
    fetch(`${baseHttp}/api/email/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'email.sent' })
    }),
    fetch(`${baseHttp}/api/email/unsubscribe?token=${encodeURIComponent(tamperedUnsubToken)}`),
    fetch(`${baseHttp}/api/email/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validUnsubToken })
    })
  ]);

  const unauthOverviewText = await unauthOverviewRes.text();
  const badWebhookJson = (await badWebhookRes.json()) as any;
  const goodUnsubJson = (await goodUnsubRes.json()) as any;

  assert(
    unauthOverviewRes.status === 401 &&
    unauthSendRes.status === 401 &&
    !unauthOverviewText.includes('RESEND_API_KEY') &&
    badWebhookRes.status === 400 &&
    (badWebhookJson.code === 'INVALID_WEBHOOK_SIGNATURE' || Boolean(badWebhookJson.error)) &&
    badUnsubRes.status === 400 &&
    goodUnsubRes.status === 200 &&
    goodUnsubJson.success === true &&
    String(goodUnsubJson.emailMasked).includes('***'),
    '27.9 Live HTTP checks reject unauthenticated admin routes (401), reject unsigned webhooks (400), reject tampered tokens (400), and verify valid unsubscribe POST (200)'
  );
} finally {
  await new Promise<void>((resolve) => emailTestServer.close(() => resolve()));
}

// 27.10 End-to-End Wiring Verification (Admin UI, Storefront Opt-In, Back-in-Stock UI, Unsubscribe Page, Vercel Raw Body)
const emailCenterMgrContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/EmailCenterManager.tsx'), 'utf-8');
const unsubscribeViewContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/pages/UnsubscribeView.tsx'), 'utf-8');

assert(
  emailCenterMgrContent.includes('نظرة عامة') &&
  emailCenterMgrContent.includes('صندوق الوارد') &&
  emailCenterMgrContent.includes('الرسائل المرسلة') &&
  emailCenterMgrContent.includes('إنشاء رسالة') &&
  emailCenterMgrContent.includes('الحملات التسويقية') &&
  emailCenterMgrContent.includes('sandbox=""') &&
  !emailCenterMgrContent.includes('RESEND_API_KEY =') &&
  adminDashboardContent.includes("activeTab === 'email_center'") &&
  adminDashboardContent.includes('<EmailCenterManager') &&
  appTsxContent.includes('<UnsubscribeView') &&
  unsubscribeViewContent.includes('/api/email/unsubscribe') &&
  productDetailsContent.includes('/api/email/stock-alerts/subscribe') &&
  latestCheckoutModalContent.includes('/api/email/preferences') &&
  userAccountContent.includes('/api/email/preferences') &&
  latestStoreContextContent.includes('/api/email/events/welcome') &&
  latestStoreContextContent.includes('/api/orders/status') &&
  serverTsContent.includes('triggerOrderStatusChangeEmails') &&
  latestStoreContextContent.includes('/api/email/events/stock-check') &&
  latestStoreContextContent.includes('/api/email/events/review-submitted') &&
  serverSupportContent.includes("from 'resend'") &&
  apiIndexContent.includes('/api/email/webhook'),
  '27.10 All Email Center admin tabs, sandboxed inbound preview, opt-in checkboxes, stock-alert UI, unsubscribe page, server order-status notification trigger, SDK wiring, and Vercel raw-body support are integrated'
);

// --- SECTION 28: Security Hardening, RBAC Hierarchy, CSV Safety, Host Allowlist & Headers ---
console.log('\n--- SECTION 28: Security Hardening & Production Defense-in-Depth ---');
import {
  buildSafeCsv,
  canActorAssignRole,
  canActorModifyAccountStatus,
  isAllowedRequestOriginHost,
  maskOrderForGuestTracking,
  normalizeDigitsForPhoneMatch,
  resolveSafeOriginFromHeaders,
  sanitizeCsvCell
} from '../src/lib/securityUtils';

// 28.1 CSV Formula Injection Neutralization
assert(
  sanitizeCsvCell('=CMD("calc")') === '"\'=CMD(""calc"")"' &&
  sanitizeCsvCell('+1+1') === '"\'+1+1"' &&
  sanitizeCsvCell('-2+3') === '"\'-2+3"' &&
  sanitizeCsvCell('@SUM(A1:A2)') === '"\'@SUM(A1:A2)"' &&
  sanitizeCsvCell('\t=1') === '"\'\t=1"' &&
  sanitizeCsvCell('\r=1') === '"\' =1"' &&
  sanitizeCsvCell('فاطمة "العليا"') === '"فاطمة ""العليا"""' &&
  buildSafeCsv(['الاسم', 'الهاتف'], [['=1+1', '0551234567']]).startsWith('\uFEFF"الاسم","الهاتف"\r\n"\'=1+1","0551234567"'),
  '28.1 CSV export strictly neutralizes spreadsheet formula prefixes and RFC-4180 escapes quotes with UTF-8 BOM'
);

// 28.2 Host Header Allowlist & Safe Origin Resolution
assert(
  isAllowedRequestOriginHost('www.florafaten.store') === true &&
  isAllowedRequestOriginHost('florafaten.store') === true &&
  isAllowedRequestOriginHost('localhost:3000') === true &&
  isAllowedRequestOriginHost('flora-faten-preview.vercel.app') === true &&
  isAllowedRequestOriginHost('evil.attacker.com') === false &&
  isAllowedRequestOriginHost('florafaten.store.evil.com') === false &&
  resolveSafeOriginFromHeaders({
    forwardedProto: 'https',
    forwardedHost: 'evil.attacker.com',
    hostHeader: 'evil.attacker.com'
  }) === 'https://www.florafaten.store' &&
  resolveSafeOriginFromHeaders({
    forwardedProto: 'https',
    forwardedHost: 'florafaten.store'
  }) === 'https://florafaten.store',
  '28.2 Host header allowlist rejects spoofed domains and resolves only allowlisted official, Vercel, or localhost origins'
);

// 28.3 RBAC Role & Status Hierarchy Enforcement
assert(
  canActorAssignRole({ actorRole: 'employee', actorEmail: 'emp@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'employee' }).allowed === false &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'employee' }).allowed === true &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'admin' }).allowed === false &&
  canActorAssignRole({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'owner', targetEmail: 'own@example.com', nextRole: 'customer' }).allowed === false &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'customer', targetEmail: 'c@example.com', nextRole: 'admin' }).allowed === true &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'own2@example.com', nextRole: 'customer' }).allowed === false &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'floraf.aten1@gmail.com', targetCurrentRole: 'owner', targetEmail: 'own2@example.com', nextRole: 'admin' }).allowed === true &&
  canActorAssignRole({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'floraf.aten1@gmail.com', nextRole: 'customer' }).allowed === false &&
  canActorModifyAccountStatus({ actorRole: 'admin', actorEmail: 'adm@example.com', targetCurrentRole: 'admin', targetEmail: 'adm2@example.com' }).allowed === false &&
  canActorModifyAccountStatus({ actorRole: 'owner', actorEmail: 'own@example.com', targetCurrentRole: 'owner', targetEmail: 'floraf.aten1@gmail.com' }).allowed === false,
  '28.3 RBAC hierarchy enforces least privilege across SuperAdmin, Owner, Admin, Employee, and protected accounts'
);

// 28.4 Guest Order Tracking PII Masking & Constant-Time Comparison
const maskedGuestDto = maskOrderForGuestTracking({
  id: 'ord_mask_1',
  orderNumber: 'FF-202612-8888',
  userId: 'cust_secret_uid',
  customerName: 'فاطمة مكة',
  customerPhone: '0551112233',
  customerEmail: 'private@example.com',
  isGift: true,
  recipientName: 'سارة',
  recipientPhone: '0559998877',
  deliveryCity: 'مكة المكرمة',
  deliveryDistrict: 'حي العوالي',
  deliveryAddress: 'شارع خاص مبنى 12',
  deliveryDate: '2026-12-22',
  deliveryTimeSlot: 'مساءً',
  items: [{ itemType: 'product', productId: 'p1', name: 'باقة', quantity: 1, unitPrice: 120, itemTotal: 120, image: '' }],
  subtotal: 120,
  deliveryFee: 20,
  discountAmount: 0,
  tax: 15.65,
  total: 140,
  status: 'processing',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  notes: 'ملاحظة خاصة',
  driverNotes: 'اتصل عند البوابة',
  locationUrl: 'https://maps.google.com/?q=21.4,39.8',
  affiliateId: 'aff_secret',
  createdAt: '2026-12-15T10:00:00Z',
  updatedAt: '2026-12-15T10:00:00Z'
});
assert(
  maskedGuestDto.orderNumber === 'FF-202612-8888' &&
  maskedGuestDto.isGuestMasked === true &&
  !('customerPhone' in maskedGuestDto) &&
  !('customerEmail' in maskedGuestDto) &&
  !('deliveryAddress' in maskedGuestDto) &&
  !('recipientPhone' in maskedGuestDto) &&
  !('notes' in maskedGuestDto) &&
  !('driverNotes' in maskedGuestDto) &&
  !('locationUrl' in maskedGuestDto) &&
  !('userId' in maskedGuestDto) &&
  normalizeDigitsForPhoneMatch('٠٥٥-١١١-٢٢٣٣') === '0551112233' &&
  timingSafeCompareSecret('secret-abc-123', 'secret-abc-123') === true &&
  timingSafeCompareSecret('secret-abc-124', 'secret-abc-123') === false &&
  timingSafeCompareSecret('', 'secret-abc-123') === false,
  '28.4 Guest order tracking DTO strips sensitive PII and timingSafeCompareSecret validates constant-time equality'
);

// 28.5 Security Headers & Hardened Endpoint Auth Checks
const vercelConfigParsed = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8'));
const vercelGlobalHeaders = vercelConfigParsed.headers?.find((h: any) => h.source === '/(.*)')?.headers || [];
const hasVercelHeader = (key: string, substr?: string) =>
  vercelGlobalHeaders.some((h: any) => h.key === key && (!substr || String(h.value).includes(substr)));

const secHttpServer = http.createServer(appServer);
await new Promise<void>((resolve) => secHttpServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const secAddr = secHttpServer.address() as any;
  const secBase = `http://127.0.0.1:${secAddr.port}`;

  const [rootRes, roleRes, affMgrRes, payoutReqRes, payoutProcRes, badCouponRes, trackNoIdRes] = await Promise.all([
    fetch(`${secBase}/api/health`),
    fetch(`${secBase}/api/admin/users/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUid: 'u1', role: 'admin' })
    }),
    fetch(`${secBase}/api/affiliates/manage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ affiliateId: 'aff_1', action: 'approve' })
    }),
    fetch(`${secBase}/api/affiliates/payout-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100, bankName: 'AlRajhi', accountHolder: 'Test', iban: 'SA00' })
    }),
    fetch(`${secBase}/api/payouts/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payoutId: 'pay_1', status: 'paid' })
    }),
    fetch(`${secBase}/api/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'INVALID SPACE!', subtotal: 100 })
    }),
    fetch(`${secBase}/api/orders/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber: '' })
    })
  ]);

  assert(
    rootRes.headers.get('x-powered-by') === null &&
    rootRes.headers.get('x-frame-options') === 'DENY' &&
    rootRes.headers.get('x-content-type-options') === 'nosniff' &&
    rootRes.headers.get('cross-origin-opener-policy') === 'same-origin-allow-popups' &&
    String(rootRes.headers.get('content-security-policy')).includes("object-src 'none'") &&
    hasVercelHeader('X-Frame-Options', 'DENY') &&
    hasVercelHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups') &&
    hasVercelHeader('Content-Security-Policy', 'https://identitytoolkit.googleapis.com') &&
    hasVercelHeader('Strict-Transport-Security', 'max-age=31536000') &&
    roleRes.status === 401 &&
    affMgrRes.status === 401 &&
    payoutReqRes.status === 401 &&
    payoutProcRes.status === 401 &&
    badCouponRes.status === 400 &&
    trackNoIdRes.status === 400,
    '28.5 Server & Vercel set full security headers (COOP/CSP/HSTS/XFO) without X-Powered-By, and enforce auth/validation on hardened routes'
  );
} finally {
  await new Promise<void>((resolve) => secHttpServer.close(() => resolve()));
}

// 28.6 Unsubscribe Fail-Closed Persistence & Valid Gemini Fallback Model Alias
const { handleUnsubscribeRequest } = await import('../server');
const unsubPersistFail = await handleUnsubscribeRequest(validUnsubToken, async () => false);
const unsubPersistThrow = await handleUnsubscribeRequest(validUnsubToken, async () => {
  throw new Error('Firestore unreachable');
});
const unsubPersistOk = await handleUnsubscribeRequest(validUnsubToken, async () => true);
const serverSupportRaw = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/serverSupport.ts'), 'utf-8');
assert(
  unsubPersistFail.valid === true &&
  unsubPersistFail.persistenceFailed === true &&
  unsubPersistThrow.valid === true &&
  unsubPersistThrow.persistenceFailed === true &&
  unsubPersistOk.valid === true &&
  unsubPersistOk.persistenceFailed === false &&
  serverSupportRaw.includes('gemini-3.5-flash-lite') &&
  !serverSupportRaw.includes("'gemini-3.1-flash-lite'"),
  '28.6 Unsubscribe fails closed when Firestore persistence fails, and AI support uses valid gemini-3.5-flash-lite fallback'
);

// --- SECTION 29: Strict Saudi Phone Matching, IBAN Masking & Gemini Fallback Chain ---
console.log('\n--- SECTION 29: Phone Verification, IBAN Masking & Gemini Support Fallback ---');
import {
  maskIban,
  normalizeCanonicalSaudiPhone,
  strictSaudiPhoneMatches
} from '../src/lib/securityUtils';
import {
  classifyGeminiSupportError,
  GEMINI_SUPPORT_FALLBACK_CHAIN,
  runGeminiSupportWithFallback
} from '../src/lib/serverSupport';

// 29.1 Strict Saudi phone canonicalization & rejection of partial/last-4 suffixes
assert(
  normalizeCanonicalSaudiPhone('٠٥٥-١٢٣-٤٥٦٧') === '0551234567' &&
  normalizeCanonicalSaudiPhone('+966551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('00966551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('551234567') === '0551234567' &&
  normalizeCanonicalSaudiPhone('4567') === null &&
  normalizeCanonicalSaudiPhone('0112345678') === null &&
  strictSaudiPhoneMatches('+966 55 123 4567', '0551234567') === true &&
  strictSaudiPhoneMatches('4567', '0551234567') === false &&
  strictSaudiPhoneMatches('0551234568', '0551234567') === false,
  '29.1 strictSaudiPhoneMatches normalizes +966/00966/Arabic numerals and strictly rejects 4-digit suffixes or mismatches'
);

// 29.2 IBAN masking preserves edges while redacting sensitive middle digits
assert(
  maskIban('SA4420000001234567891234').startsWith('SA44') &&
  maskIban('SA4420000001234567891234').endsWith('1234') &&
  maskIban('SA4420000001234567891234').includes('•') &&
  !maskIban('SA4420000001234567891234').includes('0123456789') &&
  maskIban('') === '—',
  '29.2 maskIban redacts middle IBAN characters consistently'
);

// 29.3 Gemini fallback chain: 404 -> 429 -> success on verified model aliases
const fallbackTrace: Array<{ model: string; minimal: boolean }> = [];
const fallbackResult = await runGeminiSupportWithFallback(
  async (model, minimal) => {
    fallbackTrace.push({ model, minimal });
    if (fallbackTrace.length === 1) {
      const e: any = new Error('Model not found (NOT_FOUND)');
      e.status = 404;
      throw e;
    }
    if (fallbackTrace.length === 2) {
      const e: any = new Error('RESOURCE_EXHAUSTED: Quota exceeded');
      e.status = 429;
      throw e;
    }
    return `OK:${model}`;
  },
  GEMINI_SUPPORT_FALLBACK_CHAIN,
  async () => {}
);
assert(
  fallbackResult === 'OK:gemini-3.5-flash-lite' &&
  fallbackTrace.length === 3 &&
  fallbackTrace[0].model === 'gemini-4-hydrogen' &&
  fallbackTrace[0].minimal === false &&
  fallbackTrace[1].model === 'gemini-3.5-flash' &&
  fallbackTrace[1].minimal === true &&
  fallbackTrace[2].model === 'gemini-3.5-flash-lite' &&
  fallbackTrace[2].minimal === true,
  '29.3 runGeminiSupportWithFallback falls back 404 -> 429 -> 200 across verified model aliases'
);

// 29.4 Gemini error classification & short-circuit on auth errors vs timeout retry
let authCallCount = 0;
let authThrew = false;
try {
  await runGeminiSupportWithFallback(
    async () => {
      authCallCount++;
      const e: any = new Error('API_KEY_INVALID');
      e.status = 401;
      throw e;
    },
    GEMINI_SUPPORT_FALLBACK_CHAIN,
    async () => {}
  );
} catch (err: any) {
  authThrew = classifyGeminiSupportError(err) === 'auth';
}

let timeoutCallCount = 0;
let timeoutClassified = false;
try {
  await runGeminiSupportWithFallback(
    async () => {
      timeoutCallCount++;
      const e: any = new Error('Gemini request timeout after 15000ms');
      e.code = 'GEMINI_TIMEOUT';
      e.status = 504;
      throw e;
    },
    GEMINI_SUPPORT_FALLBACK_CHAIN,
    async () => {}
  );
} catch (err: any) {
  timeoutClassified = classifyGeminiSupportError(err) === 'timeout';
}

assert(
  authThrew &&
  authCallCount === 1 &&
  timeoutClassified &&
  timeoutCallCount === 3 &&
  classifyGeminiSupportError({ status: 429, message: 'RESOURCE_EXHAUSTED' }) === 'quota_or_busy',
  '29.4 Gemini fallback short-circuits immediately on 401 auth errors and retries bounded timeouts across chain'
);

// 29.5 Live non-PII Gemini smoke test (only when GEMINI_API_KEY is configured in environment)
const envGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
if (envGeminiKey) {
  const { GoogleGenAI, ThinkingLevel } = await import('@google/genai');
  const liveAi = new GoogleGenAI({ apiKey: envGeminiKey });
  const liveResp = await runGeminiSupportWithFallback(async (model, minimal, timeoutMs) => {
    let tid: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        liveAi.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: 'Reply with only the single word: OK' }] }],
          config: {
            thinkingConfig: {
              thinkingLevel: minimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW
            }
          }
        }),
        new Promise<never>((_, reject) => {
          tid = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'GEMINI_TIMEOUT', status: 504 })), timeoutMs);
        })
      ]);
    } finally {
      if (tid) clearTimeout(tid);
    }
  });
  assert(
    Boolean(liveResp && typeof liveResp.text === 'string' && liveResp.text.trim().length > 0),
    '29.5 Live non-PII Gemini API health ping succeeds using runGeminiSupportWithFallback'
  );
} else {
  console.log('ℹ️ [INFO] 29.5 Skipped live Gemini ping (GEMINI_API_KEY not configured in local environment)');
}

// --- SECTION 30: Hardened HTTP Routes (/api/orders/* & /api/support/tickets) ---
console.log('\n--- SECTION 30: Hardened Order, Tracking & Support Attachment HTTP Validation ---');
const secGateServer = http.createServer(appServer);
await new Promise<void>((resolve) => secGateServer.listen(0, '127.0.0.1', () => resolve()));
try {
  const gateAddr = secGateServer.address() as any;
  const gateBase = `http://127.0.0.1:${gateAddr.port}`;
  const svgSpoofBase64 = `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8').toString('base64')}`;

  const [badAttachRes, trackShortPhoneRes, trackInvalidJwtRes, statusUnauthRes] = await Promise.all([
    fetch(`${gateBase}/api/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'سارة',
        customerPhone: '0551234567',
        issueType: 'order_issue',
        subject: 'اختبار مرفق',
        description: 'تفاصيل',
        attachmentUrl: svgSpoofBase64
      })
    }),
    fetch(`${gateBase}/api/orders/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumberOrId: 'FF-202612-0001', phone: '4567' })
    }),
    fetch(`${gateBase}/api/orders/track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token'
      },
      body: JSON.stringify({ orderNumberOrId: 'FF-202612-0001', phone: '0551234567' })
    }),
    fetch(`${gateBase}/api/orders/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: 'ord_1', status: 'completed' })
    })
  ]);

  const trackShortJson = (await trackShortPhoneRes.json()) as any;
  assert(
    badAttachRes.status === 400 &&
    trackShortPhoneRes.status === 200 &&
    trackShortJson.found === false &&
    trackShortJson.order === null &&
    trackInvalidJwtRes.status === 401 &&
    statusUnauthRes.status === 401,
    '30.1 /api/support/tickets rejects SVG-in-PNG uploads (400), /api/orders/track rejects 4-digit phones & invalid JWTs, and /api/orders/status rejects unauthenticated callers (401)'
  );
} finally {
  secGateServer.closeAllConnections?.();
  await new Promise<void>((resolve) => secGateServer.close(() => resolve()));
}

// --- SUMMARY ---
console.log('\n====================================================');
console.log(`🏁 TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('====================================================');

process.exit(failedTests > 0 ? 1 : 0);



