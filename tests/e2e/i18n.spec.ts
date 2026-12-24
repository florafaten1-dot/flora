import { test, expect } from '@playwright/test';
import {
  getFirestoreEmulatorHost,
  setFirestoreDocServer
} from '../../src/lib/serverFirestoreAdmin';

const OWNER_CTX = { preferServiceAccount: true };

async function seedBilingualProduct() {
  if (!getFirestoreEmulatorHost()) {
    throw new Error('FIRESTORE_EMULATOR_HOST must be set for Playwright i18n E2E tests.');
  }
  const nowIso = new Date().toISOString();
  await setFirestoreDocServer(
    'products',
    'prod-i18n-rose',
    {
      id: 'prod-i18n-rose',
      name: 'باقة جوري مكة الملكية',
      nameEn: 'Royal Makkah Rose Bouquet',
      description: 'تنسيق ورد طبيعي فاخر بمكة المكرمة',
      descriptionEn: 'Luxury fresh rose arrangement handcrafted in Makkah',
      category: 'bouquets',
      categoryName: 'باقات ورد',
      categoryNameEn: 'Rose Bouquets',
      price: 220,
      stock: 9,
      image: '',
      flowerType: 'natural',
      isActive: true,
      featured: true,
      isBestSeller: true,
      colors: [
        { id: 'c_pink', name: 'وردي', nameEn: 'Pink', hex: '#E7A0B4', stock: 9, isActive: true }
      ],
      sizes: [
        { id: 's_std', name: 'كلاسيكي', nameEn: 'Classic', capacity: '15 وردة', capacityEn: '15 Roses', priceDelta: 0 }
      ],
      addons: [
        { id: 'a_choc', name: 'شوكولاتة بلجيكية', nameEn: 'Belgian Chocolate', price: 40, icon: '🍫' }
      ],
      translationMeta: { status: 'translated', model: 'gemini-helium' },
      createdAt: nowIso,
      updatedAt: nowIso
    },
    OWNER_CTX
  );
  await setFirestoreDocServer(
    'storeSettings',
    'general',
    {
      storeName: 'Flora Faten | فلورا فاتن',
      storeNameEn: 'Flora Faten',
      tagline: 'أرقى باقات الورد والهدايا بمكة المكرمة',
      taglineEn: 'Luxury flowers & bespoke gifts in Makkah',
      minOrderAmount: 20,
      deliveryFeeDefault: 20,
      freeDeliveryThreshold: 300,
      taxNumber: '310000000000003',
      whatsapp: '0545672435',
      phone: '0545672435',
      email: 'support@mail.florafaten.store',
      address: 'مكة المكرمة - حي الحمراء',
      addressEn: 'Al-Hamra District, Makkah Al-Mukarramah',
      updatedAt: nowIso
    },
    OWNER_CTX
  );
}

test.describe('Bilingual AR/EN Storefront E2E', () => {
  test.beforeAll(async () => {
    await seedBilingualProduct();
  });

  test.afterAll(async () => {
    try {
      const host = getFirestoreEmulatorHost();
      if (!host) return;
      const { getFirestoreRestBase } = await import('../../src/lib/serverFirestoreAdmin');
      await fetch(`${getFirestoreRestBase()}/products/prod-i18n-rose`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer owner' }
      });
    } catch {
      // ignore cleanup errors
    }
  });

  test('switches AR -> EN without reload, preserves RTL/LTR, persists on reload, and keeps prices identical', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Default must be Arabic RTL
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('باقة جوري مكة الملكية').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('220').first()).toBeVisible();

    // Verify no full page reload on language toggle
    await page.evaluate(() => {
      (window as any).__noReloadMarker = 'alive-before-switch';
    });

    await page.getByTestId('header-menu-button').click();
    await page.getByTestId('drawer-language-button').click();
    await page.getByRole('button', { name: 'Close menu' }).click();

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    const marker = await page.evaluate(() => (window as any).__noReloadMarker);
    expect(marker).toBe('alive-before-switch');

    // English product name & identical price (220 SAR)
    await expect(page.getByText('Royal Makkah Rose Bouquet').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('220').first()).toBeVisible();

    // Persists after full reload
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByText('Royal Makkah Rose Bouquet').first()).toBeVisible({ timeout: 20000 });
  });

  test('/en route renders LTR with hreflang tags and localized product details page', async ({ page }) => {
    await page.goto('/en/product/prod-i18n-rose', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByText('Royal Makkah Rose Bouquet').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Luxury fresh rose arrangement handcrafted in Makkah').first()).toBeVisible();
    await expect(page.getByText('15 Roses').first()).toBeVisible();
    await expect(page.getByText('Belgian Chocolate').first()).toBeVisible();

    // Verify bilingual hreflang links exist
    const hreflangAr = await page.locator('link[rel="alternate"][hreflang="ar"]').getAttribute('href');
    const hreflangEn = await page.locator('link[rel="alternate"][hreflang="en"]').getAttribute('href');
    expect(hreflangAr).toContain('/product/prod-i18n-rose');
    expect(hreflangEn).toContain('/en/product/prod-i18n-rose');
  });

  test('translation admin endpoints reject unauthenticated guests with 401', async ({ request }) => {
    const statusRes = await request.get('/api/admin/translate/status');
    expect([401, 403]).toContain(statusRes.status());

    const entityRes = await request.post('/api/admin/translate/entity', {
      data: { entityType: 'product', entityId: 'prod-i18n-rose' }
    });
    expect([401, 403]).toContain(entityRes.status());

    const batchRes = await request.post('/api/admin/translate/batch/start', {
      data: {}
    });
    expect([401, 403]).toContain(batchRes.status());
  });
});
