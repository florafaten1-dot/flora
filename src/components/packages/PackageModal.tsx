import React, { useState } from 'react';
import {
  X,
  Gift,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  Sparkles,
  Share2,
  QrCode,
  MessageCircle,
  AlertCircle,
  MessageSquareHeart
} from 'lucide-react';
import { GiftPackage } from '../../types';
import { useStore } from '../../context/StoreContext';
import {
  buildShareMessage,
  getPermanentPackageUrl,
  resolveCurrentPackagePrice
} from '../../lib/shareLinks';
import { ShareItemModal, ShareItemTarget } from '../common/ShareItemModal';

interface PackageModalProps {
  pkg: GiftPackage;
  onClose: () => void;
  onOpenCart: () => void;
}

export const PackageModal: React.FC<PackageModalProps> = ({ pkg, onClose, onOpenCart }) => {
  const { addPackageToCart, visibleProducts, occasions, language, settings } = useStore();
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [giftCardMessage, setGiftCardMessage] = useState('');
  const [shareTarget, setShareTarget] = useState<ShareItemTarget | null>(null);

  const gallery = React.useMemo(() => {
    const imgs = (pkg.images || []).filter(Boolean);
    if (pkg.image && !imgs.includes(pkg.image)) {
      return [pkg.image, ...imgs];
    }
    return imgs.length > 0 ? imgs : (pkg.image ? [pkg.image] : []);
  }, [pkg.image, pkg.images]);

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
      if (item.colorId && Array.isArray(prod.colors) && prod.colors.length > 0) {
        const matched = prod.colors.find((c) => c.id === item.colorId);
        if (!matched || matched.isActive === false) {
          avail = 0;
        } else {
          avail = Math.min(avail, typeof matched.stock === 'number' ? matched.stock : 0);
          colorHex = matched.hex;
        }
      }

      const cap = item.quantity > 0 ? Math.floor(avail / item.quantity) : 0;
      minCap = Math.min(minCap, cap);

      return {
        ...item,
        prod,
        colorHex,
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
  }, [pkg.items, visibleProducts]);

  const hasDiscount = typeof pkg.originalPrice === 'number' && pkg.originalPrice > pkg.price;
  const pkgOccasions = (pkg.occasionIds || [])
    .map((id) => occasions.find((o) => o.id === id))
    .filter(Boolean);

  const displayName = language === 'en' && pkg.nameEn ? pkg.nameEn : pkg.name;
  const displayDesc = language === 'en' && pkg.descriptionEn ? pkg.descriptionEn : pkg.description;

  const { currentPrice: liveSharePrice } = resolveCurrentPackagePrice(pkg);
  const permanentPackageUrl = getPermanentPackageUrl(pkg.id, settings.publicSiteUrl);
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
      id: pkg.id,
      name: displayName,
      description: displayDesc,
      currentPrice: liveSharePrice,
      imageUrl: pkg.image
    });
  };

  const handleAddToCart = () => {
    if (!stockInfo.isAvailable) return;
    addPackageToCart(pkg, quantity, giftCardMessage.trim() || undefined);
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
              <span>تفاصيل الباقة المنسقة</span>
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
              <span>واتساب</span>
            </a>
            <button
              type="button"
              onClick={handleOpenShareModal}
              className="px-3 py-1.5 rounded-full bg-[#FFF4F7] text-[#AD647D] hover:bg-[#F8DDE6] border border-[#F8DDE6] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <QrCode className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span>مشاركة و QR</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-gray-100 hover:bg-pink-100 text-gray-600 transition cursor-pointer"
              aria-label="إغلاق"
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
                      {occ!.emoji} {language === 'en' ? occ!.nameEn : occ!.name}
                    </span>
                  ))}
                </div>
              )}

              <h2 className="text-xl sm:text-2xl font-black text-[#2D141E]">{displayName}</h2>

              <div className="flex items-baseline gap-3">
                <span className="text-2xl sm:text-3xl font-black text-[#AD647D]">
                  {pkg.price} <span className="text-sm font-bold">ر.س</span>
                </span>
                {hasDiscount && (
                  <>
                    <span className="text-base text-gray-400 line-through">{pkg.originalPrice} ر.س</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold border border-emerald-200">
                      وفر {pkg.originalPrice! - pkg.price} ر.س
                    </span>
                  </>
                )}
              </div>

              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">{displayDesc}</p>

              {/* Included Products List */}
              <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-[#2D141E] flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-[#C9A46A]" />
                  <span>المنتجات المشمولة في الباقة:</span>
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
                            alt={item.prod.name}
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
                              ? language === 'en' && item.prod.nameEn
                                ? item.prod.nameEn
                                : item.prod.name
                              : item.productName || 'منتج غير متاح'}
                          </div>
                          {item.colorName && (
                            <div className="flex items-center gap-1 text-[10px] text-[#AD647D] font-semibold mt-0.5">
                              {item.colorHex && (
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-gray-300 inline-block"
                                  style={{ backgroundColor: item.colorHex }}
                                />
                              )}
                              <span>اللون: {item.colorName}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#FFF4F7] text-[#AD647D] font-extrabold shrink-0">
                        الكمية: {item.quantity}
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
                    <span>عبارة بطاقة الإهداء (اختياري)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={giftCardMessage}
                    onChange={(e) => setGiftCardMessage(e.target.value)}
                    placeholder="اكتب رسالتك الرقيقة لتُطبع مع الباقة..."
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
                  <span>عذراً، نفد أحد مكونات هذه الباقة حالياً ولا يمكن طلبها الآن.</span>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-emerald-700 font-bold">
                  <span>✅ متوفرة وجاهزة للتنسيق (الحد المتاح: {stockInfo.maxQty} باقة)</span>
                  <span>المجموع: {pkg.price * quantity} ر.س</span>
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
                  <span className="w-8 text-center text-sm font-extrabold text-[#2D141E]">{quantity}</span>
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
                  className={`flex-1 py-3.5 px-6 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition cursor-pointer ${
                    stockInfo.isAvailable
                      ? 'bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white hover:shadow-lg active:scale-[0.99]'
                      : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>إضافة الباقة إلى السلة — {pkg.price * quantity} ر.س</span>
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
