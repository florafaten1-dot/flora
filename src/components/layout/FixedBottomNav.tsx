import React from 'react';
import { Home, LayoutGrid, Gift, Heart, User as UserIcon } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

interface FixedBottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
  hidden?: boolean;
}

export const FixedBottomNav: React.FC<FixedBottomNavProps> = ({
  currentTab,
  onNavigate,
  hidden = false
}) => {
  const { wishlist, language } = useStore();
  const isEn = language === 'en';

  if (hidden) return null;

  const isHomeActive = currentTab === 'home';
  const isCategoriesActive = currentTab === 'categories' || currentTab.startsWith('cat_');
  const isPackagesActive = currentTab === 'packages';
  const isWishlistActive = currentTab === 'wishlist';
  const isAccountActive = currentTab === 'account';

  const itemClass = (active: boolean) =>
    `relative min-h-[50px] min-w-[44px] py-1.5 px-1 sm:px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer select-none ${
      active
        ? 'text-[#AD647D] bg-[#FFF0F4]/95'
        : 'text-[#4A2030]/80 hover:text-[#AD647D] hover:bg-[#FFF9FA]'
    }`;

  return (
    <nav
      aria-label={isEn ? 'Bottom Navigation Bar' : 'شريط التنقل السفلي'}
      data-testid="fixed-bottom-nav"
      dir={isEn ? 'ltr' : 'rtl'}
      className="fixed bottom-0 inset-x-0 md:bottom-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-auto md:min-w-[500px] md:max-w-[640px] z-40 bg-white/95 backdrop-blur-md border-t md:border border-[#F8DDE6] md:rounded-2xl shadow-[0_-6px_24px_rgba(45,20,30,0.08)] md:shadow-[0_12px_36px_rgba(173,100,125,0.16)] pb-[env(safe-area-inset-bottom)] md:pb-0"
    >
      <div className="grid grid-cols-5 items-center gap-0.5 sm:gap-1 px-1.5 py-1 md:px-3 md:py-1.5">
        {/* 1. الرئيسية (Home) */}
        <button
          type="button"
          data-testid="bottom-nav-home"
          onClick={() => onNavigate('home')}
          className={itemClass(isHomeActive)}
          aria-current={isHomeActive ? 'page' : undefined}
        >
          <Home className="w-[18px] h-[18px] shrink-0" />
          <span className="text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Home' : 'الرئيسية'}
          </span>
          {isHomeActive && <span className="w-5 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>

        {/* 2. الأقسام (Categories) — restored navigation */}
        <button
          type="button"
          data-testid="bottom-nav-categories"
          onClick={() => onNavigate('categories')}
          className={itemClass(isCategoriesActive)}
          aria-current={isCategoriesActive ? 'page' : undefined}
        >
          <LayoutGrid className="w-[18px] h-[18px] shrink-0" />
          <span className="text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Categories' : 'الأقسام'}
          </span>
          {isCategoriesActive && <span className="w-5 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>

        {/* 3. البكجات (Packages) */}
        <button
          type="button"
          data-testid="bottom-nav-packages"
          onClick={() => onNavigate('packages')}
          className={itemClass(isPackagesActive)}
          aria-current={isPackagesActive ? 'page' : undefined}
        >
          <Gift className="w-[18px] h-[18px] shrink-0" />
          <span className="text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Packages' : 'البكجات'}
          </span>
          {isPackagesActive && <span className="w-5 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>

        {/* 4. المفضلة (Wishlist) */}
        <button
          type="button"
          data-testid="bottom-nav-wishlist"
          onClick={() => onNavigate('wishlist')}
          className={itemClass(isWishlistActive)}
          aria-current={isWishlistActive ? 'page' : undefined}
        >
          <div className="relative flex items-center justify-center">
            <Heart className="w-[18px] h-[18px] shrink-0" />
            {wishlist.length > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-0.5 bg-[#C9A46A] text-white rounded-full text-[9px] font-black flex items-center justify-center border border-white tabular-nums">
                {wishlist.length}
              </span>
            )}
          </div>
          <span className="text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Wishlist' : 'المفضلة'}
          </span>
          {isWishlistActive && <span className="w-5 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>

        {/* 5. حسابي (Account) */}
        <button
          type="button"
          data-testid="bottom-nav-account"
          onClick={() => onNavigate('account')}
          className={itemClass(isAccountActive)}
          aria-current={isAccountActive ? 'page' : undefined}
        >
          <UserIcon className="w-[18px] h-[18px] shrink-0" />
          <span className="text-[11px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
            {isEn ? 'Account' : 'حسابي'}
          </span>
          {isAccountActive && <span className="w-5 h-0.5 rounded-full bg-[#C9A46A] mt-0.5" />}
        </button>
      </div>
    </nav>
  );
};
