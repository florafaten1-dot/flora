import React, { useState } from 'react';
import { Gift, Eye, ShoppingBag, CheckCircle2, Sparkles, AlertCircle, Share2 } from 'lucide-react';
import { GiftPackage } from '../../types';
import { useStore } from '../../context/StoreContext';
import { resolveCurrentPackagePrice } from '../../lib/shareLinks';
import { resolveItemPriceSummary } from '../../lib/discountUtils';
import { ShareItemModal, ShareItemTarget } from '../common/ShareItemModal';

interface PackageCardProps {
  pkg: GiftPackage;
  onOpenDetails: (pkg: GiftPackage) => void;
  compact?: boolean;
}

export const PackageCard: React.FC<PackageCardProps> = ({ pkg, onOpenDetails, compact = false }) => {
  const { addPackageToCart, visibleProducts, occasions, language } = useStore();
  const [shareTarget, setShareTarget] = useState<ShareItemTarget | null>(null);

  // Compute live available stock across all component products (and their selected colors)
  const stockAnalysis = React.useMemo(() => {
    if (!pkg.items || pkg.items.length === 0) {
      return { availableCount: 0, isAvailable: false, resolvedItems: [] as { name: string; quantity: number; colorName?: string }[] };
    }

    let minCapacity = Infinity;
    let allComponentsActive = true;
    const resolvedItems: { name: string; quantity: number; colorName?: string }[] = [];

    for (const item of pkg.items) {
      const prod = visibleProducts.find((p) => p.id === item.productId);
      if (!prod || prod.isActive === false) {
        allComponentsActive = false;
        minCapacity = 0;
        resolvedItems.push({
          name: item.productName || (language === 'en' ? 'Unavailable item' : 'منتج غير متاح'),
          quantity: item.quantity,
          colorName: item.colorName
        });
        continue;
      }

      let unitAvail = typeof prod.stock === 'number' ? prod.stock : 0;
      if (item.colorId && Array.isArray(prod.colors) && prod.colors.length > 0) {
        const matchedColor = prod.colors.find((c) => c.id === item.colorId);
        if (!matchedColor || matchedColor.isActive === false) {
          unitAvail = 0;
        } else {
          unitAvail = Math.min(unitAvail, typeof matchedColor.stock === 'number' ? matchedColor.stock : 0);
        }
      }

      const cap = item.quantity > 0 ? Math.floor(unitAvail / item.quantity) : 0;
      minCapacity = Math.min(minCapacity, cap);

      const matchedColor =
        item.colorId && Array.isArray(prod.colors)
          ? prod.colors.find((c) => c.id === item.colorId)
          : undefined;
      const localizedColor = matchedColor
        ? (language === 'en' && matchedColor.nameEn ? matchedColor.nameEn : matchedColor.name)
        : item.colorName;

      resolvedItems.push({
        name: language === 'en' && prod.nameEn ? prod.nameEn : prod.name,
        quantity: item.quantity,
        colorName: localizedColor
      });
    }

    const availableCount = minCapacity === Infinity ? 0 : Math.max(0, minCapacity);
    return {
      availableCount,
      isAvailable: allComponentsActive && availableCount > 0,
      resolvedItems
    };
  }, [pkg.items, visibleProducts, language]);

  const baseOrig =
    typeof pkg.originalPrice === 'number' && pkg.originalPrice > pkg.price ? pkg.originalPrice : null;
  const priceSummary = resolveItemPriceSummary(pkg.price, baseOrig, pkg.sizes);
  const hasDiscount = priceSummary.hasDiscount;
  const discountPercent = priceSummary.discountPercent;
  const displayPrice = priceSummary.currentPrice;
  const displayOrigPrice = priceSummary.originalPrice;

  const pkgOccasions = (pkg.occasionIds || [])
    .map((id) => occasions.find((o) => o.id === id))
    .filter(Boolean);

  const displayName = language === 'en' && pkg.nameEn ? pkg.nameEn : pkg.name;
  const displayDesc = language === 'en' && pkg.descriptionEn ? pkg.descriptionEn : pkg.description;

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!stockAnalysis.isAvailable) return;
    const defaultSize = pkg.sizes && pkg.sizes.length > 0 ? pkg.sizes[0] : undefined;
    addPackageToCart(pkg, 1, undefined, defaultSize, []);
  };

  if (compact) {
    const isEn = language === 'en';
    const currencyLabel = isEn ? 'SAR' : 'ر.س';
    return (
      <article data-testid="compact-package-card" className="bg-white border border-[#F8DDE6] rounded-2xl overflow-hidden flex flex-col h-full">
        <div className="relative aspect-4/5 bg-[#FFF5F7]">
          <button type="button" onClick={() => onOpenDetails(pkg)} aria-label={displayName} className="block w-full h-full cursor-pointer">
            {pkg.image ? <img src={pkg.image} alt={displayName} loading="lazy" className="w-full h-full object-cover" /> : (
              <span className="flex w-full h-full items-center justify-center text-sm text-[#AD647D]">{isEn ? 'Image coming soon' : 'الصورة قريباً'}</span>
            )}
          </button>
          {hasDiscount && (
            <span className="absolute top-2 start-2 bg-[#A63A50] text-white text-[10px] font-bold px-2 py-1 rounded-md">
              {isEn ? `-${discountPercent}%` : `خصم ${discountPercent}%`}
            </span>
          )}
        </div>
        <div className="p-2.5 sm:p-4 flex flex-col gap-2 flex-1">
          <h3 className="font-bold text-sm sm:text-base text-[#2D141E] leading-snug">
            <button type="button" onClick={() => onOpenDetails(pkg)} className="text-start cursor-pointer">{displayName}</button>
          </h3>
          <div className="flex flex-wrap items-baseline gap-1 tabular-nums">
            <span className="font-bold text-base sm:text-lg text-[#AD647D]">{displayPrice} {currencyLabel}</span>
            {hasDiscount && displayOrigPrice !== null && <span className="line-through text-xs text-gray-500">{displayOrigPrice} {currencyLabel}</span>}
          </div>
          <button type="button" onClick={() => onOpenDetails(pkg)} aria-label={`${isEn ? 'View package' : 'عرض البكج'} ${displayName}`} className="mt-auto w-full min-h-10 rounded-lg px-2 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs sm:text-sm font-bold cursor-pointer">
            {stockAnalysis.isAvailable ? (isEn ? 'View package' : 'عرض البكج') : (isEn ? 'Unavailable' : 'غير متوفر')}
          </button>
        </div>
      </article>
    );
  }

  return (
    <div
      onClick={() => onOpenDetails(pkg)}
      className="group relative bg-white rounded-3xl border border-[#F8DDE6] hover:border-[#C9A46A] shadow-xs hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col cursor-pointer"
    >
      {/* Image Header */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-gradient-to-br from-[#FFF4F7] via-[#FFF9FA] to-[#FFF8E7]">
        {pkg.image ? (
          <img
            src={pkg.image}
            alt={displayName}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#AD647D]/60 p-6 text-center">
            <Gift className="w-12 h-12 text-[#C9A46A] mb-2" />
            <span className="text-xs font-bold text-[#AD647D]">{displayName}</span>
          </div>
        )}

        {/* Top Badges */}
        <div className="absolute top-3 right-3 left-3 flex items-start justify-between gap-2 pointer-events-none">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-[#2D141E]/90 text-[#FFF8E7] border border-[#C9A46A]/60 backdrop-blur-xs shadow-xs">
            <Sparkles className="w-3 h-3 text-[#C9A46A]" />
            <span>{language === 'en' ? 'Curated Package' : 'باقة منسقة متكاملة'}</span>
          </span>

          {hasDiscount && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white shadow-xs tabular-nums">
              {language === 'en' ? `Save ${discountPercent}%` : `وفر ${discountPercent}%`}
            </span>
          )}
        </div>

        {/* Out of stock overlay */}
        {!stockAnalysis.isAvailable && (
          <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex items-center justify-center">
            <span className="px-4 py-1.5 rounded-full bg-white/95 text-red-700 text-xs font-extrabold shadow-md flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" />
              <span>{language === 'en' ? 'Temporarily unavailable' : 'غير متوفرة مؤقتاً'}</span>
            </span>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2.5">
          {/* Occasion pills */}
          {pkgOccasions.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {pkgOccasions.slice(0, 3).map((occ) => (
                <span
                  key={occ!.id}
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF4F7] text-[#AD647D] border border-[#F8DDE6]"
                >
                  {occ!.emoji} {language === 'en' ? (occ!.nameEn || occ!.name) : occ!.name}
                </span>
              ))}
            </div>
          )}

          <h3 className="text-sm sm:text-base font-extrabold text-[#2D141E] line-clamp-1 group-hover:text-[#AD647D] transition">
            {displayName}
          </h3>

          {displayDesc && (
            <p className="text-xs text-gray-500 line-clamp-2 leading-relaxed">
              {displayDesc}
            </p>
          )}

          {/* Included Products Breakdown */}
          <div className="bg-[#FFF9FA] border border-[#F8DDE6]/80 rounded-2xl p-2.5 space-y-1">
            <div className="text-[10px] font-extrabold text-[#9A7432] flex items-center gap-1">
              <Gift className="w-3 h-3 text-[#C9A46A]" />
              <span>
                {language === 'en'
                  ? `Package contents (${stockAnalysis.resolvedItems.length}):`
                  : `محتويات الباقة (${stockAnalysis.resolvedItems.length}):`}
              </span>
            </div>
            <div className="space-y-1 max-h-20 overflow-hidden">
              {stockAnalysis.resolvedItems.slice(0, 3).map((it, idx) => (
                <div key={idx} className="flex items-center justify-between text-[11px] text-[#4A2030]">
                  <span className="truncate flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-[#AD647D] shrink-0" />
                    <span className="truncate">
                      {it.name}
                      {it.colorName ? ` (${it.colorName})` : ''}
                    </span>
                  </span>
                  <span className="font-bold text-[#AD647D] shrink-0 mx-1 tabular-nums">×{it.quantity}</span>
                </div>
              ))}
              {stockAnalysis.resolvedItems.length > 3 && (
                <div className="text-[10px] text-[#AD647D] font-bold">
                  {language === 'en'
                    ? `+ ${stockAnalysis.resolvedItems.length - 3} more items...`
                    : `+ ${stockAnalysis.resolvedItems.length - 3} عناصر إضافية...`}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Price & CTA */}
        <div className="pt-3 border-t border-[#F8DDE6]/70 flex items-center justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-1.5 flex-wrap tabular-nums">
              <span className="text-lg font-black text-[#AD647D]">{displayPrice}</span>
              <span className="text-[11px] font-bold text-[#AD647D]">{language === 'en' ? 'SAR' : 'ر.س'}</span>
              {hasDiscount && displayOrigPrice !== null && (
                <span className="text-xs text-gray-400 line-through font-medium mx-0.5">
                  {displayOrigPrice} {language === 'en' ? 'SAR' : 'ر.س'}
                </span>
              )}
            </div>
            {pkg.sizes && pkg.sizes.length > 1 && (
              <span className="text-[10px] text-[#C9A46A] font-semibold block">
                {language === 'en'
                  ? `Available in ${pkg.sizes.length} sizes`
                  : `متوفر بـ ${pkg.sizes.length} أحجام`}
              </span>
            )}
            {stockAnalysis.isAvailable && (
              <span className="text-[10px] text-emerald-700 font-semibold block tabular-nums">
                {language === 'en'
                  ? `Available (${stockAnalysis.availableCount})`
                  : `متاح (${stockAnalysis.availableCount} باقة)`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const { currentPrice } = resolveCurrentPackagePrice(pkg);
                setShareTarget({
                  type: 'package',
                  id: pkg.id,
                  name: displayName,
                  description: displayDesc,
                  currentPrice,
                  imageUrl: pkg.image
                });
              }}
              className="p-2.5 rounded-xl bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/40 hover:bg-[#FCEFC7] transition cursor-pointer"
              title={language === 'en' ? 'Share package or QR code' : 'مشاركة الباقة أو رمز QR'}
              aria-label={language === 'en' ? 'Share package' : 'مشاركة الباقة'}
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetails(pkg);
              }}
              className="p-2.5 rounded-xl bg-[#FFF4F7] text-[#AD647D] hover:bg-[#F8DDE6] transition cursor-pointer"
              title={language === 'en' ? 'View package details' : 'عرض تفاصيل الباقة'}
              aria-label={language === 'en' ? 'View package details' : 'عرض تفاصيل الباقة'}
            >
              <Eye className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!stockAnalysis.isAvailable}
              onClick={handleQuickAdd}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                stockAnalysis.isAvailable
                  ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white hover:shadow-md active:scale-95'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{language === 'en' ? 'Add to Cart' : 'أضف للسلة'}</span>
            </button>
          </div>
        </div>
      </div>

      <ShareItemModal item={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
};
