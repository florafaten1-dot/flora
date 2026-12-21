import React, { useState } from 'react';
import {
  Languages,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  Edit3,
  ShieldCheck
} from 'lucide-react';
import type { TranslationEntityType, TranslationMeta } from '../../types';
import { getTranslationStatusBadgeAr } from '../../lib/i18nHelpers';
import { useStore } from '../../context/StoreContext';

export interface TranslationPreviewField {
  key: string;
  label: string;
  arValue?: string;
  enValue?: string;
  multiline?: boolean;
}

interface TranslationStatusPanelProps {
  entityType: TranslationEntityType;
  entityId?: string;
  meta?: TranslationMeta;
  fields: TranslationPreviewField[];
  /** Called when the admin manually edits an English field value */
  onManualChange?: (key: string, nextValue: string, markAsManual: boolean) => void;
  /** Optional callback triggered after a successful re-translate API call */
  onTranslated?: () => void;
  /** Compact inline mode inside forms/cards */
  compact?: boolean;
}

export const TranslationStatusPanel: React.FC<TranslationStatusPanelProps> = ({
  entityType,
  entityId,
  meta,
  fields,
  onManualChange,
  onTranslated,
  compact = false
}) => {
  const { triggerAutoTranslate, isAdmin } = useStore();
  const [expanded, setExpanded] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  const badge = getTranslationStatusBadgeAr(meta);
  const manualSet = new Set(meta?.manualOverrides || []);

  const badgeClasses = (() => {
    switch (badge.tone) {
      case 'success':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'pending':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'warning':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'danger':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'neutral':
      default:
        return 'bg-gray-50 text-gray-600 border-gray-200';
    }
  })();

  const BadgeIcon = (() => {
    switch (badge.tone) {
      case 'success':
        return CheckCircle2;
      case 'pending':
        return RefreshCw;
      case 'warning':
        return AlertTriangle;
      case 'danger':
        return AlertCircle;
      case 'neutral':
      default:
        return Clock;
    }
  })();

  const handleRetranslate = async () => {
    if (!entityId) {
      setFeedback({
        type: 'warning',
        message: 'احفظ العنصر أولاً باللغة العربية، وستبدأ الترجمة التلقائية فوراً في الخلفية.'
      });
      return;
    }

    setIsTranslating(true);
    setFeedback(null);
    try {
      const res = await triggerAutoTranslate(entityType, entityId, {
        forceRetranslate: true,
        forceOverwriteManual: isAdmin && overwriteManual
      });
      if (res.deferred) {
        setFeedback({
          type: 'warning',
          message: res.error || 'تم تأجيل الترجمة مؤقتاً لحين توفر حصة الباقة المجانية.'
        });
      } else if (res.success) {
        setFeedback({
          type: 'success',
          message: 'تمت الترجمة التلقائية وحفظها بنجاح مع احترام التعديلات اليدوية المحمية.'
        });
        onTranslated?.();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'تعذرت الترجمة حالياً. تم الحفاظ على المحتوى العربي بالكامل.'
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'حدث خطأ أثناء الاتصال بخدمة الترجمة.'
      });
    } finally {
      setIsTranslating(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-[#F8DDE6] bg-gradient-to-l from-[#FFF9FA] to-white ${
        compact ? 'p-3' : 'p-4'
      } space-y-2.5`}
      dir="rtl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#2D141E]">
            <Languages className="w-4 h-4 text-[#AD647D]" />
            <span>الترجمة الإنجليزية التلقائية</span>
          </span>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${badgeClasses}`}
          >
            <BadgeIcon className={`w-3 h-3 ${badge.tone === 'pending' ? 'animate-spin' : ''}`} />
            <span>{badge.label}</span>
          </span>

          {meta?.model && (
            <span className="text-[10px] text-gray-500 font-medium bg-white px-2 py-0.5 rounded-full border border-pink-100">
              النموذج المجاني: {meta.model}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {entityId && (
            <button
              type="button"
              disabled={isTranslating}
              onClick={handleRetranslate}
              className="px-3 py-1.5 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] border border-[#F8DDE6] text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTranslating ? 'animate-spin' : ''}`} />
              <span>{isTranslating ? 'جاري الترجمة...' : 'إعادة الترجمة'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-pink-50 text-[#4A2030] border border-[#F8DDE6] text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
          >
            <Edit3 className="w-3 h-3 text-[#C9A46A]" />
            <span>{expanded ? 'إخفاء المعاينة' : 'معاينة / تعديل EN'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {meta?.lastError && badge.tone === 'danger' && (
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
          سبب آخر تعذر: {meta.lastError}
        </div>
      )}

      {feedback && (
        <div
          className={`p-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : feedback.type === 'warning' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {expanded && (
        <div className="pt-2 border-t border-[#F8DDE6]/70 space-y-3 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>أي حقل تعدّله يدوياً يُحمى تلقائياً من الاستبدال عند إعادة الترجمة.</span>
            </span>

            {isAdmin && entityId && manualSet.size > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteManual}
                  onChange={(e) => setOverwriteManual(e.target.checked)}
                  className="rounded border-amber-300 text-amber-600"
                />
                <span>السماح باستبدال التعديلات اليدوية ({manualSet.size})</span>
              </label>
            )}
          </div>

          <div className="space-y-2.5">
            {fields.map((field) => {
              const isManual = manualSet.has(field.key);
              return (
                <div key={field.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#4A2030]">{field.label}</span>
                    {isManual && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        معدل يدوياً (محمي)
                      </span>
                    )}
                  </div>

                  {onManualChange ? (
                    field.multiline ? (
                      <textarea
                        rows={2}
                        dir="ltr"
                        value={field.enValue || ''}
                        onChange={(e) => onManualChange(field.key, e.target.value, true)}
                        placeholder={field.arValue ? 'سيتم توليد الترجمة تلقائياً عند الحفظ...' : 'لا يوجد نص عربي مصدر'}
                        className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl p-2.5 text-left focus:outline-hidden focus:border-[#AD647D]"
                      />
                    ) : (
                      <input
                        type="text"
                        dir="ltr"
                        value={field.enValue || ''}
                        onChange={(e) => onManualChange(field.key, e.target.value, true)}
                        placeholder={field.arValue ? 'سيتم توليد الترجمة تلقائياً عند الحفظ...' : 'لا يوجد نص عربي مصدر'}
                        className="w-full text-xs bg-white border border-[#F8DDE6] rounded-xl px-3 py-2 text-left focus:outline-hidden focus:border-[#AD647D]"
                      />
                    )
                  ) : (
                    <div
                      dir="ltr"
                      className="text-xs bg-white border border-[#F8DDE6] rounded-xl px-3 py-2 text-left text-[#2D141E] min-h-[34px]"
                    >
                      {field.enValue || <span className="text-gray-400 italic">Not translated yet</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
