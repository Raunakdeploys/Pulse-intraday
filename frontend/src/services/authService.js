import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendEmailVerification,
  sendPasswordResetEmail,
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
} from '@/firebase/firebaseConfig';
import { syncVerifiedUserProfileToFirestore } from '@/firebase/firestore';
import { pulseApi, setStoredToken } from '@/lib/api';

const GOOGLE_REDIRECT_FLAG = 'pulse_google_redirect_pending_v1';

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
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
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

export async function exchangeFirebaseUserSession(firebaseUser, { displayName = '', otpVerified = false } = {}) {
  const idToken = await firebaseUser.getIdToken();
  const sessionRes = await pulseApi.exchangeFirebaseSession({
    idToken,
    displayName: displayName || firebaseUser.displayName || '',
  });
  setStoredToken(sessionRes.token);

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
    token: sessionRes.token,
    user: {
      ...sessionRes.user,
      uid: firebaseUser.uid,
      emailVerified: Boolean(firebaseUser.emailVerified),
      photoURL: firebaseUser.photoURL || sessionRes.user?.photoURL || '',
      firestoreSynced,
    },
  };
}

export async function signInWithGoogle() {
  await ensureFirebaseAuthReady();
  const provider = buildGoogleProvider();

  try {
    const credential = await signInWithPopup(auth, provider);
    const exchanged = await exchangeFirebaseUserSession(credential.user);
    return { redirected: false, ...exchanged };
  } catch (err) {
    const code = err?.code || '';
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
      return { redirected: true };
    }
    throw mapFirebaseAuthError(err, 'google');
  }
}

export async function triggerGoogleRedirectSignIn() {
  await ensureFirebaseAuthReady();
  const provider = buildGoogleProvider();
  try {
    window.sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, '1');
  } catch {
    // Ignore storage error
  }
  await signInWithRedirect(auth, provider);
  return { redirected: true };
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
      const exchanged = await exchangeFirebaseUserSession(result.user);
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
    const exchanged = await exchangeFirebaseUserSession(credential.user);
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
  const idToken = await auth.currentUser.getIdToken(true);
  const sessionRes = await pulseApi.exchangeFirebaseSession({
    idToken,
    displayName: auth.currentUser.displayName || '',
  });
  setStoredToken(sessionRes.token);

  let firestoreSynced = false;
  try {
    const syncRes = await syncVerifiedUserProfileToFirestore(auth.currentUser, {
      displayNameOverride: auth.currentUser.displayName || sessionRes.user?.displayName,
      otpVerified: Boolean(sessionRes.otpVerified),
      preferences: sessionRes.user?.preferences,
    });
    firestoreSynced = Boolean(syncRes?.synced);
  } catch {
    firestoreSynced = false;
  }

  return {
    verified: true,
    token: sessionRes.token,
    user: {
      ...sessionRes.user,
      uid: auth.currentUser.uid,
      emailVerified: true,
      firestoreSynced,
    },
  };
}

export async function refreshFirebaseVerificationStatus() {
  await ensureFirebaseAuthReady();
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return exchangeFirebaseUserSession(auth.currentUser);
}

export async function signOutAllSessions() {
  try {
    await pulseApi.logout();
  } catch {
    // Ignore backend logout errors
  }
  setStoredToken('');
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase sign-out errors
    }
  }
}
