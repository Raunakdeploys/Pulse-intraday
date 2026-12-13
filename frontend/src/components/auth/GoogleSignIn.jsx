import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  renderGoogleSignInButton,
  signInWithGoogle,
  triggerGoogleRedirectSignIn,
} from '@/services/authService';
import { storeService } from '@/services/storeService';

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.02v3.14C3.03 21.15 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.02 14.03c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.21H1.02A11.98 11.98 0 0 0 0 11.69c0 1.93.46 3.76 1.02 5.48l4-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.03 2.85 1.02 6.21l4 3.14C6 6.94 8.75 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function GoogleSignIn({ disabled = false, onBusyChange, onAuthenticated }) {
  const googleBtnContainerRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [gisRendered, setGisRendered] = useState(false);
  const [inlineError, setInlineError] = useState(null);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  const setBusyState = (val) => {
    setLoading(val);
    onBusyChange?.(val);
  };

  const finalizeGoogleAuthResult = (result) => {
    if (!result) return;
    if (result.googleUser) {
      const savedUser = storeService.setAuthenticatedSession(
        result.googleUser,
        result.user,
        result.idToken
      );
      toast.success('Signed in with Google.');
      onAuthenticated?.(savedUser || result.user);
      return;
    }
    if (result.user) {
      const savedUser = storeService.saveSession({
        uid: result.user.uid,
        email: result.user.email,
        name: result.user.displayName,
        avatarUrl: result.user.photoURL,
        isGoogleLinked: true,
        provider: 'google.com',
        authMode: 'google',
        emailVerified: true,
        otpVerified: result.user.otpVerified,
        preferences: result.user.preferences,
        timestamp: Date.now(),
      });
      toast.success('Signed in with Google.');
      onAuthenticated?.(savedUser || result.user);
    }
  };

  useEffect(() => {
    let active = true;
    if (!googleBtnContainerRef.current) return undefined;

    renderGoogleSignInButton(
      googleBtnContainerRef.current,
      (res) => {
        if (!active) return;
        setBusyState(false);
        setInlineError(null);
        finalizeGoogleAuthResult(res);
      },
      (err) => {
        if (!active) return;
        setBusyState(false);
        const msg = err?.message || 'Google sign-in could not be completed.';
        setInlineError({ code: err?.code || 'GOOGLE_GIS_ERROR', message: msg });
        toast.error(msg);
      },
      () => {
        if (!active) return;
        setInlineError(null);
        setBusyState(true);
      }
    )
      .then((status) => {
        if (active && status?.rendered) {
          setGisRendered(true);
        }
      })
      .catch(() => {
        if (active) setGisRendered(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    if (loading || disabled) return;
    setInlineError(null);
    setShowRedirectFallback(false);
    setBusyState(true);

    try {
      const result = await signInWithGoogle();
      if (result?.errorCode === 'user_cancelled') {
        // Silent cancellation: user closed the popup intentionally
        return;
      }
      if (result?.redirected) {
        toast.info('Redirecting to Google Sign-In...');
        return;
      }
      if (result?.user || result?.googleUser) {
        finalizeGoogleAuthResult(result);
      }
    } catch (err) {
      const msg = err?.message || 'Google sign-in could not be completed.';
      setInlineError({ code: err?.code || 'GOOGLE_ERROR', message: msg });
      if (err?.code === 'POPUP_CANCELLED' || err?.code === 'POPUP_BLOCKED') {
        setShowRedirectFallback(true);
      }
      if (err?.code !== 'POPUP_CANCELLED') {
        toast.error(msg);
      }
    } finally {
      setBusyState(false);
    }
  };

  const handleRedirectFallback = async () => {
    if (loading || disabled) return;
    setInlineError(null);
    setBusyState(true);
    try {
      await triggerGoogleRedirectSignIn();
    } catch (err) {
      setBusyState(false);
      toast.error(err?.message || 'Google redirect failed.');
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Official Google Identity Services (GIS) rendered button */}
      <div
        ref={googleBtnContainerRef}
        className={
          gisRendered
            ? 'flex justify-center min-h-[42px] overflow-hidden rounded-xl'
            : 'h-0 overflow-hidden opacity-0 pointer-events-none'
        }
        aria-label="Official Google Sign-In button"
      />

      {/* Firebase Google Popup Sign-In button (silent cancel & redirect fallback) */}
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full"
        disabled={disabled || loading}
        onClick={handleGoogleSignIn}
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleLogo />}
        <span>{loading ? 'Connecting to Google...' : 'Continue with Google'}</span>
      </Button>

      {inlineError && (
        <div
          role="alert"
          className="rounded-2xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3.5 py-2.5 text-xs text-[#991b1b] space-y-1.5"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
            <p className="leading-relaxed">{inlineError.message}</p>
          </div>
          {showRedirectFallback && (
            <button
              type="button"
              disabled={loading}
              onClick={handleRedirectFallback}
              className="inline-flex items-center gap-1 font-medium text-[#0071e3] hover:underline cursor-pointer"
            >
              Try full-page Google redirect instead
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
