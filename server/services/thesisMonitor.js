import { logAuditEvent } from '../db/database.js';
import { sanitizeUntrustedText } from '../security/guard.js';
import { formatPaperTradeRow } from './decisionWorkflow.js';
import { formatEvidenceRow } from './evidence.js';

const NEGATIVE_CATALYST_RE = /(miss|downgrade|loss|lawsuit|sebi|penalty|investigation|default|resign|pledge|decline|weak|cut)/i;
const POSITIVE_CATALYST_RE = /(beat|upgrade|order win|expansion|profit|growth|dividend|approval|confirmed)/i;

/**
 * Monitors whether an open paper trade's original thesis is still valid or invalidated,
 * tracking both price/stop thresholds and newly ingested contradicting/supporting evidence.
 */
export async function monitorPaperTradeThesis(db, marketAdapter, tradeId) {
  const row = db.prepare('SELECT * FROM paper_trade_journal WHERE id = ?').get(tradeId);
  if (!row) {
    const err = new Error(`Paper trade ${tradeId} not found.`);
    err.status = 404;
    throw err;
  }

  let latestPrice = row.current_price;
  let quoteFreshness = 'cached';
  if (marketAdapter) {
    try {
      const q = await marketAdapter.getQuote(row.symbol, { allowFixture: true });
      if (typeof q?.normalized?.lastPrice === 'number' && q.normalized.lastPrice > 0) {
        latestPrice = q.normalized.lastPrice;
        quoteFreshness = q.normalized.freshness || 'fresh';
      }
    } catch {
      // Fallback to stored current_price cleanly
    }
  }

  const priceMovePct = Number((((latestPrice - row.entry_price) / row.entry_price) * 100).toFixed(2));
  const stopTriggered = latestPrice <= row.stop_price;
  const targetTriggered = Boolean(row.target_price && latestPrice >= row.target_price);

  const recentEvidence = db
    .prepare('SELECT * FROM evidence_items WHERE symbol = ? AND retrieved_at >= ? ORDER BY retrieved_at DESC LIMIT 20')
    .all(row.symbol, row.opened_at)
    .map(formatEvidenceRow)
    .filter((e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour');

  const negAlerts = recentEvidence.filter((e) => NEGATIVE_CATALYST_RE.test(`${e.title} ${e.excerpt}`));
  const posAlerts = recentEvidence.filter((e) => POSITIVE_CATALYST_RE.test(`${e.title} ${e.excerpt}`));

  let thesisStatus = 'intact';
  const reasons = [];

  if (stopTriggered) {
    thesisStatus = 'invalidated';
    reasons.push(`Stop-loss threshold INR ${row.stop_price} breached at INR ${latestPrice} (${priceMovePct}%).`);
  }
  if (negAlerts.length > 0) {
    if (thesisStatus !== 'invalidated') thesisStatus = 'weakened';
    reasons.push(`${negAlerts.length} new risk/contradictory evidence item(s) surfaced since entry.`);
  }
  if (thesisStatus === 'intact' && (targetTriggered || posAlerts.length > 0)) {
    thesisStatus = 'strengthened';
    if (targetTriggered) {
      reasons.push(`Target level INR ${row.target_price} reached (${priceMovePct}%); review upside vs remaining risk.`);
    }
    if (posAlerts.length > 0) {
      reasons.push(`${posAlerts.length} supporting filing/news catalyst(s) aligned with original thesis.`);
    }
  }
  if (reasons.length === 0) {
    reasons.push('No stop breach or thesis-contradicting disclosures detected since opening.');
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE paper_trade_journal SET current_price = ?, thesis_status = ?, updated_at = ? WHERE id = ?').run(
    latestPrice,
    thesisStatus,
    now,
    tradeId
  );

  return {
    tradeId: row.id,
    symbol: row.symbol,
    status: row.status,
    thesisStatus,
    thesis: row.thesis,
    invalidationCondition: row.invalidation_condition,
    entryPrice: row.entry_price,
    currentPrice: latestPrice,
    stopPrice: row.stop_price,
    targetPrice: row.target_price,
    priceMovePct,
    stopTriggered,
    targetTriggered,
    quoteFreshness,
    evidenceAlerts: {
      contradictoryIds: negAlerts.map((e) => e.id),
      supportingIds: posAlerts.map((e) => e.id),
    },
    reasons,
    simulationAction:
      thesisStatus === 'invalidated'
        ? 'close_simulation_review'
        : thesisStatus === 'weakened'
          ? 'review_invalidation_condition'
          : 'continue_monitoring',
  };
}

/**
 * Closes a paper trade and generates a structured Post-Trade Review & Learning Loop entry.
 */
export function closeAndReviewPaperTrade(db, { tradeId, exitPrice, userReflection = '' }) {
  const row = db.prepare('SELECT * FROM paper_trade_journal WHERE id = ?').get(tradeId);
  if (!row) {
    const err = new Error(`Paper trade ${tradeId} not found.`);
    err.status = 404;
    throw err;
  }
  if (row.status === 'closed') {
    throw new Error(`Paper trade ${tradeId} is already closed and reviewed.`);
  }
  if (typeof exitPrice !== 'number' || !Number.isFinite(exitPrice) || exitPrice <= 0) {
    throw new Error('A valid positive numeric exitPrice is required to close and review a paper trade.');
  }

  const pnl = Number(((exitPrice - row.entry_price) * row.quantity).toFixed(2));
  const pnlPct = Number((((exitPrice - row.entry_price) / row.entry_price) * 100).toFixed(2));
  const stopRespected = exitPrice >= row.stop_price * 0.99; // closed at/above stop or disciplined stop exit
  const invalidationTriggered = exitPrice <= row.stop_price || row.thesis_status === 'invalidated';
  const thesisWorked = pnl > 0 && !invalidationTriggered;

  const whatWorked = [];
  const whatFailed = [];

  if (row.invalidation_condition && row.stop_price > 0) {
    whatWorked.push(`Pre-trade invalidation condition ('${row.invalidation_condition}') and volatility stop (INR ${row.stop_price}) were defined before entry.`);
  }
  if (thesisWorked) {
    whatWorked.push(`Original thesis played out positively (+${pnlPct}%, INR ${pnl}).`);
  } else {
    whatFailed.push(`Position closed at ${pnlPct}% (INR ${pnl}); thesis did not outperform risk threshold.`);
  }
  if (!stopRespected) {
    whatFailed.push(`Exit price INR ${exitPrice} slipped below pre-set stop INR ${row.stop_price}; review stop-execution discipline.`);
  }

  const keyLesson = thesisWorked
    ? 'Process discipline + evidence-backed sizing produced a positive simulation outcome without exceeding position caps.'
    : invalidationTriggered
      ? 'Invalidation/stop guardrails contained downside; focus post-mortem on whether original catalyst evidence was strong enough.'
      : 'Review entry timing and counterarguments before committing capital; process discipline protects virtual capital.';

  const review = {
    reviewedAt: new Date().toISOString(),
    realizedPnl: pnl,
    realizedPnlPct: pnlPct,
    thesisHeld: thesisWorked,
    riskAssumptionsHeld: stopRespected && row.weight <= 0.2,
    invalidationTriggered,
    whatWorked,
    whatFailed,
    keyLesson,
    userReflection: sanitizeUntrustedText(userReflection).slice(0, 600),
    learningLoopSummary: `${row.symbol} paper trade closed (${pnlPct >= 0 ? '+' : ''}${pnlPct}%). ${keyLesson}`,
  };

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE paper_trade_journal
    SET status = 'closed',
        exit_price = ?,
        current_price = ?,
        realized_pnl = ?,
        realized_pnl_pct = ?,
        post_trade_review_json = ?,
        closed_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(exitPrice, exitPrice, pnl, pnlPct, JSON.stringify(review), now, now, tradeId);

  logAuditEvent(db, {
    runId: row.run_id,
    actor: 'learning_loop',
    eventType: 'PAPER_TRADE_REVIEWED',
    details: { tradeId, symbol: row.symbol, pnl, pnlPct, thesisHeld: thesisWorked, invalidationTriggered },
  });

  return formatPaperTradeRow(db.prepare('SELECT * FROM paper_trade_journal WHERE id = ?').get(tradeId));
}
