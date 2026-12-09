export function runBenchmarkReviewSkill(input = {}) {
  const { analytics = null, quote = null, benchmarkQuote = null } = input;
  const metrics = analytics?.metrics || {};
  const missingInputs = [];
  const limitations = [];

  if (benchmarkQuote?.lastPrice === null || benchmarkQuote?.lastPrice === undefined) {
    missingInputs.push('benchmarkQuote.lastPrice');
  }
  if (metrics.relativeReturn20dPct === null || metrics.relativeReturn20dPct === undefined) {
    missingInputs.push('analytics.metrics.relativeReturn20dPct');
    limitations.push('Aligned 20-session NIFTY 50 relative return is unavailable.');
  }
  if (metrics.betaVsNifty === null || metrics.betaVsNifty === undefined) {
    limitations.push('Beta vs NIFTY 50 could not be estimated from available aligned sessions.');
  }

  return {
    skill: 'benchmark_review',
    sufficient: metrics.relativeReturn20dPct !== null && metrics.relativeReturn20dPct !== undefined,
    summary:
      metrics.relativeReturn20dPct !== null && metrics.relativeReturn20dPct !== undefined
        ? `20D stock return ${metrics.return20dPct}% vs NIFTY 50 ${metrics.benchmarkReturn20dPct}% (relative ${metrics.relativeReturn20dPct >= 0 ? '+' : ''}${metrics.relativeReturn20dPct}%), beta ${metrics.betaVsNifty ?? 'N/A'}.`
        : 'Aligned NIFTY 50 benchmark comparison is currently incomplete.',
    data: {
      benchmarkSymbol: 'NIFTY 50',
      stockLastPrice: quote?.lastPrice ?? null,
      benchmarkLastPrice: benchmarkQuote?.lastPrice ?? null,
      stockDayChangePct: quote?.changePct ?? null,
      benchmarkDayChangePct: benchmarkQuote?.changePct ?? null,
      return20dPct: metrics.return20dPct ?? null,
      benchmarkReturn20dPct: metrics.benchmarkReturn20dPct ?? null,
      relativeReturn20dPct: metrics.relativeReturn20dPct ?? null,
      betaVsNifty: metrics.betaVsNifty ?? null,
    },
    metricNames: ['return20dPct', 'benchmarkReturn20dPct', 'relativeReturn20dPct', 'betaVsNifty'],
    evidenceIds: [],
    missingInputs,
    limitations,
  };
}
