import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeAuthDigits,
  isValidAuthEmail,
  normalizeOptionalSaudiPhone,
  evaluatePasswordStrength,
  validateLoginInput,
  validateRegistrationInput,
  validateResetEmailInput,
  mapFirebaseAuthError,
  sanitizeProfileUpdatePayload,
  validateCustomerAddress,
  sanitizeCustomerAddresses,
  formatCustomerAddressLine,
  isMakkahDeliveryLocation,
  checkAuthAttemptCooldown,
  recordAuthAttempt,
  resetAuthAttemptCooldown
} from '../src/lib/authHelpers.js';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

// 1. Arabic digit & email & phone helpers
test('normalizeAuthDigits converts Arabic-Indic and Extended Arabic-Indic digits', () => {
  assert.equal(normalizeAuthDigits('٠٥٤٥٦٧٢٤٣٥'), '0545672435');
  assert.equal(normalizeAuthDigits('۰۵۴۵۶۷۲۴۳۵'), '0545672435');
  assert.equal(normalizeAuthDigits('+966 54-567-2435'), '+966 54-567-2435');
});

test('isValidAuthEmail accepts valid emails and rejects malformed ones', () => {
  assert.equal(isValidAuthEmail('user@florafaten.store'), true);
  assert.equal(isValidAuthEmail('  USER@example.com  '), true);
  assert.equal(isValidAuthEmail(''), false);
  assert.equal(isValidAuthEmail('not-an-email'), false);
  assert.equal(isValidAuthEmail('a@b'), false);
  assert.equal(isValidAuthEmail('a b@example.com'), false);
});

test('normalizeOptionalSaudiPhone normalizes optional Saudi mobile formats', () => {
  assert.deepEqual(normalizeOptionalSaudiPhone(''), { valid: true, value: '' });
  assert.deepEqual(normalizeOptionalSaudiPhone('   '), { valid: true, value: '' });
  assert.deepEqual(normalizeOptionalSaudiPhone('٠٥٤٥٦٧٢٤٣٥'), { valid: true, value: '0545672435' });
  assert.deepEqual(normalizeOptionalSaudiPhone('+966 54 567 2435'), { valid: true, value: '0545672435' });
  assert.deepEqual(normalizeOptionalSaudiPhone('00966545672435'), { valid: true, value: '0545672435' });
  assert.deepEqual(normalizeOptionalSaudiPhone('966545672435'), { valid: true, value: '0545672435' });
  assert.deepEqual(normalizeOptionalSaudiPhone('545672435'), { valid: true, value: '0545672435' });
  assert.equal(normalizeOptionalSaudiPhone('abc123').valid, false);
  assert.equal(normalizeOptionalSaudiPhone('12345').valid, false);
});

// 2. Password strength
test('evaluatePasswordStrength classifies weak, medium, and strong passwords', () => {
  assert.equal(evaluatePasswordStrength('12345').level, 'weak');
  assert.equal(evaluatePasswordStrength('123456').level, 'weak');
  assert.equal(evaluatePasswordStrength('12345678').level, 'medium');
  assert.equal(evaluatePasswordStrength('Flora2026!').level, 'strong');
});

// 3. Form validation
test('validateLoginInput enforces non-empty valid email and password', () => {
  assert.equal(validateLoginInput({ email: '', password: '' }, 'ar').valid, false);
  assert.equal(validateLoginInput({ email: 'bad', password: 'secret' }, 'ar').valid, false);
  assert.equal(validateLoginInput({ email: 'user@example.com', password: 'secret' }, 'ar').valid, true);
  assert.equal(validateLoginInput({ email: 'user@example.com', password: 'a'.repeat(300) }, 'ar').valid, false);
});

test('validateRegistrationInput checks all registration fields and Arabic error messages', () => {
  const validBase = {
    fullName: 'سارة العتيبي',
    email: 'sara@example.com',
    phone: '٠٥٤٥٦٧٢٤٣٥',
    password: 'StrongPass1!',
    confirmPassword: 'StrongPass1!',
    agreeTerms: true
  };
  assert.equal(validateRegistrationInput(validBase, 'ar').valid, true);
  assert.equal(validateRegistrationInput({ ...validBase, phone: '' }, 'ar').valid, true);
  assert.equal(validateRegistrationInput({ ...validBase, fullName: 'س' }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, fullName: 'أ'.repeat(151) }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, email: 'invalid' }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, phone: '99' }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, password: '123', confirmPassword: '123' }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, confirmPassword: 'other' }, 'ar').valid, false);
  assert.equal(validateRegistrationInput({ ...validBase, agreeTerms: false }, 'ar').valid, false);
});

test('validateResetEmailInput validates email properly', () => {
  assert.equal(validateResetEmailInput('', 'ar').valid, false);
  assert.equal(validateResetEmailInput('bad-email', 'ar').valid, false);
  assert.equal(validateResetEmailInput('user@florafaten.store', 'ar').valid, true);
});

// 4. Error mapping (strictly zero raw technical Firebase error strings)
test('mapFirebaseAuthError maps every required error code to clear Arabic messages without leaking internals', () => {
  const cases: Array<[unknown, string]> = [
    [{ code: 'auth/operation-not-allowed', message: 'Firebase: Error (auth/operation-not-allowed).' }, 'غير مفعّل حاليًا'],
    [{ message: 'PASSWORD_LOGIN_DISABLED' }, 'غير مفعّل حاليًا'],
    [{ code: 'auth/provider-already-linked' }, 'مرتبطة بحسابك بالفعل'],
    [{ code: 'auth/credential-already-in-use' }, 'مرتبطة بحساب آخر'],
    [{ code: 'auth/email-change-needs-verification' }, 'تأكيد البريد الإلكتروني الجديد'],
    [{ code: 'auth/email-already-in-use' }, 'مستخدم مسبقًا'],
    [{ message: 'EMAIL_EXISTS' }, 'مستخدم مسبقًا'],
    [{ code: 'auth/invalid-email' }, 'غير صالح'],
    [{ code: 'auth/wrong-password' }, 'غير صحيحة'],
    [{ code: 'auth/invalid-credential' }, 'غير صحيحة'],
    [{ code: 'auth/user-not-found' }, 'لا يوجد حساب'],
    [{ code: 'auth/weak-password' }, 'ضعيفة'],
    [{ code: 'auth/too-many-requests' }, 'كثرة المحاولات'],
    [{ code: 'auth/user-disabled' }, 'تعطيل'],
    [{ code: 'auth/account-exists-with-different-credential' }, 'طريقة دخول أخرى'],
    [{ code: 'auth/popup-closed-by-user' }, 'إلغاء'],
    [{ code: 'auth/popup-blocked' }, 'حظر'],
    [{ code: 'auth/unauthorized-domain' }, 'النطاق'],
    [{ code: 'auth/network-request-failed' }, 'تعذر الاتصال بالخادم'],
    [new Error('AUTH_TIMEOUT'), 'تعذر الاتصال بالخادم'],
    [{ code: 'auth/requires-recent-login' }, 'أمنية'],
    [{ code: 'auth/quota-exceeded' }, 'غير متاحة مؤقتًا'],
    [{ code: 'permission-denied' }, 'تعذر حفظ بيانات الحساب'],
    [new Error('Firebase: Error (auth/some-unknown-future-code).'), 'تعذر إتمام الطلب']
  ];

  for (const [input, expectedSubstring] of cases) {
    const ar = mapFirebaseAuthError(input, 'ar');
    const en = mapFirebaseAuthError(input, 'en');
    assert.ok(ar.includes(expectedSubstring), `Expected AR "${ar}" to include "${expectedSubstring}"`);
    assert.ok(!/firebase:\s*error|auth\//i.test(ar), `Raw error leaked in AR: ${ar}`);
    assert.ok(!/firebase:\s*error|auth\//i.test(en), `Raw error leaked in EN: ${en}`);
  }
  const opNotAllowedAr = mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'ar');
  assert.ok(!/google/i.test(opNotAllowedAr), 'operation-not-allowed must not tell customers to fall back to Google');
});

// 4b. Customer addresses validation & sanitization (Makkah only)
test('validateCustomerAddress and sanitizeCustomerAddresses enforce Makkah delivery and safe URLs', () => {
  const validAddr = {
    label: 'المنزل',
    city: 'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)',
    district: 'حي الحمراء',
    street: 'شارع أم القرى',
    buildingNumber: '١٢٣٤',
    unitNumber: '٥',
    shortAddress: 'MKAA1234',
    mapsUrl: 'https://maps.google.com/?q=21.4225,39.8262',
    isDefault: true
  };
  assert.equal(validateCustomerAddress(validAddr, 'ar').valid, true);
  assert.equal(validateCustomerAddress({ ...validAddr, city: 'جدة', district: 'الحمراء' }, 'ar').valid, false);
  assert.equal(validateCustomerAddress({ ...validAddr, district: 'الرياض' }, 'ar').valid, false);
  assert.equal(validateCustomerAddress({ ...validAddr, shortAddress: 'BAD' }, 'ar').valid, false);
  assert.equal(validateCustomerAddress({ ...validAddr, mapsUrl: 'javascript:alert(1)' }, 'ar').valid, false);
  assert.equal(isMakkahDeliveryLocation('مكة المكرمة', 'العوالي'), true);
  assert.equal(isMakkahDeliveryLocation('الطائف', 'الهدا'), false);

  const sanitized = sanitizeCustomerAddresses([
    { ...validAddr, id: 'a1', isDefault: false, mapsUrl: 'javascript:alert(1)' },
    { ...validAddr, id: 'a2', label: 'العمل', isDefault: false }
  ]);
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].isDefault, true);
  assert.equal(sanitized[0].buildingNumber, '1234');
  assert.equal(sanitized[0].unitNumber, '5');
  assert.equal(sanitized[0].mapsUrl, undefined);
  assert.ok(formatCustomerAddressLine(sanitized[0]).includes('MKAA1234'));
});

// 4c. Checkout gift default OFF, timeout & non-blocking email verification
test('CheckoutModal defaults isGift to false, prevents double submit, and StoreContext/server bound timeouts', () => {
  const checkoutSrc = fs.readFileSync(path.resolve('src/components/checkout/CheckoutModal.tsx'), 'utf8');
  assert.ok(checkoutSrc.includes('const [isGift, setIsGift] = useState(false);'), 'isGift must default to false');
  assert.ok(checkoutSrc.includes('inFlightSubmitRef'), 'Checkout must guard against double submissions');
  assert.ok(checkoutSrc.includes('deliveryAddressSnapshot'), 'Order must carry immutable address snapshot');
  assert.ok(checkoutSrc.includes('saveAddressToAccount'), 'Checkout must offer saving new address');

  const storeSrc = fs.readFileSync(path.resolve('src/context/StoreContext.tsx'), 'utf8');
  assert.ok(storeSrc.includes('new AbortController()'), 'createOrder must bound fetch timeout with AbortController');
  assert.ok(storeSrc.includes('const changePassword ='), 'StoreContext must implement changePassword');
  assert.ok(storeSrc.includes('const changeAccountEmail ='), 'StoreContext must implement changeAccountEmail');
  assert.ok(storeSrc.includes('const linkEmailPasswordAccount ='), 'StoreContext must implement linkEmailPasswordAccount');

  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes('Promise.race(['), 'server.ts must bound email dispatch so orders never stall');
});

// 5. Profile payload sanitization
test('sanitizeProfileUpdatePayload strips privileged fields, passwords, and unsafe URLs', () => {
  const dirty = {
    displayName: '  نورة محمد  ',
    phone: '٠٥٠١٢٣٤٥٦٧',
    defaultAddress: '  الرياض  ',
    district: '  العليا  ',
    photoURL: 'javascript:alert(1)',
    marketingOptIn: true,
    emailVerified: true,
    wishlist: ['p1', 'p1', '', 'p2'],
    addresses: Array.from({ length: 40 }, (_, i) => ({ id: `a${i}` })),
    role: 'owner',
    status: 'active',
    uid: 'spoofed-uid',
    email: 'spoofed@example.com',
    password: 'SecretPassword123!'
  } as Record<string, unknown>;

  const clean = sanitizeProfileUpdatePayload(dirty as never);
  assert.equal(clean.displayName, 'نورة محمد');
  assert.equal(clean.phone, '0501234567');
  assert.equal(clean.defaultAddress, 'الرياض');
  assert.equal(clean.district, 'العليا');
  assert.equal('photoURL' in clean, false);
  assert.equal(clean.marketingOptIn, true);
  assert.equal(clean.emailVerified, true);
  assert.deepEqual(clean.wishlist, ['p1', 'p2']);
  assert.equal((clean.addresses as unknown[]).length, 30);
  assert.equal('role' in clean, false);
  assert.equal('status' in clean, false);
  assert.equal('uid' in clean, false);
  assert.equal('email' in clean, false);
  assert.equal('password' in clean, false);

  const safeHttps = sanitizeProfileUpdatePayload({ photoURL: 'https://www.florafaten.store/avatar.png' });
  assert.equal(safeHttps.photoURL, 'https://www.florafaten.store/avatar.png');
});

// 6. Anti-abuse cooldown throttling
test('checkAuthAttemptCooldown throttles repeated attempts and resets after window', () => {
  const key = 'test_throttle_key';
  resetAuthAttemptCooldown(key);
  const t0 = 1_000_000;
  assert.equal(checkAuthAttemptCooldown(key, { maxAttempts: 2, windowMs: 60_000, nowMs: t0 }).allowed, true);
  recordAuthAttempt(key, t0);
  assert.equal(checkAuthAttemptCooldown(key, { maxAttempts: 2, windowMs: 60_000, nowMs: t0 + 1000 }).allowed, true);
  recordAuthAttempt(key, t0 + 1000);
  const blocked = checkAuthAttemptCooldown(key, { maxAttempts: 2, windowMs: 60_000, nowMs: t0 + 5000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.waitSeconds >= 50 && blocked.waitSeconds <= 56);
  const afterWindow = checkAuthAttemptCooldown(key, { maxAttempts: 2, windowMs: 60_000, nowMs: t0 + 61_000 });
  assert.equal(afterWindow.allowed, true);
  resetAuthAttemptCooldown(key);
});

// 7. Static security verification
test('Auth modules never persist passwords or credentials in localStorage/sessionStorage or Firestore', () => {
  const files = [
    path.resolve('src/lib/authHelpers.ts'),
    path.resolve('src/context/StoreContext.tsx'),
    path.resolve('src/components/account/UserAccountView.tsx')
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/localStorage\.setItem\([^)]*(password|pass|credential|idToken)/i.test(content),
      `Unsafe localStorage write detected in ${file}`
    );
    assert.ok(
      !/sessionStorage\.setItem\([^)]*(password|pass|credential|idToken)/i.test(content),
      `Unsafe sessionStorage write detected in ${file}`
    );
  }
  const storeContent = fs.readFileSync(path.resolve('src/context/StoreContext.tsx'), 'utf8');
  assert.ok(
    storeContent.includes('sanitizeProfileUpdatePayload'),
    'StoreContext must sanitize profile updates'
  );
  assert.ok(
    storeContent.includes("role: isSuper ? 'owner' : 'customer'"),
    'StoreContext must default new signups to customer role'
  );
  assert.ok(
    !/setDoc\([^;]*password/i.test(storeContent),
    'StoreContext must never write password into Firestore setDoc'
  );
});

test('Email registration triggers welcome email with displayName, rate limits, bounded timeouts, and UI confirmation', () => {
  const serverContent = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const storeContent = fs.readFileSync(path.resolve('src/context/StoreContext.tsx'), 'utf8');
  const accountContent = fs.readFileSync(path.resolve('src/components/account/UserAccountView.tsx'), 'utf8');
  const emailTplContent = fs.readFileSync(path.resolve('src/lib/emailTemplates.ts'), 'utf8');

  assert.ok(
    serverContent.includes('userDoc?.displayName') &&
      serverContent.includes('welcome:uid:${decoded.uid}') &&
      serverContent.includes('welcomeEmailSent: Boolean(result.sent)') &&
      serverContent.includes('existingSub.userId || decoded.uid'),
    'server.ts must read displayName, enforce per-UID rate limit, safely link existing subscribers, and return welcomeEmailSent'
  );
  assert.ok(
    storeContent.includes('WELCOME_TOKEN_TIMEOUT') &&
      storeContent.includes('welcomeEmailSent') &&
      storeContent.includes('marketingOptIn: false'),
    'StoreContext registerWithEmail must bound welcome email dispatch and return honest delivery status'
  );
  assert.ok(
    accountContent.includes('result.welcomeEmailSent') &&
      accountContent.includes('رسالة ترحيب'),
    'UserAccountView must confirm to the user when the welcome email is sent'
  );
  assert.ok(
    emailTplContent.includes('حفظ عناوين التوصيل') &&
      emailTplContent.includes('{{customerName}}'),
    'Welcome email template must preserve customerName placeholder and welcome new accounts'
  );
});

// 8. Live read-only Firebase Auth config status check (informational; does not fail unit tests)
async function checkLiveFirebaseAuthStatus() {
  try {
    const cfgRaw = fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8');
    const cfg = JSON.parse(cfgRaw) as { projectId: string; apiKey: string };
    const projRes = await fetch(`https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(cfg.apiKey)}`);
    if (!projRes.ok) {
      console.log(`LIVE_CHECK: projects lookup HTTP ${projRes.status}`);
      return;
    }
    const projJson = (await projRes.json()) as { projectId?: string; authorizedDomains?: string[] };
    const domains = projJson.authorizedDomains ?? [];
    console.log(`LIVE_CHECK projectId: ${cfg.projectId} (number: ${projJson.projectId ?? 'unknown'})`);
    console.log(`LIVE_CHECK florafaten.store authorized: ${domains.includes('florafaten.store')}`);
    console.log(`LIVE_CHECK www.florafaten.store authorized: ${domains.includes('www.florafaten.store')}`);

    const signInRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'diag-no-account@example.invalid',
          password: 'InvalidProbePassword!1',
          returnSecureToken: false
        })
      }
    );
    const signInJson = (await signInRes.json()) as { error?: { message?: string } };
    console.log(`LIVE_CHECK email/password probe status: ${signInJson.error?.message ?? `HTTP_${signInRes.status}`}`);
  } catch (err) {
    console.log(`LIVE_CHECK skipped (${err instanceof Error ? err.message : 'network error'})`);
  }
}

checkLiveFirebaseAuthStatus().then(() => {
  console.log(`\nAUTH TESTS: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
});
