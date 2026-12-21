import React, { useEffect, useRef } from 'react';
import { Search, X, Gift, ShoppingBag, ArrowUpRight } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { resolveProductDiscount } from '../../lib/discountUtils';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onSelectProduct: (productId: string) => void;
  onSelectPackage: (packageId: string) => void;
  onNavigate: (tab: string) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  searchQuery,
  setSearchQuery,
  onSelectProduct,
  onSelectPackage,
  onNavigate
}) => {
  const { visibleProducts, visiblePackages, visibleCategories, language } = useStore();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isEn = language === 'en';

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const trimmedSearch = searchQuery.trim().toLowerCase();

  const searchProductResults = trimmedSearch
    ? visibleProducts
        .filter(
          (p) =>
            p.name.toLowerCase().includes(trimmedSearch) ||
            (p.nameEn && p.nameEn.toLowerCase().includes(trimmedSearch)) ||
            p.description.toLowerCase().includes(trimmedSearch) ||
            (p.descriptionEn && p.descriptionEn.toLowerCase().includes(trimmedSearch)) ||
            (p.categoryName && p.categoryName.toLowerCase().includes(trimmedSearch)) ||
            (p.categoryNameEn && p.categoryNameEn.toLowerCase().includes(trimmedSearch))
        )
        .slice(0, 6)
    : [];

  const searchPackageResults = trimmedSearch
    ? visiblePackages
        .filter(
          (pkg) =>
            pkg.name.toLowerCase().includes(trimmedSearch) ||
            (pkg.nameEn && pkg.nameEn.toLowerCase().includes(trimmedSearch)) ||
            (pkg.description && pkg.description.toLowerCase().includes(trimmedSearch)) ||
            (pkg.descriptionEn && pkg.descriptionEn.toLowerCase().includes(trimmedSearch))
        )
        .slice(0, 4)
    : [];

  const totalSearchCount = searchProductResults.length + searchPackageResults.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2D141E]/50 backdrop-blur-xs flex items-start justify-center pt-12 sm:pt-20 p-3 sm:p-4 animate-fadeIn"
      dir={isEn ? 'ltr' : 'rtl'}
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Search Flora Faten Store' : 'البحث في متجر فلورا فاتن'}
      data-testid="search-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-[#F8DDE6] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#FFF9FA] to-white border-b border-[#F8DDE6] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-black text-[#AD647D]">
            <Search className="w-4 h-4 text-[#C9A46A]" />
            <span>{isEn ? 'Search Flora Faten' : 'البحث في متجر فلورا فاتن'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close search' : 'إغلاق البحث'}
            className="w-11 h-11 rounded-xl hover:bg-[#FFF0F4] text-gray-500 hover:text-[#AD647D] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Input */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Search bouquets, floral boxes, chocolate, or gift packages...'
                  : 'ابحث عن باقة ورد، بوكس، بالون، شوكولاتة أو بكج...'
              }
              className={`w-full min-h-[48px] bg-[#FFF9FA] border border-[#E7A0B4] rounded-2xl py-2.5 text-sm text-[#2D141E] placeholder-[#AD647D]/60 focus:outline-hidden focus:ring-2 focus:ring-[#E7A0B4]/30 ${
                isEn ? 'pl-11 pr-10' : 'pr-11 pl-10'
              }`}
            />
            <Search
              className={`w-4 h-4 text-[#AD647D] absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                isEn ? 'left-4' : 'right-4'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isEn ? 'Clear search' : 'مسح البحث'}
                className={`w-9 h-9 rounded-full hover:bg-[#F8DDE6]/50 text-[#AD647D] flex items-center justify-center absolute top-1/2 -translate-y-1/2 cursor-pointer ${
                  isEn ? 'right-1.5' : 'left-1.5'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Category Pills when input is empty */}
          {!trimmedSearch && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                <span>{isEn ? 'Quick Browse Categories' : 'تصفح سريع حسب القسم'}</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('products');
                  }}
                  className="text-[#C9A46A] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>{isEn ? 'All Products' : 'كل المنتجات'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleCategories.slice(0, 6).map((cat) => (
                  <button
                    key={cat.id || cat.slug}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate(`cat_${cat.slug}`);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FFF9FA] hover:bg-[#FFF0F4] border border-[#F8DDE6] text-xs font-semibold text-[#4A2030] transition cursor-pointer"
                  >
                    {isEn && cat.nameEn ? cat.nameEn : cat.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Search Results */}
          {trimmedSearch && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#AD647D] px-1">
                <span>
                  {isEn ? `Results (${totalSearchCount})` : `نتائج البحث (${totalSearchCount})`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('products');
                  }}
                  className="text-[#C9A46A] hover:underline cursor-pointer"
                >
                  {isEn ? 'Open Store Catalog' : 'عرض الكل في المتجر'}
                </button>
              </div>

              {totalSearchCount > 0 ? (
                <div className="max-h-[52vh] overflow-y-auto divide-y divide-pink-50 border border-[#F8DDE6]/70 rounded-2xl">
                  {searchPackageResults.map((pkg) => (
                    <button
                      key={`search-pkg-${pkg.id}`}
                      type="button"
                      onClick={() => {
                        onSelectPackage(pkg.id);
                        onClose();
                        setSearchQuery('');
                      }}
                      className="w-full p-3 hover:bg-[#FFF4F7] flex items-center gap-3 text-start transition cursor-pointer bg-[#FFFDFB]"
                    >
                      {pkg.image ? (
                        <img
                          src={pkg.image}
                          alt={pkg.name}
                          className="w-12 h-12 rounded-xl object-cover border border-[#C9A46A]/40 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center shrink-0">
                          <Gift className="w-5 h-5 text-[#AD647D]" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/40 shrink-0">
                            {isEn ? 'Package' : 'باقة'}
                          </span>
                          <span className="text-xs font-bold text-[#2D141E] truncate">
                            {isEn && pkg.nameEn ? pkg.nameEn : pkg.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#AD647D]">
                          {isEn ? `${pkg.items.length} curated items` : `${pkg.items.length} منتجات منسقة`}
                        </span>
                      </div>
                      <div className="font-bold text-xs text-[#AD647D] shrink-0 tabular-nums">
                        {pkg.price} {isEn ? 'SAR' : 'ر.س'}
                      </div>
                    </button>
                  ))}

                  {searchProductResults.map((prod) => {
                    const disc = resolveProductDiscount(prod);
                    return (
                      <button
                        key={`search-prod-${prod.id}`}
                        type="button"
                        onClick={() => {
                          onSelectProduct(prod.id);
                          onClose();
                          setSearchQuery('');
                        }}
                        className="w-full p-3 hover:bg-[#FFF4F7] flex items-center gap-3 text-start transition cursor-pointer"
                      >
                        {prod.image ? (
                          <img
                            src={prod.image}
                            alt={prod.name}
                            className="w-12 h-12 rounded-xl object-cover border border-[#F8DDE6] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-5 h-5 text-[#AD647D]" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-[#2D141E] truncate">
                              {isEn && prod.nameEn ? prod.nameEn : prod.name}
                            </span>
                            {disc.hasDiscount && (
                              <span className="text-[9px] font-black bg-[#A63A50] text-white px-1.5 py-0.5 rounded-full shrink-0">
                                {isEn ? `-${disc.discountPercent}%` : `خصم ${disc.discountPercent}%`}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#AD647D] truncate block">
                            {isEn && prod.categoryNameEn ? prod.categoryNameEn : prod.categoryName}
                          </span>
                        </div>
                        <div className="text-end shrink-0 tabular-nums">
                          <div className="font-bold text-xs text-[#AD647D]">
                            {disc.currentPrice} {isEn ? 'SAR' : 'ر.س'}
                          </div>
                          {disc.hasDiscount && disc.originalPrice !== null && (
                            <div className="text-[10px] text-gray-400 line-through">
                              {disc.originalPrice} {isEn ? 'SAR' : 'ر.س'}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-gray-500 bg-[#FFF9FA] rounded-2xl border border-[#F8DDE6]">
                  {isEn
                    ? `No products or packages matched "${searchQuery}"`
                    : `لا توجد منتجات أو باقات مطابقة للبحث "${searchQuery}"`}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
