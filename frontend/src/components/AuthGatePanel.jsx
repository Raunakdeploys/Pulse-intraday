import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { pulseApi, setStoredToken } from '@/lib/api';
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

function formatClock(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function AuthCardContent({ initialMode = 'signin', onAuthenticated }) {
  const [mode, setMode] = useState(initialMode);
  const [step, setStep] = useState('credentials'); // 'credentials' | 'otp'
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [challengeId, setChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sandboxHint, setSandboxHint] = useState('');
  const [expiresSeconds, setExpiresSeconds] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (step !== 'otp') return undefined;
    const timer = window.setInterval(() => {
      setExpiresSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  const finishAuth = (sessionPayload, message) => {
    setStoredToken(sessionPayload.token);
    toast.success(message);
    onAuthenticated?.(sessionPayload.user);
  };

  const handleDemoLogin = async () => {
    setBusy(true);
    try {
      const res = await pulseApi.demoLogin();
      finishAuth(res, 'Demo Trader workspace ready.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setBusy(true);
    try {
      const res = await pulseApi.googleDemoLogin();
      finishAuth(res, 'Signed in with Google workspace demo.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (e) => {
    e?.preventDefault();
    if (!email.trim()) {
      toast.error('Enter your email address.');
      return;
    }
    if (password.length < 4) {
      toast.error('Enter a passphrase of at least 4 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await pulseApi.requestOtp({ email: email.trim(), mode });
      setChallengeId(res.challengeId);
      setSandboxHint(res.sandboxPreviewCode || '');
      setOtpCode(res.sandboxPreviewCode || '');
      setExpiresSeconds(300);
      setResendCooldown(res.cooldownSeconds || 60);
      setStep('otp');
      toast.success('6-digit verification code issued.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e?.preventDefault();
    if (expiresSeconds <= 0) {
      toast.error('Code expired. Request a fresh 6-digit code.');
      return;
    }
    setBusy(true);
    try {
      const res = await pulseApi.verifyOtp({
        challengeId,
        email: email.trim(),
        code: otpCode.trim(),
        displayName: displayName.trim(),
      });
      finishAuth(res, 'Email verified. Welcome to pulse intraday.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Segmented Sign in / Sign up pill */}
      <div className="glass-pill-track grid grid-cols-2 rounded-full bg-[#e4e9f2]/65 border border-white/75 ring-1 ring-black/[0.05] p-1 gap-1">
        <button
          type="button"
          onClick={() => {
            setMode('signin');
            setStep('credentials');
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
            setStep('credentials');
          }}
          className={cn(
            'glass-btn h-8.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border',
            mode === 'signup'
              ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
              : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
          )}
        >
          Sign up
        </button>
      </div>

      {/* Instant one-click demo access */}
      <Button
        type="button"
        variant="primary"
        size="lg"
        className="w-full"
        disabled={busy}
        onClick={handleDemoLogin}
      >
        <Sparkles className="w-4 h-4" />
        Continue as Demo Trader (Instant Access)
      </Button>

      <Button
        type="button"
        variant="outline"
        size="default"
        className="w-full"
        disabled={busy}
        onClick={handleGoogleLogin}
      >
        <GoogleLogo />
        Continue with Google
      </Button>

      <div className="relative flex items-center py-1">
        <div className="grow border-t border-black/[0.08]" />
        <span className="px-3 text-[11px] font-medium text-[#86868b] uppercase tracking-wider">
          or verify with email OTP
        </span>
        <div className="grow border-t border-black/[0.08]" />
      </div>

      {step === 'credentials' ? (
        <form onSubmit={handleRequestOtp} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Trader name</label>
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
              placeholder="desk@pulseintraday.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Passphrase</label>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Minimum 4 characters"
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

          <Button type="submit" variant="default" className="w-full" disabled={busy}>
            <KeyRound className="w-4 h-4" />
            {mode === 'signup' ? 'Send 6-digit verification code' : 'Continue with 6-digit OTP'}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="text-[#6e6e73] flex items-center gap-1.5 min-w-0">
                <ShieldCheck className="w-4 h-4 text-[#0071e3] shrink-0" />
                <span className="truncate">
                  Code sent to <strong className="text-[#1d1d1f]">{email}</strong>
                </span>
              </span>
              <span className="font-semibold text-[#1d1d1f] tabular-nums">
                {formatClock(expiresSeconds)}
              </span>
            </div>
            {sandboxHint && (
              <p className="text-[11px] text-[#6e6e73] tabular-nums">
                Sandbox verification code: <strong className="text-[#0071e3]">{sandboxHint}</strong>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              6-digit verification code
            </label>
            <Input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              placeholder="000000"
              className="text-center text-lg font-semibold tracking-[0.35em] tabular-nums"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            Verify & open workspace
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setStep('credentials')}
              className="text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={resendCooldown > 0 || busy}
              onClick={handleRequestOtp}
              className="text-[#0071e3] disabled:text-[#86868b] disabled:cursor-not-allowed cursor-pointer tabular-nums"
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
            </button>
          </div>
        </form>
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
              Free Educational Workspace
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1]">
              Step inside the <span className="brand-wordmark">pulse intraday</span> desk.
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-[#6e6e73] max-w-lg">
              No brokerage account or real money needed. Open the interactive demo in one click to log trades, set NSE alerts, export backups, and test AI stock audits.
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
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">1-Click</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Demo &amp; CSV/JSON</p>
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

export function AuthModal({ open, initialMode, redirectLabel, onClose, onAuthenticated }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialMode === 'signup' ? 'Create pulse intraday access' : 'Sign in to pulse intraday'}
      subtitle={
        redirectLabel
          ? `Sign in or tap Demo Trader to open the ${redirectLabel} directly.`
          : 'Use one-click Demo Trader access or verify via email 6-digit OTP.'
      }
      maxWidth="max-w-md"
    >
      <AuthCardContent
        initialMode={initialMode}
        onAuthenticated={(user) => {
          onAuthenticated?.(user);
          onClose?.();
        }}
      />
    </Modal>
  );
}
