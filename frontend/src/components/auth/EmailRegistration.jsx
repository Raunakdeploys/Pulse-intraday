import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Circle, Eye, EyeOff, KeyRound, Loader2, MailCheck, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { OTPVerification } from '@/components/auth/OTPVerification';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  completeEmailOtpRegistration,
  completeFirebaseEmailVerification,
  requestRegistrationOtp,
  resendFirebaseVerificationLink,
  startFirebaseEmailLinkRegistration,
  validateEmailFormat,
  validatePasswordPolicy,
} from '@/services/authService';

const PASSWORD_RULES = [
  { key: 'minLength', label: 'At least 6 characters' },
  { key: 'uppercase', label: 'One uppercase letter (A-Z)' },
  { key: 'lowercase', label: 'One lowercase letter (a-z)' },
  { key: 'number', label: 'One number (0-9)' },
  { key: 'special', label: 'One special character (!@#$...)' },
];

function PasswordRulesBox({ policy }) {
  const strengthLabel =
    policy.passedCount <= 2 ? 'Weak' : policy.passedCount <= 4 ? 'Fair' : 'Strong';
  const strengthColor =
    policy.passedCount <= 2
      ? 'bg-[#dc2626]'
      : policy.passedCount <= 4
        ? 'bg-[#f59e0b]'
        : 'bg-[#16a34a]';

  return (
    <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#6e6e73] font-medium">Password strength</span>
        <span className="font-semibold text-[#1d1d1f]">{strengthLabel}</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-black/[0.08] overflow-hidden">
        <div
          className={`h-full transition-all duration-200 ${strengthColor}`}
          style={{ width: `${(policy.passedCount / policy.totalCount) * 100}%` }}
        />
      </div>
      <ul className="grid grid-cols-1 gap-1 pt-1">
        {PASSWORD_RULES.map((rule) => {
          const passed = Boolean(policy.checks[rule.key]);
          return (
            <li
              key={rule.key}
              className={`flex items-center gap-1.5 text-[11px] ${
                passed ? 'text-[#15803d]' : 'text-[#6e6e73]'
              }`}
            >
              {passed ? (
                <Check className="w-3.5 h-3.5 text-[#16a34a] shrink-0" />
              ) : (
                <Circle className="w-3 h-3 text-[#86868b] shrink-0" />
              )}
              <span>{rule.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function EmailRegistration({ otpConfigured = true, onAuthenticated, onSwitchToSignIn }) {
  // Mode A (otpConfigured = true): 'details' -> 'otp' -> 'password'
  // Mode B (otpConfigured = false): 'firebase_details' -> 'firebase_link_wait' (zero SMTP/Resend env vars required!)
  const [step, setStep] = useState(otpConfigured ? 'details' : 'firebase_details');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [challengeData, setChallengeData] = useState(null);
  const [verificationToken, setVerificationToken] = useState('');

  useEffect(() => {
    if (challengeData || verificationToken) return;
    if (!otpConfigured && step === 'details') {
      setStep('firebase_details');
    } else if (otpConfigured && step === 'firebase_details') {
      setStep('details');
    }
  }, [otpConfigured, step, challengeData, verificationToken]);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState(null);

  const policy = useMemo(() => validatePasswordPolicy(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  // Step 1 for 6-digit OTP mode
  const handleStep1OtpSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setInlineError(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      setInlineError({ message: 'Enter your full name (at least 2 characters).' });
      return;
    }
    if (!validateEmailFormat(cleanEmail)) {
      setInlineError({ message: 'Enter a valid email address.' });
      return;
    }

    setBusy(true);
    try {
      const res = await requestRegistrationOtp({
        fullName: cleanName,
        email: cleanEmail,
      });
      setEmail(res.email || cleanEmail);
      setChallengeData(res);
      setStep('otp');
      toast.success('6-digit OTP sent to your email. Check Gmail.');
    } catch (err) {
      // If server reports SMTP/Resend isn't set, seamlessly switch to built-in Firebase email link verification
      if (err?.code === 'EMAIL_PROVIDER_NOT_CONFIGURED') {
        setStep('firebase_details');
        toast.info('Switching to built-in Firebase email link verification.');
        return;
      }
      const msg = err?.message || 'Could not send verification code.';
      setInlineError({ code: err?.code || 'OTP_SEND_ERROR', message: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleOtpVerified = (verifiedPayload) => {
    setVerificationToken(verifiedPayload.verificationToken);
    if (verifiedPayload.email) setEmail(verifiedPayload.email);
    setInlineError(null);
    setStep('password');
  };

  const handleCompleteOtpRegistration = async (e) => {
    e.preventDefault();
    if (busy) return;
    setInlineError(null);

    if (!policy.valid) {
      setInlineError({
        message: 'Complete all 5 password strength requirements before creating your account.',
      });
      return;
    }
    if (!passwordsMatch) {
      setInlineError({ message: 'Passwords do not match.' });
      return;
    }

    setBusy(true);
    try {
      const result = await completeEmailOtpRegistration({
        fullName: fullName.trim(),
        email,
        password,
        verificationToken,
      });
      toast.success('Account created and email OTP verified.');
      onAuthenticated?.(result.user);
    } catch (err) {
      const msg = err?.message || 'Account creation failed.';
      setInlineError({ code: err?.code || 'REGISTER_ERROR', message: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // Mode B: Built-in Google Firebase email verification (no Gmail App Password or Resend key needed)
  const handleStartFirebaseLinkSignup = async (e) => {
    e.preventDefault();
    if (busy) return;
    setInlineError(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2) {
      setInlineError({ message: 'Enter your full name (at least 2 characters).' });
      return;
    }
    if (!validateEmailFormat(cleanEmail)) {
      setInlineError({ message: 'Enter a valid email address.' });
      return;
    }
    if (!policy.valid) {
      setInlineError({ message: 'Complete all 5 password strength requirements.' });
      return;
    }
    if (!passwordsMatch) {
      setInlineError({ message: 'Passwords do not match.' });
      return;
    }

    setBusy(true);
    try {
      await startFirebaseEmailLinkRegistration({
        fullName: cleanName,
        email: cleanEmail,
        password,
      });
      setEmail(cleanEmail);
      setStep('firebase_link_wait');
      toast.success(`Verification email sent to ${cleanEmail}. Check Gmail (or spam) and click the link.`);
    } catch (err) {
      const msg = err?.message || 'Account creation failed.';
      setInlineError({ code: err?.code || 'REGISTER_ERROR', message: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmFirebaseLink = async () => {
    if (busy) return;
    setBusy(true);
    setInlineError(null);
    try {
      const res = await completeFirebaseEmailVerification();
      if (!res?.verified) {
        const msg = 'Email verification is still pending. Open Gmail, click the verification link from Firebase, then tap again.';
        setInlineError({ message: msg });
        toast.info(msg);
        return;
      }
      toast.success('Email verified. Welcome to pulse intraday.');
      onAuthenticated?.(res.user);
    } catch (err) {
      const msg = err?.message || 'Could not confirm verification.';
      setInlineError({ message: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleResendFirebaseLink = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await resendFirebaseVerificationLink();
      toast.success(`Verification link re-sent to ${email}.`);
    } catch (err) {
      toast.error(err?.message || 'Wait a moment before requesting another email.');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'firebase_details' || step === 'firebase_link_wait') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-medium">
          <div
            className={`rounded-xl px-2.5 py-1.5 text-center border ${
              step === 'firebase_details'
                ? 'bg-[#0071e3]/10 border-[#0071e3]/30 text-[#0071e3] font-semibold'
                : 'bg-[#16a34a]/10 border-[#16a34a]/25 text-[#15803d]'
            }`}
          >
            1. Account &amp; Password
          </div>
          <div
            className={`rounded-xl px-2.5 py-1.5 text-center border ${
              step === 'firebase_link_wait'
                ? 'bg-[#0071e3]/10 border-[#0071e3]/30 text-[#0071e3] font-semibold'
                : 'bg-[#f5f5f7] border-black/[0.05] text-[#86868b]'
            }`}
          >
            2. Verify in Gmail
          </div>
        </div>

        {step === 'firebase_details' ? (
          <form onSubmit={handleStartFirebaseLinkSignup} className="space-y-3.5">
            <div>
              <label htmlFor="fb-reg-name" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
                Full name
              </label>
              <Input
                id="fb-reg-name"
                type="text"
                required
                autoComplete="name"
                placeholder="Aarav Mehta"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
              />
            </div>

            <div>
              <label htmlFor="fb-reg-email" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
                Email address
              </label>
              <Input
                id="fb-reg-email"
                type="email"
                required
                autoComplete="email"
                placeholder="trader@gmail.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
              />
            </div>

            <div>
              <label htmlFor="fb-reg-pw" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
                Create password
              </label>
              <div className="relative">
                <Input
                  id="fb-reg-pw"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Strong password (min 6 chars)"
                  className="pr-10"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (inlineError) setInlineError(null);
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

            <PasswordRulesBox policy={policy} />

            <div>
              <label htmlFor="fb-reg-confirm" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
                Confirm password
              </label>
              <div className="relative">
                <Input
                  id="fb-reg-confirm"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  className="pr-10"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (inlineError) setInlineError(null);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#1d1d1f] cursor-pointer"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {inlineError && (
              <div
                role="alert"
                className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3.5 py-2.5 text-xs text-[#991b1b] space-y-1.5"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
                  <span>{inlineError.message}</span>
                </div>
                {(inlineError.code === 'EMAIL_EXISTS' || inlineError.code === 'EMAIL_ALREADY_REGISTERED') && onSwitchToSignIn && (
                  <button
                    type="button"
                    onClick={() => onSwitchToSignIn(email.trim())}
                    className="font-semibold text-[#0071e3] hover:underline cursor-pointer"
                  >
                    Sign in with this email instead
                  </button>
                )}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={busy || !policy.valid || !passwordsMatch}
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Sending Gmail verification...
                </>
              ) : (
                'Create account & verify email'
              )}
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#eff6ff] border border-[#0071e3]/20 p-4 space-y-2 text-xs text-[#1e3a8a]">
              <div className="flex items-center gap-2 font-semibold">
                <MailCheck className="w-4 h-4 text-[#0071e3] shrink-0" />
                <span>Verify your email in Gmail</span>
              </div>
              <p className="leading-relaxed">
                Google Firebase sent a verification link to <strong>{email}</strong>. Open your Gmail inbox (check Spam/Promotions too), click the verification link, then click below to enter your workspace.
              </p>
            </div>

            {inlineError && (
              <div
                role="alert"
                className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3 py-2 text-xs text-[#991b1b] flex items-start gap-2"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
                <span>{inlineError.message}</span>
              </div>
            )}

            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={busy}
              onClick={handleConfirmFirebaseLink}
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Checking verification...
                </>
              ) : (
                "I've verified my email — Open workspace"
              )}
            </Button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleResendFirebaseLink}
                className="inline-flex items-center gap-1 text-[#0071e3] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Resend verification email
              </button>
              {onSwitchToSignIn && (
                <button
                  type="button"
                  onClick={() => onSwitchToSignIn(email)}
                  className="text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
                >
                  Back to sign in
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact 3-Step Indicator for 6-digit OTP Mode */}
      <div className="grid grid-cols-3 gap-1.5 text-[11px] font-medium">
        {[
          { id: 'details', label: '1. Email' },
          { id: 'otp', label: '2. 6-Digit OTP' },
          { id: 'password', label: '3. Password' },
        ].map((item, idx) => {
          const stepIndex = step === 'details' ? 0 : step === 'otp' ? 1 : 2;
          const active = idx === stepIndex;
          const done = idx < stepIndex;
          return (
            <div
              key={item.id}
              className={`rounded-xl px-2.5 py-1.5 text-center border transition-colors ${
                active
                  ? 'bg-[#0071e3]/10 border-[#0071e3]/30 text-[#0071e3] font-semibold'
                  : done
                    ? 'bg-[#16a34a]/10 border-[#16a34a]/25 text-[#15803d]'
                    : 'bg-[#f5f5f7] border-black/[0.05] text-[#86868b]'
              }`}
            >
              {item.label}
            </div>
          );
        })}
      </div>

      {step === 'details' && (
        <form onSubmit={handleStep1OtpSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="reg-full-name" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              Full name
            </label>
            <Input
              id="reg-full-name"
              type="text"
              required
              autoComplete="name"
              placeholder="Aarav Mehta"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (inlineError) setInlineError(null);
              }}
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              Email address
            </label>
            <Input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              placeholder="trader@gmail.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (inlineError) setInlineError(null);
              }}
            />
          </div>

          {inlineError && (
            <div
              role="alert"
              className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3.5 py-2.5 text-xs text-[#991b1b] space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
                <span>{inlineError.message}</span>
              </div>
              {(inlineError.code === 'EMAIL_EXISTS' || inlineError.code === 'EMAIL_ALREADY_REGISTERED') && onSwitchToSignIn && (
                <button
                  type="button"
                  onClick={() => onSwitchToSignIn(email.trim())}
                  className="font-semibold text-[#0071e3] hover:underline cursor-pointer"
                >
                  Sign in with this email instead
                </button>
              )}
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Sending 6-digit OTP...
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                Send 6-digit verification code
              </>
            )}
          </Button>
        </form>
      )}

      {step === 'otp' && (
        <OTPVerification
          fullName={fullName.trim()}
          email={email}
          initialChallenge={challengeData}
          onVerified={handleOtpVerified}
          onChangeEmail={() => {
            setStep('details');
            setInlineError(null);
          }}
        />
      )}

      {step === 'password' && (
        <form onSubmit={handleCompleteOtpRegistration} className="space-y-3.5">
          <div className="rounded-xl bg-[#16a34a]/10 border border-[#16a34a]/25 px-3.5 py-2.5 text-xs text-[#15803d] flex items-center gap-2">
            <MailCheck className="w-4 h-4 shrink-0" />
            <span className="truncate">
              OTP verified for <strong>{email}</strong>
            </span>
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              Create password
            </label>
            <div className="relative">
              <Input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Strong password (min 6 chars)"
                className="pr-10"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (inlineError) setInlineError(null);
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

          <PasswordRulesBox policy={policy} />

          <div>
            <label htmlFor="reg-confirm-password" className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              Confirm password
            </label>
            <div className="relative">
              <Input
                id="reg-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Re-enter password"
                className="pr-10"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#1d1d1f] cursor-pointer"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {inlineError && (
            <div
              role="alert"
              className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3 py-2 text-xs text-[#991b1b] flex items-start gap-2"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
              <span>{inlineError.message}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={busy || !policy.valid || !passwordsMatch}
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Creating verified account...
              </>
            ) : (
              'Create account & open workspace'
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
