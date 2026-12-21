import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  connectAuthEmulator,
  GoogleAuthProvider, 
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
  signInWithPopup, 
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  initializeFirestore,
  connectFirestoreEmulator,
  doc, 
  getDocFromServer, 
  collection, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  onSnapshot,
  where,
  Timestamp 
} from 'firebase/firestore';
import {
  getStorage,
  connectStorageEmulator,
  ref as storageRef,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

/* CRITICAL: The app will break without specifying firestoreDatabaseId per skill.
   Configure Firestore with autoDetectLongPolling and long polling fallback to ensure robust connectivity in iframe/proxy environments. */
export const db = (() => {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
    }, firebaseConfig.firestoreDatabaseId);
  } catch {
    try {
      return initializeFirestore(app, {
        experimentalForceLongPolling: true,
      }, firebaseConfig.firestoreDatabaseId);
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
})();

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const storage = getStorage(app);

// Optional local Firebase Emulator wiring for automated QA / Playwright E2E only
function parseEmulatorHostPort(rawHostPort: string | undefined): { host: string; port: number } | null {
  if (!rawHostPort) return null;
  const cleaned = String(rawHostPort).trim().replace(/^https?:\/\//i, '');
  const parts = cleaned.split(':');
  const host = parts[0] || '127.0.0.1';
  const port = Number(parts[1]);
  if (!Number.isFinite(port) || port <= 0) return null;
  return { host, port };
}

if (typeof window !== 'undefined') {
  const metaEnv = (import.meta as any).env || {};
  const fsEmu = parseEmulatorHostPort(metaEnv.VITE_FIRESTORE_EMULATOR_HOST);
  const authEmu = parseEmulatorHostPort(metaEnv.VITE_AUTH_EMULATOR_HOST);
  const storageEmu = parseEmulatorHostPort(metaEnv.VITE_STORAGE_EMULATOR_HOST);
  if (fsEmu) {
    try {
      connectFirestoreEmulator(db, fsEmu.host, fsEmu.port);
    } catch {}
  }
  if (authEmu) {
    try {
      connectAuthEmulator(auth, `http://${authEmu.host}:${authEmu.port}`, { disableWarnings: true });
    } catch {}
  }
  if (storageEmu) {
    try {
      connectStorageEmulator(storage, storageEmu.host, storageEmu.port);
    } catch {}
  }
}

// Explicitly persist Firebase Auth sessions in browserLocalPersistence (IndexedDB/localStorage)
export const authPersistenceReady: Promise<void> =
  typeof window !== 'undefined'
    ? setPersistence(auth, browserLocalPersistence).catch((err) => {
        console.warn('Firebase auth persistence setup warning:', err);
      })
    : Promise.resolve();

export {
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  storageRef,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
if (typeof window !== 'undefined') {
  testConnection();
}

export { SUPER_ADMIN_EMAIL } from './constants';
