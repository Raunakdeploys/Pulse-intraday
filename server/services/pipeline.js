import { EventEmitter } from 'node:events';
import { createId, ensureInstrument, logAuditEvent } from '../db/database.js';
import { persistMarketObservation } from '../providers/marketData.js';
import { getModelConfig, runMultiAgentResearch } from '../agents/researchDesk.js';
import { formatEvidenceRow, gatherSymbolEvidence } from './evidence.js';
import { commitImmutableForecast, getForecastHistoryForSymbol } from './forecastLedger.js';
import { runPythonScript } from './pythonBridge.js';

export const runEmitter = new EventEmitter();
runEmitter.setMaxListeners(100);

function emitStage(db, runId, stage, status, message, extra = {}) {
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

export async function startAnalysisRun(
  db,
  marketAdapter,
  { symbol, triggerType = 'manual', feedItemId = null, acknowledgeStale = false, shockContext = null, sync = Boolean(process.env.VERCEL) }
) {
  const inst = ensureInstrument(db, { symbol });
  const runId = createId('run');
  const now = new Date().toISOString();
  const { provider, primaryModel, promptVersion } = getModelConfig();

  db.prepare(`
    INSERT INTO analysis_runs (
      id, instrument_id, symbol, started_at, status, current_stage,
      trigger_type, feed_item_id, model_provider, model_name, prompt_version
    ) VALUES (?, ?, ?, ?, 'running', 'queued', ?, ?, ?, ?, ?)
  `).run(runId, inst.id, inst.symbol, now, triggerType, feedItemId, provider, primaryModel, promptVersion);

  logAuditEvent(db, {
    runId,
    actor: 'pipeline_orchestrator',
    eventType: 'RUN_STARTED',
    details: { symbol: inst.symbol, triggerType, feedItemId, acknowledgeStale, shockContext },
  });

  const runner = () =>
    executeRun(db, marketAdapter, {
      runId,
      inst,
      triggerType,
      feedItemId,
      acknowledgeStale,
      shockContext,
    }).catch((err) => {
      const errMsg = err?.message || String(err);
      db.prepare("UPDATE analysis_runs SET status = 'failed', current_stage = 'failed', completed_at = ?, error = ? WHERE id = ?").run(
        new Date().toISOString(),
        errMsg,
        runId
      );
      logAuditEvent(db, {
        runId,
        actor: 'pipeline_orchestrator',
        eventType: 'RUN_FAILED',
        details: { error: errMsg },
      });
      runEmitter.emit(`run:${runId}`, {
        runId,
        stage: 'failed',
        status: 'failed',
        message: errMsg,
        error: errMsg,
        timestamp: new Date().toISOString(),
      });
    });

  if (sync) {
    await runner();
    const row = db.prepare('SELECT status, current_stage FROM analysis_runs WHERE id = ?').get(runId);
    return { runId, symbol: inst.symbol, status: row?.status || 'completed', currentStage: row?.current_stage || 'complete' };
  }

  // Launch asynchronously on persistent Node servers (AI Studio / Render)
  setImmediate(runner);
  return { runId, symbol: inst.symbol, status: 'running', currentStage: 'queued' };
}

async function executeRun(db, marketAdapter, { runId, inst, triggerType, feedItemId, acknowledgeStale, shockContext }) {
  const symbol = inst.symbol;

  // Stage 1: data_fetch
  emitStage(db, runId, 'data_fetch', 'running', `Fetching permitted NSE market data and benchmark observations for ${symbol}...`);
  const [quoteRes, benchRes, stockHist, benchHist] = await Promise.all([
    marketAdapter.getQuote(symbol, { allowFixture: true }),
    marketAdapter.getBenchmarkQuote().catch((e) => ({
      normalized: { symbol: 'NIFTY 50', lastPrice: null, source: 'UNAVAILABLE', freshness: 'unknown', notes: [e.message] },
      rawPayload: { error: e.message },
    })),
    marketAdapter.getHistory(symbol, 3).catch(() => ({ bars: [], source: 'UNAVAILABLE' })),
    marketAdapter.getHistory('NIFTY 50', 3).catch(() => ({ bars: [], source: 'UNAVAILABLE' })),
  ]);

  const quote = quoteRes.normalized;
  const benchmarkQuote = benchRes.normalized;

  if (quote.freshness === 'stale' && !acknowledgeStale) {
    throw new Error(
      `Market quote for ${symbol} is STALE (${quote.delaySeconds}s old, threshold ${quote.staleThresholdSeconds}s). Forecast refused silently using stale data; confirm stale/EOD run explicitly to proceed.`
    );
  }

  // Stage 2: normalization & evidence vault
  emitStage(db, runId, 'normalization', 'running', 'Normalizing market observations and ingesting deduplicated source evidence...');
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

  const corpActions = await marketAdapter.getCorporateActions(symbol).catch(() => ({ actions: [] }));

  // If this is fake_shock or poisoned_document, do NOT fetch new external news that could confuse the before/after test —
  // or if normal/real_shock, gather fresh evidence!
  const priorHistory = getForecastHistoryForSymbol(db, symbol);
  const priorForecast = priorHistory.forecasts[0] || null;
  const priorEvidenceIds = new Set(priorForecast?.evidence_ids || []);

  let evidenceResult;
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

  // Check whether any new verified evidence exists compared to prior run
  const verifiedTypes = new Set(['verified_exchange', 'cited_news', 'synthetic_fixture', 'external_unvetted']);
  const currentVerified = evidenceResult.items.filter((e) => verifiedTypes.has(e.trust_status));
  const hasNewVerifiedEvidenceSincePrior =
    !priorForecast ||
    (shockContext?.id === 'real_shock') ||
    (triggerType !== 'shock_fake' &&
      triggerType !== 'shock_poisoned' &&
      currentVerified.some((e) => !priorEvidenceIds.has(e.id)));

  logAuditEvent(db, {
    runId,
    actor: 'evidence_vault',
    eventType: 'EVIDENCE_PACKET_SEALED',
    details: {
      totalItems: evidenceResult.items.length,
      verifiedCount: currentVerified.length,
      quarantinedCount: evidenceResult.items.filter((e) => e.trust_status === 'quarantined_injection').length,
      unverifiedCount: evidenceResult.items.filter((e) => e.trust_status.startsWith('unverified')).length,
      hasNewVerifiedEvidenceSincePrior,
    },
  });

  // Stage 3: deterministic analytics (Python)
  emitStage(db, runId, 'analytics', 'running', 'Computing deterministic returns, volatility, RSI, beta, and NIFTY 50 relative performance in Python...');
  const analytics = await runPythonScript('analytics/engine.py', {
    symbol,
    stock_bars: stockHist.bars,
    benchmark_bars: benchHist.bars,
    corporate_actions: corpActions.actions || [],
  });
  db.prepare('UPDATE analysis_runs SET analytics_json = ? WHERE id = ?').run(JSON.stringify(analytics), runId);

  // Stage 4: multi-agent research debate
  emitStage(db, runId, 'agents', 'running', 'Running 4 independent analyst agents (Fundamental, Quant, Skeptic, Manipulation Sentinel)...');
  const research = await runMultiAgentResearch({
    symbol,
    companyName: inst.company_name,
    sector: inst.sector,
    quote,
    benchmarkQuote,
    analytics,
    evidenceItems: evidenceResult.items,
    conflicts: evidenceResult.conflicts,
    priorForecast,
    hasNewVerifiedEvidenceSincePrior,
  });

  // Stage 5: judge & immutable forecast commitment
  emitStage(db, runId, 'judge', 'running', 'Research Judge evaluating debate and committing immutable 20-session forecast...');
  const insertReport = db.prepare(`
    INSERT INTO agent_reports (
      id, run_id, agent_name, stance, summary, claims_json, evidence_ids_json,
      counterarguments_json, missing_evidence_json, confidence, limitations_json, raw_valid
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const r of research.reports) {
    insertReport.run(
      createId('rep'),
      runId,
      String(r.agent || 'unknown_agent'),
      String(r.stance || 'neutral'),
      String(r.summary || ''),
      JSON.stringify(r.claims || []),
      JSON.stringify(r.evidenceIds || []),
      JSON.stringify(r.counterarguments || []),
      JSON.stringify(r.missingEvidence || []),
      Number(r.confidence ?? 0),
      JSON.stringify([]),
      r.rawValid ? 1 : 0
    );
  }

  db.prepare('UPDATE analysis_runs SET model_name = ? WHERE id = ?').run(research.modelName || 'deterministic-desk-fallback', runId);

  const forecast = commitImmutableForecast(db, {
    runId,
    instrumentId: inst.id,
    symbol,
    baselinePrice: quote.lastPrice ?? null,
    benchmarkBaseline: benchmarkQuote?.lastPrice ?? null,
    probabilityOutperform: research.judge.probability_outperform ?? null,
    confidence: research.judge.confidence || 'low',
    thesis: research.judge.thesis || '',
    plainLanguageSummary: research.judge.plain_language_summary || '',
    invalidationConditions: research.judge.invalidation_conditions || [],
    judgeReasoning: {
      stance: research.judge.stance || 'neutral',
      evidence_strength: research.judge.evidence_strength || 'weak',
      accepted_arguments: research.judge.accepted_arguments || [],
      rejected_arguments: research.judge.rejected_arguments || [],
      data_freshness: quote.freshness || 'unknown',
      stale_acknowledged: Boolean(acknowledgeStale),
    },
    evidenceIds: research.judge.cited_evidence_ids || [],
    modelVersion: `${research.modelName || 'deterministic-desk-fallback'}/${research.promptVersion || 'v1'}`,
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
    },
  });

  // Stage 6: deterministic paper portfolio & risk engine (Python)
  emitStage(db, runId, 'risk', 'running', 'Evaluating paper portfolio risk limits and position sizing in Python...');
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
      sector: inst.sector,
      price: quote.lastPrice,
      probability_outperform: forecast.probability_outperform,
      stance: research.judge.stance,
      daily_vol: analytics.dailyVol20d,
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

  if (feedItemId) {
    db.prepare("UPDATE user_feed_items SET status = 'analyzed' WHERE id = ?").run(feedItemId);
  }

  // Stage 7: complete
  db.prepare("UPDATE analysis_runs SET status = 'completed', current_stage = 'complete', completed_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    runId
  );

  emitStage(db, runId, 'complete', 'completed', `Analysis run ${runId} completed for ${symbol}.`, {
    forecastId: forecast.id,
    snapshotId: snapId,
  });
}
