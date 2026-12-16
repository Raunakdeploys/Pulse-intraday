import { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { pulseApi, setStoredToken } from '@/lib/api';
import { startGoogleSignIn } from '@/lib/googleAuth';
import { cn } from '@/lib/utils';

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

export function AuthCardContent({ initialMode = 'signin', redirectPath = '/workspace/overview', onAuthenticated }) {
  const [mode, setMode] = useState(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [guestCode, setGuestCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setAuthError('');
  }, [initialMode]);

  const finishAuth = (sessionPayload, message, { persistToken = true } = {}) => {
    setStoredToken(sessionPayload.token, { persist: persistToken });
    toast.success(message);
    onAuthenticated?.(sessionPayload.user);
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setGoogleBusy(true);
    try {
      const targetPath =
        redirectPath ||
        (window.location.pathname.startsWith('/workspace') ? window.location.pathname : '/workspace/overview');
      const result = await startGoogleSignIn({ returnTo: targetPath });
      if (result?.redirecting) {
        return;
      }
      if (result?.session?.token && result?.session?.user) {
        finishAuth(result.session, `Signed in as ${result.session.user.displayName || result.session.user.email}.`);
      }
    } catch (err) {
      const msg = err?.message || 'Google Sign-In could not complete.';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleEmailSubmit = async (e) => {
    e?.preventDefault();
    setAuthError('');
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setAuthError('Enter your email address.');
      return;
    }
    if (password.length < 8) {
      setAuthError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const res =
        mode === 'signup'
          ? await pulseApi.registerAccount({
              email: cleanEmail,
              password,
              displayName: displayName.trim(),
            })
          : await pulseApi.loginAccount({
              email: cleanEmail,
              password,
            });
      finishAuth(
        res,
        mode === 'signup'
          ? 'Account created and saved to database.'
          : `Welcome back, ${res.user?.displayName || cleanEmail}.`
      );
    } catch (err) {
      const msg = err?.message || 'Authentication failed.';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleGuestSubmit = async (e) => {
    e?.preventDefault();
    setAuthError('');
    const code = guestCode.trim();
    if (!code) {
      setAuthError('Enter the guest access code.');
      return;
    }
    setBusy(true);
    try {
      const res = await pulseApi.enterGuestMode(code);
      finishAuth(
        res,
        'Guest Unlimited unlocked for this session (no progress saved on refresh).',
        { persistToken: false }
      );
    } catch (err) {
      const msg = err?.message || 'Invalid guest access code.';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const isDisabled = busy || googleBusy;

  return (
    <div className="space-y-5">
      {/* Segmented Sign in / Create account / Guest mode pill */}
      <div className="glass-pill-track grid grid-cols-3 rounded-full bg-[#e4e9f2]/65 border border-white/75 ring-1 ring-black/[0.05] p-1 gap-1">
        <button
          type="button"
          onClick={() => {
            setMode('signin');
            setAuthError('');
          }}
          className={cn(
            'glass-btn h-8.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border',
            mode === 'signin'
              ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
              : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
          )}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setAuthError('');
          }}
          className={cn(
            'glass-btn h-8.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border',
            mode === 'signup'
              ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
              : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
          )}
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('guest');
            setAuthError('');
          }}
          className={cn(
            'glass-btn h-8.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border',
            mode === 'guest'
              ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
              : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
          )}
        >
          Guest mode
        </button>
      </div>

      {mode === 'guest' ? (
        <form onSubmit={handleGuestSubmit} className="space-y-4">
          <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] px-3.5 py-3 text-xs text-[#4b5563] leading-relaxed">
            Enter the guest access code to experience full unlimited tools for this session.{' '}
            <strong className="text-[#1d1d1f]">No progress is saved</strong>—refreshing your browser logs you out immediately.
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#dc2626]" />
              <span className="leading-relaxed">{authError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Guest access code</label>
            <Input
              type="text"
              required
              autoComplete="off"
              placeholder="Enter guest code"
              value={guestCode}
              onChange={(e) => setGuestCode(e.target.value)}
            />
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={isDisabled}>
            <KeyRound className="w-3.5 h-3.5" />
            {busy ? 'Unlocking guest session…' : 'Enter Guest Mode'}
          </Button>

          <p className="text-[11px] text-[#86868b] text-center">
            Want your trades &amp; alerts saved? Switch back to Google or Email login anytime.
          </p>
        </form>
      ) : (
        <>
          {/* Real Google OAuth 2.0 Sign-In */}
          <Button
            type="button"
            variant="default"
            size="lg"
            className="w-full bg-white text-[#1d1d1f] border border-black/[0.14] hover:bg-[#f5f5f7] shadow-xs"
            disabled={isDisabled}
            onClick={handleGoogleSignIn}
          >
            <GoogleLogo />
            {googleBusy ? 'Connecting to Google…' : 'Continue with Google'}
          </Button>

          {authError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#dc2626]" />
              <span className="leading-relaxed">{authError}</span>
            </div>
          )}

          <div className="relative flex items-center py-0.5">
            <div className="grow border-t border-black/[0.08]" />
            <span className="px-3 text-[11px] font-medium text-[#86868b] uppercase tracking-wider">
              or with email
            </span>
            <div className="grow border-t border-black/[0.08]" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Full name</label>
                <Input
                  type="text"
                  placeholder="Aarav Mehta"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Email address</label>
              <Input
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Password</label>
              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder="Minimum 8 characters"
                  className="pr-10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#1d1d1f] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={isDisabled}>
              <Lock className="w-3.5 h-3.5" />
              {busy
                ? mode === 'signup'
                  ? 'Creating account…'
                  : 'Signing in…'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Sign in with email'}
            </Button>

            <p className="text-[11px] text-[#86868b] flex items-center justify-center gap-1.5 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />
              <span>Verified Google OAuth &amp; isolated user database ledger</span>
            </p>
          </form>
        </>
      )}
    </div>
  );
}

export function InlineWorkspaceGate({ onAuthenticated }) {
  return (
    <section id="workspace-gate" className="bg-transparent pb-16 sm:pb-24">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
        <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-5 sm:p-8 lg:p-12 shadow-[0_4px_24px_rgba(15,23,42,0.06)] grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-center">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
              Personal NSE Trading Desk
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1]">
              Step inside your <span className="brand-wordmark">pulse intraday</span> desk.
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-[#6e6e73] max-w-lg">
              Sign in with your Google Account to store your personal NSE trade ledger, custom price alerts, preferences, and AI stock audits in your private workspace.
            </p>
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-4 border-t border-black/[0.06] tabular-nums">
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">Journal</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Log, edit &amp; delete</p>
              </div>
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">NSE Live</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Real stock quotes</p>
              </div>
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">Google Sync</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Saved per account</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="mx-auto max-w-md rounded-3xl border border-black/[0.06] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(0,0,0,0.04)]">
              <AuthCardContent initialMode="signin" onAuthenticated={onAuthenticated} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function AuthModal({ open, initialMode, redirectLabel, redirectPath, onClose, onAuthenticated }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        initialMode === 'signup'
          ? 'Create pulse intraday account'
          : initialMode === 'guest'
            ? 'Guest Unlimited Session'
            : 'Sign in to pulse intraday'
      }
      subtitle={
        redirectLabel
          ? `Sign in or enter Guest Mode to open the ${redirectLabel} directly.`
          : 'Sign in with Google/email to save progress, or enter Guest Mode for a temporary session.'
      }
      maxWidth="max-w-md"
    >
      <AuthCardContent
        initialMode={initialMode}
        redirectPath={redirectPath}
        onAuthenticated={(user) => {
          onAuthenticated?.(user);
          onClose?.();
        }}
      />
    </Modal>
  );
}
