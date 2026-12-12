import React from 'react';
import {
  Compass,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ExternalLink
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BottomNavLink } from '../../types';
import { isSafeNavigationUrl } from '../../lib/urlSafety';

const EXCLUDED_DIRECTORY_CATEGORY_SLUGS = new Set([
  'natural-flowers',
  'luxury-boxes',
  'balloons-party'
]);

const EXCLUDED_DIRECTORY_LINK_IDS = new Set([
  'bn_natural',
  'bn_luxury_boxes',
  'bn_balloons'
]);

const EXCLUDED_DIRECTORY_LABELS = new Set([
  'الورود الطبيعية الهولندية',
  'بوكسات الفخامة والجلد',
  'بالونات وتوزيعات هيليوم',
  'dutch natural flowers',
  'luxury leather & velvet boxes',
  'helium balloons & party'
]);

export function isExcludedBoutiqueDirectoryLink(link: BottomNavLink): boolean {
  const id = (link.id || '').trim();
  const target = (link.target || '').trim().toLowerCase();
  const label = (link.label || '').trim().toLowerCase();
  const labelEn = (link.labelEn || '').trim().toLowerCase();

  if (EXCLUDED_DIRECTORY_LINK_IDS.has(id)) return true;
  if (link.linkType === 'category' && EXCLUDED_DIRECTORY_CATEGORY_SLUGS.has(target)) return true;
  if (EXCLUDED_DIRECTORY_LABELS.has(label) || EXCLUDED_DIRECTORY_LABELS.has(labelEn)) return true;
  return false;
}

interface BottomNavSectionProps {
  onNavigate: (tab: string) => void;
  onSelectProduct: (productId: string) => void;
  onSelectPackage: (packageId: string) => void;
}

export const BottomNavSection: React.FC<BottomNavSectionProps> = ({
  onNavigate,
  onSelectProduct,
  onSelectPackage
}) => {
  const {
    bottomNavSettings,
    language,
    visibleCategories,
    activeOccasions,
    visibleProducts,
    visiblePackages
  } = useStore();
  const isEn = language === 'en';
  const ForwardChevron = isEn ? ChevronRight : ChevronLeft;

  if (!bottomNavSettings.enabled) return null;

  const activeGroups = [...bottomNavSettings.groups]
    .filter(g => g.isActive)
    .sort((a, b) => a.order - b.order);

  const visibleCatSlugSet = new Set(visibleCategories.map(c => c.slug));
  const activeOccIdSet = new Set(activeOccasions.map(o => o.id));
  const visibleProdIdSet = new Set(visibleProducts.map(p => p.id));
  const visiblePkgIdSet = new Set(visiblePackages.map(pkg => pkg.id));

  const isLinkTargetAvailable = (link: BottomNavLink): boolean => {
    if (!link.isActive) return false;
    if (isExcludedBoutiqueDirectoryLink(link)) return false;
    if (link.linkType === 'category') return visibleCatSlugSet.has(link.target);
    if (link.linkType === 'occasion') return activeOccIdSet.has(link.target);
    if (link.linkType === 'product') return visibleProdIdSet.has(link.target);
    if (link.linkType === 'package') return visiblePkgIdSet.has(link.target);
    if (link.linkType === 'custom') return isSafeNavigationUrl(link.target);
    return Boolean(link.target);
  };

  const handleLinkClick = (link: BottomNavLink) => {
    if (link.linkType === 'category') {
      onNavigate(`cat_${link.target}`);
      return;
    }
    if (link.linkType === 'occasion') {
      onNavigate(`occ_${link.target}`);
      return;
    }
    if (link.linkType === 'product') {
      onSelectProduct(link.target);
      return;
    }
    if (link.linkType === 'package') {
      onSelectPackage(link.target);
      return;
    }
    if (link.linkType === 'page') {
      onNavigate(link.target);
      return;
    }
    if (link.linkType === 'custom') {
      if (!isSafeNavigationUrl(link.target)) return;
      if (link.target.startsWith('/')) {
        onNavigate(link.target.replace(/^\//, '') || 'home');
      } else if (link.target.startsWith('#')) {
        const el = document.getElementById(link.target.slice(1));
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.assign(link.target);
      }
    }
  };

  const populatedGroups = activeGroups
    .map(group => {
      const links = bottomNavSettings.links
        .filter(l => l.groupId === group.id && isLinkTargetAvailable(l))
        .sort((a, b) => a.order - b.order);
      return { group, links };
    })
    .filter(item => item.links.length > 0);

  if (populatedGroups.length === 0) return null;

  return (
    <section
      id="bottom-navigation-section"
      aria-label={isEn ? bottomNavSettings.titleEn : bottomNavSettings.title}
      className="w-full max-w-full bg-gradient-to-b from-white via-[#FFF9FA] to-[#FFF2F6] border-t border-[#F8DDE6] py-10 sm:py-14 mt-8"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Luxury Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-[#F8DDE6]">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#C9A46A] uppercase tracking-wider mb-1">
              <Compass className="w-3.5 h-3.5" />
              <span>{isEn ? 'Boutique Directory' : 'دليل أقسام المتجر'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-[#2D141E] font-serif-lux">
              {isEn ? (bottomNavSettings.titleEn || bottomNavSettings.title) : bottomNavSettings.title}
            </h2>
            {(bottomNavSettings.subtitle || bottomNavSettings.subtitleEn) && (
              <p className="text-xs text-[#5D2B3D]/75 mt-1">
                {isEn
                  ? (bottomNavSettings.subtitleEn || bottomNavSettings.subtitle)
                  : bottomNavSettings.subtitle}
              </p>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#AD647D] bg-white px-3 py-1.5 rounded-full border border-[#F8DDE6] shadow-2xs self-start sm:self-auto">
            <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
            <span>{isEn ? 'Quick Navigation' : 'وصول سريع لأقسام فلورا فاتن'}</span>
          </div>
        </div>

        {/* Grouped Navigation Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {populatedGroups.map(({ group, links }) => (
            <div
              key={group.id}
              className="bg-white/95 rounded-3xl border border-[#F8DDE6] p-5 shadow-[0_6px_24px_-8px_rgba(173,100,125,0.08)] space-y-3.5"
            >
              <h3
                className={`text-xs sm:text-sm font-black text-[#AD647D] border-[#C9A46A] flex items-center justify-between ${
                  isEn ? 'border-l-2 pl-2.5' : 'border-r-2 pr-2.5'
                }`}
              >
                <span>{isEn ? (group.titleEn || group.title) : group.title}</span>
                <span className="text-[10px] font-bold text-[#C9A46A] bg-[#FFF9EE] px-2 py-0.5 rounded-full border border-[#C9A46A]/30">
                  {links.length}
                </span>
              </h3>

              <ul className="space-y-1.5">
                {links.map((link) => {
                  const displayLabel = isEn ? (link.labelEn || link.label) : link.label;
                  const isExternal = link.linkType === 'custom' && (link.target.startsWith('http://') || link.target.startsWith('https://'));

                  return (
                    <li key={link.id}>
                      <button
                        type="button"
                        onClick={() => handleLinkClick(link)}
                        className="w-full min-h-[44px] px-3 py-2 rounded-2xl text-start text-xs font-bold text-[#2D141E] hover:text-[#AD647D] hover:bg-[#FFF4F7] border border-transparent hover:border-[#F8DDE6] transition flex items-center justify-between gap-2 group cursor-pointer"
                      >
                        <span className="truncate">{displayLabel}</span>
                        {isExternal ? (
                          <ExternalLink className="w-3.5 h-3.5 text-[#C9A46A] shrink-0" />
                        ) : (
                          <ForwardChevron className="w-3.5 h-3.5 text-[#AD647D]/60 group-hover:text-[#AD647D] transition shrink-0" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
