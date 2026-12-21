/**
 * Real Firebase Local Emulator Rules Test Suite (`@firebase/rules-unit-testing`)
 * Targets:
 *   - Project ID: gen-lang-client-0806768264
 *   - Named Firestore DB compatibility: ai-studio-florafaten-d54653d7-202b-4a38-81a7-c17e3e1962f6
 *   - Rules under test: ROOT `firestore.rules` & ROOT `storage.rules`
 *
 * Execution (requires JDK 17+ & firebase-tools, runs completely offline against local emulators):
 *   firebase emulators:exec -c /tmp/firebase-emu.json -P gen-lang-client-0806768264 --only firestore,storage "npx tsx scripts/emulator-rules-test.ts"
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch
} from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const PROJECT_ID = firebaseConfig.projectId;
const NAMED_DB_ID = firebaseConfig.firestoreDatabaseId;
const STORAGE_BUCKET = `gs://${firebaseConfig.storageBucket}`;
const OWNER_EMAIL = 'floraf.aten1@gmail.com';

let passed = 0;
let failed = 0;

async function expectAllowed(label: string, op: Promise<unknown>) {
  try {
    await assertSucceeds(op);
    console.log(`✅ [PASS] ${label}`);
    passed++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${label} (expected ALLOW, got error: ${err?.message || err})`);
    failed++;
  }
}

async function expectDenied(label: string, op: Promise<unknown>) {
  try {
    await assertFails(op);
    console.log(`✅ [PASS] ${label}`);
    passed++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${label} (expected DENY, but succeeded or threw unexpected: ${err?.message || err})`);
    failed++;
  }
}

async function runEmulatorRulesSuite() {
  const firestoreRules = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );
  const storageRules = fs.readFileSync(
    path.resolve(process.cwd(), 'storage.rules'),
    'utf-8'
  );

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: firestoreRules,
      host: '127.0.0.1',
      port: 8080
    },
    storage: {
      rules: storageRules,
      host: '127.0.0.1',
      port: 9199
    }
  });

  try {
    // Seed base fixture records bypassing security rules (emulator-only, never touches production)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as any;

      await setDoc(doc(db, 'users', 'uid_owner'), {
        uid: 'uid_owner',
        email: OWNER_EMAIL,
        role: 'owner',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_other_owner'), {
        uid: 'uid_other_owner',
        email: 'coowner@florafaten.store',
        role: 'owner',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_admin'), {
        uid: 'uid_admin',
        email: 'admin@florafaten.store',
        role: 'admin',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_employee'), {
        uid: 'uid_employee',
        email: 'employee@florafaten.store',
        role: 'employee',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_affiliate'), {
        uid: 'uid_affiliate',
        email: 'affiliate@example.com',
        role: 'affiliate',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_customer'), {
        uid: 'uid_customer',
        email: 'customer@example.com',
        role: 'customer',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_customer_2'), {
        uid: 'uid_customer_2',
        email: 'customer2@example.com',
        role: 'customer',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_promo_target'), {
        uid: 'uid_promo_target',
        email: 'promotarget@example.com',
        role: 'customer',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_suspended_admin'), {
        uid: 'uid_suspended_admin',
        email: 'suspended@florafaten.store',
        role: 'admin',
        status: 'suspended'
      });

      await setDoc(doc(db, 'storeSettings', 'general'), {
        storeName: 'Flora Faten',
        deliveryFeeDefault: 20,
        freeDeliveryThreshold: 300,
        minOrderAmount: 20
      });

      await setDoc(doc(db, 'products', 'prod_rose'), {
        id: 'prod_rose',
        name: 'باقة جوري وردية',
        price: 250,
        category: 'pink-white-bouquets',
        stock: 10,
        isActive: true
      });

      await setDoc(doc(db, 'coupons', 'FATEN10'), {
        id: 'FATEN10',
        code: 'FATEN10',
        discountType: 'percentage',
        discountValue: 10,
        minOrderAmount: 50,
        isActive: true,
        usageCount: 0,
        maxUses: 100
      });

      await setDoc(doc(db, 'affiliates', 'aff_uid_affiliate'), {
        id: 'aff_uid_affiliate',
        userId: 'uid_affiliate',
        name: 'نورة المسوقة',
        email: 'affiliate@example.com',
        status: 'approved',
        referralCode: 'NOURA10',
        commissionType: 'percentage',
        commissionValue: 10,
        customerDiscountPercent: 10,
        totalClicks: 5,
        totalOrders: 2,
        totalSales: 400,
        totalEarnings: 120,
        paidEarnings: 0,
        pendingBalance: 120
      });

      await setDoc(doc(db, 'orders', 'ord_cust1'), {
        id: 'ord_cust1',
        orderNumber: 'FF-2026-0001',
        userId: 'uid_customer',
        customerName: 'سارة',
        customerPhone: '0550001111',
        deliveryCity: 'مكة المكرمة',
        deliveryDistrict: 'حي الشوقية',
        deliveryAddress: 'شارع الملك عبدالعزيز',
        subtotal: 250,
        deliveryFee: 20,
        discountAmount: 0,
        tax: 32.61,
        total: 270,
        status: 'completed',
        paymentMethod: 'cod',
        paymentStatus: 'paid',
        items: [{ productId: 'prod_rose', quantity: 1 }],
        itemProductIds: ['prod_rose']
      });

      await setDoc(doc(db, 'orders', 'ord_completed_other_prod'), {
        id: 'ord_completed_other_prod',
        orderNumber: 'FF-2026-0002',
        userId: 'uid_customer',
        customerName: 'سارة',
        customerPhone: '0550001111',
        deliveryCity: 'مكة المكرمة',
        deliveryDistrict: 'حي الشوقية',
        deliveryAddress: 'شارع الملك عبدالعزيز',
        subtotal: 150,
        deliveryFee: 20,
        discountAmount: 0,
        tax: 19.57,
        total: 170,
        status: 'completed',
        paymentMethod: 'cod',
        paymentStatus: 'paid',
        items: [{ productId: 'prod_other', quantity: 1 }],
        itemProductIds: ['prod_other']
      });

      await setDoc(doc(db, 'supportTickets', 'tkt_cust1'), {
        id: 'tkt_cust1',
        ticketNumber: 'TKT-1001',
        userId: 'uid_customer',
        customerName: 'سارة',
        customerEmail: 'customer@example.com',
        customerPhone: '0550001111',
        issueType: 'order_inquiry',
        subject: 'استفسار عن موعد التوصيل',
        description: 'متى يصل الطلب؟',
        status: 'new',
        emailNotificationStatus: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      const storeDisabled = ctx.storage(STORAGE_BUCKET);
      await uploadBytes(
        ref(storeDisabled, 'orders/ord_cust1/receipt.png'),
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        { contentType: 'image/png' }
      );
      await setDoc(doc(db, 'payouts', 'pay_ok'), {
        id: 'pay_ok',
        affiliateId: 'aff_uid_affiliate',
        amount: 80,
        status: 'pending',
        bankName: 'الراجحي',
        iban: 'SA1111111111111111111111',
        requestedAt: new Date().toISOString()
      });
      await setDoc(doc(db, 'affiliateTransactions', 'afftx_ord_cust1'), {
        id: 'afftx_ord_cust1',
        affiliateId: 'aff_uid_affiliate',
        orderId: 'ord_cust1',
        orderTotal: 270,
        commissionAmount: 27,
        status: 'approved',
        createdAt: new Date().toISOString()
      });
    });

    const guestCtx = testEnv.unauthenticatedContext();
    const customerCtx = testEnv.authenticatedContext('uid_customer', {
      email: 'customer@example.com',
      email_verified: true
    });
    const customer2Ctx = testEnv.authenticatedContext('uid_customer_2', {
      email: 'customer2@example.com',
      email_verified: true
    });
    const affiliateCtx = testEnv.authenticatedContext('uid_affiliate', {
      email: 'affiliate@example.com',
      email_verified: true
    });
    const forgedClaimCtx = testEnv.authenticatedContext('uid_customer', {
      email: 'customer@example.com',
      email_verified: true,
      role: 'owner'
    });
    const suspendedAdminCtx = testEnv.authenticatedContext('uid_suspended_admin', {
      email: 'suspended@florafaten.store',
      email_verified: true
    });
    const employeeCtx = testEnv.authenticatedContext('uid_employee', {
      email: 'employee@florafaten.store',
      email_verified: true
    });
    const adminCtx = testEnv.authenticatedContext('uid_admin', {
      email: 'admin@florafaten.store',
      email_verified: true
    });
    const otherOwnerCtx = testEnv.authenticatedContext('uid_other_owner', {
      email: 'coowner@florafaten.store',
      email_verified: true
    });
    const superOwnerCtx = testEnv.authenticatedContext('uid_owner', {
      email: OWNER_EMAIL,
      email_verified: true
    });

    const guestDb = guestCtx.firestore() as any;
    const customerDb = customerCtx.firestore() as any;
    const customer2Db = customer2Ctx.firestore() as any;
    const affiliateDb = affiliateCtx.firestore() as any;
    const forgedClaimDb = forgedClaimCtx.firestore() as any;
    const suspendedDb = suspendedAdminCtx.firestore() as any;
    const employeeDb = employeeCtx.firestore() as any;
    const adminDb = adminCtx.firestore() as any;
    const otherOwnerDb = otherOwnerCtx.firestore() as any;
    const superOwnerDb = superOwnerCtx.firestore() as any;

    console.log(`\n=== Running Firebase Emulator Rules Tests (Project: ${PROJECT_ID}, Named DB: ${NAMED_DB_ID}) ===`);

    // 1. Forged Claims, Suspended Staff, & StoreSettings Tiered RBAC
    await expectDenied('EMU-1.1 Forged role=owner token claim CANNOT write storeSettings', setDoc(doc(forgedClaimDb, 'storeSettings', 'general'), { storeName: 'Hacked' }));
    await expectDenied('EMU-1.2 Suspended admin CANNOT write storeSettings', setDoc(doc(suspendedDb, 'storeSettings', 'general'), { storeName: 'Suspended' }));
    await expectDenied('EMU-1.3 Employee CANNOT change financial storeSettings (minOrderAmount)', updateDoc(doc(employeeDb, 'storeSettings', 'general'), { minOrderAmount: 0 }));
    await expectAllowed('EMU-1.4 Employee CAN update packageCustomizations only', updateDoc(doc(employeeDb, 'storeSettings', 'general'), { packageCustomizations: {}, updatedAt: new Date().toISOString() }));
    await expectAllowed('EMU-1.5 Admin CAN update storeSettings', setDoc(doc(adminDb, 'storeSettings', 'general'), { storeName: 'فلورا فاتن', minOrderAmount: 20, deliveryFeeDefault: 20, freeDeliveryThreshold: 300 }));

    // 2. Tiered Users Hierarchy & Privilege Escalation
    await expectAllowed('EMU-2.1 Customer CAN update own marketingOptIn boolean', updateDoc(doc(customerDb, 'users', 'uid_customer'), { marketingOptIn: true }));
    await expectDenied('EMU-2.2 Customer CANNOT escalate own role to admin', updateDoc(doc(customerDb, 'users', 'uid_customer'), { role: 'admin' }));
    await expectDenied('EMU-2.3 Employee CANNOT change any customer role', updateDoc(doc(employeeDb, 'users', 'uid_customer'), { role: 'employee' }));
    await expectAllowed('EMU-2.4 Admin CAN promote customer to employee', updateDoc(doc(adminDb, 'users', 'uid_promo_target'), { role: 'employee' }));
    await expectDenied('EMU-2.5 Admin CANNOT promote user to admin', updateDoc(doc(adminDb, 'users', 'uid_promo_target'), { role: 'admin' }));
    await expectDenied('EMU-2.6 Admin CANNOT suspend an owner account', updateDoc(doc(adminDb, 'users', 'uid_owner'), { status: 'suspended' }));
    await expectAllowed('EMU-2.7 Non-SuperAdmin Owner CAN promote user to admin', updateDoc(doc(otherOwnerDb, 'users', 'uid_promo_target'), { role: 'admin' }));
    await expectDenied('EMU-2.8 Non-SuperAdmin Owner CANNOT modify SuperAdmin account', updateDoc(doc(otherOwnerDb, 'users', 'uid_owner'), { role: 'customer' }));
    await expectAllowed('EMU-2.9 SuperAdmin CAN manage delegated owner account', updateDoc(doc(superOwnerDb, 'users', 'uid_other_owner'), { status: 'active' }));

    // 3. Coupons Privacy & Server-Only Usage Increment
    await expectDenied('EMU-3.1 Guest CANNOT list all coupons', getDocs(collection(guestDb, 'coupons')));
    await expectDenied('EMU-3.2 Customer CANNOT list all coupons', getDocs(collection(customerDb, 'coupons')));
    await expectDenied('EMU-3.3 Guest CANNOT read coupon document directly (must use /api/coupons/validate)', getDoc(doc(guestDb, 'coupons', 'FATEN10')));
    await expectAllowed('EMU-3.4 Staff CAN list coupons', getDocs(collection(employeeDb, 'coupons')));
    await expectDenied('EMU-3.5 Employee CANNOT create or modify coupons', setDoc(doc(employeeDb, 'coupons', 'HACK50'), { id: 'HACK50', code: 'HACK50', discountType: 'percentage', discountValue: 50 }));
    await expectDenied('EMU-3.6 Customer CANNOT arbitrarily inflate coupon usageCount without server', updateDoc(doc(customerDb, 'coupons', 'FATEN10'), { usageCount: 99 }));

    // 4. Orders: Server-Only Create & Update, Strict Read Isolation, Admin-only Delete
    await expectDenied('EMU-4.1 Guest CANNOT list orders', getDocs(collection(guestDb, 'orders')));
    await expectDenied('EMU-4.2 Customer 2 CANNOT read Customer 1 order', getDoc(doc(customer2Db, 'orders', 'ord_cust1')));
    await expectAllowed('EMU-4.3 Customer 1 CAN read own order', getDoc(doc(customerDb, 'orders', 'ord_cust1')));
    await expectDenied('EMU-4.4 Order outside Makkah (Jeddah) is REJECTED', setDoc(doc(customerDb, 'orders', 'ord_jeddah'), {
      id: 'ord_jeddah', userId: 'uid_customer', customerName: 'سارة', customerPhone: '0550001111',
      deliveryCity: 'جدة', deliveryDistrict: 'الروضة', deliveryAddress: 'شارع التحلية',
      subtotal: 100, total: 120, status: 'new', paymentStatus: 'unpaid', items: [{ productId: 'prod_rose', quantity: 1 }]
    }));
    await expectDenied('EMU-4.5 Direct client order create is REJECTED even with valid Makkah payload', setDoc(doc(customerDb, 'orders', 'ord_direct_client'), {
      id: 'ord_direct_client', userId: 'uid_customer', customerName: 'سارة', customerPhone: '0550001111',
      deliveryCity: 'مكة المكرمة', deliveryDistrict: 'العوالي', deliveryAddress: 'شارع عام',
      subtotal: 100, total: 120, status: 'new', paymentMethod: 'cod', paymentStatus: 'unpaid', items: [{ productId: 'prod_rose', quantity: 1 }]
    }));
    await expectDenied('EMU-4.6 Forged paid/completed status on order create is REJECTED', setDoc(doc(customerDb, 'orders', 'ord_forged_paid'), {
      id: 'ord_forged_paid', userId: 'uid_customer', customerName: 'سارة', customerPhone: '0550001111',
      deliveryCity: 'مكة المكرمة', deliveryDistrict: 'العوالي', deliveryAddress: 'شارع عام',
      subtotal: 100, total: 120, status: 'completed', paymentStatus: 'paid', items: [{ productId: 'prod_rose', quantity: 1 }]
    }));
    const validOrderBatch = writeBatch(customerDb);
    validOrderBatch.set(doc(customerDb, 'orders', 'ord_valid_with_coupon'), {
      id: 'ord_valid_with_coupon', userId: 'uid_customer', customerName: 'سارة', customerPhone: '0550001111',
      deliveryCity: 'مكة المكرمة', deliveryDistrict: 'العوالي', deliveryAddress: 'شارع عام',
      subtotal: 250, deliveryFee: 20, discountAmount: 25, total: 245, status: 'new', paymentMethod: 'cod', paymentStatus: 'unpaid',
      couponCode: 'FATEN10', items: [{ productId: 'prod_rose', quantity: 1 }]
    });
    validOrderBatch.update(doc(customerDb, 'coupons', 'FATEN10'), {
      usageCount: 1, lastOrderId: 'ord_valid_with_coupon', updatedAt: new Date().toISOString()
    });
    await expectDenied('EMU-4.7 Direct client batch order+coupon increment is REJECTED (server-only)', validOrderBatch.commit());
    await expectDenied('EMU-4.8 Employee CANNOT update or delete order directly from client', deleteDoc(doc(employeeDb, 'orders', 'ord_cust1')));
    await expectDenied('EMU-4.8b Admin CANNOT tamper with order fields directly via client updateDoc (must use /api/orders/status)', updateDoc(doc(adminDb, 'orders', 'ord_cust1'), { total: 1 }));
    await expectDenied('EMU-4.8c Customer CANNOT decrement product stock directly from client', updateDoc(doc(customerDb, 'products', 'prod_rose'), { stock: 1, lastOrderId: 'ord_cust1' }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as any, 'orders', 'ord_admin_del_target'), {
        id: 'ord_admin_del_target', userId: 'uid_customer', customerName: 'سارة', customerPhone: '0550001111',
        deliveryCity: 'مكة المكرمة', deliveryDistrict: 'العوالي', deliveryAddress: 'شارع عام',
        subtotal: 100, total: 120, status: 'new', paymentMethod: 'cod', paymentStatus: 'unpaid',
        items: [{ productId: 'prod_rose', quantity: 1 }]
      });
    });
    await expectAllowed('EMU-4.9 Admin CAN delete test order', deleteDoc(doc(adminDb, 'orders', 'ord_admin_del_target')));

    // 5. Affiliates, Payouts & Employee Isolation
    await expectDenied('EMU-5.1 Customer CANNOT create pre-approved affiliate with fake earnings', setDoc(doc(customerDb, 'affiliates', 'aff_uid_customer'), {
      id: 'aff_uid_customer', userId: 'uid_customer', name: 'عميل', status: 'approved', totalEarnings: 5000, pendingBalance: 5000
    }));
    await expectAllowed('EMU-5.2 Customer CAN submit clean pending affiliate application', setDoc(doc(customerDb, 'affiliates', 'aff_uid_customer'), {
      id: 'aff_uid_customer', userId: 'uid_customer', name: 'عميل', status: 'pending', totalEarnings: 0, pendingBalance: 0
    }));
    await expectDenied('EMU-5.3 Affiliate CANNOT self-inflate pendingBalance', updateDoc(doc(affiliateDb, 'affiliates', 'aff_uid_affiliate'), { pendingBalance: 9999 }));
    await expectAllowed('EMU-5.4 Affiliate CAN update personal IBAN & bankName', updateDoc(doc(affiliateDb, 'affiliates', 'aff_uid_affiliate'), { bankName: 'مصرف الراجحي', iban: 'SA0000000000000000000000' }));
    await expectDenied('EMU-5.5 Direct client payout create is REJECTED (must use /api/affiliates/payout-request)', setDoc(doc(affiliateDb, 'payouts', 'pay_direct'), {
      id: 'pay_direct', affiliateId: 'aff_uid_affiliate', amount: 80, status: 'pending', bankName: 'الراجحي', iban: 'SA1111111111111111111111'
    }));
    await expectDenied('EMU-5.6 Employee CANNOT read affiliates, payouts, or affiliateTransactions', getDocs(collection(employeeDb, 'affiliates')));
    await expectDenied('EMU-5.6b Employee CANNOT read payouts', getDoc(doc(employeeDb, 'payouts', 'pay_ok')));
    await expectDenied('EMU-5.6c Employee CANNOT read affiliateTransactions', getDoc(doc(employeeDb, 'affiliateTransactions', 'afftx_ord_cust1')));
    await expectDenied('EMU-5.6d Even SuperAdmin CANNOT directly mutate server-only affiliateTransactions ledger from client', updateDoc(doc(superOwnerDb, 'affiliateTransactions', 'afftx_ord_cust1'), { commissionAmount: 9999 }));
    await expectDenied('EMU-5.7 Employee CANNOT approve payout', updateDoc(doc(employeeDb, 'payouts', 'pay_ok'), { status: 'paid' }));
    await expectAllowed('EMU-5.8 Admin CAN read affiliates/ledger and mark seeded payout as paid', updateDoc(doc(adminDb, 'payouts', 'pay_ok'), { status: 'paid' }));

    // 6. Product Reviews, Verified Purchase Enforcement & Immutable Audit Logs
    await expectDenied('EMU-6.1 Customer CANNOT forge verifiedPurchase=true on review creation', setDoc(doc(customerDb, 'reviews', 'rev_forged'), {
      id: 'rev_forged', productId: 'prod_rose', userId: 'uid_customer', userName: 'سارة', rating: 5, comment: 'رائعة',
      status: 'pending', verifiedPurchase: true, verifiedOrderId: 'ord_cust1', createdAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-6.2 Customer CAN submit clean pending review with stagingImages', setDoc(doc(customerDb, 'reviews', 'rev_1'), {
      id: 'rev_1', productId: 'prod_rose', userId: 'uid_customer', userName: 'سارة', rating: 5, comment: 'تغليف أنيق وورد طازج',
      status: 'pending', verifiedPurchase: false, stagingImages: ['https://firebasestorage.googleapis.com/v0/b/test/o/staging.png'],
      createdAt: new Date().toISOString()
    }));
    await expectDenied('EMU-6.3 Guest CANNOT read unapproved pending review', getDoc(doc(guestDb, 'reviews', 'rev_1')));
    await expectAllowed('EMU-6.4 Author CAN read own pending review', getDoc(doc(customerDb, 'reviews', 'rev_1')));

    const badVerifyBatch = writeBatch(employeeDb);
    badVerifyBatch.update(doc(employeeDb, 'reviews', 'rev_1'), {
      status: 'approved', verifiedPurchase: true, verifiedOrderId: 'ord_completed_other_prod',
      moderatedBy: 'uid_employee', lastAuditLogId: 'revalog_bad_verify'
    });
    badVerifyBatch.set(doc(employeeDb, 'reviewAuditLogs', 'revalog_bad_verify'), {
      id: 'revalog_bad_verify', reviewId: 'rev_1', productId: 'prod_rose', action: 'approved',
      moderatorUid: 'uid_employee', createdAt: new Date().toISOString()
    });
    await expectDenied('EMU-6.5 Staff CANNOT verify purchase from completed order lacking productId', badVerifyBatch.commit());

    const goodRevBatch = writeBatch(adminDb);
    goodRevBatch.update(doc(adminDb, 'reviews', 'rev_1'), {
      status: 'approved', verifiedPurchase: true, verifiedOrderId: 'ord_cust1',
      moderatedBy: 'uid_admin', lastAuditLogId: 'revalog_ok_1'
    });
    goodRevBatch.set(doc(adminDb, 'reviewAuditLogs', 'revalog_ok_1'), {
      id: 'revalog_ok_1', reviewId: 'rev_1', productId: 'prod_rose', productName: 'باقة جوري وردية',
      action: 'approved', reviewRating: 5, reviewerName: 'سارة', moderatorUid: 'uid_admin',
      moderatorName: 'Admin', createdAt: new Date().toISOString()
    });
    await expectAllowed('EMU-6.6 Valid moderation + reviewAuditLog SUCCEEDS and becomes guest-readable', goodRevBatch.commit());

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as any, 'reviews', 'rev_emp_test'), {
        id: 'rev_emp_test', productId: 'prod_rose', userId: 'uid_customer', userName: 'سارة',
        rating: 4, comment: 'جميلة', status: 'pending', verifiedPurchase: false, createdAt: new Date().toISOString()
      });
    });
    const empModBatch = writeBatch(employeeDb);
    empModBatch.update(doc(employeeDb, 'reviews', 'rev_emp_test'), {
      status: 'rejected', verifiedPurchase: false, moderatedBy: 'uid_employee', lastAuditLogId: 'revalog_emp_rej'
    });
    empModBatch.set(doc(employeeDb, 'reviewAuditLogs', 'revalog_emp_rej'), {
      id: 'revalog_emp_rej', reviewId: 'rev_emp_test', productId: 'prod_rose', action: 'rejected',
      moderatorUid: 'uid_employee', createdAt: new Date().toISOString()
    });
    await expectAllowed('EMU-6.6b Active Employee CAN moderate review + append audit log', empModBatch.commit());

    await expectAllowed('EMU-6.7 Guest CAN read approved review', getDoc(doc(guestDb, 'reviews', 'rev_1')));
    await expectDenied('EMU-6.8 Owner CANNOT mutate immutable reviewAuditLogs', updateDoc(doc(superOwnerDb, 'reviewAuditLogs', 'revalog_ok_1'), { action: 'deleted' }));

    const atomicDelBatch = writeBatch(superOwnerDb);
    atomicDelBatch.delete(doc(superOwnerDb, 'reviews', 'rev_1'));
    atomicDelBatch.set(doc(superOwnerDb, 'reviewAuditLogs', 'revdel_rev_1'), {
      id: 'revdel_rev_1', reviewId: 'rev_1', productId: 'prod_rose', action: 'deleted',
      moderatorUid: 'uid_owner', createdAt: new Date().toISOString()
    });
    await expectAllowed('EMU-6.9 Atomic review delete + revdel_{id} audit log SUCCEEDS', atomicDelBatch.commit());

    // 7. Immutable adminAuditLogs & Support Isolation
    await expectDenied('EMU-7.1 Employee CANNOT create adminAuditLogs', setDoc(doc(employeeDb, 'adminAuditLogs', 'adm_emp'), {
      id: 'adm_emp', actorUid: 'uid_employee', action: 'test', createdAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-7.2 Admin CAN create adminAuditLogs including targetCollection', setDoc(doc(adminDb, 'adminAuditLogs', 'adm_ok_1'), {
      id: 'adm_ok_1', actorUid: 'uid_admin', actorRole: 'admin', action: 'update_user_role',
      targetCollection: 'users', targetId: 'uid_customer_2', details: 'customer -> employee', createdAt: new Date().toISOString()
    }));
    await expectDenied('EMU-7.3 SuperAdmin CANNOT overwrite or delete adminAuditLogs', deleteDoc(doc(superOwnerDb, 'adminAuditLogs', 'adm_ok_1')));
    await expectDenied('EMU-7.4 Customer 2 CANNOT read Customer 1 support ticket', getDoc(doc(customer2Db, 'supportTickets', 'tkt_cust1')));
    await expectDenied('EMU-7.5 Customer 1 CANNOT write confidential internalNotes', setDoc(doc(customerDb, 'supportTickets', 'tkt_cust1', 'internalNotes', 'note_1'), {
      id: 'note_1', ticketId: 'tkt_cust1', authorUid: 'uid_customer', authorName: 'سارة', note: 'hack', createdAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-7.6 Employee CAN author confidential support internalNotes', setDoc(doc(employeeDb, 'supportTickets', 'tkt_cust1', 'internalNotes', 'note_emp'), {
      id: 'note_emp', ticketId: 'tkt_cust1', authorUid: 'uid_employee', authorName: 'موظف', note: 'تم التحقق', createdAt: new Date().toISOString()
    }));

    // 7b. Email Center Access Control & Append-Only emailAuditLogs
    await expectDenied('EMU-7.7a Customer CANNOT read emailSettings', getDoc(doc(customerDb, 'emailSettings', 'general')));
    await expectDenied('EMU-7.7b Employee CANNOT write emailSettings', setDoc(doc(employeeDb, 'emailSettings', 'general'), {
      id: 'general', enabled: false, mode: 'mock', replyTo: 'support@mail.florafaten.store',
      adminNotificationEmail: 'floraf.aten1@gmail.com', updatedAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-7.7c Admin CAN update emailSettings', setDoc(doc(adminDb, 'emailSettings', 'general'), {
      id: 'general', enabled: true, mode: 'test', replyTo: 'support@mail.florafaten.store',
      adminNotificationEmail: 'floraf.aten1@gmail.com', updatedAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-7.7d Staff CAN append emailAuditLogs', setDoc(doc(employeeDb, 'emailAuditLogs', 'ema_1'), {
      id: 'ema_1', actorUid: 'uid_employee', action: 'test_email', createdAt: new Date().toISOString()
    }));
    await expectDenied('EMU-7.7e SuperAdmin CANNOT delete immutable emailAuditLogs', deleteDoc(doc(superOwnerDb, 'emailAuditLogs', 'ema_1')));

    // 7c. Bilingual Translation Collections & Additive *En Fields Security
    await expectDenied('EMU-7.8a Guest CANNOT read translationCache', getDoc(doc(guestDb, 'translationCache', 'hash_abc')));
    await expectDenied('EMU-7.8b Customer CANNOT read translationQuota', getDoc(doc(customerDb, 'translationQuota', '2026-12-19')));
    await expectDenied('EMU-7.8c Customer CANNOT read translationJobs', getDoc(doc(customerDb, 'translationJobs', 'active_backfill')));
    await expectDenied('EMU-7.8d Admin CANNOT write translationCache directly (server-only)', setDoc(doc(adminDb, 'translationCache', 'hash_abc'), {
      textHash: 'hash_abc', sourceText: 'test', translatedText: 'test', model: 'gemini-helium', updatedAt: new Date().toISOString()
    }));
    await expectDenied('EMU-7.8e SuperAdmin CANNOT write translationQuota directly (server-only)', setDoc(doc(superOwnerDb, 'translationQuota', '2026-12-19'), {
      dateKey: '2026-12-19', requestsUsed: 0, charsUsed: 0, dailyRequestLimit: 200, dailyCharLimit: 120000, updatedAt: new Date().toISOString()
    }));
    await expectDenied('EMU-7.8f Admin CANNOT write translationJobs directly (server-only)', setDoc(doc(adminDb, 'translationJobs', 'active_backfill'), {
      id: 'active_backfill', status: 'idle', totalItems: 0, translatedItems: 0, failedItems: 0, deferredItems: 0, updatedAt: new Date().toISOString()
    }));
    await expectAllowed('EMU-7.8g Staff CAN read translationQuota', getDoc(doc(employeeDb, 'translationQuota', '2026-12-19')));
    await expectAllowed('EMU-7.8h Staff CAN update product *En & translationMeta fields', updateDoc(doc(employeeDb, 'products', 'prod_rose'), {
      nameEn: 'Dutch Pink Rose Bouquet',
      descriptionEn: 'Fresh daily Dutch roses crafted in Makkah',
      translationMeta: { status: 'translated', model: 'gemini-helium', manualOverrides: ['name'] }
    }));

    // 8. Storage Rules: Staging Isolation, Raster-Only Enforcement & Named-DB Safety
    const custStorage = customerCtx.storage(STORAGE_BUCKET);
    const guestStorage = guestCtx.storage(STORAGE_BUCKET);
    const empStorage = employeeCtx.storage(STORAGE_BUCKET);
    const ownerStorage = superOwnerCtx.storage(STORAGE_BUCKET);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await expectAllowed('EMU-8.1 Customer CAN upload raster PNG to own reviewUploads staging path', uploadBytes(ref(custStorage, 'reviewUploads/uid_customer/prod_rose/photo.png'), pngBytes, { contentType: 'image/png' }));
    await expectDenied('EMU-8.2 Guest CANNOT read private reviewUploads staging image', getBytes(ref(guestStorage, 'reviewUploads/uid_customer/prod_rose/photo.png')));
    await expectDenied('EMU-8.3 Customer CANNOT upload directly to publicReviews', uploadBytes(ref(custStorage, 'publicReviews/prod_rose/rev_1/photo.png'), pngBytes, { contentType: 'image/png' }));
    await expectDenied('EMU-8.4 Delegated Employee CANNOT bypass server for direct publicReviews upload', uploadBytes(ref(empStorage, 'publicReviews/prod_rose/rev_1/photo.png'), pngBytes, { contentType: 'image/png' }));
    await expectDenied('EMU-8.5 Guest CANNOT read private order receipt', getBytes(ref(guestStorage, 'orders/ord_cust1/receipt.png')));
    await expectAllowed('EMU-8.6 SuperAdmin CAN read private order receipt', getBytes(ref(ownerStorage, 'orders/ord_cust1/receipt.png')));
    await expectDenied('EMU-8.7 SuperAdmin SVG upload to store/ is REJECTED (raster only)', uploadBytes(ref(ownerStorage, 'store/logo.svg'), svgBytes, { contentType: 'image/svg+xml' }));
    await expectAllowed('EMU-8.8 SuperAdmin raster PNG upload to store/ SUCCEEDS', uploadBytes(ref(ownerStorage, 'store/logo.png'), pngBytes, { contentType: 'image/png' }));
    await expectAllowed('EMU-8.9 SuperAdmin CAN delete staging review object', deleteObject(ref(ownerStorage, 'reviewUploads/uid_customer/prod_rose/photo.png')));

    console.log('\n================================================================');
    console.log(`🔥 FIREBASE EMULATOR SUMMARY: Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
    console.log('================================================================');
    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    await testEnv.cleanup();
  }
}

runEmulatorRulesSuite().catch((err) => {
  console.error('❌ Emulator rules suite failed:', err);
  process.exit(1);
});
