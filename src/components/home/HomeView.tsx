import React from 'react';
import { Flower2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../products/ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { HeroBannerSlider } from './HeroBannerSlider';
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
  const { visibleProducts, visiblePackages, language } = useStore();
  const isEn = language === 'en';

  return (
    <div className="space-y-6 sm:space-y-10 pb-6 sm:pb-10 animate-fadeIn w-full max-w-full overflow-hidden">
      <HeroBannerSlider onNavigate={onNavigate} onSelectProduct={onSelectProduct} />

      {/* The homepage is the complete public product catalog, not a featured subset. */}
      <section
        id="products-section"
        aria-labelledby="home-products-heading"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24"
      >
        <h1 id="home-products-heading" className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux mb-4 sm:mb-6">
          {isEn ? 'All Products' : 'جميع المنتجات'}
        </h1>
        {visibleProducts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#F8DDE6] p-8 text-center max-w-md mx-auto space-y-2" role="status">
            <Flower2 className="w-8 h-8 text-[#AD647D] mx-auto" aria-hidden="true" />
            <p className="text-sm text-[#4A2030]">
              {isEn ? 'No products available yet' : 'لا توجد منتجات معروضة حالياً'}
            </p>
          </div>
        ) : (
          <div data-testid="home-all-products" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
            {visibleProducts.map((product) => (
              <div className="min-w-0" key={product.id} data-testid={`home-product-${product.id}`}>
                <ProductCard product={product} onOpenDetails={onOpenProductDetails} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Only show packages when there are active packages to shop. */}
      {visiblePackages.length > 0 && (
        <section
          id="packages-section"
          aria-labelledby="home-packages-heading"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24"
        >
          <h2 id="home-packages-heading" className="text-xl sm:text-2xl font-black text-[#2D141E] font-serif-lux mb-4 sm:mb-6">
            {isEn ? 'Packages' : 'البكجات'}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-6">
            {visiblePackages.map((pkg) => (
              <div className="min-w-0" key={pkg.id}>
                <PackageCard pkg={pkg} onOpenDetails={(selected) => onOpenPackageDetails?.(selected)} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
