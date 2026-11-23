/**
 * URL and ID validation / sanitization helpers for Flora Faten Boutique.
 * Prevents XSS / dangerous schemes (javascript:, data:, vbscript:) in admin-managed links
 * and guarantees Firestore-safe ASCII document IDs / slugs.
 */

const FORBIDDEN_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'file:', 'about:', 'blob:'];

export function isSafeNavigationUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;

  // Reject control characters or whitespace tricks used to bypass scheme checks
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();

  for (const scheme of FORBIDDEN_SCHEMES) {
    if (normalized.startsWith(scheme)) {
      return false;
    }
  }

  // Allow clean relative internal paths (not protocol-relative //)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }

  // Allow anchor links (#section)
  if (trimmed.startsWith('#')) {
    return /^[#][a-zA-Z0-9_-]+$/.test(trimmed);
  }

  // Validate explicit URL protocols
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    );
  } catch {
    return false;
  }
}

export function sanitizeNavigationUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!isSafeNavigationUrl(trimmed)) return '';
  return trimmed;
}

export function sanitizeSlugId(input: string, prefix = 'item'): string {
  const cleaned = (input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (cleaned && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return cleaned.slice(0, 80);
  }
  return `${prefix}-${Date.now().toString(36)}`;
}
