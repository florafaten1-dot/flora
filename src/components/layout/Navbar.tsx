import React, { useState } from 'react';
import { 
  ShoppingBag, 
  Heart, 
  Search, 
  Menu, 
  X, 
  User as UserIcon, 
  ShieldCheck, 
  Phone, 
  Compass, 
  Share2,
  Globe,
  Scale,
  Gift
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BrandLogo } from '../common/BrandLogo';
import { AnnouncementBar } from './AnnouncementBar';

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenCart: () => void;
  onOpenCompare?: () => void;
  onSelectProduct: (productId: string) => void;
  onSelectPackage?: (packageId: string) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  onOpenCart,
  onOpenCompare,
  onSelectProduct,
  onSelectPackage,
  searchQuery,
  setSearchQuery
}) => {
  const { 
    cartTotalCount, 
    wishlist, 
    compareList,
    isStaff, 
    authLoading,
    isAffiliate,
    visibleProducts,
    visiblePackages,
    language,
    toggleLanguage
  } = useStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);

  // Filter active products and active packages for live search preview
  const trimmedSearch = searchQuery.trim().toLowerCase();
  const searchProductResults = trimmedSearch
    ? visibleProducts.filter(p => 
        p.name.toLowerCase().includes(trimmedSearch) ||
        (p.nameEn && p.nameEn.toLowerCase().includes(trimmedSearch)) ||
        p.description.toLowerCase().includes(trimmedSearch) ||
        (p.categoryName && p.categoryName.toLowerCase().includes(trimmedSearch))
      ).slice(0, 4)
    : [];

  const searchPackageResults = trimmedSearch
    ? visiblePackages.filter(pkg =>
        pkg.name.toLowerCase().includes(trimmedSearch) ||
        (pkg.nameEn && pkg.nameEn.toLowerCase().includes(trimmedSearch)) ||
        (pkg.description && pkg.description.toLowerCase().includes(trimmedSearch))
      ).slice(0, 3)
    : [];

  const totalSearchCount = searchProductResults.length + searchPackageResults.length;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#F8DDE6] shadow-xs w-full max-w-full overflow-x-clip">
      {/* Top Promotional Announcement Bar */}
      <AnnouncementBar 
        onNavigate={setCurrentTab}
        onSelectProduct={onSelectProduct}
      />

      {/* Main Bar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 w-full">
        <div className="flex items-center justify-between h-16 sm:h-20 gap-2 sm:gap-4 w-full min-w-0">
          
          {/* Mobile menu trigger */}
          <button 
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-xl text-[#AD647D] hover:bg-[#F8DDE6]/40 transition shrink-0 cursor-pointer"
            aria-label="القائمة الرئيسية"
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>

          {/* Logo & Brand Identity */}
          <div 
            onClick={() => { setCurrentTab('home'); }} 
            className="cursor-pointer group select-none min-w-0 shrink flex items-center"
          >
            <BrandLogo textSize="lg" imageClassName="w-8 h-8 sm:w-10 sm:h-10" />
          </div>

          {/* Desktop Search Bar */}
          <div className="hidden lg:flex flex-1 max-w-md mx-6 relative">
            <div className="relative w-full">
              <input
                type="text"
                placeholder="ابحث عن باقة ورد، بوكس، بالون، شوكولاتة..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-full py-2.5 pr-11 pl-4 text-sm text-[#4A2030] placeholder-[#AD647D]/50 focus:outline-hidden focus:border-[#E7A0B4] focus:ring-2 focus:ring-[#E7A0B4]/20 transition"
              />
              <Search className="w-4 h-4 text-[#AD647D] absolute right-4 top-3.5" />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="absolute left-3 top-3 text-xs text-[#AD647D] hover:text-red-500"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Live Search Popup */}
            {trimmedSearch.length > 0 && (
              <div className="absolute top-12 right-0 left-0 bg-white border border-[#F8DDE6] rounded-2xl shadow-xl overflow-hidden z-50 animate-fadeIn">
                <div className="p-2 border-b border-[#F8DDE6] bg-[#FFF9FA] text-xs font-medium text-[#AD647D] flex justify-between">
                  <span>نتائج البحث ({totalSearchCount})</span>
                  <button 
                    onClick={() => {
                      setCurrentTab('products');
                      setShowSearchModal(false);
                    }}
                    className="text-[#C9A46A] hover:underline"
                  >
                    عرض الكل في المتجر
                  </button>
                </div>
                {totalSearchCount > 0 ? (
                  <div className="divide-y divide-pink-50 max-h-80 overflow-y-auto">
                    {searchPackageResults.map((pkg) => (
                      <div
                        key={`pkg-${pkg.id}`}
                        onClick={() => {
                          if (onSelectPackage) {
                            onSelectPackage(pkg.id);
                          } else {
                            setCurrentTab('products');
                          }
                          setSearchQuery('');
                        }}
                        className="flex items-center gap-3 p-3 hover:bg-[#FFF4F7] cursor-pointer transition bg-[#FFFDFB]"
                      >
                        {pkg.image ? (
                          <img 
                            src={pkg.image} 
                            alt={pkg.name} 
                            className="w-12 h-12 rounded-xl object-cover border border-[#C9A46A]/40"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center">
                            <Gift className="w-5 h-5 text-[#AD647D]" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/40">
                              باقة
                            </span>
                            <h4 className="text-xs font-semibold text-[#2D141E] truncate">{pkg.name}</h4>
                          </div>
                          <span className="text-[11px] text-[#AD647D]">{pkg.items.length} منتجات منسقة</span>
                        </div>
                        <div className="text-left font-bold text-xs text-[#AD647D] shrink-0">
                          {pkg.price} ر.س
                        </div>
                      </div>
                    ))}
                    {searchProductResults.map((prod) => (
                      <div
                        key={prod.id}
                        onClick={() => {
                          onSelectProduct(prod.id);
                          setSearchQuery('');
                        }}
                        className="flex items-center gap-3 p-3 hover:bg-[#FFF4F7] cursor-pointer transition"
                      >
                        <img 
                          src={prod.image} 
                          alt={prod.name} 
                          className="w-12 h-12 rounded-xl object-cover border border-[#F8DDE6]"
                        />
                        <div className="flex-1 min-w-0">
                          <h4 className="text-xs font-semibold text-[#2D141E] truncate">{prod.name}</h4>
                          <span className="text-[11px] text-[#AD647D]">{prod.categoryName}</span>
                        </div>
                        <div className="text-left font-bold text-xs text-[#AD647D] shrink-0">
                          {prod.salePrice ? prod.salePrice : prod.price} ر.س
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-gray-500">
                    لا توجد منتجات أو باقات مطابقة للبحث "{searchQuery}"
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Icons - Single Row on Mobile & Desktop */}
          <div className="flex items-center gap-1 sm:gap-2 lg:gap-2.5 shrink-0">
            {/* Language Switcher */}
            <button
              onClick={toggleLanguage}
              className="px-1.5 py-1 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-bold border border-[#F8DDE6] text-[#AD647D] hover:bg-[#FFF0F4] transition flex items-center gap-1 shrink-0 cursor-pointer"
              title={language === 'ar' ? 'Switch to English' : 'التحويل للغة العربية'}
              aria-label="تبديل اللغة"
            >
              <Globe className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span className="font-extrabold uppercase">{language === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            {/* Search Trigger for Mobile & Tablet */}
            <button
              onClick={() => setShowSearchModal(true)}
              className="lg:hidden p-1.5 sm:p-2 rounded-full text-[#AD647D] hover:bg-[#F8DDE6]/40 transition shrink-0 cursor-pointer"
              aria-label="بحث في المنتجات"
            >
              <Search className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Direct WhatsApp Customer Service Button */}
            <a
              href="https://wa.me/966545672435?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B%20%D9%81%D9%84%D9%88%D8%B1%D8%A7%20%D9%81%D8%A7%D8%AA%D9%86%D8%8C%20%D8%A3%D9%88%D8%AF%20%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D9%81%D8%B3%D8%A7%D8%B1%20%D8%B9%D9%86%20%D8%A8%D8%A7%D9%82%D8%A7%D8%AA%20%D8%A7%D9%84%D9%88%D8%B1%D8%AF%20%D9%88%D8%A7%D9%84%D9%87%D8%AF%D8%A7%D9%8A%D8%A7"
              target="_blank"
              rel="noopener noreferrer"
              title="تواصل مباشر عبر الواتساب: 0545672435"
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer"
              aria-label="محادثة واتساب مباشرة"
            >
              <Phone className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
              <span className="hidden sm:inline font-mono text-[11px]" dir="ltr">0545672435</span>
            </a>

            {/* Tracking shortcut - Desktop only */}
            <button
              onClick={() => setCurrentTab('tracking')}
              title="تتبع طلبك"
              className={`hidden md:flex p-2 rounded-full transition items-center gap-1.5 text-xs font-medium cursor-pointer ${
                currentTab === 'tracking'
                  ? 'bg-[#AD647D] text-white shadow-xs'
                  : 'text-[#AD647D] hover:bg-[#F8DDE6]/40'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>تتبع الطلب</span>
            </button>

            {/* Wishlist - Now available on Mobile & Desktop */}
            <button
              onClick={() => setCurrentTab('wishlist')}
              title="قائمة الرغبات والمفضلة"
              className={`relative p-1.5 sm:p-2 rounded-full transition shrink-0 cursor-pointer ${
                currentTab === 'wishlist'
                  ? 'bg-[#AD647D] text-white'
                  : 'text-[#AD647D] hover:bg-[#F8DDE6]/40'
              }`}
              aria-label="المفضلة"
            >
              <Heart className="w-4 h-4 sm:w-5 sm:h-5" />
              {wishlist.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-[#C9A46A] text-white rounded-full text-[8px] sm:text-[9px] font-bold flex items-center justify-center border border-white">
                  {wishlist.length}
                </span>
              )}
            </button>

            {/* Compare Button (When items added to comparison) */}
            {compareList.length > 0 && (
              <button
                onClick={onOpenCompare}
                title="مقارنة الباقات المختارة"
                className="relative p-1.5 sm:p-2 rounded-full transition shrink-0 cursor-pointer text-[#AD647D] hover:bg-[#F8DDE6]/40"
                aria-label="مقارنة الباقات"
              >
                <Scale className="w-4 h-4 sm:w-5 sm:h-5 text-[#C9A46A]" />
                <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-[#C9A46A] text-white rounded-full text-[8px] sm:text-[9px] font-bold flex items-center justify-center border border-white">
                  {compareList.length}
                </span>
              </button>
            )}

            {/* User Account Button - Now available on Mobile & Desktop */}
            <button
              onClick={() => setCurrentTab('account')}
              title="حسابي وطلباتي"
              className={`p-1.5 sm:p-2 rounded-full transition shrink-0 cursor-pointer ${
                currentTab === 'account'
                  ? 'bg-[#AD647D] text-white'
                  : 'text-[#AD647D] hover:bg-[#F8DDE6]/40'
              }`}
              aria-label="حساب العميل"
            >
              <UserIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Cart Button - Always visible & prominent */}
            <button
              onClick={onOpenCart}
              className="relative bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] text-white p-1.5 sm:px-3 sm:py-1.5 rounded-full flex items-center gap-1 sm:gap-2 shadow-xs hover:shadow-md transition active:scale-95 shrink-0 cursor-pointer"
              aria-label="سلة المشتريات"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="text-xs font-bold hidden md:inline">السلة</span>
              {cartTotalCount > 0 && (
                <span className="bg-white text-[#AD647D] text-[9px] sm:text-[11px] font-black rounded-full px-1.5 py-0.2 min-w-3.5 text-center">
                  {cartTotalCount}
                </span>
              )}
            </button>

            {/* Affiliate Portal Button - Desktop only */}
            {isAffiliate && (
              <button
                onClick={() => setCurrentTab('affiliate')}
                className={`hidden md:flex px-3 py-1.5 rounded-full text-xs font-bold items-center gap-1.5 border transition cursor-pointer ${
                  currentTab === 'affiliate'
                    ? 'bg-[#AD647D] text-white border-[#AD647D] shadow-xs'
                    : 'bg-[#FFF0F4] text-[#AD647D] border-[#F8DDE6] hover:bg-[#AD647D] hover:text-white'
                }`}
                title="بوابة المسوق وصانع المحتوى"
              >
                <Share2 className="w-3.5 h-3.5 text-[#C9A46A]" />
                <span>بوابة المسوق</span>
              </button>
            )}

            {/* Admin Dashboard Badge / Button - Strictly Verified Staff Only */}
            {!authLoading && isStaff ? (
              <button
                onClick={() => setCurrentTab('admin')}
                className={`hidden md:flex px-3 py-1.5 rounded-full text-xs font-bold items-center gap-1.5 border transition cursor-pointer ${
                  currentTab === 'admin'
                    ? 'bg-[#C9A46A] text-white border-[#C9A46A] shadow-xs'
                    : 'bg-[#FFF8E7] text-[#9A7432] border-[#C9A46A] hover:bg-[#C9A46A] hover:text-white'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>لوحة الإدارة</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Mobile Drawer Menu (Essential utility navigation only — category & boutique links live cleanly in BottomNavSection) */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-t border-[#F8DDE6] px-4 py-4 space-y-2.5 animate-fadeIn shadow-lg">
          <div className="relative pb-3 border-b border-pink-100">
            <input
              type="text"
              placeholder="ابحث عن المنتجات..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 pr-9 pl-3 text-sm focus:outline-hidden"
            />
            <Search className="w-4 h-4 text-[#AD647D] absolute right-3 top-2.5 pointer-events-none" />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={() => { setCurrentTab('home'); setMobileMenuOpen(false); }}
              className={`p-2.5 text-right rounded-xl text-xs font-semibold cursor-pointer ${
                currentTab === 'home' ? 'bg-[#E7A0B4] text-white' : 'bg-[#FFF9FA] text-[#4A2030]'
              }`}
            >
              الرئيسية
            </button>
            <button
              onClick={() => { setCurrentTab('products'); setMobileMenuOpen(false); }}
              className={`p-2.5 text-right rounded-xl text-xs font-semibold cursor-pointer ${
                currentTab === 'products' ? 'bg-[#E7A0B4] text-white' : 'bg-[#FFF9FA] text-[#4A2030]'
              }`}
            >
              تصفح المتجر والفلترة
            </button>
          </div>

          <div className="pt-2 border-t border-pink-100 flex flex-col gap-2">
            <button
              onClick={() => { setCurrentTab('tracking'); setMobileMenuOpen(false); }}
              className="w-full py-2.5 px-3 bg-[#FFF4F7] text-[#AD647D] rounded-xl text-xs font-semibold text-right flex items-center justify-between cursor-pointer"
            >
              <span>تتبع شحنتك وطلبك</span>
              <Compass className="w-4 h-4" />
            </button>

            <button
              onClick={() => { setCurrentTab('account'); setMobileMenuOpen(false); }}
              className="w-full py-2.5 px-3 bg-[#FFF4F7] text-[#AD647D] rounded-xl text-xs font-semibold text-right flex items-center justify-between cursor-pointer"
            >
              <span>حسابي وطلباتي</span>
              <UserIcon className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                setMobileMenuOpen(false);
                const el = document.getElementById('bottom-navigation-section');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
              className="w-full py-2.5 px-3 bg-[#FFF9FA] border border-[#F8DDE6] text-[#4A2030] rounded-xl text-xs font-semibold text-right flex items-center justify-between cursor-pointer"
            >
              <span>دليل أقسام البوتيك والروابط</span>
              <Gift className="w-4 h-4 text-[#C9A46A]" />
            </button>

            {!authLoading && isStaff && (
              <button
                onClick={() => { setCurrentTab('admin'); setMobileMenuOpen(false); }}
                className="w-full py-2.5 px-3 bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A] rounded-xl text-xs font-bold text-right flex items-center justify-between cursor-pointer"
              >
                <span>لوحة التحكم الإدارية</span>
                <ShieldCheck className="w-4 h-4 text-[#C9A46A]" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Search Modal */}
      {showSearchModal && (
        <div className="fixed inset-0 z-50 bg-black/50 p-4 flex flex-col justify-start pt-16">
          <div className="bg-white rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-pink-100">
              <span className="font-bold text-sm text-[#AD647D]">بحث في متجر فلورا فاتن</span>
              <button onClick={() => setShowSearchModal(false)} className="text-gray-400">✕</button>
            </div>
            <div className="mt-3 relative">
              <input
                type="text"
                autoFocus
                placeholder="اكتب اسم الباقة أو الهدية..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#FFF9FA] border border-[#E7A0B4] rounded-xl py-2.5 pr-9 pl-3 text-sm focus:outline-hidden"
              />
              <Search className="w-4 h-4 text-[#AD647D] absolute right-3 top-3.5" />
            </div>

            {trimmedSearch && (
              <div className="mt-3 max-h-60 overflow-y-auto divide-y divide-pink-50">
                {searchPackageResults.map(pkg => (
                  <div
                    key={`m-pkg-${pkg.id}`}
                    onClick={() => {
                      if (onSelectPackage) {
                        onSelectPackage(pkg.id);
                      } else {
                        setCurrentTab('products');
                      }
                      setShowSearchModal(false);
                      setSearchQuery('');
                    }}
                    className="py-2 flex items-center gap-3 cursor-pointer"
                  >
                    <img src={pkg.image} className="w-10 h-10 rounded-lg object-cover border border-[#C9A46A]/40" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold truncate">🎁 {pkg.name}</div>
                      <div className="text-[11px] text-[#AD647D]">{pkg.price} ر.س</div>
                    </div>
                  </div>
                ))}
                {searchProductResults.map(prod => (
                  <div
                    key={prod.id}
                    onClick={() => {
                      onSelectProduct(prod.id);
                      setShowSearchModal(false);
                      setSearchQuery('');
                    }}
                    className="py-2 flex items-center gap-3 cursor-pointer"
                  >
                    <img src={prod.image} className="w-10 h-10 rounded-lg object-cover" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold truncate">{prod.name}</div>
                      <div className="text-[11px] text-[#AD647D]">{prod.salePrice || prod.price} ر.س</div>
                    </div>
                  </div>
                ))}
                {totalSearchCount === 0 && (
                  <div className="py-4 text-center text-xs text-gray-500">
                    لا توجد نتائج مطابقة للبحث
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
