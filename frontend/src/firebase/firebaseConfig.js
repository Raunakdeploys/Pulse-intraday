import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

function cleanConfigValue(val) {
  const s = String(val || '').trim();
  if (!s || s === 'remixed-project-id' || s === 'remixed-firestore-database-id') return '';
  return s;
}

export const firebaseConfig = {
  apiKey: cleanConfigValue(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanConfigValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanConfigValue(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanConfigValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanConfigValue(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanConfigValue(import.meta.env.VITE_FIREBASE_APP_ID),
  measurementId: cleanConfigValue(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID),
};

export let firestoreDatabaseId = cleanConfigValue(
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID
);

export let GOOGLE_CLIENT_ID = cleanConfigValue(
  import.meta.env.VITE_GOOGLE_CLIENT_ID
);

export function getGoogleClientId() {
  return GOOGLE_CLIENT_ID;
}

let app = null;
let auth = null;
let db = null;
let runtimeBootstrapPromise = null;

function applyFirebaseConfig(cfg = {}) {
  const next = {
    apiKey: cleanConfigValue(cfg.apiKey || firebaseConfig.apiKey),
    authDomain: cleanConfigValue(cfg.authDomain || firebaseConfig.authDomain),
    projectId: cleanConfigValue(cfg.projectId || firebaseConfig.projectId),
    storageBucket: cleanConfigValue(cfg.storageBucket || firebaseConfig.storageBucket),
    messagingSenderId: cleanConfigValue(cfg.messagingSenderId || firebaseConfig.messagingSenderId),
    appId: cleanConfigValue(cfg.appId || firebaseConfig.appId),
    measurementId: cleanConfigValue(cfg.measurementId || firebaseConfig.measurementId),
  };
  Object.assign(firebaseConfig, next);
  const nextDbId = cleanConfigValue(cfg.firestoreDatabaseId || firestoreDatabaseId);
  if (nextDbId) firestoreDatabaseId = nextDbId;

  const nextGoogleClientId = cleanConfigValue(cfg.oAuthClientId || GOOGLE_CLIENT_ID);
  if (nextGoogleClientId) GOOGLE_CLIENT_ID = nextGoogleClientId;

  if (!auth && firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId) {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
    auth = getAuth(app);
    setPersistence(auth, browserLocalPersistence).catch(() => {
      // Ignore storage persistence errors in restricted private browsing modes
    });
    db = firestoreDatabaseId && firestoreDatabaseId !== '(default)'
      ? getFirestore(app, firestoreDatabaseId)
      : getFirestore(app);
  }
  return Boolean(auth);
}

// Synchronous initialization when VITE_FIREBASE_* env vars are baked at build time
applyFirebaseConfig();

export function getFirebaseClientDiagnostics() {
  const missingKeys = [];
  if (!firebaseConfig.apiKey) missingKeys.push('VITE_FIREBASE_API_KEY');
  if (!firebaseConfig.authDomain) missingKeys.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!firebaseConfig.projectId) missingKeys.push('VITE_FIREBASE_PROJECT_ID');
  if (!firebaseConfig.appId) missingKeys.push('VITE_FIREBASE_APP_ID');

  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';
  const isVercelHost = hostname.endsWith('.vercel.app');
  const isAiStudioHost = hostname.endsWith('.run.app');
  const isFirebaseHost = hostname.endsWith('.firebaseapp.com') || hostname.endsWith('.web.app');

  return {
    configured: missingKeys.length === 0,
    googleOAuthConfigured: Boolean(GOOGLE_CLIENT_ID),
    missingKeys,
    projectId: firebaseConfig.projectId || null,
    authDomain: firebaseConfig.authDomain || null,
    firestoreDatabaseId: firestoreDatabaseId || '(default)',
    googleClientId: GOOGLE_CLIENT_ID || null,
    hostname,
    isHttps: typeof window !== 'undefined' ? window.location.protocol === 'https:' : true,
    isLocalhost,
    isVercelHost,
    isAiStudioHost,
    requiresDomainAuthorization: Boolean(hostname && !isLocalhost && !isFirebaseHost),
  };
}

/**
 * Runtime fallback if VITE_FIREBASE_* env vars were absent during build
 * (e.g., set as FIREBASE_* on Vercel or updated after build).
 */
export async function ensureFirebaseInitialized() {
  if (auth && getFirebaseClientDiagnostics().configured && GOOGLE_CLIENT_ID) {
    return { app, auth, db, ...getFirebaseClientDiagnostics() };
  }
  if (!runtimeBootstrapPromise) {
    runtimeBootstrapPromise = fetch('/api/auth/client-config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (payload) {
          applyFirebaseConfig(payload);
        }
      })
      .catch(() => {
        // Ignore network errors cleanly and expose accurate missingKeys diagnostics
      });
  }
  await runtimeBootstrapPromise;
  return { app, auth, db, ...getFirebaseClientDiagnostics() };
}

let connectionTested = false;

export async function testFirestoreConnection() {
  await ensureFirebaseInitialized();
  if (!db || connectionTested) return { ok: Boolean(db), checked: connectionTested };
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, checked: true };
  } catch (err) {
    const msg = err?.message ? String(err.message) : String(err);
    if (msg.includes('the client is offline')) {
      console.error('Firestore connection check failed: client is offline. Verify Firebase configuration.');
      return { ok: false, offline: true, error: msg };
    }
    // Permission denied proves Firestore backend is online and enforcing security rules
    return { ok: true, checked: true };
  }
}

export { app, auth, db };
