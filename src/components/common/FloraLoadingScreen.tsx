import React, { useEffect, useId, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export type FloraLoadingPhase = 'connecting' | 'loading_store' | 'updating';

export interface FloraLoadingScreenProps {
  /** Loading stage determining localized status text */
  phase?: FloraLoadingPhase;
  /** Optional custom heading text overriding phase label */
  message?: string;
  /** Optional supporting subtext (e.g. diagnostics or hint) */
  subtext?: string;
  /** Controls active visibility & smooth fade transition in fullscreen mode */
  isLoading?: boolean;
  /** Fullscreen splash/overlay vs inline view loader */
  variant?: 'fullscreen' | 'inline';
  /** Active display language */
  language?: 'ar' | 'en';
  /** Connection or fetch failure message; switches cleanly to error + retry state */
  errorMessage?: string | null;
  /** Retry callback shown on failure or manual recovery */
  onRetry?: () => void;
  /** Optional secondary action button callback */
  onSecondaryAction?: () => void;
  /** Secondary button label */
  secondaryActionLabel?: string;
  /** Retry button label override */
  retryLabel?: string;
  /** Test identifier */
  testId?: string;
}

const LOCAL_OFFICIAL_LOGO_PATH = '/flora-faten-logo.jpg';

const PHASE_COPY: Record<FloraLoadingPhase, { ar: string; en: string }> = {
  connecting: {
    ar: 'لحظات ونفتح لك أبواب الأناقة',
    en: 'Moments away from opening the doors of elegance'
  },
  loading_store: {
    ar: 'جاري تحميل متجر Flora Faten',
    en: 'Loading Flora Faten store'
  },
  updating: {
    ar: 'جاري تحديث البيانات',
    en: 'Updating store data'
  }
};

export const FloraLoadingScreen: React.FC<FloraLoadingScreenProps> = ({
  phase = 'connecting',
  message,
  subtext,
  isLoading = true,
  variant = 'fullscreen',
  language = 'ar',
  errorMessage = null,
  onRetry,
  onSecondaryAction,
  secondaryActionLabel,
  retryLabel,
  testId = 'flora-loading-screen'
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradPrimaryId = `flora_ring_a_${uid}`;
  const gradSecondaryId = `flora_ring_b_${uid}`;

  const activeCondition = isLoading || Boolean(errorMessage);
  const [shouldRender, setShouldRender] = useState(activeCondition);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (activeCondition) {
      setShouldRender(true);
      setFadingOut(false);
      return;
    }

    if (variant === 'fullscreen' && shouldRender) {
      setFadingOut(true);
      const timer = setTimeout(() => {
        setShouldRender(false);
        setFadingOut(false);
      }, 280);
      return () => clearTimeout(timer);
    }

    setShouldRender(false);
  }, [activeCondition, variant, shouldRender]);

  if (!shouldRender && variant === 'fullscreen') {
    return null;
  }

  const isEn = language === 'en';
  const baseText = message || (isEn ? PHASE_COPY[phase].en : PHASE_COPY[phase].ar);
  const hasError = Boolean(errorMessage);

  const resolvedRetryLabel =
    retryLabel || (isEn ? 'Retry' : 'إعادة المحاولة');

  const containerClasses =
    variant === 'fullscreen'
      ? `fixed inset-0 z-50 flex flex-col items-center justify-center px-5 py-8 transition-opacity duration-300 ease-out motion-reduce:transition-none ${
          fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`
      : `w-full min-h-[340px] sm:min-h-[420px] flex flex-col items-center justify-center px-5 py-14 rounded-3xl border border-[#F8DDE6]/70 transition-opacity duration-300 ease-out motion-reduce:transition-none ${
          fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`;

  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      aria-busy={!hasError && activeCondition}
      dir={isEn ? 'ltr' : 'rtl'}
      className={containerClasses}
      style={{
        background:
          'linear-gradient(155deg, #FFFFFF 0%, #FFF7FA 48%, #FCEEF3 100%)'
      }}
    >
      <div className="flex flex-col items-center justify-center text-center max-w-md w-full">
        {/* Emblem Stage: Rotating Outer Arrows Ring + Soft Gold Glow + Static Official Logo */}
        <div className="relative flex items-center justify-center w-[164px] h-[164px] sm:w-[196px] sm:h-[196px] select-none">
          {/* Subtle Soft Golden Ambient Glow */}
          <div
            aria-hidden="true"
            className={`absolute inset-1 rounded-full pointer-events-none ${
              hasError ? 'opacity-45' : 'flora-loading-glow'
            }`}
            style={{
              background:
                'radial-gradient(circle, rgba(201,164,106,0.28) 0%, rgba(231,160,180,0.16) 54%, rgba(255,247,250,0) 74%)'
            }}
          />

          {/* Outer Clockwise Rotating Circular Arrows SVG (1.5s/turn, Pink -> Gold gradient, generous air gap around logo) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 180 180"
            className={`absolute inset-0 w-full h-full pointer-events-none ${
              hasError ? '' : 'flora-loading-ring'
            }`}
          >
            <defs>
              <linearGradient id={gradPrimaryId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E7A0B4" />
                <stop offset="50%" stopColor="#AD647D" />
                <stop offset="100%" stopColor="#C9A46A" />
              </linearGradient>
              <linearGradient id={gradSecondaryId} x1="100%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#C9A46A" />
                <stop offset="52%" stopColor="#DFBE86" />
                <stop offset="100%" stopColor="#E7A0B4" />
              </linearGradient>
            </defs>

            {/* Hairline luxury track */}
            <circle
              cx="90"
              cy="90"
              r="81"
              fill="none"
              stroke="rgba(201, 164, 106, 0.18)"
              strokeWidth="1.25"
            />

            {!hasError && (
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                {/* Top clockwise arc (198deg -> 342deg) */}
                <path
                  d="M 12.96 64.97 A 81 81 0 0 1 167.04 64.97"
                  stroke={`url(#${gradPrimaryId})`}
                  strokeWidth="2.8"
                />
                {/* Clockwise arrowhead at 342deg */}
                <path
                  d="M 169.83 56.70 L 167.30 65.80 L 159.93 59.92"
                  stroke="#C9A46A"
                  strokeWidth="2.8"
                />

                {/* Bottom clockwise arc (18deg -> 162deg) */}
                <path
                  d="M 167.04 115.03 A 81 81 0 0 1 12.96 115.03"
                  stroke={`url(#${gradSecondaryId})`}
                  strokeWidth="2.8"
                />
                {/* Clockwise arrowhead at 162deg */}
                <path
                  d="M 10.17 123.30 L 12.70 114.20 L 20.07 120.08"
                  stroke="#E7A0B4"
                  strokeWidth="2.8"
                />
              </g>
            )}
          </svg>

          {/* Static Centered Official Flora Faten Logo (Untouched Colors & Proportions) */}
          <div className="relative z-10 w-[108px] h-[108px] sm:w-[132px] sm:h-[132px] rounded-full bg-white overflow-hidden border border-[#F5DCE4] shadow-[0_8px_28px_rgba(173,100,125,0.12)] flex items-center justify-center">
            <img
              src={LOCAL_OFFICIAL_LOGO_PATH}
              alt="Flora Faten | فلورا فاتن"
              decoding="sync"
              loading="eager"
              className="w-full h-full object-cover object-center select-none pointer-events-none"
            />
          </div>
        </div>

        {/* Status Copy or Error + Retry Controls */}
        {hasError ? (
          <div
            data-testid={`${testId}-error`}
            className="mt-6 space-y-4 w-full max-w-sm animate-fadeIn"
          >
            <div className="inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-[#8C465F] leading-relaxed">
              <AlertCircle className="w-4 h-4 text-[#C9A46A] shrink-0" />
              <span>{errorMessage}</span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {onRetry && (
                <button
                  type="button"
                  data-testid={`${testId}-retry`}
                  onClick={onRetry}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors flex items-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A46A]"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>{resolvedRetryLabel}</span>
                </button>
              )}

              {onSecondaryAction && secondaryActionLabel && (
                <button
                  type="button"
                  onClick={onSecondaryAction}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-[#FFF5F8] border border-[#F2D5DF] text-[#4A2030] text-xs sm:text-sm font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C9A46A]"
                >
                  {secondaryActionLabel}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-7 space-y-2.5">
            <p className="inline-flex items-baseline justify-center flex-wrap text-base sm:text-lg font-bold text-[#5D2B3D] tracking-[0.01em] leading-relaxed drop-shadow-[0_1px_0_rgba(255,255,255,0.85)]">
              <span>{baseText}</span>
              <span className="sr-only">...</span>
              <span
                aria-hidden="true"
                className="inline-flex items-baseline ms-0.5 text-[#C9A46A] font-black select-none"
              >
                <span className="flora-loading-dot" style={{ animationDelay: '0ms' }}>
                  .
                </span>
                <span className="flora-loading-dot" style={{ animationDelay: '240ms' }}>
                  .
                </span>
                <span className="flora-loading-dot" style={{ animationDelay: '480ms' }}>
                  .
                </span>
              </span>
            </p>

            {subtext && (
              <p className="text-[11px] sm:text-xs text-[#8C465F]/80 font-medium max-w-sm mx-auto leading-relaxed">
                {subtext}
              </p>
            )}

            {onRetry && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-[40px] py-2 px-4 bg-[#C9A46A] hover:bg-[#b59157] text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{resolvedRetryLabel}</span>
                </button>
                {onSecondaryAction && secondaryActionLabel && (
                  <button
                    type="button"
                    onClick={onSecondaryAction}
                    className="min-h-[40px] py-2 px-4 bg-white border border-[#F8DDE6] text-[#4A2030] rounded-xl text-xs font-bold cursor-pointer transition-colors"
                  >
                    {secondaryActionLabel}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
