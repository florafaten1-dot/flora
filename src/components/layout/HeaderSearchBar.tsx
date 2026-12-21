import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  X,
  Flower2,
  Package,
  ArrowLeft,
  ArrowRight,
  Tag
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { Product, GiftPackage } from '../../types';
import { formatCurrencyAmount, resolveProductDiscount } from '../../lib/discountUtils';

interface HeaderSearchBarProps {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onSelectProduct: (productId: string) => void;
  onSelectPackage: (packageId: string) => void;
  onNavigate: (tab: string) => void;
}

export const HeaderSearchBar: React.FC<HeaderSearchBarProps> = ({
  searchQuery,
  setSearchQuery,
  onSelectProduct,
  onSelectPackage,
  onNavigate
}) => {
  const { visibleProducts, visiblePackages, activeOccasions, language } = useStore();
  const isEn = language === 'en';
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const occasionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    activeOccasions.forEach((o) => {
      map.set(o.id, `${o.name} ${o.nameEn || ''}`.toLowerCase());
    });
    return map;
  }, [activeOccasions]);

  const { matchedProducts, matchedPackages } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return { matchedProducts: [] as Product[], matchedPackages: [] as GiftPackage[] };
    }

    const prods = visibleProducts.filter((p) => {
      const occasionText = (p.occasions || [])
        .map((id) => occasionNameMap.get(id) || id)
        .join(' ');
      const colorsText = (p.colors || []).map((c) => `${c.name} ${c.nameEn || ''}`).join(' ');
      const tagsText = Array.isArray((p as Product & { tags?: string[] }).tags)
        ? ((p as Product & { tags?: string[] }).tags || []).join(' ')
        : '';

      const haystack = [
        p.name,
        p.nameEn || '',
        p.description || '',
        p.descriptionEn || '',
        p.categoryName || '',
        p.categoryNameEn || '',
        p.category || '',
        p.flowerType || '',
        occasionText,
        colorsText,
        tagsText
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });

    const prodById = new Map<string, Product>();
    visibleProducts.forEach((p) => prodById.set(p.id, p));

    const pkgs = visiblePackages.filter((pkg) => {
      const itemNames = (pkg.items || [])
        .map((it) => {
          const linked = prodById.get(it.productId);
          return `${it.productName || ''} ${linked?.name || ''} ${linked?.nameEn || ''}`;
        })
        .join(' ');
      const occText = (pkg.occasionIds || [])
        .map((id) => occasionNameMap.get(id) || id)
        .join(' ');

      const haystack = [
        pkg.name,
        pkg.nameEn || '',
        pkg.description || '',
        pkg.descriptionEn || '',
        itemNames,
        occText
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });

    return { matchedProducts: prods, matchedPackages: pkgs };
  }, [searchQuery, visibleProducts, visiblePackages, occasionNameMap]);

  const totalMatches = matchedProducts.length + matchedPackages.length;

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsDropdownOpen(false);
    onNavigate('products');
  };

  const handlePickProduct = (productId: string) => {
    setIsDropdownOpen(false);
    onSelectProduct(productId);
  };

  const handlePickPackage = (packageId: string) => {
    setIsDropdownOpen(false);
    onSelectPackage(packageId);
  };

  const showSuggestions = isDropdownOpen && searchQuery.trim().length > 0;
  const ForwardArrow = isEn ? ArrowRight : ArrowLeft;

  return (
    <div
      ref={containerRef}
      data-testid="header-search-section"
      dir={isEn ? 'ltr' : 'rtl'}
      className="relative z-30 bg-white/95 border-b border-[#F8DDE6] py-2.5 sm:py-3 shadow-[0_2px_12px_-6px_rgba(173,100,125,0.14)] w-full max-w-full"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <form onSubmit={handleSubmit} className="relative max-w-3xl mx-auto">
          <div className="relative flex items-center bg-[#FFF9FA] focus-within:bg-white border border-[#F8DDE6] focus-within:border-[#AD647D] focus-within:ring-2 focus-within:ring-[#F8DDE6]/80 rounded-2xl transition shadow-2xs">
            <Search
              aria-hidden="true"
              className={`w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#AD647D] shrink-0 pointer-events-none ${
                isEn ? 'ml-3.5' : 'mr-3.5'
              }`}
            />
            <input
              ref={inputRef}
              type="search"
              data-testid="header-search-input"
              value={searchQuery}
              onFocus={() => setIsDropdownOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsDropdownOpen(true);
              }}
              placeholder={isEn ? 'Search for products you love…' : 'ابحث عن المنتجات التي تحبها…'}
              aria-label={isEn ? 'Search for products you love' : 'ابحث عن المنتجات التي تحبها'}
              className="w-full min-h-[42px] sm:min-h-[44px] bg-transparent px-3 py-2 text-xs sm:text-sm text-[#2D141E] placeholder:text-[#AD647D]/65 focus:outline-hidden"
            />
            {searchQuery.trim().length > 0 && (
              <button
                type="button"
                data-testid="header-search-clear"
                onClick={() => {
                  setSearchQuery('');
                  setIsDropdownOpen(false);
                  inputRef.current?.focus();
                }}
                aria-label={isEn ? 'Clear search' : 'مسح البحث'}
                className="p-2 text-gray-400 hover:text-[#AD647D] transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="submit"
              data-testid="header-search-submit"
              className={`min-h-[34px] px-3 sm:px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#AD647D] to-[#8C465F] hover:brightness-105 text-white text-[11px] sm:text-xs font-bold transition shrink-0 cursor-pointer ${
                isEn ? 'mr-1.5' : 'ml-1.5'
              }`}
            >
              {isEn ? 'Search' : 'بحث'}
            </button>
          </div>

          {/* Instant Live Dropdown Suggestions */}
          {showSuggestions && (
            <div
              data-testid="header-search-suggestions"
              className="absolute inset-x-0 top-full mt-2 bg-white rounded-2xl border border-[#F8DDE6] shadow-2xl overflow-hidden z-50 max-h-[68vh] flex flex-col animate-fadeIn"
            >
              {totalMatches === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <Flower2 className="w-7 h-7 text-[#E7A0B4] mx-auto" />
                  <p className="text-xs font-bold text-[#2D141E]">
                    {isEn
                      ? `No results found for "${searchQuery}"`
                      : `لم نجد نتائج مطابقة لـ "${searchQuery}"`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onNavigate('products');
                    }}
                    className="text-[11px] font-bold text-[#AD647D] hover:underline cursor-pointer"
                  >
                    {isEn ? 'Browse all bouquets & gifts' : 'تصفح كافة الباقات والهدايا'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="px-4 py-2 bg-[#FFF9FA] border-b border-[#F8DDE6] flex items-center justify-between text-[11px] text-[#AD647D] font-bold">
                    <span>
                      {isEn
                        ? `Instant Suggestions (${totalMatches})`
                        : `نتائج البحث الفورية (${totalMatches})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsDropdownOpen(false)}
                      className="text-gray-400 hover:text-[#AD647D] cursor-pointer"
                    >
                      {isEn ? 'Close' : 'إغلاق'}
                    </button>
                  </div>

                  <div className="overflow-y-auto divide-y divide-pink-50">
                    {matchedProducts.slice(0, 5).map((p) => {
                      const disc = resolveProductDiscount(p);
                      return (
                        <button
                          key={`sprod-${p.id}`}
                          type="button"
                          onClick={() => handlePickProduct(p.id)}
                          className="w-full px-3.5 py-2.5 hover:bg-[#FFF9FA] transition flex items-center gap-3 text-start cursor-pointer"
                        >
                          <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#FFF0F4] border border-[#F8DDE6] shrink-0">
                            {p.image ? (
                              <img
                                src={p.image}
                                alt={p.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#AD647D]">
                                <Flower2 className="w-5 h-5" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-[#2D141E] truncate">
                              {isEn && p.nameEn ? p.nameEn : p.name}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-gray-500 mt-0.5">
                              <span className="truncate">
                                {isEn && p.categoryNameEn
                                  ? p.categoryNameEn
                                  : (p.categoryName || (isEn ? 'Bouquet' : 'باقة ورد'))}
                              </span>
                              {disc.hasDiscount && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200">
                                  <Tag className="w-2.5 h-2.5" />
                                  -{disc.discountPercent}%
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-end shrink-0">
                            <div className="text-xs font-black text-[#AD647D] tabular-nums">
                              {formatCurrencyAmount(disc.currentPrice)} {isEn ? 'SAR' : 'ر.س'}
                            </div>
                            {disc.hasDiscount && disc.originalPrice !== null && (
                              <div className="text-[10px] text-gray-400 line-through tabular-nums">
                                {formatCurrencyAmount(disc.originalPrice)}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}

                    {matchedPackages.slice(0, 3).map((pkg) => (
                      <button
                        key={`spkg-${pkg.id}`}
                        type="button"
                        onClick={() => handlePickPackage(pkg.id)}
                        className="w-full px-3.5 py-2.5 hover:bg-[#FFF9FA] transition flex items-center gap-3 text-start cursor-pointer"
                      >
                        <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#FFF9EE] border border-[#C9A46A]/40 shrink-0">
                          {pkg.image ? (
                            <img
                              src={pkg.image}
                              alt={pkg.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#C9A46A]">
                              <Package className="w-5 h-5" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-[#2D141E] truncate">
                            {isEn && pkg.nameEn ? pkg.nameEn : pkg.name}
                          </div>
                          <span className="text-[10px] font-bold text-[#9B7A43]">
                            {isEn ? 'Curated Gift Package' : 'بكج هدية منسق'}
                          </span>
                        </div>
                        <div className="text-xs font-black text-[#AD647D] shrink-0 tabular-nums">
                          {pkg.price} {isEn ? 'SAR' : 'ر.س'}
                        </div>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onNavigate('products');
                    }}
                    className="w-full px-4 py-2.5 bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] text-xs font-extrabold flex items-center justify-center gap-1.5 border-t border-[#F8DDE6] transition cursor-pointer shrink-0"
                  >
                    <span>
                      {isEn
                        ? `View all results (${totalMatches}) in catalog`
                        : `عرض كافة نتائج البحث (${totalMatches}) في المتجر`}
                    </span>
                    <ForwardArrow className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
