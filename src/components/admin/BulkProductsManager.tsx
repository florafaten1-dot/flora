import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Images,
  Layers,
  Link2,
  Loader2,
  Merge,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Star,
  StopCircle,
  Trash2,
  Unlink,
  Upload,
  X
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import {
  BULK_IMPORT_FIELDS,
  type BulkAiSuggestion,
  type BulkColumnMapping,
  type BulkImportFieldKey,
  type BulkProductDraft,
  type BulkRowValidationError,
  type BulkSaveRowResult,
  chunkArray,
  computeDiscountPercentFromPrices,
  computeSalePriceFromDiscount,
  createEmptyBulkDraft,
  DEFAULT_BULK_SAVE_CHUNK_SIZE,
  detectBulkDuplicates,
  formatColorsToCell,
  formatSizesToCell,
  mapRowsToBulkDrafts,
  matchImagesToDrafts,
  MAX_AI_IMAGES_PER_GROUP,
  MAX_BULK_IMAGES_BATCH,
  MAX_BULK_IMPORT_ROWS,
  MAX_IMAGES_PER_PRODUCT,
  normalizeBulkDraftForSave,
  normalizeSku,
  parseColorNameList,
  parseNullableInteger,
  parseNullableNumber,
  parseSizesCell,
  sanitizeSpreadsheetCell,
  suggestColumnMapping,
  validateBulkProductDraft
} from '../../lib/bulkProductUtils';
import {
  clearBulkSessionLocally,
  compressImageForAi,
  loadBulkSessionLocally,
  type PersistedDraftImageMapping,
  saveBulkSessionLocally
} from '../../lib/bulkDraftStorage';
import {
  extractImageFilesFromZip,
  type RejectedZipEntry
} from '../../lib/zipImageExtractor';
import { roundCurrency } from '../../lib/discountUtils';

type WorkspaceMode = 'excel' | 'ai_images' | 'table';
type RowFilterMode = 'all' | 'errors' | 'duplicates' | 'ready';

interface LocalImageItem {
  localId: string;
  file: File;
  filename: string;
  previewUrl: string;
  uploadedUrl?: string;
}

interface AiImageGroup {
  groupId: string;
  images: LocalImageItem[];
  status: 'pending' | 'analyzing' | 'done' | 'error';
  suggestion?: BulkAiSuggestion;
  error?: string;
  addedToTable?: boolean;
}

interface PendingSpreadsheetImport {
  filename: string;
  rawHeaders: string[];
  rawRows: Record<string, unknown>[];
  suggestedMapping: BulkColumnMapping;
  mapping: BulkColumnMapping;
  truncated: boolean;
  embeddedImagesCount: number;
  hasDrawings: boolean;
  fileWarnings: BulkRowValidationError[];
  mergeBySku: boolean;
}

interface UnmatchedImageItem {
  id: string;
  filename: string;
  folderPath: string;
  previewUrl: string;
  file: File;
}

const ACCEPTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const ACCEPTED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

async function collectDroppedEntries(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; folderPath: string }>> {
  const out: Array<{ file: File; folderPath: string }> = [];
  const items = Array.from(dataTransfer.items || []);

  const readEntry = (entry: any, parentPath: string): Promise<void> =>
    new Promise((resolve) => {
      if (!entry) {
        resolve();
        return;
      }
      if (entry.isFile) {
        entry.file(
          (file: File) => {
            out.push({ file, folderPath: parentPath });
            resolve();
          },
          () => resolve()
        );
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const nextFolder = parentPath ? `${parentPath}/${entry.name}` : entry.name;
        const readBatch = () => {
          reader.readEntries(
            async (entries: any[]) => {
              if (!entries || entries.length === 0) {
                resolve();
                return;
              }
              for (const child of entries) {
                await readEntry(child, nextFolder);
              }
              readBatch();
            },
            () => resolve()
          );
        };
        readBatch();
      } else {
        resolve();
      }
    });

  if (items.length > 0 && typeof (items[0] as any).webkitGetAsEntry === 'function') {
    for (const item of items) {
      const entry = (item as any).webkitGetAsEntry?.();
      if (entry) {
        await readEntry(entry, '');
      }
    }
    if (out.length > 0) return out;
  }

  return Array.from(dataTransfer.files || []).map((file) => {
    const rel = String((file as any).webkitRelativePath || '');
    const parts = rel.split('/').filter(Boolean);
    return {
      file,
      folderPath: parts.length > 1 ? parts.slice(0, -1).join('/') : ''
    };
  });
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`تعذر قراءة الملف: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const BulkProductsManager: React.FC = () => {
  const { products, categories, occasions, filterSettings, uploadProductImage } = useStore();

  const [mode, setMode] = useState<WorkspaceMode>('excel');
  const [drafts, setDrafts] = useState<BulkProductDraft[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [rowFilter, setRowFilter] = useState<RowFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Pending local image files keyed by object preview URL or localId
  const pendingFilesRef = useRef<Map<string, File>>(new Map());
  const fileIdByUrlRef = useRef<Map<string, string>>(new Map());
  const objectUrlsRef = useRef<string[]>([]);

  // Local draft persistence state (IndexedDB + localStorage fallback)
  const [hasHydratedDraft, setHasHydratedDraft] = useState(false);
  const [lastLocalSavedAt, setLastLocalSavedAt] = useState<string | null>(null);
  const [isSavingDraftLocal, setIsSavingDraftLocal] = useState(false);

  // Import & Media Matching state
  const [isImportingFile, setIsImportingFile] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [importWarnings, setImportWarnings] = useState<BulkRowValidationError[]>([]);
  const [pendingImport, setPendingImport] = useState<PendingSpreadsheetImport | null>(null);
  const [excelMatchNote, setExcelMatchNote] = useState<string | null>(null);
  const [isDraggingExcel, setIsDraggingExcel] = useState(false);
  const [isDraggingMatchImages, setIsDraggingMatchImages] = useState(false);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [imageImportProgress, setImageImportProgress] = useState<{ label: string; percent: number; done: number; total: number }>({
    label: '',
    percent: 0,
    done: 0,
    total: 0
  });
  const [unmatchedImages, setUnmatchedImages] = useState<UnmatchedImageItem[]>([]);
  const [rejectedZipEntries, setRejectedZipEntries] = useState<RejectedZipEntry[]>([]);
  const [manualAssignTargets, setManualAssignTargets] = useState<Record<string, string>>({});
  const [managingImagesRowKey, setManagingImagesRowKey] = useState<string | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const matchImagesInputRef = useRef<HTMLInputElement | null>(null);
  const matchFolderInputRef = useRef<HTMLInputElement | null>(null);
  const matchZipInputRef = useRef<HTMLInputElement | null>(null);

  // AI Image Studio state
  const [aiGroups, setAiGroups] = useState<AiImageGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());
  const [isDraggingAiImages, setIsDraggingAiImages] = useState(false);
  const [showAiCostModal, setShowAiCostModal] = useState(false);
  const [aiModalTargetMode, setAiModalTargetMode] = useState<'pending' | 'selected'>('pending');
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [aiProgress, setAiProgress] = useState({ done: 0, total: 0 });
  const aiCancelRequestedRef = useRef(false);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const aiImagesInputRef = useRef<HTMLInputElement | null>(null);

  // Bulk Edit Toolbar state (unified values applied in ONE click)
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkFlowerType, setBulkFlowerType] = useState('');
  const [bulkStock, setBulkStock] = useState('');
  const [bulkDiscount, setBulkDiscount] = useState('');
  const [bulkFixedPrice, setBulkFixedPrice] = useState('');
  const [bulkPriceAdjustType, setBulkPriceAdjustType] = useState<'fixed_add' | 'percent'>('percent');
  const [bulkPriceAdjustVal, setBulkPriceAdjustVal] = useState('');
  const [bulkStatus, setBulkStatus] = useState<'' | 'draft' | 'active'>('');

  // Saving state
  const [autoTranslateOnSave, setAutoTranslateOnSave] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ phase: 'idle' | 'uploading' | 'saving'; done: number; total: number }>({
    phase: 'idle',
    done: 0,
    total: 0
  });
  const [saveResults, setSaveResults] = useState<BulkSaveRowResult[]>([]);
  const [lastSaveAction, setLastSaveAction] = useState<'keep_row_status' | 'draft' | 'publish'>('draft');
  const [pendingOverwritePrompt, setPendingOverwritePrompt] = useState<{
    rows: BulkProductDraft[];
    action: 'keep_row_status' | 'draft' | 'publish';
    duplicateNames: string[];
  } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  // Per-row inline image picker
  const rowImageInputRef = useRef<HTMLInputElement | null>(null);
  const activeImageTargetRowRef = useRef<string | null>(null);

  // Clean up object URLs & active AI requests on unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      aiCancelRequestedRef.current = true;
      aiAbortControllerRef.current?.abort();
      urls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  // Hydrate previously saved drafts & local image blobs across page refresh
  useEffect(() => {
    let active = true;
    (async () => {
      const { session, filesByLocalId } = await loadBulkSessionLocally();
      if (!active) return;
      if (session) {
        const restoredUrlByLocalId = new Map<string, string>();
        filesByLocalId.forEach((file, localId) => {
          const url = URL.createObjectURL(file);
          objectUrlsRef.current.push(url);
          pendingFilesRef.current.set(url, file);
          fileIdByUrlRef.current.set(url, localId);
          restoredUrlByLocalId.set(localId, url);
        });

        const restoredDrafts = (session.drafts || []).map((d) => ({
          ...d,
          images: (d.images || [])
            .map((img) => {
              if (img.startsWith('idb://')) {
                const lid = img.slice('idb://'.length);
                return restoredUrlByLocalId.get(lid) || '';
              }
              return img;
            })
            .filter(Boolean)
        }));

        const restoredGroups: AiImageGroup[] = (session.aiGroups || [])
          .map((g) => {
            const imgs: LocalImageItem[] = g.images
              .map((ref) => {
                const file = filesByLocalId.get(ref.localId);
                const previewUrl = restoredUrlByLocalId.get(ref.localId);
                if (!file || !previewUrl) return null;
                return {
                  localId: ref.localId,
                  file,
                  filename: ref.filename || file.name,
                  previewUrl
                };
              })
              .filter((x): x is LocalImageItem => Boolean(x));
            if (imgs.length === 0) return null;
            return {
              groupId: g.groupId,
              images: imgs,
              status: g.status,
              suggestion: g.suggestion,
              error: g.error,
              addedToTable: g.addedToTable
            } as AiImageGroup;
          })
          .filter((x): x is AiImageGroup => Boolean(x));

        if (restoredDrafts.length > 0 || restoredGroups.length > 0) {
          setDrafts(restoredDrafts);
          setAiGroups(restoredGroups);
          setLastLocalSavedAt(session.savedAt);
          if (restoredDrafts.length > 0) setMode('table');
          else if (restoredGroups.length > 0) setMode('ai_images');
          setFeedback({
            type: 'success',
            message: `تمت استعادة مسودة محفوظة (${restoredDrafts.length} صف في الجدول، ${restoredGroups.length} مجموعة صور) تلقائياً.`
          });
        }
      }
      setHasHydratedDraft(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistCurrentDraft = useCallback(
    async (showToast = false) => {
      setIsSavingDraftLocal(true);
      try {
        if (drafts.length === 0 && aiGroups.length === 0) {
          await clearBulkSessionLocally();
          setLastLocalSavedAt(null);
          return;
        }
        const filesByLocalId = new Map<string, File>();
        const fileRefsMap = new Map<string, PersistedDraftImageMapping>();

        const trackUrl = (url: string, fallbackName = 'product.jpg'): string => {
          const file = pendingFilesRef.current.get(url);
          if (!file) return url;
          let lid = fileIdByUrlRef.current.get(url);
          if (!lid) {
            lid = makeLocalId('file');
            fileIdByUrlRef.current.set(url, lid);
          }
          filesByLocalId.set(lid, file);
          fileRefsMap.set(lid, {
            localId: lid,
            filename: file.name || fallbackName,
            mimeType: file.type || 'image/jpeg'
          });
          return `idb://${lid}`;
        };

        const serializedDrafts = drafts.map((d) => ({
          ...d,
          images: d.images.map((u, idx) => trackUrl(u, d.imageFilenames[idx] || 'product.jpg'))
        }));

        const serializedGroups = aiGroups.map((g) => ({
          groupId: g.groupId,
          status: (g.status === 'analyzing' ? 'pending' : g.status) as 'pending' | 'done' | 'error',
          suggestion: g.suggestion,
          error: g.error,
          addedToTable: g.addedToTable,
          images: g.images.map((img) => {
            fileIdByUrlRef.current.set(img.previewUrl, img.localId);
            filesByLocalId.set(img.localId, img.file);
            fileRefsMap.set(img.localId, {
              localId: img.localId,
              filename: img.filename,
              mimeType: img.file.type || 'image/jpeg'
            });
            return {
              localId: img.localId,
              filename: img.filename,
              mimeType: img.file.type || 'image/jpeg'
            };
          })
        }));

        const savedAt = new Date().toISOString();
        const ok = await saveBulkSessionLocally(
          {
            savedAt,
            drafts: serializedDrafts,
            aiGroups: serializedGroups,
            fileRefs: Array.from(fileRefsMap.values())
          },
          filesByLocalId
        );
        if (ok) {
          setLastLocalSavedAt(savedAt);
          if (showToast) {
            setFeedback({
              type: 'success',
              message: 'تم حفظ المسودة محلياً مع الصور — يمكنك تحديث الصفحة أو العودة لاحقاً دون فقدان البيانات.'
            });
          }
        }
      } finally {
        setIsSavingDraftLocal(false);
      }
    },
    [drafts, aiGroups]
  );

  // Debounced auto-save whenever drafts or AI groups change
  useEffect(() => {
    if (!hasHydratedDraft) return;
    const timer = setTimeout(() => {
      void persistCurrentDraft(false);
    }, 800);
    return () => clearTimeout(timer);
  }, [hasHydratedDraft, drafts, aiGroups, persistCurrentDraft]);

  const flowerTypes = useMemo(() => {
    const list = filterSettings?.flowerTypes || [];
    return list.length > 0
      ? list
      : [
          { id: 'ft_natural', value: 'natural', name: 'طبيعي', nameEn: 'Natural', isActive: true, order: 1 },
          { id: 'ft_artificial', value: 'artificial', name: 'صناعي', nameEn: 'Artificial', isActive: true, order: 2 },
          { id: 'ft_satin', value: 'satin', name: 'ستان', nameEn: 'Satin', isActive: true, order: 3 }
        ];
  }, [filterSettings]);

  const validCategorySlugs = useMemo(
    () => new Set(categories.map((c) => c.slug || c.id)),
    [categories]
  );

  const getAuthHeaders = useCallback(async (json = true): Promise<Record<string, string>> => {
    const user = auth.currentUser;
    if (!user) throw new Error('يرجى تسجيل الدخول بحساب إداري لإتمام العملية.');
    const token = await user.getIdToken();
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (json) headers['Content-Type'] = 'application/json';
    return headers;
  }, []);

  const registerPreviewFile = useCallback((file: File): string => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    pendingFilesRef.current.set(url, file);
    return url;
  }, []);

  // Live validation + duplicate detection across staging table
  const validationMap = useMemo(() => {
    const map = new Map<string, BulkRowValidationError[]>();
    drafts.forEach((d, idx) => {
      const errs = validateBulkProductDraft(d, idx, {
        requireActiveImage: d.status === 'active',
        validCategorySlugs: validCategorySlugs.size > 0 ? validCategorySlugs : undefined,
          isPendingLocalImage: (url) => pendingFilesRef.current.has(url)
      });
      map.set(d.rowKey, errs);
    });
    return map;
  }, [drafts, validCategorySlugs]);

  const duplicates = useMemo(
    () => detectBulkDuplicates(drafts, products),
    [drafts, products]
  );

  const duplicateMap = useMemo(() => {
    const map = new Map<string, typeof duplicates>();
    duplicates.forEach((dup) => {
      const list = map.get(dup.rowKey) || [];
      list.push(dup);
      map.set(dup.rowKey, list);
    });
    return map;
  }, [duplicates]);

  const counts = useMemo(() => {
    let errorRows = 0;
    let duplicateRows = 0;
    let readyRows = 0;
    drafts.forEach((d) => {
      const hasErr = (validationMap.get(d.rowKey) || []).some((e) => e.severity === 'error');
      const hasDup = (duplicateMap.get(d.rowKey) || []).length > 0;
      if (hasErr) errorRows++;
      if (hasDup) duplicateRows++;
      if (!hasErr) readyRows++;
    });
    return { total: drafts.length, errorRows, duplicateRows, readyRows };
  }, [drafts, validationMap, duplicateMap]);

  const filteredDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return drafts.filter((d) => {
      const errs = validationMap.get(d.rowKey) || [];
      const dups = duplicateMap.get(d.rowKey) || [];
      const hasErr = errs.some((e) => e.severity === 'error');
      if (rowFilter === 'errors' && !hasErr) return false;
      if (rowFilter === 'duplicates' && dups.length === 0) return false;
      if (rowFilter === 'ready' && hasErr) return false;
      if (q) {
        const hay = `${d.sku} ${d.name} ${d.nameEn} ${d.category} ${d.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [drafts, rowFilter, searchQuery, validationMap, duplicateMap]);

  const allVisibleSelected =
    filteredDrafts.length > 0 && filteredDrafts.every((d) => selectedKeys.has(d.rowKey));

  // ==============================
  // Excel / CSV Handlers
  // ==============================
  const handleDownloadTemplate = async () => {
    setIsDownloadingTemplate(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders(false);
      const res = await fetch('/api/admin/products/bulk-template', { headers });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'تعذر تحميل قالب Excel.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'flora-faten-bulk-template.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setFeedback({ type: 'success', message: 'تم تحميل قالب Excel الجاهز بنجاح.' });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'حدث خطأ أثناء تحميل القالب.' });
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleParseSpreadsheetFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (/\.(xlsm|xlsb|xls|xltm|xlam)$/.test(lower)) {
      setFeedback({
        type: 'error',
        message: 'ملفات الماكرو أو الصيغ القديمة (.xlsm/.xls/.xlsb) غير مسموحة لأسباب أمنية. يرجى الحفظ بصيغة .xlsx أو .csv.'
      });
      return;
    }
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.tsv')) {
      setFeedback({ type: 'error', message: 'يرجى اختيار ملف بصيغة Excel (.xlsx) أو CSV (.csv) فقط.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', message: 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميجابايت).' });
      return;
    }

    setIsImportingFile(true);
    setFeedback(null);
    setImportWarnings([]);
    setExcelMatchNote(null);

    try {
      const fileBase64 = await readFileAsBase64(file);
      const headers = await getAuthHeaders(true);
      const res = await fetch('/api/admin/products/bulk-parse', {
        method: 'POST',
        headers,
        body: JSON.stringify({ filename: file.name, fileBase64 })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'تعذر قراءة ملف المنتجات.');
      }
      const embeddedCount = Number(data.embeddedImagesCount) || 0;
      const hasDrawings = Boolean(data.hasDrawings);
      const rawHeaders: string[] = Array.isArray(data.rawHeaders)
        ? data.rawHeaders.map((h: unknown) => String(h ?? '').trim()).filter(Boolean)
        : [];
      const rawRows: Record<string, unknown>[] = Array.isArray(data.rawRows) ? data.rawRows : [];
      const allServerWarnings: BulkRowValidationError[] = Array.isArray(data.warnings) ? data.warnings : [];
      const fileWarnings = allServerWarnings.filter((w) => w.rowKey === '__file__');

      if (rawHeaders.length > 0 && rawRows.length > 0) {
        const baseSuggested: BulkColumnMapping =
          data.suggestedMapping && typeof data.suggestedMapping === 'object'
            ? { ...data.suggestedMapping }
            : suggestColumnMapping(rawHeaders);
        const normalizedSuggested: BulkColumnMapping = {};
        for (const h of rawHeaders) {
          normalizedSuggested[h] = (baseSuggested[h] || '') as BulkImportFieldKey | '';
        }
        const matchedCount = Object.values(normalizedSuggested).filter(Boolean).length;

        setPendingImport({
          filename: file.name,
          rawHeaders,
          rawRows,
          suggestedMapping: normalizedSuggested,
          mapping: { ...normalizedSuggested },
          truncated: Boolean(data.truncated),
          embeddedImagesCount: embeddedCount,
          hasDrawings,
          fileWarnings,
          mergeBySku: false
        });
        setImportWarnings(fileWarnings);
        setMode('excel');
        const embeddedNote =
          embeddedCount > 0
            ? ` تم اكتشاف ${embeddedCount} صورة مضمّنة وتجاهلها بأمان.`
            : hasDrawings
            ? ' تم تجاهل الرسومات الداخلية بأمان.'
            : '';
        setFeedback({
          type: data.truncated || embeddedCount > 0 ? 'warning' : 'success',
          message: `تمت قراءة ${rawRows.length} منتجاً و${rawHeaders.length} عموداً من «${file.name}» (مطابقة تلقائية لـ ${matchedCount} عمود).${embeddedNote} راجع مطابقة الأعمدة أدناه ثم اضغط «اعتماد المطابقة واستيراد المنتجات للجدول».`
        });
        return;
      }

      // Graceful fallback if rawRows is unavailable
      const importedDrafts: BulkProductDraft[] = Array.isArray(data.drafts) ? data.drafts : [];
      setDrafts((prev) => [...prev, ...importedDrafts]);
      setImportWarnings(allServerWarnings);
      setSaveResults([]);
      setMode('table');
      const embeddedNote =
        embeddedCount > 0
          ? ` تم اكتشاف ${embeddedCount} صورة مضمّنة وتجاهلها بأمان؛ يمكنك الآن رفع صور المنتجات بشكل منفصل وربطها تلقائياً باستخدام SKU (عدة صور لكل منتج).`
          : hasDrawings
          ? ' تم تجاهل الرسومات/الأشكال الداخلية بأمان واستيراد بيانات المنتجات فقط.'
          : '';
      setFeedback({
        type: data.truncated || embeddedCount > 0 ? 'warning' : 'success',
        message: data.truncated
          ? `تم استيراد ${importedDrafts.length} منتجاً (الحد الأقصى للاستيراد الواحد هو ${MAX_BULK_IMPORT_ROWS} صف).${embeddedNote} راجع الجدول أدناه قبل الحفظ.`
          : `تم استيراد ${importedDrafts.length} منتجاً من «${file.name}».${embeddedNote} يمكنك الآن ربط الصور ومراجعة الأخطاء والتكرار قبل الحفظ.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'حدث خطأ أثناء قراءة الملف.' });
    } finally {
      setIsImportingFile(false);
    }
  };

  const handleApplyPendingImportMapping = () => {
    if (!pendingImport) return;
    const mappedFieldSet = new Set(
      Object.values(pendingImport.mapping).filter((v): v is BulkImportFieldKey => Boolean(v))
    );
    if (mappedFieldSet.size === 0) {
      setFeedback({
        type: 'error',
        message: 'يرجى مطابقة عمود واحد على الأقل قبل اعتماد الاستيراد.'
      });
      return;
    }

    const mappedFlowerTypes = flowerTypes.map((ft) => ({
      value: ft.value,
      label: ft.name,
      labelEn: ft.nameEn
    }));

    const { drafts: mappedDrafts, warnings: mappingWarnings } = mapRowsToBulkDrafts(
      pendingImport.rawRows,
      pendingImport.mapping,
      {
        categories,
        occasions,
        flowerTypes: mappedFlowerTypes
      }
    );

    let updatedCount = 0;
    let addedCount = 0;

    if (pendingImport.mergeBySku && drafts.length > 0) {
      const next = drafts.map((item) => ({ ...item }));
      const indexBySku = new Map<string, number>();
      next.forEach((item, idx) => {
        const clean = normalizeSku(item.sku);
        if (clean && !indexBySku.has(clean)) {
          indexBySku.set(clean, idx);
        }
      });

      for (const incoming of mappedDrafts) {
        const cleanSku = normalizeSku(incoming.sku);
        const matchIdx = cleanSku ? indexBySku.get(cleanSku) : undefined;
        if (matchIdx === undefined) {
          next.push(incoming);
          addedCount++;
          if (cleanSku) indexBySku.set(cleanSku, next.length - 1);
          continue;
        }
        const existing = next[matchIdx];
        updatedCount++;
        const mergedFilenames = Array.from(
          new Set([...existing.imageFilenames, ...incoming.imageFilenames])
        ).slice(0, MAX_IMAGES_PER_PRODUCT);
        const mergedImages =
          existing.images.length > 0
            ? existing.images
            : incoming.images.slice(0, MAX_IMAGES_PER_PRODUCT);

        next[matchIdx] = {
          ...existing,
          // Strictly keep existing rowKey, sku, existingProductId, and uploaded images
          sku: existing.sku,
          images: mergedImages,
          imageFilenames: mergedFilenames,
          name: mappedFieldSet.has('name') && incoming.name.trim() ? incoming.name : existing.name,
          nameEn: mappedFieldSet.has('nameEn') && incoming.nameEn.trim() ? incoming.nameEn : existing.nameEn,
          description:
            mappedFieldSet.has('description') && incoming.description.trim()
              ? incoming.description
              : existing.description,
          descriptionEn:
            mappedFieldSet.has('descriptionEn') && incoming.descriptionEn.trim()
              ? incoming.descriptionEn
              : existing.descriptionEn,
          careInstructions:
            mappedFieldSet.has('careInstructions') && incoming.careInstructions?.trim()
              ? incoming.careInstructions
              : existing.careInstructions,
          careInstructionsEn:
            mappedFieldSet.has('careInstructionsEn') && incoming.careInstructionsEn?.trim()
              ? incoming.careInstructionsEn
              : existing.careInstructionsEn,
          price: mappedFieldSet.has('price') && incoming.price !== null ? incoming.price : existing.price,
          discountPercent:
            (mappedFieldSet.has('discountPercent') || mappedFieldSet.has('salePrice')) &&
            incoming.discountPercent !== null
              ? incoming.discountPercent
              : existing.discountPercent,
          salePrice:
            (mappedFieldSet.has('salePrice') || mappedFieldSet.has('discountPercent')) &&
            incoming.salePrice !== null
              ? incoming.salePrice
              : existing.salePrice,
          category:
            mappedFieldSet.has('category') && incoming.category.trim() ? incoming.category : existing.category,
          flowerType:
            mappedFieldSet.has('flowerType') && incoming.flowerType ? incoming.flowerType : existing.flowerType,
          flowerTypeConfidence:
            mappedFieldSet.has('flowerType') && incoming.flowerType
              ? 'confirmed'
              : existing.flowerTypeConfidence,
          stock: mappedFieldSet.has('stock') && incoming.stock !== null ? incoming.stock : existing.stock,
          colors: mappedFieldSet.has('colors') && incoming.colors.length > 0 ? incoming.colors : existing.colors,
          sizes: mappedFieldSet.has('sizes') && incoming.sizes.length > 0 ? incoming.sizes : existing.sizes,
          occasions:
            mappedFieldSet.has('occasions') && incoming.occasions.length > 0
              ? incoming.occasions
              : existing.occasions,
          seoKeywords:
            mappedFieldSet.has('seoKeywords') && incoming.seoKeywords.length > 0
              ? incoming.seoKeywords
              : existing.seoKeywords,
          status: mappedFieldSet.has('status') ? incoming.status : existing.status
        };
      }
      setDrafts(next);
    } else {
      addedCount = mappedDrafts.length;
      setDrafts((prev) => [...prev, ...mappedDrafts]);
    }

    const combinedWarnings = [...pendingImport.fileWarnings, ...mappingWarnings];
    setImportWarnings(combinedWarnings);
    setSaveResults([]);
    const embeddedNote =
      pendingImport.embeddedImagesCount > 0
        ? ` (تم اكتشاف ${pendingImport.embeddedImagesCount} صورة مضمّنة وتجاهلها بأمان — يمكنك رفع الصور منفصلة وربطها بالـ SKU).`
        : '';
    const mergedText = pendingImport.mergeBySku
      ? `تم تحديث ${updatedCount} صفاً مطابقاً بالـ SKU (مع الاحتفاظ بالصور الحالية) وإضافة ${addedCount} صفاً جديداً`
      : `تم استيراد ${addedCount} منتجاً`;
    const missingRequired = BULK_IMPORT_FIELDS.filter((f) => f.required && !mappedFieldSet.has(f.key)).map(
      (f) => f.labelAr
    );
    const missingNote =
      missingRequired.length > 0
        ? ` تنبيه: لم يتم ربط الحقول الإلزامية التالية (${missingRequired.join('، ')}) — ستظهر كحقول ناقصة لكل صف في الجدول.`
        : '';

    setPendingImport(null);
    setMode('table');
    setFeedback({
      type: missingRequired.length > 0 || mappingWarnings.length > 0 || pendingImport.truncated ? 'warning' : 'success',
      message: `${mergedText} من «${pendingImport.filename}».${embeddedNote}${missingNote}`
    });
  };

  const processIncomingMediaBatch = async (
    items: Array<{ file: File; folderPath: string }>
  ) => {
    if (items.length === 0) return;
    setIsProcessingImages(true);
    setRejectedZipEntries([]);
    setImageImportProgress({ label: 'جاري فحص الملفات والصور...', percent: 5, done: 0, total: items.length });

    const collectedFiles: Array<{ file: File; folderPath: string }> = [];
    const rejected: RejectedZipEntry[] = [];

    try {
      const zipItems = items.filter((it) => it.file.name.toLowerCase().endsWith('.zip'));
      const nonZipItems = items.filter((it) => !it.file.name.toLowerCase().endsWith('.zip'));

      for (let z = 0; z < zipItems.length; z++) {
        const zipFile = zipItems[z].file;
        try {
          const { files: extracted, result } = await extractImageFilesFromZip(zipFile, (p) => {
            setImageImportProgress({
              label: `جاري فك ضغط وفحص «${zipFile.name}» بأمان...`,
              percent: p.percent,
              done: p.done,
              total: p.total
            });
          });
          extracted.forEach((ex) => {
            collectedFiles.push({
              file: ex.file,
              folderPath: ex.folderPath || zipItems[z].folderPath
            });
          });
          rejected.push(...result.rejected);
        } catch (zipErr: any) {
          rejected.push({
            name: zipFile.name,
            reason: zipErr?.message || 'ملف ZIP غير آمن أو تالف.'
          });
        }
      }

      for (const item of nonZipItems) {
        const f = item.file;
        const lower = f.name.toLowerCase();
        const isImg = ACCEPTED_IMAGE_TYPES.has(f.type.toLowerCase()) || ACCEPTED_IMAGE_EXT_RE.test(lower);
        if (!isImg) {
          if (lower !== '.ds_store' && lower !== 'thumbs.db' && lower !== 'desktop.ini') {
            rejected.push({ name: f.name, reason: 'صيغة غير مدعومة (المسموح: JPG / JPEG / PNG / WebP / ZIP).' });
          }
          continue;
        }
        if (f.size > MAX_IMAGE_BYTES) {
          rejected.push({ name: f.name, reason: 'حجم الصورة يتجاوز الحد الأقصى (5 ميجابايت).' });
          continue;
        }
        collectedFiles.push(item);
      }

      const capped = collectedFiles.slice(0, MAX_BULK_IMAGES_BATCH);
      if (collectedFiles.length > MAX_BULK_IMAGES_BATCH) {
        rejected.push({
          name: `${collectedFiles.length - MAX_BULK_IMAGES_BATCH} صورة إضافية`,
          reason: `تم قبول أول ${MAX_BULK_IMAGES_BATCH} صورة فقط للالتزام بحد الدفعة الواحدة.`
        });
      }

      if (rejected.length > 0) setRejectedZipEntries(rejected);

      if (capped.length === 0) {
        setFeedback({
          type: 'error',
          message:
            rejected.length > 0
              ? `لم تُقبل أي صورة صالحة. سبب الرفض: ${rejected[0].name} — ${rejected[0].reason}`
              : 'يرجى اختيار صور صالحة (JPEG / JPG / PNG / WebP بحد أقصى 5 ميجابايت) أو ملف ZIP آمن.'
        });
        return;
      }

      const entries = capped.map((item, idx) => {
        if (idx % 20 === 0 || idx === capped.length - 1) {
          setImageImportProgress({
            label: 'جاري تجهيز المعاينات ومطابقة الـ SKU...',
            percent: Math.round(((idx + 1) / capped.length) * 100),
            done: idx + 1,
            total: capped.length
          });
        }
        return {
          filename: item.file.name,
          folderPath: item.folderPath,
          file: item.file,
          urlOrKey: registerPreviewFile(item.file)
        };
      });

      if (drafts.length === 0) {
        setUnmatchedImages((prev) => [
          ...prev,
          ...entries.map((e) => ({
            id: makeLocalId('unm'),
            filename: e.filename,
            folderPath: e.folderPath,
            previewUrl: e.urlOrKey,
            file: e.file
          }))
        ]);
        const msg = `تم تجهيز ${entries.length} صورة بنجاح. استورد ملف Excel أو أضف منتجات ثم اضغط «إعادة المطابقة التلقائية» أو اربطها يدوياً.`;
        setExcelMatchNote(msg);
        setFeedback({ type: 'warning', message: msg });
        return;
      }

      const { assignments, unmatched } = matchImagesToDrafts(drafts, entries);
      const matchedCount = drafts.reduce((total, d) => {
      const merged = new Set([...d.images, ...(assignments[d.rowKey] || []).map(h => h.urlOrKey)]);
      return total + Math.max(0, Math.min(MAX_IMAGES_PER_PRODUCT, merged.size) - new Set(d.images).size);
    }, 0);

      setDrafts((prev) =>
        prev.map((d) => {
          const hit = assignments[d.rowKey] || [];
          if (hit.length === 0) return d;
          const merged = Array.from(new Set([...d.images, ...hit.map((h) => h.urlOrKey)])).slice(
            0,
            MAX_IMAGES_PER_PRODUCT
          );
          const mergedNames = Array.from(new Set([...d.imageFilenames, ...hit.map((h) => h.filename)])).slice(
            0,
            MAX_IMAGES_PER_PRODUCT
          );
          return { ...d, images: merged, imageFilenames: mergedNames };
        })
      );

      if (unmatched.length > 0) {
        setUnmatchedImages((prev) => [
          ...prev,
          ...unmatched.map((u) => ({
            id: makeLocalId('unm'),
            filename: u.filename,
            folderPath: u.folderPath,
            previewUrl: u.urlOrKey,
            file: u.file
          }))
        ]);
      }

      const rejectedNote = rejected.length > 0 ? ` (تم رفض ${rejected.length} ملفاً غير آمن أو غير مدعوم)` : '';
      const msg =
        unmatched.length > 0
          ? `تم ربط ${matchedCount} صورة تلقائياً. بقيت ${unmatched.length} صورة غير مرتبطة يمكنك ربطها يدوياً أدناه${rejectedNote}.`
          : `تمت مطابقة وربط جميع الصور (${matchedCount} صورة) بالمنتجات بنجاح${rejectedNote}!`;
      setExcelMatchNote(msg);
      setFeedback({ type: unmatched.length > 0 || rejected.length > 0 ? 'warning' : 'success', message: msg });
    } finally {
      setIsProcessingImages(false);
      setImageImportProgress({ label: '', percent: 0, done: 0, total: 0 });
    }
  };

  const handleMatchImagesUpload = (filesList: FileList | File[]) => {
    const items = Array.from(filesList).map((file) => {
      const rel = String((file as any).webkitRelativePath || '');
      const parts = rel.split('/').filter(Boolean);
      return {
        file,
        folderPath: parts.length > 1 ? parts.slice(0, -1).join('/') : ''
      };
    });
    void processIncomingMediaBatch(items);
  };

  const handleAutoRematchUnmatched = () => {
    if (unmatchedImages.length === 0 || drafts.length === 0) return;
    const entries = unmatchedImages.map((u) => ({
      id: u.id,
      filename: u.filename,
      folderPath: u.folderPath,
      urlOrKey: u.previewUrl,
      file: u.file
    }));
    const { assignments, unmatched } = matchImagesToDrafts(drafts, entries);
    const matchedCount = drafts.reduce((total, d) => {
      const merged = new Set([...d.images, ...(assignments[d.rowKey] || []).map(h => h.urlOrKey)]);
      return total + Math.max(0, Math.min(MAX_IMAGES_PER_PRODUCT, merged.size) - new Set(d.images).size);
    }, 0);

    setDrafts((prev) =>
      prev.map((d) => {
        const hit = assignments[d.rowKey] || [];
        if (hit.length === 0) return d;
        return {
          ...d,
          images: Array.from(new Set([...d.images, ...hit.map((h) => h.urlOrKey)])).slice(
            0,
            MAX_IMAGES_PER_PRODUCT
          ),
          imageFilenames: Array.from(new Set([...d.imageFilenames, ...hit.map((h) => h.filename)])).slice(
            0,
            MAX_IMAGES_PER_PRODUCT
          )
        };
      })
    );

    setUnmatchedImages(
      unmatched.map((u) => ({
        id: u.id,
        filename: u.filename,
        folderPath: u.folderPath,
        previewUrl: u.urlOrKey,
        file: u.file
      }))
    );

    setFeedback({
      type: unmatched.length > 0 ? 'warning' : 'success',
      message:
        matchedCount > 0
          ? `تمت إعادة المطابقة: رُبطت ${matchedCount} صورة جديدة وبقيت ${unmatched.length} صورة غير مرتبطة.`
          : 'لم يُعثر على تطابق جديد. تأكد من SKU أو اربط الصور يدوياً.'
    });
  };

  const handleManualAssignImage = (unmatchedId: string, targetRowKey: string) => {
    if (!targetRowKey) return;
    const img = unmatchedImages.find((u) => u.id === unmatchedId);
    if (!img) return;
    const target = drafts.find((d) => d.rowKey === targetRowKey);
    if (!target) return;
    if (target.images.length >= MAX_IMAGES_PER_PRODUCT) {
      setFeedback({
        type: 'warning',
        message: `المنتج «${target.name || target.sku}» وصل إلى الحد الأقصى للصور (${MAX_IMAGES_PER_PRODUCT}).`
      });
      return;
    }

    setDrafts((prev) =>
      prev.map((d) =>
        d.rowKey === targetRowKey
          ? {
              ...d,
              images: Array.from(new Set([...d.images, img.previewUrl])).slice(0, MAX_IMAGES_PER_PRODUCT),
              imageFilenames: Array.from(new Set([...d.imageFilenames, img.filename])).slice(
                0,
                MAX_IMAGES_PER_PRODUCT
              )
            }
          : d
      )
    );
    setUnmatchedImages((prev) => prev.filter((u) => u.id !== unmatchedId));
    setManualAssignTargets((prev) => {
      const next = { ...prev };
      delete next[unmatchedId];
      return next;
    });
    setFeedback({
      type: 'success',
      message: `تم ربط الصورة «${img.filename}» بالمنتج «${target.name || target.sku}» بنجاح.`
    });
  };

  const handleRemoveUnmatchedImage = (unmatchedId: string) => {
    setUnmatchedImages((prev) => prev.filter((u) => u.id !== unmatchedId));
  };

  // ==============================
  // AI Image Studio Handlers
  // ==============================
  const handleAddAiImages = (filesList: FileList | File[]) => {
    const incomingAll = Array.from(filesList);
    const existingImagesCount = aiGroups.reduce((sum, g) => sum + g.images.length, 0);
    const remainingSlots = Math.max(0, MAX_BULK_IMAGES_BATCH - existingImagesCount);
    const incoming = incomingAll.slice(0, remainingSlots);
    const valid: LocalImageItem[] = [];
    const rejectedNames: string[] = [];

    if (remainingSlots === 0) {
      setFeedback({
        type: 'warning',
        message: `تم الوصول إلى الحد الأقصى للدفعة الحالية (${MAX_BULK_IMAGES_BATCH} صورة). احفظ الدفعة الحالية أولاً ثم أضف المزيد.`
      });
      return;
    }

    for (const file of incoming) {
      if (!ACCEPTED_IMAGE_TYPES.has(file.type.toLowerCase()) || file.size > MAX_IMAGE_BYTES) {
        rejectedNames.push(file.name);
        continue;
      }
      const localId = makeLocalId('img');
      const previewUrl = registerPreviewFile(file);
      fileIdByUrlRef.current.set(previewUrl, localId);
      valid.push({
        localId,
        file,
        filename: file.name,
        previewUrl
      });
    }

    const cappedNotice =
      incomingAll.length > remainingSlots
        ? ` (تم قبول أول ${remainingSlots} صورة للالتزام بحد الدفعة ${MAX_BULK_IMAGES_BATCH})`
        : '';

    if (valid.length > 0) {
      setAiGroups((prev) => [
        ...prev,
        ...valid.map((img) => ({
          groupId: makeLocalId('grp'),
          images: [img],
          status: 'pending' as const
        }))
      ]);
      setFeedback({
        type: rejectedNames.length > 0 || cappedNotice ? 'warning' : 'success',
        message:
          rejectedNames.length > 0
            ? `تمت إضافة ${valid.length} صورة${cappedNotice}. تم استبعاد ${rejectedNames.length} ملفاً غير مدعوم أو أكبر من 5 ميجابايت.`
            : `تمت إضافة ${valid.length} صورة${cappedNotice}. يمكنك دمج عدة صور لنفس المنتج قبل بدء التحليل بالذكاء الاصطناعي.`
      });
    } else if (rejectedNames.length > 0) {
      setFeedback({
        type: 'error',
        message: 'لم تُقبل الصور المرفوعة. الصيغ المسموحة: PNG / JPG / WebP بحد أقصى 5 ميجابايت.'
      });
    }
  };

  const handleMergeSelectedGroups = () => {
    const targets = aiGroups.filter((g) => selectedGroupIds.has(g.groupId));
    if (targets.length < 2) return;
    const mergedImages = targets.flatMap((g) => g.images);
    if (mergedImages.length > MAX_AI_IMAGES_PER_GROUP) {
      setFeedback({
        type: 'error',
        message: `الحد الأقصى للصور في مجموعة المنتج الواحد هو ${MAX_AI_IMAGES_PER_GROUP} صور.`
      });
      return;
    }
    const primaryId = targets[0].groupId;
    const mergedGroup: AiImageGroup = {
      groupId: primaryId,
      images: mergedImages,
      status: 'pending'
    };
    const otherIds = new Set(targets.slice(1).map((g) => g.groupId));
    setAiGroups((prev) =>
      prev
        .filter((g) => !otherIds.has(g.groupId))
        .map((g) => (g.groupId === primaryId ? mergedGroup : g))
    );
    setSelectedGroupIds(new Set([primaryId]));
    setFeedback({ type: 'success', message: `تم دمج ${mergedImages.length} صور داخل منتج واحد.` });
  };

  const handleSplitImageFromGroup = (groupId: string, localId: string) => {
    setAiGroups((prev) => {
      const idx = prev.findIndex((g) => g.groupId === groupId);
      if (idx === -1) return prev;
      const group = prev[idx];
      if (group.images.length <= 1) return prev;
      const targetImg = group.images.find((i) => i.localId === localId);
      if (!targetImg) return prev;
      const updatedGroup: AiImageGroup = {
        ...group,
        images: group.images.filter((i) => i.localId !== localId),
        status: 'pending',
        suggestion: undefined
      };
      const newGroup: AiImageGroup = {
        groupId: makeLocalId('grp'),
        images: [targetImg],
        status: 'pending'
      };
      const next = [...prev];
      next.splice(idx, 1, updatedGroup, newGroup);
      return next;
    });
  };

  const handleRemoveAiGroup = (groupId: string) => {
    setAiGroups((prev) => prev.filter((g) => g.groupId !== groupId));
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      next.delete(groupId);
      return next;
    });
  };

  const pendingAiGroups = useMemo(
    () => aiGroups.filter((g) => g.status === 'pending' || g.status === 'error'),
    [aiGroups]
  );

  const aiModalTargets = useMemo(
    () =>
      aiModalTargetMode === 'selected'
        ? aiGroups.filter((g) => selectedGroupIds.has(g.groupId))
        : pendingAiGroups,
    [aiModalTargetMode, aiGroups, selectedGroupIds, pendingAiGroups]
  );

  const handleCancelAiAnalysis = () => {
    aiCancelRequestedRef.current = true;
    aiAbortControllerRef.current?.abort();
    setFeedback({
      type: 'warning',
      message: 'جاري إلغاء التحليل... تم الاحتفاظ بنتائج المنتجات التي اكتمل تحليلها بالفعل.'
    });
  };

  const runAiAnalysisConfirmed = async () => {
    setShowAiCostModal(false);
    const targets = aiModalTargets;
    if (targets.length === 0) return;

    aiCancelRequestedRef.current = false;
    setIsAnalyzingAi(true);
    setAiProgress({ done: 0, total: targets.length });
    setFeedback(null);

    let successCount = 0;
    let failCount = 0;
    let stoppedByQuota = false;
    let cancelledByUser = false;

    try {
      const headers = await getAuthHeaders(true);
      for (let i = 0; i < targets.length; i++) {
        if (aiCancelRequestedRef.current) {
          cancelledByUser = true;
          break;
        }
        const grp = targets[i];
        setAiGroups((prev) =>
          prev.map((g) => (g.groupId === grp.groupId ? { ...g, status: 'analyzing', error: undefined } : g))
        );

        const controller = new AbortController();
        aiAbortControllerRef.current = controller;

        try {
          const imagesPayload = await Promise.all(
            grp.images.map(async (img) => ({
              filename: img.filename,
              declaredMime: img.file.type === 'image/png' ? 'image/png' : 'image/jpeg',
              dataUrlOrBase64: await compressImageForAi(img.file, 1280, 0.82)
            }))
          );

          if (aiCancelRequestedRef.current) {
            setAiGroups((prev) =>
              prev.map((g) => (g.groupId === grp.groupId ? { ...g, status: 'pending', error: undefined } : g))
            );
            cancelledByUser = true;
            break;
          }

          const res = await fetch('/api/admin/products/analyze-images', {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({ groupId: grp.groupId, images: imagesPayload })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success || !data.suggestion) {
            if (res.status === 429 || data?.stopBatch === true || data?.code === 'QUOTA_EXHAUSTED') {
              stoppedByQuota = true;
              const quotaMsg =
                data?.error ||
                'تم الوصول إلى حد الاستخدام المجاني لنموذج Gemini. تم إيقاف التحليل تلقائياً دون الانتقال إلى نموذج مدفوع.';
              setAiGroups((prev) =>
                prev.map((g) =>
                  g.groupId === grp.groupId ? { ...g, status: 'error', error: quotaMsg } : g
                )
              );
              failCount++;
              setFeedback({ type: 'warning', message: quotaMsg });
              break;
            }
            throw new Error(data?.error || 'تعذر تحليل هذه المجموعة.');
          }
          setAiGroups((prev) =>
            prev.map((g) =>
              g.groupId === grp.groupId
                ? { ...g, status: 'done', suggestion: data.suggestion, error: undefined, addedToTable: false }
                : g
            )
          );
          successCount++;
        } catch (err: any) {
          if (err?.name === 'AbortError' || aiCancelRequestedRef.current) {
            setAiGroups((prev) =>
              prev.map((g) => (g.groupId === grp.groupId ? { ...g, status: 'pending', error: undefined } : g))
            );
            cancelledByUser = true;
            break;
          }
          failCount++;
          setAiGroups((prev) =>
            prev.map((g) =>
              g.groupId === grp.groupId
                ? { ...g, status: 'error', error: err?.message || 'فشل التحليل.' }
                : g
            )
          );
        } finally {
          aiAbortControllerRef.current = null;
        }
        setAiProgress({ done: i + 1, total: targets.length });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'تعذر الاتصال بالخادم.' });
    } finally {
      setIsAnalyzingAi(false);
      aiAbortControllerRef.current = null;
    }

    if (stoppedByQuota) return;
    if (cancelledByUser) {
      setFeedback({
        type: 'warning',
        message: `تم إلغاء التحليل. اكتمل تحليل ${successCount} منتج قبل الإلغاء ويمكنك استكمال الباقي لاحقاً.`
      });
      return;
    }

    setFeedback({
      type: failCount > 0 ? 'warning' : 'success',
      message:
        failCount > 0
          ? `اكتمل تحليل ${successCount} منتج، وفشل ${failCount}. راجع الملاحظات ثم أضف المقترحات للجدول لإدخال السعر والمخزون ونوع الورد يدوياً.`
          : `تم تحليل ${successCount} منتج بنجاح! لم يتم اختراع أي أسعار أو مخزون أو نوع ورد — أضف المقترحات للجدول لاستكمالها.`
    });
  };

  const handleAddAiSuggestionsToTable = (onlyGroupId?: string) => {
    const targets = aiGroups.filter(
      (g) => g.status === 'done' && g.suggestion && !g.addedToTable && (!onlyGroupId || g.groupId === onlyGroupId)
    );
    if (targets.length === 0) return;

    const newDrafts: BulkProductDraft[] = targets.map((grp, idx) => {
      const s = grp.suggestion!;
      return {
        rowKey: makeLocalId(`ai_${idx}`),
        sku: '',
        name: s.nameAr || '',
        nameEn: s.nameEn || '',
        description: s.descriptionAr || '',
        descriptionEn: s.descriptionEn || '',
        price: null, // NEVER invented by AI
        discountPercent: null,
        salePrice: null,
        category: s.suggestedCategorySlug || '',
        flowerType: s.flowerType || '',
        flowerTypeConfidence: s.flowerTypeConfidence,
        stock: null, // NEVER invented by AI
        colors: parseColorNameList(s.suggestedColors, 0),
        sizes: [],
        occasions: s.suggestedOccasionIds || [],
        seoKeywords: s.seoKeywords || [],
        images: grp.images.map((img) => img.previewUrl),
        imageFilenames: grp.images.map((img) => img.filename),
        status: 'draft',
        allowCardMessage: true,
        aiGenerated: true,
        aiNotes: s.notes
      };
    });

    const addedIds = new Set(targets.map((t) => t.groupId));
    setDrafts((prev) => [...prev, ...newDrafts]);
    setAiGroups((prev) =>
      prev.map((g) => (addedIds.has(g.groupId) ? { ...g, addedToTable: true } : g))
    );
    setMode('table');
    setFeedback({
      type: 'success',
      message: `تمت إضافة ${newDrafts.length} مقترحاً إلى الجدول الجماعي كمسودات. يرجى تعبئة الأسعار والمخزون ومراجعة نوع الورد قبل الحفظ.`
    });
  };

  // ==============================
  // Bulk Table Inline Editing
  // ==============================
  const updateDraft = (rowKey: string, updater: (prev: BulkProductDraft) => BulkProductDraft) => {
    setDrafts((prev) => prev.map((d) => (d.rowKey === rowKey ? updater(d) : d)));
  };

  const handlePriceChange = (rowKey: string, rawVal: string) => {
    const num = parseNullableNumber(rawVal);
    updateDraft(rowKey, (d) => {
      const price = num !== null && Number.isFinite(num) ? roundCurrency(num) : null;
      let salePrice = d.salePrice;
      let discountPercent = d.discountPercent;
      if (price !== null && price > 0) {
        if (discountPercent !== null && discountPercent > 0 && discountPercent < 100) {
          salePrice = computeSalePriceFromDiscount(price, discountPercent);
        } else if (salePrice !== null && salePrice > 0 && salePrice < price) {
          discountPercent = computeDiscountPercentFromPrices(price, salePrice);
        } else {
          salePrice = null;
          discountPercent = null;
        }
      }
      return { ...d, price, salePrice, discountPercent };
    });
  };

  const handleDiscountChange = (rowKey: string, rawVal: string) => {
    const num = parseNullableNumber(rawVal);
    updateDraft(rowKey, (d) => {
      if (num === null || !Number.isFinite(num) || num <= 0 || num >= 100) {
        return { ...d, discountPercent: null, salePrice: null };
      }
      const discountPercent = Math.round(num);
      const salePrice =
        d.price !== null && d.price > 0 ? computeSalePriceFromDiscount(d.price, discountPercent) : null;
      return { ...d, discountPercent, salePrice };
    });
  };

  const handleSalePriceChange = (rowKey: string, rawVal: string) => {
    const num = parseNullableNumber(rawVal);
    updateDraft(rowKey, (d) => {
      const salePrice = num !== null && Number.isFinite(num) ? roundCurrency(num) : null;
      const discountPercent =
        d.price !== null && salePrice !== null && salePrice > 0 && salePrice < d.price
          ? computeDiscountPercentFromPrices(d.price, salePrice)
          : null;
      return { ...d, salePrice, discountPercent };
    });
  };

  const handleAddBlankRow = () => {
    const empty = createEmptyBulkDraft(drafts.length);
    setDrafts((prev) => [...prev, empty]);
    setMode('table');
  };

  const handleDuplicateRow = (rowKey: string) => {
    setDrafts((prev) => {
      const idx = prev.findIndex((d) => d.rowKey === rowKey);
      if (idx === -1) return prev;
      const copy: BulkProductDraft = {
        ...prev[idx],
        rowKey: makeLocalId('copy'),
        sku: '',
        sourceRowNumber: undefined,
        name: `${prev[idx].name} (نسخة)`.slice(0, 200)
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const handleDeleteRow = (rowKey: string) => {
    setDrafts((prev) => prev.filter((d) => d.rowKey !== rowKey));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      next.delete(rowKey);
      return next;
    });
  };

  const handleRowImagePick = (filesList: FileList | null) => {
    const rowKey = activeImageTargetRowRef.current;
    if (!filesList || !rowKey) return;
    const files = Array.from(filesList).filter(
      (f) => ACCEPTED_IMAGE_TYPES.has(f.type.toLowerCase()) && f.size <= MAX_IMAGE_BYTES
    );
    if (files.length === 0) return;
    const newUrls = files.map((f) => registerPreviewFile(f));
    updateDraft(rowKey, (d) => ({
      ...d,
      images: Array.from(new Set([...d.images, ...newUrls])).slice(0, MAX_IMAGES_PER_PRODUCT)
    }));
    activeImageTargetRowRef.current = null;
  };

  const handleRemoveImageFromDraft = (rowKey: string, imgUrl: string) => {
    updateDraft(rowKey, (d) => ({
      ...d,
      images: d.images.filter((u) => u !== imgUrl)
    }));
  };

  const handleSetPrimaryImage = (rowKey: string, imgUrl: string) => {
    updateDraft(rowKey, (d) => {
      if (!d.images.includes(imgUrl) || d.images[0] === imgUrl) return d;
      return {
        ...d,
        images: [imgUrl, ...d.images.filter((u) => u !== imgUrl)]
      };
    });
  };

  const handleMoveImageOrder = (rowKey: string, fromIndex: number, direction: 'prev' | 'next') => {
    updateDraft(rowKey, (d) => {
      const toIndex = direction === 'prev' ? fromIndex - 1 : fromIndex + 1;
      if (toIndex < 0 || toIndex >= d.images.length) return d;
      const next = [...d.images];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...d, images: next };
    });
  };

  const handleApplyBulkEdit = () => {
    if (selectedKeys.size === 0) return;
    const rawFixed = parseNullableNumber(bulkFixedPrice);
    const fixedPriceVal = rawFixed !== null && rawFixed > 0 ? roundCurrency(rawFixed) : null;
    const rawStock = parseNullableInteger(bulkStock);
    const stockVal = rawStock !== null && rawStock >= 0 ? rawStock : null;
    const rawDisc = parseNullableNumber(bulkDiscount);
    const discountVal = rawDisc !== null && rawDisc >= 0 && rawDisc < 100 ? Math.round(rawDisc) : null;
    const adjustVal = parseNullableNumber(bulkPriceAdjustVal);

    setDrafts((prev) =>
      prev.map((d) => {
        if (!selectedKeys.has(d.rowKey)) return d;
        let next = { ...d };
        if (bulkCategory) next.category = bulkCategory;
        if (bulkFlowerType) {
          next.flowerType = bulkFlowerType as any;
          next.flowerTypeConfidence = 'confirmed';
        }
        if (stockVal !== null && Number.isFinite(stockVal)) next.stock = stockVal;
        if (bulkStatus) next.status = bulkStatus;
        if (fixedPriceVal !== null && Number.isFinite(fixedPriceVal)) {
          next.price = fixedPriceVal;
        } else if (adjustVal !== null && Number.isFinite(adjustVal) && next.price !== null && next.price > 0) {
          const updatedPrice =
            bulkPriceAdjustType === 'percent'
              ? roundCurrency(next.price * (1 + adjustVal / 100))
              : roundCurrency(next.price + adjustVal);
          if (updatedPrice > 0) next.price = updatedPrice;
        }
        if (discountVal !== null) {
          if (discountVal === 0) {
            next.discountPercent = null;
            next.salePrice = null;
          } else {
            next.discountPercent = discountVal;
            next.salePrice =
              next.price !== null && next.price > 0
                ? computeSalePriceFromDiscount(next.price, discountVal)
                : null;
          }
        } else if (next.discountPercent && next.price && next.price > 0) {
          next.salePrice = computeSalePriceFromDiscount(next.price, next.discountPercent);
        }
        return next;
      })
    );
    setFeedback({
      type: 'success',
      message: `تم تطبيق التعديل الموحد على ${selectedKeys.size} منتج محدد بنجاح.`
    });
  };

  const handleExportCsv = () => {
    if (drafts.length === 0) return;
    const headers = [
      'SKU',
      'اسم المنتج بالعربية',
      'اسم المنتج بالإنجليزية',
      'الوصف بالعربية',
      'الوصف بالإنجليزية',
      'السعر الأصلي',
      'نسبة الخصم %',
      'السعر بعد الخصم',
      'التصنيف',
      'نوع الورد',
      'المخزون',
      'الألوان',
      'المقاسات',
      'المناسبات',
      'أسماء الصور',
      'الكلمات المفتاحية SEO',
      'الحالة'
    ];
    const escape = (v: string) => `"${sanitizeSpreadsheetCell(v).replace(/"/g, '""')}"`;
    const lines = [
      headers.map(escape).join(','),
      ...drafts.map((d) =>
        [
          d.sku,
          d.name,
          d.nameEn,
          d.description,
          d.descriptionEn,
          d.price ?? '',
          d.discountPercent ?? '',
          d.salePrice ?? '',
          d.category,
          d.flowerType,
          d.stock ?? '',
          formatColorsToCell(d.colors),
          formatSizesToCell(d.sizes),
          d.occasions.join('، '),
          d.imageFilenames.join(', '),
          d.seoKeywords.join(', '),
          d.status === 'active' ? 'نشط' : 'مسودة'
        ]
          .map((x) => escape(String(x)))
          .join(',')
      )
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flora-faten-bulk-export-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  // ==============================
  // Chunked Bulk Upload & Save
  // ==============================
  const executeBulkSave = async (
    targetRows: BulkProductDraft[],
    action: 'keep_row_status' | 'draft' | 'publish',
    overwriteExisting: boolean,
    options?: { isRetry?: boolean; localOnlyCount?: number }
  ) => {
    if (targetRows.length === 0) return;

    setIsSaving(true);
    setLastSaveAction(action);
    setFeedback(null);
    const accumulatedResults: BulkSaveRowResult[] = [];
    const uploadedUrlCache = new Map<string, string>();
    const imageUploadFailedRows = new Map<string, string>();

    try {
      // Phase 1: Normalize numbers right before upload & save so exact table values reach server
      const normalizedRows = targetRows.map((r, i) => normalizeBulkDraftForSave(r, r.rowKey || `row_${i}`));

      // Phase 2: Upload any pending local blob image files safely with progress %
      const uniquePendingUrls = new Set<string>();
      normalizedRows.forEach((r) => {
        r.images.forEach((u) => {
          if (pendingFilesRef.current.has(u)) {
            uniquePendingUrls.add(u);
          }
        });
      });

      const pendingList = Array.from(uniquePendingUrls);
      if (pendingList.length > 0) {
        setSaveProgress({ phase: 'uploading', done: 0, total: pendingList.length });
        for (let i = 0; i < pendingList.length; i++) {
          const blobUrl = pendingList[i];
          const file = pendingFilesRef.current.get(blobUrl);
          if (file) {
            try {
              const hostedUrl = await uploadProductImage(file);
              uploadedUrlCache.set(blobUrl, hostedUrl);
              // Keep uploaded URL cached on draft so retry never re-uploads succeeded images
              pendingFilesRef.current.delete(blobUrl);
            } catch (err: any) {
              imageUploadFailedRows.set(
                blobUrl,
                err?.message || `فشل رفع الصورة: ${file.name}`
              );
            }
          }
          setSaveProgress({ phase: 'uploading', done: i + 1, total: pendingList.length });
        }

        // Persist uploaded URLs into drafts state right away (for idempotent retries)
        if (uploadedUrlCache.size > 0) {
          setDrafts((prev) =>
            prev.map((d) => ({
              ...d,
              images: d.images.map((u) => uploadedUrlCache.get(u) || u)
            }))
          );
        }
      }

      // Prepare rows with uploaded URLs; isolate rows whose image upload failed
      const rowsReadyForServer: BulkProductDraft[] = [];
      for (const row of normalizedRows) {
        const failedImgUrl = row.images.find((u) => imageUploadFailedRows.has(u));
        if (failedImgUrl) {
          accumulatedResults.push({
            rowKey: row.rowKey,
            productId: row.sku || row.rowKey,
            name: row.name,
            sku: row.sku || undefined,
            status: 'failed',
            error: imageUploadFailedRows.get(failedImgUrl) || 'فشل رفع إحدى صور المنتج.'
          });
          continue;
        }
        rowsReadyForServer.push({
          ...row,
          images: row.images.map((u) => uploadedUrlCache.get(u) || u)
        });
      }

      // Phase 3: Save to server in chunks of 10 (prevents Vercel timeouts)
      const chunks = chunkArray(rowsReadyForServer, DEFAULT_BULK_SAVE_CHUNK_SIZE);
      setSaveProgress({ phase: 'saving', done: 0, total: rowsReadyForServer.length });
      const headers = await getAuthHeaders(true);
      let processedCount = 0;

      for (const chunk of chunks) {
        try {
          const res = await fetch('/api/admin/products/bulk-save', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              rows: chunk,
              mode: action,
              overwriteExisting,
              autoTranslate: autoTranslateOnSave
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            const errMsg = data?.error || `تعذر حفظ الدفعة (HTTP ${res.status}).`;
            chunk.forEach((r) => {
              accumulatedResults.push({
                rowKey: r.rowKey,
                productId: r.sku || r.rowKey,
                name: r.name,
                sku: r.sku || undefined,
                status: 'failed',
                error: errMsg
              });
            });
          } else {
            accumulatedResults.push(...(Array.isArray(data.results) ? data.results : []));
          }
        } catch (netErr: any) {
          chunk.forEach((r) => {
            accumulatedResults.push({
              rowKey: r.rowKey,
              productId: r.sku || r.rowKey,
              name: r.name,
              sku: r.sku || undefined,
              status: 'failed',
              error: netErr?.message || 'انقطع الاتصال بالخادم أثناء حفظ هذه الدفعة.'
            });
          });
        }
        processedCount += chunk.length;
        setSaveProgress({ phase: 'saving', done: processedCount, total: rowsReadyForServer.length });
      }

      // Merge retry results with prior results so already-succeeded items are preserved
      const mergedResults = (() => {
        if (!options?.isRetry || saveResults.length === 0) return accumulatedResults;
        const map = new Map<string, BulkSaveRowResult>();
        saveResults.forEach((r) => map.set(r.rowKey, r));
        accumulatedResults.forEach((r) => map.set(r.rowKey, r));
        return Array.from(map.values());
      })();
      setSaveResults(mergedResults);

      const created = mergedResults.filter((r) => r.status === 'created').length;
      const updated = mergedResults.filter((r) => r.status === 'updated').length;
      const skipped = mergedResults.filter((r) => r.status === 'skipped_duplicate').length;
      const failed = mergedResults.filter((r) => r.status === 'failed').length;
      const localOnlyNote =
        options?.localOnlyCount && options.localOnlyCount > 0
          ? ` وتم الاحتفاظ بـ ${options.localOnlyCount} مسودة غير مكتملة محلياً دون نشرها (لاستكمال الحقول الناقصة).`
          : '';

      setFeedback({
        type: failed > 0 || skipped > 0 || (options?.localOnlyCount || 0) > 0 ? 'warning' : 'success',
        message: `اكتملت العملية: ${created} تم إنشاؤه، ${updated} تم تحديثه، ${skipped} متخطى (موجود مسبقاً)، ${failed} فاشل.${localOnlyNote}`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'حدث خطأ غير متوقع أثناء الحفظ الجماعي.' });
    } finally {
      setIsSaving(false);
      setSaveProgress({ phase: 'idle', done: 0, total: 0 });
    }
  };

  const requestBulkSave = async (action: 'keep_row_status' | 'draft' | 'publish', onlySelected = false) => {
    const rawTargets = onlySelected
      ? drafts.filter((d) => selectedKeys.has(d.rowKey))
      : drafts;

    if (rawTargets.length === 0) {
      setFeedback({
        type: 'warning',
        message: onlySelected ? 'يرجى تحديد منتج واحد على الأقل للنشر.' : 'لا توجد منتجات في الجدول للحفظ.'
      });
      return;
    }

    const targetRows = rawTargets.map((r, i) => normalizeBulkDraftForSave(r, r.rowKey || `row_${i}`));

    // Draft mode: ALWAYS persist full table (including incomplete rows + local images) locally first.
    // Send only Firestore-complete rows as unpublished drafts (isActive=false); never invent fake prices.
    if (action === 'draft') {
      await persistCurrentDraft(false);
      const completeForStore: BulkProductDraft[] = [];
      let incompleteLocalCount = 0;

      targetRows.forEach((row, idx) => {
        const errs = validateBulkProductDraft(row, idx, {
          effectiveStatus: 'draft',
          requireActiveImage: false,
          validCategorySlugs: validCategorySlugs.size > 0 ? validCategorySlugs : undefined,
          isPendingLocalImage: (url) => pendingFilesRef.current.has(url)
        }).filter((e) => e.severity === 'error');
        if (errs.length === 0) {
          completeForStore.push(row);
        } else {
          incompleteLocalCount++;
        }
      });

      if (completeForStore.length === 0) {
        setFeedback({
          type: 'warning',
          message: `تم حفظ جميع الصفوف (${incompleteLocalCount}) كمسودات محلية بأمان مع صورها لاستكمال الحقول الناقصة لاحقاً (لا يمكن رفع صفوف ناقصة السعر أو التصنيف أو الاسم إلى قاعدة المتجر).`
        });
        return;
      }

      const storeMatches = completeForStore.filter((d) =>
        (duplicateMap.get(d.rowKey) || []).some(
          (m) => m.reason === 'id_in_store' || m.reason === 'sku_in_store' || m.reason === 'name_in_store'
        )
      );
      if (storeMatches.length > 0) {
        setPendingOverwritePrompt({
          rows: completeForStore,
          action: 'draft',
          duplicateNames: storeMatches.slice(0, 6).map((d) => d.name || d.sku || d.rowKey)
        });
        return;
      }

      void executeBulkSave(completeForStore, 'draft', false, { localOnlyCount: incompleteLocalCount });
      return;
    }

    // Strict Unified Pre-Flight Validation for FINAL SAVE (`keep_row_status`) & PUBLISH (`publish`)
    const invalidSummary: Array<{ label: string; fields: string }> = [];
    for (let i = 0; i < targetRows.length; i++) {
      const row = targetRows[i];
      const isPublishingRow = action === 'publish' || (action === 'keep_row_status' && row.status === 'active');
      const errs = validateBulkProductDraft(row, i, {
        effectiveStatus: isPublishingRow ? 'active' : 'draft',
        requireActiveImage: isPublishingRow,
        validCategorySlugs: validCategorySlugs.size > 0 ? validCategorySlugs : undefined,
          isPendingLocalImage: (url) => pendingFilesRef.current.has(url)
      }).filter((e) => e.severity === 'error');
      if (errs.length > 0) {
        invalidSummary.push({
          label: row.name || row.sku || `صف ${row.sourceRowNumber ?? i + 1}`,
          fields: errs.map((e) => e.message).join('، ')
        });
      }
    }

    if (invalidSummary.length > 0) {
      setRowFilter('errors');
      const preview = invalidSummary
        .slice(0, 4)
        .map((it) => `«${it.label}»: ${it.fields}`)
        .join(' — ');
      setFeedback({
        type: 'error',
        message: `تم منع ${action === 'publish' ? 'النشر' : 'الحفظ النهائي'}: توجد ${invalidSummary.length} منتجات غير مكتملة (${preview}${
          invalidSummary.length > 4 ? ' ...' : ''
        }). أكمل الحقول المميزة بالأحمر أو احفظها كمسودة غير منشورة.`
      });
      return;
    }

    const storeMatches = targetRows.filter((d) =>
      (duplicateMap.get(d.rowKey) || []).some(
        (m) => m.reason === 'id_in_store' || m.reason === 'sku_in_store' || m.reason === 'name_in_store'
      )
    );

    if (storeMatches.length > 0) {
      setPendingOverwritePrompt({
        rows: targetRows,
        action,
        duplicateNames: storeMatches
          .slice(0, 6)
          .map((d) => d.name || d.sku || d.rowKey)
      });
      return;
    }

    void executeBulkSave(targetRows, action, false);
  };

  const handleRetryFailedOnly = () => {
    const failedKeys = new Set(saveResults.filter((r) => r.status === 'failed').map((r) => r.rowKey));
    const succeededKeys = new Set(
      saveResults
        .filter((r) => r.status === 'created' || r.status === 'updated' || r.status === 'skipped_duplicate')
        .map((r) => r.rowKey)
    );
    const retryRows = drafts.filter((d) => failedKeys.has(d.rowKey) && !succeededKeys.has(d.rowKey));
    if (retryRows.length === 0) return;

    if (lastSaveAction === 'publish' || lastSaveAction === 'keep_row_status') {
      const stillInvalid = retryRows.some((row, i) => {
        const isPub = lastSaveAction === 'publish' || row.status === 'active';
        return (
          validateBulkProductDraft(normalizeBulkDraftForSave(row, row.rowKey), i, {
            effectiveStatus: isPub ? 'active' : 'draft',
            requireActiveImage: isPub,
            validCategorySlugs: validCategorySlugs.size > 0 ? validCategorySlugs : undefined,
          isPendingLocalImage: (url) => pendingFilesRef.current.has(url)
          }).filter((e) => e.severity === 'error').length > 0
        );
      });
      if (stillInvalid) {
        setRowFilter('errors');
        setFeedback({
          type: 'error',
          message: 'بعض الصفوف الفاشلة ما زالت تفتقد حقولاً إلزامية (المميزة بالأحمر). أكملها قبل إعادة المحاولة.'
        });
        return;
      }
    }

    void executeBulkSave(retryRows, lastSaveAction, false, { isRetry: true });
  };

  const successResults = saveResults.filter((r) => r.status === 'created' || r.status === 'updated');
  const skippedResults = saveResults.filter((r) => r.status === 'skipped_duplicate');
  const failedResults = saveResults.filter((r) => r.status === 'failed');

  return (
    <div className="space-y-5 animate-fadeIn text-right" dir="rtl">
      {/* Hidden per-row image picker */}
      <input
        ref={rowImageInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          handleRowImagePick(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Header Bar */}
      <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 md:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg md:text-xl font-black text-[#2D141E] flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#AD647D]" />
            <span>إضافة منتجات بالجملة</span>
          </h2>
          <p className="text-xs text-[#6B4A58] mt-1">
            أضف 60 منتجاً أو أكثر دفعة واحدة عبر ملف Excel / CSV، أو تحليل صور المنتجات بالذكاء الاصطناعي، أو التعديل المباشر من الجدول الجماعي مع حماية كاملة من التكرار والاستبدال غير المقصود.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void persistCurrentDraft(true)}
            disabled={isSavingDraftLocal || (drafts.length === 0 && aiGroups.length === 0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-[#EBCAD6] text-[#4A2030] bg-white hover:bg-pink-50 transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isSavingDraftLocal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-[#AD647D]" />}
            <span>
              {lastLocalSavedAt ? 'حفظ المسودة محلياً ✓' : 'حفظ المسودة للاستكمال لاحقاً'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            disabled={isDownloadingTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-[#C9A46A] text-[#5C4115] bg-[#FDF9F1] hover:bg-[#FAF1E0] transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isDownloadingTemplate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>تحميل قالب Excel جاهز</span>
          </button>
          <button
            type="button"
            onClick={handleAddBlankRow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold bg-[#AD647D] text-white hover:bg-[#934E67] transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة صف يدوي</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#F8DDE6] pb-3">
        {[
          { id: 'excel' as WorkspaceMode, label: 'استيراد Excel / CSV', icon: FileSpreadsheet },
          {
            id: 'ai_images' as WorkspaceMode,
            label: `تحليل الصور بالذكاء الاصطناعي${aiGroups.length > 0 ? ` (${aiGroups.length})` : ''}`,
            icon: Sparkles
          },
          {
            id: 'table' as WorkspaceMode,
            label: `الجدول الجماعي (${drafts.length})`,
            icon: Layers
          }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#AD647D] text-white shadow-xs'
                  : 'bg-white text-[#4A2030] border border-[#F8DDE6] hover:bg-pink-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-[#C9A46A]'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-bold flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
            aria-label="إغلاق الرسالة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MODE 1: EXCEL / CSV IMPORT */}
      {mode === 'excel' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Spreadsheet Upload */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingExcel(true);
            }}
            onDragLeave={() => setIsDraggingExcel(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingExcel(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleParseSpreadsheetFile(file);
            }}
            className={`bg-white rounded-3xl border-2 border-dashed p-6 md:p-8 text-center transition ${
              isDraggingExcel ? 'border-[#AD647D] bg-[#FDF5F8]' : 'border-[#EBCAD6]'
            }`}
          >
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleParseSpreadsheetFile(file);
                e.target.value = '';
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-[#FDF5F8] border border-[#F8DDE6] flex items-center justify-center mx-auto mb-3">
              {isImportingFile ? (
                <Loader2 className="w-6 h-6 text-[#AD647D] animate-spin" />
              ) : (
                <FileSpreadsheet className="w-6 h-6 text-[#AD647D]" />
              )}
            </div>
            <h3 className="text-sm font-black text-[#2D141E]">اسحب ملف Excel (.xlsx) أو CSV هنا</h3>
            <p className="text-xs text-[#6B4A58] mt-1">
              يدعم النصوص العربية والإنجليزية، تعدد الصور، فحص الحماية من الملفات الضارة (حتى 5 ميجابايت و{MAX_BULK_IMPORT_ROWS} صفاً).
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              <button
                type="button"
                disabled={isImportingFile}
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-[#AD647D] text-white hover:bg-[#934E67] transition cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملف</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-[#EBCAD6] text-[#4A2030] hover:bg-pink-50 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#C9A46A]" />
                <span>تنزيل القالب</span>
              </button>
            </div>
          </div>

          {/* Companion Multi-Image / Folder / ZIP Matching */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingMatchImages(true);
            }}
            onDragLeave={() => setIsDraggingMatchImages(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingMatchImages(false);
              void (async () => {
                const dropped = await collectDroppedEntries(e.dataTransfer);
                if (dropped.length > 0) await processIncomingMediaBatch(dropped);
              })();
            }}
            className={`bg-white rounded-3xl border-2 border-dashed p-6 md:p-8 text-center transition ${
              isDraggingMatchImages ? 'border-[#C9A46A] bg-[#FDF9F1]' : 'border-[#E6D6BA]'
            }`}
          >
            <input
              ref={matchImagesInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,.zip"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleMatchImagesUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={matchFolderInputRef}
              type="file"
              multiple
              // @ts-expect-error webkitdirectory is supported by Chromium/Safari/Firefox
              webkitdirectory=""
              directory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleMatchImagesUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={matchZipInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleMatchImagesUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-[#FDF9F1] border border-[#E6D6BA] flex items-center justify-center mx-auto mb-3">
              {isProcessingImages ? (
                <Loader2 className="w-6 h-6 text-[#C9A46A] animate-spin" />
              ) : (
                <Images className="w-6 h-6 text-[#C9A46A]" />
              )}
            </div>
            <h3 className="text-sm font-black text-[#2D141E]">رفع الصور أو المجلدات أو ملف ZIP وربطها بالـ SKU</h3>
            <p className="text-xs text-[#6B4A58] mt-1">
              يدعم JPG / JPEG / PNG / WebP أو ملف <span dir="ltr" className="font-mono">.zip</span> أو مجلد كامل (مثل <span dir="ltr" className="font-mono">FF-001_1.jpg</span> أو <span dir="ltr" className="font-mono">FF-001/1.jpg</span>) مع حماية من Zip Bomb وPath Traversal.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              <button
                type="button"
                disabled={isProcessingImages}
                onClick={() => matchZipInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold bg-[#C9A46A] text-white hover:bg-[#B08C53] transition cursor-pointer disabled:opacity-60"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>رفع ملف ZIP</span>
              </button>
              <button
                type="button"
                disabled={isProcessingImages}
                onClick={() => matchImagesInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-[#C9A46A] text-[#5C4115] bg-[#FDF9F1] hover:bg-[#FAF1E0] transition cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>صور فردية / متعددة</span>
              </button>
              <button
                type="button"
                disabled={isProcessingImages}
                onClick={() => matchFolderInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-[#EBCAD6] text-[#4A2030] bg-white hover:bg-pink-50 transition cursor-pointer disabled:opacity-60"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#AD647D]" />
                <span>رفع مجلد</span>
              </button>
            </div>

            {isProcessingImages && (
              <div className="mt-4 text-right space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#4A2030]">
                  <span>{imageImportProgress.label}</span>
                  <span className="tabular-nums">{imageImportProgress.percent}%</span>
                </div>
                <div className="w-full h-2 bg-[#F8DDE6] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#C9A46A] transition-all duration-200"
                    style={{ width: `${imageImportProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {excelMatchNote && (
              <p className="text-[11px] font-bold text-[#4A2030] mt-3 bg-[#FDF5F8] border border-[#F8DDE6] rounded-xl px-3 py-2">
                {excelMatchNote}
              </p>
            )}
          </div>

          {/* Manual Column Mapping Panel BEFORE Import */}
          {pendingImport && (() => {
            const mappingEntries = pendingImport.rawHeaders.map((header) => {
              const current = pendingImport.mapping[header] || '';
              const suggested = pendingImport.suggestedMapping[header] || '';
              const samples = pendingImport.rawRows
                .map((r) => String(r[header] ?? '').trim())
                .filter(Boolean)
                .slice(0, 2);
              const status: 'auto' | 'manual' | 'unmapped' = !current
                ? 'unmapped'
                : current === suggested
                ? 'auto'
                : 'manual';
              return { header, current, suggested, samples, status };
            });

            const mappedFieldsList = mappingEntries.map((e) => e.current).filter(Boolean) as BulkImportFieldKey[];
            const mappedFieldSet = new Set<BulkImportFieldKey>(mappedFieldsList);
            const fieldCounts = new Map<BulkImportFieldKey, number>();
            mappedFieldsList.forEach((f) => fieldCounts.set(f, (fieldCounts.get(f) || 0) + 1));
            const duplicateFields = Array.from(fieldCounts.entries())
              .filter(([, count]) => count > 1)
              .map(([k]) => BULK_IMPORT_FIELDS.find((f) => f.key === k)?.labelAr || k);

            const requiredFields = BULK_IMPORT_FIELDS.filter((f) => f.required);
            const missingRequired = requiredFields.filter((f) => !mappedFieldSet.has(f.key));
            const unmappedCount = mappingEntries.filter((e) => e.status === 'unmapped').length;

            return (
              <div className="lg:col-span-2 bg-white rounded-3xl border border-[#EBCAD6] shadow-sm overflow-hidden">
                <div className="p-4 md:p-5 border-b border-[#F8DDE6] bg-[#FDF5F8]/70 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-[#2D141E]">
                      مطابقة أعمدة Excel مع حقول المنتجات قبل الاستيراد
                    </h3>
                    <p className="text-xs text-[#6B4A58] mt-1">
                      الملف: <span className="font-bold text-[#4A2030]">{pendingImport.filename}</span> —{' '}
                      <span className="tabular-nums font-bold">{pendingImport.rawRows.length}</span> صف و{' '}
                      <span className="tabular-nums font-bold">{pendingImport.rawHeaders.length}</span> عمود.
                      راجع المطابقة أو غيّر أي عمود يدوياً قبل إدخال البيانات إلى الجدول.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingImport(null)}
                    className="p-1.5 rounded-xl text-[#6B4A58] hover:bg-white cursor-pointer"
                    aria-label="إغلاق المطابقة"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Status Summary Bar */}
                <div className="px-4 md:px-5 py-3 border-b border-[#F8DDE6] bg-white flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="font-bold text-emerald-700 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    مربوط: {mappedFieldsList.length} عمود
                  </span>
                  {unmappedCount > 0 && (
                    <span className="font-bold text-amber-700 inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      غير مربوط (سيُتجاهل): {unmappedCount}
                    </span>
                  )}
                  <span className="text-[#6B4A58]">|</span>
                  {requiredFields.map((rf) => {
                    const ok = mappedFieldSet.has(rf.key);
                    return (
                      <span
                        key={rf.key}
                        className={`font-bold inline-flex items-center gap-1 ${
                          ok ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {ok ? '✓' : '✗'} {rf.labelAr}
                      </span>
                    );
                  })}
                </div>

                {duplicateFields.length > 0 && (
                  <div className="mx-4 md:mx-5 mt-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      تنبيه: تم ربط أكثر من عمود بنفس الحقل ({duplicateFields.join('، ')}). عند التداخل ستُعتمد القيمة الأخيرة غير الفارغة.
                    </span>
                  </div>
                )}

                {missingRequired.length > 0 && (
                  <div className="mx-4 md:mx-5 mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>
                      حقول أساسية غير مربوطة بعد: <strong>{missingRequired.map((f) => f.labelAr).join('، ')}</strong>. يمكنك ربطها الآن أو استكمالها يدوياً داخل الجدول دون إنشاء قيم افتراضية.
                    </span>
                  </div>
                )}

                <div className="mx-4 md:mx-5 mt-3 px-3 py-2 rounded-xl bg-[#FDF9F1] border border-[#E6D6BA] text-[11px] text-[#5C4115]">
                  لن يتم إنشاء أي أسعار أو مقاسات أو كميات مخزون افتراضية، ولن يتم تحديد جميع المناسبات تلقائياً. للمنتجات ذات السعر الموحد، اترك عمود المقاسات غير مربوط أو فارغاً.
                </div>

                {/* Mapping Table */}
                <div className="p-4 md:p-5 overflow-x-auto max-h-[420px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse min-w-[700px]">
                    <thead>
                      <tr className="bg-[#FDF5F8] text-[#4A2030] border-b border-[#EBCAD6]">
                        <th className="p-2.5 text-right font-bold">عمود الملف</th>
                        <th className="p-2.5 text-right font-bold">أمثلة من القيم</th>
                        <th className="p-2.5 text-right font-bold min-w-[260px]">مطابقة مع حقل المنتج</th>
                        <th className="p-2.5 text-center font-bold w-28">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F8DDE6]">
                      {mappingEntries.map((entry) => (
                        <tr
                          key={entry.header}
                          className={entry.status === 'unmapped' ? 'bg-amber-50/30' : 'bg-white'}
                        >
                          <td className="p-2.5 font-bold text-[#2D141E]">{entry.header}</td>
                          <td className="p-2.5 text-[11px] text-[#6B4A58]">
                            {entry.samples.length > 0 ? (
                              <span className="line-clamp-2">{entry.samples.join(' | ')}</span>
                            ) : (
                              <span className="text-gray-400">(فارغ)</span>
                            )}
                          </td>
                          <td className="p-2.5">
                            <select
                              value={entry.current}
                              onChange={(e) => {
                                const val = e.target.value as BulkImportFieldKey | '';
                                setPendingImport((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        mapping: { ...prev.mapping, [entry.header]: val }
                                      }
                                    : null
                                );
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs bg-white ${
                                entry.status === 'unmapped' ? 'border-amber-300' : 'border-[#EBCAD6]'
                              }`}
                            >
                              <option value="">— تجاهل هذا العمود —</option>
                              {BULK_IMPORT_FIELDS.map((field) => (
                                <option key={field.key} value={field.key}>
                                  {field.labelAr}
                                  {field.required ? ' *' : ''} ({field.labelEn})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2.5 text-center text-[11px] font-bold">
                            {entry.status === 'auto' && (
                              <span className="text-emerald-700">مطابق تلقائياً</span>
                            )}
                            {entry.status === 'manual' && (
                              <span className="text-[#AD647D]">مربوط يدوياً</span>
                            )}
                            {entry.status === 'unmapped' && (
                              <span className="text-amber-700">غير مربوط</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Actions Footer */}
                <div className="p-4 md:p-5 border-t border-[#F8DDE6] bg-[#FDF5F8]/40 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#4A2030] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pendingImport.mergeBySku}
                      onChange={(e) =>
                        setPendingImport((prev) =>
                          prev ? { ...prev, mergeBySku: e.target.checked } : null
                        )
                      }
                      className="accent-[#AD647D]"
                    />
                    <span>دمج وتحديث الصفوف المطابقة بالـ SKU مع الاحتفاظ بالمسودة والصور الحالية</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingImport((prev) =>
                          prev ? { ...prev, mapping: { ...prev.suggestedMapping } } : null
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-[#EBCAD6] text-[#4A2030] bg-white hover:bg-pink-50 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة المطابقة التلقائية</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingImport(null)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border border-gray-200 text-gray-600 bg-white hover:bg-gray-50 transition cursor-pointer"
                    >
                      <span>إلغاء</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyPendingImportMapping}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-2xl text-xs font-bold bg-[#AD647D] text-white hover:bg-[#934E67] transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>اعتماد المطابقة واستيراد ({pendingImport.rawRows.length}) منتج للجدول</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {importWarnings.length > 0 && (
            <div className="lg:col-span-2 bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-1.5">
              <p className="text-xs font-black text-amber-900">ملاحظات الصفوف المستوردة ({importWarnings.length}):</p>
              <ul className="text-[11px] text-amber-800 space-y-1 max-h-36 overflow-y-auto pr-4 list-disc">
                {importWarnings.slice(0, 30).map((w, idx) => (
                  <li key={`${w.rowKey}_${w.field}_${idx}`}>
                    <span className="font-bold">{w.rowKey === '__file__' ? 'الملف:' : `صف ${w.rowNumber}:`}</span> {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: AI IMAGE ANALYSIS */}
      {mode === 'ai_images' && (
        <div className="space-y-4">
          {/* Drag & Drop Multi-image Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingAiImages(true);
            }}
            onDragLeave={() => setIsDraggingAiImages(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingAiImages(false);
              if (e.dataTransfer.files?.length) handleAddAiImages(e.dataTransfer.files);
            }}
            className={`bg-white rounded-3xl border-2 border-dashed p-6 text-center transition ${
              isDraggingAiImages ? 'border-[#AD647D] bg-[#FDF5F8]' : 'border-[#EBCAD6]'
            }`}
          >
            <input
              ref={aiImagesInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleAddAiImages(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="w-11 h-11 rounded-2xl bg-[#FDF5F8] border border-[#F8DDE6] flex items-center justify-center mx-auto mb-2.5">
              <Sparkles className="w-5 h-5 text-[#AD647D]" />
            </div>
            <h3 className="text-sm font-black text-[#2D141E]">ارفع صور المنتجات لتحليلها واقتراح بياناتها تلقائياً</h3>
            <p className="text-xs text-[#6B4A58] mt-1 max-w-2xl mx-auto">
              يقترح الذكاء الاصطناعي الاسم والوصف بالعربية والإنجليزية والتصنيف والألوان والمناسبات والكلمات المفتاحية فقط — <strong className="text-[#4A2030]">لا يخترع أسعاراً أو كميات مخزون أو أنواع ورد غير مؤكدة</strong>.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => aiImagesInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-[#AD647D] text-white hover:bg-[#934E67] transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار عدة صور</span>
              </button>
              {selectedGroupIds.size >= 2 && (
                <button
                  type="button"
                  onClick={handleMergeSelectedGroups}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-[#C9A46A] text-[#5C4115] bg-[#FDF9F1] hover:bg-[#FAF1E0] transition cursor-pointer"
                >
                  <Merge className="w-3.5 h-3.5" />
                  <span>دمج المحدد في منتج واحد ({selectedGroupIds.size})</span>
                </button>
              )}
              {selectedGroupIds.size >= 1 && !isAnalyzingAi && (
                <button
                  type="button"
                  onClick={() => {
                    setAiModalTargetMode('selected');
                    setShowAiCostModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-[#AD647D] text-[#AD647D] bg-[#FDF5F8] hover:bg-pink-100 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة تحليل المحدد فقط ({selectedGroupIds.size})</span>
                </button>
              )}
              {pendingAiGroups.length > 0 && !isAnalyzingAi && (
                <button
                  type="button"
                  onClick={() => {
                    setAiModalTargetMode('pending');
                    setShowAiCostModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-[#2D141E] text-white hover:bg-[#4A2030] transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C9A46A]" />
                  <span>بدء التحليل ({pendingAiGroups.length} منتج)</span>
                </button>
              )}
              {isAnalyzingAi && (
                <button
                  type="button"
                  onClick={handleCancelAiAnalysis}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition cursor-pointer"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>إلغاء التحليل</span>
                </button>
              )}
              {aiGroups.some((g) => g.status === 'done' && !g.addedToTable) && (
                <button
                  type="button"
                  onClick={() => handleAddAiSuggestionsToTable()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة كل المقترحات للجدول</span>
                </button>
              )}
            </div>
          </div>

          {isAnalyzingAi && (
            <div className="bg-white rounded-2xl border border-[#F8DDE6] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#4A2030]">
                <span>جاري تحليل مجموعات الصور عبر الخادم الآمن (الباقة المجانية فقط)...</span>
                <span className="tabular-nums">{aiProgress.done} / {aiProgress.total}</span>
              </div>
              <div className="w-full h-2 bg-[#F8DDE6] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#AD647D] transition-all duration-300"
                  style={{ width: `${aiProgress.total ? (aiProgress.done / aiProgress.total) * 100 : 0}%` }}
                />
              </div>
            </div>
          )}

          {/* Image Group Cards */}
          {aiGroups.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {aiGroups.map((grp, idx) => {
                const isSelected = selectedGroupIds.has(grp.groupId);
                return (
                  <div
                    key={grp.groupId}
                    className={`bg-white rounded-2xl border p-4 space-y-3 transition ${
                      isSelected ? 'border-[#AD647D] ring-1 ring-[#AD647D]/30' : 'border-[#F8DDE6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-[#2D141E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {
                            setSelectedGroupIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(grp.groupId)) next.delete(grp.groupId);
                              else next.add(grp.groupId);
                              return next;
                            });
                          }}
                          className="rounded accent-[#AD647D]"
                        />
                        <span>منتج #{idx + 1} ({grp.images.length} صور)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemoveAiGroup(grp.groupId)}
                        className="text-gray-400 hover:text-rose-600 cursor-pointer"
                        aria-label="حذف المجموعة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {grp.images.map((img) => (
                        <div key={img.localId} className="relative group w-20 h-20 rounded-xl overflow-hidden border border-[#F8DDE6] bg-pink-50">
                          <img src={img.previewUrl} alt={img.filename} className="w-full h-full object-cover" />
                          {grp.images.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleSplitImageFromGroup(grp.groupId, img.localId)}
                              title="فصل كمنتج مستقل"
                              className="absolute top-1 left-1 p-1 rounded-lg bg-white/90 text-[#4A2030] shadow-xs hover:bg-white cursor-pointer"
                            >
                              <Unlink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {grp.status === 'analyzing' && (
                      <div className="text-xs text-[#AD647D] font-bold flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري التحليل...</span>
                      </div>
                    )}

                    {grp.status === 'error' && (
                      <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                        {grp.error}
                      </div>
                    )}

                    {grp.status === 'done' && grp.suggestion && (
                      <div className="space-y-1.5 text-[11px] text-[#4A2030] border-t border-[#F8DDE6] pt-2.5">
                        <p className="font-black text-xs text-[#2D141E]">{grp.suggestion.nameAr}</p>
                        <p className="text-gray-500" dir="ltr">{grp.suggestion.nameEn}</p>
                        <p className="text-[#6B4A58] line-clamp-2">{grp.suggestion.descriptionAr}</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] pt-1">
                          <span><strong>التصنيف:</strong> {grp.suggestion.suggestedCategorySlug || 'غير محدد'}</span>
                          <span>
                            <strong>النوع:</strong> {grp.suggestion.flowerType || 'غير مؤكد'}{' '}
                            {grp.suggestion.flowerTypeConfidence === 'uncertain' && (
                              <span className="text-amber-700 font-bold">(بحاجة لتأكيد)</span>
                            )}
                          </span>
                        </div>
                        {grp.suggestion.suggestedColors.length > 0 && (
                          <p><strong>الألوان:</strong> {grp.suggestion.suggestedColors.join('، ')}</p>
                        )}
                        <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                          {grp.suggestion.notes}
                        </p>
                        {!grp.addedToTable ? (
                          <button
                            type="button"
                            onClick={() => handleAddAiSuggestionsToTable(grp.groupId)}
                            className="w-full mt-2 py-1.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition cursor-pointer"
                          >
                            إضافة للجدول وإدخال السعر
                          </button>
                        ) : (
                          <p className="text-emerald-700 font-bold pt-1 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> تمت الإضافة إلى الجدول
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STAGING BULK TABLE (Visible in table mode or whenever drafts exist) */}
      {(mode === 'table' || drafts.length > 0) && (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] shadow-xs overflow-hidden">
          {/* Table Header & Filters */}
          <div className="p-4 md:p-5 border-b border-[#F8DDE6] space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <h3 className="text-sm font-black text-[#2D141E]">
                  جدول مراجعة المنتجات (<span className="tabular-nums">{counts.total}</span>)
                </h3>
                <span className="text-emerald-700 font-bold tabular-nums">جاهز: {counts.readyRows}</span>
                {counts.errorRows > 0 && (
                  <span className="text-rose-700 font-bold tabular-nums">أخطاء: {counts.errorRows}</span>
                )}
                {counts.duplicateRows > 0 && (
                  <span className="text-amber-800 font-bold tabular-nums">مكرر: {counts.duplicateRows}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="بحث بالاسم أو SKU..."
                    className="pr-8 pl-3 py-1.5 rounded-xl border border-[#EBCAD6] text-xs w-44 focus:outline-none focus:border-[#AD647D]"
                  />
                </div>
                <select
                  value={rowFilter}
                  onChange={(e) => setRowFilter(e.target.value as RowFilterMode)}
                  className="px-3 py-1.5 rounded-xl border border-[#EBCAD6] text-xs bg-white focus:outline-none focus:border-[#AD647D]"
                >
                  <option value="all">الكل ({counts.total})</option>
                  <option value="ready">جاهز ({counts.readyRows})</option>
                  <option value="errors">صفوف بها أخطاء ({counts.errorRows})</option>
                  <option value="duplicates">مكررات ({counts.duplicateRows})</option>
                </select>
                {drafts.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-3 py-1.5 rounded-xl border border-[#EBCAD6] text-xs font-bold text-[#4A2030] hover:bg-pink-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      تصدير CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrafts([]);
                        setAiGroups([]);
                        setSelectedKeys(new Set());
                        setSelectedGroupIds(new Set());
                        setSaveResults([]);
                        setLastLocalSavedAt(null);
                        void clearBulkSessionLocally();
                      }}
                      className="px-3 py-1.5 rounded-xl border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      مسح الجدول والمسودة
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Multi-select Bulk Edit Toolbar (Unified One-Click Controls) */}
            {selectedKeys.size > 0 && (
              <div className="bg-[#FDF5F8] border border-[#EBCAD6] rounded-2xl p-3 flex flex-wrap items-end gap-2.5 text-xs">
                <span className="font-black text-[#2D141E] pb-1.5 pl-1 whitespace-nowrap">
                  تعديل موحد ({selectedKeys.size}):
                </span>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">سعر موحد (ر.س)</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={bulkFixedPrice}
                    onChange={(e) => setBulkFixedPrice(e.target.value)}
                    placeholder="مثال: 199"
                    className="w-24 px-2 py-1.5 rounded-lg border border-[#AD647D]/60 bg-white text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">مخزون موحد</label>
                  <input
                    type="number"
                    min="0"
                    value={bulkStock}
                    onChange={(e) => setBulkStock(e.target.value)}
                    placeholder="مثال: 10"
                    className="w-20 px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">تصنيف موحد</label>
                  <select
                    value={bulkCategory}
                    onChange={(e) => setBulkCategory(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs"
                  >
                    <option value="">بدون تغيير</option>
                    {categories.map((c) => (
                      <option key={c.slug || c.id} value={c.slug || c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">خصم موحد %</label>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    value={bulkDiscount}
                    onChange={(e) => setBulkDiscount(e.target.value)}
                    placeholder="0 لإزالة"
                    className="w-20 px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">نوع الورد</label>
                  <select
                    value={bulkFlowerType}
                    onChange={(e) => setBulkFlowerType(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs"
                  >
                    <option value="">بدون تغيير</option>
                    {flowerTypes.map((ft) => (
                      <option key={ft.value} value={ft.value}>
                        {ft.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-1">
                  <div>
                    <label className="block text-[10px] text-[#6B4A58] mb-0.5">أو تعديل نسبي</label>
                    <select
                      value={bulkPriceAdjustType}
                      onChange={(e) => setBulkPriceAdjustType(e.target.value as 'fixed_add' | 'percent')}
                      className="px-1.5 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs"
                    >
                      <option value="percent">%</option>
                      <option value="fixed_add">+/- ر.س</option>
                    </select>
                  </div>
                  <input
                    type="number"
                    value={bulkPriceAdjustVal}
                    onChange={(e) => setBulkPriceAdjustVal(e.target.value)}
                    placeholder="10"
                    className="w-16 px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B4A58] mb-0.5">الحالة</label>
                  <select
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value as '' | 'draft' | 'active')}
                    className="px-2 py-1.5 rounded-lg border border-[#EBCAD6] bg-white text-xs"
                  >
                    <option value="">بدون تغيير</option>
                    <option value="draft">مسودة</option>
                    <option value="active">نشط</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleApplyBulkEdit}
                  className="px-3.5 py-1.5 rounded-xl bg-[#AD647D] text-white font-bold hover:bg-[#934E67] transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  تطبيق بضغطة واحدة
                </button>
              </div>
            )}
          </div>

          {/* Excel-like Responsive Table */}
          {drafts.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#6B4A58] space-y-3">
              <ImageIcon className="w-8 h-8 mx-auto text-[#EBCAD6]" />
              <p>الجدول فارغ حالياً. استورد ملف Excel/CSV، أو ارفع صور المنتجات لتحليلها، أو أضف صفاً يدوياً.</p>
              <button
                type="button"
                onClick={handleAddBlankRow}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-[#AD647D] text-white font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة أول منتج</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[1460px]">
                <thead>
                  <tr className="bg-[#FDF5F8] text-[#4A2030] border-b border-[#EBCAD6]">
                    <th className="p-2.5 w-9 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() => {
                          if (allVisibleSelected) {
                            setSelectedKeys((prev) => {
                              const next = new Set(prev);
                              filteredDrafts.forEach((d) => next.delete(d.rowKey));
                              return next;
                            });
                          } else {
                            setSelectedKeys((prev) => {
                              const next = new Set(prev);
                              filteredDrafts.forEach((d) => next.add(d.rowKey));
                              return next;
                            });
                          }
                        }}
                        className="accent-[#AD647D]"
                      />
                    </th>
                    <th className="p-2.5 w-10 text-center">#</th>
                    <th className="p-2.5 min-w-[130px] text-right">الصور</th>
                    <th className="p-2.5 min-w-[100px] text-right">SKU</th>
                    <th className="p-2.5 min-w-[170px] text-right">الاسم (عربي) *</th>
                    <th className="p-2.5 min-w-[160px] text-right">الاسم (إنجليزي)</th>
                    <th className="p-2.5 min-w-[180px] text-right">الوصف</th>
                    <th className="p-2.5 w-24 text-right">السعر *</th>
                    <th className="p-2.5 w-20 text-right">الخصم %</th>
                    <th className="p-2.5 w-24 text-right">بعد الخصم</th>
                    <th className="p-2.5 min-w-[140px] text-right">التصنيف *</th>
                    <th className="p-2.5 min-w-[115px] text-right">نوع الورد</th>
                    <th className="p-2.5 w-20 text-right">المخزون *</th>
                    <th className="p-2.5 min-w-[130px] text-right">الألوان</th>
                    <th className="p-2.5 min-w-[140px] text-right">
                      المقاسات
                      <span className="block text-[9px] font-normal text-[#6B4A58]">(اتركه فارغاً للسعر الموحد)</span>
                    </th>
                    <th className="p-2.5 min-w-[130px] text-right">المناسبات</th>
                    <th className="p-2.5 w-24 text-right">الحالة</th>
                    <th className="p-2.5 min-w-[200px] text-right">الفحص والحقول الناقصة</th>
                    <th className="p-2.5 w-20 text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F8DDE6]">
                  {filteredDrafts.map((d, rowIdx) => {
                    const rowIssues = validationMap.get(d.rowKey) || [];
                    const rowErrors = rowIssues.filter((e) => e.severity === 'error');
                    const rowWarnings = rowIssues.filter((e) => e.severity === 'warning');
                    const rowDups = duplicateMap.get(d.rowKey) || [];
                    const isSelected = selectedKeys.has(d.rowKey);

                    return (
                      <tr
                        key={d.rowKey}
                        className={`align-top ${
                          rowErrors.length > 0
                            ? 'bg-rose-50/40'
                            : rowDups.length > 0
                            ? 'bg-amber-50/40'
                            : isSelected
                            ? 'bg-[#FDF5F8]/70'
                            : 'bg-white'
                        }`}
                      >
                        <td className="p-2 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {
                              setSelectedKeys((prev) => {
                                const next = new Set(prev);
                                if (next.has(d.rowKey)) next.delete(d.rowKey);
                                else next.add(d.rowKey);
                                return next;
                              });
                            }}
                            className="accent-[#AD647D] mt-2"
                          />
                        </td>
                        <td className="p-2 text-center text-gray-500 font-bold tabular-nums pt-3">
                          {d.sourceRowNumber ?? rowIdx + 1}
                        </td>
                        <td className="p-2">
                          <div className="flex flex-wrap gap-1.5">
                            {d.images.slice(0, 3).map((url, imgIdx) => (
                              <div
                                key={`${url}_${imgIdx}`}
                                className={`group relative w-12 h-12 rounded-lg overflow-hidden border bg-pink-50 ${
                                  imgIdx === 0 ? 'border-[#C9A46A] ring-1 ring-[#C9A46A]/60' : 'border-[#F8DDE6]'
                                }`}
                              >
                                <img src={url} alt="" className="w-full h-full object-cover" />
                                {imgIdx === 0 && (
                                  <span className="absolute bottom-0 inset-x-0 bg-[#2D141E]/80 text-[#FDF9F1] text-[8px] font-bold text-center leading-tight py-0.5">
                                    رئيسية
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveImageFromDraft(d.rowKey, url)}
                                  className="absolute top-0 left-0 bg-black/70 text-white p-0.5 rounded-br cursor-pointer"
                                  title="حذف الصورة"
                                  aria-label="إزالة الصورة"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                                {imgIdx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryImage(d.rowKey, url)}
                                    className="absolute top-0 right-0 bg-[#C9A46A]/90 text-white p-0.5 rounded-bl cursor-pointer opacity-0 group-hover:opacity-100 transition"
                                    title="تعيين كصورة رئيسية"
                                    aria-label="تعيين كصورة رئيسية"
                                  >
                                    <Star className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                            {d.images.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setManagingImagesRowKey(d.rowKey)}
                                className="h-12 px-2 rounded-lg border border-[#EBCAD6] bg-[#FDF5F8] text-[#4A2030] hover:bg-pink-100 text-[10px] font-bold flex flex-col items-center justify-center cursor-pointer"
                                title="إدارة وترتيب جميع صور المنتج"
                              >
                                <span>{d.images.length > 3 ? `+${d.images.length - 3}` : d.images.length}</span>
                                <span className="text-[8px]">ترتيب</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                activeImageTargetRowRef.current = d.rowKey;
                                rowImageInputRef.current?.click();
                              }}
                              title="إضافة صور"
                              className={`w-12 h-12 rounded-lg border border-dashed flex items-center justify-center cursor-pointer ${
                                d.status === 'active' && d.images.length === 0
                                  ? 'border-rose-500 bg-rose-50/50 text-rose-600'
                                  : 'border-[#AD647D]/50 text-[#AD647D] hover:bg-pink-50'
                              }`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={d.sku}
                            dir="ltr"
                            placeholder="FF-001"
                            onChange={(e) => updateDraft(d.rowKey, (p) => ({ ...p, sku: e.target.value }))}
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] font-mono text-[11px] bg-white"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={d.name}
                            placeholder="اسم المنتج بالعربية"
                            onChange={(e) => updateDraft(d.rowKey, (p) => ({ ...p, name: e.target.value }))}
                            className={`w-full px-2 py-1.5 rounded-lg border text-xs ${
                              !d.name.trim()
                                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-[#EBCAD6] bg-white'
                            }`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={d.nameEn}
                            dir="ltr"
                            placeholder="English name"
                            onChange={(e) => updateDraft(d.rowKey, (p) => ({ ...p, nameEn: e.target.value }))}
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-xs bg-white"
                          />
                        </td>
                        <td className="p-2">
                          <textarea
                            rows={2}
                            value={d.description}
                            placeholder="وصف المنتج..."
                            onChange={(e) => updateDraft(d.rowKey, (p) => ({ ...p, description: e.target.value }))}
                            className="w-full px-2 py-1 rounded-lg border border-[#EBCAD6] text-[11px] bg-white resize-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={d.price ?? ''}
                            placeholder="السعر"
                            onChange={(e) => handlePriceChange(d.rowKey, e.target.value)}
                            className={`w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums ${
                              d.price === null || d.price <= 0
                                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-[#EBCAD6] bg-white'
                            }`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            max="99"
                            value={d.discountPercent ?? ''}
                            placeholder="%"
                            onChange={(e) => handleDiscountChange(d.rowKey, e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-xs tabular-nums bg-white"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={d.salePrice ?? ''}
                            placeholder="—"
                            onChange={(e) => handleSalePriceChange(d.rowKey, e.target.value)}
                            className={`w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums ${
                              d.salePrice !== null && d.price !== null && d.salePrice >= d.price
                                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-[#EBCAD6] bg-white'
                            }`}
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={d.category}
                            onChange={(e) => updateDraft(d.rowKey, (p) => ({ ...p, category: e.target.value }))}
                            className={`w-full px-2 py-1.5 rounded-lg border text-xs ${
                              !d.category
                                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-[#EBCAD6] bg-white'
                            }`}
                          >
                            <option value="">اختر التصنيف</option>
                            {categories.map((c) => (
                              <option key={c.slug || c.id} value={c.slug || c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            value={d.flowerType}
                            onChange={(e) =>
                              updateDraft(d.rowKey, (p) => ({
                                ...p,
                                flowerType: e.target.value as any,
                                flowerTypeConfidence: 'confirmed'
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-xs bg-white"
                          >
                            <option value="">غير محدد</option>
                            {flowerTypes.map((ft) => (
                              <option key={ft.value} value={ft.value}>
                                {ft.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={d.stock ?? ''}
                            placeholder="الكمية"
                            onChange={(e) =>
                              updateDraft(d.rowKey, (p) => {
                                const parsed = parseNullableInteger(e.target.value);
                                return { ...p, stock: parsed === null ? null : Math.max(0, parsed) };
                              })
                            }
                            className={`w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums ${
                              d.stock === null
                                ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-[#EBCAD6] bg-white'
                            }`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={formatColorsToCell(d.colors)}
                            placeholder="أحمر، وردي"
                            onChange={(e) =>
                              updateDraft(d.rowKey, (p) => ({
                                ...p,
                                colors: parseColorNameList(e.target.value, 0)
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-[11px] bg-white"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={formatSizesToCell(d.sizes)}
                            placeholder="صغير:180 | كبير:280"
                            onChange={(e) =>
                              updateDraft(d.rowKey, (p) => ({
                                ...p,
                                sizes: parseSizesCell(e.target.value)
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-[11px] bg-white"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            multiple
                            value={d.occasions}
                            onChange={(e) => {
                              const picked = Array.from(e.target.selectedOptions).map((o) => o.value);
                              updateDraft(d.rowKey, (p) => ({ ...p, occasions: picked }));
                            }}
                            className="w-full px-1.5 py-1 rounded-lg border border-[#EBCAD6] text-[11px] bg-white h-12"
                          >
                            {occasions.map((occ) => (
                              <option key={occ.id} value={occ.id}>
                                {occ.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            value={d.status}
                            onChange={(e) =>
                              updateDraft(d.rowKey, (p) => ({
                                ...p,
                                status: e.target.value === 'active' ? 'active' : 'draft'
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-[#EBCAD6] text-xs bg-white"
                          >
                            <option value="draft">مسودة</option>
                            <option value="active">نشط</option>
                          </select>
                        </td>
                        <td className="p-2 text-[10px] space-y-1">
                          {rowErrors.map((err, idx) => (
                            <div key={`${err.field}_${idx}`} className="text-rose-700 font-bold flex items-start gap-1">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{err.message}</span>
                            </div>
                          ))}
                          {rowDups.map((dup, idx) => (
                            <div key={`${dup.reason}_${idx}`} className="text-amber-800 font-bold flex items-start gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{dup.message}</span>
                            </div>
                          ))}
                          {rowWarnings.map((warn, idx) => (
                            <p key={`w_${warn.field}_${idx}`} className="text-amber-700 flex items-start gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                              <span>{warn.message}</span>
                            </p>
                          ))}
                          {rowErrors.length === 0 && rowDups.length === 0 && rowWarnings.length === 0 && (
                            <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> جاهز للحفظ
                            </span>
                          )}
                          {rowErrors.length === 0 && rowDups.length === 0 && rowWarnings.length > 0 && (
                            <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> جاهز للحفظ مع تنبيه
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDuplicateRow(d.rowKey)}
                              title="تكرار الصف"
                              className="p-1.5 rounded-lg text-gray-500 hover:bg-pink-50 hover:text-[#AD647D] cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(d.rowKey)}
                              title="حذف الصف"
                              className="p-1.5 rounded-lg text-gray-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Save & Publish Action Footer */}
          {drafts.length > 0 && (
            <div className="p-4 md:p-5 border-t border-[#F8DDE6] bg-[#FDF9FB] space-y-3">
              {isSaving && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#4A2030]">
                    <span>
                      {saveProgress.phase === 'uploading'
                        ? 'جاري رفع الصور على دفعات آمنة...'
                        : 'جاري حفظ المنتجات على دفعات في قاعدة البيانات...'}
                    </span>
                    <span className="tabular-nums">
                      {saveProgress.done} / {saveProgress.total} ({saveProgress.total ? Math.round((saveProgress.done / saveProgress.total) * 100) : 0}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#F8DDE6] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#AD647D] transition-all duration-300"
                      style={{ width: `${saveProgress.total ? (saveProgress.done / saveProgress.total) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#4A2030] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoTranslateOnSave}
                    onChange={(e) => setAutoTranslateOnSave(e.target.checked)}
                    className="rounded accent-[#AD647D]"
                  />
                  <span>ترجمة تلقائية بالذكاء الاصطناعي (الباقة المجانية) للمنتجات التي تفتقد الاسم الإنجليزي</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void requestBulkSave('draft', false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold border border-[#EBCAD6] bg-white text-[#4A2030] hover:bg-pink-50 transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5 text-[#AD647D]" />
                    <span>حفظ كمسودة</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void requestBulkSave('keep_row_status', false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-[#AD647D] text-white hover:bg-[#934E67] transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>حفظ جميع المنتجات</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving || selectedKeys.size === 0}
                    onClick={() => void requestBulkSave('publish', true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold bg-[#2D141E] text-white hover:bg-[#4A2030] transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5 text-[#C9A46A]" />
                    <span>نشر المنتجات المحددة في المتجر ({selectedKeys.size})</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Unmatched Images Manual Linking Panel (visible in excel & table modes) */}
      {(mode === 'excel' || mode === 'table') && unmatchedImages.length > 0 && (
        <div className="bg-white rounded-3xl border border-amber-200 p-4 md:p-5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-amber-900 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-amber-600" />
                <span>الصور غير المرتبطة ({unmatchedImages.length}) — اربطها يدوياً بأي منتج</span>
              </h3>
              <p className="text-[11px] text-amber-800 mt-0.5">
                اختر المنتج المناسب لكل صورة ثم اضغط «ربط»، أو عدّل رموز SKU في الجدول ثم اضغط «إعادة المطابقة التلقائية».
              </p>
            </div>
            <div className="flex items-center gap-2">
              {drafts.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoRematchUnmatched}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة المطابقة التلقائية</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setUnmatchedImages([])}
                className="px-3 py-1.5 rounded-xl border border-amber-200 text-amber-900 text-xs font-bold hover:bg-amber-50 cursor-pointer"
              >
                مسح القائمة
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-96 overflow-y-auto">
            {unmatchedImages.map((img) => {
              const targetKey = manualAssignTargets[img.id] || '';
              return (
                <div
                  key={img.id}
                  className="flex items-center gap-2.5 p-2.5 rounded-2xl border border-[#F8DDE6] bg-[#FDF9FB]"
                >
                  <img
                    src={img.previewUrl}
                    alt={img.filename}
                    className="w-12 h-12 rounded-xl object-cover border border-[#EBCAD6] shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-[11px] font-bold text-[#2D141E] truncate" dir="ltr" title={img.filename}>
                      {img.filename}
                    </p>
                    {img.folderPath && (
                      <p className="text-[10px] text-[#6B4A58] truncate" dir="ltr">
                        {img.folderPath}/
                      </p>
                    )}
                    <div className="flex items-center gap-1.5">
                      <select
                        value={targetKey}
                        onChange={(e) =>
                          setManualAssignTargets((prev) => ({ ...prev, [img.id]: e.target.value }))
                        }
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#EBCAD6] text-[10px] bg-white"
                      >
                        <option value="">اختر المنتج...</option>
                        {drafts.map((d, i) => (
                          <option key={d.rowKey} value={d.rowKey}>
                            {d.sku ? `${d.sku} — ` : `صف ${d.sourceRowNumber ?? i + 1} — `}
                            {d.name || 'بدون اسم'}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!targetKey}
                        onClick={() => handleManualAssignImage(img.id, targetKey)}
                        className="px-2.5 py-1 rounded-lg bg-[#AD647D] text-white text-[10px] font-bold hover:bg-[#934E67] disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        ربط
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveUnmatchedImage(img.id)}
                        title="حذف الصورة"
                        className="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rejected ZIP / Unsafe Files Notice */}
      {(mode === 'excel' || mode === 'table') && rejectedZipEntries.length > 0 && (
        <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-black text-rose-900">
              ملفات تم رفضها لأسباب أمنية أو عدم دعم الصيغة ({rejectedZipEntries.length}):
            </p>
            <button
              type="button"
              onClick={() => setRejectedZipEntries([])}
              className="text-rose-700 hover:text-rose-900 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <ul className="text-[11px] text-rose-800 space-y-1 max-h-32 overflow-y-auto pr-4 list-disc">
            {rejectedZipEntries.slice(0, 20).map((rej, idx) => (
              <li key={`${rej.name}_${idx}`}>
                <span className="font-bold" dir="ltr">{rej.name}:</span> {rej.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Results Summary Panel */}
      {saveResults.length > 0 && (
        <div className="bg-white rounded-3xl border border-[#F8DDE6] p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-black text-[#2D141E]">نتائج عملية الحفظ الجماعي</h3>
            {failedResults.length > 0 && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleRetryFailedOnly}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة محاولة المنتجات الفاشلة فقط ({failedResults.length})</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
              <p className="font-black text-emerald-800 tabular-nums">الناجحة ({successResults.length})</p>
              <ul className="max-h-40 overflow-y-auto space-y-1 text-emerald-900">
                {successResults.map((r) => (
                  <li key={`${r.rowKey}_ok`} className="flex items-center justify-between gap-2">
                    <span className="truncate">{r.name || r.productId}</span>
                    <span className="text-[10px] shrink-0">{r.status === 'updated' ? 'مُحدَّث' : 'جديد'}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 space-y-1">
              <p className="font-black text-amber-900 tabular-nums">تم تخطيها لمنع التكرار ({skippedResults.length})</p>
              <ul className="max-h-40 overflow-y-auto space-y-1 text-amber-900">
                {skippedResults.map((r) => (
                  <li key={`${r.rowKey}_skip`}>
                    <span className="font-bold">{r.name || r.productId}:</span> {r.error}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3 space-y-1">
              <p className="font-black text-rose-800 tabular-nums">الفاشلة ({failedResults.length})</p>
              <ul className="max-h-40 overflow-y-auto space-y-1 text-rose-900">
                {failedResults.map((r) => (
                  <li key={`${r.rowKey}_fail`}>
                    <span className="font-bold">{r.name || r.productId}:</span> {r.error}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Explicit AI Cost / Quota Confirmation Modal */}
      {showAiCostModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-black text-[#2D141E] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#C9A46A]" />
              <span>تأكيد تشغيل تحليل الصور بالذكاء الاصطناعي</span>
            </h3>
            <p className="text-xs text-[#6B4A58] leading-relaxed">
              سيتم إرسال <strong>{aiModalTargets.length}</strong> مجموعة منتج (بإجمالي{' '}
              <strong>{aiModalTargets.reduce((acc, g) => acc + g.images.length, 0)}</strong> صورة) إلى خادم تحليل الصور باستخدام نموذج الباقة المجانية (Gemini Free-Tier فقط). عند بلوغ الحد المجاني سيتوقف التحليل فوراً دون الانتقال لأي نموذج مدفوع.
            </p>
            <p className="text-[11px] font-bold text-[#4A2030] bg-[#FDF5F8] border border-[#F8DDE6] rounded-xl p-3">
              ملاحظة أمان: لن يخترع الذكاء الاصطناعي أي أسعار أو كميات مخزون أو نوع ورد، ولن تُحفظ أي بيانات في المتجر قبل مراجعتك اليدوية.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAiCostModal(false)}
                className="px-4 py-2 rounded-xl border border-[#EBCAD6] text-xs font-bold text-[#4A2030] hover:bg-pink-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void runAiAnalysisConfirmed()}
                className="px-4 py-2 rounded-xl bg-[#AD647D] text-white text-xs font-bold hover:bg-[#934E67] cursor-pointer"
              >
                موافق، ابدأ التحليل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Overwrite Duplicate Confirmation Modal */}
      {pendingOverwritePrompt && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl border border-[#F8DDE6] max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-black text-[#2D141E] flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              <span>تأكيد التعامل مع المنتجات الموجودة مسبقاً</span>
            </h3>
            <p className="text-xs text-[#6B4A58] leading-relaxed">
              تطابق بعض الصفوف منتجات موجودة بالفعل في المتجر:
            </p>
            <ul className="text-xs font-bold text-[#4A2030] bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1 list-disc pr-5">
              {pendingOverwritePrompt.duplicateNames.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
            <p className="text-[11px] text-[#6B4A58]">
              اختر «تخطي المنتجات الموجودة» للحفاظ عليها دون تعديل (موصى به)، أو «تأكيد التحديث» لاستبدال بياناتها بالصفوف الجديدة.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingOverwritePrompt(null)}
                className="px-3.5 py-2 rounded-xl border border-[#EBCAD6] text-xs font-bold text-[#4A2030] hover:bg-pink-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = pendingOverwritePrompt;
                  setPendingOverwritePrompt(null);
                  void executeBulkSave(p.rows, p.action, false);
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
              >
                تخطي الموجود وحفظ الجديد فقط
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = pendingOverwritePrompt;
                  setPendingOverwritePrompt(null);
                  void executeBulkSave(p.rows, p.action, true);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 cursor-pointer"
              >
                تأكيد التحديث والاستبدال
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Row Image Manager Modal (reorder, set primary, delete, add) */}
      {managingImagesRowKey && (() => {
        const target = drafts.find((d) => d.rowKey === managingImagesRowKey);
        if (!target) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
            <div className="bg-white rounded-3xl border border-[#F8DDE6] max-w-2xl w-full p-5 md:p-6 space-y-4 shadow-xl max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-[#2D141E]">
                    إدارة وترتيب صور المنتج ({target.images.length})
                  </h3>
                  <p className="text-xs text-[#6B4A58]">
                    {target.sku ? `${target.sku} — ` : ''}
                    {target.name || 'منتج بدون اسم'} (الصورة الأولى هي الصورة الرئيسية)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setManagingImagesRowKey(null)}
                  className="p-1.5 rounded-xl text-[#6B4A58] hover:bg-pink-50 cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3">
                {target.images.map((url, idx) => (
                  <div
                    key={`${url}_${idx}`}
                    className={`rounded-2xl border p-2 space-y-2 ${
                      idx === 0 ? 'border-[#C9A46A] bg-[#FDF9F1]' : 'border-[#F8DDE6] bg-white'
                    }`}
                  >
                    <div className="relative aspect-square rounded-xl overflow-hidden bg-pink-50">
                      <img src={url} alt="" className="w-full h-full object-cover" />
                      {idx === 0 && (
                        <span className="absolute top-1.5 right-1.5 bg-[#2D141E] text-[#FDF9F1] text-[10px] font-bold px-2 py-0.5 rounded-full">
                          رئيسية
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveImageOrder(target.rowKey, idx, 'prev')}
                          className="p-1 rounded-lg border border-[#EBCAD6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                          title="تقديم الصورة"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === target.images.length - 1}
                          onClick={() => handleMoveImageOrder(target.rowKey, idx, 'next')}
                          className="p-1 rounded-lg border border-[#EBCAD6] text-[#4A2030] hover:bg-pink-50 disabled:opacity-30 cursor-pointer"
                          title="تأخير الصورة"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSetPrimaryImage(target.rowKey, url)}
                            className="p-1 rounded-lg border border-[#C9A46A] text-[#5C4115] hover:bg-[#FAF1E0] cursor-pointer"
                            title="تحديد كصورة رئيسية"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveImageFromDraft(target.rowKey, url)}
                          className="p-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="حذف الصورة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#F8DDE6]">
                <button
                  type="button"
                  onClick={() => {
                    activeImageTargetRowRef.current = target.rowKey;
                    rowImageInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#AD647D] text-[#AD647D] text-xs font-bold hover:bg-pink-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة صور أخرى</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManagingImagesRowKey(null)}
                  className="px-4 py-2 rounded-xl bg-[#AD647D] text-white text-xs font-bold hover:bg-[#934E67] cursor-pointer"
                >
                  تم
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
