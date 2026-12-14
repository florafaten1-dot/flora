/**
 * Pure server/shared sanitization & validation helpers for Flora Faten Email Center.
 * Protects against XSS, header CRLF injection, unsafe URL schemes, and template injection.
 */

const ALLOWED_HTML_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'blockquote',
  'hr',
  'span',
  'div',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img'
]);

const SELF_CLOSING_TAGS = new Set(['br', 'hr', 'img']);

export function escapeEmailHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeaderText(input: unknown, maxLength = 220): string {
  return String(input ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeEmailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = sanitizeHeaderText(raw, 254);
  if (!cleaned) return null;

  // Handle "Display Name <user@domain.tld>" format safely
  const angleMatch = cleaned.match(/<([^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)>$/);
  const candidate = angleMatch ? angleMatch[1].trim() : cleaned;

  if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(candidate)) {
    return null;
  }
  return candidate.toLowerCase();
}

export function sanitizeFromHeader(raw: unknown, fallbackEmail: string): string {
  const cleaned = sanitizeHeaderText(raw, 254);
  if (!cleaned) return fallbackEmail;

  const angleMatch = cleaned.match(/^([^<>]{1,100})<([^<>]+)>$/);
  if (angleMatch) {
    const label = angleMatch[1].replace(/["<>]/g, '').trim();
    const addr = sanitizeEmailAddress(angleMatch[2]);
    if (addr) {
      return label ? `${label} <${addr}>` : addr;
    }
  }

  const pure = sanitizeEmailAddress(cleaned);
  return pure || fallbackEmail;
}

export function sanitizeSafeEmailUrl(raw: unknown, fallback = 'https://www.florafaten.store'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    if (trimmed.startsWith('/')) {
      return `https://www.florafaten.store${trimmed}`;
    }
  }
  return fallback;
}

/**
 * Strips dangerous HTML elements (`script`, `iframe`, `style`, `object`, `embed`, `svg`, `form`),
 * inline event handlers (`on*`), `javascript:` / `data:` URLs, and unsafe CSS expressions.
 */
export function sanitizeEmailHtml(rawHtml: unknown, maxLength = 80000): string {
  if (typeof rawHtml !== 'string') return '';
  let html = rawHtml.slice(0, maxLength);

  // 1. Remove high-risk block elements and their contents completely
  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*(script|style|iframe|object|embed|applet|svg|math|form|input|button|textarea|select|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|applet|svg|math|form|input|button|textarea|select|meta|link|base)[^>]*\/?\s*>/gi, '');

  // 2. Sanitize remaining tags strictly against allowlist
  html = html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (fullMatch, rawTag, rawAttrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_HTML_TAGS.has(tag)) {
      return '';
    }
    const isClosing = fullMatch.startsWith('</');
    if (isClosing) {
      return SELF_CLOSING_TAGS.has(tag) ? '' : `</${tag}>`;
    }

    const safeAttrs: string[] = [];

    if (tag === 'a') {
      const hrefMatch = String(rawAttrs || '').match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
      const safeHref = sanitizeSafeEmailUrl(rawHref, '');
      if (safeHref) {
        safeAttrs.push(`href="${escapeEmailHtml(safeHref)}"`);
        safeAttrs.push('target="_blank"');
        safeAttrs.push('rel="noopener noreferrer"');
      }
    }

    if (tag === 'img') {
      const srcMatch = String(rawAttrs || '').match(/src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const altMatch = String(rawAttrs || '').match(/alt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const rawSrc = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '') : '';
      const safeSrc = sanitizeSafeEmailUrl(rawSrc, '');
      if (!safeSrc) {
        return '';
      }
      safeAttrs.push(`src="${escapeEmailHtml(safeSrc)}"`);
      if (altMatch) {
        safeAttrs.push(`alt="${escapeEmailHtml(altMatch[1] ?? altMatch[2] ?? '')}"`);
      }
      safeAttrs.push('style="max-width:100%;height:auto;border-radius:12px;"');
    }

    if (tag === 'div' || tag === 'p' || tag === 'span') {
      const dirMatch = String(rawAttrs || '').match(/dir\s*=\s*(?:"(rtl|ltr|auto)"|'(rtl|ltr|auto)')/i);
      if (dirMatch) {
        safeAttrs.push(`dir="${(dirMatch[1] || dirMatch[2]).toLowerCase()}"`);
      }
    }

    const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
    return SELF_CLOSING_TAGS.has(tag) ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
  });

  return html.trim();
}

export function stripHtmlToText(rawHtml: unknown): string {
  if (typeof rawHtml !== 'string') return '';
  return rawHtml
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr|h1|h2|h3|h4)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function interpolateTemplateVariables(
  templateText: string,
  variables: Record<string, string | number | undefined | null>,
  escapeValues = true
): string {
  return String(templateText || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const val = variables[key];
    if (val === undefined || val === null) return '';
    const str = String(val);
    return escapeValues ? escapeEmailHtml(str) : str;
  });
}

export function buildSubscriberDocId(email: string): string {
  const normalized = sanitizeEmailAddress(email) || email.trim().toLowerCase();
  const safeSlug = normalized.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90);
  // Deterministic safe doc ID matching firestore rules ^[a-zA-Z0-9_-]+$
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return `sub_${safeSlug}_${hash.toString(36)}`;
}
