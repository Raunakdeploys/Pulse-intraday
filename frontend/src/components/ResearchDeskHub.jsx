import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  FlaskConical,
  Play,
  RotateCcw,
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
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { pulseApi } from '@/lib/api';
import { cn, formatDelay, formatInr, formatSignedPct } from '@/lib/utils';

const QUICK_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ETERNAL', 'TRENT', 'SBIN', 'HAL'];

const STAGE_ORDER = [
  'data_fetch',
  'normalisation',
  'analytics',
  'evidence_freeze',
  'independent_analysts',
  'bull_bear_research',
  'debate',
  'research_judge',
  'forecast_commit',
  'risk',
  'complete',
];

const AGENT_LABELS = {
  fundamental_analyst: 'Fundamental Analyst',
  quant_analyst: 'Quant Analyst',
  skeptic_news_analyst: 'Skeptic & News Analyst',
  manipulation_sentinel: 'Manipulation Sentinel',
  sentiment_analyst: 'Sentiment Analyst',
  macro_sector_analyst: 'Macro & Sector Analyst',
  bull_researcher: 'Bull Researcher',
  bear_researcher: 'Bear Researcher',
};

const STANCE_STYLE = {
  bullish: 'bg-[#16a34a]/10 text-[#16a34a]',
  bearish: 'bg-[#dc2626]/10 text-[#dc2626]',
  neutral: 'bg-[#e8e8ed] text-[#1d1d1f]',
  mixed: 'bg-[#0071e3]/10 text-[#0071e3]',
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

function readQuantDisplay(metrics) {
  if (!metrics) return { ret20: 'Insufficient', rsi14: 'Insufficient', vol20: 'Insufficient' };
  let ret20 = 'Insufficient';
  if (metrics.return20d?.sufficient && typeof metrics.return20d.value === 'number') {
    ret20 = `${(metrics.return20d.value * 100).toFixed(2)}%`;
  } else if (typeof metrics.returnsPct?.['20d'] === 'number') {
    ret20 = `${metrics.returnsPct['20d'].toFixed(2)}%`;
  }

  let rsi14 = 'Insufficient';
  if (typeof metrics.rsi14 === 'number') {
    rsi14 = String(metrics.rsi14);
  } else if (metrics.rsi14?.sufficient && typeof metrics.rsi14.value === 'number') {
    rsi14 = String(metrics.rsi14.value);
  }

  let vol20 = 'Insufficient';
  if (metrics.volatility20d?.sufficient && typeof metrics.volatility20d.value === 'number') {
    vol20 = `${(metrics.volatility20d.value * 100).toFixed(1)}%`;
  } else if (typeof metrics.annualizedVolatility20dPct === 'number') {
    vol20 = `${metrics.annualizedVolatility20dPct.toFixed(1)}%`;
  }

  return { ret20, rsi14, vol20 };
}

export default function ResearchDeskHub({ initialSymbol = 'RELIANCE' }) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [searchInput, setSearchInput] = useState('');
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [acknowledgeStale, setAcknowledgeStale] = useState(true);

  const [activeRunId, setActiveRunId] = useState(null);
  const [runStatus, setRunStatus] = useState(null);
  const [runDetail, setRunDetail] = useState(null);
  const [debatePayload, setDebatePayload] = useState(null);
  const [evidence, setEvidence] = useState([]);
  const [forecastData, setForecastData] = useState(null);
  const [evaluationData, setEvaluationData] = useState(null);
  const [riskData, setRiskData] = useState(null);
  const [decisionCard, setDecisionCard] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);

  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [summaryLang, setSummaryLang] = useState('en');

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

  const hydrateFromBundle = (bundle) => {
    if (!bundle) return;
    if (bundle.run) setRunDetail(bundle.run);
    if (bundle.evidence?.items) setEvidence(bundle.evidence.items);
    if (bundle.debate) setDebatePayload(bundle.debate);
    if (bundle.forecast) setForecastData(bundle.forecast);
    if (bundle.risk) setRiskData(bundle.risk);
    if (bundle.audit?.events) setAuditEvents(bundle.audit.events);
    if (bundle.evaluation) setEvaluationData(bundle.evaluation);
    if (bundle.decisionCard) setDecisionCard(bundle.decisionCard);
  };

  const loadRunArtifacts = async (runId) => {
    try {
      const [runRes, evRes, debRes, fcRes, riskRes, audRes, evalRes, cardRes] = await Promise.all([
        pulseApi.getRun(runId),
        pulseApi.getRunEvidence(runId),
        pulseApi.getRunDebate(runId),
        pulseApi.getRunForecast(runId),
        pulseApi.getRunRisk(runId).catch(() => null),
        pulseApi.getAudit(runId).catch(() => ({ events: [] })),
        pulseApi.getForecastEvaluation().catch(() => null),
        pulseApi.getRunDecisionCard(runId).catch(() => null),
      ]);
      setRunDetail(runRes);
      setEvidence(evRes.items || []);
      setDebatePayload(debRes);
      setForecastData(fcRes);
      if (riskRes) setRiskData(riskRes);
      setAuditEvents(audRes.events || []);
      if (evalRes) setEvaluationData(evalRes);
      if (cardRes) setDecisionCard(cardRes);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const loadOverview = async (sym) => {
    setOverviewLoading(true);
    try {
      const [ov, paper, feed, shocks, evalRes] = await Promise.all([
        pulseApi.getInstrumentOverview(sym),
        pulseApi.getPaperPortfolio(),
        pulseApi.getFeed(),
        pulseApi.getShocks(),
        pulseApi.getForecastEvaluation().catch(() => null),
      ]);
      setOverview(ov);
      setEvidence(ov.evidence || []);
      if (ov.instrument?.symbol && ov.instrument.symbol !== sym) {
        setSymbol(ov.instrument.symbol);
      }
      if (!riskData) setRiskData(paper);
      setFeedItems(feed.items || []);
      setShocksData(shocks);
      if (evalRes) setEvaluationData(evalRes);

      const latestRun = (ov.runs || [])[0];
      const latestCompleted = (ov.runs || []).find((r) => r.status === 'completed');
      const targetRun = latestRun?.status === 'failed' ? latestRun : latestCompleted;
      if (targetRun) {
        setActiveRunId(targetRun.id);
        setRunStatus({
          stage: targetRun.current_stage || 'complete',
          status: targetRun.status,
          message:
            targetRun.status === 'failed'
              ? `Last run paused/failed at ${targetRun.current_stage}. Resume safely from checkpoint.`
              : 'Loaded latest persisted multi-agent research run.',
          error: targetRun.error || null,
        });
        await loadRunArtifacts(targetRun.id);
      } else {
        setRunDetail(null);
        setDebatePayload(null);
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

  const watchRunCompletion = (runId, targetSymbol, initialPrior = null, scenarioMeta = null) => {
    stopRunListeners();
    setActiveRunId(runId);
    setRunStatus({ stage: 'queued', status: 'running', message: 'Initializing 11-stage research & debate pipeline…' });

    const finish = async (finalStatus, errorMsg) => {
      stopRunListeners();
      if (finalStatus === 'failed') {
        setRunStatus({ stage: 'failed', status: 'failed', message: errorMsg || 'Pipeline failed', error: errorMsg });
        await loadRunArtifacts(runId);
        toast.error(errorMsg || 'Analysis run failed. You can resume from the last checkpoint.');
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
      toast.success(`Multi-agent debate & forecast completed for ${scenarioMeta ? scenarioMeta.label : targetSymbol}.`);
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
        setRunDetail(r);
        setRunStatus({
          stage: r.current_stage,
          status: r.status,
          message: `Stage: ${String(r.current_stage || '').replace(/_/g, ' ')}`,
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

  const handleRunPipeline = async (overrideSymbol = symbol, feedItemId = null, submittedFeedItem = null) => {
    setRunStatus({
      stage: 'data_fetch',
      status: 'running',
      message: `Running 6 analysts & cross-model debate for ${overrideSymbol}…`,
    });
    try {
      const res = await pulseApi.startResearchRun({
        symbol: overrideSymbol,
        triggerType: submittedFeedItem || feedItemId ? 'judge_feed' : 'manual',
        feedItemId,
        submittedFeedItem,
        acknowledgeStale,
      });
      if (res.feedItem) {
        setFeedItems((prev) => [res.feedItem, ...prev.filter((item) => item.id !== res.feedItem.id)]);
      }
      const activeSym = res.symbol || overrideSymbol;
      if (res.status === 'completed') {
        setActiveRunId(res.runId);
        setRunStatus({ stage: 'complete', status: 'completed', message: 'Completed 11-stage research & debate pipeline.' });
        if (res.hydrated) {
          hydrateFromBundle(res.hydrated);
        } else {
          await loadRunArtifacts(res.runId);
          const paper = await pulseApi.getPaperPortfolio().catch(() => null);
          if (paper) setRiskData(paper);
        }
        toast.success(`Multi-agent debate & forecast completed for ${activeSym}.`);
      } else if (res.status === 'failed') {
        setActiveRunId(res.runId);
        if (res.hydrated) {
          hydrateFromBundle(res.hydrated);
        } else {
          await loadRunArtifacts(res.runId);
        }
        const failErr = res.hydrated?.run?.error || res.error || 'Pipeline failed partway. Check diagnostics and resume.';
        setRunStatus({ stage: res.currentStage || 'failed', status: 'failed', message: failErr, error: failErr });
        toast.error(failErr);
      } else {
        watchRunCompletion(res.runId, activeSym);
      }
    } catch (err) {
      setRunStatus({ stage: 'failed', status: 'failed', message: err.message, error: err.message });
      toast.error(err.message);
    }
  };

  const handleResumeRun = async () => {
    if (!activeRunId) return;
    setRunStatus({ stage: runDetail?.current_stage || 'queued', status: 'running', message: 'Resuming pipeline from checkpoint…' });
    try {
      const res = await pulseApi.resumeRun(activeRunId, { acknowledgeStale });
      const targetId = res.runId || activeRunId;
      if (res.status === 'completed') {
        setActiveRunId(targetId);
        setRunStatus({ stage: 'complete', status: 'completed', message: 'Resumed and completed from checkpoint.' });
        if (res.hydrated) {
          hydrateFromBundle(res.hydrated);
        } else {
          await loadRunArtifacts(targetId);
        }
        toast.success('Pipeline resumed cleanly from checkpoint.');
      } else if (res.status === 'failed') {
        if (res.hydrated) hydrateFromBundle(res.hydrated);
        else await loadRunArtifacts(targetId);
        const failErr = res.hydrated?.run?.error || res.error || 'Resume failed.';
        setRunStatus({ stage: res.currentStage || 'failed', status: 'failed', message: failErr, error: failErr });
        toast.error(failErr);
      } else {
        watchRunCompletion(targetId, res.symbol || symbol);
      }
    } catch (err) {
      setRunStatus({ stage: 'failed', status: 'failed', message: err.message, error: err.message });
      toast.error(err.message);
    }
  };

  const handleAddFeedAndRun = async (e) => {
    e.preventDefault();
    if (!feedTitle.trim()) {
      toast.error('Enter a headline or event title to add to the live feed.');
      return;
    }
    const payload = {
      itemType: 'evidence',
      symbol,
      title: feedTitle.trim(),
      sourceUrl: feedUrl.trim() || null,
      body: feedBody.trim(),
    };
    setFeedTitle('');
    setFeedUrl('');
    setFeedBody('');
    toast.info('Ingesting live feed submission & running multi-agent debate…');
    await handleRunPipeline(symbol, null, payload);
  };

  const handleRunShockTest = async (shockId) => {
    setShockLoadingId(shockId);
    try {
      const res = await pulseApi.runShock(shockId, { symbol, acknowledgeStale: true });
      if (res.status === 'completed') {
        setActiveRunId(res.runId);
        setRunStatus({ stage: 'complete', status: 'completed', message: `Shock ${res.scenario.label} completed.` });
        if (res.hydrated) {
          hydrateFromBundle(res.hydrated);
          setLastShockDelta({
            scenario: res.scenario,
            priorProb: res.priorForecast?.probability_outperform ?? null,
            afterProb: res.hydrated.forecast?.forecast?.probability_outperform ?? null,
            thesis: res.hydrated.forecast?.forecast?.thesis || '',
            rejected: res.hydrated.forecast?.forecast?.judge_reasoning?.rejected_arguments || [],
          });
        } else {
          await loadRunArtifacts(res.runId);
          const [fc, shocks, paper] = await Promise.all([
            pulseApi.getRunForecast(res.runId),
            pulseApi.getShocks(),
            pulseApi.getPaperPortfolio(),
          ]);
          setShocksData(shocks);
          setRiskData(paper);
          setLastShockDelta({
            scenario: res.scenario,
            priorProb: res.priorForecast?.probability_outperform ?? null,
            afterProb: fc?.forecast?.probability_outperform ?? null,
            thesis: fc?.forecast?.thesis || '',
            rejected: fc?.forecast?.judge_reasoning?.rejected_arguments || [],
          });
        }
        toast.success(`${res.scenario.label} processed.`);
      } else if (res.status === 'failed') {
        if (res.hydrated) hydrateFromBundle(res.hydrated);
        const failErr = res.hydrated?.run?.error || res.error || 'Shock test failed partway.';
        setRunStatus({ stage: res.currentStage || 'failed', status: 'failed', message: failErr, error: failErr });
        toast.error(failErr);
      } else {
        watchRunCompletion(res.runId, symbol, res.priorForecast, res.scenario);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setShockLoadingId('');
    }
  };

  const handleSpeakSummary = (text, lang = 'en-IN') => {
    if (!window.speechSynthesis || !text) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = 0.98;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const handleCustomSearchSubmit = (e) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    if (!cleaned) return;
    setSymbol(cleaned.toUpperCase());
    setSearchInput('');
  };

  const quote = overview?.quote;
  const bench = overview?.benchmarkQuote;
  const analytics = runDetail?.analytics || overview?.analytics;
  const quantDisplay = readQuantDisplay(analytics?.metrics);
  const forecast = forecastData?.forecast;
  const priorForecast = forecastData?.previousForecast;
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  const isRunning = runStatus?.status === 'running';
  const stageIdx = Math.max(0, STAGE_ORDER.indexOf(runStatus?.stage || ''));

  const analystReports =
    debatePayload?.analystReports?.length > 0
      ? debatePayload.analystReports
      : (debatePayload?.reports || []).filter((r) => !['bull_researcher', 'bear_researcher'].includes(r.agent_name));
  const bullReport =
    debatePayload?.bullReport || (debatePayload?.reports || []).find((r) => r.agent_name === 'bull_researcher');
  const bearReport =
    debatePayload?.bearReport || (debatePayload?.reports || []).find((r) => r.agent_name === 'bear_researcher');
  const debateRecord = debatePayload?.debate;
  const partialFailures = runDetail?.partialFailures || debatePayload?.partialFailures || [];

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
                  'glass-btn h-8.5 px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border',
                  symbol === sym
                    ? 'bg-[#141720]/82 text-white border-white/24 shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_10px_24px_rgba(0,113,227,0.28)]'
                    : 'bg-white/58 text-[#52525b] border-white/75 ring-1 ring-black/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_12px_rgba(15,23,42,0.06)] hover:bg-white/84 hover:border-[#93c5fd]/70 hover:text-[#1d1d1f] hover:shadow-[inset_0_1px_0_#ffffff,0_10px_22px_rgba(0,113,227,0.16)]'
                )}
              >
                {sym}
              </button>
            ))}
          </div>

          <form onSubmit={handleCustomSearchSubmit} className="flex items-center gap-2 w-full lg:w-96">
            <SymbolSearchInput
              value={searchInput}
              onChange={setSearchInput}
              onSelectInstrument={(inst) => {
                setSymbol(inst.symbol);
                setSearchInput('');
              }}
              placeholder="Search any NSE stock (Infosys, HDFC, Zomato, Trent, Dixon)…"
              className="flex-1"
            />
            <Button type="submit" variant="outline" size="sm" className="shrink-0">
              Load
            </Button>
          </form>
        </div>

        {overview?.resolutionNote && (
          <div className="rounded-2xl bg-[#0071e3]/8 px-4 py-2.5 text-xs text-[#0071e3] font-medium">
            {overview.resolutionNote}
          </div>
        )}

        {/* Quote & Data Freshness Banner */}
        <div className="rounded-2xl bg-[#f5f5f7] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 tabular-nums">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-lg font-semibold text-[#1d1d1f]">{symbol}</span>
              <span className="text-xs text-[#6e6e73]">{overview?.instrument?.company_name}</span>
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
              {quote?.fiftyTwoWeekHigh ? ` · 52W Range: ${formatInr(quote.fiftyTwoWeekLow)} – ${formatInr(quote.fiftyTwoWeekHigh)}` : ''}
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
            {(runStatus?.status === 'failed' || runDetail?.recoverable) && !isRunning && (
              <Button variant="outline" onClick={handleResumeRun}>
                <RotateCcw className="w-3.5 h-3.5" />
                Resume Checkpoint
              </Button>
            )}
            <Button variant="primary" disabled={isRunning} onClick={() => handleRunPipeline(symbol, null)}>
              <Play className="w-3.5 h-3.5" />
              {isRunning ? 'Debate Running…' : 'Run 6-Analyst + Debate Pipeline'}
            </Button>
          </div>
        </div>

        {/* Screener-Style Key Ratios Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 border border-black/[0.06] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] bg-white text-xs tabular-nums overflow-hidden">
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">Day High / Low</span>
            <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
              {quote?.high ? `${formatInr(quote.high)} / ${formatInr(quote.low)}` : '—'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">52W High / Low</span>
            <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
              {quote?.fiftyTwoWeekHigh ? `${formatInr(quote.fiftyTwoWeekHigh)} / ${formatInr(quote.fiftyTwoWeekLow)}` : '—'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">20D Return</span>
            <span className={cn('font-semibold mt-0.5 block', Number(analytics?.metrics?.return20dPct ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
              {quantDisplay.ret20}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">vs NIFTY 50</span>
            <span className={cn('font-semibold mt-0.5 block', Number(analytics?.metrics?.relativeReturn20dPct ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
              {typeof analytics?.metrics?.relativeReturn20dPct === 'number' ? `${analytics.metrics.relativeReturn20dPct >= 0 ? '+' : ''}${analytics.metrics.relativeReturn20dPct.toFixed(2)}%` : '—'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">RSI-14</span>
            <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{quantDisplay.rsi14}</span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">20D Volatility</span>
            <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{quantDisplay.vol20}</span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">Beta / Max DD</span>
            <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
              {analytics?.metrics?.betaVsNifty ?? '—'} · {typeof analytics?.metrics?.maxDrawdownPct === 'number' ? `${analytics.metrics.maxDrawdownPct.toFixed(1)}%` : '—'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-[#6e6e73] block">Paper Action</span>
            <span
              className={cn(
                'font-semibold mt-0.5 block',
                decisionCard?.riskPlan?.suggestedPosition?.quantity > 0
                  ? 'text-[#16a34a]'
                  : forecast?.judge_reasoning?.stance === 'bearish'
                    ? 'text-[#dc2626]'
                    : 'text-[#1d1d1f]'
              )}
            >
              {decisionCard?.riskPlan?.suggestedPosition?.quantity > 0
                ? `BUY ${decisionCard.riskPlan.suggestedPosition.quantity} qty`
                : forecast?.judge_reasoning?.stance === 'bearish'
                  ? 'AVOID'
                  : 'HOLD / WAIT'}
            </span>
          </div>
        </div>

        {/* Live 11-Stage Pipeline Progress Bar */}
        {runStatus && (
          <div className="rounded-2xl border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-3">
              <span className="font-semibold text-[#1d1d1f] flex items-center gap-2">
                {runStatus.status === 'failed' ? (
                  <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0" />
                ) : runStatus.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16a34a] shrink-0" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#0071e3] animate-pulse shrink-0" />
                )}
                <span className="truncate">{runStatus.message}</span>
              </span>
              <span className="text-[#86868b] tabular-nums shrink-0">{activeRunId || ''}</span>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-11 gap-1.5">
              {STAGE_ORDER.map((st, idx) => {
                const stObj = (runDetail?.stages || []).find((s) => s.stage === st);
                const done = runStatus.status === 'completed' || stObj?.status === 'completed' || (runStatus.status === 'running' && idx < stageIdx);
                const failed = stObj?.status === 'failed' || (runStatus.status === 'failed' && st === runStatus.stage);
                const active = runStatus.status === 'running' && idx === stageIdx;
                return (
                  <div key={st} className="space-y-1">
                    <div
                      className={cn(
                        'h-1.5 rounded-full transition-all',
                        failed ? 'bg-[#dc2626]' : done ? 'bg-[#16a34a]' : active ? 'bg-[#0071e3]' : 'bg-[#e8e8ed]'
                      )}
                    />
                    <span className="block text-[9px] text-center text-[#86868b] truncate">
                      {st.replace(/_/g, ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {partialFailures.length > 0 && (
          <div className="rounded-2xl bg-[#d97706]/10 px-4 py-3 text-xs text-[#92400e] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
            <div>
              <strong>Partial Run Disclosure:</strong> {partialFailures.length} non-blocking agent(s) returned errors ({partialFailures.map((f) => f.agent).join(', ')}). Outputs were marked failed honestly—never fabricated.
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
              <div className="rounded-2xl bg-[#f5f5f7] p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#1d1d1f] uppercase tracking-wide">
                    Plain-Language Investor Explanation
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="glass-pill-track inline-flex rounded-full bg-[#e8ecf2]/75 p-0.5 border border-black/[0.06] text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSummaryLang('en')}
                        className={cn(
                          'glass-btn px-3 py-1 rounded-full font-medium cursor-pointer border',
                          summaryLang === 'en'
                            ? 'bg-[#141720]/90 text-white border-white/18'
                            : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
                        )}
                      >
                        EN
                      </button>
                      <button
                        type="button"
                        onClick={() => setSummaryLang('hi')}
                        className={cn(
                          'glass-btn px-3 py-1 rounded-full font-medium cursor-pointer border',
                          summaryLang === 'hi'
                            ? 'bg-[#141720]/90 text-white border-white/18'
                            : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
                        )}
                      >
                        हिन्दी
                      </button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const textToRead =
                          summaryLang === 'hi' && forecast.judge_reasoning?.plain_language_hindi
                            ? forecast.judge_reasoning.plain_language_hindi
                            : forecast.plain_language_summary || forecast.thesis;
                        handleSpeakSummary(textToRead, summaryLang === 'hi' ? 'hi-IN' : 'en-IN');
                      }}
                    >
                      {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {speaking ? 'Stop Voice' : 'Listen'}
                    </Button>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-[#1d1d1f]">
                  {summaryLang === 'hi'
                    ? forecast.judge_reasoning?.plain_language_hindi ||
                      `${symbol} (${forecast.judge_reasoning?.stance || 'neutral'}): संभावित आउटपरफॉर्मेंस ${forecast.probability_outperform !== null ? `${(forecast.probability_outperform * 100).toFixed(1)}%` : 'रोका गया'} है। यह केवल शैक्षिक पेपर रिसर्च है, SEBI निवेश सलाह नहीं।`
                    : forecast.plain_language_summary || forecast.thesis}
                </p>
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
                  Memory: {forecast.judge_reasoning?.memory_records_consulted ?? 0} prior · Calibration:{' '}
                  {evaluationData?.calibrated
                    ? `Brier ${evaluationData.meanBrierScore}`
                    : `${evaluationData?.resolvedCount ?? 0} resolved (uncalibrated)`}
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
              Click <strong>Run 6-Analyst + Debate Pipeline</strong> to run all 6 independent analysts, the 2-round Bull vs Bear debate, Debate Moderator audit, Research Judge commitment, and paper portfolio risk limits.
            </p>
          )}
        </div>

        {/* 3. DETERMINISTIC QUANT & PAPER PORTFOLIO RISK CARD */}
        <div className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
          <div>
            <p className="text-xs font-semibold text-[#0071e3] uppercase">Deterministic Quant & Paper Portfolio</p>
            <h2 className="text-base font-semibold text-[#1d1d1f] mt-1">Risk Limits & Adverse Stress Test</h2>
          </div>

          {analytics?.metrics && (
            <div className="grid grid-cols-3 gap-2.5 text-xs tabular-nums">
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">20D Return</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{quantDisplay.ret20}</span>
              </div>
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">Wilder RSI-14</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{quantDisplay.rsi14}</span>
              </div>
              <div className="rounded-2xl bg-[#f5f5f7] p-3">
                <span className="text-[#86868b] block">20D Vol</span>
                <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{quantDisplay.vol20}</span>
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

              {decisionCard && (
                <div className="rounded-2xl border border-black/[0.08] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1d1d1f]">Decision Plan & Guardrails</span>
                    <span className="text-[11px] text-[#6e6e73]">
                      {decisionCard.riskPlan?.suggestedPosition
                        ? `Suggested ${decisionCard.riskPlan.suggestedPosition.quantity} qty`
                        : 'Hold / Wait'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl bg-[#16a34a]/[0.06] px-2.5 py-2">
                      <span className="text-[#16a34a] font-semibold block">Upside Band</span>
                      <span className="text-[#1d1d1f] tabular-nums">
                        {decisionCard.upsideScenario?.indicativeTargetPrice
                          ? `${formatInr(decisionCard.upsideScenario.indicativeTargetPrice)} (+${decisionCard.upsideScenario.illustrativeHorizonBandPct}%)`
                          : '—'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-[#dc2626]/[0.06] px-2.5 py-2">
                      <span className="text-[#dc2626] font-semibold block">Volatility Stop</span>
                      <span className="text-[#1d1d1f] tabular-nums">
                        {decisionCard.downsideScenario?.indicativeStopPrice
                          ? `${formatInr(decisionCard.downsideScenario.indicativeStopPrice)} (-${decisionCard.downsideScenario.volatilityStopPct}%)`
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {decisionCard.humanReviewEscalation?.requiresHumanReview && (
                    <p className="text-[11px] text-[#92400e] bg-[#d97706]/12 rounded-xl px-2.5 py-1.5">
                      Human Review Required: {decisionCard.humanReviewEscalation.reasons?.[0] || 'Material risk/conflict detected.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. ROUND 1 & 2 BULL VS BEAR DEBATE + DEBATE MODERATOR SYNTHESIS */}
      {(bullReport || bearReport || debateRecord) && (
        <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#0071e3] uppercase">2-Round Cross-Model Adversarial Debate & Moderator Audit</p>
              <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1d1d1f] mt-0.5">
                Bull vs Bear Theses, Rebuttals & Moderator Consensus
              </h2>
            </div>
            <span className="text-xs text-[#6e6e73] tabular-nums">
              Rounds: {debateRecord?.roundsCompleted ?? 2} · Disputed: {debateRecord?.disputedClaims?.length ?? 0} · Unsupported: {debateRecord?.unsupportedClaims?.length ?? 0}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bullReport && (
              <div className="rounded-2xl border border-[#16a34a]/20 bg-[#16a34a]/[0.03] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-semibold text-[#16a34a] block">Bull Researcher (Round 1)</span>
                    <span className="text-[11px] text-[#6e6e73]">{bullReport.model_name || debateRecord?.bullModel || 'primary model'}</span>
                  </div>
                  <span className="text-xs text-[#6e6e73] tabular-nums">Conf: {(Number(bullReport.confidence || 0) * 100).toFixed(0)}%</span>
                </div>
                <p className="text-xs leading-relaxed text-[#1d1d1f]">{bullReport.summary}</p>
                {debateRecord?.bullRebuttal?.response && (
                  <div className="rounded-xl bg-white p-3 text-xs space-y-1 border border-black/[0.04]">
                    <span className="font-semibold text-[#1d1d1f] block">Round 2 Rebuttal</span>
                    <p className="text-[#6e6e73] leading-relaxed">{debateRecord.bullRebuttal.response}</p>
                  </div>
                )}
              </div>
            )}

            {bearReport && (
              <div className="rounded-2xl border border-[#dc2626]/20 bg-[#dc2626]/[0.03] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-semibold text-[#dc2626] block">Bear Researcher (Round 1)</span>
                    <span className="text-[11px] text-[#6e6e73]">{bearReport.model_name || debateRecord?.bearModel || 'challenger model'}</span>
                  </div>
                  <span className="text-xs text-[#6e6e73] tabular-nums">Conf: {(Number(bearReport.confidence || 0) * 100).toFixed(0)}%</span>
                </div>
                <p className="text-xs leading-relaxed text-[#1d1d1f]">{bearReport.summary}</p>
                {debateRecord?.bearRebuttal?.response && (
                  <div className="rounded-xl bg-white p-3 text-xs space-y-1 border border-black/[0.04]">
                    <span className="font-semibold text-[#1d1d1f] block">Round 2 Rebuttal</span>
                    <p className="text-[#6e6e73] leading-relaxed">{debateRecord.bearRebuttal.response}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {debateRecord && (
            <div className="rounded-2xl bg-[#f5f5f7] p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#1d1d1f]">Debate Moderator Summary</span>
              </div>
              <p className="text-[#1d1d1f] leading-relaxed">{debateRecord.moderatorSummary}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <div>
                  <span className="font-semibold text-[#1d1d1f] block mb-1">Shared Conclusions</span>
                  {(debateRecord.sharedConclusions || []).map((c) => (
                    <p key={c} className="text-[#6e6e73]">• {c}</p>
                  ))}
                </div>
                <div>
                  <span className="font-semibold text-[#1d1d1f] block mb-1">Disputed Claims</span>
                  {(debateRecord.disputedClaims || []).length === 0 ? (
                    <p className="text-[#86868b]">No major disagreements remaining.</p>
                  ) : (
                    (debateRecord.disputedClaims || []).map((d, idx) => (
                      <p key={idx} className="text-[#6e6e73]">
                        • <strong className="text-[#1d1d1f]">{d.topic}:</strong> {d.bullPosition} vs {d.bearPosition}
                      </p>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. SIX INDEPENDENT ANALYST CARDS (CLAIM-LEVEL CITATIONS) */}
      {analystReports.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              6 Independent Analyst Desk Reports ({analystReports.length})
            </h2>
            <span className="text-xs text-[#6e6e73]">Click any evidence chip to inspect source record & trust status</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {analystReports.map((rep) => (
              <div key={rep.agent_name} className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#1d1d1f]">
                      {AGENT_LABELS[rep.agent_name] || rep.agent_name}
                    </h3>
                    <p className="text-xs text-[#86868b] tabular-nums">
                      Confidence: {(Number(rep.confidence || 0) * 100).toFixed(0)}% · {rep.model_name || 'gemini'}
                    </p>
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
                      {c.citedPassage && (
                        <p className="text-[11px] text-[#6e6e73] bg-white rounded-xl px-2.5 py-1.5 border border-black/[0.04]">
                          <strong className="text-[#1d1d1f]">
                            Passage{c.evidenceIds?.[0] && evidenceById.get(c.evidenceIds[0]) ? ` (${evidenceById.get(c.evidenceIds[0]).publisher})` : ''}:
                          </strong>{' '}
                          “{c.citedPassage}”
                        </p>
                      )}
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

      {/* 6. LIVE JUDGE FEED + MARKET SHOCK TESTING MODE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAddFeedAndRun} className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4">
          <div className="flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-[#0071e3]" />
            <h2 className="text-base font-semibold text-[#1d1d1f]">Live Judge Feed Injection ({symbol})</h2>
          </div>
          <p className="text-xs text-[#6e6e73]">
            Add a custom URL or text item to the live evidence vault and rerun the 6-analyst + debate pipeline immediately.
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

      {/* 7. GUARDRAILS & EDUCATION DISCLAIMER */}
      <div className="rounded-2xl bg-white p-5 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6e6e73]">
        <span>
          <strong className="text-[#1d1d1f]">Research & Educational Simulation Only:</strong> Paper portfolio only—no real orders, no broker keys, no promised returns, not SEBI investment advice.
        </span>
        <div className="flex items-center gap-3 shrink-0 tabular-nums">
          <span className="text-[#86868b]">NSE MCP + Bhavcopy + Yahoo + Gemini</span>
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
