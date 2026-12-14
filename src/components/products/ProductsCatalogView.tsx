import React, { useState, useMemo } from 'react';
import {
  ArrowUpDown,
  Flower2,
  Sparkles,
  X,
  RotateCcw,
  Gift,
  Package,
  LayoutGrid
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from './ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { FloraLoadingScreen } from '../common/FloraLoadingScreen';
import { Product, GiftPackage, SortOptionId, FilterGroupId } from '../../types';
import { filterAndSortProducts, filterAndSortPackages } from '../../lib/catalogFilters';

interface ProductsCatalogViewProps {
  initialCategory?: string;
  initialViewMode?: 'all' | 'products' | 'packages';
  showCategoriesShowcase?: boolean;
  externalSearchQuery?: string;
  onExternalSearchChange?: (q: string) => void;
  onOpenProductDetails: (product: Product) => void;
  onOpenPackageDetails?: (pkg: GiftPackage) => void;
}

export const ProductsCatalogView: React.FC<ProductsCatalogViewProps> = ({
  initialCategory,
  initialViewMode = 'all',
  showCategoriesShowcase = false,
  externalSearchQuery = '',
  onExternalSearchChange,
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
    language,
    loadingData,
    packagesLoading,
    loadingPhase,
    connectionError,
    retryStoreConnection
  } = useStore();

  const isEn = language === 'en';
  const [viewMode, setViewMode] = useState<'all' | 'products' | 'packages'>(initialViewMode);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || 'all');
  const [selectedOccasion, setSelectedOccasion] = useState<string>('all');
  const [selectedFlowerType, setSelectedFlowerType] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOptionId>('featured');

  const searchFilter = externalSearchQuery;
  const setSearchFilter = (val: string) => {
    onExternalSearchChange?.(val);
  };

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

  React.useEffect(() => {
    if (enabledSortOptions.length > 0 && !enabledSortOptions.some((s) => s.id === sortBy)) {
      setSortBy(enabledSortOptions[0].id);
    }
  }, [enabledSortOptions, sortBy]);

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
    if (groupId === 'sort') return null;

    if (groupId === 'categories' && viewMode !== 'packages') {
      return (
        <div key="categories" className="space-y-1.5">
          <div className="text-[11px] font-bold text-[#AD647D] px-1">{groupLabel}:</div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5 no-scrollbar scroll-smooth w-full max-w-full">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`py-2 px-3.5 sm:px-4 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white shadow-xs scale-102'
                  : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-100/60 border border-[#F8DDE6]'
              }`}
            >
              {isEn ? 'All Products' : 'كافة المنتجات'} ({visibleProducts.length})
            </button>

            {visibleCategories.map((c) => {
              const count = visibleProducts.filter((p) => p.category === c.slug).length;
              const isSelected = selectedCategory === c.slug;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCategory(c.slug)}
                  className={`py-2 px-3.5 sm:px-4 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white shadow-xs scale-102'
                      : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-100/60 border border-[#F8DDE6]'
                  }`}
                >
                  <span>{isEn && c.nameEn ? c.nameEn : c.name}</span>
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
            type="button"
            onClick={() => setSelectedOccasion('all')}
            className={`py-1.5 px-3 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
              selectedOccasion === 'all'
                ? 'bg-[#C9A46A] text-white shadow-2xs'
                : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-amber-50 border border-[#F8DDE6]'
            }`}
          >
            {isEn ? 'All Occasions' : 'كافة المناسبات'}
          </button>

          {activeOccasions.map((occ) => {
            const prodCount = visibleProducts.filter((p) => p.occasions && p.occasions.includes(occ.id)).length;
            const pkgCount = visiblePackages.filter((pkg) => pkg.occasionIds && pkg.occasionIds.includes(occ.id)).length;
            const count = viewMode === 'products' ? prodCount : viewMode === 'packages' ? pkgCount : prodCount + pkgCount;
            const isSelected = selectedOccasion === occ.id;

            return (
              <button
                key={occ.id}
                type="button"
                onClick={() => setSelectedOccasion(isSelected ? 'all' : occ.id)}
                className={`py-1.5 px-3 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-[#AD647D] text-white shadow-2xs'
                    : 'bg-[#FFF9FA] text-[#4A2030] hover:bg-pink-50 border border-[#F8DDE6]'
                }`}
              >
                <span>{occ.emoji}</span>
                <span>{isEn && occ.nameEn ? occ.nameEn : occ.name}</span>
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
              type="button"
              onClick={() => setSelectedFlowerType('all')}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                selectedFlowerType === 'all'
                  ? 'bg-[#AD647D] text-white shadow-2xs'
                  : 'text-gray-600 hover:text-[#AD647D]'
              }`}
            >
              {isEn ? 'All' : 'الكل'}
            </button>

            {enabledFlowerTypes.map((ft) => (
              <button
                key={ft.id}
                type="button"
                onClick={() => setSelectedFlowerType(ft.value)}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  selectedFlowerType === ft.value
                    ? 'bg-[#AD647D] text-white shadow-2xs'
                    : 'text-gray-600 hover:text-[#AD647D]'
                }`}
              >
                {ft.emoji ? `${ft.emoji} ` : ''}
                {isEn && ft.nameEn ? ft.nameEn : ft.name}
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
          {showCategoriesShowcase ? (
            <LayoutGrid className="w-3 h-3 text-[#C9A46A]" />
          ) : (
            <Sparkles className="w-3 h-3 text-[#C9A46A]" />
          )}
          <span>
            {showCategoriesShowcase
              ? isEn
                ? 'Explore Store Categories'
                : 'تصفح جميع أقسام المتجر'
              : isEn
                ? 'Royal Flora Faten Collections in Makkah'
                : 'مجموعات Flora Faten الملكية بمكة المكرمة'}
          </span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-black text-[#2D141E] font-serif-lux leading-tight">
          {showCategoriesShowcase
            ? isEn
              ? 'Boutique Categories & Collections'
              : 'الأقسام والتصنيفات الحصرية'
            : isEn
              ? 'All Bouquets, Gifts & Floral Arrangements'
              : 'كافة باقات الورد والهدايا والتنسيقات'}
        </h1>
        <p className="text-xs sm:text-sm text-[#5D2B3D]/80 leading-relaxed">
          {isEn
            ? 'Curated fresh Dutch roses, eternal satin arrangements, luxury gift boxes, and celebration packages crafted in Makkah.'
            : 'تشكيلات حصرية من الورود الطبيعية الهولندية قطف يومي، البكجات المنسقة، والتنسيقات الفاخرة، وبوكسات الهدايا.'}
        </p>

        {/* View Mode Switcher */}
        <div className="pt-2 flex items-center justify-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className={`py-2 px-4 sm:px-5 rounded-full text-xs font-bold transition cursor-pointer ${
              viewMode === 'all'
                ? 'bg-[#2D141E] text-white shadow-sm'
                : 'bg-white border border-[#F8DDE6] text-[#4A2030] hover:bg-[#FFF0F4]'
            }`}
          >
            {isEn ? 'All' : 'الكل'} ({visibleProducts.length + visiblePackages.length})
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
            <span>
              {isEn ? 'Products' : 'المنتجات'} ({visibleProducts.length})
            </span>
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
            <span>
              {isEn ? 'Packages' : 'البكجات'} ({visiblePackages.length})
            </span>
          </button>
        </div>
      </div>

      {/* Categories Cards Showcase (when entering Categories view from bottom bar) */}
      {showCategoriesShowcase && visibleCategories.length > 0 && (
        <div
          data-testid="categories-showcase-grid"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5"
        >
          {visibleCategories.map((cat) => {
            const count = visibleProducts.filter((p) => p.category === cat.slug).length;
            const isSelected = selectedCategory === cat.slug;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setViewMode('all');
                  setSelectedCategory(isSelected ? 'all' : cat.slug);
                }}
                className={`group text-start bg-white rounded-2xl sm:rounded-3xl border p-3 transition-all cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-[#AD647D] ring-2 ring-[#F8DDE6] shadow-md'
                    : 'border-[#F8DDE6] hover:border-[#E7A0B4] shadow-2xs hover:shadow-md'
                }`}
              >
                <div className="w-full aspect-[4/3] rounded-xl sm:rounded-2xl overflow-hidden mb-2.5 bg-[#FFF9FA] flex items-center justify-center">
                  {cat.image ? (
                    <img
                      src={cat.image}
                      alt={isEn && cat.nameEn ? cat.nameEn : cat.name}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#FFF5F8] to-[#FCE6EE] text-[#AD647D] p-2">
                      <Flower2 className="w-7 h-7 text-[#C9A46A] mb-1" />
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 w-full">
                  <span className="font-bold text-xs sm:text-sm text-[#2D141E] group-hover:text-[#AD647D] truncate">
                    {isEn && cat.nameEn ? cat.nameEn : cat.name}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF0F4] text-[#AD647D] shrink-0 tabular-nums">
                    {count}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter & Sort Panel */}
      <div className="bg-white p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border border-[#F8DDE6] shadow-[0_4px_24px_-4px_rgba(173,100,125,0.06)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-[#5D2B3D]/80 font-bold whitespace-nowrap">
              {isEn ? `Results (${totalResultsCount})` : `النتائج (${totalResultsCount})`}
            </span>

            {searchFilter.trim() && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] text-[11px] font-bold text-[#AD647D]">
                <span>
                  {isEn ? 'Search:' : 'بحث:'} "{searchFilter.trim()}"
                </span>
                <button
                  type="button"
                  onClick={() => setSearchFilter('')}
                  className="hover:text-[#8C465F] cursor-pointer"
                  aria-label={isEn ? 'Clear search filter' : 'مسح كلمة البحث'}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>

          {sortGroupConfig && enabledSortOptions.length > 0 && (
            <div className="flex items-center gap-1.5 bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-2.5 py-1.5 shadow-2xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#AD647D] shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOptionId)}
                className="bg-transparent text-xs font-bold text-[#2D141E] focus:outline-hidden cursor-pointer"
                aria-label={isEn ? sortGroupConfig.labelEn : sortGroupConfig.label}
              >
                {enabledSortOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {isEn && opt.labelEn ? opt.labelEn : opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {orderedFilterGroups
          .filter((g) => g.id !== 'sort')
          .map((g) => renderFilterSection(g.id, isEn && g.labelEn ? g.labelEn : g.label))}

        {hasActiveFilters && (
          <div className="flex justify-end pt-2 border-t border-pink-50">
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-[11px] font-bold text-[#AD647D] hover:text-[#8C465F] flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isEn ? 'Reset Filters' : 'إعادة ضبط الفلاتر'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Results Grids */}
      {loadingData ||
      Boolean(connectionError) ||
      (viewMode === 'packages' && packagesLoading && displayedPackages.length === 0) ? (
        <FloraLoadingScreen
          variant="inline"
          isLoading={true}
          phase={loadingData ? loadingPhase : 'loading_store'}
          language={language}
          errorMessage={connectionError}
          onRetry={retryStoreConnection}
          testId="catalog-loading-screen"
        />
      ) : totalResultsCount === 0 ? (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-10 sm:p-14 text-center text-gray-500 space-y-4 max-w-lg mx-auto shadow-xs">
          <div className="w-14 h-14 rounded-full bg-[#FFF0F4] text-[#AD647D] flex items-center justify-center mx-auto">
            <Flower2 className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-[#2D141E]">
            {isEn
              ? 'No matching products or packages found'
              : 'لا توجد منتجات أو بكجات مطابقة لهذا البحث'}
          </h3>
          <p className="text-xs text-gray-500 leading-relaxed">
            {isEn
              ? 'Try adjusting your search keywords or explore all categories and occasions.'
              : 'لم نجد نتائج مطابقة لاختياراتك الحالية. يمكنك تعديل كلمات البحث أو تصفح باقي تصنيفات المتجر.'}
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="py-2.5 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            {isEn ? 'Show All Products & Packages' : 'عرض كافة المنتجات والبكجات'}
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {displayedProducts.length > 0 && (
            <div className="space-y-4">
              {displayedPackages.length > 0 && (
                <div className="flex items-center gap-2 text-sm font-black text-[#2D141E]">
                  <Flower2 className="w-4 h-4 text-[#AD647D]" />
                  <span>
                    {isEn
                      ? `Individual Bouquets & Gifts (${displayedProducts.length})`
                      : `المنتجات الفردية (${displayedProducts.length})`}
                  </span>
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

          {displayedPackages.length > 0 && (
            <div className="space-y-4">
              {displayedProducts.length > 0 && (
                <div className="flex items-center gap-2 text-sm font-black text-[#AD647D] pt-2 border-t border-[#F8DDE6]">
                  <Package className="w-4 h-4 text-[#C9A46A]" />
                  <span>
                    {isEn
                      ? `Curated Gift Packages (${displayedPackages.length})`
                      : `البكجات المنسقة (${displayedPackages.length})`}
                  </span>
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
