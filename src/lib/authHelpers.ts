import type { AppLanguage, UserProfile } from '../types/index.js';

export interface AuthValidationResult {
  valid: boolean;
  error?: string;
}

export interface PasswordStrengthInfo {
  score: 0 | 1 | 2 | 3;
  level: 'weak' | 'medium' | 'strong';
  labelAr: string;
  labelEn: string;
}

/** Converts Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to ASCII 0-9. */
export function normalizeAuthDigits(raw: string): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function isValidAuthEmail(rawEmail: string): boolean {
  const email = String(rawEmail ?? '').trim();
  if (!email || email.length > 200) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Normalizes an optional mobile number (supports Saudi formats & Arabic-Indic digits).
 * Returns `{ valid: true, value }` when empty or valid; `{ valid: false }` otherwise.
 */
export function normalizeOptionalSaudiPhone(rawPhone: string): {
  valid: boolean;
  value: string;
} {
  const cleaned = normalizeAuthDigits(rawPhone).trim();
  if (!cleaned) return { valid: true, value: '' };
  if (cleaned.length > 30) return { valid: false, value: '' };

  // Strip common formatting separators (spaces, dashes, parentheses)
  const compact = cleaned.replace(/[\s\-()]+/g, '');
  if (!/^\+?\d{8,15}$/.test(compact)) {
    return { valid: false, value: '' };
  }

  // Normalize Saudi numbers consistently to 05XXXXXXXX when applicable
  let normalized = compact;
  if (/^009665\d{8}$/.test(compact)) {
    normalized = `0${compact.slice(5)}`;
  } else if (/^\+9665\d{8}$/.test(compact)) {
    normalized = `0${compact.slice(4)}`;
  } else if (/^9665\d{8}$/.test(compact)) {
    normalized = `0${compact.slice(3)}`;
  } else if (/^5\d{8}$/.test(compact)) {
    normalized = `0${compact}`;
  }

  return { valid: true, value: normalized };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthInfo {
  const p = String(password || '');
  if (p.length < 6) {
    return {
      score: 0,
      level: 'weak',
      labelAr: 'ضعيفة (6 أحرف على الأقل)',
      labelEn: 'Weak (min 6 characters)'
    };
  }
  let checks = 0;
  if (p.length >= 8) checks++;
  if (/[a-zA-Z]/.test(p) && /\d/.test(p)) checks++;
  if (/[^a-zA-Z0-9\s]/.test(p) || (/[a-z]/.test(p) && /[A-Z]/.test(p))) checks++;

  if (checks >= 2) {
    return {
      score: 3,
      level: 'strong',
      labelAr: 'كلمة مرور قوية',
      labelEn: 'Strong password'
    };
  }
  if (checks === 1) {
    return {
      score: 2,
      level: 'medium',
      labelAr: 'كلمة مرور متوسطة',
      labelEn: 'Medium password'
    };
  }
  return {
    score: 1,
    level: 'weak',
    labelAr: 'مقبولة — يُنصح بإضافة أرقام وحروف',
    labelEn: 'Fair — add letters and numbers'
  };
}

export function validateLoginInput(
  params: { email: string; password: string },
  language: AppLanguage = 'ar'
): AuthValidationResult {
  const isEn = language === 'en';
  const email = String(params.email ?? '').trim();
  const password = String(params.password ?? '');

  if (!email || !password) {
    return {
      valid: false,
      error: isEn
        ? 'Please enter your email address and password.'
        : 'يرجى إدخال البريد الإلكتروني وكلمة المرور.'
    };
  }
  if (!isValidAuthEmail(email)) {
    return {
      valid: false,
      error: isEn ? 'Please enter a valid email address.' : 'البريد الإلكتروني غير صالح.'
    };
  }
  if (password.length > 256) {
    return {
      valid: false,
      error: isEn ? 'Password is too long.' : 'كلمة المرور غير صالحة.'
    };
  }
  return { valid: true };
}

export function validateRegistrationInput(
  params: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    confirmPassword: string;
    agreeTerms: boolean;
  },
  language: AppLanguage = 'ar'
): AuthValidationResult {
  const isEn = language === 'en';
  const fullName = String(params.fullName ?? '').trim();
  const email = String(params.email ?? '').trim();
  const password = String(params.password ?? '');
  const confirmPassword = String(params.confirmPassword ?? '');

  if (!fullName || fullName.length < 2) {
    return {
      valid: false,
      error: isEn
        ? 'Please enter your full name (at least 2 characters).'
        : 'يرجى إدخال الاسم الكامل (حرفان على الأقل).'
    };
  }
  if (fullName.length > 150) {
    return {
      valid: false,
      error: isEn
        ? 'Full name must not exceed 150 characters.'
        : 'يجب ألا يتجاوز الاسم الكامل 150 حرفًا.'
    };
  }
  if (!email || !isValidAuthEmail(email)) {
    return {
      valid: false,
      error: isEn ? 'Please enter a valid email address.' : 'البريد الإلكتروني غير صالح.'
    };
  }

  const phoneCheck = normalizeOptionalSaudiPhone(params.phone ?? '');
  if (!phoneCheck.valid) {
    return {
      valid: false,
      error: isEn
        ? 'Please enter a valid mobile number (e.g., 05XXXXXXXX) or leave it blank.'
        : 'رقم الجوال غير صالح، يرجى إدخال رقم صحيح مثل 05XXXXXXXX أو تركه فارغًا.'
    };
  }

  if (!password || password.length < 6) {
    return {
      valid: false,
      error: isEn
        ? 'Password is too weak. Use at least 6 characters.'
        : 'كلمة المرور ضعيفة، يجب أن تتكون من 6 أحرف أو أرقام على الأقل.'
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: isEn
        ? 'Password must not exceed 128 characters.'
        : 'يجب ألا تتجاوز كلمة المرور 128 حرفًا.'
    };
  }
  if (password !== confirmPassword) {
    return {
      valid: false,
      error: isEn ? 'Passwords do not match.' : 'كلمتا المرور غير متطابقتين.'
    };
  }
  if (!params.agreeTerms) {
    return {
      valid: false,
      error: isEn
        ? 'Please agree to the Terms & Conditions and Privacy Policy.'
        : 'يرجى الموافقة على الشروط والأحكام وسياسة الخصوصية للمتابعة.'
    };
  }
  return { valid: true };
}

export function validateResetEmailInput(
  rawEmail: string,
  language: AppLanguage = 'ar'
): AuthValidationResult {
  const isEn = language === 'en';
  const email = String(rawEmail ?? '').trim();
  if (!email) {
    return {
      valid: false,
      error: isEn
        ? 'Please enter your email address.'
        : 'يرجى إدخال البريد الإلكتروني لاستعادة كلمة المرور.'
    };
  }
  if (!isValidAuthEmail(email)) {
    return {
      valid: false,
      error: isEn ? 'Please enter a valid email address.' : 'البريد الإلكتروني غير صالح.'
    };
  }
  return { valid: true };
}

export function extractAuthErrorCode(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err.toLowerCase();
  const anyErr = err as { code?: unknown; message?: unknown; error?: { message?: unknown } };
  const parts = [anyErr.code, anyErr.message, anyErr.error?.message]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');
  return parts.toLowerCase();
}

/**
 * Translates any Firebase Auth / REST / network error into a clear Arabic or English message.
 * Strictly NEVER exposes raw technical strings such as "Firebase: Error (auth/...)".
 */
export function mapFirebaseAuthError(err: unknown, language: AppLanguage = 'ar'): string {
  const isEn = language === 'en';
  const code = extractAuthErrorCode(err);

  if (
    code.includes('operation-not-allowed') ||
    code.includes('password_login_disabled') ||
    code.includes('admin_only_operation')
  ) {
    return isEn
      ? 'Registration or email sign-in is temporarily unavailable. Please use Google sign-in or try again later.'
      : 'خدمة التسجيل غير متاحة مؤقتًا، يرجى استخدام تسجيل الدخول عبر Google أو المحاولة لاحقًا.';
  }
  if (code.includes('email-already-in-use') || code.includes('email_exists')) {
    return isEn
      ? 'This email address is already registered. Try signing in or resetting your password.'
      : 'البريد الإلكتروني مستخدم مسبقًا.';
  }
  if (code.includes('invalid-email') || code.includes('invalid_email')) {
    return isEn ? 'Invalid email address.' : 'البريد الإلكتروني غير صالح.';
  }
  if (
    code.includes('wrong-password') ||
    code.includes('invalid-credential') ||
    code.includes('invalid_login_credentials') ||
    code.includes('invalid_password')
  ) {
    return isEn
      ? 'Incorrect email or password.'
      : 'كلمة المرور غير صحيحة أو البريد الإلكتروني غير مطابق.';
  }
  if (code.includes('user-not-found') || code.includes('email_not_found')) {
    return isEn
      ? 'No account found with this email address.'
      : 'لا يوجد حساب مسجل بهذا البريد الإلكتروني.';
  }
  if (code.includes('weak-password') || code.includes('weak_password')) {
    return isEn
      ? 'Password is too weak. Use at least 6 characters.'
      : 'كلمة المرور ضعيفة، يجب أن تتكون من 6 أحرف أو أرقام على الأقل.';
  }
  if (code.includes('missing-password') || code.includes('missing_password')) {
    return isEn ? 'Please enter your password.' : 'يرجى إدخال كلمة المرور.';
  }
  if (code.includes('missing-email') || code.includes('missing_email')) {
    return isEn ? 'Please enter your email address.' : 'يرجى إدخال البريد الإلكتروني.';
  }
  if (code.includes('too-many-requests') || code.includes('too_many_attempts_try_later')) {
    return isEn
      ? 'Too many attempts. Please wait a few minutes and try again.'
      : 'تم إيقاف المحاولات مؤقتًا بسبب كثرة المحاولات، يرجى الانتظار قليلًا ثم المحاولة مجددًا.';
  }
  if (code.includes('user-disabled') || code.includes('user_disabled')) {
    return isEn
      ? 'This account has been disabled. Please contact store support.'
      : 'تم تعطيل هذا الحساب، يرجى التواصل مع دعم المتجر.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return isEn
      ? 'An account already exists with this email using another sign-in method (such as Google).'
      : 'هذا البريد الإلكتروني مرتبط بطريقة دخول أخرى (مثل Google)، يرجى الدخول بنفس الطريقة.';
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return isEn
      ? 'Google sign-in was cancelled before completion.'
      : 'تم إلغاء تسجيل الدخول عبر Google قبل إكماله.';
  }
  if (code.includes('popup-blocked')) {
    return isEn
      ? 'The sign-in popup was blocked by your browser. Please allow popups and try again.'
      : 'تم حظر نافذة تسجيل الدخول المنبثقة من المتصفح، يرجى السماح بها ثم المحاولة مجددًا.';
  }
  if (code.includes('unauthorized-domain') || code.includes('invalid_continue_uri')) {
    return isEn
      ? 'Sign-in is not yet authorized on this domain. Please try again shortly or contact support.'
      : 'خدمة تسجيل الدخول غير متاحة حاليًا على هذا النطاق، يرجى التواصل مع إدارة المتجر.';
  }
  if (
    code.includes('network-request-failed') ||
    code.includes('failed to fetch') ||
    code.includes('auth_timeout') ||
    code.includes('timeout')
  ) {
    return isEn
      ? 'Unable to connect to the server. Please try again.'
      : 'تعذر الاتصال بالخادم، يرجى المحاولة مجددًا.';
  }
  if (code.includes('requires-recent-login')) {
    return isEn
      ? 'For your security, please sign in again to complete this action.'
      : 'لأسباب أمنية، يرجى تسجيل الدخول مجددًا لإتمام هذا الإجراء.';
  }
  if (
    code.includes('quota-exceeded') ||
    code.includes('internal-error') ||
    code.includes('configuration-not-found')
  ) {
    return isEn
      ? 'Authentication service is temporarily unavailable. Please try again shortly.'
      : 'خدمة التسجيل غير متاحة مؤقتًا، يرجى المحاولة بعد قليل.';
  }
  if (code.includes('permission-denied') || code.includes('missing or insufficient permissions')) {
    return isEn
      ? 'Unable to save your account details right now. Please try again.'
      : 'تعذر حفظ بيانات الحساب حاليًا، يرجى المحاولة مجددًا.';
  }

  return isEn
    ? 'Unable to complete the request right now. Please try again.'
    : 'تعذر إتمام الطلب حاليًا، يرجى المحاولة مجددًا.';
}

/**
 * Strictly whitelists customer-editable profile fields so updates can NEVER alter
 * role, status, uid, email, or accidentally persist sensitive credentials.
 */
export function sanitizeProfileUpdatePayload(data: Partial<UserProfile>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  if (typeof data.displayName === 'string') {
    out.displayName = data.displayName.trim().slice(0, 150);
  }
  if (typeof data.phone === 'string') {
    const phoneCheck = normalizeOptionalSaudiPhone(data.phone);
    out.phone = phoneCheck.valid ? phoneCheck.value.slice(0, 30) : '';
  }
  if (typeof data.defaultAddress === 'string') {
    out.defaultAddress = data.defaultAddress.trim().slice(0, 500);
  }
  if (typeof data.district === 'string') {
    out.district = data.district.trim().slice(0, 150);
  }
  if (typeof data.photoURL === 'string') {
    const trimmed = data.photoURL.trim();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) {
      out.photoURL = trimmed.slice(0, 1000);
    }
  }
  if (typeof data.marketingOptIn === 'boolean') {
    out.marketingOptIn = data.marketingOptIn;
  }
  if (typeof data.emailVerified === 'boolean') {
    out.emailVerified = data.emailVerified;
  }
  if (Array.isArray(data.wishlist)) {
    out.wishlist = Array.from(
      new Set(data.wishlist.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, 200);
  }
  if (Array.isArray(data.addresses)) {
    out.addresses = data.addresses.slice(0, 30);
  }

  return out;
}

// Lightweight in-memory anti-spam cooldown tracker (never stores credentials or PII)
const attemptTimestamps = new Map<string, number[]>();

export function checkAuthAttemptCooldown(
  actionKey: string,
  options?: { maxAttempts?: number; windowMs?: number; nowMs?: number }
): { allowed: boolean; waitSeconds: number } {
  const maxAttempts = options?.maxAttempts ?? 5;
  const windowMs = options?.windowMs ?? 60_000;
  const now = options?.nowMs ?? Date.now();
  const prev = (attemptTimestamps.get(actionKey) ?? []).filter((ts) => now - ts < windowMs);
  attemptTimestamps.set(actionKey, prev);

  if (prev.length >= maxAttempts) {
    const oldest = prev[0];
    const remainingMs = Math.max(1000, windowMs - (now - oldest));
    return { allowed: false, waitSeconds: Math.ceil(remainingMs / 1000) };
  }
  return { allowed: true, waitSeconds: 0 };
}

export function recordAuthAttempt(actionKey: string, nowMs = Date.now()): void {
  const prev = attemptTimestamps.get(actionKey) ?? [];
  prev.push(nowMs);
  attemptTimestamps.set(actionKey, prev.slice(-20));
}

export function resetAuthAttemptCooldown(actionKey: string): void {
  attemptTimestamps.delete(actionKey);
}
