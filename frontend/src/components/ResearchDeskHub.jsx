import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Compass,
  ExternalLink,
  FileSearch,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import HeroStockTerminal from '@/components/HeroStockTerminal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DualLayerBox,
  FourQuestionMetricGrid,
  GlossaryModal,
  GlossaryTerm,
  ReportSection,
} from '@/components/ui/MetricExplainer';
import { Modal } from '@/components/ui/modal';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import {
  ActionAndScenariosInfographic,
  DebateInfographic,
  EpistemicBadge,
  EvidenceQualityInfographic,
  ForecastInfographic,
  FundamentalHealthInfographic,
  MarketOverviewInfographic,
  NewsAuditInfographic,
  PortfolioRiskInfographic,
  QualityGateScorecard,
  TechnicalHealthInfographics,
} from '@/components/ResearchInfographics';
import { pulseApi } from '@/lib/api';
import { buildFourQuestionMetrics, unwrapMetricNumber } from '@/lib/financialExplainers';
import { formatIstTimestamp, normalizeSymbolCode, validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatInr, formatSignedPct } from '@/lib/utils';

const QUICK_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ETERNAL', 'TRENT', 'SBIN', 'HAL'];

const SCREENER_TABS = [
  { id: 'overview', label: 'Overview & Action Guide' },
  { id: 'financials', label: 'Financials & Ratios' },
  { id: 'technicals', label: 'Charts & Technicals' },
  { id: 'debate', label: 'Bull vs Bear Debate' },
  { id: 'risk_evidence', label: 'Forecast, Risk & Quality Gate' },
  { id: 'full_report', label: 'Full Report (1–12)' },
];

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
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [summaryLang, setSummaryLang] = useState('en');
  const [fundamentals, setFundamentals] = useState(null);
  const [fundamentalsHistory, setFundamentalsHistory] = useState([]);
  const [skills, setSkills] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedMetricId, setSelectedMetricId] = useState(undefined);

  // Live Feed & Market Shock state
  const [feedTitle, setFeedTitle] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedBody, setFeedBody] = useState('');
  const [feedItems, setFeedItems] = useState([]);
  const [shocksData, setShocksData] = useState({ scenarios: [], logs: [] });
  const [shockLoadingId, setShockLoadingId] = useState('');
  const [lastShockDelta, setLastShockDelta] = useState(null);
  const [decisionSubmitting, setDecisionSubmitting] = useState('');
  const [decisionResult, setDecisionResult] = useState(null);

  const esRef = useRef(null);
  const pollRef = useRef(null);
  const inspectorRef = useRef(null);
  const qualityGateRef = useRef(null);
  const overviewSeqRef = useRef(0);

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
    if (bundle.fundamentals !== undefined) setFundamentals(bundle.fundamentals);
    if (bundle.fundamentalsHistory) setFundamentalsHistory(bundle.fundamentalsHistory);
    if (bundle.skills) setSkills(bundle.skills);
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
      setDecisionCard(cardRes || null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const loadOverview = async (sym) => {
    const reqSeq = ++overviewSeqRef.current;
    setOverviewLoading(true);
    // Clear previous instrument run/decision artifacts immediately so symbols never mix
    setDecisionCard(null);
    setDecisionResult(null);
    setRunDetail(null);
    setDebatePayload(null);
    setRunStatus(null);
    try {
      const [ov, paper, feed, shocks, evalRes] = await Promise.all([
        pulseApi.getInstrumentOverview(sym),
        pulseApi.getPaperPortfolio(),
        pulseApi.getFeed(),
        pulseApi.getShocks(),
        pulseApi.getForecastEvaluation().catch(() => null),
      ]);
      if (reqSeq !== overviewSeqRef.current) return;
      setOverview(ov);
      setEvidence(ov.evidence || []);
      setFundamentals(ov.fundamentals || null);
      setFundamentalsHistory(ov.fundamentalsHistory || []);
      setSkills(ov.skills || null);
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
        setDecisionCard(null);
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
      if (reqSeq === overviewSeqRef.current) {
        setOverviewLoading(false);
      }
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

  const rawQuote = overview?.quote;
  const quoteMatchesSymbol =
    rawQuote && (!rawQuote.symbol || normalizeSymbolCode(rawQuote.symbol) === normalizeSymbolCode(symbol));
  const quote = quoteMatchesSymbol ? rawQuote : null;
  const quoteIntegrity = validateQuoteIntegrity({
    symbol,
    exchange: overview?.instrument?.exchange || 'NSE',
    quote,
  });
  const bench = overview?.benchmarkQuote;
  const analytics = runDetail?.analytics || overview?.analytics;
  const forecast = forecastData?.forecast;
  const priorForecast = forecastData?.previousForecast;
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  const isRunning = runStatus?.status === 'running';
  const stageIdx = Math.max(0, STAGE_ORDER.indexOf(runStatus?.stage || ''));

  const analystReports =
    debatePayload?.analystReports?.length > 0
      ? debatePayload.analystReports
      : (debatePayload?.reports || []).filter(
          (r) =>
            !['bull_researcher', 'bear_researcher', 'nvidia_debate_challenger', 'nvidia_reasoning_advisor'].includes(
              r.agent_name
            )
        );
  const bullReport =
    debatePayload?.bullReport || (debatePayload?.reports || []).find((r) => r.agent_name === 'bull_researcher');
  const bearReport =
    debatePayload?.bearReport || (debatePayload?.reports || []).find((r) => r.agent_name === 'bear_researcher');
  const nvidiaDebateReport =
    debatePayload?.nvidiaDebateReport ||
    (debatePayload?.reports || []).find((r) => r.agent_name === 'nvidia_debate_challenger') ||
    null;
  const nvidiaReasoningReport =
    debatePayload?.nvidiaReasoningReport ||
    (debatePayload?.reports || []).find((r) => r.agent_name === 'nvidia_reasoning_advisor') ||
    null;
  const nvidiaConfigured = Boolean(debatePayload?.nvidiaConfigured);
  const debateRecord = debatePayload?.debate;
  const partialFailures = runDetail?.partialFailures || debatePayload?.partialFailures || [];
  const qualityGate =
    forecast?.judge_reasoning?.qualityGate ||
    debatePayload?.qualityGate ||
    forecastData?.qualityGate ||
    null;
  const sectorAudit = qualityGate?.sectorAudit || overview?.sectorAudit || null;
  const newsAudit = qualityGate?.newsAudit || overview?.newsAudit || null;
  const forecastControl = qualityGate?.forecastControl || null;

  const fourQuestionMetrics = useMemo(
    () => buildFourQuestionMetrics({ symbol, quote, analytics, riskData }),
    [symbol, quote, analytics, riskData]
  );

  const probPct =
    forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
      ? Number((forecast.probability_outperform * 100).toFixed(1))
      : null;

  const rsiVal = unwrapMetricNumber(analytics?.metrics?.rsi14);
  const sma20Val = analytics?.metrics?.sma20?.sufficient
    ? analytics.metrics.sma20.value.sma
    : typeof analytics?.metrics?.sma20 === 'number'
      ? analytics.metrics.sma20
      : null;
  const sma50Val = analytics?.metrics?.sma50?.sufficient
    ? analytics.metrics.sma50.value.sma
    : typeof analytics?.metrics?.sma50 === 'number'
      ? analytics.metrics.sma50
      : null;
  const excess20Val = analytics?.metrics?.benchmarkRelative20d?.sufficient
    ? analytics.metrics.benchmarkRelative20d.value.excessReturn20d * 100
    : analytics?.metrics?.excessReturnVsNifty20dPct ?? null;
  const volRatioVal = analytics?.metrics?.volumeVs20d?.sufficient ? analytics.metrics.volumeVs20d.value.ratio : null;

  const paperActionText =
    decisionCard?.riskPlan?.suggestedPosition?.quantity > 0
      ? `PAPER BUY ${decisionCard.riskPlan.suggestedPosition.quantity} qty`
      : forecast?.judge_reasoning?.stance === 'bearish'
        ? 'AVOID / STAY IN CASH'
        : 'HOLD / WAIT IN CASH';

  const bigPicturePlain = forecast
    ? `${symbol} last traded at ${formatInr(quote?.lastPrice)}${quote?.changePct !== null && quote?.changePct !== undefined ? ` (${formatSignedPct(quote.changePct)} today)` : ''}. After 6 specialist checks and a Bull vs Bear debate, the Research Judge estimates a ${probPct !== null ? `${probPct}%` : 'withheld'} chance of ${symbol} beating NIFTY 50 over the next 4 weeks (${forecast.judge_reasoning?.stance || 'neutral'} stance). Current paper-portfolio action: ${paperActionText}.`
    : `${symbol} last traded at ${formatInr(quote?.lastPrice)}. Run the 6-analyst & debate pipeline above to generate a full Bull vs Bear debate, 4-week NIFTY 50 outperformance forecast, and paper-portfolio risk check.`;

  const understandStockPlain = `${symbol} (${overview?.instrument?.company_name || 'NSE Equity'}) operates in ${overview?.instrument?.sector || 'Equities'}. ${excess20Val !== null ? (excess20Val >= 0 ? `Over the past 20 trading days, the stock gained ${excess20Val.toFixed(2)} percentage points more than the NIFTY 50 index.` : `Over the past 20 trading days, the stock trailed the NIFTY 50 index by ${Math.abs(excess20Val).toFixed(2)} percentage points.`) : 'We compare its daily movement directly against the NIFTY 50 index so you can see whether it is leading or lagging the broader Indian market.'}`;

  const financialHealthPlain = fundamentals
    ? `Latest audited financial snapshot (${fundamentals.fiscalPeriod}) shows revenue of ${fundamentals.revenue ?? '—'} and net profit of ${fundamentals.netProfit ?? '—'}, trading at a P/E of ${fundamentals.peRatio ?? '—'} with ${fundamentals.roe !== null ? `${fundamentals.roe}% ROE` : 'reported margins'}.`
    : `Live exchange feeds give prices and corporate actions, not full quarterly profit-and-loss statements. Until audited filings are ingested for ${symbol}, valuation ratios (P/E, P/B, ROE, NIM/GNPA) remain honestly blank rather than guessed.`;

  const technicalHealthPlain = `${quote?.lastPrice && sma20Val ? (quote.lastPrice >= sma20Val ? `${symbol} is trading above its 20-day average (${formatInr(sma20Val)}), pointing to an upward short-term trend.` : `${symbol} is trading below its 20-day average (${formatInr(sma20Val)}), showing short-term selling pressure.`) : 'Moving-average lines track the average price paid over 20 and 50 days.'} ${rsiVal !== null ? `Momentum (RSI-14) sits at ${rsiVal.toFixed(1)}` : ''}${volRatioVal !== null ? ` with trading volume at ${volRatioVal.toFixed(2)}× of its 20-day average.` : '.'}`;

  const debatePlain =
    bullReport || bearReport
      ? `Two separate AI models debated ${symbol} across 2 rounds—one arguing why it could beat NIFTY 50, the other hunting for risks and flaws—before an independent Judge scored only the claims backed by verified evidence.`
      : 'Once you run the research pipeline, this section places the strongest Bull case and Bear case side-by-side and shows exactly why the Judge accepted or rejected each claim.';

  const forecastPlain = forecast
    ? `Instead of guessing an exact rupee price target, the system predicts the probability (${probPct !== null ? `${probPct}%` : 'withheld'}) that ${symbol} outperforms NIFTY 50 over the next 20 trading sessions—and saves every version permanently.`
    : 'A 4-week (20-session) benchmark outperformance forecast will appear here after running the pipeline.';

  const riskPlain = riskData
    ? `Your ₹10,00,000 virtual paper portfolio keeps at least 20% in cash, caps any single stock at 20%, caps any sector at 35%, and blocks new buys if a -15% market crash pushes portfolio drawdown past 12%.`
    : 'Portfolio risk limits and stop-loss protection guard against oversized losses.';

  const evidencePlain = `Every number and claim is tracked to its exact source: ${evidence.length} stored evidence items, deterministic Python/JS quant calculations, and automatic quarantine for unverified rumours or prompt-injection tricks.`;

  // Section 09: Measurable "What Would Change Our Mind?" triggers
  const invalidationTriggers = useMemo(() => {
    const items = [];
    if (Array.isArray(forecast?.invalidation_conditions)) {
      forecast.invalidation_conditions.forEach((cond, idx) => {
        items.push({
          id: `fc-${idx}`,
          category: 'Research Judge Condition',
          trigger: cond,
          meaning: 'This measurable shift directly breaks the core assumption behind the current 4-week thesis.',
          tone: 'warning',
        });
      });
    }
    if (decisionCard?.downsideScenario?.indicativeStopPrice) {
      items.push({
        id: 'vol-stop',
        category: 'Hard Volatility Stop-Loss',
        trigger: `Daily close below ${formatInr(decisionCard.downsideScenario.indicativeStopPrice)} (-${decisionCard.downsideScenario.volatilityStopPct}% from entry)`,
        meaning: 'Limits paper loss per trade to ≤1.5% of virtual portfolio capital and invalidates bullish entry timing.',
        tone: 'negative',
      });
    }
    if (analytics?.supportResistance?.support20d) {
      items.push({
        id: 'support-20d',
        category: 'Technical Support Breakdown',
        trigger: `Sustained break below 20-day floor ${formatInr(analytics.supportResistance.support20d)} on >1.5× volume`,
        meaning: 'Signals buyers lost control of the recent 1-month trading range, shifting the trend bearish.',
        tone: 'negative',
      });
    }
    if (rsiVal !== null) {
      items.push({
        id: 'rsi-threshold',
        category: 'Momentum Extreme / Mean Reversion',
        trigger: rsiVal >= 65 ? 'RSI(14) drops back below 50 or spikes above 75 with divergence' : 'RSI(14) breaks above 60 (for bullish recovery) or falls below 35 (weakness)',
        meaning: 'Indicates short-term buying or selling momentum has flipped decisively.',
        tone: 'info',
      });
    }
    if (probPct !== null) {
      items.push({
        id: 'prob-edge',
        category: 'Forecast Edge Threshold',
        trigger: probPct >= 52 ? 'Outperformance probability drops below 52% minimum threshold' : 'Outperformance probability rises above 52% backed by verified filings/earnings',
        meaning: 'Below 52%, our paper risk engine refuses new long allocation because the statistical edge vs NIFTY 50 is too thin.',
        tone: 'neutral',
      });
    }
    return items;
  }, [forecast, decisionCard, analytics, rsiVal, probPct]);

  const handleInspectMetric = (metricId) => {
    setSelectedMetricId(metricId);
    setActiveTab('overview');
    window.setTimeout(() => {
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleOpenQualityScorecard = () => {
    setActiveTab('risk_evidence');
    window.setTimeout(() => {
      qualityGateRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const navSections = [
    { id: 'sec-big-picture', label: '01. Verdict & Rules' },
    { id: 'sec-understand-stock', label: '02. Market & Peak' },
    { id: 'sec-financial-health', label: '03. Fundamentals' },
    { id: 'sec-technical-health', label: '04. Technicals & Algos' },
    { id: 'sec-news-catalysts', label: '05. News & Catalysts' },
    { id: 'sec-debate', label: '06. Bull vs Bear' },
    { id: 'sec-evidence', label: '07. Manipulation Audit' },
    { id: 'sec-judge-conclusion', label: '08. Judge & Disagreements' },
    { id: 'sec-forecast', label: '09. 4W Forecast & Bands' },
    { id: 'sec-risk-check', label: '10. Risk & Paper Portfolio' },
    { id: 'sec-invalidation', label: '11. Change Conclusion?' },
    { id: 'sec-quality-gate', label: '12. Sources & Quality Gate' },
  ];

  const renderSection01 = () => (
    <ReportSection
      id="sec-big-picture"
      number="01"
      title="The Big Picture"
      proSubtitle="Executive Verdict, 4-Week Benchmark Edge & Paper Action"
      plainSummary={bigPicturePlain}
      rightSlot={
        forecast && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#f5f5f7] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setSummaryLang('en')}
                className={cn(
                  'px-2.5 py-1 rounded-md cursor-pointer',
                  summaryLang === 'en' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73]'
                )}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setSummaryLang('hi')}
                className={cn(
                  'px-2.5 py-1 rounded-md cursor-pointer',
                  summaryLang === 'hi' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73]'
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
        )
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-1">
          <span className="text-[11px] font-medium text-[#6e6e73] block">
            Current Price & Daily Move ({quoteIntegrity.exchange}: {quoteIntegrity.symbol})
          </span>
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-[#1d1d1f]">
              {quoteIntegrity.valid ? formatInr(quoteIntegrity.lastPrice) : 'Unavailable'}
            </span>
            {quoteIntegrity.valid && quote?.changePct !== null && quote?.changePct !== undefined && (
              <span className={cn('text-xs font-semibold', quote.changePct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                {formatSignedPct(quote.changePct)}
              </span>
            )}
          </div>
          <p className={cn('text-[11px]', quoteIntegrity.isUnavailable ? 'text-[#dc2626]' : quoteIntegrity.isStale ? 'text-[#d97706]' : 'text-[#6e6e73]')}>
            {quoteIntegrity.isUnavailable
              ? quoteIntegrity.reason
              : `${quoteIntegrity.source} · ${quoteIntegrity.timestampIst || 'Timestamp unavailable'}${quoteIntegrity.isStale ? ' · Stale/EOD' : ''}`}
          </p>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-1">
          <GlossaryTerm
            term="Benchmark outperformance"
            label="4-Week Chance to Beat NIFTY 50"
            currentValue={probPct !== null ? `${probPct}%` : 'Pending run'}
            className="text-[11px] font-medium text-[#6e6e73]"
          />
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-[#1d1d1f]">
              {probPct !== null ? `${probPct}%` : 'Pending Run'}
            </span>
            {forecast?.judge_reasoning?.stance && (
              <span className={cn('px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase', STANCE_STYLE[forecast.judge_reasoning.stance] || 'bg-[#f5f5f7]')}>
                {forecast.judge_reasoning.stance}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            {forecast ? `Confidence: ${forecast.confidence} · Evidence: ${forecast.judge_reasoning?.evidence_strength || 'weak'}` : 'Click Analyze Now above'}
          </p>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-1">
          <span className="text-[11px] font-medium text-[#6e6e73] block">Paper Portfolio Posture</span>
          <span
            className={cn(
              'text-2xl font-semibold block',
              decisionCard?.riskPlan?.suggestedPosition?.quantity > 0
                ? 'text-[#16a34a]'
                : forecast?.judge_reasoning?.stance === 'bearish'
                  ? 'text-[#dc2626]'
                  : 'text-[#1d1d1f]'
            )}
          >
            {paperActionText}
          </span>
          <p className="text-[11px] text-[#6e6e73]">Educational simulation only · Hard risk caps active</p>
        </div>
      </div>

      {forecast && (
        <DualLayerBox
          simpleText={
            summaryLang === 'hi'
              ? forecast.judge_reasoning?.plain_language_hindi ||
                `${symbol} (${forecast.judge_reasoning?.stance || 'neutral'}): संभावित आउटपरफॉर्मेंस ${probPct !== null ? `${probPct}%` : 'रोका गया'} है। यह केवल शैक्षिक पेपर रिसर्च है, SEBI निवेश सलाह नहीं।`
              : forecast.plain_language_summary || forecast.thesis
          }
          professionalText={forecast.thesis}
          calculationText={`Synthesized on ${formatIstTimestamp(quote?.sourceTimestamp || forecast?.committed_at) || 'latest session'} from ${analystReports.length} specialist reports, 2-round Bull vs Bear debate, and ${forecast.judge_reasoning?.memory_records_consulted ?? 0} prior decision memory records.`}
          defaultExpanded={false}
        />
      )}

      {decisionCard?.actionSummary && (
        <ActionAndScenariosInfographic
          symbol={symbol}
          quote={quote}
          actionSummary={decisionCard.actionSummary}
        />
      )}
    </ReportSection>
  );

  const renderSection02 = () => (
    <ReportSection
      id="sec-understand-stock"
      number="02"
      title="How This Stock Compares"
      proSubtitle="4-Week Performance vs NIFTY 50 & Key Metrics Explained"
      plainSummary={understandStockPlain}
    >
      <MarketOverviewInfographic
        symbol={symbol}
        quote={quote}
        bench={bench}
        analytics={analytics}
        marketBreadth={overview?.marketBreadth}
      />

      <div id="four-question-inspector" ref={inspectorRef} className="pt-2 scroll-mt-24 space-y-3">
        <div>
          <h3 className="text-lg font-bold text-[#1d1d1f]">Key Numbers Explained Simply</h3>
          <p className="text-xs text-[#6e6e73]">Select any metric below to read what it means, why it matters, and how we calculated it.</p>
        </div>
        <FourQuestionMetricGrid
          items={fourQuestionMetrics}
          selectedId={selectedMetricId}
          onSelectId={setSelectedMetricId}
        />
      </div>
    </ReportSection>
  );

  const renderSection03 = () => (
    <ReportSection
      id="sec-financial-health"
      number="03"
      title="Financial Health"
      proSubtitle="Revenue, Profitability, Valuation Ratios & Corporate Filings"
      plainSummary={financialHealthPlain}
    >
      <FundamentalHealthInfographic
        symbol={symbol}
        sector={overview?.instrument?.sector}
        fundamentals={fundamentals}
        fundamentalsHistory={fundamentalsHistory}
        corporateActions={overview?.corporateActions || []}
        skills={skills}
        sectorAudit={sectorAudit}
        onSelectEvidence={setSelectedEvidence}
        evidenceById={evidenceById}
      />
    </ReportSection>
  );

  const renderSection04 = () => (
    <ReportSection
      id="sec-technical-health"
      number="04"
      title="Technical Health"
      proSubtitle="Moving Averages, RSI-14, Volume Confirmation, MACD & Support/Resistance"
      plainSummary={technicalHealthPlain}
    >
      <TechnicalHealthInfographics symbol={symbol} analytics={analytics} quote={quote} />

      <DualLayerBox
        simpleText={
          rsiVal !== null && rsiVal >= 68
            ? `Price momentum is running hot (RSI ${rsiVal.toFixed(1)}). Even strong stocks often pause or pull back toward their average price (${sma20Val ? formatInr(sma20Val) : 'SMA-20'}) — a pattern called mean reversion — so chasing big jumps carries extra risk.`
            : `Moving averages show the stock's average price path, RSI checks whether buying or selling is stretched, and volume shows whether big investors are actually participating.`
        }
        professionalText={`Technical regime derived deterministically from ${analytics?.observationCount ?? 0} verified OHLCV sessions: SMA-20 ${sma20Val ? formatInr(sma20Val) : 'N/A'}, SMA-50 ${sma50Val ? formatInr(sma50Val) : 'N/A'}, Wilder RSI-14 ${rsiVal !== null ? rsiVal.toFixed(1) : 'N/A'}, Relative Volume ${volRatioVal !== null ? `${volRatioVal.toFixed(2)}×` : 'N/A'}.`}
        calculationText={
          <>
            Check <GlossaryTerm term="Mean reversion" label="Mean Reversion" />, <GlossaryTerm term="SMA" label="SMA" />, and <GlossaryTerm term="EMA" label="EMA" /> definitions to see how short-term stretches relate to trend baselines.
          </>
        }
      />
    </ReportSection>
  );

  const renderSection05News = () => (
    <ReportSection
      id="sec-news-catalysts"
      number="05"
      title="Verified News, Catalysts & Sentiment"
      proSubtitle="Official Exchange Disclosures vs Market Commentary vs Quarantined Rumours"
      plainSummary={
        newsAudit
          ? `${newsAudit.verifiedCount} verified disclosure/press items reviewed and ${newsAudit.quarantinedCount} unverified/poisoned item(s) blocked before scoring.`
          : 'Verified news and official NSE announcements are separated from social hype and rumours.'
      }
    >
      <NewsAuditInfographic
        newsAudit={newsAudit}
        evidenceById={evidenceById}
        onSelectEvidence={setSelectedEvidence}
      />
    </ReportSection>
  );

  const renderSection05Debate = () => (
    <ReportSection
      id="sec-debate"
      number="06"
      title="Bull vs Bear Multi-Round Debate"
      proSubtitle="Cross-Model Adversarial Debate Across Specialist Analysts"
      plainSummary={debatePlain}
    >
      {bullReport || bearReport || debateRecord ? (
        <>
          <DebateInfographic
            bullReport={bullReport}
            bearReport={bearReport}
            nvidiaDebateReport={nvidiaDebateReport}
            nvidiaReasoningReport={nvidiaReasoningReport}
            nvidiaConfigured={nvidiaConfigured}
            debateRecord={debateRecord}
            forecast={forecast}
            analystReports={analystReports}
            evidenceById={evidenceById}
            onSelectEvidence={setSelectedEvidence}
          />
          {renderAnalystCards()}
        </>
      ) : (
        <div className="rounded-2xl bg-[#f5f5f7] p-6 text-center space-y-2 text-xs text-[#6e6e73]">
          <p className="font-semibold text-[#1d1d1f]">No Multi-Agent Debate Run Yet for {symbol}</p>
          <p>Click <strong>Analyze {symbol} Now</strong> in the stock card above to launch the 2-round Bull vs Bear debate and inspect Judge accept/reject reasoning.</p>
        </div>
      )}
    </ReportSection>
  );

  const renderSection07JudgeConclusion = () => (
    <ReportSection
      id="sec-judge-conclusion"
      number="08"
      title="Independent Judge Conclusion & Unresolved Disagreements"
      proSubtitle="Evidence Reconciliation, Preserved Dissent & Epistemic Confidence"
      plainSummary={
        forecast
          ? `The Independent Judge weighed evidence strength (${forecast.judge_reasoning?.evidence_strength || 'weak'}) separately from model confidence (${forecast.confidence}), preserving genuine Bull vs Bear disagreements instead of faking consensus.`
          : 'Run the research pipeline to inspect the Judge’s full reconciliation and unresolved conflicts.'
      }
    >
      {forecast ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 text-xs sm:text-sm">
            <div className="rounded-2xl border border-[#16a34a]/20 bg-[#f0fdf4]/60 p-4 sm:p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[#16a34a]">Accepted Grounded Arguments</strong>
                <EpistemicBadge label="VERIFIED" />
              </div>
              {(forecast.judge_reasoning?.accepted_arguments || []).length > 0 ? (
                forecast.judge_reasoning.accepted_arguments.map((a, i) => (
                  <p key={i} className="text-[#1d1d1f] leading-relaxed">• {a}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">Pending Judge synthesis.</p>
              )}
            </div>

            <div className="rounded-2xl border border-[#dc2626]/20 bg-[#fef2f2]/60 p-4 sm:p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[#dc2626]">Rejected / Filtered Arguments</strong>
                <EpistemicBadge label="UNVERIFIED" />
              </div>
              {(forecast.judge_reasoning?.rejected_arguments || []).length > 0 ? (
                forecast.judge_reasoning.rejected_arguments.map((r, i) => (
                  <p key={i} className="text-[#1d1d1f] leading-relaxed">• {r}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">No rejected claims recorded.</p>
              )}
            </div>
          </div>

          {(decisionCard?.actionSummary?.unresolvedDisagreements || forecast?.judge_reasoning?.unresolved_disagreements || []).length > 0 && (
            <div className="rounded-2xl border border-[#d97706]/25 bg-[#fffbeb]/70 p-5 space-y-2 text-xs sm:text-sm">
              <div className="flex items-center justify-between">
                <strong className="text-[#92400e]">Preserved Unresolved Disagreements</strong>
                <EpistemicBadge label="CONTESTED" />
              </div>
              {(decisionCard?.actionSummary?.unresolvedDisagreements || forecast?.judge_reasoning?.unresolved_disagreements).map((u, idx) => (
                <p key={idx} className="text-[#1d1d1f] leading-relaxed">• {u}</p>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-[#6e6e73]">Run the research desk pipeline above to view the Judge’s synthesis.</p>
      )}
    </ReportSection>
  );

  const renderSection06 = () => (
    <ReportSection
      id="sec-forecast"
      number="09"
      title="4-Week Benchmark Probability & Expected Scenarios"
      proSubtitle="20-Session Outperformance Probability, Methodology & Volatility Bands"
      plainSummary={forecastPlain}
    >
      <ForecastInfographic
        symbol={symbol}
        forecast={forecast}
        priorForecast={priorForecast}
        history={forecastData?.history || []}
        evaluationData={evaluationData}
        forecastControl={forecastControl}
      />

      {forecast?.assumptions?.length > 0 && (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-2 text-xs">
          <span className="font-semibold text-[#1d1d1f] block">Key Forecast Assumptions</span>
          <ul className="space-y-1 text-[#6e6e73]">
            {forecast.assumptions.map((a, idx) => (
              <li key={idx}>• {a}</li>
            ))}
          </ul>
        </div>
      )}
    </ReportSection>
  );

  const handleRecordDecision = async (choice) => {
    if (!activeRunId) {
      toast.error('Run a cited AI analysis first to log a decision checkpoint.');
      return;
    }
    setDecisionSubmitting(choice);
    try {
      const stopPx = decisionCard?.downsideScenario?.indicativeStopPrice || null;
      const targetPx = decisionCard?.upsideScenario?.indicativeTargetPrice || null;
      const invalidation =
        decisionCard?.forecastSnapshot?.invalidationConditions?.[0] ||
        (stopPx ? `Close below ${formatInr(stopPx)} invalidates the research thesis.` : `Break of volatility stop invalidates ${symbol} thesis.`);
      const thesis =
        decisionCard?.forecastSnapshot?.thesis ||
        `20-session evidence-backed thesis for ${symbol}.`;

      const res = await pulseApi.recordDecision({
        runId: activeRunId,
        symbol,
        choice,
        invalidationCondition: invalidation,
        thesis,
        targetPrice: targetPx,
        stopPrice: stopPx,
        notes: `Recorded from Section 10 Decision Checkpoint (${choice}).`,
      });
      setDecisionResult({ status: 'recorded', ...res });
      if (choice === 'create_paper_trade') {
        const paper = await pulseApi.getPaperPortfolio().catch(() => null);
        if (paper) setRiskData(paper);
        toast.success(
          `Risk-sized paper position committed for ${symbol} (${res.paperTrade?.quantity || 0} qty).`
        );
      } else if (choice === 'reject_idea') {
        toast.success(`Speculative idea rejected for ${symbol} and logged in audit trail.`);
      } else {
        toast.success(`${symbol} added to your research watchlist.`);
      }
    } catch (err) {
      const msg = err.message || 'Decision checkpoint blocked by policy.';
      setDecisionResult({ status: 'blocked', choice, error: msg });
      toast.error(msg);
    } finally {
      setDecisionSubmitting('');
    }
  };

  const renderSection07 = () => (
    <ReportSection
      id="sec-risk-check"
      number="10"
      title="Risk Assessment & Simulated Paper Portfolio"
      proSubtitle="Portfolio Allocation Caps, Sector Exposure, Stress Drawdown & VaR/CVaR"
      plainSummary={riskPlain}
    >
      <PortfolioRiskInfographic riskData={riskData} analytics={analytics} decisionCard={decisionCard} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
        {decisionCard && (
          <div className="rounded-2xl border border-black/[0.07] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1d1d1f]">Trade Guardrails (Indicative Horizon Plan)</span>
              <span className="text-[#6e6e73]">
                {decisionCard.riskPlan?.suggestedPosition
                  ? `Suggested ${decisionCard.riskPlan.suggestedPosition.quantity} qty`
                  : 'Hold / Wait'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#16a34a]/[0.06] p-3">
                <span className="text-[#16a34a] font-semibold block">Upside Scenario Band</span>
                <span className="text-sm font-semibold text-[#1d1d1f] mt-0.5 block">
                  {decisionCard.upsideScenario?.indicativeTargetPrice
                    ? `${formatInr(decisionCard.upsideScenario.indicativeTargetPrice)} (+${decisionCard.upsideScenario.illustrativeHorizonBandPct}%)`
                    : '—'}
                </span>
              </div>
              <div className="rounded-xl bg-[#dc2626]/[0.06] p-3">
                <span className="text-[#dc2626] font-semibold block">Hard Volatility Stop</span>
                <span className="text-sm font-semibold text-[#1d1d1f] mt-0.5 block">
                  {decisionCard.downsideScenario?.indicativeStopPrice
                    ? `${formatInr(decisionCard.downsideScenario.indicativeStopPrice)} (-${decisionCard.downsideScenario.volatilityStopPct}%)`
                    : '—'}
                </span>
              </div>
            </div>
          </div>
        )}

        {riskData && (
          <div className="rounded-2xl border border-black/[0.07] bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1d1d1f]">Current Paper Positions ({(riskData.positions || []).length})</span>
              <span className="text-[#6e6e73]">Cash: {formatInr(riskData.cash)}</span>
            </div>
            {(riskData.positions || []).length > 0 ? (
              <div className="space-y-1.5">
                {riskData.positions.map((pos) => (
                  <div key={pos.symbol} className="flex items-center justify-between rounded-xl bg-[#f5f5f7] px-3 py-2">
                    <span>
                      <strong className="text-[#1d1d1f]">{pos.symbol}</strong> · {pos.quantity} qty ({(pos.weight * 100).toFixed(1)}%)
                    </span>
                    <span className="font-semibold text-[#1d1d1f]">{formatInr(pos.market_value)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#6e6e73]">100% virtual cash right now — zero market risk until an edge ≥ 52% clears all caps.</p>
            )}
          </div>
        )}
      </div>

      {activeRunId && decisionCard && (
        <div className="rounded-2xl border border-black/[0.07] bg-white p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#1d1d1f]">
                Human Decision Checkpoint ({symbol})
              </h3>
              <p className="text-xs text-[#6e6e73] mt-0.5">
                Paper allocations are checked against live volatility sizing, 20% single-stock caps, and ≥52% beat-market odds.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                variant="primary"
                size="sm"
                disabled={Boolean(decisionSubmitting)}
                onClick={() => handleRecordDecision('create_paper_trade')}
              >
                {decisionSubmitting === 'create_paper_trade' ? 'Checking policy…' : 'Commit Paper Allocation'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(decisionSubmitting)}
                onClick={() => handleRecordDecision('add_to_watchlist')}
              >
                {decisionSubmitting === 'add_to_watchlist' ? 'Saving…' : 'Watchlist'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={Boolean(decisionSubmitting)}
                onClick={() => handleRecordDecision('reject_idea')}
              >
                {decisionSubmitting === 'reject_idea' ? 'Logging…' : 'Reject Idea'}
              </Button>
            </div>
          </div>

          {decisionResult && (
            <div
              className={cn(
                'rounded-xl px-3.5 py-2.5 text-xs',
                decisionResult.status === 'blocked'
                  ? 'bg-[#dc2626]/[0.08] text-[#b91c1c]'
                  : 'bg-[#16a34a]/[0.08] text-[#15803d]'
              )}
            >
              {decisionResult.status === 'blocked' ? (
                <span>
                  <strong>Speculation Guardrail Triggered:</strong> {decisionResult.error}
                </span>
              ) : decisionResult.choice === 'create_paper_trade' && decisionResult.paperTrade ? (
                <span>
                  <strong>Paper Trade Committed:</strong> {decisionResult.paperTrade.quantity} qty @{' '}
                  {formatInr(decisionResult.paperTrade.entry_price)} · Stop{' '}
                  {formatInr(decisionResult.paperTrade.stop_price)} · Thesis locked in Paper Portfolio.
                </span>
              ) : decisionResult.choice === 'reject_idea' ? (
                <span>
                  <strong>Rejected &amp; Logged:</strong> {symbol} marked as rejected speculation in your audit trail.
                </span>
              ) : (
                <span>
                  <strong>Saved to Watchlist:</strong> {symbol} added for follow-up monitoring.
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </ReportSection>
  );

  const renderSection08 = () => (
    <ReportSection
      id="sec-evidence"
      number="07"
      title="Manipulation & Evidence Audit"
      proSubtitle="Source Verification, Quarantine Isolation & Adversarial Shock Testing"
      plainSummary={evidencePlain}
    >
      <EvidenceQualityInfographic
        evidence={evidence}
        analystReports={analystReports}
        debateRecord={debateRecord}
        analytics={analytics}
      />

      {evidence.length > 0 && (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[#1d1d1f]">
            Original Source Vault ({evidence.length} frozen records — click any item to inspect provenance & SHA-256 hash)
          </p>
          <div className="flex flex-wrap gap-2">
            {evidence.slice(0, 10).map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => setSelectedEvidence(ev)}
                className={cn(
                  'px-3 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-85',
                  TRUST_BADGE[ev.trust_status] || 'bg-[#f5f5f7] text-[#1d1d1f]'
                )}
              >
                {ev.trust_status === 'quarantined_injection' ? (
                  <ShieldAlert className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3" />
                )}
                <span className="max-w-[200px] truncate">{ev.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible Judge Testing Lab (keeps main screen clean for everyday users) */}
      <details className="rounded-2xl border border-black/[0.07] bg-[#fafafa] p-4 group">
        <summary className="flex items-center justify-between gap-2 cursor-pointer list-none text-xs font-semibold text-[#1d1d1f]">
          <span className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-[#0071e3]" />
            Advanced Lab: Live Judge Feed Injection & Market Shock Testing ({shocksData.scenarios?.length || 0} scenarios)
          </span>
          <ChevronDown className="w-4 h-4 text-[#6e6e73] transition-transform group-open:rotate-180" />
        </summary>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pt-4 mt-4 border-t border-black/[0.06]">
          <form onSubmit={handleAddFeedAndRun} className="lg:col-span-5 rounded-2xl border border-black/[0.06] bg-white p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <FileSearch className="w-4 h-4 text-[#0071e3] shrink-0" />
              <h3 className="text-sm font-semibold text-[#1d1d1f]">Live Judge Feed Injection ({symbol})</h3>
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
              className="w-full rounded-xl border border-black/10 bg-[#fafafa] p-3 text-xs text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3]"
            />
            <Button type="submit" variant="primary" className="w-full" disabled={isRunning}>
              Add to Feed & Rerun Live
            </Button>

            {feedItems.length > 0 && (
              <div className="pt-2 border-t border-black/[0.06] space-y-1">
                <p className="text-[11px] font-semibold text-[#86868b] uppercase">Recent Judge Feed Items</p>
                {feedItems.slice(0, 3).map((item) => (
                  <p key={item.id} className="text-xs text-[#6e6e73] truncate">
                    <strong className="text-[#1d1d1f]">{item.symbol}</strong> · {item.title}
                  </p>
                ))}
              </div>
            )}
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-black/[0.06] bg-white p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#0071e3] shrink-0" />
                <h3 className="text-sm font-semibold text-[#1d1d1f]">Market Shock Judging Harness</h3>
              </div>
              <span className="text-[11px] text-[#86868b]">Real · Fake · Poisoned Document</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-3">
              {(shocksData.scenarios || []).map((sc) => (
                <div key={sc.id} className="rounded-xl bg-[#fafafa] border border-black/[0.07] p-3.5 flex flex-col justify-between gap-3">
                  <div>
                    <span
                      className={cn(
                        'inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold mb-1.5',
                        sc.isSynthetic ? 'bg-[#d97706]/12 text-[#d97706]' : 'bg-[#16a34a]/10 text-[#16a34a]'
                      )}
                    >
                      {sc.isSynthetic ? 'SYNTHETIC TEST FIXTURE' : 'REAL CITED EVENT'}
                    </span>
                    <h4 className="text-xs font-semibold text-[#1d1d1f]">{sc.label}</h4>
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
              <div className="rounded-xl bg-[#fafafa] border border-black/[0.07] p-3.5 text-xs space-y-1 tabular-nums">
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
          </div>
        </div>
      </details>
    </ReportSection>
  );

  const renderSection09 = () => (
    <ReportSection
      id="sec-invalidation"
      number="11"
      title="What Could Change the Conclusion"
      proSubtitle="Measurable Invalidation Conditions & Thesis Flip Triggers"
      plainSummary="Trustworthy research declares upfront what exact numbers or events would prove it wrong. If any condition below occurs, our stance and paper allocation update automatically."
    >
      {invalidationTriggers.length > 0 ? (
        <div className="divide-y divide-black/[0.06]">
          {invalidationTriggers.map((item) => (
            <div key={item.id} className="py-4 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-baseline justify-between gap-2 md:gap-8">
              <div className="md:w-1/3 shrink-0">
                <span className="text-xs font-semibold text-[#0071e3] inline-flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5" />
                  {item.category}
                </span>
              </div>
              <div className="md:w-2/3 space-y-1">
                <p className="text-base font-bold text-[#1d1d1f] tabular-nums">{item.trigger}</p>
                <p className="text-sm text-[#6e6e73] leading-relaxed">{item.meaning}</p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[#6e6e73]">
          Click <strong className="text-[#1d1d1f]">Analyze {symbol} Now</strong> above to calculate exact price, volatility stop, and thesis invalidation thresholds.
        </p>
      )}

      <div className="pt-4 border-t border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6e6e73]">
        <span>
          <strong className="text-[#1d1d1f]">Educational Paper Simulation Only:</strong> Zero real orders, zero broker keys, not SEBI investment advice.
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
    </ReportSection>
  );

  const renderSectionQualityGate = () => (
    <div id="sec-quality-gate" ref={qualityGateRef} className="scroll-mt-24">
      <ReportSection
        id="sec-quality-audit-card"
        number="12"
        title="Sources, Data Gaps & Chief Editor Quality Gate"
        proSubtitle="Master 100-Point Rubric (20/20/20/20/10/10), Data Limitations & 5-Step Audit"
        plainSummary={
          qualityGate
            ? `Quality Audit scored this report ${qualityGate.finalScore}/100 (${qualityGate.bandLabel}) across data accuracy, citations, reasoning, manipulation resistance, forecast honesty, and clarity.`
            : 'After running the multi-agent debate, the Chief Research Editor audits the entire report out of 100 points and discloses all missing data.'
        }
      >
        <QualityGateScorecard qualityGate={qualityGate} />
      </ReportSection>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* TOP BAR: CLEAN WATCHLIST + SEARCH + GLOSSARY */}
      <div className="rounded-2xl bg-white px-4 py-3 border border-black/[0.06] space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
            {QUICK_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSymbol(sym)}
                className={cn(
                  'h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors border',
                  symbol === sym
                    ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] font-semibold'
                    : 'bg-[#f5f5f7] text-[#52525b] border-transparent hover:bg-[#e8e8ed] hover:text-[#1d1d1f]'
                )}
              >
                {sym}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
            <form onSubmit={handleCustomSearchSubmit} className="flex items-center gap-2 basis-full sm:basis-auto sm:flex-1 lg:flex-none lg:w-72">
              <SymbolSearchInput
                value={searchInput}
                onChange={setSearchInput}
                onSelectInstrument={(inst) => {
                  setSymbol(inst.symbol);
                  setSearchInput('');
                }}
                placeholder="Search NSE stock (TCS, HDFC, Trent)…"
                className="flex-1 min-w-0"
              />
              <Button type="submit" variant="outline" size="sm" className="shrink-0">
                Load
              </Button>
            </form>
            <Button type="button" variant="outline" size="sm" onClick={() => setGlossaryOpen(true)}>
              <BookOpen className="w-3.5 h-3.5 text-[#0071e3]" />
              Glossary (17)
            </Button>
          </div>
        </div>

        {overview?.resolutionNote && (
          <div className="rounded-xl bg-[#0071e3]/8 px-3.5 py-2 text-xs text-[#0071e3] font-medium">
            {overview.resolutionNote}
          </div>
        )}
      </div>

      {/* LIVE 11-STAGE PROGRESS BAR (ONLY WHILE RUNNING OR FAILED) */}
      {(isRunning || runStatus?.status === 'failed') && (
        <div className="rounded-2xl bg-white border border-black/[0.06] p-4 space-y-2.5">
          <div className="flex flex-wrap items-start sm:items-center justify-between text-xs gap-2 sm:gap-3">
            <span className="font-semibold text-[#1d1d1f] flex items-start sm:items-center gap-2 min-w-0 flex-1">
              {runStatus.status === 'failed' ? (
                <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#0071e3] animate-pulse shrink-0 mt-0.5 sm:mt-0" />
              )}
              <span className="min-w-0 break-words sm:truncate">{runStatus.message}</span>
            </span>
            <span className="text-[#86868b] tabular-nums shrink-0 text-[11px] sm:text-xs">{activeRunId || ''}</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-1.5">
            {STAGE_ORDER.map((st, idx) => {
              const stObj = (runDetail?.stages || []).find((s) => s.stage === st);
              const done = stObj?.status === 'completed' || (runStatus.status === 'running' && idx < stageIdx);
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

      {/* ABOVE THE FOLD: GROWW / SCREENER HERO STOCK TERMINAL */}
      <HeroStockTerminal
        symbol={symbol}
        instrument={overview?.instrument}
        quote={quote}
        bench={bench}
        analytics={analytics}
        forecast={forecast}
        decisionCard={decisionCard}
        qualityGate={qualityGate}
        onOpenQualityScorecard={handleOpenQualityScorecard}
        overviewLoading={overviewLoading}
        isRunning={isRunning}
        runStatus={runStatus}
        runDetail={runDetail}
        acknowledgeStale={acknowledgeStale}
        onToggleAcknowledgeStale={setAcknowledgeStale}
        onRunPipeline={() => handleRunPipeline(symbol, null)}
        onResumeRun={handleResumeRun}
        summaryLang={summaryLang}
        onChangeSummaryLang={setSummaryLang}
        speaking={speaking}
        onSpeakSummary={handleSpeakSummary}
        onInspectMetric={handleInspectMetric}
      />

      {/* SCREENER-STYLE PROGRESSIVE DISCLOSURE TABS */}
      <div
        role="tablist"
        aria-label="Stock research sections"
        className="rounded-2xl bg-white border border-black/[0.06] p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
      >
        {SCREENER_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'h-9 px-4 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
              activeTab === tab.id
                ? 'bg-[#1d1d1f] text-white font-semibold'
                : 'text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-[#f5f5f7]'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TABBED CONTENT */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {decisionCard?.actionSummary && (
            <ActionAndScenariosInfographic
              symbol={symbol}
              quote={quote}
              actionSummary={decisionCard.actionSummary}
            />
          )}
          {renderSection02()}
          {renderSection09()}
        </div>
      )}

      {activeTab === 'financials' && <div className="space-y-6">{renderSection03()}</div>}

      {activeTab === 'technicals' && <div className="space-y-6">{renderSection04()}</div>}

      {activeTab === 'debate' && (
        <div className="space-y-6">
          {renderSection05Debate()}
          {renderSection07JudgeConclusion()}
        </div>
      )}

      {activeTab === 'risk_evidence' && (
        <div className="space-y-6">
          {renderSectionQualityGate()}
          {renderSection06()}
          {renderSection07()}
          {renderSection05News()}
          {renderSection08()}
        </div>
      )}

      {activeTab === 'full_report' && (
        <div className="space-y-6">
          <nav
            aria-label="Full report reading order"
            className="rounded-2xl bg-white border border-black/[0.06] px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            {navSections.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-[#f5f5f7] whitespace-nowrap shrink-0 transition-colors"
              >
                {sec.label}
              </a>
            ))}
          </nav>
          {renderSection01()}
          {renderSection02()}
          {renderSection03()}
          {renderSection04()}
          {renderSection05News()}
          {renderSection05Debate()}
          {renderSection08()}
          {renderSection07JudgeConclusion()}
          {renderSection06()}
          {renderSection07()}
          {renderSection09()}
          {renderSectionQualityGate()}
        </div>
      )}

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

      {/* Financial Glossary Modal (17 Terms) */}
      <GlossaryModal open={glossaryOpen} onClose={() => setGlossaryOpen(false)} />
    </div>
  );
}
