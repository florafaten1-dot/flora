import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Share2,
  Copy,
  Check,
  MessageCircle,
  QrCode,
  Download,
  Printer,
  ExternalLink,
  Smartphone
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  buildShareMessage,
  getPermanentPackageUrl,
  getPermanentProductUrl
} from '../../lib/shareLinks';
import {
  downloadDataUrlAsFile,
  generateBrandedQrCardDataUrl,
  generateCleanQrDataUrl,
  printQrCardSheet
} from '../../lib/qrCardGenerator';

export interface ShareItemTarget {
  type: 'product' | 'package';
  id: string;
  name: string;
  description?: string;
  currentPrice: number;
  imageUrl?: string;
}

interface ShareItemModalProps {
  item: ShareItemTarget | null;
  onClose: () => void;
}

export const ShareItemModal: React.FC<ShareItemModalProps> = ({ item, onClose }) => {
  const { settings, language } = useStore();
  const [copiedLink, setCopiedLink] = useState(false);
  const [nativeFeedback, setNativeFeedback] = useState<string | null>(null);
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [cleanQrDataUrl, setCleanQrDataUrl] = useState<string>('');
  const [brandedCardDataUrl, setBrandedCardDataUrl] = useState<string>('');
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);

  const permanentUrl = React.useMemo(() => {
    if (!item) return '';
    return item.type === 'package'
      ? getPermanentPackageUrl(item.id, settings.publicSiteUrl, undefined, language)
      : getPermanentProductUrl(item.id, settings.publicSiteUrl, undefined, language);
  }, [item, settings.publicSiteUrl, language]);

  const sharePayload = React.useMemo(() => {
    if (!item) return null;
    return buildShareMessage({
      type: item.type,
      name: item.name,
      shortDescription: item.description,
      currentPrice: item.currentPrice,
      url: permanentUrl,
      language
    });
  }, [item, permanentUrl, language]);

  useEffect(() => {
    setCopiedLink(false);
    setNativeFeedback(null);
    setShowQrPanel(false);
    setCleanQrDataUrl('');
    setBrandedCardDataUrl('');
  }, [item?.id, item?.type]);

  useEffect(() => {
    if (!item || !showQrPanel || !permanentUrl) return;
    let cancelled = false;
    setIsGeneratingQr(true);

    Promise.all([
      generateCleanQrDataUrl(permanentUrl, { width: 640, margin: 4 }),
      generateBrandedQrCardDataUrl({
        type: item.type,
        itemName: item.name,
        url: permanentUrl,
        storeName: language === 'en' && settings.storeNameEn ? settings.storeNameEn : settings.storeName,
        logoUrl: settings.logoUrl
      })
    ])
      .then(([qrUrl, cardUrl]) => {
        if (cancelled) return;
        setCleanQrDataUrl(qrUrl);
        setBrandedCardDataUrl(cardUrl);
      })
      .finally(() => {
        if (!cancelled) setIsGeneratingQr(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item, showQrPanel, permanentUrl, settings.storeName, settings.storeNameEn, settings.logoUrl, language]);

  if (!item || !sharePayload || typeof document === 'undefined') return null;

  const isEn = language === 'en';
  const scanPrompt =
    item.type === 'package'
      ? isEn
        ? 'Scan to view package'
        : 'امسحي الرمز لمشاهدة الباقة'
      : isEn
        ? 'Scan to view product'
        : 'امسحي الرمز لمشاهدة المنتج';

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      return false;
    }
  };

  const handleCopyPermanentLink = async () => {
    const ok = await copyToClipboard(sharePayload.url);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2600);
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const shareData: ShareData = {
          title: sharePayload.title,
          text: sharePayload.text,
          url: sharePayload.url
        };

        // Attach item image file if HTTPS image + browser supports navigator.canShare({ files })
        if (
          item.imageUrl &&
          /^https?:\/\//i.test(item.imageUrl) &&
          typeof navigator.canShare === 'function'
        ) {
          try {
            const imgRes = await fetch(item.imageUrl);
            if (imgRes.ok) {
              const blob = await imgRes.blob();
              if (blob.type.startsWith('image/')) {
                const ext = blob.type.includes('png') ? 'png' : 'jpg';
                const file = new File([blob], `flora-faten-${item.id}.${ext}`, {
                  type: blob.type
                });
                if (navigator.canShare({ ...shareData, files: [file] })) {
                  await navigator.share({ ...shareData, files: [file] });
                  return;
                }
              }
            }
          } catch {
            // Fall through cleanly to URL/text share if image CORS disallows fetch
          }
        }

        await navigator.share(shareData);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    const copied = await copyToClipboard(sharePayload.whatsAppText);
    if (copied) {
      setNativeFeedback(
        isEn
          ? 'Share message & link copied!'
          : 'تم نسخ نص المشاركة والرابط لإرساله في أي تطبيق!'
      );
      setTimeout(() => setNativeFeedback(null), 3000);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Share item' : 'مشاركة المنتج'}
    >
      <div
        className="bg-white rounded-3xl border border-[#F8DDE6] shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto relative"
        onClick={(e) => e.stopPropagation()}
        dir={isEn ? 'ltr' : 'rtl'}
      >
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-[#F8DDE6] bg-gradient-to-l from-[#FFF4F7] via-[#FFF9FA] to-[#FFFDFD] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white border border-[#F8DDE6] flex items-center justify-center text-[#AD647D] shrink-0 shadow-2xs">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-[#2D141E] truncate">
                {item.type === 'package'
                  ? isEn
                    ? 'Share Package'
                    : 'مشاركة الباقة'
                  : isEn
                    ? 'Share Product'
                    : 'مشاركة المنتج'}
              </h3>
              <p className="text-[11px] text-[#AD647D] font-semibold truncate">
                {item.name} — {item.currentPrice} {isEn ? 'SAR' : 'ر.س'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white hover:bg-pink-50 border border-[#F8DDE6] flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
            aria-label={isEn ? 'Close' : 'إغلاق'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Permanent URL Preview */}
          <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#4A2030]">
                {isEn ? 'Permanent Direct Link' : 'الرابط الدائم المباشر'}
              </span>
              <a
                href={permanentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#AD647D] hover:underline font-bold flex items-center gap-1"
              >
                <span>{isEn ? 'Open' : 'فتح'}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div
              dir="ltr"
              className="text-[11px] font-mono bg-white border border-pink-100 rounded-xl px-3 py-2 text-[#2D141E] truncate select-all"
            >
              {permanentUrl}
            </div>
          </div>

          {/* 4 Core Sharing Options */}
          <div className="grid grid-cols-2 gap-2.5">
            {/* 1. WhatsApp */}
            <a
              href={sharePayload.whatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'WhatsApp' : 'مشاركة واتساب'}</span>
            </a>

            {/* 2. Copy Permanent Link */}
            <button
              type="button"
              onClick={handleCopyPermanentLink}
              className={`flex items-center justify-center gap-2 py-3 px-3 rounded-2xl border text-xs font-bold transition cursor-pointer ${
                copiedLink
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-[#FFF4F7] hover:bg-[#F8DDE6] border-[#F8DDE6] text-[#AD647D]'
              }`}
            >
              {copiedLink ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
              <span>{copiedLink ? (isEn ? 'Copied!' : 'تم نسخ الرابط!') : isEn ? 'Copy Link' : 'نسخ الرابط'}</span>
            </button>

            {/* 3. Native Device Share */}
            <button
              type="button"
              onClick={handleNativeShare}
              className="flex items-center justify-center gap-2 py-3 px-3 rounded-2xl bg-white hover:bg-[#FFF9FA] border border-[#F8DDE6] text-[#2D141E] text-xs font-bold transition cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-[#AD647D] shrink-0" />
              <span>{isEn ? 'More Apps' : 'تطبيقات الجهاز'}</span>
            </button>

            {/* 4. Show / Download QR Code */}
            <button
              type="button"
              onClick={() => setShowQrPanel((prev) => !prev)}
              className={`flex items-center justify-center gap-2 py-3 px-3 rounded-2xl border text-xs font-bold transition cursor-pointer ${
                showQrPanel
                  ? 'bg-[#2D141E] text-[#FFF8E7] border-[#C9A46A]'
                  : 'bg-[#FFF8E7] hover:bg-[#FCEFC7] border-[#C9A46A]/60 text-[#9A7432]'
              }`}
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>{showQrPanel ? (isEn ? 'Hide QR Code' : 'إخفاء رمز QR') : isEn ? 'QR Code' : 'عرض رمز QR'}</span>
            </button>
          </div>

          {nativeFeedback && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold text-center animate-fadeIn">
              {nativeFeedback}
            </div>
          )}

          {/* Branded Scannable QR Preview & Download Section */}
          {showQrPanel && (
            <div className="rounded-3xl border border-[#C9A46A]/50 bg-gradient-to-b from-[#FFFDFD] to-[#FFF6F9] p-4 space-y-3 text-center animate-fadeIn">
              {isGeneratingQr ? (
                <div className="py-10 text-xs font-bold text-[#AD647D]">
                  {isEn ? 'Generating luxury QR card...' : 'جاري إنشاء بطاقة رمز QR...'}
                </div>
              ) : (
                <>
                  {brandedCardDataUrl && (
                    <div className="mx-auto max-w-[260px] rounded-2xl overflow-hidden border border-[#F8DDE6] shadow-md bg-white">
                      <img
                        src={brandedCardDataUrl}
                        alt={scanPrompt}
                        className="w-full h-auto block"
                      />
                    </div>
                  )}

                  <p className="text-[11px] font-bold text-[#5D2B3D]">{scanPrompt}</p>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={!brandedCardDataUrl}
                      onClick={() =>
                        brandedCardDataUrl &&
                        downloadDataUrlAsFile(
                          brandedCardDataUrl,
                          `flora-faten-${item.type}-${item.id}-card.png`
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white text-[11px] font-bold flex items-center gap-1.5 shadow-xs hover:brightness-105 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Download Card PNG' : 'تحميل بطاقة QR'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!cleanQrDataUrl}
                      onClick={() =>
                        cleanQrDataUrl &&
                        downloadDataUrlAsFile(
                          cleanQrDataUrl,
                          `flora-faten-${item.type}-${item.id}-qr.png`
                        )
                      }
                      className="px-3 py-2 rounded-xl bg-white hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[#4A2030] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#AD647D]" />
                      <span>{isEn ? 'QR Only PNG' : 'تحميل الرمز فقط'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!brandedCardDataUrl}
                      onClick={() =>
                        brandedCardDataUrl &&
                        printQrCardSheet({
                          title: item.name,
                          cardDataUrl: brandedCardDataUrl,
                          url: permanentUrl
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-[#FFF8E7] hover:bg-[#FCEFC7] border border-[#C9A46A]/60 text-[#9A7432] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Print' : 'طباعة'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
