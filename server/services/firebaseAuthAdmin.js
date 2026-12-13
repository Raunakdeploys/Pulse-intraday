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
  const publicPaths = [
    path.resolve(ROOT_DIR, 'server', 'config', 'publicFirebaseConfig.json'),
    path.resolve(process.cwd(), 'server', 'config', 'publicFirebaseConfig.json'),
  ];
  const candidatePaths = [
    path.resolve(ROOT_DIR, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

  let merged = {};
  for (const p of publicPaths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          merged = { ...merged, ...parsed };
          break;
        }
      }
    } catch {
      // Ignore malformed file
    }
  }
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          merged = { ...merged, ...parsed };
          break;
        }
      }
    } catch {
      // Ignore malformed file and fall back cleanly
    }
  }
  cachedAppletConfig = merged;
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

function getDefaultAllowedAudiences() {
  const clientIdFromPayload = getFirebaseClientConfigPayload().oAuthClientId;
  const clientIdFromFile = readFirebaseAppletConfig().oAuthClientId;
  return Array.from(new Set([clientIdFromPayload, clientIdFromFile].filter(Boolean)));
}

export async function verifyGoogleGisIdToken(idToken, { expectedAudiences = null, fetchFn = null } = {}) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 16384 || idToken.split('.').length !== 3) {
    const err = new Error('Missing or malformed Google ID token.');
    err.status = 401;
    err.code = 'INVALID_GOOGLE_ID_TOKEN';
    throw err;
  }

  const requester = fetchFn || fetch;
  let res;
  try {
    res = await requester(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
  } catch {
    const err = new Error('Unable to reach Google token verification service. Try again shortly.');
    err.status = 502;
    err.code = 'GOOGLE_VERIFY_UNREACHABLE';
    throw err;
  }

  if (!res.ok) {
    const err = new Error('Google sign-in token is invalid or expired.');
    err.status = 401;
    err.code = 'INVALID_GOOGLE_ID_TOKEN';
    throw err;
  }

  const info = await res.json();
  const email = String(info?.email || '').trim().toLowerCase();
  const emailVerified = info?.email_verified === true || String(info?.email_verified) === 'true';
  const iss = String(info?.iss || '').trim();
  const expSec = Number(info?.exp || 0);
  const nowSec = Math.floor(Date.now() / 1000);

  if (!email || !emailVerified) {
    const err = new Error('Google account email could not be verified.');
    err.status = 401;
    err.code = 'GOOGLE_EMAIL_UNVERIFIED';
    throw err;
  }
  if (iss && iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    const err = new Error('Unexpected Google token issuer.');
    err.status = 401;
    err.code = 'INVALID_GOOGLE_ISSUER';
    throw err;
  }
  if (Number.isFinite(expSec) && expSec > 0 && expSec < nowSec) {
    const err = new Error('Google sign-in token has expired. Please sign in again.');
    err.status = 401;
    err.code = 'GOOGLE_TOKEN_EXPIRED';
    throw err;
  }

  const configuredAudiences = Array.isArray(expectedAudiences)
    ? expectedAudiences.filter(Boolean)
    : getDefaultAllowedAudiences();

  if (configuredAudiences.length > 0 && info?.aud && !configuredAudiences.includes(String(info.aud).trim())) {
    const err = new Error('Google token client ID does not match this application.');
    err.status = 401;
    err.code = 'GOOGLE_AUDIENCE_MISMATCH';
    throw err;
  }

  return {
    uid: String(info.sub || `gis_${email}`).trim(),
    email,
    emailVerified: true,
    displayName: String(info.name || email.split('@')[0] || 'Trader').trim(),
    photoURL: String(info.picture || '').trim(),
    signInProvider: 'google.com',
    sub: String(info.sub || '').trim(),
  };
}

export async function verifyGoogleOAuthAccessToken(accessToken, { expectedAudiences = null, fetchFn = null } = {}) {
  if (!accessToken || typeof accessToken !== 'string' || accessToken.length > 8192) {
    const err = new Error('Missing or malformed Google OAuth access token.');
    err.status = 401;
    err.code = 'INVALID_GOOGLE_ACCESS_TOKEN';
    throw err;
  }

  const requester = fetchFn || fetch;
  let tokenInfoRes;
  try {
    tokenInfoRes = await requester(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
  } catch {
    const err = new Error('Unable to reach Google OAuth token verification service. Try again shortly.');
    err.status = 502;
    err.code = 'GOOGLE_VERIFY_UNREACHABLE';
    throw err;
  }

  if (!tokenInfoRes.ok) {
    const err = new Error('Google OAuth access token is invalid or expired.');
    err.status = 401;
    err.code = 'INVALID_GOOGLE_ACCESS_TOKEN';
    throw err;
  }

  const tokenInfo = await tokenInfoRes.json();
  const expiresIn = Number(tokenInfo?.expires_in || 0);
  if (Number.isFinite(expiresIn) && expiresIn <= 0) {
    const err = new Error('Google OAuth access token has expired. Please sign in again.');
    err.status = 401;
    err.code = 'GOOGLE_TOKEN_EXPIRED';
    throw err;
  }

  const configuredAudiences = Array.isArray(expectedAudiences)
    ? expectedAudiences.filter(Boolean)
    : getDefaultAllowedAudiences();
  const tokenAudience = String(tokenInfo?.aud || tokenInfo?.azp || '').trim();
  if (configuredAudiences.length > 0 && tokenAudience && !configuredAudiences.includes(tokenAudience)) {
    const err = new Error('Google OAuth token client ID does not match this application.');
    err.status = 401;
    err.code = 'GOOGLE_AUDIENCE_MISMATCH';
    throw err;
  }

  let userInfoRes;
  try {
    userInfoRes = await requester('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    const err = new Error('Unable to fetch verified Google profile details.');
    err.status = 502;
    err.code = 'GOOGLE_USERINFO_UNREACHABLE';
    throw err;
  }

  if (!userInfoRes.ok) {
    const err = new Error('Could not verify Google account profile.');
    err.status = 401;
    err.code = 'GOOGLE_USERINFO_FAILED';
    throw err;
  }

  const profile = await userInfoRes.json();
  const email = String(profile?.email || tokenInfo?.email || '').trim().toLowerCase();
  const emailVerified = profile?.email_verified === true || String(profile?.email_verified) === 'true' ||
    tokenInfo?.email_verified === true || String(tokenInfo?.email_verified) === 'true';

  if (!email || !emailVerified) {
    const err = new Error('Google account email is missing or not verified.');
    err.status = 401;
    err.code = 'GOOGLE_EMAIL_UNVERIFIED';
    throw err;
  }

  return {
    uid: String(profile?.sub || tokenInfo?.sub || `gis_${email}`).trim(),
    email,
    emailVerified: true,
    displayName: String(profile?.name || email.split('@')[0] || 'Trader').trim(),
    photoURL: String(profile?.picture || '').trim(),
    signInProvider: 'google.com',
    sub: String(profile?.sub || tokenInfo?.sub || '').trim(),
  };
}

export function getFirebaseClientConfigPayload() {
  const appletCfg = readFirebaseAppletConfig();
  const pick = (viteKey, plainKey, cfgKey) => {
    const raw = String(process.env[viteKey] || process.env[plainKey] || appletCfg[cfgKey] || '').trim();
    if (!raw || raw === 'remixed-project-id' || raw === 'remixed-firestore-database-id') return '';
    return raw;
  };

  const config = {
    apiKey: pick('VITE_FIREBASE_API_KEY', 'FIREBASE_API_KEY', 'apiKey'),
    authDomain: pick('VITE_FIREBASE_AUTH_DOMAIN', 'FIREBASE_AUTH_DOMAIN', 'authDomain'),
    projectId: pick('VITE_FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT_ID', 'projectId'),
    storageBucket: pick('VITE_FIREBASE_STORAGE_BUCKET', 'FIREBASE_STORAGE_BUCKET', 'storageBucket'),
    messagingSenderId: pick('VITE_FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_MESSAGING_SENDER_ID', 'messagingSenderId'),
    appId: pick('VITE_FIREBASE_APP_ID', 'FIREBASE_APP_ID', 'appId'),
    measurementId: pick('VITE_FIREBASE_MEASUREMENT_ID', 'FIREBASE_MEASUREMENT_ID', 'measurementId'),
    firestoreDatabaseId: pick('VITE_FIREBASE_FIRESTORE_DATABASE_ID', 'FIREBASE_FIRESTORE_DATABASE_ID', 'firestoreDatabaseId'),
    oAuthClientId: pick('VITE_GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_ID', 'oAuthClientId'),
  };

  const missingClientKeys = [];
  if (!config.apiKey) missingClientKeys.push('VITE_FIREBASE_API_KEY');
  if (!config.authDomain) missingClientKeys.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!config.projectId) missingClientKeys.push('VITE_FIREBASE_PROJECT_ID');
  if (!config.appId) missingClientKeys.push('VITE_FIREBASE_APP_ID');

  return {
    configured: missingClientKeys.length === 0,
    missingClientKeys,
    ...config,
  };
}

export function detectEmailOtpProvider() {
  const gmailUser = String(process.env.GMAIL_USER || process.env.EMAIL_USER || '').trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || process.env.EMAIL_PASS || '').trim();
  if (gmailUser && gmailPass) {
    return { configured: true, provider: 'gmail_smtp', sender: gmailUser };
  }
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  if (smtpHost && smtpUser && smtpPass) {
    return { configured: true, provider: 'custom_smtp', sender: process.env.SMTP_FROM || smtpUser };
  }
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      sender: String(process.env.RESEND_FROM_EMAIL || '').trim() || 'onboarding@resend.dev',
    };
  }
  return { configured: false, provider: 'none', sender: null };
}

export function getAuthDiagnostics(req) {
  const clientCfg = getFirebaseClientConfigPayload();
  const projectId = getFirebaseServerProjectId() || clientCfg.projectId;
  const authDomain = clientCfg.authDomain;
  const firestoreDatabaseId = clientCfg.firestoreDatabaseId;
  const otpProvider = detectEmailOtpProvider();

  const forwardedHost = req?.headers?.['x-forwarded-host'];
  const rawHost = String(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req?.headers?.host || '').trim();
  const hostname = rawHost.split(':')[0].toLowerCase();

  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';
  const isAiStudioPreview = hostname.endsWith('.run.app') || hostname.endsWith('.web.app') || hostname.endsWith('.firebaseapp.com');
  const isVercelDeployment = Boolean(process.env.VERCEL) || hostname.endsWith('.vercel.app');

  const missingServerEnv = [];
  if (!otpProvider.configured) missingServerEnv.push('GMAIL_USER + GMAIL_APP_PASSWORD (or RESEND_API_KEY)');
  if (!clientCfg.configured) missingServerEnv.push(...clientCfg.missingClientKeys);
  if (!process.env.SESSION_SECRET && (process.env.NODE_ENV === 'production' || process.env.VERCEL)) {
    missingServerEnv.push('SESSION_SECRET');
  }
  if (!process.env.OTP_SECRET && (process.env.NODE_ENV === 'production' || process.env.VERCEL)) {
    missingServerEnv.push('OTP_SECRET');
  }

  return {
    firebaseConfigured: Boolean(projectId && authDomain && clientCfg.apiKey && clientCfg.appId),
    googleOAuthConfigured: Boolean(clientCfg.oAuthClientId),
    missingFirebaseClientKeys: clientCfg.missingClientKeys,
    projectId: projectId || null,
    authDomain: authDomain || null,
    firestoreDatabaseId: firestoreDatabaseId || null,
    oAuthClientId: clientCfg.oAuthClientId || null,
    emailOtpConfigured: otpProvider.configured,
    emailOtpProvider: otpProvider.provider,
    resendFromConfigured: Boolean(process.env.RESEND_FROM_EMAIL),
    sessionSecretConfigured: Boolean(process.env.SESSION_SECRET),
    otpSecretConfigured: Boolean(process.env.OTP_SECRET),
    hostname: hostname || null,
    environment: isVercelDeployment ? 'vercel' : isAiStudioPreview ? 'aistudio_preview' : isLocalhost ? 'local' : 'custom_domain',
    needsAuthorizedDomainCheck: Boolean(hostname && !isLocalhost && !hostname.endsWith('.firebaseapp.com') && !hostname.endsWith('.web.app')),
    missingServerEnv,
  };
}
