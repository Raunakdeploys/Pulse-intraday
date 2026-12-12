import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestRegistrationOtp, verifyRegistrationOtp } from '@/services/authService';

function formatClock(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function OTPVerification({
  fullName,
  email,
  initialChallenge,
  onVerified,
  onChangeEmail,
}) {
  const [challengeId, setChallengeId] = useState(initialChallenge?.challengeId || '');
  const [challengeToken, setChallengeToken] = useState(initialChallenge?.challengeToken || '');
  const [expiresSeconds, setExpiresSeconds] = useState(initialChallenge?.expiresInSeconds || 300);
  const [resendCooldown, setResendCooldown] = useState(initialChallenge?.resendCooldownSeconds || 60);
  const [code, setCode] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState(initialChallenge?.maxAttempts || 5);
  const [inlineError, setInlineError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    setChallengeId(initialChallenge?.challengeId || '');
    setChallengeToken(initialChallenge?.challengeToken || '');
    setExpiresSeconds(initialChallenge?.expiresInSeconds || 300);
    setResendCooldown(initialChallenge?.resendCooldownSeconds || 60);
    setRemainingAttempts(initialChallenge?.maxAttempts || 5);
    setCode('');
    setInlineError('');
  }, [initialChallenge]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setExpiresSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCodeChange = (raw) => {
    const clean = String(raw || '').replace(/\D/g, '').slice(0, 6);
    setCode(clean);
    if (inlineError) setInlineError('');
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (verifying || resending) return;

    if (expiresSeconds <= 0) {
      const msg = 'Verification code expired. Request a new 6-digit code.';
      setInlineError(msg);
      toast.error(msg);
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      const msg = 'Enter the complete 6-digit verification code from your inbox.';
      setInlineError(msg);
      return;
    }

    setVerifying(true);
    setInlineError('');
    try {
      const res = await verifyRegistrationOtp({
        challengeId,
        challengeToken,
        email,
        code,
      });
      toast.success('Email verified. Now create a strong password.');
      onVerified?.({
        verificationToken: res.verificationToken,
        email: res.email || email,
        fullName: res.fullName || fullName,
      });
    } catch (err) {
      if (typeof err?.remainingAttempts === 'number') {
        setRemainingAttempts(err.remainingAttempts);
      }
      const msg = err?.message || 'Verification code could not be verified.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending || verifying) return;
    setResending(true);
    setInlineError('');
    try {
      const next = await requestRegistrationOtp({ fullName, email });
      setChallengeId(next.challengeId || '');
      setChallengeToken(next.challengeToken || '');
      setExpiresSeconds(next.expiresInSeconds || 300);
      setResendCooldown(next.resendCooldownSeconds || 60);
      setRemainingAttempts(next.maxAttempts || 5);
      setCode('');
      toast.success('A fresh 6-digit verification code was sent to your email.');
    } catch (err) {
      const msg = err?.message || 'Could not resend verification code.';
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  return (
    <form onSubmit={handleVerify} className="space-y-4">
      <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] p-4 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#6e6e73] flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#0071e3] shrink-0" />
            <span className="truncate">
              Code sent to <strong className="text-[#1d1d1f]">{email}</strong>
            </span>
          </span>
          <span
            className={`font-semibold tabular-nums shrink-0 ${
              expiresSeconds <= 45 ? 'text-[#dc2626]' : 'text-[#1d1d1f]'
            }`}
          >
            {formatClock(expiresSeconds)}
          </span>
        </div>
        <p className="text-[11px] text-[#6e6e73] leading-relaxed">
          Check your inbox (and spam folder) for the 6-digit code. Only the most recent code is active; up to{' '}
          <strong className="text-[#1d1d1f]">{remainingAttempts}</strong>{' '}
          {remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining.
        </p>
      </div>

      <div>
        <label htmlFor="pulse-otp-code" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
          6-digit verification code
        </label>
        <Input
          id="pulse-otp-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          autoFocus
          placeholder="000000"
          className="text-center text-lg font-semibold tracking-[0.35em] tabular-nums"
          value={code}
          onChange={(e) => handleCodeChange(e.target.value)}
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

      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={verifying || resending}>
        {verifying ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Verifying code...
          </>
        ) : (
          'Verify 6-digit code'
        )}
      </Button>

      <div className="flex items-center justify-between text-xs pt-1">
        <button
          type="button"
          onClick={onChangeEmail}
          disabled={verifying || resending}
          className="inline-flex items-center gap-1 text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer disabled:opacity-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Change email
        </button>

        <button
          type="button"
          disabled={resendCooldown > 0 || resending || verifying}
          onClick={handleResend}
          className="inline-flex items-center gap-1 text-[#0071e3] disabled:text-[#86868b] disabled:cursor-not-allowed cursor-pointer tabular-nums"
        >
          <RefreshCw className={`w-3 h-3 ${resending ? 'animate-spin' : ''}`} />
          {resending
            ? 'Sending...'
            : resendCooldown > 0
              ? `Resend in ${resendCooldown}s`
              : 'Resend code'}
        </button>
      </div>
    </form>
  );
}
