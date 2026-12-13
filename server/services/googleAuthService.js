import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../db/database.js';
import { signHmacToken, verifyHmacToken } from '../db/pulseStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const PUBLIC_OAUTH_CONFIG_PATH = path.resolve(__dirname, '../config/publicOAuthConfig.json');
const LOCAL_FIREBASE_CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

function readJsonFileSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function loadPublicOAuthSettings() {
  const publicCfg = readJsonFileSafe(PUBLIC_OAUTH_CONFIG_PATH) || {};
  const localFirebaseCfg = readJsonFileSafe(LOCAL_FIREBASE_CONFIG_PATH) || {};

  const primaryClientId =
    process.env.GOOGLE_CLIENT_ID?.trim() ||
    publicCfg.googleClientId ||
    '';

  const previewClientId =
    process.env.PREVIEW_GOOGLE_CLIENT_ID?.trim() ||
    localFirebaseCfg.oAuthClientId ||
    publicCfg.previewClientId ||
    '';

  const envRedirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || '';
  const registeredRedirectUris = Array.from(
    new Set(
      [
        envRedirectUri,
        ...(Array.isArray(publicCfg.googleRedirectUris) ? publicCfg.googleRedirectUris : []),
      ].filter(Boolean)
    )
  );

  const allowedAudiences = Array.from(
    new Set(
      [
        primaryClientId,
        previewClientId,
      ].filter(Boolean)
    )
  );

  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';

  return {
    primaryClientId,
    previewClientId,
    projectId: publicCfg.googleProjectId || 'cohesive-keel-517617-a3',
    registeredRedirectUris,
    allowedAudiences,
    clientSecret,
    codeExchangeConfigured: Boolean(clientSecret),
  };
}

function normalizeOrigin(rawOrigin) {
  try {
    const u = new URL(String(rawOrigin || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

export function getClientAuthDiagnostics(req) {
  const settings = loadPublicOAuthSettings();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
  const protoHeader = String(req?.headers?.['x-forwarded-proto'] || req?.protocol || 'https').split(',')[0].trim();
  const requestOrigin = host ? `${protoHeader}://${host}` : '';
  const isPreviewHost = /(^|\.)run\.app$/i.test(host.split(':')[0]);
  const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);

  const normalizedReqRedirect = requestOrigin ? `${requestOrigin.replace(/\/+$/, '')}/` : '';
  const registeredMatch = settings.registeredRedirectUris.find(
    (uri) => uri.toLowerCase() === normalizedReqRedirect.toLowerCase()
  );

  const activeClientId = isPreviewHost && settings.previewClientId
    ? settings.previewClientId
    : settings.primaryClientId;

  const preferredRedirectUri =
    registeredMatch ||
    settings.registeredRedirectUris[0] ||
    normalizedReqRedirect ||
    '';

  return {
    googleConfigured: Boolean(activeClientId),
    googleClientId: activeClientId,
    primaryGoogleClientId: settings.primaryClientId,
    previewGoogleClientId: settings.previewClientId,
    projectId: settings.projectId,
    codeExchangeConfigured: settings.codeExchangeConfigured,
    redirectFlowMode: settings.codeExchangeConfigured ? 'code' : 'id_token',
    registeredRedirectUris: settings.registeredRedirectUris,
    preferredRedirectUri,
    requestOrigin,
    originMatchesRegisteredRedirect: Boolean(registeredMatch),
    isPreviewHost,
    isLocalHost,
  };
}

export function resolveSafeRedirectUri({ origin, requestedRedirectUri }) {
  const settings = loadPublicOAuthSettings();
  const cleanOrigin = normalizeOrigin(origin);
  const candidates = [];

  if (requestedRedirectUri) {
    try {
      const parsed = new URL(String(requestedRedirectUri).trim());
      candidates.push(`${parsed.origin}/`);
    } catch {
      // Ignore malformed redirectUri
    }
  }
  if (cleanOrigin) {
    candidates.push(`${cleanOrigin}/`);
  }

  for (const cand of candidates) {
    const exactRegistered = settings.registeredRedirectUris.find(
      (u) => u.toLowerCase() === cand.toLowerCase()
    );
    if (exactRegistered) return exactRegistered;
  }

  const allowedExtra = String(process.env.AUTH_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => normalizeOrigin(s))
    .filter(Boolean);

  for (const cand of candidates) {
    const candOrigin = normalizeOrigin(cand);
    if (allowedExtra.includes(candOrigin)) return cand;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(candOrigin)) return cand;
  }

  // Always default to the registered primary redirect URI (e.g. https://pulse-intraday.vercel.app/)
  // so OAuth never emits an unregistered redirect_uri_mismatch URL.
  if (settings.registeredRedirectUris.length > 0) {
    return settings.registeredRedirectUris[0];
  }
  return cleanOrigin ? `${cleanOrigin}/` : '';
}

export function createGoogleOAuthStartPayload(db, { origin, requestedRedirectUri, host = '' } = {}) {
  const settings = loadPublicOAuthSettings();
  if (!settings.primaryClientId) {
    const err = new Error('Google OAuth Client ID is not configured on the server.');
    err.status = 503;
    throw err;
  }

  const redirectUri = resolveSafeRedirectUri({ origin, requestedRedirectUri });
  if (!redirectUri) {
    const err = new Error('Unable to determine a valid OAuth redirect URI.');
    err.status = 400;
    throw err;
  }

  const flowMode = settings.codeExchangeConfigured ? 'code' : 'id_token';
  const nonce = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const expiresAtMs = Date.now() + 10 * 60 * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const nowIso = new Date().toISOString();

  const state = signHmacToken(
    {
      jti: crypto.randomBytes(10).toString('hex'),
      flowMode,
      redirectUri,
      nonceHash: sha256(nonce),
      codeChallenge,
      exp: expiresAtMs,
      host: String(host || '').slice(0, 120),
    },
    'gstate_v1'
  );

  db.prepare(`
    INSERT OR REPLACE INTO oauth_states (
      state_hash, nonce_hash, code_challenge, redirect_uri, flow_mode, expires_at, used_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(sha256(state), sha256(nonce), codeChallenge, redirectUri, flowMode, expiresAtIso, nowIso);

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', settings.primaryClientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('prompt', 'select_account');
  authUrl.searchParams.set('state', state);

  if (flowMode === 'code') {
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
  } else {
    authUrl.searchParams.set('response_type', 'id_token');
    authUrl.searchParams.set('nonce', nonce);
  }

  return {
    flowMode,
    clientId: settings.primaryClientId,
    redirectUri,
    state,
    nonce,
    codeVerifier,
    authUrl: authUrl.toString(),
    expiresAt: expiresAtIso,
  };
}

function validateAndConsumeState(db, state, expectedFlowMode) {
  const parsed = verifyHmacToken(state, 'gstate_v1');
  if (!parsed) {
    const err = new Error('Google sign-in state is invalid or tampered. Please try signing in again.');
    err.status = 400;
    throw err;
  }
  if (!parsed.exp || Date.now() > Number(parsed.exp)) {
    const err = new Error('Google sign-in request expired. Please click Continue with Google again.');
    err.status = 410;
    throw err;
  }
  if (expectedFlowMode && parsed.flowMode !== expectedFlowMode) {
    const err = new Error('Mismatched Google authentication flow state.');
    err.status = 400;
    throw err;
  }

  const stateHash = sha256(state);
  const row = db.prepare('SELECT * FROM oauth_states WHERE state_hash = ?').get(stateHash);
  if (row) {
    if (row.used_at) {
      const err = new Error('This Google sign-in callback has already been used. Start a fresh sign-in.');
      err.status = 409;
      throw err;
    }
    db.prepare('UPDATE oauth_states SET used_at = ? WHERE state_hash = ?').run(new Date().toISOString(), stateHash);
  } else {
    db.prepare(`
      INSERT OR IGNORE INTO oauth_states (
        state_hash, nonce_hash, code_challenge, redirect_uri, flow_mode, expires_at, used_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      stateHash,
      parsed.nonceHash || null,
      parsed.codeChallenge || null,
      parsed.redirectUri || '',
      parsed.flowMode || expectedFlowMode || 'id_token',
      new Date(parsed.exp).toISOString(),
      new Date().toISOString(),
      new Date().toISOString()
    );
  }

  return parsed;
}

function safeTimingEqual(aStr, bStr) {
  const a = Buffer.from(String(aStr || ''), 'utf8');
  const b = Buffer.from(String(bStr || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function verifyGoogleIdTokenWithGoogle(
  idToken,
  { expectedNonce = null, allowedAudiences = null, fetchFn = fetch } = {}
) {
  const settings = loadPublicOAuthSettings();
  const audiences = Array.isArray(allowedAudiences) && allowedAudiences.length > 0
    ? allowedAudiences
    : settings.allowedAudiences;

  if (!idToken || typeof idToken !== 'string') {
    const err = new Error('Missing Google ID token.');
    err.status = 400;
    throw err;
  }

  const res = await fetchFn(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken.trim())}`
  );
  const info = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(info.error_description || info.error || 'Google rejected the ID token.');
    err.status = 401;
    throw err;
  }

  if (!audiences.includes(info.aud)) {
    const err = new Error('Google token audience does not match this application.');
    err.status = 403;
    throw err;
  }

  if (info.iss && info.iss !== 'https://accounts.google.com' && info.iss !== 'accounts.google.com') {
    const err = new Error('Invalid Google token issuer.');
    err.status = 401;
    throw err;
  }

  const expMs = Number(info.exp || 0) * 1000;
  if (!expMs || expMs < Date.now() - 30_000) {
    const err = new Error('Google sign-in token expired. Please try again.');
    err.status = 401;
    throw err;
  }

  const verified = info.email_verified === true || info.email_verified === 'true';
  const email = String(info.email || '').trim().toLowerCase();
  if (!email || !verified) {
    const err = new Error('A verified Google account email is required.');
    err.status = 403;
    throw err;
  }

  if (expectedNonce && !safeTimingEqual(info.nonce || '', expectedNonce)) {
    const err = new Error('Google ID token nonce check failed.');
    err.status = 401;
    throw err;
  }

  return {
    email,
    displayName: String(info.name || info.given_name || email.split('@')[0]).trim(),
    avatarUrl: info.picture ? String(info.picture) : null,
    googleSub: String(info.sub || ''),
    emailVerified: true,
    audience: info.aud,
  };
}

export async function verifyGoogleAccessTokenWithGoogle(
  accessToken,
  { allowedAudiences = null, fetchFn = fetch } = {}
) {
  const settings = loadPublicOAuthSettings();
  const audiences = Array.isArray(allowedAudiences) && allowedAudiences.length > 0
    ? allowedAudiences
    : settings.allowedAudiences;

  if (!accessToken || typeof accessToken !== 'string') {
    const err = new Error('Missing Google access token.');
    err.status = 400;
    throw err;
  }

  const infoRes = await fetchFn(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken.trim())}`
  );
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok) {
    const err = new Error(info.error_description || info.error || 'Google rejected the access token.');
    err.status = 401;
    throw err;
  }

  const tokenAudience = info.aud || info.azp;
  if (!audiences.includes(tokenAudience)) {
    const err = new Error('Google access token audience does not match this application.');
    err.status = 403;
    throw err;
  }

  if (Number(info.expires_in || 0) <= 0) {
    const err = new Error('Google access token expired.');
    err.status = 401;
    throw err;
  }

  const userRes = await fetchFn('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken.trim()}` },
  });
  const profile = await userRes.json().catch(() => ({}));
  if (!userRes.ok) {
    const err = new Error(profile.error_description || 'Could not retrieve Google user profile.');
    err.status = 401;
    throw err;
  }

  const email = String(profile.email || info.email || '').trim().toLowerCase();
  const verified = profile.email_verified === true || profile.email_verified === 'true';
  if (!email || !verified) {
    const err = new Error('A verified Google account email is required.');
    err.status = 403;
    throw err;
  }

  return {
    email,
    displayName: String(profile.name || profile.given_name || email.split('@')[0]).trim(),
    avatarUrl: profile.picture ? String(profile.picture) : null,
    googleSub: String(profile.sub || info.sub || ''),
    emailVerified: true,
    audience: tokenAudience,
  };
}

export async function verifyGoogleRedirectIdTokenCallback(
  db,
  { idToken, state, nonce, fetchFn = fetch } = {}
) {
  const parsedState = validateAndConsumeState(db, state, 'id_token');
  if (!nonce || !safeTimingEqual(sha256(nonce), parsedState.nonceHash || '')) {
    const err = new Error('Invalid security nonce in Google callback. Please sign in again.');
    err.status = 401;
    throw err;
  }
  return verifyGoogleIdTokenWithGoogle(idToken, {
    expectedNonce: nonce,
    fetchFn,
  });
}

export async function exchangeGoogleAuthorizationCode(
  db,
  { code, state, codeVerifier, redirectUri, fetchFn = fetch } = {}
) {
  const settings = loadPublicOAuthSettings();
  if (!settings.clientSecret) {
    const err = new Error('Server-side GOOGLE_CLIENT_SECRET is not configured for authorization code exchange.');
    err.status = 503;
    err.code = 'GOOGLE_CLIENT_SECRET_MISSING';
    throw err;
  }

  if (!code || typeof code !== 'string') {
    const err = new Error('Missing Google authorization code.');
    err.status = 400;
    throw err;
  }

  const parsedState = validateAndConsumeState(db, state, 'code');
  const effectiveRedirectUri = redirectUri || parsedState.redirectUri;
  if (parsedState.redirectUri && effectiveRedirectUri !== parsedState.redirectUri) {
    const err = new Error('Redirect URI mismatch during Google sign-in.');
    err.status = 400;
    throw err;
  }

  if (parsedState.codeChallenge) {
    const computedChallenge = crypto
      .createHash('sha256')
      .update(String(codeVerifier || ''))
      .digest('base64url');
    if (!codeVerifier || !safeTimingEqual(computedChallenge, parsedState.codeChallenge)) {
      const err = new Error('PKCE verification failed for Google sign-in.');
      err.status = 401;
      throw err;
    }
  }

  const form = new URLSearchParams({
    code: code.trim(),
    client_id: settings.primaryClientId,
    client_secret: settings.clientSecret,
    redirect_uri: effectiveRedirectUri,
    grant_type: 'authorization_code',
  });
  if (codeVerifier) {
    form.set('code_verifier', codeVerifier);
  }

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) {
    const err = new Error(tokenJson.error_description || tokenJson.error || 'Google authorization code exchange failed.');
    err.status = 401;
    throw err;
  }

  if (tokenJson.id_token) {
    return verifyGoogleIdTokenWithGoogle(tokenJson.id_token, { fetchFn });
  }
  if (tokenJson.access_token) {
    return verifyGoogleAccessTokenWithGoogle(tokenJson.access_token, { fetchFn });
  }

  const err = new Error('Google token response did not include an ID or access token.');
  err.status = 502;
  throw err;
}
