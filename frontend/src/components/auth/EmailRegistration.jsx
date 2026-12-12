import { useMemo, useState } from 'react';
import { AlertCircle, Check, Circle, Eye, EyeOff, KeyRound, Loader2, MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { OTPVerification } from '@/components/auth/OTPVerification';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  completeEmailOtpRegistration,
  requestRegistrationOtp,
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

export function EmailRegistration({ onAuthenticated, onSwitchToSignIn }) {
  const [step, setStep] = useState('details'); // 'details' | 'otp' | 'password'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [challengeData, setChallengeData] = useState(null);
  const [verificationToken, setVerificationToken] = useState('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState(null);

  const policy = useMemo(() => validatePasswordPolicy(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const strengthLabel =
    policy.passedCount <= 2 ? 'Weak' : policy.passedCount <= 4 ? 'Fair' : 'Strong';
  const strengthColor =
    policy.passedCount <= 2
      ? 'bg-[#dc2626]'
      : policy.passedCount <= 4
        ? 'bg-[#f59e0b]'
        : 'bg-[#16a34a]';

  const handleStep1Submit = async (e) => {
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
      toast.success('Verification code sent. Check your inbox.');
    } catch (err) {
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

  const handleCompleteRegistration = async (e) => {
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

  return (
    <div className="space-y-4">
      {/* Compact 3-Step Indicator */}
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
        <form onSubmit={handleStep1Submit} className="space-y-3.5">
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
              placeholder="trader@example.com"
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
              {inlineError.code === 'EMAIL_EXISTS' && onSwitchToSignIn && (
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
        <form onSubmit={handleCompleteRegistration} className="space-y-3.5">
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

          {/* Live strength bar + requirements */}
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
