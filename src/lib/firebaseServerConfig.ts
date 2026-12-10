import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

function isValidConfigShape(obj: unknown): obj is FirebaseAppletConfig {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  return typeof candidate.projectId === 'string' && candidate.projectId.trim().length > 0;
}

function loadFirebaseServerConfig(): FirebaseAppletConfig {
  // 1. Try createRequire(import.meta.url): compatible with ALL Node ESM versions (18/20/22/24)
  //    without Node 22 ERR_IMPORT_ATTRIBUTE_MISSING, and statically traceable by Vercel NFT.
  try {
    const require = createRequire(import.meta.url);
    const loaded = require('../../firebase-applet-config.json');
    if (isValidConfigShape(loaded)) {
      return loaded;
    }
  } catch {
    // Fall through to filesystem / env fallbacks
  }

  // 2. Filesystem fallbacks relative to module location or Lambda cwd (/var/task)
  const candidateUrlsAndPaths: Array<string | URL> = [
    new URL('../../firebase-applet-config.json', import.meta.url),
    path.resolve(process.cwd(), 'firebase-applet-config.json')
  ];

  for (const target of candidateUrlsAndPaths) {
    try {
      if (fs.existsSync(target)) {
        const raw = fs.readFileSync(target, 'utf8');
        const parsed = JSON.parse(raw);
        if (isValidConfigShape(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // 3. Environment variable fallback (prevents top-level startup crash if JSON file is absent)
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '',
    appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || '',
    apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || '',
    firestoreDatabaseId:
      process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      '(default)',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId:
      process.env.FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''
  };
}

export const firebaseServerConfig: FirebaseAppletConfig = loadFirebaseServerConfig();
