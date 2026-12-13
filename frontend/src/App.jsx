import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LogOut, Menu, Plus, X } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { AuthCardContent, AuthModal, InlineWorkspaceGate } from '@/components/AuthGatePanel';
import ProductLandingIntro from '@/components/ProductLandingIntro';
import ScrollStoryShowcase from '@/components/ScrollStoryShowcase';
import { ImportReviewModal, LegalModal, LogTradeModal, TradeInspectorDrawer } from '@/components/TradeOverlays';
import { AiAnalyzerView, AlertsView, JournalView, OverviewView, SettingsView } from '@/components/WorkspaceViews';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { Button } from '@/components/ui/button';
import { updateFirestorePreferences } from '@/firebase/firestore';
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import { pulseApi } from '@/lib/api';
import {
  computeSyncPayloadIfNeeded,
  recordBackupDelete,
  recordBackupUpsert,
  saveJournalBackup,
} from '@/lib/journalBackup';
import { resendFirebaseVerificationLink } from '@/services/authService';
import { cn } from '@/lib/utils';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const INTRO_LINKS = [
  { id: 'why-pulse', label: 'Why Pulse' },
  { id: 'nse-data', label: 'NSE Data' },
  { id: 'ai-debate', label: 'AI Debate' },
  { id: 'verdict', label: 'Verdict' },
];

const SHOWCASE_LINKS = [
  { id: 'story', label: 'Story' },
  { id: 'drift', label: 'Drift' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'workspace', label: 'Workspace' },
];

const WORKSPACE_LINKS = [
  { id: 'overview', label: 'Overview', path: '/workspace/overview' },
  { id: 'journal', label: 'Journal', path: '/workspace/journal' },
  { id: 'alerts', label: 'Alerts', path: '/workspace/alerts' },
  { id: 'analyzer', label: 'AI Analyzer', path: '/workspace/analyzer' },
  { id: 'settings', label: 'Settings', path: '/workspace/settings' },
];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

function PulseAppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const reducedMotion = usePrefersReducedMotion();

  const [selectedSymbol, setSelectedSymbol] = useState('NIFTY 50');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalState, setAuthModalState] = useState({ open: false, mode: 'signin' });
  const [legalTopic, setLegalTopic] = useState(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [inspectedTrade, setInspectedTrade] = useState(null);
  const [analyzerSeedTrade, setAnalyzerSeedTrade] = useState(null);
  const [postAuthRedirect, setPostAuthRedirect] = useState('/workspace/overview');
  const [launchingAnalyzer, setLaunchingAnalyzer] = useState(false);

  const {
    authReady,
    isAuthenticated,
    user,
    authError,
    setUser,
    refreshVerification,
    signOut,
  } = useAuth();

  const isIntroRoute = location.pathname === '/';
  const isWorkspaceRoute = location.pathname.startsWith('/workspace');

  useEffect(() => {
    if (authError) {
      toast.error(authError);
    }
  }, [authError]);

  // Live NSE MCP intraday data for hero 3D graph
  const { data: intradayPayload, isLoading: intradayLoading } = useQuery({
    queryKey: ['pulse-intraday', selectedSymbol],
    queryFn: () => pulseApi.getIntraday(selectedSymbol),
    staleTime: 25_000,
    refetchInterval: user?.preferences?.autoRefreshQuotes ? 45_000 : false,
  });

  // Authenticated workspace queries
  const { data: tradesData } = useQuery({
    queryKey: ['pulse-trades'],
    queryFn: () => pulseApi.getTrades(),
    enabled: isAuthenticated,
  });

  const { data: alertsData } = useQuery({
    queryKey: ['pulse-alerts'],
    queryFn: () => pulseApi.getAlerts(),
    enabled: isAuthenticated,
  });

  const trades = tradesData?.trades || [];
  const alerts = alertsData?.alerts || [];

  // Reconcile server journal with browser localStorage backup across page refreshes / ephemeral serverless containers
  useEffect(() => {
    if (!isAuthenticated || !user?.email || !tradesData?.trades) return;
    let cancelled = false;
    const syncPayload = computeSyncPayloadIfNeeded(user.email, tradesData.trades);
    if (!syncPayload) return;

    pulseApi
      .syncTrades(syncPayload)
      .then((res) => {
        if (cancelled || !Array.isArray(res?.trades)) return;
        saveJournalBackup(user.email, res.trades, []);
        qc.setQueryData(['pulse-trades'], { trades: res.trades });
      })
      .catch(() => {
        // Keep current view cleanly if offline
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.email, tradesData?.trades, qc]);

  const createTradeMut = useMutation({
    mutationFn: (payload) => pulseApi.createTrade(payload),
    onSuccess: (res) => {
      if (user?.email && res?.trade) {
        recordBackupUpsert(user.email, res.trade);
      }
      qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    },
  });

  const updateTradeMut = useMutation({
    mutationFn: ({ id, payload }) => pulseApi.updateTrade(id, payload),
    onSuccess: (res) => {
      if (user?.email && res?.trade) {
        recordBackupUpsert(user.email, res.trade);
      }
      setInspectedTrade((cur) => (cur && res?.trade && cur.id === res.trade.id ? res.trade : cur));
      qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    },
  });

  const deleteTradeMut = useMutation({
    mutationFn: (id) => pulseApi.deleteTrade(id),
    onSuccess: (_, id) => {
      if (user?.email && id) {
        recordBackupDelete(user.email, id);
      }
      setInspectedTrade((cur) => (cur && cur.id === id ? null : cur));
      qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    },
  });

  const createAlertMut = useMutation({
    mutationFn: (payload) => pulseApi.createAlert(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-alerts'] }),
  });

  const toggleAlertMut = useMutation({
    mutationFn: ({ id, active }) => pulseApi.updateAlert(id, { active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-alerts'] }),
  });

  const deleteAlertMut = useMutation({
    mutationFn: (id) => pulseApi.deleteAlert(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-alerts'] }),
  });

  const updatePrefsMut = useMutation({
    mutationFn: (prefs) => pulseApi.updatePreferences(prefs),
    onSuccess: (res, prefs) => {
      if (user) {
        const nextUser = {
          ...user,
          preferences: res?.preferences || { ...user.preferences, ...prefs },
        };
        setUser(nextUser);
        if (user.uid && user.emailVerified) {
          updateFirestorePreferences(user.uid, nextUser.preferences).catch(() => {});
        }
      }
    },
  });

  const handleAuthenticated = async (loggedInUser) => {
    const requestedFrom = location.state?.from;
    const nextRoute =
      typeof requestedFrom === 'string' && requestedFrom.startsWith('/workspace')
        ? requestedFrom
        : postAuthRedirect || '/workspace/overview';
    setPostAuthRedirect('/workspace/overview');
    if (loggedInUser) setUser(loggedInUser);
    await qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    await qc.invalidateQueries({ queryKey: ['pulse-alerts'] });
    navigate(nextRoute, { replace: true });
  };

  const handleLaunchAnalyzer = () => {
    if (launchingAnalyzer) return;
    setLaunchingAnalyzer(true);
    const delay = reducedMotion ? 80 : 800;
    window.setTimeout(() => {
      setLaunchingAnalyzer(false);
      if (isAuthenticated) {
        navigate('/workspace/analyzer');
      } else {
        setPostAuthRedirect('/workspace/analyzer');
        setAuthModalState({ open: true, mode: 'signin' });
        toast.info('Sign in with Google or email to open the AI Analyzer.');
      }
    }, delay);
  };

  const handleLogout = async () => {
    await signOut();
    qc.removeQueries({ queryKey: ['pulse-trades'] });
    qc.removeQueries({ queryKey: ['pulse-alerts'] });
    toast.success('Signed out cleanly.');
    navigate('/');
  };

  const handleIntroLink = (id) => {
    setMobileMenuOpen(false);
    if (location.pathname !== '/') {
      navigate('/');
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
      }, 60);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
  };

  const handleShowcaseLink = (id) => {
    setMobileMenuOpen(false);
    if (id === 'workspace') {
      if (isAuthenticated) {
        navigate('/workspace/overview');
      } else if (location.pathname !== '/home') {
        navigate('/home');
        window.setTimeout(() => {
          document.getElementById('workspace-gate')?.scrollIntoView({
            behavior: reducedMotion ? 'auto' : 'smooth',
          });
        }, 60);
      } else {
        document.getElementById('workspace-gate')?.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
      return;
    }
    if (location.pathname !== '/home') {
      navigate('/home');
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
      }, 60);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  };

  const handleWorkspaceLink = (path) => {
    setMobileMenuOpen(false);
    navigate(path);
  };

  const handleCreateBatch = async (rows) => {
    const res = await pulseApi.importTrades(rows);
    if (user?.email && Array.isArray(res?.trades)) {
      saveJournalBackup(user.email, res.trades, []);
      qc.setQueryData(['pulse-trades'], { trades: res.trades });
    } else {
      await qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    }
    return res;
  };

  const handleQuickDemo = () => {
    if (isAuthenticated) {
      navigate('/workspace/overview');
      return;
    }
    setPostAuthRedirect('/workspace/overview');
    setAuthModalState({ open: true, mode: 'signin' });
  };

  const navItems = isWorkspaceRoute ? WORKSPACE_LINKS : isIntroRoute ? INTRO_LINKS : SHOWCASE_LINKS;

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f5f7] text-[#1d1d1f]">
      {/* TOP STICKY 3-ZONE FROSTED NAVBAR */}
      <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[#fbfbfd]/85 backdrop-blur-xl">
        <div className="mx-auto max-w-[1280px] h-14 px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: sculpted wordmark */}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              navigate('/');
              window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
            }}
            aria-label="pulse intraday home"
            className="group inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandWordmark size="md" />
          </button>

          {/* Center: clean single-line text links */}
          <nav className="hidden md:flex items-center md:gap-4 lg:gap-7" aria-label="Primary navigation">
            {isWorkspaceRoute
              ? WORKSPACE_LINKS.map((item) => {
                  const active = location.pathname === item.path;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleWorkspaceLink(item.path)}
                      className={cn(
                        'text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                        active ? 'text-[#1d1d1f]' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })
              : isIntroRoute
                ? INTRO_LINKS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleIntroLink(item.id)}
                      className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f] whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))
                : SHOWCASE_LINKS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleShowcaseLink(item.id)}
                      className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f] whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
          </nav>

          {/* Right: Intro CTA or Auth / Workspace CTAs + Mobile Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {isIntroRoute ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/home');
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
              >
                Enter home
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            ) : isAuthenticated ? (
              <>
                {!isWorkspaceRoute && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="hidden lg:inline-flex"
                    onClick={() => navigate('/workspace/overview')}
                  >
                    Workspace
                  </Button>
                )}
                <Button variant="primary" size="sm" onClick={() => setLogModalOpen(true)}>
                  <Plus className="w-3.5 h-3.5" />
                  Log trade
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="hidden sm:inline-flex"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setAuthModalState({ open: true, mode: 'signup' })}
                >
                  Sign up
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setAuthModalState({ open: true, mode: 'signin' })}
                >
                  Sign in
                </Button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle navigation menu"
              className="glass-btn md:hidden h-9 w-9 rounded-full bg-white/75 border border-black/10 text-[#1d1d1f] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Horizontal Scrollable Sub-Bar */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-black/[0.06] bg-[#fbfbfd]/95 px-4 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  isWorkspaceRoute
                    ? handleWorkspaceLink(item.path)
                    : isIntroRoute
                      ? handleIntroLink(item.id)
                      : handleShowcaseLink(item.id)
                }
                className="glass-btn h-8 px-3.5 rounded-full bg-white/80 border border-black/10 text-xs font-medium text-[#1d1d1f] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            {isAuthenticated && !isWorkspaceRoute && !isIntroRoute && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/workspace/overview');
                }}
                className="glass-btn h-8 px-3.5 rounded-full bg-[#0071e3]/10 border border-[#0071e3]/25 text-xs font-medium text-[#0071e3] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Workspace
              </button>
            )}
            {isAuthenticated && !isIntroRoute && (
              <button
                type="button"
                onClick={handleLogout}
                className="glass-btn h-8 px-3.5 rounded-full bg-[#fee2e2]/80 border border-[#fca5a5]/55 text-xs font-medium text-[#b91c1c] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign out
              </button>
            )}
          </div>
        )}
      </header>

      {/* MAIN ROUTE CONTENT */}
      <main className="flex-1">
        <Routes>
          <Route
            path="/"
            element={
              <ProductLandingIntro
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                intradayPayload={intradayPayload}
                intradayLoading={intradayLoading}
                reducedMotion={reducedMotion}
                onEnterHome={() => {
                  setMobileMenuOpen(false);
                  navigate('/home');
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
              />
            }
          />

          <Route
            path="/home"
            element={
              <ScrollStoryShowcase
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                intradayPayload={intradayPayload}
                intradayLoading={intradayLoading}
                reducedMotion={reducedMotion}
                isAuthenticated={isAuthenticated}
                onEnterWorkspace={() => navigate('/workspace/overview')}
                onQuickDemo={handleQuickDemo}
                onLaunchAnalyzer={handleLaunchAnalyzer}
                launchingAnalyzer={launchingAnalyzer}
                onOpenAuth={(mode) => {
                  setPostAuthRedirect('/workspace/overview');
                  setAuthModalState({ open: true, mode });
                }}
                onOpenLegal={(topic) => setLegalTopic(topic)}
                afterStoryContent={
                  !isAuthenticated ? (
                    <InlineWorkspaceGate onAuthenticated={handleAuthenticated} />
                  ) : (
                    <section id="workspace-gate" className="bg-transparent pb-16 sm:pb-24">
                      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
                        <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.07] p-6 sm:p-8 lg:p-10 shadow-[0_4px_24px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                          <div>
                            <p className="text-xs font-semibold text-[#0071e3] uppercase">Signed in as {user.displayName}</p>
                            <h2 className="mt-1 text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                              Your intraday ledger is live.
                            </h2>
                            <p className="mt-1 text-sm text-[#6e6e73]">
                              Jump back into Overview, Journal, Alerts, or the AI Stock Analyzer.
                            </p>
                          </div>
                          <Button variant="primary" size="lg" onClick={() => navigate('/workspace/overview')}>
                            Enter workspace
                          </Button>
                        </div>
                      </div>
                    </section>
                  )
                }
              />
            }
          />

          <Route
            path="/login"
            element={
              !authReady ? (
                <AuthLoadingGuard label="Verifying your session..." />
              ) : isAuthenticated ? (
                <Navigate to="/workspace/overview" replace />
              ) : (
                <div className="mx-auto max-w-md px-4 sm:px-6 py-10 sm:py-16">
                  <div className="rounded-3xl bg-white border border-black/[0.06] p-5 sm:p-7 shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
                    <h1 className="text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f] mb-1">
                      Sign in to <span className="brand-wordmark">pulse intraday</span>
                    </h1>
                    <p className="text-xs text-[#6e6e73] mb-5">
                      Use Google Sign-In or your email and password to open your trading workspace.
                    </p>
                    <AuthCardContent initialMode="signin" onAuthenticated={handleAuthenticated} />
                  </div>
                </div>
              )
            }
          />

          <Route
            path="/register"
            element={
              !authReady ? (
                <AuthLoadingGuard label="Verifying your session..." />
              ) : isAuthenticated ? (
                <Navigate to="/workspace/overview" replace />
              ) : (
                <div className="mx-auto max-w-md px-4 sm:px-6 py-10 sm:py-16">
                  <div className="rounded-3xl bg-white border border-black/[0.06] p-5 sm:p-7 shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
                    <h1 className="text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f] mb-1">
                      Create <span className="brand-wordmark">pulse intraday</span> account
                    </h1>
                    <p className="text-xs text-[#6e6e73] mb-5">
                      Verify your email with a 6-digit OTP or sign in directly with Google.
                    </p>
                    <AuthCardContent initialMode="signup" onAuthenticated={handleAuthenticated} />
                  </div>
                </div>
              )
            }
          />

          <Route
            path="/workspace"
            element={<Navigate to="/workspace/overview" replace />}
          />

          <Route
            path="/workspace/:tab"
            element={
              !authReady ? (
                <AuthLoadingGuard label="Checking authentication..." />
              ) : !isAuthenticated ? (
                <Navigate to="/login" state={{ from: location.pathname }} replace />
              ) : (
                <WorkspaceRouteRouter
                  trades={trades}
                  alerts={alerts}
                  user={user}
                  analyzerSeedTrade={analyzerSeedTrade}
                  onSelectTrade={setInspectedTrade}
                  onCreateTrade={(payload) => createTradeMut.mutateAsync(payload)}
                  onDeleteTrade={(id) => deleteTradeMut.mutateAsync(id)}
                  onCreateBatch={handleCreateBatch}
                  onRunAiAudit={(t) => {
                    setAnalyzerSeedTrade(t);
                    navigate('/workspace/analyzer');
                  }}
                  onOpenLogModal={() => setLogModalOpen(true)}
                  onOpenImportModal={() => setImportModalOpen(true)}
                  onCreateAlert={(p) => createAlertMut.mutateAsync(p)}
                  onToggleAlert={(id, active) => toggleAlertMut.mutateAsync({ id, active })}
                  onDeleteAlert={(id) => deleteAlertMut.mutateAsync(id)}
                  onUpdatePreferences={(prefs) => updatePrefsMut.mutateAsync(prefs)}
                  onRefreshVerification={refreshVerification}
                  onSignOut={handleLogout}
                />
              )
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* QUIET FOOTER */}
      <footer className="border-t border-black/[0.06] bg-[#fbfbfd]/85 backdrop-blur-xl">
        <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <BrandWordmark size="sm" />
              <span className="text-xs text-[#86868b]">Minimalist Indian equities journal & live NSE workspace</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#86868b]">
              <span>Powered by</span>
              <span className="inline-flex items-center gap-1.5 font-semibold tracking-tight text-[#1d1d1f]">
                <svg
                  className="h-3.5 w-3.5 shrink-0 text-[#76b900]"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M10.5 6.2C6.2 6.6 2.8 9.9 2.2 12c.9 2.6 4.1 5.6 8.3 5.8v-2.1c-2.9-.2-5.1-2-5.9-3.7.7-1.4 2.7-3.4 5.9-3.7V6.2Zm0 4c-1.8.3-3.1 1.4-3.6 2.1.6.9 1.8 1.9 3.6 2.1v-1.7c-.8-.1-1.3-.5-1.6-.8.3-.4.8-.8 1.6-.9v-.8Zm1.5-5.7v2c4.9.3 8.4 3.4 9.5 5.5-1.1 2.2-4.4 5.4-9.5 5.7v2.1c6.2-.3 10.6-4.4 11.8-7.8-1.2-3.4-5.7-7.2-11.8-7.5Zm0 4v1.9c2.2.2 3.8 1.5 4.4 2.6-.6 1.1-2.2 2.4-4.4 2.6v1.9c3.4-.2 5.9-2.2 6.8-4.5-.9-2.2-3.4-4.3-6.8-4.5Z"
                    fill="currentColor"
                  />
                </svg>
                <span>NVIDIA</span>
              </span>
              <span className="text-[#c7c7cc]" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 font-semibold tracking-tight text-[#1d1d1f]">
                <svg
                  className="h-3.5 w-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="pulse-gemini-mark" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#1c7ed6" />
                      <stop offset="55%" stopColor="#0071e3" />
                      <stop offset="100%" stopColor="#6366f1" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M12 2.5C12.7 7.6 16.4 11.3 21.5 12C16.4 12.7 12.7 16.4 12 21.5C11.3 16.4 7.6 12.7 2.5 12C7.6 11.3 11.3 7.6 12 2.5Z"
                    fill="url(#pulse-gemini-mark)"
                  />
                </svg>
                <span>Gemini</span>
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 sm:gap-5 text-xs text-[#6e6e73]">
            {['privacy', 'terms', 'cookies', 'support'].map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => setLegalTopic(topic)}
                className="capitalize hover:text-[#1d1d1f] transition-colors cursor-pointer"
              >
                {topic}
              </button>
            ))}
          </div>
        </div>
      </footer>

      {/* OVERLAYS */}
      <AuthModal
        open={authModalState.open}
        initialMode={authModalState.mode}
        redirectLabel={postAuthRedirect === '/workspace/analyzer' ? 'AI Analyzer' : null}
        onClose={() => setAuthModalState((s) => ({ ...s, open: false }))}
        onAuthenticated={handleAuthenticated}
      />

      <TradeInspectorDrawer
        trade={inspectedTrade}
        open={Boolean(inspectedTrade)}
        onClose={() => setInspectedTrade(null)}
        onSave={(id, payload) => updateTradeMut.mutateAsync({ id, payload })}
        onDelete={(id) => deleteTradeMut.mutateAsync(id)}
        onRunAiReview={(t) => {
          setAnalyzerSeedTrade(t);
          navigate('/workspace/analyzer');
        }}
      />

      <LogTradeModal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        onCreate={(payload) => createTradeMut.mutateAsync(payload)}
      />

      <ImportReviewModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onCreateBatch={handleCreateBatch}
      />

      <LegalModal topic={legalTopic} onClose={() => setLegalTopic(null)} />
    </div>
  );
}

function AuthLoadingGuard({ label = 'Checking authentication...' }) {
  return (
    <div className="mx-auto max-w-md px-4 sm:px-6 py-16">
      <div className="rounded-3xl bg-white border border-black/[0.06] p-8 text-center space-y-3 shadow-[0_4px_24px_rgba(0,0,0,0.04)]">
        <div className="mx-auto h-6 w-6 rounded-full border-2 border-[#0071e3] border-t-transparent animate-spin" />
        <p className="text-sm font-medium text-[#1d1d1f]">{label}</p>
        <p className="text-xs text-[#6e6e73]">Securing your Firebase session before loading workspace data.</p>
      </div>
    </div>
  );
}

function EmailVerificationNotice({ user, onRefreshVerification }) {
  const [busy, setBusy] = useState(false);

  if (!user || user.emailVerified || user.authMode !== 'password') return null;

  const handleResend = async () => {
    setBusy(true);
    try {
      await resendFirebaseVerificationLink();
      toast.success(`Verification email re-sent to ${user.email}.`);
    } catch (err) {
      toast.error(err?.message || 'Could not resend Firebase verification link.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    setBusy(true);
    try {
      const updated = await onRefreshVerification?.();
      if (updated?.emailVerified) {
        toast.success('Firebase email verification confirmed. Profile synced to Firestore.');
      } else {
        toast.info('Verification link still pending. Click the link in your inbox first.');
      }
    } catch (err) {
      toast.error(err?.message || 'Could not refresh verification status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 rounded-2xl border border-[#0071e3]/20 bg-[#eff6ff] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      <div className="text-[#1e3a8a]">
        <strong className="font-semibold">Confirm your Firebase email link:</strong> We verified your 6-digit OTP; click the link sent to{' '}
        <span className="font-semibold">{user.email}</span> to enable Firestore profile sync.
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleResend}>
          Resend link
        </Button>
        <Button type="button" variant="primary" size="sm" disabled={busy} onClick={handleCheckStatus}>
          I&apos;ve verified
        </Button>
      </div>
    </div>
  );
}

function WorkspaceRouteRouter({
  trades,
  alerts,
  user,
  analyzerSeedTrade,
  onSelectTrade,
  onCreateTrade,
  onDeleteTrade,
  onCreateBatch,
  onRunAiAudit,
  onOpenLogModal,
  onOpenImportModal,
  onCreateAlert,
  onToggleAlert,
  onDeleteAlert,
  onUpdatePreferences,
  onRefreshVerification,
  onSignOut,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname.replace('/workspace/', '').split('/')[0] || 'overview';
  const compactRows = Boolean(user?.preferences?.compactRows);

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
      <EmailVerificationNotice user={user} onRefreshVerification={onRefreshVerification} />
      {tab === 'journal' ? (
        <JournalView
          trades={trades}
          compactRows={compactRows}
          onSelectTrade={onSelectTrade}
          onCreateTrade={onCreateTrade}
          onDeleteTrade={onDeleteTrade}
          onCreateBatch={onCreateBatch}
          onRunAiAudit={onRunAiAudit}
          onOpenLogModal={onOpenLogModal}
          onOpenImportModal={onOpenImportModal}
        />
      ) : tab === 'alerts' ? (
        <AlertsView
          alerts={alerts}
          onCreateAlert={onCreateAlert}
          onToggleAlert={onToggleAlert}
          onDeleteAlert={onDeleteAlert}
        />
      ) : tab === 'analyzer' ? (
        <AiAnalyzerView key={analyzerSeedTrade?.id || 'default'} seedTrade={analyzerSeedTrade} />
      ) : tab === 'settings' ? (
        <SettingsView
          user={user}
          onUpdatePreferences={onUpdatePreferences}
          onOpenImportModal={onOpenImportModal}
          onSignOut={onSignOut}
        />
      ) : (
        <OverviewView
          trades={trades}
          alerts={alerts}
          compactRows={compactRows}
          onSelectTrade={onSelectTrade}
          onDeleteTrade={onDeleteTrade}
          onCreateBatch={onCreateBatch}
          onOpenLogModal={onOpenLogModal}
          onOpenImportModal={onOpenImportModal}
          onNavigate={(nextTab) => navigate(`/workspace/${nextTab}`)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <PulseAppShell />
          <Toaster richColors position="bottom-right" />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
