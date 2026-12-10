function unwrapNum(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && val.sufficient && typeof val.value === 'number' && Number.isFinite(val.value)) {
    return val.value;
  }
  return null;
}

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

  const ret20Raw = unwrapNum(metrics.return20d);
  const ret60Raw = unwrapNum(metrics.return60d);
  const vol20Raw = unwrapNum(metrics.volatility20d);

  const return20dPct =
    metrics.return20dPct ??
    metrics.returnsPct?.['20d'] ??
    (ret20Raw !== null ? Number((ret20Raw * 100).toFixed(2)) : null);
  const return60dPct =
    metrics.return60dPct ??
    metrics.returnsPct?.['60d'] ??
    (ret60Raw !== null ? Number((ret60Raw * 100).toFixed(2)) : null);
  const annualizedVol20dPct =
    metrics.annualizedVol20dPct ??
    metrics.annualizedVolatility20dPct ??
    (vol20Raw !== null ? Number((vol20Raw * 100).toFixed(2)) : null);

  const sma20 =
    typeof metrics.sma20 === 'number'
      ? metrics.sma20
      : metrics.sma20?.sufficient
        ? metrics.sma20?.value?.sma ?? null
        : null;
  const sma50 =
    typeof metrics.sma50 === 'number'
      ? metrics.sma50
      : metrics.sma50?.sufficient
        ? metrics.sma50?.value?.sma ?? null
        : null;
  const rsi14 = unwrapNum(metrics.rsi14);
  const volumeAnomalyRatio =
    metrics.volumeAnomalyRatio ??
    (metrics.volumeVs20d?.sufficient ? metrics.volumeVs20d?.value?.ratio ?? null : null);
  const maxDrawdownPct =
    metrics.maxDrawdownPct ??
    (metrics.maxDrawdown?.sufficient && typeof metrics.maxDrawdown?.value?.drawdown === 'number'
      ? Number((metrics.maxDrawdown.value.drawdown * 100).toFixed(2))
      : null);

  const macd = metrics.macd?.sufficient ? metrics.macd.value : null;
  const atr14 = metrics.atr14?.sufficient ? metrics.atr14.value : null;
  const supportResistance = analytics?.supportResistance || null;

  return {
    skill: 'technical_review',
    sufficient: Boolean(analytics?.dataSufficient),
    summary: analytics?.plainLanguageSummary || 'Deterministic technical analytics unavailable.',
    data: {
      observationCount: analytics?.observationCount ?? 0,
      dataSufficient: Boolean(analytics?.dataSufficient),
      returnsPct: metrics.returnsPct || null,
      return20dPct,
      return60dPct,
      annualizedVol20dPct,
      dailyVol20d: analytics?.dailyVol20d ?? null,
      atr14,
      sma20,
      sma50,
      rsi14,
      macd,
      supportResistance,
      volumeAnomalyRatio,
      maxDrawdownPct,
    },
    metricNames: [
      'return20dPct',
      'return60dPct',
      'annualizedVol20dPct',
      'atr14',
      'sma20',
      'sma50',
      'rsi14',
      'macd',
      'supportResistance',
      'volumeAnomalyRatio',
      'maxDrawdownPct',
    ],
    evidenceIds: [],
    missingInputs,
    limitations,
  };
}
