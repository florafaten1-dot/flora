import React, { useEffect, useState } from 'react';
import { CheckCircle2, MailX, AlertCircle, ArrowRight } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

interface UnsubscribeViewProps {
  onBackToStore: () => void;
}

export const UnsubscribeView: React.FC<UnsubscribeViewProps> = ({ onBackToStore }) => {
  const { language } = useStore();
  const isEn = language === 'en';

  const [token, setToken] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'done' | 'error'>('loading');
  const [emailMasked, setEmailMasked] = useState('');
  const [scope, setScope] = useState<'marketing' | 'stock_alerts'>('marketing');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const t = params.get('token') || '';
      setToken(t);
      if (!t) {
        setStatus('error');
        setErrorMsg(
          isEn
            ? 'Unsubscribe link token is missing or invalid.'
            : 'رابط إلغاء الاشتراك غير مكتمل أو غير صالح.'
        );
        return;
      }

      fetch(`/api/email/unsubscribe?token=${encodeURIComponent(t)}`)
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            throw new Error(data.error || 'رابط إلغاء الاشتراك غير صالح.');
          }
          setEmailMasked(data.emailMasked || '');
          setScope(data.scope === 'stock_alerts' ? 'stock_alerts' : 'marketing');
          setStatus('ready');
        })
        .catch((err: any) => {
          setStatus('error');
          setErrorMsg(err?.message || (isEn ? 'Invalid link' : 'تعذر التحقق من رابط إلغاء الاشتراك.'));
        });
    } catch {
      setStatus('error');
    }
  }, [isEn]);

  const handleConfirmUnsubscribe = async () => {
    if (!token || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/email/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذر تنفيذ الطلب.');
      }
      setEmailMasked(data.emailMasked || emailMasked);
      setStatus('done');
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'حدث خطأ أثناء إلغاء الاشتراك.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 py-14 animate-fadeIn">
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-7 sm:p-8 shadow-sm text-center space-y-5">
        <div className="w-16 h-16 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] flex items-center justify-center mx-auto text-[#AD647D]">
          {status === 'done' ? (
            <CheckCircle2 className="w-8 h-8 text-emerald-600" />
          ) : status === 'error' ? (
            <AlertCircle className="w-8 h-8 text-rose-500" />
          ) : (
            <MailX className="w-8 h-8 text-[#AD647D]" />
          )}
        </div>

        <h1 className="text-xl sm:text-2xl font-black text-[#2D141E] font-serif-lux">
          {status === 'done'
            ? isEn
              ? 'Subscription Updated'
              : 'تم إلغاء الاشتراك بنجاح'
            : isEn
            ? 'Email Notification Preferences'
            : 'إدارة تفضيلات رسائل Flora Faten'}
        </h1>

        {status === 'loading' && (
          <p className="text-xs text-gray-500">
            {isEn ? 'Verifying your unsubscribe link...' : 'جاري التحقق من رابط إلغاء الاشتراك...'}
          </p>
        )}

        {status === 'ready' && (
          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-[#5D2B3D] leading-relaxed">
              {scope === 'stock_alerts'
                ? isEn
                  ? `Do you want to stop back-in-stock product alerts for ${emailMasked}?`
                  : `هل ترغب بإيقاف تنبيهات توفر المنتجات للبريد (${emailMasked})؟`
                : isEn
                ? `Do you want to unsubscribe ${emailMasked} from Flora Faten promotional emails? You will still receive essential order receipts.`
                : `هل ترغب في إلغاء اشتراك البريد (${emailMasked}) من الرسائل والعروض التسويقية لمتجر Flora Faten؟ (ستظل تصلك فواتير وتحديثات طلباتك الأساسية).`}
            </p>
            <button
              type="button"
              onClick={handleConfirmUnsubscribe}
              disabled={submitting}
              className="w-full py-3 px-6 rounded-2xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs sm:text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? isEn
                  ? 'Updating...'
                  : 'جاري التحديث...'
                : isEn
                ? 'Confirm Unsubscribe'
                : 'تأكيد إلغاء الاشتراك'}
            </button>
          </div>
        )}

        {status === 'done' && (
          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 leading-relaxed">
              {isEn
                ? `Email (${emailMasked}) has been unsubscribed. You can re-enable offers anytime from your Flora Faten account.`
                : `تم تحديث تفضيلات البريد (${emailMasked}) بنجاح ولن تصلك رسائل تسويقية بعد الآن. يمكنك إعادة تفعيل الاشتراك في أي وقت من صفحة حسابك.`}
            </p>
          </div>
        )}

        {status === 'error' && (
          <p className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl p-4">
            {errorMsg}
          </p>
        )}

        <div className="pt-2">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-2 text-xs font-bold text-[#AD647D] hover:underline cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>{isEn ? 'Return to Flora Faten Store' : 'العودة إلى متجر Flora Faten'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
