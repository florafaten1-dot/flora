import React, { useEffect, useMemo, useState } from 'react';
import {
  createGoogleReviewPayload,
  displayGoogleReviewOnce,
  isGoogleReviewEmail,
  isGoogleReviewsStoreOrigin,
  loadGoogleReviewRenderer,
  type GoogleReviewOrder
} from '../../lib/googleCustomerReviews';

interface Props {
  order: GoogleReviewOrder;
  isEn: boolean;
}

// Mounted exclusively after createOrder returns a saved order. Google owns the
// consent UI (including decline); never send a survey ourselves.
export const GoogleCustomerReviews: React.FC<Props> = ({ order, isEn }) => {
  const [email, setEmail] = useState('');
  const [providedEmail, setProvidedEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'shown' | 'unavailable'>('idle');
  const [attempt, setAttempt] = useState(0);
  const savedEmail = (order.customerEmail || '').trim();
  const hasSavedEmail = isGoogleReviewEmail(savedEmail);
  const payload = useMemo(
    () => createGoogleReviewPayload(order, hasSavedEmail ? savedEmail : providedEmail),
    [order, hasSavedEmail, savedEmail, providedEmail]
  );
  const isStore = typeof window !== 'undefined' && isGoogleReviewsStoreOrigin(window.location);

  useEffect(() => {
    if (!isStore || !payload) return;
    let active = true;
    setStatus('loading');
    loadGoogleReviewRenderer()
      .then((renderer) => {
        if (!active) return;
        displayGoogleReviewOnce(renderer, payload);
        setStatus('shown');
      })
      .catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [isStore, payload, attempt]);

  if (!isStore) return null;
  return (
    <section className="max-w-md mx-auto rounded-2xl border border-[#F8DDE6] bg-[#FFF9FA] p-4 text-xs space-y-2" aria-label={isEn ? 'Google Customer Reviews' : 'آراء العملاء عبر Google'}>
      <h4 className="font-bold text-[#2D141E]">{isEn ? 'Google Customer Reviews' : 'آراء العملاء عبر Google'}</h4>
      <p className="text-gray-600 leading-relaxed">
        {isEn
          ? 'Google may receive the order ID, your email, delivery country and estimated delivery date to invite you to rate your shopping experience. You can decline the invitation; Google will send a survey only if you agree.'
          : 'قد تتلقى Google معرّف الطلب وبريدك الإلكتروني وبلد التوصيل وتاريخ التسليم المتوقع لدعوتك إلى تقييم تجربة الشراء. يمكنك رفض الدعوة؛ ولن ترسل Google الاستبيان إلا بموافقتك.'}
        {' '}
        <a href="/?tab=privacy" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">
          {isEn ? 'Privacy policy' : 'سياسة الخصوصية'}
        </a>
      </p>
      {!hasSavedEmail && !providedEmail && (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          const value = email.trim();
          if (isGoogleReviewEmail(value)) setProvidedEmail(value);
        }}>
          <label className="block" htmlFor="gcr-email">{isEn ? 'Your email (optional)' : 'بريدك الإلكتروني (اختياري)'}</label>
          <input id="gcr-email" type="email" autoComplete="email" maxLength={200} dir="ltr" value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="w-full border border-[#F8DDE6] rounded-xl p-2.5 bg-white" />
          <button type="submit" disabled={!isGoogleReviewEmail(email.trim())}
            className="w-full rounded-xl py-2 px-3 border border-[#AD647D] font-bold text-[#AD647D] disabled:opacity-50">
            {isEn ? 'See Google review invitation' : 'عرض دعوة التقييم من Google'}
          </button>
        </form>
      )}
      {status === 'loading' && <p role="status" className="text-gray-500">{isEn ? 'Loading Google’s invitation…' : 'جاري تحميل دعوة Google…'}</p>}
      {status === 'unavailable' && (
        <div className="space-y-2">
          <p role="status" className="text-gray-500">{isEn ? 'The invitation is unavailable right now. Your order is confirmed.' : 'تعذر عرض دعوة التقييم حاليًا. طلبك مؤكّد.'}</p>
          <button type="button" className="text-[#AD647D] underline" onClick={() => setAttempt((n) => n + 1)}>
            {isEn ? 'Retry the invitation' : 'إعادة المحاولة'}
          </button>
        </div>
      )}
    </section>
  );
};
