import crypto from 'node:crypto';
import { PNG } from 'pngjs';

export const MAX_SERVER_REVIEW_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION_PX = 10000;

export interface ServerImageValidationResult {
  valid: boolean;
  error?: string;
  detectedMime?: 'image/jpeg' | 'image/png' | 'image/webp';
  width?: number;
  height?: number;
  sha256?: string;
  byteLength?: number;
}

const SCRIPT_INJECTION_PATTERNS = [
  '<script',
  '</script',
  '<?php',
  '<svg',
  '<!doctype html',
  '<html',
  'javascript:'
];

function hasDangerousTextPrefixOrHeader(buffer: Buffer): boolean {
  const headText = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').toLowerCase();
  const tailText = buffer
    .subarray(Math.max(0, buffer.length - 512))
    .toString('utf8')
    .toLowerCase();

  const trimmedHead = headText.trimStart();
  if (
    trimmedHead.startsWith('<svg') ||
    trimmedHead.startsWith('<?xml') ||
    trimmedHead.startsWith('<!doctype') ||
    trimmedHead.startsWith('<html') ||
    trimmedHead.startsWith('<script') ||
    trimmedHead.startsWith('<?php')
  ) {
    return true;
  }

  return SCRIPT_INJECTION_PATTERNS.some((pat) => headText.includes(pat) || tailText.includes(pat));
}

function parseJpegStructure(buffer: Buffer): { valid: boolean; width?: number; height?: number; reason?: string } {
  if (buffer.length < 16) return { valid: false, reason: 'ملف JPEG قصير جداً أو تالف.' };
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
    return { valid: false, reason: 'توقيع JPEG غير صالح.' };
  }

  let offset = 2;
  let width = 0;
  let height = 0;
  let foundSof = false;
  let foundSos = false;

  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      return { valid: false, reason: 'بنية مقاطع JPEG غير صالحة.' };
    }

    // Skip fill bytes 0xFF
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset++;
    }
    if (offset >= buffer.length) break;

    const marker = buffer[offset];
    offset++;

    // EOI or standalone markers (RST0-RST7, TEM)
    if (marker === 0xd9) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    // SOS (Start of Scan) means compressed image bitstream follows until EOI
    if (marker === 0xda) {
      foundSos = true;
      break;
    }

    if (offset + 2 > buffer.length) {
      return { valid: false, reason: 'رأس مقطع JPEG مقطوع.' };
    }

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      return { valid: false, reason: 'طول مقطع JPEG غير صالح.' };
    }

    // SOF markers (Baseline, Extended, Progressive, etc.)
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && segmentLength >= 7) {
      height = buffer.readUInt16BE(offset + 3);
      width = buffer.readUInt16BE(offset + 5);
      foundSof = true;
    }

    offset += segmentLength;
  }

  if (
    !foundSof ||
    !foundSos ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_IMAGE_DIMENSION_PX ||
    height > MAX_IMAGE_DIMENSION_PX
  ) {
    return { valid: false, reason: 'تعذر التحقق من أبعاد أو بنية صورة JPEG.' };
  }

  return { valid: true, width, height };
}

function parseWebpStructure(buffer: Buffer): { valid: boolean; width?: number; height?: number; reason?: string } {
  if (buffer.length < 30) return { valid: false, reason: 'ملف WebP قصير جداً أو تالف.' };
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff !== 'RIFF' || webp !== 'WEBP') {
    return { valid: false, reason: 'توقيع WebP غير صالح.' };
  }

  const riffPayloadSize = buffer.readUInt32LE(4);
  if (riffPayloadSize + 8 > buffer.length || riffPayloadSize < 20) {
    return { valid: false, reason: 'حجم حاوية WebP غير متطابق أو تالف.' };
  }

  const chunkType = buffer.subarray(12, 16).toString('ascii');
  let width = 0;
  let height = 0;

  if (chunkType === 'VP8X' && buffer.length >= 30) {
    width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
  } else if (chunkType === 'VP8 ' && buffer.length >= 30) {
    // Keyframe start code 9D 01 2A at offset 23..25
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) {
      return { valid: false, reason: 'ترويسة إطار VP8 غير صالحة.' };
    }
    width = buffer.readUInt16LE(26) & 0x3fff;
    height = buffer.readUInt16LE(28) & 0x3fff;
  } else if (chunkType === 'VP8L' && buffer.length >= 25) {
    if (buffer[20] !== 0x2f) {
      return { valid: false, reason: 'ترويسة إطار VP8L غير صالحة.' };
    }
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    width = 1 + (b0 | ((b1 & 0x3f) << 8));
    height = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
  } else {
    return { valid: false, reason: 'نوع مقطع WebP غير مدعوم.' };
  }

  if (width <= 0 || height <= 0 || width > MAX_IMAGE_DIMENSION_PX || height > MAX_IMAGE_DIMENSION_PX) {
    return { valid: false, reason: 'أبعاد صورة WebP غير صالحة.' };
  }

  return { valid: true, width, height };
}

export function validateReviewImageBuffer(
  buffer: Buffer,
  declaredMime?: string
): ServerImageValidationResult {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'بيانات الصورة فارغة أو تالفة.' };
  }
  if (buffer.length > MAX_SERVER_REVIEW_IMAGE_BYTES) {
    return { valid: false, error: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).' };
  }

  if (hasDangerousTextPrefixOrHeader(buffer)) {
    return { valid: false, error: 'تم رفض الملف لاحتوائه على ترويسة نصية أو برمجية غير آمنة.' };
  }

  const normalizedDeclared = declaredMime
    ? declaredMime.toLowerCase().trim() === 'image/jpg'
      ? 'image/jpeg'
      : declaredMime.toLowerCase().trim()
    : undefined;

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  // 1. Check PNG (strict full decode via pngjs)
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    if (normalizedDeclared && normalizedDeclared !== 'image/png') {
      return { valid: false, error: 'نوع الملف المعلن لا يطابق محتوى PNG الحقيقي.' };
    }
    try {
      const parsed = PNG.sync.read(buffer);
      if (
        !parsed.width ||
        !parsed.height ||
        parsed.width > MAX_IMAGE_DIMENSION_PX ||
        parsed.height > MAX_IMAGE_DIMENSION_PX
      ) {
        return { valid: false, error: 'أبعاد صورة PNG غير صالحة.' };
      }
      return {
        valid: true,
        detectedMime: 'image/png',
        width: parsed.width,
        height: parsed.height,
        sha256,
        byteLength: buffer.length
      };
    } catch {
      return { valid: false, error: 'تعذر فك تشفير صورة PNG على الخادم؛ الملف تالف أو مزوّر.' };
    }
  }

  // 2. Check JPEG
  if (buffer.length >= 16 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    if (normalizedDeclared && normalizedDeclared !== 'image/jpeg') {
      return { valid: false, error: 'نوع الملف المعلن لا يطابق محتوى JPEG الحقيقي.' };
    }
    const jpegCheck = parseJpegStructure(buffer);
    if (!jpegCheck.valid) {
      return { valid: false, error: jpegCheck.reason || 'صورة JPEG غير صالحة.' };
    }
    return {
      valid: true,
      detectedMime: 'image/jpeg',
      width: jpegCheck.width,
      height: jpegCheck.height,
      sha256,
      byteLength: buffer.length
    };
  }

  // 3. Check WebP
  if (
    buffer.length >= 16 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    if (normalizedDeclared && normalizedDeclared !== 'image/webp') {
      return { valid: false, error: 'نوع الملف المعلن لا يطابق محتوى WebP الحقيقي.' };
    }
    const webpCheck = parseWebpStructure(buffer);
    if (!webpCheck.valid) {
      return { valid: false, error: webpCheck.reason || 'صورة WebP غير صالحة.' };
    }
    return {
      valid: true,
      detectedMime: 'image/webp',
      width: webpCheck.width,
      height: webpCheck.height,
      sha256,
      byteLength: buffer.length
    };
  }

  return {
    valid: false,
    error: 'صيغة الصورة غير صالحة أو مزوّرة. يُسمح فقط بصور JPEG أو PNG أو WebP حقيقية وسليمة.'
  };
}
