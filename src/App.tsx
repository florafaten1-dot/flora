/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/layout/Navbar';
import { HeaderSearchBar } from './components/layout/HeaderSearchBar';
import { FixedBottomNav } from './components/layout/FixedBottomNav';
import { BottomNavSection } from './components/layout/BottomNavSection';
import { Footer } from './components/layout/Footer';
import { HomeView } from './components/home/HomeView';
import { ProductsCatalogView } from './components/products/ProductsCatalogView';
import { ProductDetailsPage } from './components/products/ProductDetailsPage';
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
import { UnavailableItemView } from './components/common/UnavailableItemView';
import { FloraLoadingScreen } from './components/common/FloraLoadingScreen';
import {
  AboutView,
  ContactView,
  PolicyView,
  FAQView,
  PrivacyPolicyView,
  TermsView,
  DeliveryReturnPolicyView,
  CustomOrderView,
  SupportView
} from './components/pages/StaticPages';
import { UnsubscribeView } from './components/pages/UnsubscribeView';
import { BlogListView, BlogPostView } from './components/pages/BlogView';
import { parseBlogRoute, getBlogPost, blogPostSeoTitle, BLOG_LIST_SEO_TITLE, BLOG_LIST_SEO_DESCRIPTION } from './lib/blogPosts';
import { Product, GiftPackage, Order } from './types';
import {
  findProductByIdOrSlug,
  getPermanentPackageUrl,
  getPermanentProductUrl,
  parseDirectItemRoute,
  resolveCurrentPackagePrice,
  resolveCurrentProductPrice,
  truncateDescription
} from './lib/shareLinks';
import {
  applyBilingualSeoTags,
  applyStructuredDataJsonLd,
  buildProductJsonLd,
  getDefaultStoreSeo
} from './lib/seoMeta';
import {
  buildLocalizedPathname,
  formatCurrencyLabel,
  getLocalizedPackageDescription,
  getLocalizedPackageName,
  getLocalizedProductDescription,
  getLocalizedProductName
} from './lib/i18nHelpers';
import { ShieldAlert, Sparkles, X, Scale } from 'lucide-react';

const MainAppContent: React.FC = () => {
  const {
    currentUser,
    isOwner,
    isStaff,
    serverStaffVerified,
    adminVerifyLoading,
    adminVerifyError,
    verifyAdminAccess,
    interactiveAuthSeq,
    authLoading,
    loadingData,
    loadingPhase,
    packagesLoading,
    connectionError,
    retryStoreConnection,
    products,
    packages,
    visibleProducts,
    visiblePackages,
    settings,
    activeReferralCode,
    compareList,
    language
  } = useStore();
  const [showReferralBanner, setShowReferralBanner] = useState(true);

  // Active navigation tab
  const [currentTab, setCurrentTab] = useState<string>('home');
  const [blogRoute, setBlogRoute] = useState(() => parseBlogRoute(typeof window !== 'undefined' ? window.location.pathname : ''));
  const [searchQuery, setSearchQuery] = useState('');

  // Page & Modal route state
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [previousTabBeforeProduct, setPreviousTabBeforeProduct] = useState<string>('home');
  const [selectedPackageForModal, setSelectedPackageForModal] = useState<GiftPackage | null>(null);
  const [unavailableDirectItem, setUnavailableDirectItem] = useState<{
    type: 'product' | 'package';
    id: string;
    isDeactivated: boolean;
  } | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);
  const [initialAdminTab, setInitialAdminTab] = useState<string | null>(null);
  const [initialTicketId, setInitialTicketId] = useState<string | null>(null);

  const wasAuthenticatedRef = React.useRef(false);
  const ownerPausedAutoAdminRef = React.useRef(false);
  const lastHandledAuthSeqRef = React.useRef(interactiveAuthSeq);

  const buildUrlPreservingReferral = (targetPathname: string) => {
    try {
      const current = new URL(window.location.href);
      const nextParams = new URLSearchParams();
      const ref = current.searchParams.get('ref') || current.searchParams.get('aff');
      if (ref) {
        nextParams.set(current.searchParams.has('aff') ? 'aff' : 'ref', ref);
      }
      const localizedPath =
        language === 'en' ? buildLocalizedPathname(targetPathname, 'en') : targetPathname;
      const qs = nextParams.toString();
      return qs ? `${localizedPath}?${qs}` : localizedPath;
    } catch {
      return targetPathname;
    }
  };

  const buildAdminUrlPreservingParams = () => {
    try {
      const current = new URL(window.location.href);
      const nextParams = new URLSearchParams();
      const ref = current.searchParams.get('ref') || current.searchParams.get('aff');
      if (ref) {
        nextParams.set(current.searchParams.has('aff') ? 'aff' : 'ref', ref);
      }
      nextParams.set('tab', 'admin');
      const adminTab = current.searchParams.get('adminTab');
      const ticketId = current.searchParams.get('ticketId');
      if (adminTab) nextParams.set('adminTab', adminTab);
      if (ticketId) nextParams.set('ticketId', ticketId);
      return `/?${nextParams.toString()}`;
    } catch {
      return '/?tab=admin';
    }
  };

  // Navigate helper with strict guard for admin route, owner preview state, and exiting product pages
  const handleNavigate = (tab: string) => {
    setSelectedProduct(null);
    setSelectedPackageForModal(null);
    setUnavailableDirectItem(null);

    if (tab === 'admin') {
      ownerPausedAutoAdminRef.current = false;
      if (!isStaff) {
        setCurrentTab('admin');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      try {
        window.history.replaceState({}, '', buildAdminUrlPreservingParams());
      } catch {}
      setCurrentTab('admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (isOwner) {
      ownerPausedAutoAdminRef.current = true;
    }
    if (tab === 'blog') {
      try { window.history.pushState({ tab }, '', buildUrlPreservingReferral('/blog')); } catch {}
      setBlogRoute({ type: 'list' });
      setCurrentTab('blog');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setBlogRoute(null);
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const pathIsAdmin = window.location.pathname.toLowerCase().endsWith('/admin');
      const directMatch = parseDirectItemRoute(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (urlParams.get('tab') === 'admin' || pathIsAdmin) {
        window.history.replaceState({}, '', buildUrlPreservingReferral('/'));
      } else if (directMatch || parseBlogRoute(window.location.pathname)) {
        window.history.pushState({ tab }, '', buildUrlPreservingReferral('/'));
      }
    } catch {}
    if (tab === 'home' || tab === 'packages') setSearchQuery('');
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Reset storefront pause flag whenever an interactive sign-in completes
  React.useEffect(() => {
    if (interactiveAuthSeq !== lastHandledAuthSeqRef.current) {
      lastHandledAuthSeqRef.current = interactiveAuthSeq;
      ownerPausedAutoAdminRef.current = false;
    }
  }, [interactiveAuthSeq]);

  // Auto-redirect verified Owner to Admin Dashboard on sign-in & reload, and return to Storefront on logout
  React.useEffect(() => {
    if (authLoading) return;

    if (currentUser) {
      wasAuthenticatedRef.current = true;
      const hasDirectItemUrl = Boolean(
        parseDirectItemRoute(
          window.location.pathname,
          window.location.search,
          window.location.hash
        )
      );
      const shouldAutoRedirectToAdmin =
        !ownerPausedAutoAdminRef.current &&
        !hasDirectItemUrl &&
        !selectedProduct &&
        !selectedPackageForModal &&
        (isOwner || (isStaff && currentTab === 'account'));
      if (shouldAutoRedirectToAdmin) {
        if (currentTab !== 'admin') {
          setCurrentTab('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        try {
          const urlParams = new URLSearchParams(window.location.search);
          if (urlParams.get('tab') !== 'admin') {
            window.history.replaceState({}, '', buildAdminUrlPreservingParams());
          }
        } catch {}
      }
    } else if (wasAuthenticatedRef.current) {
      wasAuthenticatedRef.current = false;
      ownerPausedAutoAdminRef.current = false;
      setCurrentTab('home');
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const pathIsAdmin = window.location.pathname.toLowerCase().endsWith('/admin');
        if (urlParams.get('tab') === 'admin' || pathIsAdmin) {
          window.history.replaceState({}, '', buildUrlPreservingReferral('/'));
        }
      } catch {}
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [
    authLoading,
    currentUser,
    isOwner,
    isStaff,
    currentTab,
    selectedProduct,
    selectedPackageForModal
  ]);

  // Detect manual URL attempts & deep-link support ticket URLs (?tab=admin&adminTab=support&ticketId=...)
  React.useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      const adminTabParam = urlParams.get('adminTab');
      const ticketIdParam = urlParams.get('ticketId');
      const pathIsAdmin = window.location.pathname.toLowerCase().endsWith('/admin');
      const hashIsAdmin = window.location.hash.toLowerCase().includes('/admin');
      const pathIsUnsubscribe = window.location.pathname.toLowerCase().includes('/unsubscribe');
      if (adminTabParam) setInitialAdminTab(adminTabParam);
      if (ticketIdParam) setInitialTicketId(ticketIdParam);
      if (pathIsUnsubscribe || tabParam === 'unsubscribe') {
        ownerPausedAutoAdminRef.current = true;
        setCurrentTab('unsubscribe');
        return;
      }
      if (tabParam === 'privacy' && !pathIsAdmin && !hashIsAdmin) {
        ownerPausedAutoAdminRef.current = true;
        setCurrentTab('privacy');
        return;
      }
      if ((tabParam === 'custom-order' || tabParam === 'support' || tabParam === 'delivery-policy' || tabParam === 'policy') && !pathIsAdmin && !hashIsAdmin) {
        ownerPausedAutoAdminRef.current = true;
        setCurrentTab(tabParam);
        return;
      }
      if (tabParam === 'admin' || pathIsAdmin || hashIsAdmin) {
        ownerPausedAutoAdminRef.current = false;
        setCurrentTab('admin');
      }
    } catch (e) {}
  }, []);

  const adminTabEntryVerifiedRef = React.useRef(false);
  const lastAdminAuthKeyRef = React.useRef<string>('');
  const [adminWaitSeconds, setAdminWaitSeconds] = useState(0);
  const [adminWatchdogTimedOut, setAdminWatchdogTimedOut] = useState(false);

  // Verify admin access against backend token/Firestore when entering admin tab
  React.useEffect(() => {
    const authKey = `${currentUser?.uid || ''}:${interactiveAuthSeq}`;
    if (lastAdminAuthKeyRef.current !== authKey) {
      lastAdminAuthKeyRef.current = authKey;
      adminTabEntryVerifiedRef.current = false;
    }

    if (currentTab !== 'admin') {
      adminTabEntryVerifiedRef.current = false;
      setAdminCheckLoading(false);
      setAdminWaitSeconds(0);
      setAdminWatchdogTimedOut(false);
      return;
    }

    if (
      isStaff &&
      !serverStaffVerified &&
      !adminVerifyLoading &&
      adminVerifyError === null &&
      !adminTabEntryVerifiedRef.current
    ) {
      adminTabEntryVerifiedRef.current = true;
      setAdminWatchdogTimedOut(false);
      setAdminCheckLoading(true);
      // Never gate setAdminCheckLoading(false) on an effect-local flag that resets when adminVerifyLoading flips true
      verifyAdminAccess(false).finally(() => {
        setAdminCheckLoading(false);
      });
    }
  }, [currentTab, currentUser?.uid, interactiveAuthSeq, isStaff, serverStaffVerified, adminVerifyLoading, adminVerifyError, verifyAdminAccess]);

  // Safety watchdog & live diagnostic elapsed timer while checking admin permissions
  React.useEffect(() => {
    const isCheckingNow =
      currentTab === 'admin' &&
      !adminWatchdogTimedOut &&
      (authLoading || adminCheckLoading || adminVerifyLoading);

    if (!isCheckingNow) {
      setAdminWaitSeconds(0);
      return;
    }

    const interval = setInterval(() => {
      setAdminWaitSeconds((prev) => {
        const next = prev + 1;
        if (next >= 17) {
          setAdminCheckLoading(false);
          setAdminWatchdogTimedOut(true);
        }
        return next;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [currentTab, authLoading, adminCheckLoading, adminVerifyLoading, adminWatchdogTimedOut]);

  // Keep blog route (/blog, /blog/<slug>) in sync with back/forward navigation
  React.useEffect(() => {
    const syncBlogRoute = () => setBlogRoute(parseBlogRoute(window.location.pathname));
    window.addEventListener('popstate', syncBlogRoute);
    return () => window.removeEventListener('popstate', syncBlogRoute);
  }, []);

  // Handle Deep Linking for Products (/product/:id, ?product=, #/product/) and Packages (/package/:id, ?package=, #/package/)
  React.useEffect(() => {
    if (loadingData) return;

    const parseItemFromUrl = () => {
      try {
        const match = parseDirectItemRoute(
          window.location.pathname,
          window.location.search,
          window.location.hash
        );

        if (!match) {
          setUnavailableDirectItem(null);
          setSelectedProduct(null);
          setSelectedPackageForModal(null);
          return;
        }

        if (match.type === 'product') {
          const activeProd = findProductByIdOrSlug(visibleProducts, match.id);
          if (activeProd) {
            setUnavailableDirectItem(null);
            setSelectedPackageForModal(null);
            setSelectedProduct(activeProd);
          } else {
            const rawProd = findProductByIdOrSlug(products, match.id);
            setSelectedProduct(null);
            setSelectedPackageForModal(null);
            setUnavailableDirectItem({
              type: 'product',
              id: match.id,
              isDeactivated: Boolean(rawProd && rawProd.isActive === false)
            });
          }
          return;
        }

        // Package route: wait cleanly until packages listener resolves before marking unavailable
        if (packagesLoading && packages.length === 0) {
          return;
        }
        const activePkg = visiblePackages.find((pkg) => pkg.id === match.id);
        if (activePkg) {
          setUnavailableDirectItem(null);
          setSelectedProduct(null);
          setSelectedPackageForModal(activePkg);
        } else {
          const rawPkg = packages.find((pkg) => pkg.id === match.id);
          setSelectedProduct(null);
          setSelectedPackageForModal(null);
          setUnavailableDirectItem({
            type: 'package',
            id: match.id,
            isDeactivated: rawPkg ? !rawPkg.isActive : true
          });
        }
      } catch (e) {
        console.warn('URL parsing error:', e);
      }
    };

    parseItemFromUrl();

    window.addEventListener('popstate', parseItemFromUrl);
    return () => window.removeEventListener('popstate', parseItemFromUrl);
  }, [loadingData, packagesLoading, products, packages, visibleProducts, visiblePackages]);

  // Keep browser tab <title>, hreflang, canonical & dynamic Open Graph metadata synchronized
  React.useEffect(() => {
    const defaultSeo = getDefaultStoreSeo(language, settings.publicSiteUrl);

    if (selectedProduct && selectedProduct.isActive !== false) {
      const { currentPrice } = resolveCurrentProductPrice(selectedProduct);
      const arUrl = getPermanentProductUrl(selectedProduct.id, settings.publicSiteUrl, undefined, 'ar');
      const enUrl = getPermanentProductUrl(selectedProduct.id, settings.publicSiteUrl, undefined, 'en');
      const canonicalUrl = language === 'en' ? enUrl : arUrl;
      const localizedName = getLocalizedProductName(selectedProduct, language);
      const localizedDesc =
        truncateDescription(getLocalizedProductDescription(selectedProduct, language), 155) ||
        defaultSeo.description;
      const title = language === 'en'
        ? `${localizedName} — Permanent satin roses in Makkah for ${formatCurrencyLabel(currentPrice, language)} | Flora Faten`
        : `${localizedName} — ورد ساتان دائم في مكة بـ${formatCurrencyLabel(currentPrice, language)} | فلورا فاتن`;
      applyBilingualSeoTags({
        language,
        title,
        description: localizedDesc,
        canonicalUrl,
        arUrl,
        enUrl,
        configuredPublicSiteUrl: settings.publicSiteUrl
      });
      const productImages = [
        selectedProduct.image,
        ...(Array.isArray(selectedProduct.images) ? selectedProduct.images : [])
      ].filter((img): img is string => typeof img === 'string' && img.trim().length > 0);
      applyStructuredDataJsonLd(
        'flora-product-jsonld',
        buildProductJsonLd({
          id: selectedProduct.id,
          sku: (selectedProduct as Product & { sku?: string }).sku,
          name: localizedName,
          description: localizedDesc,
          url: canonicalUrl,
          images: productImages,
          price: currentPrice,
          inStock: selectedProduct.stock > 0,
          rating: selectedProduct.rating,
          reviewsCount: selectedProduct.reviewsCount,
          category: language === 'en' && selectedProduct.categoryNameEn
            ? selectedProduct.categoryNameEn
            : selectedProduct.categoryName || selectedProduct.category
        })
      );
      return;
    }

    if (selectedPackageForModal && selectedPackageForModal.isActive) {
      const { currentPrice } = resolveCurrentPackagePrice(selectedPackageForModal);
      const arUrl = getPermanentPackageUrl(selectedPackageForModal.id, settings.publicSiteUrl, undefined, 'ar');
      const enUrl = getPermanentPackageUrl(selectedPackageForModal.id, settings.publicSiteUrl, undefined, 'en');
      const canonicalUrl = language === 'en' ? enUrl : arUrl;
      const localizedName = getLocalizedPackageName(selectedPackageForModal, language);
      const localizedDesc =
        truncateDescription(getLocalizedPackageDescription(selectedPackageForModal, language), 155) ||
        defaultSeo.description;
      const title = language === 'en'
        ? `${localizedName} — Permanent satin roses in Makkah for ${formatCurrencyLabel(currentPrice, language)} | Flora Faten`
        : `${localizedName} — ورد ساتان دائم في مكة بـ${formatCurrencyLabel(currentPrice, language)} | فلورا فاتن`;
      applyBilingualSeoTags({
        language,
        title,
        description: localizedDesc,
        canonicalUrl,
        arUrl,
        enUrl,
        configuredPublicSiteUrl: settings.publicSiteUrl
      });
      const packageImages = [
        selectedPackageForModal.image,
        ...(Array.isArray(selectedPackageForModal.images) ? selectedPackageForModal.images : [])
      ].filter((img): img is string => typeof img === 'string' && img.trim().length > 0);
      applyStructuredDataJsonLd(
        'flora-product-jsonld',
        buildProductJsonLd({
          id: selectedPackageForModal.id,
          name: localizedName,
          description: localizedDesc,
          url: canonicalUrl,
          images: packageImages,
          price: currentPrice,
          inStock: true
        })
      );
      return;
    }

    applyStructuredDataJsonLd('flora-product-jsonld', null);

    if (unavailableDirectItem) {
      const title =
        language === 'en'
          ? unavailableDirectItem.type === 'package'
            ? 'Package Unavailable | Flora Faten'
            : 'Product Unavailable | Flora Faten'
          : unavailableDirectItem.type === 'package'
          ? 'الباقة غير متاحة حالياً | Flora Faten'
          : 'المنتج غير متاح حالياً | Flora Faten';
      applyBilingualSeoTags({
        language,
        title,
        description: defaultSeo.description,
        canonicalUrl: defaultSeo.canonicalUrl,
        arUrl: defaultSeo.arUrl,
        enUrl: defaultSeo.enUrl,
        configuredPublicSiteUrl: settings.publicSiteUrl
      });
      return;
    }

    if (blogRoute) {
      const post = blogRoute.type === 'post' ? getBlogPost(blogRoute.slug) : undefined;
      const origin = defaultSeo.arUrl.replace(/\/ar\/?$/, '');
      const blogPath = blogRoute.type === 'post' ? `/blog/${blogRoute.slug}` : '/blog';
      applyBilingualSeoTags({
        language,
        title: post ? blogPostSeoTitle(post) : BLOG_LIST_SEO_TITLE,
        description: post ? post.description : BLOG_LIST_SEO_DESCRIPTION,
        canonicalUrl: `${origin}${blogPath}`,
        arUrl: `${origin}${blogPath}`,
        enUrl: `${origin}/en${blogPath}`,
        configuredPublicSiteUrl: settings.publicSiteUrl
      });
      return;
    }

    applyBilingualSeoTags({
      language,
      title: defaultSeo.title,
      description: defaultSeo.description,
      canonicalUrl: defaultSeo.canonicalUrl,
      arUrl: defaultSeo.arUrl,
      enUrl: defaultSeo.enUrl,
      configuredPublicSiteUrl: settings.publicSiteUrl
    });
  }, [selectedProduct, selectedPackageForModal, unavailableDirectItem, blogRoute, settings.publicSiteUrl, language]);

  // Open standalone Product Details Page with canonical /product/:id URL & history state
  const handleOpenProduct = (product: Product) => {
    if (product.isActive === false) return;
    if (!selectedProduct) {
      setPreviousTabBeforeProduct(currentTab === 'admin' ? 'home' : currentTab);
    }
    setUnavailableDirectItem(null);
    setSelectedPackageForModal(null);
    setSelectedProduct(product);
    if (isOwner) {
      ownerPausedAutoAdminRef.current = true;
    }
    try {
      const targetPathname = `/product/${encodeURIComponent(product.id)}`;
      const nextUrl = buildUrlPreservingReferral(targetPathname);
      if (window.location.pathname !== targetPathname) {
        window.history.pushState({ productId: product.id }, '', nextUrl);
      }
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackFromProduct = () => {
    const returnTab = previousTabBeforeProduct || 'home';
    setSelectedProduct(null);
    setCurrentTab(returnTab);
    try {
      const match = parseDirectItemRoute(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (match?.type === 'product') {
        window.history.pushState({ tab: returnTab }, '', buildUrlPreservingReferral('/'));
      }
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPackage = (pkg: GiftPackage) => {
    if (!pkg.isActive) return;
    setUnavailableDirectItem(null);
    setSelectedProduct(null);
    setSelectedPackageForModal(pkg);
    try {
      const nextUrl = buildUrlPreservingReferral(`/package/${encodeURIComponent(pkg.id)}`);
      window.history.pushState({ packageId: pkg.id }, '', nextUrl);
    } catch (e) {}
  };

  const handleClosePackageModal = () => {
    setSelectedPackageForModal(null);
    try {
      const match = parseDirectItemRoute(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (match?.type === 'package') {
        window.history.pushState({}, '', buildUrlPreservingReferral('/'));
      }
    } catch (e) {}
  };

  const handleExitUnavailableItem = (targetTab: string) => {
    setUnavailableDirectItem(null);
    setCurrentTab(targetTab);
    try {
      window.history.pushState({}, '', buildUrlPreservingReferral('/'));
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectProduct = (productId: string) => {
    const found = findProductByIdOrSlug(visibleProducts, productId);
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
    const directRouteMatch =
      typeof window !== 'undefined'
        ? parseDirectItemRoute(window.location.pathname, window.location.search, window.location.hash)
        : null;

    if (blogRoute) {
      return blogRoute.type === 'post' ? <BlogPostView slug={blogRoute.slug} /> : <BlogListView />;
    }

    if (directRouteMatch?.type === 'package' && packagesLoading && packages.length === 0) {
      return (
        <div className="max-w-3xl mx-auto px-4 py-8">
          <FloraLoadingScreen
            variant="inline"
            isLoading={true}
            phase="loading_store"
            language={language}
            testId="package-route-loading-screen"
          />
        </div>
      );
    }

    if (unavailableDirectItem) {
      return (
        <UnavailableItemView
          type={unavailableDirectItem.type}
          isDeactivated={unavailableDirectItem.isDeactivated}
          onBackToStore={() => handleExitUnavailableItem('home')}
          onBrowseCatalog={() =>
            handleExitUnavailableItem(unavailableDirectItem.type === 'package' ? 'packages' : 'products')
          }
        />
      );
    }

    if (selectedProduct) {
      const isEn = language === 'en';
      const backLabel =
        previousTabBeforeProduct === 'categories' || previousTabBeforeProduct.startsWith('cat_')
          ? isEn ? 'Back to Categories' : 'الرجوع للأقسام'
          : previousTabBeforeProduct === 'products'
          ? isEn ? 'Back to Products' : 'الرجوع للمنتجات'
          : previousTabBeforeProduct === 'wishlist'
          ? isEn ? 'Back to Wishlist' : 'الرجوع للمفضلة'
          : isEn ? 'Back to Store' : 'الرجوع للمتجر';

      return (
        <ProductDetailsPage
          product={selectedProduct}
          previousTabLabel={backLabel}
          onBack={handleBackFromProduct}
          onNavigateHome={() => handleNavigate('home')}
          onNavigateCategory={(catSlug) => handleNavigate(`cat_${catSlug}`)}
          onOpenProduct={handleOpenProduct}
          onOpenCart={() => setIsCartOpen(true)}
          onBuyNow={() => {
            setIsCartOpen(false);
            setIsCheckoutOpen(true);
          }}
        />
      );
    }

    if (currentTab === 'home' || currentTab === 'packages') {
      return (
        <HomeView
          packagesFirst={currentTab === 'packages'}
          onNavigate={handleNavigate}
          onSelectProduct={handleSelectProduct}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'products') {
      return (
        <ProductsCatalogView
          initialViewMode="all"
          externalSearchQuery={searchQuery}
          onExternalSearchChange={setSearchQuery}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'categories') {
      return (
        <ProductsCatalogView
          initialViewMode="all"
          showCategoriesShowcase={true}
          externalSearchQuery={searchQuery}
          onExternalSearchChange={setSearchQuery}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab === 'occasions') {
      return (
        <ProductsCatalogView
          initialViewMode="all"
          externalSearchQuery={searchQuery}
          onExternalSearchChange={setSearchQuery}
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
          externalSearchQuery={searchQuery}
          onExternalSearchChange={setSearchQuery}
          onOpenProductDetails={handleOpenProduct}
          onOpenPackageDetails={handleOpenPackage}
        />
      );
    }

    if (currentTab.startsWith('occ_')) {
      return (
        <ProductsCatalogView
          initialCategory={currentTab}
          externalSearchQuery={searchQuery}
          onExternalSearchChange={setSearchQuery}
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
      const isCheckingAdmin =
        !adminWatchdogTimedOut &&
        (authLoading || adminCheckLoading || adminVerifyLoading);

      if (isCheckingAdmin) {
        const diagnosticStage = authLoading
          ? language === 'en'
            ? 'Step 1/2: Checking Firebase Auth session...'
            : 'الخطوة 1/2: التحقق من جلسة المصادقة في Firebase...'
          : language === 'en'
          ? 'Step 2/2: Contacting backend endpoint POST /api/admin/verify...'
          : 'الخطوة 2/2: الاتصال بخادم التطبيق عبر POST /api/admin/verify...';

        return (
          <div data-testid="admin-verifying-state" className="max-w-3xl mx-auto px-4 py-8">
            <FloraLoadingScreen
              variant="inline"
              isLoading={true}
              phase="connecting"
              language={language}
              message={
                language === 'en'
                  ? 'Verifying administrator permissions'
                  : 'جاري التحقق من صلاحيات الإدارة'
              }
              subtext={`${diagnosticStage}${adminWaitSeconds >= 3 ? ` (${adminWaitSeconds}s)` : ''}`}
              onRetry={
                adminWaitSeconds >= 5
                  ? () => {
                      setAdminWatchdogTimedOut(false);
                      setAdminWaitSeconds(0);
                      setAdminCheckLoading(true);
                      verifyAdminAccess(true).finally(() => setAdminCheckLoading(false));
                    }
                  : undefined
              }
              retryLabel={language === 'en' ? 'Retry Now' : 'إعادة المحاولة الآن'}
              onSecondaryAction={adminWaitSeconds >= 5 ? () => handleNavigate('home') : undefined}
              secondaryActionLabel={language === 'en' ? 'Back to Store' : 'العودة للمتجر'}
              testId="admin-flora-loading-screen"
            />
          </div>
        );
      }
      if (!isStaff || !serverStaffVerified) {
        const displayError = adminWatchdogTimedOut
          ? adminVerifyError ||
            (language === 'en'
              ? 'Verification timed out waiting for POST /api/admin/verify. Please check that the API server is deployed and reachable on the current domain.'
              : 'انتهت مهلة انتظار التحقق من الصلاحيات (17 ثانية). يرجى التأكد من عمل خادم API على المسار POST /api/admin/verify في النطاق الحالي ثم الضغط على إعادة المحاولة.')
          : isStaff
          ? adminVerifyError ||
            (language === 'en'
              ? 'Unable to complete server administrator verification. Please retry.'
              : 'تعذر إكمال التحقق من صلاحيات الإدارة على الخادم. يرجى الضغط على إعادة المحاولة.')
          : null;

        return (
          <div
            data-testid="admin-protected-card"
            className="max-w-md mx-auto my-16 p-8 bg-white border border-[#F8DDE6] rounded-3xl text-center space-y-4 shadow-sm animate-fadeIn"
          >
            <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-[#2D141E]">
              {language === 'en'
                ? 'Admin Dashboard Protected'
                : 'لوحة التحكم محمية بصلاحيات الإدارة'}
            </h3>
            <p className="text-xs text-gray-500">
              {language === 'en'
                ? 'This page is restricted to authorized store administrators and staff only. Please sign in with an approved admin account.'
                : 'هذه الصفحة مخصصة لمسؤولي وموظفي المتجر المصرح لهم فقط. يرجى تسجيل الدخول بحساب إداري معتمد.'}
            </p>
            {displayError && (
              <div
                data-testid="admin-verify-error"
                className="p-3 bg-amber-50/80 border border-amber-200 rounded-2xl text-[11px] text-amber-800 leading-relaxed"
              >
                {displayError}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {isStaff && (
                <button
                  type="button"
                  data-testid="admin-retry-button"
                  onClick={() => {
                    setAdminWatchdogTimedOut(false);
                    setAdminWaitSeconds(0);
                    setAdminCheckLoading(true);
                    verifyAdminAccess(true).finally(() => setAdminCheckLoading(false));
                  }}
                  className="min-h-[44px] py-2.5 px-5 bg-[#C9A46A] hover:bg-[#b59157] text-white rounded-xl text-xs font-bold cursor-pointer transition"
                >
                  {language === 'en' ? 'Retry' : 'إعادة المحاولة'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleNavigate('account')}
                className="min-h-[44px] py-2.5 px-5 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold cursor-pointer transition"
              >
                {language === 'en' ? 'Sign In' : 'تسجيل الدخول'}
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                className="min-h-[44px] py-2.5 px-5 bg-white border border-[#F8DDE6] text-[#4A2030] rounded-xl text-xs font-bold cursor-pointer transition"
              >
                {language === 'en' ? 'Back to Store' : 'العودة للمتجر'}
              </button>
            </div>
          </div>
        );
      }
      return (
        <AdminDashboard
          initialAdminTab={initialAdminTab}
          initialTicketId={initialTicketId}
          onNavigate={handleNavigate}
        />
      );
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

    if (currentTab === 'custom-order') {
      return <CustomOrderView />;
    }

    if (currentTab === 'support') {
      return <SupportView onNavigate={handleNavigate} />;
    }

    if (currentTab === 'unsubscribe') {
      return <UnsubscribeView onBackToStore={() => handleNavigate('home')} />;
    }

    return (
      <HomeView
        onNavigate={handleNavigate}
        onSelectProduct={handleSelectProduct}
        onOpenProductDetails={handleOpenProduct}
        onOpenPackageDetails={handleOpenPackage}
      />
    );
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#FFFDFD] text-[#2D141E] w-full max-w-full overflow-x-hidden">
      
      {/* Top Header (Logo, Language Dropdown, Account, Cart, SideDrawer Trigger) */}
      <Navbar
        currentTab={currentTab}
        setCurrentTab={handleNavigate}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenCompare={() => setIsCompareOpen(true)}
        onSelectProduct={handleSelectProduct}
      />

      {/* Prominent Storefront Search Bar Directly Below Top Header */}
      {currentTab !== 'admin' && (
        <HeaderSearchBar
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onSelectProduct={handleSelectProduct}
          onSelectPackage={handleSelectPackage}
          onNavigate={handleNavigate}
        />
      )}

      {/* Floating Referral Welcome Banner */}
      {activeReferralCode && showReferralBanner && (
        <div className="bg-gradient-to-r from-[#FFF0F4] via-[#FFE6ED] to-[#FFF0F4] border-b border-[#F8DDE6] px-3 sm:px-4 py-2 sm:py-2.5 text-xs text-[#AD647D] flex items-center justify-between shadow-2xs animate-fadeIn w-full max-w-full">
          <div className="max-w-7xl mx-auto flex items-center justify-between w-full gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#C9A46A] animate-pulse shrink-0" />
              <span className="text-[11px] sm:text-xs leading-relaxed truncate sm:whitespace-normal">
                {language === 'en' ? (
                  <>
                    Welcome to Flora Faten! Shopping via partner referral (<strong className="font-mono text-[#2D141E]">{activeReferralCode}</strong>) — discount applied automatically 🌸
                  </>
                ) : (
                  <>
                    أهلاً بك في Flora Faten! أنت تتسوق عبر ترشيح شريكنا (<strong className="font-mono text-[#2D141E]">{activeReferralCode}</strong>) — يتم احتساب الخصم والعمولة تلقائياً 🌸
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowReferralBanner(false)}
              className="text-gray-400 hover:text-gray-600 p-1 shrink-0"
              aria-label={language === 'en' ? 'Close' : 'إغلاق'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Branded Full-Screen Loading Overlay (Initial Load, Reload, Cloud DB Connect & Recovery) */}
      <FloraLoadingScreen
        variant="fullscreen"
        isLoading={loadingData || Boolean(connectionError)}
        phase={loadingPhase}
        message={
          language === 'en'
            ? 'Moments away from opening the doors of elegance'
            : 'لحظات ونفتح لك أبواب الأناقة'
        }
        language={language}
        errorMessage={connectionError}
        onRetry={retryStoreConnection}
        testId="flora-main-loading-screen"
      />

      {/* Main Content Area */}
      <main className="flex-1 pb-12 w-full max-w-full overflow-x-hidden">
        {!loadingData && !connectionError && renderCurrentView()}
      </main>

      {/* Bottom Navigation Links Section (Directly before Footer) */}
      {!loadingData && currentTab !== 'admin' && currentTab !== 'home' && currentTab !== 'packages' && (
        <BottomNavSection
          onNavigate={handleNavigate}
          onSelectProduct={handleSelectProduct}
          onSelectPackage={handleSelectPackage}
        />
      )}

      {/* Footer */}
      <Footer onNavigate={handleNavigate} />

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
          handleNavigate('home');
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

      {/* Fixed Bottom Navigation Bar (Home, Categories, Packages, Wishlist, Account) */}
      <FixedBottomNav
        currentTab={currentTab}
        onNavigate={handleNavigate}
        hidden={isCartOpen || isCheckoutOpen}
      />

      {/* Floating Compare Button positioned cleanly above Fixed Bottom Nav on mobile/tablet */}
      {compareList.length > 0 && (selectedProduct || (currentTab !== 'home' && currentTab !== 'packages')) && (
        <button
          type="button"
          onClick={() => setIsCompareOpen(true)}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 lg:bottom-6 lg:left-6 z-40 bg-gradient-to-r from-[#2D141E] via-[#4A2030] to-[#2D141E] text-white px-4 py-3 rounded-full shadow-2xl border border-[#C9A46A]/50 hover:border-[#C9A46A] flex items-center gap-2.5 transition transform hover:scale-105 active:scale-95 animate-fadeIn cursor-pointer"
          title={language === 'en' ? 'View package comparison table' : 'عرض جدول مقارنة الباقات'}
        >
          <Scale className="w-4 h-4 text-[#C9A46A]" />
          <span className="text-xs font-bold">
            {language === 'en' ? 'Compare' : 'مقارنة الباقات'}
          </span>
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
