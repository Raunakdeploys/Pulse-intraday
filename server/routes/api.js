import express from 'express';
import { NSE_INDEX_CATALOG, createId, ensureInstrument, logAuditEvent } from '../db/database.js';
import { ingestFundamentalsDataset, ingestMarketActivityDataset, ingestStockOhlcvDataset } from '../datasets/ingestion.js';
import { listDatasetMetadata } from '../datasets/metadata.js';
import { getDetailedProviderHealth, persistMarketObservation, reconcileBarsWithQuote, resolveQuickAlias } from '../providers/marketData.js';
import { getNvidiaModelConfig, isNvidiaConfigured } from '../providers/nvidiaNim.js';
import { PERMISSION_CATEGORIES } from '../providers/policy.js';
import { ensureLiveFundamentals } from '../services/liveFundamentals.js';
import { inspectUserClaim, listClaimLedger, resolveClaimLedgerEntry } from '../services/claimInspector.js';
import { buildDecisionCard, recordDecisionCheckpoint, listPaperTrades } from '../services/decisionWorkflow.js';
import { getDecisionMemory } from '../services/decisionMemory.js';
import { getAggregateForecastEvaluation } from '../services/evaluation.js';
import { formatEvidenceRow, gatherSymbolEvidence, ingestUserSubmittedEvidence } from '../services/evidence.js';
import { getForecastHistoryForSymbol } from '../services/forecastLedger.js';
import { getComplianceAndTransparencySummary, getPlatformSuccessMetrics } from '../services/metricsAndCompliance.js';
import { loadRunStages, resumeAnalysisRun, runEmitter, startAnalysisRun } from '../services/pipeline.js';
import { runPythonScript } from '../services/pythonBridge.js';
import { prepareShockInput, SHOCK_SCENARIOS } from '../services/shocks.js';
import { monitorPaperTradeThesis, closeAndReviewPaperTrade } from '../services/thesisMonitor.js';
import { buildSectorFundamentalAudit, classifyNewsEvidence, classifySectorFramework } from '../services/qualityGate.js';
import { runResearchSkills } from '../skills/index.js';

function mapFundamentalRow(row) {
  if (!row) return null;
  let rawMetrics = {};
  try {
    rawMetrics = row.raw_metrics_json ? JSON.parse(row.raw_metrics_json) : {};
  } catch {
    rawMetrics = {};
  }
  return {
    fiscalPeriod: row.fiscal_period,
    periodType: row.period_type || 'TTM',
    frequency: row.frequency || 'quarterly',
    asOfDate: row.as_of_date,
    revenue: row.revenue,
    netProfit: row.net_profit,
    eps: row.eps,
    peRatio: row.pe_ratio,
    pbRatio: row.pb_ratio,
    roe: row.roe,
    roce: row.roce,
    roa: rawMetrics.roa ?? rawMetrics.ROA ?? null,
    forwardPe: rawMetrics.forwardPe ?? rawMetrics.forward_pe ?? null,
    marketCap: rawMetrics.marketCap ?? rawMetrics.market_cap ?? null,
    revenueGrowthPct: rawMetrics.revenueGrowthPct ?? rawMetrics.revenue_growth_pct ?? null,
    earningsGrowthPct: rawMetrics.earningsGrowthPct ?? rawMetrics.earnings_growth_pct ?? null,
    dividendYieldPct: rawMetrics.dividendYieldPct ?? rawMetrics.dividend_yield_pct ?? null,
    analystTargetMean: rawMetrics.analystTargetMean ?? rawMetrics.analyst_target_mean ?? null,
    analystConsensusKey: rawMetrics.analystConsensusKey ?? null,
    analystOpinionsCount: rawMetrics.analystOpinionsCount ?? null,
    nim: rawMetrics.nim ?? rawMetrics.NIM ?? rawMetrics.netInterestMargin ?? null,
    gnpa: rawMetrics.gnpa ?? rawMetrics.GNPA ?? rawMetrics.grossNpa ?? null,
    nnpa: rawMetrics.nnpa ?? rawMetrics.NNPA ?? rawMetrics.netNpa ?? null,
    debtToEquity: row.debt_to_equity,
    profitMargins: {
      operatingMarginPct: row.operating_margin_pct,
      netMarginPct: row.net_margin_pct,
    },
    cashFlow: {
      operatingCashFlow: row.operating_cash_flow,
      freeCashFlow: row.free_cash_flow,
    },
    source: row.source,
    sourceUrl: row.source_url,
    permissionCategory: row.permission_category,
  };
}

async function resolveSymbolSafe(marketAdapter, db, rawInput) {
  if (typeof marketAdapter?.resolveSymbol === 'function') {
    return marketAdapter.resolveSymbol(db, rawInput);
  }
  const { symbol, aliasInfo } = resolveQuickAlias(rawInput);
  return {
    input: rawInput,
    resolvedSymbol: symbol || String(rawInput || '').trim().toUpperCase(),
    companyName: aliasInfo?.companyName || null,
    sector: aliasInfo?.sector || null,
    matchedVia: aliasInfo ? 'alias' : null,
    resolutionNote: null,
  };
}

export function createApiRouter({ db, marketAdapter }) {
  const router = express.Router();

  // Simple sliding-window rate limiter for expensive analysis triggers
  const runHits = new Map();
  function rateLimitRuns(req, res, next) {
    const key = req.ip || 'local';
    const now = Date.now();
    const recent = (runHits.get(key) || []).filter((ts) => now - ts < 60000);
    if (recent.length >= 20) {
      return res.status(429).json({ error: 'Rate limit exceeded for analysis runs. Please wait a few seconds.' });
    }
    recent.push(now);
    runHits.set(key, recent);
    next();
  }

  function buildHydratedRunBundle(dbConn, runId) {
    const run = dbConn.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(runId);
    if (!run) return null;

    let analytics = null;
    try {
      analytics = run.analytics_json ? JSON.parse(run.analytics_json) : null;
    } catch {
      analytics = null;
    }
    const stageState = loadRunStages(dbConn, run.id);
    const forecastRow = dbConn.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(run.id);
    const { evidence_packet_json: _omitPacket, stages_json: _omitStages, debate_json: _omitDebate, ...safeRun } = run;

    const runPayload = {
      ...safeRun,
      isPartial: Boolean(run.is_partial),
      partialFailures: stageState?.partialFailures || [],
      stages: stageState?.orderedStages || [],
      recoverable: Boolean(stageState?.recoverable),
      analytics,
      forecastId: forecastRow?.id || null,
    };

    const evidenceItems = dbConn
      .prepare('SELECT * FROM evidence_items WHERE symbol = ? AND retrieved_at <= ? ORDER BY retrieved_at DESC LIMIT 35')
      .all(run.symbol, run.completed_at || new Date().toISOString())
      .map(formatEvidenceRow);

    const reportRows = dbConn.prepare('SELECT * FROM agent_reports WHERE run_id = ?').all(run.id);
    const reports = reportRows.map((r) => ({
      ...r,
      role_group: r.role_group || 'analyst',
      claims: JSON.parse(r.claims_json || '[]'),
      evidence_ids: JSON.parse(r.evidence_ids_json || '[]'),
      supporting_arguments: JSON.parse(r.supporting_arguments_json || '[]'),
      counterarguments: JSON.parse(r.counterarguments_json || '[]'),
      missing_evidence: JSON.parse(r.missing_evidence_json || '[]'),
      assumptions: JSON.parse(r.assumptions_json || '[]'),
      invalidation_conditions: JSON.parse(r.invalidation_conditions_json || '[]'),
      limitations: JSON.parse(r.limitations_json || '[]'),
      token_usage: r.token_usage_json ? JSON.parse(r.token_usage_json) : null,
      raw_valid: Boolean(r.raw_valid),
    }));

    let debate = null;
    try {
      debate = run.debate_json ? JSON.parse(run.debate_json) : null;
    } catch {
      debate = null;
    }

    let partialFailures = [];
    try {
      partialFailures = run.partial_failures_json ? JSON.parse(run.partial_failures_json) : [];
    } catch {
      partialFailures = [];
    }

    let judgeReasoning = null;
    try {
      judgeReasoning = forecastRow?.judge_reasoning_json ? JSON.parse(forecastRow.judge_reasoning_json) : null;
    } catch {
      judgeReasoning = null;
    }

    const debatePayload = {
      runId: run.id,
      symbol: run.symbol,
      evidencePacketHash: run.evidence_packet_hash || null,
      isPartial: Boolean(run.is_partial),
      partialFailures,
      reports,
      analystReports: reports.filter((r) => r.role_group === 'analyst'),
      bullReport: reports.find((r) => r.agent_name === 'bull_researcher') || null,
      bearReport: reports.find((r) => r.agent_name === 'bear_researcher') || null,
      nvidiaDebateReport: reports.find((r) => r.agent_name === 'nvidia_debate_challenger') || null,
      nvidiaReasoningReport: reports.find((r) => r.agent_name === 'nvidia_reasoning_advisor') || null,
      nvidiaConfigured: isNvidiaConfigured(),
      debate,
      judgeReasoning,
      qualityGate: judgeReasoning?.qualityGate || null,
    };

    const ledger = getForecastHistoryForSymbol(dbConn, run.symbol);
    const currentFc = ledger.forecasts.find((f) => f.run_id === run.id) || null;
    const currentIdx = currentFc ? ledger.forecasts.findIndex((f) => f.id === currentFc.id) : -1;
    const previousFc = currentIdx >= 0 && currentIdx + 1 < ledger.forecasts.length ? ledger.forecasts[currentIdx + 1] : null;
    const forecastPayload = {
      runId: run.id,
      symbol: run.symbol,
      forecast: currentFc,
      previousForecast: previousFc,
      history: ledger.forecasts,
      calibration: ledger.calibration,
      qualityGate: judgeReasoning?.qualityGate || null,
    };

    const snap = dbConn.prepare('SELECT * FROM portfolio_snapshots WHERE run_id = ? ORDER BY created_at DESC LIMIT 1').get(run.id);
    const riskPayload = snap
      ? {
          ...snap,
          policy: JSON.parse(snap.policy_json || '{}'),
          decision_log: JSON.parse(snap.decision_log_json || '{}'),
          positions: dbConn
            .prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?')
            .all(snap.id)
            .map((p) => ({
              ...p,
              risk_flags: JSON.parse(p.risk_flags_json || '[]'),
            })),
        }
      : null;

    const auditEvents = dbConn
      .prepare('SELECT * FROM audit_events WHERE run_id = ? ORDER BY created_at ASC')
      .all(run.id)
      .map((row) => ({ ...row, details: JSON.parse(row.details_json || '{}') }));

    let decisionCard = null;
    try {
      decisionCard = buildDecisionCard(dbConn, run.id);
    } catch {
      decisionCard = null;
    }

    let packetSkills = null;
    try {
      const parsedPacket = run.evidence_packet_json ? JSON.parse(run.evidence_packet_json) : null;
      packetSkills = parsedPacket?.skills || null;
    } catch {
      packetSkills = null;
    }
    const fundRows = dbConn
      .prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 8')
      .all(run.symbol)
      .map(mapFundamentalRow);

    return {
      run: runPayload,
      evidence: { runId: run.id, symbol: run.symbol, items: evidenceItems },
      debate: debatePayload,
      forecast: forecastPayload,
      risk: riskPayload,
      audit: { runId: run.id, events: auditEvents },
      evaluation: getAggregateForecastEvaluation(dbConn),
      decisionCard,
      fundamentals: fundRows[0] || null,
      fundamentalsHistory: [...fundRows].reverse(),
      skills: packetSkills,
      qualityGate: judgeReasoning?.qualityGate || null,
    };
  }

  router.get('/health', async (req, res) => {
    try {
      const providers = marketAdapter.getHealthStatus();
      const dbCheck = db.prepare('SELECT COUNT(*) AS count FROM instruments').get();
      res.json({
        status: 'ok',
        service: 'SIGNAL//DESK',
        paperTradingOnly: true,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
        nvidiaConfigured: isNvidiaConfigured(),
        nvidiaModels: getNvidiaModelConfig(),
        instrumentsCount: dbCheck.count,
        providers,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || 'Health check failed.' });
    }
  });

  router.get('/instruments/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 60);
      const results = await marketAdapter.searchInstruments(db, q);
      res.json({ instruments: results });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/instruments/:symbol/overview', async (req, res) => {
    try {
      const resolution = await resolveSymbolSafe(marketAdapter, db, req.params.symbol || '');
      const symbol = resolution.resolvedSymbol || String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) {
        return res.status(400).json({ error: 'Invalid NSE symbol format.' });
      }
      const inst = ensureInstrument(db, {
        symbol,
        company_name: resolution.companyName || `${symbol} (NSE Equity)`,
        sector: resolution.sector || 'NSE Listed Equity',
      });
      const allowFixture = req.query.allowFixture === 'true';

      const [quoteRes, benchRes, stockHist, benchHist, corpActions, breadth, marketRegime] = await Promise.all([
        marketAdapter.getQuote(symbol, { allowFixture }),
        marketAdapter.getBenchmarkQuote().catch((err) => ({ normalized: null, error: err.message })),
        marketAdapter.getHistory(symbol, 3).catch((err) => ({ bars: [], error: err.message, source: 'UNAVAILABLE' })),
        marketAdapter.getHistory('NIFTY 50', 3).catch((err) => ({ bars: [], error: err.message, source: 'UNAVAILABLE' })),
        marketAdapter.getCorporateActions(symbol),
        marketAdapter.getMarketBreadth(),
        typeof marketAdapter.getMarketRegimeContext === 'function'
          ? marketAdapter.getMarketRegimeContext().catch(() => null)
          : Promise.resolve(null),
      ]);

      await ensureLiveFundamentals(db, marketAdapter, symbol, {
        companyName: inst.company_name,
        sector: inst.sector,
      });

      const refreshedInst = db.prepare('SELECT * FROM instruments WHERE symbol = ?').get(symbol) || inst;

      persistMarketObservation(db, {
        symbol,
        observationType: 'quote',
        normalized: quoteRes.normalized,
        rawPayload: quoteRes.rawPayload,
      });

      const reconciledStock = reconcileBarsWithQuote(stockHist.bars || [], quoteRes.normalized);
      const reconciledBench = reconcileBarsWithQuote(benchHist.bars || [], benchRes.normalized || null);

      const analytics = await runPythonScript('analytics/engine.py', {
        symbol,
        stock_bars: reconciledStock.bars,
        benchmark_bars: reconciledBench.bars,
        corporate_actions: corpActions.actions || [],
      });

      // Gather latest stored evidence (if empty, perform live fetch once)
      let evidence = db
        .prepare('SELECT * FROM evidence_items WHERE symbol = ? ORDER BY retrieved_at DESC LIMIT 25')
        .all(symbol)
        .map(formatEvidenceRow);

      let evidenceErrors = [];
      if (evidence.length === 0) {
        const gathered = await gatherSymbolEvidence(db, {
          symbol,
          companyName: refreshedInst.company_name,
          marketAdapter,
        });
        evidence = gathered.items;
        evidenceErrors = gathered.errors;
      }

      const runs = db
        .prepare('SELECT id, symbol, started_at, completed_at, status, current_stage, trigger_type, model_name, is_partial, parent_run_id, evidence_packet_hash, error FROM analysis_runs WHERE symbol = ? ORDER BY started_at DESC LIMIT 10')
        .all(symbol);

      const forecastLedger = getForecastHistoryForSymbol(db, symbol);

      const fundRows = db
        .prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 8')
        .all(symbol)
        .map(mapFundamentalRow);
      const latestFund = fundRows[0] || null;

      const skills = runResearchSkills({
        instrument: refreshedInst,
        quote: quoteRes.normalized,
        benchmarkQuote: benchRes.normalized || null,
        corporateActions: corpActions.actions || [],
        marketBreadth: breadth,
        marketRegime,
        evidenceItems: evidence,
        conflicts: [],
        analytics,
        fundamentals: latestFund,
      });

      const sectorFramework = classifySectorFramework(symbol, refreshedInst.sector);
      const sectorAudit = buildSectorFundamentalAudit({
        symbol,
        sector: refreshedInst.sector,
        fundamentals: latestFund,
        evidenceItems: evidence,
        corporateActions: corpActions.actions || [],
      });
      const newsAudit = classifyNewsEvidence(evidence, []);

      res.json({
        instrument: refreshedInst,
        resolutionNote: resolution.resolutionNote,
        quote: quoteRes.normalized,
        benchmarkQuote: benchRes.normalized || null,
        historyMeta: {
          stockSource: stockHist.source,
          stockBarsCount: reconciledStock.bars.length,
          stitchedLiveSession: reconciledStock.stitchedLiveSession,
          adjustedForCorporateActions: Boolean(stockHist.adjustedForCorporateActions),
          limitation: stockHist.limitation || null,
        },
        corporateActions: corpActions.actions || [],
        marketBreadth: breadth,
        marketRegime,
        analytics,
        fundamentals: latestFund,
        fundamentalsHistory: [...fundRows].reverse(),
        skills,
        sectorFramework,
        sectorAudit,
        newsAudit,
        evidence,
        evidenceErrors,
        runs,
        forecastLedger,
      });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  router.get('/instruments/:symbol/memory', async (req, res) => {
    try {
      const rawParam = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&.\s-]{1,30}$/.test(rawParam)) {
        return res.status(400).json({ error: 'Invalid NSE symbol format.' });
      }
      const resolution = await resolveSymbolSafe(marketAdapter, db, rawParam);
      const symbol = resolution.resolvedSymbol || rawParam;
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) {
        return res.status(400).json({ error: 'Invalid NSE symbol format.' });
      }
      const rawLimit = req.query.limit !== undefined ? Number.parseInt(String(req.query.limit), 10) : 5;
      if (Number.isNaN(rawLimit) || rawLimit < 1 || rawLimit > 10) {
        return res.status(400).json({ error: 'Query parameter limit must be an integer between 1 and 10.' });
      }
      const asOf = req.query.asOf ? String(req.query.asOf) : new Date().toISOString();
      if (Number.isNaN(Date.parse(asOf))) {
        return res.status(400).json({ error: 'Invalid asOf timestamp.' });
      }
      const memory = getDecisionMemory(db, { symbol, asOf, limit: rawLimit });
      res.json(memory);
    } catch (err) {
      res.status(500).json({ error: err?.message || 'Unable to load instrument decision memory.' });
    }
  });

  router.get('/feed', (req, res) => {
    const items = db.prepare('SELECT * FROM user_feed_items ORDER BY created_at DESC LIMIT 50').all();
    const recentRuns = db
      .prepare('SELECT id, symbol, started_at, completed_at, status, current_stage, trigger_type, error FROM analysis_runs ORDER BY started_at DESC LIMIT 20')
      .all();
    res.json({ items, recentRuns });
  });

  router.post('/feed/items', async (req, res) => {
    try {
      const { itemType = 'evidence', symbol, title, body = '', sourceUrl = null, companyName = null, sector = null } = req.body || {};
      const resolution = await resolveSymbolSafe(marketAdapter, db, symbol || '');
      const cleanSymbol = resolution.resolvedSymbol || String(symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol)) {
        return res.status(400).json({ error: 'Valid NSE symbol is required (e.g., RELIANCE, TCS, INFY).' });
      }
      if (!title || String(title).trim().length < 3) {
        return res.status(400).json({ error: 'Title must be at least 3 characters.' });
      }

      const inst = ensureInstrument(db, {
        symbol: cleanSymbol,
        company_name: companyName || resolution.companyName || `${cleanSymbol} (NSE Equity)`,
        sector: sector || resolution.sector || 'Equities',
      });

      const feedId = createId('feed');
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO user_feed_items (id, item_type, symbol, title, body, source_url, created_at, created_by, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'judge', 'queued')
      `).run(feedId, itemType, inst.symbol, String(title).slice(0, 240), String(body).slice(0, 4000), sourceUrl || null, now);

      let evidenceResult = null;
      if (itemType === 'evidence' || body || sourceUrl) {
        evidenceResult = await ingestUserSubmittedEvidence(db, {
          symbol: inst.symbol,
          title: String(title),
          body: String(body),
          url: sourceUrl || null,
          publisher: 'Judge Live Feed Submission',
        });
      }

      logAuditEvent(db, {
        actor: 'judge_feed',
        eventType: 'FEED_ITEM_ADDED',
        details: {
          feedId,
          symbol: inst.symbol,
          itemType,
          evidenceId: evidenceResult?.item?.id || null,
          trustStatus: evidenceResult?.item?.trust_status || null,
          manipulationFlags: evidenceResult?.item?.manipulation_flags || [],
          fetchError: evidenceResult?.fetchError || null,
        },
      });

      res.status(201).json({
        feedItem: db.prepare('SELECT * FROM user_feed_items WHERE id = ?').get(feedId),
        instrument: inst,
        resolutionNote: resolution.resolutionNote,
        evidence: evidenceResult?.item || null,
        fetchError: evidenceResult?.fetchError || null,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/analysis/run', rateLimitRuns, async (req, res) => {
    try {
      const {
        symbol,
        triggerType = 'manual',
        feedItemId = null,
        submittedFeedItem = null,
        acknowledgeStale = false,
        sync = false,
      } = req.body || {};
      const resolution = await resolveSymbolSafe(marketAdapter, db, symbol || submittedFeedItem?.symbol || '');
      const cleanSymbol = resolution.resolvedSymbol || String(symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol)) {
        return res.status(400).json({ error: 'Valid NSE symbol is required.' });
      }
      const inst = ensureInstrument(db, {
        symbol: cleanSymbol,
        company_name: resolution.companyName || `${cleanSymbol} (NSE Equity)`,
        sector: resolution.sector || 'NSE Listed Equity',
      });

      let activeFeedItemId = feedItemId;
      let ingestedFeedItem = null;
      let ingestedEvidence = null;
      let feedFetchError = null;

      if (submittedFeedItem && String(submittedFeedItem.title || '').trim().length >= 3) {
        const inlineId = createId('feed');
        const itemType = submittedFeedItem.itemType || 'evidence';
        const titleStr = String(submittedFeedItem.title).trim().slice(0, 240);
        const bodyStr = String(submittedFeedItem.body || '').trim().slice(0, 4000);
        const sourceUrlStr = submittedFeedItem.sourceUrl ? String(submittedFeedItem.sourceUrl).trim() : null;
        const now = new Date().toISOString();

        db.prepare(`
          INSERT INTO user_feed_items (id, item_type, symbol, title, body, source_url, created_at, created_by, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'judge', 'queued')
        `).run(inlineId, itemType, inst.symbol, titleStr, bodyStr, sourceUrlStr, now);

        const evRes = await ingestUserSubmittedEvidence(db, {
          symbol: inst.symbol,
          title: titleStr,
          body: bodyStr,
          url: sourceUrlStr,
          publisher: 'Judge Live Feed Submission',
        });

        activeFeedItemId = inlineId;
        ingestedFeedItem = db.prepare('SELECT * FROM user_feed_items WHERE id = ?').get(inlineId);
        ingestedEvidence = evRes?.item || null;
        feedFetchError = evRes?.fetchError || null;

        logAuditEvent(db, {
          actor: 'judge_feed',
          eventType: 'FEED_ITEM_ADDED',
          details: {
            feedId: inlineId,
            symbol: inst.symbol,
            itemType,
            evidenceId: ingestedEvidence?.id || null,
            trustStatus: ingestedEvidence?.trust_status || null,
            manipulationFlags: ingestedEvidence?.manipulation_flags || [],
            fetchError: feedFetchError,
            atomicRun: true,
          },
        });
      }

      const runSync = Boolean(process.env.VERCEL || sync);
      const started = await startAnalysisRun(db, marketAdapter, {
        symbol: cleanSymbol,
        triggerType: ingestedFeedItem ? 'judge_feed' : triggerType,
        feedItemId: activeFeedItemId,
        acknowledgeStale: Boolean(acknowledgeStale),
        sync: runSync,
      });
      const hydrated = runSync && started.runId ? buildHydratedRunBundle(db, started.runId) : null;
      res.status(runSync ? 200 : 202).json({
        ...started,
        resolutionNote: resolution.resolutionNote,
        feedItem: ingestedFeedItem,
        ingestedEvidence,
        feedFetchError,
        hydrated,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/runs/:id', (req, res) => {
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(req.params.id);
    if (!run) {
      return res.status(404).json({ error: 'Analysis run not found.' });
    }
    let analytics = null;
    try {
      analytics = run.analytics_json ? JSON.parse(run.analytics_json) : null;
    } catch {
      analytics = null;
    }
    const stageState = loadRunStages(db, run.id);
    const forecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(run.id);
    const { evidence_packet_json: _omitPacket, stages_json: _omitStages, debate_json: _omitDebate, ...safeRun } = run;
    res.json({
      ...safeRun,
      isPartial: Boolean(run.is_partial),
      partialFailures: stageState?.partialFailures || [],
      stages: stageState?.orderedStages || [],
      recoverable: Boolean(stageState?.recoverable),
      analytics,
      forecastId: forecast?.id || null,
    });
  });

  router.get('/runs/:id/stages', (req, res) => {
    const stageState = loadRunStages(db, req.params.id);
    if (!stageState) {
      return res.status(404).json({ error: 'Analysis run not found.' });
    }
    res.json({
      runId: stageState.runId,
      status: stageState.status,
      currentStage: stageState.currentStage,
      error: stageState.error,
      isPartial: stageState.isPartial,
      partialFailures: stageState.partialFailures,
      parentRunId: stageState.parentRunId,
      evidencePacketHash: stageState.evidencePacketHash,
      hasCommittedForecast: stageState.hasCommittedForecast,
      recoverable: stageState.recoverable,
      stages: stageState.orderedStages,
    });
  });

  router.post('/runs/:id/resume', rateLimitRuns, async (req, res) => {
    try {
      const { acknowledgeStale = false, sync = false } = req.body || {};
      const runSync = Boolean(process.env.VERCEL || sync);
      const result = await resumeAnalysisRun(db, marketAdapter, req.params.id, {
        acknowledgeStale: Boolean(acknowledgeStale),
        sync: runSync,
      });
      const hydrated = runSync && result.runId ? buildHydratedRunBundle(db, result.runId) : null;
      const statusCode = result.alreadyRunning ? 409 : runSync ? 200 : 202;
      res.status(statusCode).json({ ...result, hydrated });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/runs/:id/events', (req, res) => {
    const runId = req.params.id;
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(runId);
    if (!run) {
      return res.status(404).json({ error: 'Analysis run not found.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (payload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    // Send immediate snapshot
    send({
      runId,
      stage: run.current_stage,
      status: run.status,
      message: `Current stage: ${run.current_stage}`,
      error: run.error || null,
      timestamp: new Date().toISOString(),
    });

    if (run.status === 'completed' || run.status === 'failed') {
      res.end();
      return;
    }

    const listener = (payload) => {
      send(payload);
      if (payload.status === 'completed' || payload.status === 'failed') {
        cleanup();
        res.end();
      }
    };

    const heartbeat = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      runEmitter.off(`run:${runId}`, listener);
    };

    runEmitter.on(`run:${runId}`, listener);
    req.on('close', cleanup);
  });

  router.get('/runs/:id/evidence', (req, res) => {
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    const items = db
      .prepare('SELECT * FROM evidence_items WHERE symbol = ? AND retrieved_at <= ? ORDER BY retrieved_at DESC LIMIT 35')
      .all(run.symbol, run.completed_at || new Date().toISOString())
      .map(formatEvidenceRow);
    res.json({ runId: run.id, symbol: run.symbol, items });
  });

  router.get('/runs/:id/debate', (req, res) => {
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    const rows = db.prepare('SELECT * FROM agent_reports WHERE run_id = ?').all(run.id);
    const reports = rows.map((r) => ({
      ...r,
      role_group: r.role_group || 'analyst',
      claims: JSON.parse(r.claims_json || '[]'),
      evidence_ids: JSON.parse(r.evidence_ids_json || '[]'),
      supporting_arguments: JSON.parse(r.supporting_arguments_json || '[]'),
      counterarguments: JSON.parse(r.counterarguments_json || '[]'),
      missing_evidence: JSON.parse(r.missing_evidence_json || '[]'),
      assumptions: JSON.parse(r.assumptions_json || '[]'),
      invalidation_conditions: JSON.parse(r.invalidation_conditions_json || '[]'),
      limitations: JSON.parse(r.limitations_json || '[]'),
      token_usage: r.token_usage_json ? JSON.parse(r.token_usage_json) : null,
      raw_valid: Boolean(r.raw_valid),
    }));

    let debate = null;
    try {
      debate = run.debate_json ? JSON.parse(run.debate_json) : null;
    } catch {
      debate = null;
    }

    let partialFailures = [];
    try {
      partialFailures = run.partial_failures_json ? JSON.parse(run.partial_failures_json) : [];
    } catch {
      partialFailures = [];
    }

    const forecast = db.prepare('SELECT judge_reasoning_json FROM forecasts WHERE run_id = ?').get(run.id);
    let judgeReasoning = null;
    try {
      judgeReasoning = forecast?.judge_reasoning_json ? JSON.parse(forecast.judge_reasoning_json) : null;
    } catch {
      judgeReasoning = null;
    }

    res.json({
      runId: run.id,
      symbol: run.symbol,
      evidencePacketHash: run.evidence_packet_hash || null,
      isPartial: Boolean(run.is_partial),
      partialFailures,
      reports,
      analystReports: reports.filter((r) => r.role_group === 'analyst'),
      bullReport: reports.find((r) => r.agent_name === 'bull_researcher') || null,
      bearReport: reports.find((r) => r.agent_name === 'bear_researcher') || null,
      nvidiaDebateReport: reports.find((r) => r.agent_name === 'nvidia_debate_challenger') || null,
      nvidiaReasoningReport: reports.find((r) => r.agent_name === 'nvidia_reasoning_advisor') || null,
      nvidiaConfigured: isNvidiaConfigured(),
      debate,
      judgeReasoning,
      qualityGate: judgeReasoning?.qualityGate || null,
    });
  });

  router.get('/forecasts/evaluation', (req, res) => {
    const asOf = req.query.asOf ? String(req.query.asOf) : null;
    if (asOf && Number.isNaN(Date.parse(asOf))) {
      return res.status(400).json({ error: 'Invalid asOf timestamp.' });
    }
    const evaluation = getAggregateForecastEvaluation(db, { asOf });
    res.json(evaluation);
  });

  router.get('/runs/:id/forecast', (req, res) => {
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    const ledger = getForecastHistoryForSymbol(db, run.symbol);
    const current = ledger.forecasts.find((f) => f.run_id === run.id) || null;
    const currentIdx = current ? ledger.forecasts.findIndex((f) => f.id === current.id) : -1;
    const previous = currentIdx >= 0 && currentIdx + 1 < ledger.forecasts.length ? ledger.forecasts[currentIdx + 1] : null;
    res.json({
      runId: run.id,
      symbol: run.symbol,
      forecast: current,
      previousForecast: previous,
      history: ledger.forecasts,
      calibration: ledger.calibration,
      qualityGate: current?.judge_reasoning?.qualityGate || null,
    });
  });

  router.get('/runs/:id/risk', (req, res) => {
    const snap = db.prepare('SELECT * FROM portfolio_snapshots WHERE run_id = ? ORDER BY created_at DESC LIMIT 1').get(req.params.id);
    if (!snap) return res.status(404).json({ error: 'No portfolio snapshot for this run yet.' });
    const positions = db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(snap.id).map((p) => ({
      ...p,
      risk_flags: JSON.parse(p.risk_flags_json || '[]'),
    }));
    res.json({
      ...snap,
      policy: JSON.parse(snap.policy_json || '{}'),
      decision_log: JSON.parse(snap.decision_log_json || '{}'),
      positions,
    });
  });

  router.get('/portfolio/paper', (req, res) => {
    const snap = db.prepare('SELECT * FROM portfolio_snapshots ORDER BY created_at DESC LIMIT 1').get();
    if (!snap) {
      return res.json({
        paperTradingOnly: true,
        virtualCapital: 1000000,
        cash: 1000000,
        equity_value: 0,
        total_value: 1000000,
        drawdown: 0,
        stress_shock_pct: -0.15,
        stress_drawdown: 0,
        policy: {
          virtualCapital: 1000000,
          maxSingleStockWeight: 0.2,
          maxSectorWeight: 0.35,
          maxTotalInvested: 0.8,
          maxPortfolioDrawdown: 0.12,
        },
        decision_log: {
          allocationDecision: null,
          stressTest: {
            singleStockShockPct: -0.1,
            largestPositionLoss: 0,
            broadMarketShockPct: -0.15,
            broadPortfolioLoss: 0,
            resultingDrawdown: 0,
            breachesMaxDrawdown: false,
          },
          sectorWeights: {},
        },
        positions: [],
      });
    }
    const positions = db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(snap.id).map((p) => ({
      ...p,
      risk_flags: JSON.parse(p.risk_flags_json || '[]'),
    }));
    res.json({
      paperTradingOnly: true,
      ...snap,
      policy: JSON.parse(snap.policy_json || '{}'),
      decision_log: JSON.parse(snap.decision_log_json || '{}'),
      positions,
    });
  });

  router.get('/shocks', (req, res) => {
    const shockLogs = db
      .prepare(
        "SELECT * FROM audit_events WHERE event_type IN ('REAL_SHOCK_TRIGGERED', 'FAKE_RUMOUR_FIXTURE_INGESTED', 'PROMPT_INJECTION_FIXTURE_INGESTED', 'FORECAST_COMMITTED') ORDER BY created_at DESC LIMIT 30"
      )
      .all()
      .map((row) => ({ ...row, details: JSON.parse(row.details_json || '{}') }));
    res.json({ scenarios: SHOCK_SCENARIOS, logs: shockLogs });
  });

  router.post('/shocks/:shockId/run', rateLimitRuns, async (req, res) => {
    try {
      const { shockId } = req.params;
      const { symbol = null, acknowledgeStale = true, sync = false } = req.body || {};
      let resolvedSym = symbol;
      if (symbol) {
        const resObj = await resolveSymbolSafe(marketAdapter, db, symbol);
        resolvedSym = resObj.resolvedSymbol || symbol;
      }
      const prepared = prepareShockInput(db, shockId, resolvedSym);
      const triggerType =
        shockId === 'real_shock'
          ? 'shock_real'
          : shockId === 'fake_shock'
            ? 'shock_fake'
            : 'shock_poisoned';

      const priorForecast = getForecastHistoryForSymbol(db, prepared.symbol).forecasts[0] || null;
      const runSync = Boolean(process.env.VERCEL || sync);
      const started = await startAnalysisRun(db, marketAdapter, {
        symbol: prepared.symbol,
        triggerType,
        acknowledgeStale: Boolean(acknowledgeStale),
        shockContext: prepared.scenario,
        sync: runSync,
      });
      const hydrated = runSync && started.runId ? buildHydratedRunBundle(db, started.runId) : null;

      res.status(runSync ? 200 : 202).json({
        ...started,
        scenario: prepared.scenario,
        injectedEvidence: prepared.injectedEvidence,
        priorForecast: priorForecast
          ? {
              id: priorForecast.id,
              probability_outperform: priorForecast.probability_outperform,
              committed_at: priorForecast.committed_at,
            }
          : null,
        hydrated,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/audit/:runId', (req, res) => {
    const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(req.params.runId);
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    const events = db
      .prepare('SELECT * FROM audit_events WHERE run_id = ? ORDER BY created_at ASC')
      .all(req.params.runId)
      .map((row) => ({ ...row, details: JSON.parse(row.details_json || '{}') }));
    res.json({ runId: req.params.runId, events });
  });

  router.post('/claims/inspect', async (req, res) => {
    try {
      const { symbol, claimText, sourceType, originSource, sourceUrl } = req.body || {};
      const resObj = await resolveSymbolSafe(marketAdapter, db, symbol);
      const cleanSymbol = resObj.resolvedSymbol || symbol;
      const inspected = await inspectUserClaim(db, {
        symbol: cleanSymbol,
        claimText,
        sourceType,
        originSource,
        sourceUrl,
      });
      res.status(201).json(inspected);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/instruments/:symbol/claims', async (req, res) => {
    try {
      const resObj = await resolveSymbolSafe(marketAdapter, db, req.params.symbol);
      const cleanSymbol = resObj.resolvedSymbol || req.params.symbol;
      const limit = Number(req.query.limit || 25);
      const claims = listClaimLedger(db, { symbol: cleanSymbol, limit });
      res.json({ symbol: cleanSymbol, count: claims.length, claims });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.patch('/claims/:claimId/resolve', async (req, res) => {
    try {
      const { resolutionStatus, resolutionNotes } = req.body || {};
      const resolved = resolveClaimLedgerEntry(db, {
        claimId: req.params.claimId,
        resolutionStatus,
        resolutionNotes,
      });
      res.json(resolved);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/runs/:runId/decision-card', async (req, res) => {
    try {
      const card = buildDecisionCard(db, req.params.runId);
      res.json(card);
    } catch (err) {
      res.status(err.status || 404).json({ error: err.message });
    }
  });

  router.post('/decisions', rateLimitRuns, async (req, res) => {
    try {
      const { runId, symbol, choice, invalidationCondition, thesis, targetPrice, stopPrice, notes } = req.body || {};
      const dec = await recordDecisionCheckpoint(db, marketAdapter, {
        runId,
        symbol,
        choice,
        invalidationCondition,
        thesis,
        targetPrice,
        stopPrice,
        notes,
      });
      res.status(201).json(dec);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/paper-trades', (req, res) => {
    const symbol = req.query.symbol || null;
    const status = req.query.status || null;
    const trades = listPaperTrades(db, { symbol, status });
    res.json({ count: trades.length, trades });
  });

  router.get('/paper-trades/:tradeId/monitor', async (req, res) => {
    try {
      const monitored = await monitorPaperTradeThesis(db, marketAdapter, req.params.tradeId);
      res.json(monitored);
    } catch (err) {
      res.status(err.status || 404).json({ error: err.message });
    }
  });

  router.post('/paper-trades/:tradeId/review', (req, res) => {
    try {
      const { exitPrice, userReflection } = req.body || {};
      const reviewed = closeAndReviewPaperTrade(db, {
        tradeId: req.params.tradeId,
        exitPrice: Number(exitPrice),
        userReflection,
      });
      res.json(reviewed);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/metrics/evaluation', (req, res) => {
    const successMetrics = getPlatformSuccessMetrics(db);
    const complianceAndTransparency = getComplianceAndTransparencySummary(db);
    res.json({ successMetrics, complianceAndTransparency });
  });

  router.get('/providers/health', (req, res) => {
    if (typeof marketAdapter?.getHealthStatus === 'function') {
      const health = getDetailedProviderHealth(marketAdapter, db);
      return res.json(health);
    }
    res.json({ status: 'ok', providers: [] });
  });

  router.get('/datasets/metadata', (req, res) => {
    const category = req.query.category || null;
    const symbol = req.query.symbol || null;
    const datasets = listDatasetMetadata(db, { category, symbol, publicOnly: true });
    res.json({ publicOnlyFiltered: true, count: datasets.length, datasets });
  });

  router.get('/datasets/stocks/:symbol/fundamentals', (req, res) => {
    const symbol = String(req.params.symbol || '').trim().toUpperCase();
    const row = db.prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 1').get(symbol);
    if (!row) {
      return res.json({ available: false, symbol, metrics: null });
    }
    res.json({
      available: true,
      symbol,
      metrics: {
        fiscalPeriod: row.fiscal_period,
        asOfDate: row.as_of_date,
        revenue: row.revenue,
        netProfit: row.net_profit,
        eps: row.eps,
        peRatio: row.pe_ratio,
        pbRatio: row.pb_ratio,
        roe: row.roe,
        roce: row.roce,
        debtToEquity: row.debt_to_equity,
        profitMargins: { operatingMarginPct: row.operating_margin_pct, netMarginPct: row.net_margin_pct },
        cashFlow: { operatingCashFlow: row.operating_cash_flow, freeCashFlow: row.free_cash_flow },
      },
      permissionCategory: row.permission_category,
    });
  });

  router.get('/datasets/market-activity', (req, res) => {
    const row = db.prepare('SELECT * FROM market_activity_snapshots ORDER BY session_date DESC LIMIT 1').get();
    if (!row) {
      return res.json({
        available: false,
        permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
        isSynthetic: true,
      });
    }
    res.json({
      available: true,
      sessionDate: row.session_date,
      advancing: row.advancing,
      declining: row.declining,
      unchanged: row.unchanged,
      tradingVolume: row.trading_volume,
      relativeVolume: row.relative_volume,
      marketBreadth: { breadthPct: row.breadth_pct, regime: row.breadth_regime },
      permissionCategory: row.permission_category,
      isSynthetic: false,
    });
  });

  router.get('/datasets/indices', (req, res) => {
    res.json({ catalog: NSE_INDEX_CATALOG });
  });

  router.post('/datasets/ingest', (req, res) => {
    try {
      const payload = req.body || {};
      const category = payload.category;
      if (category === 'stock_ohlcv') {
        const result = ingestStockOhlcvDataset(db, payload);
        return res.status(201).json(result);
      }
      if (category === 'fundamentals') {
        const result = ingestFundamentalsDataset(db, payload);
        return res.status(201).json(result);
      }
      if (category === 'market_activity') {
        const result = ingestMarketActivityDataset(db, payload);
        return res.status(201).json(result);
      }
      res.status(400).json({ error: `Unsupported category '${category}'` });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/datasets/stocks/:symbol/ohlcv', (req, res) => {
    const symbol = String(req.params.symbol || '').trim().toUpperCase();
    const rows = db.prepare('SELECT * FROM ohlcv_bars WHERE symbol = ? ORDER BY bar_date ASC').all(symbol);
    res.json({
      symbol,
      count: rows.length,
      bars: rows.map((r) => ({
        date: r.bar_date,
        open: r.open,
        high: r.high,
        low: r.low,
        close: r.close,
        prevClose: r.prev_close,
        dailyChange: r.daily_change,
        dailyReturnPct: r.daily_return_pct,
        volume: r.volume,
        turnover: r.turnover,
      })),
      publicDisplayApproved: true,
    });
  });

  return router;
}
