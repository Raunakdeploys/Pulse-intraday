import { getStoredToken, pulseApi, setStoredToken } from '@/lib/api';

export const AUTH_SESSION_KEY = 'pulse_intraday_auth_session_v1';

const DEFAULT_PREFERENCES = {
  compactRows: false,
  autoRefreshQuotes: true,
  staleAlertGuard: true,
};

function readSessionFromStorage() {
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionToStorage(session) {
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_SESSION_KEY);
      return;
    }
    window.localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore localStorage quota/private mode errors
  }
}

export function normalizeStoredUser(session) {
  if (!session || !session.email) return null;
  return {
    uid: session.uid || session.sub || '',
    email: String(session.email).toLowerCase(),
    displayName: session.name || session.displayName || String(session.email).split('@')[0],
    photoURL: session.avatarUrl || session.photoURL || '',
    emailVerified: Boolean(session.emailVerified ?? session.isGoogleLinked ?? true),
    otpVerified: Boolean(session.otpVerified),
    isGoogleLinked: Boolean(session.isGoogleLinked || session.provider === 'google.com' || session.authMode === 'google'),
    authMode: session.authMode || (session.provider === 'google.com' ? 'google' : 'firebase'),
    preferences: session.preferences || DEFAULT_PREFERENCES,
  };
}

class StoreService {
  constructor() {
    this.listeners = new Set();
    this.currentSession = typeof window !== 'undefined' ? readSessionFromStorage() : null;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    const user = this.getCurrentUser();
    for (const listener of this.listeners) {
      try {
        listener(user);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  getStoredSession() {
    if (!this.currentSession && typeof window !== 'undefined') {
      this.currentSession = readSessionFromStorage();
    }
    return this.currentSession;
  }

  getCurrentUser() {
    return normalizeStoredUser(this.getStoredSession());
  }

  saveSession(sessionPayload) {
    const next = {
      uid: sessionPayload.uid || '',
      email: String(sessionPayload.email || '').trim().toLowerCase(),
      name: sessionPayload.name || sessionPayload.displayName || 'Trader',
      avatarUrl: sessionPayload.avatarUrl || sessionPayload.photoURL || '',
      isGoogleLinked: Boolean(sessionPayload.isGoogleLinked),
      provider: sessionPayload.provider || (sessionPayload.isGoogleLinked ? 'google.com' : 'password'),
      authMode: sessionPayload.authMode || (sessionPayload.isGoogleLinked ? 'google' : 'password'),
      emailVerified: Boolean(sessionPayload.emailVerified),
      otpVerified: Boolean(sessionPayload.otpVerified),
      preferences: sessionPayload.preferences || DEFAULT_PREFERENCES,
      timestamp: sessionPayload.timestamp || Date.now(),
    };
    this.currentSession = next;
    writeSessionToStorage(next);
    this.notify();
    return normalizeStoredUser(next);
  }

  setAuthenticatedSession(googleUser, backendUser = null, idToken = '') {
    if (!googleUser?.email && !backendUser?.email) return null;
    if (idToken) {
      setStoredToken(idToken);
    }
    const email = String(backendUser?.email || googleUser?.email || '').trim().toLowerCase();
    const uid = backendUser?.uid || googleUser?.uid || googleUser?.sub || '';
    const name = backendUser?.displayName || googleUser?.name || email.split('@')[0];
    const avatarUrl = backendUser?.photoURL || googleUser?.photoURL || '';
    return this.saveSession({
      uid,
      email,
      name,
      avatarUrl,
      isGoogleLinked: true,
      provider: 'google.com',
      authMode: 'google',
      emailVerified: true,
      otpVerified: Boolean(backendUser?.otpVerified),
      preferences: backendUser?.preferences || DEFAULT_PREFERENCES,
      timestamp: Date.now(),
    });
  }

  logoutUser() {
    this.currentSession = null;
    writeSessionToStorage(null);
    setStoredToken('');
    this.notify();
  }

  async handleAuthChange(authUser, syncFn) {
    if (authUser && !authUser.isAnonymous) {
      const syncResult = await syncFn(authUser);
      const mergedUser = syncResult?.user || {};
      const isGoogleLinked = Boolean(
        authUser.providerData?.some((p) => p?.providerId === 'google.com') || mergedUser.authMode === 'google'
      );
      const isPasswordProvider = Boolean(
        authUser.providerData?.some((p) => p?.providerId === 'password')
      );

      // Keep unverified password-only accounts pending until verified
      if (isPasswordProvider && !authUser.emailVerified && !mergedUser.otpVerified) {
        return { pendingVerificationEmail: authUser.email || '', user: null };
      }

      const savedUser = this.saveSession({
        uid: authUser.uid,
        email: mergedUser.email || authUser.email,
        name: mergedUser.displayName || authUser.displayName || (authUser.email || '').split('@')[0],
        avatarUrl: mergedUser.photoURL || authUser.photoURL || '',
        isGoogleLinked,
        provider: isGoogleLinked ? 'google.com' : 'password',
        authMode: mergedUser.authMode || (isGoogleLinked ? 'google' : 'password'),
        emailVerified: Boolean(authUser.emailVerified || mergedUser.emailVerified),
        otpVerified: Boolean(mergedUser.otpVerified),
        preferences: mergedUser.preferences || DEFAULT_PREFERENCES,
        timestamp: Date.now(),
      });
      return { user: savedUser, pendingVerificationEmail: '' };
    }

    // Preserve GIS-only / token-based persistent session across page reloads when Firebase user is absent
    const storedSession = this.getStoredSession();
    const storedToken = getStoredToken();
    if (storedSession && storedToken) {
      try {
        const me = await pulseApi.getMe();
        if (me?.user?.email) {
          const refreshed = this.saveSession({
            uid: me.uid || me.user.uid || storedSession.uid,
            email: me.email || me.user.email,
            name: me.name || me.user.displayName || storedSession.name,
            avatarUrl: me.picture || me.user.photoURL || storedSession.avatarUrl,
            isGoogleLinked: Boolean(me.user.authMode === 'google' || storedSession.isGoogleLinked),
            provider: me.user.authMode === 'google' ? 'google.com' : storedSession.provider,
            authMode: me.user.authMode || storedSession.authMode,
            emailVerified: Boolean(me.user.emailVerified ?? storedSession.emailVerified),
            otpVerified: Boolean(me.user.otpVerified ?? storedSession.otpVerified),
            preferences: me.user.preferences || storedSession.preferences,
            timestamp: storedSession.timestamp,
          });
          return { user: refreshed, pendingVerificationEmail: '' };
        }
      } catch (err) {
        if (err?.status === 401) {
          this.logoutUser();
          return { user: null, pendingVerificationEmail: '' };
        }
      }
      return { user: normalizeStoredUser(storedSession), pendingVerificationEmail: '' };
    }

    if (storedToken) {
      try {
        const me = await pulseApi.getMe();
        if (me?.user?.email) {
          const restored = this.saveSession({
            uid: me.uid || me.user.uid || '',
            email: me.email || me.user.email,
            name: me.name || me.user.displayName || '',
            avatarUrl: me.picture || me.user.photoURL || '',
            isGoogleLinked: me.user.authMode === 'google',
            provider: me.user.authMode === 'google' ? 'google.com' : 'password',
            authMode: me.user.authMode || 'demo',
            emailVerified: Boolean(me.user.emailVerified),
            otpVerified: Boolean(me.user.otpVerified),
            preferences: me.user.preferences || DEFAULT_PREFERENCES,
            timestamp: Date.now(),
          });
          return { user: restored, pendingVerificationEmail: '' };
        }
      } catch {
        setStoredToken('');
      }
    }

    return { user: null, pendingVerificationEmail: '' };
  }
}

export const storeService = new StoreService();
