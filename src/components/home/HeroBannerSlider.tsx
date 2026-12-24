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

  const aspectClass = 'aspect-[4/3] sm:aspect-[16/9] max-h-[640px]';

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
              }`}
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

                const slideVisual = (
                  <div
                    data-testid="hero-banner-visual"
                    className={`relative w-full ${aspectClass} overflow-hidden bg-gradient-to-tr from-[#FFF0F4] to-[#F8DDE6]`}
                  >
                    {banner.imageUrl ? (
                      <picture>
                        {banner.mobileImageUrl && (
                          <source media="(max-width: 640px)" srcSet={banner.mobileImageUrl} />
                        )}
                        <img
                          src={banner.imageUrl}
                          alt={localizedAlt || localizedTitle || 'Flora Faten'}
                          loading={index === 0 ? 'eager' : 'lazy'}
                          decoding="async"
                          {...(index === 0 ? { fetchPriority: 'high' as const } : {})}
                          className="w-full h-full object-cover group-hover:scale-[1.015] transition-transform duration-700 ease-out pointer-events-none"
                          style={{ objectFit: banner.objectFit || 'cover' }}
                        />
                      </picture>
                    ) : (
                      <div className="w-full h-full bg-gradient-to-r from-[#2D141E] via-[#4A2030] to-[#5D2B3D] flex items-center justify-center p-8 relative overflow-hidden">
                        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#FFF_1px,transparent_1px)] [background-size:20px_20px]" />
                      </div>
                    )}

                    {/* Text & CTA Overlay */}
                    {(localizedTitle || localizedSubtitle || showCtaButton) && (
                      <div
                        className={`absolute inset-0 bg-gradient-to-t from-black/65 via-black/25 to-transparent flex flex-col justify-end sm:justify-center p-4 sm:p-8 md:p-12 text-white text-start ${
                          isRtl
                            ? 'sm:bg-gradient-to-l sm:from-black/65 sm:via-black/25 sm:to-transparent'
                            : 'sm:bg-gradient-to-r sm:from-black/65 sm:via-black/25 sm:to-transparent'
                        }`}
                      >
                        <div className="max-w-xl space-y-2 sm:space-y-3 animate-fadeIn">
                          {localizedTitle && (
                            <h2 className="text-base sm:text-2xl md:text-3xl lg:text-4xl font-black font-serif-lux leading-tight drop-shadow-md">
                              {localizedTitle}
                            </h2>
                          )}

                          {localizedSubtitle && (
                            <p className="text-xs sm:text-sm md:text-base text-pink-100/95 line-clamp-2 max-w-lg drop-shadow-sm font-medium">
                              {localizedSubtitle}
                            </p>
                          )}

                          {showCtaButton && (
                            <div className="pt-1.5 sm:pt-2">
                              <span
                                data-testid={`banner-cta-${banner.id}`}
                                className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full bg-gradient-to-r from-[#AD647D] to-[#E7A0B4] text-white text-[11px] sm:text-xs font-bold shadow-md hover:brightness-110 active:scale-95 transition-all"
                              >
                                <span>{trimmedButtonText}</span>
                                <CtaArrow className="w-3.5 h-3.5 shrink-0" />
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
                  >
                    {dest.isExternalHttp ? (
                      <a
                        href={dest.safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={localizedTitle || trimmedButtonText || 'Flora Faten'}
                        className="block w-full h-full focus:outline-hidden"
                      >
                        {slideVisual}
                      </a>
                    ) : (
                      <div
                        onClick={() => hasClickAction && handleInternalBannerClick(banner)}
                        role={hasClickAction ? 'button' : undefined}
                        tabIndex={hasClickAction ? 0 : undefined}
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

          {/* Navigation Arrows */}
          {bannerSliderSettings.showArrows && totalBanners > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goToPrev();
                }}
                className={`absolute ${
                  isRtl ? 'right-2 sm:right-4' : 'left-2 sm:left-4'
                } top-1/2 -translate-y-1/2 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-white/85 hover:bg-white text-[#AD647D] backdrop-blur-md shadow-md flex items-center justify-center transition-all opacity-85 hover:opacity-100 hover:scale-105 active:scale-95 z-20 cursor-pointer`}
                aria-label={isRtl ? 'البنر السابق' : 'Previous banner'}
              >
                {isRtl ? (
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                ) : (
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goToNext();
                }}
                className={`absolute ${
                  isRtl ? 'left-2 sm:left-4' : 'right-2 sm:right-4'
                } top-1/2 -translate-y-1/2 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-white/85 hover:bg-white text-[#AD647D] backdrop-blur-md shadow-md flex items-center justify-center transition-all opacity-85 hover:opacity-100 hover:scale-105 active:scale-95 z-20 cursor-pointer`}
                aria-label={isRtl ? 'البنر التالي' : 'Next banner'}
              >
                {isRtl ? (
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                ) : (
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                )}
              </button>
            </>
          )}

          {/* Dot Indicators */}
          {bannerSliderSettings.showDots && totalBanners > 1 && (
            <div className="absolute bottom-2.5 sm:bottom-4 inset-x-0 flex items-center justify-center gap-1.5 sm:gap-2 z-20 pointer-events-none">
              <div className="flex items-center gap-1.5 p-1 rounded-full bg-black/25 backdrop-blur-md pointer-events-auto">
                {activeBanners.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goToIndex(idx);
                    }}
                    className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                      idx === currentIndex
                        ? 'w-6 bg-[#C9A46A] shadow-xs'
                        : 'w-2 bg-white/60 hover:bg-white'
                    }`}
                    aria-label={isRtl ? `الانتقال إلى البنر ${idx + 1}` : `Go to slide ${idx + 1}`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Slide Counter */}
          <div
            className={`absolute top-2.5 sm:top-3 ${
              isRtl ? 'left-2.5 sm:left-3' : 'right-2.5 sm:right-3'
            } bg-black/40 backdrop-blur-md text-white text-[10px] sm:text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 z-20 pointer-events-none tabular-nums`}
          >
            <span>
              {currentIndex + 1} / {totalBanners}
            </span>
            {isPaused && <Pause className="w-2.5 h-2.5 text-amber-300 animate-pulse" />}
          </div>
        </div>
      </div>
    </section>
  );
};
