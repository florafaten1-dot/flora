import React, { useState } from 'react';
import {
  Compass,
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Link2,
  FolderKanban,
  AlertTriangle,
  CheckCircle2,
  X,
  RefreshCw
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BottomNavGroup, BottomNavLink, BottomNavLinkType } from '../../types';
import { isSafeNavigationUrl } from '../../lib/urlSafety';

const STATIC_PAGE_OPTIONS: { value: string; label: string; labelEn: string }[] = [
  { value: 'products', label: 'جميع الباقات والمنتجات', labelEn: 'All Packages & Products' },
  { value: 'packages', label: 'قسم البكجات الحصرية', labelEn: 'Exclusive Packages' },
  { value: 'occasions', label: 'هدايا حسب المناسبة', labelEn: 'Gifts by Occasion' },
  { value: 'affiliate', label: 'التسويق بالعمولة', labelEn: 'Affiliate Program' },
  { value: 'about', label: 'من نحن', labelEn: 'About Us' },
  { value: 'contact', label: 'اتصل بنا', labelEn: 'Contact Us' },
  { value: 'tracking', label: 'تتبع حالة الطلب', labelEn: 'Order Tracking' },
  { value: 'faq', label: 'الأسئلة الشائعة', labelEn: 'FAQ' },
  { value: 'delivery-policy', label: 'سياسة التوصيل والاسترجاع', labelEn: 'Delivery & Return Policy' },
  { value: 'privacy', label: 'سياسة الخصوصية', labelEn: 'Privacy Policy' },
  { value: 'terms', label: 'الشروط والأحكام', labelEn: 'Terms & Conditions' }
];

const LINK_TYPE_LABELS: Record<BottomNavLinkType, string> = {
  page: 'صفحة داخلية بالمتجر',
  category: 'تصنيف منتجات',
  occasion: 'مناسبة محددة',
  product: 'منتج محدد',
  package: 'باقة / بكج محدد',
  custom: 'رابط خارجي أو مخصص'
};

export const BottomNavManager: React.FC = () => {
  const {
    bottomNavSettings,
    updateBottomNavSettings,
    categories,
    occasions,
    products,
    packages
  } = useStore();

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editingGroup, setEditingGroup] = useState<Partial<BottomNavGroup> | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  const [editingLink, setEditingLink] = useState<Partial<BottomNavLink> | null>(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);

  const sortedGroups = [...bottomNavSettings.groups].sort((a, b) => a.order - b.order);
  const sortedLinks = [...bottomNavSettings.links].sort((a, b) => a.order - b.order);

  const showStatus = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => setStatusMessage(null), 4500);
  };

  const persist = async (next: typeof bottomNavSettings, successText: string) => {
    setBusy(true);
    try {
      await updateBottomNavSettings(next);
      showStatus('success', successText);
    } catch (err: any) {
      showStatus('error', err?.message || 'تعذر حفظ التغييرات');
    } finally {
      setBusy(false);
    }
  };

  // GROUP CRUD
  const handleSaveGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup || !editingGroup.title?.trim()) return;

    const nextGroups = editingGroup.id
      ? sortedGroups.map(g =>
          g.id === editingGroup.id
            ? {
                ...g,
                title: editingGroup.title!.trim(),
                titleEn: (editingGroup.titleEn || editingGroup.title!).trim(),
                isActive: editingGroup.isActive ?? true
              }
            : g
        )
      : [
          ...sortedGroups,
          {
            id: `grp_${Date.now().toString(36)}`,
            title: editingGroup.title.trim(),
            titleEn: (editingGroup.titleEn || editingGroup.title).trim(),
            isActive: editingGroup.isActive ?? true,
            order: sortedGroups.length + 1
          }
        ];

    await persist({ ...bottomNavSettings, groups: nextGroups }, 'تم حفظ المجموعة بنجاح');
    setIsGroupModalOpen(false);
    setEditingGroup(null);
  };

  const handleMoveGroup = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sortedGroups.length) return;
    const reordered = [...sortedGroups];
    [reordered[idx], reordered[target]] = [reordered[target], reordered[idx]];
    const normalized = reordered.map((g, i) => ({ ...g, order: i + 1 }));
    await persist({ ...bottomNavSettings, groups: normalized }, 'تم تحديث ترتيب المجموعات');
  };

  const handleDeleteGroup = async (group: BottomNavGroup) => {
    const groupLinks = sortedLinks.filter(l => l.groupId === group.id);
    if (groupLinks.length > 0 && sortedGroups.length <= 1) {
      showStatus('error', 'لا يمكن حذف المجموعة الأخيرة بينما تحتوي على روابط.');
      return;
    }
    const confirmMsg = groupLinks.length > 0
      ? `تحتوي مجموعة "${group.title}" على ${groupLinks.length} روابط. سيتم نقلها تلقائياً إلى أول مجموعة متاحة. هل تريد المتابعة؟`
      : `هل أنت متأكد من حذف مجموعة "${group.title}"؟`;
    if (!confirm(confirmMsg)) return;

    const nextGroups = sortedGroups
      .filter(g => g.id !== group.id)
      .map((g, idx) => ({ ...g, order: idx + 1 }));
    const fallbackGroupId = nextGroups[0]?.id || '';
    const nextLinks = sortedLinks.map(l =>
      l.groupId === group.id ? { ...l, groupId: fallbackGroupId } : l
    );

    await persist({ ...bottomNavSettings, groups: nextGroups, links: nextLinks }, 'تم حذف المجموعة بنجاح');
  };

  // LINK CRUD
  const getDefaultTargetForType = (type: BottomNavLinkType): string => {
    if (type === 'page') return STATIC_PAGE_OPTIONS[0].value;
    if (type === 'category') return categories[0]?.slug || '';
    if (type === 'occasion') return occasions[0]?.id || '';
    if (type === 'product') return products[0]?.id || '';
    if (type === 'package') return packages[0]?.id || '';
    return 'https://';
  };

  const handleSaveLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLink || !editingLink.label?.trim() || !editingLink.linkType) return;

    const targetVal = (editingLink.target || '').trim();
    if (!targetVal) {
      showStatus('error', 'يرجى تحديد الوجهة المطلوبة للرابط');
      return;
    }

    if (editingLink.linkType === 'custom' && !isSafeNavigationUrl(targetVal)) {
      showStatus('error', 'الرابط المخصص غير صالح أو غير آمن. يسمح فقط بروابط https:// أو http:// أو mailto: أو tel: أو مسار يبدأ بـ /');
      return;
    }

    const groupId = editingLink.groupId || sortedGroups[0]?.id || '';
    const nextLinks = editingLink.id
      ? sortedLinks.map(l =>
          l.id === editingLink.id
            ? {
                ...l,
                groupId,
                label: editingLink.label!.trim(),
                labelEn: (editingLink.labelEn || editingLink.label!).trim(),
                linkType: editingLink.linkType!,
                target: targetVal,
                badge: (editingLink.badge || '').trim() || undefined,
                isActive: editingLink.isActive ?? true
              }
            : l
        )
      : [
          ...sortedLinks,
          {
            id: `bn_${Date.now().toString(36)}`,
            groupId,
            label: editingLink.label.trim(),
            labelEn: (editingLink.labelEn || editingLink.label).trim(),
            linkType: editingLink.linkType,
            target: targetVal,
            badge: (editingLink.badge || '').trim() || undefined,
            isActive: editingLink.isActive ?? true,
            order: sortedLinks.filter(l => l.groupId === groupId).length + 1
          }
        ];

    await persist({ ...bottomNavSettings, links: nextLinks }, 'تم حفظ الرابط وتحديث أسفل الصفحة');
    setIsLinkModalOpen(false);
    setEditingLink(null);
  };

  const handleMoveLinkInGroup = async (groupId: string, linkId: string, dir: -1 | 1) => {
    const groupLinks = sortedLinks.filter(l => l.groupId === groupId);
    const otherLinks = sortedLinks.filter(l => l.groupId !== groupId);
    const idx = groupLinks.findIndex(l => l.id === linkId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= groupLinks.length) return;

    [groupLinks[idx], groupLinks[targetIdx]] = [groupLinks[targetIdx], groupLinks[idx]];
    const normalizedGroup = groupLinks.map((l, i) => ({ ...l, order: i + 1 }));
    await persist(
      { ...bottomNavSettings, links: [...otherLinks, ...normalizedGroup] },
      'تم تحديث ترتيب الرابط'
    );
  };

  const handleToggleLinkActive = async (linkId: string) => {
    const nextLinks = sortedLinks.map(l =>
      l.id === linkId ? { ...l, isActive: !l.isActive } : l
    );
    await persist({ ...bottomNavSettings, links: nextLinks }, 'تم تحديث حالة ظهور الرابط');
  };

  const handleDeleteLink = async (link: BottomNavLink) => {
    if (!confirm(`هل أنت متأكد من حذف الرابط "${link.label}"؟`)) return;
    const nextLinks = sortedLinks.filter(l => l.id !== link.id);
    await persist({ ...bottomNavSettings, links: nextLinks }, 'تم حذف الرابط بنجاح');
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Bar */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-[#2D141E] flex items-center gap-2">
              <Compass className="w-5 h-5 text-[#AD647D]" />
              <span>إدارة روابط أسفل الصفحة (قبل التذييل)</span>
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              تحكم كامل بالمجموعات والروابط الظاهرة للعملاء في القسم الفاخر أسفل الصفحة مباشرة قبل الفوتر.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {busy && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#AD647D] bg-[#FFF0F4] px-3 py-1.5 rounded-full">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>جاري الحفظ...</span>
              </span>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                persist(
                  { ...bottomNavSettings, enabled: !bottomNavSettings.enabled },
                  bottomNavSettings.enabled ? 'تم إخفاء قسم الروابط السفلية' : 'تم تفعيل قسم الروابط السفلية'
                )
              }
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                bottomNavSettings.enabled
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {bottomNavSettings.enabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span>{bottomNavSettings.enabled ? 'القسم ظاهر بالمتجر' : 'القسم مخفي حالياً'}</span>
            </button>
          </div>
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

        {/* Section Title Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-pink-50 text-xs">
          <div>
            <label className="block font-bold text-[#4A2030] mb-1">عنوان القسم (عربي)</label>
            <input
              type="text"
              value={bottomNavSettings.title}
              onChange={(e) =>
                updateBottomNavSettings({ ...bottomNavSettings, title: e.target.value }).catch(() => {})
              }
              className="w-full border border-[#F8DDE6] rounded-xl p-2"
            />
          </div>
          <div>
            <label className="block font-bold text-[#4A2030] mb-1">عنوان القسم (إنجليزي)</label>
            <input
              type="text"
              dir="ltr"
              value={bottomNavSettings.titleEn}
              onChange={(e) =>
                updateBottomNavSettings({ ...bottomNavSettings, titleEn: e.target.value }).catch(() => {})
              }
              className="w-full border border-[#F8DDE6] rounded-xl p-2 text-left"
            />
          </div>
          <div className="sm:col-span-2 flex items-end justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingGroup({ title: '', titleEn: '', isActive: true });
                setIsGroupModalOpen(true);
              }}
              className="py-2 px-4 bg-white border border-[#C9A46A] text-[#9A7432] hover:bg-[#FFF9EE] rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FolderKanban className="w-4 h-4" />
              <span>إضافة مجموعة جديدة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingLink({
                  groupId: sortedGroups[0]?.id || '',
                  label: '',
                  labelEn: '',
                  linkType: 'category',
                  target: categories[0]?.slug || '',
                  isActive: true
                });
                setIsLinkModalOpen(true);
              }}
              className="py-2 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة رابط جديد</span>
            </button>
          </div>
        </div>
      </div>

      {/* Groups & Links Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {sortedGroups.map((group, gIdx) => {
          const groupLinks = sortedLinks.filter(l => l.groupId === group.id);
          return (
            <div
              key={group.id}
              className={`bg-white rounded-3xl border p-5 flex flex-col justify-between gap-4 shadow-xs ${
                !group.isActive ? 'border-amber-300 bg-amber-50/20 opacity-85' : 'border-[#F8DDE6]'
              }`}
            >
              <div className="space-y-3">
                {/* Group Header */}
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-pink-100">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="font-black text-sm text-[#2D141E] truncate">{group.title}</h4>
                      {!group.isActive && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          مخفية
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-gray-400 block" dir="ltr">{group.titleEn}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={gIdx === 0 || busy}
                      onClick={() => handleMoveGroup(gIdx, -1)}
                      className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      title="تحريك المجموعة"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={gIdx === sortedGroups.length - 1 || busy}
                      onClick={() => handleMoveGroup(gIdx, 1)}
                      className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                      title="تحريك المجموعة"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroup(group);
                        setIsGroupModalOpen(true);
                      }}
                      className="p-1 text-[#AD647D] hover:bg-pink-50 rounded cursor-pointer"
                      title="تعديل المجموعة"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(group)}
                      className="p-1 text-gray-400 hover:text-red-600 rounded cursor-pointer"
                      title="حذف المجموعة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Group Links */}
                {groupLinks.length === 0 ? (
                  <div className="text-center py-6 text-xs text-gray-400 bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6]">
                    لا توجد روابط في هذه المجموعة بعد
                  </div>
                ) : (
                  <div className="space-y-2">
                    {groupLinks.map((link, lIdx) => (
                      <div
                        key={link.id}
                        className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                          link.isActive ? 'bg-[#FFFDFD] border-[#F8DDE6]' : 'bg-amber-50/40 border-amber-200 opacity-75'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <Link2 className="w-3.5 h-3.5 text-[#C9A46A] shrink-0" />
                            <span className="text-xs font-bold text-[#2D141E] truncate">{link.label}</span>
                            {!link.isActive && (
                              <span className="text-[9px] font-bold px-1 rounded bg-amber-100 text-amber-800">
                                مخفي
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate mt-0.5">
                            {LINK_TYPE_LABELS[link.linkType]} • <span className="font-mono">{link.target}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={lIdx === 0 || busy}
                            onClick={() => handleMoveLinkInGroup(group.id, link.id, -1)}
                            className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={lIdx === groupLinks.length - 1 || busy}
                            onClick={() => handleMoveLinkInGroup(group.id, link.id, 1)}
                            className="p-1 rounded border border-[#F8DDE6] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleLinkActive(link.id)}
                            className="p-1 rounded border border-[#F8DDE6] text-[#AD647D] hover:bg-pink-50 cursor-pointer"
                            title={link.isActive ? 'إخفاء الرابط' : 'إظهار الرابط'}
                          >
                            {link.isActive ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLink(link);
                              setIsLinkModalOpen(true);
                            }}
                            className="p-1 text-[#AD647D] hover:bg-pink-50 rounded cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteLink(link)}
                            className="p-1 text-gray-400 hover:text-red-600 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingLink({
                    groupId: group.id,
                    label: '',
                    labelEn: '',
                    linkType: 'page',
                    target: 'products',
                    isActive: true
                  });
                  setIsLinkModalOpen(true);
                }}
                className="w-full py-2 border border-dashed border-[#E7A0B4] text-[#AD647D] hover:bg-[#FFF0F4] rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة رابط في "{group.title}"</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* GROUP MODAL */}
      {isGroupModalOpen && editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 w-full max-w-md space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-pink-100 pb-3">
              <h3 className="font-bold text-sm text-[#2D141E]">
                {editingGroup.id ? 'تعديل المجموعة' : 'إضافة مجموعة روابط جديدة'}
              </h3>
              <button type="button" onClick={() => setIsGroupModalOpen(false)} className="text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGroupSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">اسم المجموعة بالعربية *</label>
                <input
                  type="text"
                  required
                  value={editingGroup.title || ''}
                  onChange={(e) => setEditingGroup({ ...editingGroup, title: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  placeholder="مثال: أقسام الورود والهدايا"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">اسم المجموعة بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingGroup.titleEn || ''}
                  onChange={(e) => setEditingGroup({ ...editingGroup, titleEn: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                  placeholder="Floral Collections"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-700">
                <input
                  type="checkbox"
                  checked={editingGroup.isActive !== false}
                  onChange={(e) => setEditingGroup({ ...editingGroup, isActive: e.target.checked })}
                  className="accent-emerald-600"
                />
                <span>المجموعة ظاهرة للعملاء</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-pink-100">
                <button
                  type="button"
                  onClick={() => setIsGroupModalOpen(false)}
                  className="px-4 py-2 border border-[#F8DDE6] rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ المجموعة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LINK MODAL */}
      {isLinkModalOpen && editingLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 w-full max-w-md space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-pink-100 pb-3">
              <h3 className="font-bold text-sm text-[#2D141E]">
                {editingLink.id ? 'تعديل رابط التنقل' : 'إضافة رابط تنقل جديد'}
              </h3>
              <button type="button" onClick={() => setIsLinkModalOpen(false)} className="text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLinkSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">اسم الرابط بالعربية *</label>
                <input
                  type="text"
                  required
                  value={editingLink.label || ''}
                  onChange={(e) => setEditingLink({ ...editingLink, label: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  placeholder="مثال: الورود الطبيعية الهولندية"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">الاسم بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingLink.labelEn || ''}
                  onChange={(e) => setEditingLink({ ...editingLink, labelEn: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left"
                  placeholder="Dutch Natural Flowers"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold mb-1">المجموعة *</label>
                  <select
                    value={editingLink.groupId || sortedGroups[0]?.id || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, groupId: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {sortedGroups.map(g => (
                      <option key={g.id} value={g.id}>{g.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">نوع الوجهة *</label>
                  <select
                    value={editingLink.linkType || 'page'}
                    onChange={(e) => {
                      const nextType = e.target.value as BottomNavLinkType;
                      setEditingLink({
                        ...editingLink,
                        linkType: nextType,
                        target: getDefaultTargetForType(nextType)
                      });
                    }}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {(Object.keys(LINK_TYPE_LABELS) as BottomNavLinkType[]).map(k => (
                      <option key={k} value={k}>{LINK_TYPE_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dynamic Destination Target Selector */}
              <div>
                <label className="block font-bold mb-1">الوجهة المستهدفة *</label>
                {editingLink.linkType === 'page' && (
                  <select
                    value={editingLink.target || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {STATIC_PAGE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                )}

                {editingLink.linkType === 'category' && (
                  <select
                    value={editingLink.target || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {categories.map(c => (
                      <option key={c.id} value={c.slug}>{c.name} ({c.slug})</option>
                    ))}
                  </select>
                )}

                {editingLink.linkType === 'occasion' && (
                  <select
                    value={editingLink.target || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {occasions.map(o => (
                      <option key={o.id} value={o.id}>{o.emoji} {o.name}</option>
                    ))}
                  </select>
                )}

                {editingLink.linkType === 'product' && (
                  <select
                    value={editingLink.target || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {products.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                )}

                {editingLink.linkType === 'package' && (
                  <select
                    value={editingLink.target || ''}
                    onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                    className="w-full border border-[#F8DDE6] rounded-xl p-2.5"
                  >
                    {packages.map(pkg => (
                      <option key={pkg.id} value={pkg.id}>{pkg.name}</option>
                    ))}
                  </select>
                )}

                {editingLink.linkType === 'custom' && (
                  <div className="space-y-1">
                    <input
                      type="text"
                      dir="ltr"
                      required
                      value={editingLink.target || ''}
                      onChange={(e) => setEditingLink({ ...editingLink, target: e.target.value })}
                      className="w-full border border-[#F8DDE6] rounded-xl p-2.5 text-left font-mono"
                      placeholder="https://example.com أو /..."
                    />
                    {editingLink.target && !isSafeNavigationUrl(editingLink.target) && (
                      <span className="text-[10px] font-bold text-red-600 block">
                        رابط غير آمن: يسمح فقط بروابط https:// أو http:// أو mailto: أو tel: أو مسار داخلي يبدأ بـ /
                      </span>
                    )}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-700">
                <input
                  type="checkbox"
                  checked={editingLink.isActive !== false}
                  onChange={(e) => setEditingLink({ ...editingLink, isActive: e.target.checked })}
                  className="accent-emerald-600"
                />
                <span>إظهار الرابط للعملاء</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-pink-100">
                <button
                  type="button"
                  onClick={() => setIsLinkModalOpen(false)}
                  className="px-4 py-2 border border-[#F8DDE6] rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 bg-[#AD647D] text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ الرابط
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
