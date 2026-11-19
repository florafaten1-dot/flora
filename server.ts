import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { db } from './src/lib/firebase';
import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { isValidMakkahDeliveryDate } from './src/lib/dateUtils';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'flora-faten-api', timestamp: new Date().toISOString() });
});

// Trusted Server-Side Order Creation & Atomic Stock Deduction
app.post('/api/orders/create', async (req, res) => {
  try {
    const payload = req.body;

    // 1. Strict Makkah delivery validation
    const forbiddenCities = [
      'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
      'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
      'jeddah', 'riyadh', 'dammam', 'taif', 'khobar'
    ];
    const deliveryCity = (payload.deliveryCity || '').toLowerCase();
    const deliveryDistrict = (payload.deliveryDistrict || '').toLowerCase();
    const deliveryAddress = (payload.deliveryAddress || '').toLowerCase();
    const combinedAddress = `${deliveryCity} ${deliveryDistrict} ${deliveryAddress}`;

    const containsForbiddenCity = forbiddenCities.some(city => combinedAddress.includes(city));
    if (containsForbiddenCity || !deliveryCity.includes('مكة')) {
      return res.status(400).json({
        success: false,
        error: 'خدمة التوصيل لدى متجر فلورا فاتن متاحة حصرياً لجميع أحياء مكة المكرمة دون استثناء. لا يمكن إتمام الطلب لأي مدينة أخرى.'
      });
    }

    // 2. Validate items presence
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'سلة المشتريات فارغة. يرجى إضافة باقات إلى السلة قبل إتمام الطلب.'
      });
    }

    // 3. Validate delivery date in Makkah timezone (2 to 5 days strictly)
    if (!payload.deliveryDate || !isValidMakkahDeliveryDate(payload.deliveryDate)) {
      return res.status(400).json({
        success: false,
        error: 'تاريخ التوصيل المختار غير صالح. وفق سياسة المتجر، يجب أن يكون موعد التوصيل بين يومين إلى 5 أيام من تاريخ الطلب بتوقيت مكة المكرمة.'
      });
    }

    // 4. Fetch store settings for authoritative fee calculation
    let minOrderAmount = 50;
    let freeDeliveryThreshold = 300;
    let deliveryFeeDefault = 20;
    let storeCities: any[] = [];

    try {
      const settingsSnap = await getDoc(doc(db, 'storeSettings', 'general'));
      if (settingsSnap.exists()) {
        const sData = settingsSnap.data();
        if (typeof sData.minOrderAmount === 'number') minOrderAmount = sData.minOrderAmount;
        if (typeof sData.freeDeliveryThreshold === 'number') freeDeliveryThreshold = sData.freeDeliveryThreshold;
        if (typeof sData.deliveryFeeDefault === 'number') deliveryFeeDefault = sData.deliveryFeeDefault;
        if (Array.isArray(sData.cities)) storeCities = sData.cities;
      }
    } catch (e) {
      // Use defaults if settings fetch fails
    }

    // 5. Authoritatively verify items and calculate subtotal
    const timestamp = new Date().toISOString();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `FF-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${randomSuffix}`;
    const orderId = payload.customOrderId || `order_${Date.now()}_${randomSuffix}`;

    const orderRef = doc(db, 'orders', orderId);

    let createdOrder: any = null;

    // Execute atomic transaction for stock validation & order placement
    await runTransaction(db, async (transaction) => {
      // Check idempotency securely (prevent leaking other users' data)
      const existingOrderSnap = await transaction.get(orderRef);
      if (existingOrderSnap.exists()) {
        const existingData = existingOrderSnap.data();
        const isMatchUser = payload.userId && existingData.userId === payload.userId;
        const isMatchPhone = payload.customerPhone && existingData.customerPhone === payload.customerPhone;

        if (!isMatchUser && !isMatchPhone) {
          throw new Error('تعارض في معرّف الطلب (Idempotency Key Conflict). يرجى المحاولة برقم طلب جديد.');
        }

        // Sanitized duplicate response
        createdOrder = {
          id: existingData.id,
          orderNumber: existingData.orderNumber,
          status: existingData.status,
          total: existingData.total,
          deliveryDate: existingData.deliveryDate,
          createdAt: existingData.createdAt,
          isDuplicate: true
        };
        return;
      }

      let verifiedSubtotal = 0;
      const verifiedItems = [];
      const stockUpdates: { ref: any; newStock: number }[] = [];

      for (const item of payload.items) {
        if (!item.productId || !item.quantity || item.quantity <= 0) {
          throw new Error('بيانات المنتج في السلة غير صالحة.');
        }

        const prodRef = doc(db, 'products', item.productId);
        const prodSnap = await transaction.get(prodRef);

        if (!prodSnap.exists()) {
          throw new Error(`الباقة أو المنتج "${item.name || item.productId}" لم يعد متاحاً في المتجر.`);
        }

        const prodData = prodSnap.data();
        const currentStock = prodData.stock;

        if (currentStock !== undefined) {
          if (currentStock < item.quantity) {
            throw new Error(`عذراً، نفدت الكمية المطلوبة من "${prodData.name}". الكمية المتبقية هي (${currentStock}) قطعة فقط.`);
          }
          stockUpdates.push({
            ref: prodRef,
            newStock: Math.max(0, currentStock - item.quantity)
          });
        }

        // Authoritative price calculation from product document (never trust client prices)
        const basePrice = (typeof prodData.salePrice === 'number' && prodData.salePrice > 0) ? prodData.salePrice : prodData.price;

        // Authoritative size priceDelta
        let verifiedSize = null;
        let sizeDelta = 0;
        if (item.selectedSize) {
          const matchSize = (prodData.sizes || []).find((s: any) => s.id === item.selectedSize?.id || s.name === item.selectedSize?.name);
          if (matchSize) {
            verifiedSize = {
              id: matchSize.id,
              name: matchSize.name,
              priceDelta: typeof matchSize.priceDelta === 'number' ? Math.max(0, matchSize.priceDelta) : 0
            };
            sizeDelta = verifiedSize.priceDelta;
          }
        }

        // Authoritative addons pricing
        const verifiedAddons: any[] = [];
        let addonsDelta = 0;
        if (Array.isArray(item.selectedAddons)) {
          for (const a of item.selectedAddons) {
            const matchAddon = (prodData.addons || []).find((addon: any) => addon.id === a.id || addon.name === a.name);
            if (matchAddon) {
              const addonPrice = typeof matchAddon.price === 'number' ? Math.max(0, matchAddon.price) : 0;
              verifiedAddons.push({
                id: matchAddon.id,
                name: matchAddon.name,
                price: addonPrice,
                icon: matchAddon.icon || ''
              });
              addonsDelta += addonPrice;
            }
          }
        }

        const verifiedUnitPrice = basePrice + sizeDelta + addonsDelta;
        const itemTotal = verifiedUnitPrice * item.quantity;
        verifiedSubtotal += itemTotal;

        verifiedItems.push({
          productId: item.productId,
          name: prodData.name,
          image: prodData.image || item.image || '',
          quantity: item.quantity,
          unitPrice: verifiedUnitPrice,
          itemTotal,
          selectedSize: verifiedSize,
          selectedAddons: verifiedAddons,
          customRibbonText: item.customRibbonText || ''
        });
      }

      // Authoritative discount calculation
      let verifiedDiscount = 0;
      if (payload.couponCode) {
        const couponRef = doc(db, 'coupons', payload.couponCode.toUpperCase());
        const couponSnap = await transaction.get(couponRef);
        if (couponSnap.exists()) {
          const cData = couponSnap.data();
          if (cData.isActive !== false && (!cData.minOrderAmount || verifiedSubtotal >= cData.minOrderAmount)) {
            if (cData.discountType === 'percentage') {
              verifiedDiscount = Math.round((verifiedSubtotal * cData.discountValue) / 100);
            } else {
              verifiedDiscount = cData.discountValue;
            }
            // Atomically increment usageCount
            transaction.update(couponRef, {
              usageCount: (cData.usageCount || 0) + 1,
              updatedAt: timestamp
            });
          }
        }
      }

      // Products subtotal after discount
      const netProductsAmount = Math.max(0, verifiedSubtotal - verifiedDiscount);

      // Enforce authoritative minimum order amount (subtotal after discount >= 50 SAR)
      if (netProductsAmount < minOrderAmount) {
        throw new Error(`الحد الأدنى لقيمة المنتجات بعد الخصم هو ${minOrderAmount} ر.س. القيمة الحالية للمنتجات هي ${netProductsAmount} ر.س.`);
      }

      // Authoritative delivery fee calculation (free if >= 300 SAR)
      const matchedCity = storeCities.find((c: any) => c.name === payload.deliveryCity);
      const rawDeliveryFee = (matchedCity && typeof matchedCity.fee === 'number') ? matchedCity.fee : deliveryFeeDefault;
      const isFreeDelivery = netProductsAmount >= freeDeliveryThreshold;
      const verifiedDeliveryFee = isFreeDelivery ? 0 : rawDeliveryFee;

      // Inclusive 15% VAT extraction (Saudi standard: prices already include 15% VAT)
      // Tax portion inside gross price = Gross * 15 / 115
      const verifiedTax = Math.round((netProductsAmount * 15 / 115) * 100) / 100;
      const verifiedTotal = netProductsAmount + verifiedDeliveryFee;

      // Decrement stock atomically
      for (const update of stockUpdates) {
        transaction.update(update.ref, {
          stock: update.newStock,
          updatedAt: timestamp
        });
      }

      // Save order
      const finalOrder = {
        id: orderId,
        orderNumber,
        userId: payload.userId || null,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        customerEmail: payload.customerEmail || '',
        recipientName: payload.recipientName || '',
        deliveryCity: payload.deliveryCity,
        deliveryDistrict: payload.deliveryDistrict,
        deliveryAddress: payload.deliveryAddress,
        deliveryDate: payload.deliveryDate,
        deliveryTimeSlot: payload.deliveryTimeSlot || '',
        giftCardMessage: payload.giftCardMessage || '',
        giftSenderName: payload.giftSenderName || '',
        items: verifiedItems,
        subtotal: verifiedSubtotal,
        deliveryFee: verifiedDeliveryFee,
        discountAmount: verifiedDiscount,
        couponCode: payload.couponCode || null,
        tax: verifiedTax,
        total: verifiedTotal,
        status: 'new',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        createdAt: timestamp,
        updatedAt: timestamp
      };

      transaction.set(orderRef, finalOrder);
      createdOrder = finalOrder;
    });

    return res.status(200).json({
      success: true,
      order: createdOrder
    });
  } catch (error: any) {
    console.error('Order creation error:', error);
    return res.status(400).json({
      success: false,
      error: error.message || 'حدث خطأ أثناء معالجة الطلب.'
    });
  }
});

// Setup Vite in development or static serving in production
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
