/**
 * Pure TypeScript safe ZIP image extractor using Web APIs (`DecompressionStream('deflate-raw')`).
 * Works natively in modern browsers AND Node.js 22+ without any third-party ZIP dependency
 * and without hitting serverless request body limits for 150+ image archives.
 *
 * Security defenses:
 * - Verifies ZIP Local File Header & End of Central Directory signatures.
 * - Rejects encrypted archives, Zip64 overflow tampering, and broken headers.
 * - Defends against Zip Slip / Path Traversal (`..`, leading `/`, `\`, drive letters, null bytes).
 * - Defends against Zip Bombs via file count, entry size, total uncompressed size,
 *   compression ratio checks, AND live streaming byte caps during actual decompression.
 * - Strict extension allowlist (`.jpg`, `.jpeg`, `.png`, `.webp`) + magic-byte verification
 *   + dangerous text/script header scanning (blocks SVG, HTML, PHP, JS, executables, nested ZIPs).
 */

export const MAX_ZIP_ARCHIVE_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_ZIP_ENTRIES = 600;
export const MAX_ZIP_IMAGE_FILES = 200;
export const MAX_ZIP_SINGLE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB (matches server limit)
export const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 180 * 1024 * 1024; // 180 MB
export const MAX_ZIP_COMPRESSION_RATIO = 20;

const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const DANGEROUS_EXT_RE = /\.(svg|html?|xhtml|xml|js|mjs|cjs|ts|php\d?|py|rb|sh|bat|cmd|ps1|exe|dll|so|dylib|jar|zip|rar|7z|tar|gz|xlsm|docm|vbs|vbe|hta)$/i;

const DANGEROUS_TEXT_PATTERNS = [
  '<script',
  '</script',
  '<?php',
  '<svg',
  '<!doctype html',
  '<html',
  'javascript:'
];

export interface ExtractedZipImage {
  /** Safe basename (e.g., `FF-001_1.jpg`) */
  filename: string;
  /** Safe normalized relative folder path inside ZIP if any (e.g., `FF-001`) */
  folderPath: string;
  /** Full safe display path */
  relativePath: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Uint8Array;
  size: number;
}

export interface RejectedZipEntry {
  name: string;
  reason: string;
}

export interface ZipExtractProgress {
  done: number;
  total: number;
  percent: number;
  currentFile?: string;
}

export interface ZipExtractResult {
  images: ExtractedZipImage[];
  rejected: RejectedZipEntry[];
  ignoredSystemCount: number;
  totalEntriesScanned: number;
  totalUncompressedBytes: number;
}

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function decodeAsciiLower(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  const limit = Math.min(end, bytes.length);
  for (let i = Math.max(0, start); i < limit; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out.toLowerCase();
}

export function isUnsafeZipPath(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0')) return true;
  if (rawPath.startsWith('/') || rawPath.startsWith('\\')) return true;
  if (/^[a-zA-Z]:/.test(rawPath)) return true;
  const normalized = rawPath.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return segments.some((seg) => seg === '..');
}

function isOsJunkEntry(normalizedPath: string): boolean {
  const lower = normalizedPath.toLowerCase();
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) return true;
  const base = lower.split('/').pop() || '';
  if (base === '.ds_store' || base === 'thumbs.db' || base === 'desktop.ini') return true;
  if (base.startsWith('._')) return true;
  return false;
}

/**
 * Validates raw image bytes against real JPEG/PNG/WebP magic signatures
 * and rejects disguised scripts, SVG, HTML, or PHP payloads.
 */
export function detectSafeImageMimeFromBytes(
  bytes: Uint8Array
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!bytes || bytes.length < 16) return null;

  const headText = decodeAsciiLower(bytes, 0, Math.min(bytes.length, 256));
  const tailText = decodeAsciiLower(bytes, Math.max(0, bytes.length - 256), bytes.length);
  const trimmedHead = headText.trimStart();
  if (
    trimmedHead.startsWith('<svg') ||
    trimmedHead.startsWith('<?xml') ||
    trimmedHead.startsWith('<!doctype') ||
    trimmedHead.startsWith('<html') ||
    trimmedHead.startsWith('<script') ||
    trimmedHead.startsWith('<?php')
  ) {
    return null;
  }
  if (DANGEROUS_TEXT_PATTERNS.some((pat) => headText.includes(pat) || tailText.includes(pat))) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 16 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 20 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

function sanitizeSafeSegment(seg: string): string {
  return String(seg || '')
    .replace(/[\0<>:"|?*\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 120);
}

/**
 * Inflates raw DEFLATE bytes with a HARD live output cap so forged ZIP headers
 * (advertising a small uncompressedSize) cannot cause a Zip Bomb memory spike.
 */
async function inflateDeflateRawBounded(
  compressed: Uint8Array,
  maxBytes: number
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('متصفحك أو بيئة التشغيل لا تدعم فك ضغط ملفات ZIP (DecompressionStream).');
  }

  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  // Write compressed bytes asynchronously without blocking reading
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  let writeError: unknown = null;
  const writePromise = writer
    .write(copy)
    .then(() => writer.close())
    .catch((err) => {
      writeError = err;
    });

  const chunks: Uint8Array[] = [];
  let totalRead = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalRead += value.byteLength;
      if (totalRead > maxBytes) {
        await reader.cancel('zip_bomb_cap').catch(() => undefined);
        await writePromise;
        throw new Error('حجم الصورة المفكوكة يتجاوز الحد الأقصى الآمن (5 ميجابايت) — تم إيقاف الاستخراج.');
      }
      chunks.push(value);
    }
    await writePromise;
    if (writeError) throw writeError;
  } catch (err: any) {
    await reader.cancel('inflate_error').catch(() => undefined);
    await writePromise;
    throw err;
  }

  const out = new Uint8Array(totalRead);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Extracts validated product images (JPEG/JPG/PNG/WebP) from a ZIP ArrayBuffer.
 */
export async function extractImagesFromZipBuffer(
  arrayBuffer: ArrayBuffer,
  options?: {
    maxImages?: number;
    maxArchiveBytes?: number;
    maxSingleImageBytes?: number;
    maxTotalUncompressedBytes?: number;
    maxCompressionRatio?: number;
    onProgress?: (progress: ZipExtractProgress) => void;
  }
): Promise<ZipExtractResult> {
  const maxImages = options?.maxImages ?? MAX_ZIP_IMAGE_FILES;
  const maxArchiveBytes = options?.maxArchiveBytes ?? MAX_ZIP_ARCHIVE_BYTES;
  const maxSingleImageBytes = options?.maxSingleImageBytes ?? MAX_ZIP_SINGLE_IMAGE_BYTES;
  const maxTotalUncompressedBytes =
    options?.maxTotalUncompressedBytes ?? MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES;
  const maxCompressionRatio = options?.maxCompressionRatio ?? MAX_ZIP_COMPRESSION_RATIO;

  if (!arrayBuffer || arrayBuffer.byteLength < 22) {
    throw new Error('ملف ZIP تالف أو فارغ.');
  }
  if (arrayBuffer.byteLength > maxArchiveBytes) {
    throw new Error(`حجم ملف ZIP يتجاوز الحد الأقصى المسموح به (${Math.round(maxArchiveBytes / (1024 * 1024))} ميجابايت).`);
  }

  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  // Must start with ZIP Local File Header PK\x03\x04
  if (readUint32LE(view, 0) !== 0x04034b50) {
    throw new Error('الملف المرفوع ليس ملف ZIP حقيقياً.');
  }

  // Locate EOCD signature PK\x05\x06 in the last 64KB + 22 bytes
  const searchStart = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (readUint32LE(view, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('بنية ملف ZIP غير صالحة أو الأرشيف مقطوع.');
  }

  const totalEntries = readUint16LE(view, eocdOffset + 10);
  const cdSize = readUint32LE(view, eocdOffset + 12);
  const cdOffset = readUint32LE(view, eocdOffset + 16);

  if (totalEntries === 0) {
    throw new Error('ملف ZIP لا يحتوي على أي ملفات.');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      `ملف ZIP يحتوي على عدد مفرط من الملفات الداخلية (${totalEntries}) — الحد الأقصى ${MAX_ZIP_ENTRIES} ملفاً لحماية الذاكرة.`
    );
  }
  if (cdOffset + cdSize > bytes.length) {
    throw new Error('فهرس ملف ZIP تالف أو غير مكتمل.');
  }

  const images: ExtractedZipImage[] = [];
  const rejected: RejectedZipEntry[] = [];
  let ignoredSystemCount = 0;
  let totalUncompressedBytes = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.length || readUint32LE(view, cursor) !== 0x02014b50) {
      throw new Error('تم اكتشاف فهرس غير صالح داخل ملف ZIP.');
    }

    const gpFlags = readUint16LE(view, cursor + 8);
    const method = readUint16LE(view, cursor + 10);
    const compressedSize = readUint32LE(view, cursor + 20);
    const declaredUncompressed = readUint32LE(view, cursor + 24);
    const nameLen = readUint16LE(view, cursor + 28);
    const extraLen = readUint16LE(view, cursor + 30);
    const commentLen = readUint16LE(view, cursor + 32);
    const localHeaderOffset = readUint32LE(view, cursor + 42);

    if (cursor + 46 + nameLen > bytes.length) {
      throw new Error('اسم أحد الملفات داخل أرشيف ZIP مقطوع.');
    }

    const rawEntryName = decodeUtf8(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    // 1. Check Path Traversal (Zip Slip) BEFORE anything else
    if (isUnsafeZipPath(rawEntryName)) {
      rejected.push({
        name: rawEntryName.slice(0, 80) || '(مسار غير آمن)',
        reason: 'مسار غير آمن (Path Traversal)'
      });
      continue;
    }

    const normalizedPath = rawEntryName.replace(/\\/g, '/').replace(/\/+/g, '/');

    // Skip directories and OS metadata junk
    if (normalizedPath.endsWith('/')) continue;
    if (isOsJunkEntry(normalizedPath)) {
      ignoredSystemCount++;
      continue;
    }

    // Check encryption flag
    if ((gpFlags & 0x01) !== 0) {
      rejected.push({
        name: normalizedPath.split('/').pop() || normalizedPath,
        reason: 'ملف مشفّر بكلمة مرور غير مدعوم'
      });
      continue;
    }

    const parts = normalizedPath.split('/').filter(Boolean).map(sanitizeSafeSegment);
    const filename = parts[parts.length - 1] || '';
    const folderPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';

    // Check dangerous/unsupported extensions
    if (DANGEROUS_EXT_RE.test(filename) || !ALLOWED_IMAGE_EXT_RE.test(filename)) {
      rejected.push({
        name: filename || normalizedPath,
        reason: DANGEROUS_EXT_RE.test(filename)
          ? 'امتداد خطير أو غير مسموح به'
          : 'صيغة غير مدعومة (المسموح: JPG / JPEG / PNG / WebP فقط)'
      });
      continue;
    }

    if (images.length >= maxImages) {
      rejected.push({
        name: filename,
        reason: `تم تجاوز الحد الأقصى لعدد الصور في الدفعة (${maxImages} صورة)`
      });
      continue;
    }

    // Zip bomb header checks
    if (declaredUncompressed > maxSingleImageBytes) {
      rejected.push({
        name: filename,
        reason: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت)'
      });
      continue;
    }

    if (
      declaredUncompressed > 65536 &&
      compressedSize > 0 &&
      declaredUncompressed / compressedSize > maxCompressionRatio
    ) {
      throw new Error(
        `تم اكتشاف نسبة ضغط مريبة (احتمال Zip Bomb) في الملف «${filename}» — تم رفض الأرشيف بالكامل.`
      );
    }

    if (totalUncompressedBytes + declaredUncompressed > maxTotalUncompressedBytes) {
      throw new Error(
        'إجمالي حجم الصور بعد فك الضغط يتجاوز الحد الآمن — تم إيقاف الاستخراج لحماية الذاكرة.'
      );
    }

    // Read local header to locate exact payload bytes
    if (
      localHeaderOffset + 30 > bytes.length ||
      readUint32LE(view, localHeaderOffset) !== 0x04034b50
    ) {
      rejected.push({ name: filename, reason: 'رأس الملف الداخلي تالف' });
      continue;
    }
    const localNameLen = readUint16LE(view, localHeaderOffset + 26);
    const localExtraLen = readUint16LE(view, localHeaderOffset + 28);
    const dataOffset = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataOffset + compressedSize > bytes.length) {
      rejected.push({ name: filename, reason: 'بيانات الصورة مقطوعة داخل الأرشيف' });
      continue;
    }

    const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
    let plain: Uint8Array;
    try {
      if (method === 0) {
        if (compressed.byteLength > maxSingleImageBytes) {
          rejected.push({ name: filename, reason: 'حجم الصورة يتجاوز 5 ميجابايت' });
          continue;
        }
        plain = bytes.slice(dataOffset, dataOffset + compressedSize);
      } else if (method === 8) {
        plain = await inflateDeflateRawBounded(compressed, maxSingleImageBytes);
      } else {
        rejected.push({ name: filename, reason: 'طريقة ضغط غير مدعومة' });
        continue;
      }
    } catch (inflateErr: any) {
      const msg = String(inflateErr?.message || 'فشل فك ضغط الصورة');
      if (msg.includes('5 ميجابايت') && compressedSize > 0 && maxSingleImageBytes / compressedSize > maxCompressionRatio) {
        throw new Error(
          `تم اكتشاف Zip Bomb مخفي داخل الملف «${filename}» (تجاوز حجم البيانات الحقيقي الحد المسموح أثناء الفك) — تم رفض الأرشيف.`
        );
      }
      rejected.push({ name: filename, reason: msg });
      continue;
    }

    // Double-check true post-inflation ratio against Zip Bomb with forged headers
    if (
      plain.byteLength > 65536 &&
      compressedSize > 0 &&
      plain.byteLength / compressedSize > maxCompressionRatio
    ) {
      throw new Error(
        `تم اكتشاف نسبة ضغط خطيرة (Zip Bomb) بعد فك الضغط في الملف «${filename}» — تم رفض الأرشيف.`
      );
    }

    totalUncompressedBytes += plain.byteLength;
    if (totalUncompressedBytes > maxTotalUncompressedBytes) {
      throw new Error('تجاوز إجمالي حجم الصور بعد الفك الحد الآمن لحماية الذاكرة.');
    }

    // Magic-byte validation & dangerous text/script check
    const detectedMime = detectSafeImageMimeFromBytes(plain);
    if (!detectedMime) {
      rejected.push({
        name: filename,
        reason: 'محتوى الملف ليس صورة حقيقية صالحة (JPEG / PNG / WebP) أو يحتوي على ترويسة غير آمنة'
      });
      continue;
    }

    images.push({
      filename,
      folderPath,
      relativePath: folderPath ? `${folderPath}/${filename}` : filename,
      mimeType: detectedMime,
      bytes: plain,
      size: plain.byteLength
    });

    options?.onProgress?.({
      done: i + 1,
      total: totalEntries,
      percent: Math.min(100, Math.round(((i + 1) / totalEntries) * 100)),
      currentFile: filename
    });
  }

  options?.onProgress?.({
    done: totalEntries,
    total: totalEntries,
    percent: 100
  });

  return {
    images,
    rejected,
    ignoredSystemCount,
    totalEntriesScanned: totalEntries,
    totalUncompressedBytes
  };
}

/** Convenience wrapper converting extracted ZIP images into browser `File` objects. */
export async function extractImageFilesFromZip(
  zipFile: File,
  onProgress?: (progress: ZipExtractProgress) => void
): Promise<{
  files: Array<{ file: File; folderPath: string; relativePath: string }>;
  result: ZipExtractResult;
}> {
  const buf = await zipFile.arrayBuffer();
  const result = await extractImagesFromZipBuffer(buf, { onProgress });
  const files = result.images.map((img) => {
    const ab = img.bytes.buffer.slice(
      img.bytes.byteOffset,
      img.bytes.byteOffset + img.bytes.byteLength
    ) as ArrayBuffer;
    const file = new File([ab], img.filename, { type: img.mimeType });
    return {
      file,
      folderPath: img.folderPath,
      relativePath: img.relativePath
    };
  });
  return { files, result };
}
