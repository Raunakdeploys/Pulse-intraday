import { useEffect, useState } from 'react';
import { Info, Loader2, MailCheck, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { EmailRegistration } from '@/components/auth/EmailRegistration';
import { GoogleSignIn } from '@/components/auth/GoogleSignIn';
import { PasswordLogin } from '@/components/auth/PasswordLogin';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/hooks/useAuth';
import {
  completeFirebaseEmailVerification,
  resendFirebaseVerificationLink,
} from '@/services/authService';
import { cn } from '@/lib/utils';

export function AuthCardContent({ initialMode = 'signin', onAuthenticated }) {
  const { authReady, diagnostics, pendingVerificationEmail, setUser, signOut } = useAuth();
  const [mode, setMode] = useState(initialMode === 'signup' ? 'signup' : 'signin');
  const [prefillEmail, setPrefillEmail] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode === 'signup' ? 'signup' : 'signin');
  }, [initialMode]);

  const handleComplete = (loggedInUser) => {
    if (loggedInUser) {
      setUser(loggedInUser);
      onAuthenticated?.(loggedInUser);
    }
  };

  const otpServerConfigured = diagnostics?.server?.emailOtpConfigured !== false;
  const firebaseConfigured =
    diagnostics?.configured || diagnostics?.server?.firebaseConfigured;
  const missingFirebaseKeys = diagnostics?.missingKeys || diagnostics?.server?.missingFirebaseClientKeys || [];

  if (pendingVerificationEmail) {
    const handleCheckLink = async () => {
      if (verifyBusy) return;
      setVerifyBusy(true);
      try {
        const res = await completeFirebaseEmailVerification();
        if (!res?.verified) {
          toast.info('Still waiting — open Gmail, click the verification link from Firebase, then tap again.');
          return;
        }
        toast.success('Email verified. Welcome to pulse intraday.');
        handleComplete(res.user);
      } catch (err) {
        toast.error(err?.message || 'Could not confirm email verification.');
      } finally {
        setVerifyBusy(false);
      }
    };

    const handleResendLink = async () => {
      if (verifyBusy) return;
      setVerifyBusy(true);
      try {
        await resendFirebaseVerificationLink();
        toast.success(`Verification email re-sent to ${pendingVerificationEmail}.`);
      } catch (err) {
        toast.error(err?.message || 'Wait a moment before requesting another email.');
      } finally {
        setVerifyBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-[#eff6ff] border border-[#0071e3]/20 p-4 space-y-2 text-xs text-[#1e3a8a]">
          <div className="flex items-center gap-2 font-semibold">
            <MailCheck className="w-4 h-4 text-[#0071e3] shrink-0" />
            <span>Confirm your email address</span>
          </div>
          <p className="leading-relaxed">
            A Firebase verification link was sent to <strong>{pendingVerificationEmail}</strong>. Open Gmail (check Spam/Promotions too) and click the link before entering your workspace.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={verifyBusy}
          onClick={handleCheckLink}
        >
          {verifyBusy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking status...
            </>
          ) : (
            "I've verified my email — Open workspace"
          )}
        </Button>

        <div className="flex items-center justify-between text-xs">
          <button
            type="button"
            disabled={verifyBusy}
            onClick={handleResendLink}
            className="inline-flex items-center gap-1 text-[#0071e3] hover:underline cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Resend link
          </button>
          <button
            type="button"
            disabled={verifyBusy}
            onClick={() => signOut()}
            className="text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
          >
            Use another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Segmented Sign in / Create account pill */}
      <div className="glass-pill-track grid grid-cols-2 rounded-full bg-[#e4e9f2]/65 border border-white/75 ring-1 ring-black/[0.05] p-1 gap-1">
        <button
          type="button"
          onClick={() => setMode('signin')}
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
          onClick={() => setMode('signup')}
          className={cn(
            'glass-btn h-8.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border',
            mode === 'signup'
              ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
              : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
          )}
        >
          Create account
        </button>
      </div>

      {/* Method A: Official Firebase Google Sign-In */}
      <GoogleSignIn disabled={googleBusy} onBusyChange={setGoogleBusy} onAuthenticated={handleComplete} />

      <div className="relative flex items-center py-0.5">
        <div className="grow border-t border-black/[0.08]" />
        <span className="px-3 text-[11px] font-medium text-[#86868b] uppercase tracking-wider">
          {mode === 'signup'
            ? otpServerConfigured
              ? 'or register with email & 6-digit OTP'
              : 'or create an email-verified account'
            : 'or sign in with email & password'}
        </span>
        <div className="grow border-t border-black/[0.08]" />
      </div>

      {mode === 'signin' ? (
        <PasswordLogin prefillEmail={prefillEmail} onAuthenticated={handleComplete} />
      ) : (
        <EmailRegistration
          otpConfigured={otpServerConfigured}
          onAuthenticated={handleComplete}
          onSwitchToSignIn={(existingEmail) => {
            if (existingEmail) setPrefillEmail(existingEmail);
            setMode('signin');
          }}
        />
      )}

      {authReady && firebaseConfigured === false && (
        <div className="rounded-xl border border-[#dc2626]/20 bg-[#fee2e2]/45 px-3 py-2 text-[11px] text-[#991b1b] flex items-start gap-2">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#dc2626]" />
          <span>
            Import Firebase env vars in Vercel Settings (<code>{missingFirebaseKeys.join(', ') || 'VITE_FIREBASE_*'}</code>) and redeploy to activate Google &amp; Email Sign-In.
          </span>
        </div>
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
              Verified Trader Workspace
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1]">
              Step inside the <span className="brand-wordmark">pulse intraday</span> desk.
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-[#6e6e73] max-w-lg">
              Sign in with Google or create a verified email account to keep your intraday journal, NSE price alerts, CSV/JSON backups, and AI stock debates synced to your profile.
            </p>
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-4 border-t border-black/[0.06] tabular-nums">
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">Google SSO</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Firebase Auth</p>
              </div>
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">Email Verified</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">OTP or Gmail link</p>
              </div>
              <div>
                <p className="text-base sm:text-xl font-semibold text-[#1d1d1f]">Firestore</p>
                <p className="text-[11px] sm:text-xs text-[#6e6e73]">Protected profile</p>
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
      title={initialMode === 'signup' ? 'Create your pulse intraday account' : 'Sign in to pulse intraday'}
      subtitle={
        redirectLabel
          ? `Sign in with Google or your verified email to open the ${redirectLabel}.`
          : 'Sign in with Google or create an email-verified account.'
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
