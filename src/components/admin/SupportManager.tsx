import React, { useEffect, useMemo, useState } from 'react';
import {
  LifeBuoy,
  Search,
  Mail,
  RefreshCw,
  Send,
  Lock,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Settings as SettingsIcon,
  Inbox,
  User,
  Phone,
  ShoppingBag,
  Sparkles,
  Plus,
  XCircle,
  RotateCcw,
  Calendar
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import { calculateOrderDeliveryEstimate, getOrderStatusLabelAr } from '../../lib/deliveryEstimate';
import {
  SupportInternalNote,
  SupportIssueType,
  SupportSettings,
  SupportTicket,
  SupportTicketStatus
} from '../../types';

interface SupportManagerProps {
  initialTicketId?: string | null;
}

const DAY_LABELS_AR: { idx: number; label: string }[] = [
  { idx: 6, label: 'السبت' },
  { idx: 0, label: 'الأحد' },
  { idx: 1, label: 'الإثنين' },
  { idx: 2, label: 'الثلاثاء' },
  { idx: 3, label: 'الأربعاء' },
  { idx: 4, label: 'الخميس' },
  { idx: 5, label: 'الجمعة' }
];

const ISSUE_LABELS: Record<SupportIssueType, string> = {
  order_issue: 'مشكلة في الطلب',
  delivery_delay: 'تأخر التوصيل',
  product_issue: 'مشكلة في المنتج',
  payment_issue: 'مشكلة في الدفع',
  website_issue: 'مشكلة في الموقع',
  other: 'استفسار آخر'
};

const STATUS_META: Record<SupportTicketStatus, { label: string; badgeCls: string }> = {
  new: { label: 'جديدة', badgeCls: 'bg-rose-50 text-[#AD647D] border-rose-200' },
  in_progress: { label: 'قيد المعالجة', badgeCls: 'bg-amber-50 text-amber-800 border-amber-200' },
  replied: { label: 'تم الرد عليها', badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  closed: { label: 'مغلقة', badgeCls: 'bg-gray-100 text-gray-600 border-gray-200' }
};

export const SupportManager: React.FC<SupportManagerProps> = ({ initialTicketId }) => {
  const {
    currentUser,
    userProfile,
    isStaff,
    orders,
    supportTickets,
    supportSettings,
    updateSupportSettings,
    updateSupportTicketStatus,
    addSupportInternalNote,
    deleteSupportInternalNote
  } = useStore();

  const [subTab, setSubTab] = useState<'tickets' | 'settings'>('tickets');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [issueFilter, setIssueFilter] = useState<'all' | SupportIssueType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialTicketId || null);

  // Reply & Action states
  const [replyText, setReplyText] = useState('');
  const [replyNextStatus, setReplyNextStatus] = useState<SupportTicketStatus>('replied');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Confidential Staff Internal Notes listener for selected ticket
  const [internalNotes, setInternalNotes] = useState<SupportInternalNote[]>([]);
  const [newNoteText, setNewNoteText] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Support Settings Form State
  const [settingsForm, setSettingsForm] = useState<SupportSettings>(supportSettings);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsSaveMsg, setSettingsSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    setSettingsForm(supportSettings);
  }, [supportSettings]);

  useEffect(() => {
    if (initialTicketId) {
      setSelectedTicketId(initialTicketId);
      setSubTab('tickets');
    }
  }, [initialTicketId]);

  useEffect(() => {
    if (!selectedTicketId && supportTickets.length > 0) {
      setSelectedTicketId(supportTickets[0].id);
    }
  }, [supportTickets, selectedTicketId]);

  const selectedTicket = useMemo(
    () => supportTickets.find((t) => t.id === selectedTicketId) || null,
    [supportTickets, selectedTicketId]
  );

  // Subscribe ONLY to confidential internalNotes for staff when a ticket is selected
  useEffect(() => {
    if (!isStaff || !selectedTicketId) {
      setInternalNotes([]);
      return;
    }
    const notesRef = collection(db, 'supportTickets', selectedTicketId, 'internalNotes');
    const unsub = onSnapshot(
      notesRef,
      (snap) => {
        const list: SupportInternalNote[] = [];
        snap.forEach((d) => list.push({ ...(d.data() as SupportInternalNote), id: d.id }));
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setInternalNotes(list);
      },
      (err) => {
        console.warn('Internal notes listener error:', err);
        setInternalNotes([]);
      }
    );
    return () => unsub();
  }, [isStaff, selectedTicketId]);

  const stats = useMemo(() => {
    return {
      total: supportTickets.length,
      newCount: supportTickets.filter((t) => t.status === 'new').length,
      inProgress: supportTickets.filter((t) => t.status === 'in_progress').length,
      replied: supportTickets.filter((t) => t.status === 'replied').length,
      closed: supportTickets.filter((t) => t.status === 'closed').length,
      failedEmails: supportTickets.filter((t) => t.emailNotificationStatus === 'failed').length
    };
  }, [supportTickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return supportTickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (issueFilter !== 'all' && t.issueType !== issueFilter) return false;
      if (dateFrom && t.createdAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && t.createdAt.slice(0, 10) > dateTo) return false;

      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.customerEmail.toLowerCase().includes(q) ||
        t.customerPhone.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.orderNumber || '').toLowerCase().includes(q)
      );
    });
  }, [supportTickets, statusFilter, issueFilter, dateFrom, dateTo, searchQuery]);

  const linkedOrder = useMemo(() => {
    if (!selectedTicket) return null;
    if (selectedTicket.orderId) {
      const byId = orders.find((o) => o.id === selectedTicket.orderId);
      if (byId) return byId;
    }
    if (selectedTicket.orderNumber) {
      const norm = selectedTicket.orderNumber.trim().toLowerCase();
      return orders.find((o) => o.orderNumber.toLowerCase() === norm) || null;
    }
    return null;
  }, [selectedTicket, orders]);

  const linkedOrderEstimate = useMemo(
    () => (linkedOrder ? calculateOrderDeliveryEstimate(linkedOrder, supportSettings) : null),
    [linkedOrder, supportSettings]
  );

  const handleSendPublicReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !currentUser || !replyText.trim() || isSendingReply) return;

    setActionFeedback(null);
    try {
      setIsSendingReply(true);
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(selectedTicket.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          replyMessage: replyText.trim(),
          nextStatus: replyNextStatus,
          staffName: userProfile?.displayName || currentUser.email || 'فريق خدمة العملاء'
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل إرسال الرد.');
      }

      setReplyText('');
      if (data.emailSent) {
        setActionFeedback({
          type: 'success',
          text: 'تم حفظ الرد في التذكرة وإرساله عبر البريد الإلكتروني للعميل بنجاح.'
        });
      } else {
        setActionFeedback({
          type: 'warning',
          text: `تم حفظ الرد داخل التذكرة، ولكن تعذر إرساله لبريد العميل: ${data.emailError || 'مزود البريد غير مفعّل.'}`
        });
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'حدث خطأ أثناء إرسال الرد.' });
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleResendAdminEmail = async () => {
    if (!selectedTicket || !currentUser || isResendingEmail) return;
    setActionFeedback(null);
    try {
      setIsResendingEmail(true);
      const idToken = await currentUser.getIdToken();
      const res = await fetch(
        `/api/support/tickets/${encodeURIComponent(selectedTicket.id)}/resend-email`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          }
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذر إعادة إرسال الإشعار.');
      }

      if (data.emailSent) {
        setActionFeedback({
          type: 'success',
          text: `تم إرسال إشعار التذكرة إلى البريد (${supportSettings.supportEmail}) بنجاح.`
        });
      } else {
        setActionFeedback({
          type: 'warning',
          text: `لم يُرسل الإشعار البريدي: ${data.emailError || 'يرجى التحقق من مفتاح البريد الإلكتروني.'}`
        });
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'فشل إعادة الإرسال.' });
    } finally {
      setIsResendingEmail(false);
    }
  };

  const handleChangeTicketStatus = async (status: SupportTicketStatus) => {
    if (!selectedTicket) return;
    try {
      await updateSupportTicketStatus(selectedTicket.id, status);
      setActionFeedback({
        type: 'success',
        text: `تم تحديث حالة التذكرة إلى "${STATUS_META[status].label}".`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'فشل تحديث حالة التذكرة.' });
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !newNoteText.trim() || isSavingNote) return;
    try {
      setIsSavingNote(true);
      await addSupportInternalNote(selectedTicket.id, newNoteText);
      setNewNoteText('');
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'تعذر حفظ الملاحظة الداخلية.' });
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleSaveSupportSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSaveMsg(null);
    try {
      setIsSavingSettings(true);
      await updateSupportSettings({
        ...settingsForm,
        estimatedDeliveryMinDays: Math.max(1, Number(settingsForm.estimatedDeliveryMinDays) || 2),
        estimatedDeliveryMaxDays: Math.max(
          Number(settingsForm.estimatedDeliveryMinDays) || 2,
          Number(settingsForm.estimatedDeliveryMaxDays) || 5
        )
      });
      setSettingsSaveMsg('تم حفظ إعدادات خدمة العملاء والمساعد الذكي بنجاح.');
    } catch (err: any) {
      setSettingsSaveMsg(err?.message || 'حدث خطأ أثناء حفظ الإعدادات.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Card */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] flex items-center justify-center shrink-0">
            <LifeBuoy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-[#2D141E]">إدارة الدعم الفني والمساعد الذكي</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              متابعة تذاكر العملاء، الرد عبر البريد الإلكتروني، الملاحظات الداخلية السرية، والتحكم الكامل بالمساعد الذكي
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-[#FFF9FA] p-1.5 rounded-2xl border border-[#F8DDE6]">
          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={`py-2 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'tickets'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'text-[#4A2030] hover:bg-pink-50'
            }`}
          >
            <Inbox className="w-4 h-4" />
            <span>التذاكر ({supportTickets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`py-2 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              subTab === 'settings'
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'text-[#4A2030] hover:bg-pink-50'
            }`}
          >
            <SettingsIcon className="w-4 h-4" />
            <span>إعدادات الدعم والروبوت</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: SUPPORT TICKETS INBOX */}
      {subTab === 'tickets' && (
        <div className="space-y-6">
          {/* KPI Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-[#F8DDE6] shadow-2xs">
              <span className="text-[11px] font-bold text-gray-500 block">إجمالي التذاكر</span>
              <span className="text-2xl font-black text-[#2D141E] tabular-nums">{stats.total}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-2xs">
              <span className="text-[11px] font-bold text-[#AD647D] block">تذاكر جديدة</span>
              <span className="text-2xl font-black text-[#AD647D] tabular-nums">{stats.newCount}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
              <span className="text-[11px] font-bold text-amber-800 block">قيد المعالجة</span>
              <span className="text-2xl font-black text-amber-700 tabular-nums">{stats.inProgress}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-700 block">تم الرد عليها</span>
              <span className="text-2xl font-black text-emerald-700 tabular-nums">{stats.replied}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
              <span className="text-[11px] font-bold text-gray-500 block">مغلقة</span>
              <span className="text-2xl font-black text-gray-700 tabular-nums">{stats.closed}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-amber-300 shadow-2xs">
              <span className="text-[11px] font-bold text-amber-900 block">إشعارات بريد فاشلة</span>
              <span className="text-2xl font-black text-red-600 tabular-nums">{stats.failedEmails}</span>
            </div>
          </div>

          {/* Search & Filters Toolbar */}
          <div className="bg-white rounded-3xl border border-[#F8DDE6] p-4 sm:p-5 space-y-4 shadow-xs">
            {/* Status Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {(
                [
                  { id: 'all', label: `الكل (${stats.total})` },
                  { id: 'new', label: `جديدة (${stats.newCount})` },
                  { id: 'in_progress', label: `قيد المعالجة (${stats.inProgress})` },
                  { id: 'replied', label: `تم الرد عليها (${stats.replied})` },
                  { id: 'closed', label: `مغلقة (${stats.closed})` }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#AD647D] text-white shadow-2xs'
                      : 'bg-[#FFF9FA] text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Search, Issue Type, and Date Filters */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-5 relative">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث برقم التذكرة، رقم الطلب، اسم العميل، الجوال أو البريد..."
                  className="w-full min-h-[40px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl pr-9 pl-3 focus:outline-hidden focus:border-[#AD647D]"
                />
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-3 pointer-events-none" />
              </div>

              <div className="md:col-span-3">
                <select
                  value={issueFilter}
                  onChange={(e) => setIssueFilter(e.target.value as any)}
                  className="w-full min-h-[40px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-3"
                >
                  <option value="all">جميع أنواع المشاكل</option>
                  {Object.entries(ISSUE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 flex items-center gap-1.5">
                <span className="text-[11px] text-gray-500 shrink-0">من:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full min-h-[40px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-2 text-[11px]"
                />
              </div>

              <div className="md:col-span-2 flex items-center gap-1.5">
                <span className="text-[11px] text-gray-500 shrink-0">إلى:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full min-h-[40px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-2 text-[11px]"
                />
              </div>
            </div>
          </div>

          {/* Master-Detail Inbox Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Tickets List */}
            <div className="lg:col-span-5 bg-white rounded-3xl border border-[#F8DDE6] p-4 space-y-2.5 max-h-[760px] overflow-y-auto shadow-xs">
              {filteredTickets.length === 0 ? (
                <div className="py-14 text-center text-xs text-gray-400 space-y-2">
                  <Inbox className="w-9 h-9 text-[#E7A0B4] mx-auto" />
                  <p className="font-bold text-[#2D141E]">لا توجد تذاكر مطابقة للبحث الحالي</p>
                </div>
              ) : (
                filteredTickets.map((t) => {
                  const meta = STATUS_META[t.status];
                  const isSelected = t.id === selectedTicket?.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTicketId(t.id);
                        setActionFeedback(null);
                      }}
                      className={`w-full text-right p-4 rounded-2xl border transition space-y-2 cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFF9FA] border-[#AD647D] shadow-xs'
                          : 'bg-white border-[#F8DDE6]/80 hover:border-[#E7A0B4]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-black text-[#AD647D]">
                          {t.ticketNumber}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {t.emailNotificationStatus === 'failed' && (
                            <span
                              title="فشل إرسال الإشعار البريدي"
                              className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold"
                            >
                              بريد فاشل
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeCls}`}>
                            {meta.label}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs font-bold text-[#2D141E] line-clamp-1">{t.subject}</div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                        <span>{t.customerName}</span>
                        <span>{ISSUE_LABELS[t.issueType]}</span>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <span>
                          {t.orderNumber ? `طلب: ${t.orderNumber}` : 'استفسار عام'}
                        </span>
                        <span>
                          {new Date(t.createdAt).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' })}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Selected Ticket Details & Workspace */}
            <div className="lg:col-span-7 bg-white rounded-3xl border border-[#F8DDE6] p-5 sm:p-6 space-y-5 shadow-xs">
              {!selectedTicket ? (
                <div className="py-16 text-center text-xs text-gray-400 space-y-2">
                  <LifeBuoy className="w-10 h-10 text-[#E7A0B4] mx-auto" />
                  <p className="font-bold text-[#2D141E]">اختر تذكرة من القائمة لعرض تفاصيلها والرد عليها</p>
                </div>
              ) : (
                <>
                  {/* Ticket Title + Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-pink-100">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-black bg-[#FFF0F4] text-[#AD647D] px-2.5 py-1 rounded-xl border border-[#F8DDE6]">
                          {selectedTicket.ticketNumber}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                            STATUS_META[selectedTicket.status].badgeCls
                          }`}
                        >
                          {STATUS_META[selectedTicket.status].label}
                        </span>
                        <span className="text-[11px] bg-pink-50 text-[#4A2030] px-2.5 py-0.5 rounded-full font-bold">
                          {ISSUE_LABELS[selectedTicket.issueType]}
                        </span>
                      </div>
                      <h3 className="text-base font-black text-[#2D141E] mt-2">{selectedTicket.subject}</h3>
                      <span className="text-[11px] text-gray-400 block mt-0.5">
                        تم الإنشاء:{' '}
                        {new Date(selectedTicket.createdAt).toLocaleString('ar-SA', {
                          timeZone: 'Asia/Riyadh'
                        })}
                      </span>
                    </div>

                    {/* Status Selector & Close/Reopen */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={selectedTicket.status}
                        onChange={(e) => handleChangeTicketStatus(e.target.value as SupportTicketStatus)}
                        className="min-h-[38px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-3 text-xs font-bold text-[#2D141E]"
                      >
                        <option value="new">جديدة</option>
                        <option value="in_progress">قيد المعالجة</option>
                        <option value="replied">تم الرد عليها</option>
                        <option value="closed">مغلقة</option>
                      </select>

                      {selectedTicket.status !== 'closed' ? (
                        <button
                          type="button"
                          onClick={() => handleChangeTicketStatus('closed')}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>إغلاق التذكرة</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleChangeTicketStatus('in_progress')}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>إعادة فتح</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Action Feedback Banner */}
                  {actionFeedback && (
                    <div
                      className={`p-3 rounded-2xl border text-xs font-bold flex items-start gap-2 ${
                        actionFeedback.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : actionFeedback.type === 'warning'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {actionFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{actionFeedback.text}</span>
                    </div>
                  )}

                  {/* Honest Admin Email Notification Status + Resend Button */}
                  <div
                    className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                      selectedTicket.emailNotificationStatus === 'sent'
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold flex items-center gap-1.5">
                        <Mail className="w-4 h-4 shrink-0" />
                        <span>
                          {selectedTicket.emailNotificationStatus === 'sent'
                            ? 'حالة إشعار الإدارة البريدي: تم الإرسال بنجاح'
                            : 'حالة إشعار الإدارة البريدي: فشل الإرسال التلقائي'}
                        </span>
                      </div>
                      {selectedTicket.emailNotificationError && (
                        <p className="text-[11px] opacity-85">{selectedTicket.emailNotificationError}</p>
                      )}
                      {selectedTicket.lastEmailSentAt && (
                        <p className="text-[10px] opacity-75">
                          آخر إرسال:{' '}
                          {new Date(selectedTicket.lastEmailSentAt).toLocaleString('ar-SA', {
                            timeZone: 'Asia/Riyadh'
                          })}{' '}
                          ({selectedTicket.emailProvider || 'email'})
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isResendingEmail}
                      onClick={handleResendAdminEmail}
                      className="min-h-[38px] px-3.5 py-1.5 bg-white hover:bg-[#FFF9FA] border border-[#E7A0B4] text-[#AD647D] rounded-xl font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isResendingEmail ? 'animate-spin' : ''}`} />
                      <span>{isResendingEmail ? 'جاري الإرسال...' : 'إعادة إرسال الإشعار للبريد'}</span>
                    </button>
                  </div>

                  {/* Customer Info & Linked Order Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-1.5">
                      <div className="font-bold text-[#AD647D] flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5" />
                        <span>بيانات العميل</span>
                      </div>
                      <div className="font-bold text-[#2D141E]">{selectedTicket.customerName}</div>
                      <div className="text-gray-600 font-mono text-[11px]">{selectedTicket.customerEmail}</div>
                      <div className="text-gray-600 font-mono text-[11px] flex items-center gap-1">
                        <Phone className="w-3 h-3 text-[#C9A46A]" />
                        <span dir="ltr">{selectedTicket.customerPhone}</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-1.5">
                      <div className="font-bold text-[#AD647D] flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>الطلب المرتبط</span>
                      </div>
                      {linkedOrder ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-[#2D141E]">{linkedOrder.orderNumber}</span>
                            <span className="font-black text-[#AD647D] tabular-nums">{linkedOrder.total} ر.س</span>
                          </div>
                          <div className="text-[11px] text-gray-600">
                            الحالة: <strong>{getOrderStatusLabelAr(linkedOrder.status)}</strong>
                          </div>
                          {linkedOrderEstimate && (
                            <div className="text-[11px] text-gray-500">
                              {linkedOrderEstimate.summaryAr}
                            </div>
                          )}
                        </>
                      ) : selectedTicket.orderNumber ? (
                        <div className="text-gray-600 font-mono">
                          رقم مدخل من العميل: {selectedTicket.orderNumber}
                        </div>
                      ) : (
                        <div className="text-gray-400">تذكرة غير مرتبطة برقم طلب محدد</div>
                      )}
                    </div>
                  </div>

                  {/* Ticket Description & Attachment */}
                  <div className="p-4 rounded-2xl bg-[#FFFDFD] border border-[#F8DDE6] space-y-3 text-xs">
                    <div className="font-bold text-[#2D141E]">تفاصيل المشكلة:</div>
                    <p className="text-[#4A2030] leading-relaxed whitespace-pre-wrap">
                      {selectedTicket.description}
                    </p>
                    {selectedTicket.attachmentUrl && (
                      <div className="pt-2">
                        <span className="block text-[11px] font-bold text-gray-500 mb-1.5">المرفق:</span>
                        <img
                          src={selectedTicket.attachmentUrl}
                          alt="مرفق العميل"
                          referrerPolicy="no-referrer"
                          className="max-h-56 rounded-xl border border-[#F8DDE6] object-contain"
                        />
                      </div>
                    )}
                  </div>

                  {/* Conversation Thread (Customer + Staff Replies) */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold text-[#2D141E]">سجل المحادثة والردود مع العميل</h4>
                    {(selectedTicket.messages || []).length === 0 ? (
                      <div className="p-3 rounded-xl bg-gray-50 text-xs text-gray-500 flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        <span>لم يتم إرسال ردود عامة للعميل بعد.</span>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {(selectedTicket.messages || []).map((m) => (
                          <div
                            key={m.id}
                            className={`p-3 rounded-2xl text-xs border space-y-1 ${
                              m.senderRole === 'staff'
                                ? 'bg-[#FFF9FA] border-[#E7A0B4]'
                                : 'bg-gray-50 border-gray-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-[#AD647D]">
                                {m.senderRole === 'staff' ? `فريق الدعم (${m.senderName})` : `العميل (${m.senderName})`}
                              </span>
                              <div className="flex items-center gap-2 text-[10px] text-gray-400">
                                {m.senderRole === 'staff' && (
                                  <span
                                    className={
                                      m.emailSent ? 'text-emerald-600 font-bold' : 'text-amber-700 font-bold'
                                    }
                                  >
                                    {m.emailSent ? '✓ أُرسل بالبريد' : '⚠ تعذر البريد'}
                                  </span>
                                )}
                                <span>
                                  {new Date(m.createdAt).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' })}
                                </span>
                              </div>
                            </div>
                            <p className="text-[#2D141E] whitespace-pre-wrap">{m.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Staff Public Reply Composer */}
                  <form
                    onSubmit={handleSendPublicReply}
                    className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-bold text-[#AD647D]">إرسال رد إلى العميل (يُحفظ ويُرسل لبريد العميل)</label>
                      <select
                        value={replyNextStatus}
                        onChange={(e) => setReplyNextStatus(e.target.value as SupportTicketStatus)}
                        className="bg-white border border-[#F8DDE6] rounded-lg px-2 py-1 text-[11px] font-bold"
                      >
                        <option value="replied">تحديث الحالة: تم الرد عليها</option>
                        <option value="in_progress">تحديث الحالة: قيد المعالجة</option>
                        <option value="closed">تحديث الحالة: إغلاق التذكرة</option>
                      </select>
                    </div>
                    <textarea
                      required
                      rows={3}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="اكتب رد فريق Flora Faten الموجه للعميل..."
                      className="w-full bg-white border border-[#F8DDE6] rounded-xl p-3 focus:outline-hidden focus:border-[#AD647D]"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!replyText.trim() || isSendingReply}
                        className="min-h-[40px] px-5 py-2 bg-[#AD647D] hover:bg-[#8C465F] disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSendingReply ? 'جاري الإرسال...' : 'إرسال الرد للعميل'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Strictly Confidential Staff Internal Notes */}
                  <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-amber-950 flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-amber-700" />
                        <span>ملاحظات داخلية لطاقم الإدارة فقط</span>
                      </span>
                      <span className="text-[10px] font-bold bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded-full">
                        سرية — لا يراها العميل أبداً
                      </span>
                    </div>

                    {internalNotes.length > 0 && (
                      <div className="space-y-2">
                        {internalNotes.map((n) => (
                          <div
                            key={n.id}
                            className="p-3 bg-white rounded-xl border border-amber-200 flex items-start justify-between gap-2"
                          >
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold text-amber-800">
                                {n.authorName} •{' '}
                                {new Date(n.createdAt).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' })}
                              </div>
                              <p className="text-[#2D141E] whitespace-pre-wrap">{n.note}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteSupportInternalNote(selectedTicket.id, n.id)}
                              title="حذف الملاحظة"
                              className="p-1.5 text-gray-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleAddInternalNote} className="flex gap-2">
                      <input
                        type="text"
                        value={newNoteText}
                        onChange={(e) => setNewNoteText(e.target.value)}
                        placeholder="أضف ملاحظة داخلية خاصة بالموظفين..."
                        className="flex-1 min-h-[38px] bg-white border border-amber-200 rounded-xl px-3"
                      />
                      <button
                        type="submit"
                        disabled={!newNoteText.trim() || isSavingNote}
                        className="px-4 min-h-[38px] bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>حفظ</span>
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: SUPPORT & CHATBOT ADMIN SETTINGS */}
      {subTab === 'settings' && (
        <form
          onSubmit={handleSaveSupportSettings}
          className="bg-white rounded-3xl border border-[#F8DDE6] p-6 space-y-6 shadow-xs text-xs"
        >
          <div className="border-b border-pink-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-[#2D141E] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                <span>إعدادات المساعد الذكي ونظام التذاكر</span>
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                تحكم في تفعيل الروبوت، اسمه، رسالة الترحيب، البريد الإلكتروني لاستلام التذاكر، وأيام العمل ومواعيد التوصيل
              </p>
            </div>
            {settingsSaveMsg && (
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                {settingsSaveMsg}
              </span>
            )}
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="font-bold text-[#2D141E] block">تفعيل المساعد الذكي بالذكاء الاصطناعي</span>
                <span className="text-[11px] text-gray-500">عند الإيقاف يتحول الزر لفتح تذاكر الدعم والواتساب مباشرة</span>
              </div>
              <input
                type="checkbox"
                checked={settingsForm.chatbotEnabled}
                onChange={(e) => setSettingsForm({ ...settingsForm, chatbotEnabled: e.target.checked })}
                className="accent-[#AD647D] w-5 h-5"
              />
            </label>

            <label className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="font-bold text-[#2D141E] block">إظهار زر الدعم العائم في واجهة المتجر</span>
                <span className="text-[11px] text-gray-500">التحكم بظهور أيقونة المساعد في أسفل يمين الشاشة</span>
              </div>
              <input
                type="checkbox"
                checked={settingsForm.showSupportButton}
                onChange={(e) => setSettingsForm({ ...settingsForm, showSupportButton: e.target.checked })}
                className="accent-[#AD647D] w-5 h-5"
              />
            </label>
          </div>

          {/* Names & Emails */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">اسم المساعد الذكي (عربي)</label>
              <input
                type="text"
                value={settingsForm.botName}
                onChange={(e) => setSettingsForm({ ...settingsForm, botName: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>

            <div>
              <label className="block font-bold text-[#2D141E] mb-1">Bot Name (English)</label>
              <input
                type="text"
                dir="ltr"
                value={settingsForm.botNameEn}
                onChange={(e) => setSettingsForm({ ...settingsForm, botNameEn: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>

            <div>
              <label className="block font-bold text-[#2D141E] mb-1">البريد الإلكتروني لاستلام تذاكر الدعم</label>
              <input
                type="email"
                required
                dir="ltr"
                value={settingsForm.supportEmail}
                onChange={(e) => setSettingsForm({ ...settingsForm, supportEmail: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3 font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-[#2D141E] mb-1">أقل مدة توصيل (أيام عمل)</label>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={settingsForm.estimatedDeliveryMinDays}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, estimatedDeliveryMinDays: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
                />
              </div>
              <div>
                <label className="block font-bold text-[#2D141E] mb-1">أقصى مدة توصيل (أيام عمل)</label>
                <input
                  type="number"
                  min={1}
                  max={21}
                  value={settingsForm.estimatedDeliveryMaxDays}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, estimatedDeliveryMaxDays: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
                />
              </div>
            </div>
          </div>

          {/* Welcome Messages */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">رسالة الترحيب (عربي)</label>
              <textarea
                rows={2}
                value={settingsForm.welcomeMessage}
                onChange={(e) => setSettingsForm({ ...settingsForm, welcomeMessage: e.target.value })}
                className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-3"
              />
            </div>
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">Welcome Message (English)</label>
              <textarea
                rows={2}
                dir="ltr"
                value={settingsForm.welcomeMessageEn}
                onChange={(e) => setSettingsForm({ ...settingsForm, welcomeMessageEn: e.target.value })}
                className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-3"
              />
            </div>
          </div>

          {/* Working Days Selection */}
          <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] space-y-3">
            <div className="font-bold text-[#AD647D] flex items-center gap-1.5">
              <Calendar className="w-4 h-4" />
              <span>أيام العمل المعتمدة لحساب مواعيد التوصيل المتبقية</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {DAY_LABELS_AR.map((day) => {
                const active = settingsForm.workingDayIndices.includes(day.idx);
                return (
                  <button
                    key={day.idx}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? settingsForm.workingDayIndices.filter((d) => d !== day.idx)
                        : [...settingsForm.workingDayIndices, day.idx];
                      if (next.length > 0) {
                        setSettingsForm({ ...settingsForm, workingDayIndices: next });
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-[#AD647D] text-white border-[#AD647D]'
                        : 'bg-white text-gray-600 border-[#F8DDE6]'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">نص أوقات وأيام العمل المعروض للعملاء</label>
              <input
                type="text"
                value={settingsForm.workingDaysText}
                onChange={(e) => setSettingsForm({ ...settingsForm, workingDaysText: e.target.value })}
                className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>
          </div>

          {/* Policy Texts Used for Grounding */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">سياسة نطاق التوصيل</label>
              <input
                type="text"
                value={settingsForm.deliveryScopeText}
                onChange={(e) => setSettingsForm({ ...settingsForm, deliveryScopeText: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">سياسة الدفع المعتمدة</label>
              <input
                type="text"
                value={settingsForm.paymentPolicyText}
                onChange={(e) => setSettingsForm({ ...settingsForm, paymentPolicyText: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>
            <div>
              <label className="block font-bold text-[#2D141E] mb-1">سياسة الضريبة</label>
              <input
                type="text"
                value={settingsForm.taxPolicyText}
                onChange={(e) => setSettingsForm({ ...settingsForm, taxPolicyText: e.target.value })}
                className="w-full min-h-[40px] bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl px-3"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-[#2D141E] mb-1">
              ملاحظات وتعليمات إضافية للمساعد الذكي (اختياري)
            </label>
            <textarea
              rows={2}
              value={settingsForm.extraKnowledgeNotes || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, extraKnowledgeNotes: e.target.value })}
              placeholder="مثال: خلال مواسم الأعياد يُنصح بالحجز قبل 72 ساعة..."
              className="w-full bg-[#FFFDFD] border border-[#F8DDE6] rounded-xl p-3"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSavingSettings}
              className="min-h-[44px] px-7 py-2.5 bg-[#AD647D] hover:bg-[#8C465F] disabled:opacity-50 text-white rounded-2xl font-bold shadow-md transition cursor-pointer"
            >
              {isSavingSettings ? 'جاري الحفظ...' : 'حفظ إعدادات الدعم والمساعد الذكي'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
