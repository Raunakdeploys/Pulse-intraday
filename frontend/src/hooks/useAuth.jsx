import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ensureFirebaseInitialized,
  getFirebaseClientDiagnostics,
  testFirestoreConnection,
} from '@/firebase/firebaseConfig';
import { pulseApi } from '@/lib/api';
import {
  consumePendingGoogleRedirect,
  refreshFirebaseVerificationStatus,
  signOutUser,
  subscribeToAuth,
  syncUserWithBackend,
} from '@/services/authService';
import { storeService } from '@/services/storeService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [user, setUser] = useState(() => storeService.getCurrentUser());
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [authError, setAuthError] = useState('');
  const [diagnostics, setDiagnostics] = useState(() => getFirebaseClientDiagnostics());

  const applyAuthenticatedUser = useCallback((nextUser) => {
    setUser(nextUser || null);
    if (nextUser) setPendingVerificationEmail('');
    setAuthError('');
  }, []);

  useEffect(() => {
    const unsubscribeStore = storeService.subscribe((nextUser) => {
      setUser(nextUser || null);
    });
    return unsubscribeStore;
  }, []);

  useEffect(() => {
    let active = true;
    ensureFirebaseInitialized()
      .then((resolvedDiag) => {
        if (active && resolvedDiag) {
          setDiagnostics((prev) => ({ ...prev, ...resolvedDiag }));
        }
        return testFirestoreConnection();
      })
      .catch(() => {});
    pulseApi
      .getAuthDiagnostics()
      .then((serverDiag) => {
        if (!active) return;
        setDiagnostics((prev) => ({ ...prev, server: serverDiag }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    let redirectHandled = false;

    async function initAuth() {
      const resolved = await ensureFirebaseInitialized();
      if (mounted && resolved) {
        setDiagnostics((prev) => ({ ...prev, ...resolved }));
      }
      try {
        const redirectOutcome = await consumePendingGoogleRedirect();
        if (mounted && redirectOutcome?.user) {
          redirectHandled = true;
          const saved = storeService.saveSession({
            uid: redirectOutcome.user.uid,
            email: redirectOutcome.user.email,
            name: redirectOutcome.user.displayName,
            avatarUrl: redirectOutcome.user.photoURL,
            isGoogleLinked: redirectOutcome.user.authMode === 'google',
            provider: redirectOutcome.user.authMode === 'google' ? 'google.com' : 'password',
            authMode: redirectOutcome.user.authMode,
            emailVerified: redirectOutcome.user.emailVerified,
            otpVerified: redirectOutcome.user.otpVerified,
            preferences: redirectOutcome.user.preferences,
            timestamp: Date.now(),
          });
          setPendingVerificationEmail('');
          setUser(saved);
        }
      } catch (err) {
        if (mounted) {
          setAuthError(err?.message || 'Google redirect sign-in failed.');
        }
      }

      const unsubscribe = subscribeToAuth(async (fbUser) => {
        if (!mounted) return;
        setFirebaseUser(fbUser || null);

        try {
          if (!fbUser && redirectHandled) return;
          const outcome = await storeService.handleAuthChange(fbUser, (u) => syncUserWithBackend(u));
          if (!mounted) return;
          setPendingVerificationEmail(outcome.pendingVerificationEmail || '');
          setUser(outcome.user || null);
        } catch (err) {
          if (mounted) {
            storeService.logoutUser();
            setUser(null);
            setAuthError(err?.message || 'Session could not be restored.');
          }
        } finally {
          if (mounted) setAuthReady(true);
        }
      });

      return unsubscribe;
    }

    let unsubFn = null;
    initAuth().then((unsub) => {
      if (typeof unsub === 'function') unsubFn = unsub;
    });

    return () => {
      mounted = false;
      if (typeof unsubFn === 'function') unsubFn();
    };
  }, []);

  const refreshVerification = useCallback(async () => {
    const res = await refreshFirebaseVerificationStatus();
    if (res?.user) {
      setPendingVerificationEmail('');
      setUser(res.user);
    }
    return res?.user || null;
  }, []);

  const setAuthenticatedSession = useCallback((googleUser, backendUser = null, idToken = '') => {
    const saved = storeService.setAuthenticatedSession(googleUser, backendUser, idToken);
    setPendingVerificationEmail('');
    setAuthError('');
    setUser(saved);
    return saved;
  }, []);

  const signOut = useCallback(async () => {
    await signOutUser();
    setFirebaseUser(null);
    setUser(null);
    setPendingVerificationEmail('');
    setAuthError('');
  }, []);

  const value = {
    authReady,
    loadingAuth: !authReady,
    isAuthenticated: Boolean(user),
    user,
    firebaseUser,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    authError,
    diagnostics,
    setUser: applyAuthenticatedUser,
    setAuthenticatedSession,
    refreshVerification,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
