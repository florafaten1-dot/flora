import React, { useState, useMemo } from 'react';
import {
  ArrowUpDown,
  Search,
  Flower2,
  Sparkles,
  X,
  RotateCcw,
  Gift,
  Package
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from './ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { Product, GiftPackage, SortOptionId, FilterGroupId } from '../../types';
import { filterAndSortProducts, filterAndSortPackages } from '../../lib/catalogFilters';

interface ProductsCatalogViewProps {
  initialCategory?: string;
  initialViewMode?: 'all' | 'products' | 'packages';
  onOpenProductDetails: (product: Product) => void;
  onOpenPackageDetails?: (pkg: GiftPackage) => void;
}

export const ProductsCatalogView: React.FC<ProductsCatalogViewProps> = ({
  initialCategory,
  initialViewMode = 'all',
  onOpenProductDetails,
  onOpenPackageDetails
}) => {
  const {
    visibleProducts,
    visiblePackages,
    activeOccasions,
    visibleCategories,
    filterSettings,
    orders,
    reviews,
    language
  } = useStore();

  const [viewMode, setViewMode] = useState<'all' | 'products' | 'packages'>(initialViewMode);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || 'all');
  const [selectedOccasion, setSelectedOccasion] = useState<string>('all');
  const [selectedFlowerType, setSelectedFlowerType] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOptionId>('featured');
  const [searchFilter, setSearchFilter] = useState('');

  const enabledSortOptions = useMemo(
    () =>
      [...filterSettings.sortOptions]
        .filter((s) => s.enabled)
        .sort((a, b) => a.order - b.order),
    [filterSettings.sortOptions]
  );

  const enabledFlowerTypes = useMemo(
    () =>
      [...filterSettings.flowerTypes]
        .filter((ft) => ft.isActive)
        .sort((a, b) => a.order - b.order),
    [filterSettings.flowerTypes]
  );

  const orderedFilterGroups = useMemo(
    () =>
      [...filterSettings.groups]
        .filter((g) => g.enabled)
        .sort((a, b) => a.order - b.order),
    [filterSettings.groups]
  );

  // Ensure sortBy stays valid if admin disables currently selected option
  React.useEffect(() => {
    if (enabledSortOptions.length > 0 && !enabledSortOptions.some((s) => s.id === sortBy)) {
      setSortBy(enabledSortOptions[0].id);
    }
  }, [enabledSortOptions, sortBy]);

  // Reset selected category/flowerType if admin hides it
  React.useEffect(() => {
    if (selectedCategory !== 'all' && !visibleCategories.some((c) => c.slug === selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [visibleCategories, selectedCategory]);

  React.useEffect(() => {
    if (selectedFlowerType !== 'all' && !enabledFlowerTypes.some((f) => f.value === selectedFlowerType)) {
      setSelectedFlowerType('all');
    }
  }, [enabledFlowerTypes, selectedFlowerType]);

  React.useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  React.useEffect(() => {
    if (initialCategory) {
      if (initialCategory.startsWith('occ_')) {
        setSelectedOccasion(initialCategory.replace('occ_', ''));
        setSelectedCategory('all');
      } else {
        setSelectedCategory(initialCategory);
        setSelectedOccasion('all');
      }
    } else {
      setSelectedCategory('all');
      setSelectedOccasion('all');
    }
  }, [initialCategory]);

  // Real data filtering & sorting
  const filteredProducts = useMemo(
    () =>
      filterAndSortProducts({
        products: visibleProducts,
        selectedCategory,
        selectedOccasion,
        selectedFlowerType,
        searchQuery: searchFilter,
        sortBy,
        orders,
        reviews
      }),
    [visibleProducts, selectedCategory, selectedOccasion, selectedFlowerType, searchFilter, sortBy, orders, reviews]
  );

  const filteredPackages = useMemo(
    () =>
      filterAndSortPackages({
        packages: visiblePackages,
        products: visibleProducts,
        viewMode,
        selectedCategory,
        selectedOccasion,
        selectedFlowerType,
        searchQuery: searchFilter,
        sortBy
      }),
    [visiblePackages, visibleProducts, viewMode, selectedCategory, selectedOccasion, selectedFlowerType, searchFilter, sortBy]
  );

  const displayedProducts = viewMode === 'packages' ? [] : filteredProducts;
  const displayedPackages = viewMode === 'products' ? [] : filteredPackages;
  const totalResultsCount = displayedProducts.length + displayedPackages.length;

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedOccasion !== 'all' ||
    selectedFlowerType !== 'all' ||
    searchFilter.trim() !== '';

  const resetAllFilters = () => {
    setSelectedCategory('all');
    setSelectedOccasion('all');
    setSelectedFlowerType('all');
    setSearchFilter('');
    setSortBy(enabledSortOptions[0]?.id || 'featured');
  };

  const sortGroupConfig = orderedFilterGroups.find((g) => g.id === 'sort');

  const renderFilterSection = (groupId: FilterGroupId, groupLabel: string) => {
    if (groupId === 'sort') return null; // Rendered cleanly inside top search/sort bar

    if (groupId === 'categories' && viewMode !== 'packages') {
      return (
        <div key="categories" className="space-y-1.5">
          <div className="text-[11px] font-bold text-[#AD647D] px-1">{groupLabel}:</div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5 no-scrollbar scroll-smooth w-full max-w-full">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`py-2 px-3.5 sm:px-4 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white shadow-xs scale-102'
                  : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-100/60 border border-[#F8DDE6]'
              }`}
            >
              {language === 'en' ? 'All Products' : 'كافة المنتجات'} ({visibleProducts.length})
            </button>

            {visibleCategories.map((c) => {
              const count = visibleProducts.filter((p) => p.category === c.slug).length;
              const isSelected = selectedCategory === c.slug;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedCategory(c.slug)}
                  className={`py-2 px-3.5 sm:px-4 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white shadow-xs scale-102'
                      : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-100/60 border border-[#F8DDE6]'
                  }`}
                >
                  <span>{language === 'en' && c.nameEn ? c.nameEn : c.name}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-medium ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-pink-100/60 text-[#AD647D]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (groupId === 'occasions') {
      return (
        <div key="occasions" className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar scroll-smooth w-full max-w-full">
          <span className="text-[11px] font-bold text-[#C9A46A] flex items-center gap-1 shrink-0 px-1">
            <Gift className="w-3 h-3" />
            <span>{groupLabel}:</span>
          </span>

          <button
            onClick={() => setSelectedOccasion('all')}
            className={`py-1.5 px-3 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
              selectedOccasion === 'all'
                ? 'bg-[#C9A46A] text-white shadow-2xs'
                : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-amber-50 border border-[#F8DDE6]'
            }`}
          >
            {language === 'en' ? 'All Occasions' : 'كافة المناسبات'}
          </button>

          {activeOccasions.map((occ) => {
            const prodCount = visibleProducts.filter((p) => p.occasions && p.occasions.includes(occ.id)).length;
            const pkgCount = visiblePackages.filter((pkg) => pkg.occasionIds && pkg.occasionIds.includes(occ.id)).length;
            const count = viewMode === 'products' ? prodCount : viewMode === 'packages' ? pkgCount : prodCount + pkgCount;
            const isSelected = selectedOccasion === occ.id;

            return (
              <button
                key={occ.id}
                onClick={() => setSelectedOccasion(isSelected ? 'all' : occ.id)}
                className={`py-1.5 px-3 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-[#AD647D] text-white shadow-2xs'
                    : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-50 border border-[#F8DDE6]'
                }`}
              >
                <span>{occ.emoji}</span>
                <span>{language === 'en' && occ.nameEn ? occ.nameEn : occ.name}</span>
                <span
                  className={`text-[9px] px-1 py-0.2 rounded-full ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-pink-100 text-[#AD647D]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    if (groupId === 'flowerTypes' && viewMode !== 'packages') {
      return (
        <div key="flowerTypes" className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[#5D2B3D]/70 font-bold text-[11px]">{groupLabel}:</span>

          <div className="inline-flex flex-wrap p-0.5 gap-1 rounded-xl bg-[#FFF9FA] border border-[#F8DDE6]">
            <button
              onClick={() => setSelectedFlowerType('all')}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                selectedFlowerType === 'all'
                  ? 'bg-[#AD647D] text-white shadow-2xs'
                  : 'text-gray-600 hover:text-[#AD647D]'
              }`}
            >
              {language === 'en' ? 'All' : 'الكل'}
            </button>

            {enabledFlowerTypes.map((ft) => (
              <button
                key={ft.id}
                onClick={() => setSelectedFlowerType(ft.value)}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  selectedFlowerType === ft.value
                    ? 'bg-[#AD647D] text-white shadow-2xs'
                    : 'text-gray-600 hover:text-[#AD647D]'
                }`}
              >
                {ft.emoji ? `${ft.emoji} ` : ''}
                {language === 'en' && ft.nameEn ? ft.nameEn : ft.name}
              </button>
            ))}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-6 sm:py-10 animate-fadeIn space-y-6 sm:space-y-8 w-full max-w-full overflow-hidden">
      {/* Page Title & Luxury Floral Header */}
      <div className="text-center space-y-2 max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] text-[11px] font-bold tracking-wider">
          <Sparkles className="w-3 h-3 text-[#C9A46A]" />
          <span>مجموعات Flora Faten الملكية بمكة المكرمة</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-black text-[#2D141E] font-serif-lux leading-tight">
          كافة باقات الورد والهدايا والتنسيقات
        </h1>
        <p className="text-xs sm:text-sm text-[#5D2B3D]/80 leading-relaxed">
          تشكيلات حصرية من الورود الطبيعية الهولندية قطف يومي، البكجات المنسقة، والتنسيقات الصناعية الفاخرة، وبوكسات الهدايا.
        </p>

        {/* View Mode Switcher: الكل / المنتجات / البكجات */}
        <div className="pt-2 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className={`py-2 px-4 sm:px-5 rounded-full text-xs font-bold transition cursor-pointer ${
              viewMode === 'all'
                ? 'bg-[#2D141E] text-white shadow-sm'
                : 'bg-white border border-[#F8DDE6] text-[#4A2030] hover:bg-[#FFF0F4]'
            }`}
          >
            الكل ({visibleProducts.length + visiblePackages.length})
          </button>

          <button
            type="button"
            onClick={() => setViewMode('products')}
            className={`py-2 px-4 sm:px-5 rounded-full text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'products'
                ? 'bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#8C465F] text-white shadow-sm'
                : 'bg-white border border-[#F8DDE6] text-[#AD647D] hover:bg-[#FFF0F4]'
            }`}
          >
            <Flower2 className="w-3.5 h-3.5" />
            <span>المنتجات ({visibleProducts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('packages')}
            className={`py-2 px-4 sm:px-5 rounded-full text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'packages'
                ? 'bg-gradient-to-r from-[#C9A46A] to-[#B08A50] text-white shadow-sm'
                : 'bg-white border border-[#C9A46A]/50 text-[#9B7A43] hover:bg-[#FFF9EE]'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>البكجات ({visiblePackages.length})</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border border-[#F8DDE6] shadow-[0_4px_24px_-4px_rgba(173,100,125,0.06)] space-y-4">
        {/* Top search & sorting row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <input
              type="text"
              placeholder="ابحث باسم الباقة، البكج، نوع الورد، أو المناسبة..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl sm:rounded-2xl py-2.5 pr-9 pl-9 text-xs focus:outline-hidden focus:border-[#AD647D] transition shadow-2xs"
            />
            <Search className="w-4 h-4 text-[#AD647D] absolute right-3 top-3 pointer-events-none" />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                className="absolute left-3 top-2.5 p-1 text-gray-400 hover:text-[#AD647D] transition cursor-pointer"
                title="مسح البحث"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 justify-between sm:justify-end">
            <span className="text-xs text-[#5D2B3D]/70 font-bold whitespace-nowrap">
              النتائج ({totalResultsCount})
            </span>

            {/* Dynamic Sort Dropdown */}
            {sortGroupConfig && enabledSortOptions.length > 0 && (
              <div className="flex items-center gap-1.5 bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-2.5 py-1.5 shadow-2xs">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#AD647D] shrink-0" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOptionId)}
                  className="bg-transparent text-xs font-bold text-[#2D141E] focus:outline-hidden cursor-pointer"
                  aria-label={language === 'en' ? sortGroupConfig.labelEn : sortGroupConfig.label}
                >
                  {enabledSortOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {language === 'en' && opt.labelEn ? opt.labelEn : opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Ordered & Toggled Filter Groups */}
        {orderedFilterGroups
          .filter((g) => g.id !== 'sort')
          .map((g) => renderFilterSection(g.id, language === 'en' && g.labelEn ? g.labelEn : g.label))}

        {hasActiveFilters && (
          <div className="flex justify-end pt-2 border-t border-pink-50">
            <button
              onClick={resetAllFilters}
              className="text-[11px] font-bold text-[#AD647D] hover:text-[#8C465F] flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>إعادة ضبط الفلاتر</span>
            </button>
          </div>
        )}
      </div>

      {/* Results Grids */}
      {totalResultsCount === 0 ? (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-10 sm:p-14 text-center text-gray-500 space-y-4 max-w-lg mx-auto shadow-xs">
          <div className="w-14 h-14 rounded-full bg-[#FFF0F4] text-[#AD647D] flex items-center justify-center mx-auto">
            <Flower2 className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-[#2D141E]">لا توجد منتجات أو بكجات مطابقة لهذا البحث</h3>
          <p className="text-xs text-gray-500 leading-relaxed">
            لم نجد نتائج مطابقة لاختياراتك الحالية. يمكنك تعديل كلمات البحث أو تصفح باقي تصنيفات المتجر.
          </p>
          <button
            onClick={resetAllFilters}
            className="py-2.5 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            عرض كافة المنتجات والبكجات
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Products Section */}
          {displayedProducts.length > 0 && (
            <div className="space-y-4">
              {displayedPackages.length > 0 && (
                <div className="flex items-center gap-2 text-sm font-black text-[#2D141E]">
                  <Flower2 className="w-4 h-4 text-[#AD647D]" />
                  <span>المنتجات الفردية ({displayedProducts.length})</span>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                {displayedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onOpenDetails={onOpenProductDetails}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Packages Section */}
          {displayedPackages.length > 0 && (
            <div className="space-y-4">
              {displayedProducts.length > 0 && (
                <div className="flex items-center gap-2 text-sm font-black text-[#AD647D] pt-2 border-t border-[#F8DDE6]">
                  <Package className="w-4 h-4 text-[#C9A46A]" />
                  <span>البكجات المنسقة ({displayedPackages.length})</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
                {displayedPackages.map((pkg) => (
                  <PackageCard
                    key={pkg.id}
                    pkg={pkg}
                    onOpenDetails={(selected) => onOpenPackageDetails?.(selected)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
