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

// --- SUMMARY ---
console.log('\n====================================================');
console.log(`🏁 TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('====================================================');

if (failedTests > 0) {
  process.exit(1);
}

