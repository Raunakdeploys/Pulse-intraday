import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

let cachedAppletConfig = null;

export function readFirebaseAppletConfig() {
  if (cachedAppletConfig !== null) return cachedAppletConfig;
  const candidatePaths = [
    path.resolve(ROOT_DIR, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        cachedAppletConfig = parsed || {};
        return cachedAppletConfig;
      }
    } catch {
      // Ignore malformed file and fall back cleanly
    }
  }
  cachedAppletConfig = {};
  return cachedAppletConfig;
}

export function getFirebaseServerProjectId() {
  const envId = String(
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || ''
  ).trim();
  if (envId && envId !== 'remixed-project-id') return envId;
  const cfgId = String(readFirebaseAppletConfig().projectId || '').trim();
  if (cfgId && cfgId !== 'remixed-project-id') return cfgId;
  return '';
}

function getFirebaseAdminAuthApp() {
  const projectId = getFirebaseServerProjectId();
  if (!projectId) {
    const err = new Error(
      'Firebase projectId is not configured on the server (set FIREBASE_PROJECT_ID or provision firebase-applet-config.json).'
    );
    err.status = 503;
    err.code = 'FIREBASE_NOT_CONFIGURED';
    throw err;
  }
  const existing = getApps().find((a) => a.name === '[DEFAULT]' || a.options?.projectId === projectId);
  const app = existing || (getApps().length ? getApp() : initializeApp({ projectId }));
  return getAuth(app);
}

/**
 * Cryptographically verifies a Firebase Auth ID token using projectId only.
 * Works on both Google-hosted Starter Tier projects and user-owned projects without requiring IAM roles.
 */
export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 16384) {
    const err = new Error('Missing or malformed Firebase authentication token.');
    err.status = 401;
    err.code = 'INVALID_FIREBASE_TOKEN';
    throw err;
  }

  const adminAuth = getFirebaseAdminAuthApp();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: String(decoded.email || '').trim().toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      displayName: String(decoded.name || '').trim(),
      photoURL: String(decoded.picture || '').trim(),
      signInProvider: decoded.firebase?.sign_in_provider || 'unknown',
      authTime: decoded.auth_time ? new Date(decoded.auth_time * 1000).toISOString() : null,
      decoded,
    };
  } catch (err) {
    const wrapped = new Error('Your sign-in session is invalid or expired. Please sign in again.');
    wrapped.status = 401;
    wrapped.code = err?.code || 'FIREBASE_TOKEN_VERIFICATION_FAILED';
    throw wrapped;
  }
}

export function getAuthDiagnostics(req) {
  const appletCfg = readFirebaseAppletConfig();
  const projectId = getFirebaseServerProjectId();
  const authDomain = String(
    process.env.VITE_FIREBASE_AUTH_DOMAIN || appletCfg.authDomain || ''
  ).trim();
  const firestoreDatabaseId = String(
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || ''
  ).trim();

  const forwardedHost = req?.headers?.['x-forwarded-host'];
  const rawHost = String(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req?.headers?.host || '').trim();
  const hostname = rawHost.split(':')[0].toLowerCase();

  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';
  const isAiStudioPreview = hostname.endsWith('.run.app') || hostname.endsWith('.web.app') || hostname.endsWith('.firebaseapp.com');
  const isVercelDeployment = Boolean(process.env.VERCEL) || hostname.endsWith('.vercel.app');

  const missingServerEnv = [];
  if (!process.env.RESEND_API_KEY) missingServerEnv.push('RESEND_API_KEY');
  if (!process.env.SESSION_SECRET && (process.env.NODE_ENV === 'production' || process.env.VERCEL)) {
    missingServerEnv.push('SESSION_SECRET');
  }
  if (!process.env.OTP_SECRET && (process.env.NODE_ENV === 'production' || process.env.VERCEL)) {
    missingServerEnv.push('OTP_SECRET');
  }

  return {
    firebaseConfigured: Boolean(projectId && authDomain),
    projectId: projectId || null,
    authDomain: authDomain || null,
    firestoreDatabaseId: firestoreDatabaseId || null,
    emailOtpConfigured: Boolean(process.env.RESEND_API_KEY),
    resendFromConfigured: Boolean(process.env.RESEND_FROM_EMAIL),
    sessionSecretConfigured: Boolean(process.env.SESSION_SECRET),
    otpSecretConfigured: Boolean(process.env.OTP_SECRET),
    hostname: hostname || null,
    environment: isVercelDeployment ? 'vercel' : isAiStudioPreview ? 'aistudio_preview' : isLocalhost ? 'local' : 'custom_domain',
    needsAuthorizedDomainCheck: Boolean(hostname && !isLocalhost && !hostname.endsWith('.firebaseapp.com') && !hostname.endsWith('.web.app')),
    missingServerEnv,
  };
}
