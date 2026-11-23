/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/layout/Navbar';
import { BottomNavSection } from './components/layout/BottomNavSection';
import { Footer } from './components/layout/Footer';
import { HomeView } from './components/home/HomeView';
import { ProductsCatalogView } from './components/products/ProductsCatalogView';
import { ProductModal } from './components/products/ProductModal';
import { PackageModal } from './components/packages/PackageModal';
import { ProductCompareModal } from './components/products/ProductCompareModal';
import { CartDrawer } from './components/cart/CartDrawer';
import { CheckoutModal } from './components/checkout/CheckoutModal';
import { OrderTrackingView } from './components/tracking/OrderTrackingView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { SupportChatWidget } from './components/support/SupportChatWidget';
import { UserAccountView } from './components/account/UserAccountView';
import { AffiliatePortalView } from './components/affiliate/AffiliatePortalView';
import { WishlistView } from './components/wishlist/WishlistView';
import { 
  AboutView, 
  ContactView, 
  PolicyView, 
  FAQView, 
  PrivacyPolicyView, 
  TermsView, 
  DeliveryReturnPolicyView 
} from './components/pages/StaticPages';
import { Product, GiftPackage, Order } from './types';
import { Flower2, ShieldAlert, Sparkles, X, Scale } from 'lucide-react';

const MainAppContent: React.FC = () => {
  const {
    isStaff,
    serverStaffVerified,
    verifyAdminAccess,
    authLoading,
    loadingData,
    visibleProducts,
    visiblePackages,
    activeReferralCode,
    compareList
  } = useStore();
  const [showReferralBanner, setShowReferralBanner] = useState(true);

  // Active navigation tab
  const [currentTab, setCurrentTab] = useState<string>('home');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [selectedProductForModal, setSelectedProductForModal] = useState<Product | null>(null);
  const [selectedPackageForModal, setSelectedPackageForModal] = useState<GiftPackage | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);
  const [initialAdminTab, setInitialAdminTab] = useState<string | null>(null);
  const [initialTicketId, setInitialTicketId] = useState<string | null>(null);

  // Navigate helper with strict guard for admin route
  const handleNavigate = (tab: string) => {
    if (tab === 'admin' && !isStaff) {
      setCurrentTab('admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Detect manual URL attempts & deep-link support ticket URLs (?tab=admin&adminTab=support&ticketId=...)
  React.useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      const adminTabParam = urlParams.get('adminTab');
      const ticketIdParam = urlParams.get('ticketId');
      const pathIsAdmin = window.location.pathname.toLowerCase().endsWith('/admin');
      const hashIsAdmin = window.location.hash.toLowerCase().includes('/admin');
      if (adminTabParam) setInitialAdminTab(adminTabParam);
      if (ticketIdParam) setInitialTicketId(ticketIdParam);
      if (tabParam === 'admin' || pathIsAdmin || hashIsAdmin) {
        setCurrentTab('admin');
      }
    } catch (e) {}
  }, []);

  // Verify admin access against backend token/Firestore when viewing admin tab
  React.useEffect(() => {
    let active = true;
    if (currentTab === 'admin' && isStaff && !serverStaffVerified) {
      setAdminCheckLoading(true);
      verifyAdminAccess().finally(() => {
        if (active) setAdminCheckLoading(false);
      });
    }
    return () => {
      active = false;
    };
  }, [currentTab, isStaff, serverStaffVerified, verifyAdminAccess]);

  // Handle Deep Linking for Products (?product=ID / #/product/ID) and Packages (?package=ID / #/package/ID)
  React.useEffect(() => {
    if (loadingData) return;

    const parseItemFromUrl = () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const productFromQuery = urlParams.get('product');
        const packageFromQuery = urlParams.get('package');

        let productFromHash: string | null = null;
        if (window.location.hash.includes('/product/')) {
          const parts = window.location.hash.split('/product/');
          if (parts[1]) {
            productFromHash = parts[1].split('?')[0].split('&')[0];
          }
        }

        let packageFromHash: string | null = null;
        if (window.location.hash.includes('/package/')) {
          const parts = window.location.hash.split('/package/');
          if (parts[1]) {
            packageFromHash = parts[1].split('?')[0].split('&')[0];
          }
        }

        const targetProdId = productFromQuery || productFromHash;
        if (targetProdId && visibleProducts.length > 0) {
          const matchedProduct = visibleProducts.find(p => p.id === targetProdId);
          if (matchedProduct) {
            setSelectedProductForModal(matchedProduct);
          }
        }

        const targetPkgId = packageFromQuery || packageFromHash;
        if (targetPkgId && visiblePackages.length > 0) {
          const matchedPkg = visiblePackages.find(p => p.id === targetPkgId);
          if (matchedPkg) {
            setSelectedPackageForModal(matchedPkg);
          }
        }
      } catch (e) {
        console.warn('URL parsing error:', e);
      }
    };

    parseItemFromUrl();

    window.addEventListener('popstate', parseItemFromUrl);
    return () => window.removeEventListener('popstate', parseItemFromUrl);
  }, [loadingData, visibleProducts, visiblePackages]);

  // Sync URL when a product modal opens or closes
  const handleOpenProduct = (product: Product) => {
    if (product.isActive === false) return;
    setSelectedProductForModal(product);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('package');
      url.searchParams.set('product', product.id);
      window.history.pushState({ productId: product.id }, '', url.toString());
    } catch (e) {}
  };

  const handleCloseProductModal = () => {
    setSelectedProductForModal(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('product')) {
        url.searchParams.delete('product');
        window.history.pushState({}, '', url.toString());
      }
    } catch (e) {}
  };

  const handleOpenPackage = (pkg: GiftPackage) => {
    if (!pkg.isActive) return;
    setSelectedPackageForModal(pkg);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('product');
      url.searchParams.set('package', pkg.id);
      window.history.pushState({ packageId: pkg.id }, '', url.toString());
    } catch (e) {}
  };

  const handleClosePackageModal = () => {
    setSelectedPackageForModal(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('package')) {
        url.searchParams.delete('package');
        window.history.pushState({}, '', url.toString());
      }
    } catch (e) {}
  };

  const handleSelectProduct = (productId: string) => {
    const found = visibleProducts.find(p => p.id === productId);
    if (found) {
      handleOpenProduct(found);
    }
  };

  const handleSelectPackage = (packageId: string) => {
    const found = visiblePackages.find(p => p.id === packageId);
    if (found) {
      handleOpenPackage(found);
    }
  };

  const handleOrderCompleted = (_order: Order) => {
    // Keep checkout open on success view
  };

  // Determine current view component
  const renderCurrentView = () => {
    if (currentTab === 'home') {
      return (
        <HomeView
          onNavigate={handleNavigate}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
          onSelectProduct={handleSelectProduct}
        />
      );
    }

    if (currentTab === 'products') {
      return (
        <ProductsCatalogView
          initialViewMode="all"
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'packages') {
      return (
        <ProductsCatalogView
          initialViewMode="packages"
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'occasions') {
      return (
        <ProductsCatalogView
          initialViewMode="all"
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab.startsWith('cat_')) {
      const slug = currentTab.replace('cat_', '');
      return (
        <ProductsCatalogView
          initialCategory={slug}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab.startsWith('occ_')) {
      return (
        <ProductsCatalogView
          initialCategory={currentTab}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'tracking') {
      return <OrderTrackingView />;
    }

    if (currentTab === 'wishlist') {
      return (
        <WishlistView
          onNavigate={handleNavigate}
          onOpenProductDetails={handleOpenProduct}
        />
      );
    }

    if (currentTab === 'account') {
      return <UserAccountView onNavigate={handleNavigate} />;
    }

    if (currentTab === 'affiliate') {
      return <AffiliatePortalView onNavigate={handleNavigate} />;
    }

    if (currentTab === 'admin') {
      if (authLoading || adminCheckLoading) {
        return (
          <div className="flex flex-col items-center justify-center py-24 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-[#FFF0F4] border-2 border-[#E7A0B4] flex items-center justify-center animate-spin">
              <Flower2 className="w-6 h-6 text-[#AD647D]" />
            </div>
            <span className="text-xs font-bold text-[#AD647D]">جاري التحقق من صلاحيات الإدارة...</span>
          </div>
        );
      }
      if (!isStaff || !serverStaffVerified) {
        return (
          <div className="max-w-md mx-auto my-16 p-8 bg-white border border-[#F8DDE6] rounded-3xl text-center space-y-4 shadow-sm animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-[#2D141E]">لوحة التحكم محمية بصلاحيات الإدارة</h3>
            <p className="text-xs text-gray-500">
              هذه الصفحة مخصصة لمسؤولي وموظفي المتجر المصرح لهم فقط. يرجى تسجيل الدخول بحساب إداري معتمد.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => setCurrentTab('account')}
                className="py-2.5 px-5 bg-[#AD647D] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                تسجيل الدخول
              </button>
              <button
                onClick={() => setCurrentTab('home')}
                className="py-2.5 px-5 bg-white border border-[#F8DDE6] text-[#4A2030] rounded-xl text-xs font-bold cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          </div>
        );
      }
      return <AdminDashboard initialAdminTab={initialAdminTab} initialTicketId={initialTicketId} />;
    }

    if (currentTab === 'about') {
      return <AboutView />;
    }

    if (currentTab === 'contact') {
      return <ContactView />;
    }

    if (currentTab === 'faq') {
      return <FAQView />;
    }

    if (currentTab === 'privacy') {
      return <PrivacyPolicyView />;
    }

    if (currentTab === 'terms') {
      return <TermsView />;
    }

    if (currentTab === 'delivery-policy' || currentTab === 'policy') {
      return <DeliveryReturnPolicyView />;
    }

    return (
      <HomeView
        onNavigate={handleNavigate}
        onOpenProductDetails={handleOpenProduct}
        onOpenPackageDetails={handleOpenPackage}
        onSelectProduct={handleSelectProduct}
      />
    );
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#FFFDFD] text-[#2D141E] w-full max-w-full overflow-x-hidden">
      
      {/* Top Navbar */}
      <Navbar
        currentTab={currentTab}
        setCurrentTab={handleNavigate}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenCompare={() => setIsCompareOpen(true)}
        onSelectProduct={handleSelectProduct}
        onSelectPackage={handleSelectPackage}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
      />

      {/* Floating Referral Welcome Banner */}
      {activeReferralCode && showReferralBanner && (
        <div className="bg-gradient-to-r from-[#FFF0F4] via-[#FFE6ED] to-[#FFF0F4] border-b border-[#F8DDE6] px-3 sm:px-4 py-2 sm:py-2.5 text-xs text-[#AD647D] flex items-center justify-between shadow-2xs animate-fadeIn w-full max-w-full">
          <div className="max-w-7xl mx-auto flex items-center justify-between w-full gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#C9A46A] animate-pulse shrink-0" />
              <span className="text-[11px] sm:text-xs leading-relaxed truncate sm:whitespace-normal">
                أهلاً بك في Flora Faten! أنت تتسوق عبر ترشيح شريكنا (<strong className="font-mono text-[#2D141E]">{activeReferralCode}</strong>) — يتم احتساب الخصم والعمولة تلقائياً 🌸
              </span>
            </div>
            <button
              onClick={() => setShowReferralBanner(false)}
              className="text-gray-400 hover:text-gray-600 p-1 shrink-0"
              aria-label="إغلاق"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 pb-12 w-full max-w-full overflow-x-hidden">
        {loadingData ? (
          <div className="flex flex-col items-center justify-center py-24 space-y-4 text-center">
            <div className="w-14 h-14 rounded-full bg-[#FFF0F4] border-2 border-[#E7A0B4] flex items-center justify-center animate-spin">
              <Flower2 className="w-8 h-8 text-[#AD647D]" />
            </div>
            <span className="text-xs font-bold text-[#AD647D] animate-pulse">
              جاري الاتصال بقاعدة بيانات Flora Faten السحابية...
            </span>
          </div>
        ) : (
          renderCurrentView()
        )}
      </main>

      {/* Bottom Navigation Links Section (Directly before Footer) */}
      {!loadingData && currentTab !== 'admin' && (
        <BottomNavSection
          onNavigate={handleNavigate}
          onSelectProduct={handleSelectProduct}
          onSelectPackage={handleSelectPackage}
        />
      )}

      {/* Footer */}
      <Footer onNavigate={handleNavigate} />

      {/* Product Customization & Order Modal */}
      {selectedProductForModal && (
        <ProductModal
          product={selectedProductForModal}
          onClose={handleCloseProductModal}
          onOpenCart={() => setIsCartOpen(true)}
        />
      )}

      {/* Package Preview & Order Modal */}
      {selectedPackageForModal && (
        <PackageModal
          pkg={selectedPackageForModal}
          onClose={handleClosePackageModal}
          onOpenCart={() => setIsCartOpen(true)}
        />
      )}

      {/* Cart Drawer */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onProceedToCheckout={() => {
          setIsCartOpen(false);
          setIsCheckoutOpen(true);
        }}
        onContinueShopping={() => {
          setIsCartOpen(false);
          setCurrentTab('products');
        }}
      />

      {/* Checkout Modal */}
      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        onOrderCompleted={handleOrderCompleted}
      />

      {/* Product Comparison Modal (Max 3 products) */}
      <ProductCompareModal
        isOpen={isCompareOpen}
        onClose={() => setIsCompareOpen(false)}
        onOpenProductDetails={(product) => handleOpenProduct(product)}
        onOpenCart={() => setIsCartOpen(true)}
      />

      {/* Floating Compare Button when items are in compare list */}
      {compareList.length > 0 && (
        <button
          type="button"
          onClick={() => setIsCompareOpen(true)}
          className="fixed bottom-6 left-6 z-40 bg-gradient-to-r from-[#2D141E] via-[#4A2030] to-[#2D141E] text-white px-4 py-3 rounded-full shadow-2xl border border-[#C9A46A]/50 hover:border-[#C9A46A] flex items-center gap-2.5 transition transform hover:scale-105 active:scale-95 animate-fadeIn cursor-pointer"
          title="عرض جدول مقارنة الباقات"
        >
          <Scale className="w-4 h-4 text-[#C9A46A]" />
          <span className="text-xs font-bold">مقارنة الباقات</span>
          <span className="bg-[#C9A46A] text-white text-[10px] font-black w-5 h-5 rounded-full flex items-center justify-center">
            {compareList.length}
          </span>
        </button>
      )}

      {/* Floating Smart AI Customer Service & Support Widget */}
      {!loadingData && currentTab !== 'admin' && (
        <SupportChatWidget
          onOpenProductById={handleSelectProduct}
          onOpenPackageById={handleSelectPackage}
          onNavigate={handleNavigate}
        />
      )}

    </div>
  );
};

export default function App() {
  return (
    <StoreProvider>
      <MainAppContent />
    </StoreProvider>
  );
}
