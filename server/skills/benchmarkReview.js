export function runBenchmarkReviewSkill(input = {}) {
  const { analytics = null, quote = null, benchmarkQuote = null } = input;
  const metrics = analytics?.metrics || {};
  const missingInputs = [];
  const limitations = [];

  const relObj = metrics.benchmarkRelative20d?.sufficient ? metrics.benchmarkRelative20d.value : null;
  const return20dPct =
    metrics.return20dPct ??
    metrics.returnsPct?.['20d'] ??
    (typeof relObj?.stockReturn20d === 'number'
      ? Number((relObj.stockReturn20d * 100).toFixed(2))
      : metrics.return20d?.sufficient && typeof metrics.return20d?.value === 'number'
        ? Number((metrics.return20d.value * 100).toFixed(2))
        : null);
  const benchmarkReturn20dPct =
    metrics.benchmarkReturn20dPct ??
    metrics.benchmarkReturnsPct?.['20d'] ??
    (typeof relObj?.benchmarkReturn20d === 'number' ? Number((relObj.benchmarkReturn20d * 100).toFixed(2)) : null);
  const relativeReturn20dPct =
    metrics.relativeReturn20dPct ??
    metrics.excessReturnVsNifty20dPct ??
    (typeof relObj?.excessReturn20d === 'number' ? Number((relObj.excessReturn20d * 100).toFixed(2)) : null);
  const betaVsNifty =
    metrics.betaVsNifty ??
    metrics.betaVsNifty50?.value ??
    (typeof metrics.betaVsNifty50 === 'number' ? metrics.betaVsNifty50 : null);

  if (benchmarkQuote?.lastPrice === null || benchmarkQuote?.lastPrice === undefined) {
    missingInputs.push('benchmarkQuote.lastPrice');
  }
  if (relativeReturn20dPct === null || relativeReturn20dPct === undefined) {
    missingInputs.push('analytics.metrics.relativeReturn20dPct');
    limitations.push('Aligned 20-session NIFTY 50 relative return is unavailable.');
  }
  if (betaVsNifty === null || betaVsNifty === undefined) {
    limitations.push('Beta vs NIFTY 50 could not be estimated from available aligned sessions.');
  }

  const excessReturn1dPct = typeof relObj?.excessReturn1d === 'number' ? Number((relObj.excessReturn1d * 100).toFixed(2)) : null;
  const excessReturn5dPct = typeof relObj?.excessReturn5d === 'number' ? Number((relObj.excessReturn5d * 100).toFixed(2)) : null;
  const excessReturn60dPct = typeof relObj?.excessReturn60d === 'number' ? Number((relObj.excessReturn60d * 100).toFixed(2)) : null;

  return {
    skill: 'benchmark_review',
    sufficient: relativeReturn20dPct !== null && relativeReturn20dPct !== undefined,
    summary:
      relativeReturn20dPct !== null && relativeReturn20dPct !== undefined
        ? `20D stock return ${return20dPct}% vs NIFTY 50 ${benchmarkReturn20dPct}% (relative ${relativeReturn20dPct >= 0 ? '+' : ''}${relativeReturn20dPct}%), beta ${betaVsNifty ?? 'N/A'}.`
        : 'Aligned NIFTY 50 benchmark comparison is currently incomplete.',
    data: {
      benchmarkSymbol: 'NIFTY 50',
      stockLastPrice: quote?.lastPrice ?? null,
      benchmarkLastPrice: benchmarkQuote?.lastPrice ?? null,
      stockDayChangePct: quote?.changePct ?? null,
      benchmarkDayChangePct: benchmarkQuote?.changePct ?? null,
      return20dPct,
      benchmarkReturn20dPct,
      relativeReturn20dPct,
      excessReturn1dPct,
      excessReturn5dPct,
      excessReturn60dPct,
      benchmarkReturnsPct: metrics.benchmarkReturnsPct || null,
      betaVsNifty,
    },
    metricNames: ['return20dPct', 'benchmarkReturn20dPct', 'relativeReturn20dPct', 'betaVsNifty'],
    evidenceIds: [],
    missingInputs,
    limitations,
  };
}
