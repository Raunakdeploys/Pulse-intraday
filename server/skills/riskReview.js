export function runRiskReviewSkill(input = {}) {
  const { riskResult = null, existingPositions = [], policy = null, quote = null, analytics = null } = input;
  const missingInputs = [];
  const limitations = [];

  if (!riskResult) {
    missingInputs.push('deterministic_risk_evaluation');
    limitations.push('Pre-commit risk engine has not yet produced the post-forecast allocation; showing current snapshot limits only.');
  }

  const effectivePolicy = riskResult?.policy || policy || {
    virtualCapital: 1000000,
    maxSingleStockWeight: 0.2,
    maxSectorWeight: 0.35,
    maxTotalInvested: 0.8,
    maxPortfolioDrawdown: 0.12,
  };

  return {
    skill: 'risk_review',
    sufficient: Boolean(riskResult || effectivePolicy),
    summary: riskResult
      ? `Paper portfolio equity=${riskResult.equityValue}, cash=${riskResult.cash}, stress drawdown=${riskResult.stressTest?.resultingDrawdown ?? 'N/A'}.`
      : `Paper policy caps: single-stock ${(effectivePolicy.maxSingleStockWeight * 100).toFixed(0)}%, sector ${(effectivePolicy.maxSectorWeight * 100).toFixed(0)}%, max invested ${(effectivePolicy.maxTotalInvested * 100).toFixed(0)}%, max drawdown ${(effectivePolicy.maxPortfolioDrawdown * 100).toFixed(0)}%.`,
    data: {
      paperTradingOnly: true,
      policy: effectivePolicy,
      existingPositionCount: Array.isArray(existingPositions) ? existingPositions.length : 0,
      dailyVol20d: analytics?.dailyVol20d ?? null,
      staleDataBlocked: quote?.freshness === 'stale',
      allocationDecision: riskResult?.allocationDecision ?? null,
      stressTest: riskResult?.stressTest ?? null,
    },
    evidenceIds: [],
    missingInputs,
    limitations,
  };
}
