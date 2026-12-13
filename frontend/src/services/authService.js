import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  auth,
  ensureFirebaseInitialized,
  getFirebaseClientDiagnostics,
  getGoogleClientId,
} from '@/firebase/firebaseConfig';
import { syncVerifiedUserProfileToFirestore } from '@/firebase/firestore';
import { getStoredToken, pulseApi, setStoredToken } from '@/lib/api';
import { AUTH_SESSION_KEY, storeService } from '@/services/storeService';

const GOOGLE_REDIRECT_FLAG = 'pulse_google_redirect_pending_v1';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const signOutCallbacks = new Set();

export function registerSignOutCallback(fn) {
  if (typeof fn !== 'function') return () => {};
  signOutCallbacks.add(fn);
  return () => signOutCallbacks.delete(fn);
}

registerSignOutCallback(() => storeService.logoutUser());

export function validateEmailFormat(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

export function validatePasswordPolicy(password) {
  const pw = typeof password === 'string' ? password : '';
  const checks = {
    minLength: pw.length >= 6,
    uppercase: /[A-Z]/.test(pw),
    lowercase: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  };
  return {
    valid: Object.values(checks).every(Boolean),
    checks,
    passedCount: Object.values(checks).filter(Boolean).length,
    totalCount: 5,
  };
}

export function parseJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = decodeURIComponent(
      Array.prototype.map
        .call(atob(padded), (c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join('')
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function clearGsiCooldownCookie() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const expired = 'expires=Thu, 01 Jan 1970 00:00:00 GMT';
  document.cookie = `g_state=; ${expired}; path=/`;
  const host = window.location.hostname;
  if (!host) return;
  const parts = host.split('.');
  for (let i = 0; i < parts.length; i += 1) {
    const domain = parts.slice(i).join('.');
    document.cookie = `g_state=; ${expired}; path=/; domain=${domain}`;
    document.cookie = `g_state=; ${expired}; path=/; domain=.${domain}`;
  }
}

export function mapFirebaseAuthError(error, context = 'general') {
  const code = error?.code || '';
  const diag = getFirebaseClientDiagnostics();
  const host = diag.hostname || 'this domain';

  if (code === 'auth/unauthorized-domain') {
    const err = new Error(
      `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`
    );
    err.code = 'UNAUTHORIZED_DOMAIN';
    err.hostname = host;
    return err;
  }
  if (code === 'auth/operation-not-allowed') {
    const provider = context === 'google' ? 'Google' : 'Email/Password';
    const err = new Error(
      `${provider} sign-in is not enabled in Firebase Authentication for project "${diag.projectId || 'current'}". Enable ${provider} under Firebase Console -> Authentication -> Sign-in method.`
    );
    err.code = 'PROVIDER_NOT_ENABLED';
    return err;
  }
  if (code === 'auth/popup-blocked') {
    const err = new Error('Browser blocked the Google sign-in popup. Redirecting to Google Sign-In...');
    err.code = 'POPUP_BLOCKED';
    return err;
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'auth/user-cancelled') {
    const err = new Error('Google sign-in was cancelled before completion.');
    err.code = 'POPUP_CANCELLED';
    return err;
  }
  if (code === 'auth/account-exists-with-different-credential') {
    const err = new Error(
      'An account already exists with this email using another sign-in method. Sign in with your original method first.'
    );
    err.code = 'ACCOUNT_CONFLICT';
    return err;
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-email'
  ) {
    const err = new Error('Invalid email or password. Double-check your credentials or use Forgot Password.');
    err.code = 'INVALID_CREDENTIALS';
    return err;
  }
  if (code === 'auth/email-already-in-use') {
    const err = new Error('An account with this email already exists. Please sign in or reset your password.');
    err.code = 'EMAIL_EXISTS';
    return err;
  }
  if (code === 'auth/user-disabled') {
    const err = new Error('This account has been disabled. Contact support for assistance.');
    err.code = 'USER_DISABLED';
    return err;
  }
  if (code === 'auth/weak-password') {
    const err = new Error('Password does not meet security requirements.');
    err.code = 'WEAK_PASSWORD';
    return err;
  }
  if (code === 'auth/too-many-requests') {
    const err = new Error('Too many authentication attempts. Wait a moment and try again.');
    err.code = 'RATE_LIMITED';
    return err;
  }
  if (code === 'auth/network-request-failed') {
    const err = new Error('Network error while contacting authentication servers. Check your connection and retry.');
    err.code = 'NETWORK_ERROR';
    return err;
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
    const err = new Error(
      `Firebase Web configuration is incomplete or invalid for "${diag.projectId || 'this project'}". Verify VITE_FIREBASE_* environment variables.`
    );
    err.code = 'FIREBASE_CONFIG_ERROR';
    return err;
  }

  return error instanceof Error ? error : new Error('Authentication could not be completed. Please try again.');
}

function buildGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

async function ensureFirebaseAuthReady() {
  const status = await ensureFirebaseInitialized();
  if (!auth || !status.configured) {
    throw new Error(
      `Firebase Authentication is not configured yet. Add ${status.missingKeys.join(', ') || 'VITE_FIREBASE_*'} in Vercel Settings -> Environment Variables and redeploy.`
    );
  }
  return status;
}

export async function syncUserWithBackend(firebaseUser, { displayName = '', otpVerified = false } = {}) {
  if (!firebaseUser) return null;
  const idToken = await firebaseUser.getIdToken();
  let sessionRes;
  try {
    sessionRes = await pulseApi.syncAuth(
      {
        displayName: displayName || firebaseUser.displayName || '',
        email: firebaseUser.email || '',
        photoURL: firebaseUser.photoURL || '',
      },
      idToken
    );
  } catch {
    // Fallback to legacy firebase-session route if needed
    sessionRes = await pulseApi.exchangeFirebaseSession({
      idToken,
      displayName: displayName || firebaseUser.displayName || '',
    });
  }

  setStoredToken(sessionRes.token || idToken);

  let firestoreSynced = false;
  if (firebaseUser.emailVerified) {
    try {
      const syncRes = await syncVerifiedUserProfileToFirestore(firebaseUser, {
        displayNameOverride: displayName || sessionRes.user?.displayName,
        otpVerified: Boolean(otpVerified || sessionRes.otpVerified),
        preferences: sessionRes.user?.preferences,
      });
      firestoreSynced = Boolean(syncRes?.synced);
    } catch {
      firestoreSynced = false;
    }
  }

  return {
    token: sessionRes.token || idToken,
    user: {
      ...sessionRes.user,
      uid: firebaseUser.uid,
      emailVerified: Boolean(firebaseUser.emailVerified),
      photoURL: firebaseUser.photoURL || sessionRes.user?.photoURL || '',
      firestoreSynced,
    },
  };
}

export async function exchangeFirebaseUserSession(firebaseUser, options = {}) {
  return syncUserWithBackend(firebaseUser, options);
}

export async function signInWithFirebasePopup() {
  await ensureFirebaseAuthReady();
  const provider = buildGoogleProvider();

  try {
    const credential = await signInWithPopup(auth, provider);
    const exchanged = await syncUserWithBackend(credential.user);
    return { success: true, redirected: false, ...exchanged };
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/user-cancelled'
    ) {
      return { success: false, error: null, errorCode: 'user_cancelled' };
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        window.sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, '1');
      } catch {
        // Ignore sessionStorage error
      }
      await signInWithRedirect(auth, provider);
      return { success: true, redirected: true };
    }
    throw mapFirebaseAuthError(err, 'google');
  }
}

export async function signInWithGoogleOAuthPopup(explicitClientId = '') {
  await ensureFirebaseInitialized();
  const clientId = explicitClientId || getGoogleClientId();
  if (!clientId) {
    throw new Error('Google OAuth Client ID is not configured.');
  }

  const google = await loadGoogleIdentityServicesScript();
  if (!google?.accounts?.oauth2?.initTokenClient) {
    throw new Error('Google OAuth popup library is unavailable. Please use the Google Sign-In button above.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    try {
      const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        callback: async (tokenResponse) => {
          if (!tokenResponse || tokenResponse.error || !tokenResponse.access_token) {
            if (tokenResponse?.error === 'access_denied' || tokenResponse?.error === 'popup_closed') {
              return finish(resolve, { success: false, error: null, errorCode: 'user_cancelled' });
            }
            return finish(
              reject,
              new Error(
                tokenResponse?.error_description ||
                  tokenResponse?.error ||
                  'Google sign-in could not be completed.'
              )
            );
          }

          try {
            const syncRes = await pulseApi.syncAuth(
              { tokenType: 'google_access_token' },
              tokenResponse.access_token
            );
            const sessionToken = syncRes.token || tokenResponse.access_token;
            setStoredToken(sessionToken);

            const googleUser = {
              uid: syncRes.uid || syncRes.user?.uid || '',
              name: syncRes.name || syncRes.user?.displayName || 'Trader',
              email: syncRes.email || syncRes.user?.email || '',
              photoURL: syncRes.picture || syncRes.user?.photoURL || '',
              sub: syncRes.uid || '',
            };

            return finish(resolve, {
              success: true,
              redirected: false,
              idToken: sessionToken,
              user: syncRes.user,
              googleUser,
            });
          } catch (err) {
            return finish(
              reject,
              err instanceof Error ? err : new Error('Failed to verify Google account with backend.')
            );
          }
        },
        error_callback: (err) => {
          const type = String(err?.type || '');
          if (type === 'popup_closed') {
            return finish(resolve, { success: false, error: null, errorCode: 'user_cancelled' });
          }
          if (type === 'popup_failed_to_open') {
            const blocked = new Error(
              'Browser blocked the Google sign-in popup. Allow popups or tap the official Sign in with Google button above.'
            );
            blocked.code = 'POPUP_BLOCKED';
            return finish(reject, blocked);
          }
          return finish(reject, new Error(err?.message || 'Google sign-in popup failed.'));
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account' });
    } catch (syncErr) {
      finish(
        reject,
        syncErr instanceof Error ? syncErr : new Error('Could not initialize Google OAuth 2.0 popup.')
      );
    }
  });
}

export async function signInWithGoogle() {
  const status = await ensureFirebaseInitialized();
  if (auth && status.configured) {
    return signInWithFirebasePopup();
  }
  const clientId = getGoogleClientId();
  if (clientId) {
    return signInWithGoogleOAuthPopup(clientId);
  }
  throw new Error('Google Sign-In is not configured. Missing Google OAuth Client ID.');
}

export async function loadGoogleIdentityServicesScript(timeoutMs = 8000) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Google Identity Services requires a browser environment.');
  }
  if (window.google?.accounts?.id && window.google?.accounts?.oauth2) {
    return window.google;
  }

  let existingScript = document.querySelector(`script[src^="${GIS_SCRIPT_SRC}"]`);
  if (!existingScript) {
    existingScript = document.createElement('script');
    existingScript.src = GIS_SCRIPT_SRC;
    existingScript.async = true;
    existingScript.defer = true;
    document.head.appendChild(existingScript);
  }

  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.id && window.google?.accounts?.oauth2) {
        window.clearInterval(timer);
        resolve(window.google);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        window.clearInterval(timer);
        reject(new Error('Google Identity Services could not load. Check your network connection or use Email Sign-In.'));
      }
    }, 60);

    existingScript.addEventListener(
      'error',
      () => {
        window.clearInterval(timer);
        reject(new Error('Google Identity Services script failed to load.'));
      },
      { once: true }
    );
  });
}

export async function signInWithGoogleIdToken(googleIdToken) {
  if (!googleIdToken) {
    throw new Error('Missing Google credential token.');
  }

  const payload = parseJwtPayload(googleIdToken);
  await ensureFirebaseInitialized();

  if (auth) {
    try {
      const credential = GoogleAuthProvider.credential(googleIdToken);
      const userCred = await signInWithCredential(auth, credential);
      const synced = await syncUserWithBackend(userCred.user);
      return {
        success: true,
        redirected: false,
        idToken: synced.token,
        user: synced.user,
      };
    } catch (err) {
      const code = err?.code || '';
      const isCredentialFallbackEligible =
        code === 'auth/invalid-credential' || code === 'auth/argument-error';
      if (!isCredentialFallbackEligible || !payload?.email) {
        throw mapFirebaseAuthError(err, 'google');
      }
    }
  }

  if (!payload?.email) {
    throw new Error('Google credential payload is missing a verified email address.');
  }

  const syncRes = await pulseApi.syncAuth(
    {
      displayName: payload.name || payload.email.split('@')[0],
      email: payload.email,
      photoURL: payload.picture || '',
    },
    googleIdToken
  );

  const sessionToken = syncRes.token || googleIdToken;
  setStoredToken(sessionToken);

  const googleUser = {
    uid: payload.sub || syncRes.uid || '',
    name: payload.name || syncRes.name || payload.email.split('@')[0],
    email: payload.email,
    photoURL: payload.picture || syncRes.picture || '',
    sub: payload.sub || '',
  };

  return {
    success: true,
    redirected: false,
    idToken: sessionToken,
    user: syncRes.user,
    googleUser,
  };
}

export async function renderGoogleSignInButton(container, onSuccess, onError, onStartLoading) {
  if (!container) return { rendered: false, reason: 'missing_container' };
  await ensureFirebaseInitialized();
  const clientId = getGoogleClientId();
  if (!clientId) {
    return { rendered: false, reason: 'missing_client_id' };
  }

  const google = await loadGoogleIdentityServicesScript();
  const rawWidth =
    container.getBoundingClientRect().width ||
    container.parentElement?.getBoundingClientRect().width ||
    320;
  const width = Math.max(220, Math.min(400, Math.floor(rawWidth)));

  container.innerHTML = '';
  google.accounts.id.initialize({
    client_id: clientId,
    callback: async (response) => {
      if (!response?.credential) return;
      onStartLoading?.();
      try {
        const result = await signInWithGoogleIdToken(response.credential);
        onSuccess?.(result);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error('Google Sign-In failed.'));
      }
    },
    auto_select: false,
    cancel_on_tap_outside: true,
  });

  google.accounts.id.renderButton(container, {
    type: 'standard',
    shape: 'rectangular',
    theme: 'outline',
    text: 'signin_with',
    size: 'large',
    width,
  });

  return { rendered: true, clientId };
}

export async function triggerGoogleRedirectSignIn() {
  const status = await ensureFirebaseInitialized();
  if (auth && status.configured) {
    const provider = buildGoogleProvider();
    try {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, '1');
    } catch {
      // Ignore storage error
    }
    await signInWithRedirect(auth, provider);
    return { redirected: true };
  }
  const clientId = getGoogleClientId();
  if (clientId) {
    const google = await loadGoogleIdentityServicesScript();
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      google.accounts.id.prompt((notification) => {
        if (notification?.isNotDisplayed?.()) {
          done({ redirected: false, reason: notification.getNotDisplayedReason?.() || 'not_displayed' });
          return;
        }
        if (notification?.isSkippedMoment?.()) {
          done({ redirected: false, reason: notification.getSkippedReason?.() || 'skipped' });
        }
      });
      window.setTimeout(() => done({ redirected: true }), 1500);
    });
  }
  throw new Error('Google Sign-In is not configured.');
}

export async function consumePendingGoogleRedirect() {
  await ensureFirebaseInitialized();
  if (!auth) return null;
  let wasPending = false;
  try {
    wasPending = window.sessionStorage.getItem(GOOGLE_REDIRECT_FLAG) === '1';
  } catch {
    wasPending = false;
  }

  try {
    const result = await getRedirectResult(auth);
    try {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG);
    } catch {
      // Ignore
    }
    if (result?.user) {
      const exchanged = await syncUserWithBackend(result.user);
      return { handled: true, ...exchanged };
    }
    return wasPending ? { handled: false, empty: true } : null;
  } catch (err) {
    try {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG);
    } catch {
      // Ignore
    }
    throw mapFirebaseAuthError(err, 'google');
  }
}

export function subscribeToAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      await syncUserWithBackend(user).catch(() => {});
    }
    callback(user);
  });
}

export async function requestRegistrationOtp({ fullName, email }) {
  return pulseApi.requestRegistrationOtp({
    fullName: String(fullName || '').trim(),
    email: String(email || '').trim().toLowerCase(),
  });
}

export async function verifyRegistrationOtp({ challengeId, challengeToken, email, code }) {
  return pulseApi.verifyRegistrationOtp({
    challengeId,
    challengeToken,
    email: String(email || '').trim().toLowerCase(),
    code: String(code || '').trim(),
  });
}

export async function completeEmailOtpRegistration({ fullName, email, password, verificationToken }) {
  await ensureFirebaseAuthReady();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  const policy = validatePasswordPolicy(password);
  if (!policy.valid) {
    throw new Error(
      'Password must be at least 6 characters with uppercase, lowercase, number, and special character.'
    );
  }
  if (!verificationToken) {
    throw new Error('Complete email OTP verification before creating your password.');
  }

  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }

  try {
    if (cleanName) {
      await updateProfile(credential.user, { displayName: cleanName });
    }
    // Trigger Firebase's own verification link so Firestore rules (`email_verified == true`) also pass cleanly
    sendEmailVerification(credential.user).catch(() => {
      // Non-fatal if rate-limited; user can resend from workspace banner
    });

    const idToken = await credential.user.getIdToken(true);
    const completed = await pulseApi.completeRegistration({
      idToken,
      verificationToken,
      fullName: cleanName,
    });
    setStoredToken(completed.token);

    let firestoreSynced = false;
    if (credential.user.emailVerified) {
      try {
        const syncRes = await syncVerifiedUserProfileToFirestore(credential.user, {
          displayNameOverride: cleanName,
          otpVerified: true,
          preferences: completed.user?.preferences,
        });
        firestoreSynced = Boolean(syncRes?.synced);
      } catch {
        firestoreSynced = false;
      }
    }

    return {
      token: completed.token,
      user: {
        ...completed.user,
        uid: credential.user.uid,
        emailVerified: Boolean(credential.user.emailVerified),
        otpVerified: true,
        firestoreSynced,
      },
    };
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }
}

export async function signInWithEmailPassword({ email, password }) {
  await ensureFirebaseAuthReady();
  const cleanEmail = String(email || '').trim().toLowerCase();
  try {
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
    const exchanged = await syncUserWithBackend(credential.user);
    if (!credential.user.emailVerified && !exchanged?.user?.otpVerified) {
      setStoredToken('');
      return {
        verificationPending: true,
        email: credential.user.email || cleanEmail,
      };
    }
    return exchanged;
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }
}

export async function sendPasswordReset(email) {
  await ensureFirebaseAuthReady();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!validateEmailFormat(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    // Do not expose whether an email belongs to an account for auth/user-not-found
    if (err?.code === 'auth/user-not-found') {
      return { sent: true };
    }
    throw mapFirebaseAuthError(err, 'password');
  }
  return { sent: true };
}

export async function resendFirebaseVerificationLink() {
  await ensureFirebaseAuthReady();
  if (!auth.currentUser) {
    throw new Error('Sign in first to resend your Firebase verification link.');
  }
  try {
    await sendEmailVerification(auth.currentUser);
    return { sent: true };
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }
}

export async function startFirebaseEmailLinkRegistration({ fullName, email, password }) {
  await ensureFirebaseAuthReady();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  if (cleanName.length < 2) {
    throw new Error('Enter your full name (at least 2 characters).');
  }
  if (!validateEmailFormat(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  const policy = validatePasswordPolicy(password);
  if (!policy.valid) {
    throw new Error(
      'Password must be at least 6 characters with uppercase, lowercase, number, and special character.'
    );
  }

  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }

  try {
    await updateProfile(credential.user, { displayName: cleanName });
    await sendEmailVerification(credential.user);
    return {
      verificationPending: true,
      email: cleanEmail,
      fullName: cleanName,
      uid: credential.user.uid,
    };
  } catch (err) {
    throw mapFirebaseAuthError(err, 'password');
  }
}

export async function completeFirebaseEmailVerification() {
  await ensureFirebaseAuthReady();
  if (!auth.currentUser) {
    throw new Error('No active registration session found. Please register or sign in again.');
  }
  await auth.currentUser.reload();
  if (!auth.currentUser.emailVerified) {
    return { verified: false, email: auth.currentUser.email || '' };
  }
  const synced = await syncUserWithBackend(auth.currentUser);

  return {
    verified: true,
    token: synced.token,
    user: {
      ...synced.user,
      uid: auth.currentUser.uid,
      emailVerified: true,
    },
  };
}

export async function refreshFirebaseVerificationStatus() {
  await ensureFirebaseAuthReady();
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return syncUserWithBackend(auth.currentUser);
}

export async function signOutUser() {
  const tokenBeforeClear = getStoredToken();

  // 1. Remove localStorage session keys
  setStoredToken('');
  try {
    window.localStorage.removeItem(AUTH_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }

  // 2. Invoke registered store reset callbacks
  for (const cb of signOutCallbacks) {
    try {
      cb();
    } catch {
      // Ignore callback error
    }
  }

  // 3. Clear GIS cooldown cookie & disable auto-select
  clearGsiCooldownCookie();
  try {
    window.google?.accounts?.id?.disableAutoSelect?.();
  } catch {
    // Ignore GIS error
  }

  // 4. Notify backend logout endpoint with Bearer token
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(tokenBeforeClear ? { Authorization: `Bearer ${tokenBeforeClear}` } : {}),
      },
    });
  } catch {
    // Ignore backend logout network error
  }

  // 5. Sign out of Firebase Auth
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase sign-out error
    }
  }
}

export async function signOutAllSessions() {
  return signOutUser();
}
