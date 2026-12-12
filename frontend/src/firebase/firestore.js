import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '@/firebase/firebaseConfig';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path: path || null,
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const DEFAULT_PREFERENCES = {
  compactRows: false,
  autoRefreshQuotes: true,
  staleAlertGuard: true,
  defaultRiskPct: 1.0,
  theme: 'light-editorial',
};

function sanitizePreferences(prefs = {}) {
  return {
    compactRows: Boolean(prefs.compactRows ?? DEFAULT_PREFERENCES.compactRows),
    autoRefreshQuotes: Boolean(prefs.autoRefreshQuotes ?? DEFAULT_PREFERENCES.autoRefreshQuotes),
    staleAlertGuard: Boolean(prefs.staleAlertGuard ?? DEFAULT_PREFERENCES.staleAlertGuard),
    defaultRiskPct:
      typeof prefs.defaultRiskPct === 'number' && prefs.defaultRiskPct >= 0.1 && prefs.defaultRiskPct <= 5
        ? Number(prefs.defaultRiskPct)
        : DEFAULT_PREFERENCES.defaultRiskPct,
    theme: String(prefs.theme || DEFAULT_PREFERENCES.theme).slice(0, 40),
  };
}

function sanitizeProviders(providerData = []) {
  const allowed = new Set(['google.com', 'password']);
  const ids = Array.from(
    new Set(
      (providerData || [])
        .map((p) => String(p?.providerId || '').trim())
        .filter((id) => allowed.has(id))
    )
  ).slice(0, 4);
  return ids.length > 0 ? ids : ['password'];
}

export async function getUserProfile(uid) {
  if (!db || !uid) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    if (error?.code === 'permission-denied') {
      handleFirestoreError(error, OperationType.GET, path);
    }
    return null;
  }
}

/**
 * Persists user profile to Firestore `/users/{uid}` when the Firebase auth token is verified.
 * Adheres strictly to firebase-blueprint.json & hardened Eight Pillars firestore.rules.
 */
export async function syncVerifiedUserProfileToFirestore(firebaseUser, { displayNameOverride = '', otpVerified = false, preferences = null } = {}) {
  if (!db || !firebaseUser?.uid) {
    return { synced: false, reason: 'firestore_not_initialized' };
  }
  if (!firebaseUser.emailVerified) {
    return { synced: false, reason: 'email_verification_pending' };
  }

  const uid = String(firebaseUser.uid).slice(0, 128);
  const email = String(firebaseUser.email || '').trim().toLowerCase().slice(0, 254);
  const rawName = String(displayNameOverride || firebaseUser.displayName || email.split('@')[0] || 'Trader').trim();
  const displayName = rawName.slice(0, 100) || 'Trader';
  const photoURL = String(firebaseUser.photoURL || '').trim().slice(0, 1024);
  const providers = sanitizeProviders(firebaseUser.providerData);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        photoURL,
        providers,
        emailVerified: true,
        otpVerified: Boolean(otpVerified),
        preferences: sanitizePreferences(preferences || DEFAULT_PREFERENCES),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const current = existing.data() || {};
      await updateDoc(ref, {
        displayName,
        photoURL,
        providers,
        preferences: sanitizePreferences(preferences || current.preferences || DEFAULT_PREFERENCES),
        updatedAt: serverTimestamp(),
      });
    }
    return { synced: true, path };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateFirestorePreferences(uid, nextPrefs) {
  if (!db || !uid || !auth?.currentUser?.emailVerified) return { synced: false };
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferences: sanitizePreferences(nextPrefs),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
