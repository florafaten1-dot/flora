import React, { useState } from 'react';
import {
  Flower2,
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Send,
  Check,
  Truck,
  FileText,
  HelpCircle,
  ChevronDown,
  Lock,
  RotateCcw,
  Sparkles
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { pickLocalized } from '../../lib/i18nHelpers';

export const AboutView: React.FC = () => {
  const { language } = useStore();
  const isEn = language === 'en';

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 sm:space-y-12 overflow-hidden">
      <div className="text-center space-y-3">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <Flower2 className="w-8 h-8 text-[#AD647D]" />
        </div>
        <span className="text-xs font-bold text-[#C9A46A] tracking-widest uppercase">
          {isEn ? 'Our Story' : 'قصة علامتنا'}
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'About Us | Flora Faten' : 'من نحن | Flora Faten'}
        </h1>
        <p className="text-sm text-[#5D2B3D]/80 max-w-xl mx-auto leading-relaxed">
          {isEn
            ? 'Where handcrafted satin rose artistry meets timeless luxury gifting in blush pink, ivory white, and gold.'
            : 'حيث تلتقي حرفة صنع ورد الساتان الفاخر مع لمسات التنسيق الملكي باللون الوردي والأبيض'}
        </p>
      </div>

      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-6 text-sm text-[#4A2030] leading-relaxed">
        <h2 className="text-xl font-bold font-serif-lux text-[#AD647D]">
          {isEn
            ? 'Founded to craft gifts that last and memories that stay'
            : 'تأسست لتصنع هدايا تدوم وذكريات تخلد'}
        </h2>
        <p>
          {isEn ? (
            <>
              <strong>Flora Faten</strong> was born from a passion for artisanal floral craft and the belief that every bouquet carries a lasting message of love and appreciation. We specialize in <strong>handcrafted luxury satin rose bouquets</strong> in signature rose pink, ivory white, and subtle gold accents — flowers that never wilt and remain cherished keepsakes for your special occasions.
            </>
          ) : (
            <>
              انطلقت <strong>Flora Faten (فلورا فاتن)</strong> من شغف عميق بفنون الورود اليدوية، وإيمان بأن كل باقة ورد هي رسالة حب وتقدير وامتنان تُحفر في الذاكرة. تخصصنا في صياغة <strong>بوكيهات ورد الساتان الفاخرة المصنوعة يدويًا بدقة متناهية</strong> بتدرجات الوردي الملكي، الأبيض العاجي، واللمسات الذهبية الأنيقة؛ لنقدم ورودًا لا تذبل أبدًا وتبقى تذكارًا ثمينًا لأجمل مناسباتكم.
            </>
          )}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
          <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-center space-y-2">
            <span className="text-2xl">✨</span>
            <h4 className="font-bold text-xs text-[#2D141E]">
              {isEn ? 'Handcrafted Satin Roses' : 'ورد ساتان يدوي فاخر'}
            </h4>
            <p className="text-[11px] text-gray-500">
              {isEn
                ? 'Every petal is meticulously shaped by hand for a royal look that never fades.'
                : 'حياكة يدوية متقنة لكل بتلة تمنحك مظهرًا ملكيًا جذابًا لا يذبل أبدًا.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-center space-y-2">
            <span className="text-2xl">🚗</span>
            <h4 className="font-bold text-xs text-[#2D141E]">
              {isEn ? 'Makkah-Only Scheduled Delivery' : 'توصيل حصري داخل مكة'}
            </h4>
            <p className="text-[11px] text-gray-500">
              {isEn
                ? 'Scheduled delivery across all Makkah Al-Mukarramah districts within 2–5 business days.'
                : 'توصيل لباب بيتك بجميع أحياء مكة المكرمة خلال 2 إلى 5 أيام بحرص وعناية.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF9FA] border border-[#F8DDE6] text-center space-y-2">
            <span className="text-2xl">💌</span>
            <h4 className="font-bold text-xs text-[#2D141E]">
              {isEn ? 'Luxury Wax-Sealed Cards' : 'كروت إهداء مع ختم شمعي'}
            </h4>
            <p className="text-[11px] text-gray-500">
              {isEn
                ? 'Elegant printed greeting cards and surprise gifting tailored to your message.'
                : 'طباعة فاخرة بختم شمعي وتفاصيل إهداء سرية تليق بمشاعرك.'}
            </p>
          </div>
        </div>

        <h3 className="text-base font-bold text-[#AD647D] pt-4">
          {isEn ? 'Our Vision in Makkah Al-Mukarramah' : 'رؤيتنا ورسالتنا بمكة المكرمة'}
        </h3>
        <p>
          {isEn
            ? 'To be the premier boutique in Makkah Al-Mukarramah for handcrafted satin rose bouquets and keepsake gifts, offering a serene online shopping experience with Cash on Delivery so you can inspect your gift with complete peace of mind.'
            : 'أن نكون العلامة الأولى والمفضلة في مكة المكرمة لبوكيهات ورد الساتان اليدوية والهدايا التذكارية، بتقديم تجربة تسوق إلكترونية راقية وبسيطة، مع الالتزام التام بالدفع عند الاستلام بعد معاينة هديتك واستلامها بكل راحة وطمأنينة.'}
        </p>
      </div>
    </div>
  );
};

export const ContactView: React.FC = () => {
  const { settings, language } = useStore();
  const isEn = language === 'en';
  const [sent, setSent] = useState(false);
  const [formData, setFormData] = useState({ name: '', phone: '', message: '' });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSent(true);
    setTimeout(() => {
      setSent(false);
      setFormData({ name: '', phone: '', message: '' });
    }, 3000);
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 overflow-hidden">
      <div className="text-center space-y-2">
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Contact Us | Flora Faten' : 'اتصل بنا | تواصل مع فلورا فاتن'}
        </h1>
        <p className="text-xs text-gray-500">
          {isEn
            ? 'Our team is delighted to help with inquiries and custom arrangements in Makkah Al-Mukarramah.'
            : 'فريق خدمة العملاء متواجد لمساعدتك والإجابة على استفساراتك وتنسيق طلباتك الخاصة بمكة المكرمة'}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 space-y-6 shadow-xs">
          <h3 className="font-bold text-base text-[#AD647D]">
            {isEn ? 'Direct Contact Details' : 'معلومات التواصل المباشر'}
          </h3>

          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#FFF9FA]">
              <Phone className="w-5 h-5 text-[#AD647D]" />
              <div>
                <span className="text-gray-400 block text-[10px]">
                  {isEn ? 'Phone / Mobile:' : 'الهاتف / الجوال:'}
                </span>
                <span className="font-bold font-mono text-sm" dir="ltr">{settings.phone}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#FFF9FA]">
              <Mail className="w-5 h-5 text-[#AD647D]" />
              <div>
                <span className="text-gray-400 block text-[10px]">
                  {isEn ? 'Email Address:' : 'البريد الإلكتروني:'}
                </span>
                <span className="font-bold">{settings.email}</span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FFF9FA]">
              <MapPin className="w-5 h-5 text-[#AD647D] shrink-0 mt-0.5" />
              <div>
                <span className="text-gray-400 block text-[10px]">
                  {isEn ? 'Location & Delivery Scope:' : 'المقر الرئيسي والتوصيل:'}
                </span>
                <span className="font-bold leading-relaxed">
                  {pickLocalized(language, settings.address, isEn ? 'Makkah Al-Mukarramah, Saudi Arabia' : undefined)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-2xl bg-emerald-50 text-emerald-800">
              <Clock className="w-5 h-5 text-emerald-600" />
              <div>
                <span className="block text-[10px]">
                  {isEn ? 'Order & Support Hours:' : 'أوقات استقبال الطلبات والرد:'}
                </span>
                <span className="font-bold">
                  {isEn ? 'Daily from 9:00 AM to 11:30 PM' : 'يوميًا من 9:00 صباحاً حتى 11:30 مساءً'}
                </span>
              </div>
            </div>
          </div>

          <a
            href={`https://wa.me/${settings.whatsapp.replace(/[^0-9]/g, '')}`}
            target="_blank"
            rel="noreferrer"
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm"
          >
            <Phone className="w-4 h-4" />
            <span>{isEn ? 'Start WhatsApp Chat' : 'محادثة واتساب فورية مباشرة'}</span>
          </a>
        </div>

        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 shadow-xs">
          <h3 className="font-bold text-base text-[#AD647D] mb-4">
            {isEn ? 'Send Us Your Inquiry or Custom Request' : 'أرسل لنا استفسارك أو طلبك المخصص'}
          </h3>

          {sent ? (
            <div className="p-8 text-center space-y-3 bg-emerald-50 rounded-2xl text-emerald-800">
              <Check className="w-10 h-10 text-emerald-600 mx-auto" />
              <h4 className="font-bold text-sm">
                {isEn ? 'Message received successfully!' : 'تم استلام رسالتك بنجاح!'}
              </h4>
              <p className="text-xs">
                {isEn
                  ? 'The Flora Faten team will get back to you shortly.'
                  : 'سيتواصل معك فريق فلورا فاتن في أقرب وقت.'}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1 text-gray-700">{isEn ? 'Your Name' : 'الاسم الكريم'}</label>
                <input
                  type="text"
                  required
                  placeholder={isEn ? 'Full name' : 'اسمك'}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 focus:border-[#E7A0B4]"
                />
              </div>

              <div>
                <label className="block font-bold mb-1 text-gray-700">
                  {isEn ? 'Mobile Number (Makkah)' : 'رقم الجوال (داخل مكة المكرمة)'}
                </label>
                <input
                  type="tel"
                  required
                  placeholder="05XXXXXXXX"
                  dir="ltr"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className={`w-full border border-[#F8DDE6] rounded-xl p-2.5 ${isEn ? 'text-left' : 'text-right'} focus:border-[#E7A0B4]`}
                />
              </div>

              <div>
                <label className="block font-bold mb-1 text-gray-700">
                  {isEn ? 'Message or Arrangement Idea' : 'نص الرسالة أو فكرة التنسيق المطلوب'}
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder={isEn ? 'Tell us about your bouquet idea or question...' : 'اكتب تفاصيل طلبك أو استفسارك...'}
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  className="w-full border border-[#F8DDE6] rounded-xl p-2.5 focus:border-[#E7A0B4] resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold rounded-2xl shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{isEn ? 'Send Message' : 'إرسال الرسالة'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export const FAQView: React.FC = () => {
  const { language, settings } = useStore();
  const isEn = language === 'en';
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const minOrder = settings.minOrderAmount ?? 20;
  const deliveryFee = settings.deliveryFeeDefault ?? 20;
  const freeThreshold = settings.freeDeliveryThreshold ?? 300;

  const faqs = isEn
    ? [
        {
          q: 'What makes satin rose bouquets different from fresh flowers?',
          a: 'Flora Faten satin rose bouquets are handcrafted with care from luxurious satin ribbons. They never wilt, require no water or maintenance, and remain beautiful keepsakes for years.'
        },
        {
          q: 'Where do you deliver?',
          a: 'Delivery is available exclusively within Makkah Al-Mukarramah districts (Al-Hamra, Al-Awali, Al-Shawqiyah, Al-Rusaifah, Al-Zahir, Al-Sharaye, Al-Nawariyah, Central Area, and more). We do not ship outside Makkah.'
        },
        {
          q: 'How long does preparation and delivery take?',
          a: 'All orders are handcrafted to order with scheduled delivery within 2–5 business days. Same-day delivery is not available. You can pick your preferred date and time slot at checkout.'
        },
        {
          q: 'What payment methods are accepted?',
          a: 'We currently accept Cash on Delivery (COD) only. You may inspect your bouquet upon arrival in Makkah before paying cash to our courier.'
        },
        {
          q: 'Can I send a bouquet as a surprise gift?',
          a: 'Yes! Enable "Gift for someone else" at checkout, add recipient details, include a custom greeting card message, and toggle the surprise option to keep sender details private until delivery.'
        },
        {
          q: 'How do I track my order?',
          a: 'Open the Track Order page and enter your full order number (e.g., FF-2026-XXXX) together with the full mobile number registered at checkout.'
        },
        {
          q: 'What are the minimum order amount and delivery fees?',
          a: `Minimum order value is ${minOrder} SAR. Standard delivery inside Makkah is ${deliveryFee} SAR (varies slightly by zone), and delivery is free on eligible orders of ${freeThreshold} SAR or more. Store pickup from Al-Hamra district in Makkah is also available with no delivery fee; your order is ready within 2–5 days and you pay on pickup.`
        }
      ]
    : [
        {
          q: 'ما الذي يميّز بوكيهات ورد الساتان عن الورد الطبيعي؟',
          a: 'بوكيهات ورد الساتان من Flora Faten مصنوعة يدويًا بعناية فائقة من أجود أنواع أشرطة الساتان اللامعة والمخملية. ميزتها الكبرى أنها ورود تذكارية دائمة لا تذبل، لا تحتاج إلى ماء أو رعاية خاصة، وتحتفظ برونقها وجمالها لسنوات طويلة كذكرى حية لمناسبتك الاستثنائية.'
        },
        {
          q: 'ما هي مناطق التوصيل المتاحة لديكم؟',
          a: 'خدمة التوصيل متاحة حصرياً داخل أحياء وضواحي مكة المكرمة (مثل حي الحمراء، العوالي، الشوقية، بطحاء قريش، الشرائع، الزاهر، النوارية، والمنطقة المركزية). لا نقوم بالتوصيل خارج مكة المكرمة لضمان أعلى معايير الجودة والتسليم المباشر والمضمون.'
        },
        {
          q: 'كم يستغرق تجهيز وتوصيل الطلب؟',
          a: 'نظرًا لأن بوكيهات الساتان تُصنع يدويًا وتُنسق بحرفية لكل عميل على حدة، يتم التجهيز والتوصيل المجدول خلال من يومين إلى 5 أيام عمل من تاريخ الطلب (لا يوجد توصيل في نفس اليوم). يمكنك اختيار التاريخ والفترة الزمنية المناسبة لك عند صفحة إتمام الطلب.'
        },
        {
          q: 'ما هي طرق الدفع المعتمدة لدى متجر فلورا فاتن؟',
          a: 'طريقة الدفع المعتمدة حاليًا هي "الدفع عند الاستلام فقط" (Cash on Delivery). يتيح لك ذلك فحص الباقة ومعاينتها عند وصول المندوب لباب بيتك في مكة، ثم السداد نقدًا للمندوب.'
        },
        {
          q: 'هل يمكنني إرسال الباقة كهدية ومفاجأة لشخص آخر؟',
          a: 'نعم بالتأكيد! يمكنك اختيار خيار "إهداء لشخص آخر"، وتحديد اسم المستلم ورقمه وعنوانه في مكة، مع إمكانية كتابة رسالة كرت إهداء فاخرة مطبوعة بختم شمعي مميز. كما يمكنك اختيار ميزة "مفاجأة المستلم" لعدم إخباره بالتفاصيل قبل وصول المندوب.'
        },
        {
          q: 'كيف يمكنني تتبع حالة طلبي؟',
          a: 'بمجرد إتمام طلبك، ستحصل على رقم طلب خاص (مثل FF-2026-XXXX). يمكنك التوجه لصفحة "تتبع الطلب" في المتجر وإدخال رقم الطلب ورقم جوالك الكامل لمعرفة حالة الطلب وتحديثات التجهيز والتوصيل لحظة بلحظة.'
        },
        {
          q: 'ما هو الحد الأدنى للطلب ورسوم التوصيل؟',
          a: `الحد الأدنى للطلب في المتجر هو ${minOrder} ريال سعودي. رسوم التوصيل الافتراضية ${deliveryFee} ريال (وقد تختلف قليلاً حسب الحي داخل مكة المكرمة)، ويكون التوصيل مجانيًا تمامًا للطلبات التي تبلغ قيمتها ${freeThreshold} ريال سعودي أو أكثر. ويتوفر أيضًا الاستلام من المتجر في حي الحمراء بمكة المكرمة دون أي رسوم توصيل، ويُجهَّز الطلب خلال 2–5 أيام والدفع عند الاستلام.`
        }
      ];

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 overflow-hidden">
      <div className="text-center space-y-3">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <HelpCircle className="w-8 h-8 text-[#AD647D]" />
        </div>
        <span className="text-xs font-bold text-[#C9A46A] tracking-widest uppercase">
          {isEn ? 'Help Center' : 'مركز المساعدة'}
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Frequently Asked Questions | Flora Faten' : 'الأسئلة الشائعة | Flora Faten'}
        </h1>
        <p className="text-sm text-[#5D2B3D]/80 max-w-xl mx-auto leading-relaxed">
          {isEn
            ? 'Clear answers about satin rose bouquets, scheduled delivery inside Makkah, and Cash on Delivery.'
            : 'إجابات وافية وشاملة حول بوكيهات ورد الساتان، الشحن بمكة المكرمة، والدفع عند الاستلام'}
        </p>
      </div>

      <div className="space-y-4">
        {faqs.map((faq, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div key={idx} className="bg-white rounded-2xl border border-[#F8DDE6] overflow-hidden transition shadow-2xs">
              <button
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className={`w-full p-4 sm:p-5 ${isEn ? 'text-left' : 'text-right'} flex items-center justify-between gap-4 hover:bg-[#FFF9FA] transition cursor-pointer`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#FFF0F4] text-[#AD647D] flex items-center justify-center text-xs font-bold shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-bold text-xs sm:text-sm text-[#2D141E] leading-relaxed">{faq.q}</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#AD647D] transition-transform duration-200 shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-[#5D2B3D] leading-relaxed border-t border-[#F8DDE6]/50 bg-[#FFFDFD]">
                  <p>{faq.a}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const PrivacyPolicyView: React.FC = () => {
  const { language } = useStore();
  const isEn = language === 'en';

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 overflow-hidden">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <Lock className="w-8 h-8 text-[#AD647D]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Privacy Policy & Data Protection' : 'سياسة الخصوصية وأمان البيانات'}
        </h1>
        <p className="text-xs text-gray-500">
          {isEn
            ? 'Protecting your personal data in accordance with Saudi Arabia Personal Data Protection standards'
            : 'حماية بياناتكم الشخصية هي أولويتنا القصوى وفق نظام حماية البيانات الشخصية بالمملكة العربية السعودية'}
        </p>
      </div>

      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-6 text-xs sm:text-sm text-[#4A2030] leading-relaxed">
        <section className="space-y-2">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            {isEn ? '1. Data We Collect' : '1. البيانات التي نجمعها'}
          </h3>
          <p>
            {isEn
              ? 'For order fulfillment, we collect the minimum information necessary to craft and deliver your bouquet inside Makkah Al-Mukarramah:'
              : 'عند تنفيذ الطلب، نلتزم بالحد الأدنى من البيانات اللازمة لتجهيز باقتك وتوصيلها إلى عنوانك داخل مدينة مكة المكرمة:'}
          </p>
          <ul className={`list-disc list-inside space-y-1 text-gray-600 ${isEn ? 'pl-2' : 'pr-2'}`}>
            <li>{isEn ? 'Name and mobile number to coordinate delivery.' : 'الاسم ورقم الجوال للتواصل وتنسيق التسليم.'}</li>
            <li>{isEn ? 'Optional email for digital invoices and Google Customer Reviews.' : 'البريد الإلكتروني الاختياري للفواتير الإلكترونية وآراء العملاء عبر Google.'}</li>
            <li>{isEn ? 'Delivery district and address inside Makkah Al-Mukarramah.' : 'عنوان التوصيل (الحي والشارع في مكة المكرمة).'}</li>
            <li>{isEn ? 'Recipient details and greeting card note when sending as a gift.' : 'بيانات المستلم وعبارة كرت الإهداء في حال اختيار إرسال الطلب كهدية.'}</li>
          </ul>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <Lock className="w-4 h-4" />
            {isEn ? '2. Purpose of Data Use' : '2. الغرض من استخدام البيانات'}
          </h3>
          <p>{isEn ? 'Your order information is used for:' : 'تُستخدم بيانات طلبك للأغراض التشغيلية التالية:'}</p>
          <ul className={`list-disc list-inside space-y-1 text-gray-600 ${isEn ? 'pl-2' : 'pr-2'}`}>
            <li>{isEn ? 'Handcrafting and preparing your satin rose bouquet and add-ons.' : 'حياكة وتجهيز باقة ورد الساتان والملحقات المطلوبة.'}</li>
            <li>{isEn ? 'Coordinating scheduled delivery with our Makkah courier.' : 'تنسيق موعد وموقع التوصيل مع مندوب التوصيل المعتمد داخل مكة.'}</li>
            <li>{isEn ? 'Sending order status updates via WhatsApp or email (if opted in).' : 'إرسال إشعارات حالة الطلب عبر واتساب أو البريد الإلكتروني.'}</li>
          </ul>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            {isEn ? '3. No Unauthorized Sharing' : '3. عدم مشاركة البيانات دون تصريح'}
          </h3>
          <p>
            {isEn
              ? 'We do not sell or rent customer data. We share information only with relevant service providers for the purposes described in this policy, including the Google Customer Reviews program below. Personal customer data is never sent to AI translation services.'
              : 'لا نبيع أو نؤجر بيانات العملاء. نشارك البيانات مع مزوّدي الخدمات المعنيين بالأغراض الموضحة في هذه السياسة، بما في ذلك برنامج آراء العملاء عبر Google الموضح أدناه. لا يتم إرسال البيانات الشخصية للعملاء إلى خدمات الترجمة بالذكاء الاصطناعي، ولا يتم تزويد المندوب إلا بالبيانات اللازمة للتسليم.'}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            {isEn ? '4. Public website analytics' : '4. تحليلات زيارات المتجر'}
          </h3>
          <p>{isEn
            ? 'We use Vercel Web Analytics to count visits to selected public catalog pages and improve the store. The service does not rely on cookies. Our integration excludes account, order tracking and administration routes, URL query parameters and fragments, and does not send customer or order details as analytics events.'
            : 'نستخدم Vercel Web Analytics لقياس زيارات صفحات العرض العامة المختارة وتحسين المتجر. لا تعتمد الخدمة على ملفات تعريف الارتباط. يستبعد الربط صفحات الحسابات وتتبع الطلبات والإدارة، والروابط ذات معاملات البحث أو المعرّفات بعد علامة #، ولا يرسل بيانات العملاء أو الطلبات كأحداث تحليلات.'}</p>
          <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">{isEn ? 'Vercel analytics privacy information' : 'معلومات خصوصية تحليلات Vercel'}</a>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D]">
            {isEn ? '5. Google Customer Reviews' : '5. آراء العملاء عبر Google'}
          </h3>
          <p>{isEn
            ? 'On order confirmation, we use Google Customer Reviews to offer an optional survey about your shopping experience. When an email is provided, Google may receive your order ID, email, delivery country, and estimated delivery date to offer the survey. We do not include your name, phone number, street address, gift message or payment information in this integration. You can decline the survey without affecting your order; Google may send the survey after the expected delivery date only when you opt in.'
            : 'نستخدم برنامج آراء العملاء عبر Google في شاشة تأكيد الطلب لإتاحة استبيان اختياري عن تجربة الشراء. عند تقديم بريد إلكتروني، قد تتلقى Google معرّف الطلب وبريدك الإلكتروني وبلد التوصيل وتاريخ التسليم المتوقع لعرض دعوة الاستبيان. لا يتضمن هذا الربط اسمك أو رقم جوالك أو عنوانك التفصيلي أو رسالة الإهداء أو معلومات الدفع. يمكنك رفض الاستبيان دون التأثير على طلبك؛ وقد ترسل Google الاستبيان بعد موعد التسليم المتوقع إذا وافقت على تلقيه.'}</p>
          <p>{isEn
            ? 'Google and other third parties may place or read cookies, use web beacons or similar technologies in connection with the program. You can manage, block or delete cookies in your browser settings; blocking them may prevent the invitation from appearing. Google processes information in accordance with its privacy policy.'
            : 'قد تضع Google وأطراف ثالثة ملفات تعريف الارتباط أو تقرؤها، وقد تستخدم إشارات الويب وتقنيات مشابهة ضمن البرنامج. يمكنك إدارة ملفات تعريف الارتباط أو حظرها أو حذفها من إعدادات متصفحك، وقد يؤدي حظرها إلى عدم ظهور الدعوة. تتعامل Google مع المعلومات وفق سياسة الخصوصية الخاصة بها.'}</p>
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">{isEn ? 'Google Privacy Policy' : 'سياسة خصوصية Google'}</a>
          {' • '}
          <a href="https://policies.google.com/technologies/cookies" target="_blank" rel="noopener noreferrer" className="underline text-[#AD647D]">{isEn ? 'About Google cookies' : 'ملفات تعريف الارتباط لدى Google'}</a>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <FileText className="w-4 h-4" />
            {isEn ? '6. Your Rights' : '6. حقوقك القانونية'}
          </h3>
          <p>
            {isEn
              ? 'You may request to review, update, or delete your personal information after order completion by contacting our customer care team.'
              : 'يحق لك في أي وقت مراجعة بياناتك، تصحيحها، أو طلب حذف سجلك لدينا بعد اكتمال تنفيذ طلبك وتسليمه، وذلك عبر التواصل المباشر مع خدمة عملائنا.'}
          </p>
        </section>
      </div>
    </div>
  );
};

export const TermsView: React.FC = () => {
  const { language } = useStore();
  const isEn = language === 'en';

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 overflow-hidden">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <FileText className="w-8 h-8 text-[#AD647D]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Terms & Conditions' : 'الشروط والأحكام'}
        </h1>
        <p className="text-xs text-gray-500">
          {isEn ? 'Terms of use and ordering at Flora Faten' : 'اتفاقية الاستخدام والطلب من متجر Flora Faten | فلورا فاتن'}
        </p>
      </div>

      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-6 text-xs sm:text-sm text-[#4A2030] leading-relaxed">
        <section className="space-y-2">
          <h3 className="font-bold text-sm text-[#AD647D]">
            {isEn ? '1. Service Scope & Delivery Area' : '1. نطاق الخدمة ومنطقة التوصيل'}
          </h3>
          <p>
            {isEn ? (
              <>
                Flora Faten provides sales and scheduled delivery exclusively within <strong>Makkah Al-Mukarramah</strong> districts. Orders addressed outside Makkah are not accepted.
              </>
            ) : (
              <>
                يقدم متجر Flora Faten خدمات البيع والتوصيل المجدول لبوكيهات ورد الساتان اليدوية والهدايا حصريًا داخل حدود وأحياء <strong>مكة المكرمة</strong> فقط. لا نقبل ولا نقوم بتنفيذ أي طلبات ذات عناوين تقع خارج نطاق مكة المكرمة.
              </>
            )}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D]">
            {isEn ? '2. Handcrafted Product Nature' : '2. طبيعة المنتجات المصنوعة يدويًا'}
          </h3>
          <p>
            {isEn
              ? 'Each satin rose bouquet is handcrafted individually. Slight artisanal variations in ribbon arrangement are natural and give every bouquet its unique luxury charm.'
              : 'جميع بوكيهات ورد الساتان تُصنع يدويًا باحترافية كاملة. ونظرًا للطبيعة الحرفية لكل قطعة، قد توجد فروقات دقيقة وطبيعية جداً في تنسيق الورود والشرائط مما يمنح كل باقة طابعها الفريد والمميز.'}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D]">
            {isEn ? '3. Pricing & Payment Policy' : '3. الأسعار وسياسة الدفع'}
          </h3>
          <p>{isEn ? '• All prices are listed in Saudi Riyals (SAR) and include 15% VAT.' : '• جميع الأسعار المعروضة في المتجر بالريال السعودي (SAR) وتشمل ضريبة القيمة المضافة القانونية.'}</p>
          <p>{isEn ? '• Product prices and delivery fees are locked server-side at order confirmation.' : '• يتم تثبيت وحفظ سعر المنتج ورسوم التوصيل وقت إنشاء الطلب، ولا يتأثر الطلب بأي تعديل لاحق للأسعار.'}</p>
          <p>{isEn ? '• Cash on Delivery (COD) is the sole accepted payment method.' : '• طريقة الدفع الوحيدة المعتمدة هي "الدفع عند الاستلام" (نقدًا مع المندوب).'}</p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D]">
            {isEn ? '4. Cancellations & Edits' : '4. إلغاء وتعديل الطلبات'}
          </h3>
          <p>
            {isEn
              ? 'Customers may request changes or cancellation within 2 hours of order placement before handcrafting begins.'
              : 'يمكن للعميل طلب تعديل أو إلغاء الطلب خلال أول ساعتين من إرساله وقبل بدء فريق العمل في تفصيل وقص شرائط الساتان الخاصة بالباقة. بعد بدء التنفيذ الفعلي، يخضع الإلغاء لسياسة الاسترجاع الخاصة بالمنتجات المصنعة حسب الطلب.'}
          </p>
        </section>
      </div>
    </div>
  );
};

export const DeliveryReturnPolicyView: React.FC = () => {
  const { language, settings } = useStore();
  const isEn = language === 'en';
  const freeThreshold = settings.freeDeliveryThreshold ?? 120;
  const minOrder = settings.minOrderAmount ?? 0;
  const deliveryFee = settings.deliveryFeeDefault ?? 20;

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8 overflow-hidden">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <Truck className="w-8 h-8 text-[#AD647D]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Delivery, Return & Exchange Policy' : 'سياسة التوصيل والاسترجاع والاستبدال'}
        </h1>
        <p className="text-xs text-gray-500">
          {isEn
            ? 'Delivery, return and exchange terms at Flora Faten'
            : 'شروط التوصيل والاسترجاع والاستبدال في متجر فلورا فاتن'}
        </p>
      </div>

      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-6 text-xs sm:text-sm text-[#4A2030] leading-relaxed">
        <section className="space-y-2">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <Truck className="w-4 h-4" />
            {isEn ? '1. Delivery Terms (Makkah Al-Mukarramah Only)' : '1. شروط ومواعيد التوصيل (مكة المكرمة فقط)'}
          </h3>
          <p>
            {isEn
              ? '• Delivery is restricted exclusively to Makkah Al-Mukarramah districts (Al-Hamra, Al-Awali, Al-Shawqiyah, Al-Rusaifah, Al-Zahir, Al-Sharaye, Al-Nawariyah, and surrounding areas).'
              : '• تقتصر خدمات التوصيل حصريًا على أحياء مكة المكرمة (حي الحمراء، العوالي، الشوقية، الرصيفة، الزاهر، الشرائع، النوارية، وكافة الأحياء المتاحة في خيارات الشحن).'}
          </p>
          <p>
            {isEn ? (
              <>• All orders are scheduled within <strong>2–5 business days</strong> (no same-day delivery) so every satin rose bouquet is crafted to luxury standards.</>
            ) : (
              <>• يتم تجهيز وتوصيل كافة الطلبات مجدولاً خلال من <strong>يومين إلى 5 أيام عمل</strong> (لا يوجد توصيل في نفس اليوم) لضمان حياكة ورد الساتان يدويًا بأعلى مستويات الجودة والإتقان.</>
            )}
          </p>
          <p>
            {isEn
              ? `• Minimum order: ${minOrder} SAR • Standard delivery fee: ${deliveryFee} SAR • Free delivery on orders of ${freeThreshold} SAR or more. • Store pickup in Al-Hamra, Makkah: no delivery fee, ready in 2–5 days, pay on pickup.`
              : `• الحد الأدنى للطلب: ${minOrder} ر.س • رسوم التوصيل الافتراضية: ${deliveryFee} ر.س • التوصيل مجاني بالكامل لأي طلب بقيمة ${freeThreshold} ريال سعودي أو أكثر داخل مكة المكرمة. • الاستلام من المتجر بحي الحمراء في مكة المكرمة دون رسوم توصيل، ويُجهَّز الطلب خلال 2–5 أيام والدفع عند الاستلام.`}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <RotateCcw className="w-4 h-4" />
            {isEn ? '2. Return & Exchange Policy' : '2. سياسة الاستبدال والاسترجاع'}
          </h3>
          <p>
            {isEn
              ? '• Return period: returns are accepted within 3 days of receiving the order.'
              : '• مدة الاسترجاع: يُقبل الاسترجاع خلال 3 أيام من تاريخ استلام الطلب.'}
          </p>
          <p>
            {isEn
              ? '• A damaged product cannot be returned.'
              : '• المنتج التالف لا يُسترجع.'}
          </p>
          <p>
            {isEn
              ? '• If the product differs from the order, the customer bears the delivery fees.'
              : '• لو كان المنتج مختلفًا عن الطلب، يتحمل العميل رسوم التوصيل.'}
          </p>
          <p>
            {isEn
              ? '• The customer chooses either a refund of the amount or an exchange.'
              : '• يختار العميل إما استلام المبلغ أو التبديل.'}
          </p>
          <p>
            {isEn
              ? '• Custom orders (made to the customer\'s own design) are not returnable.'
              : '• الطلبات الخاصة (المصنوعة بتصميم العميل نفسه) غير قابلة للاسترجاع.'}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-pink-50">
          <h3 className="font-bold text-sm text-[#AD647D] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            {isEn ? '3. Inspection Before Payment' : '3. معاينة الطلب قبل السداد'}
          </h3>
          <p>
            {isEn
              ? 'With Cash on Delivery (COD) as our sole payment method, you can inspect your bouquet in person before paying our courier.'
              : 'اعتماد المتجر لطريقة "الدفع عند الاستلام فقط" يمنح عملائنا الثقة الكاملة لمعاينة شكل الباقة والتأكد من مطابقتها لكافة رغباتهم وتفاصيل طلبهم قبل دفع المبلغ للمندوب.'}
          </p>
        </section>
      </div>
    </div>
  );
};

export const PolicyView: React.FC = () => {
  return <DeliveryReturnPolicyView />;
};

export const CustomOrderView: React.FC = () => {
  const { language, currentUser, uploadSupportAttachment } = useStore();
  const isEn = language === 'en';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const handleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      setBusy(true);
      setAttachmentUrl(await uploadSupportAttachment(file));
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Image upload failed.' : 'فشل رفع الصورة.'));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) { setError(isEn ? 'Please enter your name.' : 'يرجى إدخال الاسم.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(isEn ? 'Please enter a valid email so we can reply with the price.' : 'يرجى إدخال بريد إلكتروني صحيح حتى نرد عليك بالسعر.'); return; }
    if (description.trim().length < 5) { setError(isEn ? 'Please describe your custom order.' : 'يرجى وصف طلبك الخاص.'); return; }
    try {
      setBusy(true);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentUser) {
        try { headers.Authorization = `Bearer ${await currentUser.getIdToken()}`; } catch {}
      }
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName: name.trim(),
          customerEmail: email.trim(),
          customerPhone: phone.trim(),
          issueType: 'other',
          subject: `طلب خاص: ${description.trim().slice(0, 80)}`,
          description: `طلب خاص من العميلة:\n${description.trim()}\n\nيرجى الرد على بريد العميلة بسعر الطلب. ملاحظة: الطلبات الخاصة غير قابلة للاسترجاع.`,
          attachmentUrl: attachmentUrl || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || (isEn ? 'Could not send your request.' : 'تعذر إرسال طلبك الخاص.'));
      setDone(data.ticket?.ticketNumber || '');
      setDescription('');
      setAttachmentUrl('');
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Could not send your request.' : 'تعذر إرسال طلبك الخاص.'));
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]';

  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-6 overflow-hidden">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <Sparkles className="w-8 h-8 text-[#AD647D]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Custom Orders' : 'الطلبات الخاصة'}
        </h1>
        <p className="text-xs text-gray-500 leading-relaxed">
          {isEn
            ? 'Design your own order: describe what you imagine (colors, size, occasion) and we will reply to your email with the price. Custom orders are not returnable.'
            : 'صممي طلبك بنفسك: صفي ما تتخيلينه (الألوان، الحجم، المناسبة) وسنرد على بريدك بسعر الطلب. الطلبات الخاصة غير قابلة للاسترجاع.'}
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-4 text-xs">
        {done !== null && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 font-bold">
            {isEn
              ? `Your custom order request has been sent${done ? ` (${done})` : ''}. We will reply to your email with the price.`
              : `وصلنا طلبك الخاص${done ? ` (${done})` : ''}، وسنرد على بريدك الإلكتروني بسعر الطلب.`}
          </div>
        )}
        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 font-bold">{error}</div>
        )}
        <div>
          <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Name' : 'الاسم'}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className={inputCls} placeholder={isEn ? 'Your name' : 'اسمك'} />
        </div>
        <div>
          <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Mobile' : 'رقم الجوال'}</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" maxLength={30} className={inputCls} placeholder="05XXXXXXXX" />
        </div>
        <div>
          <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Email (we reply with the price)' : 'البريد الإلكتروني (نرد عليه بالسعر)'}</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" maxLength={200} className={inputCls} placeholder="name@example.com" />
        </div>
        <div>
          <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Describe your custom order' : 'وصف طلبك الخاص'}</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={4000} className={inputCls}
            placeholder={isEn ? 'e.g. A pink and white bouquet, 15 roses, for a graduation…' : 'مثال: باقة وردي وأبيض، 15 وردة، لمناسبة تخرج…'} />
        </div>
        <div>
          <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Inspiration photo (optional)' : 'صورة للتصميم الذي يعجبك (اختياري)'}</label>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImage} className="text-xs" />
          {attachmentUrl && <img src={attachmentUrl} alt="" className="mt-2 w-24 h-24 object-cover rounded-xl border border-[#F8DDE6]" />}
        </div>
        <button type="submit" disabled={busy} className="w-full py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-2">
          <Send className="w-4 h-4" />
          <span>{busy ? (isEn ? 'Sending…' : 'جاري الإرسال…') : (isEn ? 'Send custom order request' : 'إرسال الطلب الخاص')}</span>
        </button>
      </form>
    </div>
  );
};

export const SupportView: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { language, currentUser, userProfile } = useStore();
  const isEn = language === 'en';
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketNumber, setTicketNumber] = useState<string | null>(null);
  const inputCls = 'w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentUser) { setError(isEn ? 'Please sign in first.' : 'سجّل دخولك أولًا.'); return; }
    if (subject.trim().length < 2) { setError(isEn ? 'Please write a subject.' : 'يرجى كتابة عنوان الرسالة.'); return; }
    if (message.trim().length < 5) { setError(isEn ? 'Please write your message.' : 'يرجى كتابة رسالتك.'); return; }
    try {
      setBusy(true);
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          customerName: userProfile?.displayName || currentUser.displayName || 'عميلة فلورا فاتن',
          customerEmail: userProfile?.email || currentUser.email || '',
          customerPhone: userProfile?.phone || '0545672435',
          issueType: 'other',
          subject: subject.trim(),
          description: message.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || (isEn ? 'Could not open the ticket.' : 'تعذر فتح التذكرة.'));
      setTicketNumber(data.ticket?.ticketNumber || '');
      setSubject('');
      setMessage('');
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Could not open the ticket.' : 'تعذر فتح التذكرة.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-6 overflow-hidden">
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
          <HelpCircle className="w-8 h-8 text-[#AD647D]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {isEn ? 'Contact Technical Support' : 'تواصل مع الدعم الفني'}
        </h1>
        <p className="text-xs text-gray-500 leading-relaxed">
          {isEn
            ? 'Send your message and a ticket opens automatically with its own number; the conversation continues inside the store.'
            : 'أرسلي رسالتك وتُفتح لك تذكرة تلقائيًا برقم خاص بها، وتستمر المحادثة داخل المتجر.'}
        </p>
      </div>

      {!currentUser ? (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-8 shadow-xs text-center space-y-4">
          <Lock className="w-10 h-10 text-[#AD647D] mx-auto" />
          <p className="text-sm font-bold text-[#2D141E]">{isEn ? 'Please sign in first' : 'سجّل دخولك أولًا'}</p>
          <p className="text-xs text-gray-500 leading-relaxed">
            {isEn
              ? 'So your ticket is linked to your account and you can follow the conversation, sign in first — your details are taken from your account, no need to type them.'
              : 'حتى ترتبط التذكرة بحسابك وتتابعي المحادثة، سجّلي دخولك أولًا — وتُؤخذ معلوماتك من حسابك دون إدخالها.'}
          </p>
          <button type="button" onClick={() => onNavigate('account')} className="px-6 py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl cursor-pointer">
            {isEn ? 'Sign in' : 'تسجيل الدخول'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs space-y-4 text-xs">
          {ticketNumber !== null && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 font-bold leading-relaxed">
              {isEn
                ? `Your ticket is open. Ticket number: ${ticketNumber}. Follow the conversation from the support button (My Tickets).`
                : `فُتحت تذكرتك بنجاح. رقم التذكرة: ${ticketNumber}. تابعي المحادثة من زر الدعم (تذاكري).`}
            </div>
          )}
          {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 font-bold">{error}</div>}
          <div className="bg-[#FFF9FA] border border-pink-50 rounded-xl px-4 py-3 text-gray-600 leading-relaxed">
            {isEn ? 'Your details from your account: ' : 'معلوماتك من حسابك: '}
            <strong>{userProfile?.displayName || currentUser.displayName || ''}</strong>
            {' · '}<span dir="ltr">{userProfile?.email || currentUser.email || ''}</span>
            {userProfile?.phone ? <> {' · '}<span dir="ltr">{userProfile.phone}</span></> : null}
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Subject' : 'عنوان الرسالة'}</label>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={inputCls} placeholder={isEn ? 'e.g. Question about my order' : 'مثال: استفسار عن طلبي'} />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">{isEn ? 'Your message' : 'رسالتك'}</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={4000} className={inputCls} placeholder={isEn ? 'Write your message…' : 'اكتبي رسالتك…'} />
          </div>
          <button type="submit" disabled={busy} className="w-full py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-2">
            <Send className="w-4 h-4" />
            <span>{busy ? (isEn ? 'Opening ticket…' : 'جاري فتح التذكرة…') : (isEn ? 'Open support ticket' : 'فتح تذكرة دعم فني')}</span>
          </button>
        </form>
      )}
    </div>
  );
};
