import React, { useEffect } from 'react';
import { X, ChevronRight, ChevronLeft, ZoomIn, ZoomOut } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

interface ReviewImageLightboxProps {
  images: string[];
  initialIndex: number;
  reviewerName?: string;
  title?: string;
  onClose: () => void;
}

export const ReviewImageLightbox: React.FC<ReviewImageLightboxProps> = ({
  images,
  initialIndex,
  reviewerName,
  title,
  onClose
}) => {
  const { language } = useStore();
  const isEn = language === 'en';
  const [activeIndex, setActiveIndex] = React.useState(
    Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)))
  );
  const [zoomed, setZoomed] = React.useState(false);

  useEffect(() => {
    setActiveIndex(Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1))));
    setZoomed(false);
  }, [initialIndex, images.length]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (images.length > 1 && e.key === 'ArrowRight') {
        setActiveIndex((prev) =>
          isEn ? (prev + 1) % images.length : (prev - 1 + images.length) % images.length
        );
        setZoomed(false);
      }
      if (images.length > 1 && e.key === 'ArrowLeft') {
        setActiveIndex((prev) =>
          isEn ? (prev - 1 + images.length) % images.length : (prev + 1) % images.length
        );
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [images.length, onClose, isEn]);

  if (!images || images.length === 0) return null;
  const currentUrl = images[activeIndex];

  return (
    <div
      className="fixed inset-0 z-[80] bg-[#1E0E15]/88 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || (isEn ? 'Review photo gallery' : 'معرض صور التقييم')}
    >
      <div
        className="relative w-full max-w-3xl bg-white rounded-3xl border border-[#F8DDE6] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#F8DDE6] bg-[#FFF9FA]">
          <div className="flex items-center gap-2 text-xs text-[#2D141E] min-w-0">
            <span className="font-bold truncate">{title || (isEn ? 'Customer Review Photos' : 'صور تجربة العميل')}</span>
            {reviewerName && (
              <>
                <span className="text-[#AD647D]/50" aria-hidden="true">·</span>
                <span className="text-[#AD647D] font-semibold truncate">{reviewerName}</span>
              </>
            )}
            <span className="text-[#AD647D]/50" aria-hidden="true">·</span>
            <span className="tabular-nums text-[#5D2B3D]/70 font-medium shrink-0">
              {activeIndex + 1} / {images.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="min-w-[38px] min-h-[38px] px-3 rounded-xl bg-white border border-[#F8DDE6] text-[#AD647D] hover:bg-[#FFF0F4] transition flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
              title={zoomed ? (isEn ? 'Zoom out' : 'تصغير الصورة') : (isEn ? 'Zoom in' : 'تكبير الصورة')}
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              <span className="hidden sm:inline">{zoomed ? (isEn ? 'Zoom Out' : 'تصغير') : (isEn ? 'Zoom In' : 'تكبير')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white border border-[#F8DDE6] text-[#2D141E] hover:bg-[#AD647D] hover:text-white transition flex items-center justify-center cursor-pointer"
              aria-label={isEn ? 'Close gallery' : 'إغلاق المعرض'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Image Stage */}
        <div className="relative bg-[#1A0D12]/5 flex items-center justify-center min-h-[280px] max-h-[65vh] overflow-auto p-3 sm:p-6">
          <img
            src={currentUrl}
            alt={isEn ? `Review photo ${activeIndex + 1}` : `صورة تقييم ${activeIndex + 1}`}
            referrerPolicy="no-referrer"
            onClick={() => setZoomed((z) => !z)}
            className={`max-h-[58vh] rounded-2xl object-contain transition-transform duration-200 cursor-zoom-in select-none ${
              zoomed ? 'scale-150 cursor-zoom-out' : 'scale-100'
            }`}
          />

          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
                  setZoomed(false);
                }}
                className={`absolute ${isEn ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 border border-[#F8DDE6] text-[#AD647D] hover:bg-[#AD647D] hover:text-white shadow-md flex items-center justify-center transition cursor-pointer`}
                aria-label={isEn ? 'Previous photo' : 'الصورة السابقة'}
              >
                {isEn ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveIndex((prev) => (prev + 1) % images.length);
                  setZoomed(false);
                }}
                className={`absolute ${isEn ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 border border-[#F8DDE6] text-[#AD647D] hover:bg-[#AD647D] hover:text-white shadow-md flex items-center justify-center transition cursor-pointer`}
                aria-label={isEn ? 'Next photo' : 'الصورة التالية'}
              >
                {isEn ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
              </button>
            </>
          )}
        </div>

        {/* Thumbnail Strip */}
        {images.length > 1 && (
          <div className="flex items-center justify-center gap-2.5 p-3 bg-[#FFF9FA] border-t border-[#F8DDE6] overflow-x-auto">
            {images.map((img, idx) => (
              <button
                key={`${img}-${idx}`}
                type="button"
                onClick={() => {
                  setActiveIndex(idx);
                  setZoomed(false);
                }}
                className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                  idx === activeIndex
                    ? 'border-[#C9A46A] ring-2 ring-[#C9A46A]/30 scale-105'
                    : 'border-[#F8DDE6] opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={img}
                  alt={isEn ? `Thumbnail ${idx + 1}` : `مصغرة ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
