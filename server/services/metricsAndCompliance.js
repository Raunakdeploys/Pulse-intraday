import { getModelConfig, isGeminiConfigured } from '../agents/researchDesk.js';
import { isNvidiaConfigured } from '../providers/nvidiaNim.js';

function safeJsonParse(s, fallback) {
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function getPlatformSuccessMetrics(db) {
  const reports = db
    .prepare('SELECT id, agent_name, claims_json, evidence_ids_json, raw_valid FROM agent_reports')
    .all();

  let totalMaterialClaims = 0;
  let claimsWithValidCitations = 0;
  let unsupportedClaimsCount = 0;
  let rawValidReportsCount = 0;

  for (const r of reports) {
    if (r.raw_valid) rawValidReportsCount += 1;
    const claims = safeJsonParse(r.claims_json, []);
    const reportEvIds = new Set(safeJsonParse(r.evidence_ids_json, []));
    if (!Array.isArray(claims)) continue;
    for (const c of claims) {
      totalMaterialClaims += 1;
      const claimEvIds = Array.isArray(c?.evidenceIds) ? c.evidenceIds : [];
      const hasCitation = claimEvIds.length > 0 || reportEvIds.size > 0;
      if (hasCitation && !c?.unsupported) {
        claimsWithValidCitations += 1;
      } else {
        unsupportedClaimsCount += 1;
      }
    }
  }

  const materialClaimCitationRate =
    totalMaterialClaims > 0 ? Number((claimsWithValidCitations / totalMaterialClaims).toFixed(4)) : null;
  const auditUnsupportedClaimRate =
    totalMaterialClaims > 0 ? Number((unsupportedClaimsCount / totalMaterialClaims).toFixed(4)) : null;

  const claimRows = db
    .prepare('SELECT verification_status, resolution_status, spread_count FROM claim_ledger')
    .all();
  const claimStatusBreakdown = {
    Verified: 0,
    'Partially Supported': 0,
    Contested: 0,
    Unverified: 0,
    Blocked: 0,
  };
  const claimResolutionBreakdown = {
    pending: 0,
    validated: 0,
    refuted: 0,
  };
  let totalSpreadMentions = 0;
  for (const c of claimRows) {
    if (Object.hasOwn(claimStatusBreakdown, c.verification_status)) {
      claimStatusBreakdown[c.verification_status] += 1;
    }
    if (Object.hasOwn(claimResolutionBreakdown, c.resolution_status)) {
      claimResolutionBreakdown[c.resolution_status] += 1;
    }
    totalSpreadMentions += Number(c.spread_count || 1);
  }

  const trades = db.prepare('SELECT * FROM paper_trade_journal ORDER BY opened_at ASC').all();
  let tradesWithInvalidationAndSizing = 0;
  let openTradesCount = 0;
  let closedTradesCount = 0;
  let completedTradeReviewsCount = 0;
  let winningClosedTradesCount = 0;
  let losingClosedTradesCount = 0;
  let earliestLosingCloseIso = null;

  for (const t of trades) {
    const hasRules = Boolean(t.invalidation_condition && String(t.invalidation_condition).trim().length > 0 && t.quantity > 0 && t.stop_price > 0 && t.weight > 0);
    if (hasRules) tradesWithInvalidationAndSizing += 1;

    if (t.status === 'closed') {
      closedTradesCount += 1;
      const review = safeJsonParse(t.post_trade_review_json, null);
      if (review) completedTradeReviewsCount += 1;
      if (typeof t.realized_pnl === 'number' && t.realized_pnl > 0) {
        winningClosedTradesCount += 1;
      } else if (typeof t.realized_pnl === 'number' && t.realized_pnl <= 0) {
        losingClosedTradesCount += 1;
        if (t.closed_at && (!earliestLosingCloseIso || t.closed_at < earliestLosingCloseIso)) {
          earliestLosingCloseIso = t.closed_at;
        }
      }
    } else {
      openTradesCount += 1;
    }
  }

  const paperTradesWithInvalidationAndSizingPct =
    trades.length > 0 ? Number(((tradesWithInvalidationAndSizing / trades.length) * 100).toFixed(2)) : null;

  let postLossResearchActionsCount = 0;
  if (earliestLosingCloseIso) {
    const postRuns = db
      .prepare('SELECT COUNT(*) AS cnt FROM analysis_runs WHERE started_at > ?')
      .get(earliestLosingCloseIso);
    const postDecisions = db
      .prepare('SELECT COUNT(*) AS cnt FROM user_decisions WHERE created_at > ?')
      .get(earliestLosingCloseIso);
    postLossResearchActionsCount = Number(postRuns?.cnt || 0) + Number(postDecisions?.cnt || 0);
  }

  const decisionRows = db.prepare('SELECT choice, COUNT(*) AS cnt FROM user_decisions GROUP BY choice').all();
  const decisionBreakdown = {
    research_only: 0,
    add_to_watchlist: 0,
    create_paper_trade: 0,
    request_deeper_research: 0,
    reject_idea: 0,
  };
  for (const d of decisionRows) {
    if (Object.hasOwn(decisionBreakdown, d.choice)) {
      decisionBreakdown[d.choice] = Number(d.cnt || 0);
    }
  }

  const latestSnap = db.prepare('SELECT drawdown, stress_drawdown, cash, total_value, created_at FROM portfolio_snapshots ORDER BY created_at DESC LIMIT 1').get();
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const weeklyRuns = db.prepare('SELECT COUNT(*) AS cnt FROM analysis_runs WHERE started_at >= ?').get(sevenDaysAgo);

  return {
    generatedAt: new Date().toISOString(),
    citationAndAuditQuality: {
      totalAgentReports: reports.length,
      rawValidReportsCount,
      schemaComplianceRate: reports.length > 0 ? Number((rawValidReportsCount / reports.length).toFixed(4)) : null,
      totalMaterialClaims,
      claimsWithValidCitations,
      materialClaimCitationRate,
      unsupportedClaimsCount,
      auditUnsupportedClaimRate,
    },
    claimLedgerMetrics: {
      totalInspectedClaims: claimRows.length,
      totalSpreadMentions,
      statusBreakdown: claimStatusBreakdown,
      resolutionBreakdown: claimResolutionBreakdown,
    },
    paperTradingDiscipline: {
      totalPaperTrades: trades.length,
      openTradesCount,
      closedTradesCount,
      completedTradeReviewsCount,
      tradesWithInvalidationAndSizingCount: tradesWithInvalidationAndSizing,
      paperTradesWithInvalidationAndSizingPct,
      winningClosedTradesCount,
      losingClosedTradesCount,
      postLossContinuedResearchObserved: earliestLosingCloseIso ? postLossResearchActionsCount > 0 : null,
      postLossResearchActionsCount,
    },
    humanDecisionCheckpoints: decisionBreakdown,
    portfolioRiskSnapshot: latestSnap
      ? {
          drawdown: latestSnap.drawdown,
          stressDrawdown: latestSnap.stress_drawdown,
          cashBufferRatio:
            latestSnap.total_value > 0 ? Number((latestSnap.cash / latestSnap.total_value).toFixed(4)) : null,
          asOf: latestSnap.created_at,
        }
      : null,
    activitySummary: {
      analysisRunsLast7Days: Number(weeklyRuns?.cnt || 0),
    },
  };
}

export function getComplianceAndTransparencySummary(db) {
  const auditAgg = db
    .prepare('SELECT COUNT(*) AS totalEvents, MAX(created_at) AS lastEventAt FROM audit_events')
    .get();
  const geminiConfigured = isGeminiConfigured();
  const nvidiaConfigured = isNvidiaConfigured();

  const { primaryModel, fallbackModel } = getModelConfig();

  return {
    productScope: 'Educational stock research & risk-managed paper trading simulation only',
    realMoneyTradingEnabled: false,
    sebiAdvisoryDisclaimer:
      'Version 1 provides educational research, claim verification, and simulated paper trading only. It does not provide personalised SEBI-registered investment advice or buy/sell/hold recommendations.',
    returnGuaranteePolicy:
      'Returns, forecast accuracy, and future market performance are never guaranteed.',
    aiDisclosure: {
      geminiConfigured,
      nvidiaConfigured,
      primaryModel,
      fallbackModel,
      deterministicServices: [
        'analytics/engine.py (returns, volatility, RSI, beta, corporate action warnings)',
        'analytics/risk.py (volatility position sizing, single-stock/sector/total caps, min cash buffer, max daily loss)',
      ],
      limitations: [
        'AI reasoning operates strictly over retrieved evidence packets and may be incomplete when filings/shareholding feeds are absent.',
        'Social posts, Telegram forwards, and unverified tips never generate buy signals or override primary exchange filings.',
      ],
    },
    auditTrail: {
      immutableLogsActive: true,
      totalAuditEvents: Number(auditAgg?.totalEvents || 0),
      lastAuditEventAt: auditAgg?.lastEventAt || null,
      loggedDomains: [
        'Market observations & freshness checks',
        'Retrieved evidence & manipulation/injection quarantine decisions',
        'Claim Inspector verifications & spread counts',
        'Human Review Escalation triggers',
        'Human Decision Card checkpoints & paper trade reviews',
      ],
    },
    privacyAndDataPolicy:
      'Minimal session data is retained locally in SQLite with URL SSRF checks, prompt-injection quarantine, and secret redaction enabled.',
  };
}
