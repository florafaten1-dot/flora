import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createGoogleReviewPayload,
  displayGoogleReviewOnce,
  isGoogleReviewsStoreOrigin,
  isGoogleReviewEmail,
  loadGoogleReviewRenderer
} from '../src/lib/googleCustomerReviews.ts';

// All test values are synthetic; the Google API is mocked. No network requests.
const order = {
  id: 'test-order-only',
  orderNumber: 'TEST-001',
  customerEmail: 'buyer@example.invalid',
  deliveryDate: '2026-12-28',
  deliveryCity: 'مكة المكرمة',
  customerPhone: 'not-shared',
  deliveryAddress: 'not-shared',
  recipientName: 'not-shared',
  giftCardMessage: 'not-shared'
};
const expected = {
  merchant_id: 5941480794,
  order_id: 'test-order-only',
  email: 'buyer@example.invalid',
  delivery_country: 'SA',
  estimated_delivery_date: '2026-12-28'
};

test('uses only required fields from persisted confirmation, no recipient/phone/address', () => {
  assert.deepEqual(createGoogleReviewPayload(order), expected);
});
test('rejects incomplete, foreign-destination and invalid-date orders', () => {
  for (const patch of [
    { id: '' }, { orderNumber: '' }, { customerEmail: '' },
    { customerEmail: 'invalid' }, { deliveryDate: '2026-02-30' },
    { deliveryDate: '2026-1-01' }, { deliveryDate: 'bad' },
    { deliveryCity: 'جدة' }
  ]) assert.equal(createGoogleReviewPayload({ ...order, ...patch }), null);
});
test('optional email is only used when explicitly provided; no fabricated address', () => {
  assert.equal(createGoogleReviewPayload({ ...order, customerEmail: '' }), null);
  assert.deepEqual(createGoogleReviewPayload({ ...order, customerEmail: '' }, ' guest@example.invalid '), {
    ...expected, email: 'guest@example.invalid'
  });
  assert.equal(isGoogleReviewEmail('a@b'), false);
});
test('restricts integration to HTTPS on verified storefront domains', () => {
  assert.equal(isGoogleReviewsStoreOrigin({ protocol: 'https:', hostname: 'www.florafaten.store' }), true);
  assert.equal(isGoogleReviewsStoreOrigin({ protocol: 'https:', hostname: 'florafaten.store' }), true);
  for (const hostname of ['localhost', 'flora-preview.vercel.app', 'florafaten.store.example.invalid']) {
    assert.equal(isGoogleReviewsStoreOrigin({ protocol: 'https:', hostname }), false);
  }
  assert.equal(isGoogleReviewsStoreOrigin({ protocol: 'http:', hostname: 'www.florafaten.store' }), false);
});
test('renders a saved order once; allows retry after a synchronous renderer exception', () => {
  const calls: unknown[] = [];
  const p = createGoogleReviewPayload(order)!;
  const renderer = { render: (payload: unknown) => { calls.push(payload); } };
  assert.throws(() => displayGoogleReviewOnce({ render: () => { throw new Error('mock error'); } }, p));
  displayGoogleReviewOnce(renderer, p);
  displayGoogleReviewOnce(renderer, p);
  assert.deepEqual(calls, [expected]);
});
test('does not load Google outside the production domain, retries blocked official script and deduplicates requests', async () => {
  const fakeWindow: any = {
    location: { protocol: 'https:', hostname: 'localhost' },
    setTimeout, clearTimeout
  };
  const scripts: any[] = [];
  let shouldFail = true;
  const fakeDocument = {
    createElement: () => ({ remove() {} }),
    body: {
      appendChild: (script: any) => {
        scripts.push(script);
        queueMicrotask(() => {
          if (shouldFail) script.onerror();
          else {
            fakeWindow.gapi = {
              load: (name: string, callback: () => void) => {
                assert.equal(name, 'surveyoptin');
                callback();
              },
              surveyoptin: { render: () => {} }
            };
            fakeWindow.floraGoogleReviewsReady();
          }
        });
      }
    }
  };
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true });
    await assert.rejects(loadGoogleReviewRenderer());
    assert.equal(scripts.length, 0);
    fakeWindow.location.hostname = 'www.florafaten.store';
    await assert.rejects(loadGoogleReviewRenderer());
    shouldFail = false;
    const first = loadGoogleReviewRenderer(), second = loadGoogleReviewRenderer();
    assert.equal(first, second);
    assert.equal(await first, fakeWindow.gapi.surveyoptin);
    assert.equal(scripts.length, 2);
    assert.equal(scripts[1].src, 'https://apis.google.com/js/platform.js?onload=floraGoogleReviewsReady');
    assert.equal(fakeWindow.floraGoogleReviewsReady, undefined);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
