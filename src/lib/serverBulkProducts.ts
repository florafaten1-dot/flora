import ExcelJS from 'exceljs';
import { GoogleGenAI } from '@google/genai';
import type { Category, FlowerType, OccasionInfo, Product } from '../types/index.js';
import {
  buildProductIdFromSku,
  type BulkAiSuggestion,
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
export const MAX_XLSX_ZIP_ENTRIES = 80;
export const MAX_XLSX_ENTRY_UNCOMPRESSED_BYTES = 12 * 1024 * 1024; // 12MB
export const MAX_XLSX_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25MB
export const MAX_XLSX_COMPRESSION_RATIO = 30;

const BLOCKED_XLSX_ENTRY_EXTENSIONS = /\.(bin|exe|dll|bat|cmd|sh|ps1|js|mjs|cjs|vbs|vbe|php|py|svg|html|htm|hta|jar)$/i;

/**
 * Inspects an `.xlsx` buffer's ZIP Central Directory BEFORE handing it to exceljs.
 * Defends against zip bombs, path traversal (Zip Slip), encrypted archives,
 * VBA macros (`vbaProject.bin`), and embedded executables/scripts.
 */
export function inspectXlsxZipSafety(buffer: Buffer): {
  valid: boolean;
  entryCount: number;
  totalUncompressedBytes: number;
  error?: string;
} {
  if (!buffer || buffer.length < 22) {
    return { valid: false, entryCount: 0, totalUncompressedBytes: 0, error: 'ملف Excel تالف أو غير مكتمل.' };
  }
  // Must start with ZIP Local File Header signature PK\x03\x04
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    return { valid: false, entryCount: 0, totalUncompressedBytes: 0, error: 'الملف المرفوع ليس ملف Excel (.xlsx) حقيقياً.' };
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
    return { valid: false, entryCount: 0, totalUncompressedBytes: 0, error: 'بنية الأرشيف المضغوط داخل ملف Excel غير صالحة.' };
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_XLSX_ZIP_ENTRIES) {
    return {
      valid: false,
      entryCount: totalEntries,
      totalUncompressedBytes: 0,
      error: `ملف Excel يحتوي على عدد مفرط من الملفات الداخلية (${totalEntries}) — تم رفضه لحماية الذاكرة.`
    };
  }
  if (cdOffset + cdSize > buffer.length) {
    return { valid: false, entryCount: 0, totalUncompressedBytes: 0, error: 'رأس أرشيف Excel تالف.' };
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'فهرس ملف Excel غير صالح.' };
    }

    const gpFlags = buffer.readUInt16LE(cursor + 8);
    if ((gpFlags & 0x01) !== 0) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'لا يُسمح برفع ملفات Excel مشفّرة أو محمية بكلمة مرور.' };
    }

    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);

    if (cursor + 46 + nameLen > buffer.length) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'اسم ملف داخلي غير صالح داخل Excel.' };
    }

    const entryName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const normalizedName = entryName.replace(/\\/g, '/');

    if (
      normalizedName.includes('\0') ||
      normalizedName.includes('..') ||
      normalizedName.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalizedName)
    ) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'تم اكتشاف مسار غير آمن داخل ملف Excel وتم رفض الملف.' };
    }

    const lowerEntry = normalizedName.toLowerCase();
    if (lowerEntry.includes('vbaproject') || BLOCKED_XLSX_ENTRY_EXTENSIONS.test(lowerEntry)) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'ملف Excel يحتوي على ماكرو أو محتوى تنفيذي غير مسموح به.' };
    }

    if (uncompressedSize > MAX_XLSX_ENTRY_UNCOMPRESSED_BYTES) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'حجم البيانات المفكوكة داخل ملف Excel يتجاوز الحد الآمن (12 ميجابايت).' };
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_XLSX_TOTAL_UNCOMPRESSED_BYTES) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'إجمالي حجم ملف Excel بعد فك الضغط يتجاوز الحد الآمن (25 ميجابايت) — يُشتبه بملف مضغوط بشكل مفرط.' };
    }

    if (uncompressedSize > 65536 && compressedSize > 0 && uncompressedSize / compressedSize > MAX_XLSX_COMPRESSION_RATIO) {
      return { valid: false, entryCount: i, totalUncompressedBytes: totalUncompressed, error: 'نسبة الضغط داخل ملف Excel غير طبيعية (احتمال Zip Bomb) — تم رفض الملف.' };
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return { valid: true, entryCount: totalEntries, totalUncompressedBytes: totalUncompressed };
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
  const sampleOccasion = options.occasions[0]?.id || 'romantic';
  const sampleFlower = options.flowerTypes?.[0]?.value || 'natural';

  const sampleRows = [
    {
      sku: 'FF-EX-001',
      name: 'مثال (احذفه قبل الرفع): باقة ورد فاخرة',
      nameEn: 'Example: Luxury Rose Bouquet',
      description: 'وصف تسويقي فاخر للباقة مع تغليف أنيق مناسب للهدايا داخل مكة المكرمة.',
      descriptionEn: 'Luxury rose bouquet wrapped in signature Flora Faten packaging.',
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
      name: 'مثال (احذفه قبل الرفع): فازة ورد ستان',
      nameEn: 'Example: Satin Rose Vase',
      description: 'تنسيق ورد ستان يدوم طويلاً مع قاعدة فاخرة جاهزة للإهداء.',
      descriptionEn: 'Long-lasting handmade satin rose arrangement in a luxury vase.',
      price: 320,
      discountPercent: '',
      salePrice: '',
      category: sampleCategory,
      flowerType: 'artificial',
      stock: 8,
      colors: 'وردي، ذهبي',
      sizes: 'قياسي:320',
      occasions: sampleOccasion,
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
}> {
  if (!options.buffer || options.buffer.length === 0) {
    throw new Error('الملف المرفوع فارغ.');
  }
  if (options.buffer.length > MAX_EXCEL_FILE_BYTES) {
    throw new Error('حجم الملف يتجاوز الحد المسموح به (5 ميجابايت).');
  }

  const lowerName = String(options.filename || '').toLowerCase();
  let rawRows: Record<string, string>[] = [];

  if (/\.(xlsm|xlsb|xls|xltm|xlam)$/.test(lowerName)) {
    throw new Error('ملفات الماكرو أو الصيغ القديمة (.xlsm/.xls/.xlsb) محظورة لأسباب أمنية. يرجى الحفظ بصيغة .xlsx أو .csv.');
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    if (options.buffer.includes(0)) {
      throw new Error('ملف CSV يحتوي على بيانات ثنائية غير صالحة.');
    }
    const csvText = options.buffer.toString('utf8');
    rawRows = parseCsvRows(csvText).rows;
  } else if (lowerName.endsWith('.xlsx')) {
    const safety = inspectXlsxZipSafety(options.buffer);
    if (!safety.valid) {
      throw new Error(safety.error || 'ملف Excel غير آمن أو تالف.');
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(options.buffer as any);
    const sheet = wb.worksheets[0];
    if (!sheet) {
      throw new Error('ملف Excel لا يحتوي على أي ورقة عمل صالحة.');
    }
    if (sheet.columnCount > MAX_BULK_IMPORT_COLUMNS) {
      throw new Error(`عدد الأعمدة في ملف Excel (${sheet.columnCount}) يتجاوز الحد المسموح (${MAX_BULK_IMPORT_COLUMNS}).`);
    }

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber <= MAX_BULK_IMPORT_COLUMNS) {
        headers[colNumber] = extractExcelCellText(cell.value).slice(0, 120);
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

  const drafts: BulkProductDraft[] = [];
  const warnings: BulkRowValidationError[] = [];

  limited.forEach((row, idx) => {
    const { draft, warnings: rowWarnings } = normalizeImportedRow(row, idx, {
      categories: options.categories,
      occasions: options.occasions,
      flowerTypes: options.flowerTypes
    });
    drafts.push(draft);
    warnings.push(...rowWarnings);
  });

  return {
    drafts,
    warnings,
    totalRowsRead: limited.length,
    truncated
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
