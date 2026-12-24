import React, { useState, useRef, useEffect } from 'react';
import {
  ShoppingBag,
  Menu,
  Globe,
  ChevronDown,
  User as UserIcon,
  Check
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BrandLogo } from '../common/BrandLogo';
import { AnnouncementBar } from './AnnouncementBar';
import { SideDrawer } from './SideDrawer';

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenCart: () => void;
  onOpenCompare?: () => void;
  onSelectProduct: (productId: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  onOpenCart,
  onOpenCompare,
  onSelectProduct
}) => {
  const { cartTotalCount, language, setLanguage, currentUser } = useStore();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  const isEn = language === 'en';
  const simpleStorefront = currentTab === 'home' || currentTab === 'packages';

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen]);

  const handleSelectLanguage = (lang: 'ar' | 'en') => {
    setLanguage(lang);
    setLangMenuOpen(false);
  };

  return (
    <>
      <header
        data-testid="top-header"
        dir={isEn ? 'ltr' : 'rtl'}
        className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#F8DDE6] shadow-xs w-full max-w-full"
      >
        {/* Top Promotional Announcement Bar */}
        {!simpleStorefront && <AnnouncementBar onNavigate={setCurrentTab} onSelectProduct={onSelectProduct} />}

        {/* Main Header Row: Menu | Brand Logo | Language Dropdown + Account + Cart */}
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 w-full">
          <div
            data-testid="top-header-main-row"
            className="grid grid-cols-[auto_1fr_auto] items-center h-14 sm:h-16 gap-1.5 sm:gap-4 w-full min-w-0"
          >
            {/* 1. Side Drawer Toggle */}
            <button
              type="button"
              data-testid="header-menu-button"
              onClick={() => setDrawerOpen(true)}
              aria-label={isEn ? 'Open navigation menu' : 'فتح القائمة الجانبية'}
              aria-expanded={drawerOpen}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl text-[#AD647D] hover:bg-[#FFF0F4] active:scale-95 border border-transparent hover:border-[#F8DDE6] flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>

            {/* 2. Store Logo & Identity */}
            <button
              type="button"
              data-testid="header-logo-button"
              onClick={() => setCurrentTab('home')}
              aria-label={isEn ? 'Flora Faten Home' : 'الرئيسية — فلورا فاتن'}
              className="justify-self-center cursor-pointer group select-none min-w-0 flex items-center justify-center px-1"
            >
              <BrandLogo textSize="base" imageClassName="w-8 h-8 sm:w-10 sm:h-10" />
            </button>

            {/* 3. Language Dropdown + Account Icon + Cart */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0 whitespace-nowrap">
              {/* Storefront secondary controls stay in the drawer and bottom navigation. */}
              {!simpleStorefront && <div ref={langDropdownRef} className="relative">
                <button
                  type="button"
                  data-testid="header-language-button"
                  onClick={() => setLangMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={langMenuOpen}
                  aria-label={isEn ? 'Change language' : 'تغيير اللغة'}
                  className="min-h-[40px] sm:min-h-[42px] px-2 sm:px-2.5 py-1.5 rounded-xl bg-[#FFF9FA] hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[#4A2030] hover:text-[#AD647D] flex items-center gap-1 text-xs font-extrabold transition shrink-0 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-[#C9A46A] shrink-0" />
                  <span data-testid="header-language-code">{isEn ? 'EN' : 'AR'}</span>
                  <ChevronDown
                    className={`w-3 h-3 text-[#AD647D] transition-transform ${
                      langMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {langMenuOpen && (
                  <div
                    role="menu"
                    data-testid="header-language-menu"
                    className={`absolute top-full mt-1.5 w-36 bg-white rounded-2xl border border-[#F8DDE6] shadow-xl py-1.5 z-50 animate-fadeIn ${
                      isEn ? 'right-0' : 'left-0'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="lang-option-ar"
                      onClick={() => handleSelectLanguage('ar')}
                      className={`w-full px-3 py-2 text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                        language === 'ar'
                          ? 'bg-[#FFF0F4] text-[#AD647D]'
                          : 'text-[#2D141E] hover:bg-[#FFF9FA]'
                      }`}
                    >
                      <span>العربية (AR)</span>
                      {language === 'ar' && <Check className="w-3.5 h-3.5 text-[#AD647D]" />}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="lang-option-en"
                      onClick={() => handleSelectLanguage('en')}
                      className={`w-full px-3 py-2 text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                        language === 'en'
                          ? 'bg-[#FFF0F4] text-[#AD647D]'
                          : 'text-[#2D141E] hover:bg-[#FFF9FA]'
                      }`}
                    >
                      <span>English (EN)</span>
                      {language === 'en' && <Check className="w-3.5 h-3.5 text-[#AD647D]" />}
                    </button>
                  </div>
                )}
              </div>}

              {/* Account Icon Button */}
              {!simpleStorefront && <button
                type="button"
                data-testid="header-account-button"
                onClick={() => setCurrentTab('account')}
                aria-label={isEn ? 'My Account' : 'حسابي'}
                title={isEn ? 'My Account' : 'حسابي'}
                className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center transition shrink-0 cursor-pointer active:scale-95 ${
                  currentTab === 'account'
                    ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D]'
                    : 'bg-[#FFF9FA] hover:bg-[#FFF0F4] border-[#F8DDE6] text-[#4A2030] hover:text-[#AD647D]'
                }`}
              >
                <UserIcon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                {currentUser && (
                  <span
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 border border-white"
                    aria-hidden="true"
                  />
                )}
              </button>}

              {/* Shopping Cart Button */}
              <button
                type="button"
                data-testid="header-cart-button"
                onClick={onOpenCart}
                aria-label={isEn ? 'Shopping cart' : 'سلة المشتريات'}
                className="relative min-w-[40px] sm:min-w-[44px] h-10 sm:h-11 bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] text-white px-2.5 sm:px-3.5 rounded-full flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition active:scale-95 shrink-0 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
                {cartTotalCount > 0 && (
                  <span
                    data-testid="header-cart-count"
                    className="bg-white text-[#AD647D] text-[10px] sm:text-xs font-black rounded-full px-1.5 py-0.2 min-w-[18px] text-center tabular-nums"
                  >
                    {cartTotalCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Responsive Side Drawer */}
      <SideDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        currentTab={currentTab}
        onNavigate={setCurrentTab}
        onOpenCompare={onOpenCompare}
      />
    </>
  );
};
