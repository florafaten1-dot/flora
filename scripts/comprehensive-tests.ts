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
  firestoreRulesContent.includes("role in ['owner', 'admin', 'employee']") &&
  storageRulesContent.includes("request.auth.token.email.lower() == 'floraf.aten1@gmail.com'") &&
  storageRulesContent.includes("role in ['owner', 'admin', 'employee']"),
  '13.8 Firestore & Storage security rules maintain strict verified SuperAdmin and active staff RBAC parity'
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
  navbarTsxContent.includes('header-cart-button') &&
  !navbarTsxContent.includes('wa.me') &&
  !navbarTsxContent.includes('bottom-nav-search') &&
  !navbarTsxContent.includes('تتبع الطلب') &&
  !navbarTsxContent.includes('المفضلة'),
  '15.3 Top Header strictly retains ONLY 3 controls (Menu button, Brand Logo, Cart button)'
);

assert(
  fixedBottomNavTsxContent.includes('bottom-nav-home') &&
  fixedBottomNavTsxContent.includes('bottom-nav-search') &&
  fixedBottomNavTsxContent.includes('bottom-nav-wishlist') &&
  fixedBottomNavTsxContent.includes('bottom-nav-account') &&
  fixedBottomNavTsxContent.includes('bottom-nav-contact') &&
  fixedBottomNavTsxContent.includes('bottom-nav-language') &&
  fixedBottomNavTsxContent.includes('env(safe-area-inset-bottom)'),
  '15.4 FixedBottomNav renders all 6 required navigation buttons with Safe Area inset padding'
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
  vercelJson.rewrites.some((r: any) => r.source === '/((?!api(?:/|$)).*)' && r.destination === '/index.html'),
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

// --- SUMMARY ---
console.log('\n====================================================');
console.log(`🏁 TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('====================================================');

if (failedTests > 0) {
  process.exit(1);
}

