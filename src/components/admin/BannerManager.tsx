import React, { useState, useRef } from 'react';
import {
  Plus,
  Trash2,
  Edit3,
  Check,
  MoveUp,
  MoveDown,
  Upload,
  Image as ImageIcon,
  Smartphone,
  Monitor,
  Link2,
  Sliders,
  Clock,
  Eye,
  EyeOff,
  X,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Search
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { Banner, BannerLinkType } from '../../types';
import {
  BANNER_MAX_IMAGE_BYTES,
  StoreMediaUploadResult,
  validateAdminImageFile
} from '../../lib/mediaUpload';
import {
  formatBannerFirestoreErrorAr,
  validateBannerScheduleRange
} from '../../lib/bannerUtils';
import { formatCurrencyAmount, resolveProductDiscount } from '../../lib/discountUtils';
import { isSafeNavigationUrl } from '../../lib/urlSafety';
import { TranslationStatusPanel } from './TranslationStatusPanel';

const CTA_PRESETS = [
  'تسوق الآن',
  'اكتشف المنتج',
  'اكتشف المجموعة',
  'تسوق المجموعة'
] as const;

export const BannerManager: React.FC = () => {
  const {
    banners,
    addBanner,
    updateBanner,
    deleteBanner,
    reorderBanners,
    uploadBannerImage,
    bannerSliderSettings,
    updateBannerSliderSettings,
    categories,
    products
  } = useStore();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingMobile, setIsUploadingMobile] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [desktopUploadProgress, setDesktopUploadProgress] = useState<number | null>(null);
  const [mobileUploadProgress, setMobileUploadProgress] = useState<number | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bannerUploadNotice, setBannerUploadNotice] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [productPickerFilter, setProductPickerFilter] = useState('');
  const lastFailedUploadRef = useRef<{ target: 'desktop' | 'mobile'; file: File } | null>(null);

  const [bannerManualEn, setBannerManualEn] = useState<{
    dirty: boolean;
    titleEn?: string;
    subtitleEn?: string;
    altTextEn?: string;
    buttonTextEn?: string;
    manualOverrides: string[];
  }>({ dirty: false, manualOverrides: [] });

  const [formData, setFormData] = useState<{
    title: string;
    subtitle: string;
    imageUrl: string;
    mobileImageUrl: string;
    altText: string;
    linkType: BannerLinkType;
    linkValue: string;
    showCtaButton: boolean;
    buttonText: string;
    isActive: boolean;
    startDate: string;
    endDate: string;
    objectFit: 'cover' | 'contain' | 'fill';
  }>({
    title: '',
    subtitle: '',
    imageUrl: '',
    mobileImageUrl: '',
    altText: '',
    linkType: 'product',
    linkValue: products[0]?.id || '',
    showCtaButton: true,
    buttonText: 'تسوق الآن',
    isActive: true,
    startDate: '',
    endDate: '',
    objectFit: 'contain'
  });

  const desktopFileInputRef = useRef<HTMLInputElement>(null);
  const mobileFileInputRef = useRef<HTMLInputElement>(null);

  const filteredProductsForPicker = React.useMemo(() => {
    const q = productPickerFilter.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.nameEn || '').toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
    );
  }, [products, productPickerFilter]);

  const selectedProductObj = React.useMemo(
    () => (formData.linkType === 'product' ? products.find((p) => p.id === formData.linkValue) || null : null),
    [formData.linkType, formData.linkValue, products]
  );

  const handleOpenAddModal = () => {
    setEditingBanner(null);
    setBannerManualEn({ dirty: false, manualOverrides: [] });
    setBannerUploadNotice(null);
    setProductPickerFilter('');
    lastFailedUploadRef.current = null;
    setFormData({
      title: '',
      subtitle: '',
      imageUrl: '',
      mobileImageUrl: '',
      altText: '',
      linkType: products.length > 0 ? 'product' : 'custom',
      linkValue: products[0]?.id || '',
      showCtaButton: true,
      buttonText: 'تسوق الآن',
      isActive: true,
      startDate: '',
      endDate: '',
      objectFit: 'contain'
    });
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (banner: Banner) => {
    setEditingBanner(banner);
    setBannerManualEn({ dirty: false, manualOverrides: banner.translationMeta?.manualOverrides || [] });
    setBannerUploadNotice(null);
    setProductPickerFilter('');
    lastFailedUploadRef.current = null;
    const hasButtonText = Boolean(banner.buttonText && banner.buttonText.trim().length > 0);
    setFormData({
      title: banner.title || '',
      subtitle: banner.subtitle || '',
      imageUrl: banner.imageUrl || '',
      mobileImageUrl: banner.mobileImageUrl || '',
      altText: banner.altText || '',
      linkType: banner.linkType || 'none',
      linkValue: banner.linkValue || '',
      showCtaButton: hasButtonText,
      buttonText: banner.buttonText || 'تسوق الآن',
      isActive: banner.isActive !== false,
      startDate: banner.startDate ? banner.startDate.slice(0, 10) : '',
      endDate: banner.endDate ? banner.endDate.slice(0, 10) : '',
      objectFit: 'contain'
    });
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const runBannerUpload = async (file: File, target: 'desktop' | 'mobile') => {
    setErrorMessage(null);
    setBannerUploadNotice(null);

    const validation = await validateAdminImageFile(file, BANNER_MAX_IMAGE_BYTES);
    if (!validation.valid) {
      lastFailedUploadRef.current = null;
      setErrorMessage(validation.error || 'يرجى اختيار ملف صورة صالح (PNG, JPG, JPEG, WebP).');
      return;
    }

    lastFailedUploadRef.current = { target, file };
    const setBusy = target === 'desktop' ? setIsUploading : setIsUploadingMobile;
    const setProg = target === 'desktop' ? setDesktopUploadProgress : setMobileUploadProgress;

    try {
      setBusy(true);
      setProg(0);
      const outcomeBox: { current: StoreMediaUploadResult | null } = { current: null };
      const url = await uploadBannerImage(file, {
        onProgress: (info) => setProg(info.percent),
        onResult: (res) => {
          outcomeBox.current = res;
        }
      });
      lastFailedUploadRef.current = null;
      setFormData((prev) =>
        target === 'desktop' ? { ...prev, imageUrl: url } : { ...prev, mobileImageUrl: url }
      );
      if (outcomeBox.current?.warningAr) {
        setBannerUploadNotice(outcomeBox.current.warningAr);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || (target === 'desktop' ? 'فشل رفع صورة البنر' : 'فشل رفع صورة الجوال'));
    } finally {
      setBusy(false);
      setProg(null);
      if (target === 'desktop' && desktopFileInputRef.current) {
        desktopFileInputRef.current.value = '';
      }
      if (target === 'mobile' && mobileFileInputRef.current) {
        mobileFileInputRef.current.value = '';
      }
    }
  };

  const handleDesktopFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await runBannerUpload(file, 'desktop');
  };

  const handleMobileFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await runBannerUpload(file, 'mobile');
  };

  const handleLinkTypeSelect = (nextType: BannerLinkType) => {
    let nextValue = '';
    if (nextType === 'product') {
      nextValue = products[0]?.id || '';
    } else if (nextType === 'category') {
      nextValue = categories[0]?.slug || '';
    } else if (nextType === 'page') {
      nextValue = 'products';
    } else if (nextType === 'custom') {
      nextValue = formData.linkType === 'custom' ? formData.linkValue : '';
    }

    setFormData((prev) => ({
      ...prev,
      linkType: nextType,
      linkValue: nextValue,
      // When switching to 'none', hide CTA button by default (user can still keep image clean)
      showCtaButton: nextType === 'none' ? false : prev.showCtaButton
    }));
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isUploading || isUploadingMobile) return;

    setErrorMessage(null);
    const trimmedImageUrl = formData.imageUrl.trim();
    if (!trimmedImageUrl) {
      setErrorMessage('يرجى رفع أو إدخال رابط صورة البنر للكمبيوتر');
      return;
    }

    const cleanStartDate = formData.startDate.trim();
    const cleanEndDate = formData.endDate.trim();
    const rangeError = validateBannerScheduleRange(cleanStartDate, cleanEndDate);
    if (rangeError) {
      setErrorMessage(rangeError);
      return;
    }

    const cleanLinkValue = formData.linkType === 'none' ? '' : formData.linkValue.trim();

    if (formData.linkType === 'product' && !cleanLinkValue) {
      setErrorMessage('يرجى اختيار منتج من القائمة، أو تغيير الوجهة إلى "رابط يدوي" أو "بدون وجهة".');
      return;
    }

    if (formData.linkType === 'custom') {
      if (!cleanLinkValue) {
        setErrorMessage('يرجى إدخال رابط URL صالح، أو اختيار "بدون وجهة".');
        return;
      }
      if (!isSafeNavigationUrl(cleanLinkValue)) {
        setErrorMessage('الرابط المدخل غير آمن أو غير صالح. يرجى البدء بـ https:// أو /');
        return;
      }
    }

    const cleanTitle = formData.title.trim();
    const cleanSubtitle = formData.subtitle.trim();
    const cleanMobileUrl = formData.mobileImageUrl.trim();
    const cleanAltText = formData.altText.trim() || cleanTitle || 'بنر فلورا فاتن';
    const cleanButtonText =
      formData.showCtaButton && formData.linkType !== 'none' ? formData.buttonText.trim() : '';

    try {
      setIsSaving(true);
      if (editingBanner) {
        const manualEnUpdates: Partial<Banner> = {};
        if (bannerManualEn.dirty) {
          if (bannerManualEn.titleEn !== undefined) manualEnUpdates.titleEn = bannerManualEn.titleEn;
          if (bannerManualEn.subtitleEn !== undefined) manualEnUpdates.subtitleEn = bannerManualEn.subtitleEn;
          if (bannerManualEn.altTextEn !== undefined) manualEnUpdates.altTextEn = bannerManualEn.altTextEn;
          if (bannerManualEn.buttonTextEn !== undefined) manualEnUpdates.buttonTextEn = bannerManualEn.buttonTextEn;
          manualEnUpdates.translationMeta = {
            ...(editingBanner.translationMeta || { status: 'idle' as const }),
            manualOverrides: Array.from(bannerManualEn.manualOverrides)
          };
        }
        await updateBanner(editingBanner.id, {
          title: cleanTitle,
          subtitle: cleanSubtitle,
          imageUrl: trimmedImageUrl,
          mobileImageUrl: cleanMobileUrl,
          altText: cleanAltText,
          linkType: formData.linkType,
          linkValue: cleanLinkValue,
          buttonText: cleanButtonText,
          isActive: formData.isActive,
          startDate: cleanStartDate,
          endDate: cleanEndDate,
          objectFit: formData.objectFit,
          ...manualEnUpdates
        });
        setBannerManualEn({ dirty: false, manualOverrides: [] });
        showFeedback('تم تحديث البنر بنجاح في قاعدة البيانات ✅');
      } else {
        const nextOrder =
          banners.reduce((max, b) => Math.max(max, Number(b.order) || 0), 0) + 1;
        const newPayload: Omit<Banner, 'id' | 'createdAt' | 'updatedAt'> = {
          title: cleanTitle,
          imageUrl: trimmedImageUrl,
          altText: cleanAltText,
          linkType: formData.linkType,
          isActive: formData.isActive,
          order: Math.min(1000, nextOrder),
          objectFit: formData.objectFit,
          ...(cleanSubtitle ? { subtitle: cleanSubtitle } : {}),
          ...(cleanMobileUrl ? { mobileImageUrl: cleanMobileUrl } : {}),
          ...(cleanLinkValue ? { linkValue: cleanLinkValue } : {}),
          ...(cleanButtonText ? { buttonText: cleanButtonText } : {}),
          ...(cleanStartDate ? { startDate: cleanStartDate } : {}),
          ...(cleanEndDate ? { endDate: cleanEndDate } : {})
        };
        await addBanner(newPayload);
        showFeedback('تم إضافة البنر ونشره بنجاح في المتجر ✅');
      }

      setIsModalOpen(false);
    } catch (err: unknown) {
      setErrorMessage(formatBannerFirestoreErrorAr(err, editingBanner ? 'تحديث البنر' : 'إضافة البنر'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBanner = async (bannerId: string) => {
    setErrorMessage(null);
    try {
      await deleteBanner(bannerId);
      setConfirmDeleteId(null);
      showFeedback('تم حذف البنر بنجاح');
    } catch (err: unknown) {
      setErrorMessage(formatBannerFirestoreErrorAr(err, 'حذف البنر'));
    }
  };

  const handleToggleActive = async (banner: Banner) => {
    setErrorMessage(null);
    try {
      await updateBanner(banner.id, { isActive: !banner.isActive });
      showFeedback(banner.isActive ? 'تم تعطيل البنر' : 'تم تفعيل البنر');
    } catch (err: unknown) {
      setErrorMessage(formatBannerFirestoreErrorAr(err, 'تغيير حالة البنر'));
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= banners.length) return;

    const reordered = [...banners];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setErrorMessage(null);
    try {
      await reorderBanners(reordered);
      showFeedback('تم تحديث ترتيب البنرات');
    } catch (err: unknown) {
      setErrorMessage(formatBannerFirestoreErrorAr(err, 'تحديث ترتيب البنرات'));
    }
  };

  const showFeedback = (msg: string) => {
    setSaveSuccessMessage(msg);
    setTimeout(() => setSaveSuccessMessage(null), 3500);
  };

  const describeBannerDestination = (banner: Banner) => {
    if (!banner.linkType || banner.linkType === 'none' || !banner.linkValue) {
      return 'بدون وجهة (صورة عرض فقط)';
    }
    if (banner.linkType === 'product') {
      const prod = products.find((p) => p.id === banner.linkValue);
      return prod ? `منتج: ${prod.name}` : `منتج: ${banner.linkValue}`;
    }
    if (banner.linkType === 'category') {
      const cat = categories.find((c) => c.slug === banner.linkValue);
      return cat ? `قسم: ${cat.name}` : `قسم: ${banner.linkValue}`;
    }
    if (banner.linkType === 'custom') {
      return `رابط يدوي: ${banner.linkValue}`;
    }
    return `صفحة: ${banner.linkValue}`;
  };

  return (
    <div className="space-y-8 animate-fadeIn">
      {saveSuccessMessage && (
        <div className="fixed bottom-6 left-6 z-50 bg-emerald-700 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-2 text-xs font-bold animate-fadeIn border border-emerald-500">
          <CheckCircle2 className="w-4 h-4 text-emerald-200" />
          <span>{saveSuccessMessage}</span>
        </div>
      )}

      {!isModalOpen && errorMessage && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-500 hover:text-red-800 p-1 cursor-pointer"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header & Main Actions */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#FFF0F4] text-[#AD647D]">
              <ImageIcon className="w-5 h-5 text-[#C9A46A]" />
            </span>
            <h3 className="text-base font-bold text-[#2D141E]">
              إدارة البنرات الرئيسية (Hero Banners Slider)
            </h3>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            تحكم كامل بكل بنر بشكل مستقل: رفع الصور، العنوان والوصف، تخصيص زر الإجراء أو إخفاؤه، وربط الزر بمنتج مباشر أو برابط URL مخصص.
          </p>
        </div>

        <button
          type="button"
          data-testid="add-banner-button"
          onClick={handleOpenAddModal}
          className="py-3 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-2xl shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة بنر رئيسي جديد</span>
        </button>
      </div>

      {/* Global Slider Settings Card */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 space-y-5 shadow-xs">
        <h4 className="text-xs font-bold text-[#AD647D] flex items-center gap-2 border-b border-pink-100 pb-3">
          <Sliders className="w-4 h-4" />
          <span>إعدادات السلايدر والتحكم في الانتقال</span>
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-[#2D141E] block">التبديل التلقائي</span>
              <span className="text-[10px] text-gray-500">الانتقال الدائري بين البنرات</span>
            </div>
            <input
              type="checkbox"
              checked={bannerSliderSettings.autoPlay}
              onChange={(e) => updateBannerSliderSettings({ autoPlay: e.target.checked })}
              className="w-4 h-4 accent-[#AD647D] cursor-pointer"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-1">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-[#2D141E]">مدة الانتقال التلقائي</span>
              <span className="font-bold text-[#AD647D]">{bannerSliderSettings.intervalSeconds || 2} ثوانٍ</span>
            </div>
            <input
              type="range"
              min="2"
              max="8"
              step="1"
              value={bannerSliderSettings.intervalSeconds || 2}
              onChange={(e) => updateBannerSliderSettings({ intervalSeconds: Number(e.target.value) })}
              className="w-full accent-[#AD647D] cursor-pointer"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-[#2D141E] block">إيقاف عند اللمس/المرور</span>
              <span className="text-[10px] text-gray-500">تجميد التبديل أثناء تفاعل الزائر</span>
            </div>
            <input
              type="checkbox"
              checked={bannerSliderSettings.pauseOnHover}
              onChange={(e) => updateBannerSliderSettings({ pauseOnHover: e.target.checked })}
              className="w-4 h-4 accent-[#AD647D] cursor-pointer"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-[#2D141E] block">أسهم ومؤشرات السلايدر</span>
              <span className="text-[10px] text-gray-500">إظهار أزرار التنقل ونقاط التتابع</span>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[10px] text-gray-600 flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bannerSliderSettings.showArrows}
                  onChange={(e) => updateBannerSliderSettings({ showArrows: e.target.checked })}
                  className="accent-[#AD647D]"
                />
                <span>أسهم</span>
              </label>
              <label className="text-[10px] text-gray-600 flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bannerSliderSettings.showDots}
                  onChange={(e) => updateBannerSliderSettings({ showDots: e.target.checked })}
                  className="accent-[#AD647D]"
                />
                <span>نقاط</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Banners List */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-pink-100 pb-3">
          <h4 className="text-xs font-bold text-[#2D141E]">
            قائمة البنرات ({banners.length})
          </h4>
          <span className="text-[11px] text-[#AD647D]">
            يمكنك ترتيب البنرات باستخدام أسهم الصعود والنزول
          </span>
        </div>

        {banners.length === 0 ? (
          <div className="p-12 text-center text-gray-400 space-y-3">
            <ImageIcon className="w-12 h-12 text-pink-200 mx-auto" />
            <p className="text-xs font-bold">لا توجد بنرات مضافة حتى الآن.</p>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="text-xs text-[#AD647D] font-bold hover:underline"
            >
              + إضافة أول بنر تسويقي
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {banners.map((banner, index) => (
              <div
                key={banner.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  banner.isActive
                    ? 'bg-white border-[#F8DDE6] hover:border-[#AD647D]/50'
                    : 'bg-gray-50 border-gray-200 opacity-65'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <div className="w-28 sm:w-36 h-16 sm:h-20 rounded-xl overflow-hidden bg-gray-100 border border-[#F8DDE6] shrink-0 relative">
                    <img
                      src={banner.imageUrl}
                      alt={banner.altText}
                      className="w-full h-full object-contain"
                    />
                    {banner.mobileImageUrl && (
                      <span
                        className="absolute bottom-1 left-1 bg-black/60 text-white text-[9px] px-1 py-0.2 rounded-sm font-mono"
                        title="يتضمن نسخة مخصصة للجوال"
                      >
                        +جوال
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-5 h-5 rounded-full bg-[#FFF0F4] text-[#AD647D] text-[11px] font-bold flex items-center justify-center shrink-0">
                        {index + 1}
                      </span>
                      <h5 className="text-xs font-bold text-[#2D141E] truncate">
                        {banner.title || 'بنر بدون عنوان'}
                      </h5>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          banner.isActive
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-gray-200 text-gray-700 border-gray-300'
                        }`}
                      >
                        {banner.isActive ? 'مفعّل بالمتجر' : 'معطّل مؤقتاً'}
                      </span>
                    </div>

                    {banner.subtitle && (
                      <p className="text-[11px] text-gray-500 line-clamp-1">{banner.subtitle}</p>
                    )}

                    <div className="flex items-center gap-3 text-[10px] text-gray-500 flex-wrap">
                      <span className="flex items-center gap-1 text-[#AD647D] font-semibold">
                        <Link2 className="w-3 h-3" />
                        <span>{describeBannerDestination(banner)}</span>
                      </span>
                      {banner.buttonText?.trim() ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#FFF0F4] text-[#AD647D] font-bold border border-[#F8DDE6]">
                          زر: {banner.buttonText}
                        </span>
                      ) : (
                        <span className="text-gray-400">الزر مخفي</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => handleMove(index, 'up')}
                    className="p-2 rounded-xl border border-[#F8DDE6] hover:bg-pink-50 text-[#AD647D] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                    title="تحريك لأعلى"
                  >
                    <MoveUp className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={index === banners.length - 1}
                    onClick={() => handleMove(index, 'down')}
                    className="p-2 rounded-xl border border-[#F8DDE6] hover:bg-pink-50 text-[#AD647D] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                    title="تحريك لأسفل"
                  >
                    <MoveDown className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleActive(banner)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      banner.isActive
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-gray-100 border-gray-300 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {banner.isActive ? 'تعطيل' : 'تفعيل'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(banner)}
                    className="p-2 rounded-xl bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] hover:bg-[#F8DDE6] transition cursor-pointer"
                    title="تعديل البنر"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === banner.id ? (
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2 py-1">
                      <button
                        type="button"
                        onClick={() => handleDeleteBanner(banner.id)}
                        className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 cursor-pointer"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-lg bg-white text-gray-600 text-[11px] font-bold border border-gray-200 hover:bg-gray-100 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(banner.id)}
                      className="p-2 rounded-xl bg-red-50 border border-red-200 text-red-600 hover:bg-red-100 transition cursor-pointer"
                      title="حذف البنر"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODAL: ADD / EDIT BANNER */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs overflow-y-auto animate-fadeIn">
          <div className="relative w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-[#F8DDE6] overflow-hidden my-6 max-h-[92vh] flex flex-col justify-between">
            <div className="p-4 sm:p-5 border-b border-[#F8DDE6] bg-[#FFF9FA] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-[#AD647D]" />
                <h3 className="text-base font-bold text-[#2D141E]">
                  {editingBanner ? 'تعديل بيانات البنر الرئيسي' : 'إضافة بنر رئيسي جديد'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-pink-100 text-[#AD647D] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBanner} className="p-4 sm:p-6 overflow-y-auto space-y-5">
              {errorMessage && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                  {lastFailedUploadRef.current && (
                    <button
                      type="button"
                      disabled={isUploading || isUploadingMobile}
                      onClick={() => {
                        const failed = lastFailedUploadRef.current;
                        if (failed) void runBannerUpload(failed.file, failed.target);
                      }}
                      className="px-3 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>إعادة المحاولة</span>
                    </button>
                  )}
                </div>
              )}

              {bannerUploadNotice && (
                <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-[11px]">
                  {bannerUploadNotice}
                </div>
              )}

              {/* 1. Banner Image Uploads */}
              <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                      <Monitor className="w-4 h-4 text-[#AD647D]" />
                      <span>1. صورة البنر للكمبيوتر (مطلوبة — تُعرض كاملة دون قص)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => desktopFileInputRef.current?.click()}
                      disabled={isUploading}
                      className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {isUploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>
                        {isUploading && desktopUploadProgress !== null
                          ? `جاري الرفع ${desktopUploadProgress}%`
                          : 'رفع صورة من جهازك'}
                      </span>
                    </button>
                    <input
                      type="file"
                      ref={desktopFileInputRef}
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleDesktopFileChange}
                      className="hidden"
                    />
                  </div>

                  {isUploading && desktopUploadProgress !== null && (
                    <div className="w-full h-1.5 rounded-full bg-pink-100 overflow-hidden">
                      <div
                        className="h-full bg-[#AD647D] transition-all duration-200"
                        style={{ width: `${Math.max(4, Math.min(100, desktopUploadProgress))}%` }}
                      />
                    </div>
                  )}

                  <input
                    type="url"
                    required
                    placeholder="https://example.com/banner.jpg أو اضغط رفع صورة من جهازك"
                    value={formData.imageUrl}
                    onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2.5 text-xs text-left font-mono focus:border-[#AD647D] focus:outline-hidden"
                    dir="ltr"
                  />
                </div>

                <div className="space-y-2 pt-2 border-t border-pink-100/70">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 text-[#C9A46A]" />
                      <span>صورة خاصة للجوال (اختيارية — مناسبة للصور الطولية)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => mobileFileInputRef.current?.click()}
                      disabled={isUploadingMobile}
                      className="text-xs font-bold text-[#C9A46A] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {isUploadingMobile ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>
                        {isUploadingMobile && mobileUploadProgress !== null
                          ? `جاري الرفع ${mobileUploadProgress}%`
                          : 'رفع صورة للجوال'}
                      </span>
                    </button>
                    <input
                      type="file"
                      ref={mobileFileInputRef}
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleMobileFileChange}
                      className="hidden"
                    />
                  </div>

                  {isUploadingMobile && mobileUploadProgress !== null && (
                    <div className="w-full h-1.5 rounded-full bg-amber-100 overflow-hidden">
                      <div
                        className="h-full bg-[#C9A46A] transition-all duration-200"
                        style={{ width: `${Math.max(4, Math.min(100, mobileUploadProgress))}%` }}
                      />
                    </div>
                  )}

                  <input
                    type="url"
                    placeholder="رابط صورة مخصصة لشاشات الجوال (اختياري)"
                    value={formData.mobileImageUrl}
                    onChange={(e) => setFormData({ ...formData, mobileImageUrl: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2.5 text-xs text-left font-mono focus:border-[#AD647D] focus:outline-hidden"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* 2. Title & Optional Short Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    2. عنوان البنر
                  </label>
                  <input
                    type="text"
                    placeholder="مثال: باقات الوردي والأبيض الملكية"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    3. وصف مختصر (اختياري)
                  </label>
                  <input
                    type="text"
                    placeholder="مثال: ورود هولندية طبيعية بتغليف شمعي فاخر"
                    value={formData.subtitle}
                    onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
                    className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* 3. Destination Mode Selector (2 primary options + category/page/none) */}
              <div className="p-4 rounded-2xl bg-[#FFFDFD] border border-[#F8DDE6] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <label className="text-xs font-bold text-[#2D141E] flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-[#AD647D]" />
                    <span>4. وجهة البنر عند الضغط (اختياري)</span>
                  </label>
                  <span className="text-[10px] text-gray-400">
                    اختر ربط البنر بمنتج مباشرة أو إدخال رابط URL يدوي
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <button
                    type="button"
                    data-testid="banner-dest-product"
                    onClick={() => handleLinkTypeSelect('product')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      formData.linkType === 'product'
                        ? 'bg-[#AD647D] text-white border-[#AD647D] shadow-xs'
                        : 'bg-[#FFF9FA] text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                    <span>منتج من المتجر</span>
                  </button>

                  <button
                    type="button"
                    data-testid="banner-dest-custom"
                    onClick={() => handleLinkTypeSelect('custom')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      formData.linkType === 'custom'
                        ? 'bg-[#AD647D] text-white border-[#AD647D] shadow-xs'
                        : 'bg-[#FFF9FA] text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>رابط URL يدوي</span>
                  </button>

                  <button
                    type="button"
                    data-testid="banner-dest-category"
                    onClick={() => handleLinkTypeSelect('category')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      formData.linkType === 'category'
                        ? 'bg-[#AD647D] text-white border-[#AD647D] shadow-xs'
                        : 'bg-[#FFF9FA] text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                    }`}
                  >
                    قسم / مجموعة
                  </button>

                  <button
                    type="button"
                    data-testid="banner-dest-page"
                    onClick={() => handleLinkTypeSelect('page')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      formData.linkType === 'page'
                        ? 'bg-[#AD647D] text-white border-[#AD647D] shadow-xs'
                        : 'bg-[#FFF9FA] text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                    }`}
                  >
                    صفحة بالمتجر
                  </button>

                  <button
                    type="button"
                    data-testid="banner-dest-none"
                    onClick={() => handleLinkTypeSelect('none')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition cursor-pointer col-span-2 sm:col-span-1 ${
                      formData.linkType === 'none'
                        ? 'bg-[#2D141E] text-white border-[#2D141E] shadow-xs'
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    بدون وجهة
                  </button>
                </div>

                {formData.linkType === 'product' && (
                  <div className="space-y-2.5 pt-2">
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="ابحث داخل المنتجات لاختيار منتج بسرعة..."
                        value={productPickerFilter}
                        onChange={(e) => setProductPickerFilter(e.target.value)}
                        className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 pr-8 pl-3 text-xs focus:border-[#AD647D] focus:outline-hidden"
                      />
                      <Search className="w-3.5 h-3.5 text-[#AD647D] absolute right-2.5 top-2.5 pointer-events-none" />
                    </div>

                    <select
                      data-testid="banner-product-select"
                      value={formData.linkValue}
                      onChange={(e) => setFormData({ ...formData, linkValue: e.target.value })}
                      className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    >
                      <option value="">-- اختر المنتج المرتبط بالبنر --</option>
                      {filteredProductsForPicker.map((p) => {
                        const disc = resolveProductDiscount(p);
                        return (
                          <option key={p.id} value={p.id}>
                            🌸 {p.name} —{' '}
                            {disc.hasDiscount
                              ? `${formatCurrencyAmount(disc.currentPrice)} ر.س (خصم ${disc.discountPercent}% بدل ${formatCurrencyAmount(p.price)})`
                              : `${formatCurrencyAmount(p.price)} ر.س`}
                          </option>
                        );
                      })}
                    </select>

                    {selectedProductObj && (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#FFF9FA] border border-[#F8DDE6]">
                        {selectedProductObj.image && (
                          <img
                            src={selectedProductObj.image}
                            alt={selectedProductObj.name}
                            className="w-10 h-10 rounded-lg object-cover border border-[#F8DDE6] shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#2D141E] truncate">
                            {selectedProductObj.name}
                          </div>
                          <div className="text-[10px] text-[#AD647D]">
                            سيتم فتح صفحة تفاصيل هذا المنتج مباشرة عند ضغط العميل على البنر
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {formData.linkType === 'custom' && (
                  <div className="space-y-1.5 pt-2">
                    <label className="block text-[11px] font-bold text-gray-700">
                      أدخل رابط URL يدوي (داخلي أو خارجي)
                    </label>
                    <input
                      type="text"
                      data-testid="banner-custom-url-input"
                      placeholder="https://example.com/offer أو /products"
                      value={formData.linkValue}
                      onChange={(e) => setFormData({ ...formData, linkValue: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden font-mono"
                      dir="ltr"
                    />
                    <span className="text-[10px] text-gray-400 block">
                      يقبل الروابط الخارجية الكاملة (https://...) أو روابط أقسام المتجر (/products أو /packages).
                    </span>
                  </div>
                )}

                {formData.linkType === 'category' && (
                  <div className="pt-2">
                    <select
                      value={formData.linkValue}
                      onChange={(e) => setFormData({ ...formData, linkValue: e.target.value })}
                      className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {formData.linkType === 'page' && (
                  <div className="pt-2">
                    <select
                      value={formData.linkValue}
                      onChange={(e) => setFormData({ ...formData, linkValue: e.target.value })}
                      className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    >
                      <option value="products">كافة الباقات والمنتجات</option>
                      <option value="packages">البكجات والمجموعات</option>
                      <option value="categories">تصفح الأقسام</option>
                      <option value="tracking">تتبع الطلبات والشحنات</option>
                      <option value="affiliate">بوابة التسويق بالعمولة</option>
                      <option value="about">من نحن - قصة فلورا فاتن</option>
                      <option value="contact">اتصل بنا</option>
                    </select>
                  </div>
                )}
              </div>

              {/* 4. CTA Button Text, Presets & Hide Toggle */}
              <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                    <div>
                      <span className="text-xs font-bold text-[#2D141E] block">
                        5. زر الإجراء داخل البنر (CTA)
                      </span>
                      <span className="text-[10px] text-gray-500">
                        يمكنك إظهار الزر مع نص مخصص أو إخفاؤه لعرض صورة البنر فقط
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="banner-toggle-cta-button"
                    disabled={formData.linkType === 'none'}
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        showCtaButton: !prev.showCtaButton,
                        buttonText: !prev.showCtaButton && !prev.buttonText.trim() ? 'تسوق الآن' : prev.buttonText
                      }))
                    }
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                      formData.showCtaButton && formData.linkType !== 'none'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-gray-100 border-gray-300 text-gray-600'
                    }`}
                  >
                    {formData.showCtaButton && formData.linkType !== 'none' ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>الزر ظاهر</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>الزر مخفي</span>
                      </>
                    )}
                  </button>
                </div>

                {formData.showCtaButton && formData.linkType !== 'none' && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      data-testid="banner-cta-text-input"
                      placeholder="اكتب نص الزر أو اختر من الخيارات السريعة أدناه"
                      value={formData.buttonText}
                      onChange={(e) => setFormData({ ...formData, buttonText: e.target.value })}
                      className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    />

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-gray-500 ml-1">اختيارات سريعة:</span>
                      {CTA_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setFormData({ ...formData, buttonText: preset })}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                            formData.buttonText.trim() === preset
                              ? 'bg-[#AD647D] text-white border-[#AD647D]'
                              : 'bg-white text-[#AD647D] border-[#F8DDE6] hover:bg-pink-50'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Alt Text & Active Switch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    النص البديل للصورة (Alt Text)
                  </label>
                  <input
                    type="text"
                    placeholder="مثال: باقة جوري هولندية فاخرة بتغليف وردي"
                    value={formData.altText}
                    onChange={(e) => setFormData({ ...formData, altText: e.target.value })}
                    className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-2.5 text-xs focus:border-[#AD647D] focus:outline-hidden"
                  />
                </div>

                <div className="flex items-center gap-3 pt-4">
                  <input
                    type="checkbox"
                    id="bannerActiveCheckbox"
                    checked={formData.isActive}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                    className="w-4 h-4 accent-[#AD647D] cursor-pointer"
                  />
                  <label htmlFor="bannerActiveCheckbox" className="text-xs font-bold text-gray-700 cursor-pointer">
                    تفعيل البنر وإظهاره في المتجر فوراً
                  </label>
                </div>
              </div>

              {/* Live Preview Inside Modal */}
              {formData.imageUrl && (
                <div className="space-y-2 pt-2 border-t border-pink-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#AD647D] flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة فورية لتصميم البنر</span>
                    </span>
                    <div className="flex items-center gap-1 bg-pink-50 p-0.5 rounded-lg border border-[#F8DDE6]">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('desktop')}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition ${
                          previewMode === 'desktop' ? 'bg-[#AD647D] text-white' : 'text-gray-600'
                        }`}
                      >
                        الكمبيوتر
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('mobile')}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition ${
                          previewMode === 'mobile' ? 'bg-[#AD647D] text-white' : 'text-gray-600'
                        }`}
                      >
                        الجوال
                      </button>
                    </div>
                  </div>

                  <div
                    dir="rtl"
                    className={`mx-auto rounded-2xl overflow-hidden border border-[#F8DDE6] shadow-sm bg-[#FFFDFD] grid ${previewMode === 'mobile' ? 'max-w-xs grid-cols-1' : (formData.title || formData.subtitle || (formData.showCtaButton && formData.linkType !== 'none' && formData.buttonText.trim())) ? 'w-full grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : 'w-full grid-cols-1'}`}
                  >
                    <div className={`flex items-center justify-center min-w-0 overflow-hidden bg-gradient-to-br from-[#F3E3E4] via-[#FCF6F2] to-[#EFDCE5] p-2 ${previewMode === 'mobile' ? 'h-[340px]' : 'order-2 h-72'}`}>
                      <img
                        src={
                          previewMode === 'mobile' && formData.mobileImageUrl
                            ? formData.mobileImageUrl
                            : formData.imageUrl
                        }
                        alt="معاينة"
                        className="block max-w-full max-h-full w-auto h-auto object-contain object-center shadow-sm"
                      />
                    </div>
                    {(formData.title ||
                      formData.subtitle ||
                      (formData.showCtaButton && formData.linkType !== 'none' && formData.buttonText.trim())) && (
                      <div className={`flex flex-col justify-center min-w-0 gap-2 p-4 text-right bg-[#FFFDFD] ${previewMode === 'mobile' ? 'border-t border-[#F0DAE2]' : 'order-1'}`}>
                        <div className="h-px w-8 bg-[#C9A46A]" aria-hidden="true" />
                        {formData.title && (
                          <h4 className="text-base font-bold font-serif-lux text-[#2D141E] break-words">{formData.title}</h4>
                        )}
                        {formData.subtitle && (
                          <p className="text-xs text-[#6B4050] leading-relaxed break-words">{formData.subtitle}</p>
                        )}
                        {formData.showCtaButton &&
                          formData.linkType !== 'none' &&
                          formData.buttonText.trim() && (
                            <span className="mt-1 text-xs font-bold px-4 py-2 bg-[#AD647D] rounded-full self-start text-white break-words max-w-full">
                              {formData.buttonText.trim()}
                            </span>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Schedule Dates (Optional) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FFF9FA] p-3.5 rounded-2xl border border-[#F8DDE6]">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#AD647D]" />
                    <span>تاريخ بدء العرض (اختياري)</span>
                  </label>
                  <input
                    type="date"
                    value={formData.startDate}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-gray-400 block mt-1">
                    اتركه فارغاً ليظهر البنر فور حفظه مباشرة.
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#C9A46A]" />
                    <span>تاريخ انتهاء العرض (اختياري)</span>
                  </label>
                  <input
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs focus:border-[#AD647D] focus:outline-hidden"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-gray-400 block mt-1">
                    اتركه فارغاً لاستمرار العرض دون تاريخ انتهاء.
                  </span>
                </div>
              </div>

              {/* Auto-Translation Status & Manual Override Preview */}
              <TranslationStatusPanel
                entityType="banner"
                entityId={editingBanner?.id}
                meta={
                  bannerManualEn.dirty
                    ? {
                        ...(editingBanner?.translationMeta || { status: 'idle' as const }),
                        manualOverrides: bannerManualEn.manualOverrides
                      }
                    : editingBanner?.translationMeta
                }
                compact
                fields={[
                  {
                    key: 'title',
                    label: 'عنوان البنر (EN)',
                    arValue: formData.title,
                    enValue: bannerManualEn.dirty && bannerManualEn.titleEn !== undefined ? bannerManualEn.titleEn : editingBanner?.titleEn
                  },
                  {
                    key: 'subtitle',
                    label: 'الوصف الفرعي (EN)',
                    arValue: formData.subtitle,
                    enValue: bannerManualEn.dirty && bannerManualEn.subtitleEn !== undefined ? bannerManualEn.subtitleEn : editingBanner?.subtitleEn,
                    multiline: true
                  },
                  {
                    key: 'altText',
                    label: 'النص البديل للصورة (EN)',
                    arValue: formData.altText,
                    enValue: bannerManualEn.dirty && bannerManualEn.altTextEn !== undefined ? bannerManualEn.altTextEn : editingBanner?.altTextEn
                  },
                  {
                    key: 'buttonText',
                    label: 'نص الزر (EN)',
                    arValue: formData.buttonText,
                    enValue: bannerManualEn.dirty && bannerManualEn.buttonTextEn !== undefined ? bannerManualEn.buttonTextEn : editingBanner?.buttonTextEn
                  }
                ]}
                onManualChange={(key, nextValue, markAsManual) => {
                  const baseManual = new Set(
                    bannerManualEn.dirty
                      ? bannerManualEn.manualOverrides
                      : editingBanner?.translationMeta?.manualOverrides || []
                  );
                  if (markAsManual && nextValue.trim()) baseManual.add(key);
                  setBannerManualEn((prev) => ({
                    ...prev,
                    dirty: true,
                    manualOverrides: Array.from(baseManual),
                    ...(key === 'title' ? { titleEn: nextValue } : {}),
                    ...(key === 'subtitle' ? { subtitleEn: nextValue } : {}),
                    ...(key === 'altText' ? { altTextEn: nextValue } : {}),
                    ...(key === 'buttonText' ? { buttonTextEn: nextValue } : {})
                  }));
                }}
              />

              {/* Bottom Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#F8DDE6]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="py-2.5 px-5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 transition cursor-pointer disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="banner-save-button"
                  disabled={isSaving || isUploading || isUploadingMobile}
                  className="py-2.5 px-6 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-xs font-bold text-white transition flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>
                    {isSaving
                      ? 'جاري الحفظ...'
                      : editingBanner
                        ? 'حفظ التعديلات'
                        : 'نشر البنر في المتجر'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
