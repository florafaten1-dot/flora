import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import { GoogleGenAI } from '@google/genai';
import type { Category, FlowerType, OccasionInfo, Product } from '../types/index.js';
import {
  buildProductIdFromSku,
  type BulkAiSuggestion,
  type BulkColumnMapping,
  type BulkFlowerTypeOption,
  type BulkProductDraft,
  type BulkRowValidationError,
  type BulkSaveRowResult,
  MAX_AI_IMAGES_PER_GROUP,
  MAX_BULK_CELL_CHARS,
  MAX_BULK_IMPORT_COLUMNS,
  MAX_BULK_IMPORT_ROWS,
  MAX_BULK_SAVE_CHUNK_SIZE,
  normalizeArabicSearchText,
  normalizeImportedRow,
  normalizeSku,
  parseCsvRows,
  sanitizeImportedCellValue,
  sanitizeSpreadsheetCell,
  suggestColumnMapping,
  toFirestoreProductPayload,
  validateBulkProductDraft
} from './bulkProductUtils.js';
import { FREE_TIER_TRANSLATION_MODELS } from './serverTranslation.js';
import { validateReviewImageBuffer } from './serverImageValidation.js';
import {
  getFirestoreDocServer,
  listFirestoreCollectionServer,
  patchFirestoreDocServer,
  setFirestoreDocServer,
  type ServerAuthContext
} from './serverFirestoreAdmin.js';

export const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_XLSX_ZIP_ENTRIES = 250;
export const MAX_XLSX_ENTRY_UNCOMPRESSED_BYTES = 12 * 1024 * 1024; // 12MB
export const MAX_XLSX_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25MB
export const MAX_XLSX_COMPRESSION_RATIO = 30;

const BLOCKED_XLSX_ENTRY_EXTENSIONS = /\.(bin|exe|dll|bat|cmd|sh|ps1|js|mjs|cjs|vbs|vbe|php|py|svg|html|htm|hta|jar)$/i;
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf: Buffer): number {
  const nodeCrc = (zlib as any).crc32;
  if (typeof nodeCrc === 'function') {
    return nodeCrc(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Inspects an `.xlsx` buffer's ZIP Central Directory BEFORE handing it to exceljs.
 * Defends against zip bombs, path traversal (Zip Slip), encrypted archives,
 * VBA macros (`vbaProject.bin`), and embedded executables/scripts.
 */
export function inspectXlsxZipSafety(buffer: Buffer): {
  valid: boolean;
  entryCount: number;
  totalUncompressedBytes: number;
  embeddedImagesCount: number;
  hasDrawings: boolean;
  error?: string;
} {
  if (!buffer || buffer.length < 22) {
    return {
      valid: false,
      entryCount: 0,
      totalUncompressedBytes: 0,
      embeddedImagesCount: 0,
      hasDrawings: false,
      error: 'ملف Excel تالف أو غير مكتمل.'
    };
  }
  // Must start with ZIP Local File Header signature PK\x03\x04
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    return {
      valid: false,
      entryCount: 0,
      totalUncompressedBytes: 0,
      embeddedImagesCount: 0,
      hasDrawings: false,
      error: 'الملف المرفوع ليس ملف Excel (.xlsx) حقيقياً.'
    };
  }

  // Locate End of Central Directory (EOCD) signature PK\x05\x06 within last 64KB + 22 bytes
  const searchStart = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return {
      valid: false,
      entryCount: 0,
      totalUncompressedBytes: 0,
      embeddedImagesCount: 0,
      hasDrawings: false,
      error: 'بنية الأرشيف المضغوط داخل ملف Excel غير صالحة.'
    };
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_XLSX_ZIP_ENTRIES) {
    return {
      valid: false,
      entryCount: totalEntries,
      totalUncompressedBytes: 0,
      embeddedImagesCount: 0,
      hasDrawings: false,
      error: `ملف Excel يحتوي على عدد مفرط من الملفات الداخلية (${totalEntries}) — تم رفضه لحماية الذاكرة.`
    };
  }
  if (cdOffset + cdSize > buffer.length) {
    return {
      valid: false,
      entryCount: 0,
      totalUncompressedBytes: 0,
      embeddedImagesCount: 0,
      hasDrawings: false,
      error: 'رأس أرشيف Excel تالف.'
    };
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let embeddedImagesCount = 0;
  let hasDrawings = false;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'فهرس ملف Excel غير صالح.'
      };
    }

    const gpFlags = buffer.readUInt16LE(cursor + 8);
    if ((gpFlags & 0x01) !== 0) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'لا يُسمح برفع ملفات Excel مشفّرة أو محمية بكلمة مرور.'
      };
    }

    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);

    if (cursor + 46 + nameLen > buffer.length) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'اسم ملف داخلي غير صالح داخل Excel.'
      };
    }

    const entryName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const normalizedName = entryName.replace(/\\/g, '/').replace(/^\/+/, '');

    if (
      normalizedName.includes('\0') ||
      normalizedName.includes('..') ||
      entryName.startsWith('/') ||
      entryName.startsWith('\\') ||
      /^[a-zA-Z]:/.test(normalizedName)
    ) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'تم اكتشاف مسار غير آمن داخل ملف Excel وتم رفض الملف.'
      };
    }

    const lowerEntry = normalizedName.toLowerCase();
    if (lowerEntry.includes('vbaproject') || BLOCKED_XLSX_ENTRY_EXTENSIONS.test(lowerEntry)) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'ملف Excel يحتوي على ماكرو أو محتوى تنفيذي غير مسموح به.'
      };
    }

    if (lowerEntry.startsWith('xl/media/') && !lowerEntry.endsWith('/')) {
      embeddedImagesCount++;
    }
    if (lowerEntry.startsWith('xl/drawings/') && !lowerEntry.endsWith('/')) {
      hasDrawings = true;
    }

    if (uncompressedSize > MAX_XLSX_ENTRY_UNCOMPRESSED_BYTES) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'حجم البيانات المفكوكة داخل ملف Excel يتجاوز الحد الآمن (12 ميجابايت).'
      };
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_XLSX_TOTAL_UNCOMPRESSED_BYTES) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'إجمالي حجم ملف Excel بعد فك الضغط يتجاوز الحد الآمن (25 ميجابايت) — يُشتبه بملف مضغوط بشكل مفرط.'
      };
    }

    if (uncompressedSize > 65536 && compressedSize > 0 && uncompressedSize / compressedSize > MAX_XLSX_COMPRESSION_RATIO) {
      return {
        valid: false,
        entryCount: i,
        totalUncompressedBytes: totalUncompressed,
        embeddedImagesCount,
        hasDrawings,
        error: 'نسبة الضغط داخل ملف Excel غير طبيعية (احتمال Zip Bomb) — تم رفض الملف.'
      };
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return {
    valid: true,
    entryCount: totalEntries,
    totalUncompressedBytes: totalUncompressed,
    embeddedImagesCount,
    hasDrawings
  };
}

interface ParsedZipEntryMeta {
  entryName: string;
  normalizedName: string;
  lowerName: string;
  nameBytes: Buffer;
  versionMadeBy: number;
  versionNeeded: number;
  gpFlags: number;
  method: number;
  modTime: number;
  modDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  dataOffset: number;
}

const DROPPED_XLSX_PART_REGEX = /^xl\/(drawings|media|charts|chartsheets|richdata|ctrlprops|embeddings)\//i;
const DROPPED_REL_TYPE_REGEX = /\/(drawing|vmlDrawing|image|control|oleObject|chart|chartsheet|richData|printerSettings|activeX|customXml)$/i;
const DROPPED_REL_TARGET_REGEX = /(?:^|\/)(drawings|media|charts|chartsheets|embeddings|ctrlProps|richData)\/|printerSettings/i;

function shouldStripXlsxPart(lowerName: string): boolean {
  return DROPPED_XLSX_PART_REGEX.test(lowerName);
}

function readZipEntries(buffer: Buffer): ParsedZipEntryMeta[] {
  const searchStart = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('بنية الأرشيف المضغوط داخل ملف Excel غير صالحة.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ParsedZipEntryMeta[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    const versionMadeBy = buffer.readUInt16LE(cursor + 4);
    const versionNeeded = buffer.readUInt16LE(cursor + 6);
    const gpFlags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const modTime = buffer.readUInt16LE(cursor + 12);
    const modDate = buffer.readUInt16LE(cursor + 14);
    const crc32 = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLen);
    const entryName = nameBytes.toString('utf8');
    const normalizedName = entryName.replace(/\\/g, '/').replace(/^\/+/, '');

    if (
      localHeaderOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error('رأس ملف داخلي غير صالح داخل Excel.');
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataOffset = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataOffset + compressedSize > buffer.length) {
      throw new Error('بيانات أحد الملفات الداخلية في Excel غير مكتملة.');
    }

    entries.push({
      entryName,
      normalizedName,
      lowerName: normalizedName.toLowerCase(),
      nameBytes,
      versionMadeBy,
      versionNeeded,
      gpFlags,
      method,
      modTime,
      modDate,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      dataOffset
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function inflateZipEntry(buffer: Buffer, entry: ParsedZipEntryMeta): Buffer {
  const raw = buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  if (entry.method === 0) {
    return Buffer.from(raw);
  }
  if (entry.method === 8) {
    return zlib.inflateRawSync(raw, { maxOutputLength: MAX_XLSX_ENTRY_UNCOMPRESSED_BYTES });
  }
  throw new Error('طريقة ضغط غير مدعومة داخل ملف Excel.');
}

function stripXmlTag(xml: string, localTagName: string): string {
  const selfClosing = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localTagName}\\b[^>]*/>`, 'gi');
  const paired = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${localTagName}\\b[^>]*>[\\s\\S]*?</(?:[a-zA-Z0-9_-]+:)?${localTagName}>`,
    'gi'
  );
  return xml.replace(paired, '').replace(selfClosing, '');
}

function resolveZipTarget(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/\\/g, '/').trim();
  if (!cleanTarget) return '';
  if (cleanTarget.startsWith('/')) {
    return cleanTarget.replace(/^\/+/, '').toLowerCase();
  }
  const combined = baseDir ? `${baseDir}/${cleanTarget}` : cleanTarget;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/').toLowerCase();
}

function sanitizeRelationshipsXml(
  xml: string,
  baseDir: string,
  existingPartSet: Set<string>,
  removedRelIds: Set<string>
): string {
  return xml.replace(/<Relationship\b([^>]*?)(?:\/>|><\/Relationship>)/gi, (full, attrs: string) => {
    const idMatch = attrs.match(/\bId\s*=\s*"([^"]*)"/i);
    const typeMatch = attrs.match(/\bType\s*=\s*"([^"]*)"/i);
    const targetMatch = attrs.match(/\bTarget\s*=\s*"([^"]*)"/i);
    const modeMatch = attrs.match(/\bTargetMode\s*=\s*"([^"]*)"/i);

    const id = idMatch?.[1] || '';
    const type = typeMatch?.[1] || '';
    const target = targetMatch?.[1] || '';
    const isExternal = (modeMatch?.[1] || '').toLowerCase() === 'external';

    let shouldRemove = false;
    if (DROPPED_REL_TYPE_REGEX.test(type)) {
      shouldRemove = true;
    } else if (!isExternal && target && DROPPED_REL_TARGET_REGEX.test(target)) {
      shouldRemove = true;
    } else if (!isExternal && /\/table$/i.test(type)) {
      const resolved = resolveZipTarget(baseDir, target);
      if (!resolved || !existingPartSet.has(resolved)) {
        shouldRemove = true;
      }
    } else if (/\/hyperlink$/i.test(type) && !target.trim()) {
      shouldRemove = true;
    }

    if (shouldRemove) {
      if (id) removedRelIds.add(id);
      return '';
    }
    return full;
  });
}

function sanitizeWorksheetXml(xml: string, removedRelIds: Set<string>): string {
  let out = xml;
  // Remove all drawing / legacy drawing / background picture / form control / OLE elements
  // so ExcelJS never crashes with "Cannot read properties of undefined (reading 'anchors')".
  out = stripXmlTag(out, 'drawing');
  out = stripXmlTag(out, 'legacyDrawing');
  out = stripXmlTag(out, 'legacyDrawingHF');
  out = stripXmlTag(out, 'picture');
  out = stripXmlTag(out, 'controls');
  out = stripXmlTag(out, 'oleObjects');

  // Remove dangling <tablePart r:id="..."/> references whose rel was stripped
  if (removedRelIds.size > 0) {
    out = out.replace(/<(?:[a-zA-Z0-9_-]+:)?tablePart\b([^>]*?)(?:\/>|><\/(?:[a-zA-Z0-9_-]+:)?tablePart>)/gi, (full, attrs: string) => {
      const ridMatch = attrs.match(/\b(?:[a-zA-Z0-9_-]+:)?id\s*=\s*"([^"]*)"/i);
      const rid = ridMatch?.[1] || '';
      return rid && removedRelIds.has(rid) ? '' : full;
    });
    // Drop empty <tableParts> wrapper if all table parts were removed
    out = out.replace(/<(?:[a-zA-Z0-9_-]+:)?tableParts\b[^>]*>\s*<\/(?:[a-zA-Z0-9_-]+:)?tableParts>/gi, '');
  }

  return out;
}

function sanitizeContentTypesXml(xml: string): string {
  return xml.replace(/<Override\b([^>]*?)(?:\/>|><\/Override>)/gi, (full, attrs: string) => {
    const partMatch = attrs.match(/\bPartName\s*=\s*"([^"]*)"/i);
    const partName = (partMatch?.[1] || '').replace(/^\/+/, '');
    if (shouldStripXlsxPart(partName.toLowerCase())) {
      return '';
    }
    return full;
  });
}

function buildSanitizedZipBuffer(
  sourceBuffer: Buffer,
  entriesToWrite: Array<{
    meta: ParsedZipEntryMeta;
    rawCompressed?: Buffer;
    plainBytes?: Buffer;
  }>
): Buffer {
  const localChunks: Buffer[] = [];
  const cdChunks: Buffer[] = [];
  let offset = 0;

  for (const item of entriesToWrite) {
    const { meta } = item;
    const isModified = Boolean(item.plainBytes);
    let compressed: Buffer;
    let crc32: number;
    let uncompressedSize: number;
    let method: number;
    let gpFlags: number;

    if (isModified && item.plainBytes) {
      compressed = zlib.deflateRawSync(item.plainBytes);
      crc32 = computeCrc32(item.plainBytes);
      uncompressedSize = item.plainBytes.length;
      method = 8;
      // Preserve UTF-8 filename flag (bit 11) and clear data descriptor flag (bit 3)
      gpFlags = (meta.gpFlags & 0x0800);
    } else {
      compressed = item.rawCompressed!;
      crc32 = meta.crc32;
      uncompressedSize = meta.uncompressedSize;
      method = meta.method;
      gpFlags = meta.gpFlags & ~0x0008;
    }

    const nameBytes = meta.nameBytes;
    const localHeader = Buffer.allocUnsafe(30 + nameBytes.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(meta.versionNeeded || 20, 4);
    localHeader.writeUInt16LE(gpFlags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(meta.modTime, 10);
    localHeader.writeUInt16LE(meta.modDate, 12);
    localHeader.writeUInt32LE(crc32 >>> 0, 14);
    localHeader.writeUInt32LE(compressed.length >>> 0, 18);
    localHeader.writeUInt32LE(uncompressedSize >>> 0, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBytes.copy(localHeader, 30);

    const cdHeader = Buffer.allocUnsafe(46 + nameBytes.length);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(meta.versionMadeBy || 20, 4);
    cdHeader.writeUInt16LE(meta.versionNeeded || 20, 6);
    cdHeader.writeUInt16LE(gpFlags, 8);
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt16LE(meta.modTime, 12);
    cdHeader.writeUInt16LE(meta.modDate, 14);
    cdHeader.writeUInt32LE(crc32 >>> 0, 16);
    cdHeader.writeUInt32LE(compressed.length >>> 0, 20);
    cdHeader.writeUInt32LE(uncompressedSize >>> 0, 24);
    cdHeader.writeUInt16LE(nameBytes.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt16LE(0, 34);
    cdHeader.writeUInt16LE(0, 36);
    cdHeader.writeUInt32LE(0, 38);
    cdHeader.writeUInt32LE(offset >>> 0, 42);
    nameBytes.copy(cdHeader, 46);

    localChunks.push(localHeader, compressed);
    cdChunks.push(cdHeader);
    offset += localHeader.length + compressed.length;
  }

  const cdBuffer = Buffer.concat(cdChunks);
  const eocd = Buffer.allocUnsafe(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entriesToWrite.length, 8);
  eocd.writeUInt16LE(entriesToWrite.length, 10);
  eocd.writeUInt32LE(cdBuffer.length >>> 0, 12);
  eocd.writeUInt32LE(offset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, cdBuffer, eocd]);
}

/**
 * Rebuilds an `.xlsx` buffer in memory with all drawing/anchor/media/chart/richData parts
 * and dangling worksheet relationships safely stripped so ExcelJS can read tabular product
 * rows reliably from files created by Microsoft Excel, openpyxl, Google Sheets, or LibreOffice.
 * Note: `inspectXlsxZipSafety(buffer)` MUST run before this function on the original buffer.
 */
export function sanitizeXlsxBufferForTabularImport(buffer: Buffer): {
  buffer: Buffer;
  strippedPartsCount: number;
  embeddedImagesCount: number;
  hadDrawings: boolean;
} {
  const entries = readZipEntries(buffer);
  const existingParts = new Set<string>();
  let embeddedImagesCount = 0;
  let hadDrawings = false;

  for (const entry of entries) {
    if (!entry.lowerName.endsWith('/')) {
      existingParts.add(entry.lowerName);
      if (entry.lowerName.startsWith('xl/media/')) embeddedImagesCount++;
      if (entry.lowerName.startsWith('xl/drawings/')) hadDrawings = true;
    }
  }

  const keptEntries = entries.filter((e) => !shouldStripXlsxPart(e.lowerName));
  const strippedPartsCount = entries.length - keptEntries.length;

  // Pass 1: sanitize worksheet .rels and workbook .rels to record removed relationship IDs
  const removedRelIdsBySheet = new Map<string, Set<string>>();
  const sanitizedRelXmlByName = new Map<string, string>();
  let anyXmlModified = false;

  for (const entry of keptEntries) {
    const wsRelMatch = entry.lowerName.match(/^xl\/worksheets\/_rels\/(.+)\.rels$/);
    const isWorkbookRel = entry.lowerName === 'xl/_rels/workbook.xml.rels';
    if (!wsRelMatch && !isWorkbookRel) continue;

    const origXml = inflateZipEntry(buffer, entry).toString('utf8');
    const removedIds = new Set<string>();
    const baseDir = isWorkbookRel ? 'xl' : 'xl/worksheets';
    const nextXml = sanitizeRelationshipsXml(origXml, baseDir, existingParts, removedIds);
    if (nextXml !== origXml) {
      anyXmlModified = true;
      sanitizedRelXmlByName.set(entry.lowerName, nextXml);
    }
    if (wsRelMatch && removedIds.size > 0) {
      removedRelIdsBySheet.set(`xl/worksheets/${wsRelMatch[1]}`, removedIds);
    }
  }

  // Pass 2: sanitize worksheet XMLs & [Content_Types].xml
  const sanitizedXmlByName = new Map<string, string>(sanitizedRelXmlByName);
  for (const entry of keptEntries) {
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(entry.lowerName)) {
      const origXml = inflateZipEntry(buffer, entry).toString('utf8');
      const removedIds = removedRelIdsBySheet.get(entry.lowerName) || new Set<string>();
      const nextXml = sanitizeWorksheetXml(origXml, removedIds);
      if (nextXml !== origXml) {
        anyXmlModified = true;
        sanitizedXmlByName.set(entry.lowerName, nextXml);
      }
    } else if (entry.lowerName === '[content_types].xml' && strippedPartsCount > 0) {
      const origXml = inflateZipEntry(buffer, entry).toString('utf8');
      const nextXml = sanitizeContentTypesXml(origXml);
      if (nextXml !== origXml) {
        anyXmlModified = true;
        sanitizedXmlByName.set(entry.lowerName, nextXml);
      }
    }
  }

  if (strippedPartsCount === 0 && !anyXmlModified) {
    return {
      buffer,
      strippedPartsCount: 0,
      embeddedImagesCount,
      hadDrawings
    };
  }

  const outEntries = keptEntries.map((meta) => {
    const modifiedXml = sanitizedXmlByName.get(meta.lowerName);
    if (modifiedXml !== undefined) {
      return { meta, plainBytes: Buffer.from(modifiedXml, 'utf8') };
    }
    return {
      meta,
      rawCompressed: buffer.subarray(meta.dataOffset, meta.dataOffset + meta.compressedSize)
    };
  });

  return {
    buffer: buildSanitizedZipBuffer(buffer, outEntries),
    strippedPartsCount,
    embeddedImagesCount,
    hadDrawings
  };
}

function formatExcelLoadErrorArabic(err: unknown): string {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (msg.includes('anchor') || msg.includes('drawing') || msg.includes('vml')) {
    return 'ملف Excel يحتوي على رسومات أو صور مضمّنة بصيغة غير متوافقة مع الاستيراد التلقائي. يُرجى حفظ نسخة بيانات فقط (أو CSV UTF-8) ثم رفع صور المنتجات بشكل منفصل لربطها عبر SKU.';
  }
  if (msg.includes('corrupt') || msg.includes('end of central directory') || msg.includes('invalid')) {
    return 'ملف Excel تالف أو غير مكتمل. يُرجى إعادة فتحه وحفظه بصيغة .xlsx أو .csv ثم المحاولة مرة أخرى.';
  }
  return 'تعذر قراءة بنية ملف Excel المرفوع. يُرجى التأكد من أن الملف بصيغة .xlsx سليمة (من Microsoft Excel أو Google Sheets أو openpyxl) أو تصديره بصيغة CSV UTF-8.';
}

function extractExcelCellText(value: unknown): string {
  let raw = '';
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    raw = String(value);
  } else if (value instanceof Date) {
    raw = value.toISOString().slice(0, 10);
  } else if (typeof value === 'object') {
    const obj = value as Record<string, any>;
    // ExcelJS formula cell: prefer pre-computed `result`, never evaluate formulas
    if ('result' in obj && obj.result !== undefined && obj.result !== null) {
      return extractExcelCellText(obj.result);
    }
    if (Array.isArray(obj.richText)) {
      raw = obj.richText.map((part: any) => String(part?.text ?? '')).join('');
    } else if (typeof obj.text === 'string') {
      raw = obj.text;
    } else if (typeof obj.hyperlink === 'string') {
      raw = obj.hyperlink;
    }
  }
  return sanitizeImportedCellValue(raw);
}

/**
 * Generates a styled RTL Arabic `.xlsx` template aligned with Flora Faten's Firestore product schema.
 */
export async function buildExcelTemplateBuffer(options: {
  categories: Category[];
  occasions: OccasionInfo[];
  flowerTypes?: BulkFlowerTypeOption[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Flora Faten Admin';
  wb.created = new Date();

  const sheet = wb.addWorksheet('المنتجات', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }]
  });

  const columns = [
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'اسم المنتج بالعربية', key: 'name', width: 28 },
    { header: 'اسم المنتج بالإنجليزية', key: 'nameEn', width: 28 },
    { header: 'الوصف بالعربية', key: 'description', width: 42 },
    { header: 'الوصف بالإنجليزية', key: 'descriptionEn', width: 42 },
    { header: 'تعليمات العناية', key: 'careInstructions', width: 30 },
    { header: 'السعر الأصلي', key: 'price', width: 14 },
    { header: 'نسبة الخصم %', key: 'discountPercent', width: 14 },
    { header: 'السعر بعد الخصم', key: 'salePrice', width: 16 },
    { header: 'التصنيف', key: 'category', width: 22 },
    { header: 'نوع الورد', key: 'flowerType', width: 16 },
    { header: 'المخزون', key: 'stock', width: 12 },
    { header: 'الألوان', key: 'colors', width: 24 },
    { header: 'المقاسات', key: 'sizes', width: 26 },
    { header: 'المناسبات', key: 'occasions', width: 24 },
    { header: 'أسماء الصور', key: 'images', width: 32 },
    { header: 'الكلمات المفتاحية SEO', key: 'seoKeywords', width: 28 },
    { header: 'الحالة', key: 'status', width: 14 }
  ];
  sheet.columns = columns;

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Arial' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFAD647D' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE7C5D0' } },
      bottom: { style: 'medium', color: { argb: 'FFC9A46A' } },
      left: { style: 'thin', color: { argb: 'FFE7C5D0' } },
      right: { style: 'thin', color: { argb: 'FFE7C5D0' } }
    };
  });

  const sampleCategory = options.categories[0]?.slug || 'bouquets';
  const sampleCategoryAr = options.categories[0]?.name || sampleCategory;
  const sampleOccasion = options.occasions[0]?.id || 'romantic';
  const sampleFlower = options.flowerTypes?.[0]?.value || 'natural';

  const sampleRows = [
    {
      sku: 'FF-EX-001',
      name: 'مثال (احذفه قبل الرفع): باقة ورد فاخرة',
      nameEn: 'Example: Luxury Rose Bouquet',
      description: 'وصف تسويقي فاخر للباقة مع تغليف أنيق مناسب للهدايا داخل مكة المكرمة.',
      descriptionEn: 'Luxury rose bouquet wrapped in signature Flora Faten packaging.',
      careInstructions: 'تُحفظ في مكان بارد ويُغيّر الماء كل يومين.',
      price: 250,
      discountPercent: 10,
      salePrice: 225,
      category: sampleCategory,
      flowerType: sampleFlower,
      stock: 15,
      colors: 'أحمر، وردي، أبيض',
      sizes: 'صغير:250 | كبير:380',
      occasions: sampleOccasion,
      images: 'FF-EX-001_1.jpg, FF-EX-001_2.jpg',
      seoKeywords: 'باقة ورد, هدايا مكة, فلورا فاتن',
      status: 'مسودة'
    },
    {
      sku: 'FF-EX-002',
      name: 'مثال (احذفه قبل الرفع): فازة ورد ستان بسعر موحد',
      nameEn: 'Example: Satin Rose Vase',
      description: 'تنسيق ورد ستان يدوم طويلاً بسعر موحد دون مقاسات.',
      descriptionEn: 'Long-lasting handmade satin rose arrangement in a luxury vase.',
      careInstructions: 'يُحفظ بعيداً عن أشعة الشمس المباشرة والرطوبة.',
      price: 320,
      discountPercent: '',
      salePrice: '',
      category: sampleCategoryAr,
      flowerType: 'ستان',
      stock: 8,
      colors: 'وردي، ذهبي',
      sizes: '',
      occasions: '',
      images: 'FF-EX-002.png',
      seoKeywords: 'ورد ستان, فازة فاخرة, مكة',
      status: 'مسودة'
    }
  ];

  sampleRows.forEach((row) => {
    const added = sheet.addRow(row);
    added.height = 24;
    added.eachCell((cell) => {
      cell.font = { size: 10, color: { argb: 'FF4A2030' }, name: 'Arial' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF7F9' } };
      cell.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    });
  });

  // Add second reference sheet with valid categories, occasions, and flower types
  const guide = wb.addWorksheet('دليل القيم المعتمدة', {
    views: [{ rightToLeft: true }]
  });
  guide.columns = [
    { header: 'النوع', key: 'kind', width: 20 },
    { header: 'القيمة البرمجية (Slug / ID)', key: 'value', width: 28 },
    { header: 'الاسم بالعربية', key: 'labelAr', width: 28 },
    { header: 'الاسم بالإنجليزية', key: 'labelEn', width: 28 },
    { header: 'ملاحظات', key: 'note', width: 42 }
  ];

  const guideHeader = guide.getRow(1);
  guideHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Arial' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC9A46A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  options.categories.forEach((c) => {
    guide.addRow({
      kind: 'تصنيف',
      value: sanitizeSpreadsheetCell(c.slug || c.id),
      labelAr: sanitizeSpreadsheetCell(c.name),
      labelEn: sanitizeSpreadsheetCell(c.nameEn || ''),
      note: 'يمكنك كتابة القيمة البرمجية أو الاسم بالعربية في عمود التصنيف.'
    });
  });

  const ftList = options.flowerTypes?.length
    ? options.flowerTypes
    : [
        { value: 'natural', label: 'طبيعي', labelEn: 'Natural' },
        { value: 'artificial', label: 'صناعي', labelEn: 'Artificial' }
      ];
  ftList.forEach((ft) => {
    guide.addRow({
      kind: 'نوع الورد',
      value: sanitizeSpreadsheetCell(ft.value),
      labelAr: sanitizeSpreadsheetCell(ft.label),
      labelEn: sanitizeSpreadsheetCell(ft.labelEn || ''),
      note: 'طبيعي / صناعي / ستان.'
    });
  });

  options.occasions.forEach((o) => {
    guide.addRow({
      kind: 'مناسبة',
      value: sanitizeSpreadsheetCell(o.id),
      labelAr: sanitizeSpreadsheetCell(o.name),
      labelEn: sanitizeSpreadsheetCell(o.nameEn || ''),
      note: 'يمكن الفصل بين أكثر من مناسبة بفاصلة (،).'
    });
  });

  guide.addRow({
    kind: 'تعدد الصور',
    value: 'SKU_1.jpg, SKU_2.jpg',
    labelAr: 'مطابقة الصور تلقائياً',
    labelEn: 'Multi-image matching',
    note: 'ارفع الصور بنفس أسماء الملفات أو بنفس SKU ليتم ربطها تلقائياً.'
  });

  guide.addRow({
    kind: 'المقاسات',
    value: 'صغير:180 | كبير:280',
    labelAr: 'صيغة المقاسات',
    labelEn: 'Sizes format',
    note: 'يمكن إضافة السعر قبل الخصم بهذا الشكل: كبير:280:320'
  });

  guide.addRow({
    kind: 'الحالة',
    value: 'مسودة / نشط',
    labelAr: 'حالة النشر',
    labelEn: 'draft / active',
    note: 'يُنصح بحفظ المنتجات المستوردة كمسودة ومراجعتها قبل النشر.'
  });

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Safely parses an uploaded `.xlsx` or `.csv` file buffer into normalized bulk product drafts.
 */
export async function parseExcelOrCsvBuffer(options: {
  buffer: Buffer;
  filename: string;
  categories: Category[];
  occasions: OccasionInfo[];
  flowerTypes?: BulkFlowerTypeOption[];
}): Promise<{
  drafts: BulkProductDraft[];
  warnings: BulkRowValidationError[];
  totalRowsRead: number;
  truncated: boolean;
  embeddedImagesCount: number;
  hasDrawings: boolean;
  rawHeaders: string[];
  rawRows: Record<string, string>[];
  suggestedMapping: BulkColumnMapping;
}> {
  if (!options.buffer || options.buffer.length === 0) {
    throw new Error('الملف المرفوع فارغ.');
  }
  if (options.buffer.length > MAX_EXCEL_FILE_BYTES) {
    throw new Error('حجم الملف يتجاوز الحد المسموح به (5 ميجابايت).');
  }

  const lowerName = String(options.filename || '').toLowerCase();
  let rawHeaders: string[] = [];
  let rawRows: Record<string, string>[] = [];
  let embeddedImagesCount = 0;
  let hasDrawings = false;

  if (/\.(xlsm|xlsb|xls|xltm|xlam)$/.test(lowerName)) {
    throw new Error('ملفات الماكرو أو الصيغ القديمة (.xlsm/.xls/.xlsb) محظورة لأسباب أمنية. يرجى الحفظ بصيغة .xlsx أو .csv.');
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    if (options.buffer.includes(0)) {
      throw new Error('ملف CSV يحتوي على بيانات ثنائية غير صالحة.');
    }
    const csvText = options.buffer.toString('utf8');
    const parsedCsv = parseCsvRows(csvText);
    rawHeaders = parsedCsv.headers.map((h) => String(h ?? '').trim()).filter(Boolean);
    rawRows = parsedCsv.rows;
  } else if (lowerName.endsWith('.xlsx')) {
    const safety = inspectXlsxZipSafety(options.buffer);
    if (!safety.valid) {
      throw new Error(safety.error || 'ملف Excel غير آمن أو تالف.');
    }
    embeddedImagesCount = safety.embeddedImagesCount;
    hasDrawings = safety.hasDrawings;

    let safeBuffer = options.buffer;
    try {
      const sanitized = sanitizeXlsxBufferForTabularImport(options.buffer);
      safeBuffer = sanitized.buffer;
      embeddedImagesCount = Math.max(embeddedImagesCount, sanitized.embeddedImagesCount);
      hasDrawings = hasDrawings || sanitized.hadDrawings;
    } catch (sanitizeErr) {
      console.warn('[bulk-parse] XLSX pre-sanitization failed, falling back to safe Arabic error if ExcelJS rejects:', (sanitizeErr as any)?.message || sanitizeErr);
    }

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(safeBuffer as any);
    } catch (loadErr: any) {
      console.warn('[bulk-parse] ExcelJS load failed:', loadErr?.message || loadErr);
      throw new Error(formatExcelLoadErrorArabic(loadErr));
    }

    const sheet = wb.worksheets[0];
    if (!sheet) {
      throw new Error('ملف Excel لا يحتوي على أي ورقة عمل صالحة.');
    }
    if (sheet.columnCount > MAX_BULK_IMPORT_COLUMNS) {
      throw new Error(`عدد الأعمدة في ملف Excel (${sheet.columnCount}) يتجاوز الحد المسموح (${MAX_BULK_IMPORT_COLUMNS}).`);
    }

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    const seenHeaders = new Set<string>();
    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber <= MAX_BULK_IMPORT_COLUMNS) {
        const base = extractExcelCellText(cell.value).slice(0, 120).trim();
        if (!base) return;
        const uniqueHeader = seenHeaders.has(base) ? `${base} (${colNumber})` : base;
        seenHeaders.add(uniqueHeader);
        headers[colNumber] = uniqueHeader;
        rawHeaders.push(uniqueHeader);
      }
    });

    const maxRow = Math.min(sheet.rowCount, MAX_BULK_IMPORT_ROWS + 1);
    for (let r = 2; r <= maxRow; r++) {
      const row = sheet.getRow(r);
      const record: Record<string, string> = {};
      let hasAnyValue = false;
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (colNumber > MAX_BULK_IMPORT_COLUMNS) return;
        const header = headers[colNumber];
        if (!header) return;
        const val = extractExcelCellText(cell.value).slice(0, MAX_BULK_CELL_CHARS);
        if (val) hasAnyValue = true;
        record[header] = val;
      });
      if (hasAnyValue) {
        rawRows.push(record);
      }
    }
  } else {
    throw new Error('صيغة الملف غير مدعومة. يرجى رفع ملف Excel (.xlsx) أو CSV (.csv) فقط.');
  }

  if (rawRows.length === 0) {
    throw new Error('لم يتم العثور على أي صفوف منتجات داخل الملف.');
  }

  const truncated = rawRows.length >= MAX_BULK_IMPORT_ROWS;
  const limited = rawRows.slice(0, MAX_BULK_IMPORT_ROWS);
  const suggestedMapping = suggestColumnMapping(rawHeaders);

  const drafts: BulkProductDraft[] = [];
  const warnings: BulkRowValidationError[] = [];

  if (embeddedImagesCount > 0) {
    warnings.push({
      rowKey: '__file__',
      rowNumber: 0,
      field: 'images',
      severity: 'warning',
      message: `تم اكتشاف ${embeddedImagesCount} صورة مضمّنة داخل ملف Excel وتم تجاهلها بأمان أثناء قراءة البيانات. يمكنك رفع صور المنتجات بشكل منفصل وربطها تلقائياً باستخدام SKU (مع دعم عدة صور لكل منتج).`
    });
  } else if (hasDrawings) {
    warnings.push({
      rowKey: '__file__',
      rowNumber: 0,
      field: 'images',
      severity: 'warning',
      message: 'تم اكتشاف رسومات أو أشكال داخل ملف Excel وتم تجاهلها بأمان لاستيراد بيانات المنتجات فقط.'
    });
  }

  limited.forEach((row, idx) => {
    const { draft, warnings: rowWarnings } = normalizeImportedRow(row, idx, {
      categories: options.categories,
      occasions: options.occasions,
      flowerTypes: options.flowerTypes,
      explicitColumnMapping: suggestedMapping
    });
    drafts.push(draft);
    warnings.push(...rowWarnings);
  });

  return {
    drafts,
    warnings,
    totalRowsRead: limited.length,
    truncated,
    embeddedImagesCount,
    hasDrawings,
    rawHeaders,
    rawRows: limited,
    suggestedMapping
  };
}

export interface ProductImageInput {
  filename: string;
  dataUrlOrBase64: string;
  declaredMime?: string;
}

export type AiImageCallFn = (params: {
  images: Array<{ mimeType: string; base64Data: string; filename: string }>;
  prompt: string;
  schema: Record<string, any>;
}) => Promise<{ model: string; parsed: Record<string, any> }>;

function decodeBase64Image(raw: string): { buffer: Buffer; declaredMime?: string } {
  const trimmed = String(raw || '').trim();
  const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    return {
      declaredMime: dataUrlMatch[1].toLowerCase(),
      buffer: Buffer.from(dataUrlMatch[2], 'base64')
    };
  }
  return { buffer: Buffer.from(trimmed, 'base64') };
}

function buildAiImageJsonSchema() {
  return {
    type: 'object',
    properties: {
      nameAr: { type: 'string', description: 'Luxury Arabic product name (2-8 words). Never invent prices.' },
      nameEn: { type: 'string', description: 'Matching luxury English product name.' },
      descriptionAr: { type: 'string', description: 'Refined Arabic marketing description (1-3 sentences) describing only what is visibly shown.' },
      descriptionEn: { type: 'string', description: 'Matching English luxury marketing description.' },
      suggestedCategorySlug: { type: 'string', description: 'Exact slug from the provided store categories list, or empty string if uncertain.' },
      flowerType: { type: 'string', description: 'One of the provided flowerType values ONLY if visually discernible; otherwise empty string.' },
      flowerTypeConfidence: { type: 'string', enum: ['confirmed', 'uncertain'] },
      suggestedColors: { type: 'array', items: { type: 'string' }, description: 'Arabic names of clearly visible colors (e.g. أحمر، وردي، أبيض).' },
      suggestedOccasionIds: { type: 'array', items: { type: 'string' }, description: 'Matching occasion IDs from the provided store occasions list.' },
      seoKeywords: { type: 'array', items: { type: 'string' }, description: '5-8 relevant Arabic/English SEO keywords.' },
      notes: { type: 'string', description: 'Short Arabic note for the admin reminding what needs manual confirmation (price, stock, flower type).' }
    },
    required: [
      'nameAr',
      'nameEn',
      'descriptionAr',
      'descriptionEn',
      'suggestedCategorySlug',
      'flowerType',
      'flowerTypeConfidence',
      'suggestedColors',
      'suggestedOccasionIds',
      'seoKeywords',
      'notes'
    ]
  };
}

function parseAiOutputText(rawText: string): Record<string, any> {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('استجابة الذكاء الاصطناعي ليست بصيغة JSON صالحة.');
  }
  return parsed;
}

/**
 * Analyzes 1–5 grouped product images via Gemini Interactions API (server-side only).
 * Strictly NEVER invents prices, stock quantities, or unconfirmed flower types.
 */
export async function analyzeProductImagesWithGemini(options: {
  groupId: string;
  images: ProductImageInput[];
  categories: Category[];
  occasions: OccasionInfo[];
  flowerTypes?: BulkFlowerTypeOption[];
  aiCallFn?: AiImageCallFn;
}): Promise<BulkAiSuggestion> {
  if (!Array.isArray(options.images) || options.images.length === 0) {
    throw new Error('يرجى إرفاق صورة واحدة على الأقل للتحليل.');
  }
  if (options.images.length > MAX_AI_IMAGES_PER_GROUP) {
    throw new Error(`الحد الأقصى للصور في مجموعة المنتج الواحد هو ${MAX_AI_IMAGES_PER_GROUP} صور.`);
  }

  // Strictly validate every image buffer (magic bytes, PNG/JPEG/WebP only, max 5MB, blocks SVG/scripts)
  const validatedImages: Array<{ mimeType: string; base64Data: string; filename: string }> = [];
  for (const img of options.images) {
    const decoded = decodeBase64Image(img.dataUrlOrBase64);
    const check = validateReviewImageBuffer(
      decoded.buffer,
      img.declaredMime || decoded.declaredMime
    );
    if (!check.valid || !check.detectedMime) {
      throw new Error(check.error || `الصورة «${img.filename}» غير صالحة أو تتجاوز الحد المسموح.`);
    }
    validatedImages.push({
      mimeType: check.detectedMime,
      base64Data: decoded.buffer.toString('base64'),
      filename: String(img.filename || 'product.jpg').slice(0, 120)
    });
  }

  const categoryLines = options.categories
    .map((c) => `- slug: "${c.slug || c.id}" | AR: "${c.name}" | EN: "${c.nameEn || ''}"`)
    .join('\n');
  const occasionLines = options.occasions
    .map((o) => `- id: "${o.id}" | AR: "${o.name}" | EN: "${o.nameEn || ''}"`)
    .join('\n');
  const flowerLines = (options.flowerTypes?.length
    ? options.flowerTypes
    : [
        { value: 'natural', label: 'طبيعي', labelEn: 'Natural' },
        { value: 'artificial', label: 'صناعي', labelEn: 'Artificial' }
      ]
  )
    .map((f) => `- value: "${f.value}" | AR: "${f.label}" | EN: "${f.labelEn || ''}"`)
    .join('\n');

  const prompt = `You are a luxury floral merchandiser for "Flora Faten" (فلورا فاتن), a boutique flower & gift store in Makkah Al-Mukarramah.
All ${validatedImages.length} attached image(s) belong to ONE single product (possibly different angles).

Analyze ONLY what is clearly visible in the image(s) and return JSON matching the schema.
STRICT RULES:
1. Do NOT invent, estimate, or mention ANY price, currency, discount, or stock quantity.
2. Do NOT guess or assign flowerType (natural vs artificial vs satin). ALWAYS set "flowerType": "" and "flowerTypeConfidence": "uncertain".
3. Choose "suggestedCategorySlug" ONLY from the exact slugs below (or "" if unsure).
4. Choose "suggestedOccasionIds" ONLY from the exact IDs below.
5. Write elegant, concise luxury Arabic ("nameAr", "descriptionAr") and matching English ("nameEn", "descriptionEn").
6. List clearly visible colors in Arabic in "suggestedColors".

Existing Store Categories:
${categoryLines || '- none'}

Existing Store Occasions:
${occasionLines || '- none'}

Image filenames (hints only): ${validatedImages.map((v) => v.filename).join(', ')}`;

  const schema = buildAiImageJsonSchema();
  let modelUsed = '';
  let parsed: Record<string, any> = {};

  if (options.aiCallFn) {
    const res = await options.aiCallFn({ images: validatedImages, prompt, schema });
    modelUsed = res.model;
    parsed = res.parsed;
  } else {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      const err: any = new Error('مفتاح GEMINI_API_KEY غير مضبوط على الخادم لتشغيل تحليل الصور بالذكاء الاصطناعي.');
      err.status = 503;
      throw err;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const inputParts: any[] = validatedImages.map((img) => ({
      type: 'image',
      mime_type: img.mimeType,
      data: img.base64Data
    }));
    inputParts.push({ type: 'text', text: prompt });

    let lastError: any = null;
    for (const model of FREE_TIER_TRANSLATION_MODELS) {
      try {
        const interaction: any = await ai.interactions.create({
          model,
          input: inputParts,
          store: false,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema
          }
        } as any);

        const textOutput =
          interaction?.output_text ||
          interaction?.outputs?.find((o: any) => o?.type === 'text')?.text ||
          interaction?.candidates?.[0]?.content?.parts?.[0]?.text ||
          '';

        if (!textOutput) {
          throw new Error(`لم يُرجع النموذج (${model}) محتوى نصياً.`);
        }

        parsed = parseAiOutputText(textOutput);
        modelUsed = model;
        lastError = null;
        break;
      } catch (err: any) {
        lastError = err;
        const status = err?.status ?? err?.statusCode;
        const errMsg = String(err?.message || '');
        const isQuota = status === 429 || /429|quota|resource_exhausted|rate limit/i.test(errMsg);
        // STRICT FREE-TIER PROTECTION: immediately stop on quota exhaustion — NEVER fallback to paid models or burn more quota
        if (isQuota) {
          break;
        }
        // Only fall back to second FREE-TIER alias when model alias is unavailable (404 / 503)
        if (status === 503 || status === 404) {
          continue;
        }
        break;
      }
    }

    if (lastError) {
      const msg = String(lastError?.message || 'فشل تحليل الصور عبر الذكاء الاصطناعي.');
      const status = lastError?.status ?? lastError?.statusCode;
      const isQuota = status === 429 || /429|quota|resource_exhausted|rate limit/i.test(msg);
      const wrapped: any = new Error(
        isQuota
          ? 'تم الوصول إلى حد الاستخدام المجاني لنموذج Gemini. تم إيقاف التحليل تلقائياً دون الانتقال إلى أي نموذج مدفوع. يرجى المحاولة لاحقاً أو استكمال البيانات يدوياً.'
          : `تعذر تحليل الصور بالذكاء الاصطناعي: ${msg.slice(0, 180)}`
      );
      wrapped.status = isQuota ? 429 : 502;
      if (isQuota) {
        wrapped.code = 'QUOTA_EXHAUSTED';
        wrapped.stopBatch = true;
      }
      throw wrapped;
    }
  }

  // Strictly validate suggested category & occasions against real store lists
  const validCategorySlugs = new Set(options.categories.map((c) => c.slug || c.id));
  const rawCat = String(parsed.suggestedCategorySlug || '').trim();
  const matchedCategory = validCategorySlugs.has(rawCat) ? rawCat : '';

  const validOccasionIds = new Set(options.occasions.map((o) => o.id));
  const suggestedOccasionIds = Array.isArray(parsed.suggestedOccasionIds)
    ? Array.from(
        new Set(
          parsed.suggestedOccasionIds
            .map((id: any) => String(id || '').trim())
            .filter((id: string) => validOccasionIds.has(id))
        )
      ).slice(0, 12)
    : [];

  // STRICT POLICY: NEVER invent or auto-assign flowerType (natural / artificial / satin)
  const safeFlowerType: FlowerType | '' = '';
  const flowerConfidence: 'confirmed' | 'uncertain' = 'uncertain';

  const suggestedColors = Array.isArray(parsed.suggestedColors)
    ? Array.from(
        new Set(
          parsed.suggestedColors.map((c: any) => String(c || '').trim().slice(0, 40)).filter(Boolean)
        )
      ).slice(0, 12)
    : [];

  const seoKeywords = Array.isArray(parsed.seoKeywords)
    ? Array.from(
        new Set(
          parsed.seoKeywords.map((k: any) => String(k || '').trim().slice(0, 60)).filter(Boolean)
        )
      ).slice(0, 15)
    : [];

  const reminderNote = 'يرجى تحديد السعر والمخزون ونوع الورد يدوياً (لا يخترع الذكاء الاصطناعي هذه القيم).';
  const rawNote = String(parsed.notes || '').trim().slice(0, 300);

  return {
    groupId: options.groupId,
    filenames: validatedImages.map((v) => v.filename),
    nameAr: String(parsed.nameAr || '').trim().slice(0, 200),
    nameEn: String(parsed.nameEn || '').trim().slice(0, 200),
    descriptionAr: String(parsed.descriptionAr || '').trim().slice(0, 2000),
    descriptionEn: String(parsed.descriptionEn || '').trim().slice(0, 2000),
    suggestedCategorySlug: matchedCategory,
    flowerType: safeFlowerType,
    flowerTypeConfidence: flowerConfidence,
    suggestedColors,
    suggestedOccasionIds,
    seoKeywords,
    notes: rawNote ? `${rawNote} — ${reminderNote}` : reminderNote,
    model: modelUsed
  };
}

export interface BulkSavePersistenceAdapter {
  listExistingProducts: () => Promise<Product[]>;
  getProductById: (id: string) => Promise<Product | null>;
  saveProduct: (id: string, product: Product) => Promise<void>;
  mergeProductDiscounts?: (updates: Record<string, any>) => Promise<void>;
}

export interface ExecuteBulkSaveOptions {
  rows: BulkProductDraft[];
  mode: 'keep_row_status' | 'draft' | 'publish';
  overwriteExisting?: boolean;
  categories: Category[];
  authContext?: ServerAuthContext;
  adapter?: BulkSavePersistenceAdapter;
  nowIso?: string;
}

export interface ExecuteBulkSaveSummary {
  total: number;
  created: number;
  updated: number;
  skippedDuplicate: number;
  failed: number;
}

/**
 * Validates and persists a bounded chunk of bulk product drafts idempotently.
 * - Strictly blocks overwriting existing store products unless `overwriteExisting === true`.
 * - Enforces `firestore.rules` `isValidProduct` allowlist via `toFirestoreProductPayload`.
 * - Supports injectable persistence adapter for isolated testing (60 & 100 product batches).
 */
export async function executeBulkProductSaveBatch(options: ExecuteBulkSaveOptions): Promise<{
  results: BulkSaveRowResult[];
  summary: ExecuteBulkSaveSummary;
}> {
  if (!Array.isArray(options.rows) || options.rows.length === 0) {
    throw new Error('لا توجد منتجات مرسلة للحفظ.');
  }
  if (options.rows.length > MAX_BULK_SAVE_CHUNK_SIZE) {
    throw new Error(`الحد الأقصى للدفعة الواحدة هو ${MAX_BULK_SAVE_CHUNK_SIZE} منتجاً.`);
  }

  const nowIso = options.nowIso || new Date().toISOString();
  const overwriteExisting = options.overwriteExisting === true;
  const validCategorySlugs = new Set(options.categories.map((c) => c.slug || c.id));

  const adapter: BulkSavePersistenceAdapter = options.adapter || {
    listExistingProducts: () =>
      listFirestoreCollectionServer<Product>('products', { limit: 1000 }, options.authContext).catch(() => []),
    getProductById: (id: string) =>
      getFirestoreDocServer<Product>('products', id, options.authContext),
    saveProduct: async (id: string, product: Product) => {
      const ok = await setFirestoreDocServer('products', id, product, options.authContext);
      if (!ok) {
        throw new Error('تعذر الكتابة إلى قاعدة البيانات (تحقق من صلاحيات الخادم).');
      }
    },
    mergeProductDiscounts: async (updates: Record<string, any>) => {
      if (Object.keys(updates).length === 0) return;
      const existingSettings = await getFirestoreDocServer<Record<string, any>>(
        'storeSettings',
        'general',
        options.authContext
      ).catch(() => null);
      const currentDiscounts =
        existingSettings && typeof existingSettings.productDiscounts === 'object'
          ? existingSettings.productDiscounts
          : {};
      await patchFirestoreDocServer(
        'storeSettings',
        'general',
        { productDiscounts: { ...currentDiscounts, ...updates } },
        options.authContext
      ).catch(() => false);
    }
  };

  // Load existing products once per batch to catch name duplicates as well as ID/SKU matches
  const existingProducts = await adapter.listExistingProducts();
  const existingById = new Map<string, Product>();
  const existingByNormName = new Map<string, Product>();
  for (const prod of existingProducts) {
    if (!prod?.id) continue;
    existingById.set(prod.id, prod);
    const norm = normalizeArabicSearchText(prod.name);
    if (norm && !existingByNormName.has(norm)) {
      existingByNormName.set(norm, prod);
    }
  }

  const results: BulkSaveRowResult[] = [];
  const discountUpdates: Record<string, any> = {};

  for (let i = 0; i < options.rows.length; i++) {
    const rawDraft = options.rows[i];
    const rowKey = String(rawDraft?.rowKey || `row_${i}`);
    const cleanSku = normalizeSku(rawDraft?.sku);
    const productId = buildProductIdFromSku(cleanSku, rowKey, rawDraft?.existingProductId);

    const draft: BulkProductDraft = {
      ...rawDraft,
      rowKey,
      sku: cleanSku,
      name: String(rawDraft?.name ?? '').trim(),
      nameEn: String(rawDraft?.nameEn ?? '').trim(),
      description: String(rawDraft?.description ?? '').trim(),
      descriptionEn: String(rawDraft?.descriptionEn ?? '').trim(),
      category: String(rawDraft?.category ?? '').trim(),
      colors: Array.isArray(rawDraft?.colors) ? rawDraft.colors : [],
      sizes: Array.isArray(rawDraft?.sizes) ? rawDraft.sizes : [],
      occasions: Array.isArray(rawDraft?.occasions) ? rawDraft.occasions : [],
      seoKeywords: Array.isArray(rawDraft?.seoKeywords) ? rawDraft.seoKeywords : [],
      images: Array.isArray(rawDraft?.images) ? rawDraft.images : [],
      imageFilenames: Array.isArray(rawDraft?.imageFilenames) ? rawDraft.imageFilenames : [],
      status: rawDraft?.status === 'active' ? 'active' : 'draft',
      allowCardMessage: rawDraft?.allowCardMessage !== false
    };

    const effectiveMode = options.mode;
    const isPublishingRow =
      effectiveMode === 'publish' || (effectiveMode === 'keep_row_status' && draft.status === 'active');

    const validationErrors = validateBulkProductDraft(draft, i, {
      requireActiveImage: isPublishingRow,
      validCategorySlugs: validCategorySlugs.size > 0 ? validCategorySlugs : undefined
    }).filter((e) => e.severity === 'error');

    if (validationErrors.length > 0) {
      results.push({
        rowKey,
        productId,
        name: draft.name,
        ...(cleanSku ? { sku: cleanSku } : {}),
        status: 'failed',
        error: validationErrors[0].message
      });
      continue;
    }

    try {
      let existingDoc = existingById.get(productId) || null;
      if (!existingDoc) {
        existingDoc = await adapter.getProductById(productId);
      }

      const normName = normalizeArabicSearchText(draft.name);
      const nameDuplicate = !existingDoc && normName ? existingByNormName.get(normName) || null : null;

      if ((existingDoc || nameDuplicate) && !overwriteExisting) {
        const dup = existingDoc || nameDuplicate!;
        results.push({
          rowKey,
          productId: dup.id || productId,
          name: draft.name,
          ...(cleanSku ? { sku: cleanSku } : {}),
          status: 'skipped_duplicate',
          error: `المنتج موجود بالفعل في المتجر (${dup.name}). فعّل خيار تأكيد التحديث للاستبدال.`
        });
        continue;
      }

      const finalId = existingDoc?.id || nameDuplicate?.id || productId;
      const baseExisting = existingDoc || nameDuplicate || null;

      const payload = toFirestoreProductPayload(draft, {
        productId: finalId,
        mode: effectiveMode,
        categories: options.categories,
        existingProduct: baseExisting,
        nowIso
      });

      await adapter.saveProduct(finalId, payload);

      // Update in-memory maps so duplicates inside the SAME chunk are also caught idempotently
      existingById.set(finalId, payload);
      if (normName) {
        existingByNormName.set(normName, payload);
      }

      if (payload.discountEnabled && typeof payload.salePrice === 'number') {
        discountUpdates[finalId] = {
          discountEnabled: true,
          salePrice: payload.salePrice,
          discountNoEndDate: true,
          updatedAt: nowIso
        };
      }

      results.push({
        rowKey,
        productId: finalId,
        name: payload.name,
        ...(cleanSku ? { sku: cleanSku } : {}),
        status: baseExisting ? 'updated' : 'created'
      });
    } catch (err: any) {
      results.push({
        rowKey,
        productId,
        name: draft.name,
        ...(cleanSku ? { sku: cleanSku } : {}),
        status: 'failed',
        error: String(err?.message || 'حدث خطأ أثناء حفظ المنتج.')
      });
    }
  }

  if (Object.keys(discountUpdates).length > 0 && adapter.mergeProductDiscounts) {
    await adapter.mergeProductDiscounts(discountUpdates);
  }

  const summary: ExecuteBulkSaveSummary = {
    total: results.length,
    created: results.filter((r) => r.status === 'created').length,
    updated: results.filter((r) => r.status === 'updated').length,
    skippedDuplicate: results.filter((r) => r.status === 'skipped_duplicate').length,
    failed: results.filter((r) => r.status === 'failed').length
  };

  return { results, summary };
}
