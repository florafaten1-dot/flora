import type { AppLanguage, CustomerAddress, UserProfile } from '../types/index.js';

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
      ? 'Email & password sign-in is currently disabled in the store authentication settings. Please contact store management to activate it.'
      : 'تسجيل الدخول وإنشاء الحساب عبر البريد الإلكتروني وكلمة المرور غير مفعّل حاليًا في إعدادات المصادقة، يرجى التواصل مع إدارة المتجر لتفعيل الخدمة.';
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
      ? 'An account already exists with this email using a different sign-in method. Sign in with that method and link Email/Password from your account settings.'
      : 'هذا البريد الإلكتروني مسجل مسبقًا بطريقة دخول أخرى. يرجى الدخول بها ثم ربط البريد وكلمة المرور من إعدادات الحساب.';
  }
  if (code.includes('provider-already-linked')) {
    return isEn
      ? 'This sign-in method is already linked to your account.'
      : 'طريقة تسجيل الدخول هذه مرتبطة بحسابك بالفعل.';
  }
  if (code.includes('credential-already-in-use')) {
    return isEn
      ? 'This email credential is already associated with another account.'
      : 'بيانات الدخول هذه مرتبطة بحساب آخر بالفعل.';
  }
  if (code.includes('email-change-needs-verification')) {
    return isEn
      ? 'Please verify your new email address via the confirmation link we sent.'
      : 'يرجى تأكيد البريد الإلكتروني الجديد عبر رابط التحقق المرسل إليك.';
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
    out.addresses = sanitizeCustomerAddresses(data.addresses);
  }

  return out;
}

export const FORBIDDEN_OUTSIDE_MAKKAH_KEYWORDS = [
  'جدة', 'الرياض', 'الدمام', 'المدينة', 'الطائف', 'الخبر',
  'تبوك', 'أبها', 'بريدة', 'عنيزة', 'حائل', 'جازان', 'نجران',
  'jeddah', 'riyadh', 'dammam', 'taif', 'khobar', 'madinah', 'medina'
];

export function isValidOptionalMapsUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isMakkahDeliveryLocation(city: string, district: string, details = ''): boolean {
  const c = String(city ?? '').toLowerCase();
  const combined = `${c} ${String(district ?? '').toLowerCase()} ${String(details ?? '').toLowerCase()}`;
  if (!c.includes('مكة') && !c.includes('makkah') && !c.includes('mecca')) return false;
  return !FORBIDDEN_OUTSIDE_MAKKAH_KEYWORDS.some((kw) => combined.includes(kw));
}

export function formatCustomerAddressLine(addr: Partial<CustomerAddress>): string {
  const parts: string[] = [];
  if (addr.street?.trim()) parts.push(`شارع ${addr.street.trim()}`);
  if (addr.buildingNumber?.trim()) parts.push(`مبنى ${addr.buildingNumber.trim()}`);
  if (addr.unitNumber?.trim()) parts.push(`وحدة ${addr.unitNumber.trim()}`);
  if (addr.shortAddress?.trim()) parts.push(`العنوان الوطني: ${addr.shortAddress.trim().toUpperCase()}`);
  if (addr.notes?.trim()) parts.push(addr.notes.trim());
  if (addr.mapsUrl?.trim()) parts.push(addr.mapsUrl.trim());
  return parts.join(' - ').slice(0, 500);
}

export function validateCustomerAddress(
  addr: Partial<CustomerAddress>,
  language: AppLanguage = 'ar'
): AuthValidationResult {
  const isEn = language === 'en';
  const label = String(addr.label ?? '').trim();
  const city = String(addr.city ?? '').trim();
  const district = String(addr.district ?? '').trim();
  const street = String(addr.street ?? '').trim();
  const buildingNumber = String(addr.buildingNumber ?? '').trim();
  const shortAddress = String(addr.shortAddress ?? '').trim();
  const mapsUrl = String(addr.mapsUrl ?? '').trim();

  if (!label) {
    return {
      valid: false,
      error: isEn ? 'Please enter an address label (e.g., Home, Work).' : 'يرجى إدخال اسم للعنوان (مثل: المنزل أو العمل).'
    };
  }
  if (!city || !isMakkahDeliveryLocation(city, district, `${street} ${addr.notes ?? ''}`)) {
    return {
      valid: false,
      error: isEn
        ? 'Delivery is available exclusively inside Makkah Al-Mukarramah.'
        : 'عذرًا، التوصيل متاح داخل أحياء مكة المكرمة فقط.'
    };
  }
  if (!district || district.length < 2) {
    return {
      valid: false,
      error: isEn ? 'Please enter the district inside Makkah.' : 'يرجى إدخال الحي داخل مكة المكرمة.'
    };
  }
  if (!street || street.length < 2) {
    return {
      valid: false,
      error: isEn ? 'Please enter the street name.' : 'يرجى إدخال اسم الشارع.'
    };
  }
  if (!buildingNumber) {
    return {
      valid: false,
      error: isEn ? 'Please enter the building number.' : 'يرجى إدخال رقم المبنى.'
    };
  }
  if (shortAddress && !/^[A-Za-z]{4}\d{4}$/.test(shortAddress.replace(/\s+/g, ''))) {
    return {
      valid: false,
      error: isEn
        ? 'Short national address must match 4 letters followed by 4 digits (e.g., MKAA1234).'
        : 'العنوان الوطني المختصر يجب أن يتكون من 4 أحرف إنجليزية متبوعة بـ 4 أرقام (مثال: MKAA1234).'
    };
  }
  if (mapsUrl && !isValidOptionalMapsUrl(mapsUrl)) {
    return {
      valid: false,
      error: isEn
        ? 'Please enter a valid http/https location link.'
        : 'رابط الموقع الجغرافي غير صالح، يرجى إدخال رابط يبدأ بـ https://'
    };
  }
  return { valid: true };
}

export function sanitizeCustomerAddresses(rawList: unknown[]): CustomerAddress[] {
  const cleaned: CustomerAddress[] = [];
  let hasDefault = false;

  for (const item of rawList.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<CustomerAddress>;
    const id = typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 80)
      : `addr_${cleaned.length + 1}`;
    const mapsUrl = typeof raw.mapsUrl === 'string' && isValidOptionalMapsUrl(raw.mapsUrl)
      ? raw.mapsUrl.trim().slice(0, 500)
      : '';
    const isDefault = Boolean(raw.isDefault) && !hasDefault;
    if (isDefault) hasDefault = true;

    cleaned.push({
      id,
      label: String(raw.label ?? '').trim().slice(0, 60) || 'المنزل',
      city: String(raw.city ?? '').trim().slice(0, 150) || 'مكة المكرمة - حي الحمراء (المنطقة الرئيسية)',
      district: String(raw.district ?? '').trim().slice(0, 150),
      street: String(raw.street ?? '').trim().slice(0, 150),
      buildingNumber: normalizeAuthDigits(String(raw.buildingNumber ?? '')).trim().slice(0, 40),
      ...(raw.unitNumber?.trim() ? { unitNumber: normalizeAuthDigits(raw.unitNumber).trim().slice(0, 40) } : {}),
      ...(raw.shortAddress?.trim() ? { shortAddress: raw.shortAddress.trim().toUpperCase().slice(0, 20) } : {}),
      ...(raw.notes?.trim() ? { notes: raw.notes.trim().slice(0, 300) } : {}),
      ...(mapsUrl ? { mapsUrl } : {}),
      isDefault,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }

  if (cleaned.length > 0 && !hasDefault) {
    cleaned[0].isDefault = true;
  }

  return cleaned;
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
