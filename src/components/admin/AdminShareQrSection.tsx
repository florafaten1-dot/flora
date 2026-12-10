import React, { useEffect, useState } from 'react';
import {
  QrCode,
  Copy,
  Check,
  ExternalLink,
  Download,
  Printer,
  Share2,
  MessageCircle,
  Sparkles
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

interface AdminShareQrSectionProps {
  type: 'product' | 'package';
  itemId?: string;
  itemName?: string;
  description?: string;
  currentPrice?: number;
  isActive?: boolean;
}

export const AdminShareQrSection: React.FC<AdminShareQrSectionProps> = ({
  type,
  itemId,
  itemName,
  description,
  currentPrice = 0,
  isActive = true
}) => {
  const { settings } = useStore();
  const [copiedLink, setCopiedLink] = useState(false);
  const [cleanQrUrl, setCleanQrUrl] = useState('');
  const [brandedCardUrl, setBrandedCardUrl] = useState('');
  const [previewMode, setPreviewMode] = useState<'card' | 'qr'>('card');
  const [loadingQr, setLoadingQr] = useState(false);

  const permanentUrl = React.useMemo(() => {
    if (!itemId) return '';
    return type === 'package'
      ? getPermanentPackageUrl(itemId, settings.publicSiteUrl)
      : getPermanentProductUrl(itemId, settings.publicSiteUrl);
  }, [type, itemId, settings.publicSiteUrl]);

  const sharePayload = React.useMemo(() => {
    if (!permanentUrl || !itemName) return null;
    return buildShareMessage({
      type,
      name: itemName,
      shortDescription: description,
      currentPrice,
      url: permanentUrl,
      language: 'ar'
    });
  }, [type, itemName, description, currentPrice, permanentUrl]);

  useEffect(() => {
    if (!itemId || !permanentUrl) {
      setCleanQrUrl('');
      setBrandedCardUrl('');
      return;
    }

    let cancelled = false;
    setLoadingQr(true);

    Promise.all([
      generateCleanQrDataUrl(permanentUrl, { width: 640, margin: 4 }),
      generateBrandedQrCardDataUrl({
        type,
        itemName: itemName || (type === 'package' ? 'باقة Flora Faten' : 'منتج Flora Faten'),
        url: permanentUrl,
        storeName: settings.storeName,
        logoUrl: settings.logoUrl
      })
    ])
      .then(([qr, card]) => {
        if (cancelled) return;
        setCleanQrUrl(qr);
        setBrandedCardUrl(card);
      })
      .finally(() => {
        if (!cancelled) setLoadingQr(false);
      });

    return () => {
      cancelled = true;
    };
  }, [itemId, type, itemName, permanentUrl, settings.storeName, settings.logoUrl]);

  const handleCopyLink = async () => {
    if (!permanentUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(permanentUrl);
      } else {
        const el = document.createElement('textarea');
        el.value = permanentUrl;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDirectShare = async () => {
    if (!sharePayload) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: sharePayload.title,
          text: sharePayload.text,
          url: sharePayload.url
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopyLink();
  };

  return (
    <div className="p-4 rounded-2xl bg-gradient-to-br from-[#FFF9FA] via-[#FFFDFD] to-[#FFF8EE] border border-[#C9A46A]/45 space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-pink-100 pb-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#FFF4F7] border border-[#F8DDE6] flex items-center justify-center text-[#AD647D]">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-extrabold text-[#2D141E]">المشاركة ورمز QR</h4>
            <p className="text-[10px] text-[#9A7432] font-semibold">
              {type === 'package'
                ? 'رابط دائم وبطاقة QR قابلة للطباعة لهذه الباقة'
                : 'رابط دائم وبطاقة QR قابلة للطباعة لهذا المنتج'}
            </p>
          </div>
        </div>

        {itemId && !isActive && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
            مخفي عن العملاء حالياً
          </span>
        )}
      </div>

      {!itemId ? (
        <div className="p-3 rounded-xl bg-white border border-dashed border-[#E7A0B4] text-[11px] text-[#5D2B3D] flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#C9A46A] shrink-0" />
          <span>
            سيتم إنشاء الرابط الدائم ورمز QR الفريد تلقائياً فور حفظ {type === 'package' ? 'الباقة' : 'المنتج'} لأول مرة، ويمكنك الضغط على <strong>&quot;حفظ وعرض الرابط وQR&quot;</strong> بالأسفل لإنشائه فوراً.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
          {/* QR & Card Visual Preview */}
          <div className="sm:col-span-5 flex flex-col items-center gap-2 bg-white p-3 rounded-2xl border border-[#F8DDE6]">
            <div className="flex items-center gap-1 bg-[#FFF9FA] p-1 rounded-xl border border-pink-100 text-[10px] w-full">
              <button
                type="button"
                onClick={() => setPreviewMode('card')}
                className={`flex-1 py-1 rounded-lg font-bold transition cursor-pointer ${
                  previewMode === 'card'
                    ? 'bg-[#AD647D] text-white'
                    : 'text-[#5D2B3D] hover:bg-pink-50'
                }`}
              >
                بطاقة الطباعة
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('qr')}
                className={`flex-1 py-1 rounded-lg font-bold transition cursor-pointer ${
                  previewMode === 'qr'
                    ? 'bg-[#AD647D] text-white'
                    : 'text-[#5D2B3D] hover:bg-pink-50'
                }`}
              >
                رمز QR خام
              </button>
            </div>

            {loadingQr ? (
              <div className="w-36 h-40 flex items-center justify-center text-[11px] text-[#AD647D] font-semibold">
                جاري توليد الرمز...
              </div>
            ) : (
              <div className="w-full max-w-[165px] rounded-xl overflow-hidden border border-pink-100 bg-white shadow-2xs">
                <img
                  src={previewMode === 'card' ? brandedCardUrl || cleanQrUrl : cleanQrUrl}
                  alt={itemName || 'QR Code'}
                  className="w-full h-auto block"
                />
              </div>
            )}

            <span className="text-[10px] text-[#5D2B3D] font-bold">
              {type === 'package' ? 'امسحي الرمز لمشاهدة الباقة' : 'امسحي الرمز لمشاهدة المنتج'}
            </span>
          </div>

          {/* Permanent URL & Controls */}
          <div className="sm:col-span-7 space-y-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#4A2030]">
                الرابط الدائم الفريد:
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  value={permanentUrl}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="flex-1 bg-white border border-[#F8DDE6] rounded-xl px-2.5 py-2 text-[11px] font-mono text-[#2D141E] select-all"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`px-3 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0 ${
                    copiedLink
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#FFF4F7] hover:bg-[#F8DDE6] text-[#AD647D] border border-[#F8DDE6]'
                  }`}
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'تم النسخ' : 'نسخ الرابط'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <a
                href={permanentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-2.5 rounded-xl bg-white hover:bg-[#FFF4F7] border border-[#F8DDE6] text-[#2D141E] font-bold flex items-center justify-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#AD647D]" />
                <span>فتح الرابط</span>
              </a>

              {sharePayload && (
                <a
                  href={sharePayload.whatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>مشاركة واتساب</span>
                </a>
              )}

              <button
                type="button"
                disabled={!brandedCardUrl}
                onClick={() =>
                  brandedCardUrl &&
                  downloadDataUrlAsFile(
                    brandedCardUrl,
                    `flora-faten-${type}-${itemId}-card.png`
                  )
                }
                className="py-2 px-2.5 rounded-xl bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل البطاقة PNG</span>
              </button>

              <button
                type="button"
                disabled={!cleanQrUrl}
                onClick={() =>
                  cleanQrUrl &&
                  downloadDataUrlAsFile(cleanQrUrl, `flora-faten-${type}-${itemId}-qr.png`)
                }
                className="py-2 px-2.5 rounded-xl bg-white hover:bg-[#FFF4F7] border border-[#F8DDE6] text-[#4A2030] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <QrCode className="w-3.5 h-3.5 text-[#AD647D]" />
                <span>تحميل QR فقط</span>
              </button>

              <button
                type="button"
                disabled={!brandedCardUrl}
                onClick={() =>
                  brandedCardUrl &&
                  printQrCardSheet({
                    title: itemName || 'Flora Faten',
                    cardDataUrl: brandedCardUrl,
                    url: permanentUrl
                  })
                }
                className="py-2 px-2.5 rounded-xl bg-[#FFF8E7] hover:bg-[#FCEFC7] border border-[#C9A46A]/60 text-[#9A7432] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة رمز QR</span>
              </button>

              <button
                type="button"
                onClick={handleDirectShare}
                className="py-2 px-2.5 rounded-xl bg-white hover:bg-[#FFF4F7] border border-[#F8DDE6] text-[#AD647D] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>مشاركة سريعة</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
