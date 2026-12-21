import {
  Product,
  GiftPackage,
  Order,
  ProductReview,
  SortOptionId
} from '../types';
import { isReviewApproved } from './reviewUtils';
import { resolveProductDiscount } from './discountUtils';

export interface ProductReviewStats {
  averageRating: number;
  reviewCount: number;
}

export function buildCompletedSalesMap(orders: Order[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ord of orders) {
    if (ord.status !== 'completed' || !Array.isArray(ord.items)) continue;
    for (const item of ord.items) {
      if (item.itemType !== 'package' && item.productId) {
        counts[item.productId] = (counts[item.productId] || 0) + Math.max(0, Number(item.quantity) || 0);
      }
    }
  }
  return counts;
}

export function buildRealReviewStatsMap(reviews: ProductReview[]): Record<string, ProductReviewStats> {
  const sums: Record<string, { sum: number; count: number }> = {};
  for (const rev of reviews) {
    if (!rev.productId || !isReviewApproved(rev)) continue;
    const rating = Math.max(1, Math.min(5, Number(rev.rating) || 0));
    if (!sums[rev.productId]) {
      sums[rev.productId] = { sum: 0, count: 0 };
    }
    sums[rev.productId].sum += rating;
    sums[rev.productId].count += 1;
  }

  const stats: Record<string, ProductReviewStats> = {};
  for (const [productId, data] of Object.entries(sums)) {
    stats[productId] = {
      averageRating: Number((data.sum / data.count).toFixed(2)),
      reviewCount: data.count
    };
  }
  return stats;
}

export interface FilterProductsParams {
  products: Product[];
  selectedCategory: string;
  selectedOccasion: string;
  selectedFlowerType: string;
  searchQuery: string;
  sortBy: SortOptionId;
  orders: Order[];
  reviews: ProductReview[];
}

export function filterAndSortProducts({
  products,
  selectedCategory,
  selectedOccasion,
  selectedFlowerType,
  searchQuery,
  sortBy,
  orders,
  reviews
}: FilterProductsParams): Product[] {
  const q = searchQuery.trim().toLowerCase();
  const salesMap = buildCompletedSalesMap(orders);
  const reviewStatsMap = buildRealReviewStatsMap(reviews);

  return products
    .filter((p) => {
      if (p.isActive === false) return false;
      const matchesCategory = selectedCategory === 'all' || p.category === selectedCategory;
      const matchesOccasion = selectedOccasion === 'all' || Boolean(p.occasions && p.occasions.includes(selectedOccasion));
      const matchesFlowerType = selectedFlowerType === 'all' || p.flowerType === selectedFlowerType;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        Boolean(p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
        (p.description || '').toLowerCase().includes(q) ||
        Boolean(p.descriptionEn && p.descriptionEn.toLowerCase().includes(q)) ||
        Boolean(p.categoryName && p.categoryName.toLowerCase().includes(q)) ||
        Boolean(p.categoryNameEn && p.categoryNameEn.toLowerCase().includes(q));

      return matchesCategory && matchesOccasion && matchesFlowerType && matchesSearch;
    })
    .sort((a, b) => {
      const priceA = resolveProductDiscount(a).currentPrice;
      const priceB = resolveProductDiscount(b).currentPrice;

      if (sortBy === 'price_asc') return priceA - priceB;
      if (sortBy === 'price_desc') return priceB - priceA;

      if (sortBy === 'rating') {
        const statsA = reviewStatsMap[a.id];
        const statsB = reviewStatsMap[b.id];
        const hasRealA = Boolean(statsA && statsA.reviewCount > 0) || (a.reviewsCount || 0) > 0;
        const hasRealB = Boolean(statsB && statsB.reviewCount > 0) || (b.reviewsCount || 0) > 0;

        // Prioritize products that actually have customer reviews over unreviewed defaults
        if (hasRealA !== hasRealB) {
          return hasRealB ? 1 : -1;
        }
        const avgA = statsA ? statsA.averageRating : (a.reviewsCount > 0 ? a.rating || 0 : 0);
        const avgB = statsB ? statsB.averageRating : (b.reviewsCount > 0 ? b.rating || 0 : 0);
        if (avgB !== avgA) return avgB - avgA;

        const cntA = statsA ? statsA.reviewCount : (a.reviewsCount || 0);
        const cntB = statsB ? statsB.reviewCount : (b.reviewsCount || 0);
        if (cntB !== cntA) return cntB - cntA;

        return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
      }

      // 'featured': Featured / BestSeller flags + actual completed sales volume
      const salesA = salesMap[a.id] || 0;
      const salesB = salesMap[b.id] || 0;
      const scoreA = (a.featured ? 10000 : 0) + (a.isBestSeller ? 5000 : 0) + salesA;
      const scoreB = (b.featured ? 10000 : 0) + (b.isBestSeller ? 5000 : 0) + salesB;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.name.localeCompare(b.name, 'ar');
    });
}

export interface FilterPackagesParams {
  packages: GiftPackage[];
  products: Product[];
  viewMode: 'all' | 'products' | 'packages';
  selectedCategory: string;
  selectedOccasion: string;
  selectedFlowerType: string;
  searchQuery: string;
  sortBy: SortOptionId;
}

export function filterAndSortPackages({
  packages,
  products,
  viewMode,
  selectedCategory,
  selectedOccasion,
  selectedFlowerType,
  searchQuery,
  sortBy
}: FilterPackagesParams): GiftPackage[] {
  if (viewMode === 'products') return [];

  const q = searchQuery.trim().toLowerCase();
  const productById = new Map<string, Product>();
  products.forEach((p) => productById.set(p.id, p));

  return packages
    .filter((pkg) => {
      if (!pkg.isActive) return false;

      const matchesOccasion =
        selectedOccasion === 'all' || Boolean(pkg.occasionIds && pkg.occasionIds.includes(selectedOccasion));

      const matchesSearch =
        !q ||
        pkg.name.toLowerCase().includes(q) ||
        Boolean(pkg.nameEn && pkg.nameEn.toLowerCase().includes(q)) ||
        (pkg.description || '').toLowerCase().includes(q) ||
        Boolean(pkg.descriptionEn && pkg.descriptionEn.toLowerCase().includes(q));

      if (!matchesOccasion || !matchesSearch) return false;

      // When viewing packages explicitly, keep occasion & search filtering cleanly
      if (viewMode === 'packages') return true;

      // In 'all' mode, if category or flowerType filter is active, match packages containing at least one matching product
      if (selectedCategory !== 'all') {
        const hasCatMatch = (pkg.items || []).some((it) => {
          const prod = productById.get(it.productId);
          return prod && prod.category === selectedCategory;
        });
        if (!hasCatMatch) return false;
      }

      if (selectedFlowerType !== 'all') {
        const hasFlowerMatch = (pkg.items || []).some((it) => {
          const prod = productById.get(it.productId);
          return prod && prod.flowerType === selectedFlowerType;
        });
        if (!hasFlowerMatch) return false;
      }

      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
    });
}
