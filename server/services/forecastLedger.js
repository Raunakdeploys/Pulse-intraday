import { createId } from '../db/database.js';

export function addTradingDaysIso(startIso, tradingDays = 20) {
  const date = new Date(startIso);
  let remaining = tradingDays;
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) {
      remaining -= 1;
    }
  }
  return date.toISOString();
}

export function computeBrierScore(probability, stockReturn, benchmarkReturn) {
  if (
    typeof probability !== 'number' ||
    !Number.isFinite(probability) ||
    typeof stockReturn !== 'number' ||
    typeof benchmarkReturn !== 'number'
  ) {
    return null;
  }
  const outcome = stockReturn > benchmarkReturn ? 1 : 0;
  return Number(Math.pow(probability - outcome, 2).toFixed(4));
}

export function commitImmutableForecast(
  db,
  {
    runId,
    instrumentId,
    symbol,
    baselinePrice,
    benchmarkBaseline,
    probabilityOutperform,
    confidence,
    thesis,
    plainLanguageSummary,
    invalidationConditions,
    judgeReasoning,
    evidenceIds,
    modelVersion,
  }
) {
  const id = createId('fc');
  const committedAt = new Date().toISOString();
  const horizonEnd = addTradingDaysIso(committedAt, 20);
  const status = probabilityOutperform === null ? 'insufficient_evidence' : 'open';

  db.prepare(`
    INSERT INTO forecasts (
      id, run_id, instrument_id, symbol, benchmark_symbol, horizon_days,
      baseline_price, benchmark_baseline, probability_outperform, confidence,
      thesis, plain_language_summary, invalidation_conditions_json,
      judge_reasoning_json, evidence_ids_json, model_version, committed_at,
      horizon_end, status
    ) VALUES (?, ?, ?, ?, 'NIFTY 50', 20, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    runId,
    instrumentId,
    symbol,
    baselinePrice,
    benchmarkBaseline,
    probabilityOutperform,
    confidence,
    thesis,
    plainLanguageSummary,
    JSON.stringify(invalidationConditions || []),
    JSON.stringify(judgeReasoning || {}),
    JSON.stringify(evidenceIds || []),
    modelVersion,
    committedAt,
    horizonEnd,
    status
  );

  return getForecastById(db, id);
}

export function formatForecastRow(row) {
  if (!row) return null;
  const parse = (s, fallback) => {
    try {
      return JSON.parse(s || '');
    } catch {
      return fallback;
    }
  };
  return {
    ...row,
    invalidation_conditions: parse(row.invalidation_conditions_json, []),
    judge_reasoning: parse(row.judge_reasoning_json, {}),
    evidence_ids: parse(row.evidence_ids_json, []),
  };
}

export function getForecastById(db, id) {
  const row = db.prepare('SELECT * FROM forecasts WHERE id = ?').get(id);
  return formatForecastRow(row);
}

export function getForecastHistoryForSymbol(db, symbol) {
  const rows = db
    .prepare('SELECT * FROM forecasts WHERE symbol = ? ORDER BY committed_at DESC LIMIT 25')
    .all(String(symbol).toUpperCase());
  const forecasts = rows.map(formatForecastRow);

  const resolved = db.prepare("SELECT * FROM forecasts WHERE status = 'resolved' AND brier_score IS NOT NULL").all();
  const minForCalibration = 10;
  const meanBrier =
    resolved.length >= minForCalibration
      ? Number((resolved.reduce((acc, r) => acc + r.brier_score, 0) / resolved.length).toFixed(4))
      : null;

  return {
    forecasts,
    calibration: {
      resolvedCount: resolved.length,
      minimumRequired: minForCalibration,
      calibrated: resolved.length >= minForCalibration,
      meanBrierScore: meanBrier,
      disclosure:
        resolved.length >= minForCalibration
          ? `Out-of-sample Brier score across ${resolved.length} resolved 20-session forecasts: ${meanBrier}.`
          : `Not enough resolved forecasts (${resolved.length}/${minForCalibration} required). Calibration cannot be claimed.`,
    },
  };
}
