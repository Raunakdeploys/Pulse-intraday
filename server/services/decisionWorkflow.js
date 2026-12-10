import { createId, ensureInstrument, logAuditEvent } from '../db/database.js';
import { sanitizeUntrustedText } from '../security/guard.js';
import { deserializeEvidencePacket } from './evidencePacket.js';
import { evaluateHumanReviewEscalation } from './escalation.js';
import { formatForecastRow } from './forecastLedger.js';
import {
  buildActionableDecisionSummary,
  buildSectorFundamentalAudit,
  classifyNewsEvidence,
} from './qualityGate.js';
import { runPythonScript } from './pythonBridge.js';

export const DECISION_CHOICES = Object.freeze([
  'research_only',
  'add_to_watchlist',
  'create_paper_trade',
  'request_deeper_research',
  'reject_idea',
]);

function safeJsonParse(s, fallback) {
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function buildDecisionCard(db, runId) {
  const run = db.prepare('SELECT * FROM analysis_runs WHERE id = ?').get(runId);
  if (!run) {
    const err = new Error(`Analysis run ${runId} not found.`);
    err.status = 404;
    throw err;
  }

  const inst = ensureInstrument(db, { symbol: run.symbol });
  const forecastRow = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(run.id);
  const forecast = formatForecastRow(forecastRow);
  const packet = deserializeEvidencePacket(run.evidence_packet_json);
  const debate = safeJsonParse(run.debate_json, null);
  const analytics = safeJsonParse(run.analytics_json, null);

  const reports = db.prepare('SELECT * FROM agent_reports WHERE run_id = ?').all(run.id);
  const bullReport = reports.find((r) => r.agent_name === 'bull_researcher');
  const bearReport = reports.find((r) => r.agent_name === 'bear_researcher');

  const snap = db.prepare('SELECT * FROM portfolio_snapshots WHERE run_id = ? ORDER BY created_at DESC LIMIT 1').get();
  const snapDecisionLog = snap ? safeJsonParse(snap.decision_log_json, {}) : {};
  const snapPolicy = snap ? safeJsonParse(snap.policy_json, {}) : {};
  const positions = snap ? db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(snap.id) : [];
  const candidatePosition = positions.find((p) => p.symbol === run.symbol) || null;

  const quote = packet?.marketObservation?.stockQuote || null;
  const escalation =
    forecast?.judge_reasoning?.humanReviewEscalation ||
    evaluateHumanReviewEscalation({
      evidenceItems: packet?.evidenceItems || [],
      conflicts: packet?.conflicts || [],
      corporateActions: packet?.marketObservation?.corporateActions || [],
      quote,
      analytics,
    });

  const entryPrice = quote?.lastPrice ?? forecast?.baseline_price ?? null;
  const vol = typeof analytics?.dailyVol20d === 'number' && analytics.dailyVol20d > 0 ? analytics.dailyVol20d : 0.025;
  const atrPctRaw = analytics?.metrics?.atr14?.sufficient ? analytics.metrics.atr14.value?.atrPct : null;
  const atrPct = typeof atrPctRaw === 'number' && atrPctRaw > 0 ? atrPctRaw / 100 : 0;
  const stopPct = Math.min(0.08, Math.max(0.03, 2 * vol, 1.5 * atrPct));
  const horizonMovePct = Math.min(0.25, Math.max(0.04, vol * Math.sqrt(20) * 1.1));

  const upsideScenario = {
    summary:
      debate?.strongestBullArgument ||
      bullReport?.summary ||
      'Upside depends on verified earnings/filing catalysts outperforming NIFTY 50 over 20 sessions.',
    illustrativeHorizonBandPct: Number((horizonMovePct * 100).toFixed(2)),
    indicativeTargetPrice: entryPrice ? Number((entryPrice * (1 + horizonMovePct)).toFixed(2)) : null,
  };

  const downsideScenario = {
    summary:
      debate?.strongestBearArgument ||
      bearReport?.summary ||
      'Downside risk includes margin compression, sector headwinds, or stop-loss breach.',
    volatilityStopPct: Number((stopPct * 100).toFixed(2)),
    indicativeStopPrice: entryPrice ? Number((entryPrice * (1 - stopPct)).toFixed(2)) : null,
  };

  const claimInspections = db
    .prepare('SELECT id, verification_status, spread_count, manipulation_flags_json FROM claim_ledger WHERE symbol = ? ORDER BY updated_at DESC LIMIT 5')
    .all(run.symbol)
    .map((c) => ({
      id: c.id,
      verificationStatus: c.verification_status,
      spreadCount: c.spread_count,
      manipulationFlags: safeJsonParse(c.manipulation_flags_json, []),
    }));

  const qGate = forecast?.judge_reasoning?.qualityGate || {};
  const sectorAudit =
    qGate.sectorAudit ||
    buildSectorFundamentalAudit({
      symbol: run.symbol,
      sector: inst.sector,
      fundamentals: packet?.skills?.valuation_review?.data?.fundamentals || null,
      evidenceItems: packet?.evidenceItems || [],
      corporateActions: packet?.marketObservation?.corporateActions || [],
    });
  const newsAudit =
    qGate.newsAudit ||
    classifyNewsEvidence(packet?.evidenceItems || [], packet?.conflicts || []);

  const actionSummary = buildActionableDecisionSummary({
    symbol: run.symbol,
    quote,
    analytics,
    forecast,
    judge: forecast?.judge_reasoning || {},
    riskResult: {
      allocationDecision: snapDecisionLog.allocationDecision || null,
      stressTest: snapDecisionLog.stressTest || null,
    },
    sectorAudit,
    newsAudit,
    bullReport,
    bearReport,
    debateRecord: debate,
    upsideScenario,
    downsideScenario,
  });

  return {
    runId: run.id,
    symbol: run.symbol,
    companyName: inst.company_name,
    sector: inst.sector,
    asOf: quote?.sourceTimestamp || run.completed_at || run.started_at,
    dataFreshness: quote?.freshness || 'unknown',
    evidenceSummary: {
      packetHash: run.evidence_packet_hash || null,
      totalEvidenceCount: packet?.evidenceItems?.length || 0,
      conflictsCount: packet?.conflicts?.length || 0,
      evidenceStrength: forecast?.judge_reasoning?.evidence_strength || 'weak',
    },
    dissentAndDebate: {
      strongestBullArgument: debate?.strongestBullArgument || bullReport?.summary || null,
      strongestBearArgument: debate?.strongestBearArgument || bearReport?.summary || null,
      disputedClaimsCount: debate?.disputedClaims?.length || 0,
      missingEvidence: debate?.missingEvidence || [],
      unresolvedDisagreements: actionSummary.unresolvedDisagreements,
    },
    forecastSnapshot: forecast
      ? {
          forecastId: forecast.id,
          probabilityOutperform: forecast.probability_outperform,
          confidence: forecast.confidence,
          horizonDays: forecast.horizon_days,
          thesis: forecast.thesis,
          plainLanguageSummary: forecast.plain_language_summary,
          invalidationConditions: forecast.invalidation_conditions,
        }
      : null,
    upsideScenario,
    downsideScenario,
    actionSummary,
    riskPlan: {
      paperTradingOnly: true,
      allocationDecision: snapDecisionLog.allocationDecision || null,
      suggestedPosition: candidatePosition,
      policy: snapPolicy,
      minCashBufferPct: Number(((snapPolicy.minCashBuffer ?? 0.2) * 100).toFixed(1)),
      maxDailyLossPct: Number(((snapPolicy.maxDailyLossPct ?? 0.03) * 100).toFixed(1)),
    },
    humanReviewEscalation: escalation,
    recentClaimInspections: claimInspections,
    availableChoices: DECISION_CHOICES,
    complianceDisclosure:
      'Educational research and risk-managed paper trading only. Not SEBI-registered investment advice; returns are never guaranteed.',
  };
}

export async function recordDecisionCheckpoint(
  db,
  marketAdapter,
  {
    runId = null,
    symbol,
    choice,
    invalidationCondition = null,
    thesis = null,
    targetPrice = null,
    stopPrice = null,
    notes = '',
  }
) {
  const cleanChoice = String(choice || '').trim();
  if (!DECISION_CHOICES.includes(cleanChoice)) {
    throw new Error(`Invalid decision choice '${cleanChoice}'. Allowed: ${DECISION_CHOICES.join(', ')}`);
  }

  let targetSymbol = symbol;
  let card = null;
  if (runId) {
    card = buildDecisionCard(db, runId);
    targetSymbol = card.symbol;
  }

  const inst = ensureInstrument(db, { symbol: targetSymbol });
  const decisionId = createId('dec');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO user_decisions (id, run_id, instrument_id, symbol, choice, notes, decision_card_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    decisionId,
    runId,
    inst.id,
    inst.symbol,
    cleanChoice,
    sanitizeUntrustedText(notes).slice(0, 500),
    JSON.stringify(card || { symbol: inst.symbol, standalone: true }),
    now
  );

  let actionResult = { choice: cleanChoice };

  if (cleanChoice === 'add_to_watchlist') {
    const existing = db.prepare('SELECT id FROM watchlist_items WHERE symbol = ?').get(inst.symbol);
    if (!existing) {
      db.prepare(`
        INSERT INTO watchlist_items (id, instrument_id, symbol, run_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(createId('wlt'), inst.id, inst.symbol, runId, sanitizeUntrustedText(notes || card?.forecastSnapshot?.thesis || ''), now);
    } else {
      db.prepare('UPDATE watchlist_items SET run_id = ?, reason = ? WHERE symbol = ?').run(
        runId,
        sanitizeUntrustedText(notes || card?.forecastSnapshot?.thesis || ''),
        inst.symbol
      );
    }
    actionResult.watchlistItem = db.prepare('SELECT * FROM watchlist_items WHERE symbol = ?').get(inst.symbol);
  } else if (cleanChoice === 'request_deeper_research') {
    const feedId = createId('feed');
    db.prepare(`
      INSERT INTO user_feed_items (id, item_type, symbol, title, body, created_at, created_by, status)
      VALUES (?, 'deeper_research', ?, ?, ?, ?, 'human_checkpoint', 'queued')
    `).run(
      feedId,
      inst.symbol,
      `Deeper research requested for ${inst.symbol}`,
      sanitizeUntrustedText(notes || 'Follow-up verification requested at human decision checkpoint.'),
      now
    );
    actionResult.queuedResearchId = feedId;
  } else if (cleanChoice === 'create_paper_trade') {
    const resolvedThesis = sanitizeUntrustedText(thesis || card?.forecastSnapshot?.thesis || '');
    const resolvedInvalidation = sanitizeUntrustedText(
      invalidationCondition || card?.forecastSnapshot?.invalidationConditions?.[0] || ''
    );
    if (!resolvedThesis || !resolvedInvalidation) {
      throw new Error(
        'Opening a paper trade requires a pre-defined thesis and invalidation condition per risk-managed paper trading rules.'
      );
    }

    // Fetch deterministic quote & evaluate deterministic risk sizing via Python
    const quoteRes = await marketAdapter.getQuote(inst.symbol, { allowFixture: true }).catch(() => null);
    const entryPrice = quoteRes?.normalized?.lastPrice ?? card?.riskPlan?.suggestedPosition?.entry_price ?? null;
    if (!entryPrice || entryPrice <= 0) {
      throw new Error(`Verified market price unavailable for ${inst.symbol}; cannot open paper trade.`);
    }

    const latestSnap = db.prepare('SELECT * FROM portfolio_snapshots ORDER BY created_at DESC LIMIT 1').get();
    const existingPositions = latestSnap
      ? db.prepare('SELECT * FROM paper_positions WHERE snapshot_id = ?').all(latestSnap.id)
      : [];

    // Estimate current daily realized loss from today's closed paper_trade_journal entries
    const todayPrefix = now.slice(0, 10);
    const closedToday = db
      .prepare("SELECT SUM(realized_pnl) AS pnl_sum FROM paper_trade_journal WHERE status = 'closed' AND closed_at LIKE ?")
      .get(`${todayPrefix}%`);
    const dailyLossPct = closedToday?.pnl_sum && closedToday.pnl_sum < 0
      ? Math.abs(closedToday.pnl_sum) / 1000000
      : 0;

    const prob = card?.forecastSnapshot?.probabilityOutperform ?? 0.58;
    const stance = prob >= 0.52 ? 'bullish' : 'neutral';
    const cardRunRow = runId ? db.prepare('SELECT analytics_json FROM analysis_runs WHERE id = ?').get(runId) : null;
    const cardAnalytics = cardRunRow?.analytics_json ? safeJsonParse(cardRunRow.analytics_json, null) : null;
    const riskResult = await runPythonScript('analytics/risk.py', {
      existing_positions: existingPositions,
      current_drawdown: latestSnap?.drawdown || 0.0,
      current_daily_loss_pct: dailyLossPct,
      candidate: {
        instrument_id: inst.id,
        symbol: inst.symbol,
        sector: inst.sector,
        price: entryPrice,
        probability_outperform: prob,
        stance,
        daily_vol: cardAnalytics?.dailyVol20d || 0.02,
        atr_pct: cardAnalytics?.metrics?.atr14?.sufficient ? cardAnalytics.metrics.atr14.value?.atrPct : null,
        stale_blocked: quoteRes?.normalized?.freshness === 'stale' && !card,
        run_id: runId || decisionId,
      },
    });

    if (riskResult.allocationDecision?.status !== 'accepted' || riskResult.allocationDecision?.allocatedQuantity <= 0) {
      const reasons = (riskResult.allocationDecision?.reasons || []).join(' ');
      const err = new Error(`Paper trade blocked by deterministic risk policy: ${reasons}`);
      err.status = 422;
      throw err;
    }

    const qty = riskResult.allocationDecision.allocatedQuantity;
    const weight = riskResult.allocationDecision.allocatedWeight;
    const computedStop =
      typeof stopPrice === 'number' && stopPrice > 0 && stopPrice < entryPrice
        ? Number(stopPrice.toFixed(2))
        : riskResult.allocationDecision.stopPrice || Number((entryPrice * 0.95).toFixed(2));
    const computedTarget =
      typeof targetPrice === 'number' && targetPrice > entryPrice
        ? Number(targetPrice.toFixed(2))
        : card?.upsideScenario?.indicativeTargetPrice || Number((entryPrice * 1.08).toFixed(2));

    const tradeId = createId('ptj');
    db.prepare(`
      INSERT INTO paper_trade_journal (
        id, run_id, decision_id, instrument_id, symbol, sector, side, quantity,
        entry_price, current_price, stop_price, target_price, weight, thesis,
        entry_reason, invalidation_condition, upside_scenario, downside_scenario,
        status, thesis_status, opened_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'LONG', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 'intact', ?, ?)
    `).run(
      tradeId,
      runId,
      decisionId,
      inst.id,
      inst.symbol,
      inst.sector,
      qty,
      entryPrice,
      entryPrice,
      computedStop,
      computedTarget,
      weight,
      resolvedThesis,
      sanitizeUntrustedText(notes || 'Opened via Decision Card checkpoint with deterministic volatility sizing.'),
      resolvedInvalidation,
      card?.upsideScenario?.summary || `Upside target INR ${computedTarget}`,
      card?.downsideScenario?.summary || `Stop-loss floor INR ${computedStop}`,
      now,
      now
    );

    actionResult.paperTrade = formatPaperTradeRow(db.prepare('SELECT * FROM paper_trade_journal WHERE id = ?').get(tradeId));
    actionResult.riskAllocation = riskResult.allocationDecision;
  }

  logAuditEvent(db, {
    runId,
    actor: 'human_decision_checkpoint',
    eventType: 'USER_DECISION_RECORDED',
    details: { decisionId, symbol: inst.symbol, choice: cleanChoice },
  });

  return {
    decisionId,
    runId,
    symbol: inst.symbol,
    choice: cleanChoice,
    createdAt: now,
    ...actionResult,
  };
}

export function formatPaperTradeRow(row) {
  if (!row) return null;
  let review = null;
  try {
    review = row.post_trade_review_json ? JSON.parse(row.post_trade_review_json) : null;
  } catch {
    review = null;
  }
  return {
    ...row,
    post_trade_review: review,
  };
}

export function listPaperTrades(db, { symbol = null, status = null } = {}) {
  let sql = 'SELECT * FROM paper_trade_journal';
  const clauses = [];
  const params = [];
  if (symbol) {
    clauses.push('symbol = ?');
    params.push(String(symbol).toUpperCase());
  }
  if (status) {
    clauses.push('status = ?');
    params.push(status);
  }
  if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`;
  sql += ' ORDER BY opened_at DESC LIMIT 50';
  return db.prepare(sql).all(...params).map(formatPaperTradeRow);
}
