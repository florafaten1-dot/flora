import React, { useState } from 'react';
import { useStore } from '../../context/StoreContext';

type Row = {
  report_date: string; orders_created: number; completed_paid_orders: number;
  cancelled_orders: number; refunded_orders: number; gross_paid_sar: number;
};
export function SqlReportingPanel() {
  const { currentUser, isAdmin, isOwner, serverStaffVerified } = useStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  if (!currentUser || !(isAdmin || isOwner) || !serverStaffVerified) return null;
  const sync = async () => {
    setBusy(true); setMessage('');
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch('/api/admin/reporting/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(25000)
      });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.rows)) {
        setMessage(typeof data.error === 'string' ? data.error : 'تعذرت مزامنة تقرير SQL.');
        return;
      }
      setRows(data.rows); setMessage('تمت مزامنة التقرير مع SQL بنجاح.');
    } catch { setMessage('تعذر الاتصال بخادم التقارير. حاول مرة أخرى.'); }
    finally { setBusy(false); }
  };
  return (
    <section className="rounded-3xl border border-[#F8DDE6] bg-white p-5 space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-[#2D141E]">تقارير SQL — آخر 30 يومًا</h3>
          <p className="text-sm text-gray-500">تجميع يومي حسب تاريخ إنشاء الطلب بتوقيت مكة. تبقى الطلبات وبيانات العملاء في Firebase.</p>
        </div>
        <button type="button" onClick={() => void sync()} disabled={busy} className="rounded-xl bg-[#AD647D] px-4 py-2 font-bold text-white disabled:opacity-50">
          {busy ? 'جاري المزامنة...' : 'مزامنة تقرير SQL'}
        </button>
      </div>
      {message && <p role="status" className="text-sm text-[#4A2030]">{message}</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[580px] text-sm text-right">
            <thead><tr className="border-b border-[#F8DDE6]">
              {['التاريخ','الطلبات','مكتملة ومدفوعة','ملغاة','مستردة','إجمالي محصل (ر.س)'].map(h => <th key={h} className="p-2">{h}</th>)}
            </tr></thead>
            <tbody>{[...rows].reverse().map(r => <tr key={r.report_date} className="border-b border-[#F8DDE6]">
              <td className="p-2">{r.report_date}</td><td className="p-2">{r.orders_created}</td>
              <td className="p-2">{r.completed_paid_orders}</td><td className="p-2">{r.cancelled_orders}</td>
              <td className="p-2">{r.refunded_orders}</td><td className="p-2">{Number(r.gross_paid_sar).toFixed(2)}</td>
            </tr>)}</tbody>
          </table>
          <p className="text-xs text-gray-500 mt-2">الإجمالي يشمل قيمة الطلب المكتمل المدفوع كما هي مسجلة، وليس تقريرًا ضريبيًا أو صافي ربح.</p>
        </div>
      )}
    </section>
  );
}
