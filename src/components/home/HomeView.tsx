import React from 'react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../products/ProductCard';
import { PackageCard } from '../packages/PackageCard';
import { HeroBannerSlider } from './HeroBannerSlider';
import { Product, GiftPackage } from '../../types';

interface HomeViewProps {
  packagesFirst?: boolean;
  onNavigate: (tab: string) => void;
  onSelectProduct: (productId: string) => void;
  onOpenProductDetails: (product: Product) => void;
  onOpenPackageDetails: (pkg: GiftPackage) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  packagesFirst = false,
  onNavigate,
  onSelectProduct,
  onOpenProductDetails,
  onOpenPackageDetails
}) => {
  const { visibleProducts, visiblePackages, packagesLoading, activeBanners, language } = useStore();
  const isEn = language === 'en';
  const ProductHeading = packagesFirst ? 'h2' : 'h1';
  const PackageHeading = packagesFirst ? 'h1' : 'h2';
  const sectionClass = 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 scroll-mt-24';
  const headingClass = 'text-xl sm:text-2xl font-bold text-[#2D141E] mb-3 sm:mb-5';
  const gridClass = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5';

  // Read the live public lists directly, including every newly published item.
  const productsSection = (
    <section key="products" id="products-section" aria-labelledby="home-products-heading" className={sectionClass}>
      <ProductHeading id="home-products-heading" className={headingClass}>
        {isEn ? 'All Products' : 'جميع المنتجات'}
      </ProductHeading>
      {visibleProducts.length > 0 ? (
        <div data-testid="home-all-products" className={gridClass}>
          {visibleProducts.map((product) => (
            <div className="min-w-0" key={product.id} data-testid={`home-product-${product.id}`}>
              <ProductCard product={product} onOpenDetails={onOpenProductDetails} compact />
            </div>
          ))}
        </div>
      ) : (
        <p role="status" className="py-5 text-sm text-[#5D2B3D]">
          {isEn ? 'No products available yet' : 'لا توجد منتجات معروضة حالياً'}
        </p>
      )}
    </section>
  );

  // An empty packages section is only shown when the visitor explicitly chooses Packages.
  const packagesSection = (packagesFirst || visiblePackages.length > 0) ? (
    <section key="packages" id="packages-section" aria-labelledby="home-packages-heading" className={sectionClass}>
      <PackageHeading id="home-packages-heading" className={headingClass}>
        {isEn ? 'All Packages' : 'جميع البكجات'}
      </PackageHeading>
      {visiblePackages.length > 0 ? (
        <div data-testid="home-all-packages" className={gridClass}>
          {visiblePackages.map((pkg) => (
            <div className="min-w-0" key={pkg.id} data-testid={`home-package-${pkg.id}`}>
              <PackageCard pkg={pkg} onOpenDetails={onOpenPackageDetails} compact />
            </div>
          ))}
        </div>
      ) : (
        <p role="status" className="py-5 text-sm text-[#5D2B3D]">
          {packagesLoading
            ? (isEn ? 'Loading packages…' : 'جاري تحميل البكجات…')
            : (isEn ? 'No packages available yet' : 'لا توجد بكجات منشورة حالياً')}
        </p>
      )}
    </section>
  ) : null;

  return (
    <div data-testid="simple-storefront" className="space-y-7 sm:space-y-10 py-4 sm:py-6 w-full max-w-full overflow-hidden">
      {!packagesFirst && activeBanners.length > 0 && (
        <HeroBannerSlider onNavigate={onNavigate} onSelectProduct={onSelectProduct} />
      )}
      {packagesFirst ? [packagesSection, productsSection] : [productsSection, packagesSection]}
    </div>
  );
};
