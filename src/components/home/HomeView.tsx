import React from 'react';
import {
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Flower2,
  Star,
  Truck,
  ShieldCheck,
  Gift,
  Phone,
  Package
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../products/ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { HeroBannerSlider } from './HeroBannerSlider';
import { OccasionsSection } from './OccasionsSection';
import { FloraLoadingScreen } from '../common/FloraLoadingScreen';
import { Product, GiftPackage } from '../../types';

interface HomeViewProps {
  onNavigate: (tab: string) => void;
  onOpenProductDetails: (product: Product) => void;
  onOpenPackageDetails?: (pkg: GiftPackage) => void;
  onSelectProduct?: (productId: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  onOpenProductDetails,
  onOpenPackageDetails,
  onSelectProduct
}) => {
  const {
    visibleProducts,
    visiblePackages,
    visibleCategories,
    settings,
    getBestSellerProducts,
    orders,
    language,
    packagesLoading
  } = useStore();

  const isEn = language === 'en';
  const ForwardArrow = isEn ? ArrowRight : ArrowLeft;
  const completedOrders = orders.filter((o) => o.status === 'completed');
  const hasRealSales = completedOrders.length >= 2;
  const bestSellerProducts = getBestSellerProducts(8);

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-8 sm:space-y-14 animate-fadeIn w-full max-w-full overflow-hidden">
      {/* 1. MAIN ROTATING HERO BANNER SLIDER */}
      <HeroBannerSlider
        onNavigate={onNavigate}
        onSelectProduct={onSelectProduct}
      />

      {/* 2. PRODUCTS SECTION */}
      <section id="products-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 p-2.5 rounded-3xl bg-gradient-to-r from-[#FFF9FA] via-[#FFF0F4] to-[#FFF9FA] border border-[#F8DDE6] shadow-xs w-fit mx-auto sm:mx-0">
          <button
            type="button"
            onClick={() => scrollToSection('products-section')}
            className="py-2.5 px-6 rounded-2xl bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#8C465F] text-white font-black text-xs sm:text-sm shadow-md hover:brightness-105 transition flex items-center gap-2 cursor-pointer"
          >
            <Flower2 className="w-4 h-4 text-[#FFE6B3]" />
            <span>{isEn ? 'Products' : 'المنتجات'}</span>
            <span className="bg-white/20 text-white text-[10px] px-2 py-0.5 rounded-full">
              {visibleProducts.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('packages-section')}
            className="py-2.5 px-6 rounded-2xl bg-white border border-[#C9A46A]/60 hover:bg-[#FFF9EE] text-[#AD647D] font-black text-xs sm:text-sm shadow-xs transition flex items-center gap-2 cursor-pointer"
          >
            <Package className="w-4 h-4 text-[#C9A46A]" />
            <span>{isEn ? 'Packages' : 'البكجات'}</span>
            <span className="bg-[#FFF0F4] text-[#AD647D] border border-[#F8DDE6] text-[10px] px-2 py-0.5 rounded-full">
              {visiblePackages.length}
            </span>
          </button>
        </div>

        <div className="flex items-end justify-between mb-6 gap-2">
          <div>
            <span className="text-xs font-bold text-[#C9A46A] uppercase tracking-wider">
              {hasRealSales
                ? isEn ? 'Best Sellers' : 'الأكثر مبيعاً'
                : isEn ? 'Flora Faten Picks' : 'مختارات فلورا فاتن'}
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux mt-1">
              {hasRealSales
                ? isEn ? 'Best-Selling Bouquets in Makkah 🌸' : 'المنتجات الأكثر مبيعاً في مكة المكرمة 🌸'
                : isEn ? 'Curated Signature Creations ✨' : 'منتجات مميزة مختارة من إدارة البوتيك ✨'}
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              {hasRealSales
                ? isEn
                  ? 'Ranked based on real completed customer orders'
                  : 'مختارات حقيقية تم حسابها بناءً على طلبات عملائنا المكتملة فعلياً'
                : isEn
                  ? 'Exceptional floral arrangements crafted with daily Dutch blooms'
                  : 'باقات وتنسيقات ملكية استثنائية تميزت بذوق رفيع وجودة زهور هولندية قطف يومي'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>{isEn ? 'View More' : 'المزيد من المنتجات'}</span>
            <ForwardArrow className="w-3.5 h-3.5" />
          </button>
        </div>

        {bestSellerProducts.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-8 sm:p-12 text-center text-gray-500 max-w-md mx-auto space-y-2 shadow-xs">
            <Flower2 className="w-8 h-8 text-[#AD647D] mx-auto opacity-60" />
            <h4 className="text-sm font-bold text-[#2D141E]">
              {isEn ? 'No products available yet' : 'لا توجد منتجات معروضة حاليًا'}
            </h4>
            <p className="text-xs text-gray-400">
              {isEn
                ? 'New luxury bouquets and arrangements will appear here soon.'
                : 'سيتم إضافة منتجات جديدة وتنسيقات ملكية قريباً من قبل إدارة المتجر.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-6">
            {bestSellerProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onOpenDetails={onOpenProductDetails}
              />
            ))}
          </div>
        )}
      </section>

      {/* 3. PACKAGES SECTION */}
      <section id="packages-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#FFF9EE] to-[#FFF0F4] border border-[#C9A46A]/40 text-[#9B7A43] text-xs font-bold mb-2">
              <Package className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span>{isEn ? 'Exclusive Boutique Bundles' : 'بكجات وتنسيقات حصرية من إدارة البوتيك'}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
              {isEn ? 'Luxury Gift Packages & Sets 🎁' : 'البكجات الفاخرة والمجموعات المتكاملة 🎁'}
            </h2>
            <p className="text-xs text-gray-500 mt-1 max-w-2xl">
              {isEn
                ? 'Curated sets pairing fresh blooms and luxury gifts at special prices with live stock updates.'
                : 'باقات مختارة تجمع أجمل الزهور والهدايا المكملة بأسعار حصرية ومخزون محدث لحظياً.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('packages')}
            className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <span>{isEn ? 'View All Packages' : 'عرض كافة البكجات'}</span>
            <ForwardArrow className="w-3.5 h-3.5" />
          </button>
        </div>

        {visiblePackages.length === 0 && packagesLoading ? (
          <FloraLoadingScreen
            variant="inline"
            isLoading={true}
            phase="loading_store"
            language={language}
            testId="home-packages-loading-screen"
          />
        ) : visiblePackages.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-8 sm:p-10 text-center text-gray-500 max-w-md mx-auto space-y-2 shadow-xs">
            <Gift className="w-8 h-8 text-[#C9A46A] mx-auto opacity-70" />
            <h4 className="text-sm font-bold text-[#2D141E]">
              {isEn ? 'No packages available yet' : 'لا توجد بكجات معروضة حالياً'}
            </h4>
            <p className="text-xs text-gray-400">
              {isEn
                ? 'Curated gift packages will be published here soon.'
                : 'سيتم نشر باقات وبكجات جديدة قريباً عبر لوحة تحكم البوتيك.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {visiblePackages.slice(0, 8).map((pkg) => (
              <PackageCard
                key={pkg.id}
                pkg={pkg}
                onOpenDetails={(selected) => onOpenPackageDetails?.(selected)}
              />
            ))}
          </div>
        )}
      </section>

      {/* 4. LUXURY BOUTIQUE INTRO & GUARANTEES */}
      <section className="relative overflow-hidden w-full max-w-full bg-gradient-to-b from-[#FFF5F7] via-[#FFF9FA] to-white pt-6 pb-12 sm:pt-8 sm:pb-16 md:py-16 border-y border-[#F8DDE6]">
        <div className="absolute top-0 right-0 w-64 sm:w-96 h-64 sm:h-96 rounded-full bg-[#F8DDE6]/40 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 sm:w-96 h-64 sm:h-96 rounded-full bg-[#E7A0B4]/20 blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 w-full">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className={`lg:col-span-7 space-y-5 sm:space-y-6 text-center ${isEn ? 'lg:text-left' : 'lg:text-right'} min-w-0`}>
              <div className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 rounded-full bg-white border border-[#E7A0B4] shadow-xs text-[11px] sm:text-xs font-bold text-[#AD647D] max-w-full">
                <Sparkles className="w-3.5 h-3.5 text-[#C9A46A] shrink-0" />
                <span className="truncate">
                  {isEn
                    ? 'Luxury Pink & Ivory Floral Gift Boutique'
                    : 'بوتيك الزهور والهدايا الفاخرة باللون الوردي والأبيض'}
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl lg:text-6xl font-black text-[#2D141E] leading-tight font-serif-lux">
                {isEn ? (
                  <>
                    Delight Your Loved Ones with <br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#AD647D] via-[#E7A0B4] to-[#C9A46A]">
                      Royal Flowers & Gifts
                    </span>
                  </>
                ) : (
                  <>
                    أبهج من تحب بأرقى <br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#AD647D] via-[#E7A0B4] to-[#C9A46A]">
                      باقات الورد والهدايا
                    </span>
                  </>
                )}
              </h1>

              <p className="text-xs sm:text-base text-[#5D2B3D]/80 leading-relaxed max-w-xl mx-auto lg:mx-0">
                {isEn ? (
                  <>
                    At <strong className="text-[#AD647D]">Flora Faten</strong> in Makkah, we craft feelings into timeless arrangements using fresh Dutch blooms, eternal satin roses, luxury leather gift boxes, balloons, and Belgian chocolates with scheduled 2–5 day delivery and Cash on Delivery only.
                  </>
                ) : (
                  <>
                    في <strong className="text-[#AD647D]">Flora Faten</strong> نصمم مشاعرك بعناية فائقة بمكة المكرمة. ورود هولندية طبيعية قطف يومي، ورود صناعية دائمة تدوم طويلاً، بوكسات جلدية فاخرة، وتوزيعات بالونات وشوكولاتة بلجيكية مع توصيل واستلام مجدول خلال من يومين إلى 5 أيام لجميع أحياء مكة المكرمة، والدفع عند الاستلام فقط.
                  </>
                )}
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('products')}
                  className="w-full sm:w-auto py-3.5 px-8 rounded-full bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#AD647D] text-white font-bold text-sm shadow-md hover:shadow-xl hover:brightness-105 active:scale-98 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{isEn ? 'Shop Luxury Bouquets' : 'تسوق الباقات الفاخرة'}</span>
                  <ForwardArrow className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('cat_pink-white-bouquets')}
                  className="w-full sm:w-auto py-3.5 px-6 rounded-full bg-white border border-[#E7A0B4] hover:bg-[#FFF0F4] text-[#AD647D] font-bold text-sm shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Flower2 className="w-4 h-4 text-[#C9A46A]" />
                  <span>{isEn ? 'Pink & White Collection' : 'مجموعة الوردي والأبيض'}</span>
                </button>
              </div>

              <div className="pt-5 sm:pt-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-2 border-t border-[#F8DDE6]/80 text-[11px] sm:text-xs text-[#4A2030] font-semibold">
                <div className="flex items-center justify-center lg:justify-start gap-1.5 p-1.5 sm:p-0 rounded-xl bg-white/40 sm:bg-transparent">
                  <Truck className="w-4 h-4 text-[#AD647D] shrink-0" />
                  <span>{isEn ? 'Delivery in 2–5 Days' : 'توصيل واستلام خلال 2 - 5 أيام'}</span>
                </div>
                <div className="flex items-center justify-center lg:justify-start gap-1.5 p-1.5 sm:p-0 rounded-xl bg-white/40 sm:bg-transparent">
                  <Gift className="w-4 h-4 text-[#C9A46A] shrink-0" />
                  <span>{isEn ? 'Complimentary Gift Card' : 'كرت إهداء مجاني فاخر'}</span>
                </div>
                <div className="flex items-center justify-center lg:justify-start gap-1.5 p-1.5 sm:p-0 rounded-xl bg-white/40 sm:bg-transparent">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{isEn ? '100% Freshness Guarantee' : 'ضمان نضارة الزهور 100%'}</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 relative w-full min-w-0">
              <div className="relative mx-auto max-w-sm sm:max-w-md">
                <div className="aspect-4/5 rounded-3xl overflow-hidden shadow-2xl border-4 border-white ring-1 ring-[#F8DDE6] relative bg-gradient-to-tr from-[#FFF0F4] via-[#FDF3F6] to-[#FFF9FA]">
                  {visibleProducts.find((p) => p.image)?.image ? (
                    <img
                      src={visibleProducts.find((p) => p.image)?.image}
                      alt={isEn ? 'Flora Faten Signature Bouquet' : 'باقة فلورا فاتن الوردية'}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center relative overflow-hidden select-none">
                      <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#AD647D_1px,transparent_1px)] [background-size:16px_16px]" />
                      <div className="w-20 h-20 rounded-3xl bg-white shadow-md flex items-center justify-center mb-4 text-[#C9A46A] border border-pink-100 relative z-10 animate-bounce duration-1000">
                        <Flower2 className="w-10 h-10 text-[#AD647D]" />
                      </div>
                      <span className="text-[11px] font-bold tracking-widest text-[#C9A46A] uppercase mb-1">
                        Flora Faten Boutique
                      </span>
                      <h3 className="text-lg font-black text-[#2D141E] font-serif-lux">
                        {isEn ? 'Luxury Satin Rose Bouquets' : 'باقات ورد الساتان الفاخر'}
                      </h3>
                      <p className="text-xs text-[#5D2B3D]/75 mt-1 max-w-[200px]">
                        {isEn
                          ? 'Handcrafted with love in Makkah to preserve cherished memories'
                          : 'مصنوعة يدويًا بحب في مكة المكرمة لتدوم ذكرياتكم أبدًا'}
                      </p>
                    </div>
                  )}

                  <div className="absolute top-3 right-3 sm:top-4 sm:right-4 bg-white/95 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl border border-[#F8DDE6] shadow-lg flex items-center gap-2 sm:gap-2.5 max-w-[85%] z-10">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#FFF0F4] flex items-center justify-center shrink-0">
                      <Flower2 className="w-4 h-4 sm:w-5 sm:h-5 text-[#AD647D]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9px] sm:text-[10px] text-gray-500 block">
                        {isEn ? 'Handcrafted' : 'صناعة يدوية'}
                      </span>
                      <span className="text-[11px] sm:text-xs font-black text-[#2D141E] truncate block">
                        {isEn ? 'Luxury Satin Roses' : 'ورد ساتان فاخر'}
                      </span>
                    </div>
                  </div>

                  <div className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 bg-white/95 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl border border-[#F8DDE6] shadow-lg flex items-center gap-2 sm:gap-2.5 max-w-[85%] z-10">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-50 flex items-center justify-center shrink-0">
                      <Star className="w-4 h-4 sm:w-5 sm:h-5 text-[#C9A46A] fill-[#C9A46A]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9px] sm:text-[10px] text-gray-500 block">
                        {isEn ? 'Makkah' : 'مكة المكرمة'}
                      </span>
                      <span className="text-[10px] sm:text-xs font-black text-[#AD647D] truncate block">
                        {isEn ? 'Doorstep Delivery' : 'توصيل لباب بيتك'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="absolute bottom-1 right-1 sm:-bottom-3 sm:-right-3 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-tr from-[#C9A46A] to-[#E5CCA0] text-white p-1.5 sm:p-2 flex flex-col items-center justify-center text-center shadow-lg border-2 border-white font-serif-lux text-[10px] sm:text-xs font-bold pointer-events-none">
                  <span>Flora</span>
                  <span className="text-[8px] sm:text-[10px]">Faten</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* VISIBLE CATEGORIES GRID */}
      {visibleCategories.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-2">
            <div>
              <span className="text-xs font-bold text-[#C9A46A] uppercase tracking-wider">
                {isEn ? 'Exclusive Collections' : 'تشكيلاتنا الحصرية'}
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux mt-1">
                {isEn ? 'Shop by Category' : 'تسوق حسب تصنيفات الورود والهدايا'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
            >
              <span>{isEn ? 'View All Categories' : 'عرض كافة التصنيفات'}</span>
              <ForwardArrow className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {visibleCategories.map((cat) => (
              <div
                key={cat.id}
                onClick={() => onNavigate(`cat_${cat.slug}`)}
                className="group bg-white rounded-3xl border border-[#F8DDE6] hover:border-[#E7A0B4] p-3 shadow-2xs hover:shadow-xl transition-all duration-300 cursor-pointer flex flex-col items-center text-center overflow-hidden"
              >
                <div className="w-full aspect-square rounded-2xl overflow-hidden mb-3 bg-[#FFF9FA] flex items-center justify-center">
                  {cat.image ? (
                    <img
                      src={cat.image}
                      alt={isEn && cat.nameEn ? cat.nameEn : cat.name}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#FFF5F8] to-[#FCE6EE] text-[#AD647D] p-3">
                      <Flower2 className="w-8 h-8 text-[#C9A46A] mb-1.5 group-hover:scale-110 transition-transform" />
                      <span className="text-[11px] font-bold text-[#4A2030]">
                        {isEn && cat.nameEn ? cat.nameEn : cat.name}
                      </span>
                    </div>
                  )}
                </div>
                <h3 className="font-bold text-xs sm:text-sm text-[#2D141E] group-hover:text-[#AD647D] transition">
                  {isEn && cat.nameEn ? cat.nameEn : cat.name}
                </h3>
                {(isEn ? (cat.descriptionEn || cat.description) : cat.description) && (
                  <p className="text-[11px] text-gray-400 mt-1 line-clamp-1">
                    {isEn ? (cat.descriptionEn || cat.description) : cat.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* GIFTS BY OCCASION */}
      <OccasionsSection
        onNavigate={onNavigate}
        onOpenProductDetails={onOpenProductDetails}
        onOpenPackageDetails={onOpenPackageDetails}
      />

      {/* OCCASIONS SPECIAL BANNER */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative rounded-3xl overflow-hidden bg-gradient-to-r from-[#2D141E] via-[#4A2030] to-[#2D141E] text-white p-5 sm:p-8 md:p-14 shadow-2xl border border-[#F8DDE6]/20">
          <div className="relative z-10 max-w-xl space-y-4">
            <span className="bg-[#C9A46A] text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-widest inline-block">
              {isEn ? 'Grand Occasion Styling' : 'تنسيقات المناسبات الكبرى'}
            </span>

            <h3 className="text-2xl sm:text-4xl font-black font-serif-lux leading-tight">
              {isEn ? (
                <>
                  Celebrate Every Milestone: <br />
                  Graduations, Weddings & Newborns 🎓💍👶
                </>
              ) : (
                <>
                  احتفل بأجمل اللحظات: <br />
                  تخرج، زفاف، ومواليد جدد 🎓💍👶
                </>
              )}
            </h3>

            <p className="text-xs sm:text-sm text-pink-100 leading-relaxed">
              {isEn
                ? 'Full event setups with bespoke floral stands, personalized helium balloons, Belgian chocolate trays, and wax-sealed greeting cards.'
                : 'نوفر تنسيقات متكاملة تشمل الأستاندات الفاخرة، بالونات الهيليوم المخصصة بالاسم، قوالب الشوكولاتة البلجيكية، وكروت الإهداء الشمعية لتكون هديتك الأجمل في كل مناسبة.'}
            </p>

            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigate('cat_occasions-gifts')}
                className="py-3 px-6 rounded-full bg-[#E7A0B4] hover:bg-[#AD647D] text-white font-bold text-xs transition shadow-md cursor-pointer"
              >
                {isEn ? 'Browse Occasion Gifts' : 'تصفح هدايا المناسبات'}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('cat_balloons-party')}
                className="py-3 px-6 rounded-full bg-white/10 hover:bg-white/20 border border-white/30 text-white font-bold text-xs transition cursor-pointer"
              >
                {isEn ? 'Balloons & Party Favors' : 'بالونات وتوزيعات'}
              </button>
            </div>
          </div>

          <div className="hidden lg:block absolute -left-12 -bottom-12 w-80 h-80 opacity-20 pointer-events-none">
            <Flower2 className="w-full h-full text-white" />
          </div>
        </div>
      </section>

      {/* WHATSAPP CUSTOM CONCIERGE BANNER */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-4">
        <div className="bg-[#FFF4F7] border border-[#F8DDE6] rounded-3xl p-5 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className={`flex flex-col sm:flex-row items-center gap-3 sm:gap-4 text-center ${isEn ? 'sm:text-left' : 'sm:text-right'} min-w-0`}>
            <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md">
              <Phone className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-base font-bold text-[#2D141E]">
                {isEn
                  ? 'Looking for a bespoke bouquet or event order?'
                  : 'هل ترغب بتنسيق باقة خاصة أو كميات للمناسبات؟'}
              </h4>
              <p className="text-xs text-[#5D2B3D]/80 mt-1">
                {isEn
                  ? 'Chat directly with our floral designers at Flora Faten to craft a custom arrangement.'
                  : 'تحدث مباشرة مع منسقي الزهور في بوتيك فلورا فاتن وسنصنع لك طلباً مخصصاً بالكامل.'}
              </p>
            </div>
          </div>

          <a
            href={`https://wa.me/${settings.whatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
              isEn
                ? 'Hello Flora Faten, I would like to inquire about a custom floral arrangement'
                : 'مرحباً فلورا فاتن، أود الاستفسار عن تنسيق باقة مخصصة'
            )}`}
            target="_blank"
            rel="noreferrer"
            className="w-full sm:w-auto justify-center py-3 px-6 sm:px-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-2xl shadow-sm transition flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <span>{isEn ? 'Chat on WhatsApp' : 'محادثة واتساب مباشرة'}</span>
            <ForwardArrow className="w-4 h-4" />
          </a>
        </div>
      </section>
    </div>
  );
};
