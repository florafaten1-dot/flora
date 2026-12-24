import { test, expect, type Page } from '@playwright/test';
import { getMakkahDeliveryRange } from '../../src/lib/dateUtils';
import { SUPER_ADMIN_EMAIL } from '../../src/lib/constants';
import {
  getAuthEmulatorHost,
  getFirestoreEmulatorHost,
  getFirestoreDocServer,
  getFirestoreRestBase,
  setFirestoreDocServer
} from '../../src/lib/serverFirestoreAdmin';

const OWNER_CTX = { preferServiceAccount: true };
// The API integration suite runs first against the same isolated Auth emulator.
const OWNER_EMULATOR_PASSWORD = 'TestPassword123!';

async function createEmuAccount(email: string, password: string, displayName: string) {
  const authHost = getAuthEmulatorHost();
  if (!authHost) {
    throw new Error('FIREBASE_AUTH_EMULATOR_HOST must be set for Playwright E2E tests.');
  }
  const res = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName, returnSecureToken: true })
    }
  );
  const data = (await res.json()) as any;
  if (!res.ok) {
    if (data?.error?.message === 'EMAIL_EXISTS') {
      const signInRes = await fetch(
        `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true })
        }
      );
      const signInJson = (await signInRes.json()) as any;
      if (!signInRes.ok || !signInJson.localId || !signInJson.idToken) {
        throw new Error(`Auth emulator existing-account sign-in failed: ${signInJson?.error?.message || signInRes.status}`);
      }
      return { uid: signInJson.localId as string, email, idToken: signInJson.idToken as string };
    }
    throw new Error(`Auth emulator signup failed for ${email}: ${JSON.stringify(data)}`);
  }

  await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-emulator-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: data.idToken, emailVerified: true })
    }
  );

  return { uid: data.localId as string, email, idToken: data.idToken as string };
}

async function seedEmulatorForE2E() {
  if (!getFirestoreEmulatorHost() || !getAuthEmulatorHost()) {
    throw new Error('Firestore & Auth Emulators must be running before launching Playwright E2E tests.');
  }

  const nowIso = new Date().toISOString();
  const [ownerAcc, adminAcc, empAcc, custAcc, affAcc] = await Promise.all([
    createEmuAccount(SUPER_ADMIN_EMAIL, OWNER_EMULATOR_PASSWORD, 'المالك الرسمي'),
    createEmuAccount('admin-e2e@florafaten.store', 'E2ePass123!', 'مدير التجربة'),
    createEmuAccount('emp-e2e@florafaten.store', 'E2ePass123!', 'موظف التجربة'),
    createEmuAccount('cust-e2e@example.com', 'E2ePass123!', 'عميلة مكة'),
    createEmuAccount('aff-e2e@example.com', 'E2ePass123!', 'مسوقة فلورا')
  ]);

  const docsToSeed: Array<[string, string, Record<string, any>]> = [
    ['users', ownerAcc.uid, { uid: ownerAcc.uid, email: ownerAcc.email, displayName: 'المالك الرسمي', role: 'owner', status: 'active', createdAt: nowIso }],
    ['users', adminAcc.uid, { uid: adminAcc.uid, email: adminAcc.email, displayName: 'مدير التجربة', role: 'admin', status: 'active', createdAt: nowIso }],
    ['users', empAcc.uid, { uid: empAcc.uid, email: empAcc.email, displayName: 'موظف التجربة', role: 'employee', status: 'active', createdAt: nowIso }],
    ['users', custAcc.uid, { uid: custAcc.uid, email: custAcc.email, displayName: 'عميلة مكة', role: 'customer', status: 'active', createdAt: nowIso }],
    ['users', affAcc.uid, { uid: affAcc.uid, email: affAcc.email, displayName: 'مسوقة فلورا', role: 'affiliate', status: 'active', createdAt: nowIso }],
    ['storeSettings', 'general', {
      storeName: 'Flora Faten | فلورا فاتن',
      minOrderAmount: 20,
      deliveryFeeDefault: 20,
      freeDeliveryThreshold: 300,
      cities: [
        { name: 'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)', fee: 20 },
        { name: 'مكة المكرمة - الشوقية والكعكية', fee: 20 },
        { name: 'مكة المكرمة - العوالي والنسيم', fee: 20 }
      ],
      productDiscounts: {},
      packageCustomizations: {},
      updatedAt: nowIso
    }],
    ['emailSettings', 'general', {
      id: 'general',
      enabled: false,
      mode: 'mock',
      replyTo: 'support@mail.florafaten.store',
      adminNotificationEmail: SUPER_ADMIN_EMAIL,
      adminNotifications: { newOrder: false, cancelledOrder: false, newTicket: false, newReview: false },
      updatedAt: nowIso
    }],
    ['categories', 'roses', {
      id: 'roses', name: 'باقات الورد', nameEn: 'Rose Bouquets', slug: 'roses', image: '/flora-faten-logo.jpg', order: 1
    }],
    ['occasions', 'love', {
      id: 'love', name: 'حب وتقدير', nameEn: 'Love & Appreciation', isActive: true, order: 1
    }],
    ['banners', 'banner_e2e_1', {
      id: 'banner_e2e_1',
      title: 'أجمل باقات الورد المكية',
      subtitle: 'توصيل فاخر في مكة المكرمة',
      imageUrl: '/flora-faten-logo.jpg',
      altText: 'باقات فلورا فاتن',
      linkType: 'none',
      isActive: true,
      order: 1,
      objectFit: 'cover',
      createdAt: nowIso,
      updatedAt: nowIso
    }],
    ['products', 'prod_e2e_bouquet', {
      id: 'prod_e2e_bouquet',
      name: 'باقة الجوري الوردي الملكي',
      nameEn: 'Royal Pink Rose Bouquet',
      category: 'roses',
      categoryName: 'باقات الورد',
      price: 220,
      salePrice: 180,
      discountEnabled: true,
      discountNoEndDate: true,
      stock: 12,
      flowerType: 'natural',
      image: '/flora-faten-logo.jpg',
      images: ['/flora-faten-logo.jpg'],
      description: 'تنسيق فاخر من الجوري الهولندي الفاخر مع تغليف حريري.',
      featured: true,
      isBestSeller: true,
      isActive: true,
      occasions: ['love'],
      colors: [{ id: 'col_pink', name: 'وردي ناعم', hex: '#EC4899', stock: 8, isActive: true }],
      sizes: [
        { id: 'sz_classic', name: 'كلاسيك', capacity: '25 وردة', price: 180, originalPrice: 220, priceDelta: 0 },
        { id: 'sz_royal', name: 'فاخر', capacity: '35 وردة', price: 210, originalPrice: 260, priceDelta: 30 }
      ],
      addons: [
        { id: 'add_choc', name: 'شوكولاتة بلجيكية فاخرة', price: 45, icon: '🍫' }
      ],
      rating: 0,
      reviewsCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso
    }],
    ['products', 'prod_e2e_single', {
      id: 'prod_e2e_single',
      name: 'وردة جوري مفردة',
      nameEn: 'Single Pink Rose',
      category: 'roses',
      categoryName: 'باقات الورد',
      price: 15,
      stock: 20,
      flowerType: 'natural',
      image: '/flora-faten-logo.jpg',
      description: 'وردة مفردة أنيقة للتوزيعات السريعة.',
      featured: false,
      isActive: true,
      sizes: [],
      addons: [],
      rating: 0,
      reviewsCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso
    }],
    ['affiliates', `aff_${affAcc.uid}`, {
      id: `aff_${affAcc.uid}`,
      userId: affAcc.uid,
      name: 'مسوقة فلورا',
      email: affAcc.email,
      referralCode: 'FLORA10',
      status: 'approved',
      commissionType: 'percentage',
      commissionValue: 10,
      customerDiscountPercent: 5,
      totalOrders: 1,
      totalSales: 300,
      totalEarnings: 120,
      pendingBalance: 120,
      paidEarnings: 0,
      bankName: 'مصرف الراجحي',
      iban: 'SA4420000009876543211234',
      createdAt: nowIso,
      updatedAt: nowIso
    }],
    ['payouts', 'pay_e2e_1', {
      id: 'pay_e2e_1',
      affiliateId: `aff_${affAcc.uid}`,
      affiliateName: 'مسوقة فلورا',
      affiliateEmail: affAcc.email,
      amount: 80,
      bankName: 'مصرف الراجحي',
      accountHolder: 'مسوقة فلورا',
      iban: 'SA4420000009876543211234',
      status: 'pending',
      requestedAt: nowIso
    }],
    ['packages', 'pkg_e2e_1', {
      id: 'pkg_e2e_1',
      name: 'بكج الفخامة الملكي',
      nameEn: 'Royal Luxury Package',
      description: 'بكج متكامل يضم باقة جوري وشوكولاتة بلجيكية.',
      image: '/flora-faten-logo.jpg',
      images: ['/flora-faten-logo.jpg'],
      price: 340,
      originalPrice: 410,
      items: [{ productId: 'prod_e2e_bouquet', productName: 'باقة الجوري الوردي الملكي', quantity: 1 }],
      occasionIds: ['love'],
      isActive: true,
      displayOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso
    }]
  ];

  for (const [col, docId, data] of docsToSeed) {
    await setFirestoreDocServer(col, docId, data, OWNER_CTX);
  }

  return { ownerAcc, adminAcc, empAcc, custAcc, affAcc };
}

async function waitForStoreReady(page: Page) {
  await expect(page.getByTestId('header-cart-button')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText('لحظات ونفتح لك أبواب الأناقة...')).toBeHidden({ timeout: 20_000 });
}

async function signInViaAccountView(page: Page, email: string, password: string, expectsOwnerRedirect = false) {
  await page.getByTestId('bottom-nav-account').click();
  await expect(page.getByPlaceholder('name@example.com')).toBeVisible();
  await page.getByPlaceholder('name@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.locator('form button[type="submit"]', { hasText: 'تسجيل الدخول' }).click();
  if (expectsOwnerRedirect) {
    // A verified owner must land directly in the protected dashboard, not the account view.
    await expect(page.getByRole('button', { name: 'إعدادات المتجر والتوصيل' })).toBeVisible({ timeout: 25_000 });
    await expect(page).toHaveURL(/(?:\?|&)tab=admin(?:&|$)/);
  } else {
    await expect(page.getByRole('button', { name: /تسجيل الخروج/ })).toBeVisible({ timeout: 15_000 });
  }
}

async function signOutFromAccount(page: Page) {
  await page.getByTestId('bottom-nav-account').click();
  const signOutBtn = page.getByRole('button', { name: /تسجيل الخروج/ });
  await expect(signOutBtn).toBeVisible({ timeout: 10_000 });
  await signOutBtn.click();
  await expect(signOutBtn).toBeHidden({ timeout: 10_000 });
}

test.describe('Flora Faten End-to-End Storefront & Security Gate', () => {
  let seeded: Awaited<ReturnType<typeof seedEmulatorForE2E>>;

  test.beforeAll(async () => {
    seeded = await seedEmulatorForE2E();
  });

  test('1. Desktop storefront RTL, language toggle, zero console/page errors, and zero leaked secrets', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForStoreReady(page);

    const dirAttr = await page.locator('html').getAttribute('dir');
    expect(dirAttr).toBe('rtl');
    await expect(page.getByText('باقة الجوري الوردي الملكي').first()).toBeVisible();

    // Language switch AR -> EN -> AR
    await page.getByTestId('header-menu-button').click();
    await page.getByTestId('drawer-language-button').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByTestId('drawer-language-button').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await page.getByRole('button', { name: 'إغلاق القائمة' }).click();

    // No horizontal overflow & no secret leaks in DOM
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(overflow).toBe(false);

    const domHtml = await page.content();
    expect(domHtml).not.toContain('RESEND_API_KEY');
    expect(domHtml).not.toContain('FIREBASE_SERVICE_ACCOUNT_JSON');
    expect(domHtml).not.toContain('whsec_');
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('2. Product sizes, capacity, discount pricing, addons & Cart 20 SAR / 300 SAR rules', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // A. Under-20 SAR item cannot complete checkout
    await page.goto('/product/prod_e2e_single');
    await waitForStoreReady(page);
    await expect(page.getByText('وردة جوري مفردة').first()).toBeVisible();
    await page.getByTestId('add-to-cart-button').click();
    await page.getByTestId('header-cart-button').click();
    await expect(page.getByRole('heading', { name: /سلة التسوق/ })).toBeVisible();
    await expect(page.getByText(/أضف 285 ر\.س للحصول على توصيل مجاني/)).toBeVisible();

    // Proceed to checkout and confirm minimum 20 SAR error blocks submission
    await page.getByRole('button', { name: /متابعة إتمام الطلب/ }).click();
    await expect(page.getByText('إتمام الطلب والتوصيل الفاخر')).toBeVisible();
    await page.getByPlaceholder('مثال: فاتن المحمد').fill('سارة مكة');
    await page.getByPlaceholder('05XXXXXXXX').fill('0551112233');
    await page.getByRole('button', { name: /التالي: تفاصيل التوصيل/ }).click();
    await page.getByPlaceholder('الشارع، رقم العمارة أو الفيلا، أو رابط الموقع').fill('حي الحمراء شارع 5');
    await page.getByRole('button', { name: /التالي: تأكيد الدفع عند الاستلام/ }).click();
    await page.getByRole('button', { name: /تأكيد الطلب • الدفع عند الاستلام/ }).click();
    await expect(page.getByText(/الحد الأدنى لقيمة المنتجات بعد الخصم هو 20 ر\.س/)).toBeVisible();

    // Close checkout modal and remove single item from cart
    await page.getByRole('heading', { name: 'إتمام الطلب والتوصيل الفاخر' }).locator('xpath=../../..').locator('button').first().click();
    await expect(page.getByText('إتمام الطلب والتوصيل الفاخر')).toBeHidden();
    await page.getByTestId('header-cart-button').click();
    await page.locator('button[title="حذف"]').first().click();
    await expect(page.getByText('سلتك فارغة حالياً')).toBeVisible();
    await page.getByRole('button', { name: 'تصفح الباقات الآن' }).click();

    // B. Full product details with size capacity, discount, color & luxury addon
    await page.goto('/product/prod_e2e_bouquet');
    await waitForStoreReady(page);
    await expect(page.getByText('35 وردة')).toBeVisible();
    await page.getByRole('button', { name: /35 وردة/ }).click();
    await page.getByRole('button', { name: /شوكولاتة بلجيكية فاخرة/ }).click();
    await expect(page.getByText('255 ر.س').first()).toBeVisible();

    // Add 2 units (2 * 255 = 510 >= 300 -> Free delivery!)
    await page.getByTestId('qty-increase').click();
    await page.getByTestId('add-to-cart-button').click();
    await page.getByTestId('header-cart-button').click();
    await expect(page.getByText(/طلبيتك مؤهلة للشحن المجاني/)).toBeVisible();
    await expect(page.getByRole('button', { name: /متابعة إتمام الطلب/ })).toBeEnabled();
  });

  test('3. Guest COD Makkah checkout, stock decrement, direct Firestore rejection & anti-enumeration tracking', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const stockBefore = (await getFirestoreDocServer<any>('products', 'prod_e2e_bouquet', OWNER_CTX))?.stock;

    await page.goto('/product/prod_e2e_bouquet');
    await waitForStoreReady(page);
    await page.getByTestId('buy-now-button').click();

    await expect(page.getByText('إتمام الطلب والتوصيل الفاخر')).toBeVisible();

    // Step 1: Customer info
    await page.getByPlaceholder('مثال: فاتن المحمد').fill('فاطمة العتيبي');
    await page.getByPlaceholder('05XXXXXXXX').fill('0551234567');
    await page.getByRole('button', { name: /التالي/ }).click();

    // Step 2: Makkah address & delivery date
    await page.getByRole('button', { name: /الشوقية/ }).click();
    await page.getByPlaceholder('الشارع، رقم العمارة أو الفيلا، أو رابط الموقع').fill('شارع الملك عبدالعزيز مبنى 14');
    const deliveryDate = getMakkahDeliveryRange().minDateStr;
    await page.locator('input[type="date"]').fill(deliveryDate);
    await page.getByRole('button', { name: /التالي: تأكيد الدفع عند الاستلام/ }).click();

    // Step 3: Exclusive COD confirmation
    await expect(page.getByText('الدفع عند الاستلام فقط (COD)')).toBeVisible();
    await page.getByRole('button', { name: /تأكيد الطلب • الدفع عند الاستلام/ }).click();

    await expect(page.getByText('تم استلام طلبك وبدأ فريقنا بالتجهيز!')).toBeVisible({ timeout: 20_000 });
    const orderNumBadge = page.locator('span.font-mono', { hasText: /^FF-/ }).first();
    const orderNumber = (await orderNumBadge.innerText()).trim();
    expect(orderNumber).toMatch(/^FF-/);

    // Verify stock decremented atomically on Firestore
    const stockAfter = (await getFirestoreDocServer<any>('products', 'prod_e2e_bouquet', OWNER_CTX))?.stock;
    expect(stockAfter).toBe(stockBefore - 1);

    // Verify direct unauthenticated Firestore REST write to `orders` is strictly blocked
    const directRes = await page.request.post(
      `${getFirestoreRestBase()}/orders?documentId=ord_client_bypass_e2e`,
      {
        data: {
          fields: {
            id: { stringValue: 'ord_client_bypass_e2e' },
            deliveryCity: { stringValue: 'مكة المكرمة' },
            total: { integerValue: '1' },
            subtotal: { integerValue: '100' },
            status: { stringValue: 'new' }
          }
        }
      }
    );
    expect(directRes.status()).toBe(403);

    // Return to storefront, clear local saved orders, then navigate to Tracking via Footer
    await page.getByRole('button', { name: 'العودة للمتجر ومتابعة التسوق' }).click();
    await page.evaluate(() => localStorage.removeItem('florafaten_my_orders'));
    await page.getByRole('button', { name: 'تتبع حالة الطلب' }).click();

    const orderInput = page.getByPlaceholder('رقم الطلب (مثال: FF-202610-8421)');
    const phoneInput = page.getByPlaceholder('رقم الجوال الكامل (مثال: 05XXXXXXXX)');
    const trackSubmit = page.getByRole('button', { name: 'بحث وتتبع' });
    await expect(orderInput).toBeVisible({ timeout: 10_000 });

    // 1. Last-4 rejected
    await orderInput.fill(orderNumber);
    await phoneInput.fill('4567');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/orders/track') && res.request().method() === 'POST'),
      trackSubmit.click()
    ]);
    const errLocator = page.getByText(/تعذر العثور على طلب/);
    await expect(errLocator).toBeVisible({ timeout: 10_000 });

    // 2. Wrong phone vs Nonexistent order -> identical error message
    await orderInput.fill(orderNumber);
    await phoneInput.fill('0550000000');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/orders/track') && res.request().method() === 'POST'),
      trackSubmit.click()
    ]);
    await expect(errLocator).toBeVisible({ timeout: 10_000 });
    const wrongPhoneText = (await errLocator.innerText()).trim();

    await orderInput.fill('FF-999999-9999');
    await phoneInput.fill('0550000000');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/orders/track') && res.request().method() === 'POST'),
      trackSubmit.click()
    ]);
    await expect(errLocator).toBeVisible({ timeout: 10_000 });
    const nonExistText = (await errLocator.innerText()).trim();
    expect(wrongPhoneText).toBe(nonExistText);

    // 3. Full customerPhone succeeds & masks PII
    await orderInput.fill(orderNumber);
    await phoneInput.fill('0551234567');
    await trackSubmit.click();
    await expect(page.getByText(orderNumber)).toBeVisible({ timeout: 10_000 });
    const trackPageBody = await page.locator('main').innerText();
    expect(trackPageBody).not.toContain('شارع الملك عبدالعزيز مبنى 14');
  });

  test('4. Review moderation & XSS escaping, Employee affiliates isolation & Admin masked IBAN', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForStoreReady(page);

    // 1. Customer submits review containing XSS payload -> stays pending
    await signInViaAccountView(page, seeded.custAcc.email, 'E2ePass123!');
    await page.goto('/product/prod_e2e_bouquet');
    await waitForStoreReady(page);

    const xssComment = 'رائعة <script>window.__e2eXss=1</script> أنيقة';
    await page.getByPlaceholder('مثال: سارة الشريف').fill('أميرة مكة');
    await page.getByPlaceholder(/شاركنا تجربتك/).fill(xssComment);
    await page.getByRole('button', { name: /إرسال التقييم/ }).click();
    await expect(page.getByText(/تم استلام تقييمك بنجاح/)).toBeVisible({ timeout: 15_000 });

    await signOutFromAccount(page);

    // Verify guest CANNOT see pending review yet
    await page.goto('/product/prod_e2e_bouquet');
    await waitForStoreReady(page);
    expect(await page.getByText('أميرة مكة').count()).toBe(0);

    // 2. Employee signs in -> affiliates tab MUST be hidden; approves review
    await signInViaAccountView(page, seeded.empAcc.email, 'E2ePass123!');
    await page.goto('/?tab=admin');
    await waitForStoreReady(page);
    const reviewsTabBtn = page.getByRole('button', { name: /التقييمات والمراجعات/ });
    await expect(reviewsTabBtn).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /المسوقون|العمولات/ })).toHaveCount(0);

    await reviewsTabBtn.click();
    await expect(page.getByText('أميرة مكة')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /موافقة ونشر/ }).first().click();
    await expect(page.getByText(/تمت الموافقة على تقييم/).first()).toBeVisible({ timeout: 15_000 });

    await signOutFromAccount(page);

    // Guest now sees approved review safely escaped (script never executes)
    await page.goto('/product/prod_e2e_bouquet');
    await waitForStoreReady(page);
    await expect(page.getByText('أميرة مكة')).toBeVisible({ timeout: 15_000 });
    const xssFlag = await page.evaluate(() => (window as any).__e2eXss);
    expect(xssFlag).toBeUndefined();

    // 3. Admin views Affiliates payout tab -> middle digits of IBAN MUST be masked!
    await signInViaAccountView(page, seeded.adminAcc.email, 'E2ePass123!');
    await page.goto('/?tab=admin');
    await waitForStoreReady(page);
    const affiliatesTabBtn = page.getByRole('button', { name: /المسوقون وصناع المحتوى/ });
    await expect(affiliatesTabBtn).toBeVisible({ timeout: 20_000 });
    await affiliatesTabBtn.click();
    await page.getByRole('button', { name: /طلبات السحب والتحويلات/ }).click();
    await expect(page.getByText(/SA44/).first()).toBeVisible({ timeout: 15_000 });
    const adminBodyText = await page.locator('body').innerText();
    expect(adminBodyText).not.toContain('SA4420000009876543211234');
    expect(adminBodyText).toContain('••••');
  });

  test('5. Mobile responsive layout (390px) & Support Chat Widget interactivity', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitForStoreReady(page);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Open Support Chat Widget
    await page.getByRole('button', { name: /مساعد Flora Faten الذكي|Flora Faten Smart Assistant/i }).click();
    const chatInput = page.getByPlaceholder(/اكتب سؤالك عن المنتجات|Ask about bouquets/i);
    await expect(chatInput).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /إغلاق نافذة الدعم|Close support/i }).click();
    await expect(chatInput).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test('6. Branded loading splash, Banner, Packages route, Search, Wishlist, Compare & Owner Admin Dashboard', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Verify SSR HTML response includes official logo & loading phrase before hydration
    const ssrRes = await page.request.get('/');
    const ssrHtml = await ssrRes.text();
    expect(ssrRes.status()).toBe(200);
    expect(ssrHtml).toContain('لحظات ونفتح لك أبواب الأناقة...');
    expect(ssrHtml).toContain('/flora-faten-logo.jpg');

    await page.goto('/');
    await waitForStoreReady(page);

    // The active banner is restored on the homepage with a taller, responsive image.
    await expect(page.getByTestId('simple-storefront')).toBeVisible();
    await expect(page.getByTestId('hero-banner-slider')).toBeVisible();
    await expect(page.getByTestId('header-language-button')).toBeVisible();
    await expect(page.getByTestId('header-account-button')).toBeVisible();
    await expect(page.getByTestId('header-cart-button')).toBeVisible();
    await expect(page.getByTestId('bottom-nav-categories')).toBeVisible();
    await expect(page.getByTestId('bottom-nav-packages')).toBeVisible();
    await expect(page.getByText('أجمل باقات الورد المكية').first()).toBeVisible();
    const heroVisual = page.getByTestId('hero-banner-visual').first();
    const desktopBanner = await heroVisual.boundingBox();
    expect(desktopBanner).not.toBeNull();
    expect(desktopBanner!.height / desktopBanner!.width).toBeGreaterThanOrEqual(0.50);

    // Home must display both featured and non-featured active products.
    await expect(page.getByRole('heading', { name: 'جميع المنتجات', exact: true })).toBeVisible();
    const bouquetCard = page.getByTestId('home-product-prod_e2e_bouquet');
    await expect(bouquetCard).toBeVisible();
    await expect(page.getByTestId('home-product-prod_e2e_single')).toBeVisible();
    await expect(page.locator('#packages-section')).toBeVisible();
    const getSectionOrder = () => page.getByTestId('simple-storefront').locator(':scope > section[id]').evaluateAll(nodes => nodes.map(node => node.id));
    expect(await getSectionOrder()).toEqual(['products-section', 'packages-section']);
    await page.getByTestId('bottom-nav-packages').click();
    await expect(page.getByRole('heading', { level: 1, name: 'جميع البكجات' })).toBeVisible();
    await expect(page.getByTestId('hero-banner-slider')).toHaveCount(0);
    expect(await getSectionOrder()).toEqual(['packages-section', 'products-section']);
    await expect(page.getByTestId('home-package-pkg_e2e_1')).toBeVisible();
    await page.getByTestId('bottom-nav-home').click();
    expect(await getSectionOrder()).toEqual(['products-section', 'packages-section']);
    await expect(page.getByText('منتجات مميزة مختارة من إدارة البوتيك', { exact: false })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('home-all-products')).toBeVisible();
    const mobileBanner = await heroVisual.boundingBox();
    expect(mobileBanner).not.toBeNull();
    expect(mobileBanner!.height / mobileBanner!.width).toBeGreaterThanOrEqual(0.70);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Wishlist & Compare on the same product card, independent of catalog order.
    await bouquetCard.locator('button[aria-label="المفضلة"]').click();
    await expect(bouquetCard.locator('button[aria-label="مقارنة المنتج"]')).toHaveCount(0);
    await bouquetCard.getByRole('button', { name: /عرض وتخصيص/ }).click();
    await page.getByRole('button', { name: 'مقارنة الباقة', exact: true }).click();
    await page.getByTestId('bottom-nav-wishlist').click();
    await expect(page.getByText('باقة الجوري الوردي الملكي').first()).toBeVisible();

    // Open Compare Modal
    await page.getByRole('button', { name: /مقارنة الباقات/ }).click();
    await expect(page.getByText('مقارنة الباقات والمنتجات')).toBeVisible();
    await page.getByRole('button', { name: 'إغلاق', exact: true }).click();
    await expect(page.getByText('مقارنة الباقات والمنتجات')).toBeHidden();

    // Search header bar live suggestions
    const searchInput = page.getByTestId('header-search-input');
    await searchInput.fill('مفردة');
    await expect(page.getByTestId('header-search-suggestions').getByText('وردة جوري مفردة')).toBeVisible({ timeout: 10_000 });

    // Direct curated package route (/package/:id)
    await page.goto('/package/pkg_e2e_1');
    await waitForStoreReady(page);
    await expect(page.getByText('بكج الفخامة الملكي').first()).toBeVisible({ timeout: 15_000 });

    // Owner sign-in & full Admin Dashboard access
    await page.goto('/');
    await waitForStoreReady(page);
    await signInViaAccountView(page, seeded.ownerAcc.email, OWNER_EMULATOR_PASSWORD, true);
    await page.goto('/?tab=admin');
    await waitForStoreReady(page);
    await expect(page.getByRole('button', { name: /المسوقون وصناع المحتوى/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'إعدادات المتجر والتوصيل' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'مركز البريد الإلكتروني' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'إدارة الدعم الفني' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'الكوبونات والخصومات' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'المستخدمون والصلاحيات' })).toBeVisible();
  });
});
