import React from 'react';
import { Home, Search, Heart, User as UserIcon, Phone, Globe } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

interface FixedBottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
  onOpenSearch: () => void;
  isSearchOpen: boolean;
  hidden?: boolean;
}

export const FixedBottomNav: React.FC<FixedBottomNavProps> = ({
  currentTab,
  onNavigate,
  onOpenSearch,
  isSearchOpen,
  hidden = false
}) => {
  const { wishlist, language, toggleLanguage } = useStore();
  const isEn = language === 'en';

  if (hidden) return null;

  const itemClass = (active: boolean) =>
    `relative min-h-[48px] min-w-[44px] py-1.5 px-0.5 sm:px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer select-none ${
      active
        ? 'text-[#AD647D] bg-[#FFF0F4]/90'
        : 'text-[#4A2030]/80 hover:text-[#AD647D] hover:bg-[#FFF9FA]'
    }`;

  return (
    <nav
      aria-label={isEn ? 'Bottom Navigation Bar' : 'شريط التنقل السريع'}
      data-testid="fixed-bottom-nav"
      dir={isEn ? 'ltr' : 'rtl'}
      className="fixed bottom-0 inset-x-0 md:bottom-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-auto md:min-w-[560px] md:max-w-[680px] z-40 bg-white/95 backdrop-blur-md border-t md:border border-[#F8DDE6] md:rounded-2xl shadow-[0_-6px_24px_rgba(45,20,30,0.08)] md:shadow-[0_12px_36px_rgba(173,100,125,0.16)] pb-[env(safe-area-inset-bottom)] md:pb-0"
    >
      <div className="grid grid-cols-6 items-center gap-0.5 px-1.5 py-1 md:px-2 md:py-1.5">
        {/* 1. Home */}
        <button
          type="button"
          data-testid="bottom-nav-home"
          onClick={() => onNavigate('home')}
          className={itemClass(currentTab === 'home' && !isSearchOpen)}
          aria-current={currentTab === 'home' && !isSearchOpen ? 'page' : undefined}
        >
          <Home className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Home' : 'الرئيسية'}
          </span>
          {currentTab === 'home' && !isSearchOpen && (
            <span className="w-4 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />
          )}
        </button>

        {/* 2. Search */}
        <button
          type="button"
          data-testid="bottom-nav-search"
          onClick={onOpenSearch}
          className={itemClass(isSearchOpen)}
        >
          <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Search' : 'البحث'}
          </span>
          {isSearchOpen && <span className="w-4 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>

        {/* 3. Wishlist */}
        <button
          type="button"
          data-testid="bottom-nav-wishlist"
          onClick={() => onNavigate('wishlist')}
          className={itemClass(currentTab === 'wishlist' && !isSearchOpen)}
          aria-current={currentTab === 'wishlist' && !isSearchOpen ? 'page' : undefined}
        >
          <div className="relative flex items-center justify-center">
            <Heart className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
            {wishlist.length > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-0.5 bg-[#C9A46A] text-white rounded-full text-[9px] font-black flex items-center justify-center border border-white tabular-nums">
                {wishlist.length}
              </span>
            )}
          </div>
          <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Wishlist' : 'المفضلة'}
          </span>
          {currentTab === 'wishlist' && !isSearchOpen && (
            <span className="w-4 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />
          )}
        </button>

        {/* 4. My Account */}
        <button
          type="button"
          data-testid="bottom-nav-account"
          onClick={() => onNavigate('account')}
          className={itemClass(currentTab === 'account' && !isSearchOpen)}
          aria-current={currentTab === 'account' && !isSearchOpen ? 'page' : undefined}
        >
          <UserIcon className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Account' : 'حسابي'}
          </span>
          {currentTab === 'account' && !isSearchOpen && (
            <span className="w-4 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />
          )}
        </button>

        {/* 5. Contact Us */}
        <button
          type="button"
          data-testid="bottom-nav-contact"
          onClick={() => onNavigate('contact')}
          className={itemClass(currentTab === 'contact' && !isSearchOpen)}
          aria-current={currentTab === 'contact' && !isSearchOpen ? 'page' : undefined}
        >
          <Phone className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Contact' : 'الاتصال بنا'}
          </span>
          {currentTab === 'contact' && !isSearchOpen && (
            <span className="w-4 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />
          )}
        </button>

        {/* 6. Language Toggle */}
        <button
          type="button"
          data-testid="bottom-nav-language"
          onClick={toggleLanguage}
          aria-label={isEn ? 'Switch to Arabic' : 'التحويل إلى الإنجليزية'}
          className="relative min-h-[48px] min-w-[44px] py-1.5 px-0.5 sm:px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[#AD647D] hover:bg-[#FFF0F4] transition cursor-pointer select-none"
        >
          <Globe className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#C9A46A] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-extrabold leading-tight whitespace-nowrap">
            {isEn ? 'عربي' : 'EN'}
          </span>
        </button>
      </div>
    </nav>
  );
};
