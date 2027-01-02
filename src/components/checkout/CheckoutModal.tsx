import React, { useState } from 'react';
import confetti from 'canvas-confetti';
import {
  X,
  Check,
  Truck,
  Clock,
  Gift,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Printer,
  Phone,
  Eye,
  AlertCircle,
  MapPin
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { GoogleCustomerReviews } from './GoogleCustomerReviews';
import { AppLanguage, CustomerAddress, PaymentMethod, Order } from '../../types';
import { roundCurrency } from '../../lib/discountUtils';
import { getMakkahDeliveryRange, validateAndFormatSaudiPhone } from '../../lib/dateUtils';
import { formatCustomerAddressLine, sanitizeCustomerAddresses } from '../../lib/authHelpers';
import { formatCurrencyLabel, getLocalizedPackageName, getLocalizedProductName } from '../../lib/i18nHelpers';
import { trackGAEvent } from '../../lib/gaEvents';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderCompleted: (order: Order) => void;
}

const MAKKAH_ZONE_LABELS_EN: Record<string, string> = {
  'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)': 'Makkah Al-Mukarramah - Al-Hamra (Main Hub)',
  'مكة المكرمة - حي الحمراء وأم الجود': 'Makkah Al-Mukarramah - Al-Hamra & Umm Al-Joud',
  'مكة المكرمة - الرصيفة والزهراء': 'Makkah Al-Mukarramah - Al-Rusaifah & Al-Zahra',
  'مكة المكرمة - العوالي والنسيم': 'Makkah Al-Mukarramah - Al-Awali & Al-Naseem',
  'مكة المكرمة - العزيزية والجامعة': 'Makkah Al-Mukarramah - Al-Aziziyah & Al-Jamiah',
  'مكة المكرمة - الشوقية والكعكية': 'Makkah Al-Mukarramah - Al-Shawqiyah & Al-Kakiyah',
  'مكة المكرمة - بطحاء قريش والهجرة': 'Makkah Al-Mukarramah - Batha Quraish & Al-Hijrah',
  'مكة المكرمة - الشرائع والخضراء': 'Makkah Al-Mukarramah - Al-Sharaye & Al-Khadra',
  'مكة المكرمة - النوارية والعمرة': 'Makkah Al-Mukarramah - Al-Nawariyah & Al-Umrah',
  'مكة المكرمة - الزاهر والعتيبية': 'Makkah Al-Mukarramah - Al-Zahir & Al-Otaibiyah',
  'مكة المكرمة - التنعيم والشهداء': 'Makkah Al-Mukarramah - Al-Taneem & Al-Shuhada',
  'مكة المكرمة - المنطقة المركزية والحرم': 'Makkah Al-Mukarramah - Central Area & Al-Haram',
  'مكة المكرمة - جميع الأحياء الأخرى': 'Makkah Al-Mukarramah - All other districts'
};

const TIME_SLOTS = [
  { value: 'صباحي (9:00 ص - 1:00 م)', labelEn: 'Morning (9:00 AM - 1:00 PM)' },
  { value: 'مسائي (4:00 م - 8:00 م)', labelEn: 'Evening (4:00 PM - 8:00 PM)' },
  { value: 'ليلي (8:00 م - 11:30 م)', labelEn: 'Night (8:00 PM - 11:30 PM)' }
];

function getZoneDisplayName(canonicalName: string, language: AppLanguage): string {
  if (language !== 'en') return canonicalName;
  if (MAKKAH_ZONE_LABELS_EN[canonicalName]) return MAKKAH_ZONE_LABELS_EN[canonicalName];
  return canonicalName.replace(/مكة المكرمة/g, 'Makkah Al-Mukarramah').replace(/مكة/g, 'Makkah');
}

function getTimeSlotDisplay(canonicalValue: string, language: AppLanguage): string {
  if (language !== 'en') return canonicalValue;
  return TIME_SLOTS.find((s) => s.value === canonicalValue)?.labelEn || canonicalValue;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = (props) =>
  props.isOpen ? <CheckoutModalContent {...props} /> : null;

const CheckoutModalContent: React.FC<CheckoutModalProps> = ({
  onClose,
  onOrderCompleted
}) => {
  const {
    cart,
    cartSubtotal,
    settings,
    appliedCoupon,
    currentUser,
    userProfile,
    updateUserProfile,
    visibleProducts,
    visiblePackages,
    createOrder,
    language
  } = useStore();
  const isEn = language === 'en';
  const currency = (val: number) => formatCurrencyLabel(val, language);

  const savedAddresses: CustomerAddress[] = Array.isArray(userProfile?.addresses)
    ? userProfile.addresses
    : [];
  const defaultSavedAddress = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];

  // Checkout Form State
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // GA4: checkout started (fires once when the checkout modal opens)
  const beginCheckoutSentRef = React.useRef(false);
  React.useEffect(() => {
    if (beginCheckoutSentRef.current || cart.length === 0) return;
    beginCheckoutSentRef.current = true;
    trackGAEvent('begin_checkout', {
      currency: 'SAR',
      value: cartSubtotal,
      coupon: appliedCoupon?.code,
      items: cart.map((item) => ({
        item_id: item.itemType === 'package' ? item.giftPackage?.id || item.product.id : item.product.id,
        item_name: item.product.name,
        price: item.unitPrice,
        quantity: item.quantity
      }))
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightSubmitRef = React.useRef(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Customer info (auto-filled from saved profile when signed in)
  const [customerName, setCustomerName] = useState(userProfile?.displayName || currentUser?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState(userProfile?.phone || '');
  const [customerEmail, setCustomerEmail] = useState(currentUser?.email || userProfile?.email || '');
  const [marketingOptIn, setMarketingOptIn] = useState(Boolean(userProfile?.marketingOptIn));

  const [fulfillmentMethod, setFulfillmentMethod] = useState<'delivery' | 'pickup'>('delivery');
  const isPickup = fulfillmentMethod === 'pickup';

  // Delivery & Gift (OFF by default on every new order)
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [surpriseRecipient, setSurpriseRecipient] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string>(defaultSavedAddress?.id || '');
  const [saveAddressToAccount, setSaveAddressToAccount] = useState(false);
  const [newAddressLabel, setNewAddressLabel] = useState('');
  const checkoutSessionIdRef = React.useRef<string>(
    `order_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`
  );

  // Address in Makkah (Canonical Arabic values satisfy firestore.rules `matches('.*مكة.*')`)
  const makkahFallbackCities = [
    { name: 'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)', fee: 20, active: true },
    { name: 'مكة المكرمة - حي الحمراء وأم الجود', fee: 20, active: true },
    { name: 'مكة المكرمة - الرصيفة والزهراء', fee: 20, active: true },
    { name: 'مكة المكرمة - العوالي والنسيم', fee: 20, active: true },
    { name: 'مكة المكرمة - العزيزية والجامعة', fee: 20, active: true },
    { name: 'مكة المكرمة - الشوقية والكعكية', fee: 20, active: true },
    { name: 'مكة المكرمة - بطحاء قريش والهجرة', fee: 20, active: true },
    { name: 'مكة المكرمة - الشرائع والخضراء', fee: 20, active: true },
    { name: 'مكة المكرمة - النوارية والعمرة', fee: 20, active: true },
    { name: 'مكة المكرمة - الزاهر والعتيبية', fee: 20, active: true },
    { name: 'مكة المكرمة - التنعيم والشهداء', fee: 20, active: true },
    { name: 'مكة المكرمة - المنطقة المركزية والحرم', fee: 20, active: true },
    { name: 'مكة المكرمة - جميع الأحياء الأخرى', fee: 20, active: true }
  ];

  const activeCities =
    settings.cities && settings.cities.length > 0
      ? settings.cities.filter((c) => c.active && c.name.includes('مكة'))
      : makkahFallbackCities;

  const defaultCityChoice =
    defaultSavedAddress?.city && defaultSavedAddress.city.includes('مكة')
      ? defaultSavedAddress.city
      : activeCities.find((c) => c.name.includes('الحمراء'))?.name ||
        activeCities[0]?.name ||
        'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)';
  const [deliveryCity, setDeliveryCity] = useState(defaultCityChoice);
  const [deliveryDistrict, setDeliveryDistrict] = useState(
    defaultSavedAddress?.district || userProfile?.district || 'حي الحمراء'
  );
  const [deliveryAddress, setDeliveryAddress] = useState(
    defaultSavedAddress ? formatCustomerAddressLine(defaultSavedAddress) : userProfile?.defaultAddress || ''
  );

  // Auto-fill missing fields if userProfile finishes loading after checkout opens
  React.useEffect(() => {
    if (!userProfile && !currentUser) return;
    if (!customerName && (userProfile?.displayName || currentUser?.displayName)) {
      setCustomerName(userProfile?.displayName || currentUser?.displayName || '');
    }
    if (!customerPhone && userProfile?.phone) {
      setCustomerPhone(userProfile.phone);
    }
    if (!customerEmail && (currentUser?.email || userProfile?.email)) {
      setCustomerEmail(currentUser?.email || userProfile?.email || '');
    }
    if (!selectedAddressId && defaultSavedAddress) {
      setSelectedAddressId(defaultSavedAddress.id);
      if (defaultSavedAddress.city.includes('مكة')) setDeliveryCity(defaultSavedAddress.city);
      if (defaultSavedAddress.district) setDeliveryDistrict(defaultSavedAddress.district);
      if (!deliveryAddress) setDeliveryAddress(formatCustomerAddressLine(defaultSavedAddress));
    } else if (!deliveryAddress && userProfile?.defaultAddress) {
      if (userProfile.district) setDeliveryDistrict(userProfile.district);
      setDeliveryAddress(userProfile.defaultAddress);
    }
  }, [userProfile, currentUser]);

  const handleApplySavedAddress = (addr: CustomerAddress) => {
    setSelectedAddressId(addr.id);
    if (addr.city.includes('مكة')) setDeliveryCity(addr.city);
    setDeliveryDistrict(addr.district);
    setDeliveryAddress(formatCustomerAddressLine(addr));
    setSaveAddressToAccount(false);
    setErrorMessage(null);
  };

  // Date & Time (Delivery & Receipt within 2 to 5 days in Makkah timezone Asia/Riyadh)
  const makkahRange = React.useMemo(() => getMakkahDeliveryRange(), []);
  const minDeliveryDate = makkahRange.minDateStr;
  const maxDeliveryDate = makkahRange.maxDateStr;
  const allowedDeliveryDates = makkahRange.allowedDates;

  const [deliveryDate, setDeliveryDate] = useState(minDeliveryDate);
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState('مسائي (4:00 م - 8:00 م)');

  // Gift Card
  const [giftCardMessage, setGiftCardMessage] = useState('');
  const [giftSenderName, setGiftSenderName] = useState('');

  // Payment: Cash on Delivery ONLY
  const [paymentMethod] = useState<PaymentMethod>('cod');

  // Calculations
  const selectedCityObj = activeCities.find((c) => c.name === deliveryCity);
  const rawDeliveryFee = selectedCityObj?.fee ?? settings.deliveryFeeDefault ?? 20;

  let discountAmount = 0;
  if (appliedCoupon) {
    if (appliedCoupon.discountType === 'percentage') {
      discountAmount = Math.round((cartSubtotal * appliedCoupon.discountValue) / 100);
    } else {
      discountAmount = appliedCoupon.discountValue;
    }
  }

  const netProductsAmount = Math.max(0, cartSubtotal - discountAmount);
  const isFreeDelivery = netProductsAmount >= (settings.freeDeliveryThreshold ?? 120);
  const deliveryFee = isPickup || isFreeDelivery ? 0 : rawDeliveryFee;

  // Saudi 15% VAT included in gross price: extracted as Gross * 15 / 115
  const tax = Math.round(((netProductsAmount * 15) / 115) * 100) / 100;
  const total = netProductsAmount + deliveryFee;
  const checkoutProductSavings = roundCurrency(
    cart.reduce((sum, item) => {
      if (item.originalUnitPrice && item.originalUnitPrice > item.unitPrice) {
        return sum + (item.originalUnitPrice - item.unitPrice) * item.quantity;
      }
      return sum;
    }, 0)
  );

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (step === 1) {
      if (!customerName.trim() || !customerPhone.trim()) {
        setErrorMessage(
          isEn
            ? 'Please enter your name and mobile number to continue.'
            : 'يرجى إدخال اسمك ورقم الجوال للمتابعة'
        );
        return;
      }
      const phoneCheck = validateAndFormatSaudiPhone(customerPhone);
      if (!phoneCheck.isValid) {
        setErrorMessage(
          isEn
            ? 'Please enter a valid Saudi mobile number starting with 05.'
            : phoneCheck.error || 'يرجى إدخال رقم جوال سعودي صحيح يبدأ بـ 05'
        );
        return;
      }
      setCustomerPhone(phoneCheck.formatted);
      setStep(2);
    } else if (step === 2) {
      if (isGift) {
        if (!recipientName.trim() || recipientName.trim().length < 2) {
          setErrorMessage(
            isEn ? 'Please enter the gift recipient name.' : 'يرجى إدخال اسم مستلم الهدية.'
          );
          return;
        }
        const recPhoneCheck = validateAndFormatSaudiPhone(recipientPhone);
        if (!recPhoneCheck.isValid) {
          setErrorMessage(
            isEn
              ? 'Please enter a valid Saudi mobile number for the recipient.'
              : recPhoneCheck.error || 'يرجى إدخال رقم جوال سعودي صحيح للمستلم يبدأ بـ 05.'
          );
          return;
        }
        setRecipientPhone(recPhoneCheck.formatted);
      }

      const effectiveAddressForCheck = isGift && recipientAddress.trim() ? recipientAddress : deliveryAddress;
      if (!isPickup && (!deliveryDistrict.trim() || !effectiveAddressForCheck.trim())) {
        setErrorMessage(
          isEn
            ? 'Please enter your district and detailed address inside Makkah Al-Mukarramah.'
            : 'يرجى إدخال الحي والعنوان التفصيلي للتوصيل داخل مكة المكرمة'
        );
        return;
      }
      const forbiddenCities = [
        'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
        'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
        'jeddah', 'riyadh', 'dammam', 'taif', 'khobar', 'madinah', 'medina'
      ];
      const textToCheck = `${deliveryCity} ${deliveryDistrict} ${effectiveAddressForCheck}`.toLowerCase();
      if (!isPickup && (forbiddenCities.some((c) => textToCheck.includes(c)) || !deliveryCity.includes('مكة'))) {
        setErrorMessage(
          isEn
            ? 'Sorry, delivery is available exclusively within Makkah Al-Mukarramah districts.'
            : 'عذراً، خدمة التوصيل متاحة حصرياً لجميع أحياء مكة المكرمة دون استثناء. لا نقبل طلبات خارج مكة.'
        );
        return;
      }
      setStep(3);
    }
  };

  const handleSubmitOrder = async () => {
    if (isSubmitting || inFlightSubmitRef.current) return;
    setErrorMessage(null);

    if (cart.length === 0) {
      setErrorMessage(isEn ? 'Your shopping cart is currently empty.' : 'سلة المشتريات فارغة حالياً.');
      return;
    }

    for (const item of cart) {
      if (item.itemType === 'package') {
        const pkgId = item.giftPackage?.id || item.product.id;
        const livePkg = visiblePackages.find((p) => p.id === pkgId);
        if (!livePkg || !livePkg.isActive) {
          setErrorMessage(
            isEn
              ? `Sorry, the package "${getLocalizedPackageName(item.giftPackage || item.product, language)}" is no longer available.`
              : `عذراً، الباقة "${item.product.name}" لم تعد متاحة حالياً في المتجر.`
          );
          return;
        }
      } else {
        const liveProd = visibleProducts.find((p) => p.id === item.product.id);
        if (!liveProd || liveProd.isActive === false) {
          setErrorMessage(
            isEn
              ? `Sorry, "${getLocalizedProductName(item.product, language)}" is no longer available.`
              : `عذراً، المنتج "${item.product.name}" لم يعد متاحاً حالياً في المتجر.`
          );
          return;
        }
        if (item.selectedColor) {
          const liveColor = (liveProd.colors || []).find(
            (c) => c.id === item.selectedColor?.id && c.isActive !== false
          );
          if (!liveColor || liveColor.stock < item.quantity) {
            setErrorMessage(
              isEn
                ? `Sorry, the selected color stock for "${getLocalizedProductName(liveProd, language)}" is insufficient.`
                : `عذراً، الكمية المتوفرة من "${liveProd.name} (${item.selectedColor.name})" لا تكفي لإتمام الطلب.`
            );
            return;
          }
        } else if (liveProd.stock < item.quantity) {
          setErrorMessage(
            isEn
              ? `Sorry, insufficient stock for "${getLocalizedProductName(liveProd, language)}" (Available: ${liveProd.stock}).`
              : `عذراً، الكمية المطلوبة من "${liveProd.name}" غير متوفرة حالياً (المتاح: ${liveProd.stock}).`
          );
          return;
        }
      }
    }

    const minAmount = settings.minOrderAmount ?? 20;
    if (netProductsAmount < minAmount) {
      setErrorMessage(
        isEn
          ? `Minimum order amount after discount is ${currency(minAmount)}.`
          : `الحد الأدنى لقيمة المنتجات بعد الخصم هو ${minAmount} ر.س.`
      );
      return;
    }

    const effectiveDeliveryAddress = isPickup
      ? 'الاستلام من المتجر — حي الحمراء، مكة المكرمة'
      : isGift && recipientAddress.trim()
        ? recipientAddress.trim()
        : deliveryAddress.trim();
    const forbiddenCities = [
      'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
      'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
      'jeddah', 'riyadh', 'dammam', 'taif', 'khobar', 'madinah', 'medina'
    ];
    const textToCheck = `${deliveryCity} ${deliveryDistrict} ${effectiveDeliveryAddress}`.toLowerCase();
    if (!isPickup && (forbiddenCities.some((c) => textToCheck.includes(c)) || !deliveryCity.includes('مكة'))) {
      setErrorMessage(
        isEn
          ? 'Sorry, delivery is available exclusively inside Makkah Al-Mukarramah.'
          : 'عذراً، خدمة التوصيل متاحة حصرياً داخل أحياء مكة المكرمة فقط.'
      );
      return;
    }

    inFlightSubmitRef.current = true;
    setIsSubmitting(true);
    try {
      const orderItems = cart.map((item) => ({
        itemType: item.itemType || 'product',
        productId: item.itemType === 'package' ? item.giftPackage?.id || item.product.id : item.product.id,
        ...(item.itemType === 'package' ? { packageId: item.giftPackage?.id || item.product.id } : {}),
        name: item.product.name,
        image: item.product.image,
        unitPrice: item.unitPrice,
        ...(item.originalUnitPrice && item.originalUnitPrice > item.unitPrice
          ? { originalPrice: item.originalUnitPrice }
          : {}),
        quantity: item.quantity,
        ...(item.selectedSize ? { selectedSize: item.selectedSize } : {}),
        ...(item.selectedColor ? { selectedColor: item.selectedColor } : {}),
        selectedAddons: item.selectedAddons,
        itemTotal: item.totalPrice
      }));

      // Canonical Arabic deliveryCity is always guaranteed to include "مكة"
      const canonicalDeliveryCity = isPickup
        ? 'مكة المكرمة - حي الحمراء (الاستلام من المتجر)'
        : deliveryCity.includes('مكة')
          ? deliveryCity
          : 'مكة المكرمة';
      const canonicalDistrict = isPickup ? 'حي الحمراء' : deliveryDistrict;
      const chosenSavedAddr =
        !isGift && selectedAddressId
          ? savedAddresses.find((a) => a.id === selectedAddressId)
          : undefined;
      const addressSnapshot: Partial<CustomerAddress> = chosenSavedAddr
        ? { ...chosenSavedAddr, city: canonicalDeliveryCity, district: deliveryDistrict }
        : {
            city: canonicalDeliveryCity,
            district: canonicalDistrict,
            street: effectiveDeliveryAddress
          };

      const newOrder = await createOrder(
        {
          userId: currentUser?.uid,
          customerName,
          customerPhone,
          customerEmail,
          isGift,
          recipientName: isGift ? recipientName.trim() : customerName.trim(),
          recipientPhone: isGift ? recipientPhone.trim() : customerPhone.trim(),
          ...(isGift && recipientAddress.trim() ? { recipientAddress: recipientAddress.trim() } : {}),
          surpriseRecipient: isGift ? surpriseRecipient : false,
          fulfillmentMethod,
          deliveryCity: canonicalDeliveryCity,
          deliveryDistrict: canonicalDistrict,
          deliveryAddress: effectiveDeliveryAddress,
          deliveryAddressSnapshot: addressSnapshot,
          deliveryDate,
          deliveryTimeSlot,
          giftCardMessage: giftCardMessage.trim() || undefined,
          giftSenderName: isGift && !surpriseRecipient ? giftSenderName.trim() || undefined : undefined,
          items: orderItems,
          subtotal: cartSubtotal,
          deliveryFee,
          discountAmount,
          couponCode: appliedCoupon?.code,
          tax,
          total,
          status: paymentMethod === 'cod' ? 'new' : 'paid',
          paymentMethod,
          paymentStatus: paymentMethod === 'cod' ? 'unpaid' : 'paid',
          notes: [
            isPickup ? 'استلام من المتجر — حي الحمراء، مكة المكرمة (العميلة ستأتي بنفسها، دون رسوم توصيل)' : '',
            isGift && surpriseRecipient
              ? 'ملاحظة للإدارة والمندوب: مفاجأة - عدم إظهار اسم المرسل للمستلم'
              : ''
          ]
            .filter(Boolean)
            .join(' | ') || undefined
        },
        checkoutSessionIdRef.current
      );

      setCompletedOrder(newOrder);
      onOrderCompleted(newOrder);

      // GA4: completed purchase (cash on delivery order confirmed)
      trackGAEvent('purchase', {
        transaction_id: newOrder.orderNumber,
        currency: 'SAR',
        value: total,
        shipping: deliveryFee,
        coupon: appliedCoupon?.code,
        items: orderItems.map((item) => ({
          item_id: item.productId,
          item_name: item.name,
          price: item.unitPrice,
          quantity: item.quantity
        }))
      });

      // Optional non-blocking save of a new address to the customer's account (never for gift recipients)
      if (currentUser && !isPickup && !isGift && saveAddressToAccount && deliveryAddress.trim()) {
        const newEntry: CustomerAddress = {
          id: `addr_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
          label: newAddressLabel.trim() || (isEn ? 'Saved Address' : 'عنوان جديد'),
          city: canonicalDeliveryCity,
          district: deliveryDistrict.trim(),
          street: deliveryAddress.trim(),
          buildingNumber: '-',
          isDefault: savedAddresses.length === 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        const updatedList = sanitizeCustomerAddresses([...savedAddresses, newEntry]);
        void updateUserProfile({
          addresses: updatedList,
          ...(savedAddresses.length === 0
            ? { district: newEntry.district, defaultAddress: deliveryAddress.trim() }
            : {})
        }).catch(() => {});
      }

      if (marketingOptIn && currentUser && customerEmail.trim()) {
        currentUser
          .getIdToken()
          .then((idToken) =>
            fetch('/api/email/preferences', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({
                marketingOptIn: true,
                email: customerEmail.trim(),
                language
              })
            })
          )
          .catch(() => {});
      }

      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 }
        });
      } catch {}
    } catch (error: any) {
      console.error('Order submission failed:', error);
      setErrorMessage(
        error?.message ||
          (isEn
            ? 'An error occurred while saving your order. Please try again.'
            : 'حدث خطأ أثناء حفظ الطلب. يرجى المحاولة مرة أخرى.')
      );
    } finally {
      inFlightSubmitRef.current = false;
      setIsSubmitting(false);
    }
  };

  const quickDistricts = [
    { name: 'حي الحمراء', labelEn: 'Al-Hamra', zone: 'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)', badgeAr: '🌸 رئيسي', badgeEn: '🌸 Main' },
    { name: 'أم الجود', labelEn: 'Umm Al-Joud', zone: 'مكة المكرمة - حي الحمراء وأم الجود' },
    { name: 'الرصيفة', labelEn: 'Al-Rusaifah', zone: 'مكة المكرمة - الرصيفة والزهراء' },
    { name: 'الزهراء', labelEn: 'Al-Zahra', zone: 'مكة المكرمة - الرصيفة والزهراء' },
    { name: 'العوالي', labelEn: 'Al-Awali', zone: 'مكة المكرمة - العوالي والنسيم' },
    { name: 'الشوقية', labelEn: 'Al-Shawqiyah', zone: 'مكة المكرمة - الشوقية والكعكية' },
    { name: 'العزيزية', labelEn: 'Al-Aziziyah', zone: 'مكة المكرمة - العزيزية والجامعة' },
    { name: 'بطحاء قريش', labelEn: 'Batha Quraish', zone: 'مكة المكرمة - بطحاء قريش والهجرة' },
    { name: 'الشرائع', labelEn: 'Al-Sharaye', zone: 'مكة المكرمة - الشرائع والخضراء' }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-[#F8DDE6] overflow-hidden my-4 max-h-[92vh] flex flex-col justify-between">
        {/* Top Header */}
        <div className="p-4 sm:p-5 border-b border-[#F8DDE6] bg-[#FFF9FA] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl">🌸</span>
            <div>
              <h3 className="text-base font-bold text-[#2D141E]">
                {completedOrder
                  ? isEn
                    ? 'Order Confirmed Successfully!'
                    : 'تم تأكيد طلبك بنجاح!'
                  : isEn
                  ? 'Checkout & Luxury Delivery'
                  : 'إتمام الطلب والتوصيل الفاخر'}
              </h3>
              <p className="text-[11px] text-[#AD647D]">
                {isEn ? 'Flora Faten • Makkah Al-Mukarramah' : 'Flora Faten | فلورا فاتن'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={isEn ? 'Close checkout' : 'إغلاق'}
            className="p-1.5 rounded-full hover:bg-pink-100 text-[#AD647D] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Bar */}
        {!completedOrder && (
          <div className="px-3 sm:px-6 py-2.5 sm:py-3 bg-[#FFFDFD] border-b border-[#F8DDE6] flex items-center justify-between text-[11px] sm:text-xs overflow-x-auto no-scrollbar">
            <div className={`flex items-center gap-1 sm:gap-1.5 font-bold shrink-0 ${step >= 1 ? 'text-[#AD647D]' : 'text-gray-400'}`}>
              <span className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[9px] sm:text-[10px] ${step >= 1 ? 'bg-[#AD647D] text-white' : 'bg-gray-200'}`}>1</span>
              <span>{isEn ? 'Details' : 'بياناتك'}</span>
            </div>
            <div className="w-4 sm:w-8 h-0.5 bg-[#F8DDE6] shrink-0" />
            <div className={`flex items-center gap-1 sm:gap-1.5 font-bold shrink-0 ${step >= 2 ? 'text-[#AD647D]' : 'text-gray-400'}`}>
              <span className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[9px] sm:text-[10px] ${step >= 2 ? 'bg-[#AD647D] text-white' : 'bg-gray-200'}`}>2</span>
              <span>{isEn ? 'Delivery & Gift' : 'التوصيل والإهداء'}</span>
            </div>
            <div className="w-4 sm:w-8 h-0.5 bg-[#F8DDE6] shrink-0" />
            <div className={`flex items-center gap-1 sm:gap-1.5 font-bold shrink-0 ${step >= 3 ? 'text-[#AD647D]' : 'text-gray-400'}`}>
              <span className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[9px] sm:text-[10px] ${step >= 3 ? 'bg-[#AD647D] text-white' : 'bg-gray-200'}`}>3</span>
              <span>{isEn ? 'Confirm & Pay' : 'الدفع'}</span>
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          {completedOrder ? (
            <div className="text-center py-6 space-y-5 animate-fadeIn">
              <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-md">
                <Check className="w-10 h-10 stroke-[3]" />
              </div>

              <div>
                <span className="text-xs font-bold text-[#C9A46A] tracking-wider uppercase">
                  {isEn ? 'Thank you for choosing Flora Faten' : 'شكراً لاختيارك فلورا فاتن'}
                </span>
                <h3 className="text-2xl font-black text-[#2D141E] font-serif-lux mt-1">
                  {isEn
                    ? 'Your order has been received & our florists are preparing it! 💐'
                    : 'تم استلام طلبك وبدأ فريقنا بالتجهيز! 💐'}
                </h3>
                <div className="inline-block bg-[#FFF0F4] border border-[#F8DDE6] px-4 py-1.5 rounded-full mt-3 text-xs font-bold text-[#AD647D]">
                  {isEn ? 'Order Number: ' : 'رقم الطلب: '}
                  <span className="font-mono text-sm">{completedOrder.orderNumber}</span>
                </div>
              </div>

              {/* Order Info Card */}
              <div className={`bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 text-xs ${isEn ? 'text-left' : 'text-right'} space-y-2.5 max-w-md mx-auto`}>
                <div className="flex justify-between border-b border-pink-100 pb-2">
                  <span className="text-gray-500">{isEn ? 'Customer:' : 'اسم العميل:'}</span>
                  <span className="font-bold text-[#2D141E]">{completedOrder.customerName}</span>
                </div>
                <div className="flex justify-between border-b border-pink-100 pb-2">
                  <span className="text-gray-500">{isEn ? 'Fulfillment:' : 'طريقة الاستلام:'}</span>
                  <span className="font-bold text-[#2D141E]">
                    {completedOrder.fulfillmentMethod === 'pickup'
                      ? isEn
                        ? 'Store pickup — Al-Hamra, Makkah (no delivery fee)'
                        : 'الاستلام من المتجر — حي الحمراء، مكة المكرمة (دون رسوم توصيل)'
                      : `${getZoneDisplayName(completedOrder.deliveryCity, language)} - ${completedOrder.deliveryDistrict}`}
                  </span>
                </div>
                <div className="flex justify-between border-b border-pink-100 pb-2">
                  <span className="text-gray-500">{isEn ? 'Scheduled Date:' : 'موعد التسليم:'}</span>
                  <span className="font-bold text-[#AD647D]">
                    {completedOrder.deliveryDate} ({getTimeSlotDisplay(completedOrder.deliveryTimeSlot, language)})
                  </span>
                </div>
                <div className="flex justify-between border-b border-pink-100 pb-2">
                  <span className="text-gray-500">{isEn ? 'Payment Method:' : 'طريقة الدفع:'}</span>
                  <span className="font-bold text-emerald-700">
                    {isEn ? 'Cash on Delivery (COD)' : 'الدفع عند الاستلام'}
                  </span>
                </div>
                <div className="flex justify-between pt-1 text-sm font-black text-[#AD647D]">
                  <span>{isEn ? 'Total Amount:' : 'المبلغ الإجمالي:'}</span>
                  <span>{currency(completedOrder.total)}</span>
                </div>
              </div>

              <GoogleCustomerReviews key={completedOrder.id} order={completedOrder} isEn={isEn} />

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 justify-center pt-3 max-w-md mx-auto">
                <button
                  onClick={() => window.print()}
                  className="py-2.5 px-4 bg-white border border-[#F8DDE6] text-[#AD647D] rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-[#FFF0F4] transition cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>{isEn ? 'Print Receipt' : 'طباعة إيصال الفاتورة'}</span>
                </button>

                <a
                  href={`https://wa.me/${settings.whatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    isEn
                      ? `Hello Flora Faten, I would like to inquire about my order: ${completedOrder.orderNumber}`
                      : `مرحباً فلورا فاتن، أود الاستفسار عن طلبي رقم: ${completedOrder.orderNumber}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-4 bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-700 transition"
                >
                  <Phone className="w-4 h-4" />
                  <span>{isEn ? 'Follow Up on WhatsApp' : 'متابعة الطلب عبر الواتساب'}</span>
                </a>
              </div>

              <div>
                <button onClick={onClose} className="text-xs text-gray-500 hover:text-[#AD647D] underline cursor-pointer">
                  {isEn ? 'Return to Boutique' : 'العودة للمتجر ومتابعة التسوق'}
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* In-UI Error Banner */}
              {errorMessage && (
                <div className="mb-4 bg-[#FFF0F3] border border-[#F8DDE6] text-[#A63A50] px-4 py-3 rounded-2xl text-xs flex items-center justify-between gap-2 animate-fadeIn shadow-xs">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-[#A63A50] shrink-0" />
                    <span className="font-semibold">{errorMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setErrorMessage(null)}
                    className="text-[#A63A50]/70 hover:text-[#A63A50] p-1 cursor-pointer transition"
                    title={isEn ? 'Dismiss alert' : 'إغلاق التنبيه'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* STEP 1: Customer Details */}
              {step === 1 && (
                <form onSubmit={handleNextStep} className="space-y-4">
                  <div className="bg-[#FFF0F4] p-3 rounded-xl border border-[#F8DDE6] text-xs text-[#AD647D] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-[#C9A46A]" />
                    <span>
                      {isEn
                        ? 'We use your information to prepare and deliver your order and for the services explained in our privacy policy.'
                        : 'نستخدم بياناتك لتجهيز طلبك وتوصيله وللخدمات الموضحة في سياسة الخصوصية.'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A2030] mb-1">
                        {isEn ? 'Full Name' : 'الاسم الكريم'} <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder={isEn ? 'e.g., Faten Al-Mohammed' : 'مثال: فاتن المحمد'}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A2030] mb-1">
                        {isEn ? 'Saudi Mobile Number' : 'رقم الجوال السعودي'} <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        placeholder="05XXXXXXXX"
                        dir="ltr"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        className={`w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs ${isEn ? 'text-left' : 'text-right'} focus:border-[#E7A0B4] focus:outline-hidden`}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A2030] mb-1">
                        {isEn
                          ? 'Email Address (optional for digital invoice)'
                          : 'البريد الإلكتروني (اختياري لاستلام الفاتورة الإلكترونية)'}
                      </label>
                      <input
                        type="email"
                        autoComplete="email"
                        maxLength={200}
                        placeholder="faten@example.com"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4] focus:outline-hidden"
                      />
                      <p className="mt-2 text-[11px] text-gray-600 leading-relaxed">
                        {isEn
                          ? 'If you provide an email, we may share it with Google along with the order ID, delivery country and estimated delivery date for Google Customer Reviews. You can decline the survey invitation after checkout.'
                          : 'عند إدخال بريد إلكتروني، قد نشارك البريد ومعرّف الطلب وبلد التوصيل وتاريخ التسليم المتوقع مع Google ضمن برنامج آراء العملاء. يمكنك رفض دعوة الاستبيان بعد إتمام الطلب.'}
                        {' '}
                        <a href="/?tab=privacy" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">
                          {isEn ? 'Privacy policy' : 'سياسة الخصوصية'}
                        </a>
                        {' · '}
                        <a href="/?tab=delivery-policy" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">
                          {isEn ? 'Returns within 3 days of receipt — return & exchange policy' : 'الاسترجاع خلال 3 أيام من الاستلام — سياسة الاسترجاع والاستبدال'}
                        </a>
                      </p>
                      <label className="mt-2.5 flex items-center gap-2 text-[11px] text-[#5D2B3D] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={marketingOptIn}
                          onChange={(e) => setMarketingOptIn(e.target.checked)}
                          className="rounded text-[#AD647D]"
                        />
                        <span>
                          {isEn
                            ? 'I agree to receive seasonal offers from Flora Faten by email (optional)'
                            : 'أوافق على استلام العروض والخصومات الموسمية من Flora Faten عبر البريد الإلكتروني (اختياري)'}
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="pt-4 flex justify-end">
                    <button
                      type="submit"
                      className="w-full sm:w-auto py-2.5 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <span>
                        {isEn ? 'Next: Delivery & Gift Details' : 'التالي: تفاصيل التوصيل والإهداء'}
                      </span>
                      {isEn ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 2: Delivery & Gift Customization */}
              {step === 2 && (
                <form onSubmit={handleNextStep} className="space-y-4">
                  {/* Fulfillment: delivery or store pickup */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFulfillmentMethod('delivery')}
                      className={`p-3 rounded-2xl border-2 text-xs font-bold flex flex-col items-center gap-1 cursor-pointer transition ${!isPickup ? 'border-[#AD647D] bg-[#FFF0F4] text-[#8C465F]' : 'border-[#F8DDE6] bg-white text-gray-500'}`}
                    >
                      <Truck className="w-5 h-5" />
                      <span>{isEn ? 'Delivery in Makkah' : 'توصيل داخل مكة'}</span>
                      <span className="text-[10px] font-medium">{isEn ? '20 SAR • free from 120 SAR' : '20 ر.س • مجاني من 120 ر.س'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFulfillmentMethod('pickup')}
                      className={`p-3 rounded-2xl border-2 text-xs font-bold flex flex-col items-center gap-1 cursor-pointer transition ${isPickup ? 'border-[#AD647D] bg-[#FFF0F4] text-[#8C465F]' : 'border-[#F8DDE6] bg-white text-gray-500'}`}
                    >
                      <MapPin className="w-5 h-5" />
                      <span>{isEn ? 'Store pickup' : 'الاستلام من المتجر'}</span>
                      <span className="text-[10px] font-medium">{isEn ? 'Al-Hamra, Makkah • no delivery fee' : 'حي الحمراء، مكة • دون رسوم توصيل'}</span>
                    </button>
                  </div>
                  {isPickup && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 font-semibold">
                      {isEn
                        ? 'Store pickup — Al-Hamra district, Makkah Al-Mukarramah. Ready within 2–5 days; pay cash on pickup. Delivery fee: 0 SAR.'
                        : 'الاستلام من المتجر — حي الحمراء، مكة المكرمة. يُجهَّز طلبك خلال 2–5 أيام، والدفع عند الاستلام. رسوم التوصيل: 0 ر.س.'}
                    </div>
                  )}

                  {/* Is Gift Toggle */}
                  <div className="p-3 bg-[#FFF9FA] rounded-2xl border border-[#F8DDE6] flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#AD647D]">
                      <Gift className="w-4 h-4 text-[#C9A46A]" />
                      <span>{isEn ? 'Is this order a gift for someone else?' : 'هل هذا الطلب إهداء لشخص آخر؟'}</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isGift}
                        onChange={(e) => setIsGift(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-6 bg-gray-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#AD647D]" />
                    </label>
                  </div>

                  {/* Recipient Details if Gift */}
                  {isGift && (
                    <div className="p-3 bg-[#FFF0F4]/60 rounded-2xl border border-pink-200 space-y-3">
                      <div className="text-xs font-bold text-[#AD647D]">
                        {isEn ? 'Gift Recipient Details:' : 'بيانات مستلم الهدية:'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          placeholder={isEn ? 'Recipient Name *' : 'اسم المستلم *'}
                          value={recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                          className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                        />
                        <input
                          type="tel"
                          placeholder={isEn ? 'Recipient Mobile *' : 'رقم جوال المستلم (05XXXXXXXX) *'}
                          dir="ltr"
                          value={recipientPhone}
                          onChange={(e) => setRecipientPhone(e.target.value)}
                          className={`w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs ${isEn ? 'text-left' : 'text-right'}`}
                        />
                      </div>

                      {!isPickup && (
                      <input
                        type="text"
                        placeholder={
                          isEn
                            ? 'Recipient address details inside Makkah (optional if entered below)'
                            : 'عنوان المستلم وتفاصيل التوصيل الخاصة به داخل مكة (اختياري إن كُتب أدناه)'
                        }
                        value={recipientAddress}
                        onChange={(e) => setRecipientAddress(e.target.value)}
                        className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                      />
                      )}

                      <label className="flex items-center gap-2 text-xs text-[#5D2B3D] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={surpriseRecipient}
                          onChange={(e) => setSurpriseRecipient(e.target.checked)}
                          className="accent-[#AD647D] rounded-xs"
                        />
                        <span>
                          {isEn
                            ? 'Hide sender name (surprise gift)'
                            : 'إخفاء اسم المرسل (مفاجأة للمستلم) 🤫'}
                        </span>
                      </label>

                      {!surpriseRecipient && (
                        <input
                          type="text"
                          placeholder={isEn ? 'Sender name on card (optional)' : 'اسم المرسل على الكرت (اختياري)'}
                          value={giftSenderName}
                          onChange={(e) => setGiftSenderName(e.target.value)}
                          className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                        />
                      )}
                    </div>
                  )}

                  {/* Saved Addresses Picker for Signed-in Customers */}
                  {currentUser && !isPickup && !isGift && savedAddresses.length > 0 && (
                    <div className="p-3 bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl space-y-2">
                      <div className="text-[11px] font-bold text-[#4A2030] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#AD647D]" />
                        <span>{isEn ? 'Choose a saved address:' : 'اختيار من عناوينك المحفوظة:'}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {savedAddresses.map((addr) => {
                          const active = selectedAddressId === addr.id;
                          return (
                            <button
                              key={addr.id}
                              type="button"
                              onClick={() => handleApplySavedAddress(addr)}
                              className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer flex items-center gap-1.5 ${
                                active
                                  ? 'bg-[#AD647D] text-white border-[#AD647D]'
                                  : 'bg-white text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                              }`}
                            >
                              <span>{addr.label}</span>
                              <span className={`text-[10px] font-normal ${active ? 'text-white/80' : 'text-gray-500'}`}>
                                ({addr.district})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Address Selection */}
                  <div className="space-y-3">
                    {!isPickup && (
                    <>
                    <div className="p-2.5 bg-[#FFF0F4] border border-[#F8DDE6] rounded-xl text-[11px] text-[#AD647D] font-bold flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span>🕋</span>
                        <span>
                          {isEn ? 'Main Preparation Hub: ' : 'نقطة التجهيز الرئيسية: '}
                          <strong className="text-[#8C465F]">
                            {isEn ? 'Makkah Al-Mukarramah - Al-Hamra' : 'مكة المكرمة - حي الحمراء'}
                          </strong>
                        </span>
                      </div>
                      <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-[#F8DDE6] text-[#2D141E]">
                        {isEn ? 'Makkah districts only' : 'توصيل لجميع أحياء مكة'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#4A2030] mb-1">
                          {isEn ? 'Zone in Makkah Al-Mukarramah' : 'المنطقة في مكة المكرمة'}
                        </label>
                        <select
                          value={deliveryCity}
                          onChange={(e) => setDeliveryCity(e.target.value)}
                          className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4]"
                        >
                          {activeCities.map((city) => (
                            <option key={city.name} value={city.name}>
                              {getZoneDisplayName(city.name, language)} ({currency(city.fee)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#4A2030] mb-1">
                          {isEn ? 'District in Makkah' : 'الحي بمكة المكرمة'} <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          placeholder={
                            isEn
                              ? 'e.g., Al-Hamra, Al-Awali, Al-Shawqiyah...'
                              : 'مثال: حي الحمراء، أم الجود، الرصيفة، العوالي، الشوقية...'
                          }
                          value={deliveryDistrict}
                          required={!isPickup}
                          onChange={(e) => setDeliveryDistrict(e.target.value)}
                          className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4]"
                        />
                      </div>
                    </div>

                    {/* Quick District Badges */}
                    <div className="space-y-1.5 pt-0.5">
                      <span className="text-[10px] text-gray-500 font-medium">
                        {isEn ? 'Quick district select:' : 'اختيار سريع للحي:'}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {quickDistricts.map((item) => {
                          const isSelected = deliveryDistrict.includes(item.name);
                          return (
                            <button
                              key={item.name}
                              type="button"
                              onClick={() => {
                                setDeliveryDistrict(item.name);
                                const matchingCity = activeCities.find(
                                  (c) => c.name.includes(item.name) || (item.zone && c.name === item.zone)
                                );
                                if (matchingCity) {
                                  setDeliveryCity(matchingCity.name);
                                }
                              }}
                              className={`text-[10px] px-2.5 py-1 rounded-full border transition flex items-center gap-1 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#AD647D] text-white border-[#AD647D] font-bold shadow-xs'
                                  : 'bg-[#FFF9FA] hover:bg-[#F8DDE6]/50 text-[#4A2030] border-[#F8DDE6]'
                              }`}
                            >
                              <span>{isEn ? item.labelEn : item.name}</span>
                              {item.badgeAr && (
                                <span className={`text-[9px] px-1 rounded-sm ${isSelected ? 'bg-white/20 text-white' : 'bg-pink-100 text-[#AD647D]'}`}>
                                  {isEn ? item.badgeEn : item.badgeAr}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A2030] mb-1">
                        {isEn ? 'Detailed Address / Building Number' : 'العنوان التفصيلي أو رقم المبنى'}{' '}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required={!isPickup}
                        placeholder={
                          isEn
                            ? 'Street name, building or villa number, or maps link'
                            : 'الشارع، رقم العمارة أو الفيلا، أو رابط الموقع'
                        }
                        value={deliveryAddress}
                        onChange={(e) => {
                          setDeliveryAddress(e.target.value);
                          if (selectedAddressId) setSelectedAddressId('');
                        }}
                        className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4]"
                      />
                      {currentUser && !isGift && !selectedAddressId && (
                        <div className="mt-2 space-y-2">
                          <label className="flex items-center gap-2 text-[11px] font-semibold text-[#4A2030] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={saveAddressToAccount}
                              onChange={(e) => setSaveAddressToAccount(e.target.checked)}
                              className="rounded text-[#AD647D]"
                            />
                            <span>
                              {isEn
                                ? 'Save this new address in my account for future orders'
                                : 'حفظ هذا العنوان الجديد في حسابي للطلبات القادمة'}
                            </span>
                          </label>
                          {saveAddressToAccount && (
                            <input
                              type="text"
                              value={newAddressLabel}
                              onChange={(e) => setNewAddressLabel(e.target.value)}
                              placeholder={isEn ? 'Address label (e.g., Home, Work)' : 'تسمية العنوان (مثال: المنزل، العمل)'}
                              className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                            />
                          )}
                        </div>
                      )}
                    </div>

                    </>
                    )}

                    {/* Date & Time Slot (2 to 5 business days delivery) */}
                    <div className="space-y-2.5">
                      <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-center gap-2">
                        <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                        <div>
                          <strong className="block">
                            {isEn
                              ? 'Scheduled Delivery Window: 2 to 5 business days (no same-day delivery)'
                              : 'موعد التوصيل والاستلام المعتمد: خلال 2 إلى 5 أيام'}
                          </strong>
                          <span className="text-[10px] text-amber-800">
                            {isEn
                              ? 'Each bouquet is carefully handcrafted to perfection before delivery inside Makkah Al-Mukarramah.'
                              : 'يتم تجهيز وقطف الزهور بدقة وحفظها بأعلى معايير النضارة قبل التسليم مباشرة بمكة المكرمة.'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-[#4A2030] mb-1">
                            {isEn ? 'Scheduled Delivery Date (2–5 days)' : 'تاريخ التوصيل والاستلام (من يومين إلى 5 أيام)'}{' '}
                            <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="date"
                            min={minDeliveryDate}
                            max={maxDeliveryDate}
                            value={deliveryDate}
                            onChange={(e) => setDeliveryDate(e.target.value)}
                            className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4] font-medium"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-[#4A2030] mb-1">
                            {isEn ? 'Preferred Time Slot' : 'فترة الاستلام والتسليم'}
                          </label>
                          <select
                            value={deliveryTimeSlot}
                            onChange={(e) => setDeliveryTimeSlot(e.target.value)}
                            className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4]"
                          >
                            {TIME_SLOTS.map((slot) => (
                              <option key={slot.value} value={slot.value}>
                                {isEn ? slot.labelEn : slot.value}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Quick Date Select Chips */}
                      <div className="space-y-1">
                        <span className="text-[10px] text-gray-500">
                          {isEn ? 'Quick delivery date:' : 'اختر موعد الاستلام السريع:'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {allowedDeliveryDates.map((item) => {
                            const isSelected = deliveryDate === item.dateStr;
                            const dayLabel = isEn
                              ? `In ${item.offsetDays} days (${item.dateStr.slice(5)})`
                              : item.offsetDays === 2
                              ? `خلال يومين (بعد غد) (${item.dayName})`
                              : `خلال ${item.offsetDays} أيام (${item.dayName})`;
                            return (
                              <button
                                key={item.offsetDays}
                                type="button"
                                onClick={() => setDeliveryDate(item.dateStr)}
                                className={`text-[10px] px-2.5 py-1 rounded-full border transition flex items-center gap-1 cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#AD647D] text-white border-[#AD647D] font-bold shadow-xs'
                                    : 'bg-[#FFF9FA] hover:bg-[#F8DDE6]/50 text-[#4A2030] border-[#F8DDE6]'
                                }`}
                              >
                                <span>{dayLabel}</span>
                                {item.offsetDays === 2 && (
                                  <span className={`text-[9px] px-1 rounded-sm ${isSelected ? 'bg-white/20 text-white' : 'bg-pink-100 text-[#AD647D]'}`}>
                                    {isEn ? '🌸 Earliest' : '🌸 الأقرب'}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Overall Gift Message */}
                    <div>
                      <label className="block text-xs font-bold text-[#4A2030] mb-1">
                        {isEn ? 'Gift Card Message (optional)' : 'رسالة كرت الإهداء العامة (اختياري)'}
                      </label>
                      <textarea
                        rows={2}
                        placeholder={
                          isEn
                            ? 'Write the message to print on your luxury gift card...'
                            : 'اكتب العبارة التي تود طباعتها على كرت الإهداء الملكي...'
                        }
                        value={giftCardMessage}
                        onChange={(e) => setGiftCardMessage(e.target.value)}
                        className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#E7A0B4] resize-none"
                      />
                    </div>
                  </div>

                  <div className="pt-4 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="py-2 px-4 border border-[#F8DDE6] text-[#AD647D] text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                    >
                      {isEn ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Back' : 'السابق'}</span>
                    </button>

                    <button
                      type="submit"
                      className="py-2.5 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center gap-2 transition cursor-pointer"
                    >
                      <span>{isEn ? 'Next: Cash on Delivery' : 'التالي: تأكيد الدفع عند الاستلام'}</span>
                      {isEn ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 3: Payment (COD Only) & Summary */}
              {step === 3 && (
                <div className="space-y-5">
                  <div>
                    <label className="block text-xs font-bold text-[#4A2030] mb-2">
                      {isEn ? 'Accepted Payment Method:' : 'طريقة الدفع المعتمدة:'}
                    </label>

                    <div className="p-4 rounded-2xl border-2 border-[#AD647D] bg-gradient-to-br from-[#FFF9FA] via-[#FFF0F4] to-white shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-[#AD647D] text-white flex items-center justify-center shadow-xs shrink-0">
                            <Truck className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-[#2D141E]">
                                {isEn ? 'Cash on Delivery (COD) Only' : 'الدفع عند الاستلام فقط (COD)'}
                              </h4>
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-200">
                                {isEn ? 'Only Accepted Method' : 'الخيار المعتمد الوحيد'}
                              </span>
                            </div>
                            <p className="text-xs text-[#AD647D] font-medium pt-0.5">
                              {isEn
                                ? 'Pay cash to our courier when receiving your bouquet in Makkah'
                                : 'ادفع نقدًا (كاش) مع المندوب عند استلام باقتك'}
                            </p>
                          </div>
                        </div>
                        <div className="w-5 h-5 rounded-full bg-[#AD647D] text-white flex items-center justify-center text-xs shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-pink-100 text-[11px] text-[#4A2030]">
                        <div className="flex items-center gap-1.5 p-2 bg-white/80 rounded-xl border border-pink-100">
                          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>{isEn ? 'No online prepayment' : 'بدون أي دفع إلكتروني مسبق'}</span>
                        </div>
                        <div className="flex items-center gap-1.5 p-2 bg-white/80 rounded-xl border border-pink-100">
                          <Eye className="w-4 h-4 text-[#C9A46A] shrink-0" />
                          <span>{isEn ? 'Inspect your bouquet first' : 'افحص وتأكد من باقتك أولاً'}</span>
                        </div>
                        <div className="flex items-center gap-1.5 p-2 bg-white/80 rounded-xl border border-pink-100">
                          <Clock className="w-4 h-4 text-[#AD647D] shrink-0" />
                          <span>{isEn ? 'Scheduled 2–5 business days' : 'التسليم خلال من يومين إلى 5 أيام'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Summary Box */}
                  <div className="p-4 bg-[#FFF9FA] rounded-2xl border border-[#F8DDE6] space-y-2 text-xs">
                    <div className="font-bold text-[#AD647D] border-b border-pink-100 pb-1.5 flex justify-between">
                      <span>{isEn ? 'Invoice Summary' : 'ملخص الفاتورة'}</span>
                      <span>{isEn ? `(${cart.length} items)` : `(${cart.length} منتجات)`}</span>
                    </div>

                    <div className="space-y-1.5 py-1 border-b border-pink-100">
                      {cart.map((item) => {
                        const displayName =
                          item.itemType === 'package' && item.giftPackage
                            ? getLocalizedPackageName(item.giftPackage, language)
                            : getLocalizedProductName(item.product, language);
                        return (
                          <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-[#4A2030] truncate">
                              {item.quantity}× {displayName}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                              {item.originalUnitPrice && item.originalUnitPrice > item.unitPrice && (
                                <span className="text-[10px] text-gray-400 line-through">
                                  {currency(roundCurrency(item.originalUnitPrice * item.quantity))}
                                </span>
                              )}
                              <span className="font-bold text-[#2D141E]">{currency(item.totalPrice)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex justify-between text-gray-600">
                      <span>{isEn ? 'Subtotal:' : 'المجموع الفرعي:'}</span>
                      <span className="font-semibold">{currency(cartSubtotal)}</span>
                    </div>

                    {checkoutProductSavings > 0 && (
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>{isEn ? 'Product offer savings:' : 'توفير عروض المنتجات:'}</span>
                        <span>{currency(checkoutProductSavings)}</span>
                      </div>
                    )}

                    {discountAmount > 0 && (
                      <div className="flex justify-between text-emerald-600 font-semibold">
                        <span>
                          {isEn
                            ? `Discount (${appliedCoupon?.code}):`
                            : `الخصم (${appliedCoupon?.code}):`}
                        </span>
                        <span>-{currency(discountAmount)}</span>
                      </div>
                    )}

                    <div className="flex justify-between text-gray-600">
                      <span>
                        {isPickup
                          ? isEn
                            ? 'Store pickup — Al-Hamra, Makkah:'
                            : 'الاستلام من المتجر — حي الحمراء، مكة المكرمة:'
                          : isEn
                            ? `Delivery (${getZoneDisplayName(deliveryCity, language)}):`
                            : `رسوم التوصيل (${deliveryCity}):`}
                      </span>
                      <span className="font-semibold">
                        {isPickup
                          ? isEn
                            ? 'Free (0 SAR)'
                            : 'مجاناً (0 ر.س)'
                          : isFreeDelivery
                            ? isEn
                              ? `Free (orders ≥ ${currency(settings.freeDeliveryThreshold ?? 120)})`
                              : `مجاناً (من ${settings.freeDeliveryThreshold ?? 120} ر.س)`
                            : currency(deliveryFee)}
                      </span>
                    </div>

                    <div className="flex justify-between text-sm font-black text-[#2D141E] pt-2 border-t border-pink-100">
                      <span>
                        {isEn ? 'Total Due on Delivery:' : 'الإجمالي المطلوب عند الاستلام:'}
                      </span>
                      <span className="text-base text-[#AD647D]">{currency(total)}</span>
                    </div>
                    <div className={`text-[10px] text-gray-400 ${isEn ? 'text-right' : 'text-left'}`}>
                      {isEn
                        ? '* Prices include 15% VAT • No extra COD fee'
                        : '* السعر شامل ضريبة القيمة المضافة 15% • لا توجد أي رسوم إضافية على الدفع عند الاستلام'}
                    </div>
                  </div>

                  {/* Submit Order Button */}
                  <div className="pt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="py-2 px-4 border border-[#F8DDE6] text-[#AD647D] text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                    >
                      {isEn ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Back' : 'السابق'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleSubmitOrder}
                      className="py-3.5 px-6 sm:px-8 bg-gradient-to-r from-[#E7A0B4] via-[#AD647D] to-[#AD647D] hover:brightness-105 text-white font-bold text-xs rounded-2xl shadow-lg transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>{isEn ? 'Confirming order...' : 'جاري تأكيد الطلب وحفظه...'}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {isEn
                              ? `Confirm Order • COD (${currency(total)})`
                              : `تأكيد الطلب • الدفع عند الاستلام (${currency(total)})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
