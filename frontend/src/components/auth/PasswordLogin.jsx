import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { sendPasswordReset, signInWithEmailPassword, validateEmailFormat } from '@/services/authService';

export function PasswordLogin({ prefillEmail = '', onAuthenticated }) {
  const { setPendingVerificationEmail } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [email, setEmail] = useState(prefillEmail || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [resetSentMessage, setResetSentMessage] = useState('');

  useEffect(() => {
    if (prefillEmail) setEmail(prefillEmail);
  }, [prefillEmail]);

  const handleSignIn = async (e) => {
    e.preventDefault();
    if (busy) return;
    setInlineError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      setInlineError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setInlineError('Enter your password.');
      return;
    }

    setBusy(true);
    try {
      const result = await signInWithEmailPassword({
        email: cleanEmail,
        password,
      });
      if (result?.verificationPending) {
        setPendingVerificationEmail?.(result.email || cleanEmail);
        toast.info(`Please verify ${result.email || cleanEmail} via the Gmail link before signing in.`);
        return;
      }
      toast.success('Welcome back to pulse intraday.');
      onAuthenticated?.(result.user);
    } catch (err) {
      const msg = err?.message || 'Invalid email or password.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (busy) return;
    setInlineError('');
    setResetSentMessage('');

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      setInlineError('Enter a valid email address first.');
      return;
    }

    setBusy(true);
    try {
      await sendPasswordReset(cleanEmail);
      const msg = `If an account exists for ${cleanEmail}, a password reset link has been dispatched.`;
      setResetSentMessage(msg);
      toast.success('Password reset instructions sent.');
    } catch (err) {
      const msg = err?.message || 'Could not send reset email.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'forgot') {
    return (
      <form onSubmit={handleForgotPassword} className="space-y-3.5">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#1d1d1f]">Reset your password</h3>
          <p className="text-xs text-[#6e6e73] leading-relaxed">
            Enter the email registered with your account. We will send a Firebase password reset link.
          </p>
        </div>

        <div>
          <label htmlFor="reset-email" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
            Email address
          </label>
          <Input
            id="reset-email"
            type="email"
            required
            autoComplete="email"
            placeholder="trader@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (inlineError) setInlineError('');
            }}
          />
        </div>

        {inlineError && (
          <div
            role="alert"
            className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3 py-2 text-xs text-[#991b1b] flex items-start gap-2"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
            <span>{inlineError}</span>
          </div>
        )}

        {resetSentMessage && (
          <div className="rounded-xl border border-[#16a34a]/25 bg-[#16a34a]/10 px-3 py-2 text-xs text-[#15803d] flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{resetSentMessage}</span>
          </div>
        )}

        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
          {busy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Sending reset link...
            </>
          ) : (
            'Send password reset link'
          )}
        </Button>

        <button
          type="button"
          onClick={() => {
            setMode('login');
            setInlineError('');
            setResetSentMessage('');
          }}
          className="inline-flex items-center gap-1 text-xs text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to sign in
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSignIn} className="space-y-3.5">
      <div>
        <label htmlFor="login-email" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
          Email address
        </label>
        <Input
          id="login-email"
          type="email"
          required
          autoComplete="email"
          placeholder="trader@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (inlineError) setInlineError('');
          }}
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label htmlFor="login-password" className="block text-xs font-medium text-[#6e6e73]">
            Password
          </label>
          <button
            type="button"
            onClick={() => {
              setMode('forgot');
              setInlineError('');
            }}
            className="text-[11px] font-medium text-[#0071e3] hover:underline cursor-pointer"
          >
            Forgot password?
          </button>
        </div>
        <div className="relative">
          <Input
            id="login-password"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="current-password"
            placeholder="Enter your password"
            className="pr-10"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (inlineError) setInlineError('');
            }}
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

      {inlineError && (
        <div
          role="alert"
          className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3 py-2 text-xs text-[#991b1b] flex items-start gap-2"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
          <span>{inlineError}</span>
        </div>
      )}

      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
        {busy ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Signing in...
          </>
        ) : (
          <>
            <LogIn className="w-4 h-4" />
            Sign in with Email
          </>
        )}
      </Button>
    </form>
  );
}
