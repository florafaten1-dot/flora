import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Pause,
  ExternalLink
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { Banner } from '../../types';
import { isSafeNavigationUrl } from '../../lib/urlSafety';
import {
  getLocalizedBannerAlt,
  getLocalizedBannerButton,
  getLocalizedBannerSubtitle,
  getLocalizedBannerTitle
} from '../../lib/i18nHelpers';

interface HeroBannerSliderProps {
  onNavigate: (tab: string) => void;
  onSelectProduct?: (productId: string) => void;
}

export const HeroBannerSlider: React.FC<HeroBannerSliderProps> = ({
  onNavigate,
  onSelectProduct
}) => {
  const { activeBanners, bannerSliderSettings, language } = useStore();
  const isRtl = language !== 'en';
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const [touchDeltaX, setTouchDeltaX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

  const totalBanners = activeBanners.length;

  useEffect(() => {
    if (totalBanners === 0) {
      if (currentIndex !== 0) setCurrentIndex(0);
    } else if (currentIndex >= totalBanners) {
      setCurrentIndex(totalBanners - 1);
    }
  }, [currentIndex, totalBanners]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      setPrefersReducedMotion(mediaQuery.matches);
      const listener = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, []);

  const goToNext = useCallback(() => {
    if (totalBanners <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % totalBanners);
  }, [totalBanners]);

  const goToPrev = useCallback(() => {
    if (totalBanners <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + totalBanners) % totalBanners);
  }, [totalBanners]);

  const goToIndex = (index: number) => {
    setCurrentIndex(index);
  };

  useEffect(() => {
    if (
      totalBanners <= 1 ||
      !bannerSliderSettings.autoPlay ||
      isPaused ||
      prefersReducedMotion ||
      isSwiping
    ) {
      return;
    }

    const intervalTime = Math.max(2, bannerSliderSettings.intervalSeconds || 2) * 1000;
    const timer = setInterval(() => {
      goToNext();
    }, intervalTime);

    return () => clearInterval(timer);
  }, [
    totalBanners,
    bannerSliderSettings.autoPlay,
    bannerSliderSettings.intervalSeconds,
    isPaused,
    prefersReducedMotion,
    isSwiping,
    goToNext
  ]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    setTouchStart({ x: touch.clientX, y: touch.clientY });
    setTouchDeltaX(0);
    setIsSwiping(false);
    if (bannerSliderSettings.pauseOnHover) {
      setIsPaused(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStart) return;
    const touch = e.touches[0];
    const diffX = touch.clientX - touchStart.x;
    const diffY = touch.clientY - touchStart.y;

    if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 10) {
      setTouchDeltaX(diffX);
      setIsSwiping(true);
    }
  };

  const handleTouchEnd = () => {
    if (touchStart && Math.abs(touchDeltaX) > 45) {
      if (isRtl) {
        if (touchDeltaX > 0) {
          goToNext();
        } else {
          goToPrev();
        }
      } else {
        if (touchDeltaX > 0) {
          goToPrev();
        } else {
          goToNext();
        }
      }
    }
    setTouchStart(null);
    setTouchDeltaX(0);
    setIsSwiping(false);
    if (bannerSliderSettings.pauseOnHover) {
      setTimeout(() => setIsPaused(false), 2000);
    }
  };

  const resolveBannerDestination = (banner: Banner) => {
    const type = banner.linkType || 'none';
    const rawValue = (banner.linkValue || '').trim();
    if (type === 'none' || !rawValue) {
      return { hasDestination: false, isExternalHttp: false, safeUrl: '' };
    }

    if (type === 'custom') {
      if (!isSafeNavigationUrl(rawValue)) {
        return { hasDestination: false, isExternalHttp: false, safeUrl: '' };
      }
      const isExternalHttp = /^https?:\/\//i.test(rawValue);
      return { hasDestination: true, isExternalHttp, safeUrl: rawValue };
    }

    return { hasDestination: true, isExternalHttp: false, safeUrl: rawValue };
  };

  const handleInternalBannerClick = (banner: Banner) => {
    const dest = resolveBannerDestination(banner);
    if (!dest.hasDestination || dest.isExternalHttp) return;

    if (banner.linkType === 'product' && onSelectProduct) {
      onSelectProduct(dest.safeUrl);
      return;
    }

    if (banner.linkType === 'category') {
      const slug = dest.safeUrl.startsWith('cat_') ? dest.safeUrl : `cat_${dest.safeUrl}`;
      onNavigate(slug);
      return;
    }

    if (banner.linkType === 'page') {
      onNavigate(dest.safeUrl);
      return;
    }

    if (banner.linkType === 'custom') {
      if (dest.safeUrl.startsWith('/')) {
        onNavigate(dest.safeUrl.replace(/^\/+/, '') || 'home');
      } else if (dest.safeUrl.startsWith('#')) {
        const el = document.getElementById(dest.safeUrl.slice(1));
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      } else if (dest.safeUrl.startsWith('mailto:') || dest.safeUrl.startsWith('tel:')) {
        window.location.href = dest.safeUrl;
      } else {
        onNavigate(dest.safeUrl);
      }
    }
  };

  if (totalBanners === 0) {
    return (
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-6">
        <div className="w-full bg-gradient-to-r from-[#FFF5F7] via-[#FFF0F4] to-[#FFF5F7] border border-[#F8DDE6] rounded-2xl sm:rounded-3xl p-8 text-center text-[#AD647D] shadow-xs">
          <Sparkles className="w-8 h-8 text-[#C9A46A] mx-auto mb-2 animate-pulse" />
          <h2 className="text-lg font-bold font-serif-lux text-[#2D141E]">
            {isRtl ? 'Flora Faten Boutique | فلورا فاتن' : 'Flora Faten Boutique'}
          </h2>
          <p className="text-xs text-[#5D2B3D]/80 mt-1">
            {isRtl
              ? 'أرقى باقات الورد والهدايا الفاخرة وتنسيقات المناسبات في مكة المكرمة'
              : 'Luxury floral bouquets, bespoke gift boxes, and event styling in Makkah'}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={isRtl ? 'البنرات الترويجية الرئيسية' : 'Featured Storefront Banners'}
      data-testid="hero-banner-slider"
      className="w-full max-w-full overflow-hidden"
      onMouseEnter={() => bannerSliderSettings.pauseOnHover && setIsPaused(true)}
      onMouseLeave={() => bannerSliderSettings.pauseOnHover && setIsPaused(false)}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 w-full">
        <div
          className="relative w-full rounded-2xl sm:rounded-3xl overflow-hidden shadow-lg border border-[#F8DDE6] bg-[#FFF9FA] select-none group touch-pan-y"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {/* Main Slide Track */}
          <div className="relative w-full overflow-hidden">
            <div
              className={`flex w-full ${
                bannerSliderSettings.transitionEffect === 'slide'
                  ? 'transition-transform duration-500 ease-out'
                  : 'transition-all duration-700 ease-in-out'
              } motion-reduce:transition-none`}
              style={{
                transform: `translateX(${isRtl ? currentIndex * 100 : -currentIndex * 100}%)`
              }}
            >
              {activeBanners.map((banner, index) => {
                const dest = resolveBannerDestination(banner);
                const hasClickAction = dest.hasDestination;
                const localizedTitle = getLocalizedBannerTitle(banner, language);
                const localizedSubtitle = getLocalizedBannerSubtitle(banner, language);
                const localizedAlt = getLocalizedBannerAlt(banner, language);
                const trimmedButtonText = getLocalizedBannerButton(banner, language).trim();
                const showCtaButton = hasClickAction && Boolean(trimmedButtonText);
                const CtaArrow = dest.isExternalHttp
                  ? ExternalLink
                  : isRtl
                    ? ArrowLeft
                    : ArrowRight;

                const hasCopy = Boolean(localizedTitle || localizedSubtitle || showCtaButton);
                const slideVisual = (
                  <div
                    data-testid="hero-banner-visual"
                    className={`grid min-w-0 w-full bg-[#FFF9FA] ${hasCopy ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : 'grid-cols-1'}`}
                  >
                    {/* Product photograph: never crop or stretch, including older banners. */}
                    <div
                      className={`relative flex min-w-0 h-[clamp(300px,106vw,475px)] md:h-[clamp(420px,43vw,560px)] items-center justify-center overflow-hidden bg-gradient-to-br from-[#F3E3E4] via-[#FCF6F2] to-[#EFDCE5] p-2 sm:p-4 ${hasCopy ? 'md:order-2' : ''}`}
                    >
                      {banner.imageUrl ? (
                        <picture className="flex w-full h-full min-w-0 items-center justify-center">
                          {banner.mobileImageUrl && (
                            <source media="(max-width: 767px)" srcSet={banner.mobileImageUrl} />
                          )}
                          <img
                            src={banner.imageUrl}
                            alt={localizedAlt || localizedTitle || 'Flora Faten'}
                            loading={index === 0 ? 'eager' : 'lazy'}
                            decoding="async"
                            {...(index === 0 ? { fetchPriority: 'high' as const } : {})}
                            data-testid="hero-banner-image"
                            className="block w-auto h-auto max-w-full max-h-full object-contain object-center shadow-sm pointer-events-none"
                          />
                        </picture>
                      ) : (
                        <Sparkles className="w-12 h-12 text-[#C9A46A]" aria-hidden="true" />
                      )}
                    </div>

                    {/* A separate text area keeps the entire product image visible. */}
                    {hasCopy && (
                      <div
                        className="relative flex min-w-0 flex-col justify-center text-start bg-[#FFFDFD] border-t md:border-t-0 border-[#F0DAE2] px-5 py-5 sm:px-8 sm:py-7 md:order-1 md:px-10 lg:px-14"
                        dir={isRtl ? 'rtl' : 'ltr'}
                      >
                        <div className="w-full min-w-0 space-y-2.5 md:space-y-5">
                          <div className="w-9 h-px bg-[#C9A46A] md:w-14" aria-hidden="true" />
                          {localizedTitle && (
                            <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-bold font-serif-lux leading-tight text-[#2D141E] break-words">
                              {localizedTitle}
                            </h2>
                          )}
                          {localizedSubtitle && (
                            <p className="text-sm sm:text-base text-[#6B4050] leading-relaxed max-w-lg break-words">
                              {localizedSubtitle}
                            </p>
                          )}
                          {showCtaButton && (
                            <div className="pt-1 sm:pt-2">
                              <span
                                data-testid={`banner-cta-${banner.id}`}
                                className="inline-flex min-h-11 max-w-full items-center gap-2.5 px-5 sm:px-6 py-2.5 rounded-full bg-[#AD647D] text-white text-sm font-bold shadow-sm transition-colors group-hover:bg-[#94536B]"
                              >
                                <span className="min-w-0 break-words">{trimmedButtonText}</span>
                                <CtaArrow className="w-4 h-4 shrink-0" />
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );

                return (
                  <div
                    key={banner.id}
                    data-testid={`hero-banner-slide-${index}`}
                    className="w-full min-w-full shrink-0 relative overflow-hidden"
                    aria-hidden={index !== currentIndex}
                  >
                    {dest.isExternalHttp ? (
                      <a
                        href={dest.safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={localizedTitle || trimmedButtonText || 'Flora Faten'}
                        className="block w-full h-full focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#AD647D]"
                        tabIndex={index === currentIndex ? 0 : -1}
                      >
                        {slideVisual}
                      </a>
                    ) : (
                      <div
                        onClick={() => hasClickAction && handleInternalBannerClick(banner)}
                        role={hasClickAction ? 'button' : undefined}
                        tabIndex={hasClickAction ? (index === currentIndex ? 0 : -1) : undefined}
                        onKeyDown={(e) => {
                          if (hasClickAction && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            handleInternalBannerClick(banner);
                          }
                        }}
                        style={{ cursor: hasClickAction ? 'pointer' : 'default' }}
                      >
                        {slideVisual}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Controls stay outside the photograph and CTA on every screen size. */}
          {totalBanners > 1 && (bannerSliderSettings.showArrows || bannerSliderSettings.showDots) && (
            <div className="flex items-center justify-center gap-3 sm:gap-5 border-t border-[#F0DAE2] bg-[#FFFDFD] px-3 py-2.5">
              {bannerSliderSettings.showArrows && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); goToPrev(); }}
                  className="shrink-0 w-11 h-11 rounded-full border border-[#E9CBD5] text-[#AD647D] hover:bg-[#FFF0F4] focus-visible:ring-2 focus-visible:ring-[#AD647D] flex items-center justify-center transition-colors cursor-pointer"
                  aria-label={isRtl ? 'البنر السابق' : 'Previous banner'}
                >
                  {isRtl ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
                </button>
              )}

              {bannerSliderSettings.showDots && (
                <div className="flex min-w-0 flex-wrap items-center justify-center gap-0.5">
                  {activeBanners.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={(e) => { e.stopPropagation(); goToIndex(idx); }}
                      className="inline-flex items-center justify-center min-w-8 h-10 px-1.5 rounded-full focus-visible:ring-2 focus-visible:ring-[#AD647D] cursor-pointer"
                      aria-current={idx === currentIndex ? 'true' : undefined}
                      aria-label={isRtl ? `الانتقال إلى البنر ${idx + 1}` : `Go to slide ${idx + 1}`}
                    >
                      <span className={`h-2 rounded-full transition-all duration-300 ${idx === currentIndex ? 'w-6 bg-[#AD647D]' : 'w-2 bg-[#E6C9D3] hover:bg-[#C9A46A]'}`} />
                    </button>
                  ))}
                </div>
              )}

              {bannerSliderSettings.showArrows && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); goToNext(); }}
                  className="shrink-0 w-11 h-11 rounded-full border border-[#E9CBD5] text-[#AD647D] hover:bg-[#FFF0F4] focus-visible:ring-2 focus-visible:ring-[#AD647D] flex items-center justify-center transition-colors cursor-pointer"
                  aria-label={isRtl ? 'البنر التالي' : 'Next banner'}
                >
                  {isRtl ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                </button>
              )}

              {!bannerSliderSettings.showDots && (
                <span className="text-xs text-[#6B4050] tabular-nums" dir="ltr">{currentIndex + 1} / {totalBanners}</span>
              )}
              {isPaused && <Pause className="w-3 h-3 text-[#C9A46A] shrink-0" aria-hidden="true" />}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
