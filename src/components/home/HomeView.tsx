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
  const { visibleProducts, visiblePackages, packagesLoading, activeBanners, language, reviews } = useStore();
  // Only real approved customer reviews; the section stays hidden until some exist.
  const approvedReviews = reviews
    .filter((r) => r.status === 'approved' && r.comment?.trim())
    .slice(0, 6);
  const isEn = language === 'en';
  const ProductHeading = packagesFirst ? 'h2' : 'h1';
  const PackageHeading = packagesFirst ? 'h1' : 'h2';
  const sectionClass = 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 scroll-mt-24';
  const headingClass = 'text-xl sm:text-2xl font-bold text-[#2D141E] mb-3 sm:mb-5';
  const gridClass = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5';

  // In-stock products first; sold-out items stay listed last instead of
  // leading the homepage. Stable sort keeps the store's own order otherwise.
  const sortedProducts = [...visibleProducts].sort(
    (a, b) => Number(b.stock > 0) - Number(a.stock > 0)
  );

  // Read the live public lists directly, including every newly published item.
  const productsSection = (
    <section key="products" id="products-section" aria-labelledby="home-products-heading" className={sectionClass}>
      <ProductHeading id="home-products-heading" className={headingClass}>
        {isEn ? 'All Products' : 'جميع المنتجات'}
      </ProductHeading>
      {visibleProducts.length > 0 ? (
        <div data-testid="home-all-products" className={gridClass}>
          {sortedProducts.map((product) => (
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
      {approvedReviews.length > 0 && (
        <section className={sectionClass} aria-labelledby="home-reviews-heading">
          <h2 id="home-reviews-heading" className={headingClass}>
            {isEn ? 'Customer Reviews' : 'تقييمات عميلاتنا'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
            {approvedReviews.map((review) => (
              <article key={review.id} className="rounded-2xl border border-[#EAD9E0] bg-white p-4">
                <div aria-label={`${review.rating}/5`} className="text-[#C9A46A] text-sm">
                  {'★'.repeat(Math.max(0, Math.min(5, Math.round(review.rating))))}
                </div>
                <p className="mt-2 text-sm text-[#2D141E] leading-6">{review.comment}</p>
                {review.images && review.images.length > 0 && (
                  <img src={review.images[0]} alt="" loading="lazy" className="mt-3 h-32 w-full rounded-xl object-cover" />
                )}
                <p className="mt-3 text-xs text-[#5D2B3D]">
                  {review.userName}
                  {review.verifiedPurchase ? (isEn ? ' · Verified purchase' : ' · شراء موثّق') : ''}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
