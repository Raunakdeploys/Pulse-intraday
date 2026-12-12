import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  ensureFirebaseInitialized,
  getFirebaseClientDiagnostics,
  testFirestoreConnection,
} from '@/firebase/firebaseConfig';
import { getStoredToken, pulseApi, setStoredToken } from '@/lib/api';
import {
  consumePendingGoogleRedirect,
  exchangeFirebaseUserSession,
  refreshFirebaseVerificationStatus,
  signOutAllSessions,
} from '@/services/authService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [user, setUser] = useState(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [authError, setAuthError] = useState('');
  const [diagnostics, setDiagnostics] = useState(() => getFirebaseClientDiagnostics());

  const applyAuthenticatedUser = useCallback((nextUser) => {
    setUser(nextUser || null);
    if (nextUser) setPendingVerificationEmail('');
    setAuthError('');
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
          setPendingVerificationEmail('');
          setUser(redirectOutcome.user);
        }
      } catch (err) {
        if (mounted) {
          setAuthError(err?.message || 'Google redirect sign-in failed.');
        }
      }

      if (!auth) {
        // Fallback check if Firebase isn't configured but an existing session token exists
        const token = getStoredToken();
        if (token) {
          try {
            const me = await pulseApi.getMe();
            if (mounted && me?.user) setUser(me.user);
          } catch {
            setStoredToken('');
          }
        }
        if (mounted) setAuthReady(true);
        return;
      }

      const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
        if (!mounted) return;
        setFirebaseUser(fbUser || null);

        if (!fbUser) {
          // Verify whether a non-Firebase backend session exists (e.g. test harness)
          const existingToken = getStoredToken();
          if (existingToken && !redirectHandled) {
            try {
              const me = await pulseApi.getMe();
              if (mounted && me?.user && me.user.authMode === 'demo') {
                setUser(me.user);
                setAuthReady(true);
                return;
              }
            } catch {
              setStoredToken('');
            }
          }
          if (mounted) {
            setStoredToken('');
            setUser(null);
            setPendingVerificationEmail('');
            setAuthReady(true);
          }
          return;
        }

        // Restore or exchange Firebase session silently across refreshes & serverless containers
        const existingToken = getStoredToken();
        if (existingToken) {
          try {
            const me = await pulseApi.getMe();
            if (mounted && me?.user && me.user.email === String(fbUser.email || '').toLowerCase()) {
              setPendingVerificationEmail('');
              setUser({
                ...me.user,
                uid: fbUser.uid,
                emailVerified: Boolean(fbUser.emailVerified),
                photoURL: fbUser.photoURL || me.user.photoURL || '',
              });
              setAuthReady(true);
              return;
            }
          } catch {
            // Re-mint backend session cleanly using Firebase ID token
          }
        }

        try {
          const exchanged = await exchangeFirebaseUserSession(fbUser);
          if (!mounted) return;
          const isPasswordProvider = fbUser.providerData?.some((p) => p?.providerId === 'password');
          if (isPasswordProvider && !fbUser.emailVerified && !exchanged?.user?.otpVerified) {
            setStoredToken('');
            setUser(null);
            setPendingVerificationEmail(fbUser.email || '');
          } else {
            setPendingVerificationEmail('');
            setUser(exchanged.user);
          }
        } catch (err) {
          if (mounted) {
            setStoredToken('');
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

  const signOut = useCallback(async () => {
    await signOutAllSessions();
    setFirebaseUser(null);
    setUser(null);
    setPendingVerificationEmail('');
    setAuthError('');
  }, []);

  const value = {
    authReady,
    isAuthenticated: Boolean(user),
    user,
    firebaseUser,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    authError,
    diagnostics,
    setUser: applyAuthenticatedUser,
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
