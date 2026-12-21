/**
 * Security Policy Simulation & Negative Attack Suite (TypeScript Policy Model)
 * IMPORTANT: This suite simulates rule predicates in TypeScript for fast CI/unit verification;
 * it is NOT a substitute for the real Firebase Local Emulator Suite (which requires Java).
 * Always pair with `npx eslint <rules-file>` and real Firebase Emulator tests when Java is available.
 *
 * Covers:
 * 1. Direct stock decrement attempts without staff privilege vs Pillar 7 atomic lastOrderId linkage
 * 2. Forged prices, totals, subtotals, and out-of-bounds orders (20 SAR min)
 * 3. Non-Makkah delivery attempts (Jeddah, Riyadh, Dammam)
 * 4. Tampering with financial fields (coupons, affiliates, balances, usage counts)
 * 5. Privilege escalation (role: admin/owner, unverified email, suspended staff)
 * 6. Active-only public visibility for /packages & /occasions
 * 7. Storage private path access, reviewUploads staging isolation & publicReviews SVG exclusion
 * 8. Hardened Product Reviews (no client verifiedPurchase, immutable user fields, append-only audit logs)
 */

interface SecurityContext {
  auth: {
    uid: string;
    token: {
      email?: string;
      email_verified?: boolean;
      role?: string;
      status?: string;
      suspended?: boolean;
    };
  } | null;
}

interface FirestoreState {
  users: Record<string, { role: string; email: string; status?: 'active' | 'suspended'; isStaff?: boolean; displayName?: string; phone?: string }>;
  products: Record<string, { name: string; price: number; salePrice?: number; stock: number; isActive?: boolean; lastOrderId?: string; updatedAt: string }>;
  packages: Record<string, { id: string; name: string; price: number; items: any[]; occasionIds: string[]; isActive: boolean; displayOrder: number }>;
  occasions: Record<string, { id: string; name: string; isActive: boolean }>;
  orders: Record<string, any>;
  coupons: Record<string, { code: string; discountValue: number; usageCount: number; lastOrderId?: string; isActive: boolean }>;
  affiliates: Record<string, { userId: string; fullName: string; totalEarnings: number; pendingBalance: number; status: string }>;
  payouts: Record<string, { affiliateId: string; amount: number; status: string }>;
  storeSettings: Record<string, any>;
  supportTickets: Record<string, { id: string; userId: string | null; status: string }>;
  internalNotes: Record<string, Record<string, { id: string; ticketId: string; authorUid: string; note: string }>>;
  reviews: Record<string, {
    id: string;
    productId: string;
    userId: string;
    userName: string;
    rating: number;
    comment: string;
    status: 'pending' | 'approved' | 'rejected';
    verifiedPurchase: boolean;
    verifiedOrderId?: string;
    images?: string[];
    stagingImages?: string[];
    createdAt: string;
  }>;
  reviewAuditLogs: Record<string, { id: string; reviewId: string; action: 'approved' | 'rejected' | 'deleted'; moderatorUid: string }>;
}

class FirestoreRulesSimulator {
  private state: FirestoreState;

  constructor(initialState: FirestoreState) {
    this.state = JSON.parse(JSON.stringify(initialState));
  }

  private isAuthenticated(ctx: SecurityContext): boolean {
    return ctx.auth !== null;
  }

  private isEmailVerified(ctx: SecurityContext): boolean {
    return this.isAuthenticated(ctx) && ctx.auth?.token.email_verified === true;
  }

  private isSuperAdmin(ctx: SecurityContext): boolean {
    return (
      this.isEmailVerified(ctx) &&
      typeof ctx.auth?.token.email === 'string' &&
      ctx.auth.token.email.toLowerCase() === 'floraf.aten1@gmail.com'
    );
  }

  private isOwner(ctx: SecurityContext): boolean {
    if (this.isSuperAdmin(ctx)) return true;
    if (!ctx.auth) return false;
    const userDoc = this.state.users[ctx.auth.uid];
    if (!userDoc || userDoc.status === 'suspended') return false;
    return userDoc.role === 'owner';
  }

  private isAdmin(ctx: SecurityContext): boolean {
    if (this.isOwner(ctx)) return true;
    if (!ctx.auth) return false;
    const userDoc = this.state.users[ctx.auth.uid];
    if (!userDoc || userDoc.status === 'suspended') return false;
    return userDoc.role === 'admin';
  }

  private isStaff(ctx: SecurityContext): boolean {
    if (this.isAdmin(ctx)) return true;
    if (!ctx.auth) return false;
    const userDoc = this.state.users[ctx.auth.uid];
    if (!userDoc) return false;
    if (userDoc.status === 'suspended') return false;
    return userDoc.role === 'employee';
  }

  // 1. Store Settings (Admin-only settings; Staff packageCustomizations only)
  canReadSettings(): boolean {
    return true;
  }
  canWriteSettings(ctx: SecurityContext, affectedKeys: string[] = ['minOrderAmount']): boolean {
    if (this.isAdmin(ctx)) return true;
    if (this.isStaff(ctx)) {
      return affectedKeys.every((k) => k === 'packageCustomizations' || k === 'updatedAt');
    }
    return false;
  }

  // 2. Products Catalog (Staff-only direct mutations; checkout decrements happen inside server transaction)
  canReadProducts(): boolean {
    return true;
  }
  canCreateProduct(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canDeleteProduct(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canUpdateProduct(
    ctx: SecurityContext,
    productId: string,
    _updatedFields?: Record<string, any>
  ): boolean {
    if (!this.state.products[productId]) return false;
    return this.isStaff(ctx);
  }

  // 3. Coordinated Packages (Strict Active-Only Public Visibility)
  canReadPackage(ctx: SecurityContext, packageId: string): boolean {
    const pkg = this.state.packages[packageId];
    if (!pkg) return false;
    return pkg.isActive === true || this.isStaff(ctx);
  }
  canWritePackage(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  // 4. Dynamic Occasions (Strict Active-Only Public Visibility)
  canReadOccasion(ctx: SecurityContext, occasionId: string): boolean {
    const occ = this.state.occasions[occasionId];
    if (!occ) return false;
    return occ.isActive === true || this.isStaff(ctx);
  }
  canWriteOccasion(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  // 5. Coupons & Discounts (Staff read-only for employees, Admin CRUD; checkout validated server-side)
  canGetCoupon(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canListCoupons(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }
  canUpdateCoupon(
    ctx: SecurityContext,
    couponId: string,
    _updatedFields?: Record<string, any>
  ): boolean {
    if (!this.state.coupons[couponId]) return false;
    return this.isAdmin(ctx);
  }

  // 6. Orders (Server-Only Creation & Status Transitions via /api/orders/*; Direct client writes blocked)
  canCreateOrder(_ctx: SecurityContext, _orderData: any): boolean {
    return false;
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

  canUpdateOrder(_ctx: SecurityContext): boolean {
    return false;
  }

  canDeleteOrder(ctx: SecurityContext): boolean {
    return this.isAdmin(ctx);
  }

  // 7. Users Profiles & Strict Tiered Anti-Privilege Escalation
  canReadUser(ctx: SecurityContext, userId: string): boolean {
    if (!ctx.auth) return false;
    return ctx.auth.uid === userId || this.isStaff(ctx);
  }

  canCreateUser(ctx: SecurityContext, userId: string, userData: any): boolean {
    if (!ctx.auth || ctx.auth.uid !== userId) return false;
    if (this.isSuperAdmin(ctx)) return true;
    if (userData.role === 'customer' && !userData.isStaff && (!userData.status || userData.status === 'active')) {
      return true;
    }
    return false;
  }

  canUpdateUser(ctx: SecurityContext, userId: string, updatedFields: Record<string, any>): boolean {
    if (this.isSuperAdmin(ctx)) return true;
    const targetUser = this.state.users[userId];
    if (this.isOwner(ctx)) {
      if (targetUser?.role === 'owner' || updatedFields.role === 'owner') return false;
      return true;
    }
    if (this.isAdmin(ctx)) {
      if (
        ['owner', 'admin'].includes(targetUser?.role || '') ||
        ['owner', 'admin'].includes(updatedFields.role || '')
      ) {
        return false;
      }
      return true;
    }
    if (ctx.auth && ctx.auth.uid === userId) {
      const allowedKeys = [
        'displayName', 'phone', 'addresses', 'defaultAddress',
        'district', 'photoURL', 'wishlist', 'emailVerified', 'marketingOptIn', 'updatedAt'
      ];
      const attemptedKeys = Object.keys(updatedFields);
      const isAllowed = attemptedKeys.every((k) => allowedKeys.includes(k));
      if (!isAllowed) return false;
      if ('marketingOptIn' in updatedFields && typeof updatedFields.marketingOptIn !== 'boolean') return false;
      if ('role' in updatedFields || 'isStaff' in updatedFields || 'permissions' in updatedFields || 'status' in updatedFields) {
        return false;
      }
      return true;
    }
    return false;
  }

  // 8. Affiliates & Payouts (Employee DENIED; Admin + own affiliate read-only on financial fields)
  canReadAffiliate(ctx: SecurityContext, affiliateId: string): boolean {
    if (this.isAdmin(ctx)) return true;
    const aff = this.state.affiliates[affiliateId];
    if (aff && ctx.auth && aff.userId === ctx.auth.uid) return true;
    return false;
  }

  canUpdateAffiliate(ctx: SecurityContext, affiliateId: string, updatedFields: Record<string, any>): boolean {
    if (this.isAdmin(ctx)) return true;
    const aff = this.state.affiliates[affiliateId];
    if (aff && ctx.auth && aff.userId === ctx.auth.uid) {
      const allowedKeys = [
        'name', 'fullName', 'phone', 'email', 'bankName', 'iban',
        'accountHolder', 'socialChannels', 'socialLinks', 'notes', 'updatedAt'
      ];
      const attemptedKeys = Object.keys(updatedFields);
      const hasFinancialField = attemptedKeys.some((k) =>
        ['totalOrders', 'totalSales', 'totalEarnings', 'pendingBalance', 'paidEarnings', 'commissionValue', 'status'].includes(k)
      );
      if (hasFinancialField) return false;
      return attemptedKeys.every((k) => allowedKeys.includes(k));
    }
    return false;
  }

  // 9. Payouts & Ledger (Server-only creation; Employee DENIED read/write; Admin processing only)
  canReadPayout(ctx: SecurityContext, payoutId: string): boolean {
    if (this.isAdmin(ctx)) return true;
    const pay = this.state.payouts[payoutId];
    return Boolean(pay && ctx.auth && (pay.affiliateId === ctx.auth.uid || pay.affiliateId === `aff_${ctx.auth.uid}`));
  }

  canCreatePayout(): boolean {
    return false;
  }

  canUpdatePayout(ctx: SecurityContext): boolean {
    return this.isAdmin(ctx);
  }

  // 10. Support Tickets & Confidential Staff Internal Notes
  canReadTicket(ctx: SecurityContext, ticketId: string): boolean {
    if (this.isStaff(ctx)) return true;
    const t = this.state.supportTickets[ticketId];
    if (!t || !ctx.auth) return false;
    return t.userId === ctx.auth.uid;
  }

  canCreateTicket(ctx: SecurityContext, ticket: { id: string; userId: string | null; status: string }): boolean {
    if (ticket.status !== 'new') return false;
    if (ctx.auth) return ticket.userId === ctx.auth.uid;
    return ticket.userId === null;
  }

  canUpdateTicket(ctx: SecurityContext, ticketId: string, updatedFields: Record<string, any>): boolean {
    if (this.isStaff(ctx)) return true;
    const existing = this.state.supportTickets[ticketId];
    if (!existing || !ctx.auth || existing.userId !== ctx.auth.uid) return false;
    if (existing.status === 'closed') return false;
    const allowedKeys = ['messages', 'status', 'updatedAt'];
    if (!Object.keys(updatedFields).every((k) => allowedKeys.includes(k))) return false;
    if (updatedFields.status && !['new', 'in_progress'].includes(updatedFields.status)) return false;
    return true;
  }

  canReadInternalNotes(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  canWriteInternalNote(ctx: SecurityContext, authorUid: string): boolean {
    return this.isStaff(ctx) && ctx.auth !== null && authorUid === ctx.auth.uid;
  }

  // 11. Hardened Product Reviews & Immutable Audit Logs
  canReadReview(ctx: SecurityContext, reviewId: string): boolean {
    const rev = this.state.reviews[reviewId];
    if (!rev) return false;
    if (rev.status === 'approved') return true;
    if (this.isStaff(ctx)) return true;
    return ctx.auth !== null && rev.userId === ctx.auth.uid;
  }

  canCreateReview(ctx: SecurityContext, rev: any): boolean {
    if (!ctx.auth) return false;
    if (!this.state.products[rev.productId]) return false;
    if (rev.userId !== ctx.auth.uid) return false;
    if (rev.status !== 'pending') return false;
    if (rev.verifiedPurchase !== false || 'verifiedOrderId' in rev) return false;
    if (Array.isArray(rev.images) && rev.images.length > 0) return false;
    if (!Number.isInteger(rev.rating) || rev.rating < 1 || rev.rating > 5) return false;
    if (typeof rev.comment !== 'string' || rev.comment.length > 2000) return false;
    return true;
  }

  canUpdateReview(ctx: SecurityContext, reviewId: string, incoming: Record<string, any>): boolean {
    if (!this.isStaff(ctx) || !ctx.auth) return false;
    const existing = this.state.reviews[reviewId];
    if (!existing) return false;

    // Immutable content fields locked even for Staff
    if (
      incoming.productId !== existing.productId ||
      incoming.userId !== existing.userId ||
      incoming.userName !== existing.userName ||
      incoming.rating !== existing.rating ||
      incoming.comment !== existing.comment ||
      incoming.createdAt !== existing.createdAt
    ) {
      return false;
    }

    if (!['approved', 'rejected'].includes(incoming.status)) return false;

    // Trustworthy verifiedOrderId cross-check (status == completed + userId + productId in itemProductIds)
    if (incoming.verifiedPurchase === true) {
      if (incoming.status !== 'approved') return false;
      const ord = incoming.verifiedOrderId ? this.state.orders[incoming.verifiedOrderId] : null;
      if (!ord || ord.userId !== existing.userId || ord.status !== 'completed') return false;
      if (!Array.isArray(ord.itemProductIds) || !ord.itemProductIds.includes(existing.productId)) return false;
    } else if ('verifiedOrderId' in incoming && incoming.verifiedOrderId !== undefined) {
      return false;
    }

    // Staging vs Public image isolation
    if (incoming.status === 'approved' && Array.isArray(incoming.stagingImages) && incoming.stagingImages.length > 0) {
      return false;
    }
    if (incoming.status === 'rejected' && ((incoming.images?.length || 0) > 0 || (incoming.stagingImages?.length || 0) > 0)) {
      return false;
    }
    if (typeof incoming.lastAuditLogId !== 'string' || !incoming.lastAuditLogId) return false;
    return true;
  }

  canDeleteReview(
    ctx: SecurityContext,
    reviewId: string,
    atomicAuditLog?: { id: string; reviewId: string; action: 'deleted'; moderatorUid: string }
  ): boolean {
    if (!this.isStaff(ctx) || !ctx.auth) return false;
    const rev = this.state.reviews[reviewId];
    if (!rev) return false;
    if (!atomicAuditLog) return false;
    if (atomicAuditLog.id !== `revdel_${reviewId}`) return false;
    if (atomicAuditLog.reviewId !== reviewId || atomicAuditLog.action !== 'deleted') return false;
    if (atomicAuditLog.moderatorUid !== ctx.auth.uid) return false;
    return true;
  }

  canCreateReviewAuditLog(
    ctx: SecurityContext,
    log: { id: string; reviewId: string; action: 'approved' | 'rejected' | 'deleted'; moderatorUid: string },
    afterReviewState?: { status?: string } | null
  ): boolean {
    if (!this.isStaff(ctx) || !ctx.auth) return false;
    if (log.moderatorUid !== ctx.auth.uid) return false;
    if (log.action === 'approved' || log.action === 'rejected') {
      return Boolean(afterReviewState && afterReviewState.status === log.action);
    }
    if (log.action === 'deleted') {
      return Boolean(
        log.id === `revdel_${log.reviewId}` &&
        this.state.reviews[log.reviewId] &&
        afterReviewState === null
      );
    }
    return false;
  }

  canMutateOrDeleteReviewAuditLog(): boolean {
    return false;
  }

  // 12. Flora Faten Email Center Collections (Staff-Only + Immutable emailAuditLogs)
  canReadEmailCenterCollection(ctx: SecurityContext): boolean {
    return this.isStaff(ctx);
  }

  canWriteEmailCenterCollection(ctx: SecurityContext, collection: string): boolean {
    if (collection === 'emailAuditLogs') return false; // only create allowed with actorUid check
    return this.isStaff(ctx);
  }

  canCreateEmailAuditLog(ctx: SecurityContext, log: { id: string; actorUid: string; action: string }): boolean {
    return (
      this.isStaff(ctx) &&
      ctx.auth !== null &&
      typeof log.id === 'string' &&
      log.id.length > 0 &&
      log.actorUid === ctx.auth.uid &&
      typeof log.action === 'string' &&
      log.action.length > 0
    );
  }

  canMutateOrDeleteEmailAuditLog(): boolean {
    return false;
  }
}

// Storage Rules Evaluator (Models proposed storage.rules: SuperAdmin verified email ONLY — never relies on (default) DB or forged custom claims)
class StorageRulesSimulator {
  private isSuperAdmin(ctx: SecurityContext): boolean {
    return (
      ctx.auth !== null &&
      ctx.auth.token.email_verified === true &&
      ctx.auth.token.email?.toLowerCase() === 'floraf.aten1@gmail.com'
    );
  }

  private isStaff(ctx: SecurityContext): boolean {
    return this.isSuperAdmin(ctx);
  }

  canRead(ctx: SecurityContext, path: string): boolean {
    if (
      path.startsWith('products/') ||
      path.startsWith('packages/') ||
      path.startsWith('categories/') ||
      path.startsWith('banners/') ||
      path.startsWith('branding/') ||
      path.startsWith('store/') ||
      path.startsWith('public/')
    ) {
      return true;
    }

    if (path.startsWith('users/')) {
      const parts = path.split('/');
      const targetUserId = parts[1];
      if (ctx.auth && (ctx.auth.uid === targetUserId || this.isStaff(ctx))) {
        return true;
      }
      return false;
    }

    if (path.startsWith('orders/') || path.startsWith('receipts/')) {
      return this.isStaff(ctx);
    }

    if (path.startsWith('support/')) {
      const parts = path.split('/');
      const ownerUid = parts[1];
      return ctx.auth !== null && (ctx.auth.uid === ownerUid || this.isStaff(ctx));
    }

    if (path.startsWith('reviewUploads/')) {
      const parts = path.split('/');
      const ownerUid = parts[1];
      return ctx.auth !== null && (ctx.auth.uid === ownerUid || this.isStaff(ctx));
    }

    if (path.startsWith('publicReviews/')) {
      return true;
    }

    return false;
  }

  canWrite(ctx: SecurityContext, path: string, fileSize: number, mimeType: string): boolean {
    const isStaffUser = this.isStaff(ctx);
    const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
    const isStrictReviewImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);

    if (
      path.startsWith('products/') ||
      path.startsWith('packages/') ||
      path.startsWith('categories/') ||
      path.startsWith('branding/') ||
      path.startsWith('store/') ||
      path.startsWith('public/')
    ) {
      return isStaffUser && isImage && fileSize > 0 && fileSize <= 5 * 1024 * 1024;
    }
    if (path.startsWith('banners/')) {
      return isStaffUser && isImage && fileSize > 0 && fileSize <= 10 * 1024 * 1024;
    }

    if (path.startsWith('users/')) {
      const parts = path.split('/');
      const targetUserId = parts[1];
      return ctx.auth !== null && ctx.auth.uid === targetUserId && isImage && fileSize > 0 && fileSize <= 3 * 1024 * 1024;
    }

    if (path.startsWith('support/')) {
      const parts = path.split('/');
      const ownerUid = parts[1];
      return ctx.auth !== null && ctx.auth.uid === ownerUid && isImage && fileSize > 0 && fileSize <= 5 * 1024 * 1024;
    }

    if (path.startsWith('reviewUploads/')) {
      const parts = path.split('/');
      const ownerUid = parts[1];
      return ctx.auth !== null && ctx.auth.uid === ownerUid && isStrictReviewImage && fileSize > 0 && fileSize <= 5 * 1024 * 1024;
    }

    if (path.startsWith('publicReviews/')) {
      return isStaffUser && isStrictReviewImage && fileSize > 0 && fileSize <= 5 * 1024 * 1024;
    }

    if (path.startsWith('orders/') || path.startsWith('receipts/')) {
      return isStaffUser;
    }

    return false;
  }

  canDelete(ctx: SecurityContext, path: string): boolean {
    if (path.startsWith('reviewUploads/')) {
      const ownerUid = path.split('/')[1];
      return ctx.auth !== null && (ctx.auth.uid === ownerUid || this.isStaff(ctx));
    }
    if (path.startsWith('publicReviews/')) {
      return this.isStaff(ctx);
    }
    return this.isStaff(ctx);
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
    'admin_owner': { role: 'owner', email: 'floraf.aten1@gmail.com', status: 'active', isStaff: true },
    'admin_mgr': { role: 'admin', email: 'admin@florafaten.store', status: 'active', isStaff: true },
    'staff_emp': { role: 'employee', email: 'staff@florafaten.store', status: 'active', isStaff: true },
    'staff_suspended': { role: 'employee', email: 'suspended@florafaten.store', status: 'suspended', isStaff: true },
    'cust_123': { role: 'customer', email: 'cust1@example.com', status: 'active', displayName: 'فاطمة مكة' },
    'cust_456': { role: 'customer', email: 'cust2@example.com', status: 'active', displayName: 'أحمد سعيد' }
  },
  products: {
    'prod_red_roses': { name: 'باقة الورد الأحمر الفاخر', price: 160, salePrice: 140, stock: 5, isActive: true, updatedAt: '2026-10-19T00:00:00Z' }
  },
  packages: {
    'pkg_active': { id: 'pkg_active', name: 'بكج التخرج الفاخر', price: 299, items: [{ productId: 'prod_red_roses', productName: 'باقة الورد', quantity: 1 }], occasionIds: ['graduation'], isActive: true, displayOrder: 1 },
    'pkg_hidden': { id: 'pkg_hidden', name: 'بكج مخفي للمراجعة', price: 350, items: [{ productId: 'prod_red_roses', productName: 'باقة الورد', quantity: 1 }], occasionIds: ['celebrations'], isActive: false, displayOrder: 2 }
  },
  occasions: {
    'graduation': { id: 'graduation', name: 'تخرج', isActive: true },
    'hidden_occ': { id: 'hidden_occ', name: 'مناسبة مخفية', isActive: false }
  },
  orders: {
    'ord_100': {
      id: 'ord_100',
      userId: 'cust_123',
      status: 'completed',
      total: 160,
      customerName: 'فاطمة مكة',
      deliveryCity: 'مكة المكرمة',
      itemProductIds: ['prod_red_roses']
    },
    'ord_100_other_item': {
      id: 'ord_100_other_item',
      userId: 'cust_123',
      status: 'completed',
      total: 160,
      customerName: 'فاطمة مكة',
      deliveryCity: 'مكة المكرمة',
      itemProductIds: ['prod_other_bouquet']
    },
    'ord_200': { id: 'ord_200', userId: 'cust_456', status: 'new', total: 220, customerName: 'أحمد سعيد', deliveryCity: 'مكة المكرمة', itemProductIds: ['prod_red_roses'] }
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
    'general': { minOrderAmount: 20, freeDeliveryThreshold: 300, deliveryFeeDefault: 20 }
  },
  supportTickets: {
    'tkt_cust123': { id: 'tkt_cust123', userId: 'cust_123', status: 'replied' },
    'tkt_cust456': { id: 'tkt_cust456', userId: 'cust_456', status: 'new' },
    'tkt_closed': { id: 'tkt_closed', userId: 'cust_123', status: 'closed' }
  },
  internalNotes: {
    'tkt_cust123': {
      'note_1': { id: 'note_1', ticketId: 'tkt_cust123', authorUid: 'staff_emp', note: 'ملاحظة سرية للإدارة' }
    }
  },
  reviews: {
    'rev_pending_1': {
      id: 'rev_pending_1',
      productId: 'prod_red_roses',
      userId: 'cust_123',
      userName: 'فاطمة مكة',
      rating: 5,
      comment: 'جميلة جداً',
      status: 'pending',
      verifiedPurchase: false,
      stagingImages: ['https://firebasestorage.googleapis.com/v0/b/demo/o/reviewUploads%2Fcust_123%2Fprod_red_roses%2F1.jpg'],
      createdAt: '2026-12-10T10:00:00Z'
    },
    'rev_approved_1': {
      id: 'rev_approved_1',
      productId: 'prod_red_roses',
      userId: 'cust_456',
      userName: 'أحمد سعيد',
      rating: 4,
      comment: 'ممتاز',
      status: 'approved',
      verifiedPurchase: false,
      images: ['https://firebasestorage.googleapis.com/v0/b/demo/o/publicReviews%2Fprod_red_roses%2F1.jpg'],
      createdAt: '2026-12-10T11:00:00Z'
    },
    'rev_rejected_1': {
      id: 'rev_rejected_1',
      productId: 'prod_red_roses',
      userId: 'cust_456',
      userName: 'أحمد سعيد',
      rating: 1,
      comment: 'مرفوض',
      status: 'rejected',
      verifiedPurchase: false,
      createdAt: '2026-12-10T12:00:00Z'
    }
  },
  reviewAuditLogs: {
    'revlog_1': { id: 'revlog_1', reviewId: 'rev_approved_1', action: 'approved', moderatorUid: 'staff_emp' }
  }
};

const sim = new FirestoreRulesSimulator(mockState);
const storageSim = new StorageRulesSimulator();

const guestCtx: SecurityContext = { auth: null };
const customerCtx: SecurityContext = { auth: { uid: 'cust_123', token: { email: 'cust1@example.com', email_verified: true } } };
const staffCtx: SecurityContext = { auth: { uid: 'staff_emp', token: { email: 'staff@florafaten.store', email_verified: true, role: 'employee' } } };
const adminMgrCtx: SecurityContext = { auth: { uid: 'admin_mgr', token: { email: 'admin@florafaten.store', email_verified: true, role: 'admin' } } };
const staffWithoutClaimCtx: SecurityContext = { auth: { uid: 'staff_emp', token: { email: 'staff@florafaten.store', email_verified: true } } };
const suspendedStaffCtx: SecurityContext = { auth: { uid: 'staff_suspended', token: { email: 'suspended@florafaten.store', email_verified: true, role: 'employee', suspended: true } } };
const unverifiedSuperAdminCtx: SecurityContext = { auth: { uid: 'spoofed_uid', token: { email: 'floraf.aten1@gmail.com', email_verified: false } } };
const superAdminCtx: SecurityContext = { auth: { uid: 'admin_owner', token: { email: 'floraf.aten1@gmail.com', email_verified: true } } };

// ----------------------------------------------------
// SECTION 1: Product Stock & Catalog Security (Server-Only Decrement)
// ----------------------------------------------------
console.log('--- SECTION 1: Direct Product Stock & Server-Only Mutation Safeguards ---');
assertTest('SEC-1.1', 'Non-staff (Guest) CANNOT modify product stock directly (BLOCKED)', sim.canUpdateProduct(guestCtx, 'prod_red_roses', { stock: 0 }) === false);
assertTest('SEC-1.2', 'Non-staff (Customer) CANNOT inflate product stock (BLOCKED)', sim.canUpdateProduct(customerCtx, 'prod_red_roses', { stock: 100, lastOrderId: 'ord_new_1' }) === false);
assertTest('SEC-1.3', 'Non-staff CANNOT modify product prices directly (BLOCKED)', sim.canUpdateProduct(customerCtx, 'prod_red_roses', { price: 1, lastOrderId: 'ord_new_1' }) === false);
assertTest('SEC-1.4', 'Non-staff CANNOT reuse an existing orderId to decrement stock (BLOCKED)', sim.canUpdateProduct(customerCtx, 'prod_red_roses', { stock: 4, lastOrderId: 'ord_100' }) === false);
assertTest('SEC-1.5', 'Unauthenticated client CANNOT bypass server /api/orders/create with forged lastOrderId stock update (BLOCKED)', sim.canUpdateProduct(guestCtx, 'prod_red_roses', { stock: 4, lastOrderId: 'ord_new_valid' }) === false);
assertTest('SEC-1.6', 'Non-staff CANNOT delete a product (BLOCKED)', sim.canDeleteProduct(customerCtx) === false);
assertTest('SEC-1.7', 'Verified active Staff CAN update products and manage catalog (ALLOWED)', sim.canUpdateProduct(staffCtx, 'prod_red_roses', { price: 180 }) === true);
assertTest('SEC-1.8', 'Suspended Staff CANNOT update products (BLOCKED)', sim.canUpdateProduct(suspendedStaffCtx, 'prod_red_roses', { price: 180 }) === false);
assertTest('SEC-1.9', 'Unverified SuperAdmin email token CANNOT bypass staff checks (BLOCKED)', sim.canUpdateProduct(unverifiedSuperAdminCtx, 'prod_red_roses', { price: 1 }) === false);

// ----------------------------------------------------
// SECTION 2: Server-Only Order Creation & Update Enforcement
// ----------------------------------------------------
console.log('\n--- SECTION 2: Direct Client Order Create/Update Blocking ---');
const validMakkahOrder = {
  customerName: 'فاطمة العتيبي',
  customerPhone: '0551122334',
  deliveryCity: 'مكة المكرمة - حي العوالي',
  deliveryDistrict: 'حي العوالي',
  deliveryAddress: 'شارع إبراهيم الجفالي',
  subtotal: 20,
  total: 40,
  status: 'new',
  paymentStatus: 'unpaid',
  items: [{ productId: 'prod_red_roses', quantity: 1, unitPrice: 20 }]
};

assertTest('SEC-2.1', 'Direct client order creation is STRICTLY BLOCKED even with valid payload (must use /api/orders/create)', sim.canCreateOrder(guestCtx, validMakkahOrder) === false && sim.canCreateOrder(customerCtx, validMakkahOrder) === false);
assertTest('SEC-2.2', 'Attack: Client order outside Makkah is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, deliveryCity: 'جدة - حي الحمراء' }) === false);
assertTest('SEC-2.3', 'Attack: Client order to Riyadh is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, deliveryCity: 'الرياض - حي الياسمين' }) === false);
assertTest('SEC-2.4', 'Attack: Client order with subtotal < 20 SAR is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, subtotal: 19, total: 39 }) === false);
assertTest('SEC-2.5', 'Direct client order updates (including financial/affiliate fields) are STRICTLY BLOCKED (must use /api/orders/status)', sim.canUpdateOrder(staffCtx) === false && sim.canUpdateOrder(adminMgrCtx) === false);
assertTest('SEC-2.6', 'Attack: Creating order directly with status "completed" is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, status: 'completed' }) === false);
assertTest('SEC-2.7', 'Attack: Creating order directly with paymentStatus "paid" is REJECTED', sim.canCreateOrder(guestCtx, { ...validMakkahOrder, paymentStatus: 'paid' }) === false);
assertTest('SEC-2.8', 'Attack: Direct order creation by Staff/Admin from client SDK is also REJECTED', sim.canCreateOrder(adminMgrCtx, validMakkahOrder) === false);

// ----------------------------------------------------
// SECTION 3: Customer Profile & Anti-Privilege Escalation
// ----------------------------------------------------
console.log('\n--- SECTION 3: Profile Updates & Privilege Escalation Prevention ---');
assertTest('SEC-3.1', 'Customer CAN update personal displayName, phone, addresses (ALLOWED)', sim.canUpdateUser(customerCtx, 'cust_123', { displayName: 'فاطمة الزهراني', phone: '0559988776' }) === true);
assertTest('SEC-3.2', 'Privilege Escalation Attack: Customer trying to set role to "admin" is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { role: 'admin' }) === false);
assertTest('SEC-3.3', 'Privilege Escalation Attack: Customer trying to set role to "owner" is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { role: 'owner' }) === false);
assertTest('SEC-3.4', 'Privilege Escalation Attack: Customer trying to set isStaff: true is REJECTED', sim.canUpdateUser(customerCtx, 'cust_123', { isStaff: true }) === false);
assertTest('SEC-3.5', 'Self-Registration: Regular user can ONLY register as "customer" (ALLOWED)', sim.canCreateUser({ auth: { uid: 'new_user', token: { email: 'new@user.com', email_verified: true } } }, 'new_user', { role: 'customer', isStaff: false }) === true);
assertTest('SEC-3.6', 'Privilege Escalation Attack: Registering new user directly as admin is REJECTED', sim.canCreateUser({ auth: { uid: 'hacker', token: { email: 'hack@hacker.com', email_verified: true } } }, 'hacker', { role: 'admin' }) === false);
assertTest('SEC-3.7', 'Verified SuperAdmin ONLY can assign owner role (ALLOWED)', sim.canUpdateUser(superAdminCtx, 'cust_123', { role: 'owner' }) === true);
assertTest('SEC-3.8', 'Staff CANNOT assign owner role (REJECTED)', sim.canUpdateUser(staffCtx, 'cust_123', { role: 'owner' }) === false);

// ----------------------------------------------------
// SECTION 4: Packages & Occasions Visibility + RBAC
// ----------------------------------------------------
console.log('\n--- SECTION 4: Packages & Occasions Active-Only Public Visibility ---');
assertTest('SEC-4.1', 'Guest/Customer CAN read active package (pkg_active) (ALLOWED)', sim.canReadPackage(guestCtx, 'pkg_active') === true);
assertTest('SEC-4.2', 'Guest/Customer CANNOT read hidden/inactive package (pkg_hidden) (BLOCKED)', sim.canReadPackage(customerCtx, 'pkg_hidden') === false);
assertTest('SEC-4.3', 'Active Staff CAN read hidden/inactive package for restore/editing (ALLOWED)', sim.canReadPackage(staffCtx, 'pkg_hidden') === true);
assertTest('SEC-4.4', 'Customer CANNOT create or mutate packages (BLOCKED)', sim.canWritePackage(customerCtx) === false);
assertTest('SEC-4.5', 'Guest/Customer CANNOT read inactive occasion (hidden_occ) (BLOCKED)', sim.canReadOccasion(customerCtx, 'hidden_occ') === false);
assertTest('SEC-4.6', 'Active Staff CAN manage occasions (ALLOWED)', sim.canWriteOccasion(staffCtx) === true);

// ----------------------------------------------------
// SECTION 5: Financial Fields, Employee Isolation & Coupons Protection
// ----------------------------------------------------
console.log('\n--- SECTION 5: Coupons, Affiliates, Employee Isolation & Financial Data Tampering ---');
assertTest('SEC-5.1', 'Attack: Customer arbitrarily inflating coupon usageCount is REJECTED', sim.canUpdateCoupon(customerCtx, 'FATEN10', { usageCount: 999 }) === false);
assertTest('SEC-5.2', 'Unauthenticated/Customer direct coupon usage increment via lastOrderId bypass is REJECTED', sim.canUpdateCoupon(guestCtx, 'FATEN10', { usageCount: 6, lastOrderId: 'ord_new_coupon' }) === false && sim.canGetCoupon(guestCtx) === false);
assertTest('SEC-5.3', 'Attack: Affiliate trying to inflate pendingBalance directly is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { pendingBalance: 5000 }) === false);
assertTest('SEC-5.4', 'Attack: Affiliate trying to inflate totalEarnings directly is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { totalEarnings: 10000 }) === false);
assertTest('SEC-5.5', 'Attack: Affiliate trying to self-approve status is REJECTED', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { status: 'approved' }) === false);
assertTest('SEC-5.6', 'Affiliate CAN update personal bankName and IBAN (ALLOWED); Employee DENIED reading affiliate/payout records', sim.canUpdateAffiliate(customerCtx, 'aff_cust123', { bankName: 'Al Rajhi Bank', iban: 'SA1234567890123456789012' }) === true && sim.canReadAffiliate(staffCtx, 'aff_cust123') === false && sim.canReadPayout(staffCtx, 'pay_1') === false);
assertTest('SEC-5.7', 'Attack: Affiliate trying to mark payout as "paid" or create payout directly in Firestore is REJECTED', sim.canUpdatePayout(customerCtx) === false && sim.canCreatePayout() === false);
assertTest('SEC-5.8', 'Employee CANNOT approve payouts; Admin & Owner CAN approve and mark payouts (ALLOWED)', sim.canUpdatePayout(staffCtx) === false && sim.canUpdatePayout(adminMgrCtx) === true && sim.canUpdatePayout(superAdminCtx) === true);

// ----------------------------------------------------
// SECTION 6: Orders Privacy & Cross-Customer Isolation
// ----------------------------------------------------
console.log('\n--- SECTION 6: Customer Orders Privacy & Isolation ---');
assertTest('SEC-6.1', 'Attack: Guest listing all customer orders is REJECTED', sim.canListOrders(guestCtx) === false);
assertTest('SEC-6.2', 'Attack: Customer 1 trying to read Customer 2 order (ord_200) is REJECTED', sim.canGetOrder(customerCtx, 'ord_200') === false);
assertTest('SEC-6.3', 'Customer 1 reading their own order (ord_100) is ALLOWED', sim.canGetOrder(customerCtx, 'ord_100') === true);
assertTest('SEC-6.4', 'Staff can view any order for fulfillment (ALLOWED)', sim.canGetOrder(staffCtx, 'ord_100') === true);
assertTest('SEC-6.5', 'Staff can list all orders for store management (ALLOWED)', sim.canListOrders(staffCtx) === true);

// ----------------------------------------------------
// SECTION 7: Storage Rules & Path Validation
// ----------------------------------------------------
console.log('\n--- SECTION 7: Firebase Storage Asset Scoping & Upload Rules ---');

assertTest('SEC-7.1', 'Public Read: Products image catalog (products/roses.webp) is ALLOWED', storageSim.canRead(guestCtx, 'products/roses.webp') === true);
assertTest('SEC-7.2', 'Public Read: Packages image catalog (packages/luxury.webp) is ALLOWED', storageSim.canRead(guestCtx, 'packages/luxury.webp') === true);
assertTest('SEC-7.3', 'Public Read: Store images (store/brand.webp) is ALLOWED', storageSim.canRead(guestCtx, 'store/brand.webp') === true);
assertTest('SEC-7.4', 'Attack: Public read of private order receipt (orders/ord_100/receipt.pdf) is REJECTED', storageSim.canRead(guestCtx, 'orders/ord_100/receipt.pdf') === false);
assertTest('SEC-7.5', 'Attack: Public read of private user document (users/cust_123/id.png) is REJECTED', storageSim.canRead(guestCtx, 'users/cust_123/id.png') === false);
assertTest('SEC-7.6', 'User reading own uploaded file (users/cust_123/avatar.png) is ALLOWED', storageSim.canRead(customerCtx, 'users/cust_123/avatar.png') === true);
assertTest('SEC-7.7', 'Attack: Customer 1 reading Customer 2 private upload is REJECTED', storageSim.canRead(customerCtx, 'users/cust_456/avatar.png') === false);
assertTest('SEC-7.8', 'Attack: Non-staff uploading image to packages/ is REJECTED', storageSim.canWrite(customerCtx, 'packages/hack.png', 1024 * 1024, 'image/png') === false);
assertTest('SEC-7.9', 'Attack: Suspended staff uploading image to packages/ is REJECTED', storageSim.canWrite(suspendedStaffCtx, 'packages/hack.png', 1024 * 1024, 'image/png') === false);
assertTest('SEC-7.10', 'Attack: SuperAdmin uploading SVG/script (malicious.svg, malicious.php) to products/ is REJECTED', storageSim.canWrite(superAdminCtx, 'products/malicious.php', 1024, 'application/x-php') === false && storageSim.canWrite(superAdminCtx, 'store/logo.svg', 1024, 'image/svg+xml') === false);
assertTest('SEC-7.11', 'Attack: SuperAdmin uploading oversized file (> 5MB) to products is REJECTED', storageSim.canWrite(superAdminCtx, 'products/large.png', 6 * 1024 * 1024, 'image/png') === false);
assertTest('SEC-7.12', 'SuperAdmin uploading valid package/logo image (<= 5MB, image/webp) is ALLOWED; unbacked custom claim does NOT bypass', storageSim.canWrite(superAdminCtx, 'packages/pkg_bundle.webp', 1.5 * 1024 * 1024, 'image/webp') === true && storageSim.canWrite({ auth: { uid: 'cust_123', token: { email: 'cust1@example.com', email_verified: true, role: 'admin' } } }, 'store/forged.webp', 1024, 'image/webp') === false);

// ----------------------------------------------------
// SECTION 8: Support Tickets, Confidential Internal Notes & Attachments
// ----------------------------------------------------
console.log('\n--- SECTION 8: Support Tickets, Internal Notes & Support Storage Isolation ---');
assertTest('SEC-8.1', 'Customer 1 CAN read their own support ticket (tkt_cust123) (ALLOWED)', sim.canReadTicket(customerCtx, 'tkt_cust123') === true);
assertTest('SEC-8.2', 'Attack: Customer 1 CANNOT read Customer 2 support ticket (tkt_cust456) (REJECTED)', sim.canReadTicket(customerCtx, 'tkt_cust456') === false);
assertTest('SEC-8.3', 'Attack: Guest CANNOT read any support ticket directly from Firestore (REJECTED)', sim.canReadTicket(guestCtx, 'tkt_cust123') === false);
assertTest('SEC-8.4', 'Active Staff CAN read any customer support ticket (ALLOWED)', sim.canReadTicket(staffCtx, 'tkt_cust456') === true);
assertTest('SEC-8.5', 'Customer CAN create a new support ticket bound to their uid with status "new" (ALLOWED)', sim.canCreateTicket(customerCtx, { id: 'tkt_new', userId: 'cust_123', status: 'new' }) === true);
assertTest('SEC-8.6', 'Attack: Customer CANNOT forge ticket userId belonging to another user or pre-set status "closed" (REJECTED)', sim.canCreateTicket(customerCtx, { id: 'tkt_spoof', userId: 'cust_456', status: 'new' }) === false && sim.canCreateTicket(customerCtx, { id: 'tkt_bad_status', userId: 'cust_123', status: 'closed' }) === false);
assertTest('SEC-8.7', 'Customer CAN append follow-up message on open ticket, CANNOT mutate emailNotificationStatus or update closed ticket (VERIFIED)', sim.canUpdateTicket(customerCtx, 'tkt_cust123', { messages: [], status: 'in_progress', updatedAt: '2026-11-23T00:00:00Z' }) === true && sim.canUpdateTicket(customerCtx, 'tkt_cust123', { emailNotificationStatus: 'sent' }) === false && sim.canUpdateTicket(customerCtx, 'tkt_closed', { messages: [] }) === false);
assertTest('SEC-8.8', 'Attack: Customer CANNOT read confidential staff internalNotes subcollection (BLOCKED)', sim.canReadInternalNotes(customerCtx) === false);
assertTest('SEC-8.9', 'Attack: Customer or Suspended Staff CANNOT write internalNotes (BLOCKED)', sim.canWriteInternalNote(customerCtx, 'cust_123') === false && sim.canWriteInternalNote(suspendedStaffCtx, 'staff_suspended') === false);
assertTest('SEC-8.10', 'Active Staff CAN read and author own internalNotes (ALLOWED)', sim.canReadInternalNotes(staffCtx) === true && sim.canWriteInternalNote(staffCtx, 'staff_emp') === true && sim.canWriteInternalNote(staffCtx, 'admin_owner') === false);
assertTest('SEC-8.11', 'Support Storage Scoping: Customer CAN upload & read own support attachment, CANNOT access other customer attachment, SuperAdmin CAN read (VERIFIED)', storageSim.canWrite(customerCtx, 'support/cust_123/issue.png', 512 * 1024, 'image/png') === true && storageSim.canRead(customerCtx, 'support/cust_123/issue.png') === true && storageSim.canRead(customerCtx, 'support/cust_456/issue.png') === false && storageSim.canRead(superAdminCtx, 'support/cust_456/issue.png') === true);

// ----------------------------------------------------
// SECTION 9: Hardened Product Reviews, Staging Photo Isolation & Append-Only Audit Logs
// ----------------------------------------------------
console.log('\n--- SECTION 9: Product Reviews Hardening, Photo Quarantine & Immutable Audit Logs ---');
assertTest('SEC-9.1', 'Attack: Guest & other customers CANNOT read pending/rejected reviews (only author & staff)', sim.canReadReview(guestCtx, 'rev_pending_1') === false && sim.canReadReview(guestCtx, 'rev_rejected_1') === false && sim.canReadReview(customerCtx, 'rev_pending_1') === true && sim.canReadReview(customerCtx, 'rev_rejected_1') === false && sim.canReadReview(staffCtx, 'rev_rejected_1') === true && sim.canReadReview(guestCtx, 'rev_approved_1') === true);
assertTest('SEC-9.2', 'Attack: Customer CANNOT forge verifiedPurchase=true, status=approved, or public images[] on create', sim.canCreateReview(customerCtx, { productId: 'prod_red_roses', userId: 'cust_123', rating: 5, comment: '', status: 'pending', verifiedPurchase: true }) === false && sim.canCreateReview(customerCtx, { productId: 'prod_red_roses', userId: 'cust_123', rating: 5, comment: '', status: 'approved', verifiedPurchase: false }) === false && sim.canCreateReview(customerCtx, { productId: 'prod_red_roses', userId: 'cust_123', rating: 5, comment: '', status: 'pending', verifiedPurchase: false, images: ['https://evil.example/a.jpg'] }) === false);
assertTest('SEC-9.3', 'Authenticated customer CAN create clean pending review with optional empty comment & unverified flag', sim.canCreateReview(customerCtx, { productId: 'prod_red_roses', userId: 'cust_123', rating: 5, comment: '', status: 'pending', verifiedPurchase: false, images: [] }) === true);
assertTest('SEC-9.4', 'Attack: Customer CANNOT edit review after submission; Staff CANNOT alter original rating/comment/userName', sim.canUpdateReview(customerCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', lastAuditLogId: 'l1' }) === false && sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', lastAuditLogId: 'l1', comment: 'تم تعديله من المشرف' }) === false && sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', lastAuditLogId: 'l1', rating: 1 }) === false);
assertTest('SEC-9.5', 'Staff moderation verifies completed order + product membership in itemProductIds and promotes stagingImages', sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', stagingImages: [], verifiedPurchase: true, verifiedOrderId: 'ord_200', lastAuditLogId: 'l1' }) === false && sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', stagingImages: [], verifiedPurchase: true, verifiedOrderId: 'ord_100_other_item', lastAuditLogId: 'l1' }) === false && sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', stagingImages: ['still-here'], verifiedPurchase: true, verifiedOrderId: 'ord_100', lastAuditLogId: 'l1' }) === false && sim.canUpdateReview(staffCtx, 'rev_pending_1', { ...mockState.reviews['rev_pending_1'], status: 'approved', stagingImages: [], verifiedPurchase: true, verifiedOrderId: 'ord_100', lastAuditLogId: 'l1' }) === true);
assertTest('SEC-9.6', 'Audit Logs: strictly append-only (update/delete=false), atomic revdel_ required on delete, bound to reviewId', sim.canMutateOrDeleteReviewAuditLog() === false && sim.canCreateReviewAuditLog(staffCtx, { id: 'l1', reviewId: 'rev_pending_1', action: 'approved', moderatorUid: 'staff_emp' }, { status: 'pending' }) === false && sim.canCreateReviewAuditLog(staffCtx, { id: 'l2', reviewId: 'rev_pending_1', action: 'approved', moderatorUid: 'staff_emp' }, { status: 'approved' }) === true && sim.canDeleteReview(staffCtx, 'rev_pending_1') === false && sim.canDeleteReview(staffCtx, 'rev_pending_1', { id: 'wrong_id', reviewId: 'rev_pending_1', action: 'deleted', moderatorUid: 'staff_emp' }) === false && sim.canDeleteReview(staffCtx, 'rev_pending_1', { id: 'revdel_rev_pending_1', reviewId: 'rev_pending_1', action: 'deleted', moderatorUid: 'staff_emp' }) === true && sim.canCreateReviewAuditLog(staffCtx, { id: 'revdel_rev_pending_1', reviewId: 'rev_pending_1', action: 'deleted', moderatorUid: 'staff_emp' }, null) === true);
assertTest('SEC-9.7', 'Storage Review Isolation & Named-DB Fail-Closed: Guests/customers/forged-claims blocked from publicReviews; SuperAdmin & owner staging deletes allowed', storageSim.canRead(guestCtx, 'reviewUploads/cust_123/prod_red_roses/img.jpg') === false && storageSim.canRead(customerCtx, 'reviewUploads/cust_123/prod_red_roses/img.jpg') === true && storageSim.canWrite(customerCtx, 'reviewUploads/cust_123/prod_red_roses/xss.svg', 1024, 'image/svg+xml') === false && storageSim.canWrite(customerCtx, 'publicReviews/prod_red_roses/hack.jpg', 1024, 'image/jpeg') === false && storageSim.canWrite(staffWithoutClaimCtx, 'publicReviews/prod_red_roses/no_claim.jpg', 1024, 'image/jpeg') === false && storageSim.canWrite(superAdminCtx, 'publicReviews/prod_red_roses/owner.jpg', 1024, 'image/jpeg') === true && storageSim.canDelete(customerCtx, 'reviewUploads/cust_123/prod_red_roses/img.jpg') === true && storageSim.canDelete(superAdminCtx, 'reviewUploads/cust_123/prod_red_roses/img.jpg') === true && storageSim.canDelete(customerCtx, 'publicReviews/prod_red_roses/ok.jpg') === false && storageSim.canDelete(superAdminCtx, 'publicReviews/prod_red_roses/ok.jpg') === true && storageSim.canRead(guestCtx, 'publicReviews/prod_red_roses/ok.jpg') === true);

// ----------------------------------------------------
// SECTION 10: Email Center Staff-Only Isolation, Immutable Audit Logs & marketingOptIn
// ----------------------------------------------------
console.log('\n--- SECTION 10: Flora Faten Email Center Security & Audit Log Immutability ---');
const emailCollections = [
  'emailSettings',
  'emailTemplates',
  'emailLogs',
  'emailQueue',
  'emailInbound',
  'emailSubscribers',
  'emailCampaigns',
  'emailAuditLogs'
];
assertTest(
  'SEC-10.1',
  'Guest, Customer & Suspended Staff CANNOT read or write any of the 8 Email Center collections (BLOCKED)',
  emailCollections.every(
    (col) =>
      sim.canReadEmailCenterCollection(guestCtx) === false &&
      sim.canReadEmailCenterCollection(customerCtx) === false &&
      sim.canReadEmailCenterCollection(suspendedStaffCtx) === false &&
      sim.canWriteEmailCenterCollection(customerCtx, col) === false
  )
);
assertTest(
  'SEC-10.2',
  'Active Staff & SuperAdmin CAN read/manage operational Email Center collections (ALLOWED)',
  ['emailSettings', 'emailTemplates', 'emailLogs', 'emailQueue', 'emailInbound', 'emailSubscribers', 'emailCampaigns'].every(
    (col) =>
      sim.canReadEmailCenterCollection(staffCtx) === true &&
      sim.canWriteEmailCenterCollection(staffCtx, col) === true &&
      sim.canWriteEmailCenterCollection(superAdminCtx, col) === true
  )
);
assertTest(
  'SEC-10.3',
  'emailAuditLogs is strictly append-only (no update/delete even for SuperAdmin) and actorUid must match caller',
  sim.canMutateOrDeleteEmailAuditLog() === false &&
    sim.canCreateEmailAuditLog(customerCtx, { id: 'aud_1', actorUid: 'cust_123', action: 'settings_updated' }) === false &&
    sim.canCreateEmailAuditLog(staffCtx, { id: 'aud_2', actorUid: 'admin_owner', action: 'settings_updated' }) === false &&
    sim.canCreateEmailAuditLog(staffCtx, { id: 'aud_3', actorUid: 'staff_emp', action: 'settings_updated' }) === true
);
assertTest(
  'SEC-10.4',
  'Customer CAN update own marketingOptIn boolean, CANNOT pass non-boolean or escalate role alongside it',
  sim.canUpdateUser(customerCtx, 'cust_123', { marketingOptIn: true }) === true &&
    sim.canUpdateUser(customerCtx, 'cust_123', { marketingOptIn: 'yes' as any }) === false &&
    sim.canUpdateUser(customerCtx, 'cust_123', { marketingOptIn: true, role: 'admin' }) === false
);

import fs from 'node:fs';
import path from 'node:path';
const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
const blueprintSrc = fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8');
assertTest(
  'SEC-10.5',
  'firestore.rules & firebase-blueprint.json define all 8 Email Center collections with immutable emailAuditLogs & marketingOptIn',
  emailCollections.every((col) => rulesSrc.includes(`match /${col}/`) && blueprintSrc.includes(`"/${col}/`)) &&
    rulesSrc.includes("'marketingOptIn'") &&
    rulesSrc.includes('allow update, delete: if false;')
);

// ----------------------------------------------------
// SECTION 11: Tiered RBAC Hierarchy, Coupon List Lock & Static Rule Invariants
// ----------------------------------------------------
console.log('\n--- SECTION 11: Tiered RBAC Hierarchy, Coupon Privacy & Rule Invariants ---');
const storageRulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf-8');

assertTest(
  'SEC-11.1',
  'RBAC Separation: Employee CANNOT update storeSettings financial fields, coupons, affiliates, orders.delete, or any user role',
  sim.canWriteSettings(staffCtx, ['minOrderAmount']) === false &&
    sim.canWriteSettings(staffCtx, ['packageCustomizations', 'updatedAt']) === true &&
    sim.canWriteSettings(adminMgrCtx, ['minOrderAmount']) === true &&
    sim.canUpdateCoupon(staffCtx, 'FATEN10', { isActive: false }) === false &&
    sim.canUpdateCoupon(adminMgrCtx, 'FATEN10', { isActive: false }) === true &&
    sim.canUpdateAffiliate(staffCtx, 'aff_cust123', { status: 'approved' }) === false &&
    sim.canUpdateAffiliate(adminMgrCtx, 'aff_cust123', { status: 'approved' }) === true &&
    sim.canDeleteOrder(staffCtx) === false &&
    sim.canDeleteOrder(adminMgrCtx) === true &&
    sim.canUpdateUser(staffCtx, 'cust_123', { role: 'employee' }) === false
);

assertTest(
  'SEC-11.2',
  'Admin Hierarchy: Admin CANNOT promote to admin/owner or modify owner/admin accounts',
  sim.canUpdateUser(adminMgrCtx, 'cust_123', { role: 'employee' }) === true &&
    sim.canUpdateUser(adminMgrCtx, 'cust_123', { role: 'admin' }) === false &&
    sim.canUpdateUser(adminMgrCtx, 'cust_123', { role: 'owner' }) === false &&
    sim.canUpdateUser(adminMgrCtx, 'admin_owner', { status: 'suspended' }) === false
);

assertTest(
  'SEC-11.3',
  'Coupons Privacy Lock: Guests/Customers CANNOT read or list coupons directly from Firestore; Staff CAN list/get coupons',
  sim.canListCoupons(guestCtx) === false &&
    sim.canListCoupons(customerCtx) === false &&
    sim.canGetCoupon(guestCtx) === false &&
    sim.canGetCoupon(customerCtx) === false &&
    sim.canListCoupons(staffCtx) === true &&
    sim.canGetCoupon(staffCtx) === true
);

const strippedStorageRules = storageRulesSrc.replace(/\/\/.*$/gm, '');
assertTest(
  'SEC-11.4',
  'Static Firestore & Storage Rules Invariants (isOwner/isAdmin, server-only orders/payouts, immutable affiliateTransactions, pending affiliates, >=50 SAR payout, immutable adminAuditLogs, no SVG/default DB in Storage)',
  rulesSrc.includes('function isOwner()') &&
    rulesSrc.includes('function isAdmin()') &&
    rulesSrc.includes("match /coupons/{couponId}") &&
    rulesSrc.includes("allow get: if isStaff() && isValidId(couponId);") &&
    rulesSrc.includes("match /orders/{orderId}") &&
    rulesSrc.includes("allow create: if false;") &&
    rulesSrc.includes("incoming().status == 'pending'") &&
    rulesSrc.includes('data.amount >= 50') &&
    rulesSrc.includes('match /adminAuditLogs/{logId}') &&
    blueprintSrc.includes('"/adminAuditLogs/{logId}"') &&
    !strippedStorageRules.includes('/databases/(default)/') &&
    !strippedStorageRules.includes('firestore.exists') &&
    !strippedStorageRules.includes('firestore.get') &&
    strippedStorageRules.includes('isValidRasterImage') &&
    !strippedStorageRules.includes("image/(jpeg|png|webp|svg")
);

console.log('\n================================================================');
console.log(`🎯 POLICY SIMULATION SUMMARY: Total Tests: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
console.log('================================================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('🛡️ TypeScript security policy simulations passed (note: real Firebase Emulator requires Java).\n');
}
