import QRCode from 'qrcode';

export interface QrRenderOptions {
  width?: number;
  margin?: number;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

/**
 * Generates a high-contrast, crisp QR code PNG data URL encoding the permanent URL cleanly.
 * Uses pure black on pure white with wide quiet-zone margin for reliable camera scanning.
 */
export async function generateCleanQrDataUrl(
  url: string,
  options: QrRenderOptions = {}
): Promise<string> {
  const { width = 640, margin = 4, errorCorrectionLevel = 'M' } = options;
  return QRCode.toDataURL(url, {
    width,
    margin,
    errorCorrectionLevel,
    color: {
      dark: '#000000',
      light: '#FFFFFF'
    }
  });
}

/**
 * Node / Server / Test helper that returns a raw PNG Buffer for crisp optical QR decode testing.
 */
export async function generateCleanQrPngBuffer(
  url: string,
  options: QrRenderOptions = {}
): Promise<Buffer> {
  const { width = 512, margin = 4, errorCorrectionLevel = 'M' } = options;
  return QRCode.toBuffer(url, {
    type: 'png',
    width,
    margin,
    errorCorrectionLevel,
    color: {
      dark: '#000000',
      light: '#FFFFFF'
    }
  });
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const consumedWords = lines.join(' ').split(/\s+/).length;
    if (consumedWords < words.length) {
      lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[….]$/, '')}…`;
    }
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadSafeImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
    img.src = src;
  });
}

export interface BrandedQrCardOptions {
  type: 'product' | 'package';
  itemName: string;
  url: string;
  storeName?: string;
  logoUrl?: string;
}

/**
 * Renders a luxury branded printable PNG card containing:
 * - Flora Faten white, dusty rose (#AD647D), and gold (#C9A46A) identity
 * - Optional store logo badge at top (never overlapping QR)
 * - Unobstructed, high-contrast scannable QR code on pure white surface
 * - Item name + localized scan instruction ("امسحي الرمز لمشاهدة المنتج / الباقة")
 */
export async function generateBrandedQrCardDataUrl(
  options: BrandedQrCardOptions
): Promise<string> {
  const {
    type,
    itemName,
    url,
    storeName = 'Flora Faten',
    logoUrl
  } = options;

  const width = 1000;
  const height = 1320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return generateCleanQrDataUrl(url, { width: 800, margin: 4 });
  }

  // Wait briefly for web fonts if available
  try {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((r) => setTimeout(r, 800))
      ]);
    }
  } catch {
    // continue
  }

  // 1. Luxury ivory/blush background card
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#FFFDFD');
  bgGrad.addColorStop(0.5, '#FFF9FB');
  bgGrad.addColorStop(1, '#FFF5F8');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  drawRoundedRect(ctx, 36, 36, width - 72, height - 72, 44);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#F8DDE6';
  ctx.stroke();

  // Inner gold hairline border
  drawRoundedRect(ctx, 54, 54, width - 108, height - 108, 34);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#C9A46A';
  ctx.stroke();

  // Top blush-pink accent band inside card
  ctx.save();
  drawRoundedRect(ctx, 54, 54, width - 108, 220, 34);
  ctx.clip();
  const topGrad = ctx.createLinearGradient(54, 54, width - 54, 274);
  topGrad.addColorStop(0, '#FFF4F7');
  topGrad.addColorStop(0.5, '#FFF9FA');
  topGrad.addColorStop(1, '#FFF8EE');
  ctx.fillStyle = topGrad;
  ctx.fillRect(54, 54, width - 108, 220);
  ctx.restore();

  // Optional store logo emblem
  const loadedLogo = logoUrl ? await loadSafeImage(logoUrl) : null;
  const emblemCenterY = 148;
  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2, emblemCenterY, 46, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#C9A46A';
  ctx.stroke();

  if (loadedLogo) {
    ctx.beginPath();
    ctx.arc(width / 2, emblemCenterY, 41, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(loadedLogo, width / 2 - 41, emblemCenterY - 41, 82, 82);
  } else {
    // Draw refined minimalist floral petal mark
    ctx.fillStyle = '#AD647D';
    ctx.font = 'bold 34px "Cairo", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✿', width / 2, emblemCenterY + 2);
  }
  ctx.restore();

  // Brand title
  ctx.textAlign = 'center';
  ctx.fillStyle = '#2D141E';
  ctx.font = '800 34px "Playfair Display", "Cairo", Georgia, serif';
  ctx.fillText(storeName.includes('فلورا') ? 'Flora Faten | فلورا فاتن' : `${storeName} | فلورا فاتن`, width / 2, 232);

  // Subtitle hairline
  ctx.fillStyle = '#9A7432';
  ctx.font = '700 20px "Cairo", Arial, sans-serif';
  ctx.fillText(
    type === 'package' ? '✦ باقة هدايا منسقة ✦' : '✦ تشكيلة فاخرة من الورد والهدايا ✦',
    width / 2,
    268
  );

  // Item Name (up to 2 lines)
  ctx.fillStyle = '#2D141E';
  ctx.font = '800 40px "Cairo", Arial, sans-serif';
  const titleLines = wrapCanvasLines(ctx, itemName, width - 180, 2);
  let nextY = 350;
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, nextY);
    nextY += 54;
  }

  // Dedicated pure-white QR zone with quiet border (NEVER overlaid!)
  const qrBoxSize = 620;
  const qrBoxX = (width - qrBoxSize) / 2;
  const qrBoxY = titleLines.length > 1 ? 450 : 425;

  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 32);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#E7A0B4';
  ctx.stroke();

  const qrDataUrl = await generateCleanQrDataUrl(url, {
    width: 560,
    margin: 4,
    errorCorrectionLevel: 'M'
  });
  const qrImage = await loadSafeImage(qrDataUrl);
  if (qrImage) {
    const padding = 28;
    ctx.drawImage(
      qrImage,
      qrBoxX + padding,
      qrBoxY + padding,
      qrBoxSize - padding * 2,
      qrBoxSize - padding * 2
    );
  }

  // Scan Instruction Prompt Badge
  const promptText =
    type === 'package' ? 'امسحي الرمز لمشاهدة الباقة' : 'امسحي الرمز لمشاهدة المنتج';
  const badgeY = qrBoxY + qrBoxSize + 44;
  const badgeW = 540;
  const badgeH = 74;
  drawRoundedRect(ctx, (width - badgeW) / 2, badgeY, badgeW, badgeH, 22);
  const btnGrad = ctx.createLinearGradient((width - badgeW) / 2, badgeY, (width + badgeW) / 2, badgeY);
  btnGrad.addColorStop(0, '#AD647D');
  btnGrad.addColorStop(1, '#8C465F');
  ctx.fillStyle = btnGrad;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px "Cairo", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(promptText, width / 2, badgeY + badgeH / 2 + 2);

  // Footer domain
  let displayHost = 'www.florafaten.store';
  try {
    displayHost = new URL(url).hostname;
  } catch {
    // keep default
  }
  ctx.fillStyle = '#9A7432';
  ctx.font = '600 21px "Cairo", monospace';
  ctx.fillText(displayHost, width / 2, height - 92);

  return canvas.toDataURL('image/png');
}

export function downloadDataUrlAsFile(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Opens browser print dialog for a branded QR card using an offscreen iframe
 * (never relies on window.open popups).
 */
export function printQrCardSheet(params: {
  title: string;
  cardDataUrl: string;
  url: string;
}): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const safeTitle = params.title.replace(/[<>&"']/g, '');
  const safeUrl = params.url.replace(/[<>&"']/g, '');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} - QR</title>
  <style>
    @page { size: auto; margin: 12mm; }
    body {
      margin: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      font-family: Tahoma, Arial, sans-serif;
      background: #ffffff;
      color: #2D141E;
    }
    img { max-width: 420px; width: 100%; height: auto; border-radius: 16px; }
    .url { margin-top: 10px; font-size: 11px; color: #777; font-family: monospace; word-break: break-all; }
  </style>
</head>
<body>
  <img src="${params.cardDataUrl}" alt="${safeTitle}" />
  <div class="url">${safeUrl}</div>
</body>
</html>`;

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  setTimeout(triggerPrint, 350);
}
