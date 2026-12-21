import React, { useState, useRef } from 'react';
import {
  Tag,
  Gift,
  Flower2,
  SlidersHorizontal,
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Upload,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ArrowUpDown,
  X,
  FolderSync
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  Category,
  OccasionInfo,
  FlowerTypeOption,
  SortOptionConfig,
  FilterGroupConfig
} from '../../types';
import { sanitizeSlugId } from '../../lib/urlSafety';
import {
  DEFAULT_MAX_IMAGE_BYTES,
  StoreMediaUploadResult,
  validateAdminImageFile
} from '../../lib/mediaUpload';
import { TranslationStatusPanel } from './TranslationStatusPanel';

type SubTab = 'categories' | 'occasions' | 'flowerTypes' | 'sortAndGroups';

export const CategoriesFiltersManager: React.FC = () => {
  const {
    categories,
    products,
    packages,
    occasions,
    filterSettings,
    saveCategory,
    deleteCategory,
    reorderCategories,
    reassignProductsCategory,
    toggleCategoryVisibility,
    saveOccasion,
    deleteOccasion,
    updateFilterSettings,
    uploadCategoryImage
  } = useStore();

  const [subTab, setSubTab] = useState<SubTab>('categories');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Category modal state
  const [editingCategory, setEditingCategory] = useState<Partial<Category> | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isUploadingCategoryImage, setIsUploadingCategoryImage] = useState(false);
  const [categoryImageProgress, setCategoryImageProgress] = useState<number | null>(null);
  const [categoryImageError, setCategoryImageError] = useState<string | null>(null);
  const [categoryImageNotice, setCategoryImageNotice] = useState<string | null>(null);
  const categoryFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastFailedCategoryFileRef = useRef<File | null>(null);

  // Safe category delete / reassign modal state
  const [categoryDeleteGuard, setCategoryDeleteGuard] = useState<{
    category: Category;
    linkedCount: number;
    targetSlug: string;
  } | null>(null);

  // Occasion modal state
  const [editingOccasion, setEditingOccasion] = useState<Partial<OccasionInfo> | null>(null);
  const [isOccasionModalOpen, setIsOccasionModalOpen] = useState(false);

  // Flower type modal state
  const [editingFlowerType, setEditingFlowerType] = useState<Partial<FlowerTypeOption> | null>(null);
  const [isFlowerTypeModalOpen, setIsFlowerTypeModalOpen] = useState(false);

  const showStatus = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => setStatusMessage(null), 4500);
  };

  const hiddenCategorySet = new Set(filterSettings.hiddenCategorySlugs || []);
  const sortedCategories = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const sortedOccasions = [...occasions].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const sortedFlowerTypes = [...filterSettings.flowerTypes].sort((a, b) => a.order - b.order);
  const sortedSortOptions = [...filterSettings.sortOptions].sort((a, b) => a.order - b.order);
  const sortedGroups = [...filterSettings.groups].sort((a, b) => a.order - b.order);

  // =====================================
  // 1. CATEGORIES HANDLERS
  // =====================================
  const runCategoryImageUpload = async (file: File) => {
    if (!editingCategory) return;
    setCategoryImageError(null);
    setCategoryImageNotice(null);

    const validation = await validateAdminImageFile(file, DEFAULT_MAX_IMAGE_BYTES);
    if (!validation.valid) {
      lastFailedCategoryFileRef.current = null;
      setCategoryImageError(validation.error || 'يرجى اختيار ملف صورة صالح (PNG, JPG, JPEG, WebP).');
      return;
    }

    lastFailedCategoryFileRef.current = file;
    setIsUploadingCategoryImage(true);
    setCategoryImageProgress(0);
    try {
      const outcomeBox: { current: StoreMediaUploadResult | null } = { current: null };
      const url = await uploadCategoryImage(file, {
        onProgress: (info) => setCategoryImageProgress(info.percent),
        onResult: (res) => {
          outcomeBox.current = res;
        }
      });
      lastFailedCategoryFileRef.current = null;
      setEditingCategory(prev => (prev ? { ...prev, image: url } : prev));
      if (outcomeBox.current?.warningAr) {
        setCategoryImageNotice(outcomeBox.current.warningAr);
      }
    } catch (err: any) {
      const msg = err?.message || 'فشل رفع صورة التصنيف';
      setCategoryImageError(msg);
      showStatus('error', msg);
    } finally {
      setIsUploadingCategoryImage(false);
      setCategoryImageProgress(null);
      if (categoryFileInputRef.current) {
        categoryFileInputRef.current.value = '';
      }
    }
  };

  const handleCategoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingCategory) return;
    await runCategoryImageUpload(file);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !editingCategory.name?.trim()) return;
    setBusy(true);
    try {
      const cleanSlug = sanitizeSlugId(
        editingCategory.slug || editingCategory.nameEn || editingCategory.name,
        'cat'
      );
      await saveCategory({
        ...editingCategory,
        name: editingCategory.name.trim(),
        nameEn: (editingCategory.nameEn || '').trim(),
        slug: cleanSlug,
        description: (editingCategory.description || '').trim(),
        order: editingCategory.order ?? sortedCategories.length + 1
      });
      setIsCategoryModalOpen(false);
      setEditingCategory(null);
      showStatus('success', 'تم حفظ التصنيف وتحديث المتجر بنجاح');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حفظ التصنيف');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveCategory = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedCategories.length) return;
    const reordered = [...sortedCategories];
    [reordered[index], reordered[targetIdx]] = [reordered[targetIdx], reordered[index]];
    setBusy(true);
    try {
      await reorderCategories(reordered);
      showStatus('success', 'تم تحديث ترتيب التصنيفات');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر إعادة ترتيب التصنيفات');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestDeleteCategory = async (cat: Category) => {
    const linkedProducts = products.filter(p => p.category === cat.slug);
    if (linkedProducts.length > 0) {
      const fallbackTarget = sortedCategories.find(c => c.id !== cat.id)?.slug || '';
      setCategoryDeleteGuard({
        category: cat,
        linkedCount: linkedProducts.length,
        targetSlug: fallbackTarget
      });
      return;
    }

    if (!confirm(`هل أنت متأكد من حذف تصنيف "${cat.name}" نهائياً؟`)) return;
    setBusy(true);
    try {
      await deleteCategory(cat.id);
      showStatus('success', `تم حذف تصنيف "${cat.name}" بنجاح`);
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حذف التصنيف');
    } finally {
      setBusy(false);
    }
  };

  const handleReassignAndDeleteCategory = async () => {
    if (!categoryDeleteGuard || !categoryDeleteGuard.targetSlug) return;
    setBusy(true);
    try {
      const movedCount = await reassignProductsCategory(
        categoryDeleteGuard.category.slug,
        categoryDeleteGuard.targetSlug
      );
      await deleteCategory(categoryDeleteGuard.category.id);
      setCategoryDeleteGuard(null);
      showStatus('success', `تم نقل ${movedCount} منتج وحذف التصنيف بأمان`);
    } catch (err: any) {
      showStatus('error', err?.message || 'حدث خطأ أثناء نقل المنتجات');
    } finally {
      setBusy(false);
    }
  };

  const handleHideInsteadOfDelete = async () => {
    if (!categoryDeleteGuard) return;
    setBusy(true);
    try {
      await toggleCategoryVisibility(categoryDeleteGuard.category.slug, false);
      setCategoryDeleteGuard(null);
      showStatus('success', 'تم إخفاء التصنيف عن العملاء مع الحفاظ على كافة منتجاته');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر إخفاء التصنيف');
    } finally {
      setBusy(false);
    }
  };

  // =====================================
  // 2. OCCASIONS HANDLERS
  // =====================================
  const handleSaveOccasionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOccasion || !editingOccasion.name?.trim()) return;
    setBusy(true);
    try {
      await saveOccasion({
        ...editingOccasion,
        name: editingOccasion.name.trim(),
        nameEn: (editingOccasion.nameEn || editingOccasion.name).trim(),
        emoji: editingOccasion.emoji || '💐',
        badge: editingOccasion.badge || 'مناسبة خاصة',
        isActive: editingOccasion.isActive ?? true,
        order: editingOccasion.order ?? sortedOccasions.length + 1
      });
      setIsOccasionModalOpen(false);
      setEditingOccasion(null);
      showStatus('success', 'تم حفظ المناسبة وتحديث الفلاتر بنجاح');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حفظ المناسبة');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveOccasion = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedOccasions.length) return;
    const reordered = [...sortedOccasions];
    [reordered[index], reordered[targetIdx]] = [reordered[targetIdx], reordered[index]];
    setBusy(true);
    try {
      await Promise.all(
        reordered.map((occ, idx) =>
          saveOccasion({ ...occ, order: idx + 1 })
        )
      );
      showStatus('success', 'تم تحديث ترتيب المناسبات');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر تحديث ترتيب المناسبات');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleOccasionActive = async (occ: OccasionInfo) => {
    setBusy(true);
    try {
      await saveOccasion({ ...occ, isActive: !(occ.isActive !== false) });
      showStatus('success', occ.isActive !== false ? 'تم إخفاء المناسبة عن العملاء' : 'تم تفعيل المناسبة وإظهارها');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر تغيير حالة المناسبة');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOccasionSafe = async (occ: OccasionInfo) => {
    if (occ.isDefault) {
      showStatus('error', 'المناسبات الأساسية يمكن إخفاؤها عن العملاء بدلاً من حذفها.');
      return;
    }
    const linkedProds = products.filter(p => p.occasions?.includes(occ.id)).length;
    const linkedPkgs = packages.filter(pkg => pkg.occasionIds?.includes(occ.id)).length;
    if (linkedProds > 0 || linkedPkgs > 0) {
      showStatus(
        'error',
        `لا يمكن حذف "${occ.name}" لارتباطها بـ ${linkedProds} منتج و ${linkedPkgs} باقة. يمكنك إخفاؤها أو فك الارتباط أولاً.`
      );
      return;
    }
    if (!confirm(`هل أنت متأكد من حذف مناسبة "${occ.name}"؟`)) return;
    setBusy(true);
    try {
      await deleteOccasion(occ.id);
      showStatus('success', 'تم حذف المناسبة المخصصة');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حذف المناسبة');
    } finally {
      setBusy(false);
    }
  };

  // =====================================
  // 3. FLOWER TYPES HANDLERS
  // =====================================
  const handleSaveFlowerTypeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFlowerType || !editingFlowerType.name?.trim()) return;
    const cleanVal = sanitizeSlugId(
      editingFlowerType.value || editingFlowerType.nameEn || editingFlowerType.name,
      'flower'
    );
    const existingList = [...sortedFlowerTypes];
    let nextList: FlowerTypeOption[];

    if (editingFlowerType.id) {
      nextList = existingList.map(ft =>
        ft.id === editingFlowerType.id
          ? {
              ...ft,
              name: editingFlowerType.name!.trim(),
              nameEn: (editingFlowerType.nameEn || editingFlowerType.name!).trim(),
              value: ft.value, // preserve linked product key safely
              emoji: editingFlowerType.emoji || '🌸',
              isActive: editingFlowerType.isActive ?? true
            }
          : ft
      );
    } else {
      if (existingList.some(ft => ft.value === cleanVal)) {
        showStatus('error', `المفتاح "${cleanVal}" مستخدم مسبقاً، يرجى اختيار مفتاح مختلف`);
        return;
      }
      nextList = [
        ...existingList,
        {
          id: `ft_${Date.now().toString(36)}`,
          value: cleanVal,
          name: editingFlowerType.name.trim(),
          nameEn: (editingFlowerType.nameEn || editingFlowerType.name).trim(),
          emoji: editingFlowerType.emoji || '🌸',
          isActive: editingFlowerType.isActive ?? true,
          order: existingList.length + 1
        }
      ];
    }

    setBusy(true);
    try {
      await updateFilterSettings({
        ...filterSettings,
        flowerTypes: nextList
      });
      setIsFlowerTypeModalOpen(false);
      setEditingFlowerType(null);
      showStatus('success', 'تم حفظ خيار نوع الزهور بنجاح');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حفظ نوع الزهور');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFlowerType = async (id: string) => {
    const nextList = sortedFlowerTypes.map(ft =>
      ft.id === id ? { ...ft, isActive: !ft.isActive } : ft
    );
    setBusy(true);
    try {
      await updateFilterSettings({ ...filterSettings, flowerTypes: nextList });
      showStatus('success', 'تم تحديث حالة ظهور نوع الزهور');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر التحديث');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveFlowerType = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedFlowerTypes.length) return;
    const reordered = [...sortedFlowerTypes];
    [reordered[index], reordered[targetIdx]] = [reordered[targetIdx], reordered[index]];
    const normalized = reordered.map((ft, idx) => ({ ...ft, order: idx + 1 }));
    setBusy(true);
    try {
      await updateFilterSettings({ ...filterSettings, flowerTypes: normalized });
      showStatus('success', 'تم تحديث ترتيب أنواع الزهور');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر إعادة الترتيب');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFlowerType = async (ft: FlowerTypeOption) => {
    const linkedProducts = products.filter(p => p.flowerType === ft.value);
    if (linkedProducts.length > 0) {
      showStatus(
        'error',
        `لا يمكن حذف نوع "${ft.name}" لوجود ${linkedProducts.length} منتج مرتبط به. يمكنك إخفاؤه مؤقتاً بدلاً من الحذف.`
      );
      return;
    }
    if (!confirm(`هل أنت متأكد من حذف خيار "${ft.name}"؟`)) return;
    const nextList = sortedFlowerTypes
      .filter(x => x.id !== ft.id)
      .map((x, idx) => ({ ...x, order: idx + 1 }));
    setBusy(true);
    try {
      await updateFilterSettings({ ...filterSettings, flowerTypes: nextList });
      showStatus('success', 'تم حذف نوع الزهور');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر الحذف');
    } finally {
      setBusy(false);
    }
  };

  // =====================================
  // 4. SORT OPTIONS & FILTER GROUPS
  // =====================================
  const handleUpdateSortOptions = async (nextSortOptions: SortOptionConfig[]) => {
    setBusy(true);
    try {
      await updateFilterSettings({
        ...filterSettings,
        sortOptions: nextSortOptions.map((s, idx) => ({ ...s, order: idx + 1 }))
      });
      showStatus('success', 'تم تحديث خيارات الترتيب في المتجر');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر تحديث خيارات الترتيب');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateFilterGroups = async (nextGroups: FilterGroupConfig[]) => {
    setBusy(true);
    try {
      await updateFilterSettings({
        ...filterSettings,
        groups: nextGroups.map((g, idx) => ({ ...g, order: idx + 1 }))
      });
      showStatus('success', 'تم تحديث ترتيب وتفعيل مجموعات الفلاتر');
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر تحديث مجموعات الفلاتر');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header & Sub-Tabs */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-[#2D141E] flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-[#AD647D]" />
              <span>إدارة التصنيفات والفلاتر</span>
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              تحكم كامل بالتصنيفات، المناسبات، أنواع الزهور، وخيارات الترتيب ومجموعات الفلترة التي تظهر للعملاء فورياً.
            </p>
          </div>
          {busy && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#AD647D] bg-[#FFF0F4] px-3 py-1.5 rounded-full">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>جاري الحفظ...</span>
            </span>
          )}
        </div>

        {statusMessage && (
          <div
            className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setSubTab('categories')}
            className={`py-2 px-4 rounded-2xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'categories'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>تصنيفات المنتجات ({categories.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('occasions')}
            className={`py-2 px-4 rounded-2xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'occasions'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            <span>المناسبات ({occasions.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('flowerTypes')}
            className={`py-2 px-4 rounded-2xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'flowerTypes'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
            }`}
          >
            <Flower2 className="w-3.5 h-3.5" />
            <span>أنواع الزهور ({filterSettings.flowerTypes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('sortAndGroups')}
            className={`py-2 px-4 rounded-2xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'sortAndGroups'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
            }`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>خيارات الترتيب ومجموعات الفلاتر</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: CATEGORIES */}
      {subTab === 'categories' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#5D2B3D]">
              التصنيفات الظاهرة في المتجر: {sortedCategories.filter(c => !hiddenCategorySet.has(c.slug)).length} من {sortedCategories.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingCategory({
                  name: '',
                  nameEn: '',
                  slug: '',
                  image: '',
                  description: '',
                  order: sortedCategories.length + 1
                });
                setIsCategoryModalOpen(true);
              }}
              className="py-2.5 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة تصنيف جديد</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedCategories.map((c, idx) => {
              const isHidden = hiddenCategorySet.has(c.slug);
              const linkedCount = products.filter(p => p.category === c.slug).length;

              return (
                <div
                  key={c.id}
                  className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
                    isHidden ? 'border-amber-300 bg-amber-50/20 opacity-85' : 'border-[#F8DDE6]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {c.image ? (
                      <img src={c.image} alt={c.name} className="w-14 h-14 rounded-xl object-cover border border-[#F8DDE6] shrink-0" />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-pink-50 border border-[#F8DDE6] flex items-center justify-center text-[#AD647D] shrink-0">
                        <Flower2 className="w-6 h-6 text-[#C9A46A]" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-xs text-[#2D141E] truncate">{c.name}</h4>
                        {isHidden && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            مخفي
                          </span>
                        )}
                      </div>
                      {c.nameEn && (
                        <div className="text-[10px] text-gray-500 truncate" dir="ltr">{c.nameEn}</div>
                      )}
                      <div className="text-[10px] text-gray-400 font-mono truncate">{c.slug}</div>
                      <div className="flex items-center gap-3 mt-1 text-[10px] font-bold">
                        <span className="text-[#C9A46A]">الترتيب: #{c.order}</span>
                        <span className="text-[#AD647D]">المنتجات المرتبطة: {linkedCount}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-pink-50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => handleMoveCategory(idx, -1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                        title="تحريك للأعلى"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedCategories.length - 1 || busy}
                        onClick={() => handleMoveCategory(idx, 1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                        title="تحريك للأسفل"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleCategoryVisibility(c.slug, isHidden)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                          isHidden
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{isHidden ? 'إظهار' : 'إخفاء'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(c);
                          setIsCategoryModalOpen(true);
                        }}
                        className="p-1.5 text-[#AD647D] hover:bg-pink-50 rounded-lg cursor-pointer"
                        title="تعديل"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRequestDeleteCategory(c)}
                        className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg cursor-pointer"
                        title="حذف التصنيف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: OCCASIONS */}
      {subTab === 'occasions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#5D2B3D]">
              المناسبات النشطة للعملاء: {sortedOccasions.filter(o => o.isActive !== false).length} من {sortedOccasions.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingOccasion({
                  name: '',
                  nameEn: '',
                  emoji: '🎉',
                  badge: 'مناسبة سعيدة',
                  description: '',
                  isActive: true,
                  order: sortedOccasions.length + 1
                });
                setIsOccasionModalOpen(true);
              }}
              className="py-2.5 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مناسبة جديدة</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedOccasions.map((occ, idx) => {
              const isHidden = occ.isActive === false;
              const linkedProds = products.filter(p => p.occasions?.includes(occ.id)).length;
              const linkedPkgs = packages.filter(pkg => pkg.occasionIds?.includes(occ.id)).length;

              return (
                <div
                  key={occ.id}
                  className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                    isHidden ? 'border-amber-300 bg-amber-50/20 opacity-85' : 'border-[#F8DDE6]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center text-2xl shrink-0">
                      {occ.emoji || '💐'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-xs text-[#2D141E]">{occ.name}</h4>
                        {isHidden && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            مخفية
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-500" dir="ltr">{occ.nameEn}</div>
                      <div className="flex items-center gap-2 mt-1 text-[10px] font-bold">
                        <span className="text-[#C9A46A]">الترتيب: #{occ.order ?? idx + 1}</span>
                        <span className="text-[#AD647D]">{linkedProds} منتج • {linkedPkgs} باقة</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-pink-50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => handleMoveOccasion(idx, -1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedOccasions.length - 1 || busy}
                        onClick={() => handleMoveOccasion(idx, 1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleOccasionActive(occ)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                          isHidden
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{isHidden ? 'إظهار' : 'إخفاء'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingOccasion(occ);
                          setIsOccasionModalOpen(true);
                        }}
                        className="p-1.5 text-[#AD647D] hover:bg-pink-50 rounded-lg cursor-pointer"
                        title="تعديل"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      {!occ.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleDeleteOccasionSafe(occ)}
                          className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg cursor-pointer"
                          title="حذف المناسبة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: FLOWER TYPES */}
      {subTab === 'flowerTypes' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#5D2B3D]">
              خيارات نوع الزهور المتاحة للفلترة ولربط المنتجات
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingFlowerType({
                  name: '',
                  nameEn: '',
                  value: '',
                  emoji: '🌸',
                  isActive: true,
                  order: sortedFlowerTypes.length + 1
                });
                setIsFlowerTypeModalOpen(true);
              }}
              className="py-2.5 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة نوع زهور جديد</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedFlowerTypes.map((ft, idx) => {
              const linkedCount = products.filter(p => p.flowerType === ft.value).length;
              return (
                <div
                  key={ft.id}
                  className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                    !ft.isActive ? 'border-amber-300 bg-amber-50/20 opacity-85' : 'border-[#F8DDE6]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center text-xl shrink-0">
                      {ft.emoji || '🌸'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-xs text-[#2D141E]">{ft.name}</h4>
                        {!ft.isActive && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            مخفي
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-500" dir="ltr">{ft.nameEn}</div>
                      <div className="text-[10px] text-gray-400 font-mono">key: {ft.value}</div>
                      <div className="text-[10px] font-bold text-[#AD647D] mt-1">
                        المنتجات المرتبطة: {linkedCount}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-pink-50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => handleMoveFlowerType(idx, -1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedFlowerTypes.length - 1 || busy}
                        onClick={() => handleMoveFlowerType(idx, 1)}
                        className="p-1.5 rounded-lg border border-[#F8DDE6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleFlowerType(ft.id)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                          !ft.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {!ft.isActive ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{!ft.isActive ? 'إظهار' : 'إخفاء'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingFlowerType(ft);
                          setIsFlowerTypeModalOpen(true);
                        }}
                        className="p-1.5 text-[#AD647D] hover:bg-pink-50 rounded-lg cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteFlowerType(ft)}
                        className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: SORT OPTIONS & FILTER GROUPS */}
      {subTab === 'sortAndGroups' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Sort Options Control */}
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 space-y-4">
            <div>
              <h4 className="font-black text-sm text-[#2D141E]">خيارات الترتيب المتاحة للعملاء</h4>
              <p className="text-[11px] text-gray-500 mt-0.5">
                إعادة ترتيب أو تعديل التسميات أو تفعيل/إخفاء أي خيار ترتيب في صفحة المتجر.
              </p>
            </div>

            <div className="space-y-3">
              {sortedSortOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  className={`p-3 rounded-2xl border space-y-2 ${
                    opt.enabled ? 'bg-[#FFFDFD] border-[#F8DDE6]' : 'bg-gray-50 border-gray-200 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => {
                          const next = [...sortedSortOptions];
                          [next[idx], next[idx - 1]] = [next[idx - 1], next[idx]];
                          handleUpdateSortOptions(next);
                        }}
                        className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedSortOptions.length - 1 || busy}
                        onClick={() => {
                          const next = [...sortedSortOptions];
                          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                          handleUpdateSortOptions(next);
                        }}
                        className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[10px] font-mono text-gray-400 px-1.5">{opt.id}</span>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const activeCount = sortedSortOptions.filter(s => s.enabled).length;
                        if (opt.enabled && activeCount <= 1) {
                          showStatus('error', 'يجب إبقاء خيار ترتيب واحد مفعل على الأقل.');
                          return;
                        }
                        const next = sortedSortOptions.map(s =>
                          s.id === opt.id ? { ...s, enabled: !s.enabled } : s
                        );
                        handleUpdateSortOptions(next);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                        opt.enabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {opt.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{opt.enabled ? 'مفعل' : 'مخفي'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <input
                      type="text"
                      value={opt.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = sortedSortOptions.map(s =>
                          s.id === opt.id ? { ...s, label: val } : s
                        );
                        updateFilterSettings({ ...filterSettings, sortOptions: next });
                      }}
                      className="border border-[#F8DDE6] rounded-xl p-2 text-xs"
                      placeholder="الاسم بالعربية"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={opt.labelEn}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = sortedSortOptions.map(s =>
                          s.id === opt.id ? { ...s, labelEn: val } : s
                        );
                        updateFilterSettings({ ...filterSettings, sortOptions: next });
                      }}
                      className="border border-[#F8DDE6] rounded-xl p-2 text-xs text-left"
                      placeholder="English Label"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Filter Groups Control */}
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 space-y-4">
            <div>
              <h4 className="font-black text-sm text-[#2D141E]">تفعيل وترتيب مجموعات الفلاتر</h4>
              <p className="text-[11px] text-gray-500 mt-0.5">
                تحكم بترتيب ظهور مجموعات الفلترة (الترتيب، التصنيفات، المناسبات، نوع الزهور) أو تعطيل أي مجموعة بالكامل.
              </p>
            </div>

            <div className="space-y-3">
              {sortedGroups.map((grp, idx) => (
                <div
                  key={grp.id}
                  className={`p-3 rounded-2xl border space-y-2 ${
                    grp.enabled ? 'bg-[#FFFDFD] border-[#F8DDE6]' : 'bg-gray-50 border-gray-200 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => {
                          const next = [...sortedGroups];
                          [next[idx], next[idx - 1]] = [next[idx - 1], next[idx]];
                          handleUpdateFilterGroups(next);
                        }}
                        className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedGroups.length - 1 || busy}
                        onClick={() => {
                          const next = [...sortedGroups];
                          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                          handleUpdateFilterGroups(next);
                        }}
                        className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[10px] font-bold text-[#C9A46A] px-1">موضع #{idx + 1}</span>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const next = sortedGroups.map(g =>
                          g.id === grp.id ? { ...g, enabled: !g.enabled } : g
                        );
                        handleUpdateFilterGroups(next);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
                        grp.enabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {grp.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{grp.enabled ? 'مفعلة' : 'معطلة'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <input
                      type="text"
                      value={grp.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = sortedGroups.map(g =>
                          g.id === grp.id ? { ...g, label: val } : g
                        );
                        updateFilterSettings({ ...filterSettings, groups: next });
                      }}
                      className="border border-[#F8DDE6] rounded-xl p-2 text-xs"
                      placeholder="عنوان المجموعة بالعربية"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={grp.labelEn}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = sortedGroups.map(g =>
                          g.id === grp.id ? { ...g, labelEn: val } : g
                        );
                        updateFilterSettings({ ...filterSettings, groups: next });
                      }}
                      className="border border-[#F8DDE6] rounded-xl p-2 text-xs text-left"
                      placeholder="Group Title EN"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT CATEGORY */}
      {isCategoryModalOpen && editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 w-full max-w-md space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-pink-100 pb-3">
              <h3 className="font-bold text-sm text-[#2D141E]">
                {editingCategory.id ? 'تعديل تصنيف' : 'إضافة تصنيف جديد'}
              </h3>
              <button type="button" onClick={() => setIsCategoryModalOpen(false)} className="text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategorySubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">اسم التصنيف بالعربية *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: بوكسات العيد الفاخرة"
                  value={editingCategory.name || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">الاسم بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="Category Name EN"
                  value={editingCategory.nameEn || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, nameEn: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">المعرّف البرمجي (Slug بالإنجليزية) *</label>
                <input
                  type="text"
                  dir="ltr"
                  disabled={Boolean(editingCategory.id)}
                  placeholder="eid-luxury-boxes"
                  value={editingCategory.slug || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, slug: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left font-mono disabled:bg-gray-100"
                />
                {editingCategory.id && (
                  <span className="text-[10px] text-gray-400 mt-0.5 block">
                    المعرف البرمجي ثابت للحفاظ على ارتباط المنتجات الحالية.
                  </span>
                )}
              </div>

              <div>
                <label className="block font-bold mb-1">وصف مختصر</label>
                <textarea
                  rows={2}
                  value={editingCategory.description || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, description: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold">صورة التصنيف (PNG, JPG, JPEG, WebP)</label>
                  <button
                    type="button"
                    onClick={() => categoryFileInputRef.current?.click()}
                    disabled={isUploadingCategoryImage}
                    className="text-xs font-bold text-[#AD647D] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingCategoryImage ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>
                      {isUploadingCategoryImage && categoryImageProgress !== null
                        ? `جاري الرفع ${categoryImageProgress}%`
                        : 'رفع صورة'}
                    </span>
                  </button>
                  <input
                    type="file"
                    ref={categoryFileInputRef}
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleCategoryImageUpload}
                  />
                </div>
                {isUploadingCategoryImage && categoryImageProgress !== null && (
                  <div className="mb-2 w-full h-1.5 rounded-full bg-pink-100 overflow-hidden">
                    <div
                      className="h-full bg-[#AD647D] transition-all duration-200"
                      style={{ width: `${Math.max(4, Math.min(100, categoryImageProgress))}%` }}
                    />
                  </div>
                )}
                {categoryImageError && (
                  <div className="mb-2 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between gap-2">
                    <span>{categoryImageError}</span>
                    {lastFailedCategoryFileRef.current && (
                      <button
                        type="button"
                        disabled={isUploadingCategoryImage}
                        onClick={() => lastFailedCategoryFileRef.current && runCategoryImageUpload(lastFailedCategoryFileRef.current)}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        إعادة المحاولة
                      </button>
                    )}
                  </div>
                )}
                {categoryImageNotice && (
                  <div className="mb-2 p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                    {categoryImageNotice}
                  </div>
                )}
                <input
                  type="url"
                  dir="ltr"
                  placeholder="https://..."
                  value={editingCategory.image || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, image: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 font-mono text-[11px] text-left"
                />
              </div>

              <TranslationStatusPanel
                entityType="category"
                entityId={editingCategory.id}
                meta={editingCategory.translationMeta}
                compact
                fields={[
                  { key: 'name', label: 'اسم التصنيف (EN)', arValue: editingCategory.name, enValue: editingCategory.nameEn },
                  { key: 'description', label: 'الوصف (EN)', arValue: editingCategory.description, enValue: editingCategory.descriptionEn, multiline: true }
                ]}
                onManualChange={(key, nextValue, markAsManual) => {
                  const currentManual = new Set(editingCategory.translationMeta?.manualOverrides || []);
                  if (markAsManual && nextValue.trim()) currentManual.add(key);
                  const nextMeta = {
                    ...(editingCategory.translationMeta || { status: 'idle' as const }),
                    manualOverrides: Array.from(currentManual)
                  };
                  if (key === 'name') setEditingCategory({ ...editingCategory, nameEn: nextValue, translationMeta: nextMeta });
                  if (key === 'description') setEditingCategory({ ...editingCategory, descriptionEn: nextValue, translationMeta: nextMeta });
                }}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-pink-100">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 border border-[#F8DDE6] rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ التصنيف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SAFE DELETE CATEGORY GUARD */}
      {categoryDeleteGuard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-amber-300 p-6 w-full max-w-md space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-sm text-[#2D141E]">
                  التصنيف "{categoryDeleteGuard.category.name}" مستخدم حالياً
                </h3>
                <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                  يوجد <strong>{categoryDeleteGuard.linkedCount} منتج</strong> مرتبط بهذا التصنيف. حمايةً لمنتجاتك، لا يمكن الحذف المباشر. اختر أحد الحلول الآمنة التالية:
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-2 text-xs">
              <label className="font-bold text-[#4A2030] flex items-center gap-1.5">
                <FolderSync className="w-4 h-4 text-[#AD647D]" />
                <span>الخيار 1: نقل المنتجات إلى تصنيف آخر ثم الحذف</span>
              </label>
              <select
                value={categoryDeleteGuard.targetSlug}
                onChange={(e) => setCategoryDeleteGuard({ ...categoryDeleteGuard, targetSlug: e.target.value })}
                className="w-full border border-[#F8DDE6] rounded-xl p-2 bg-white"
              >
                {sortedCategories
                  .filter(c => c.id !== categoryDeleteGuard.category.id)
                  .map(c => (
                    <option key={c.id} value={c.slug}>{c.name}</option>
                  ))}
              </select>
              <button
                type="button"
                disabled={busy || !categoryDeleteGuard.targetSlug}
                onClick={handleReassignAndDeleteCategory}
                className="w-full py-2 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl font-bold cursor-pointer"
              >
                نقل الـ {categoryDeleteGuard.linkedCount} منتج وحذف التصنيف
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
              <span className="font-bold text-amber-900 block">
                الخيار 2: إخفاء التصنيف عن العملاء فقط مع إبقاء المنتجات كما هي
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleHideInsteadOfDelete}
                className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold cursor-pointer"
              >
                إخفاء التصنيف بدلاً من الحذف
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCategoryDeleteGuard(null)}
              className="w-full py-2 border border-[#F8DDE6] rounded-xl text-xs font-bold text-gray-600 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT OCCASION */}
      {isOccasionModalOpen && editingOccasion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 w-full max-w-md space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-pink-100 pb-3">
              <h3 className="font-bold text-sm text-[#2D141E]">
                {editingOccasion.id ? 'تعديل المناسبة' : 'إضافة مناسبة جديدة'}
              </h3>
              <button type="button" onClick={() => setIsOccasionModalOpen(false)} className="text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOccasionSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2">
                <div className="col-span-3">
                  <label className="block font-bold mb-1">اسم المناسبة بالعربية *</label>
                  <input
                    type="text"
                    required
                    value={editingOccasion.name || ''}
                    onChange={(e) => setEditingOccasion({ ...editingOccasion, name: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                    placeholder="مثال: يوم الأم / ترقية وظيفية"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الرمز</label>
                  <input
                    type="text"
                    value={editingOccasion.emoji || '💐'}
                    onChange={(e) => setEditingOccasion({ ...editingOccasion, emoji: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">الاسم بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingOccasion.nameEn || ''}
                  onChange={(e) => setEditingOccasion({ ...editingOccasion, nameEn: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">وصف المناسبة</label>
                <textarea
                  rows={2}
                  value={editingOccasion.description || ''}
                  onChange={(e) => setEditingOccasion({ ...editingOccasion, description: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-700">
                <input
                  type="checkbox"
                  checked={editingOccasion.isActive !== false}
                  onChange={(e) => setEditingOccasion({ ...editingOccasion, isActive: e.target.checked })}
                  className="accent-emerald-600"
                />
                <span>ظاهرة للعملاء في الفلاتر والصفحة الرئيسية</span>
              </label>

              <TranslationStatusPanel
                entityType="occasion"
                entityId={editingOccasion.id}
                meta={editingOccasion.translationMeta}
                compact
                fields={[
                  { key: 'name', label: 'اسم المناسبة (EN)', arValue: editingOccasion.name, enValue: editingOccasion.nameEn },
                  { key: 'description', label: 'الوصف (EN)', arValue: editingOccasion.description, enValue: editingOccasion.descriptionEn, multiline: true },
                  { key: 'badge', label: 'الشارة الترويجية (EN)', arValue: editingOccasion.badge, enValue: editingOccasion.badgeEn }
                ]}
                onManualChange={(key, nextValue, markAsManual) => {
                  const currentManual = new Set(editingOccasion.translationMeta?.manualOverrides || []);
                  if (markAsManual && nextValue.trim()) currentManual.add(key);
                  const nextMeta = {
                    ...(editingOccasion.translationMeta || { status: 'idle' as const }),
                    manualOverrides: Array.from(currentManual)
                  };
                  if (key === 'name') setEditingOccasion({ ...editingOccasion, nameEn: nextValue, translationMeta: nextMeta });
                  if (key === 'description') setEditingOccasion({ ...editingOccasion, descriptionEn: nextValue, translationMeta: nextMeta });
                  if (key === 'badge') setEditingOccasion({ ...editingOccasion, badgeEn: nextValue, translationMeta: nextMeta });
                }}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-pink-100">
                <button
                  type="button"
                  onClick={() => setIsOccasionModalOpen(false)}
                  className="px-4 py-2 border border-[#F8DDE6] rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ المناسبة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT FLOWER TYPE */}
      {isFlowerTypeModalOpen && editingFlowerType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 w-full max-w-md space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-pink-100 pb-3">
              <h3 className="font-bold text-sm text-[#2D141E]">
                {editingFlowerType.id ? 'تعديل نوع الزهور' : 'إضافة نوع زهور جديد'}
              </h3>
              <button type="button" onClick={() => setIsFlowerTypeModalOpen(false)} className="text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFlowerTypeSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2">
                <div className="col-span-3">
                  <label className="block font-bold mb-1">التسمية بالعربية *</label>
                  <input
                    type="text"
                    required
                    value={editingFlowerType.name || ''}
                    onChange={(e) => setEditingFlowerType({ ...editingFlowerType, name: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                    placeholder="مثال: ورد مجفف فاخر"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الرمز</label>
                  <input
                    type="text"
                    value={editingFlowerType.emoji || '🌸'}
                    onChange={(e) => setEditingFlowerType({ ...editingFlowerType, emoji: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">التسمية بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingFlowerType.nameEn || ''}
                  onChange={(e) => setEditingFlowerType({ ...editingFlowerType, nameEn: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                  placeholder="Dried Luxury Roses"
                />
              </div>

              {!editingFlowerType.id && (
                <div>
                  <label className="block font-bold mb-1">المفتاح البرمجي (بالإنجليزية بدون مسافات)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingFlowerType.value || ''}
                    onChange={(e) => setEditingFlowerType({ ...editingFlowerType, value: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left font-mono"
                    placeholder="dried"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-700">
                <input
                  type="checkbox"
                  checked={editingFlowerType.isActive !== false}
                  onChange={(e) => setEditingFlowerType({ ...editingFlowerType, isActive: e.target.checked })}
                  className="accent-emerald-600"
                />
                <span>ظاهر للعملاء في شريط الفلترة</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-pink-100">
                <button
                  type="button"
                  onClick={() => setIsFlowerTypeModalOpen(false)}
                  className="px-4 py-2 border border-[#F8DDE6] rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ نوع الزهور
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
