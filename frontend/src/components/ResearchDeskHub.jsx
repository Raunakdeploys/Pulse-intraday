import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  FlaskConical,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { pulseApi } from '@/lib/api';
import { cn, formatDelay, formatInr, formatSignedPct } from '@/lib/utils';

const QUICK_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'SBIN'];

const STAGE_ORDER = ['data_fetch', 'normalization', 'analytics', 'agents', 'judge', 'risk', 'complete'];

const AGENT_LABELS = {
  fundamental_analyst: 'Fundamental Analyst',
  quant_analyst: 'Quant Analyst',
  skeptic_news_analyst: 'Skeptic & News Analyst',
  manipulation_sentinel: 'Manipulation Sentinel',
};

const STANCE_STYLE = {
  bullish: 'bg-[#16a34a]/10 text-[#16a34a]',
  bearish: 'bg-[#dc2626]/10 text-[#dc2626]',
  neutral: 'bg-[#e8e8ed] text-[#1d1d1f]',
  insufficient_evidence: 'bg-[#d97706]/12 text-[#d97706]',
};

const TRUST_BADGE = {
  verified_exchange: 'bg-[#16a34a]/10 text-[#16a34a]',
  cited_news: 'bg-[#0071e3]/10 text-[#0071e3]',
  synthetic_fixture: 'bg-[#e8e8ed] text-[#6e6e73]',
  external_unvetted: 'bg-[#d97706]/12 text-[#d97706]',
  unverified_rumour: 'bg-[#dc2626]/12 text-[#dc2626]',
  quarantined_injection: 'bg-[#dc2626] text-white',
};

const FRESHNESS_BADGE = {
  fresh: 'bg-[#16a34a]/10 text-[#16a34a]',
  delayed: 'bg-[#0071e3]/10 text-[#0071e3]',
  stale: 'bg-[#d97706]/12 text-[#d97706]',
  unknown: 'bg-[#e8e8ed] text-[#6e6e73]',
};

export default function ResearchDeskHub({ initialSymbol = 'RELIANCE' }) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [acknowledgeStale, setAcknowledgeStale] = useState(true);

  const [activeRunId, setActiveRunId] = useState(null);
  const [runStatus, setRunStatus] = useState(null);
  const [runDetail, setRunDetail] = useState(null);
  const [debate, setDebate] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [forecastData, setForecastData] = useState(null);
  const [riskData, setRiskData] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);

  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Live Feed & Market Shock state
  const [feedTitle, setFeedTitle] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedBody, setFeedBody] = useState('');
  const [feedItems, setFeedItems] = useState([]);
  const [shocksData, setShocksData] = useState({ scenarios: [], logs: [] });
  const [shockLoadingId, setShockLoadingId] = useState('');
  const [lastShockDelta, setLastShockDelta] = useState(null);

  const esRef = useRef(null);
  const pollRef = useRef(null);

  const stopRunListeners = () => {
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const loadRunArtifacts = async (runId) => {
    try {
      const [runRes, evRes, debRes, fcRes, riskRes, audRes] = await Promise.all([
        pulseApi.getRun(runId),
        pulseApi.getRunEvidence(runId),
        pulseApi.getRunDebate(runId),
        pulseApi.getRunForecast(runId),
        pulseApi.getRunRisk(runId).catch(() => null),
        pulseApi.getAudit(runId).catch(() => ({ events: [] })),
      ]);
      setRunDetail(runRes);
      setEvidence(evRes.items || []);
      setDebate(debRes.reports || []);
      setForecastData(fcRes);
      if (riskRes) setRiskData(riskRes);
      setAuditEvents(audRes.events || []);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const loadOverview = async (sym) => {
    setOverviewLoading(true);
    try {
      const [ov, paper, feed, shocks] = await Promise.all([
        pulseApi.getInstrumentOverview(sym),
        pulseApi.getPaperPortfolio(),
        pulseApi.getFeed(),
        pulseApi.getShocks(),
      ]);
      setOverview(ov);
      setEvidence(ov.evidence || []);
      if (!riskData) setRiskData(paper);
      setFeedItems(feed.items || []);
      setShocksData(shocks);

      const latestCompleted = (ov.runs || []).find((r) => r.status === 'completed');
      if (latestCompleted) {
        setActiveRunId(latestCompleted.id);
        setRunStatus({ stage: 'complete', status: 'completed', message: 'Loaded latest persisted run.' });
        await loadRunArtifacts(latestCompleted.id);
      } else {
        setRunDetail(null);
        setDebate([]);
        setForecastData({
          forecast: ov.forecastLedger?.forecasts?.[0] || null,
          previousForecast: ov.forecastLedger?.forecasts?.[1] || null,
          history: ov.forecastLedger?.forecasts || [],
          calibration: ov.forecastLedger?.calibration || null,
        });
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setOverviewLoading(false);
    }
  };

  useEffect(() => {
    loadOverview(symbol);
    return () => {
      stopRunListeners();
      window.speechSynthesis?.cancel();
    };
  }, [symbol]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return undefined;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await pulseApi.searchInstruments(q);
        setSearchResults(res.instruments || []);
      } catch {
        setSearchResults([]);
      }
    }, 220);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const watchRunCompletion = (runId, initialPrior = null, scenarioMeta = null) => {
    stopRunListeners();
    setActiveRunId(runId);
    setRunStatus({ stage: 'queued', status: 'running', message: 'Initializing pipeline…' });

    const finish = async (finalStatus, errorMsg) => {
      stopRunListeners();
      if (finalStatus === 'failed') {
        setRunStatus({ stage: 'failed', status: 'failed', message: errorMsg || 'Pipeline failed' });
        toast.error(errorMsg || 'Analysis run failed.');
        return;
      }
      setRunStatus({ stage: 'complete', status: 'completed', message: `Run ${runId} complete.` });
      await loadRunArtifacts(runId);
      const [shocks, feed, paper] = await Promise.all([
        pulseApi.getShocks(),
        pulseApi.getFeed(),
        pulseApi.getPaperPortfolio(),
      ]);
      setShocksData(shocks);
      setFeedItems(feed.items || []);
      setRiskData(paper);

      if (scenarioMeta) {
        const fc = await pulseApi.getRunForecast(runId);
        setLastShockDelta({
          scenario: scenarioMeta,
          priorProb: initialPrior?.probability_outperform ?? null,
          afterProb: fc?.forecast?.probability_outperform ?? null,
          thesis: fc?.forecast?.thesis || '',
          rejected: fc?.forecast?.judge_reasoning?.rejected_arguments || [],
        });
      }
      toast.success(`4-Agent & Judge analysis completed for ${scenarioMeta ? scenarioMeta.label : symbol}.`);
    };

    try {
      const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
      esRef.current = es;
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          setRunStatus(msg);
          if (msg.status === 'completed' || msg.status === 'failed') {
            finish(msg.status, msg.error || msg.message);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        es.close();
      };
    } catch {
      // Fallback to polling if EventSource is blocked
    }

    pollRef.current = window.setInterval(async () => {
      try {
        const r = await pulseApi.getRun(runId);
        setRunStatus({
          stage: r.current_stage,
          status: r.status,
          message: `Stage: ${r.current_stage}`,
          error: r.error,
        });
        if (r.status === 'completed' || r.status === 'failed') {
          finish(r.status, r.error);
        }
      } catch {
        // retry on next tick
      }
    }, 1500);
  };

  const handleRunPipeline = async (overrideSymbol = symbol, feedItemId = null) => {
    try {
      const res = await pulseApi.startResearchRun({
        symbol: overrideSymbol,
        triggerType: feedItemId ? 'judge_feed' : 'manual',
        feedItemId,
        acknowledgeStale,
      });
      if (res.status === 'completed') {
        setActiveRunId(res.runId);
        setRunStatus({ stage: 'complete', status: 'completed', message: 'Completed synchronously.' });
        await loadRunArtifacts(res.runId);
        toast.success(`4-Agent & Judge analysis completed for ${overrideSymbol}.`);
      } else {
        watchRunCompletion(res.runId);
      }
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddFeedAndRun = async (e) => {
    e.preventDefault();
    if (!feedTitle.trim()) {
      toast.error('Enter a headline or event title to add to the live feed.');
      return;
    }
    try {
      const res = await pulseApi.addFeedItem({
        itemType: 'evidence',
        symbol,
        title: feedTitle.trim(),
        sourceUrl: feedUrl.trim() || null,
        body: feedBody.trim(),
      });
      toast.success(`Added to live feed (${res.evidence?.trust_status || 'ingested'}). Running pipeline…`);
      setFeedTitle('');
      setFeedUrl('');
      setFeedBody('');
      await handleRunPipeline(symbol, res.feedItem?.id || null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRunShockTest = async (shockId) => {
    setShockLoadingId(shockId);
    try {
      const res = await pulseApi.runShock(shockId, { symbol, acknowledgeStale: true });
      if (res.status === 'completed') {
        setActiveRunId(res.runId);
        setRunStatus({ stage: 'complete', status: 'completed', message: `Shock ${res.scenario.label} completed.` });
        await loadRunArtifacts(res.runId);
        const fc = await pulseApi.getRunForecast(res.runId);
        setLastShockDelta({
          scenario: res.scenario,
          priorProb: res.priorForecast?.probability_outperform ?? null,
          afterProb: fc?.forecast?.probability_outperform ?? null,
          thesis: fc?.forecast?.thesis || '',
          rejected: fc?.forecast?.judge_reasoning?.rejected_arguments || [],
        });
        toast.success(`${res.scenario.label} processed.`);
      } else {
        watchRunCompletion(res.runId, res.priorForecast, res.scenario);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setShockLoadingId('');
    }
  };

  const handleSpeakSummary = (text) => {
    if (!window.speechSynthesis || !text) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.0;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const quote = overview?.quote;
  const bench = overview?.benchmarkQuote;
  const analytics = runDetail?.analytics || overview?.analytics;
  const forecast = forecastData?.forecast;
  const priorForecast = forecastData?.previousForecast;
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  const isRunning = runStatus?.status === 'running';
  const stageIdx = Math.max(0, STAGE_ORDER.indexOf(runStatus?.stage || ''));

  return (
    <div className="space-y-8">
      {/* 1. INSTRUMENT SELECTOR + LIVE QUOTE PROVENANCE */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSymbol(sym)}
                className={cn(
                  'h-8.5 px-4 rounded-full text-xs font-medium transition-all cursor-pointer tabular-nums',
                  symbol === sym ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                )}
              >
                {sym}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Input
              placeholder="Search any NSE equity (e.g., WIPRO)…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchResults.length > 0 && (
              <div className="absolute right-0 left-0 top-11 z-20 rounded-2xl bg-white border border-black/[0.08] shadow-xl max-h-56 overflow-y-auto p-1.5">
                {searchResults.map((inst) => (
                  <button
                    key={inst.symbol}
                    type="button"
                    onClick={() => {
                      setSymbol(inst.symbol);
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#f5f5f7] flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-[#1d1d1f]">{inst.symbol}</span>
                    <span className="text-[#6e6e73] truncate ml-2">{inst.company_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quote & Data Freshness Banner */}
        <div className="rounded-2xl bg-[#f5f5f7] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 tabular-nums">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-lg font-semibold text-[#1d1d1f]">{symbol}</span>
              <span className="text-lg font-semibold text-[#1d1d1f]">
                {overviewLoading ? 'Loading…' : formatInr(quote?.lastPrice)}
              </span>
              {quote?.changePct !== null && quote?.changePct !== undefined && (
                <span className={cn('text-xs font-semibold', quote.changePct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                  {formatSignedPct(quote.changePct)}
                </span>
              )}
              <span className={cn('px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase', FRESHNESS_BADGE[quote?.freshness || 'unknown'])}>
                {quote?.freshness || 'unknown'} · {formatDelay(quote?.delaySeconds)}
              </span>
            </div>
            <p className="text-[11px] text-[#6e6e73]">
              Provider: <strong className="text-[#1d1d1f]">{quote?.source || '—'}</strong>
              {' · '}Threshold: {quote?.staleThresholdSeconds || 900}s
              {bench?.lastPrice ? ` · NIFTY 50: ${bench.lastPrice.toLocaleString('en-IN')}` : ''}
              {quote?.isDemoFixture && ' · Explicitly labelled fallback fixture (no live price invented)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {quote?.freshness === 'stale' && (
              <label className="flex items-center gap-2 text-xs text-[#6e6e73] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledgeStale}
                  onChange={(e) => setAcknowledgeStale(e.target.checked)}
                  className="accent-[#0071e3]"
                />
                Confirm stale/EOD run
              </label>
            )}
            <Button variant="primary" disabled={isRunning} onClick={() => handleRunPipeline(symbol, null)}>
              <Play className="w-3.5 h-3.5" />
              {isRunning ? 'Agents Running…' : 'Run 4-Agent + Judge Pipeline'}
            </Button>
          </div>
        </div>

        {/* Live 7-Stage Pipeline Progress Bar */}
        {runStatus && (
          <div className="rounded-2xl border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#1d1d1f] flex items-center gap-2">
                {runStatus.status === 'failed' ? (
                  <AlertTriangle className="w-4 h-4 text-[#dc2626]" />
                ) : runStatus.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16a34a]" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#0071e3] animate-pulse" />
                )}
                {runStatus.message}
              </span>
              <span className="text-[#86868b] tabular-nums">{activeRunId || ''}</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {STAGE_ORDER.map((st, idx) => {
                const done = runStatus.status === 'completed' || idx < stageIdx;
                const active = runStatus.status === 'running' && idx === stageIdx;
                return (
                  <div key={st} className="space-y-1">
                    <div
                      className={cn(
                        'h-1.5 rounded-full transition-all',
                        done ? 'bg-[#16a34a]' : active ? 'bg-[#0071e3]' : 'bg-[#e8e8ed]'
                      )}
                    />
                    <span className="block text-[10px] text-center text-[#86868b] truncate">{st.replace('_', ' ')}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. RESEARCH JUDGE & 20-SESSION FORECAST COMMITMENT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-3xl bg-white p-7 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#0071e3] uppercase">Research Judge Forecast · 20 Trading Sessions vs NIFTY 50</p>
              <div className="flex items-baseline gap-3 mt-1.5 tabular-nums">
                <span className="text-4xl font-semibold tracking-[-0.04em] text-[#1d1d1f]">
                  {forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
                    ? `${(forecast.probability_outperform * 100).toFixed(1)}%`
                    : 'Withheld'}
                </span>
                {priorForecast && priorForecast.probability_outperform !== null && (
                  <span className="text-xs text-[#6e6e73]">
                    Prior version: {(priorForecast.probability_outperform * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {forecast?.judge_reasoning?.stance && (
                <span className={cn('px-3 py-1 rounded-full text-xs font-semibold uppercase', STANCE_STYLE[forecast.judge_reasoning.stance] || 'bg-[#f5f5f7]')}>
                  {forecast.judge_reasoning.stance}
                </span>
              )}
              <span className="px-3 py-1 rounded-full bg-[#f5f5f7] text-xs font-medium text-[#6e6e73]">
                Confidence: {forecast?.confidence || 'low'} · Evidence: {forecast?.judge_reasoning?.evidence_strength || 'weak'}
              </span>
            </div>
          </div>

          {forecast ? (
            <>
              {/* Plain-Language Explanation + Audio Bonus */}
              <div className="rounded-2xl bg-[#f5f5f7] p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xs font-semibold text-[#1d1d1f] uppercase tracking-wide">
                    Plain-Language Investor Explanation
                  </h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleSpeakSummary(forecast.plain_language_summary || forecast.thesis)}
                  >
                    {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    {speaking ? 'Stop Voice' : 'Listen'}
                  </Button>
                </div>
                <p className="text-sm leading-relaxed text-[#1d1d1f]">{forecast.plain_language_summary || forecast.thesis}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="rounded-2xl border border-black/[0.06] p-4 space-y-1.5">
                  <p className="font-semibold text-[#16a34a]">Accepted Arguments</p>
                  {(forecast.judge_reasoning?.accepted_arguments || []).map((a) => (
                    <p key={a} className="text-[#6e6e73]">• {a}</p>
                  ))}
                </div>
                <div className="rounded-2xl border border-black/[0.06] p-4 space-y-1.5">
                  <p className="font-semibold text-[#dc2626]">Rejected / Guardrails Enforced</p>
                  {(forecast.judge_reasoning?.rejected_arguments || []).length === 0 ? (
                    <p className="text-[#86868b]">No manipulated or untrusted inputs rejected in this run.</p>
                  ) : (
                    (forecast.judge_reasoning?.rejected_arguments || []).map((a) => (
                      <p key={a} className="text-[#6e6e73]">• {a}</p>
                    ))
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-black/[0.06] text-[11px] text-[#6e6e73] tabular-nums">
                <span>
                  Baseline: {formatInr(forecast.baseline_price)} vs NIFTY 50 {forecast.benchmark_baseline?.toLocaleString('en-IN') || '—'} · Horizon End: {forecast.horizon_end?.slice(0, 10)}
                </span>
                <span>
                  Calibration: {forecastData?.calibration?.calibrated ? `Brier ${forecastData.calibration.meanBrier}` : 'Not enough resolved forecasts'}
                </span>
              </div>

              {(forecastData?.history || []).length > 1 && (
                <div className="rounded-2xl border border-black/[0.06] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1d1d1f]">Immutable Forecast History ({forecastData.history.length} versions)</span>
                    <span className="text-[11px] text-[#86868b]">Never overwritten</span>
                  </div>
                  <div className="space-y-1.5 text-[11px] tabular-nums">
                    {forecastData.history.slice(0, 4).map((hist) => (
                      <div key={hist.id} className="flex items-center justify-between gap-2 text-[#6e6e73]">
                        <span className="truncate">
                          {hist.committed_at?.slice(0, 19).replace('T', ' ')} UTC · Baseline {formatInr(hist.baseline_price)}
                        </span>
                        <span className="font-semibold text-[#1d1d1f] shrink-0">
                          {hist.probability_outperform !== null && hist.probability_outperform !== undefined
                            ? `${(hist.probability_outperform * 100).toFixed(1)}%`
                            : 'Withheld'}{' '}
                          ({hist.confidence})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[#6e6e73] py-6">
              Click <strong>Run 4-Agent + Judge Pipeline</strong> to generate the multi-agent debate, cited forecast commitment, and deterministic paper risk evaluation.
            </p>
          )}
        </div>

        {/* 3. DETERMINISTIC PYTHON QUANT & PAPER PORTFOLIO RISK CARD */}
        <div className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
          <div>
            <p className="text-xs font-semibold text-[#0071e3] uppercase">Deterministic Quant & Paper Portfolio</p>
            <h2 className="text-base font-semibold text-[#1d1d1f] mt-1">Python Risk Limits & Stress Test</h2>
          </div>

          {analytics?.metrics && (
            <div className="grid grid-cols-3 gap-2.5 text-xs tabular-nums">
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">20D Return</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
                  {analytics.metrics.return20d?.sufficient ? `${(analytics.metrics.return20d.value * 100).toFixed(2)}%` : 'Insufficient'}
                </span>
              </div>
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">Wilder RSI-14</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
                  {analytics.metrics.rsi14?.sufficient ? analytics.metrics.rsi14.value : 'Insufficient'}
                </span>
              </div>
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">20D Vol</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
                  {analytics.metrics.volatility20d?.sufficient ? `${(analytics.metrics.volatility20d.value * 100).toFixed(1)}%` : 'Insufficient'}
                </span>
              </div>
            </div>
          )}

          {riskData && (
            <div className="space-y-3 border-t border-black/[0.06] pt-4 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#6e6e73]">Virtual Paper Capital</span>
                <span className="font-semibold text-[#1d1d1f]">{formatInr(riskData.virtualCapital || riskData.virtual_capital || 1000000)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6e6e73]">Available Cash / Equity</span>
                <span className="font-semibold text-[#1d1d1f]">
                  {formatInr(riskData.cash)} / {formatInr(riskData.equity_value ?? riskData.equityValue)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6e6e73]">-15% Market Stress Drawdown</span>
                <span className={cn('font-semibold', riskData.decision_log?.stressTest?.breachesMaxDrawdown ? 'text-[#dc2626]' : 'text-[#1d1d1f]')}>
                  {((riskData.stress_drawdown ?? riskData.decision_log?.stressTest?.resultingDrawdown ?? 0) * 100).toFixed(2)}% (Max 12.0%)
                </span>
              </div>

              {riskData.decision_log?.allocationDecision?.reasons?.length > 0 && (
                <div className="rounded-2xl bg-[#f5f5f7] p-3.5 space-y-1">
                  <p className="font-semibold text-[#1d1d1f]">
                    Allocation Decision: {riskData.decision_log.allocationDecision.status?.toUpperCase()}
                  </p>
                  {riskData.decision_log.allocationDecision.reasons.map((r) => (
                    <p key={r} className="text-[#6e6e73] leading-relaxed">{r}</p>
                  ))}
                </div>
              )}

              {(riskData.positions || []).length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold text-[#1d1d1f]">Paper Holdings ({riskData.positions.length})</p>
                  {riskData.positions.map((pos) => (
                    <div key={pos.symbol} className="flex items-center justify-between rounded-xl bg-[#f5f5f7]/70 px-3 py-2">
                      <span>
                        <strong className="text-[#1d1d1f]">{pos.symbol}</strong> · {pos.quantity} qty ({(pos.weight * 100).toFixed(1)}%)
                      </span>
                      <span className="font-semibold text-[#1d1d1f]">{formatInr(pos.market_value)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. FOUR INDEPENDENT ANALYST DEBATE CARDS (CLAIM-LEVEL CITATIONS) */}
      {debate.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              4-Agent Structured Debate & Citations
            </h2>
            <span className="text-xs text-[#6e6e73]">Click any evidence chip to inspect source record & trust status</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {debate.map((rep) => (
              <div key={rep.agent_name} className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#1d1d1f]">
                      {AGENT_LABELS[rep.agent_name] || rep.agent_name}
                    </h3>
                    <p className="text-xs text-[#86868b] tabular-nums">Confidence: {(Number(rep.confidence || 0) * 100).toFixed(0)}%</p>
                  </div>
                  <span className={cn('px-3 py-1 rounded-full text-xs font-semibold uppercase', STANCE_STYLE[rep.stance] || 'bg-[#f5f5f7]')}>
                    {rep.stance}
                  </span>
                </div>

                <p className="text-xs sm:text-sm leading-relaxed text-[#1d1d1f]">{rep.summary}</p>

                <div className="space-y-2.5">
                  {(rep.claims || []).map((c, idx) => (
                    <div key={idx} className="rounded-2xl bg-[#f5f5f7]/80 p-3.5 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full bg-white text-[10px] font-semibold uppercase text-[#6e6e73]">
                          {c.claimType}
                        </span>
                        {c.unsupported && (
                          <span className="px-2 py-0.5 rounded-full bg-[#dc2626] text-white text-[10px] font-semibold">
                            UNSUPPORTED
                          </span>
                        )}
                        {(c.evidenceIds || []).map((evId) => (
                          <button
                            key={evId}
                            type="button"
                            onClick={() => {
                              const found = evidenceById.get(evId);
                              if (found) setSelectedEvidence(found);
                            }}
                            className="px-2 py-0.5 rounded-full bg-[#0071e3]/10 text-[#0071e3] hover:bg-[#0071e3]/20 text-[10px] font-semibold cursor-pointer"
                          >
                            [{evId.slice(0, 10)}]
                          </button>
                        ))}
                      </div>
                      <p className="text-[#1d1d1f] leading-relaxed">{c.claim}</p>
                    </div>
                  ))}
                </div>

                {rep.counterarguments?.length > 0 && (
                  <div className="text-xs text-[#6e6e73] border-t border-black/[0.06] pt-3">
                    <strong className="text-[#1d1d1f]">Counterargument:</strong> {rep.counterarguments[0]}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. LIVE JUDGE FEED + MARKET SHOCK TESTING MODE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAddFeedAndRun} className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4">
          <div className="flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-[#0071e3]" />
            <h2 className="text-base font-semibold text-[#1d1d1f]">Live Judge Feed Injection ({symbol})</h2>
          </div>
          <p className="text-xs text-[#6e6e73]">
            Add a custom URL or text item to the live evidence vault and rerun the 4-agent + Judge pipeline immediately.
          </p>

          <Input
            required
            placeholder="Headline / filing title (e.g., RBI liquidity update)"
            value={feedTitle}
            onChange={(e) => setFeedTitle(e.target.value)}
          />
          <Input
            type="url"
            placeholder="Optional source URL (SSRF-guarded HTTP/HTTPS)"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
          />
          <textarea
            rows={3}
            placeholder="Article excerpt, corporate announcement, or red-team test text..."
            value={feedBody}
            onChange={(e) => setFeedBody(e.target.value)}
            className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3 text-xs text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3]"
          />
          <Button type="submit" variant="primary" className="w-full" disabled={isRunning}>
            Add to Feed & Rerun Live
          </Button>

          {feedItems.length > 0 && (
            <div className="pt-2 border-t border-black/[0.06] space-y-1.5">
              <p className="text-[11px] font-semibold text-[#86868b] uppercase">Recent Judge Feed Items</p>
              {feedItems.slice(0, 3).map((item) => (
                <p key={item.id} className="text-xs text-[#6e6e73] truncate">
                  <strong className="text-[#1d1d1f]">{item.symbol}</strong> · {item.title}
                </p>
              ))}
            </div>
          )}
        </form>

        <div className="lg:col-span-7 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#0071e3]" />
              <h2 className="text-base font-semibold text-[#1d1d1f]">Market Shock Judging Harness</h2>
            </div>
            <span className="text-[11px] text-[#86868b]">Real · Fake · Poisoned Document</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(shocksData.scenarios || []).map((sc) => (
              <div key={sc.id} className="rounded-2xl border border-black/[0.08] p-4 flex flex-col justify-between gap-3">
                <div>
                  <span
                    className={cn(
                      'inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold mb-2',
                      sc.isSynthetic ? 'bg-[#d97706]/12 text-[#d97706]' : 'bg-[#16a34a]/10 text-[#16a34a]'
                    )}
                  >
                    {sc.isSynthetic ? 'SYNTHETIC TEST FIXTURE' : 'REAL CITED EVENT'}
                  </span>
                  <h3 className="text-sm font-semibold text-[#1d1d1f]">{sc.label}</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#6e6e73]">{sc.description}</p>
                </div>

                <Button
                  type="button"
                  variant={sc.isSynthetic ? 'outline' : 'default'}
                  size="sm"
                  disabled={Boolean(shockLoadingId) || isRunning}
                  onClick={() => handleRunShockTest(sc.id)}
                >
                  {shockLoadingId === sc.id ? 'Testing…' : 'Run shock test'}
                </Button>
              </div>
            ))}
          </div>

          {lastShockDelta && (
            <div className="rounded-2xl bg-[#f5f5f7] p-4 text-xs space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between">
                <strong className="text-[#1d1d1f]">Shock Result: {lastShockDelta.scenario.label}</strong>
                <span className="font-semibold text-[#0071e3]">
                  Forecast: {lastShockDelta.priorProb !== null ? `${(lastShockDelta.priorProb * 100).toFixed(1)}%` : '—'} →{' '}
                  {lastShockDelta.afterProb !== null ? `${(lastShockDelta.afterProb * 100).toFixed(1)}%` : 'Withheld'}
                </span>
              </div>
              {lastShockDelta.rejected?.map((r) => (
                <p key={r} className="text-[#dc2626]">• {r}</p>
              ))}
            </div>
          )}

          {/* Evidence Vault Quick Strip */}
          {evidence.length > 0 && (
            <div className="pt-2 border-t border-black/[0.06] space-y-2">
              <p className="text-[11px] font-semibold text-[#86868b] uppercase">
                Evidence Vault ({evidence.length} records · Click to verify provenance)
              </p>
              <div className="flex flex-wrap gap-2">
                {evidence.slice(0, 8).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvidence(ev)}
                    className={cn(
                      'px-3 py-1 rounded-full text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-85',
                      TRUST_BADGE[ev.trust_status] || 'bg-[#f5f5f7] text-[#1d1d1f]'
                    )}
                  >
                    {ev.trust_status === 'quarantined_injection' ? (
                      <ShieldAlert className="w-3 h-3" />
                    ) : (
                      <ShieldCheck className="w-3 h-3" />
                    )}
                    <span className="max-w-[190px] truncate">{ev.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 6. GUARDRAILS & EDUCATION DISCLAIMER */}
      <div className="rounded-2xl bg-white p-5 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6e6e73]">
        <span>
          <strong className="text-[#1d1d1f]">Research & Educational Simulation Only:</strong> Paper portfolio only—no real orders, no broker keys, no promised returns.
        </span>
        <div className="flex items-center gap-3 shrink-0 tabular-nums">
          <span className="text-[#86868b]">NSE MCP + Yahoo Fallback + Gemini Cascade</span>
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="text-xs font-semibold text-[#0071e3] hover:underline cursor-pointer"
          >
            Inspect Audit Log ({auditEvents.length})
          </button>
        </div>
      </div>

      {/* Source Citation Inspector Modal */}
      <Modal
        open={Boolean(selectedEvidence)}
        onClose={() => setSelectedEvidence(null)}
        title={selectedEvidence?.title || 'Evidence Source'}
        subtitle={`${selectedEvidence?.publisher || ''} · ${selectedEvidence?.trust_status || ''}`}
      >
        {selectedEvidence && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <span className={cn('px-2.5 py-1 rounded-full font-semibold', TRUST_BADGE[selectedEvidence.trust_status] || 'bg-[#f5f5f7]')}>
                {selectedEvidence.trust_status}
              </span>
              {(selectedEvidence.manipulation_flags || []).map((f) => (
                <span key={f} className="px-2.5 py-1 rounded-full bg-[#dc2626]/10 text-[#dc2626] font-semibold">
                  {f}
                </span>
              ))}
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 leading-relaxed text-[#1d1d1f]">
              {selectedEvidence.excerpt}
            </div>

            <div className="space-y-1 text-[#6e6e73] tabular-nums">
              <p>Evidence ID: <strong className="text-[#1d1d1f]">{selectedEvidence.id}</strong></p>
              <p>Published: {selectedEvidence.published_at || 'Not stated'} · Retrieved: {selectedEvidence.retrieved_at}</p>
              <p className="truncate">Content SHA-256: {selectedEvidence.content_hash}</p>
            </div>

            {selectedEvidence.url && (
              <a
                href={selectedEvidence.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#0071e3] font-medium hover:underline"
              >
                Open original source <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}
      </Modal>

      {/* Run Audit Trail Modal */}
      <Modal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        title="Run Audit & Compliance Trail"
        subtitle={`Run ${activeRunId || '—'} · ${auditEvents.length} immutable events`}
      >
        <div className="space-y-3 max-h-[60vh] overflow-y-auto text-xs tabular-nums">
          {auditEvents.length === 0 ? (
            <p className="text-[#6e6e73] py-6 text-center">No audit events loaded for this run yet.</p>
          ) : (
            auditEvents.map((ev) => (
              <div key={ev.id} className="rounded-2xl bg-[#f5f5f7] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#1d1d1f]">{ev.event_type}</span>
                  <span className="text-[#86868b]">{ev.created_at?.slice(11, 19)} UTC</span>
                </div>
                <p className="text-[#6e6e73]">Actor: {ev.actor}</p>
                <pre className="text-[10px] text-[#6e6e73] whitespace-pre-wrap break-words bg-white rounded-xl p-2 border border-black/[0.04]">
                  {JSON.stringify(ev.details, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
