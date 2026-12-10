import React from 'react';
import { PackageX, ArrowRight, Sparkles, ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

interface UnavailableItemViewProps {
  type: 'product' | 'package';
  isDeactivated?: boolean;
  onBackToStore: () => void;
  onBrowseCatalog: () => void;
}

export const UnavailableItemView: React.FC<UnavailableItemViewProps> = ({
  type,
  isDeactivated = true,
  onBackToStore,
  onBrowseCatalog
}) => {
  const { language } = useStore();

  const isEn = language === 'en';
  const title = isEn
    ? type === 'package'
      ? 'This package is currently unavailable'
      : 'This product is currently unavailable'
    : type === 'package'
      ? 'هذه الباقة غير متاحة حالياً'
      : 'هذا المنتج غير متاح حالياً';

  const description = isEn
    ? 'It may have been temporarily paused by the boutique or removed from the seasonal catalog. Explore our active luxury floral arrangements and gift packages below.'
    : isDeactivated
      ? 'عذراً، تم إيقاف عرض هذا العنصر مؤقتاً أو لم يعد متوفراً للطلب في الوقت الحالي، ولا يمكن إضافته إلى السلة.'
      : 'عذراً، تعذر العثور على المنتج أو الباقة المطلوبة؛ قد يكون قد حُذف أو تغيّر توفره في المتجر.';

  return (
    <div className="max-w-xl mx-auto my-12 sm:my-20 px-4 animate-fadeIn">
      <div className="bg-white rounded-3xl border border-[#F8DDE6] shadow-[0_14px_40px_-10px_rgba(173,100,125,0.16)] p-7 sm:p-10 text-center space-y-5 relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#E7A0B4] via-[#C9A46A] to-[#AD647D]" />

        <div className="w-16 h-16 mx-auto rounded-2xl bg-[#FFF4F7] border border-[#F8DDE6] flex items-center justify-center text-[#AD647D] shadow-xs">
          <PackageX className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/40 text-[11px] font-extrabold">
            <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
            <span>{isEn ? 'Flora Faten Boutique' : 'فلورا فاتن بوتيك'}</span>
          </span>
          <h1 className="text-lg sm:text-xl font-black text-[#2D141E]">{title}</h1>
          <p className="text-xs sm:text-sm text-[#5D2B3D]/80 leading-relaxed max-w-md mx-auto">
            {description}
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBrowseCatalog}
            className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-[#AD647D] to-[#8C465F] hover:brightness-105 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>
              {isEn
                ? type === 'package'
                  ? 'Browse Active Packages'
                  : 'Browse Active Products'
                : type === 'package'
                  ? 'تصفح الباقات المتاحة'
                  : 'تصفح المنتجات المتاحة'}
            </span>
          </button>

          <button
            type="button"
            onClick={onBackToStore}
            className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-[#FFF9FA] hover:bg-[#FFF0F4] text-[#4A2030] border border-[#F8DDE6] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <ArrowRight className="w-4 h-4 text-[#AD647D]" />
            <span>{isEn ? 'Return to Homepage' : 'العودة للصفحة الرئيسية'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
