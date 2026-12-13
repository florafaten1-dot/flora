import React, { useEffect, useRef } from 'react';
import { Gift, Plus, Ruler, Sparkles, Trash2 } from 'lucide-react';
import { ProductAddon, ProductSize } from '../../types';
import {
  calculateDiscountPercent,
  formatCurrencyAmount,
  roundCurrency
} from '../../lib/discountUtils';

interface ItemCustomizationEditorProps {
  /** Reset draft backup whenever switching to a different item */
  itemKey: string;
  itemLabel: 'المنتج' | 'الباقة';
  baseCurrentPrice: number;
  baseOriginalPrice?: number | null;
  sizes: ProductSize[];
  addons: ProductAddon[];
  onChangeSizes: (nextSizes: ProductSize[]) => void;
  onChangeAddons: (nextAddons: ProductAddon[]) => void;
}

const SIZE_PRESETS: { label: string; name: string; capacity: string; offset: number }[] = [
  { label: '+ حجم صغير', name: 'صغير', capacity: '15 وردة', offset: 0 },
  { label: '+ حجم وسط', name: 'وسط', capacity: '25 وردة', offset: 50 },
  { label: '+ حجم كبير', name: 'كبير', capacity: '40 وردة', offset: 110 }
];

const ADDON_PRESETS: { label: string; name: string; price: number; icon: string }[] = [
  { label: '🍫 شوكولاتة بلجيكية (65 ر.س)', name: 'شوكولاتة بلجيكية فاخرة', price: 65, icon: '🍫' },
  { label: '🎈 بالون هيليوم (30 ر.س)', name: 'بالون هيليوم أنيق', price: 30, icon: '🎈' },
  { label: '🎁 توزيعات فاخرة (45 ر.س)', name: 'توزيعات مناسبات فاخرة', price: 45, icon: '🎁' },
  { label: '🎀 شريط ساتان مخصص (20 ر.س)', name: 'شريط ساتان مطبوع باسم خاص', price: 20, icon: '🎀' }
];

export const ItemCustomizationEditor: React.FC<ItemCustomizationEditorProps> = ({
  itemKey,
  itemLabel,
  baseCurrentPrice,
  baseOriginalPrice = null,
  sizes,
  addons,
  onChangeSizes,
  onChangeAddons
}) => {
  const safeBaseCurrent = roundCurrency(Math.max(1, Number(baseCurrentPrice) || 100));
  const safeBaseOriginal =
    typeof baseOriginalPrice === 'number' && baseOriginalPrice > safeBaseCurrent
      ? roundCurrency(baseOriginalPrice)
      : undefined;

  const sizesDraftBackupRef = useRef<ProductSize[]>([]);
  const addonsDraftBackupRef = useRef<ProductAddon[]>([]);

  useEffect(() => {
    sizesDraftBackupRef.current = [];
    addonsDraftBackupRef.current = [];
  }, [itemKey]);

  const hasSizesEnabled = sizes.length > 0;
  const hasAddonsEnabled = addons.length > 0;

  const handleToggleSizes = (enabled: boolean) => {
    if (!enabled) {
      if (sizes.length > 0) {
        sizesDraftBackupRef.current = sizes;
      }
      onChangeSizes([]);
      return;
    }

    if (sizesDraftBackupRef.current.length > 0) {
      onChangeSizes(sizesDraftBackupRef.current);
      return;
    }

    onChangeSizes([
      {
        id: `sz_${Date.now()}_sm`,
        name: 'صغير',
        capacity: '15 وردة',
        price: safeBaseCurrent,
        ...(safeBaseOriginal ? { originalPrice: safeBaseOriginal } : {}),
        priceDelta: 0
      },
      {
        id: `sz_${Date.now()}_lg`,
        name: 'كبير',
        capacity: '35 وردة',
        price: roundCurrency(safeBaseCurrent + 90),
        ...(safeBaseOriginal ? { originalPrice: roundCurrency(safeBaseOriginal + 110) } : {}),
        priceDelta: 0
      }
    ]);
  };

  const handleAddSizeRow = (preset?: { name: string; capacity: string; offset: number }) => {
    const newRow: ProductSize = {
      id: `sz_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      name: preset?.name || '',
      capacity: preset?.capacity || '',
      price: roundCurrency(safeBaseCurrent + (preset?.offset || 0)),
      priceDelta: 0
    };
    onChangeSizes([...sizes, newRow]);
  };

  const handleUpdateSizeRow = (index: number, patch: Partial<ProductSize>) => {
    const next = [...sizes];
    const current = next[index];
    if (!current) return;

    // Ensure converting legacy priceDelta row into explicit price mode when prices are edited
    const currentEffectivePrice =
      typeof current.price === 'number' && current.price > 0
        ? current.price
        : roundCurrency(safeBaseCurrent + (current.priceDelta || 0));

    const updated: ProductSize = {
      ...current,
      ...patch,
      price: patch.price !== undefined ? patch.price : currentEffectivePrice,
      priceDelta: 0
    };

    if (patch.originalPrice === undefined && 'originalPrice' in patch) {
      delete updated.originalPrice;
    }

    next[index] = updated;
    onChangeSizes(next);
  };

  const handleRemoveSizeRow = (index: number) => {
    const next = [...sizes];
    next.splice(index, 1);
    onChangeSizes(next);
  };

  const handleToggleAddons = (enabled: boolean) => {
    if (!enabled) {
      if (addons.length > 0) {
        addonsDraftBackupRef.current = addons;
      }
      onChangeAddons([]);
      return;
    }

    if (addonsDraftBackupRef.current.length > 0) {
      onChangeAddons(addonsDraftBackupRef.current);
      return;
    }

    onChangeAddons([
      {
        id: `add_${Date.now()}_1`,
        name: 'شوكولاتة بلجيكية فاخرة',
        price: 65,
        icon: '🍫'
      },
      {
        id: `add_${Date.now()}_2`,
        name: 'توزيعات مناسبات فاخرة',
        price: 45,
        icon: '🎁'
      }
    ]);
  };

  const handleAddAddonRow = (preset?: { name: string; price: number; icon: string }) => {
    const nextRow: ProductAddon = {
      id: `add_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      name: preset?.name || '',
      price: preset ? preset.price : 35,
      icon: preset?.icon || '🎁'
    };
    onChangeAddons([...addons, nextRow]);
  };

  const handleUpdateAddonRow = (index: number, patch: Partial<ProductAddon>) => {
    const next = [...addons];
    if (!next[index]) return;
    next[index] = { ...next[index], ...patch };
    onChangeAddons(next);
  };

  const handleRemoveAddonRow = (index: number) => {
    const next = [...addons];
    next.splice(index, 1);
    onChangeAddons(next);
  };

  return (
    <div className="space-y-4">
      {/* 1. Custom Sizes Section (كبير / صغير / سعة / سعر قبل وبعد الخصم) */}
      <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Ruler className="w-4 h-4 text-[#AD647D] shrink-0" />
            <div>
              <span className="font-extrabold text-[#2D141E] text-xs block">
                الأحجام والسعات والأسعار ({itemLabel})
              </span>
              <span className="text-[10px] text-gray-500">
                حدّد أحجاماً (كبير / صغير / مخصص) مع سعة كل حجم وسعره قبل الخصم وبعد الخصم.
              </span>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 rounded-full border border-[#F8DDE6] shadow-2xs shrink-0">
            <input
              type="checkbox"
              checked={hasSizesEnabled}
              onChange={(e) => handleToggleSizes(e.target.checked)}
              className="accent-[#AD647D] w-4 h-4"
            />
            <span className="text-[11px] font-extrabold text-[#AD647D]">
              {hasSizesEnabled ? `مفعّل (${sizes.length} أحجام)` : 'إضافة أحجام'}
            </span>
          </label>
        </div>

        {!hasSizesEnabled ? (
          <div className="text-[11px] text-gray-500 bg-white/80 rounded-xl px-3 py-2 border border-dashed border-[#F8DDE6]">
            بدون أحجام محددة — يظهر {itemLabel} للعميل بالسعر الموحد فقط. فعّل الخيار بالأعلى لتحديد أحجام مثل (صغير / كبير).
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Quick Preset Size Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {SIZE_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleAddSizeRow(preset)}
                  className="px-2.5 py-1 rounded-full bg-white hover:bg-[#FFF0F4] text-[#AD647D] border border-[#F8DDE6] text-[10px] font-bold transition cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleAddSizeRow()}
                className="px-2.5 py-1 rounded-full bg-[#AD647D] hover:bg-[#8C465F] text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>حجم مخصص</span>
              </button>
            </div>

            {/* Size Rows */}
            <div className="space-y-2">
              {sizes.map((sz, idx) => {
                const displaySellingPrice =
                  typeof sz.price === 'number' && sz.price > 0
                    ? sz.price
                    : roundCurrency(safeBaseCurrent + (sz.priceDelta || 0));
                const origVal =
                  typeof sz.originalPrice === 'number' && sz.originalPrice > 0
                    ? sz.originalPrice
                    : undefined;
                const percent =
                  origVal && origVal > displaySellingPrice
                    ? calculateDiscountPercent(origVal, displaySellingPrice)
                    : 0;
                const invalidOrig = Boolean(origVal !== undefined && origVal <= displaySellingPrice);

                return (
                  <div
                    key={sz.id || idx}
                    className="p-3 rounded-xl bg-white border border-[#F8DDE6] space-y-2 shadow-2xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-[#4A2030] mb-1">
                          اسم الحجم *
                        </label>
                        <input
                          type="text"
                          placeholder="مثال: صغير / كبير"
                          value={sz.name}
                          onChange={(e) => handleUpdateSizeRow(idx, { name: e.target.value })}
                          className="w-full border border-[#F8DDE6] rounded-lg p-1.5 text-[11px] font-bold"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-[#4A2030] mb-1">
                          سعة الحجم (اختياري)
                        </label>
                        <input
                          type="text"
                          placeholder="مثال: 25 وردة / 40 سم"
                          value={sz.capacity || ''}
                          onChange={(e) => handleUpdateSizeRow(idx, { capacity: e.target.value })}
                          className="w-full border border-[#F8DDE6] rounded-lg p-1.5 text-[11px]"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-gray-500 mb-1">
                          السعر قبل الخصم (ر.س)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          placeholder="بدون خصم"
                          value={origVal ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            handleUpdateSizeRow(idx, {
                              originalPrice: raw ? Number(raw) : undefined
                            });
                          }}
                          className="w-full border border-[#F8DDE6] rounded-lg p-1.5 text-[11px] text-gray-600"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-[#AD647D] mb-1">
                          السعر بعد الخصم *
                        </label>
                        <input
                          type="number"
                          min={1}
                          step="any"
                          value={displaySellingPrice || ''}
                          onChange={(e) =>
                            handleUpdateSizeRow(idx, {
                              price: Number(e.target.value)
                            })
                          }
                          className="w-full border border-[#AD647D]/60 bg-[#FFF9FA] rounded-lg p-1.5 text-[11px] font-black text-[#AD647D]"
                        />
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveSizeRow(idx)}
                          className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                          title="حذف الحجم"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Live discount / validation summary for this size */}
                    <div className="flex items-center justify-between gap-2 text-[10px] pt-1 border-t border-pink-50 flex-wrap">
                      <span className="text-gray-500">
                        {sz.capacity ? `السعة: ${sz.capacity}` : 'يمكنك كتابة السعة مثل: 20 وردة أو 30×40 سم'}
                      </span>
                      {invalidOrig ? (
                        <span className="text-red-600 font-bold">
                          السعر قبل الخصم يجب أن يكون أكبر من السعر بعد الخصم
                        </span>
                      ) : percent > 0 && origVal ? (
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-[#A63A50] text-white font-black">
                            خصم {percent}%
                          </span>
                          <span className="text-emerald-700 font-bold">
                            توفير {formatCurrencyAmount(origVal - displaySellingPrice)} ر.س
                          </span>
                        </div>
                      ) : (
                        <span className="text-[#AD647D] font-bold">
                          السعر النهائي للحجم: {formatCurrencyAmount(displaySellingPrice)} ر.س
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. Luxury Add-ons & Party Favors Toggle Section */}
      <div className="p-3.5 rounded-2xl bg-[#FFF8F2] border border-[#F3D7BE] space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-[#C9A46A] shrink-0" />
            <div>
              <span className="font-extrabold text-[#2D141E] text-xs block">
                هل يوجد إضافات فاخرة وتوزيعات مع {itemLabel}؟
              </span>
              <span className="text-[10px] text-gray-500">
                عند التفعيل تظهر خيارات الشوكولاتة والبالونات والتوزيعات للعميل، وعند الإيقاف تختفي تماماً.
              </span>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 rounded-full border border-[#EBD5BD] shadow-2xs shrink-0">
            <input
              type="checkbox"
              checked={hasAddonsEnabled}
              onChange={(e) => handleToggleAddons(e.target.checked)}
              className="accent-[#C9A46A] w-4 h-4"
            />
            <span className="text-[11px] font-extrabold text-[#9A7432]">
              {hasAddonsEnabled ? `نعم، يوجد (${addons.length})` : 'لا يوجد إضافات'}
            </span>
          </label>
        </div>

        {!hasAddonsEnabled ? (
          <div className="text-[11px] text-gray-500 bg-white/80 rounded-xl px-3 py-2 border border-dashed border-[#EBD5BD]">
            تم إيقاف الإضافات الفاخرة والتوزيعات — لن يظهر هذا القسم في صفحة {itemLabel} للعملاء.
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Quick Addon Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              {ADDON_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleAddAddonRow(preset)}
                  className="px-2.5 py-1 rounded-full bg-white hover:bg-[#FFF3E6] text-[#9A7432] border border-[#EBD5BD] text-[10px] font-bold transition cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleAddAddonRow()}
                className="px-2.5 py-1 rounded-full bg-[#C9A46A] hover:bg-[#B38F56] text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>إضافة مخصصة</span>
              </button>
            </div>

            {/* Addon Rows */}
            <div className="space-y-2">
              {addons.map((addon, idx) => (
                <div
                  key={addon.id || idx}
                  className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-[#F3D7BE]"
                >
                  <input
                    type="text"
                    placeholder="🎁"
                    value={addon.icon || ''}
                    onChange={(e) => handleUpdateAddonRow(idx, { icon: e.target.value })}
                    className="col-span-2 sm:col-span-1 border border-[#F8DDE6] rounded-lg p-1.5 text-center text-xs"
                    title="رمز / إيموجي"
                  />
                  <input
                    type="text"
                    placeholder="اسم الإضافة أو التوزيعة *"
                    value={addon.name}
                    onChange={(e) => handleUpdateAddonRow(idx, { name: e.target.value })}
                    className="col-span-6 sm:col-span-7 border border-[#F8DDE6] rounded-lg p-1.5 text-[11px] font-bold"
                  />
                  <div className="col-span-3 flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="السعر"
                      value={addon.price}
                      onChange={(e) =>
                        handleUpdateAddonRow(idx, { price: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full border border-[#F8DDE6] rounded-lg p-1.5 text-[11px] font-black text-[#AD647D] text-center"
                    />
                    <span className="text-[10px] text-gray-500 shrink-0">ر.س</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAddonRow(idx)}
                    className="col-span-1 text-red-500 hover:bg-red-50 p-1.5 rounded-lg cursor-pointer flex justify-center"
                    title="حذف الإضافة"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
