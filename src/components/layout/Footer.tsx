import React from 'react';
import {
  Flower2,
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Truck,
  Heart,
  Sparkles
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { BrandLogo } from '../common/BrandLogo';

interface FooterProps {
  onNavigate: (tab: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { settings, language } = useStore();
  const isEn = language === 'en';

  return (
    <footer className="bg-gradient-to-b from-[#FFF9FA] to-[#FFF0F4] border-t border-[#F8DDE6] text-[#4A2030] pt-10 sm:pt-14 pb-28 md:pb-24 w-full max-w-full overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        {/* Value Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 pb-8 sm:pb-10 border-b border-[#F8DDE6]">
          <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/70 border border-[#F8DDE6]/80 shadow-2xs min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#F8DDE6] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5 sm:w-6 sm:h-6 text-[#AD647D]" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xs font-bold text-[#2D141E] truncate">
                {isEn ? 'Delivery in 2–5 Days' : 'توصيل واستلام خلال 2 - 5 أيام'}
              </h4>
              <p className="text-[10px] sm:text-[11px] text-[#AD647D]/80 leading-relaxed">
                {isEn ? 'Careful hand-delivery across Makkah' : 'تجهيز فاخر ودقيق داخل مدينة مكة المكرمة فقط'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/70 border border-[#F8DDE6]/80 shadow-2xs min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#F8DDE6] flex items-center justify-center shrink-0">
              <Flower2 className="w-5 h-5 sm:w-6 sm:h-6 text-[#AD647D]" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xs font-bold text-[#2D141E] truncate">
                {isEn ? 'Handcrafted Satin Roses' : 'ورد ساتان دائم'}
              </h4>
              <p className="text-[10px] sm:text-[11px] text-[#AD647D]/80 leading-relaxed">
                {isEn ? 'Handcrafted floral gifts made to order' : 'تنسيقات ورد دائمة مصنوعة يدوياً حسب الطلب'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/70 border border-[#F8DDE6]/80 shadow-2xs min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#F8DDE6] flex items-center justify-center shrink-0">
              <Heart className="w-5 h-5 sm:w-6 sm:h-6 text-[#AD647D]" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xs font-bold text-[#2D141E] truncate">
                {isEn ? 'Free Greeting Card' : 'كرت إهداء مجاني'}
              </h4>
              <p className="text-[10px] sm:text-[11px] text-[#AD647D]/80 leading-relaxed">
                {isEn ? 'Printed with bespoke wax-seal finish' : 'مع طباعة فاخرة بختم شمعي مميز'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/70 border border-[#F8DDE6]/80 shadow-2xs min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#F8DDE6] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-[#C9A46A]" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xs font-bold text-[#2D141E] truncate">
                {isEn ? 'Pay on Delivery Only' : 'الدفع عند الاستلام فقط'}
              </h4>
              <p className="text-[10px] sm:text-[11px] text-[#AD647D]/80 leading-relaxed">
                {isEn ? 'Cash upon delivery with courier' : 'الدفع نقدًا (كاش) عند الاستلام مع المندوب'}
              </p>
            </div>
          </div>
        </div>

        {/* Clean 3-column Footer Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10 py-8 sm:py-10">
          {/* Brand Info */}
          <div className="space-y-4">
            <div
              onClick={() => onNavigate('home')}
              className="cursor-pointer group select-none inline-block"
            >
              <BrandLogo textSize="lg" imageClassName="w-10 h-10" />
            </div>

            <p className="text-xs text-[#5D2B3D] leading-relaxed max-w-sm">
              {isEn
                ? 'Where your emotions bloom through curated floral bouquets, luxury gift boxes, and bespoke celebration styling in Saudi Arabia.'
                : settings.tagline || 'حيث تتفتح مشاعرك بأرقى باقات الورد والهدايا الفاخرة وتنسيقات المناسبات السعيدة في المملكة العربية السعودية.'}
            </p>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-[#AD647D] text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
              <span>
                {isEn ? 'Handcrafted Luxury | Makkah Delivery' : 'صناعة يدوية فاخرة | توصيل حصري بمكة المكرمة'}
              </span>
            </div>

            <div className="pt-1 text-xs text-gray-500">
              <span>{isEn ? 'Tax Number:' : 'الرقم الضريبي:'} {settings.taxNumber}</span>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { label: isEn ? 'Instagram' : 'إنستغرام', href: 'https://www.instagram.com/flora_faten0907' },
                { label: isEn ? 'TikTok' : 'تيك توك', href: 'https://www.tiktok.com/@flora_faten' },
                { label: isEn ? 'Snapchat' : 'سناب شات', href: 'https://www.snapchat.com/add/flora_faten' },
                { label: isEn ? 'Pinterest' : 'بينتريست', href: 'https://www.pinterest.com/flora_faten/' },
                ...((settings as any).facebookUrl ? [{ label: isEn ? 'Facebook' : 'فيسبوك', href: (settings as any).facebookUrl }] : []),
                ...((settings as any).youtubeUrl ? [{ label: isEn ? 'YouTube' : 'يوتيوب', href: (settings as any).youtubeUrl }] : [])
              ].map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-full bg-white border border-[#F8DDE6] text-[11px] font-bold text-[#AD647D] hover:bg-[#FFF0F4] transition">
                  {s.label}
                </a>
              ))}
            </div>
          </div>

          {/* Legal & Support Policies */}
          <div className="space-y-3">
            <h5
              className={`text-xs font-bold uppercase tracking-wider text-[#AD647D] border-[#C9A46A] ${
                isEn ? 'border-l-2 pl-2' : 'border-r-2 pr-2'
              }`}
            >
              {isEn ? 'Policies & Support' : 'السياسات والدعم'}
            </h5>
            <ul className="space-y-2.5 text-xs">
              <li>
                <button type="button" onClick={() => onNavigate('blog')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Blog' : 'المدونة'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('tracking')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Track Your Order' : 'تتبع حالة الطلب'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('faq')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Frequently Asked Questions' : 'الأسئلة الشائعة'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('support')} className="hover:text-[#AD647D] transition cursor-pointer font-bold text-[#AD647D]">
                  {isEn ? 'Contact Technical Support' : 'تواصل مع الدعم الفني'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('custom-order')} className="hover:text-[#AD647D] transition cursor-pointer font-bold text-[#AD647D]">
                  {isEn ? 'Custom Orders' : 'الطلبات الخاصة'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('delivery-policy')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Delivery & Return Policy' : 'سياسة التوصيل والاسترجاع'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('privacy')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Privacy Policy' : 'سياسة الخصوصية'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('terms')} className="hover:text-[#AD647D] transition cursor-pointer">
                  {isEn ? 'Terms & Conditions' : 'الشروط والأحكام'}
                </button>
              </li>
            </ul>
          </div>

          {/* Direct Contact Details */}
          <div className="space-y-3">
            <h5
              className={`text-xs font-bold uppercase tracking-wider text-[#AD647D] border-[#C9A46A] ${
                isEn ? 'border-l-2 pl-2' : 'border-r-2 pr-2'
              }`}
            >
              {isEn ? 'Customer Care & Contact' : 'خدمة العملاء والتواصل المباشر'}
            </h5>
            <ul className="space-y-2.5 text-xs">
              <li>
                <a
                  href={`https://wa.me/${(settings.whatsapp || '0545672435').replace(/[^0-9]/g, '').replace(/^0/, '966')}?text=${encodeURIComponent(isEn ? 'Hello Flora Faten' : 'مرحباً فلورا فاتن')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 hover:text-emerald-700 font-bold transition text-emerald-800"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{isEn ? 'WhatsApp & Support:' : 'واتساب وخدمة العملاء:'}</span>
                  <span dir="ltr" className="font-mono">{settings.phone || '0545672435'}</span>
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#AD647D]" />
                <span>{settings.email}</span>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#AD647D] shrink-0 mt-0.5" />
                <span className="leading-snug">{settings.address}</span>
              </li>
              <li className="flex items-center gap-2 text-emerald-700 font-semibold pt-1">
                <Clock className="w-3.5 h-3.5" />
                <span>{isEn ? 'Daily: 9:00 AM – 11:30 PM' : 'يوميًا من 9:00 ص حتى 11:30 م'}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div
          className={`pt-6 border-t border-[#F8DDE6] flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#AD647D] text-center ${
            isEn ? 'md:text-left' : 'md:text-right'
          }`}
        >
          <div>
            {isEn
              ? `All rights reserved © ${new Date().getFullYear()} Flora Faten Boutique — Makkah`
              : `جميع الحقوق محفوظة © ${new Date().getFullYear()} متجر Flora Faten | فلورا فاتن — مكة المكرمة`}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            <span className="text-[11px] font-medium text-gray-500">
              {isEn ? 'Payment on Delivery:' : 'طريقة الدفع عند الاستلام:'}
            </span>
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
              <span className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md text-[10px] font-bold shadow-2xs">
                {isEn ? 'Cash on Delivery' : 'نقداً مع المندوب'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
