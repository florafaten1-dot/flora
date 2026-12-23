import React, { useState } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ArrowLeft,
  ArrowRight,
  Tag,
  Sparkles,
  Gift
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { resolveProductDiscount, roundCurrency } from '../../lib/discountUtils';
import {
  formatCurrencyLabel,
  getLocalizedAddonName,
  getLocalizedColorName,
  getLocalizedPackageName,
  getLocalizedProductName,
  getLocalizedSizeCapacity,
  getLocalizedSizeName
} from '../../lib/i18nHelpers';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onProceedToCheckout: () => void;
  onContinueShopping: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  onProceedToCheckout,
  onContinueShopping
}) => {
  const {
    cart,
    removeFromCart,
    updateQuantity,
    cartSubtotal,
    settings,
    appliedCoupon,
    applyCoupon,
    removeCoupon,
    visibleProducts,
    addToCart,
    language
  } = useStore();
  const isEn = language === 'en';
  const currency = (val: number) => formatCurrencyLabel(val, language);

  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  if (!isOpen) return null;

  // Free delivery calculation
  const freeThreshold = settings.freeDeliveryThreshold ?? 120;
  const remainingForFreeDelivery = Math.max(0, freeThreshold - cartSubtotal);
  const deliveryProgressPercent = Math.min(100, Math.round((cartSubtotal / freeThreshold) * 100));

  // Discount calculation
  let discountAmount = 0;
  if (appliedCoupon) {
    if (appliedCoupon.discountType === 'percentage') {
      discountAmount = Math.round((cartSubtotal * appliedCoupon.discountValue) / 100);
    } else {
      discountAmount = appliedCoupon.discountValue;
    }
  }

  const finalSubtotal = Math.max(0, cartSubtotal - discountAmount);
  const cartProductSavings = roundCurrency(
    cart.reduce((sum, item) => {
      if (item.originalUnitPrice && item.originalUnitPrice > item.unitPrice) {
        return sum + (item.originalUnitPrice - item.unitPrice) * item.quantity;
      }
      return sum;
    }, 0)
  );

  // Complementary Upsell Items (Chocolates, Balloons, Vases not currently in cart)
  const cartProductIds = cart.map((i) => i.product.id);
  const cartComplementaryItems = visibleProducts
    .filter(
      (p) =>
        !cartProductIds.includes(p.id) &&
        p.stock > 0 &&
        (!p.colors || p.colors.length === 0) &&
        (p.category === 'chocolates-treats' || p.category === 'balloons-party' || p.category === 'occasions-gifts')
    )
    .slice(0, 3);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCodeInput.trim() || applyingCoupon) return;
    setApplyingCoupon(true);
    setCouponFeedback(null);
    try {
      const res = await applyCoupon(couponCodeInput);
      setCouponFeedback({
        text: res.message,
        isError: !res.success
      });
      if (res.success) {
        setCouponCodeInput('');
      }
    } finally {
      setApplyingCoupon(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-xs animate-fadeIn">
      <div className={`absolute inset-y-0 ${isEn ? 'right-0' : 'left-0'} max-w-full w-full sm:max-w-md flex`}>
        <div
          className={`w-full bg-white shadow-2xl flex flex-col justify-between ${
            isEn ? 'border-l' : 'border-r'
          } border-[#F8DDE6]`}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-[#F8DDE6] flex items-center justify-between bg-[#FFF9FA]">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-[#AD647D]" />
              <h3 className="text-base font-bold text-[#2D141E]">
                {isEn
                  ? `Shopping Cart (${cart.reduce((s, i) => s + i.quantity, 0)})`
                  : `سلة التسوق (${cart.reduce((s, i) => s + i.quantity, 0)})`}
              </h3>
            </div>
            <button
              onClick={onClose}
              aria-label={isEn ? 'Close cart' : 'إغلاق السلة'}
              className="p-1.5 rounded-full hover:bg-pink-100 text-[#AD647D] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free delivery tracker */}
          <div className="bg-[#FFF0F4] px-5 py-3 border-b border-[#F8DDE6] text-xs">
            {remainingForFreeDelivery > 0 ? (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[#AD647D] font-semibold">
                  <span>
                    {isEn
                      ? `Add ${currency(remainingForFreeDelivery)} more for free Makkah delivery! 🚚`
                      : `أضف ${currency(remainingForFreeDelivery)} للحصول على توصيل مجاني! 🚚`}
                  </span>
                  <span>{deliveryProgressPercent}%</span>
                </div>
                <div className="w-full bg-[#F8DDE6] rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-[#E7A0B4] to-[#AD647D] h-2 rounded-full transition-all duration-500"
                    style={{ width: `${deliveryProgressPercent}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-emerald-700 font-bold">
                <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                <span>
                  {isEn
                    ? 'Congratulations! Your order qualifies for free delivery in Makkah 🎉'
                    : 'تهانينا! طلبيتك مؤهلة للشحن المجاني الفاخر 🎉'}
                </span>
              </div>
            )}
          </div>

          {/* Cart items list */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4 text-gray-500">
                <div className="w-20 h-20 rounded-full bg-[#FFF0F4] flex items-center justify-center border border-[#F8DDE6]">
                  <ShoppingBag className="w-10 h-10 text-[#E7A0B4]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#4A2030]">
                    {isEn ? 'Your cart is currently empty' : 'سلتك فارغة حالياً'}
                  </h4>
                  <p className="text-xs text-gray-400 mt-1">
                    {isEn
                      ? 'Explore our handcrafted satin rose bouquets & luxury gifts'
                      : 'تصفح باقاتنا الفاخرة واختر ما يبهج أحبابك'}
                  </p>
                </div>
                <button
                  onClick={() => {
                    onClose();
                    onContinueShopping();
                  }}
                  className="bg-[#AD647D] text-white text-xs font-bold px-6 py-2.5 rounded-xl hover:bg-[#8C465F] transition cursor-pointer"
                >
                  {isEn ? 'Browse Bouquets' : 'تصفح الباقات الآن'}
                </button>
              </div>
            ) : (
              cart.map((item) => {
                const displayName =
                  item.itemType === 'package' && item.giftPackage
                    ? getLocalizedPackageName(item.giftPackage, language)
                    : getLocalizedProductName(item.product, language);

                return (
                  <div
                    key={item.id}
                    className="p-3 bg-[#FFFDFD] rounded-2xl border border-[#F8DDE6] flex gap-3 shadow-2xs"
                  >
                    {item.product.image ? (
                      <img
                        src={item.product.image}
                        alt={displayName}
                        className="w-20 h-20 rounded-xl object-cover border border-[#F8DDE6] shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-pink-50 border border-[#F8DDE6] shrink-0 flex items-center justify-center text-[#C9A46A]">
                        <Sparkles className="w-6 h-6" />
                      </div>
                    )}

                    <div className="flex-1 flex flex-col justify-between min-w-0">
                      <div>
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-[#2D141E] line-clamp-1">
                              {displayName}
                            </h4>
                            {item.itemType === 'package' && (
                              <span className="inline-block mt-0.5 text-[9px] font-black px-2 py-0.2 rounded-full bg-amber-50 text-[#9B7A43] border border-[#C9A46A]/40">
                                {isEn ? '🎁 Curated Gift Package' : '🎁 بكج منسق متكامل'}
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => removeFromCart(item.id)}
                            className="text-gray-400 hover:text-red-500 transition p-1 cursor-pointer"
                            title={isEn ? 'Remove' : 'حذف'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Package contents summary */}
                        {item.itemType === 'package' && item.giftPackage?.items && item.giftPackage.items.length > 0 && (
                          <div className="text-[10px] text-[#5D2B3D]/80 mt-1 space-y-0.5 bg-[#FFF9FA] p-1.5 rounded-lg border border-pink-100">
                            {item.giftPackage.items.map((pkgIt, idx) => (
                              <div key={idx} className="truncate">
                                • {pkgIt.quantity}× {pkgIt.productName || (isEn ? 'Item' : 'منتج')}
                                {pkgIt.colorName ? ` (${pkgIt.colorName})` : ''}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Chosen Color */}
                        {item.selectedColor && (
                          <div className="text-[10px] text-[#AD647D] mt-0.5 font-medium flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/15 inline-block shrink-0"
                              style={{ backgroundColor: item.selectedColor.hex }}
                            />
                            <span>
                              {isEn ? 'Color: ' : 'اللون: '}
                              {getLocalizedColorName(item.selectedColor, language)}
                            </span>
                          </div>
                        )}

                        {/* Chosen size */}
                        {item.selectedSize && (
                          <div className="text-[10px] text-[#AD647D] mt-0.5 font-medium">
                            {isEn ? 'Size: ' : 'الحجم: '}
                            {getLocalizedSizeName(item.selectedSize, language)}
                            {item.selectedSize.capacity
                              ? ` (${getLocalizedSizeCapacity(item.selectedSize, language)})`
                              : ''}
                          </div>
                        )}

                        {/* Addons */}
                        {item.selectedAddons && item.selectedAddons.length > 0 && (
                          <div className="text-[10px] text-[#C9A46A] mt-0.5">
                            {isEn ? 'Add-ons: ' : 'إضافات: '}
                            {item.selectedAddons
                              .map((a) => getLocalizedAddonName(a, language))
                              .join(isEn ? ', ' : '، ')}
                          </div>
                        )}

                        {/* Gift message preview */}
                        {item.giftCardMessage && (
                          <div className="text-[10px] text-gray-500 bg-[#FFF9FA] p-1.5 rounded-md mt-1 border border-pink-100 italic line-clamp-1 flex items-center gap-1">
                            <Gift className="w-2.5 h-2.5 text-[#AD647D] shrink-0" />
                            <span>"{item.giftCardMessage}"</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-pink-50">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-[#AD647D]">{currency(item.totalPrice)}</span>
                          {item.originalUnitPrice && item.originalUnitPrice > item.unitPrice && (
                            <span className="text-[10px] text-gray-400 line-through">
                              {currency(roundCurrency(item.originalUnitPrice * item.quantity))}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 bg-white border border-[#F8DDE6] rounded-full p-0.5">
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            aria-label={isEn ? 'Decrease quantity' : 'إنقاص الكمية'}
                            className="w-5 h-5 rounded-full bg-[#FFF0F4] text-[#AD647D] hover:bg-[#E7A0B4] hover:text-white flex items-center justify-center text-xs cursor-pointer"
                          >
                            <Minus className="w-2.5 h-2.5" />
                          </button>
                          <span className="w-6 text-center text-xs font-bold">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            aria-label={isEn ? 'Increase quantity' : 'زيادة الكمية'}
                            className="w-5 h-5 rounded-full bg-[#FFF0F4] text-[#AD647D] hover:bg-[#E7A0B4] hover:text-white flex items-center justify-center text-xs cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Checkout Summary */}
          {cart.length > 0 && (
            <div className="p-4 sm:p-5 border-t border-[#F8DDE6] bg-[#FFF9FA] space-y-3">
              {/* Complementary Upsell Carousel */}
              {cartComplementaryItems.length > 0 && (
                <div className="p-3 bg-white border border-[#F8DDE6] rounded-2xl space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-bold text-[#AD647D]">
                    <span className="flex items-center gap-1.5">
                      <Gift className="w-3.5 h-3.5 text-[#C9A46A]" />
                      <span>{isEn ? 'Complete your gift with extras:' : 'أكمل هديتك بلمسات إضافية:'}</span>
                    </span>
                    <span className="text-[10px] text-gray-400 font-normal">
                      {isEn ? 'Chocolates & Balloons' : 'شوكولاتة وبالونات'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {cartComplementaryItems.map((comp) => {
                      const compDisc = resolveProductDiscount(comp);
                      const compName = getLocalizedProductName(comp, language);
                      return (
                        <div
                          key={comp.id}
                          className="min-w-[160px] max-w-[160px] bg-[#FFF9FA] border border-pink-100 rounded-xl p-2 flex flex-col justify-between shrink-0"
                        >
                          <div className="flex items-center gap-2 mb-1.5">
                            {comp.image ? (
                              <img
                                src={comp.image}
                                alt={compName}
                                className="w-9 h-9 rounded-lg object-cover border border-pink-100 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-pink-50 border border-pink-100 shrink-0 flex items-center justify-center text-[#C9A46A]">
                                <Sparkles className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h6 className="text-[10px] font-bold text-[#2D141E] truncate">{compName}</h6>
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className="text-[10px] font-black text-[#AD647D]">
                                  {currency(compDisc.currentPrice)}
                                </span>
                                {compDisc.hasDiscount && compDisc.originalPrice !== null && (
                                  <span className="text-[9px] text-gray-400 line-through">
                                    {currency(compDisc.originalPrice)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => addToCart(comp, 1)}
                            className="w-full py-1 px-2 rounded-lg bg-white border border-[#F8DDE6] hover:bg-[#AD647D] hover:text-white text-[#AD647D] text-[10px] font-bold transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            <span>{isEn ? 'Add to Cart' : 'إضافة للسلة'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Coupon Input */}
              <div>
                {appliedCoupon ? (
                  <div className="flex items-center justify-between p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {isEn ? 'Active code: ' : 'كود مفعّل: '}
                        <strong>{appliedCoupon.code}</strong> (
                        {isEn ? 'Save ' : 'خصم '}
                        {appliedCoupon.discountType === 'percentage'
                          ? `${appliedCoupon.discountValue}%`
                          : currency(appliedCoupon.discountValue)}
                        )
                      </span>
                    </div>
                    <button
                      onClick={removeCoupon}
                      className="text-red-500 text-[11px] font-bold hover:underline cursor-pointer"
                    >
                      {isEn ? 'Remove' : 'إلغاء'}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <input
                      type="text"
                      placeholder={isEn ? 'Promo code (e.g. FATEN10)' : 'كود الخصم (جرب FATEN10 أو WELCOME)'}
                      value={couponCodeInput}
                      onChange={(e) => setCouponCodeInput(e.target.value)}
                      className="flex-1 bg-white border border-[#F8DDE6] rounded-xl px-3 py-2 text-xs uppercase placeholder-gray-400 focus:outline-hidden focus:border-[#E7A0B4]"
                    />
                    <button
                      type="submit"
                      disabled={applyingCoupon}
                      className="bg-[#AD647D] hover:bg-[#8C465F] disabled:opacity-50 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer"
                    >
                      {applyingCoupon
                        ? isEn
                          ? 'Checking...'
                          : 'جاري التحقق...'
                        : isEn
                        ? 'Apply'
                        : 'تطبيق'}
                    </button>
                  </form>
                )}

                {couponFeedback && (
                  <div className={`text-[11px] mt-1 font-semibold ${couponFeedback.isError ? 'text-red-500' : 'text-emerald-600'}`}>
                    {couponFeedback.text}
                  </div>
                )}
              </div>

              {/* Price Breakdown */}
              <div className="space-y-1.5 text-xs text-[#5D2B3D] pt-1">
                <div className="flex justify-between">
                  <span>{isEn ? 'Subtotal:' : 'المجموع الفرعي:'}</span>
                  <span className="font-bold">{currency(cartSubtotal)}</span>
                </div>
                {cartProductSavings > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>{isEn ? 'Store offer savings:' : 'وفّرتِ من عروض المتجر:'}</span>
                    <span>{currency(cartProductSavings)}</span>
                  </div>
                )}
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <span>{isEn ? 'Coupon discount:' : 'خصم الكوبون:'}</span>
                    <span className="font-bold">-{currency(discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>{isEn ? 'Delivery fee:' : 'رسوم التوصيل:'}</span>
                  <span className="font-medium text-gray-500">
                    {remainingForFreeDelivery === 0
                      ? isEn
                        ? 'Free 🎁'
                        : 'مجاناً 🎁'
                      : isEn
                      ? 'Calculated at checkout'
                      : 'تحسب في صفحة الدفع'}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-black text-[#2D141E] pt-2 border-t border-[#F8DDE6]">
                  <span>{isEn ? 'Estimated Total:' : 'الإجمالي التقديري:'}</span>
                  <span className="text-base text-[#AD647D]">{currency(finalSubtotal)}</span>
                </div>
              </div>

              {/* Checkout Button */}
              <button
                onClick={() => {
                  onClose();
                  onProceedToCheckout();
                }}
                className="w-full py-3.5 bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#AD647D] text-white font-bold text-xs rounded-2xl shadow-md hover:brightness-105 active:scale-98 transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{isEn ? 'Proceed to Checkout' : 'متابعة إتمام الطلب'}</span>
                {isEn ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
