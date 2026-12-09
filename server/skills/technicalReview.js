export function runTechnicalReviewSkill(input = {}) {
  const { analytics = null } = input;
  const metrics = analytics?.metrics || {};
  const missingInputs = [];
  const limitations = [];

  if (!analytics || !analytics.dataSufficient) {
    missingInputs.push('sufficient_ohlcv_history');
    limitations.push('Insufficient historical sessions to support reliable trend/momentum metrics.');
  }
  if (Array.isArray(analytics?.corporateActionWarnings) && analytics.corporateActionWarnings.length > 0) {
    limitations.push(...analytics.corporateActionWarnings);
  }

  return {
    skill: 'technical_review',
    sufficient: Boolean(analytics?.dataSufficient),
    summary: analytics?.plainLanguageSummary || 'Deterministic technical analytics unavailable.',
    data: {
      observationCount: analytics?.observationCount ?? 0,
      dataSufficient: Boolean(analytics?.dataSufficient),
      return20dPct: metrics.return20dPct ?? null,
      return60dPct: metrics.return60dPct ?? null,
      annualizedVol20dPct: metrics.annualizedVol20dPct ?? null,
      dailyVol20d: analytics?.dailyVol20d ?? null,
      sma20: metrics.sma20 ?? null,
      sma50: metrics.sma50 ?? null,
      rsi14: metrics.rsi14 ?? null,
      volumeAnomalyRatio: metrics.volumeAnomalyRatio ?? null,
      maxDrawdownPct: metrics.maxDrawdownPct ?? null,
    },
    metricNames: [
      'return20dPct',
      'return60dPct',
      'annualizedVol20dPct',
      'sma20',
      'sma50',
      'rsi14',
      'volumeAnomalyRatio',
      'maxDrawdownPct',
    ],
    evidenceIds: [],
    missingInputs,
    limitations,
  };
}
