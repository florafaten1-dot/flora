import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Gift,
  Package
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../products/ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { Product, GiftPackage } from '../../types';

interface OccasionsSectionProps {
  onNavigate: (tab: string) => void;
  onOpenProductDetails: (product: Product) => void;
  onOpenPackageDetails?: (pkg: GiftPackage) => void;
}

export const OccasionsSection: React.FC<OccasionsSectionProps> = ({
  onNavigate,
  onOpenProductDetails,
  onOpenPackageDetails
}) => {
  const { visibleProducts, visiblePackages, activeOccasions, language } = useStore();
  const isEn = language === 'en';
  const ForwardArrow = isEn ? ArrowRight : ArrowLeft;
  const [selectedOccasion, setSelectedOccasion] = useState<string>(
    activeOccasions[0]?.id || 'celebrations'
  );

  useEffect(() => {
    if (activeOccasions.length > 0 && !activeOccasions.some((o) => o.id === selectedOccasion)) {
      setSelectedOccasion(activeOccasions[0].id);
    }
  }, [activeOccasions, selectedOccasion]);

  if (activeOccasions.length === 0) {
    return null;
  }

  const activeOccasionInfo = activeOccasions.find((o) => o.id === selectedOccasion) || activeOccasions[0];

  const occasionProducts = visibleProducts.filter(
    (p) => p.occasions && p.occasions.includes(activeOccasionInfo.id)
  );
  const occasionPackages = visiblePackages.filter(
    (pkg) => pkg.occasionIds && pkg.occasionIds.includes(activeOccasionInfo.id)
  );

  return (
    <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 w-full max-w-full overflow-hidden space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] text-xs font-bold mb-2">
            <Gift className="w-3.5 h-3.5 text-[#C9A46A]" />
            <span>{isEn ? 'Tailored for Every Joyful Moment' : 'تنسيقات مخصصة لكل لحظة سعيدة'}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
            {isEn ? 'Gifts & Flowers by Occasion' : 'الهدايا والزهور حسب المناسبة'}
          </h2>
          <p className="text-xs text-gray-500 mt-1 max-w-xl">
            {isEn
              ? 'Select an occasion to explore rose bouquets, curated packages, Belgian chocolates, and balloons.'
              : 'اختر المناسبة واستكشف باقات الجوري، البكجات المنسقة، الشوكولاتة البلجيكية، والبالونات لتعبر عن مشاعرك بصدق.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate(`occ_${activeOccasionInfo.id}`)}
          className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
        >
          <span>{isEn ? 'View All Occasion Gifts' : 'عرض كافة هدايا المناسبة'}</span>
          <ForwardArrow className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Occasions Tabs */}
      <div className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto pb-2 pt-1 no-scrollbar scroll-smooth w-full max-w-full">
        {activeOccasions.map((occ) => {
          const isSelected = activeOccasionInfo.id === occ.id;
          const prodCount = visibleProducts.filter((p) => p.occasions && p.occasions.includes(occ.id)).length;
          const pkgCount = visiblePackages.filter((pkg) => pkg.occasionIds && pkg.occasionIds.includes(occ.id)).length;
          const count = prodCount + pkgCount;

          return (
            <button
              key={occ.id}
              type="button"
              onClick={() => setSelectedOccasion(occ.id)}
              className={`py-2 px-3.5 sm:px-4.5 rounded-2xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-2 cursor-pointer shadow-2xs ${
                isSelected
                  ? 'bg-gradient-to-r from-[#AD647D] via-[#944D66] to-[#8C465F] text-white shadow-md scale-102 border-transparent'
                  : 'bg-white hover:bg-[#FFF5F7] text-[#4A2030] border border-[#F8DDE6]'
              }`}
            >
              <span className="text-sm">{occ.emoji}</span>
              <span>{isEn && occ.nameEn ? occ.nameEn : occ.name}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-pink-100/70 text-[#AD647D]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Occasion Spotlight Banner */}
      <div className="p-4 sm:p-6 rounded-3xl bg-gradient-to-r from-[#FFF5F7] via-[#FFF9FA] to-[#FFF0F4] border border-[#F8DDE6] flex flex-col md:flex-row items-center justify-between gap-4 shadow-xs">
        <div className={`flex items-center gap-3.5 min-w-0 text-center ${isEn ? 'sm:text-left' : 'sm:text-right'}`}>
          <div className="w-12 h-12 rounded-2xl bg-white text-[#AD647D] flex items-center justify-center text-2xl shadow-sm border border-[#F8DDE6] shrink-0">
            {activeOccasionInfo.emoji}
          </div>
          <div>
            <div className="flex items-center gap-2 justify-center sm:justify-start flex-wrap">
              <h3 className="text-base font-black text-[#2D141E] font-serif-lux">
                {isEn && activeOccasionInfo.nameEn ? activeOccasionInfo.nameEn : activeOccasionInfo.name}
              </h3>
              {(isEn ? (activeOccasionInfo.badgeEn || activeOccasionInfo.badge) : activeOccasionInfo.badge) && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#AD647D] text-white">
                  {isEn ? (activeOccasionInfo.badgeEn || activeOccasionInfo.badge) : activeOccasionInfo.badge}
                </span>
              )}
            </div>
            {(isEn ? (activeOccasionInfo.descriptionEn || activeOccasionInfo.description) : activeOccasionInfo.description) && (
              <p className="text-xs text-[#5D2B3D]/80 mt-0.5">
                {isEn ? (activeOccasionInfo.descriptionEn || activeOccasionInfo.description) : activeOccasionInfo.description}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate(`occ_${activeOccasionInfo.id}`)}
          className="shrink-0 py-2.5 px-5 rounded-xl bg-white border border-[#F8DDE6] hover:border-[#AD647D] text-[#AD647D] hover:bg-[#AD647D] hover:text-white text-xs font-bold transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
        >
          <span>{isEn ? 'Browse Full Occasion' : 'تصفح كامل القسم في المتجر'}</span>
          <ForwardArrow className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Occasion Content */}
      {occasionProducts.length === 0 && occasionPackages.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-8 text-center text-gray-400 max-w-md mx-auto space-y-1.5 shadow-xs">
          <p className="text-xs font-bold text-[#2D141E]">
            {isEn
              ? 'No items currently listed for this occasion'
              : 'لا توجد منتجات أو باقات معروضة لهذه المناسبة حالياً'}
          </p>
          <p className="text-[11px] text-gray-400">
            {isEn
              ? 'Explore other occasions or contact our team for custom styling.'
              : 'يمكنك تصفح باقي المناسبات أو طلب تنسيق خاص عبر خدمة العملاء.'}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {occasionPackages.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-black text-[#AD647D]">
                <Package className="w-4 h-4 text-[#C9A46A]" />
                <span>
                  {isEn
                    ? `Packages for ${activeOccasionInfo.nameEn || activeOccasionInfo.name} (${occasionPackages.length})`
                    : `البكجات المنسقة لمناسبة ${activeOccasionInfo.name} (${occasionPackages.length})`}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
                {occasionPackages.map((pkg) => (
                  <PackageCard
                    key={pkg.id}
                    pkg={pkg}
                    onOpenDetails={(selected) => onOpenPackageDetails?.(selected)}
                  />
                ))}
              </div>
            </div>
          )}

          {occasionProducts.length > 0 && (
            <div className="space-y-3">
              {occasionPackages.length > 0 && (
                <div className="flex items-center gap-2 text-xs font-black text-[#2D141E]">
                  <span>
                    {isEn
                      ? `Selected Products (${occasionProducts.length})`
                      : `المنتجات والباقات المختارة (${occasionProducts.length})`}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
                {occasionProducts.map((prod) => (
                  <ProductCard
                    key={prod.id}
                    product={prod}
                    onOpenDetails={onOpenProductDetails}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
