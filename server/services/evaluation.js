import { computeBrierScore, formatForecastRow } from './forecastLedger.js';

function parseIsoMs(value) {
  if (!value || typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Point-in-time evidence filter:
 * - Keeps published_at and retrieved_at strictly distinct.
 * - Excludes any item published after commitmentTimeIso.
 * - Missing published_at is marked as unknown (never silently backfilled from retrieved_at).
 * - Excludes items whose retrieved_at is after commitmentTimeIso.
 */
export function filterPointInTimeEvidence(evidenceItems = [], commitmentTimeIso) {
  const commitMs = parseIsoMs(commitmentTimeIso);
  if (commitMs === null) {
    throw new Error('Valid commitmentTimeIso is required for point-in-time filtering.');
  }

  const included = [];
  const excluded = [];

  for (const item of evidenceItems) {
    const pubMs = parseIsoMs(item.published_at);
    const retMs = parseIsoMs(item.retrieved_at);

    if (pubMs !== null && pubMs > commitMs) {
      excluded.push({ id: item.id, reason: 'published_after_commitment', published_at: item.published_at });
      continue;
    }
    if (retMs !== null && retMs > commitMs) {
      excluded.push({ id: item.id, reason: 'retrieved_after_commitment', retrieved_at: item.retrieved_at });
      continue;
    }

    included.push({
      ...item,
      published_at_status: pubMs === null ? 'unknown' : 'verified_before_commitment',
    });
  }

  return { included, excluded, commitmentTimeIso };
}

/**
 * Aligns stock and NIFTY 50 observation series by trading date (YYYY-MM-DD) strictly up to asOfIso.
 */
export function alignSeriesPointInTime(stockBars = [], benchmarkBars = [], asOfIso = null) {
  const asOfMs = asOfIso ? parseIsoMs(asOfIso) : null;
  const filterBars = (bars) =>
    (Array.isArray(bars) ? bars : []).filter((b) => {
      if (!b || !b.date || typeof b.close !== 'number' || !Number.isFinite(b.close)) return false;
      if (asOfMs === null) return true;
      const barMs = Date.parse(`${String(b.date).slice(0, 10)}T23:59:59.999Z`);
      return !Number.isNaN(barMs) && barMs <= asOfMs;
    });

  const cleanStock = filterBars(stockBars);
  const cleanBench = filterBars(benchmarkBars);
  const benchMap = new Map(cleanBench.map((b) => [String(b.date).slice(0, 10), b]));

  const aligned = [];
  for (const sb of cleanStock) {
    const dateKey = String(sb.date).slice(0, 10);
    const bb = benchMap.get(dateKey);
    if (bb) {
      aligned.push({
        date: dateKey,
        stockClose: sb.close,
        benchmarkClose: bb.close,
      });
    }
  }

  aligned.sort((a, b) => a.date.localeCompare(b.date));
  return {
    alignedCount: aligned.length,
    stockTotalBars: cleanStock.length,
    benchmarkTotalBars: cleanBench.length,
    missingSessionsCount: Math.max(cleanStock.length, cleanBench.length) - aligned.length,
    aligned,
  };
}

/**
 * Computes aggregate evaluation metrics across all stored forecasts.
 * Brier score is computed ONLY for resolved forecasts where the 20-session outcome exists.
 */
export function getAggregateForecastEvaluation(db, { asOf = null } = {}) {
  const allRows = db.prepare('SELECT * FROM forecasts ORDER BY committed_at DESC').all().map(formatForecastRow);
  const asOfMs = asOf ? parseIsoMs(asOf) : null;

  const visibleRows = asOfMs === null
    ? allRows
    : allRows.filter((r) => {
        const cMs = parseIsoMs(r.committed_at);
        return cMs !== null && cMs <= asOfMs;
      });

  const resolved = visibleRows.filter((r) => {
    if (r.status !== 'resolved') return false;
    if (r.probability_outperform === null || r.probability_outperform === undefined) return false;
    if (typeof r.realized_stock_return !== 'number' || typeof r.realized_benchmark_return !== 'number') return false;
    if (asOfMs !== null) {
      const resMs = parseIsoMs(r.resolved_at || r.horizon_end);
      if (resMs !== null && resMs > asOfMs) return false;
    }
    return true;
  });

  const unresolved = visibleRows.filter((r) => !resolved.includes(r) && r.status !== 'insufficient_evidence');
  const insufficientEvidenceCount = visibleRows.filter((r) => r.status === 'insufficient_evidence').length;

  const resolvedWithMetrics = resolved.map((r) => {
    const brier =
      typeof r.brier_score === 'number' && Number.isFinite(r.brier_score)
        ? r.brier_score
        : computeBrierScore(r.probability_outperform, r.realized_stock_return, r.realized_benchmark_return);
    const relativeReturn = Number((r.realized_stock_return - r.realized_benchmark_return).toFixed(4));
    const outperformed = relativeReturn > 0;
    const predictedOutperform = r.probability_outperform > 0.5;
    const hit = (predictedOutperform && outperformed) || (!predictedOutperform && !outperformed);
    const baselineBrier = computeBrierScore(0.5, r.realized_stock_return, r.realized_benchmark_return);
    return {
      ...r,
      computedBrier: brier,
      relativeReturn,
      outperformed,
      hit,
      baselineBrier,
    };
  });

  const resolvedCount = resolvedWithMetrics.length;
  const meanBrierScore =
    resolvedCount > 0
      ? Number((resolvedWithMetrics.reduce((acc, r) => acc + r.computedBrier, 0) / resolvedCount).toFixed(4))
      : null;
  const meanRealisedRelativeReturn =
    resolvedCount > 0
      ? Number((resolvedWithMetrics.reduce((acc, r) => acc + r.relativeReturn, 0) / resolvedCount).toFixed(4))
      : null;
  const baselineMeanBrierScore =
    resolvedCount > 0
      ? Number((resolvedWithMetrics.reduce((acc, r) => acc + r.baselineBrier, 0) / resolvedCount).toFixed(4))
      : null;

  // Confidence bucket breakdown with explicit sample counts
  const buckets = ['low', 'medium', 'high'].map((level) => {
    const allInBucket = visibleRows.filter((r) => r.confidence === level);
    const resInBucket = resolvedWithMetrics.filter((r) => r.confidence === level);
    return {
      confidence: level,
      totalCount: allInBucket.length,
      resolvedCount: resInBucket.length,
      hitRate:
        resInBucket.length > 0
          ? Number((resInBucket.filter((r) => r.hit).length / resInBucket.length).toFixed(3))
          : null,
      meanBrierScore:
        resInBucket.length > 0
          ? Number((resInBucket.reduce((acc, r) => acc + r.computedBrier, 0) / resInBucket.length).toFixed(4))
          : null,
      meanRealisedRelativeReturn:
        resInBucket.length > 0
          ? Number((resInBucket.reduce((acc, r) => acc + r.relativeReturn, 0) / resInBucket.length).toFixed(4))
          : null,
    };
  });

  // Bull / Neutral / Bear thesis outcome analysis with explicit sample counts
  const categorizeThesis = (p) => (p > 0.55 ? 'bullish' : p < 0.45 ? 'bearish' : 'neutral');
  const thesisOutcomeAnalysis = ['bullish', 'neutral', 'bearish'].map((side) => {
    const group = resolvedWithMetrics.filter((r) => categorizeThesis(r.probability_outperform) === side);
    const outperformedCount = group.filter((r) => r.outperformed).length;
    return {
      thesisDirection: side,
      resolvedSampleCount: group.length,
      outperformedNiftyCount: outperformedCount,
      underperformedNiftyCount: group.length - outperformedCount,
      meanRealisedRelativeReturn:
        group.length > 0
          ? Number((group.reduce((acc, r) => acc + r.relativeReturn, 0) / group.length).toFixed(4))
          : null,
      meanBrierScore:
        group.length > 0
          ? Number((group.reduce((acc, r) => acc + r.computedBrier, 0) / group.length).toFixed(4))
          : null,
    };
  });

  const minRequiredForCalibration = 10;
  const calibrated = resolvedCount >= minRequiredForCalibration;

  const limitations = [
    'Forecasts target 20-trading-session NIFTY 50 relative outperformance; unresolved open forecasts never receive Brier scores.',
    'Returns depend on underlying market-data adapter coverage; corporate-action/dividend adjustments are disclosed per instrument history metadata.',
    'Historical decision memory and evaluation strictly exclude evidence with published_at after commitment time; items missing published_at are treated as unknown timestamp.',
  ];
  if (!calibrated) {
    limitations.unshift(
      `Small sample size disclosure: only ${resolvedCount} resolved forecast(s) available (minimum ${minRequiredForCalibration} required before claiming calibration or predictive skill).`
    );
  }

  return {
    asOf: asOf || new Date().toISOString(),
    totalForecasts: visibleRows.length,
    resolvedCount,
    unresolvedCount: unresolved.length,
    insufficientEvidenceCount,
    minimumRequiredForCalibration: minRequiredForCalibration,
    calibrated,
    meanBrierScore,
    meanRealisedRelativeReturn,
    baselineComparison: {
      baselineName: 'Naive 50% (p=0.50) coin-flip benchmark',
      resolvedSampleCount: resolvedCount,
      baselineMeanBrierScore,
      modelMeanBrierScore: meanBrierScore,
      brierSkillDifference:
        meanBrierScore !== null && baselineMeanBrierScore !== null
          ? Number((baselineMeanBrierScore - meanBrierScore).toFixed(4))
          : null,
    },
    confidenceBuckets: buckets,
    bullBearOutcomeAnalysis: thesisOutcomeAnalysis,
    limitations,
  };
}
