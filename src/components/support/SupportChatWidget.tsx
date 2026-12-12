import React, { useEffect, useRef, useState } from 'react';
import {
  MessageCircle,
  X,
  Send,
  Sparkles,
  LifeBuoy,
  Ticket,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertCircle,
  Clock,
  Lock,
  Phone,
  ArrowUpRight,
  Flower2,
  Image as ImageIcon,
  LogIn,
  Package as PackageIcon,
  ShoppingBag,
  Trash2
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { SupportIssueType, SupportTicket } from '../../types';
import { formatCurrencyAmount, resolveProductDiscount } from '../../lib/discountUtils';

interface SupportChatWidgetProps {
  onOpenProductById: (productId: string) => void;
  onOpenPackageById: (packageId: string) => void;
  onNavigate: (tab: string) => void;
}

interface ChatRecommendedProduct {
  id: string;
  name: string;
  nameEn?: string;
  price: number;
  salePrice?: number;
  image: string;
  stock: number;
}

interface ChatRecommendedPackage {
  id: string;
  name: string;
  nameEn?: string;
  price: number;
  originalPrice?: number;
  image: string;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  recommendedProducts?: ChatRecommendedProduct[];
  recommendedPackages?: ChatRecommendedPackage[];
  requiresLoginForOrder?: boolean;
  suggestSupportTicket?: boolean;
  isError?: boolean;
  timestamp: string;
}

const ISSUE_OPTIONS: { value: SupportIssueType; labelAr: string; labelEn: string }[] = [
  { value: 'order_issue', labelAr: 'مشكلة في الطلب', labelEn: 'Order Issue' },
  { value: 'delivery_delay', labelAr: 'تأخر التوصيل', labelEn: 'Delivery Delay' },
  { value: 'product_issue', labelAr: 'مشكلة في المنتج أو الباقة', labelEn: 'Product or Package Issue' },
  { value: 'payment_issue', labelAr: 'مشكلة في الدفع أو الفاتورة', labelEn: 'Payment / Invoice Issue' },
  { value: 'website_issue', labelAr: 'مشكلة تقنية في الموقع', labelEn: 'Website Technical Issue' },
  { value: 'other', labelAr: 'استفسار عام أو طلب خاص', labelEn: 'General Inquiry / Custom Request' }
];

function getStatusBadge(status: SupportTicket['status'], isEn: boolean) {
  switch (status) {
    case 'new':
      return {
        label: isEn ? 'New' : 'جديدة',
        cls: 'bg-rose-50 text-[#AD647D] border-rose-200'
      };
    case 'in_progress':
      return {
        label: isEn ? 'In Progress' : 'قيد المعالجة',
        cls: 'bg-amber-50 text-amber-800 border-amber-200'
      };
    case 'replied':
      return {
        label: isEn ? 'Replied' : 'تم الرد',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    case 'closed':
      return {
        label: isEn ? 'Closed' : 'مغلقة',
        cls: 'bg-gray-100 text-gray-600 border-gray-200'
      };
  }
}

export const SupportChatWidget: React.FC<SupportChatWidgetProps> = ({
  onOpenProductById,
  onOpenPackageById,
  onNavigate
}) => {
  const {
    currentUser,
    userProfile,
    orders,
    supportSettings,
    supportTickets,
    language,
    settings,
    loginWithGoogle,
    uploadSupportAttachment,
    sendCustomerTicketFollowUp
  } = useStore();

  const isEn = language === 'en';
  const [isOpen, setIsOpen] = useState(false);
  const [activeView, setActiveView] = useState<'chat' | 'ticket' | 'my_tickets'>('chat');

  // Chat state
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Ticket creation form state
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [issueType, setIssueType] = useState<SupportIssueType>('order_issue');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [ticketFormError, setTicketFormError] = useState<string | null>(null);
  const [createdTicketResult, setCreatedTicketResult] = useState<SupportTicket | null>(null);
  const [recentSessionTickets, setRecentSessionTickets] = useState<SupportTicket[]>([]);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);

  // Follow-up reply state in My Tickets view
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [followUpText, setFollowUpText] = useState('');
  const [isSendingFollowUp, setIsSendingFollowUp] = useState(false);

  // Prefill customer info from authenticated profile
  useEffect(() => {
    if (userProfile) {
      if (!customerName) setCustomerName(userProfile.displayName || '');
      if (!customerEmail) setCustomerEmail(userProfile.email || currentUser?.email || '');
      if (!customerPhone) setCustomerPhone(userProfile.phone || '');
    } else if (currentUser) {
      if (!customerName && currentUser.displayName) setCustomerName(currentUser.displayName);
      if (!customerEmail && currentUser.email) setCustomerEmail(currentUser.email);
    }
  }, [userProfile, currentUser]);

  // Auto-scroll chat
  useEffect(() => {
    if (isOpen && activeView === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSendingChat, isOpen, activeView]);

  // Visibility guard controlled by Admin Support Settings
  if (!supportSettings.showSupportButton && !supportSettings.chatbotEnabled) {
    return null;
  }

  const botTitle = isEn ? supportSettings.botNameEn : supportSettings.botName;
  const welcomeText = isEn ? supportSettings.welcomeMessageEn : supportSettings.welcomeMessage;

  const quickSuggestions = isEn
    ? [
        { label: 'Track my order', query: 'أريد تتبع طلبي ومعرفة حالة التوصيل المتوقعة' },
        { label: 'Find a bouquet', query: 'What luxury bouquets or floral boxes are currently available?' },
        { label: 'Ask about packages', query: 'What coordinated packages do you currently offer and what is inside them?' },
        { label: 'Delivery fees & policy', query: 'What are the delivery fees, cities covered, minimum order, and delivery days?' }
      ]
    : [
        { label: 'تتبع طلبي', query: 'أين وصل طلبي ومتى موعد التوصيل المتوقع؟' },
        { label: 'البحث عن منتج', query: 'ما هي أحدث باقات الورد والبوكسات المتوفرة لديكم الآن مع أسعارها؟' },
        { label: 'الاستفسار عن الباقات', query: 'ما هي الباقات المنسقة المتوفرة حالياً وماذا تحتوي؟' },
        { label: 'معرفة رسوم التوصيل', query: 'ما هي رسوم التوصيل والمدن المتاحة والحد الأدنى للطلب ومدة التجهيز؟' }
      ];

  const handleResetConversation = () => {
    setMessages([]);
    setInputText('');
  };

  const handleSignInForTracking = async () => {
    try {
      setIsLoggingIn(true);
      await loginWithGoogle();
    } catch {
      setIsOpen(false);
      onNavigate('account');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const sendChatMessage = async (textOverride?: string) => {
    const raw = (textOverride ?? inputText).trim();
    if (!raw || isSendingChat) return;

    const userTurn: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: raw,
      timestamp: new Date().toISOString()
    };

    const nextMessages = [...messages, userTurn];
    setMessages(nextMessages);
    if (!textOverride) setInputText('');
    setIsSendingChat(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentUser) {
        const idToken = await currentUser.getIdToken();
        headers.Authorization = `Bearer ${idToken}`;
      }

      const historyPayload = messages
        .filter((m) => !m.isError)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const response = await fetch('/api/support/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: raw,
          history: historyPayload,
          language
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
            (isEn
              ? 'The smart assistant is temporarily unavailable.'
              : 'تعذر الحصول على رد من المساعد الذكي حالياً.')
        );
      }

      const botTurn: ChatMessageItem = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: data.reply || '',
        recommendedProducts: Array.isArray(data.recommendedProducts) ? data.recommendedProducts : [],
        recommendedPackages: Array.isArray(data.recommendedPackages) ? data.recommendedPackages : [],
        requiresLoginForOrder: Boolean(data.requiresLoginForOrder),
        suggestSupportTicket: Boolean(data.suggestSupportTicket),
        timestamp: new Date().toISOString()
      };
      setMessages((prev) => [...prev, botTurn]);
    } catch (err: any) {
      const errTurn: ChatMessageItem = {
        id: `err_${Date.now()}`,
        role: 'model',
        text: err?.message || (isEn ? 'Unable to reach assistant.' : 'تعذر الاتصال بالمساعد الذكي.'),
        suggestSupportTicket: true,
        isError: true,
        timestamp: new Date().toISOString()
      };
      setMessages((prev) => [...prev, errTurn]);
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTicketFormError(null);
    try {
      setIsUploadingAttachment(true);
      const url = await uploadSupportAttachment(file);
      setAttachmentUrl(url);
    } catch (err: any) {
      setTicketFormError(err?.message || 'فشل رفع الصورة المرفقة.');
    } finally {
      setIsUploadingAttachment(false);
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
    }
  };

  const handleEscalateFromChat = () => {
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUserMessage && !description.trim()) {
      setDescription(lastUserMessage.text);
    }
    setActiveView('ticket');
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketFormError(null);
    setCreatedTicketResult(null);

    try {
      setIsSubmittingTicket(true);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentUser) {
        const idToken = await currentUser.getIdToken();
        headers.Authorization = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          orderNumber: orderNumber.trim() || undefined,
          issueType,
          subject,
          description,
          attachmentUrl: attachmentUrl || undefined
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.ticket) {
        throw new Error(data.error || 'تعذر إنشاء تذكرة الدعم الفني.');
      }

      const created: SupportTicket = data.ticket;
      setCreatedTicketResult(created);
      setRecentSessionTickets((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      setSubject('');
      setDescription('');
      setAttachmentUrl('');
      setOrderNumber('');
    } catch (err: any) {
      setTicketFormError(err?.message || 'حدث خطأ أثناء إرسال التذكرة.');
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const displayedTickets: SupportTicket[] = currentUser
    ? supportTickets
    : recentSessionTickets;

  const activeTicketForDetail = displayedTickets.find((t) => t.id === selectedTicketId) || null;

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicketForDetail || !followUpText.trim() || isSendingFollowUp) return;
    try {
      setIsSendingFollowUp(true);
      await sendCustomerTicketFollowUp(activeTicketForDetail.id, followUpText);
      setFollowUpText('');
    } catch (err: any) {
      alert(err?.message || 'تعذر إرسال المتابعة.');
    } finally {
      setIsSendingFollowUp(false);
    }
  };

  const whatsappNum = (settings.whatsapp || '0545672435').replace(/\D/g, '');
  const intlWhatsapp = whatsappNum.startsWith('05') ? `966${whatsappNum.slice(1)}` : whatsappNum;

  return (
    <>
      {/* Floating Support Launcher Button (Positioned cleanly above FixedBottomNav on mobile/tablet) */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => {
            setIsOpen(true);
            if (!supportSettings.chatbotEnabled && activeView === 'chat') {
              setActiveView('ticket');
            }
          }}
          aria-label={botTitle}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 lg:bottom-6 lg:right-6 z-40 min-h-[46px] bg-gradient-to-r from-[#AD647D] via-[#9E526C] to-[#AD647D] hover:from-[#964F67] hover:to-[#8C465F] text-white px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-full shadow-xl border border-[#C9A46A]/60 flex items-center gap-2 transition transform hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
        >
          <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <MessageCircle className="w-4 h-4 text-[#FFE6B3]" />
          </span>
          <span className="text-xs font-bold tracking-tight hidden sm:inline">
            {botTitle}
          </span>
          <span className="text-xs font-bold sm:hidden">
            {isEn ? 'Support' : 'المساعد الذكي'}
          </span>
        </button>
      )}

      {/* Responsive Chat & Support Panel */}
      {isOpen && (
        <div
          dir={isEn ? 'ltr' : 'rtl'}
          className="fixed inset-x-3 bottom-3 top-14 sm:inset-auto sm:bottom-20 lg:bottom-6 sm:right-6 sm:w-[430px] sm:h-[650px] sm:max-h-[84vh] z-50 bg-white rounded-3xl shadow-2xl border border-[#F8DDE6] flex flex-col overflow-hidden animate-fadeIn"
        >
          {/* Luxury Header */}
          <div className="bg-gradient-to-r from-[#AD647D] via-[#9B506A] to-[#8C465F] text-white px-4 py-3.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-[#C9A46A]/50 flex items-center justify-center shrink-0">
                  <Flower2 className="w-5 h-5 text-[#FFE6B3]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black truncate">{botTitle}</h3>
                  <p className="text-[11px] text-pink-100/90 truncate">
                    {isEn ? 'Flora Faten Boutique Care · Makkah' : 'خدمة عملاء فلورا فاتن · مكة المكرمة'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {activeView === 'chat' && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetConversation}
                    title={isEn ? 'Reset conversation' : 'إنهاء وبدء محادثة جديدة'}
                    className="w-9 h-9 rounded-xl hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={isEn ? 'Close support' : 'إغلاق نافذة الدعم'}
                  className="w-9 h-9 rounded-xl hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sub-Navigation Switcher */}
            <div className="grid grid-cols-3 gap-1.5 mt-3 bg-black/15 p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                  activeView === 'chat'
                    ? 'bg-white text-[#AD647D] shadow-xs'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isEn ? 'Assistant' : 'المحادثة'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveView('ticket')}
                className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                  activeView === 'ticket'
                    ? 'bg-white text-[#AD647D] shadow-xs'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>{isEn ? 'New Ticket' : 'تذكرة دعم'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(null);
                  setActiveView('my_tickets');
                }}
                className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer ${
                  activeView === 'my_tickets'
                    ? 'bg-white text-[#AD647D] shadow-xs'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Ticket className="w-3.5 h-3.5" />
                <span>{isEn ? 'My Tickets' : 'تذاكري'}</span>
                {displayedTickets.length > 0 && (
                  <span className="bg-[#C9A46A] text-white text-[10px] font-black px-1.5 rounded-full tabular-nums">
                    {displayedTickets.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* VIEW 1: SMART AI CHAT */}
          {activeView === 'chat' && (
            <div className="flex-1 flex flex-col min-h-0 bg-[#FFFDFD]">
              {!supportSettings.chatbotEnabled ? (
                <div className="flex-1 p-6 flex flex-col items-center justify-center text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] flex items-center justify-center">
                    <LifeBuoy className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="text-sm font-bold text-[#2D141E]">
                      {isEn ? 'AI Assistant is Temporarily Paused' : 'المساعد الذكي متوقف مؤقتاً'}
                    </h4>
                    <p className="text-xs text-gray-500 max-w-xs leading-relaxed">
                      {isEn
                        ? 'You can submit a direct support ticket or reach our customer care team on WhatsApp.'
                        : 'يمكنك إرسال تذكرة دعم فني مباشرة إلى بريد فريقنا أو التواصل الفوري عبر الواتساب.'}
                    </p>
                  </div>
                  <div className="flex flex-col w-full max-w-xs gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveView('ticket')}
                      className="min-h-[44px] py-2.5 px-4 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      {isEn ? 'Open Support Ticket' : 'فتح تذكرة دعم فني'}
                    </button>
                    <a
                      href={`https://wa.me/${intlWhatsapp}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] py-2.5 px-4 bg-white border border-[#F8DDE6] text-[#2D141E] hover:bg-[#FFF9FA] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition"
                    >
                      <Phone className="w-4 h-4 text-[#AD647D]" />
                      <span>0545672435</span>
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  {/* Scrollable Messages Area */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {/* Welcome Card */}
                    <div className="bg-gradient-to-br from-[#FFF9FA] to-white border border-[#F8DDE6] rounded-2xl p-3.5 space-y-2 shadow-2xs">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#AD647D]">
                        <Sparkles className="w-4 h-4 text-[#C9A46A]" />
                        <span>{botTitle}</span>
                      </div>
                      <p className="text-xs text-[#2D141E] leading-relaxed">{welcomeText}</p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {quickSuggestions.map((sug, i) => (
                          <button
                            key={i}
                            type="button"
                            disabled={isSendingChat}
                            onClick={() => sendChatMessage(sug.query)}
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[11px] font-bold text-[#4A2030] transition cursor-pointer disabled:opacity-50"
                          >
                            {sug.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setActiveView('ticket')}
                          className="px-3 py-1.5 rounded-xl bg-[#FFF0F4] hover:bg-[#F8DDE6] border border-[#E7A0B4]/60 text-[11px] font-bold text-[#AD647D] transition cursor-pointer"
                        >
                          {isEn ? 'Contact Support' : 'التواصل مع الدعم الفني'}
                        </button>
                      </div>
                    </div>

                    {/* Conversation Turns */}
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} space-y-2`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-[#AD647D] text-white rounded-br-md shadow-xs'
                              : msg.isError
                                ? 'bg-red-50 text-red-800 border border-red-200 rounded-bl-md'
                                : 'bg-[#FFF9FA] text-[#2D141E] border border-[#F8DDE6] rounded-bl-md shadow-2xs'
                          }`}
                        >
                          {msg.text}
                        </div>

                        {/* Recommended Real Products */}
                        {msg.recommendedProducts && msg.recommendedProducts.length > 0 && (
                          <div className="w-full grid grid-cols-1 gap-2 max-w-[92%]">
                            {msg.recommendedProducts.map((prod) => {
                              const disc = resolveProductDiscount(prod);
                              return (
                                <button
                                  key={prod.id}
                                  type="button"
                                  onClick={() => onOpenProductById(prod.id)}
                                  className="flex items-center gap-3 p-2.5 bg-white hover:bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl text-start transition shadow-2xs cursor-pointer group"
                                >
                                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-gradient-to-br from-[#FFF0F4] to-[#F8DDE6] flex items-center justify-center shrink-0">
                                    {prod.image ? (
                                      <img
                                        src={prod.image}
                                        alt={prod.name}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <ShoppingBag className="w-5 h-5 text-[#AD647D]" />
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs font-bold text-[#2D141E] truncate group-hover:text-[#AD647D] transition">
                                      {isEn && prod.nameEn ? prod.nameEn : prod.name}
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[11px] tabular-nums">
                                      <span className="font-black text-[#AD647D]">
                                        {formatCurrencyAmount(disc.currentPrice)}{' '}
                                        {isEn ? 'SAR' : 'ر.س'}
                                      </span>
                                      {disc.hasDiscount && disc.originalPrice !== null && (
                                        <>
                                          <span className="text-[10px] text-gray-400 line-through">
                                            {formatCurrencyAmount(disc.originalPrice)} {isEn ? 'SAR' : 'ر.س'}
                                          </span>
                                          <span className="text-[9px] font-bold bg-[#AD647D] text-white px-1.5 py-0.5 rounded-full">
                                            -{disc.discountPercent}%
                                          </span>
                                        </>
                                      )}
                                      <span className="text-[10px] text-gray-400">
                                        {prod.stock > 0
                                          ? isEn
                                            ? 'In stock'
                                            : 'متوفر'
                                          : isEn
                                            ? 'Out of stock'
                                            : 'نفد'}
                                      </span>
                                    </div>
                                  </div>
                                  <ArrowUpRight className="w-4 h-4 text-[#C9A46A] shrink-0" />
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Recommended Real Packages */}
                        {msg.recommendedPackages && msg.recommendedPackages.length > 0 && (
                          <div className="w-full grid grid-cols-1 gap-2 max-w-[92%]">
                            {msg.recommendedPackages.map((pkg) => (
                              <button
                                key={pkg.id}
                                type="button"
                                onClick={() => onOpenPackageById(pkg.id)}
                                className="flex items-center gap-3 p-2.5 bg-white hover:bg-[#FFF9FA] border border-[#C9A46A]/40 rounded-2xl text-start transition shadow-2xs cursor-pointer group"
                              >
                                <div className="w-12 h-12 rounded-xl overflow-hidden bg-gradient-to-br from-[#FFF9FA] to-[#F8DDE6] flex items-center justify-center shrink-0">
                                  {pkg.image ? (
                                    <img
                                      src={pkg.image}
                                      alt={pkg.name}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <PackageIcon className="w-5 h-5 text-[#C9A46A]" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs font-bold text-[#2D141E] truncate group-hover:text-[#AD647D] transition">
                                    {isEn && pkg.nameEn ? pkg.nameEn : pkg.name}
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5 text-[11px] tabular-nums">
                                    <span className="font-black text-[#AD647D]">
                                      {pkg.price} {isEn ? 'SAR' : 'ر.س'}
                                    </span>
                                    <span className="text-[10px] text-[#C9A46A] font-bold">
                                      {isEn ? 'Coordinated Package' : 'باقة منسقة'}
                                    </span>
                                  </div>
                                </div>
                                <ArrowUpRight className="w-4 h-4 text-[#C9A46A] shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Login CTA for unauthenticated order tracking */}
                        {msg.requiresLoginForOrder && !currentUser && (
                          <button
                            type="button"
                            onClick={handleSignInForTracking}
                            disabled={isLoggingIn}
                            className="py-2 px-3.5 rounded-xl bg-[#2D141E] hover:bg-[#4A2030] text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
                          >
                            <LogIn className="w-3.5 h-3.5 text-[#C9A46A]" />
                            <span>
                              {isLoggingIn
                                ? isEn
                                  ? 'Signing in...'
                                  : 'جاري تسجيل الدخول...'
                                : isEn
                                  ? 'Sign in to view your orders'
                                  : 'تسجيل الدخول لتتبع طلبك'}
                            </span>
                          </button>
                        )}

                        {/* Support Ticket Escalation CTA */}
                        {msg.suggestSupportTicket && (
                          <button
                            type="button"
                            onClick={handleEscalateFromChat}
                            className="py-2 px-3.5 rounded-xl bg-white hover:bg-[#FFF0F4] border border-[#AD647D]/40 text-[#AD647D] text-xs font-bold flex items-center gap-2 transition cursor-pointer"
                          >
                            <LifeBuoy className="w-3.5 h-3.5" />
                            <span>
                              {isEn ? 'Open Support Ticket for Team' : 'تحويل إلى تذكرة دعم فني'}
                            </span>
                          </button>
                        )}
                      </div>
                    ))}

                    {isSendingChat && (
                      <div className="flex items-start">
                        <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl px-4 py-2.5 text-xs text-[#AD647D] font-bold flex items-center gap-2">
                          <span className="w-3.5 h-3.5 border-2 border-[#AD647D] border-t-transparent rounded-full animate-spin" />
                          <span>{isEn ? 'Preparing your answer...' : 'جاري التحقق وتجهيز الرد...'}</span>
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Input Composer */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendChatMessage();
                    }}
                    className="p-3 bg-white border-t border-[#F8DDE6] shrink-0 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        placeholder={
                          isEn
                            ? 'Ask about bouquets, packages, delivery, or your order...'
                            : 'اكتب سؤالك عن المنتجات، الباقات، التوصيل أو طلبك...'
                        }
                        maxLength={2000}
                        className="flex-1 min-h-[44px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl px-3.5 text-xs text-[#2D141E] focus:outline-hidden focus:border-[#AD647D]"
                      />
                      <button
                        type="submit"
                        disabled={!inputText.trim() || isSendingChat}
                        aria-label={isEn ? 'Send' : 'إرسال'}
                        className="w-11 h-11 rounded-2xl bg-[#AD647D] hover:bg-[#8C465F] disabled:opacity-45 text-white flex items-center justify-center transition shrink-0 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-gray-400 px-1">
                      <button
                        type="button"
                        onClick={handleEscalateFromChat}
                        className="text-[#AD647D] hover:underline font-bold cursor-pointer"
                      >
                        {isEn ? 'Need human help? Create a ticket →' : 'تحتاج لموظف؟ افتح تذكرة دعم فني ←'}
                      </button>
                      <a
                        href={`https://wa.me/${intlWhatsapp}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#AD647D] font-mono"
                      >
                        0545672435
                      </a>
                    </div>
                  </form>
                </>
              )}
            </div>
          )}

          {/* VIEW 2: CREATE SUPPORT TICKET FORM */}
          {activeView === 'ticket' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#FFFDFD]">
              {createdTicketResult ? (
                <div className="bg-white border border-[#F8DDE6] rounded-2xl p-5 space-y-4 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-[#2D141E]">
                        {isEn ? 'Support Ticket Submitted' : 'تم حفظ تذكرة الدعم بنجاح'}
                      </h4>
                      <div className="text-xs font-mono font-bold text-[#AD647D] mt-0.5">
                        {createdTicketResult.ticketNumber}
                      </div>
                    </div>
                  </div>

                  {/* Honest email delivery reporting */}
                  {createdTicketResult.emailNotificationStatus === 'sent' ? (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                      {isEn
                        ? 'Your ticket details have been forwarded by email to our support team.'
                        : 'تم إرسال تفاصيل التذكرة بنجاح إلى البريد الإلكتروني لفريق دعم Flora Faten.'}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          {isEn
                            ? 'Ticket saved, but automated email notification failed'
                            : 'تم حفظ التذكرة بنجاح في لوحة الإدارة، ولكن لم يُرسل إشعار البريد التلقائي'}
                        </span>
                      </div>
                      {createdTicketResult.emailNotificationError && (
                        <p className="text-[11px] opacity-85">
                          {createdTicketResult.emailNotificationError}
                        </p>
                      )}
                      <p className="text-[11px]">
                        {isEn
                          ? 'For urgent inquiries, contact WhatsApp: 0545672435'
                          : 'للمتابعة العاجلة يمكنك مراسلتنا على واتساب المتجر: 0545672435'}
                      </p>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTicketId(createdTicketResult.id);
                        setActiveView('my_tickets');
                      }}
                      className="flex-1 min-h-[44px] py-2 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      {isEn ? 'View Ticket' : 'متابعة التذكرة'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatedTicketResult(null)}
                      className="min-h-[44px] py-2 px-4 bg-white border border-[#F8DDE6] text-[#4A2030] rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      {isEn ? 'New Ticket' : 'تذكرة جديدة'}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
                  <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-[#4A2030] leading-relaxed">
                    {isEn
                      ? 'Fill out the details below and our Flora Faten care specialists will review your request promptly.'
                      : 'املأ البيانات التالية ليتم فتح تذكرة دعم فني رسمية وإشعار فريق خدمة عملاء فلورا فاتن فوراً.'}
                  </div>

                  {ticketFormError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{ticketFormError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-[#2D141E] mb-1">
                        {isEn ? 'Full Name *' : 'الاسم الكامل *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder={isEn ? 'Your name' : 'الاسم الثلاثي'}
                        className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3 focus:outline-hidden focus:border-[#AD647D]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-[#2D141E] mb-1">
                        {isEn ? 'Mobile Phone *' : 'رقم الجوال *'}
                      </label>
                      <input
                        type="tel"
                        required
                        dir="ltr"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="05XXXXXXXX"
                        className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3 font-mono focus:outline-hidden focus:border-[#AD647D]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-[#2D141E] mb-1">
                      {isEn ? 'Email Address *' : 'البريد الإلكتروني *'}
                    </label>
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3 font-mono focus:outline-hidden focus:border-[#AD647D]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-[#2D141E] mb-1">
                        {isEn ? 'Issue Type *' : 'نوع المشكلة *'}
                      </label>
                      <select
                        value={issueType}
                        onChange={(e) => setIssueType(e.target.value as SupportIssueType)}
                        className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-2.5 focus:outline-hidden focus:border-[#AD647D]"
                      >
                        {ISSUE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {isEn ? opt.labelEn : opt.labelAr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-[#2D141E] mb-1">
                        {isEn ? 'Order Number (optional)' : 'رقم الطلب (اختياري)'}
                      </label>
                      {currentUser && orders.length > 0 ? (
                        <select
                          value={orderNumber}
                          onChange={(e) => setOrderNumber(e.target.value)}
                          className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-2.5 font-mono focus:outline-hidden focus:border-[#AD647D]"
                        >
                          <option value="">{isEn ? 'Not linked to an order' : 'غير مرتبط بطلب'}</option>
                          {orders.map((ord) => (
                            <option key={ord.id} value={ord.orderNumber}>
                              {ord.orderNumber} ({ord.total} SAR)
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          dir="ltr"
                          value={orderNumber}
                          onChange={(e) => setOrderNumber(e.target.value)}
                          placeholder="FF-2026XX-XXXX"
                          className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3 font-mono focus:outline-hidden focus:border-[#AD647D]"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-[#2D141E] mb-1">
                      {isEn ? 'Subject *' : 'عنوان المشكلة *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder={isEn ? 'Short summary of your request' : 'مثال: استفسار عن موعد توصيل باقة'}
                      className="w-full min-h-[40px] bg-white border border-[#F8DDE6] rounded-xl px-3 focus:outline-hidden focus:border-[#AD647D]"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-[#2D141E] mb-1">
                      {isEn ? 'Details *' : 'تفاصيل المشكلة *'}
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={isEn ? 'Describe your request in detail...' : 'اشرح تفاصيل المشكلة أو الطلب الخاص لمساعدتك بسرعة...'}
                      className="w-full bg-white border border-[#F8DDE6] rounded-xl p-3 focus:outline-hidden focus:border-[#AD647D]"
                    />
                  </div>

                  {/* Optional Image Attachment */}
                  <div className="p-3 rounded-2xl bg-[#FFF9FA] border border-dashed border-[#E7A0B4] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#4A2030] flex items-center gap-1.5">
                        <ImageIcon className="w-4 h-4 text-[#AD647D]" />
                        <span>{isEn ? 'Attach Image (optional)' : 'إرفاق صورة توضيحية (اختياري)'}</span>
                      </span>
                      <input
                        ref={attachmentInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleAttachmentChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isUploadingAttachment}
                        onClick={() => attachmentInputRef.current?.click()}
                        className="py-1.5 px-3 bg-white hover:bg-[#FFF0F4] border border-[#F8DDE6] text-[#AD647D] rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isUploadingAttachment
                            ? isEn
                              ? 'Uploading...'
                              : 'جاري الرفع...'
                            : isEn
                              ? 'Choose Image'
                              : 'رفع صورة'}
                        </span>
                      </button>
                    </div>

                    {attachmentUrl && (
                      <div className="flex items-center justify-between gap-2 bg-white p-2 rounded-xl border border-[#F8DDE6]">
                        <img
                          src={attachmentUrl}
                          alt="المرفق"
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover border border-pink-100"
                        />
                        <button
                          type="button"
                          onClick={() => setAttachmentUrl('')}
                          className="text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Remove' : 'إزالة'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmittingTicket || isUploadingAttachment}
                    className="w-full min-h-[44px] py-2.5 bg-[#AD647D] hover:bg-[#8C465F] disabled:opacity-50 text-white rounded-2xl font-bold shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {isSubmittingTicket
                        ? isEn
                          ? 'Submitting Ticket...'
                          : 'جاري إرسال التذكرة...'
                        : isEn
                          ? 'Submit Support Ticket'
                          : 'إرسال تذكرة الدعم الفني'}
                    </span>
                  </button>
                </form>
              )}
            </div>
          )}

          {/* VIEW 3: CUSTOMER SUPPORT TICKETS TRACKING */}
          {activeView === 'my_tickets' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FFFDFD]">
              {!currentUser && displayedTickets.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-3 bg-white rounded-2xl border border-[#F8DDE6]">
                  <Lock className="w-8 h-8 text-[#AD647D] mx-auto" />
                  <h4 className="text-sm font-bold text-[#2D141E]">
                    {isEn ? 'Sign in to view your tickets' : 'سجّل دخولك لمتابعة تذاكر الدعم'}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {isEn
                      ? 'For your privacy, previous support tickets are displayed only to the signed-in account owner.'
                      : 'لحماية خصوصيتك، تظهر التذاكر المرتبطة بحسابك فقط بعد تسجيل الدخول.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleSignInForTracking}
                    disabled={isLoggingIn}
                    className="min-h-[44px] px-5 py-2.5 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{isEn ? 'Sign in with Google' : 'تسجيل الدخول بحساب جوجل'}</span>
                  </button>
                </div>
              ) : activeTicketForDetail ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setSelectedTicketId(null)}
                    className="text-xs font-bold text-[#AD647D] hover:underline cursor-pointer"
                  >
                    {isEn ? '← Back to my tickets' : '→ العودة إلى قائمة تذاكري'}
                  </button>

                  <div className="bg-white border border-[#F8DDE6] rounded-2xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-bold text-[#AD647D]">
                          {activeTicketForDetail.ticketNumber}
                        </span>
                        <h4 className="text-sm font-bold text-[#2D141E] mt-0.5">
                          {activeTicketForDetail.subject}
                        </h4>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
                          getStatusBadge(activeTicketForDetail.status, isEn).cls
                        }`}
                      >
                        {getStatusBadge(activeTicketForDetail.status, isEn).label}
                      </span>
                    </div>

                    <p className="text-xs text-gray-600 bg-[#FFF9FA] p-3 rounded-xl border border-pink-50 whitespace-pre-wrap">
                      {activeTicketForDetail.description}
                    </p>

                    {activeTicketForDetail.attachmentUrl && (
                      <img
                        src={activeTicketForDetail.attachmentUrl}
                        alt="المرفق"
                        referrerPolicy="no-referrer"
                        className="max-h-40 rounded-xl border border-[#F8DDE6] object-contain"
                      />
                    )}

                    {/* Conversation Thread (Customer + Staff Replies ONLY — Never internalNotes) */}
                    <div className="space-y-2 pt-2 border-t border-pink-100">
                      <div className="text-[11px] font-bold text-gray-500">
                        {isEn ? 'Messages & Replies' : 'الرسائل والردود'}
                      </div>
                      {(activeTicketForDetail.messages || []).length === 0 ? (
                        <div className="text-xs text-gray-400 py-2 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Waiting for support team response.' : 'بانتظار رد فريق الدعم الفني.'}</span>
                        </div>
                      ) : (
                        (activeTicketForDetail.messages || []).map((m) => (
                          <div
                            key={m.id}
                            className={`p-3 rounded-xl text-xs space-y-1 border ${
                              m.senderRole === 'staff'
                                ? 'bg-[#FFF9FA] border-[#E7A0B4]'
                                : 'bg-gray-50 border-gray-200'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] font-bold">
                              <span className={m.senderRole === 'staff' ? 'text-[#AD647D]' : 'text-gray-700'}>
                                {m.senderRole === 'staff' ? `🌸 ${m.senderName}` : m.senderName}
                              </span>
                              <span className="text-gray-400">
                                {new Date(m.createdAt).toLocaleString(isEn ? 'en-US' : 'ar-SA', {
                                  timeZone: 'Asia/Riyadh'
                                })}
                              </span>
                            </div>
                            <p className="text-[#2D141E] whitespace-pre-wrap">{m.message}</p>
                          </div>
                        ))
                      )}
                    </div>

                    {currentUser && activeTicketForDetail.status !== 'closed' && (
                      <form onSubmit={handleSendFollowUp} className="pt-2 border-t border-pink-100 flex gap-2">
                        <input
                          type="text"
                          value={followUpText}
                          onChange={(e) => setFollowUpText(e.target.value)}
                          placeholder={isEn ? 'Add a follow-up message...' : 'أضف رسالة متابعة للفريق...'}
                          className="flex-1 min-h-[40px] bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl px-3 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!followUpText.trim() || isSendingFollowUp}
                          className="px-4 min-h-[40px] bg-[#AD647D] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isEn ? 'Send' : 'إرسال'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              ) : displayedTickets.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-3 bg-white rounded-2xl border border-[#F8DDE6]">
                  <Ticket className="w-8 h-8 text-[#C9A46A] mx-auto" />
                  <p className="text-xs text-gray-500">
                    {isEn ? 'You have no support tickets yet.' : 'لا توجد لديك تذاكر دعم فني مسجلة حالياً.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('ticket')}
                    className="min-h-[44px] px-4 py-2 bg-[#AD647D] text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {isEn ? 'Create Support Ticket' : 'فتح تذكرة جديدة'}
                  </button>
                </div>
              ) : (
                displayedTickets.map((t) => {
                  const badge = getStatusBadge(t.status, isEn);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      className="w-full text-start p-3.5 bg-white hover:bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl space-y-1.5 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#AD647D]">
                          {t.ticketNumber}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-[#2D141E] truncate">{t.subject}</div>
                      <div className="text-[10px] text-gray-400 flex items-center justify-between">
                        <span>{new Date(t.createdAt).toLocaleDateString(isEn ? 'en-US' : 'ar-SA')}</span>
                        <span>
                          {(t.messages || []).length} {isEn ? 'replies' : 'ردود'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
};
