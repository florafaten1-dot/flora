import type { BulkAiSuggestion, BulkProductDraft } from './bulkProductUtils';

const DB_NAME = 'flora_faten_bulk_drafts_v1';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_FILES = 'files';
const STATE_KEY = 'active_session';
const FALLBACK_LS_KEY = 'flora_faten_bulk_drafts_fallback_v1';

export interface PersistedAiImageRef {
  localId: string;
  filename: string;
  mimeType: string;
}

export interface PersistedAiGroup {
  groupId: string;
  images: PersistedAiImageRef[];
  status: 'pending' | 'done' | 'error';
  suggestion?: BulkAiSuggestion;
  error?: string;
  addedToTable?: boolean;
}

export interface PersistedDraftImageMapping {
  /** Maps local blob key (`idb://<localId>`) stored in draft.images */
  localId: string;
  filename: string;
  mimeType: string;
}

export interface PersistedBulkSession {
  savedAt: string;
  drafts: BulkProductDraft[];
  aiGroups: PersistedAiGroup[];
  fileRefs: PersistedDraftImageMapping[];
}

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveBulkSessionLocally(
  session: PersistedBulkSession,
  filesByLocalId: Map<string, File>
): Promise<boolean> {
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_STATE, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_STATE).put(session, STATE_KEY);
      const filesStore = tx.objectStore(STORE_FILES);
      const keepIds = new Set(session.fileRefs.map((r) => r.localId));
      // Put active files
      filesByLocalId.forEach((file, localId) => {
        if (keepIds.has(localId)) {
          filesStore.put(file, localId);
        }
      });
      // Clean orphaned files
      const keysReq = filesStore.getAllKeys();
      keysReq.onsuccess = () => {
        for (const k of keysReq.result || []) {
          if (!keepIds.has(String(k))) {
            filesStore.delete(k);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
    db.close();
    return true;
  } catch {
    // Graceful fallback: store text-only drafts in localStorage (strip volatile blob: URLs)
    try {
      const stripped: PersistedBulkSession = {
        ...session,
        drafts: session.drafts.map((d) => ({
          ...d,
          images: d.images.filter((u) => !u.startsWith('blob:') && !u.startsWith('idb://'))
        })),
        fileRefs: []
      };
      localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(stripped));
      return true;
    } catch {
      return false;
    }
  }
}

export async function loadBulkSessionLocally(): Promise<{
  session: PersistedBulkSession | null;
  filesByLocalId: Map<string, File>;
}> {
  const filesByLocalId = new Map<string, File>();
  try {
    const db = await openDraftDb();
    const session = await new Promise<PersistedBulkSession | null>((resolve, reject) => {
      const tx = db.transaction([STORE_STATE], 'readonly');
      const req = tx.objectStore(STORE_STATE).get(STATE_KEY);
      req.onsuccess = () => resolve((req.result as PersistedBulkSession) || null);
      req.onerror = () => reject(req.error);
    });

    if (session && Array.isArray(session.fileRefs) && session.fileRefs.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction([STORE_FILES], 'readonly');
        const store = tx.objectStore(STORE_FILES);
        let remaining = session.fileRefs.length;
        for (const ref of session.fileRefs) {
          const req = store.get(ref.localId);
          req.onsuccess = () => {
            const val = req.result;
            if (val instanceof File) {
              filesByLocalId.set(ref.localId, val);
            } else if (val instanceof Blob) {
              filesByLocalId.set(
                ref.localId,
                new File([val], ref.filename || 'product.jpg', { type: ref.mimeType || val.type || 'image/jpeg' })
              );
            }
            if (--remaining === 0) resolve();
          };
          req.onerror = () => {
            if (--remaining === 0) resolve();
          };
        }
      });
    }
    db.close();
    if (session) return { session, filesByLocalId };
  } catch {
    // Try localStorage fallback
  }

  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedBulkSession;
      if (parsed && Array.isArray(parsed.drafts)) {
        return { session: parsed, filesByLocalId };
      }
    }
  } catch {
    // ignore
  }
  return { session: null, filesByLocalId };
}

export async function clearBulkSessionLocally(): Promise<void> {
  try {
    localStorage.removeItem(FALLBACK_LS_KEY);
  } catch {
    // ignore
  }
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_STATE, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_STATE).clear();
      tx.objectStore(STORE_FILES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

/**
 * Compresses large smartphone photos client-side before sending to AI Vision analysis,
 * keeping 60+ image batches fast, low-memory, and safely within API body limits.
 */
export async function compressImageForAi(file: File, maxDimension = 1280, quality = 0.82): Promise<string> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`تعذر قراءة الصورة: ${file.name}`));
      reader.readAsDataURL(file);
    });
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error('canvas unavailable');
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();
    const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    return canvas.toDataURL(outMime, quality);
  } catch {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`تعذر قراءة الصورة: ${file.name}`));
      reader.readAsDataURL(file);
    });
  }
}
