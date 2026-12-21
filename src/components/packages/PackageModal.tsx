import React, { useState } from 'react';
import {
  X,
  Gift,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  Check,
  Sparkles,
  Share2,
  QrCode,
  MessageCircle,
  AlertCircle,
  MessageSquareHeart
} from 'lucide-react';
import { GiftPackage, ProductAddon, ProductSize } from '../../types';
import { useStore } from '../../context/StoreContext';
import {
  buildShareMessage,
  getPermanentPackageUrl,
  resolveCurrentPackagePrice
} from '../../lib/shareLinks';
import { resolveSizeOptionDiscount, roundCurrency } from '../../lib/discountUtils';
import { ShareItemModal, ShareItemTarget } from '../common/ShareItemModal';

interface PackageModalProps {
  pkg: GiftPackage;
  onClose: () => void;
  onOpenCart: () => void;
}

export const PackageModal: React.FC<PackageModalProps> = ({ pkg, onClose, onOpenCart }) => {
  const { addPackageToCart, visibleProducts, visiblePackages, occasions, language, settings } = useStore();
  const livePkg = visiblePackages.find((p) => p.id === pkg.id) || pkg;
  const isEn = language === 'en';
  const currencyLabel = isEn ? 'SAR' : 'ر.س';

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [selectedSize, setSelectedSize] = useState<ProductSize | undefined>(
    livePkg.sizes && livePkg.sizes.length > 0 ? livePkg.sizes[0] : undefined
  );
  const [selectedAddons, setSelectedAddons] = useState<ProductAddon[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [giftCardMessage, setGiftCardMessage] = useState('');
  const [shareTarget, setShareTarget] = useState<ShareItemTarget | null>(null);

  const liveSizes = livePkg.sizes || [];
  const resolvedSelectedSize = React.useMemo(() => {
    if (liveSizes.length === 0) return undefined;
    return (selectedSize && liveSizes.find((s) => s.id === selectedSize.id)) || liveSizes[0];
  }, [liveSizes, selectedSize]);

  const liveAddons = livePkg.addons || [];
  const resolvedSelectedAddons = React.useMemo(
    () =>
      selectedAddons
        .map((a) => liveAddons.find((la) => la.id === a.id))
        .filter((item): item is ProductAddon => Boolean(item)),
    [selectedAddons, liveAddons]
  );

  const gallery = React.useMemo(() => {
    const imgs = (livePkg.images || []).filter(Boolean);
    if (livePkg.image && !imgs.includes(livePkg.image)) {
      return [livePkg.image, ...imgs];
    }
    return imgs.length > 0 ? imgs : (livePkg.image ? [livePkg.image] : []);
  }, [livePkg.image, livePkg.images]);

  const stockInfo = React.useMemo(() => {
    if (!pkg.items || pkg.items.length === 0) {
      return { maxQty: 0, isAvailable: false, details: [] as any[] };
    }

    let minCap = Infinity;
    let allActive = true;
    const details = pkg.items.map((item) => {
      const prod = visibleProducts.find((p) => p.id === item.productId);
      if (!prod || prod.isActive === false) {
        allActive = false;
        minCap = 0;
        return {
          ...item,
          prod: null,
          availableStock: 0,
          isOk: false
        };
      }

      let avail = typeof prod.stock === 'number' ? prod.stock : 0;
      let colorHex: string | undefined;
      let localizedColorName = item.colorName;
      if (item.colorId && Array.isArray(prod.colors) && prod.colors.length > 0) {
        const matched = prod.colors.find((c) => c.id === item.colorId);
        if (!matched || matched.isActive === false) {
          avail = 0;
        } else {
          avail = Math.min(avail, typeof matched.stock === 'number' ? matched.stock : 0);
          colorHex = matched.hex;
          localizedColorName = isEn && matched.nameEn ? matched.nameEn : matched.name;
        }
      }

      const cap = item.quantity > 0 ? Math.floor(avail / item.quantity) : 0;
      minCap = Math.min(minCap, cap);

      return {
        ...item,
        prod,
        colorHex,
        localizedColorName,
        availableStock: avail,
        isOk: cap > 0
      };
    });

    const maxQty = minCap === Infinity ? 0 : Math.max(0, minCap);
    return {
      maxQty,
      isAvailable: allActive && maxQty > 0,
      details
    };
  }, [pkg.items, visibleProducts, isEn]);

  const baseOriginal =
    typeof livePkg.originalPrice === 'number' && livePkg.originalPrice > livePkg.price
      ? livePkg.originalPrice
      : null;
  const sizePricing = resolveSizeOptionDiscount(livePkg.price, baseOriginal, resolvedSelectedSize);
  const addonsTotal = resolvedSelectedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
  const unitPrice = roundCurrency(sizePricing.currentPrice + addonsTotal);
  const totalPrice = roundCurrency(unitPrice * quantity);

  const pkgOccasions = (livePkg.occasionIds || [])
    .map((id) => occasions.find((o) => o.id === id))
    .filter(Boolean);

  const displayName = isEn && livePkg.nameEn ? livePkg.nameEn : livePkg.name;
  const displayDesc = isEn && livePkg.descriptionEn ? livePkg.descriptionEn : livePkg.description;

  const { currentPrice: liveSharePrice } = resolveCurrentPackagePrice(livePkg);
  const permanentPackageUrl = getPermanentPackageUrl(livePkg.id, settings.publicSiteUrl, undefined, language);
  const pkgSharePayload = buildShareMessage({
    type: 'package',
    name: displayName,
    shortDescription: displayDesc,
    currentPrice: liveSharePrice,
    url: permanentPackageUrl,
    language
  });

  const handleOpenShareModal = () => {
    setShareTarget({
      type: 'package',
      id: livePkg.id,
      name: displayName,
      description: displayDesc,
      currentPrice: liveSharePrice,
      imageUrl: livePkg.image
    });
  };

  const handleToggleAddon = (addon: ProductAddon) => {
    setSelectedAddons((prev) =>
      prev.some((a) => a.id === addon.id) ? prev.filter((a) => a.id !== addon.id) : [...prev, addon]
    );
  };

  const handleAddToCart = () => {
    if (!stockInfo.isAvailable) return;
    addPackageToCart(
      livePkg,
      quantity,
      giftCardMessage.trim() || undefined,
      resolvedSelectedSize,
      resolvedSelectedAddons
    );
    onClose();
    onOpenCart();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-[#F8DDE6] relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close & Share Header */}
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm px-5 py-3.5 border-b border-[#F8DDE6] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-[#FFF8E7] text-[#9A7432] border border-[#C9A46A]/60 text-xs font-extrabold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span>{isEn ? 'Curated Package Details' : 'تفاصيل الباقة المنسقة'}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={pkgSharePayload.whatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isEn ? 'WhatsApp' : 'واتساب'}</span>
            </a>
            <button
              type="button"
              onClick={handleOpenShareModal}
              className="px-3 py-1.5 rounded-full bg-[#FFF4F7] text-[#AD647D] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <QrCode className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span>{isEn ? 'Share & QR' : 'مشاركة و QR'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-gray-100 hover:bg-pink-100 text-gray-600 transition cursor-pointer"
              aria-label={isEn ? 'Close' : 'إغلاق'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
          {/* Left: Gallery */}
          <div className="space-y-3">
            <div className="aspect-square w-full rounded-3xl overflow-hidden bg-gradient-to-br from-[#FFF4F7] to-[#FFF8E7] border border-[#F8DDE6] flex items-center justify-center">
              {gallery[selectedImageIdx] ? (
                <img
                  src={gallery[selectedImageIdx]}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-8 text-[#AD647D]">
                  <Gift className="w-16 h-16 text-[#C9A46A] mx-auto mb-3" />
                  <p className="font-bold text-sm">{displayName}</p>
                </div>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                      selectedImageIdx === idx
                        ? 'border-[#AD647D] ring-2 ring-[#E7A0B4]/40'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Info & Contents */}
          <div className="flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              {pkgOccasions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pkgOccasions.map((occ) => (
                    <span
                      key={occ!.id}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#FFF4F7] text-[#AD647D] border border-[#F8DDE6]"
                    >
                      {occ!.emoji} {isEn ? (occ!.nameEn || occ!.name) : occ!.name}
                    </span>
                  ))}
                </div>
              )}

              <h2 className="text-xl sm:text-2xl font-black text-[#2D141E]">{displayName}</h2>

              <div className="space-y-1.5">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-black text-[#AD647D] tabular-nums">
                    {sizePricing.currentPrice} <span className="text-sm font-bold">{currencyLabel}</span>
                  </span>
                  {sizePricing.hasDiscount && sizePricing.originalPrice !== null && (
                    <>
                      <span className="text-base text-gray-400 line-through tabular-nums">
                        {sizePricing.originalPrice} {currencyLabel}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#A63A50] text-white text-xs font-black tabular-nums">
                        {isEn ? `-${sizePricing.discountPercent}% OFF` : `خصم ${sizePricing.discountPercent}%`}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold border border-emerald-200 tabular-nums">
                        {isEn ? `Save ${sizePricing.savingsAmount} ${currencyLabel}` : `وفر ${sizePricing.savingsAmount} ${currencyLabel}`}
                      </span>
                    </>
                  )}
                </div>
                {resolvedSelectedSize?.capacity && (
                  <span className="inline-block bg-[#FFF9FA] text-[#5D2B3D] border border-[#F8DDE6] text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                    {isEn
                      ? `Capacity: ${resolvedSelectedSize.capacityEn || resolvedSelectedSize.capacity}`
                      : `السعة: ${resolvedSelectedSize.capacity}`}
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">{displayDesc}</p>

              {/* Package Sizes Selector (Capacity + Before/After Discount Price) */}
              {liveSizes.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                    <span>{isEn ? 'Choose Package Size:' : 'اختر حجم وسعة الباقة:'}</span>
                    <span className="text-[11px] text-[#C9A46A] font-semibold">
                      {resolvedSelectedSize
                        ? `${isEn && resolvedSelectedSize.nameEn ? resolvedSelectedSize.nameEn : resolvedSelectedSize.name}${
                            resolvedSelectedSize.capacity
                              ? ` (${isEn && resolvedSelectedSize.capacityEn ? resolvedSelectedSize.capacityEn : resolvedSelectedSize.capacity})`
                              : ''
                          }`
                        : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {liveSizes.map((s) => {
                      const isSelected = resolvedSelectedSize?.id === s.id;
                      const optPricing = resolveSizeOptionDiscount(livePkg.price, baseOriginal, s);
                      const sizeName = isEn && s.nameEn ? s.nameEn : s.name;
                      const sizeCapacity = isEn && s.capacityEn ? s.capacityEn : s.capacity;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedSize(s)}
                          className={`min-h-[66px] p-3 rounded-2xl border text-xs text-start transition-all flex flex-col justify-between gap-1.5 cursor-pointer ${
                            isSelected
                              ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-xs ring-2 ring-[#AD647D]/20'
                              : 'border-[#F8DDE6] bg-white hover:bg-pink-50/40 text-[#4A2030]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 w-full">
                            <div className="min-w-0">
                              <span className="font-extrabold block">{sizeName}</span>
                              {sizeCapacity && (
                                <span className="text-[10px] font-semibold text-gray-500 block mt-0.5">
                                  {isEn ? `Capacity: ${sizeCapacity}` : `السعة: ${sizeCapacity}`}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {optPricing.hasDiscount && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[#A63A50] text-white text-[9px] font-black tabular-nums">
                                  {isEn ? `-${optPricing.discountPercent}%` : `خصم ${optPricing.discountPercent}%`}
                                </span>
                              )}
                              <div
                                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                  isSelected ? 'border-[#AD647D] bg-[#AD647D] text-white' : 'border-gray-300'
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5" />}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-pink-100/60 tabular-nums w-full">
                            {optPricing.hasDiscount && optPricing.originalPrice !== null ? (
                              <span className="text-gray-400 line-through font-normal">
                                {optPricing.originalPrice} {currencyLabel}
                              </span>
                            ) : (
                              <span className="text-gray-400 font-normal">
                                {isEn ? 'Size price' : 'سعر الحجم'}
                              </span>
                            )}
                            <span className="font-black text-[#AD647D]">
                              {optPricing.currentPrice} {currencyLabel}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Luxury Add-ons & Party Favors (Strictly only when enabled on Package) */}
              {liveAddons.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                    <span>{isEn ? 'Luxury Add-ons & Party Favors:' : 'إضافات فاخرة وتوزيعات مع الباقة:'}</span>
                    <span className="text-[11px] text-gray-500 font-normal">
                      {resolvedSelectedAddons.length > 0
                        ? (isEn ? `${resolvedSelectedAddons.length} selected` : `تم تحديد (${resolvedSelectedAddons.length})`)
                        : (isEn ? 'Optional' : 'اختياري')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {liveAddons.map((addon) => {
                      const isChecked = resolvedSelectedAddons.some((a) => a.id === addon.id);
                      const addonName = isEn && addon.nameEn ? addon.nameEn : addon.name;
                      return (
                        <button
                          key={addon.id}
                          type="button"
                          onClick={() => handleToggleAddon(addon)}
                          className={`min-h-[44px] p-2.5 rounded-2xl border text-xs flex items-center justify-between cursor-pointer transition-all text-start ${
                            isChecked
                              ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold shadow-2xs'
                              : 'border-[#F8DDE6] bg-white hover:bg-[#FFF9FA] text-[#4A2030]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-5 h-5 rounded-lg flex items-center justify-center border transition shrink-0 ${
                                isChecked ? 'bg-[#AD647D] border-[#AD647D] text-white' : 'border-gray-300 bg-white'
                              }`}
                            >
                              {isChecked && <Check className="w-3.5 h-3.5" />}
                            </div>
                            <span>{addon.icon || '🎁'} {addonName}</span>
                          </div>
                          <span className="font-black text-[#C9A46A] text-[11px] shrink-0 tabular-nums">
                            +{addon.price} {currencyLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Included Products List */}
              <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-[#2D141E] flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-[#C9A46A]" />
                  <span>{isEn ? 'Items Included in This Package:' : 'المنتجات المشمولة في الباقة:'}</span>
                </div>
                <div className="space-y-2">
                  {stockInfo.details.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-pink-100 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.prod?.image ? (
                          <img
                            src={item.prod.image}
                            alt={isEn && item.prod.nameEn ? item.prod.nameEn : item.prod.name}
                            className="w-9 h-9 rounded-lg object-cover border border-[#F8DDE6] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-[#FFF4F7] flex items-center justify-center shrink-0">
                            <CheckCircle2 className="w-4 h-4 text-[#AD647D]" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-[#2D141E] truncate">
                            {item.prod
                              ? isEn && item.prod.nameEn
                                ? item.prod.nameEn
                                : item.prod.name
                              : item.productName || (isEn ? 'Unavailable item' : 'منتج غير متاح')}
                          </div>
                          {item.localizedColorName && (
                            <div className="flex items-center gap-1 text-[10px] text-[#AD647D] font-semibold mt-0.5">
                              {item.colorHex && (
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-gray-300 inline-block"
                                  style={{ backgroundColor: item.colorHex }}
                                />
                              )}
                              <span>{isEn ? `Color: ${item.localizedColorName}` : `اللون: ${item.localizedColorName}`}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#FFF4F7] text-[#AD647D] font-extrabold shrink-0 tabular-nums">
                        {isEn ? `Qty: ${item.quantity}` : `الكمية: ${item.quantity}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Optional Gift Card Message */}
              {pkg.allowCardMessage !== false && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#2D141E] flex items-center gap-1.5">
                    <MessageSquareHeart className="w-4 h-4 text-[#AD647D]" />
                    <span>{isEn ? 'Gift Card Message (optional)' : 'عبارة بطاقة الإهداء (اختياري)'}</span>
                  </label>
                  <textarea
                    rows={2}
                    value={giftCardMessage}
                    onChange={(e) => setGiftCardMessage(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Write your heartfelt note to be printed with the package...'
                        : 'اكتب رسالتك الرقيقة لتُطبع مع الباقة...'
                    }
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="pt-4 border-t border-[#F8DDE6] space-y-3">
              {!stockInfo.isAvailable ? (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {isEn
                      ? 'Sorry, one of the items in this package is currently out of stock.'
                      : 'عذراً، نفد أحد مكونات هذه الباقة حالياً ولا يمكن طلبها الآن.'}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-emerald-700 font-bold tabular-nums">
                  <span>
                    {isEn
                      ? `✅ In stock & ready to craft (up to ${stockInfo.maxQty})`
                      : `✅ متوفرة وجاهزة للتنسيق (الحد المتاح: ${stockInfo.maxQty} باقة)`}
                  </span>
                  <span>
                    {isEn ? `Total: ${totalPrice} ${currencyLabel}` : `المجموع: ${totalPrice} ${currencyLabel}`}
                  </span>
                </div>
              )}

              <div className="flex items-center gap-3">
                {/* Quantity */}
                <div className="flex items-center border border-[#F8DDE6] rounded-2xl bg-[#FFF9FA] px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={!stockInfo.isAvailable || quantity <= 1}
                    className="p-1.5 text-[#AD647D] hover:bg-[#FFF0F4] rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center text-sm font-extrabold text-[#2D141E] tabular-nums">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(stockInfo.maxQty || 1, q + 1))}
                    disabled={!stockInfo.isAvailable || quantity >= stockInfo.maxQty}
                    className="p-1.5 text-[#AD647D] hover:bg-[#FFF0F4] rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Add to cart */}
                <button
                  type="button"
                  disabled={!stockInfo.isAvailable}
                  onClick={handleAddToCart}
                  className={`flex-1 py-3.5 px-6 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition cursor-pointer tabular-nums ${
                    stockInfo.isAvailable
                      ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white hover:shadow-lg active:scale-[0.99]'
                      : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>
                    {isEn
                      ? `Add Package to Cart — ${totalPrice} ${currencyLabel}`
                      : `إضافة الباقة إلى السلة — ${totalPrice} ${currencyLabel}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ShareItemModal item={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
};
