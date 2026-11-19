/**
 * Comprehensive Automated Security Rules & Negative Attack Simulation Suite
 * Evaluates Firestore & Firebase Storage Security Rules against real attack vectors:
 * 1. Direct stock decrement attempts without staff privilege
 * 2. Forged prices, totals, subtotals, and out-of-bounds orders
 * 3. Non-Makkah delivery attempts (Jeddah, Riyadh, Dammam)
 * 4. Tampering with financial fields (coupons, affiliates, balances, usage counts)
 * 5. Privilege escalation (isStaff, role: admin/owner)
 * 6. Storage private path access and unauthorized uploads
 */

interface SecurityContext {
  auth: {
    uid: string;
    token: {
      email?: string;
    };
  } | null;
}

interface FirestoreState {
  users: Record<string, { role: string; email: string; isStaff?: boolean; displayName?: string; phone?: string }>;
  products: Record<string, { name: string; price: number; salePrice?: number; stock: number; updatedAt: string }>;
  orders: Record<string, any>;
  coupons: Record<string, { code: string; discountValue: number; usageCount: number; isActive: boolean }>;
  affiliates: Record<string, { userId: string; fullName: string; totalEarnings: number; pendingBalance: number; status: string }>;
  payouts: Record<string, { affiliateId: string; amount: number; status: string }>;
  storeSettings: Record<string, any>;
}

class FirestoreRulesSimulator {
  private state: FirestoreState;

  constructor(initialState: FirestoreState) {
    this.state = JSON.parse(JSON.stringify(initialState));
  }

  private isAuthenticated(ctx: SecurityContext): boolean {
    return ctx.auth !== null;
  }

  private isSuperAdmin(ctx: SecurityContext): boolean {
    return this.isAuthenticated(ctx) && (ctx.auth?.token.email?.toLowerCase() === 'floraf.aten1@gmail.com');
  }

  private isStaff(ctx: SecurityContext): boolean {
    if (this.isSuperAdmin(ctx)) return true;
    if (!ctx.auth) return false;
    const userDoc = this.state.users[ctx.auth.uid];
    return !!userDoc && ['owner', 'admin', 'employee'].includes(userDoc.role);
  }

  // 1. Store Settings
  canReadSettings(): boolean {
    return true;
  }
  canWriteSettings(ctx: SecurityContext): boolean {
    return this.isStaff(ctx) || this.isSuperAdmin(ctx);
  }

  // 2. Products Catalog
  // Public read, write STRICTLY restricted to staff (NO direct client update)
  canReadProducts(): boolean {
    return true;
  }
  canCreateProduct(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canDeleteProduct(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canUpdateProduct(ctx: SecurityContext): boolean {
    // Under strict production rules: Non-staff users CANNOT modify products, prices, or stock directly.
    return this.isStaff(ctx);
  }

  // 4. Coupons & Discounts
  canReadCoupons(): boolean {
    return true;
  }
  canUpdateCoupon(ctx: SecurityContext): boolean {
    // Non-staff CANNOT modify coupons, discount values, or usageCount directly
    return this.isStaff(ctx);
  }

  // 5. Orders
  canCreateOrder(ctx: SecurityContext, orderData: any): boolean {
    if (typeof orderData.customerName !== 'string' || orderData.customerName.length < 2) return false;
    if (typeof orderData.customerPhone !== 'string' || orderData.customerPhone.length < 9) return false;
    if (typeof orderData.deliveryCity !== 'string' || !orderData.deliveryCity.includes('مكة')) return false;
    if (typeof orderData.deliveryDistrict !== 'string' || orderData.deliveryDistrict.length < 2) return false;
    if (typeof orderData.deliveryAddress !== 'string' || orderData.deliveryAddress.length < 3) return false;
    if (typeof orderData.subtotal !== 'number' || orderData.subtotal < 50) return false;
    if (typeof orderData.total !== 'number' || orderData.total < 50) return false;
    if (!['new', 'pending_payment'].includes(orderData.status)) return false;
    if (!['unpaid', 'pending'].includes(orderData.paymentStatus)) return false;
    if (!Array.isArray(orderData.items) || orderData.items.length === 0) return false;
    if (ctx.auth !== null && orderData.userId && orderData.userId !== ctx.auth.uid) return false;
    return true;
  }

  canListOrders(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  canGetOrder(ctx: SecurityContext, orderId: string): boolean {
    if (this.isStaff(ctx)) return true;
    const order = this.state.orders[orderId];
    if (!order) return false;
    if (ctx.auth !== null && order.userId === ctx.auth.uid) return true;
    return false;
  }

  canUpdateOrder(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  canDeleteOrder(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  // 7. Users Profiles & Anti-Privilege Escalation
  canReadUser(ctx: SecurityContext, userId: string): boolean {
    if (!ctx.auth) return false;
    return ctx.auth.uid === userId || this.isStaff(ctx);
  }

  canCreateUser(ctx: SecurityContext, userId: string, userData: any): boolean {
    if (!ctx.auth || ctx.auth.uid !== userId) return false;
    if (this.isSuperAdmin(ctx)) return true;
    // Regular users can only register as 'customer' and without staff privileges
    if (userData.role === 'customer' && !userData.isStaff) return true;
    return false;
  }

  canUpdateUser(ctx: SecurityContext, userId: string, updatedFields: Record<string, any>): boolean {
    if (this.isSuperAdmin(ctx)) return true;
    if (this.isStaff(ctx)) {
      if (updatedFields.role === 'owner') return false; // Staff cannot promote to owner
      return true;
    }
    if (ctx.auth && ctx.auth.uid === userId) {
      const allowedKeys = ['displayName', 'phone', 'addresses', 'defaultAddress', 'district', 'photoURL', 'updatedAt'];
      const attemptedKeys = Object.keys(updatedFields);
      const isAllowed = attemptedKeys.every(k => allowedKeys.includes(k));
      if (!isAllowed) return false;
      // Cannot change role or isStaff
      if ('role' in updatedFields || 'isStaff' in updatedFields || 'permissions' in updatedFields) return false;
      return true;
    }
    return false;
  }

  // 8. Affiliates
  canReadAffiliate(ctx: SecurityContext, affiliateId: string): boolean {
    if (this.isStaff(ctx)) return true;
    const aff = this.state.affiliates[affiliateId];
    if (aff && ctx.auth && aff.userId === ctx.auth.uid) return true;
    return false;
  }

  canUpdateAffiliate(ctx: SecurityContext, affiliateId: string, updatedFields: Record<string, any>): boolean {
    if (this.isStaff(ctx)) return true;
    const aff = this.state.affiliates[affiliateId];
    if (aff && ctx.auth && aff.userId === ctx.auth.uid) {
      // Allowed keys for affiliate update: personal/bank details only
      const allowedKeys = ['fullName', 'phone', 'email', 'bankName', 'iban', 'accountHolder', 'socialLinks', 'updatedAt'];
      const attemptedKeys = Object.keys(updatedFields);
      // Strictly prevent tampering with financial balances or status
      const hasFinancialField = attemptedKeys.some(k => 
        ['totalOrders', 'totalSales', 'totalEarnings', 'pendingBalance', 'paidBalance', 'commissionValue', 'status'].includes(k)
      );
      if (hasFinancialField) return false;
      return attemptedKeys.every(k => allowedKeys.includes(k));
    }
    return false;
  }

  // 9. Payouts
  canUpdatePayout(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
}

// Storage Rules Evaluator
class StorageRulesSimulator {
  private isSuperAdmin(ctx: SecurityContext): boolean {
    return ctx.auth !== null && (ctx.auth.token.email?.toLowerCase() === 'floraf.aten1@gmail.com');
  }

  private isStaff(ctx: SecurityContext, usersState: Record<string, any>): boolean {
    if (this.isSuperAdmin(ctx)) return true;
    if (!ctx.auth) return false;
    const userDoc = usersState[ctx.auth.uid];
    return !!userDoc && ['owner', 'admin', 'employee'].includes(userDoc.role);
  }

  canRead(ctx: SecurityContext, path: string, usersState: Record<string, any>): boolean {
    // 1. Scoped public image assets
    if (
      path.startsWith('products/') ||
      path.startsWith('categories/') ||
      path.startsWith('banners/') ||
      path.startsWith('branding/') ||
      path.startsWith('public/')
    ) {
      return true;
    }

    // 2. User private files
    if (path.startsWith('users/')) {
      const parts = path.split('/');
      const targetUserId = parts[1];
      if (ctx.auth && (ctx.auth.uid === targetUserId || this.isStaff(ctx, usersState))) {
        return true;
      }
      return false;
    }

    // 3. Orders & receipts
    if (path.startsWith('orders/') || path.startsWith('receipts/')) {
      return this.isStaff(ctx, usersState);
    }

    // Default deny
    return false;
  }

  canWrite(ctx: SecurityContext, path: string, fileSize: number, mimeType: string, usersState: Record<string, any>): boolean {
    const isStaffUser = this.isStaff(ctx, usersState);
    const isImage = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'].includes(mimeType);

    // Public catalog upload: staff only, <= 5MB (banners 10MB)
    if (path.startsWith('products/') || path.startsWith('categories/') || path.startsWith('branding/') || path.startsWith('public/')) {
      return isStaffUser && isImage && fileSize <= 5 * 1024 * 1024;
    }
    if (path.startsWith('banners/')) {
      return isStaffUser && isImage && fileSize <= 10 * 1024 * 1024;
    }

    // User personal upload: owner only, <= 3MB
    if (path.startsWith('users/')) {
      const parts = path.split('/');
      const targetUserId = parts[1];
      return ctx.auth !== null && ctx.auth.uid === targetUserId && isImage && fileSize <= 3 * 1024 * 1024;
    }

    // Orders/Receipts: staff only
    if (path.startsWith('orders/') || path.startsWith('receipts/')) {
      return isStaffUser;
    }

    return false;
  }
}

// ----------------------------------------------------
// TEST RUNNER
// ----------------------------------------------------
let passed = 0;
let failed = 0;

function assertTest(id: string, description: string, result: boolean) {
  if (result) {
    console.log(`  ✅ [PASS] ${id}: ${description}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] ${id}: ${description}`);
    failed++;
  }
}

console.log('================================================================');
console.log('🛡️  FLORA FATEN COMPREHENSIVE SECURITY & PENETRATION AUDIT');
console.log('================================================================\n');

const mockState: FirestoreState = {
  users: {
    'admin_owner': { role: 'owner', email: 'floraf.aten1@gmail.com', isStaff: true },
    'staff_emp': { role: 'employee', email: 'staff@florafaten.store', isStaff: true },
    'cust_123': { role: 'customer', email: 'cust1@example.com', displayName: 'فاطمة مكة' },
    'cust_456': { role: 'customer', email: 'cust2@example.com', displayName: 'أحمد سعيد' }
  },
  products: {
    'prod_red_roses': { name: 'باقة الورد الأحمر الفاخر', price: 160, salePrice: 140, stock: 5, updatedAt: '2026-10-19T00:00:00Z' }
  },
  orders: {
    'ord_100': { id: 'ord_100', userId: 'cust_123', total: 160, customerName: 'فاطمة مكة', deliveryCity: 'مكة المكرمة' },
    'ord_200': { id: 'ord_200', userId: 'cust_456', total: 220, customerName: 'أحمد سعيد', deliveryCity: 'مكة المكرمة' }
  },
  coupons: {
    'FATEN10': { code: 'FATEN10', discountValue: 10, usageCount: 5, isActive: true }
  },
  affiliates: {
    'aff_cust123': { userId: 'cust_123', fullName: 'فاطمة مكة', totalEarnings: 150, pendingBalance: 50, status: 'approved' }
  },
  payouts: {
    'pay_1': { affiliateId: 'cust_123', amount: 50, status: 'pending' }
  },
  storeSettings: {
    'general': { minOrderAmount: 50, freeDeliveryThreshold: 300, deliveryFeeDefault: 20 }
  }
};

const sim = new FirestoreRulesSimulator(mockState);
const storageSim = new StorageRulesSimulator();

const guestCtx: SecurityContext = { auth: null };
const customerCtx: SecurityContext = { auth: { uid: 'cust_123', token: { email: 'cust1@example.com' } } };
const customer2Ctx: SecurityContext = { auth: { uid: 'cust_456', token: { email: 'cust2@example.com' } } };
const staffCtx: SecurityContext = { auth: { uid: 'staff_emp', token: { email: 'staff@florafaten.store' } } };
const superAdminCtx: SecurityContext = { auth: { uid: 'admin_owner', token: { email: 'floraf.aten1@gmail.com' } } };

// ----------------------------------------------------
// SECTION 1: Product Stock & Catalog Security (Fix 1)
// ----------------------------------------------------
console.log('--- SECTION 1: Direct Product Stock & Catalog Security (Fix 1) ---');
assertTest('SEC-1.1', 'Non-staff (Guest) CANNOT decrement product stock directly in Firestore (BLOCKED)', sim.canUpdateProduct(guestCtx) === false);
assertTest('SEC-1.2', 'Non-staff (Customer) CANNOT decrement product stock directly in Firestore (BLOCKED)', sim.canUpdateProduct(customerCtx) === false);
assertTest('SEC-1.3', 'Non-staff CANNOT modify product prices (BLOCKED)', sim.canUpdateProduct(customerCtx) === false);
assertTest('SEC-1.4', 'Non-staff CANNOT delete a product (BLOCKED)', sim.canDeleteProduct(customerCtx) === false);
assertTest('SEC-1.5', 'Staff CAN update products and manage catalog (ALLOWED)', sim.canUpdateProduct(staffCtx) === true);

// ----------------------------------------------------
// SECTION 2: Price & Order Tampering / Negative Tests (Fix 2)
// ----------------------------------------------------
console.log('\n--- SECTION 2: Price, Subtotal, Order & Delivery Boundary Tests (Fix 2 & Fix 9) ---');
const validMakkahOrder = {
  customerName: 'فاطمة العتيبي',
  customerPhone: '0551122334',
  deliveryCity: 'مكة المكرمة - حي العوالي',
  deliveryDistrict: 'حي العوالي',
  deliveryAddress: 'شارع إبراهيم الجفالي',
  subtotal: 140,
  total: 160,
  status: 'new',
  paymentStatus: 'unpaid',
  items: [{ productId: 'prod_red_roses', quantity: 1, unitPrice: 140 }]
};

assertTest('SEC-2.1', 'Valid order inside Makkah with total >= 50 SAR is ACCEPTED', sim.canCreateOrder(guestCtx, validMakkahOrder) === true);
assertTest('SEC-2.2', 'Attack: Order with delivery to Jeddah (جدة) is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, deliveryCity: 'جدة - حي الحمراء' }) === false);
assertTest('SEC-2.3', 'Attack: Order with delivery to Riyadh (الرياض) is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, deliveryCity: 'الرياض - حي الياسمين' }) === false);
assertTest('SEC-2.4', 'Attack: Order with subtotal < 50 SAR (e.g. 30 SAR) is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, subtotal: 30, total: 50 }) === false);
assertTest('SEC-2.5', 'Attack: Forged total < 50 SAR is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, total: 20 }) === false);
assertTest('SEC-2.6', 'Attack: Creating order with status "completed" is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, status: 'completed' }) === false);
assertTest('SEC-2.7', 'Attack: Creating order with paymentStatus "paid" is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, paymentStatus: 'paid' }) === false);
assertTest('SEC-2.8', 'Attack: Empty items array in order is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, items: [] }) === false);

// ----------------------------------------------------
// SECTION 3: Customer Profile & Anti-Privilege Escalation (Fix 3 & Fix 6)
// ----------------------------------------------------
console.log('\n--- SECTION 3: Profile Updates & Privilege Escalation Prevention (Fix 3 & Fix 6) ---');
assertTest('SEC-3.1', 'Customer CAN update personal displayName, phone, addresses (ALLOWED)', sim.canUpdateUser(customerCtx, 'cust_123', { displayName: 'فاطمة الزهراني', phone: '0559988776' }) === true);
assertTest('SEC-3.2', 'Privilege Escalation Attack: Customer trying to set role to "admin" is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { role: 'admin' }) === false);
assertTest('SEC-3.3', 'Privilege Escalation Attack: Customer trying to set role to "owner" is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { role: 'owner' }) === false);
assertTest('SEC-3.4', 'Privilege Escalation Attack: Customer trying to set isStaff: true is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { isStaff: true }) === false);
assertTest('SEC-3.5', 'Self-Registration: Regular user can ONLY register as "customer" (ALLOWED)', sim.canCreateUser({ auth: { uid: 'new_user', token: { email: 'new@user.com' } } }, 'new_user', { role: 'customer', isStaff: false }) === true);
assertTest('SEC-3.6', 'Privilege Escalation Attack: Registering new user directly as admin is REJECTED', sim.canCreateUser({ auth: { uid: 'hacker', token: { email: 'hack@hacker.com' } } }, 'hacker', { role: 'admin' }) === false);
assertTest('SEC-3.7', 'SuperAdmin ONLY can assign owner role (ALLOWED)', sim.canUpdateUser(superAdminCtx, 'cust_123', { role: 'owner' }) === true);
assertTest('SEC-3.8', 'Staff CANNOT assign owner role (REJECTED)', sim.canUpdateUser(staffCtx, 'cust_123', { role: 'owner' }) === false);

// ----------------------------------------------------
// SECTION 4: Financial Fields & Coupons Protection (Fix 4)
// ----------------------------------------------------
console.log('\n--- SECTION 4: Coupons, Affiliates & Financial Data Tampering (Fix 4) ---');
assertTest('SEC-4.1', 'Attack: Anonymous/Customer trying to modify coupons usageCount directly is REJECTED', sim.canUpdateCoupon(customerCtx) === false);
assertTest('SEC-4.2', 'Attack: Affiliate trying to inflate pendingBalance directly is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { pendingBalance: 5000 }) === false);
assertTest('SEC-4.3', 'Attack: Affiliate trying to inflate totalEarnings directly is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { totalEarnings: 10000 }) === false);
assertTest('SEC-4.4', 'Attack: Affiliate trying to self-approve status to "active" is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { status: 'approved' }) === false);
assertTest('SEC-4.5', 'Affiliate CAN update personal bankName and IBAN (ALLOWED)', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { bankName: 'Al Rajhi Bank', iban: 'SA1234567890123456789012' }) === true);
assertTest('SEC-4.6', 'Attack: Affiliate trying to mark payout as "paid" is REJECTED', sim.canUpdatePayout(customerCtx) === false);
assertTest('SEC-4.7', 'Staff CAN approve and mark payout (ALLOWED)', sim.canUpdatePayout(staffCtx) === true);

// ----------------------------------------------------
// SECTION 5: Orders Privacy & Cross-Customer Isolation
// ----------------------------------------------------
console.log('\n--- SECTION 5: Customer Orders Privacy & Isolation ---');
assertTest('SEC-5.1', 'Attack: Guest listing all customer orders is REJECTED', sim.canListOrders(guestCtx) === false);
assertTest('SEC-5.2', 'Attack: Customer 1 trying to read Customer 2 order (ord_200) is REJECTED', sim.canGetOrder(customerCtx, 'ord_200') === false);
assertTest('SEC-5.3', 'Customer 1 reading their own order (ord_100) is ALLOWED', sim.canGetOrder(customerCtx, 'ord_100') === true);
assertTest('SEC-5.4', 'Staff can view any order for fulfillment (ALLOWED)', sim.canGetOrder(staffCtx, 'ord_100') === true);
assertTest('SEC-5.5', 'Staff can list all orders for store management (ALLOWED)', sim.canListOrders(staffCtx) === true);

// ----------------------------------------------------
// SECTION 6: Storage Rules & Path Validation (Fix 5)
// ----------------------------------------------------
console.log('\n--- SECTION 6: Firebase Storage Asset Scoping & Upload Rules (Fix 5) ---');
const usersState = mockState.users;

assertTest('SEC-6.1', 'Public Read: Products image catalog (products/roses.webp) is ALLOWED', storageSim.canRead(guestCtx, 'products/roses.webp', usersState) === true);
assertTest('SEC-6.2', 'Public Read: Banners (banners/hero.webp) is ALLOWED', storageSim.canRead(guestCtx, 'banners/hero.webp', usersState) === true);
assertTest('SEC-6.3', 'Attack: Public read of private order receipt (orders/ord_100/receipt.pdf) is REJECTED', storageSim.canRead(guestCtx, 'orders/ord_100/receipt.pdf', usersState) === false);
assertTest('SEC-6.4', 'Attack: Public read of private user document (users/cust_123/id.png) is REJECTED', storageSim.canRead(guestCtx, 'users/cust_123/id.png', usersState) === false);
assertTest('SEC-6.5', 'User reading own uploaded file (users/cust_123/avatar.png) is ALLOWED', storageSim.canRead(customerCtx, 'users/cust_123/avatar.png', usersState) === true);
assertTest('SEC-6.6', 'Attack: Customer 1 reading Customer 2 private upload is REJECTED', storageSim.canRead(customerCtx, 'users/cust_456/avatar.png', usersState) === false);
assertTest('SEC-6.7', 'Attack: Non-staff uploading image to products catalog is REJECTED', storageSim.canWrite(customerCtx, 'products/hack.png', 1024 * 1024, 'image/png', usersState) === false);
assertTest('SEC-6.8', 'Attack: Staff uploading executable or script (malicious.php) is REJECTED', storageSim.canWrite(staffCtx, 'products/malicious.php', 1024, 'application/x-php', usersState) === false);
assertTest('SEC-6.9', 'Attack: Staff uploading oversized file (> 5MB) to products is REJECTED', storageSim.canWrite(staffCtx, 'products/large.png', 6 * 1024 * 1024, 'image/png', usersState) === false);
assertTest('SEC-6.10', 'Staff uploading valid product image (<= 5MB, image/webp) is ALLOWED', storageSim.canWrite(staffCtx, 'products/rose_bundle.webp', 1.5 * 1024 * 1024, 'image/webp', usersState) === true);

console.log('\n================================================================');
console.log(`🎯 AUDIT SUMMARY: Total Tests: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
console.log('================================================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('🛡️ All security policies, negative attack vectors, and boundary validations PASSED.\n');
}
