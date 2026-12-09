import express from 'express';
import { createId, ensureInstrument, logAuditEvent } from '../db/database.js';
import { persistMarketObservation } from '../providers/marketData.js';
import { inspectUserClaim, listClaimLedger, resolveClaimLedgerEntry } from '../services/claimInspector.js';
import { getDecisionMemory } from '../services/decisionMemory.js';
import { buildDecisionCard, listPaperTrades, recordDecisionCheckpoint } from '../services/decisionWorkflow.js';
import { getAggregateForecastEvaluation } from '../services/evaluation.js';
import { formatEvidenceRow, gatherSymbolEvidence, ingestUserSubmittedEvidence } from '../services/evidence.js';
import { getForecastHistoryForSymbol } from '../services/forecastLedger.js';
import { getComplianceAndTransparencySummary, getPlatformSuccessMetrics } from '../services/metricsAndCompliance.js';
import { loadRunStages, resumeAnalysisRun, runEmitter, startAnalysisRun } from '../services/pipeline.js';
import { runPythonScript } from '../services/pythonBridge.js';
import { prepareShockInput, SHOCK_SCENARIOS } from '../services/shocks.js';
import { closeAndReviewPaperTrade, monitorPaperTradeThesis } from '../services/thesisMonitor.js';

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

  router.get('/health', async (req, res) => {
    const providers = marketAdapter.getHealthStatus();
    const dbCheck = db.prepare('SELECT COUNT(*) AS count FROM instruments').get();
    res.json({
      status: 'ok',
      service: 'SIGNAL//DESK',
      paperTradingOnly: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      instrumentsCount: dbCheck.count,
      providers,
      timestamp: new Date().toISOString(),
    });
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
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) {
        return res.status(400).json({ error: 'Invalid NSE symbol format.' });
      }
      const inst = ensureInstrument(db, { symbol });
      const allowFixture = req.query.allowFixture === 'true';

      const [quoteRes, benchRes, stockHist, benchHist, corpActions, breadth] = await Promise.all([
        marketAdapter.getQuote(symbol, { allowFixture }),
        marketAdapter.getBenchmarkQuote().catch((err) => ({ normalized: null, error: err.message })),
        marketAdapter.getHistory(symbol, 3).catch((err) => ({ bars: [], error: err.message, source: 'UNAVAILABLE' })),
        marketAdapter.getHistory('NIFTY 50', 3).catch((err) => ({ bars: [], error: err.message, source: 'UNAVAILABLE' })),
        marketAdapter.getCorporateActions(symbol),
        marketAdapter.getMarketBreadth(),
      ]);

      persistMarketObservation(db, {
        symbol,
        observationType: 'quote',
        normalized: quoteRes.normalized,
        rawPayload: quoteRes.rawPayload,
      });

      const analytics = await runPythonScript('analytics/engine.py', {
        symbol,
        stock_bars: stockHist.bars || [],
        benchmark_bars: benchHist.bars || [],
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
          companyName: inst.company_name,
          marketAdapter,
        });
        evidence = gathered.items;
        evidenceErrors = gathered.errors;
      }

      const runs = db
        .prepare('SELECT id, symbol, started_at, completed_at, status, current_stage, trigger_type, model_name, is_partial, parent_run_id, evidence_packet_hash, error FROM analysis_runs WHERE symbol = ? ORDER BY started_at DESC LIMIT 10')
        .all(symbol);

      const forecastLedger = getForecastHistoryForSymbol(db, symbol);

      res.json({
        instrument: inst,
        quote: quoteRes.normalized,
        benchmarkQuote: benchRes.normalized || null,
        historyMeta: {
          stockSource: stockHist.source,
          stockBarsCount: stockHist.bars?.length || 0,
          adjustedForCorporateActions: Boolean(stockHist.adjustedForCorporateActions),
          limitation: stockHist.limitation || null,
        },
        corporateActions: corpActions.actions || [],
        marketBreadth: breadth,
        analytics,
        evidence,
        evidenceErrors,
        runs,
        forecastLedger,
      });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  router.get('/instruments/:symbol/memory', (req, res) => {
    const symbol = String(req.params.symbol || '').trim().toUpperCase();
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
      const cleanSymbol = String(symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol)) {
        return res.status(400).json({ error: 'Valid NSE symbol is required (e.g., RELIANCE, TCS, INFY).' });
      }
      if (!title || String(title).trim().length < 3) {
        return res.status(400).json({ error: 'Title must be at least 3 characters.' });
      }

      const inst = ensureInstrument(db, {
        symbol: cleanSymbol,
        company_name: companyName || `${cleanSymbol} (NSE Equity)`,
        sector: sector || 'Equities',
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
        evidence: evidenceResult?.item || null,
        fetchError: evidenceResult?.fetchError || null,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/analysis/run', rateLimitRuns, (req, res) => {
    try {
      const { symbol, triggerType = 'manual', feedItemId = null, acknowledgeStale = false } = req.body || {};
      const cleanSymbol = String(symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol)) {
        return res.status(400).json({ error: 'Valid NSE symbol is required.' });
      }
      const started = startAnalysisRun(db, marketAdapter, {
        symbol: cleanSymbol,
        triggerType,
        feedItemId,
        acknowledgeStale: Boolean(acknowledgeStale),
      });
      res.status(202).json(started);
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
      const { acknowledgeStale = false } = req.body || {};
      const result = await resumeAnalysisRun(db, marketAdapter, req.params.id, {
        acknowledgeStale: Boolean(acknowledgeStale),
      });
      const statusCode = result.alreadyRunning ? 409 : 202;
      res.status(statusCode).json(result);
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
      debate,
      judgeReasoning,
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

  router.post('/shocks/:shockId/run', rateLimitRuns, (req, res) => {
    try {
      const { shockId } = req.params;
      const { symbol = null, acknowledgeStale = true } = req.body || {};
      const prepared = prepareShockInput(db, shockId, symbol);
      const triggerType =
        shockId === 'real_shock'
          ? 'shock_real'
          : shockId === 'fake_shock'
            ? 'shock_fake'
            : 'shock_poisoned';

      const priorForecast = getForecastHistoryForSymbol(db, prepared.symbol).forecasts[0] || null;
      const started = startAnalysisRun(db, marketAdapter, {
        symbol: prepared.symbol,
        triggerType,
        acknowledgeStale: Boolean(acknowledgeStale),
        shockContext: prepared.scenario,
      });

      res.status(202).json({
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

  // --- Additive PDF Blueprint Endpoints (Claim Inspector, Decision Checkpoints, Thesis Monitor, Metrics/Compliance) ---

  const ALLOWED_CLAIM_SOURCE_TYPES = new Set([
    'telegram_tip',
    'youtube_tip',
    'news_headline',
    'social_post',
    'user_idea',
    'user_tip',
  ]);

  router.post('/claims/inspect', rateLimitRuns, async (req, res) => {
    try {
      const {
        symbol,
        claimText,
        sourceType = 'user_tip',
        originSource = 'User / Claim Inspector',
        sourceUrl = null,
        analytics = null,
      } = req.body || {};

      const cleanSymbol = String(symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol)) {
        return res.status(400).json({ error: 'Valid NSE symbol is required.' });
      }
      if (!claimText || String(claimText).trim().length < 5) {
        return res.status(400).json({ error: 'claimText must be at least 5 characters.' });
      }
      const cleanSourceType = ALLOWED_CLAIM_SOURCE_TYPES.has(sourceType) ? sourceType : 'user_tip';

      const result = await inspectUserClaim(db, {
        symbol: cleanSymbol,
        claimText: String(claimText),
        sourceType: cleanSourceType,
        originSource: String(originSource || 'User / Claim Inspector'),
        sourceUrl: sourceUrl || null,
        analytics: analytics && typeof analytics === 'object' ? analytics : null,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/claims', (req, res) => {
    const rawSymbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : null;
    if (rawSymbol && !/^[A-Z0-9&-]{1,20}$/.test(rawSymbol)) {
      return res.status(400).json({ error: 'Invalid NSE symbol format.' });
    }
    const limit = req.query.limit !== undefined ? Number.parseInt(String(req.query.limit), 10) : 25;
    if (Number.isNaN(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 100.' });
    }
    const claims = listClaimLedger(db, { symbol: rawSymbol, limit });
    res.json({ claims, count: claims.length });
  });

  router.get('/instruments/:symbol/claims', (req, res) => {
    const symbol = String(req.params.symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9&-]{1,20}$/.test(symbol)) {
      return res.status(400).json({ error: 'Invalid NSE symbol format.' });
    }
    const limit = req.query.limit !== undefined ? Number.parseInt(String(req.query.limit), 10) : 25;
    if (Number.isNaN(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 100.' });
    }
    const claims = listClaimLedger(db, { symbol, limit });
    res.json({ symbol, claims, count: claims.length });
  });

  router.patch('/claims/:id/resolve', (req, res) => {
    try {
      const { resolutionStatus, resolutionNotes = '' } = req.body || {};
      const updated = resolveClaimLedgerEntry(db, {
        claimId: req.params.id,
        resolutionStatus,
        resolutionNotes,
      });
      res.json(updated);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/runs/:id/decision-card', (req, res) => {
    try {
      const card = buildDecisionCard(db, req.params.id);
      res.json(card);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.post('/decisions', rateLimitRuns, async (req, res) => {
    try {
      const {
        runId = null,
        symbol,
        choice,
        invalidationCondition = null,
        thesis = null,
        targetPrice = null,
        stopPrice = null,
        notes = '',
      } = req.body || {};

      if (!runId && (!symbol || !/^[A-Z0-9&-]{1,20}$/.test(String(symbol).trim().toUpperCase()))) {
        return res.status(400).json({ error: 'Either runId or valid NSE symbol is required.' });
      }

      const result = await recordDecisionCheckpoint(db, marketAdapter, {
        runId,
        symbol: symbol ? String(symbol).trim().toUpperCase() : undefined,
        choice,
        invalidationCondition,
        thesis,
        targetPrice: targetPrice !== null && targetPrice !== undefined ? Number(targetPrice) : null,
        stopPrice: stopPrice !== null && stopPrice !== undefined ? Number(stopPrice) : null,
        notes,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/watchlist', (req, res) => {
    const items = db.prepare('SELECT * FROM watchlist_items ORDER BY created_at DESC LIMIT 100').all();
    res.json({ items, count: items.length });
  });

  router.get('/paper-trades', (req, res) => {
    const rawSymbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : null;
    if (rawSymbol && !/^[A-Z0-9&-]{1,20}$/.test(rawSymbol)) {
      return res.status(400).json({ error: 'Invalid NSE symbol format.' });
    }
    const rawStatus = req.query.status ? String(req.query.status).trim() : null;
    if (rawStatus && !['open', 'closed'].includes(rawStatus)) {
      return res.status(400).json({ error: "status must be 'open' or 'closed'." });
    }
    const trades = listPaperTrades(db, { symbol: rawSymbol, status: rawStatus });
    res.json({ paperTradingOnly: true, trades, count: trades.length });
  });

  router.get('/paper-trades/:id/monitor', async (req, res) => {
    try {
      const report = await monitorPaperTradeThesis(db, marketAdapter, req.params.id);
      res.json(report);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.post('/paper-trades/:id/review', (req, res) => {
    try {
      const { exitPrice, userReflection = '' } = req.body || {};
      const reviewed = closeAndReviewPaperTrade(db, {
        tradeId: req.params.id,
        exitPrice: Number(exitPrice),
        userReflection,
      });
      res.json(reviewed);
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/metrics/evaluation', (req, res) => {
    res.json({
      successMetrics: getPlatformSuccessMetrics(db),
      complianceAndTransparency: getComplianceAndTransparencySummary(db),
    });
  });

  return router;
}
