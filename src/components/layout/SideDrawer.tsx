import React, { useEffect, useState } from 'react';
import {
  X,
  Home,
  ShoppingBag,
  Gift,
  LayoutGrid,
  Sparkles,
  Heart,
  User as UserIcon,
  Compass,
  Phone,
  Info,
  Share2,
  ShieldCheck,
  Globe,
  LogIn,
  LogOut,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Scale
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BrandLogo } from '../common/BrandLogo';

interface SideDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: string;
  onNavigate: (tab: string) => void;
  onOpenCompare?: () => void;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  isOpen,
  onClose,
  currentTab,
  onNavigate,
  onOpenCompare
}) => {
  const {
    currentUser,
    userProfile,
    isStaff,
    isOwner,
    isAdmin,
    authLoading,
    visibleCategories,
    activeOccasions,
    wishlist,
    compareList,
    language,
    toggleLanguage,
    logout
  } = useStore();

  const isEn = language === 'en';
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [occasionsExpanded, setOccasionsExpanded] = useState(false);

  // Close on Escape and lock body scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleNav = (tab: string) => {
    onNavigate(tab);
    onClose();
  };

  const handleAuthAction = async () => {
    if (currentUser) {
      await logout();
      onClose();
      onNavigate('home');
    } else {
      handleNav('account');
    }
  };

  const ChevronForward = isEn ? ChevronRight : ChevronLeft;

  const roleBadgeText = isOwner
    ? isEn
      ? 'Owner'
      : 'المالك'
    : isAdmin
      ? isEn
        ? 'Admin'
        : 'مدير'
      : isStaff
        ? isEn
          ? 'Staff'
          : 'موظف'
        : isEn
          ? 'Member'
          : 'عضو';

  const navButtonClass = (active: boolean) =>
    `w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${
      active
        ? 'bg-gradient-to-r from-[#AD647D] to-[#984F68] text-white shadow-xs'
        : 'text-[#2D141E] hover:bg-[#FFF0F4] hover:text-[#AD647D]'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      dir={isEn ? 'ltr' : 'rtl'}
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Store Navigation Menu' : 'القائمة الجانبية للمتجر'}
      data-testid="side-drawer-overlay"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#2D141E]/45 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sliding Panel (Right side in RTL, Left side in LTR) */}
      <aside
        data-testid="side-drawer-panel"
        className={`relative z-10 w-[86vw] max-w-[340px] h-full bg-[#FFFDFD] shadow-2xl flex flex-col animate-fadeIn ${
          isEn
            ? 'mr-auto border-r border-[#F8DDE6] rounded-r-3xl'
            : 'ml-auto border-l border-[#F8DDE6] rounded-l-3xl'
        }`}
      >
        {/* Top Drawer Brand + Close */}
        <div className="px-4 py-3.5 bg-gradient-to-b from-[#FFF9FA] to-white border-b border-[#F8DDE6] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="text-start cursor-pointer min-w-0"
          >
            <BrandLogo textSize="base" imageClassName="w-9 h-9" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close menu' : 'إغلاق القائمة'}
            className="w-11 h-11 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Profile Strip */}
        <div className="px-4 py-3 border-b border-[#F8DDE6]/70 bg-[#FFF9FA]/60 shrink-0">
          {currentUser ? (
            <button
              type="button"
              onClick={() => handleNav('account')}
              className="w-full flex items-center gap-3 text-start group cursor-pointer"
            >
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#AD647D] to-[#E7A0B4] text-white font-black text-sm flex items-center justify-center border-2 border-[#C9A46A]/60 shrink-0">
                {(userProfile?.displayName || currentUser.displayName || currentUser.email || 'F')
                  .charAt(0)
                  .toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-[#2D141E] truncate group-hover:text-[#AD647D] transition">
                    {userProfile?.displayName || currentUser.displayName || (isEn ? 'Customer' : 'عميل فلورا فاتن')}
                  </span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] shrink-0">
                    {roleBadgeText}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 truncate font-mono" dir="ltr">
                  {currentUser.email}
                </p>
              </div>
              <ChevronForward className="w-4 h-4 text-[#AD647D]/70 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('account')}
              className="w-full flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-white border border-[#F8DDE6] hover:border-[#AD647D] transition cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#FFF0F4] text-[#AD647D] flex items-center justify-center shrink-0">
                  <UserIcon className="w-4 h-4" />
                </div>
                <div className="text-start min-w-0">
                  <div className="text-xs font-bold text-[#2D141E] truncate">
                    {isEn ? 'Welcome to Flora Faten' : 'أهلاً بك في فلورا فاتن'}
                  </div>
                  <div className="text-[11px] text-[#AD647D] truncate">
                    {isEn ? 'Sign in to view your orders' : 'سجّل دخولك لمتابعة طلباتك'}
                  </div>
                </div>
              </div>
              <LogIn className="w-4 h-4 text-[#C9A46A] shrink-0" />
            </button>
          )}
        </div>

        {/* Main Scrollable Links */}
        <nav
          className="flex-1 overflow-y-auto px-3.5 py-3 space-y-1"
          aria-label={isEn ? 'Primary Navigation' : 'روابط المتجر'}
        >
          {/* 1. Home */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className={navButtonClass(currentTab === 'home')}
          >
            <span className="flex items-center gap-2.5">
              <Home className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Home' : 'الرئيسية'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 2. All Products */}
          <button
            type="button"
            onClick={() => handleNav('products')}
            className={navButtonClass(currentTab === 'products')}
          >
            <span className="flex items-center gap-2.5">
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'All Products' : 'جميع المنتجات'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 3. All Packages */}
          <button
            type="button"
            onClick={() => handleNav('packages')}
            className={navButtonClass(currentTab === 'packages')}
          >
            <span className="flex items-center gap-2.5">
              <Gift className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'All Packages' : 'جميع البكجات'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 4. Browse Categories (Expandable Accordion) */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setCategoriesExpanded((prev) => !prev)}
              aria-expanded={categoriesExpanded}
              className={navButtonClass(currentTab.startsWith('cat_'))}
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4 shrink-0" />
                <span>{isEn ? 'Browse Categories' : 'تصفح الأقسام'}</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${categoriesExpanded ? 'rotate-180' : ''}`}
              />
            </button>
            {categoriesExpanded && (
              <div className="mt-1 space-y-1 bg-[#FFF9FA] border border-[#F8DDE6]/80 rounded-xl p-2">
                {visibleCategories.length > 0 ? (
                  visibleCategories.map((cat) => (
                    <button
                      key={cat.id || cat.slug}
                      type="button"
                      onClick={() => handleNav(`cat_${cat.slug}`)}
                      className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-between transition cursor-pointer ${
                        currentTab === `cat_${cat.slug}`
                          ? 'bg-[#E7A0B4]/25 text-[#AD647D] font-bold'
                          : 'text-[#4A2030] hover:bg-white'
                      }`}
                    >
                      <span className="truncate">{isEn && cat.nameEn ? cat.nameEn : cat.name}</span>
                      <ChevronForward className="w-3 h-3 opacity-50 shrink-0" />
                    </button>
                  ))
                ) : (
                  <button
                    type="button"
                    onClick={() => handleNav('products')}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-semibold text-[#AD647D] text-start hover:bg-white cursor-pointer"
                  >
                    {isEn ? 'View All Products' : 'عرض كافة المنتجات'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 5. Occasions (Expandable Accordion) */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setOccasionsExpanded((prev) => !prev)}
              aria-expanded={occasionsExpanded}
              className={navButtonClass(currentTab === 'occasions' || currentTab.startsWith('occ_'))}
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{isEn ? 'Occasions' : 'المناسبات'}</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${occasionsExpanded ? 'rotate-180' : ''}`}
              />
            </button>
            {occasionsExpanded && (
              <div className="mt-1 space-y-1 bg-[#FFF9FA] border border-[#F8DDE6]/80 rounded-xl p-2">
                <button
                  type="button"
                  onClick={() => handleNav('occasions')}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-bold text-[#AD647D] hover:bg-white flex items-center justify-between cursor-pointer"
                >
                  <span>{isEn ? 'All Occasions' : 'كافة المناسبات'}</span>
                  <ChevronForward className="w-3 h-3 opacity-60" />
                </button>
                {activeOccasions.map((occ) => (
                  <button
                    key={occ.id}
                    type="button"
                    onClick={() => handleNav(`occ_${occ.id}`)}
                    className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-between transition cursor-pointer ${
                      currentTab === `occ_${occ.id}`
                        ? 'bg-[#E7A0B4]/25 text-[#AD647D] font-bold'
                        : 'text-[#4A2030] hover:bg-white'
                    }`}
                  >
                    <span className="truncate">{isEn && occ.nameEn ? occ.nameEn : occ.name}</span>
                    <ChevronForward className="w-3 h-3 opacity-50 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="my-2 border-t border-[#F8DDE6]/70" />

          {/* 6. Wishlist */}
          <button
            type="button"
            onClick={() => handleNav('wishlist')}
            className={navButtonClass(currentTab === 'wishlist')}
          >
            <span className="flex items-center gap-2.5">
              <Heart className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Wishlist' : 'المفضلة'}</span>
            </span>
            <span className="flex items-center gap-1.5">
              {wishlist.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-[#C9A46A] text-white tabular-nums">
                  {wishlist.length}
                </span>
              )}
              <ChevronForward className="w-3.5 h-3.5 opacity-60" />
            </span>
          </button>

          {/* 7. My Account */}
          <button
            type="button"
            onClick={() => handleNav('account')}
            className={navButtonClass(currentTab === 'account')}
          >
            <span className="flex items-center gap-2.5">
              <UserIcon className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'My Account' : 'حسابي'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 8. Track Order */}
          <button
            type="button"
            onClick={() => handleNav('tracking')}
            className={navButtonClass(currentTab === 'tracking')}
          >
            <span className="flex items-center gap-2.5">
              <Compass className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Track Order' : 'تتبع الطلب'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 9. Contact Us */}
          <button
            type="button"
            onClick={() => handleNav('contact')}
            className={navButtonClass(currentTab === 'contact')}
          >
            <span className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Contact Us' : 'اتصل بنا'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 10. About Us */}
          <button
            type="button"
            onClick={() => handleNav('about')}
            className={navButtonClass(currentTab === 'about')}
          >
            <span className="flex items-center gap-2.5">
              <Info className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'About Us' : 'من نحن'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* 11. Affiliate Marketing */}
          <button
            type="button"
            onClick={() => handleNav('affiliate')}
            className={navButtonClass(currentTab === 'affiliate')}
          >
            <span className="flex items-center gap-2.5">
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{isEn ? 'Affiliate Program' : 'التسويق بالعمولة'}</span>
            </span>
            <ChevronForward className="w-3.5 h-3.5 opacity-60" />
          </button>

          {/* Optional Compare shortcut when active */}
          {compareList.length > 0 && onOpenCompare && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCompare();
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/40 hover:bg-[#FFF0D0] transition cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Scale className="w-4 h-4 text-[#C9A46A]" />
                <span>{isEn ? 'Compare Items' : 'مقارنة الباقات'}</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-[#C9A46A] text-white tabular-nums">
                {compareList.length}
              </span>
            </button>
          )}

          {/* 12. Admin Dashboard (Strictly verified/resolved staff role only) */}
          {!authLoading && isStaff && (
            <div className="pt-2">
              <button
                type="button"
                data-testid="drawer-admin-button"
                onClick={() => handleNav('admin')}
                className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-between border transition cursor-pointer ${
                  currentTab === 'admin'
                    ? 'bg-[#C9A46A] text-white border-[#C9A46A] shadow-xs'
                    : 'bg-gradient-to-r from-[#FFF8E7] to-[#FFFDF8] text-[#9A7432] border-[#C9A46A] hover:bg-[#C9A46A] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{isEn ? 'Admin Dashboard' : 'لوحة الإدارة'}</span>
                </span>
                <ChevronForward className="w-3.5 h-3.5 opacity-80" />
              </button>
            </div>
          )}
        </nav>

        {/* Footer Controls: Language Switch & Auth Action */}
        <div className="p-3.5 border-t border-[#F8DDE6] bg-[#FFF9FA] grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            data-testid="drawer-language-button"
            onClick={toggleLanguage}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#F8DDE6] hover:border-[#AD647D] text-[#AD647D] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[#C9A46A] shrink-0" />
            <span>{isEn ? 'العربية' : 'English'}</span>
          </button>

          <button
            type="button"
            data-testid="drawer-auth-button"
            onClick={handleAuthAction}
            className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              currentUser
                ? 'bg-white border border-rose-200 text-rose-700 hover:bg-rose-50'
                : 'bg-[#AD647D] text-white hover:bg-[#8C465F]'
            }`}
          >
            {currentUser ? (
              <>
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{isEn ? 'Sign Out' : 'تسجيل الخروج'}</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 shrink-0" />
                <span>{isEn ? 'Sign In' : 'تسجيل الدخول'}</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </div>
  );
};
