import fs from 'fs';
import path from 'path';
import type { App } from 'firebase-admin/app';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';

let adminApp: App | null = null;
let clockSkewSyncPromise: Promise<number> | null = null;

/**
 * In development or environments where the local machine clock may be desynchronized
 * from Google servers, this adjusts Date.now() and global Date by the detected offset to prevent
 * "16 UNAUTHENTICATED: Request had invalid authentication credentials" OAuth JWT rejections.
 */
export async function syncClockSkew(): Promise<number> {
  // Production serverless environments (e.g. Vercel) have synchronized NTP clocks.
  // Never perform module-level network calls or monkey-patch globals in production.
  if (process.env.VERCEL || process.env.NODE_ENV === 'production' || process.env.FIRESTORE_EMULATOR_HOST) {
    return 0;
  }
  if (clockSkewSyncPromise) return clockSkewSyncPromise;
  clockSkewSyncPromise = (async () => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const res = await fetch('https://www.google.com', { 
        method: 'HEAD', 
        cache: 'no-store',
        signal: controller.signal 
      });
      clearTimeout(timeoutId);
      const dateHeader = res.headers.get('date');
      if (dateHeader) {
        const serverTime = new Date(dateHeader).getTime();
        const skew = Date.now() - serverTime;
        if (Math.abs(skew) > 60_000) {
          console.warn(`[firebaseAdmin] Compensating for system clock skew (${Math.round(skew / 1000)}s offset from Google servers)...`);
          const OriginalDate = Date;
          const originalNow = OriginalDate.now.bind(OriginalDate);
          Date.now = () => originalNow() - skew;

          const PatchedDate = function(this: any, ...args: any[]) {
            if (!(this instanceof PatchedDate)) {
              return new (OriginalDate as any)(Date.now()).toString();
            }
            if (args.length === 0) {
              return new (OriginalDate as any)(Date.now());
            }
            return new (OriginalDate as any)(...args);
          } as any;
          PatchedDate.prototype = OriginalDate.prototype;
          PatchedDate.now = () => originalNow() - skew;
          PatchedDate.UTC = OriginalDate.UTC;
          PatchedDate.parse = OriginalDate.parse;
          global.Date = PatchedDate;
        }
        return skew;
      }
    } catch {
      // Ignore network errors during skew check; proceed with system clock
    }
    return 0;
  })();
  return clockSkewSyncPromise;
}

// Proactively initiate clock skew detection on module load ONLY in local dev environment
if (typeof fetch === 'function' && !process.env.VERCEL && process.env.NODE_ENV !== 'production') {
  void syncClockSkew();
}

export function getServiceAccountCredentials(): Record<string, any> | null {
  // 1. Single env var JSON string (Vercel standard)
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (raw) {
    try {
      let str = typeof raw === 'string' ? raw.trim() : raw;
      // Strip outer quotes if enclosed in single or double quotes
      if (typeof str === 'string' && ((str.startsWith("'") && str.endsWith("'")) || (str.startsWith('"') && str.endsWith('"')))) {
        str = str.slice(1, -1).trim();
      }
      // Decode Base64 if not starting with JSON bracket
      if (typeof str === 'string' && !str.startsWith('{')) {
        try {
          const decoded = Buffer.from(str, 'base64').toString('utf8').trim();
          if (decoded.startsWith('{')) {
            str = decoded;
          }
        } catch {
          // not base64
        }
      }
      let parsed: any;
      try {
        parsed = typeof str === 'string' ? JSON.parse(str) : str;
      } catch (jsonErr) {
        // Fallback: extract credentials using regex if JSON.parse fails due to unescaped control chars / newlines in Vercel UI
        const clientEmailMatch = str.match(/"client_email"\s*:\s*"([^"]+)"/);
        const privateKeyMatch = str.match(/"private_key"\s*:\s*"([\s\S]*?)(?<!\\)"/);
        const projectIdMatch = str.match(/"project_id"\s*:\s*"([^"]+)"/);
        if (clientEmailMatch && privateKeyMatch) {
          parsed = {
            project_id: projectIdMatch ? projectIdMatch[1] : (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'thenijobs-9f01d'),
            client_email: clientEmailMatch[1],
            private_key: privateKeyMatch[1],
          };
        } else {
          throw jsonErr;
        }
      }
      if (parsed.private_key && typeof parsed.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      }
      return parsed;
    } catch (e) {
      console.error('[firebaseAdmin] FIREBASE_SERVICE_ACCOUNT_KEY is set but is not valid JSON.');
    }
  }

  // 2. Individual env vars (Vercel alternative)
  if (process.env.FIREBASE_CLIENT_EMAIL && (process.env.FIREBASE_PRIVATE_KEY || process.env.FIREBASE_SERVICE_ACCOUNT_KEY)) {
    const rawKey = process.env.FIREBASE_PRIVATE_KEY || '';
    return {
      project_id: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'thenijobs-9f01d',
      client_email: process.env.FIREBASE_CLIENT_EMAIL,
      private_key: rawKey.replace(/\\n/g, '\n'),
    };
  }

  // 3. Local serviceAccountKey.json (Development environment or local CLI only).
  // Never trace or load a workstation credential into a production deployment.
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    try {
      const candidatePaths = [
        path.join(process.cwd(), 'serviceAccountKey.json'),
        path.join(process.cwd(), 'thenijobs-web-main', 'serviceAccountKey.json'),
        typeof __dirname !== 'undefined' ? path.resolve(__dirname, '../../../serviceAccountKey.json') : '',
        typeof __dirname !== 'undefined' ? path.resolve(__dirname, '../../../../serviceAccountKey.json') : '',
      ].filter(Boolean);
      for (const localKeyPath of candidatePaths) {
        if (fs.existsSync(localKeyPath)) {
          const fileContent = fs.readFileSync(localKeyPath, 'utf8');
          const parsed = JSON.parse(fileContent);
          if (parsed.private_key && typeof parsed.private_key === 'string') {
            parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
          }
          return parsed;
        }
      }
    } catch (err: any) {
      console.warn('[firebaseAdmin] Could not read local serviceAccountKey.json:', err?.message || err);
    }
  }

  return null;
}

export function getAdminApp(): App {
  if (adminApp) return adminApp;

  // Lazy load firebase-admin/app to prevent module evaluation crashes in serverless
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { initializeApp, getApps, cert, applicationDefault } = require('firebase-admin/app');

  const existing = getApps();
  if (existing.length > 0) {
    adminApp = existing[0];
    return adminApp!;
  }

  // The emulator accepts development tokens. Only enable it with an isolated demo project.
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId?.startsWith('demo-') || !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
        !process.env.FIRESTORE_EMULATOR_HOST || process.env.VERCEL) {
      throw new Error('Firebase emulators require both Auth and Firestore and an isolated demo project.');
    }
    adminApp = initializeApp({ projectId });
    return adminApp!;
  }

  // Proactively trigger non-blocking clock skew check in node environment
  if (typeof fetch === 'function') {
    void syncClockSkew();
  }

  const credentials = getServiceAccountCredentials();
  const configuredProject = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!credentials) {
    if (configuredProject && (process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.K_SERVICE)) {
      adminApp = initializeApp({ credential: applicationDefault(), projectId: configuredProject });
      return adminApp!;
    }
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_KEY is not set. Server-side writes cannot use a real Firebase ' +
      'identity without it — generate one at Firebase Console → Project Settings → ' +
      'Service Accounts → Generate new private key, and set its JSON as this env var.'
    );
  }

  try {
    if (configuredProject && credentials.project_id !== configuredProject) {
      throw new Error('Firebase Admin credentials do not match the configured project.');
    }
    adminApp = initializeApp({ credential: cert(credentials as any), projectId: credentials.project_id });
    return adminApp!;
  } catch (err: any) {
    console.error('[firebaseAdmin] Failed to initialize Firebase Admin with credentials:', err?.message || err);
    throw err;
  }
}

/**
 * Returns the Firebase Admin Firestore instance.
 */
export function getAdminFirestore(): Firestore {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getFirestore } = require('firebase-admin/firestore');
  return getFirestore(getAdminApp());
}

/**
 * Returns the Firebase Admin Auth instance.
 */
export function getAdminAuth(): Auth {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getAuth } = require('firebase-admin/auth');
  return getAuth(getAdminApp());
}

/**
 * Lazy, safe FieldValue implementation avoiding top-level firebase-admin/firestore imports.
 */
export const FieldValue = {
  serverTimestamp: () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').FieldValue.serverTimestamp();
    } catch {
      return new Date();
    }
  },
  delete: () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').FieldValue.delete();
    } catch {
      return null;
    }
  },
  increment: (n: number) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').FieldValue.increment(n);
    } catch {
      return n;
    }
  },
  arrayUnion: (...elements: any[]) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').FieldValue.arrayUnion(...elements);
    } catch {
      return elements;
    }
  },
  arrayRemove: (...elements: any[]) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').FieldValue.arrayRemove(...elements);
    } catch {
      return elements;
    }
  },
};

/**
 * Lazy, safe Timestamp implementation avoiding top-level firebase-admin/firestore imports.
 */
export const Timestamp = {
  now: () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').Timestamp.now();
    } catch {
      return new Date();
    }
  },
  fromDate: (d: Date) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').Timestamp.fromDate(d);
    } catch {
      return d;
    }
  },
  fromMillis: (ms: number) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('firebase-admin/firestore').Timestamp.fromMillis(ms);
    } catch {
      return new Date(ms);
    }
  },
};



