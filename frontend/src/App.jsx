import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { AuthCardContent, AuthModal, InlineWorkspaceGate } from '@/components/AuthGatePanel';
import ScrollStoryShowcase from '@/components/ScrollStoryShowcase';
import { ImportReviewModal, LegalModal, LogTradeModal, TradeInspectorDrawer } from '@/components/TradeOverlays';
import ZenMarketSanctuaryPage from '@/components/ZenMarketSanctuaryPage';
import { AiAnalyzerView, AlertsView, JournalView, OverviewView, SettingsView } from '@/components/WorkspaceViews';
import { Button } from '@/components/ui/button';
import { getStoredToken, pulseApi, setStoredToken } from '@/lib/api';
import { cn } from '@/lib/utils';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const SHOWCASE_LINKS = [
  { id: 'tutorial', label: 'Sanctuary', path: '/' },
  { id: 'showcase', label: '3D Showcase', path: '/showcase' },
  { id: 'pathways', label: '1-2-3 Score' },
  { id: 'lessons', label: 'Scrubber' },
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

  const hasToken = Boolean(getStoredToken());
  const isWorkspaceRoute = location.pathname.startsWith('/workspace');
  const isSanctuaryRoute = location.pathname === '/';

  // Session query
  const { data: meData, isError: meError } = useQuery({
    queryKey: ['pulse-me'],
    queryFn: () => pulseApi.getMe(),
    enabled: hasToken,
    retry: false,
  });

  useEffect(() => {
    if (meError && hasToken) {
      setStoredToken('');
      qc.removeQueries({ queryKey: ['pulse-me'] });
    }
  }, [meError, hasToken, qc]);

  const user = meData?.user || null;
  const isAuthenticated = Boolean(user);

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

  const createTradeMut = useMutation({
    mutationFn: (payload) => pulseApi.createTrade(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-trades'] }),
  });

  const updateTradeMut = useMutation({
    mutationFn: ({ id, payload }) => pulseApi.updateTrade(id, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-trades'] }),
  });

  const deleteTradeMut = useMutation({
    mutationFn: (id) => pulseApi.deleteTrade(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-trades'] }),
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
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pulse-me'] }),
  });

  const handleAuthenticated = async (loggedInUser) => {
    const nextRoute = postAuthRedirect || '/workspace/overview';
    setPostAuthRedirect('/workspace/overview');
    qc.setQueryData(['pulse-me'], { user: loggedInUser });
    await qc.invalidateQueries({ queryKey: ['pulse-trades'] });
    await qc.invalidateQueries({ queryKey: ['pulse-alerts'] });
    navigate(nextRoute);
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
        toast.info('Sign in or continue as Demo Trader to open the AI Analyzer.');
      }
    }, delay);
  };

  const handleLogout = async () => {
    try {
      await pulseApi.logout();
    } catch {
      // Ignore network errors during logout
    }
    setStoredToken('');
    qc.removeQueries({ queryKey: ['pulse-me'] });
    qc.removeQueries({ queryKey: ['pulse-trades'] });
    qc.removeQueries({ queryKey: ['pulse-alerts'] });
    toast.success('Signed out cleanly.');
    navigate('/');
  };

  const handleDemoLogin = async () => {
    try {
      const res = await pulseApi.demoLogin();
      setStoredToken(res.token);
      toast.success('Demo Trader workspace ready.');
      await handleAuthenticated(res.user);
    } catch (err) {
      toast.error(err?.message || 'Unable to launch demo workspace.');
    }
  };

  const handleShowcaseLink = (item) => {
    setMobileMenuOpen(false);
    if (item.path) {
      navigate(item.path);
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      return;
    }
    if (item.id === 'workspace') {
      if (isAuthenticated) {
        navigate('/workspace/overview');
      } else if (location.pathname === '/showcase') {
        document.getElementById('workspace-gate')?.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      } else if (location.pathname !== '/') {
        navigate('/');
        window.setTimeout(() => {
          document.getElementById('guide-start')?.scrollIntoView({
            behavior: reducedMotion ? 'auto' : 'smooth',
          });
        }, 60);
      } else {
        document.getElementById('guide-start')?.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
      return;
    }
    if (location.pathname !== '/') {
      navigate('/');
      window.setTimeout(() => {
        document.getElementById(item.id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
      }, 60);
    } else {
      document.getElementById(item.id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  };

  const handleWorkspaceLink = (path) => {
    setMobileMenuOpen(false);
    navigate(path);
  };

  const handleCreateBatch = async (rows) => {
    for (const row of rows) {
      await pulseApi.createTrade(row);
    }
    await qc.invalidateQueries({ queryKey: ['pulse-trades'] });
  };

  const navItems = isWorkspaceRoute ? WORKSPACE_LINKS : SHOWCASE_LINKS;

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col',
        isSanctuaryRoute ? 'bg-[#05070a] text-[#e2e8f0]' : 'bg-[#f5f5f7] text-[#1d1d1f]'
      )}
    >
      {/* TOP STICKY 3-ZONE NAVBAR */}
      <header
        className={cn(
          'sticky top-0 z-40 border-b transition-colors',
          isSanctuaryRoute
            ? 'border-white/[0.08] bg-[#05070a]/92 text-white'
            : 'border-black/[0.06] bg-[#fbfbfd]/92'
        )}
      >
        <div className="mx-auto max-w-[1280px] h-14 px-6 lg:px-10 flex items-center justify-between gap-4">
          {/* Left: lowercase wordmark */}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              navigate('/');
              window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
            }}
            className={cn(
              'text-lg font-semibold tracking-[-0.03em] whitespace-nowrap shrink-0 cursor-pointer',
              isSanctuaryRoute ? 'text-white' : 'text-[#1d1d1f]'
            )}
          >
            pulse intraday
          </button>

          {/* Center: 5 clean single-line text links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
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
              : SHOWCASE_LINKS.map((item) => {
                  const active = Boolean(item.path && location.pathname === item.path);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleShowcaseLink(item)}
                      className={cn(
                        'text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                        isSanctuaryRoute
                          ? active
                            ? 'text-white'
                            : 'text-[#94a3b8] hover:text-white'
                          : active
                            ? 'text-[#1d1d1f]'
                            : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
          </nav>

          {/* Right: Auth / Workspace CTAs + Mobile Toggle */}
          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <>
                {!isWorkspaceRoute && (
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      'hidden sm:inline-flex',
                      isSanctuaryRoute && 'bg-white/10 text-white border-white/20 ring-0 hover:bg-white/20'
                    )}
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
                  className={cn(
                    'hidden sm:inline-flex',
                    isSanctuaryRoute && 'bg-white/8 text-[#e2e8f0] border-white/15 hover:bg-white/16 hover:text-white'
                  )}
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
                  className={cn(
                    isSanctuaryRoute && 'bg-white/8 text-[#e2e8f0] border-white/15 hover:bg-white/16 hover:text-white'
                  )}
                  onClick={() => setAuthModalState({ open: true, mode: 'signup' })}
                >
                  Sign up
                </Button>
                <Button
                  variant={isSanctuaryRoute ? 'light' : 'default'}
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
              className={cn(
                'glass-btn md:hidden h-9 w-9 rounded-full border flex items-center justify-center cursor-pointer',
                isSanctuaryRoute
                  ? 'bg-white/10 border-white/20 text-white'
                  : 'bg-white/75 border-black/10 text-[#1d1d1f] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]'
              )}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Horizontal Scrollable Sub-Bar */}
        {mobileMenuOpen && (
          <div
            className={cn(
              'md:hidden border-t px-6 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar',
              isSanctuaryRoute
                ? 'border-white/[0.08] bg-[#070a0f]/95'
                : 'border-black/[0.06] bg-[#fbfbfd]/95'
            )}
          >
            {navItems.map((item) => {
              const active = Boolean(item.path && location.pathname === item.path);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => (isWorkspaceRoute ? handleWorkspaceLink(item.path) : handleShowcaseLink(item))}
                  className={cn(
                    'glass-btn h-8 px-3.5 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer',
                    isSanctuaryRoute
                      ? active
                        ? 'bg-white text-[#09090b] border-white'
                        : 'bg-white/10 border-white/20 text-white'
                      : active
                        ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                        : 'bg-white/80 border-black/10 text-[#1d1d1f]'
                  )}
                >
                  {item.label}
                </button>
              );
            })}
            {isAuthenticated && (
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
      <main className="relative z-10 flex-1">
        <Routes>
          <Route
            path="/"
            element={
              <ZenMarketSanctuaryPage
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                intradayPayload={intradayPayload}
                intradayLoading={intradayLoading}
                reducedMotion={reducedMotion}
                isAuthenticated={isAuthenticated}
                onEnterWorkspace={() => navigate('/workspace/overview')}
                onOpenAuth={(mode) => {
                  setPostAuthRedirect('/workspace/overview');
                  setAuthModalState({ open: true, mode });
                }}
                onOpenDemo={handleDemoLogin}
                onLaunchAnalyzer={handleLaunchAnalyzer}
                launchingAnalyzer={launchingAnalyzer}
                onOpenShowcase={() => {
                  navigate('/showcase');
                  window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
                }}
              />
            }
          />

          <Route
            path="/showcase"
            element={
              <ScrollStoryShowcase
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                intradayPayload={intradayPayload}
                intradayLoading={intradayLoading}
                reducedMotion={reducedMotion}
                isAuthenticated={isAuthenticated}
                onEnterWorkspace={() => navigate('/workspace/overview')}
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
                    <section id="workspace-gate" className="scroll-mt-16 bg-transparent pb-24">
                      <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
                        <div className="border-t border-black/[0.08] pt-14 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                          <div>
                            <p className="text-xs font-semibold text-[#0071e3] uppercase">Signed in as {user.displayName}</p>
                            <h2 className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                              Your intraday ledger is live.
                            </h2>
                            <p className="mt-1 text-sm text-[#6e6e73]">
                              Jump back into Overview, Journal, Alerts, or the Gemini AI Analyzer Hub.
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
            path="/guide"
            element={<Navigate to="/" replace />}
          />

          <Route
            path="/workspace"
            element={<Navigate to="/workspace/overview" replace />}
          />

          <Route
            path="/workspace/:tab"
            element={
              !isAuthenticated ? (
                <div className="mx-auto max-w-md px-6 py-16">
                  <div className="rounded-3xl bg-white p-7 shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
                    <h1 className="text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f] mb-1">
                      Sign in to pulse intraday
                    </h1>
                    <p className="text-xs text-[#6e6e73] mb-5">
                      Use one-click Demo Trader access or verify with a 6-digit email OTP.
                    </p>
                    <AuthCardContent initialMode="signin" onAuthenticated={handleAuthenticated} />
                  </div>
                </div>
              ) : (
                <WorkspaceRouteRouter
                  trades={trades}
                  alerts={alerts}
                  user={user}
                  analyzerSeedTrade={analyzerSeedTrade}
                  onSelectTrade={setInspectedTrade}
                  onOpenLogModal={() => setLogModalOpen(true)}
                  onOpenImportModal={() => setImportModalOpen(true)}
                  onCreateAlert={(p) => createAlertMut.mutateAsync(p)}
                  onToggleAlert={(id, active) => toggleAlertMut.mutateAsync({ id, active })}
                  onDeleteAlert={(id) => deleteAlertMut.mutateAsync(id)}
                  onUpdatePreferences={(prefs) => updatePrefsMut.mutateAsync(prefs)}
                />
              )
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* QUIET FOOTER */}
      <footer
        className={cn(
          'relative z-10 border-t transition-colors',
          isSanctuaryRoute
            ? 'border-white/[0.08] bg-[#05070a]/96 text-[#e2e8f0]'
            : 'border-black/[0.06] bg-[#fbfbfd]/92 text-[#1d1d1f]'
        )}
      >
        <div className="mx-auto max-w-[1280px] px-6 py-8 lg:px-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className={cn('text-sm font-semibold tracking-[-0.03em]', isSanctuaryRoute ? 'text-white' : 'text-[#1d1d1f]')}>
              pulse intraday
            </span>
            <span className={cn('text-xs', isSanctuaryRoute ? 'text-[#94a3b8]' : 'text-[#86868b]')}>
              Minimalist Indian equities journal & live NSE workspace
            </span>
          </div>
          <div className={cn('flex flex-wrap items-center gap-5 text-xs', isSanctuaryRoute ? 'text-[#94a3b8]' : 'text-[#6e6e73]')}>
            {['privacy', 'terms', 'cookies', 'support'].map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => setLegalTopic(topic)}
                className={cn('capitalize transition-colors cursor-pointer', isSanctuaryRoute ? 'hover:text-white' : 'hover:text-[#1d1d1f]')}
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

function WorkspaceRouteRouter({
  trades,
  alerts,
  user,
  analyzerSeedTrade,
  onSelectTrade,
  onOpenLogModal,
  onOpenImportModal,
  onCreateAlert,
  onToggleAlert,
  onDeleteAlert,
  onUpdatePreferences,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname.replace('/workspace/', '').split('/')[0] || 'overview';
  const compactRows = Boolean(user?.preferences?.compactRows);

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-8 lg:px-10 lg:py-10">
      {tab === 'journal' ? (
        <JournalView
          trades={trades}
          compactRows={compactRows}
          onSelectTrade={onSelectTrade}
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
        <SettingsView user={user} onUpdatePreferences={onUpdatePreferences} />
      ) : (
        <OverviewView
          trades={trades}
          alerts={alerts}
          compactRows={compactRows}
          onSelectTrade={onSelectTrade}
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
        <PulseAppShell />
        <Toaster richColors position="bottom-right" />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
