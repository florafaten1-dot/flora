import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hero = readFileSync(new URL('../src/components/home/HeroBannerSlider.tsx', import.meta.url), 'utf8');
const manager = readFileSync(new URL('../src/components/admin/BannerManager.tsx', import.meta.url), 'utf8');

test('hero image is always contained, including legacy cover settings', () => {
  const image = hero.match(/<img[\s\S]*?data-testid="hero-banner-image"[\s\S]*?\/>/)?.[0];
  assert.ok(image);
  assert.match(image, /object-contain/);
  assert.match(image, /max-w-full max-h-full/);
  assert.doesNotMatch(image, /object-cover|object-fit|objectFit|scale-/);
});

test('small screens use their dedicated image, with a taller photo region', () => {
  assert.match(hero, /<source media="\(max-width: 767px\)" srcSet=\{banner.mobileImageUrl\}/);
  assert.match(hero, /h-\[clamp\(300px,106vw,475px\)\]/);
  assert.match(hero, /md:order-2/);
  assert.match(hero, /md:order-1/);
});

test('CTA and navigation are not positioned over the photo', () => {
  assert.match(hero, /A separate text area keeps the entire product image visible/);
  assert.match(hero, /Controls stay outside the photograph and CTA/);
  assert.doesNotMatch(hero, /absolute inset-0 bg-gradient-to-t/);
  assert.match(hero, /aria-current=\{idx === currentIndex/);
});

test('admin thumbnails and mobile preview show the entire source', () => {
  assert.match(manager, /objectFit: 'contain'/);
  assert.match(manager, /alt="معاينة"\s+className="[^"]*object-contain/);
  assert.match(manager, /previewMode === 'mobile' && formData.mobileImageUrl/);
  assert.match(manager, /alt=\{banner.altText\}\s+className="[^"]*object-contain/);
});

test('existing product navigation, safe external URL, auto rotation and lazy loading persist', () => {
  assert.match(hero, /onSelectProduct\(dest.safeUrl\)/);
  assert.match(hero, /isSafeNavigationUrl\(rawValue\)/);
  assert.match(hero, /rel="noopener noreferrer"/);
  assert.match(hero, /bannerSliderSettings.intervalSeconds/);
  assert.match(hero, /loading=\{index === 0 \? 'eager' : 'lazy'\}/);
});
