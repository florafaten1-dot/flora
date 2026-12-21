import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Languages,
  RefreshCw,
  Play,
  Pause,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  RotateCcw
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import type {
  TranslationEntityType,
  TranslationJobEntityCounts,
  TranslationJobRecord,
  TranslationQuotaRecord
} from '../../types';

interface OverviewResponse {
  totalItems: number;
  translatedItems: number;
  pendingItems: number;
  failedItems: number;
  deferredItems: number;
  progressPercent: number;
  countsByType: Record<TranslationEntityType, TranslationJobEntityCounts>;
}

interface StatusApiResponse {
  success: boolean;
  quota: TranslationQuotaRecord & { enabled?: boolean; remainingRequests?: number; remainingChars?: number };
  overview: OverviewResponse;
  job: TranslationJobRecord | null;
  error?: string;
}

const ENTITY_TYPE_LABELS_AR: Record<TranslationEntityType, string> = {
  product: 'المنتجات والباقات',
  package: 'البكجات المنسقة',
  category: 'الأقسام والتصنيفات',
  occasion: 'المناسبات',
  banner: 'البنرات الرئيسية',
  settings: 'إعدادات المتجر والشريط'
};

const JOB_STATUS_LABELS_AR: Record<string, { label: string; color: string }> = {
  idle: { label: 'جاهز للبدء', color: 'bg-gray-100 text-gray-700 border-gray-200' },
  running: { label: 'قيد التنفيذ...', color: 'bg-sky-50 text-sky-700 border-sky-200' },
  paused: { label: 'متوقف مؤقتاً', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  completed: { label: 'مكتمل بنجاح', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  failed: { label: 'توقف بسبب أخطاء', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  deferred: { label: 'مؤجل لبلوغ الحصة المجانية اليومية', color: 'bg-amber-50 text-amber-800 border-amber-200' }
};

export const TranslationManager: React.FC = () => {
  const { isAdmin } = useStore();
  const [statusData, setStatusData] = useState<StatusApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRunningLoop, setIsRunningLoop] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const pauseRequestedRef = useRef(false);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const user = auth.currentUser;
    if (!user) throw new Error('يرجى تسجيل الدخول بحساب إداري.');
    const token = await user.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    };
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/translate/status', { headers });
      const data = (await res.json().catch(() => ({}))) as StatusApiResponse;
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذر تحميل حالة الترجمة.');
      }
      setStatusData(data);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'تعذر تحميل بيانات الترجمة حالياً.' });
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void fetchStatus();
    return () => {
      pauseRequestedRef.current = true;
    };
  }, [fetchStatus]);

  const runBatchLoop = async (options: { reset?: boolean; includeOnlyFailed?: boolean } = {}) => {
    if (!isAdmin) {
      setFeedback({ type: 'error', message: 'تشغيل الترجمة الجماعية متاح للمالك أو المدير فقط.' });
      return;
    }

    pauseRequestedRef.current = false;
    setIsRunningLoop(true);
    setFeedback(null);

    try {
      const headers = await getAuthHeaders();

      // Step 1: Initialize / resume job
      const startRes = await fetch('/api/admin/translate/batch/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          reset: Boolean(options.reset),
          forceOverwriteManual: false
        })
      });
      const startJson = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startJson.success) {
        throw new Error(startJson.error || 'تعذر بدء مهمة الترجمة الجماعية.');
      }

      // Step 2: Process in safe small free-tier batches
      let safetySteps = 0;
      const maxSteps = 40;
      while (!pauseRequestedRef.current && safetySteps < maxSteps) {
        safetySteps += 1;
        const runRes = await fetch('/api/admin/translate/batch/run', {
          method: 'POST',
          headers,
          body: JSON.stringify({ maxItems: 4, forceOverwriteManual: false })
        });
        const runJson = await runRes.json().catch(() => ({}));
        if (!runRes.ok || !runJson.success) {
          throw new Error(runJson.error || 'توقفت دفعة الترجمة مؤقتاً.');
        }

        const job: TranslationJobRecord | undefined = runJson.job;
        await fetchStatus();

        if (!job || job.status === 'completed' || runJson.remainingCount === 0) {
          setFeedback({
            type: 'success',
            message: 'اكتملت ترجمة جميع المحتويات غير المترجمة بنجاح! تم الحفاظ على الأسعار والمعرفات والصور دون تغيير.'
          });
          break;
        }
        if (job.status === 'deferred' || runJson.quotaExhausted) {
          setFeedback({
            type: 'warning',
            message: 'تم إيقاف المهمة تلقائياً لبلوغ الحد اليومي المجاني لـ Gemini API. يمكنك الاستكمال غداً دون إعادة ترجمة ما تم حفظه.'
          });
          break;
        }
        if (job.status === 'paused') {
          setFeedback({ type: 'warning', message: 'تم إيقاف الترجمة الجماعية مؤقتاً.' });
          break;
        }

        // Gentle pacing for free-tier RPM protection
        await new Promise((r) => setTimeout(r, 900));
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'حدث خطأ أثناء تنفيذ الترجمة الجماعية.' });
    } finally {
      setIsRunningLoop(false);
    }
  };

  const handlePause = async () => {
    pauseRequestedRef.current = true;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/translate/batch/pause', {
        method: 'POST',
        headers
      });
      if (res.ok) {
        setFeedback({ type: 'warning', message: 'تم إرسال طلب الإيقاف المؤقت وحفظ التقدم الحالي.' });
        await fetchStatus();
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'تعذر إيقاف المهمة.' });
    }
  };

  const quota = statusData?.quota;
  const overview = statusData?.overview;
  const job = statusData?.job;
  const jobBadge = JOB_STATUS_LABELS_AR[job?.status || 'idle'] || JOB_STATUS_LABELS_AR.idle;

  const reqUsed = quota?.requestsUsed || 0;
  const reqLimit = quota?.dailyRequestLimit || 200;
  const reqPct = Math.min(100, Math.round((reqUsed / Math.max(1, reqLimit)) * 100));

  const charUsed = quota?.charsUsed || 0;
  const charLimit = quota?.dailyCharLimit || 120000;
  const charPct = Math.min(100, Math.round((charUsed / Math.max(1, charLimit)) * 100));

  return (
    <div className="space-y-6 animate-fadeIn" dir="rtl">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
            <span>الترجمة الذكية المجانية فقط (Gemini Free Tier)</span>
          </div>
          <h2 className="text-xl font-black text-[#2D141E]">
            إدارة الترجمة التلقائية واللغتين (AR / EN)
          </h2>
          <p className="text-xs text-gray-500 max-w-2xl leading-relaxed">
            تبقى لوحة الإدارة باللغة العربية دائماً. تُحفظ الترجمات الإنجليزية داخل نفس سجلات المتجر دون تكرار المنتجات أو تغيير الأسعار والمخزون أو روابط المشاركة.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchStatus()}
          className="self-start md:self-auto px-4 py-2.5 rounded-2xl bg-[#FFF9FA] hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] text-xs font-bold flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : feedback.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Overall Progress & Batch Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Languages className="w-5 h-5 text-[#AD647D]" />
              <h3 className="text-base font-black text-[#2D141E]">ملخص تقدم ترجمة المتجر</h3>
            </div>
            <span className={`px-3 py-1 rounded-full border text-[11px] font-bold ${jobBadge.color}`}>
              {jobBadge.label}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6]">
              <span className="text-[11px] font-bold text-gray-500 block">إجمالي العناصر</span>
              <span className="text-2xl font-black text-[#2D141E] tabular-nums">{overview?.totalItems ?? '—'}</span>
            </div>
            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
              <span className="text-[11px] font-bold text-emerald-700 block">مترجم بالكامل</span>
              <span className="text-2xl font-black text-emerald-700 tabular-nums">{overview?.translatedItems ?? '—'}</span>
            </div>
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200">
              <span className="text-[11px] font-bold text-amber-800 block">متبقي / مؤجل</span>
              <span className="text-2xl font-black text-amber-800 tabular-nums">
                {overview ? overview.pendingItems + overview.deferredItems : '—'}
              </span>
            </div>
            <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200">
              <span className="text-[11px] font-bold text-rose-700 block">تعذر</span>
              <span className="text-2xl font-black text-rose-700 tabular-nums">{overview?.failedItems ?? '—'}</span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#4A2030]">نسبة اكتمال الترجمة</span>
              <span className="text-[#AD647D] tabular-nums">{overview?.progressPercent ?? 0}%</span>
            </div>
            <div className="w-full h-3 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#C9A46A] via-[#AD647D] to-[#E7A0B4] transition-all duration-500 rounded-full"
                style={{ width: `${overview?.progressPercent ?? 0}%` }}
              />
            </div>
          </div>

          {/* Action Buttons */}
          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {!isRunningLoop ? (
                <>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void runBatchLoop({ reset: false })}
                    className="px-5 py-3 rounded-2xl bg-gradient-to-r from-[#AD647D] to-[#8C465F] text-white text-xs font-extrabold shadow-sm hover:brightness-105 transition flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Play className="w-4 h-4" />
                    <span>ترجمة جميع المحتويات غير المترجمة</span>
                  </button>

                  {job && (job.status === 'paused' || job.status === 'deferred') && (
                    <button
                      type="button"
                      onClick={() => void runBatchLoop({ reset: false })}
                      className="px-4 py-3 rounded-2xl bg-[#FFF8E7] hover:bg-[#FCEFC7] text-[#9A7432] border border-[#C9A46A]/60 text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>استكمال المهمة</span>
                    </button>
                  )}

                  {(overview?.failedItems || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => void runBatchLoop({ reset: true, includeOnlyFailed: true })}
                      className="px-4 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>إعادة محاولة العناصر المتعثرة ({overview?.failedItems})</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePause()}
                  className="px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-sm flex items-center gap-2 cursor-pointer"
                >
                  <Pause className="w-4 h-4" />
                  <span>إيقاف مؤقت وحفظ التقدم</span>
                </button>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
              تشغيل الترجمة الجماعية لكامل المتجر مقتصر على المالك أو المدير. يمكنك إعادة ترجمة المنتجات والباقات الفردية من نماذج التحرير.
            </div>
          )}

          {job?.lastError && (
            <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 text-amber-900 text-xs">
              آخر ملاحظة: {job.lastError}
            </div>
          )}
        </div>

        {/* Free-Tier Quota Card */}
        <div className="lg:col-span-4 bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h3 className="text-sm font-black text-[#2D141E]">حماية الباقة المجانية اليومية</h3>
          </div>

          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-gray-600">الطلبات اليوم</span>
                <span className="text-[#AD647D] tabular-nums">
                  {reqUsed} / {reqLimit}
                </span>
              </div>
              <div className="h-2 rounded-full bg-pink-50 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${reqPct >= 90 ? 'bg-rose-500' : 'bg-[#AD647D]'}`}
                  style={{ width: `${reqPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-gray-600">الأحرف المترجمة اليوم</span>
                <span className="text-[#C9A46A] tabular-nums">
                  {charUsed.toLocaleString('en-US')} / {charLimit.toLocaleString('en-US')}
                </span>
              </div>
              <div className="h-2 rounded-full bg-amber-50 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${charPct >= 90 ? 'bg-rose-500' : 'bg-[#C9A46A]'}`}
                  style={{ width: `${charPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-[11px] text-[#5D2B3D] space-y-1.5 leading-relaxed">
            <div className="flex items-center justify-between">
              <span>حالة التشغيل التلقائي:</span>
              <span className="font-bold text-emerald-700">
                {quota?.enabled === false ? 'موقف عبر الخادم' : 'مفعّل'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>الطلبات المتبقية اليوم:</span>
              <span className="font-bold tabular-nums">{quota?.remainingRequests ?? Math.max(0, reqLimit - reqUsed)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>الترجمة عند زيارة العملاء:</span>
              <span className="font-bold text-emerald-700">صفر (مخزنة مسبقاً)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Entity Breakdown Table */}
      {overview?.countsByType && (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-[#2D141E]">تفصيل حالة الترجمة حسب نوع المحتوى</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-[#F8DDE6] text-[#AD647D]">
                  <th className="py-2.5 px-3 font-extrabold">نوع المحتوى</th>
                  <th className="py-2.5 px-3 font-extrabold">الإجمالي</th>
                  <th className="py-2.5 px-3 font-extrabold">مترجم</th>
                  <th className="py-2.5 px-3 font-extrabold">غير مترجم</th>
                  <th className="py-2.5 px-3 font-extrabold">مؤجل</th>
                  <th className="py-2.5 px-3 font-extrabold">متعثر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-50">
                {(Object.keys(ENTITY_TYPE_LABELS_AR) as TranslationEntityType[]).map((type) => {
                  const row = overview.countsByType[type];
                  if (!row) return null;
                  return (
                    <tr key={type} className="hover:bg-[#FFF9FA]">
                      <td className="py-3 px-3 font-bold text-[#2D141E]">{ENTITY_TYPE_LABELS_AR[type]}</td>
                      <td className="py-3 px-3 tabular-nums font-bold">{row.total}</td>
                      <td className="py-3 px-3 tabular-nums font-bold text-emerald-700">{row.translated}</td>
                      <td className="py-3 px-3 tabular-nums font-bold text-gray-600">{row.pending}</td>
                      <td className="py-3 px-3 tabular-nums font-bold text-amber-700">{row.deferred}</td>
                      <td className="py-3 px-3 tabular-nums font-bold text-rose-700">{row.failed}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
