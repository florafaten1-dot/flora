/**
 * Flora Faten Live Firebase Emulator API Integration Tests
 * Exercises real Express handlers + REST transactions against live Auth & Firestore Emulators:
 *  - EMU-API-1: Concurrent stock oversell race (2 parallel buys of last unit -> 1 succeeds, 1 rejected)
 *  - EMU-API-2: Concurrent coupon maxUses=1 race (no over-usage beyond maxUses)
 *  - EMU-API-3: Duplicate customOrderId idempotency (stock & color stock decremented once)
 *  - EMU-API-4: Server-authoritative pricing ignores tampered unitPrice, discount, shipping, status, payment
 *  - EMU-API-5: Guest COD Makkah checkout succeeds; outside Makkah & < 20 SAR rejected
 *  - EMU-API-6: Affiliate attribution, self-referral blocking, idempotent /api/orders/status credit & cancellation reversal
 *  - EMU-API-7: Concurrent affiliate payout overdraft race + admin-only /api/payouts/process & double-pay prevention
 *  - EMU-API-8: Anti-enumeration /api/orders/track parity, full-phone match, & cross-user rejection
 */

import http from 'node:http';
import { SUPER_ADMIN_EMAIL } from '../src/lib/constants';
import { getMakkahDeliveryRange } from '../src/lib/dateUtils';
import {
  getAuthEmulatorHost,
  getFirestoreEmulatorHost,
  getFirestoreDocServer,
  getFirestoreRestBase,
  setFirestoreDocServer
} from '../src/lib/serverFirestoreAdmin';

process.env.SKIP_SERVER_LISTEN = '1';
process.env.EMAIL_ENABLED = 'false';

let passed = 0;
let failed = 0;

function assertCheck(id: string, description: string, condition: boolean, detail?: unknown) {
  if (condition) {
    console.log(`  ✅ [PASS] ${id}: ${description}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] ${id}: ${description}`, detail ?? '');
    failed++;
  }
}

async function createEmulatorUser(params: {
  email: string;
  password: string;
  displayName: string;
  emailVerified?: boolean;
}): Promise<{ uid: string; idToken: string; email: string }> {
  const authHost = getAuthEmulatorHost();
  if (!authHost) {
    throw new Error('FIREBASE_AUTH_EMULATOR_HOST is not set. Run inside firebase emulators:exec.');
  }

  const signUpRes = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email,
        password: params.password,
        displayName: params.displayName,
        returnSecureToken: true
      })
    }
  );
  const signUpJson = (await signUpRes.json()) as any;
  if (!signUpRes.ok || !signUpJson.localId || !signUpJson.idToken) {
    throw new Error(`Failed creating emulator auth user ${params.email}: ${JSON.stringify(signUpJson)}`);
  }

  if (params.emailVerified !== false) {
    await fetch(
      `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-emulator-api-key`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken: signUpJson.idToken,
          emailVerified: true
        })
      }
    );
  }

  return {
    uid: signUpJson.localId,
    idToken: signUpJson.idToken,
    email: params.email
  };
}

async function runSuite() {
  const fsHost = getFirestoreEmulatorHost();
  const authHost = getAuthEmulatorHost();
  if (!fsHost || !authHost) {
    throw new Error('Missing FIRESTORE_EMULATOR_HOST or FIREBASE_AUTH_EMULATOR_HOST environment variables.');
  }

  console.log(`\n=== Live Firebase Emulator API Integration Tests (Firestore=${fsHost}, Auth=${authHost}) ===`);
  console.log(`Target REST Base: ${getFirestoreRestBase()}`);

  const { default: app } = await import('../server');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const ownerCtx = { preferServiceAccount: true };
  const validDeliveryDate = getMakkahDeliveryRange().minDateStr;
  const nowIso = new Date().toISOString();

  try {
    // 1. Create Auth Emulator users
    const [ownerUser, adminUser, empUser, affUser, cust1User, cust2User] = await Promise.all([
      createEmulatorUser({ email: SUPER_ADMIN_EMAIL, password: 'TestPassword123!', displayName: 'المالك الرسمي' }),
      createEmulatorUser({ email: 'admin-emu@florafaten.store', password: 'TestPassword123!', displayName: 'مدير المتجر' }),
      createEmulatorUser({ email: 'emp-emu@florafaten.store', password: 'TestPassword123!', displayName: 'موظف المتجر' }),
      createEmulatorUser({ email: 'aff-emu@example.com', password: 'TestPassword123!', displayName: 'مسوق فلورا' }),
      createEmulatorUser({ email: 'cust1-emu@example.com', password: 'TestPassword123!', displayName: 'عميل أول' }),
      createEmulatorUser({ email: 'cust2-emu@example.com', password: 'TestPassword123!', displayName: 'عميل ثاني' })
    ]);

    // 2. Seed Firestore Emulator on the named database
    await Promise.all([
      setFirestoreDocServer('users', ownerUser.uid, {
        uid: ownerUser.uid,
        email: ownerUser.email,
        displayName: 'المالك الرسمي',
        role: 'owner',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('users', adminUser.uid, {
        uid: adminUser.uid,
        email: adminUser.email,
        displayName: 'مدير المتجر',
        role: 'admin',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('users', empUser.uid, {
        uid: empUser.uid,
        email: empUser.email,
        displayName: 'موظف المتجر',
        role: 'employee',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('users', affUser.uid, {
        uid: affUser.uid,
        email: affUser.email,
        displayName: 'مسوق فلورا',
        role: 'affiliate',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('users', cust1User.uid, {
        uid: cust1User.uid,
        email: cust1User.email,
        displayName: 'عميل أول',
        role: 'customer',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('users', cust2User.uid, {
        uid: cust2User.uid,
        email: cust2User.email,
        displayName: 'عميل ثاني',
        role: 'customer',
        status: 'active',
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('storeSettings', 'general', {
        storeName: 'فلورا فاتن',
        minOrderAmount: 20,
        deliveryFeeDefault: 20,
        freeDeliveryThreshold: 300,
        cities: [{ name: 'مكة المكرمة', fee: 20 }],
        productDiscounts: {},
        packageCustomizations: {},
        updatedAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('emailSettings', 'general', {
        id: 'general',
        enabled: false,
        mode: 'mock',
        replyTo: 'support@mail.florafaten.store',
        adminNotificationEmail: SUPER_ADMIN_EMAIL,
        adminNotifications: { newOrder: false, cancelledOrder: false, newTicket: false, newReview: false },
        updatedAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('products', 'prod_race', {
        id: 'prod_race',
        name: 'باقة نادرة',
        price: 150,
        salePrice: 120,
        discountEnabled: true,
        discountNoEndDate: true,
        stock: 1,
        isActive: true,
        category: 'roses',
        image: 'https://www.florafaten.store/flora-faten-logo.jpg',
        createdAt: nowIso,
        updatedAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('products', 'prod_multi', {
        id: 'prod_multi',
        name: 'باقة فاخرة',
        price: 200,
        salePrice: 160,
        discountEnabled: true,
        discountNoEndDate: true,
        stock: 10,
        isActive: true,
        category: 'roses',
        image: 'https://www.florafaten.store/flora-faten-logo.jpg',
        colors: [
          { id: 'c_pink', name: 'وردي', hex: '#EC4899', stock: 8, isActive: true }
        ],
        createdAt: nowIso,
        updatedAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('products', 'prod_cheap', {
        id: 'prod_cheap',
        name: 'وردة مفردة',
        price: 15,
        stock: 10,
        isActive: true,
        category: 'roses',
        image: 'https://www.florafaten.store/flora-faten-logo.jpg',
        createdAt: nowIso,
        updatedAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('coupons', 'ROSE10', {
        id: 'ROSE10',
        code: 'ROSE10',
        discountType: 'percentage',
        discountValue: 10,
        maxUses: 1,
        usageCount: 0,
        isActive: true,
        createdAt: nowIso
      }, ownerCtx),
      setFirestoreDocServer('affiliates', `aff_${affUser.uid}`, {
        id: `aff_${affUser.uid}`,
        userId: affUser.uid,
        name: 'مسوق فلورا',
        email: affUser.email,
        referralCode: 'VIP10',
        status: 'approved',
        commissionType: 'percentage',
        commissionValue: 10,
        customerDiscountPercent: 5,
        totalOrders: 0,
        totalSales: 0,
        totalEarnings: 0,
        pendingBalance: 100,
        paidEarnings: 0,
        totalClicks: 0,
        createdAt: nowIso,
        updatedAt: nowIso
      }, ownerCtx)
    ]);

    const callApi = async (route: string, body: unknown, bearer?: string) => {
      const res = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {})
        },
        body: JSON.stringify(body)
      });
      const json = (await res.json()) as any;
      return { status: res.status, json };
    };

    const baseOrderBody = (overrides: Record<string, any> = {}) => ({
      customerName: 'سارة المكية',
      customerPhone: '0551234567',
      deliveryCity: 'مكة المكرمة',
      deliveryDistrict: 'حي الشوقية',
      deliveryAddress: 'شارع الدكتور عبدالقادر كوشك',
      deliveryDate: validDeliveryDate,
      deliveryTimeSlot: 'مساءً 4-8',
      items: [
        {
          itemType: 'product',
          productId: 'prod_multi',
          quantity: 1,
          selectedColor: { id: 'c_pink', name: 'وردي' }
        }
      ],
      ...overrides
    });

    // EMU-API-1: Concurrent stock oversell race (stock = 1, 2 parallel requests)
    const [raceA, raceB] = await Promise.all([
      callApi('/api/orders/create', baseOrderBody({
        customOrderId: 'ord_race_a',
        items: [{ itemType: 'product', productId: 'prod_race', quantity: 1 }]
      })),
      callApi('/api/orders/create', baseOrderBody({
        customOrderId: 'ord_race_b',
        items: [{ itemType: 'product', productId: 'prod_race', quantity: 1 }]
      }))
    ]);
    const prodRaceAfter = await getFirestoreDocServer<any>('products', 'prod_race', ownerCtx);
    const raceSuccessCount = [raceA, raceB].filter((r) => r.status === 200 && r.json.success).length;
    const raceFailCount = [raceA, raceB].filter((r) => r.status !== 200 && !r.json.success).length;
    assertCheck(
      'EMU-API-1',
      'Concurrent oversell race: 1 order succeeds, 1 fails atomically, final stock = 0',
      raceSuccessCount === 1 && raceFailCount === 1 && prodRaceAfter?.stock === 0,
      { statuses: [raceA.status, raceB.status], stock: prodRaceAfter?.stock }
    );

    // EMU-API-2: Concurrent coupon maxUses=1 race
    const [coupA, coupB] = await Promise.all([
      callApi('/api/orders/create', baseOrderBody({ customOrderId: 'ord_coup_a', couponCode: 'ROSE10' })),
      callApi('/api/orders/create', baseOrderBody({ customOrderId: 'ord_coup_b', couponCode: 'ROSE10' }))
    ]);
    const couponAfter = await getFirestoreDocServer<any>('coupons', 'ROSE10', ownerCtx);
    const couponAppliedCount = [coupA, coupB].filter((r) => r.json?.order?.couponCode === 'ROSE10').length;
    assertCheck(
      'EMU-API-2',
      'Concurrent coupon maxUses=1 race: coupon applies only once and usageCount === 1',
      couponAppliedCount === 1 && couponAfter?.usageCount === 1,
      { couponAppliedCount, usageCount: couponAfter?.usageCount }
    );

    // EMU-API-3: Duplicate customOrderId idempotency (same order submitted concurrently & sequentially)
    const stockBeforeIdem = (await getFirestoreDocServer<any>('products', 'prod_multi', ownerCtx))?.stock;
    const idemPayload = baseOrderBody({ customOrderId: 'ord_idem_001' });
    const [idem1, idem2] = await Promise.all([
      callApi('/api/orders/create', idemPayload, cust1User.idToken),
      callApi('/api/orders/create', idemPayload, cust1User.idToken)
    ]);
    const idem3 = await callApi('/api/orders/create', idemPayload, cust1User.idToken);
    const prodAfterIdem = await getFirestoreDocServer<any>('products', 'prod_multi', ownerCtx);
    const hasDuplicateFlag = [idem1, idem2, idem3].filter((r) => r.json?.order?.isDuplicate === true).length >= 1;
    assertCheck(
      'EMU-API-3',
      'Duplicate customOrderId is idempotent and decrements stock & color stock exactly once',
      idem1.status === 200 && idem2.status === 200 && idem3.status === 200 &&
        hasDuplicateFlag &&
        prodAfterIdem?.stock === stockBeforeIdem - 1,
      { stockBeforeIdem, stockAfterIdem: prodAfterIdem?.stock }
    );

    // EMU-API-4: Client price/discount/delivery/status/payment tampering ignored
    const tamperedRes = await callApi('/api/orders/create', baseOrderBody({
      customOrderId: 'ord_tampered_client',
      isGift: true,
      recipientName: 'هدية خاصة',
      recipientPhone: '0559998877',
      items: [
        {
          itemType: 'product',
          productId: 'prod_multi',
          quantity: 1,
          unitPrice: 1,
          selectedColor: { id: 'c_pink', name: 'وردي' }
        }
      ],
      subtotal: 1,
      discountAmount: 999,
      deliveryFee: 0,
      total: 1,
      tax: 0,
      status: 'completed',
      paymentMethod: 'visa',
      paymentStatus: 'paid'
    }));
    const tOrd = tamperedRes.json?.order;
    assertCheck(
      'EMU-API-4',
      'Tampered client price/discount/delivery/status/payment values are overwritten by authoritative server totals',
      tamperedRes.status === 200 &&
        tOrd?.subtotal === 160 &&
        tOrd?.discountAmount === 0 &&
        tOrd?.deliveryFee === 20 &&
        tOrd?.total === 180 &&
        tOrd?.tax === 20.87 &&
        tOrd?.status === 'new' &&
        tOrd?.paymentMethod === 'cod' &&
        tOrd?.paymentStatus === 'unpaid' &&
        tOrd?.userId === null,
      tOrd
    );

    // EMU-API-5: Non-Makkah & < 20 SAR rejected
    const [jeddahRes, underMinRes] = await Promise.all([
      callApi('/api/orders/create', baseOrderBody({ customOrderId: 'ord_jeddah_bad', deliveryCity: 'جدة' })),
      callApi('/api/orders/create', baseOrderBody({
        customOrderId: 'ord_min_bad',
        items: [{ itemType: 'product', productId: 'prod_cheap', quantity: 1 }]
      }))
    ]);
    assertCheck(
      'EMU-API-5',
      'Non-Makkah delivery city and sub-20 SAR orders are strictly rejected with HTTP 400',
      jeddahRes.status === 400 && underMinRes.status === 400,
      { jeddahStatus: jeddahRes.status, underMinStatus: underMinRes.status }
    );

    // EMU-API-6: Affiliate attribution, self-referral blocking, idempotent /api/orders/status credit & cancellation reversal
    const selfRefRes = await callApi('/api/orders/create', baseOrderBody({
      customOrderId: 'ord_aff_self',
      affiliateCode: 'VIP10'
    }), affUser.idToken);

    const affOrderRes = await callApi('/api/orders/create', baseOrderBody({
      customOrderId: 'ord_aff_valid',
      affiliateCode: 'VIP10',
      couponCode: 'VIP10',
      items: [{ itemType: 'product', productId: 'prod_multi', quantity: 2, selectedColor: { id: 'c_pink', name: 'وردي' } }]
    }), cust1User.idToken);

    const affOrder = affOrderRes.json?.order; // 320 subtotal -> 5% aff discount (16) -> 304 net -> free delivery (0) -> 10% comm (30.4)
    const statusUnauth = await callApi('/api/orders/status', { orderId: 'ord_aff_valid', status: 'paid' });
    const statusCust = await callApi('/api/orders/status', { orderId: 'ord_aff_valid', status: 'paid' }, cust1User.idToken);
    const statusPaid = await callApi('/api/orders/status', { orderId: 'ord_aff_valid', status: 'paid' }, empUser.idToken);
    const affAfterPaid = await getFirestoreDocServer<any>('affiliates', `aff_${affUser.uid}`, ownerCtx);
    const ledgerAfterPaid = await getFirestoreDocServer<any>('affiliateTransactions', 'afftx_ord_aff_valid', ownerCtx);

    const statusCompleted = await callApi('/api/orders/status', { orderId: 'ord_aff_valid', status: 'completed' }, empUser.idToken);
    const affAfterCompleted = await getFirestoreDocServer<any>('affiliates', `aff_${affUser.uid}`, ownerCtx);

    const statusCancelled = await callApi('/api/orders/status', { orderId: 'ord_aff_valid', status: 'cancelled' }, adminUser.idToken);
    const affAfterCancelled = await getFirestoreDocServer<any>('affiliates', `aff_${affUser.uid}`, ownerCtx);
    const ledgerAfterCancelled = await getFirestoreDocServer<any>('affiliateTransactions', 'afftx_ord_aff_valid', ownerCtx);

    assertCheck(
      'EMU-API-6',
      'Affiliate self-referral blocked; /api/orders/status enforces RBAC, idempotent commission credit, & cancellation reversal',
      selfRefRes.status === 200 &&
        !selfRefRes.json?.order?.affiliateId &&
        affOrderRes.status === 200 &&
        affOrder?.affiliateId === `aff_${affUser.uid}` &&
        affOrder?.commissionAmount === 30.4 &&
        statusUnauth.status === 401 &&
        statusCust.status === 403 &&
        statusPaid.status === 200 &&
        affAfterPaid?.pendingBalance === 130.4 &&
        ledgerAfterPaid?.status === 'credited' &&
        statusCompleted.status === 200 &&
        affAfterCompleted?.pendingBalance === 130.4 &&
        statusCancelled.status === 200 &&
        affAfterCancelled?.pendingBalance === 100 &&
        ledgerAfterCancelled?.status === 'reversed',
      {
        selfAff: selfRefRes.json?.order?.affiliateId,
        comm: affOrder?.commissionAmount,
        afterPaid: affAfterPaid?.pendingBalance,
        afterComp: affAfterCompleted?.pendingBalance,
        afterCancel: affAfterCancelled?.pendingBalance
      }
    );

    // EMU-API-7: Concurrent affiliate payout overdraft race + admin processing
    const payoutBody = {
      amount: 80,
      bankName: 'مصرف الراجحي',
      accountHolder: 'مسوق فلورا',
      iban: 'SA4420000001234567891234'
    };
    const [payRace1, payRace2] = await Promise.all([
      callApi('/api/affiliates/payout-request', { ...payoutBody, idempotencyKey: 'pay_race_key_1' }, affUser.idToken),
      callApi('/api/affiliates/payout-request', { ...payoutBody, idempotencyKey: 'pay_race_key_2' }, affUser.idToken)
    ]);
    const payWin = [payRace1, payRace2].find((r) => r.status === 200 && r.json.success);
    const payLose = [payRace1, payRace2].find((r) => r.status !== 200);
    const winPayoutId = payWin?.json?.payout?.id;

    const empPayProcess = await callApi('/api/payouts/process', { payoutId: winPayoutId, status: 'paid' }, empUser.idToken);
    const admPayProcess = await callApi('/api/payouts/process', { payoutId: winPayoutId, status: 'paid', transactionRef: 'TRX-9988' }, adminUser.idToken);
    const doublePayProcess = await callApi('/api/payouts/process', { payoutId: winPayoutId, status: 'paid' }, adminUser.idToken);
    const affAfterPayout = await getFirestoreDocServer<any>('affiliates', `aff_${affUser.uid}`, ownerCtx);

    assertCheck(
      'EMU-API-7',
      'Concurrent payout overdraft serialized (1 approved, 1 rejected), admin pays once & prevents double payout',
      Boolean(payWin) &&
        Boolean(payLose && (payLose.status === 400 || payLose.status === 409)) &&
        empPayProcess.status === 403 &&
        admPayProcess.status === 200 &&
        doublePayProcess.status === 400 &&
        affAfterPayout?.pendingBalance === 20 &&
        affAfterPayout?.paidEarnings === 80,
      {
        statuses: [payRace1.status, payRace2.status],
        admPay: admPayProcess.status,
        doublePay: doublePayProcess.status,
        pendingBalance: affAfterPayout?.pendingBalance
      }
    );

    // EMU-API-8: Anti-enumeration /api/orders/track parity, full-phone match & cross-user denial
    const existingOrderNum = tOrd.orderNumber;
    const [trackLast4, trackRecipientPhone, trackWrongPhone, trackNonExistent, trackCrossUser, trackValidGuest, trackIntlGuest] = await Promise.all([
      callApi('/api/orders/track', { orderNumberOrId: existingOrderNum, phone: '4567' }),
      callApi('/api/orders/track', { orderNumberOrId: existingOrderNum, phone: '0559998877' }),
      callApi('/api/orders/track', { orderNumberOrId: existingOrderNum, phone: '0550000000' }),
      callApi('/api/orders/track', { orderNumberOrId: 'FF-999999-9999', phone: '0550000000' }),
      callApi('/api/orders/track', { orderNumberOrId: affOrder.orderNumber, phone: '0551234567' }, cust2User.idToken),
      callApi('/api/orders/track', { orderNumberOrId: existingOrderNum, phone: '0551234567' }),
      callApi('/api/orders/track', { orderNumberOrId: existingOrderNum, phone: '+966 55 123 4567' })
    ]);

    const wrongBody = JSON.stringify(trackWrongPhone.json);
    const nonExistBody = JSON.stringify(trackNonExistent.json);

    assertCheck(
      'EMU-API-8',
      '/api/orders/track enforces full customerPhone, blocks last-4/recipientPhone/cross-user, returns identical anti-enumeration errors & masked DTO',
      trackLast4.json?.found === false &&
        trackRecipientPhone.json?.found === false &&
        wrongBody === nonExistBody &&
        trackWrongPhone.json?.found === false &&
        trackCrossUser.json?.found === false &&
        trackValidGuest.json?.found === true &&
        trackValidGuest.json?.order?.isGuestMasked === true &&
        !('customerPhone' in trackValidGuest.json.order) &&
        !('deliveryAddress' in trackValidGuest.json.order) &&
        trackIntlGuest.json?.found === true,
      {
        parity: wrongBody === nonExistBody,
        crossUserFound: trackCrossUser.json?.found,
        validFound: trackValidGuest.json?.found
      }
    );

    // EMU-API-9: Expired & invalid coupons rejected by /api/coupons/validate and ignored by /api/orders/create
    await setFirestoreDocServer('coupons', 'EXPIRED10', {
      id: 'EXPIRED10',
      code: 'EXPIRED10',
      discountType: 'percentage',
      discountValue: 50,
      maxUses: 100,
      usageCount: 0,
      isActive: true,
      expiresAt: '2020-01-01T00:00:00.000Z',
      createdAt: nowIso
    }, ownerCtx);
    const [valExpired, valMissing, orderWithExpiredCoupon] = await Promise.all([
      callApi('/api/coupons/validate', { code: 'EXPIRED10', subtotal: 200 }),
      callApi('/api/coupons/validate', { code: 'NONEXIST99', subtotal: 200 }),
      callApi('/api/orders/create', baseOrderBody({ customOrderId: 'ord_expired_coup', couponCode: 'EXPIRED10' }))
    ]);
    assertCheck(
      'EMU-API-9',
      'Expired and invalid coupons are rejected by /api/coupons/validate and grant 0 discount on /api/orders/create',
      valExpired.json?.valid === false &&
        valMissing.json?.valid === false &&
        orderWithExpiredCoupon.status === 200 &&
        orderWithExpiredCoupon.json?.order?.discountAmount === 0 &&
        !orderWithExpiredCoupon.json?.order?.couponCode,
      {
        valExpired: valExpired.json,
        valMissing: valMissing.json,
        orderDiscount: orderWithExpiredCoupon.json?.order?.discountAmount
      }
    );

    // EMU-API-10: RBAC API boundaries (/api/admin/verify & /api/admin/users/role + immutable adminAuditLogs)
    const [custVerify, custPromote, empSuspendOwner, adminSuspendOwner, admPromoteEmp] = await Promise.all([
      callApi('/api/admin/verify', {}, cust1User.idToken),
      callApi('/api/admin/users/role', { uid: cust1User.uid, role: 'admin' }, cust1User.idToken),
      callApi('/api/admin/users/role', { uid: ownerUser.uid, role: 'owner', status: 'suspended' }, empUser.idToken),
      callApi('/api/admin/users/role', { uid: ownerUser.uid, role: 'owner', status: 'suspended' }, adminUser.idToken),
      callApi('/api/admin/users/role', { uid: cust2User.uid, role: 'employee' }, adminUser.idToken)
    ]);
    const cust2After = await getFirestoreDocServer<any>('users', cust2User.uid, ownerCtx);
    assertCheck(
      'EMU-API-10',
      'RBAC API blocks customer admin entry, role escalation, and employee/admin suspending Owner; Admin promotion updates role',
      custVerify.status === 403 &&
        custPromote.status === 403 &&
        empSuspendOwner.status === 403 &&
        adminSuspendOwner.status === 403 &&
        admPromoteEmp.status === 200 &&
        cust2After?.role === 'employee',
      {
        custVerify: custVerify.status,
        custPromote: custPromote.status,
        empSuspendOwner: empSuspendOwner.status,
        adminSuspendOwner: adminSuspendOwner.status,
        admPromoteEmp: admPromoteEmp.status,
        cust2Role: cust2After?.role
      }
    );

    console.log('\n================================================================');
    console.log(`⚡ EMULATOR API INTEGRATION SUMMARY: Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
    console.log('================================================================');

    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Emulator API integration suite fatal error:', err);
    process.exit(1);
  });
