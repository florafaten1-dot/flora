/**
 * Deterministic Bilingual AR/EN & Free-Tier Gemini Translation Test Suite
 * Runs offline using injectable translatorFn — zero external API calls or production writes.
 *
 * Run: npx tsx scripts/test-translation.ts
 */
import assert from 'node:assert/strict';
import {
  applyTranslationsToRecord,
  computeTextHash,
  extractNumbers,
  extractTranslatableFields,
  FREE_TIER_TRANSLATION_MODELS,
  hasArabicCharacters,
  sanitizeTranslatedText,
  translateEntityRecord,
  type TranslationErrorInfo
} from '../src/lib/serverTranslation';
import {
  buildLocalizedPathname,
  extractLanguageFromPath,
  formatCurrencyLabel,
  getTranslationStatusBadgeAr,
  pickLocalized
} from '../src/lib/i18nHelpers';
import {
  getPermanentPackageUrl,
  getPermanentProductUrl,
  parseDirectItemRoute
} from '../src/lib/shareLinks';
import { getOrderStatusLabel } from '../src/lib/deliveryEstimate';
import { buildBannerCreatePayload, buildBannerUpdatePayload } from '../src/lib/bannerUtils';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${name}: ${err?.message || err}`);
    failed++;
  }
}

async function run() {
  console.log('\n=== Flora Faten Bilingual & AI Translation Test Suite ===\n');

  await test('Free-tier models list contains ONLY allowed free-tier models', () => {
    assert.deepEqual([...FREE_TIER_TRANSLATION_MODELS], ['gemini-helium', 'gemini-3.5-flash-lite']);
    for (const m of FREE_TIER_TRANSLATION_MODELS) {
      assert.ok(!/pro|ultra|argon/i.test(m), `Unexpected paid/pro model: ${m}`);
    }
  });

  await test('Arabic detection & number extraction handle Eastern Arabic digits', () => {
    assert.equal(hasArabicCharacters('بوكيه ورد'), true);
    assert.equal(hasArabicCharacters('Flora Faten'), false);
    assert.deepEqual(extractNumbers('باقة ٢٥ وردة بسعر 150 ر.س'), ['25', '150']);
  });

  await test('sanitizeTranslatedText strips stray quotes, preserves brand & clamps length', () => {
    const out = sanitizeTranslatedText('باقة Flora Faten 25 وردة', '"Flora Faten 25-Rose Bouquet"', 120);
    assert.equal(out, 'Flora Faten 25-Rose Bouquet');

    const clamped = sanitizeTranslatedText('وصف طويل جداً', 'A'.repeat(200), 50);
    assert.ok(clamped.length <= 50, `Expected <= 50 chars, got ${clamped.length}`);
  });

  await test('extractTranslatableFields extracts ONLY allowlisted catalog fields & ZERO PII', () => {
    const dirtyProduct = {
      id: 'prod_1',
      name: 'باقة جوري وردي فاخر',
      description: 'تنسيق أنيق يحتوي على 20 وردة طبيعية في مكة المكرمة',
      categoryName: 'باقات ورد',
      price: 250,
      stock: 10,
      sku: 'FF-250',
      customerPhone: '0551234567',
      customerEmail: 'secret@example.com',
      deliveryAddress: 'حي العزيزية مكة',
      colors: [{ id: 'c1', name: 'وردي ناعم', hex: '#E7A0B4', stock: 5 }],
      sizes: [{ id: 's1', name: 'كبير', capacity: '20 وردة', priceDelta: 50 }],
      addons: [{ id: 'a1', name: 'شوكولاتة بلجيكية', price: 45 }]
    };

    const entries = extractTranslatableFields('product', dirtyProduct);
    const keys = entries.map((e) => e.logicalKey);
    assert.ok(keys.includes('name'));
    assert.ok(keys.includes('description'));
    assert.ok(keys.includes('categoryName'));
    assert.ok(keys.includes('colors.c1.name'));
    assert.ok(keys.includes('sizes.s1.name'));
    assert.ok(keys.includes('sizes.s1.capacity'));
    assert.ok(keys.includes('addons.a1.name'));

    // Ensure ZERO PII or pricing/stock fields ever enter translation payload
    const joined = JSON.stringify(entries);
    assert.ok(!joined.includes('0551234567'));
    assert.ok(!joined.includes('secret@example.com'));
    assert.ok(!joined.includes('العزيزية'));
    assert.ok(!joined.includes('FF-250'));
    assert.ok(!keys.includes('price'));
    assert.ok(!keys.includes('stock'));
  });

  await test('translateEntityRecord translates initial product without altering price, stock, ID, or images', async () => {
    const product = {
      id: 'prod_initial_1',
      name: 'بوكيه ساتان لؤلؤي 101',
      description: 'هدية فاخرة تدوم طويلاً من فلورا فاتن',
      categoryName: 'ورد ساتان',
      price: 199,
      stock: 7,
      image: 'https://example.com/rose.jpg',
      colors: [{ id: 'c1', name: 'أبيض لؤلؤي', hex: '#FFFFFF', stock: 7 }]
    };

    let callCount = 0;
    const res = await translateEntityRecord({
      entityType: 'product',
      entityId: product.id,
      record: product,
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async (items) => {
        callCount++;
        const translations: Record<string, string> = {};
        for (const it of items) {
          translations[it.key] = `EN(${it.text})`;
        }
        return { model: 'gemini-helium', translations };
      }
    });

    assert.equal(callCount, 1);
    assert.equal(res.status, 'translated');
    assert.equal(res.model, 'gemini-helium');
    assert.equal(res.patch.nameEn, 'EN(بوكيه ساتان لؤلؤي 101)');
    assert.equal(res.patch.descriptionEn, 'EN(هدية فاخرة تدوم طويلاً من Flora Faten)');
    assert.equal(res.patch.categoryNameEn, 'EN(ورد ساتان)');
    assert.equal(res.patch.colors[0].nameEn, 'EN(أبيض لؤلؤي)');
    // Verify shared non-translatable business fields are NOT overwritten in patch
    assert.equal('price' in res.patch, false);
    assert.equal('stock' in res.patch, false);
    assert.equal('image' in res.patch, false);
    assert.equal('id' in res.patch, false);
  });

  await test('translateEntityRecord skips unchanged fields on re-save (zero Gemini calls)', async () => {
    const product = {
      id: 'prod_unchanged_1',
      name: 'باقة نرجس فريدة',
      description: 'رائحة زكية وألوان هادئة',
      nameEn: 'Unique Narcissus Bouquet',
      descriptionEn: 'Soft colors and fresh scent',
      translationMeta: {
        status: 'translated' as const,
        fieldHashes: {
          name: computeTextHash('باقة نرجس فريدة'),
          description: computeTextHash('رائحة زكية وألوان هادئة')
        }
      }
    };

    let callCount = 0;
    const res = await translateEntityRecord({
      entityType: 'product',
      entityId: product.id,
      record: product,
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async () => {
        callCount++;
        return { model: 'gemini-helium', translations: {} };
      }
    });

    assert.equal(callCount, 0, 'Unchanged record must NOT call Gemini API');
    assert.equal(res.status, 'translated');
    assert.ok(res.skippedUnchangedFields.includes('name'));
    assert.ok(res.skippedUnchangedFields.includes('description'));
  });

  await test('translateEntityRecord performs diff-only re-translation when only description changes', async () => {
    const product = {
      id: 'prod_diff_1',
      name: 'باقة ياسمين مكة',
      description: 'وصف محدث جديد للتنسيق الفاخر',
      nameEn: 'Makkah Jasmine Bouquet',
      descriptionEn: 'Old Description',
      translationMeta: {
        status: 'translated' as const,
        fieldHashes: {
          name: computeTextHash('باقة ياسمين مكة'),
          description: computeTextHash('وصف قديم مختلف')
        }
      }
    };

    const requestedKeys: string[] = [];
    const res = await translateEntityRecord({
      entityType: 'product',
      entityId: product.id,
      record: product,
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async (items) => {
        requestedKeys.push(...items.map((i) => i.key));
        return {
          model: 'gemini-helium',
          translations: { description: 'Updated luxury arrangement description' }
        };
      }
    });

    assert.deepEqual(requestedKeys, ['description']);
    assert.equal(res.patch.descriptionEn, 'Updated luxury arrangement description');
    assert.equal(res.patch.nameEn, undefined);
  });

  await test('translateEntityRecord protects manualOverrides unless forceOverwriteManual is true', async () => {
    const product = {
      id: 'prod_manual_1',
      name: 'بوكيه تخرج ملكي',
      description: 'وصف جديد لتنسيق التخرج',
      nameEn: 'Custom Hand-Edited Graduation Bouquet',
      descriptionEn: 'Old Grad Desc',
      translationMeta: {
        status: 'translated' as const,
        manualOverrides: ['name'],
        fieldHashes: {
          name: computeTextHash('اسم سابق'),
          description: computeTextHash('وصف سابق')
        }
      }
    };

    const resProtected = await translateEntityRecord({
      entityType: 'product',
      entityId: product.id,
      record: product,
      forceRetranslate: true,
      forceOverwriteManual: false,
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async (items) => {
        const translations: Record<string, string> = {};
        for (const it of items) translations[it.key] = `AUTO_${it.key}`;
        return { model: 'gemini-helium', translations };
      }
    });

    assert.ok(resProtected.skippedManualFields.includes('name'));
    assert.equal(resProtected.patch.nameEn, undefined);
    assert.equal(resProtected.patch.descriptionEn, 'AUTO_description');

    const resOverride = await translateEntityRecord({
      entityType: 'product',
      entityId: product.id,
      record: product,
      forceRetranslate: true,
      forceOverwriteManual: true,
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async (items) => {
        const translations: Record<string, string> = {};
        for (const it of items) translations[it.key] = `FORCED_${it.key}`;
        return { model: 'gemini-helium', translations };
      }
    });

    assert.equal(resOverride.patch.nameEn, 'FORCED_name');
  });

  await test('translateEntityRecord reuses memory cache for identical Arabic strings', async () => {
    const uniqueText = 'وصف فريد لاختبار الذاكرة المؤقتة ١٢٣٤٥';
    let llmCalls = 0;

    const first = await translateEntityRecord({
      entityType: 'category',
      entityId: 'cat_cache_1',
      record: { name: 'تصنيف خاص 9901', description: uniqueText },
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async (items) => {
        llmCalls++;
        const translations: Record<string, string> = {};
        for (const it of items) translations[it.key] = `Cached EN for ${it.key} (${it.text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))})`;
        return { model: 'gemini-helium', translations };
      }
    });
    assert.equal(llmCalls, 1);
    assert.equal(first.status, 'translated');

    const second = await translateEntityRecord({
      entityType: 'category',
      entityId: 'cat_cache_2',
      record: { name: 'تصنيف خاص 9901', description: uniqueText },
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async () => {
        llmCalls++;
        return { model: 'gemini-helium', translations: {} };
      }
    });
    assert.equal(llmCalls, 1, 'Identical text must hit memory cache with zero additional Gemini calls');
    assert.equal(second.cachedFields.length, 2);
  });

  await test('translateEntityRecord fails gracefully without throwing or wiping Arabic content', async () => {
    const res = await translateEntityRecord({
      entityType: 'occasion',
      entityId: 'occ_fail_1',
      record: { name: 'مناسبة فريدة للفشل 88441', description: 'وصف اختبار فشل غير مكرر 88441' },
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async () => {
        throw new Error('Network timeout simulated');
      }
    });

    assert.equal(res.status, 'failed');
    assert.equal(res.deferred, false);
    assert.ok(res.error && res.error.includes('Network timeout simulated'));
    assert.equal('name' in res.patch, false);
  });

  await test('translateEntityRecord marks 429 RESOURCE_EXHAUSTED as deferred (quota pause)', async () => {
    const res = await translateEntityRecord({
      entityType: 'banner',
      entityId: 'banner_429_1',
      record: { title: 'عنوان بنر لاختبار الحصة المجانية 77321', altText: 'نص بديل فريد 77321' },
      persist: false,
      skipQuotaCheck: true,
      translatorFn: async () => {
        const err = new Error('RESOURCE_EXHAUSTED: Free tier quota exceeded') as TranslationErrorInfo;
        err.status = 429;
        err.isQuotaExhausted = true;
        throw err;
      }
    });

    assert.equal(res.status, 'deferred');
    assert.equal(res.deferred, true);
  });

  await test('applyTranslationsToRecord maps nested settings & announcement messages cleanly', () => {
    const patch = applyTranslationsToRecord(
      'settings',
      {
        tagline: 'أرقى الورود',
        announcementSettings: {
          messages: [{ id: 'm1', text: 'توصيل مجاني', badge: 'جديد', linkText: 'تسوق' }]
        },
        supportSettings: {
          deliveryScopeText: 'مكة فقط'
        }
      },
      {
        tagline: 'Finest Roses',
        'announcementSettings.messages.m1.text': 'Free Delivery',
        'announcementSettings.messages.m1.badge': 'New',
        'announcementSettings.messages.m1.linkText': 'Shop',
        'supportSettings.deliveryScopeText': 'Makkah only'
      }
    );

    assert.equal(patch.taglineEn, 'Finest Roses');
    assert.equal(patch.announcementSettings.messages[0].textEn, 'Free Delivery');
    assert.equal(patch.announcementSettings.messages[0].badgeEn, 'New');
    assert.equal(patch.supportSettings.deliveryScopeTextEn, 'Makkah only');
  });

  await test('i18nHelpers, localized routing, share links, and order status labels work accurately', () => {
    assert.equal(pickLocalized('ar', 'عربي', 'English'), 'عربي');
    assert.equal(pickLocalized('en', 'عربي', 'English'), 'English');
    assert.equal(pickLocalized('en', 'عربي', ''), 'عربي');
    assert.equal(formatCurrencyLabel(250, 'ar'), '250 ر.س');
    assert.equal(formatCurrencyLabel(250, 'en'), '250 SAR');

    assert.deepEqual(extractLanguageFromPath('/en/product/abc'), { lang: 'en', strippedPath: '/product/abc' });
    assert.deepEqual(extractLanguageFromPath('/ar/package/xyz'), { lang: 'ar', strippedPath: '/package/xyz' });
    assert.deepEqual(extractLanguageFromPath('/product/abc'), { lang: null, strippedPath: '/product/abc' });

    assert.equal(buildLocalizedPathname('/product/abc', 'en'), '/en/product/abc');
    assert.equal(buildLocalizedPathname('/', 'en'), '/en');
    assert.equal(buildLocalizedPathname('/admin', 'en'), '/admin');
    assert.equal(buildLocalizedPathname('/api/orders/create', 'en'), '/api/orders/create');

    assert.equal(getPermanentProductUrl('prod_1', 'https://www.florafaten.store', undefined, 'en'), 'https://www.florafaten.store/en/product/prod_1');
    assert.equal(getPermanentPackageUrl('pkg_1', 'https://www.florafaten.store', undefined, 'ar'), 'https://www.florafaten.store/package/pkg_1');

    assert.deepEqual(parseDirectItemRoute('/en/product/prod_1', ''), { type: 'product', id: 'prod_1' });
    assert.deepEqual(parseDirectItemRoute('/ar/package/pkg_1', ''), { type: 'package', id: 'pkg_1' });

    assert.equal(getOrderStatusLabel('new', 'ar'), 'طلب جديد قيد المراجعة');
    assert.equal(getOrderStatusLabel('new', 'en'), 'New Order Under Review');
    assert.equal(getOrderStatusLabel('out_for_delivery', 'en'), 'Out for Delivery');
    assert.equal(getTranslationStatusBadgeAr({ status: 'translated' }).label, 'تمت الترجمة');
    assert.equal(getTranslationStatusBadgeAr({ status: 'deferred' }).tone, 'warning');
  });

  await test('bannerUtils preserves *En fields and translationMeta on create & update', () => {
    const created = buildBannerCreatePayload(
      {
        title: 'عرض الربيع',
        titleEn: 'Spring Offer',
        subtitle: 'توصيل في مكة',
        subtitleEn: 'Delivery in Makkah',
        imageUrl: 'https://example.com/banner.jpg',
        altText: 'بنر الربيع',
        altTextEn: 'Spring Banner',
        linkType: 'none',
        isActive: true,
        order: 1,
        objectFit: 'cover',
        translationMeta: { status: 'translated', model: 'gemini-helium' }
      },
      { id: 'b1', defaultOrder: 1 }
    );
    assert.equal(created.bannerState.titleEn, 'Spring Offer');
    assert.equal(created.firestoreData.translationMeta && (created.firestoreData.translationMeta as any).status, 'translated');

    const updated = buildBannerUpdatePayload(
      {
        titleEn: 'Updated Spring Offer',
        translationMeta: { status: 'translated', manualOverrides: ['title'] }
      },
      { deleteFieldSentinel: () => '__DELETE__', existingBanner: created.bannerState }
    );
    assert.equal(updated.firestoreUpdate.titleEn, 'Updated Spring Offer');
    assert.deepEqual((updated.firestoreUpdate.translationMeta as any).manualOverrides, ['title']);
  });

  console.log(`\n=== Translation Tests Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

void run();
