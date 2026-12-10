import React, { useState } from 'react';
import { ShoppingBag, Menu } from 'lucide-react';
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
  const { cartTotalCount, language } = useStore();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isEn = language === 'en';

  return (
    <>
      <header
        data-testid="top-header"
        dir={isEn ? 'ltr' : 'rtl'}
        className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#F8DDE6] shadow-xs w-full max-w-full overflow-x-clip"
      >
        {/* Top Promotional Announcement Bar */}
        <AnnouncementBar onNavigate={setCurrentTab} onSelectProduct={onSelectProduct} />

        {/* Main Header Row — Strictly 3 Items on Mobile & Desktop: Menu, Brand Logo, Cart */}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 w-full">
          <div
            data-testid="top-header-main-row"
            className="grid grid-cols-[auto_1fr_auto] items-center h-14 sm:h-16 gap-2 sm:gap-4 w-full min-w-0"
          >
            {/* 1. Side Drawer Toggle Button (3-Line Menu — Mobile & Desktop) */}
            <button
              type="button"
              data-testid="header-menu-button"
              onClick={() => setDrawerOpen(true)}
              aria-label={isEn ? 'Open navigation menu' : 'فتح القائمة الجانبية'}
              aria-expanded={drawerOpen}
              className="w-11 h-11 rounded-xl text-[#AD647D] hover:bg-[#FFF0F4] active:scale-95 border border-transparent hover:border-[#F8DDE6] flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <Menu className="w-6 h-6" />
            </button>

            {/* 2. Centered Store Logo & Identity */}
            <button
              type="button"
              data-testid="header-logo-button"
              onClick={() => setCurrentTab('home')}
              aria-label={isEn ? 'Flora Faten Home' : 'الرئيسية — فلورا فاتن'}
              className="justify-self-center cursor-pointer group select-none min-w-0 flex items-center justify-center px-1"
            >
              <BrandLogo textSize="lg" imageClassName="w-8 h-8 sm:w-10 sm:h-10" />
            </button>

            {/* 3. Shopping Cart Button */}
            <button
              type="button"
              data-testid="header-cart-button"
              onClick={onOpenCart}
              aria-label={isEn ? 'Shopping cart' : 'سلة المشتريات'}
              className="relative min-w-[44px] min-h-[44px] bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] text-white px-2.5 sm:px-3.5 py-2 rounded-full flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition active:scale-95 shrink-0 cursor-pointer"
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
      </header>

      {/* Responsive Side Drawer (Works on both Mobile & Desktop) */}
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
