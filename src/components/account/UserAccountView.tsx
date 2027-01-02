import React, { useState } from 'react';
import {
  User as UserIcon,
  LogIn,
  LogOut,
  ShoppingBag,
  ShieldCheck,
  Compass,
  Mail,
  Phone,
  CheckCircle2,
  Sparkles,
  KeyRound,
  Eye,
  EyeOff,
  AlertCircle,
  Save,
  Share2,
  Check,
  UserPlus,
  MapPin,
  Heart,
  Pencil,
  Trash2
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { AffiliatePortalView } from '../affiliate/AffiliatePortalView';
import { CustomerAddressesSection } from './CustomerAddressesSection';
import { AccountSecuritySection } from './AccountSecuritySection';
import { formatCurrencyLabel, getLocalizedProductName } from '../../lib/i18nHelpers';
import { getOrderStatusLabel } from '../../lib/deliveryEstimate';
import {
  checkAuthAttemptCooldown,
  evaluatePasswordStrength,
  mapFirebaseAuthError,
  normalizeOptionalSaudiPhone,
  recordAuthAttempt,
  validateLoginInput,
  validateRegistrationInput,
  validateResetEmailInput
} from '../../lib/authHelpers';

interface UserAccountViewProps {
  onNavigate: (tab: string) => void;
}

export const UserAccountView: React.FC<UserAccountViewProps> = ({ onNavigate }) => {
  const {
    currentUser,
    userProfile,
    isOwner,
    isAdmin,
    isStaff,
    adminVerifyLoading,
    isAffiliate,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendPasswordReset,
    sendEmailVerificationLink,
    reloadCurrentUser,
    logout,
    orders,
    wishlist,
    visibleProducts,
    toggleWishlist,
    updateUserProfile,
    currentAffiliateProfile,
    language
  } = useStore();
  const isEn = language === 'en';
  const currency = (val: number) => formatCurrencyLabel(val, language);

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  const [regFullName, setRegFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);

  const [forgotEmail, setForgotEmail] = useState('');

  const [loading, setLoading] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  const [editName, setEditName] = useState(userProfile?.displayName || '');
  const [editPhone, setEditPhone] = useState(userProfile?.phone || '');
  const [editMarketingOptIn, setEditMarketingOptIn] = useState(Boolean((userProfile as any)?.marketingOptIn));
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [activeSubTab, setActiveSubTab] = useState<'orders' | 'addresses' | 'wishlist' | 'profile' | 'security' | 'affiliate'>('orders');

  const wishlistProducts = visibleProducts.filter((p) => wishlist.includes(p.id));
  const defaultSavedAddress = Array.isArray(userProfile?.addresses)
    ? userProfile.addresses.find((a) => a.isDefault) || userProfile.addresses[0]
    : undefined;

  const mapAuthError = (err: unknown): string => mapFirebaseAuthError(err, language);
  const passwordStrength = evaluatePasswordStrength(regPassword);

  const handleGoogleLogin = async () => {
    const cooldown = checkAuthAttemptCooldown('google_login', { maxAttempts: 6, windowMs: 60_000 });
    if (!cooldown.allowed) {
      setAuthError(
        isEn
          ? `Too many attempts. Please wait ${cooldown.waitSeconds} seconds.`
          : `محاولات متكررة، يرجى الانتظار ${cooldown.waitSeconds} ثانية ثم المحاولة مجددًا.`
      );
      return;
    }
    recordAuthAttempt('google_login');
    setLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await loginWithGoogle();
      setAuthSuccess(isEn ? 'Signed in successfully with Google!' : 'تم تسجيل الدخول بنجاح عبر حساب Google!');
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateLoginInput({ email: loginEmail, password: loginPassword }, language);
    if (!validation.valid) {
      setAuthError(validation.error || null);
      return;
    }
    const cooldown = checkAuthAttemptCooldown('email_login', { maxAttempts: 6, windowMs: 60_000 });
    if (!cooldown.allowed) {
      setAuthError(
        isEn
          ? `Too many login attempts. Please wait ${cooldown.waitSeconds} seconds.`
          : `تم إيقاف المحاولات مؤقتًا بسبب كثرة المحاولات، يرجى الانتظار ${cooldown.waitSeconds} ثانية.`
      );
      return;
    }
    recordAuthAttempt('email_login');
    setLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await loginWithEmail(loginEmail, loginPassword, rememberMe);
      setLoginPassword('');
      setAuthSuccess(
        isEn ? 'Signed in successfully! Welcome to Flora Faten.' : 'تم تسجيل الدخول بنجاح! مرحباً بك في Flora Faten'
      );
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateRegistrationInput(
      {
        fullName: regFullName,
        email: regEmail,
        phone: regPhone,
        password: regPassword,
        confirmPassword: regConfirmPassword,
        agreeTerms
      },
      language
    );
    if (!validation.valid) {
      setAuthError(validation.error || null);
      return;
    }
    const cooldown = checkAuthAttemptCooldown('email_register', { maxAttempts: 4, windowMs: 60_000 });
    if (!cooldown.allowed) {
      setAuthError(
        isEn
          ? `Too many registration attempts. Please wait ${cooldown.waitSeconds} seconds.`
          : `تم إيقاف المحاولات مؤقتًا، يرجى الانتظار ${cooldown.waitSeconds} ثانية ثم المحاولة مجددًا.`
      );
      return;
    }
    recordAuthAttempt('email_register');
    setLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const result = await registerWithEmail(regEmail, regPassword, regFullName, regPhone);
      setRegPassword('');
      setRegConfirmPassword('');
      if (result.verificationSent && result.welcomeEmailSent) {
        setAuthSuccess(
          isEn
            ? 'Account created! We sent a welcome email and a verification link to your inbox.'
            : 'تم إنشاء حسابك بنجاح! أرسلنا إليك رسالة ترحيب ورابط تأكيد البريد الإلكتروني.'
        );
      } else if (result.verificationSent) {
        setAuthSuccess(
          isEn
            ? 'Account created! We sent a verification link to your email.'
            : 'تم إنشاء حسابك بنجاح! أرسلنا رابط تأكيد البريد الإلكتروني إلى بريدك.'
        );
      } else if (result.welcomeEmailSent) {
        setAuthSuccess(
          isEn
            ? 'Account created! We sent a welcome email to your inbox. Click "Verify Email" below to send the confirmation link.'
            : 'تم إنشاء حسابك بنجاح! أرسلنا إليك رسالة ترحيب، ويمكنك الضغط على «تأكيد البريد» لإرسال رابط التحقق.'
        );
      } else {
        setAuthSuccess(
          isEn
            ? 'Account created successfully! Click "Verify Email" below to resend the confirmation link.'
            : 'تم إنشاء حسابك بنجاح! يمكنك الضغط على «تأكيد البريد» لإرسال رابط التحقق.'
        );
      }
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateResetEmailInput(forgotEmail, language);
    if (!validation.valid) {
      setAuthError(validation.error || null);
      return;
    }
    const cooldown = checkAuthAttemptCooldown('password_reset', { maxAttempts: 3, windowMs: 60_000 });
    if (!cooldown.allowed) {
      setAuthError(
        isEn
          ? `Please wait ${cooldown.waitSeconds} seconds before requesting another reset link.`
          : `يرجى الانتظار ${cooldown.waitSeconds} ثانية قبل طلب رابط استعادة آخر.`
      );
      return;
    }
    recordAuthAttempt('password_reset');
    setLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await sendPasswordReset(forgotEmail);
      setAuthSuccess(
        isEn
          ? 'If this email is registered, a password reset link has been sent to your inbox.'
          : 'إذا كان هذا البريد الإلكتروني مسجلًا لدينا، فقد أرسلنا إليه رابط إعادة تعيين كلمة المرور.'
      );
      setTimeout(() => setAuthMode('login'), 5000);
    } catch (e: unknown) {
      const code = String((e as any)?.code || (e as any)?.message || '').toLowerCase();
      if (code.includes('user-not-found') || code.includes('invalid-credential') || code.includes('email_not_found')) {
        // Never reveal whether the email is registered.
        setAuthSuccess(
          isEn
            ? 'If this email is registered, a password reset link has been sent to your inbox.'
            : 'إذا كان هذا البريد الإلكتروني مسجلًا لدينا، فقد أرسلنا إليه رابط إعادة تعيين كلمة المرور.'
        );
        setTimeout(() => setAuthMode('login'), 5000);
      } else {
        setAuthError(mapAuthError(e));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSendVerification = async () => {
    const cooldown = checkAuthAttemptCooldown('email_verify', { maxAttempts: 1, windowMs: 60_000 });
    if (!cooldown.allowed) {
      setAuthError(
        isEn
          ? `Please wait ${cooldown.waitSeconds} seconds before resending.`
          : `يرجى الانتظار ${cooldown.waitSeconds} ثانية قبل إعادة إرسال رابط التأكيد.`
      );
      return;
    }
    setVerificationBusy(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await sendEmailVerificationLink();
      recordAuthAttempt('email_verify');
      setAuthSuccess(
        isEn
          ? 'Verification link sent! Please check your inbox and spam folder.'
          : 'تم إرسال رابط تأكيد البريد الإلكتروني! يرجى فحص البريد الوارد أو الرسائل غير المرغوب فيها.'
      );
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    setVerificationBusy(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const verified = await reloadCurrentUser();
      if (verified) {
        setAuthSuccess(isEn ? 'Your email is now verified!' : 'تم تأكيد بريدك الإلكتروني بنجاح!');
      } else {
        setAuthError(
          isEn
            ? 'Email is not verified yet. Click the link sent to your inbox and try again.'
            : 'لم يتم تأكيد البريد الإلكتروني بعد، يرجى فتح الرابط المرسل لبريدك ثم المحاولة مجددًا.'
        );
      }
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleSaveProfile = async () => {
    const trimmedName = editName.trim();
    if (!trimmedName || trimmedName.length < 2) {
      setAuthError(isEn ? 'Full name must be at least 2 characters.' : 'يرجى إدخال اسم كامل لا يقل عن حرفين.');
      return;
    }
    const phoneCheck = normalizeOptionalSaudiPhone(editPhone);
    if (!phoneCheck.valid) {
      setAuthError(
        isEn
          ? 'Please enter a valid mobile number (e.g., 05XXXXXXXX).'
          : 'رقم الجوال غير صالح، يرجى إدخال رقم صحيح مثل 05XXXXXXXX.'
      );
      return;
    }
    setSavingProfile(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await updateUserProfile({
        displayName: trimmedName,
        phone: phoneCheck.value,
        marketingOptIn: editMarketingOptIn
      } as any);
      if (currentUser) {
        const idToken = await currentUser.getIdToken().catch(() => null);
        if (idToken) {
          await fetch('/api/email/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              marketingOptIn: editMarketingOptIn,
              email: currentUser.email,
              language
            })
          }).catch(() => {});
        }
      }
      setIsEditingProfile(false);
      setAuthSuccess(
        isEn
          ? 'Profile and email preferences saved successfully!'
          : 'تم حفظ تعديلات الملف الشخصي وتفضيلات البريد بنجاح!'
      );
    } catch (e: unknown) {
      setAuthError(mapAuthError(e));
    } finally {
      setSavingProfile(false);
    }
  };

  const userOrders = currentUser
    ? orders.filter(
        (o) =>
          o.userId === currentUser.uid ||
          (currentUser.email && o.customerEmail?.toLowerCase() === currentUser.email?.toLowerCase())
      )
    : [];

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-6 sm:space-y-8 overflow-hidden">
      {/* Title */}
      <div className="text-center space-y-1">
        <h1 className="text-2xl sm:text-3xl font-black text-[#2D141E] font-serif-lux">
          {currentUser
            ? isEn
              ? 'My Account & Services'
              : 'حسابي ولوحة الخدمات'
            : isEn
            ? 'Sign In & Flora Faten Accounts'
            : 'تسجيل الدخول وحسابات Flora Faten'}
        </h1>
        <p className="text-xs text-gray-500">
          {currentUser
            ? isEn
              ? 'Manage your profile, orders, and Affiliate & Creator Portal'
              : 'إدارة الحساب، الطلبات، وبوابة التسويق بالعمولة وصنّاع المحتوى'
            : isEn
            ? 'Sign in or create an account to track orders and join our partner program'
            : 'سجل الدخول أو أنشئ حساباً لمتابعة طلباتك والانضمام لبرنامج شركاء النجاح'}
        </p>
      </div>

      {/* Main Account Card */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-6 sm:p-8 shadow-xs">
        {currentUser ? (
          <div className="space-y-6">
            {authError && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-2xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            {authSuccess && (
              <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-2xl text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{authSuccess}</span>
              </div>
            )}

            {/* Top User Bar */}
            <div className={`flex flex-col sm:flex-row items-center justify-between pb-6 border-b border-[#F8DDE6] gap-4 text-center ${isEn ? 'sm:text-left' : 'sm:text-right'}`}>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#AD647D] text-white flex items-center justify-center font-bold text-2xl shadow-md border-2 border-[#C9A46A]">
                  {(userProfile?.displayName || currentUser.displayName || 'F')[0]}
                </div>
                <div>
                  <div className="flex items-center gap-2 justify-center sm:justify-start flex-wrap">
                    <h3 className="font-bold text-base text-[#2D141E]">
                      {userProfile?.displayName ||
                        currentUser.displayName ||
                        (isEn ? 'Flora Faten Customer' : 'عميل فلورا فاتن')}
                    </h3>

                    {isOwner ? (
                      <span className="bg-[#AD647D] text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                        <ShieldCheck className="w-3 h-3 text-[#FFE680]" /> {isEn ? 'Store Owner' : 'مالك المتجر'}
                      </span>
                    ) : isAdmin ? (
                      <span className="bg-[#C9A46A] text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" /> {isEn ? 'Administrator' : 'مدير النظام'}
                      </span>
                    ) : isAffiliate ? (
                      <span className="bg-pink-100 text-[#AD647D] text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-[#C9A46A]" /> {isEn ? 'Creator / Affiliate' : 'صانع محتوى / مسوق'}
                      </span>
                    ) : (
                      <span className="bg-[#FFF0F4] text-[#AD647D] text-[10px] font-bold px-2 py-0.5 rounded-full">
                        {isEn ? 'VIP Customer' : 'عميل مميز'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-gray-500 mt-0.5 justify-center sm:justify-start flex-wrap">
                    <Mail className="w-3.5 h-3.5 text-gray-400" />
                    <span>{currentUser.email}</span>
                    {currentUser.emailVerified ? (
                      <span className="text-emerald-600 font-bold text-[10px] flex items-center gap-0.5">
                        <Check className="w-3 h-3" /> {isEn ? 'Verified' : 'موثق'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleSendVerification}
                          disabled={verificationBusy}
                          className="text-[10px] text-[#AD647D] underline hover:text-[#8C465F] disabled:opacity-50 cursor-pointer"
                          title={isEn ? 'Send verification link' : 'إرسال رابط التحقق'}
                        >
                          {verificationBusy
                            ? isEn
                              ? 'Sending...'
                              : 'جاري الإرسال...'
                            : isEn
                            ? '(Verify Email)'
                            : '(تأكيد البريد)'}
                        </button>
                        <button
                          type="button"
                          onClick={handleRefreshVerification}
                          disabled={verificationBusy}
                          className="text-[10px] text-gray-500 underline hover:text-[#AD647D] disabled:opacity-50 cursor-pointer"
                        >
                          {isEn ? 'Refresh status' : 'تحديث الحالة'}
                        </button>
                      </span>
                    )}
                  </div>

                  {userProfile?.phone && (
                    <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5 justify-center sm:justify-start">
                      <Phone className="w-3.5 h-3.5 text-gray-400" />
                      <span>{userProfile.phone}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap justify-center">
                {isOwner && adminVerifyLoading && (
                  <span className="text-[11px] font-bold text-[#AD647D] bg-[#FFF0F4] border border-[#F8DDE6] px-3 py-1.5 rounded-xl">
                    {isEn ? 'Redirecting to Admin Dashboard...' : 'جاري التوجيه التلقائي إلى لوحة التحكم...'}
                  </span>
                )}
                {isStaff && (
                  <button
                    onClick={() => onNavigate('admin')}
                    className="py-2.5 px-4 bg-[#C9A46A] hover:bg-[#B38F56] text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{isEn ? 'Admin Dashboard' : 'لوحة التحكم الإدارية'}</span>
                  </button>
                )}

                <button
                  onClick={logout}
                  className="py-2.5 px-4 border border-[#F8DDE6] hover:bg-pink-50 text-red-500 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{isEn ? 'Sign Out' : 'تسجيل الخروج'}</span>
                </button>
              </div>
            </div>

            {/* Sub-Navigation Tabs */}
            <div className="flex items-center gap-2 border-b border-[#F8DDE6] pb-3 text-xs font-bold overflow-x-auto no-scrollbar">
              <button
                onClick={() => setActiveSubTab('orders')}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'orders' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{isEn ? `Orders (${userOrders.length})` : `طلباتي (${userOrders.length})`}</span>
              </button>

              <button
                onClick={() => setActiveSubTab('addresses')}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'addresses' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <MapPin className="w-4 h-4" />
                <span>{isEn ? 'My Addresses' : 'عناويني'}</span>
              </button>

              <button
                onClick={() => setActiveSubTab('wishlist')}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'wishlist' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <Heart className="w-4 h-4" />
                <span>{isEn ? `Favorites (${wishlistProducts.length})` : `المفضلة (${wishlistProducts.length})`}</span>
              </button>

              <button
                onClick={() => {
                  setActiveSubTab('profile');
                  setEditName(userProfile?.displayName || currentUser.displayName || '');
                  setEditPhone(userProfile?.phone || '');
                  setEditMarketingOptIn(Boolean((userProfile as any)?.marketingOptIn));
                  setIsEditingProfile(false);
                }}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'profile' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <UserIcon className="w-4 h-4" />
                <span>{isEn ? 'Profile Details' : 'بياناتي'}</span>
              </button>

              <button
                onClick={() => setActiveSubTab('security')}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'security' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <KeyRound className="w-4 h-4" />
                <span>{isEn ? 'Password & Security' : 'الأمان وكلمة المرور'}</span>
              </button>

              <button
                onClick={() => setActiveSubTab('affiliate')}
                className={`py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  activeSubTab === 'affiliate' ? 'bg-[#AD647D] text-white shadow-xs' : 'text-gray-600 hover:bg-pink-50'
                }`}
              >
                <Share2 className="w-4 h-4 text-[#C9A46A]" />
                <span>{isEn ? 'Affiliate' : 'شركاء التسويق'}</span>
                {currentAffiliateProfile?.status === 'approved' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                )}
              </button>
            </div>

            {activeSubTab === 'orders' && (
              <div className="space-y-4">
                {userOrders.length === 0 ? (
                  <div className="p-8 bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6] text-center text-xs text-gray-500">
                    {isEn ? 'You have not placed any orders with this account yet.' : 'لا توجد طلبات مسجلة بهذا الحساب حتى الآن.'}
                    <div className="mt-3">
                      <button
                        onClick={() => onNavigate('products')}
                        className="py-2 px-5 bg-[#AD647D] text-white rounded-xl text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer"
                      >
                        {isEn ? 'Browse Bouquets & Start Ordering' : 'تصفح باقات الورد وابدأ طلبك الآن'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-pink-50 border border-[#F8DDE6] rounded-2xl overflow-hidden">
                    {userOrders.map((ord) => (
                      <div key={ord.id} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs hover:bg-[#FFFDFD]">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-[#AD647D]">{ord.orderNumber}</span>
                            {ord.affiliateCode && (
                              <span className="bg-pink-50 text-[#AD647D] text-[10px] font-bold px-2 py-0.5 rounded-full">
                                {isEn ? `Code: ${ord.affiliateCode}` : `كود: ${ord.affiliateCode}`}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-400 mt-0.5">
                            {new Date(ord.createdAt).toLocaleDateString(isEn ? 'en-US' : 'ar-SA')} •{' '}
                            {isEn && ord.deliveryCity.includes('مكة') ? 'Makkah Al-Mukarramah' : ord.deliveryCity} ({ord.deliveryDistrict})
                          </div>
                          <div className="text-[11px] text-gray-600 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                            {ord.items.map((i, idx) => (
                              <span key={idx} className="inline-flex items-center gap-1">
                                <span>
                                  {i.quantity}× {i.name} ({currency(i.unitPrice)})
                                </span>
                                {i.originalPrice && i.originalPrice > i.unitPrice && (
                                  <span className="text-[10px] text-gray-400 line-through">
                                    {currency(i.originalPrice)}
                                  </span>
                                )}
                                {idx < ord.items.length - 1 && <span>{isEn ? ',' : '،'}</span>}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-black text-sm text-[#AD647D]">{currency(ord.total)}</span>
                          <span className="bg-[#FFF0F4] text-[#AD647D] px-2.5 py-1 rounded-full text-[10px] font-bold">
                            {getOrderStatusLabel(ord.status, language)}
                          </span>
                          <button
                            onClick={() => onNavigate('tracking')}
                            className="p-1.5 text-gray-400 hover:text-[#AD647D] transition cursor-pointer"
                            title={isEn ? 'Track order' : 'تتبع الشحنة'}
                          >
                            <Compass className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeSubTab === 'addresses' && <CustomerAddressesSection />}

            {activeSubTab === 'wishlist' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-[#2D141E]">
                    {isEn ? 'Saved Favorite Products' : 'المنتجات المفضلة'}
                  </h4>
                  <button
                    type="button"
                    onClick={() => onNavigate('wishlist')}
                    className="text-xs text-[#AD647D] font-bold hover:underline cursor-pointer"
                  >
                    {isEn ? 'Open full wishlist' : 'عرض صفحة المفضلة'}
                  </button>
                </div>

                {wishlistProducts.length === 0 ? (
                  <div className="p-8 bg-[#FFF9FA] rounded-2xl border border-dashed border-[#F8DDE6] text-center text-xs text-gray-500 space-y-2">
                    <Heart className="w-8 h-8 text-[#E7A0B4] mx-auto" />
                    <p>{isEn ? 'You have no favorite products yet.' : 'لا توجد منتجات في قائمة المفضلة حاليًا.'}</p>
                    <button
                      type="button"
                      onClick={() => onNavigate('products')}
                      className="mt-1 py-2 px-5 bg-[#AD647D] text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {isEn ? 'Explore Products' : 'تصفح المنتجات'}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {wishlistProducts.map((product) => (
                      <div
                        key={product.id}
                        className="flex items-center gap-3 p-3 rounded-2xl border border-[#F8DDE6] bg-[#FFFDFD]"
                      >
                        {product.image && (
                          <img
                            src={product.image}
                            alt={getLocalizedProductName(product, language)}
                            className="w-16 h-16 rounded-xl object-cover border border-pink-100 shrink-0"
                          />
                        )}
                        <div className="flex-1 min-w-0 text-xs">
                          <p className="font-bold text-[#2D141E] truncate">
                            {getLocalizedProductName(product, language)}
                          </p>
                          <p className="text-[#AD647D] font-black mt-0.5">
                            {currency(product.salePrice && product.discountEnabled ? product.salePrice : product.price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleWishlist(product.id)}
                          aria-label={isEn ? 'Remove from favorites' : 'إزالة من المفضلة'}
                          className="p-2 text-gray-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeSubTab === 'security' && <AccountSecuritySection />}

            {activeSubTab === 'affiliate' && <AffiliatePortalView onNavigate={onNavigate} />}

            {activeSubTab === 'profile' && (
              <div className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-5 sm:p-6 space-y-4 max-w-xl">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-sm text-[#2D141E]">
                    {isEn ? 'Account Information' : 'المعلومات الشخصية'}
                  </h4>
                  {!isEditingProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(userProfile?.displayName || currentUser.displayName || '');
                        setEditPhone(userProfile?.phone || '');
                        setEditMarketingOptIn(Boolean((userProfile as any)?.marketingOptIn));
                        setIsEditingProfile(true);
                      }}
                      className="py-1.5 px-3.5 bg-white border border-[#AD647D] text-[#AD647D] hover:bg-[#FFF0F4] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Edit Information' : 'تعديل المعلومات'}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isEn ? 'Full Name' : 'الاسم الكامل'}
                    </label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={isEditingProfile ? editName : userProfile?.displayName || currentUser.displayName || ''}
                      onChange={(e) => setEditName(e.target.value)}
                      className={`w-full border rounded-xl py-2 px-3 text-xs focus:outline-hidden ${
                        isEditingProfile
                          ? 'bg-white border-[#AD647D]'
                          : 'bg-gray-50 border-[#F8DDE6] text-gray-700'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isEn ? 'Email Address' : 'البريد الإلكتروني'}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        disabled
                        dir="ltr"
                        value={currentUser.email || ''}
                        className="flex-1 bg-gray-100 border border-gray-200 rounded-xl py-2 px-3 text-xs text-gray-600 cursor-not-allowed"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveSubTab('security')}
                        className="text-[11px] text-[#AD647D] font-bold hover:underline shrink-0 cursor-pointer"
                      >
                        {isEn ? 'Change' : 'تغيير البريد'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isEn ? 'Mobile Number (Saudi Arabia)' : 'رقم الجوال (السعودية)'}
                    </label>
                    <input
                      type="tel"
                      dir="ltr"
                      disabled={!isEditingProfile}
                      value={isEditingProfile ? editPhone : userProfile?.phone || ''}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="05XXXXXXXX"
                      className={`w-full border rounded-xl py-2 px-3 text-xs focus:outline-hidden ${
                        isEditingProfile
                          ? 'bg-white border-[#AD647D]'
                          : 'bg-gray-50 border-[#F8DDE6] text-gray-700'
                      }`}
                    />
                  </div>

                  {/* Read-only summary of default delivery address with quick link to Addresses tab */}
                  <div className="p-3 bg-white border border-[#F8DDE6] rounded-xl space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#4A2030] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#AD647D]" />
                        {isEn ? 'Default Delivery Address' : 'عنوان التوصيل الافتراضي'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSubTab('addresses')}
                        className="text-[11px] text-[#AD647D] font-bold hover:underline cursor-pointer"
                      >
                        {isEn ? 'Manage Addresses' : 'إدارة العناوين'}
                      </button>
                    </div>
                    {defaultSavedAddress ? (
                      <p className="text-[11px] text-gray-600 leading-relaxed">
                        <strong>{defaultSavedAddress.label}:</strong> {defaultSavedAddress.city} — {defaultSavedAddress.district}، شارع {defaultSavedAddress.street}، مبنى {defaultSavedAddress.buildingNumber}
                        {defaultSavedAddress.unitNumber ? `، وحدة ${defaultSavedAddress.unitNumber}` : ''}
                      </p>
                    ) : userProfile?.defaultAddress ? (
                      <p className="text-[11px] text-gray-600">
                        {userProfile.district ? `${userProfile.district} — ` : ''}
                        {userProfile.defaultAddress}
                      </p>
                    ) : (
                      <p className="text-[11px] text-gray-400">
                        {isEn ? 'No default address saved yet.' : 'لم تتم إضافة عنوان افتراضي بعد.'}
                      </p>
                    )}
                  </div>

                  <label className={`flex items-center gap-2.5 p-3 rounded-xl bg-white border border-[#F8DDE6] select-none ${isEditingProfile ? 'cursor-pointer' : 'opacity-80'}`}>
                    <input
                      type="checkbox"
                      disabled={!isEditingProfile}
                      checked={isEditingProfile ? editMarketingOptIn : Boolean((userProfile as any)?.marketingOptIn)}
                      onChange={(e) => setEditMarketingOptIn(e.target.checked)}
                      className="rounded text-[#AD647D]"
                    />
                    <span className="text-[11px] text-[#4A2030] font-semibold">
                      {isEn
                        ? 'I would like to receive exclusive offers and new bouquet alerts from Flora Faten by email'
                        : 'أرغب باستلام العروض الحصرية وتنبيهات الباقات الجديدة من Flora Faten عبر البريد الإلكتروني'}
                    </span>
                  </label>

                  {isEditingProfile && (
                    <div className="pt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSaveProfile}
                        disabled={savingProfile}
                        className="py-2.5 px-6 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>
                          {savingProfile ? (isEn ? 'Saving...' : 'جاري الحفظ...') : isEn ? 'Save Changes' : 'حفظ التغييرات'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingProfile(false)}
                        className="py-2.5 px-4 bg-white border border-[#F8DDE6] text-gray-600 rounded-xl text-xs font-bold hover:bg-pink-50 cursor-pointer"
                      >
                        {isEn ? 'Cancel' : 'إلغاء'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-md mx-auto space-y-6">
            <div className="flex bg-[#FFF0F4] p-1 rounded-2xl text-xs font-bold text-center">
              <button
                onClick={() => { setAuthMode('login'); setAuthError(null); setAuthSuccess(null); }}
                className={`flex-1 py-2 rounded-xl transition cursor-pointer ${
                  authMode === 'login' ? 'bg-white text-[#AD647D] shadow-xs' : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                {isEn ? 'Sign In' : 'تسجيل الدخول'}
              </button>
              <button
                onClick={() => { setAuthMode('register'); setAuthError(null); setAuthSuccess(null); }}
                className={`flex-1 py-2 rounded-xl transition cursor-pointer ${
                  authMode === 'register' ? 'bg-white text-[#AD647D] shadow-xs' : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                {isEn ? 'Create Account' : 'إنشاء حساب جديد'}
              </button>
            </div>

            {authError && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-2xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            {authSuccess && (
              <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-2xl text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{authSuccess}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full py-3 px-6 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-bold text-xs rounded-2xl shadow-xs transition flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              <span>
                {loading
                  ? isEn
                    ? 'Connecting...'
                    : 'جاري الاتصال...'
                  : isEn
                  ? 'Continue with Google'
                  : 'الدخول السريع عبر Google'}
              </span>
            </button>

            <div className="relative flex items-center justify-center">
              <div className="border-t border-gray-200 w-full" />
              <span className="bg-white px-3 text-[11px] text-gray-400 absolute">
                {isEn ? 'Or with email' : 'أو عبر البريد الإلكتروني'}
              </span>
            </div>

            {authMode === 'login' && (
              <form onSubmit={handleEmailLogin} noValidate className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Email Address' : 'البريد الإلكتروني'}
                  </label>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    dir="ltr"
                    required
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="name@example.com"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Password' : 'كلمة المرور'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete="current-password"
                      dir="ltr"
                      required
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="••••••••"
                      className={`w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 ${isEn ? 'pl-3 pr-9' : 'pr-3 pl-9'} text-xs focus:outline-hidden focus:border-[#AD647D]`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={isEn ? 'Toggle password visibility' : 'إظهار أو إخفاء كلمة المرور'}
                      className={`absolute ${isEn ? 'right-3' : 'left-3'} top-2.5 text-gray-400 hover:text-gray-600 cursor-pointer`}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer text-gray-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded text-[#AD647D]"
                    />
                    <span>{isEn ? 'Remember me' : 'تذكرني في هذه الجلسة'}</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => { if (loginEmail.trim()) setForgotEmail(loginEmail.trim()); setAuthMode('forgot'); setAuthError(null); setAuthSuccess(null); }}
                    className="text-[#AD647D] hover:underline cursor-pointer"
                  >
                    {isEn ? 'Forgot password?' : 'نسيت كلمة المرور؟'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? (isEn ? 'Verifying...' : 'جاري التحقق...') : isEn ? 'Sign In' : 'تسجيل الدخول'}</span>
                </button>
              </form>
            )}

            {authMode === 'register' && (
              <form onSubmit={handleRegister} noValidate className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Full Name *' : 'الاسم الكامل *'}
                  </label>
                  <input
                    type="text"
                    name="name"
                    autoComplete="name"
                    required
                    value={regFullName}
                    onChange={(e) => {
                      setRegFullName(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder={isEn ? 'Your full name' : 'اسمك الكامل'}
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Email Address *' : 'البريد الإلكتروني *'}
                  </label>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    dir="ltr"
                    required
                    value={regEmail}
                    onChange={(e) => {
                      setRegEmail(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="name@example.com"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Mobile Number (optional)' : 'رقم الجوال (اختياري)'}
                  </label>
                  <input
                    type="tel"
                    name="tel"
                    autoComplete="tel"
                    dir="ltr"
                    value={regPhone}
                    onChange={(e) => {
                      setRegPhone(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="05XXXXXXXX"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isEn ? 'Password *' : 'كلمة المرور *'}
                    </label>
                    <div className="relative">
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        name="new-password"
                        autoComplete="new-password"
                        dir="ltr"
                        required
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder={isEn ? 'Min 6 chars' : '6 أحرف على الأقل'}
                        className={`w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 ${isEn ? 'pl-3 pr-9' : 'pr-3 pl-9'} text-xs focus:outline-hidden focus:border-[#AD647D]`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((v) => !v)}
                        aria-label={isEn ? 'Toggle password visibility' : 'إظهار أو إخفاء كلمة المرور'}
                        className={`absolute ${isEn ? 'right-2.5' : 'left-2.5'} top-2 text-gray-400 hover:text-gray-600 cursor-pointer`}
                      >
                        {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isEn ? 'Confirm *' : 'تأكيد كلمة المرور *'}
                    </label>
                    <div className="relative">
                      <input
                        type={showRegConfirmPassword ? 'text' : 'password'}
                        name="confirm-password"
                        autoComplete="new-password"
                        dir="ltr"
                        required
                        value={regConfirmPassword}
                        onChange={(e) => {
                          setRegConfirmPassword(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder={isEn ? 'Re-enter' : 'أعد كتابتها'}
                        className={`w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 ${isEn ? 'pl-3 pr-9' : 'pr-3 pl-9'} text-xs focus:outline-hidden focus:border-[#AD647D]`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegConfirmPassword((v) => !v)}
                        aria-label={isEn ? 'Toggle confirm password visibility' : 'إظهار أو إخفاء تأكيد كلمة المرور'}
                        className={`absolute ${isEn ? 'right-2.5' : 'left-2.5'} top-2 text-gray-400 hover:text-gray-600 cursor-pointer`}
                      >
                        {showRegConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                {regPassword.length > 0 && (
                  <div className="flex items-center justify-between text-[10px] px-1">
                    <span
                      className={
                        passwordStrength.level === 'strong'
                          ? 'text-emerald-600 font-bold'
                          : passwordStrength.level === 'medium'
                          ? 'text-amber-600 font-bold'
                          : 'text-rose-600 font-bold'
                      }
                    >
                      {isEn ? passwordStrength.labelEn : passwordStrength.labelAr}
                    </span>
                    <div className="flex gap-1">
                      {[1, 2, 3].map((step) => (
                        <span
                          key={step}
                          className={`h-1 w-6 rounded-full ${
                            passwordStrength.score >= step
                              ? passwordStrength.level === 'strong'
                                ? 'bg-emerald-500'
                                : passwordStrength.level === 'medium'
                                ? 'bg-amber-400'
                                : 'bg-rose-400'
                              : 'bg-gray-200'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-2 pt-1 text-[11px] text-gray-600">
                  <input
                    type="checkbox"
                    id="regTerms"
                    checked={agreeTerms}
                    onChange={(e) => {
                      setAgreeTerms(e.target.checked);
                      if (authError) setAuthError(null);
                    }}
                    className="mt-0.5 rounded text-[#AD647D]"
                  />
                  <label htmlFor="regTerms" className="cursor-pointer select-none leading-relaxed">
                    {isEn ? (
                      <>
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={() => onNavigate('terms')}
                          className="text-[#AD647D] underline hover:text-[#8C465F] cursor-pointer"
                        >
                          Terms &amp; Conditions
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={() => onNavigate('privacy')}
                          className="text-[#AD647D] underline hover:text-[#8C465F] cursor-pointer"
                        >
                          Privacy Policy
                        </button>{' '}
                        of Flora Faten.
                      </>
                    ) : (
                      <>
                        أوافق على{' '}
                        <button
                          type="button"
                          onClick={() => onNavigate('terms')}
                          className="text-[#AD647D] underline hover:text-[#8C465F] cursor-pointer"
                        >
                          الشروط والأحكام
                        </button>{' '}
                        و
                        <button
                          type="button"
                          onClick={() => onNavigate('privacy')}
                          className="text-[#AD647D] underline hover:text-[#8C465F] cursor-pointer"
                        >
                          سياسة الخصوصية
                        </button>{' '}
                        لمتجر Flora Faten.
                      </>
                    )}
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{loading ? (isEn ? 'Creating account...' : 'جاري إنشاء الحساب...') : isEn ? 'Create Account' : 'إنشاء حساب جديد'}</span>
                </button>
              </form>
            )}

            {authMode === 'forgot' && (
              <form onSubmit={handleForgotPassword} noValidate className="space-y-4 text-xs">
                <div className="text-center space-y-1">
                  <KeyRound className="w-8 h-8 text-[#AD647D] mx-auto" />
                  <h4 className="font-bold text-sm text-[#2D141E]">
                    {isEn ? 'Reset Password' : 'استعادة كلمة المرور'}
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    {isEn
                      ? 'Enter your email address and we will send you a reset link immediately.'
                      : 'أدخل بريدك الإلكتروني وسنرسل لك رابطاً لإعادة تعيين كلمة المرور فوراً.'}
                  </p>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isEn ? 'Email Address' : 'البريد الإلكتروني'}
                  </label>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    dir="ltr"
                    required
                    value={forgotEmail}
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="name@example.com"
                    className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2.5 px-3 text-xs focus:outline-hidden focus:border-[#AD647D]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                >
                  {loading ? (isEn ? 'Sending...' : 'جاري الإرسال...') : isEn ? 'Send Reset Link' : 'إرسال رابط استعادة كلمة المرور'}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => { setAuthMode('login'); setAuthError(null); }}
                    className="text-[11px] text-[#AD647D] hover:underline cursor-pointer"
                  >
                    {isEn ? 'Back to Sign In' : 'العودة لتسجيل الدخول'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
