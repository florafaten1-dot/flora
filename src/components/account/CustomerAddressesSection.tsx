import React, { useState } from 'react';
import {
  MapPin,
  Plus,
  Pencil,
  Trash2,
  Star,
  Check,
  X,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Save
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { CustomerAddress } from '../../types';
import {
  formatCustomerAddressLine,
  sanitizeCustomerAddresses,
  validateCustomerAddress
} from '../../lib/authHelpers';

const MAKKAH_CITIES = [
  'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)',
  'مكة المكرمة - حي الحمراء وأم الجود',
  'مكة المكرمة - الرصيفة والزهراء',
  'مكة المكرمة - العوالي والنسيم',
  'مكة المكرمة - العزيزية والجامعة',
  'مكة المكرمة - الشوقية والكعكية',
  'مكة المكرمة - بطحاء قريش والهجرة',
  'مكة المكرمة - الشرائع والخضراء',
  'مكة المكرمة - النوارية والعمرة',
  'مكة المكرمة - الزاهر والعتيبية',
  'مكة المكرمة - التنعيم والشهداء',
  'مكة المكرمة - المنطقة المركزية والحرم',
  'مكة المكرمة - جميع الأحياء الأخرى'
];

function createEmptyForm(defaultCity: string): Partial<CustomerAddress> {
  return {
    label: 'المنزل',
    city: defaultCity,
    district: '',
    street: '',
    buildingNumber: '',
    unitNumber: '',
    shortAddress: '',
    notes: '',
    mapsUrl: '',
    isDefault: false
  };
}

export const CustomerAddressesSection: React.FC = () => {
  const { userProfile, settings, updateUserProfile, language } = useStore();
  const isEn = language === 'en';

  const activeCities =
    settings.cities && settings.cities.length > 0
      ? settings.cities.filter((c) => c.active && c.name.includes('مكة')).map((c) => c.name)
      : MAKKAH_CITIES;
  const defaultCity = activeCities[0] || MAKKAH_CITIES[0];

  const addresses: CustomerAddress[] = Array.isArray(userProfile?.addresses)
    ? userProfile.addresses
    : [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Partial<CustomerAddress>>(() => createEmptyForm(defaultCity));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const persistAddresses = async (nextList: CustomerAddress[], successMessage: string) => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const sanitized = sanitizeCustomerAddresses(nextList);
      const defaultAddr = sanitized.find((a) => a.isDefault) || sanitized[0];
      await updateUserProfile({
        addresses: sanitized,
        district: defaultAddr?.district || '',
        defaultAddress: defaultAddr ? formatCustomerAddressLine(defaultAddr) : ''
      });
      setSuccess(successMessage);
    } catch {
      setError(
        isEn
          ? 'Could not save your addresses right now. Please try again.'
          : 'تعذر حفظ العناوين حاليًا، يرجى المحاولة مجددًا.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleOpenAdd = () => {
    setError(null);
    setSuccess(null);
    setEditingId(null);
    setForm({
      ...createEmptyForm(defaultCity),
      isDefault: addresses.length === 0
    });
    setShowForm(true);
  };

  const handleOpenEdit = (addr: CustomerAddress) => {
    setError(null);
    setSuccess(null);
    setEditingId(addr.id);
    setForm({ ...addr });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const check = validateCustomerAddress(form, language);
    if (!check.valid) {
      setError(check.error || null);
      return;
    }

    const now = new Date().toISOString();
    const id = editingId || `addr_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
    const makeDefault = Boolean(form.isDefault) || addresses.length === 0;

    const record: CustomerAddress = {
      id,
      label: (form.label || 'المنزل').trim(),
      city: (form.city || defaultCity).trim(),
      district: (form.district || '').trim(),
      street: (form.street || '').trim(),
      buildingNumber: (form.buildingNumber || '').trim(),
      ...(form.unitNumber?.trim() ? { unitNumber: form.unitNumber.trim() } : {}),
      ...(form.shortAddress?.trim() ? { shortAddress: form.shortAddress.trim().toUpperCase() } : {}),
      ...(form.notes?.trim() ? { notes: form.notes.trim() } : {}),
      ...(form.mapsUrl?.trim() ? { mapsUrl: form.mapsUrl.trim() } : {}),
      isDefault: makeDefault,
      createdAt: editingId ? form.createdAt || now : now,
      updatedAt: now
    };

    const next = editingId
      ? addresses.map((a) => (a.id === editingId ? record : makeDefault ? { ...a, isDefault: false } : a))
      : [...addresses.map((a) => (makeDefault ? { ...a, isDefault: false } : a)), record];

    await persistAddresses(
      next,
      editingId
        ? isEn
          ? 'Address updated successfully.'
          : 'تم تحديث العنوان بنجاح!'
        : isEn
        ? 'Address added to your account!'
        : 'تم حفظ العنوان الجديد في حسابك!'
    );
    setShowForm(false);
    setEditingId(null);
  };

  const handleSetDefault = async (id: string) => {
    const next = addresses.map((a) => ({ ...a, isDefault: a.id === id }));
    await persistAddresses(
      next,
      isEn ? 'Default delivery address updated.' : 'تم تحديد العنوان الافتراضي للتوصيل.'
    );
  };

  const handleDelete = async (id: string) => {
    const next = addresses.filter((a) => a.id !== id);
    await persistAddresses(
      next,
      isEn ? 'Address removed.' : 'تم حذف العنوان من حسابك.'
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="font-bold text-sm text-[#2D141E]">
            {isEn ? 'Saved Delivery Addresses (Makkah Only)' : 'عناويني المحفوظة (داخل مكة المكرمة فقط)'}
          </h4>
          <p className="text-[11px] text-gray-500">
            {isEn
              ? 'Save multiple addresses and choose your default address for faster checkout.'
              : 'أضف أكثر من عنوان (المنزل، العمل...) واختر العنوان الافتراضي لتعبئة الطلب تلقائيًا.'}
          </p>
        </div>

        {!showForm && (
          <button
            type="button"
            onClick={handleOpenAdd}
            disabled={addresses.length >= 30 || saving}
            className="py-2 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{isEn ? 'Add Address' : 'إضافة عنوان جديد'}</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-2xl text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-2xl text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 sm:p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between pb-2 border-b border-pink-100">
            <h5 className="font-bold text-[#2D141E]">
              {editingId
                ? isEn
                  ? 'Edit Address'
                  : 'تعديل العنوان'
                : isEn
                ? 'New Address in Makkah'
                : 'إضافة عنوان جديد في مكة المكرمة'}
            </h5>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
                setError(null);
              }}
              className="p-1 text-gray-400 hover:text-[#AD647D] cursor-pointer"
              aria-label={isEn ? 'Cancel' : 'إلغاء'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(isEn ? ['Home', 'Work', 'Family'] : ['المنزل', 'العمل', 'منزل العائلة']).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, label: preset }))}
                className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition ${
                  form.label === preset
                    ? 'bg-[#AD647D] text-white border-[#AD647D] font-bold'
                    : 'bg-white text-[#4A2030] border-[#F8DDE6] hover:bg-pink-50'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Address Label *' : 'تسمية العنوان *'}
              </label>
              <input
                type="text"
                value={form.label || ''}
                onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                placeholder={isEn ? 'Home, Work...' : 'مثال: المنزل، العمل'}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'City / Zone (Makkah Only) *' : 'المدينة / المنطقة (مكة المكرمة فقط) *'}
              </label>
              <select
                value={form.city || defaultCity}
                onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              >
                {activeCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'District *' : 'الحي *'}
              </label>
              <input
                type="text"
                value={form.district || ''}
                onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                placeholder={isEn ? 'e.g., Al-Hamra, Al-Awali' : 'مثال: حي الحمراء، العوالي'}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Street Name *' : 'اسم الشارع *'}
              </label>
              <input
                type="text"
                value={form.street || ''}
                onChange={(e) => setForm((p) => ({ ...p, street: e.target.value }))}
                placeholder={isEn ? 'Street name' : 'مثال: شارع أم القرى'}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Building Number *' : 'رقم المبنى *'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.buildingNumber || ''}
                onChange={(e) => setForm((p) => ({ ...p, buildingNumber: e.target.value }))}
                placeholder="1234"
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Unit / Apartment (optional)' : 'رقم الوحدة / الشقة (اختياري)'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.unitNumber || ''}
                onChange={(e) => setForm((p) => ({ ...p, unitNumber: e.target.value }))}
                placeholder={isEn ? 'Optional' : 'اختياري'}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Short National Address (optional)' : 'العنوان الوطني المختصر (اختياري)'}
              </label>
              <input
                type="text"
                dir="ltr"
                maxLength={10}
                value={form.shortAddress || ''}
                onChange={(e) => setForm((p) => ({ ...p, shortAddress: e.target.value.toUpperCase() }))}
                placeholder="MKAA1234"
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 uppercase focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Location Map Link (optional)' : 'رابط الموقع الجغرافي (اختياري)'}
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.mapsUrl || ''}
                onChange={(e) => setForm((p) => ({ ...p, mapsUrl: e.target.value }))}
                placeholder="https://maps.google.com/..."
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">
              {isEn ? 'Address Details & Delivery Notes' : 'تفاصيل العنوان وملاحظات التوصيل'}
            </label>
            <textarea
              rows={2}
              value={form.notes || ''}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder={
                isEn
                  ? 'Landmark, gate code, or preferred courier instructions...'
                  : 'معلم قريب، الدور، أو أي ملاحظات تساعد المندوب على الوصول بسهولة...'
              }
              className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D] resize-none"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none text-[11px] font-bold text-[#4A2030]">
            <input
              type="checkbox"
              checked={Boolean(form.isDefault) || addresses.length === 0}
              onChange={(e) => setForm((p) => ({ ...p, isDefault: e.target.checked }))}
              className="rounded text-[#AD647D]"
            />
            <span>{isEn ? 'Set as default delivery address' : 'تعيين كعنوان افتراضي للتوصيل'}</span>
          </label>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="py-2.5 px-5 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? (isEn ? 'Saving...' : 'جاري الحفظ...') : isEn ? 'Save Address' : 'حفظ العنوان'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
                setError(null);
              }}
              className="py-2.5 px-4 bg-white border border-[#F8DDE6] text-gray-600 font-bold rounded-xl hover:bg-pink-50 transition cursor-pointer"
            >
              {isEn ? 'Cancel' : 'إلغاء'}
            </button>
          </div>
        </form>
      )}

      {addresses.length === 0 && !showForm ? (
        <div className="p-8 bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6] text-center text-xs text-gray-500 space-y-2">
          <MapPin className="w-8 h-8 text-[#E7A0B4] mx-auto" />
          <p>{isEn ? 'No saved delivery addresses yet.' : 'لا توجد عناوين محفوظة في حسابك حتى الآن.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className={`rounded-2xl border p-4 text-xs space-y-2 transition ${
                addr.isDefault
                  ? 'border-[#AD647D] bg-[#FFF9FA] shadow-xs'
                  : 'border-[#F8DDE6] bg-white'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <MapPin className="w-4 h-4 text-[#AD647D] shrink-0" />
                  <span className="font-bold text-[#2D141E]">{addr.label}</span>
                  {addr.isDefault && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#AD647D] text-white text-[10px] font-bold">
                      <Check className="w-2.5 h-2.5" />
                      {isEn ? 'Default' : 'افتراضي'}
                    </span>
                  )}
                </div>
              </div>

              <div className="text-[11px] text-gray-600 space-y-0.5 leading-relaxed">
                <p className="font-semibold text-[#4A2030]">
                  {addr.city} — {addr.district}
                </p>
                <p>
                  {isEn ? 'Street:' : 'شارع:'} {addr.street} • {isEn ? 'Bldg:' : 'مبنى:'} {addr.buildingNumber}
                  {addr.unitNumber ? ` • ${isEn ? 'Unit:' : 'وحدة:'} ${addr.unitNumber}` : ''}
                </p>
                {addr.shortAddress && (
                  <p className="font-mono text-[#AD647D]">
                    {isEn ? 'National Address:' : 'العنوان الوطني:'} {addr.shortAddress}
                  </p>
                )}
                {addr.notes && <p className="text-gray-500">{addr.notes}</p>}
                {addr.mapsUrl && (
                  <a
                    href={addr.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#AD647D] underline pt-0.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{isEn ? 'Open Map Link' : 'فتح رابط الموقع'}</span>
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-pink-100 flex-wrap">
                {!addr.isDefault && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSetDefault(addr.id)}
                    className="text-[11px] text-[#AD647D] font-bold hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Star className="w-3 h-3" />
                    <span>{isEn ? 'Set Default' : 'تعيين كافتراضي'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleOpenEdit(addr)}
                  className="text-[11px] text-gray-600 font-semibold hover:text-[#AD647D] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{isEn ? 'Edit' : 'تعديل'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleDelete(addr.id)}
                  className="text-[11px] text-red-500 font-semibold hover:text-red-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{isEn ? 'Delete' : 'حذف'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
