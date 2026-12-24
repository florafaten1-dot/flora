import React, { useState } from 'react';
import {
  KeyRound,
  Mail,
  Link2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  evaluatePasswordStrength,
  isValidAuthEmail,
  mapFirebaseAuthError
} from '../../lib/authHelpers';

export const AccountSecuritySection: React.FC = () => {
  const {
    currentUser,
    changePassword,
    changeAccountEmail,
    linkEmailPasswordAccount,
    language
  } = useStore();
  const isEn = language === 'en';

  const hasPasswordProvider = Boolean(
    currentUser?.providerData.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    currentUser?.providerData.some((p) => p.providerId === 'google.com')
  );

  // Change password state
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);

  // Change email state
  const [emailCurrentPass, setEmailCurrentPass] = useState('');
  const [newEmail, setNewEmail] = useState('');

  // Link email/password for Google-only accounts
  const [linkPassword, setLinkPassword] = useState('');
  const [linkConfirmPassword, setLinkConfirmPassword] = useState('');
  const [showLinkPass, setShowLinkPass] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const newPassStrength = evaluatePasswordStrength(newPass);
  const linkPassStrength = evaluatePasswordStrength(linkPassword);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!curPass) {
      setError(isEn ? 'Please enter your current password.' : 'يرجى إدخال كلمة المرور الحالية.');
      return;
    }
    if (newPass.length < 6) {
      setError(
        isEn
          ? 'New password must be at least 6 characters.'
          : 'كلمة المرور الجديدة يجب أن تتكون من 6 أحرف أو أرقام على الأقل.'
      );
      return;
    }
    if (newPass !== confirmPass) {
      setError(isEn ? 'New passwords do not match.' : 'كلمتا المرور الجديدتان غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      setSuccess(isEn ? 'Password updated successfully!' : 'تم تغيير كلمة المرور بنجاح!');
    } catch (err) {
      setError(mapFirebaseAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const trimmed = newEmail.trim();
    if (!isValidAuthEmail(trimmed)) {
      setError(isEn ? 'Please enter a valid new email address.' : 'يرجى إدخال بريد إلكتروني جديد صالح.');
      return;
    }
    if (currentUser?.email?.toLowerCase() === trimmed.toLowerCase()) {
      setError(
        isEn
          ? 'This is already your current email address.'
          : 'هذا هو بريدك الإلكتروني الحالي بالفعل.'
      );
      return;
    }
    if (hasPasswordProvider && !emailCurrentPass) {
      setError(
        isEn
          ? 'Please enter your current password to verify your identity.'
          : 'يرجى إدخال كلمة المرور الحالية للتحقق من هويتك قبل تغيير البريد.'
      );
      return;
    }
    setBusy(true);
    try {
      await changeAccountEmail(emailCurrentPass, trimmed);
      setEmailCurrentPass('');
      setNewEmail('');
      setSuccess(
        isEn
          ? 'A confirmation link has been sent to your new email address. Open it to complete the change.'
          : 'تم إرسال رابط تأكيد إلى بريدك الإلكتروني الجديد، يرجى فتحه لإتمام تغيير البريد بأمان.'
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!currentUser?.email) return;
    if (linkPassword.length < 6) {
      setError(
        isEn
          ? 'Password must be at least 6 characters.'
          : 'يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.'
      );
      return;
    }
    if (linkPassword !== linkConfirmPassword) {
      setError(isEn ? 'Passwords do not match.' : 'كلمتا المرور غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      await linkEmailPasswordAccount(currentUser.email, linkPassword);
      setLinkPassword('');
      setLinkConfirmPassword('');
      setSuccess(
        isEn
          ? 'Email/Password sign-in has been linked to your account!'
          : 'تم ربط الدخول بالبريد الإلكتروني وكلمة المرور بحسابك بنجاح!'
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Linked sign-in methods summary */}
      <div className="flex flex-wrap gap-2">
        <span className={`px-3 py-1 rounded-full text-[11px] font-bold border ${hasGoogleProvider ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
          Google: {hasGoogleProvider ? (isEn ? 'Linked' : 'مرتبط') : (isEn ? 'Not linked' : 'غير مرتبط')}
        </span>
        <span className={`px-3 py-1 rounded-full text-[11px] font-bold border ${hasPasswordProvider ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
          {isEn ? 'Email & Password:' : 'البريد وكلمة المرور:'}{' '}
          {hasPasswordProvider ? (isEn ? 'Linked' : 'مرتبط') : (isEn ? 'Not linked' : 'غير مرتبط')}
        </span>
      </div>

      {/* Password change OR Link Email/Password */}
      {hasPasswordProvider ? (
        <form onSubmit={handleChangePassword} noValidate className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 sm:p-5 space-y-3">
          <h4 className="font-bold text-sm text-[#2D141E] flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-[#AD647D]" />
            <span>{isEn ? 'Change Password' : 'تغيير كلمة المرور'}</span>
          </h4>

          <div>
            <label className="block font-bold text-gray-700 mb-1">
              {isEn ? 'Current Password' : 'كلمة المرور الحالية'}
            </label>
            <input
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'New Password' : 'كلمة المرور الجديدة'}
              </label>
              <div className="relative">
                <input
                  type={showNewPass ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className={`w-full bg-white border border-[#F8DDE6] rounded-xl py-2 ${isEn ? 'pl-3 pr-9' : 'pr-3 pl-9'} focus:outline-hidden focus:border-[#AD647D]`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  className={`absolute ${isEn ? 'right-2.5' : 'left-2.5'} top-2 text-gray-400 hover:text-gray-600 cursor-pointer`}
                  aria-label={isEn ? 'Toggle password visibility' : 'إظهار أو إخفاء كلمة المرور'}
                >
                  {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {newPass.length > 0 && (
                <p className="text-[10px] mt-1 font-bold text-[#AD647D]">
                  {isEn ? newPassStrength.labelEn : newPassStrength.labelAr}
                </p>
              )}
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Confirm New Password' : 'تأكيد كلمة المرور الجديدة'}
              </label>
              <input
                type={showNewPass ? 'text' : 'password'}
                dir="ltr"
                autoComplete="new-password"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="py-2.5 px-5 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
          >
            {busy ? (isEn ? 'Updating...' : 'جاري التحديث...') : isEn ? 'Update Password' : 'تحديث كلمة المرور'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLinkPassword} noValidate className="bg-[#FFF9FA] border border-[#F8DDE6] rounded-2xl p-4 sm:p-5 space-y-3">
          <h4 className="font-bold text-sm text-[#2D141E] flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-[#AD647D]" />
            <span>{isEn ? 'Add Email & Password Sign-In' : 'ربط تسجيل الدخول بالبريد وكلمة المرور'}</span>
          </h4>
          <p className="text-[11px] text-gray-600 leading-relaxed">
            {isEn
              ? `Link a password to your current verified email (${currentUser?.email || ''}) so you can sign in either with Google or manually with email and password.`
              : `أضف كلمة مرور لحسابك الحالي (${currentUser?.email || ''}) لتتمكن من الدخول بحساب Google أو بالبريد الإلكتروني وكلمة المرور بشكل مستقل.`}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'New Password' : 'كلمة المرور'}
              </label>
              <div className="relative">
                <input
                  type={showLinkPass ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={linkPassword}
                  onChange={(e) => setLinkPassword(e.target.value)}
                  className={`w-full bg-white border border-[#F8DDE6] rounded-xl py-2 ${isEn ? 'pl-3 pr-9' : 'pr-3 pl-9'} focus:outline-hidden focus:border-[#AD647D]`}
                />
                <button
                  type="button"
                  onClick={() => setShowLinkPass((v) => !v)}
                  className={`absolute ${isEn ? 'right-2.5' : 'left-2.5'} top-2 text-gray-400 hover:text-gray-600 cursor-pointer`}
                  aria-label={isEn ? 'Toggle password visibility' : 'إظهار أو إخفاء كلمة المرور'}
                >
                  {showLinkPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {linkPassword.length > 0 && (
                <p className="text-[10px] mt-1 font-bold text-[#AD647D]">
                  {isEn ? linkPassStrength.labelEn : linkPassStrength.labelAr}
                </p>
              )}
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Confirm Password' : 'تأكيد كلمة المرور'}
              </label>
              <input
                type={showLinkPass ? 'text' : 'password'}
                dir="ltr"
                autoComplete="new-password"
                value={linkConfirmPassword}
                onChange={(e) => setLinkConfirmPassword(e.target.value)}
                className="w-full bg-white border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="py-2.5 px-5 bg-[#AD647D] hover:bg-[#8C465F] text-white font-bold rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
          >
            {busy ? (isEn ? 'Linking...' : 'جاري الربط...') : isEn ? 'Link Email/Password' : 'ربط البريد وكلمة المرور'}
          </button>
        </form>
      )}

      {/* Secure Email Change */}
      <form onSubmit={handleChangeEmail} noValidate className="bg-white border border-[#F8DDE6] rounded-2xl p-4 sm:p-5 space-y-3">
        <h4 className="font-bold text-sm text-[#2D141E] flex items-center gap-1.5">
          <Mail className="w-4 h-4 text-[#AD647D]" />
          <span>{isEn ? 'Change Email Address' : 'تغيير البريد الإلكتروني بأمان'}</span>
        </h4>
        <p className="text-[11px] text-gray-500">
          {isEn
            ? 'We send a verification link to your new email address before applying the change.'
            : 'سيتم إرسال رابط تحقق إلى البريد الإلكتروني الجديد ولن يُعتمد التغيير إلا بعد تأكيده.'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-gray-700 mb-1">
              {isEn ? 'New Email Address' : 'البريد الإلكتروني الجديد'}
            </label>
            <input
              type="email"
              dir="ltr"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="new@example.com"
              className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
            />
          </div>

          {hasPasswordProvider && (
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                {isEn ? 'Current Password (required)' : 'كلمة المرور الحالية (للتحقق)'}
              </label>
              <input
                type="password"
                dir="ltr"
                autoComplete="current-password"
                value={emailCurrentPass}
                onChange={(e) => setEmailCurrentPass(e.target.value)}
                className="w-full bg-[#FFF9FA] border border-[#F8DDE6] rounded-xl py-2 px-3 focus:outline-hidden focus:border-[#AD647D]"
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="py-2.5 px-5 bg-white border border-[#AD647D] text-[#AD647D] hover:bg-[#FFF0F4] font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
        >
          {busy ? (isEn ? 'Sending link...' : 'جاري الإرسال...') : isEn ? 'Send Verification Link' : 'إرسال رابط تأكيد البريد الجديد'}
        </button>
      </form>
    </div>
  );
};
