import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Mail,
  Inbox,
  Send,
  FileCode2,
  Megaphone,
  Settings as SettingsIcon,
  BarChart3,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Search,
  Archive,
  Reply,
  Link2,
  Eye,
  Smartphone,
  Monitor,
  RotateCcw,
  Save,
  ShieldCheck,
  Users,
  Ban,
  Plus,
  Check,
  X,
  Globe,
  Wifi
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type {
  EmailAliasKey,
  EmailAuditLogRecord,
  EmailCampaignRecord,
  EmailInboundRecord,
  EmailLogRecord,
  EmailOverviewStats,
  EmailSettings,
  EmailSubscriberRecord,
  EmailTemplateKey,
  EmailTemplateRecord
} from '../../types';

type EmailSubTab =
  | 'overview'
  | 'inbox'
  | 'sent'
  | 'compose'
  | 'templates'
  | 'campaigns'
  | 'settings';

interface RuntimeEnvSummary {
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  envEnabled: boolean;
  hasServiceAccount: boolean;
  defaultFrom: string;
  replyTo: string;
  adminEmail: string;
}

interface ResendDomainItem {
  id?: string;
  name: string;
  status: string;
  region?: string;
}

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  sent: { label: 'تم الإرسال', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  delivered: { label: 'تم التوصيل', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  delivery_delayed: { label: 'تأخر التوصيل', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  bounced: { label: 'ارتداد (Bounce)', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  complained: { label: 'بلاغ سبام', cls: 'bg-red-100 text-red-800 border-red-300' },
  failed: { label: 'فشل الإرسال', cls: 'bg-red-50 text-red-700 border-red-200' },
  queued: { label: 'في طابور المحاولة', cls: 'bg-purple-50 text-purple-700 border-purple-200' }
};

export const EmailCenterManager: React.FC = () => {
  const { currentUser, allUsers, orders, supportTickets } = useStore();
  const [subTab, setSubTab] = useState<EmailSubTab>('overview');
  const [loading, setLoading] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Data state
  const [stats, setStats] = useState<EmailOverviewStats | null>(null);
  const [emailSettings, setEmailSettings] = useState<EmailSettings | null>(null);
  const [envSummary, setEnvSummary] = useState<RuntimeEnvSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<EmailAuditLogRecord[]>([]);
  const [logs, setLogs] = useState<EmailLogRecord[]>([]);
  const [inboundList, setInboundList] = useState<EmailInboundRecord[]>([]);
  const [templates, setTemplates] = useState<EmailTemplateRecord[]>([]);
  const [campaigns, setCampaigns] = useState<EmailCampaignRecord[]>([]);
  const [subscribers, setSubscribers] = useState<EmailSubscriberRecord[]>([]);
  const [domains, setDomains] = useState<ResendDomainItem[]>([]);

  // Inbox state
  const [inboundSearch, setInboundSearch] = useState('');
  const [inboundFilter, setInboundFilter] = useState<'all' | 'unread' | 'archived'>('all');
  const [selectedInbound, setSelectedInbound] = useState<EmailInboundRecord | null>(null);
  const [inboundReplyText, setInboundReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [linkingTicket, setLinkingTicket] = useState(false);

  // Sent Logs state
  const [logsSearch, setLogsSearch] = useState('');
  const [logsStatusFilter, setLogsStatusFilter] = useState<string>('all');
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  // Compose state
  const [composeTo, setComposeTo] = useState('');
  const [composeName, setComposeName] = useState('');
  const [composeAlias, setComposeAlias] = useState<EmailAliasKey>('support');
  const [composeLang, setComposeLang] = useState<'ar' | 'en'>('ar');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeHeadline, setComposeHeadline] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeCtaLabel, setComposeCtaLabel] = useState('');
  const [composeCtaUrl, setComposeCtaUrl] = useState('https://www.florafaten.store');
  const [composeConfirmOpen, setComposeConfirmOpen] = useState(false);
  const [sendingManual, setSendingManual] = useState(false);

  // Templates state
  const [templateFilter, setTemplateFilter] = useState<'all' | 'customer' | 'admin'>('all');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<EmailTemplateKey>('order_confirmation');
  const [templateDraft, setTemplateDraft] = useState<EmailTemplateRecord | null>(null);
  const [templatePreviewLang, setTemplatePreviewLang] = useState<'ar' | 'en'>('ar');
  const [templatePreviewDevice, setTemplatePreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Campaigns state
  const [campaignsSubView, setCampaignsSubView] = useState<'list' | 'create' | 'subscribers'>('list');
  const [cmpTitle, setCmpTitle] = useState('');
  const [cmpSegment, setCmpSegment] = useState<'all_opted_in' | 'past_buyers' | 'new_subscribers'>('all_opted_in');
  const [cmpLang, setCmpLang] = useState<'ar' | 'en'>('ar');
  const [cmpSubjectAr, setCmpSubjectAr] = useState('');
  const [cmpHeadlineAr, setCmpHeadlineAr] = useState('');
  const [cmpBodyAr, setCmpBodyAr] = useState('');
  const [cmpCtaLabelAr, setCmpCtaLabelAr] = useState('تسوقي العروض الآن');
  const [cmpCtaUrl, setCmpCtaUrl] = useState('https://www.florafaten.store');
  const [confirmSendCampaign, setConfirmSendCampaign] = useState<EmailCampaignRecord | null>(null);
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);

  // Settings state
  const [settingsDraft, setSettingsDraft] = useState<EmailSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<string | null>(null);

  const authFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!currentUser) throw new Error('يرجى تسجيل الدخول بحساب إداري.');
      const token = await currentUser.getIdToken();
      const res = await fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers || {})
        }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      return json;
    },
    [currentUser]
  );

  const loadOverviewAndCore = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, tplRes, logsRes, inbRes] = await Promise.all([
        authFetch('/api/email/admin/overview'),
        authFetch('/api/email/admin/templates'),
        authFetch('/api/email/admin/logs'),
        authFetch('/api/email/admin/inbound')
      ]);
      if (ov.stats) setStats(ov.stats);
      if (ov.settings) {
        setEmailSettings(ov.settings);
        setSettingsDraft(ov.settings);
      }
      if (ov.envSummary) setEnvSummary(ov.envSummary);
      if (Array.isArray(ov.recentAuditLogs)) setAuditLogs(ov.recentAuditLogs);
      if (Array.isArray(tplRes.templates)) {
        setTemplates(tplRes.templates);
        const found = tplRes.templates.find((t: EmailTemplateRecord) => t.templateKey === selectedTemplateKey);
        if (found) setTemplateDraft(found);
      }
      if (Array.isArray(logsRes.logs)) setLogs(logsRes.logs);
      if (Array.isArray(inbRes.inbound)) setInboundList(inbRes.inbound);
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر تحميل بيانات مركز البريد.' });
    } finally {
      setLoading(false);
    }
  }, [authFetch, selectedTemplateKey]);

  const loadCampaignsAndSubscribers = useCallback(async () => {
    try {
      const [cmpRes, subRes] = await Promise.all([
        authFetch('/api/email/admin/campaigns'),
        authFetch('/api/email/admin/subscribers')
      ]);
      if (Array.isArray(cmpRes.campaigns)) setCampaigns(cmpRes.campaigns);
      if (Array.isArray(subRes.subscribers)) setSubscribers(subRes.subscribers);
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر تحميل الحملات والمشتركين.' });
    }
  }, [authFetch]);

  useEffect(() => {
    void loadOverviewAndCore();
    void loadCampaignsAndSubscribers();
  }, [loadOverviewAndCore, loadCampaignsAndSubscribers]);

  const knownCustomerEmails = useMemo(() => {
    const map = new Map<string, { email: string; name: string; source: string }>();
    for (const sub of subscribers) {
      if (sub.email) map.set(sub.email.toLowerCase(), { email: sub.email, name: sub.name || sub.email, source: 'مشترك' });
    }
    for (const u of allUsers) {
      if (u.email) {
        map.set(u.email.toLowerCase(), {
          email: u.email,
          name: u.displayName || u.email,
          source: 'حساب مسجل'
        });
      }
    }
    for (const o of orders) {
      if (o.customerEmail) {
        map.set(o.customerEmail.toLowerCase(), {
          email: o.customerEmail,
          name: `${o.customerName} (${o.orderNumber})`,
          source: 'طلب'
        });
      }
    }
    for (const t of supportTickets) {
      if (t.customerEmail) {
        map.set(t.customerEmail.toLowerCase(), {
          email: t.customerEmail,
          name: `${t.customerName} (${t.ticketNumber})`,
          source: 'دعم فني'
        });
      }
    }
    return Array.from(map.values());
  }, [subscribers, allUsers, orders, supportTickets]);

  const filteredInbound = useMemo(() => {
    return inboundList.filter((item) => {
      if (inboundFilter === 'unread' && (item.isRead || item.isArchived)) return false;
      if (inboundFilter === 'archived' && !item.isArchived) return false;
      if (inboundFilter === 'all' && item.isArchived) return false;
      if (inboundSearch.trim()) {
        const q = inboundSearch.trim().toLowerCase();
        return (
          item.fromEmail.toLowerCase().includes(q) ||
          (item.fromName || '').toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inboundList, inboundFilter, inboundSearch]);

  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      if (logsStatusFilter !== 'all' && item.status !== logsStatusFilter) return false;
      if (logsSearch.trim()) {
        const q = logsSearch.trim().toLowerCase();
        return (
          item.toEmail.toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q) ||
          (item.orderNumber || '').toLowerCase().includes(q) ||
          String(item.templateKey).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, logsStatusFilter, logsSearch]);

  const filteredTemplates = useMemo(() => {
    return templates.filter((t) => templateFilter === 'all' || t.audience === templateFilter);
  }, [templates, templateFilter]);

  const handleToggleInboundFlag = async (item: EmailInboundRecord, patch: { isRead?: boolean; isArchived?: boolean }) => {
    try {
      await authFetch(`/api/email/admin/inbound/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setInboundList((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
      if (selectedInbound?.id === item.id) {
        setSelectedInbound({ ...item, ...patch });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر تحديث حالة الرسالة.' });
    }
  };

  const handleSendInboundReply = async () => {
    if (!selectedInbound || !inboundReplyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await authFetch(`/api/email/admin/inbound/${selectedInbound.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ replyText: inboundReplyText.trim() })
      });
      setBannerMsg({
        type: 'success',
        text:
          res.result?.provider === 'mock'
            ? 'تم تسجيل الرد في وضع الاختبار (Mock Mode) وحفظه في السجلات.'
            : 'تم إرسال الرد عبر البريد الإلكتروني بنجاح.'
      });
      setInboundReplyText('');
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر إرسال الرد.' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleLinkInboundToTicket = async (item: EmailInboundRecord) => {
    if (linkingTicket) return;
    setLinkingTicket(true);
    try {
      const res = await authFetch(`/api/email/admin/inbound/${item.id}/link-ticket`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      setBannerMsg({
        type: 'success',
        text: `تم ربط الرسالة بتذكرة الدعم (${res.ticketId}) بنجاح.`
      });
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر ربط الرسالة بتذكرة دعم.' });
    } finally {
      setLinkingTicket(false);
    }
  };

  const handleRetryLog = async (logId: string) => {
    setRetryingLogId(logId);
    try {
      const res = await authFetch(`/api/email/admin/logs/${logId}/retry`, { method: 'POST', body: '{}' });
      setBannerMsg({
        type: 'success',
        text: `حالة إعادة المحاولة: ${STATUS_BADGE_MAP[res.result?.status]?.label || res.result?.status}`
      });
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر إعادة المحاولة.' });
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleSendManualEmail = async () => {
    if (sendingManual) return;
    setSendingManual(true);
    try {
      const res = await authFetch('/api/email/admin/send-manual', {
        method: 'POST',
        body: JSON.stringify({
          confirmed: true,
          toEmail: composeTo.trim(),
          recipientName: composeName.trim() || undefined,
          alias: composeAlias,
          language: composeLang,
          subject: composeSubject.trim(),
          headline: composeHeadline.trim() || composeSubject.trim(),
          body: composeBody.trim(),
          ctaLabel: composeCtaLabel.trim() || undefined,
          ctaUrl: composeCtaUrl.trim() || undefined
        })
      });
      setComposeConfirmOpen(false);
      setBannerMsg({
        type: res.result?.sent ? 'success' : 'error',
        text: res.result?.sent
          ? `تم ${res.result.provider === 'mock' ? 'محاكاة إرسال' : 'إرسال'} الرسالة بنجاح إلى ${composeTo}`
          : res.result?.error || 'تعذر الإرسال.'
      });
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر إرسال الرسالة اليدوية.' });
      setComposeConfirmOpen(false);
    } finally {
      setSendingManual(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateDraft || savingTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await authFetch(`/api/email/admin/templates/${templateDraft.templateKey}`, {
        method: 'PUT',
        body: JSON.stringify(templateDraft)
      });
      setTemplates((prev) =>
        prev.map((t) => (t.templateKey === templateDraft.templateKey ? res.template : t))
      );
      setTemplateDraft(res.template);
      setBannerMsg({ type: 'success', text: `تم حفظ قالب "${templateDraft.nameAr}" بنجاح.` });
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر حفظ القالب.' });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleResetTemplate = async () => {
    if (!templateDraft || savingTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await authFetch(`/api/email/admin/templates/${templateDraft.templateKey}/reset`, {
        method: 'POST',
        body: '{}'
      });
      setTemplates((prev) =>
        prev.map((t) => (t.templateKey === templateDraft.templateKey ? res.template : t))
      );
      setTemplateDraft(res.template);
      setBannerMsg({ type: 'success', text: 'تم استعادة النص الافتراضي للقالب.' });
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر استعادة القالب.' });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/email/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          title: cmpTitle.trim(),
          targetSegment: cmpSegment,
          language: cmpLang,
          subjectAr: cmpSubjectAr.trim(),
          subjectEn: cmpSubjectAr.trim(),
          headlineAr: cmpHeadlineAr.trim() || cmpSubjectAr.trim(),
          headlineEn: cmpHeadlineAr.trim() || cmpSubjectAr.trim(),
          bodyAr: cmpBodyAr.trim(),
          bodyEn: cmpBodyAr.trim(),
          ctaLabelAr: cmpCtaLabelAr.trim(),
          ctaUrl: cmpCtaUrl.trim()
        })
      });
      setCampaigns((prev) => [res.campaign, ...prev]);
      setCmpTitle('');
      setCmpSubjectAr('');
      setCmpHeadlineAr('');
      setCmpBodyAr('');
      setCampaignsSubView('list');
      setBannerMsg({ type: 'success', text: 'تم إنشاء مسودة الحملة. يلزم اعتمادها أولاً قبل الإرسال.' });
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر إنشاء الحملة.' });
    }
  };

  const handleApproveCampaign = async (cmp: EmailCampaignRecord) => {
    setBusyCampaignId(cmp.id);
    try {
      const res = await authFetch(`/api/email/admin/campaigns/${cmp.id}/approve`, {
        method: 'POST',
        body: '{}'
      });
      setCampaigns((prev) => prev.map((c) => (c.id === cmp.id ? res.campaign : c)));
      setBannerMsg({ type: 'success', text: `تم اعتماد الحملة "${cmp.title}" وأصبحت جاهزة للإرسال.` });
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر اعتماد الحملة.' });
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleExecuteCampaign = async () => {
    if (!confirmSendCampaign) return;
    setBusyCampaignId(confirmSendCampaign.id);
    try {
      const res = await authFetch(`/api/email/admin/campaigns/${confirmSendCampaign.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ confirmed: true })
      });
      setCampaigns((prev) =>
        prev.map((c) => (c.id === confirmSendCampaign.id ? res.campaign : c))
      );
      setBannerMsg({
        type: 'success',
        text: `اكتملت الحملة: تم الإرسال لـ ${res.campaign.stats.sent} مشترك (وتم استبعاد ${res.campaign.stats.skippedSuppressed} غير مشترك/محظور).`
      });
      setConfirmSendCampaign(null);
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر تنفيذ الحملة.' });
      setConfirmSendCampaign(null);
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft || savingSettings) return;
    setSavingSettings(true);
    try {
      const res = await authFetch('/api/email/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsDraft)
      });
      setEmailSettings(res.settings);
      setSettingsDraft(res.settings);
      setBannerMsg({ type: 'success', text: 'تم حفظ إعدادات مركز البريد الإلكتروني بنجاح.' });
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر حفظ الإعدادات.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await authFetch('/api/email/admin/test-connection', {
        method: 'POST',
        body: '{}'
      });
      setConnResult(res.message || (res.connected ? 'متصل بنجاح' : 'غير متصل'));
      if (Array.isArray(res.domains)) setDomains(res.domains);
    } catch (err: any) {
      setConnResult(err?.message || 'تعذر فحص الاتصال');
    } finally {
      setTestingConn(false);
    }
  };

  const handleProcessQueue = async () => {
    try {
      const res = await authFetch('/api/email/queue/process', { method: 'POST', body: '{}' });
      setBannerMsg({
        type: 'success',
        text: `تم فحص الطابور: عُولج ${res.processed}، نجح ${res.succeeded}، أُعيدت جدولة ${res.rescheduled}.`
      });
      void loadOverviewAndCore();
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.message || 'تعذر معالجة الطابور.' });
    }
  };

  const navItems: Array<{ id: EmailSubTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'نظرة عامة', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'inbox',
      label: 'صندوق الوارد',
      icon: <Inbox className="w-4 h-4" />,
      badge: stats?.inboundUnread || 0
    },
    { id: 'sent', label: 'الرسائل المرسلة', icon: <Mail className="w-4 h-4" /> },
    { id: 'compose', label: 'إنشاء رسالة', icon: <Send className="w-4 h-4" /> },
    { id: 'templates', label: 'قوالب البريد (21)', icon: <FileCode2 className="w-4 h-4" /> },
    { id: 'campaigns', label: 'الحملات التسويقية', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'settings', label: 'الإعدادات', icon: <SettingsIcon className="w-4 h-4" /> }
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Bar */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#FFF0F4] to-[#F8DDE6] border border-[#C9A46A]/40 flex items-center justify-center text-[#AD647D] shrink-0">
            <Mail className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-[#2D141E] font-serif-lux">
              مركز البريد الإلكتروني الاحترافي — Flora Faten
            </h2>
            <p className="text-xs text-[#7A5463] mt-0.5">
              إدارة Resend، الرسائل الواردة، إشعارات الطلبات والإدارة، القوالب المخصصة، والحملات المعتمدة
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`px-3 py-1.5 rounded-full font-bold border ${
              envSummary?.envEnabled && emailSettings?.mode === 'live'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {envSummary?.envEnabled && emailSettings?.mode === 'live'
              ? 'الوضع الحي مفعل (Live)'
              : 'وضع الاختبار الآمن (Mock Mode)'}
          </span>
          <button
            type="button"
            onClick={() => {
              void loadOverviewAndCore();
              void loadCampaignsAndSubscribers();
            }}
            disabled={loading}
            className="px-3.5 py-1.5 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
          <button type="button" onClick={() => setBannerMsg(null)} className="p-1 opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 7 Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar text-xs font-bold">
        {navItems.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`py-2.5 px-4 rounded-2xl whitespace-nowrap flex items-center gap-2 transition cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#AD647D] text-white shadow-xs'
                : 'bg-white text-[#4A2030] border border-[#F8DDE6] hover:bg-[#FFF0F4]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {typeof tab.badge === 'number' && tab.badge > 0 && (
              <span className="bg-rose-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ================= TAB 1: OVERVIEW ================= */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-[#F8DDE6] shadow-xs">
              <span className="text-[11px] font-bold text-gray-500">إجمالي الرسائل المسجلة</span>
              <div className="text-2xl font-black text-[#AD647D] mt-1 tabular-nums">
                {stats?.total ?? 0}
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold mt-1">
                تم توصيل {stats?.delivered ?? 0} · أرسلت {stats?.sent ?? 0}
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-[#F8DDE6] shadow-xs">
              <span className="text-[11px] font-bold text-gray-500">نسبة الارتداد والشكاوى</span>
              <div className="text-2xl font-black text-[#2D141E] mt-1 tabular-nums">
                {stats?.bounceRatePercent ?? 0}%
              </div>
              <div className="text-[11px] text-rose-600 font-semibold mt-1">
                مرتد {stats?.bounced ?? 0} · سبام {stats?.complained ?? 0} · فشل {stats?.failed ?? 0}
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-[#F8DDE6] shadow-xs">
              <span className="text-[11px] font-bold text-gray-500">الحصة المتبقية اليوم / الشهر</span>
              <div className="text-2xl font-black text-[#C9A46A] mt-1 tabular-nums">
                {stats?.remainingToday ?? 100} / {stats?.remainingMonth ?? 3000}
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                المُرسل اليوم: {stats?.todaySent ?? 0} من أصل {stats?.dailyLimit ?? 100}
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-[#F8DDE6] shadow-xs">
              <span className="text-[11px] font-bold text-gray-500">صندوق الوارد والطابور</span>
              <div className="text-2xl font-black text-[#AD647D] mt-1 tabular-nums">
                {stats?.inboundUnread ?? 0} غير مقروء
              </div>
              <div className="text-[11px] text-purple-700 font-semibold mt-1">
                رسائل قيد إعادة المحاولة: {stats?.queued ?? 0}
              </div>
            </div>
          </div>

          {/* Environment & Readiness Checklist */}
          <div className="bg-white p-6 rounded-3xl border border-[#F8DDE6] shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-[#2D141E] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#C9A46A]" />
                <span>جاهزية الربط السحابي (دون عرض أي مفاتيح سرية)</span>
              </h3>
              <button
                type="button"
                onClick={handleProcessQueue}
                className="px-4 py-2 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] text-[#AD647D] text-xs font-bold transition cursor-pointer"
              >
                تشغيل معالجة طابور المحاولات الآن
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
                <span>مفتاح خدمة البريد Resend</span>
                <span className={envSummary?.hasApiKey ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                  {envSummary?.hasApiKey ? 'مُعد ✅' : 'غير مضاف'}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
                <span>سر التحقق من إشعارات البريد</span>
                <span className={envSummary?.hasWebhookSecret ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                  {envSummary?.hasWebhookSecret ? 'مُعد ✅' : 'غير مضاف'}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
                <span>EMAIL_ENABLED</span>
                <span className={envSummary?.envEnabled ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                  {envSummary?.envEnabled ? 'true (مفعل)' : 'false (وضع آمن)'}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] flex items-center justify-between">
                <span>Service Account</span>
                <span className={envSummary?.hasServiceAccount ? 'text-emerald-700 font-bold' : 'text-gray-600 font-bold'}>
                  {envSummary?.hasServiceAccount ? 'متصل ✅' : 'غير مضاف'}
                </span>
              </div>
            </div>

            {auditLogs.length > 0 && (
              <div className="pt-2">
                <h4 className="text-xs font-bold text-[#5D2B3D] mb-2">أحدث عمليات الإدارة (Audit Log):</h4>
                <div className="divide-y divide-[#F8DDE6] border border-[#F8DDE6] rounded-2xl overflow-hidden text-xs">
                  {auditLogs.slice(0, 8).map((a) => (
                    <div key={a.id} className="p-3 flex flex-wrap items-center justify-between gap-2 bg-white">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#AD647D]">{a.action}</span>
                        <span className="text-gray-500">{a.details || a.targetId || ''}</span>
                      </div>
                      <span className="text-[11px] text-gray-400">
                        {a.actorEmail || a.actorUid} · {new Date(a.createdAt).toLocaleString('ar-SA')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: INBOUND INBOX ================= */}
      {subTab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Messages List */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-[#F8DDE6] p-4 space-y-3 shadow-xs">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={inboundSearch}
                  onChange={(e) => setInboundSearch(e.target.value)}
                  placeholder="بحث بالمرسل أو الموضوع..."
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 pr-9 pl-3 text-xs focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex gap-1.5 text-[11px] font-bold">
              {(['all', 'unread', 'archived'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setInboundFilter(f)}
                  className={`flex-1 py-1.5 rounded-xl cursor-pointer transition ${
                    inboundFilter === f
                      ? 'bg-[#AD647D] text-white'
                      : 'bg-[#FFF9FA] text-[#5D2B3D] border border-[#F8DDE6]'
                  }`}
                >
                  {f === 'all' ? 'الواردة' : f === 'unread' ? 'غير مقروء' : 'الأرشيف'}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[#F8DDE6] max-h-[540px] overflow-y-auto">
              {filteredInbound.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  لا توجد رسائل واردة في هذا التصنيف حالياً.
                </div>
              ) : (
                filteredInbound.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedInbound(item);
                      if (!item.isRead) {
                        void handleToggleInboundFlag(item, { isRead: true });
                      }
                    }}
                    className={`w-full text-start p-3.5 hover:bg-[#FFF9FA] transition cursor-pointer block ${
                      selectedInbound?.id === item.id ? 'bg-[#FFF0F4]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs ${!item.isRead ? 'font-black text-[#AD647D]' : 'font-bold text-[#2D141E]'}`}>
                        {item.fromName || item.fromEmail}
                      </span>
                      <span className="text-[10px] text-gray-400">
                        {new Date(item.receivedAt).toLocaleDateString('ar-SA')}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#4A2030] truncate mt-0.5">{item.subject}</div>
                    <div className="text-[11px] text-gray-500 truncate mt-0.5">{item.textBody}</div>
                    {item.linkedTicketId && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                        مرتبط بتذكرة: {item.linkedTicketId}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Detail & Reply */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-4">
            {!selectedInbound ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center text-xs text-gray-400 space-y-2">
                <Inbox className="w-10 h-10 text-[#F8DDE6]" />
                <span>اختر رسالة من القائمة لعرض محتواها والرد عليها أو تحويلها لتذكرة دعم.</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#F8DDE6]">
                  <div>
                    <h3 className="font-bold text-sm text-[#2D141E]">{selectedInbound.subject}</h3>
                    <div className="text-xs text-[#7A5463] mt-1">
                      من: <strong dir="ltr">{selectedInbound.fromEmail}</strong>
                      {selectedInbound.toAddresses.length > 0 && (
                        <> · إلى: <span dir="ltr">{selectedInbound.toAddresses.join(', ')}</span></>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleInboundFlag(selectedInbound, { isRead: !selectedInbound.isRead })}
                      className="px-3 py-1.5 rounded-xl border border-[#F8DDE6] text-[#4A2030] hover:bg-[#FFF0F4] cursor-pointer"
                    >
                      {selectedInbound.isRead ? 'تحديد كغير مقروء' : 'تحديد كمقروء'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleInboundFlag(selectedInbound, { isArchived: !selectedInbound.isArchived })}
                      className="px-3 py-1.5 rounded-xl border border-[#F8DDE6] text-[#4A2030] hover:bg-[#FFF0F4] flex items-center gap-1 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>{selectedInbound.isArchived ? 'إلغاء الأرشفة' : 'أرشفة'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={linkingTicket}
                      onClick={() => handleLinkInboundToTicket(selectedInbound)}
                      className="px-3 py-1.5 rounded-xl bg-[#C9A46A] text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>{selectedInbound.linkedTicketId ? `مرتبط (${selectedInbound.linkedTicketId})` : 'تحويل لتذكرة دعم'}</span>
                    </button>
                  </div>
                </div>

                {/* Sandboxed Email Body */}
                <div className="border border-[#F8DDE6] rounded-2xl overflow-hidden bg-[#FFF9FA]">
                  {selectedInbound.htmlSanitized ? (
                    <iframe
                      title="Inbound Email Preview"
                      sandbox=""
                      srcDoc={selectedInbound.htmlSanitized}
                      className="w-full min-h-[220px] bg-white border-0"
                    />
                  ) : (
                    <pre className="p-4 text-xs whitespace-pre-wrap font-sans text-[#2D141E]">
                      {selectedInbound.textBody}
                    </pre>
                  )}
                </div>

                {(selectedInbound.attachmentsMeta?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {(selectedInbound.attachmentsMeta || []).map((att, idx) => (
                      <span key={idx} className="px-2.5 py-1 rounded-full bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D]">
                        📎 {att.filename} ({att.contentType})
                      </span>
                    ))}
                  </div>
                )}

                {/* Direct Reply Box */}
                <div className="pt-2 space-y-2 border-t border-[#F8DDE6]">
                  <label className="block text-xs font-bold text-[#2D141E]">
                    الرد المباشر على المرسل من support@mail.florafaten.store:
                  </label>
                  <textarea
                    rows={3}
                    value={inboundReplyText}
                    onChange={(e) => setInboundReplyText(e.target.value)}
                    placeholder="اكتب رد فريق خدمة عملاء Flora Faten..."
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={sendingReply || inboundReplyText.trim().length < 2}
                      onClick={handleSendInboundReply}
                      className="px-5 py-2.5 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                    >
                      <Reply className="w-4 h-4" />
                      <span>{sendingReply ? 'جاري الإرسال...' : 'إرسال الرد الآن'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: SENT LOGS ================= */}
      {subTab === 'sent' && (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={logsSearch}
                onChange={(e) => setLogsSearch(e.target.value)}
                placeholder="بحث بالبريد، رقم الطلب، القالب، أو العنوان..."
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 pr-9 pl-3 text-xs focus:outline-hidden"
              />
            </div>
            <select
              value={logsStatusFilter}
              onChange={(e) => setLogsStatusFilter(e.target.value)}
              className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-3 py-2 text-xs font-bold text-[#4A2030]"
            >
              <option value="all">جميع الحالات ({logs.length})</option>
              <option value="delivered">تم التوصيل</option>
              <option value="sent">تم الإرسال</option>
              <option value="delivery_delayed">تأخر التوصيل</option>
              <option value="queued">قيد إعادة المحاولة</option>
              <option value="bounced">مرتدة (Bounce)</option>
              <option value="complained">بلاغ سبام</option>
              <option value="failed">فشل الإرسال</option>
            </select>
          </div>

          <div className="overflow-x-auto border border-[#F8DDE6] rounded-2xl">
            <table className="w-full text-xs text-right">
              <thead className="bg-[#FFF0F4] text-[#8C465F] font-bold">
                <tr>
                  <th className="p-3">المستلم</th>
                  <th className="p-3">الموضوع والقالب</th>
                  <th className="p-3">الطلب / التذكرة</th>
                  <th className="p-3">المزود والحالة</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F8DDE6]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-gray-400">
                      لا توجد سجلات مطابقة.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    const badge = STATUS_BADGE_MAP[log.status] || STATUS_BADGE_MAP.failed;
                    const blockedRetry = log.status === 'bounced' || log.status === 'complained';
                    return (
                      <tr key={log.id} className="hover:bg-[#FFF9FA]">
                        <td className="p-3">
                          <div className="font-bold text-[#2D141E]" dir="ltr">{log.toEmail}</div>
                          {log.recipientName && <div className="text-[11px] text-gray-500">{log.recipientName}</div>}
                        </td>
                        <td className="p-3 max-w-xs">
                          <div className="font-semibold text-[#2D141E] truncate">{log.subject}</div>
                          <div className="text-[10px] text-[#AD647D]">{log.templateKey} · {log.category}</div>
                          {log.errorMessage && (
                            <div className="text-[10px] text-rose-600 mt-0.5 line-clamp-2">{log.errorMessage}</div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px]">
                          {log.orderNumber || log.ticketId || '—'}
                        </td>
                        <td className="p-3 space-y-1">
                          <span className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <div className="text-[10px] text-gray-400">{log.provider}</div>
                        </td>
                        <td className="p-3 text-[11px] text-gray-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString('ar-SA')}
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            disabled={blockedRetry || retryingLogId === log.id}
                            onClick={() => handleRetryLog(log.id)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${
                              blockedRetry
                                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                : 'bg-[#FFF0F4] hover:bg-[#AD647D] text-[#AD647D] hover:text-white cursor-pointer'
                            }`}
                            title={blockedRetry ? 'محظور بسبب ارتداد أو بلاغ سبام' : 'إعادة إرسال'}
                          >
                            {retryingLogId === log.id ? '...' : 'إعادة إرسال'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 4: COMPOSE MANUAL EMAIL ================= */}
      {subTab === 'compose' && (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs space-y-5 max-w-4xl">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-[#F8DDE6]">
            <div>
              <h3 className="font-bold text-base text-[#2D141E]">إنشاء وإرسال رسالة يدوية لعميل</h3>
              <p className="text-xs text-gray-500">
                حماية Open Relay: يقتصر الإرسال على العملاء وأصحاب الطلبات والتذاكر والمشتركين المسجلين، ويتطلب تأكيداً صريحاً.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-[#4A2030] mb-1">اختيار سريع من عملاء المتجر</label>
              <select
                value=""
                onChange={(e) => {
                  const chosen = knownCustomerEmails.find((c) => c.email === e.target.value);
                  if (chosen) {
                    setComposeTo(chosen.email);
                    setComposeName(chosen.name.split(' (')[0]);
                  }
                }}
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
              >
                <option value="">-- اختر عميلاً مسجلاً ({knownCustomerEmails.length}) --</option>
                {knownCustomerEmails.map((c) => (
                  <option key={c.email} value={c.email}>
                    {c.name} — {c.email} [{c.source}]
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-[#4A2030] mb-1">البريد الإلكتروني للمستلم *</label>
              <input
                type="email"
                dir="ltr"
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="customer@example.com"
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs text-right"
              />
            </div>

            <div>
              <label className="block font-bold text-[#4A2030] mb-1">اسم المستلم (اختياري)</label>
              <input
                type="text"
                value={composeName}
                onChange={(e) => setComposeName(e.target.value)}
                placeholder="أميرة محمد"
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">عنوان الإرسال (Alias)</label>
                <select
                  value={composeAlias}
                  onChange={(e) => setComposeAlias(e.target.value as EmailAliasKey)}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
                >
                  <option value="support">support@ (الدعم)</option>
                  <option value="orders">orders@ (الطلبات)</option>
                  <option value="welcome">welcome@ (الترحيب)</option>
                  <option value="offers">offers@ (العروض)</option>
                  <option value="notifications">notifications@ (التنبيهات)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">اللغة</label>
                <select
                  value={composeLang}
                  onChange={(e) => setComposeLang(e.target.value as 'ar' | 'en')}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
                >
                  <option value="ar">العربية (RTL)</option>
                  <option value="en">English (LTR)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-[#4A2030] mb-1">عنوان الرسالة (Subject) *</label>
              <input
                type="text"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="رسالة خاصة من فريق Flora Faten"
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-[#4A2030] mb-1">العنوان الرئيسي داخل القالب</label>
              <input
                type="text"
                value={composeHeadline}
                onChange={(e) => setComposeHeadline(e.target.value)}
                placeholder="تحديث خاص لطلبك في Flora Faten"
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-bold text-[#4A2030] mb-1">نص الرسالة *</label>
            <textarea
              rows={5}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="اكتب نص الرسالة الموجهة للعميل (يتم تضمين شعار Flora Faten ورابط المتجر وواتساب الخدمة تلقائياً)..."
              className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-3 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-[#4A2030] mb-1">نص زر الإجراء (اختياري)</label>
              <input
                type="text"
                value={composeCtaLabel}
                onChange={(e) => setComposeCtaLabel(e.target.value)}
                placeholder="زيارة متجر Flora Faten"
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-[#4A2030] mb-1">رابط الزر (اختياري)</label>
              <input
                type="url"
                dir="ltr"
                value={composeCtaUrl}
                onChange={(e) => setComposeCtaUrl(e.target.value)}
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-xs text-right"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!composeTo.trim() || !composeSubject.trim() || !composeBody.trim()}
              onClick={() => setComposeConfirmOpen(true)}
              className="px-6 py-3 rounded-2xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>مراجعة وتأكيد الإرسال</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= TAB 5: TEMPLATES (21) ================= */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Templates Sidebar */}
          <div className="lg:col-span-4 bg-white rounded-3xl border border-[#F8DDE6] p-4 shadow-xs space-y-3">
            <div className="flex gap-1.5 text-[11px] font-bold">
              {(['all', 'customer', 'admin'] as const).map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => setTemplateFilter(aud)}
                  className={`flex-1 py-1.5 rounded-xl cursor-pointer ${
                    templateFilter === aud
                      ? 'bg-[#AD647D] text-white'
                      : 'bg-[#FFF9FA] text-[#5D2B3D] border border-[#F8DDE6]'
                  }`}
                >
                  {aud === 'all' ? `الكل (${templates.length})` : aud === 'customer' ? 'العملاء (13)' : 'الإدارة (8)'}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[#F8DDE6] max-h-[600px] overflow-y-auto">
              {filteredTemplates.map((tpl) => (
                <button
                  key={tpl.templateKey}
                  type="button"
                  onClick={() => {
                    setSelectedTemplateKey(tpl.templateKey);
                    setTemplateDraft(tpl);
                  }}
                  className={`w-full text-start p-3 transition cursor-pointer flex items-center justify-between gap-2 ${
                    templateDraft?.templateKey === tpl.templateKey ? 'bg-[#FFF0F4]' : 'hover:bg-[#FFF9FA]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold text-[#2D141E]">{tpl.nameAr}</div>
                    <div className="text-[10px] text-gray-500 mt-0.5">{tpl.senderAlias}@ · {tpl.audience === 'admin' ? 'إداري' : 'عميل'}</div>
                  </div>
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      tpl.enabled ? 'bg-emerald-500' : 'bg-gray-300'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Template Editor & Live Preview */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-5">
            {templateDraft ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#F8DDE6]">
                  <div>
                    <h3 className="font-bold text-sm text-[#2D141E]">{templateDraft.nameAr}</h3>
                    <p className="text-[11px] text-gray-500">{templateDraft.descriptionAr}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-[#4A2030] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={templateDraft.enabled}
                        onChange={(e) => setTemplateDraft({ ...templateDraft, enabled: e.target.checked })}
                        className="rounded text-[#AD647D]"
                      />
                      <span>مفعل</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleResetTemplate}
                      disabled={savingTemplate}
                      className="px-3 py-1.5 rounded-xl border border-[#F8DDE6] text-xs font-bold text-[#5D2B3D] hover:bg-[#FFF0F4] flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة الافتراضي</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveTemplate}
                      disabled={savingTemplate}
                      className="px-4 py-1.5 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingTemplate ? 'حفظ...' : 'حفظ القالب'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-bold text-[#8C465F]">المتغيرات المتاحة:</span>
                  {(templateDraft.placeholders || []).map((ph) => (
                    <code key={ph} className="px-2 py-0.5 rounded bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D]">
                      {`{{${ph}}}`}
                    </code>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">عنوان البريد (عربي)</label>
                    <input
                      type="text"
                      value={templateDraft.subjectAr}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, subjectAr: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">Email Subject (EN)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={templateDraft.subjectEn}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, subjectEn: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">العنوان الرئيسي (عربي)</label>
                    <input
                      type="text"
                      value={templateDraft.headlineAr}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, headlineAr: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">Headline (EN)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={templateDraft.headlineEn}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, headlineEn: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">نص الرسالة (عربي)</label>
                    <textarea
                      rows={4}
                      value={templateDraft.bodyAr}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, bodyAr: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#4A2030] mb-1">Body Copy (EN)</label>
                    <textarea
                      rows={4}
                      dir="ltr"
                      value={templateDraft.bodyEn}
                      onChange={(e) => setTemplateDraft({ ...templateDraft, bodyEn: e.target.value })}
                      className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-xs"
                    />
                  </div>
                </div>

                {/* Live Branded Card Preview */}
                <div className="pt-2 space-y-2 border-t border-[#F8DDE6]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#2D141E] flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-[#AD647D]" />
                      <span>معاينة بريد Flora Faten</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTemplatePreviewLang(templatePreviewLang === 'ar' ? 'en' : 'ar')}
                        className="px-2.5 py-1 rounded-lg bg-[#FFF0F4] text-[#AD647D] font-bold cursor-pointer"
                      >
                        {templatePreviewLang === 'ar' ? 'العربية' : 'English'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplatePreviewDevice(templatePreviewDevice === 'desktop' ? 'mobile' : 'desktop')}
                        className="px-2.5 py-1 rounded-lg border border-[#F8DDE6] text-[#4A2030] flex items-center gap-1 cursor-pointer"
                      >
                        {templatePreviewDevice === 'desktop' ? <Monitor className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
                        <span>{templatePreviewDevice === 'desktop' ? 'سطح المكتب' : 'الجوال'}</span>
                      </button>
                    </div>
                  </div>

                  <div
                    dir={templatePreviewLang === 'ar' ? 'rtl' : 'ltr'}
                    className={`mx-auto bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 transition-all ${
                      templatePreviewDevice === 'mobile' ? 'max-w-[340px]' : 'w-full'
                    }`}
                  >
                    <div className="bg-white border border-[#F8DDE6] rounded-2xl overflow-hidden shadow-xs">
                      <div className="p-4 text-center border-b-2 border-[#C9A46A]/60 bg-gradient-to-b from-[#FFF5F7] to-white">
                        <img
                          src="/flora-faten-logo.jpg"
                          alt="Flora Faten"
                          className="w-16 h-16 rounded-full mx-auto object-cover border-2 border-[#C9A46A]"
                        />
                        <div className="text-[11px] font-bold text-[#C9A46A] mt-2">FLORA FATEN BOUTIQUE</div>
                      </div>
                      <div className="p-5 space-y-3 text-xs">
                        <h4 className="text-base font-black text-[#2D141E]">
                          {templatePreviewLang === 'ar' ? templateDraft.headlineAr : templateDraft.headlineEn}
                        </h4>
                        <p className="text-[#4A2030] whitespace-pre-line leading-relaxed">
                          {templatePreviewLang === 'ar' ? templateDraft.bodyAr : templateDraft.bodyEn}
                        </p>
                        {(templatePreviewLang === 'ar' ? templateDraft.ctaLabelAr : templateDraft.ctaLabelEn) && (
                          <div className="pt-2 text-center">
                            <span className="inline-block px-5 py-2.5 rounded-xl bg-[#AD647D] text-white font-bold">
                              {templatePreviewLang === 'ar' ? templateDraft.ctaLabelAr : templateDraft.ctaLabelEn}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ================= TAB 6: CAMPAIGNS & SUBSCRIBERS ================= */}
      {subTab === 'campaigns' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={() => setCampaignsSubView('list')}
              className={`px-4 py-2 rounded-xl cursor-pointer ${
                campaignsSubView === 'list' ? 'bg-[#AD647D] text-white' : 'bg-white border border-[#F8DDE6] text-[#4A2030]'
              }`}
            >
              الحملات ({campaigns.length})
            </button>
            <button
              type="button"
              onClick={() => setCampaignsSubView('create')}
              className={`px-4 py-2 rounded-xl flex items-center gap-1 cursor-pointer ${
                campaignsSubView === 'create' ? 'bg-[#AD647D] text-white' : 'bg-white border border-[#F8DDE6] text-[#4A2030]'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>حملة جديدة</span>
            </button>
            <button
              type="button"
              onClick={() => setCampaignsSubView('subscribers')}
              className={`px-4 py-2 rounded-xl flex items-center gap-1 cursor-pointer ${
                campaignsSubView === 'subscribers' ? 'bg-[#AD647D] text-white' : 'bg-white border border-[#F8DDE6] text-[#4A2030]'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>المشتركون والمحظورون ({subscribers.length})</span>
            </button>
          </div>

          {campaignsSubView === 'create' && (
            <form onSubmit={handleCreateCampaign} className="bg-white p-6 rounded-3xl border border-[#F8DDE6] shadow-xs space-y-4 max-w-3xl text-xs">
              <h3 className="font-bold text-sm text-[#2D141E]">إعداد حملة تسويقية جديدة (مسودة تتطلب اعتماد الإدارة)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">اسم الحملة الداخلي *</label>
                  <input
                    type="text"
                    required
                    value={cmpTitle}
                    onChange={(e) => setCmpTitle(e.target.value)}
                    placeholder="عروض باقات العيد 2026"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">الشريحة المستهدفة</label>
                  <select
                    value={cmpSegment}
                    onChange={(e) => setCmpSegment(e.target.value as any)}
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  >
                    <option value="all_opted_in">جميع المشتركين الموافقين</option>
                    <option value="past_buyers">المشترون السابقون الموافقون</option>
                    <option value="new_subscribers">المشتركون الجدد</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">اللغة</label>
                  <select
                    value={cmpLang}
                    onChange={(e) => setCmpLang(e.target.value as 'ar' | 'en')}
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  >
                    <option value="ar">العربية</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">عنوان البريد الإلكتروني *</label>
                  <input
                    type="text"
                    required
                    value={cmpSubjectAr}
                    onChange={(e) => setCmpSubjectAr(e.target.value)}
                    placeholder="عرض حصري من Flora Faten 🌸"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">العنوان الرئيسي</label>
                  <input
                    type="text"
                    value={cmpHeadlineAr}
                    onChange={(e) => setCmpHeadlineAr(e.target.value)}
                    placeholder="تشكيلة فاخرة بخصومات مميزة"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">محتوى الحملة * (سيتم إضافة رابط إلغاء الاشتراك التلقائي)</label>
                <textarea
                  rows={5}
                  required
                  value={cmpBodyAr}
                  onChange={(e) => setCmpBodyAr(e.target.value)}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-3"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">نص الزر</label>
                  <input
                    type="text"
                    value={cmpCtaLabelAr}
                    onChange={(e) => setCmpCtaLabelAr(e.target.value)}
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#4A2030] mb-1">رابط العرض</label>
                  <input
                    type="url"
                    dir="ltr"
                    value={cmpCtaUrl}
                    onChange={(e) => setCmpCtaUrl(e.target.value)}
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2 text-right"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold cursor-pointer"
              >
                حفظ كمسودة حملة
              </button>
            </form>
          )}

          {campaignsSubView === 'list' && (
            <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs space-y-3">
              {campaigns.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400">
                  لا توجد حملات تسويقية بعد.
                </div>
              ) : (
                campaigns.map((cmp) => (
                  <div
                    key={cmp.id}
                    className="p-4 rounded-2xl border border-[#F8DDE6] bg-[#FFF9FA] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-[#2D141E]">{cmp.title}</span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            cmp.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : cmp.status === 'approved'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {cmp.status === 'completed'
                            ? 'مكتملة'
                            : cmp.status === 'approved'
                            ? 'معتمدة وجاهزة للإرسال'
                            : 'مسودة بانتظار الاعتماد'}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500 mt-1">{cmp.subjectAr}</div>
                      {cmp.status === 'completed' && (
                        <div className="text-[11px] text-emerald-700 font-semibold mt-1">
                          أُرسل: {cmp.stats.sent} · فشل: {cmp.stats.failed} · مستبعد: {cmp.stats.skippedSuppressed}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {cmp.status === 'draft' && (
                        <button
                          type="button"
                          disabled={busyCampaignId === cmp.id}
                          onClick={() => handleApproveCampaign(cmp)}
                          className="px-4 py-2 rounded-xl bg-[#C9A46A] hover:bg-[#b59157] text-white font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>اعتماد الحملة</span>
                        </button>
                      )}
                      {cmp.status === 'approved' && (
                        <button
                          type="button"
                          disabled={busyCampaignId === cmp.id}
                          onClick={() => setConfirmSendCampaign(cmp)}
                          className="px-4 py-2 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>إطلاق الإرسال للمشتركين</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {campaignsSubView === 'subscribers' && (
            <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 shadow-xs overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-[#FFF0F4] text-[#8C465F] font-bold">
                  <tr>
                    <th className="p-3">البريد</th>
                    <th className="p-3">الاسم</th>
                    <th className="p-3">حالة التسويق</th>
                    <th className="p-3">حالة الحظر</th>
                    <th className="p-3">تنبيهات التوفر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F8DDE6]">
                  {subscribers.map((sub) => (
                    <tr key={sub.id}>
                      <td className="p-3 font-mono" dir="ltr">{sub.email}</td>
                      <td className="p-3">{sub.name || '—'}</td>
                      <td className="p-3">
                        {sub.unsubscribed ? (
                          <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-bold">ألغى الاشتراك</span>
                        ) : sub.marketingOptIn ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">موافق ✅</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">غير موافق تسويقياً</span>
                        )}
                      </td>
                      <td className="p-3">
                        {sub.suppressedReason ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold flex items-center gap-1 w-fit">
                            <Ban className="w-3 h-3" /> {sub.suppressedReason}
                          </span>
                        ) : (
                          'سليم'
                        )}
                      </td>
                      <td className="p-3">
                        {(sub.stockAlertProductIds || []).length} منتج
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 7: SETTINGS & RESEND DOMAINS ================= */}
      {subTab === 'settings' && settingsDraft && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Resend Connection & Domain Verification */}
          <div className="bg-white p-6 rounded-3xl border border-[#F8DDE6] shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-[#2D141E] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#C9A46A]" />
                <span>اتصال Resend والتحقق من النطاق (florafaten.store)</span>
              </h3>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="px-4 py-2 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Wifi className="w-4 h-4" />
                <span>{testingConn ? 'جاري الفحص...' : 'اختبار الاتصال مع Resend'}</span>
              </button>
            </div>

            {connResult && (
              <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-xs font-bold text-[#4A2030]">
                {connResult}
              </div>
            )}

            {domains.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {domains.map((d) => (
                  <div key={d.name} className="p-3 rounded-2xl border border-[#F8DDE6] flex items-center justify-between">
                    <span className="font-mono font-bold" dir="ltr">{d.name}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        d.status === 'verified' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {d.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2">
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">وضع التشغيل</label>
                <select
                  value={settingsDraft.mode}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, mode: e.target.value as 'mock' | 'live' })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5"
                >
                  <option value="mock">وضع الاختبار الآمن (Mock Mode)</option>
                  <option value="live" disabled={!envSummary?.envEnabled}>
                    الوضع الحي (Live — يتطلب EMAIL_ENABLED=true)
                  </option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">بريد الردود (Reply-To)</label>
                <input
                  type="email"
                  dir="ltr"
                  value={settingsDraft.replyTo}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, replyTo: e.target.value })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-right"
                />
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">بريد تنبيهات الإدارة</label>
                <input
                  type="email"
                  dir="ltr"
                  value={settingsDraft.adminNotificationEmail}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, adminNotificationEmail: e.target.value })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-right"
                />
              </div>
            </div>
          </div>

          {/* 5 Sender Aliases */}
          <div className="bg-white p-6 rounded-3xl border border-[#F8DDE6] shadow-xs space-y-4 text-xs">
            <h3 className="font-bold text-sm text-[#2D141E]">عناوين الإرسال الرسمية لمتجر Flora Faten</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['orders', 'support', 'welcome', 'offers', 'notifications'] as EmailAliasKey[]).map((key) => (
                <div key={key}>
                  <label className="block font-bold text-[#4A2030] mb-1">عنوان {key}@</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={settingsDraft.senderAddresses[key]}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        senderAddresses: { ...settingsDraft.senderAddresses, [key]: e.target.value }
                      })
                    }
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2.5 text-right"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 8 Admin Notification Toggles & Quotas */}
          <div className="bg-white p-6 rounded-3xl border border-[#F8DDE6] shadow-xs space-y-4 text-xs">
            <h3 className="font-bold text-sm text-[#2D141E]">التحكم في إشعارات الإدارة التلقائية (8 تنبيهات)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { key: 'newOrder', label: 'طلب جديد' },
                { key: 'orderCancelled', label: 'إلغاء طلب' },
                { key: 'lowStock', label: 'انخفاض المخزون' },
                { key: 'outOfStock', label: 'نفاد المخزون' },
                { key: 'newReviewPending', label: 'تقييم بانتظار المراجعة' },
                { key: 'newSupportTicket', label: 'تذكرة دعم فني جديدة' },
                { key: 'emailSystemIssue', label: 'خطأ في نظام البريد' },
                { key: 'bounceRateSpike', label: 'ارتفاع نسبة الارتداد' }
              ].map((item) => {
                const k = item.key as keyof EmailSettings['adminNotifications'];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] cursor-pointer"
                  >
                    <span className="font-bold text-[#4A2030]">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={settingsDraft.adminNotifications[k]}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          adminNotifications: {
                            ...settingsDraft.adminNotifications,
                            [k]: e.target.checked
                          }
                        })
                      }
                      className="rounded text-[#AD647D]"
                    />
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">حد تنبيه المخزون</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={settingsDraft.lowStockThreshold}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, lowStockThreshold: Number(e.target.value) })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                />
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">الحد اليومي</label>
                <input
                  type="number"
                  min={10}
                  value={settingsDraft.dailyLimit}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, dailyLimit: Number(e.target.value) })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                />
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">الحد الشهري</label>
                <input
                  type="number"
                  min={50}
                  value={settingsDraft.monthlyLimit}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, monthlyLimit: Number(e.target.value) })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                />
              </div>
              <div>
                <label className="block font-bold text-[#4A2030] mb-1">حصة الطوارئ والطلبات</label>
                <input
                  type="number"
                  min={0}
                  value={settingsDraft.reservedCriticalQuota}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, reservedCriticalQuota: Number(e.target.value) })}
                  className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl p-2"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-6 py-2.5 rounded-xl bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Explicit Confirmation Modal: Manual Email */}
      {composeConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <h4 className="font-bold text-base text-[#2D141E]">تأكيد إرسال الرسالة اليدوية</h4>
            <p className="text-gray-600 leading-relaxed">
              هل أنت متأكد من إرسال البريد بعنوان <strong>«{composeSubject}»</strong> إلى{' '}
              <strong dir="ltr">{composeTo}</strong>؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposeConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#F8DDE6] font-bold text-gray-600 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={sendingManual}
                onClick={handleSendManualEmail}
                className="px-5 py-2 rounded-xl bg-[#AD647D] text-white font-bold cursor-pointer"
              >
                {sendingManual ? 'جاري الإرسال...' : 'تأكيد وإرسال الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal: Marketing Campaign */}
      {confirmSendCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center gap-2 text-amber-600 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>تأكيد إطلاق الحملة التسويقية</span>
            </div>
            <p className="text-gray-600 leading-relaxed">
              سيتم إرسال الحملة المعتمدة <strong>«{confirmSendCampaign.title}»</strong> للمشتركين الموافقين ضمن
              الشريحة المحددة (مع استبعاد أي مشترك غير موافق أو محظور تلقائياً).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendCampaign(null)}
                className="px-4 py-2 rounded-xl border border-[#F8DDE6] font-bold text-gray-600 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={Boolean(busyCampaignId)}
                onClick={handleExecuteCampaign}
                className="px-5 py-2 rounded-xl bg-[#AD647D] text-white font-bold cursor-pointer"
              >
                {busyCampaignId ? 'جاري التنفيذ...' : 'تأكيد الإرسال الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
