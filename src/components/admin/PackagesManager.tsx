import React, { useState, useRef } from 'react';
import {
  Package,
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Upload,
  RefreshCw,
  Gift,
  Search,
  X,
  Check,
  AlertTriangle,
  Sparkles,
  Image as ImageIcon,
  QrCode
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { GiftPackage, OccasionInfo, PackageContentItem } from '../../types';
import { resolveCurrentPackagePrice } from '../../lib/shareLinks';
import { AdminShareQrSection } from './AdminShareQrSection';
import { ItemCustomizationEditor } from './ItemCustomizationEditor';
import { TranslationStatusPanel } from './TranslationStatusPanel';
import { ShareItemModal, ShareItemTarget } from '../common/ShareItemModal';
import {
  validateCustomAddonsInput,
  validateCustomSizesInput
} from '../../lib/discountUtils';
import {
  DEFAULT_MAX_IMAGE_BYTES,
  StoreMediaUploadResult,
  validateAdminImageFile
} from '../../lib/mediaUpload';

export const PackagesManager: React.FC = () => {
  const {
    packages,
    products,
    occasions,
    savePackage,
    togglePackageActive,
    deletePackage,
    reorderPackages,
    uploadPackageImage,
    saveOccasion,
    deleteOccasion
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [occasionFilter, setOccasionFilter] = useState<string>('all');

  // Package Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<Partial<GiftPackage> | null>(null);
  const [pkgShareTarget, setPkgShareTarget] = useState<ShareItemTarget | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [newImageUrl, setNewImageUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastFailedPackageFileRef = useRef<File | null>(null);

  // Builder state for adding linked product inside package modal
  const [selectedProdIdToAdd, setSelectedProdIdToAdd] = useState<string>(products[0]?.id || '');
  const [selectedColorIdToAdd, setSelectedColorIdToAdd] = useState<string>('');
  const [qtyToAdd, setQtyToAdd] = useState<number>(1);

  // Quick inline custom occasion creator inside package modal
  const [quickOccName, setQuickOccName] = useState('');
  const [quickOccEmoji, setQuickOccEmoji] = useState('🎁');
  const [isCreatingQuickOcc, setIsCreatingQuickOcc] = useState(false);

  // Occasions Manager Modal state
  const [isOccasionsModalOpen, setIsOccasionsModalOpen] = useState(false);
  const [editingOccasion, setEditingOccasion] = useState<Partial<OccasionInfo> | null>(null);
  const [isSavingOccasion, setIsSavingOccasion] = useState(false);

  const sortedPackages = [...packages].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

  const filteredPackages = sortedPackages.filter((pkg) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && pkg.isActive) ||
      (statusFilter === 'hidden' && !pkg.isActive);
    const matchesOccasion =
      occasionFilter === 'all' ||
      (pkg.occasionIds && pkg.occasionIds.includes(occasionFilter));
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      pkg.name.toLowerCase().includes(q) ||
      (pkg.nameEn && pkg.nameEn.toLowerCase().includes(q)) ||
      pkg.description.toLowerCase().includes(q);
    return matchesStatus && matchesOccasion && matchesSearch;
  });

  const activeCount = packages.filter(p => p.isActive).length;
  const hiddenCount = packages.filter(p => !p.isActive).length;

  const openCreateModal = () => {
    const firstProd = products[0];
    setSelectedProdIdToAdd(firstProd?.id || '');
    setSelectedColorIdToAdd('');
    setQtyToAdd(1);
    setNewImageUrl('');
    setEditingPkg({
      name: '',
      nameEn: '',
      description: '',
      descriptionEn: '',
      image: '',
      images: [],
      price: 299,
      originalPrice: undefined,
      items: [],
      occasionIds: occasions[0]?.id ? [occasions[0].id] : [],
      sizes: [],
      addons: [],
      isActive: true,
      displayOrder: packages.length + 1,
      allowCardMessage: true
    });
    setIsModalOpen(true);
  };

  const openEditModal = (pkg: GiftPackage) => {
    const firstProd = products[0];
    setSelectedProdIdToAdd(firstProd?.id || '');
    setSelectedColorIdToAdd('');
    setQtyToAdd(1);
    setNewImageUrl('');
    setEditingPkg({
      ...pkg,
      images: pkg.images && pkg.images.length > 0 ? pkg.images : (pkg.image ? [pkg.image] : []),
      items: [...(pkg.items || [])],
      occasionIds: [...(pkg.occasionIds || [])],
      sizes: [...(pkg.sizes || [])],
      addons: [...(pkg.addons || [])]
    });
    setIsModalOpen(true);
  };

  const runPackageImageUpload = async (file: File) => {
    if (!editingPkg) return;
    setUploadError(null);
    setUploadNotice(null);

    const validation = await validateAdminImageFile(file, DEFAULT_MAX_IMAGE_BYTES);
    if (!validation.valid) {
      lastFailedPackageFileRef.current = null;
      setUploadError(validation.error || 'يرجى اختيار ملف صورة صالح (PNG, JPG, JPEG, WebP).');
      return;
    }

    lastFailedPackageFileRef.current = file;
    try {
      setIsUploadingImage(true);
      setUploadProgress(0);
      const outcomeBox: { current: StoreMediaUploadResult | null } = { current: null };
      const url = await uploadPackageImage(file, {
        onProgress: (info) => setUploadProgress(info.percent),
        onResult: (res) => {
          outcomeBox.current = res;
        }
      });
      lastFailedPackageFileRef.current = null;
      setEditingPkg(prev => {
        if (!prev) return prev;
        const currentImgs = prev.images || [];
        const updatedImgs = Array.from(new Set([...currentImgs, url]));
        return {
          ...prev,
          image: prev.image || url,
          images: updatedImgs
        };
      });
      if (outcomeBox.current?.warningAr) {
        setUploadNotice(outcomeBox.current.warningAr);
      }
    } catch (err: any) {
      setUploadError(err?.message || 'تعذر رفع صورة الباقة. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsUploadingImage(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingPkg) return;
    await runPackageImageUpload(file);
  };

  const handleAddImageUrl = () => {
    const clean = newImageUrl.trim();
    if (!clean || !editingPkg) return;
    const currentImgs = editingPkg.images || [];
    const updatedImgs = Array.from(new Set([...currentImgs, clean]));
    setEditingPkg({
      ...editingPkg,
      image: editingPkg.image || clean,
      images: updatedImgs
    });
    setNewImageUrl('');
  };

  const handleRemoveImage = (imgUrl: string) => {
    if (!editingPkg) return;
    const updatedImgs = (editingPkg.images || []).filter(u => u !== imgUrl);
    setEditingPkg({
      ...editingPkg,
      images: updatedImgs,
      image: editingPkg.image === imgUrl ? (updatedImgs[0] || '') : editingPkg.image
    });
  };

  const selectedProductObj = products.find(p => p.id === selectedProdIdToAdd);
  const selectedProductColors = (selectedProductObj?.colors || []).filter(c => c.isActive !== false);

  const handleAddProductItemToPkg = () => {
    if (!editingPkg || !selectedProductObj) return;
    if (selectedProductColors.length > 0 && !selectedColorIdToAdd) {
      alert('يرجى تحديد لون المنتج المطلوب إضافته للباقة');
      return;
    }

    const chosenColor = selectedProductColors.find(c => c.id === selectedColorIdToAdd);
    const currentItems = [...(editingPkg.items || [])];
    const existingIdx = currentItems.findIndex(
      it => it.productId === selectedProductObj.id && (it.colorId || '') === (chosenColor?.id || '')
    );

    if (existingIdx > -1) {
      currentItems[existingIdx] = {
        ...currentItems[existingIdx],
        quantity: currentItems[existingIdx].quantity + Math.max(1, qtyToAdd)
      };
    } else {
      const newItem: PackageContentItem = {
        productId: selectedProductObj.id,
        productName: selectedProductObj.name,
        ...(selectedProductObj.nameEn ? { productNameEn: selectedProductObj.nameEn } : {}),
        quantity: Math.max(1, qtyToAdd),
        ...(chosenColor ? { colorId: chosenColor.id, colorName: chosenColor.name } : {})
      };
      currentItems.push(newItem);
    }

    setEditingPkg({ ...editingPkg, items: currentItems });
    setQtyToAdd(1);
    setSelectedColorIdToAdd('');
  };

  const handleRemoveProductItem = (idx: number) => {
    if (!editingPkg) return;
    const next = [...(editingPkg.items || [])];
    next.splice(idx, 1);
    setEditingPkg({ ...editingPkg, items: next });
  };

  const handleUpdateItemQty = (idx: number, nextQty: number) => {
    if (!editingPkg) return;
    const next = [...(editingPkg.items || [])];
    next[idx] = { ...next[idx], quantity: Math.max(1, nextQty || 1) };
    setEditingPkg({ ...editingPkg, items: next });
  };

  const handleQuickCreateOccasion = async () => {
    const cleanName = quickOccName.trim();
    if (!cleanName || !editingPkg) return;
    try {
      setIsCreatingQuickOcc(true);
      const newOccId = await saveOccasion({
        name: cleanName,
        nameEn: cleanName,
        emoji: quickOccEmoji.trim() || '🎁',
        description: `تشكيلات وباقات مخصصة لمناسبة ${cleanName}`,
        badge: 'مناسبة مخصصة',
        isActive: true
      });
      const currentOccs = editingPkg.occasionIds || [];
      setEditingPkg({
        ...editingPkg,
        occasionIds: Array.from(new Set([...currentOccs, newOccId]))
      });
      setQuickOccName('');
      setQuickOccEmoji('🎁');
    } catch (err: any) {
      alert('تعذر إضافة المناسبة: ' + (err?.message || ''));
    } finally {
      setIsCreatingQuickOcc(false);
    }
  };

  const handleSavePackageSubmit = async (e: React.FormEvent, keepOpenForQr = false) => {
    e.preventDefault();
    if (!editingPkg) return;
    if (!editingPkg.name?.trim()) {
      alert('يرجى إدخال اسم البكج / الباقة');
      return;
    }
    if (!editingPkg.price || Number(editingPkg.price) < 1) {
      alert('يرجى إدخال سعر صحيح للباقة');
      return;
    }
    if (editingPkg.originalPrice && Number(editingPkg.originalPrice) <= Number(editingPkg.price)) {
      alert('السعر قبل الخصم يجب أن يكون أكبر من السعر الفعلي للباقة (أو اتركه فارغاً)');
      return;
    }
    if (!editingPkg.items || editingPkg.items.length === 0) {
      alert('يرجى ربط منتج واحد على الأقل من كتالوج المتجر داخل البكج لضمان سلامة المخزون');
      return;
    }

    const sizesValidation = validateCustomSizesInput(editingPkg.sizes || []);
    if (!sizesValidation.valid) {
      alert(sizesValidation.error || 'يرجى التحقق من بيانات الأحجام للباقة');
      return;
    }

    const addonsValidation = validateCustomAddonsInput(editingPkg.addons || []);
    if (!addonsValidation.valid) {
      alert(addonsValidation.error || 'يرجى التحقق من بيانات الإضافات الفاخرة للباقة');
      return;
    }

    try {
      setIsSaving(true);
      const savedPkgId = await savePackage({
        ...editingPkg,
        name: editingPkg.name.trim(),
        price: Number(editingPkg.price),
        items: editingPkg.items,
        occasionIds: editingPkg.occasionIds || [],
        sizes: sizesValidation.normalizedSizes,
        addons: addonsValidation.normalizedAddons
      });
      if (keepOpenForQr) {
        setEditingPkg((prev) =>
          prev
            ? {
                ...prev,
                id: savedPkgId,
                sizes: sizesValidation.normalizedSizes,
                addons: addonsValidation.normalizedAddons
              }
            : prev
        );
        return;
      }
      setIsModalOpen(false);
      setEditingPkg(null);
    } catch (err: any) {
      alert('تعذر حفظ الباقة: ' + (err?.message || ''));
    } finally {
      setIsSaving(false);
    }
  };

  const handleMovePackage = async (pkgId: string, direction: 'up' | 'down') => {
    const idx = sortedPackages.findIndex(p => p.id === pkgId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sortedPackages.length) return;
    const reordered = [...sortedPackages];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    await reorderPackages(reordered);
  };

  const handleSaveOccasionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOccasion?.name?.trim()) {
      alert('يرجى إدخال اسم المناسبة');
      return;
    }
    try {
      setIsSavingOccasion(true);
      await saveOccasion({
        ...editingOccasion,
        name: editingOccasion.name.trim()
      });
      setEditingOccasion(null);
    } catch (err: any) {
      alert('حدث خطأ أثناء حفظ المناسبة: ' + (err?.message || ''));
    } finally {
      setIsSavingOccasion(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base sm:text-lg font-black text-[#2D141E] flex items-center gap-2">
              <Package className="w-5 h-5 text-[#AD647D]" />
              <span>إدارة الباقات والبكجات المستقلة</span>
            </h3>
            <span className="text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full font-bold">
              نشط: {activeCount}
            </span>
            {hiddenCount > 0 && (
              <span className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full font-bold">
                مخفي: {hiddenCount}
              </span>
            )}
          </div>
          <p className="text-xs text-gray-500">
            أنشئ باقات مخصصة متعددة المنتجات والصور، واربطها مباشرة بمخزون المنتجات وبالمناسبات دون تعديل الكود.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingOccasion(null);
              setIsOccasionsModalOpen(true);
            }}
            className="py-2.5 px-4 bg-[#FFF9FA] hover:bg-[#FFF0F4] text-[#AD647D] border border-[#F8DDE6] rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
          >
            <Gift className="w-4 h-4 text-[#C9A46A]" />
            <span>إدارة المناسبات ({occasions.length})</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="py-2.5 px-5 bg-gradient-to-r from-[#AD647D] to-[#8C465F] hover:brightness-105 text-white rounded-xl text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة بكج جديد</span>
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="bg-white rounded-2xl border border-[#F8DDE6] p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <input
            type="text"
            placeholder="بحث باسم البكج أو الوصف..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 pr-9 pl-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
          />
          <Search className="w-4 h-4 text-[#AD647D] absolute right-3 top-2.5 pointer-events-none" />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs font-bold"
          >
            <option value="all">جميع الحالات ({packages.length})</option>
            <option value="active">المنشورة فقط ({activeCount})</option>
            <option value="hidden">المخفية فقط ({hiddenCount})</option>
          </select>

          <select
            value={occasionFilter}
            onChange={(e) => setOccasionFilter(e.target.value)}
            className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs font-bold"
          >
            <option value="all">جميع المناسبات</option>
            {occasions.map((occ) => (
              <option key={occ.id} value={occ.id}>
                {occ.emoji} {occ.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Packages List */}
      {filteredPackages.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-12 text-center space-y-3 shadow-xs">
          <Package className="w-10 h-10 text-[#E7A0B4] mx-auto" />
          <h4 className="text-sm font-bold text-[#2D141E]">لا توجد بكجات مطابقة حالياً</h4>
          <p className="text-xs text-gray-400">اضغط على "إضافة بكج جديد" لإنشاء باقة منسقة جديدة للعملاء.</p>
          <button
            type="button"
            onClick={openCreateModal}
            className="py-2 px-5 bg-[#AD647D] text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            إنشاء أول بكج الآن
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPackages.map((pkg) => {
            const linkedMissingOrLow = pkg.items.some((item) => {
              const prod = products.find(p => p.id === item.productId);
              if (!prod || prod.isActive === false) return true;
              if (item.colorId) {
                const col = prod.colors?.find(c => c.id === item.colorId);
                return !col || col.stock < item.quantity;
              }
              return prod.stock < item.quantity;
            });

            return (
              <div
                key={pkg.id}
                className={`bg-white rounded-3xl border p-4 flex flex-col justify-between gap-4 shadow-xs transition ${
                  pkg.isActive ? 'border-[#F8DDE6]' : 'border-amber-300 bg-amber-50/20 opacity-85'
                }`}
              >
                <div className="space-y-3">
                  {/* Image + Status Badges */}
                  <div className="relative aspect-4/3 rounded-2xl overflow-hidden bg-[#FFF9FA] border border-[#F8DDE6]">
                    {pkg.image ? (
                      <img src={pkg.image} alt={pkg.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#AD647D]">
                        <ImageIcon className="w-8 h-8 text-[#C9A46A] mb-1" />
                        <span className="text-[11px] font-bold">بدون صورة</span>
                      </div>
                    )}

                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shadow-xs ${
                          pkg.isActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        {pkg.isActive ? 'منشور بالمتجر' : 'مخفي مؤقتاً'}
                      </span>
                      {linkedMissingOrLow && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-xs flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          <span>تنبيه مخزون</span>
                        </span>
                      )}
                    </div>

                    <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMovePackage(pkg.id, 'up')}
                        className="w-7 h-7 rounded-lg bg-white/90 hover:bg-white text-[#4A2030] flex items-center justify-center shadow-xs cursor-pointer"
                        title="تحريك لأعلى"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMovePackage(pkg.id, 'down')}
                        className="w-7 h-7 rounded-lg bg-white/90 hover:bg-white text-[#4A2030] flex items-center justify-center shadow-xs cursor-pointer"
                        title="تحريك لأسفل"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Title & Price */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-black text-sm text-[#2D141E] line-clamp-1">{pkg.name}</h4>
                      <span className="text-sm font-black text-[#AD647D] shrink-0">
                        {pkg.price} ر.س
                      </span>
                    </div>
                    {pkg.nameEn && (
                      <div className="text-[10px] text-gray-400 font-mono">{pkg.nameEn}</div>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1 line-clamp-2">{pkg.description}</p>
                  </div>

                  {/* Linked Products Breakdown */}
                  <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-[#AD647D]">
                      المكونات المرتبطة ({pkg.items.length}):
                    </div>
                    {pkg.items.map((item, idx) => {
                      const prod = products.find(p => p.id === item.productId);
                      return (
                        <div key={idx} className="text-[11px] text-[#4A2030] flex items-center justify-between gap-2">
                          <span className="truncate">
                            • {item.quantity}× {prod?.name || item.productName || item.productId}
                            {item.colorName ? ` (${item.colorName})` : ''}
                          </span>
                          <span className="text-[10px] text-gray-400 shrink-0">
                            {prod ? `متاح: ${prod.stock}` : 'غير موجود'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Occasions Badges */}
                  {pkg.occasionIds && pkg.occasionIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {pkg.occasionIds.map((occId) => {
                        const occ = occasions.find(o => o.id === occId);
                        return (
                          <span
                            key={occId}
                            className="text-[10px] px-2 py-0.5 rounded-full bg-pink-50 border border-pink-100 text-[#AD647D] font-semibold"
                          >
                            {occ ? `${occ.emoji} ${occ.name}` : occId}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Card Actions */}
                <div className="pt-3 border-t border-pink-100 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(pkg)}
                      className="py-1.5 px-3 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] font-bold flex items-center gap-1 transition cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const { currentPrice } = resolveCurrentPackagePrice(pkg);
                        setPkgShareTarget({
                          type: 'package',
                          id: pkg.id,
                          name: pkg.name,
                          description: pkg.description,
                          currentPrice,
                          imageUrl: pkg.image
                        });
                      }}
                      className="py-1.5 px-2.5 rounded-xl bg-[#FFF8E7] hover:bg-[#FCEFC7] text-[#9A7432] border border-[#C9A46A]/50 font-bold flex items-center gap-1 transition cursor-pointer"
                      title="رابط المشاركة ورمز QR"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR ورابط</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => togglePackageActive(pkg.id, !pkg.isActive)}
                      className={`py-1.5 px-3 rounded-xl font-bold flex items-center gap-1 transition cursor-pointer border ${
                        pkg.isActive
                          ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                      }`}
                      title={pkg.isActive ? 'إخفاء مؤقت عن المتجر' : 'إظهار في المتجر'}
                    >
                      {pkg.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{pkg.isActive ? 'إخفاء' : 'تفعيل'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`هل أنت متأكد من حذف البكج "${pkg.name}" نهائياً؟ (يفضل الإخفاء للحفاظ على السجلات)`)) {
                          deletePackage(pkg.id);
                        }
                      }}
                      className="p-1.5 rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                      title="حذف البكج"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT PACKAGE MODAL */}
      {isModalOpen && editingPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] w-full max-w-2xl p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto my-6">
            <div className="flex items-center justify-between pb-3 border-b border-pink-100">
              <h3 className="font-black text-base text-[#2D141E] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                <span>{editingPkg.id ? 'تعديل البكج المنسق' : 'إضافة بكج منسق جديد'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-pink-50 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePackageSubmit} className="space-y-4 text-xs">
              {/* Names (AR / EN) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">اسم البكج (بالعربية) *</label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: بكج الفخامة الوردي والشوكولاتة"
                    value={editingPkg.name || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, name: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">اسم البكج (بالإنجليزية - اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="Pink Luxury Gift Set"
                    value={editingPkg.nameEn || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, nameEn: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                  />
                </div>
              </div>

              {/* Prices */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">سعر البكج (ر.س) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editingPkg.price || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, price: Number(e.target.value) })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 font-bold text-[#AD647D]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">السعر قبل الخصم (اختياري)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="اتركه فارغاً إذا لا يوجد خصم"
                    value={editingPkg.originalPrice || ''}
                    onChange={(e) =>
                      setEditingPkg({
                        ...editingPkg,
                        originalPrice: e.target.value ? Number(e.target.value) : undefined
                      })
                    }
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  />
                </div>
              </div>

              {/* Descriptions (AR / EN) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">الوصف (بالعربية)</label>
                  <textarea
                    rows={2}
                    value={editingPkg.description || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, description: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الوصف (بالإنجليزية - اختياري)</label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={editingPkg.descriptionEn || ''}
                    onChange={(e) => setEditingPkg({ ...editingPkg, descriptionEn: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                  />
                </div>
              </div>

              {/* Multi-image Upload & Gallery */}
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-[#AD647D]">صور البكج (PNG, JPG, JPEG, WebP)</label>
                  <button
                    type="button"
                    disabled={isUploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingImage ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>
                      {isUploadingImage && uploadProgress !== null
                        ? `جاري الرفع ${uploadProgress}%`
                        : 'رفع صورة من جهازك'}
                    </span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleImageFileUpload}
                  />
                </div>

                {isUploadingImage && uploadProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-pink-100 overflow-hidden">
                    <div
                      className="h-full bg-[#AD647D] transition-all duration-200"
                      style={{ width: `${Math.max(4, Math.min(100, uploadProgress))}%` }}
                    />
                  </div>
                )}

                {uploadError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between gap-2">
                    <span>{uploadError}</span>
                    {lastFailedPackageFileRef.current && (
                      <button
                        type="button"
                        disabled={isUploadingImage}
                        onClick={() => lastFailedPackageFileRef.current && runPackageImageUpload(lastFailedPackageFileRef.current)}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        إعادة المحاولة
                      </button>
                    )}
                  </div>
                )}

                {uploadNotice && (
                  <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                    {uploadNotice}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="url"
                    dir="ltr"
                    placeholder="https://... رابط صورة مباشر"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    className="flex-1 bg-white border border-[#F8DDE6] rounded-xl p-2 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-3 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                  >
                    إضافة رابط
                  </button>
                </div>

                {(editingPkg.images || []).length > 0 && (
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {(editingPkg.images || []).map((url, idx) => {
                      const isMain = editingPkg.image === url;
                      return (
                        <div key={idx} className="relative group w-20 h-20 rounded-xl overflow-hidden border-2 border-[#F8DDE6] bg-white">
                          <img src={url} alt="" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setEditingPkg({ ...editingPkg, image: url })}
                            className={`absolute bottom-1 right-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md cursor-pointer ${
                              isMain ? 'bg-emerald-600 text-white' : 'bg-black/60 text-white'
                            }`}
                          >
                            {isMain ? 'رئيسية' : 'تعيين'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(url)}
                            className="absolute top-1 left-1 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] cursor-pointer"
                            title="حذف الصورة"
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Linked Products Builder */}
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3">
                <div className="font-bold text-[#AD647D] flex items-center justify-between">
                  <span>مكونات البكج (ربط بالمنتجات والمخزون الفعلي) *</span>
                  <span className="text-[10px] text-gray-500 font-normal">
                    يتم خصم المخزون تلقائياً عند الطلب
                  </span>
                </div>

                {/* Add Item Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-6">
                    <label className="block text-[10px] text-gray-500 mb-1">اختر المنتج</label>
                    <select
                      value={selectedProdIdToAdd}
                      onChange={(e) => {
                        setSelectedProdIdToAdd(e.target.value);
                        setSelectedColorIdToAdd('');
                      }}
                      className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (متاح: {p.stock}) {p.isActive === false ? '— [مخفي]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedProductColors.length > 0 && (
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-gray-500 mb-1">اللون *</label>
                      <select
                        value={selectedColorIdToAdd}
                        onChange={(e) => setSelectedColorIdToAdd(e.target.value)}
                        className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs"
                      >
                        <option value="">اختر اللون...</option>
                        {selectedProductColors.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name} ({col.stock})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={selectedProductColors.length > 0 ? 'sm:col-span-1' : 'sm:col-span-3'}>
                    <label className="block text-[10px] text-gray-500 mb-1">الكمية</label>
                    <input
                      type="number"
                      min={1}
                      value={qtyToAdd}
                      onChange={(e) => setQtyToAdd(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-xs text-center font-bold"
                    />
                  </div>

                  <div className={selectedProductColors.length > 0 ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <button
                      type="button"
                      onClick={handleAddProductItemToPkg}
                      className="w-full py-2 px-3 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl font-bold transition cursor-pointer"
                    >
                      + إضافة
                    </button>
                  </div>
                </div>

                {/* Selected Items List */}
                {(editingPkg.items || []).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {(editingPkg.items || []).map((item, idx) => {
                      const prod = products.find(p => p.id === item.productId);
                      return (
                        <div
                          key={idx}
                          className="bg-white border border-[#F8DDE6] rounded-xl p-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-[#2D141E] block truncate">
                              {prod?.name || item.productName || item.productId}
                            </span>
                            {item.colorName && (
                              <span className="text-[10px] text-[#AD647D]">اللون: {item.colorName}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] text-gray-500">الكمية:</span>
                            <input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={(e) => handleUpdateItemQty(idx, Number(e.target.value))}
                              className="w-14 border border-[#F8DDE6] rounded-lg p-1 text-center font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveProductItem(idx)}
                              className="text-red-500 hover:bg-red-50 p-1 rounded-lg cursor-pointer"
                              title="إزالة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Package Sizes (Capacity + Before/After Discount) & Luxury Add-ons Toggle */}
              <ItemCustomizationEditor
                itemKey={editingPkg.id || 'new-package'}
                itemLabel="الباقة"
                baseCurrentPrice={Number(editingPkg.price || 0)}
                baseOriginalPrice={
                  typeof editingPkg.originalPrice === 'number' && editingPkg.originalPrice > Number(editingPkg.price || 0)
                    ? editingPkg.originalPrice
                    : null
                }
                sizes={editingPkg.sizes || []}
                addons={editingPkg.addons || []}
                onChangeSizes={(nextSizes) =>
                  setEditingPkg((prev) => (prev ? { ...prev, sizes: nextSizes } : prev))
                }
                onChangeAddons={(nextAddons) =>
                  setEditingPkg((prev) => (prev ? { ...prev, addons: nextAddons } : prev))
                }
              />

              {/* Occasions Assignment + Inline Custom Occasion */}
              <div className="p-3.5 rounded-2xl bg-white border border-[#F8DDE6] space-y-3">
                <label className="block font-bold text-[#2D141E]">
                  المناسبات المرتبطة بالبكج (يمكن اختيار أكثر من مناسبة):
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {occasions.map((occ) => {
                    const isChecked = editingPkg.occasionIds?.includes(occ.id) ?? false;
                    return (
                      <label
                        key={occ.id}
                        className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition ${
                          isChecked
                            ? 'bg-[#FFF0F4] border-[#AD647D] text-[#AD647D] font-bold'
                            : 'bg-[#FFF9FA] border-[#F8DDE6] text-[#4A2030]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const curr = editingPkg.occasionIds || [];
                            const next = e.target.checked
                              ? [...curr, occ.id]
                              : curr.filter(id => id !== occ.id);
                            setEditingPkg({ ...editingPkg, occasionIds: next });
                          }}
                          className="accent-[#AD647D]"
                        />
                        <span className="truncate text-[11px]">
                          {occ.emoji} {occ.name} {!occ.isActive ? '(مخفية)' : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Quick Add Custom Occasion */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-pink-100">
                  <input
                    type="text"
                    placeholder="إيموجي"
                    value={quickOccEmoji}
                    onChange={(e) => setQuickOccEmoji(e.target.value)}
                    className="w-14 border border-[#F8DDE6] rounded-xl p-2 text-center"
                  />
                  <input
                    type="text"
                    placeholder="إضافة مناسبة مخصصة سريعة (مثال: يوم التأسيس، عيد ميلاد...)"
                    value={quickOccName}
                    onChange={(e) => setQuickOccName(e.target.value)}
                    className="flex-1 border border-[#F8DDE6] rounded-xl p-2"
                  />
                  <button
                    type="button"
                    disabled={isCreatingQuickOcc || !quickOccName.trim()}
                    onClick={handleQuickCreateOccasion}
                    className="py-2 px-3.5 bg-[#C9A46A] hover:bg-[#B38F56] disabled:opacity-50 text-white rounded-xl font-bold cursor-pointer"
                  >
                    {isCreatingQuickOcc ? 'جاري الإضافة...' : '+ إضافة مناسبة'}
                  </button>
                </div>
              </div>

              {/* Flags */}
              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={editingPkg.isActive ?? true}
                    onChange={(e) => setEditingPkg({ ...editingPkg, isActive: e.target.checked })}
                    className="accent-[#AD647D] w-4 h-4"
                  />
                  <span>نشر البكج في المتجر (مفعّل)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={editingPkg.allowCardMessage ?? true}
                    onChange={(e) => setEditingPkg({ ...editingPkg, allowCardMessage: e.target.checked })}
                    className="accent-[#AD647D] w-4 h-4"
                  />
                  <span>إتاحة رسالة كرت إهداء مع البكج</span>
                </label>
              </div>

              {/* Auto-Translation Status & Manual Override Preview */}
              <div className="pt-2 border-t border-pink-100">
                <TranslationStatusPanel
                  entityType="package"
                  entityId={editingPkg.id}
                  meta={editingPkg.translationMeta}
                  compact
                  fields={[
                    { key: 'name', label: 'اسم البكج (EN)', arValue: editingPkg.name, enValue: editingPkg.nameEn },
                    { key: 'description', label: 'وصف البكج (EN)', arValue: editingPkg.description, enValue: editingPkg.descriptionEn, multiline: true }
                  ]}
                  onManualChange={(key, nextValue, markAsManual) => {
                    const currentManual = new Set(editingPkg.translationMeta?.manualOverrides || []);
                    if (markAsManual && nextValue.trim()) {
                      currentManual.add(key);
                    }
                    const nextMeta = {
                      ...(editingPkg.translationMeta || { status: 'idle' as const }),
                      manualOverrides: Array.from(currentManual)
                    };
                    if (key === 'name') setEditingPkg({ ...editingPkg, nameEn: nextValue, translationMeta: nextMeta });
                    if (key === 'description') setEditingPkg({ ...editingPkg, descriptionEn: nextValue, translationMeta: nextMeta });
                  }}
                />
              </div>

              {/* Share & QR Code Section */}
              <div className="pt-2 border-t border-pink-100">
                <AdminShareQrSection
                  type="package"
                  itemId={editingPkg.id}
                  itemName={editingPkg.name}
                  description={editingPkg.description}
                  currentPrice={Number(editingPkg.price || 0)}
                  isActive={editingPkg.isActive ?? true}
                />
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-pink-100 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 border border-[#F8DDE6] rounded-xl font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                {!editingPkg.id && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={(e) => handleSavePackageSubmit(e as any, true)}
                    className="px-4 py-2.5 bg-[#FFF8E7] hover:bg-[#FCEFC7] text-[#9A7432] border border-[#C9A46A] rounded-xl font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>حفظ وعرض الرابط وQR</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSaving ? 'جاري الحفظ...' : 'حفظ البكج في قاعدة البيانات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ShareItemModal item={pkgShareTarget} onClose={() => setPkgShareTarget(null)} />

      {/* OCCASIONS MANAGER MODAL */}
      {isOccasionsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] w-full max-w-2xl p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto my-6">
            <div className="flex items-center justify-between pb-3 border-b border-pink-100">
              <h3 className="font-black text-base text-[#2D141E] flex items-center gap-2">
                <Gift className="w-4 h-4 text-[#C9A46A]" />
                <span>إدارة المناسبات والتصنيفات الموسمية</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsOccasionsModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-pink-50 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Add / Edit Occasion Form */}
            <form onSubmit={handleSaveOccasionSubmit} className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#AD647D]">
                  {editingOccasion?.id ? `تعديل المناسبة: ${editingOccasion.name}` : 'إضافة مناسبة جديدة مخصصة'}
                </span>
                {editingOccasion && (
                  <button
                    type="button"
                    onClick={() => setEditingOccasion(null)}
                    className="text-[11px] text-gray-500 underline cursor-pointer"
                  >
                    إلغاء التعديل
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <div className="sm:col-span-1">
                  <input
                    type="text"
                    placeholder="إيموجي"
                    value={editingOccasion?.emoji ?? '💐'}
                    onChange={(e) => setEditingOccasion({ ...(editingOccasion || { name: '' }), emoji: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2 text-center"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    required
                    placeholder="اسم المناسبة (عربي) *"
                    value={editingOccasion?.name ?? ''}
                    onChange={(e) => setEditingOccasion({ ...(editingOccasion || {}), name: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    placeholder="الاسم بالإنجليزية"
                    value={editingOccasion?.nameEn ?? ''}
                    onChange={(e) => setEditingOccasion({ ...(editingOccasion || { name: '' }), nameEn: e.target.value })}
                    className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
                <div className="sm:col-span-1">
                  <button
                    type="submit"
                    disabled={isSavingOccasion}
                    className="w-full py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer disabled:opacity-50"
                  >
                    {editingOccasion?.id ? 'تحديث' : 'إضافة'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="وصف قصير للمناسبة..."
                  value={editingOccasion?.description ?? ''}
                  onChange={(e) => setEditingOccasion({ ...(editingOccasion || { name: '' }), description: e.target.value })}
                  className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2"
                />
                <input
                  type="text"
                  placeholder="شارة العرض (مثال: الأكثر طلباً)"
                  value={editingOccasion?.badge ?? ''}
                  onChange={(e) => setEditingOccasion({ ...(editingOccasion || { name: '' }), badge: e.target.value })}
                  className="w-full bg-white border border-[#F8DDE6] rounded-xl p-2"
                />
              </div>
            </form>

            {/* Occasions Table */}
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {occasions.map((occ) => (
                <div
                  key={occ.id}
                  className="p-3 rounded-2xl border border-[#F8DDE6] bg-white flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-lg shrink-0">{occ.emoji}</span>
                    <div className="min-w-0">
                      <div className="font-bold text-[#2D141E] flex items-center gap-1.5">
                        <span className="truncate">{occ.name}</span>
                        {occ.isDefault && (
                          <span className="text-[9px] bg-pink-50 text-[#AD647D] px-1.5 py-0.5 rounded-full">
                            أساسية
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-400 truncate block">{occ.description}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => saveOccasion({ ...occ, isActive: !occ.isActive })}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border cursor-pointer ${
                        occ.isActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {occ.isActive ? 'ظاهرة' : 'مخفية'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingOccasion(occ)}
                      className="p-1.5 text-[#AD647D] hover:bg-pink-50 rounded-lg cursor-pointer"
                      title="تعديل"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    {!occ.isDefault && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`حذف المناسبة "${occ.name}"؟`)) {
                            deleteOccasion(occ.id);
                          }
                        }}
                        className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
