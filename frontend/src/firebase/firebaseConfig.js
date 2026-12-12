import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import appletConfig from '../../../firebase-applet-config.json';

function cleanConfigValue(val) {
  const s = String(val || '').trim();
  if (!s || s === 'remixed-project-id' || s === 'remixed-firestore-database-id') return '';
  return s;
}

const envConfig = {
  apiKey: cleanConfigValue(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanConfigValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanConfigValue(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanConfigValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanConfigValue(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanConfigValue(import.meta.env.VITE_FIREBASE_APP_ID),
  measurementId: cleanConfigValue(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID),
  firestoreDatabaseId: cleanConfigValue(import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID),
};

export const firebaseConfig = {
  apiKey: envConfig.apiKey || cleanConfigValue(appletConfig?.apiKey),
  authDomain: envConfig.authDomain || cleanConfigValue(appletConfig?.authDomain),
  projectId: envConfig.projectId || cleanConfigValue(appletConfig?.projectId),
  storageBucket: envConfig.storageBucket || cleanConfigValue(appletConfig?.storageBucket),
  messagingSenderId: envConfig.messagingSenderId || cleanConfigValue(appletConfig?.messagingSenderId),
  appId: envConfig.appId || cleanConfigValue(appletConfig?.appId),
  measurementId: envConfig.measurementId || cleanConfigValue(appletConfig?.measurementId),
};

export const firestoreDatabaseId =
  envConfig.firestoreDatabaseId || cleanConfigValue(appletConfig?.firestoreDatabaseId);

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
    missingKeys,
    projectId: firebaseConfig.projectId || null,
    authDomain: firebaseConfig.authDomain || null,
    firestoreDatabaseId: firestoreDatabaseId || '(default)',
    hostname,
    isHttps: typeof window !== 'undefined' ? window.location.protocol === 'https:' : true,
    isLocalhost,
    isVercelHost,
    isAiStudioHost,
    requiresDomainAuthorization: Boolean(hostname && !isLocalhost && !isFirebaseHost),
  };
}

let app = null;
let auth = null;
let db = null;

if (firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId) {
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  // Explicit persistent browser session across refreshes in preview & production
  setPersistence(auth, browserLocalPersistence).catch(() => {
    // Ignore storage persistence errors in restricted private browsing modes
  });
  db =
    firestoreDatabaseId && firestoreDatabaseId !== '(default)'
      ? getFirestore(app, firestoreDatabaseId)
      : getFirestore(app);
}

let connectionTested = false;

export async function testFirestoreConnection() {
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
