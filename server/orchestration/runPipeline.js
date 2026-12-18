import { EventEmitter } from 'node:events';
import { createId, ensureInstrument, logAuditEvent, sha256 } from '../db/database.js';
import { persistMarketObservation, reconcileBarsWithQuote } from '../providers/marketData.js';
import {
  getModelConfig,
  resolveInvokeFn,
  runBullBearResearch,
  runDebateRoundAndModerator,
  runIndependentAnalysts,
  runResearchJudge,
} from '../agents/researchDesk.js';
import { formatEvidenceRow, gatherSymbolEvidence } from '../services/evidence.js';
import {
  buildFrozenEvidencePacket,
  computeEvidenceInputHash,
  deserializeEvidencePacket,
  serializeEvidencePacket,
} from '../services/evidencePacket.js';
import { getDecisionMemory } from '../services/decisionMemory.js';
import { evaluateHumanReviewEscalation } from '../services/escalation.js';
import { commitImmutableForecast, getForecastHistoryForSymbol } from '../services/forecastLedger.js';
import { ensureLiveFundamentals } from '../services/liveFundamentals.js';
import { runQualityGateWithRepair } from '../services/qualityGate.js';
import { runPythonScript } from '../services/pythonBridge.js';
import {
  createInitialStages,
  invalidateDownstreamStages,
  loadRunStages,
  recordStageTransition,
  sanitizeErrorMessage,
  saveRunStages,
} from './checkpointStore.js';

export const runEmitter = new EventEmitter();
runEmitter.setMaxListeners(100);

// Prevents duplicate concurrent execution of the same runId
const activeRunLocks = new Set();

export function isRunActive(runId) {
  return activeRunLocks.has(runId);
}

function emitStageEvent(db, runId, stage, status, message, extra = {}) {
  db.prepare('UPDATE analysis_runs SET current_stage = ?, status = ? WHERE id = ?').run(stage, status, runId);
  const payload = {
    runId,
    stage,
    status,
    message,
    timestamp: new Date().toISOString(),
    ...extra,
  };
  runEmitter.emit(`run:${runId}`, payload);
  return payload;
}

function persistAgentReports(db, runId, reports) {
  const existingForRun = db.prepare('SELECT id, agent_name FROM agent_reports WHERE run_id = ?').all(runId);
  const byAgent = new Map(existingForRun.map((r) => [r.agent_name, r.id]));

  const insertReport = db.prepare(`
    INSERT INTO agent_reports (
      id, run_id, agent_name, role_group, stance, summary, claims_json, evidence_ids_json,
      supporting_arguments_json, counterarguments_json, missing_evidence_json,
      assumptions_json, invalidation_conditions_json, confidence, limitations_json,
      raw_valid, latency_ms, token_usage_json, model_provider, model_name, prompt_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateReport = db.prepare(`
    UPDATE agent_reports
    SET role_group = ?, stance = ?, summary = ?, claims_json = ?, evidence_ids_json = ?,
        supporting_arguments_json = ?, counterarguments_json = ?, missing_evidence_json = ?,
        assumptions_json = ?, invalidation_conditions_json = ?, confidence = ?, limitations_json = ?,
        raw_valid = ?, latency_ms = ?, token_usage_json = ?, model_provider = ?, model_name = ?, prompt_version = ?, created_at = ?
    WHERE id = ?
  `);

  const now = new Date().toISOString();
  const savedWithIds = [];
  for (const r of reports) {
    const existingId = byAgent.get(r.agent);
    if (existingId) {
      updateReport.run(
        r.roleGroup || 'analyst',
        r.stance,
        r.summary,
        JSON.stringify(r.claims || []),
        JSON.stringify(r.evidenceIds || []),
        JSON.stringify(r.supportingArguments || []),
        JSON.stringify(r.counterarguments || []),
        JSON.stringify(r.missingEvidence || []),
        JSON.stringify(r.assumptions || []),
        JSON.stringify(r.invalidationConditions || []),
        r.confidence,
        JSON.stringify(r.limitations || []),
        r.rawValid ? 1 : 0,
        r.latencyMs ?? null,
        r.tokenUsage ? JSON.stringify(r.tokenUsage) : null,
        r.modelProvider || 'google_genai',
        r.modelName || null,
        r.promptVersion || null,
        now,
        existingId
      );
      savedWithIds.push({ ...r, id: existingId });
    } else {
      const id = createId('rep');
      insertReport.run(
        id,
        runId,
        r.agent,
        r.roleGroup || 'analyst',
        r.stance,
        r.summary,
        JSON.stringify(r.claims || []),
        JSON.stringify(r.evidenceIds || []),
        JSON.stringify(r.supportingArguments || []),
        JSON.stringify(r.counterarguments || []),
        JSON.stringify(r.missingEvidence || []),
        JSON.stringify(r.assumptions || []),
        JSON.stringify(r.invalidationConditions || []),
        r.confidence,
        JSON.stringify(r.limitations || []),
        r.rawValid ? 1 : 0,
        r.latencyMs ?? null,
        r.tokenUsage ? JSON.stringify(r.tokenUsage) : null,
        r.modelProvider || 'google_genai',
        r.modelName || null,
        r.promptVersion || null,
        now
      );
      savedWithIds.push({ ...r, id });
    }
  }
  return savedWithIds;
}

function loadSavedReportsForRun(db, runId, roleGroup = null) {
  const rows = roleGroup
    ? db.prepare('SELECT * FROM agent_reports WHERE run_id = ? AND role_group = ?').all(runId, roleGroup)
    : db.prepare('SELECT * FROM agent_reports WHERE run_id = ?').all(runId);

  return rows.map((row) => ({
    id: row.id,
    agent: row.agent_name,
    roleGroup: row.role_group || 'analyst',
    stance: row.stance,
    summary: row.summary,
    claims: JSON.parse(row.claims_json || '[]'),
    evidenceIds: JSON.parse(row.evidence_ids_json || '[]'),
    supportingArguments: JSON.parse(row.supporting_arguments_json || '[]'),
    counterarguments: JSON.parse(row.counterarguments_json || '[]'),
    missingEvidence: JSON.parse(row.missing_evidence_json || '[]'),
    assumptions: JSON.parse(row.assumptions_json || '[]'),
    invalidationConditions: JSON.parse(row.invalidation_conditions_json || '[]'),
    confidence: row.confidence,
    limitations: JSON.parse(row.limitations_json || '[]'),
    rawValid: Boolean(row.raw_valid),
    failed: !row.raw_valid,
    latencyMs: row.latency_ms,
    modelProvider: row.model_provider,
    modelName: row.model_name,
    promptVersion: row.prompt_version,
  }));
}

export function startAnalysisRun(
  db,
  marketAdapter,
  {
    symbol,
    triggerType = 'manual',
    feedItemId = null,
    acknowledgeStale = false,
    shockContext = null,
    parentRunId = null,
    invokeModelFn = null,
    aiClient = null,
    sync = false,
  }
) {
  const inst = ensureInstrument(db, { symbol });
  const runId = createId('run');
  const now = new Date().toISOString();
  const { provider, primaryModel, promptVersion } = getModelConfig();
  const initialStages = createInitialStages(runId);

  db.prepare(`
    INSERT INTO analysis_runs (
      id, instrument_id, symbol, started_at, status, current_stage,
      trigger_type, feed_item_id, model_provider, model_name, prompt_version,
      stages_json, parent_run_id
    ) VALUES (?, ?, ?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    inst.id,
    inst.symbol,
    now,
    triggerType,
    feedItemId,
    provider,
    primaryModel,
    promptVersion,
    JSON.stringify(initialStages),
    parentRunId
  );

  logAuditEvent(db, {
    runId,
    actor: 'pipeline_orchestrator',
    eventType: 'RUN_STARTED',
    details: { symbol: inst.symbol, triggerType, feedItemId, acknowledgeStale, shockContext, parentRunId },
  });

  const runPromise = () =>
    executePipeline(db, marketAdapter, {
      runId,
      inst,
      triggerType,
      feedItemId,
      acknowledgeStale,
      shockContext,
      invokeModelFn,
      aiClient,
      isResume: false,
    }).catch((err) => handlePipelineFailure(db, runId, err));

  if (sync) {
    return runPromise().then(() => ({
      runId,
      symbol: inst.symbol,
      status: db.prepare('SELECT status FROM analysis_runs WHERE id = ?').get(runId)?.status,
      currentStage: db.prepare('SELECT current_stage FROM analysis_runs WHERE id = ?').get(runId)?.current_stage,
    }));
  }

  setImmediate(runPromise);
  return { runId, symbol: inst.symbol, status: 'running', currentStage: 'queued', parentRunId };
}

/**
 * Safely resumes a failed/partial run from checkpoints, or creates a linked run if recovery is unsafe
 * (e.g., immutable forecast already committed or model/prompt/input config changed incompatibly).
 */
export async function resumeAnalysisRun(
  db,
  marketAdapter,
  runId,
  { invokeModelFn = null, aiClient = null, acknowledgeStale = false, sync = false } = {}
) {
  const runRow = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(runId);
  if (!runRow) {
    const err = new Error(`Analysis run ${runId} not found.`);
    err.status = 404;
    throw err;
  }

  if (activeRunLocks.has(runId)) {
    return {
      resumed: false,
      alreadyRunning: true,
      runId,
      symbol: runRow.symbol,
      status: 'running',
      currentStage: runRow.current_stage,
      message: 'Run is already executing; duplicate concurrent execution prevented.',
    };
  }

  const inst = ensureInstrument(db, { symbol: runRow.symbol });
  const stageState = loadRunStages(db, runId);
  const { primaryModel, promptVersion } = getModelConfig();
  const hasForecast = stageState.hasCommittedForecast;
  const configMismatch =
    (runRow.prompt_version && runRow.prompt_version !== promptVersion) ||
    (runRow.model_name && runRow.model_name !== primaryModel && runRow.status === 'completed');

  // Never overwrite an immutable forecast or mutate a completed un-partial run
  if (hasForecast || configMismatch || (runRow.status === 'completed' && !runRow.is_partial)) {
    const reason = hasForecast
      ? 'Prior run already committed an immutable forecast; starting a new linked run instead of overwriting.'
      : configMismatch
        ? `Model/prompt version mismatch (${runRow.prompt_version} -> ${promptVersion}); starting a new linked run.`
        : 'Prior run already completed cleanly; starting a new linked versioned run.';

    logAuditEvent(db, {
      runId,
      actor: 'pipeline_orchestrator',
      eventType: 'RUN_UNRECOVERABLE_LINKED_RESTART',
      details: { reason },
    });

    const linked = startAnalysisRun(db, marketAdapter, {
      symbol: inst.symbol,
      triggerType: 'linked_restart',
      feedItemId: runRow.feed_item_id,
      acknowledgeStale,
      parentRunId: runId,
      invokeModelFn,
      aiClient,
      sync,
    });

    const awaited = sync ? await linked : linked;
    return {
      resumed: false,
      linkedRestart: true,
      parentRunId: runId,
      ...awaited,
      reason,
    };
  }

  db.prepare("UPDATE analysis_runs SET status = 'running', error = NULL, completed_at = NULL WHERE id = ?").run(runId);
  logAuditEvent(db, {
    runId,
    actor: 'pipeline_orchestrator',
    eventType: 'RUN_RESUMED',
    details: { fromStage: runRow.current_stage },
  });

  const runPromise = () =>
    executePipeline(db, marketAdapter, {
      runId,
      inst,
      triggerType: runRow.trigger_type,
      feedItemId: runRow.feed_item_id,
      acknowledgeStale,
      shockContext: null,
      invokeModelFn,
      aiClient,
      isResume: true,
    }).catch((err) => handlePipelineFailure(db, runId, err));

  if (sync) {
    await runPromise();
    const updated = db.prepare('SELECT status, current_stage, is_partial FROM analysis_runs WHERE id = ?').get(runId);
    return {
      resumed: true,
      runId,
      symbol: inst.symbol,
      status: updated.status,
      currentStage: updated.current_stage,
      isPartial: Boolean(updated.is_partial),
    };
  }

  setImmediate(runPromise);
  return {
    resumed: true,
    runId,
    symbol: inst.symbol,
    status: 'running',
    currentStage: runRow.current_stage,
  };
}

function handlePipelineFailure(db, runId, err) {
  const safeErr = sanitizeErrorMessage(err);
  const stageState = loadRunStages(db, runId);
  const failingStage = stageState?.currentStage || 'failed';
  if (stageState && stageState.stages[failingStage] && stageState.stages[failingStage].status === 'running') {
    recordStageTransition(db, stageState.stages, {
      runId,
      stage: failingStage,
      status: 'failed',
      errorCode: err?.code || 'PIPELINE_STAGE_ERROR',
      errorSummary: safeErr,
    });
  }

  db.prepare("UPDATE analysis_runs SET status = 'failed', completed_at = ?, error = ? WHERE id = ?").run(
    new Date().toISOString(),
    safeErr,
    runId
  );
  logAuditEvent(db, {
    runId,
    actor: 'pipeline_orchestrator',
    eventType: 'RUN_FAILED',
    details: { stage: failingStage, error: safeErr },
  });
  runEmitter.emit(`run:${runId}`, {
    runId,
    stage: failingStage,
    status: 'failed',
    message: safeErr,
    error: safeErr,
    timestamp: new Date().toISOString(),
  });
}

async function executePipeline(
  db,
  marketAdapter,
  { runId, inst, triggerType, feedItemId, acknowledgeStale, shockContext, invokeModelFn, aiClient, isResume }
) {
  if (activeRunLocks.has(runId)) {
    throw new Error(`Run ${runId} is already executing.`);
  }
  activeRunLocks.add(runId);

  try {
    const symbol = inst.symbol;
    const deadlineAt = process.env.VERCEL ? Date.now() + 55000 : Date.now() + 180000;
    const { primaryModel, promptVersion } = getModelConfig();
    const state = loadRunStages(db, runId);
    const stages = state.stages;
    let runRow = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(runId);

    const priorHistory = getForecastHistoryForSymbol(db, symbol);
    const priorForecast = priorHistory.forecasts.find((f) => f.run_id !== runId) || null;
    const priorEvidenceIds = new Set(priorForecast?.evidence_ids || []);

    // Cached runtime artifacts across stages
    let quoteRes = null;
    let benchRes = null;
    let stockHist = null;
    let benchHist = null;
    let corpActions = null;
    let marketBreadth = null;
    let marketRegime = null;
    let quote = null;
    let benchmarkQuote = null;
    let evidenceResult = null;
    let analytics = runRow.analytics_json ? JSON.parse(runRow.analytics_json) : null;
    let evidencePacket = runRow.evidence_packet_json ? deserializeEvidencePacket(runRow.evidence_packet_json) : null;

    // ─── STAGE 1: data_fetch ───────────────────────────────────────────────────────
    const dataFetchInputHash = sha256({ symbol, triggerType, acknowledgeStale: Boolean(acknowledgeStale) });
    if (
      isResume &&
      stages.data_fetch.status === 'completed' &&
      stages.data_fetch.inputHash === dataFetchInputHash &&
      evidencePacket?.marketObservation?.stockQuote
    ) {
      quote = evidencePacket.marketObservation.stockQuote;
      benchmarkQuote = evidencePacket.marketObservation.benchmarkQuote;
      corpActions = { actions: evidencePacket.marketObservation.corporateActions || [] };
      marketBreadth = evidencePacket.marketObservation.marketBreadth || null;
      marketRegime = evidencePacket.marketObservation.marketRegime || null;
      emitStageEvent(db, runId, 'data_fetch', 'running', 'Checkpoint hit: reusing fetched market data.');
    } else {
      emitStageEvent(db, runId, 'data_fetch', 'running', `Fetching permitted NSE market data for ${symbol}...`);
      recordStageTransition(db, stages, {
        runId,
        stage: 'data_fetch',
        status: 'running',
        inputHash: dataFetchInputHash,
        incrementAttempt: true,
      });

      [quoteRes, benchRes, stockHist, benchHist, corpActions, marketBreadth, marketRegime] = await Promise.all([
        marketAdapter.getQuote(symbol),
        marketAdapter.getBenchmarkQuote(),
        marketAdapter.getHistory(symbol, 3),
        marketAdapter.getHistory('NIFTY 50', 3),
        marketAdapter.getCorporateActions(symbol),
        marketAdapter.getMarketBreadth(),
        typeof marketAdapter.getMarketRegimeContext === 'function'
          ? marketAdapter.getMarketRegimeContext().catch(() => null)
          : Promise.resolve(null),
        ensureLiveFundamentals(db, marketAdapter, symbol, {
          companyName: inst.company_name,
          sector: inst.sector,
        }).catch(() => null),
      ]);

      quote = quoteRes.normalized;
      benchmarkQuote = benchRes.normalized;

      if (quote.freshness === 'stale' && !acknowledgeStale) {
        throw new Error(
          `Market quote for ${symbol} is STALE (${quote.delaySeconds}s old, threshold ${quote.staleThresholdSeconds}s). Forecast refused silently using stale data; confirm stale/EOD run explicitly to proceed.`
        );
      }

      recordStageTransition(db, stages, {
        runId,
        stage: 'data_fetch',
        status: 'completed',
        inputHash: dataFetchInputHash,
        outputRef: { source: quote.source, freshness: quote.freshness, bars: stockHist.bars?.length || 0 },
      });
    }

    // ─── STAGE 2: normalisation ────────────────────────────────────────────────────
    const normInputHash = sha256({
      symbol,
      quoteSourceTs: quote.sourceTimestamp,
      lastPrice: quote.lastPrice,
      shockId: shockContext?.id || null,
    });
    if (
      isResume &&
      stages.normalisation.status === 'completed' &&
      stages.normalisation.inputHash === normInputHash &&
      evidencePacket?.evidenceItems
    ) {
      evidenceResult = { items: evidencePacket.evidenceItems, conflicts: evidencePacket.conflicts || [] };
      emitStageEvent(db, runId, 'normalisation', 'running', 'Checkpoint hit: reusing normalised observations and evidence.');
    } else {
      emitStageEvent(db, runId, 'normalisation', 'running', 'Normalising market observations and ingesting deduplicated source evidence...');
      recordStageTransition(db, stages, {
        runId,
        stage: 'normalisation',
        status: 'running',
        inputHash: normInputHash,
        incrementAttempt: true,
      });

      if (quoteRes && benchRes) {
        const obs = persistMarketObservation(db, {
          symbol,
          observationType: 'quote',
          normalized: quote,
          rawPayload: quoteRes.rawPayload,
        });
        persistMarketObservation(db, {
          symbol,
          observationType: 'benchmark_quote',
          normalized: benchmarkQuote,
          rawPayload: benchRes.rawPayload,
        });
        db.prepare('UPDATE analysis_runs SET data_snapshot_id = ? WHERE id = ?').run(obs.id, runId);
      }

      if (shockContext && (shockContext.id === 'fake_shock' || shockContext.id === 'poisoned_document')) {
        const existingRows = db
          .prepare('SELECT * FROM evidence_items WHERE symbol = ? ORDER BY retrieved_at DESC LIMIT 30')
          .all(symbol)
          .map(formatEvidenceRow);
        evidenceResult = { items: existingRows, conflicts: [], errors: [] };
      } else {
        evidenceResult = await gatherSymbolEvidence(db, {
          symbol,
          companyName: inst.company_name,
          marketAdapter,
        });
      }

      recordStageTransition(db, stages, {
        runId,
        stage: 'normalisation',
        status: 'completed',
        inputHash: normInputHash,
        outputRef: { evidenceCount: evidenceResult.items.length, conflicts: evidenceResult.conflicts.length },
      });
    }

    const verifiedTypes = new Set(['verified_exchange', 'cited_news', 'synthetic_fixture', 'external_unvetted']);
    const currentVerified = evidenceResult.items.filter((e) => verifiedTypes.has(e.trust_status));
    const hasNewVerifiedEvidenceSincePrior =
      !priorForecast ||
      shockContext?.id === 'real_shock' ||
      (triggerType !== 'shock_fake' &&
        triggerType !== 'shock_poisoned' &&
        currentVerified.some((e) => !priorEvidenceIds.has(e.id)));

    // ─── STAGE 3: analytics (deterministic Python) ──────────────────────────────────
    const analyticsInputHash = sha256({
      symbol,
      barsLen: stockHist?.bars?.length ?? analytics?.observationCount ?? 0,
      latestBar: stockHist?.bars?.[stockHist.bars.length - 1]?.date || null,
      livePrice: quote?.lastPrice ?? null,
      quoteTs: quote?.sourceTimestamp ?? null,
      actionsCount: corpActions?.actions?.length || 0,
    });
    if (isResume && stages.analytics.status === 'completed' && stages.analytics.inputHash === analyticsInputHash && analytics) {
      emitStageEvent(db, runId, 'analytics', 'running', 'Checkpoint hit: reusing deterministic Python analytics.');
    } else {
      emitStageEvent(db, runId, 'analytics', 'running', 'Computing deterministic returns, volatility, RSI, ATR-14, beta, and NIFTY 50 relative performance...');
      recordStageTransition(db, stages, {
        runId,
        stage: 'analytics',
        status: 'running',
        inputHash: analyticsInputHash,
        incrementAttempt: true,
      });

      if (!stockHist) {
        [stockHist, benchHist] = await Promise.all([
          marketAdapter.getHistory(symbol, 3),
          marketAdapter.getHistory('NIFTY 50', 3),
        ]);
      }

      const reconciledStock = reconcileBarsWithQuote(stockHist.bars || [], quote);
      const reconciledBench = reconcileBarsWithQuote(benchHist.bars || [], benchmarkQuote);

      analytics = await runPythonScript('analytics/engine.py', {
        symbol,
        stock_bars: reconciledStock.bars,
        benchmark_bars: reconciledBench.bars,
        corporate_actions: corpActions?.actions || [],
      });
      db.prepare('UPDATE analysis_runs SET analytics_json = ? WHERE id = ?').run(JSON.stringify(analytics), runId);

      recordStageTransition(db, stages, {
        runId,
        stage: 'analytics',
        status: 'completed',
        inputHash: analyticsInputHash,
        outputRef: { observationCount: analytics.observationCount, dataSufficient: analytics.dataSufficient },
      });
    }

    // ─── STAGE 4: evidence_freeze ──────────────────────────────────────────────────
    const latestSnapForSkill = db.prepare('SELECT * FROM portfolio_snapshots ORDER BY created_at DESC LIMIT 1').get();
    const existingPositionsForSkill = latestSnapForSkill
      ? db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(latestSnapForSkill.id)
      : [];

    const freezeInputHash = computeEvidenceInputHash({
      symbol,
      quote,
      benchmarkQuote,
      evidenceItems: evidenceResult.items,
      conflicts: evidenceResult.conflicts,
    });

    const previousPacketHash = evidencePacket?.packetHash || null;
    if (
      isResume &&
      stages.evidence_freeze.status === 'completed' &&
      stages.evidence_freeze.inputHash === freezeInputHash &&
      evidencePacket
    ) {
      emitStageEvent(db, runId, 'evidence_freeze', 'running', 'Checkpoint hit: reusing frozen evidence packet.');
    } else {
      emitStageEvent(db, runId, 'evidence_freeze', 'running', 'Freezing shared immutable evidence packet and research skill outputs...');
      recordStageTransition(db, stages, {
        runId,
        stage: 'evidence_freeze',
        status: 'running',
        inputHash: freezeInputHash,
        incrementAttempt: true,
      });

      const fundRow = db
        .prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 1')
        .get(symbol);
      let rawFundMeta = {};
      try {
        rawFundMeta = fundRow?.raw_metrics_json ? JSON.parse(fundRow.raw_metrics_json) : {};
      } catch {
        rawFundMeta = {};
      }
      const fundamentals = fundRow
        ? {
            fiscalPeriod: fundRow.fiscal_period,
            periodType: fundRow.period_type,
            asOfDate: fundRow.as_of_date,
            revenue: fundRow.revenue,
            netProfit: fundRow.net_profit,
            eps: fundRow.eps,
            peRatio: fundRow.pe_ratio,
            pbRatio: fundRow.pb_ratio,
            roe: fundRow.roe,
            roce: fundRow.roce,
            roa: rawFundMeta.roa ?? null,
            forwardPe: rawFundMeta.forwardPe ?? null,
            marketCap: rawFundMeta.marketCap ?? null,
            revenueGrowthPct: rawFundMeta.revenueGrowthPct ?? null,
            earningsGrowthPct: rawFundMeta.earningsGrowthPct ?? null,
            dividendYieldPct: rawFundMeta.dividendYieldPct ?? null,
            analystTargetMean: rawFundMeta.analystTargetMean ?? null,
            analystConsensusKey: rawFundMeta.analystConsensusKey ?? null,
            analystOpinionsCount: rawFundMeta.analystOpinionsCount ?? null,
            nim: rawFundMeta.nim ?? null,
            gnpa: rawFundMeta.gnpa ?? null,
            nnpa: rawFundMeta.nnpa ?? null,
            debtToEquity: fundRow.debt_to_equity,
            profitMargins: {
              operatingMarginPct: fundRow.operating_margin_pct,
              netMarginPct: fundRow.net_margin_pct,
            },
            cashFlow: {
              operatingCashFlow: fundRow.operating_cash_flow,
              freeCashFlow: fundRow.free_cash_flow,
            },
            source: fundRow.source,
            permissionCategory: fundRow.permission_category,
          }
        : null;

      const latestInst = db.prepare('SELECT * FROM instruments WHERE symbol = ?').get(symbol) || inst;
      evidencePacket = buildFrozenEvidencePacket({
        runId,
        instrument: latestInst,
        quote,
        benchmarkQuote,
        corporateActions: corpActions?.actions || [],
        marketBreadth,
        marketRegime,
        evidenceItems: evidenceResult.items,
        conflicts: evidenceResult.conflicts,
        analytics,
        fundamentals,
        existingPositions: existingPositionsForSkill,
      });

      db.prepare('UPDATE analysis_runs SET evidence_packet_json = ?, evidence_packet_hash = ? WHERE id = ?').run(
        serializeEvidencePacket(evidencePacket),
        evidencePacket.packetHash,
        runId
      );

      // If upstream evidence changed on a resumed run, invalidate downstream LLM/forecast stages
      if (previousPacketHash && previousPacketHash !== evidencePacket.packetHash) {
        invalidateDownstreamStages(
          db,
          runId,
          stages,
          'independent_analysts',
          `Frozen packet hash changed (${previousPacketHash.slice(0, 10)} -> ${evidencePacket.packetHash.slice(0, 10)})`
        );
      }

      logAuditEvent(db, {
        runId,
        actor: 'evidence_vault',
        eventType: 'EVIDENCE_PACKET_SEALED',
        details: {
          packetHash: evidencePacket.packetHash,
          totalItems: evidencePacket.evidenceItems.length,
          verifiedCount: currentVerified.length,
          quarantinedCount: evidencePacket.evidenceItems.filter((e) => e.trust_status === 'quarantined_injection').length,
          unverifiedCount: evidencePacket.evidenceItems.filter((e) => e.trust_status.startsWith('unverified')).length,
          hasNewVerifiedEvidenceSincePrior,
        },
      });

      recordStageTransition(db, stages, {
        runId,
        stage: 'evidence_freeze',
        status: 'completed',
        inputHash: freezeInputHash,
        outputRef: { packetHash: evidencePacket.packetHash, evidenceCount: evidencePacket.evidenceItems.length },
      });
    }

    const packetAndVersionHash = sha256({
      packetHash: evidencePacket.packetHash,
      promptVersion,
      primaryModel,
    });

    // ─── STAGE 5: independent_analysts (6 concurrent bounded analysts) ─────────────
    let analystReports = null;
    let partialFailures = [];

    if (
      isResume &&
      stages.independent_analysts.status === 'completed' &&
      stages.independent_analysts.inputHash === packetAndVersionHash
    ) {
      analystReports = loadSavedReportsForRun(db, runId, 'analyst');
      if (analystReports.length > 0) {
        partialFailures.push(
          ...analystReports
            .filter((r) => r.failed)
            .map((r) => ({ agent: r.agent, required: false, error: r.error || r.summary }))
        );
        emitStageEvent(db, runId, 'independent_analysts', 'running', 'Checkpoint hit: reusing validated analyst reports.');
      } else {
        analystReports = null;
      }
    }

    if (!analystReports) {
      emitStageEvent(
        db,
        runId,
        'independent_analysts',
        'running',
        'Running 6 independent analysts concurrently across models (Fundamental, Quant, Skeptic, Sentinel, Sentiment, Macro/Sector)...'
      );
      recordStageTransition(db, stages, {
        runId,
        stage: 'independent_analysts',
        status: 'running',
        inputHash: packetAndVersionHash,
        incrementAttempt: true,
      });

      const analystRes = await runIndependentAnalysts({
        evidencePacket,
        invokeModelFn,
        aiClient,
        deadlineAt,
      });

      analystReports = persistAgentReports(db, runId, analystRes.reports);
      partialFailures.push(...analystRes.failures);

      recordStageTransition(db, stages, {
        runId,
        stage: 'independent_analysts',
        status: 'completed',
        inputHash: packetAndVersionHash,
        outputRef: {
          reportCount: analystReports.length,
          failedAgents: analystRes.failures.map((f) => f.agent),
        },
      });
    }

    // ─── STAGE 6: bull_bear_research (concurrent Bull & Bear researchers + optional live NVIDIA) ─────────
    let bullReport = null;
    let bearReport = null;
    let nvidiaDebateReport = null;
    let nvidiaReasoningReport = null;
    const bullBearInputHash = sha256({
      packetAndVersionHash,
      analystStances: analystReports.map((r) => `${r.agent}:${r.stance}:${r.failed}`),
    });

    if (
      isResume &&
      stages.bull_bear_research.status === 'completed' &&
      stages.bull_bear_research.inputHash === bullBearInputHash
    ) {
      const savedRes = loadSavedReportsForRun(db, runId, 'researcher');
      bullReport = savedRes.find((r) => r.agent === 'bull_researcher') || null;
      bearReport = savedRes.find((r) => r.agent === 'bear_researcher') || null;
      nvidiaDebateReport = loadSavedReportsForRun(db, runId, 'nvidia_debate')[0] || null;
      nvidiaReasoningReport = loadSavedReportsForRun(db, runId, 'nvidia_advisor')[0] || null;
      if (bullReport && bearReport) {
        for (const rep of [bullReport, bearReport]) {
          if (rep.failed) {
            partialFailures.push({ agent: rep.agent, error: rep.error || rep.summary });
          }
        }
        emitStageEvent(db, runId, 'bull_bear_research', 'running', 'Checkpoint hit: reusing Bull & Bear researcher theses.');
      }
    }

    if (!bullReport || !bearReport) {
      emitStageEvent(db, runId, 'bull_bear_research', 'running', 'Running adversarial Bull & Bear Researchers across models...');
      recordStageTransition(db, stages, {
        runId,
        stage: 'bull_bear_research',
        status: 'running',
        inputHash: bullBearInputHash,
        incrementAttempt: true,
      });

      const bbRes = await runBullBearResearch({
        evidencePacket,
        analystReports,
        invokeModelFn,
        aiClient,
        deadlineAt,
      });

      const savedBB = persistAgentReports(db, runId, bbRes.reports);
      bullReport = savedBB.find((r) => r.agent === 'bull_researcher');
      bearReport = savedBB.find((r) => r.agent === 'bear_researcher');
      if (bbRes.nvidiaReports?.length > 0) {
        const savedNvidia = persistAgentReports(db, runId, bbRes.nvidiaReports);
        nvidiaDebateReport = savedNvidia.find((r) => r.agent === 'nvidia_debate_challenger') || null;
        nvidiaReasoningReport = savedNvidia.find((r) => r.agent === 'nvidia_reasoning_advisor') || null;
      }
      if (bbRes.nvidiaFailures?.length > 0) {
        logAuditEvent(db, {
          runId,
          actor: 'nvidia_nim',
          eventType: 'NVIDIA_SIDE_PANEL_PARTIAL',
          details: { nvidiaFailures: bbRes.nvidiaFailures },
        });
      }
      partialFailures.push(...bbRes.failures);

      recordStageTransition(db, stages, {
        runId,
        stage: 'bull_bear_research',
        status: 'completed',
        inputHash: bullBearInputHash,
        outputRef: {
          bullStance: bullReport?.stance,
          bearStance: bearReport?.stance,
          nvidiaDebateStance: nvidiaDebateReport?.stance || null,
          nvidiaReasoningStance: nvidiaReasoningReport?.stance || null,
          failures: bbRes.failures.map((f) => f.agent),
          nvidiaFailures: (bbRes.nvidiaFailures || []).map((f) => f.agent),
        },
      });
    }

    // ─── STAGE 7: debate (1 rebuttal round + Debate Moderator) ───────────────────
    let debateRecord = runRow.debate_json ? JSON.parse(runRow.debate_json) : null;
    const debateInputHash = sha256({
      bullBearInputHash,
      bullSummary: bullReport?.summary,
      bearSummary: bearReport?.summary,
      nvidiaSummary: nvidiaDebateReport?.summary || null,
    });

    if (isResume && stages.debate.status === 'completed' && stages.debate.inputHash === debateInputHash && debateRecord) {
      emitStageEvent(db, runId, 'debate', 'running', 'Checkpoint hit: reusing moderated debate record.');
    } else {
      emitStageEvent(db, runId, 'debate', 'running', 'Running Round 2 cross-model rebuttals and Debate Moderator audit...');
      recordStageTransition(db, stages, {
        runId,
        stage: 'debate',
        status: 'running',
        inputHash: debateInputHash,
        incrementAttempt: true,
      });

      const debateRes = await runDebateRoundAndModerator({
        evidencePacket,
        analystReports,
        bullReport,
        bearReport,
        nvidiaDebateReport,
        nvidiaReasoningReport,
        invokeModelFn,
        aiClient,
        deadlineAt,
      });

      debateRecord = debateRes.debateRecord;
      db.prepare('UPDATE analysis_runs SET debate_json = ? WHERE id = ?').run(JSON.stringify(debateRecord), runId);

      recordStageTransition(db, stages, {
        runId,
        stage: 'debate',
        status: 'completed',
        inputHash: debateInputHash,
        outputRef: {
          roundsCompleted: debateRecord.roundsCompleted,
          disputedCount: debateRecord.disputedClaims.length,
          unsupportedCount: debateRecord.unsupportedClaims.length,
        },
      });
    }

    // ─── STAGE 8: research_judge ───────────────────────────────────────────────────
    const decisionMemory = getDecisionMemory(db, {
      symbol,
      sector: inst.sector,
      asOf: runRow.started_at,
      limit: 5,
    });

    const judgeInputHash = sha256({
      debateInputHash,
      moderatorSummary: debateRecord.moderatorSummary,
      memoryCount: decisionMemory.count,
    });

    emitStageEvent(db, runId, 'research_judge', 'running', 'Research Judge synthesizing analyst reports, cross-model debate, and historical context...');
    recordStageTransition(db, stages, {
      runId,
      stage: 'research_judge',
      status: 'running',
      inputHash: judgeInputHash,
      incrementAttempt: true,
    });

    const judgeStageRes = await runResearchJudge({
      evidencePacket,
      analystReports,
      bullReport,
      bearReport,
      nvidiaDebateReport,
      nvidiaReasoningReport,
      debateRecord,
      decisionMemory,
      priorForecast,
      hasNewVerifiedEvidenceSincePrior,
      invokeModelFn,
      aiClient,
      deadlineAt,
    });

    let liveQualityInvokeFn = invokeModelFn;
    if (typeof liveQualityInvokeFn !== 'function') {
      try {
        liveQualityInvokeFn = resolveInvokeFn(null, aiClient, deadlineAt).invokeFn;
      } catch {
        liveQualityInvokeFn = null;
      }
    }

    const qualityGateRes = await runQualityGateWithRepair({
      evidencePacket,
      analystReports,
      bullReport,
      bearReport,
      debateRecord,
      judge: judgeStageRes.judge,
      decisionMemory,
      invokeModelFn: liveQualityInvokeFn,
      modelConfig: getModelConfig(),
      enableLlmRepair: typeof invokeModelFn !== 'function' && typeof liveQualityInvokeFn === 'function',
      deadlineAt,
    });

    const finalJudge = qualityGateRes.judge;
    const qualityGate = qualityGateRes.qualityGate;

    logAuditEvent(db, {
      runId,
      actor: 'chief_research_editor',
      eventType: 'QUALITY_GATE_AUDITED',
      details: {
        initialScore: qualityGate.initialScore,
        finalScore: qualityGate.finalScore,
        band: qualityGate.band,
        meetsTarget90: qualityGate.meetsTarget90,
        criticalFailureOverride: qualityGate.criticalFailureOverride,
        repairCyclesExecuted: qualityGate.repairCyclesExecuted,
        falseReasoningCount: qualityGate.falseReasoningDetections.length,
      },
    });

    const isPartial = partialFailures.length > 0 ? 1 : 0;
    db.prepare('UPDATE analysis_runs SET model_name = ?, is_partial = ?, partial_failures_json = ? WHERE id = ?').run(
      judgeStageRes.modelName,
      isPartial,
      JSON.stringify(partialFailures),
      runId
    );

    if (partialFailures.length > 0) {
      logAuditEvent(db, {
        runId,
        actor: 'pipeline_orchestrator',
        eventType: 'RUN_PARTIAL',
        details: { partialFailures },
      });
    }

    recordStageTransition(db, stages, {
      runId,
      stage: 'research_judge',
      status: 'completed',
      inputHash: judgeInputHash,
      outputRef: {
        stance: finalJudge.stance,
        probabilityOutperform: finalJudge.probability_outperform,
        confidence: finalJudge.confidence,
        evidenceStrength: finalJudge.evidence_strength,
        qualityScore: qualityGate.finalScore,
        qualityBand: qualityGate.band,
      },
    });

    // ─── STAGE 9: forecast_commit (immutable) ─────────────────────────────────────
    emitStageEvent(db, runId, 'forecast_commit', 'running', 'Applying deterministic sufficiency rules and committing immutable 20-session forecast...');
    recordStageTransition(db, stages, {
      runId,
      stage: 'forecast_commit',
      status: 'running',
      inputHash: evidencePacket.packetHash,
      incrementAttempt: true,
    });

    const existingForecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(runId);
    if (existingForecast) {
      throw new Error(`Forecast already exists for run ${runId}; immutable forecast commitments cannot be overwritten.`);
    }

    const humanReviewEscalation = evaluateHumanReviewEscalation({
      evidenceItems: evidencePacket.evidenceItems,
      conflicts: evidencePacket.conflicts,
      corporateActions: evidencePacket.marketObservation?.corporateActions || [],
      quote,
      analytics,
    });

    if (humanReviewEscalation.requiresHumanReview) {
      logAuditEvent(db, {
        runId,
        actor: 'escalation_gate',
        eventType: 'RUN_HUMAN_REVIEW_ESCALATED',
        details: humanReviewEscalation,
      });
    }

    const forecast = commitImmutableForecast(db, {
      runId,
      instrumentId: inst.id,
      symbol,
      baselinePrice: quote.lastPrice,
      benchmarkBaseline: benchmarkQuote?.lastPrice ?? null,
      probabilityOutperform: finalJudge.probability_outperform,
      confidence: finalJudge.confidence,
      thesis: finalJudge.thesis,
      plainLanguageSummary: finalJudge.plain_language_summary,
      invalidationConditions: finalJudge.invalidation_conditions,
      judgeReasoning: {
        stance: finalJudge.stance,
        plain_language_hindi: finalJudge.plain_language_hindi || '',
        evidence_strength: finalJudge.evidence_strength,
        accepted_arguments: finalJudge.accepted_arguments,
        rejected_arguments: finalJudge.rejected_arguments,
        when_to_buy: finalJudge.when_to_buy || [],
        when_to_hold_or_exit: finalJudge.when_to_hold_or_exit || [],
        pros: finalJudge.pros || [],
        cons: finalJudge.cons || [],
        unresolved_disagreements: finalJudge.unresolved_disagreements || [],
        failed_agents: finalJudge.failed_agents,
        memory_records_consulted: finalJudge.memory_records_consulted,
        data_freshness: quote.freshness,
        stale_acknowledged: Boolean(acknowledgeStale),
        evidence_packet_hash: evidencePacket.packetHash,
        humanReviewEscalation,
        qualityGate,
      },
      evidenceIds: finalJudge.cited_evidence_ids,
      modelVersion: `${judgeStageRes.modelName}/${judgeStageRes.promptVersion}`,
      evidencePacketHash: evidencePacket.packetHash,
    });

    logAuditEvent(db, {
      runId,
      actor: 'research_judge',
      eventType: 'FORECAST_COMMITTED',
      details: {
        forecastId: forecast.id,
        probabilityOutperform: forecast.probability_outperform,
        priorProbability: priorForecast?.probability_outperform ?? null,
        baselinePrice: forecast.baseline_price,
        benchmarkBaseline: forecast.benchmark_baseline,
        status: forecast.status,
        evidencePacketHash: evidencePacket.packetHash,
        requiresHumanReview: humanReviewEscalation.requiresHumanReview,
      },
    });

    recordStageTransition(db, stages, {
      runId,
      stage: 'forecast_commit',
      status: 'completed',
      inputHash: evidencePacket.packetHash,
      outputRef: { forecastId: forecast.id, status: forecast.status, probability: forecast.probability_outperform },
    });

    // ─── STAGE 10: risk (deterministic Python) ────────────────────────────────────
    emitStageEvent(db, runId, 'risk', 'running', 'Evaluating paper portfolio risk limits and position sizing in Python...');
    recordStageTransition(db, stages, {
      runId,
      stage: 'risk',
      status: 'running',
      inputHash: forecast.id,
      incrementAttempt: true,
    });

    const latestSnap = db.prepare('SELECT * FROM portfolio_snapshots ORDER BY created_at DESC LIMIT 1').get();
    const existingPositions = latestSnap
      ? db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(latestSnap.id)
      : [];

    const riskResult = await runPythonScript('analytics/risk.py', {
      existing_positions: existingPositions,
      current_drawdown: latestSnap?.drawdown || 0.0,
      candidate: {
        instrument_id: inst.id,
        symbol,
        sector: evidencePacket?.instrument?.sector || inst.sector,
        price: quote.lastPrice,
        probability_outperform: forecast.probability_outperform,
        stance: judgeStageRes.judge.stance,
        daily_vol: analytics.dailyVol20d,
        atr_pct: analytics?.metrics?.atr14?.value?.atrPct ?? null,
        stale_blocked: quote.freshness === 'stale' && !acknowledgeStale,
        run_id: runId,
      },
    });

    const snapId = createId('snap');
    db.prepare(`
      INSERT INTO portfolio_snapshots (
        id, run_id, virtual_capital, cash, equity_value, total_value,
        drawdown, stress_shock_pct, stress_drawdown, policy_json, decision_log_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      snapId,
      runId,
      riskResult.virtualCapital,
      riskResult.cash,
      riskResult.equityValue,
      riskResult.totalValue,
      riskResult.currentDrawdown,
      riskResult.stressTest.broadMarketShockPct,
      riskResult.stressTest.resultingDrawdown,
      JSON.stringify(riskResult.policy),
      JSON.stringify({
        allocationDecision: riskResult.allocationDecision,
        stressTest: riskResult.stressTest,
        sectorWeights: riskResult.sectorWeights,
      }),
      new Date().toISOString()
    );

    const insertPos = db.prepare(`
      INSERT INTO paper_positions (
        id, snapshot_id, instrument_id, symbol, sector, quantity, entry_price,
        current_price, market_value, weight, stop_or_exit_rule, rationale, status, risk_flags_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const pos of riskResult.positions) {
      insertPos.run(
        createId('pos'),
        snapId,
        pos.instrument_id,
        pos.symbol,
        pos.sector,
        pos.quantity,
        pos.entry_price,
        pos.current_price,
        pos.market_value,
        pos.weight,
        pos.stop_or_exit_rule,
        pos.rationale,
        pos.status,
        JSON.stringify(pos.risk_flags || [])
      );
    }

    logAuditEvent(db, {
      runId,
      actor: 'risk_engine',
      eventType: 'PAPER_PORTFOLIO_EVALUATED',
      details: {
        snapshotId: snapId,
        decision: riskResult.allocationDecision,
        cash: riskResult.cash,
        equityValue: riskResult.equityValue,
      },
    });

    recordStageTransition(db, stages, {
      runId,
      stage: 'risk',
      status: 'completed',
      inputHash: forecast.id,
      outputRef: { snapshotId: snapId, decision: riskResult.allocationDecision?.action || 'evaluated' },
    });

    if (feedItemId) {
      db.prepare("UPDATE user_feed_items SET status = 'analyzed' WHERE id = ?").run(feedItemId);
    }

    // ─── STAGE 11: complete ────────────────────────────────────────────────────────
    recordStageTransition(db, stages, {
      runId,
      stage: 'complete',
      status: 'completed',
      inputHash: evidencePacket.packetHash,
      outputRef: { forecastId: forecast.id, snapshotId: snapId, isPartial: Boolean(isPartial) },
      incrementAttempt: true,
    });
    saveRunStages(db, runId, stages);

    db.prepare("UPDATE analysis_runs SET status = 'completed', current_stage = 'complete', completed_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      runId
    );

    emitStageEvent(db, runId, 'complete', 'completed', `Analysis run ${runId} completed for ${symbol}.`, {
      forecastId: forecast.id,
      snapshotId: snapId,
      packetHash: evidencePacket.packetHash,
      isPartial: Boolean(isPartial),
    });
  } finally {
    activeRunLocks.delete(runId);
  }
}
