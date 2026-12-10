import { classifyDatasetFreshness, parseNseTimestampToIso } from '../providers/freshness.js';
import { PERMISSION_CATEGORIES, VALID_PERMISSION_CATEGORIES } from '../providers/policy.js';

const VALID_EXCHANGES = new Set(['NSE', 'BSE']);
const VALID_ACTION_TYPES = new Set(['SPLIT', 'BONUS', 'DIVIDEND', 'RIGHTS', 'DEMERGER', 'OTHER']);

function toNullableFiniteNumber(val, fieldName, errors) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    errors.push(`Field '${fieldName}' must be a finite number when provided.`);
    return null;
  }
  return num;
}

/**
 * Validates the mandatory observation provenance envelope required across all datasets:
 * source, original timestamp (sourceTimestamp), ingestion timestamp (ingestedAt),
 * frequency, exchange, symbol, and permission classification.
 */
export function validateObservationEnvelope(envelope = {}) {
  const errors = [];
  const symbol = String(envelope.symbol || '').trim().toUpperCase();
  const exchange = String(envelope.exchange || 'NSE').trim().toUpperCase();
  const frequency = String(envelope.frequency || '1d').trim();
  const source = String(envelope.source || '').trim();
  const ingestedAt = envelope.ingestedAt || envelope.receivedAt || new Date().toISOString();
  const rawSourceTs = envelope.sourceTimestamp || envelope.asOfDate || envelope.exDate || null;
  const sourceTimestamp = parseNseTimestampToIso(rawSourceTs);
  const permissionCategory = String(envelope.permissionCategory || PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN).trim();

  if (!symbol || !/^[A-Z0-9&\-\s_]{1,32}$/.test(symbol)) {
    errors.push('Observation envelope requires a valid symbol.');
  }
  if (!VALID_EXCHANGES.has(exchange)) {
    errors.push(`Unsupported exchange '${exchange}'. Expected NSE or BSE.`);
  }
  if (!source || source.length < 2) {
    errors.push('Observation envelope requires a non-empty source identifier.');
  }
  if (!sourceTimestamp) {
    errors.push('Observation envelope requires a valid original sourceTimestamp.');
  }
  if (Number.isNaN(Date.parse(ingestedAt))) {
    errors.push('Observation envelope requires a valid ISO-8601 ingestedAt timestamp.');
  }
  if (!frequency) {
    errors.push('Observation envelope requires a frequency (e.g., 1d, 5m, quarterly, event).');
  }
  if (!VALID_PERMISSION_CATEGORIES.has(permissionCategory)) {
    errors.push(
      `Invalid permissionCategory '${permissionCategory}'. Allowed: ${Array.from(VALID_PERMISSION_CATEGORIES).join(', ')}`
    );
  }

  if (errors.length > 0) {
    return { valid: false, errors, normalized: null };
  }

  const freshnessInfo = classifyDatasetFreshness({ sourceTimestamp, ingestedAt, frequency });

  return {
    valid: true,
    errors: [],
    normalized: {
      symbol,
      exchange,
      frequency,
      source,
      sourceUrl: envelope.sourceUrl || null,
      sourceTimestamp,
      ingestedAt: new Date(ingestedAt).toISOString(),
      permissionCategory,
      freshness: freshnessInfo.freshness,
      delaySeconds: freshnessInfo.delaySeconds,
    },
  };
}

export function validateOhlcvRecords(rawBars = [], envelope = {}) {
  if (!Array.isArray(rawBars) || rawBars.length === 0) {
    return { valid: false, errors: ['OHLCV dataset requires at least one bar record.'], records: [] };
  }
  const envCheck = validateObservationEnvelope({
    ...envelope,
    frequency: envelope.frequency || '1d',
    sourceTimestamp: envelope.sourceTimestamp || rawBars[rawBars.length - 1]?.date || rawBars[rawBars.length - 1]?.bar_date,
  });
  if (!envCheck.valid) {
    return { valid: false, errors: envCheck.errors, records: [] };
  }

  const errors = [];
  const byDate = new Map();

  for (let i = 0; i < rawBars.length; i++) {
    const row = rawBars[i] || {};
    const barDate = String(row.date || row.bar_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(barDate)) {
      errors.push(`Row ${i}: invalid bar date '${row.date}'. Expected YYYY-MM-DD.`);
      continue;
    }
    const close = Number(row.close);
    const open = row.open !== undefined && row.open !== null && row.open !== '' ? Number(row.open) : close;
    const high = row.high !== undefined && row.high !== null && row.high !== '' ? Number(row.high) : Math.max(open, close);
    const low = row.low !== undefined && row.low !== null && row.low !== '' ? Number(row.low) : Math.min(open, close);
    const volume = row.volume !== undefined && row.volume !== null && row.volume !== '' ? Number(row.volume) : 0;
    const turnover =
      row.turnover !== undefined && row.turnover !== null && row.turnover !== '' ? Number(row.turnover) : null;
    const explicitPrevClose =
      row.prevClose !== undefined && row.prevClose !== null && row.prevClose !== '' ? Number(row.prevClose) : null;

    if (!Number.isFinite(close) || close <= 0 || !Number.isFinite(open) || open <= 0 || !Number.isFinite(high) || !Number.isFinite(low)) {
      errors.push(`Row ${i} (${barDate}): open/high/low/close must be finite positive numbers.`);
      continue;
    }
    if (high < Math.max(open, close) - 1e-6 || low > Math.min(open, close) + 1e-6 || high < low) {
      errors.push(`Row ${i} (${barDate}): high/low range violates OHLC bounds.`);
      continue;
    }
    if (!Number.isFinite(volume) || volume < 0) {
      errors.push(`Row ${i} (${barDate}): volume must be >= 0.`);
      continue;
    }
    if (turnover !== null && (!Number.isFinite(turnover) || turnover < 0)) {
      errors.push(`Row ${i} (${barDate}): turnover must be >= 0 when provided.`);
      continue;
    }

    const rowTs = parseNseTimestampToIso(row.sourceTimestamp || barDate) || envCheck.normalized.sourceTimestamp;
    byDate.set(barDate, {
      barDate,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      prevClose: explicitPrevClose && Number.isFinite(explicitPrevClose) && explicitPrevClose > 0 ? Number(explicitPrevClose.toFixed(4)) : null,
      volume: Math.round(volume),
      turnover: turnover !== null ? Number(turnover.toFixed(2)) : null,
      sourceTimestamp: rowTs,
    });
  }

  const sorted = Array.from(byDate.values()).sort((a, b) => a.barDate.localeCompare(b.barDate));
  if (sorted.length === 0) {
    return { valid: false, errors: errors.length ? errors : ['No valid OHLCV bars parsed.'], records: [] };
  }

  // Deterministically enrich prevClose, dailyChange, dailyReturnPct across consecutive dates
  const records = sorted.map((bar, idx) => {
    const prev = bar.prevClose ?? (idx > 0 ? sorted[idx - 1].close : null);
    const dailyChange = prev !== null ? Number((bar.close - prev).toFixed(2)) : null;
    const dailyReturnPct = prev !== null && prev > 0 ? Number((((bar.close - prev) / prev) * 100).toFixed(4)) : null;
    return {
      ...bar,
      prevClose: prev,
      dailyChange,
      dailyReturnPct,
      symbol: envCheck.normalized.symbol,
      exchange: envCheck.normalized.exchange,
      frequency: envCheck.normalized.frequency,
      source: envCheck.normalized.source,
      sourceUrl: envCheck.normalized.sourceUrl,
      ingestedAt: envCheck.normalized.ingestedAt,
      permissionCategory: envCheck.normalized.permissionCategory,
    };
  });

  return {
    valid: errors.length === 0,
    errors,
    envelope: envCheck.normalized,
    records,
  };
}

export function validateFundamentalsRecord(raw = {}, envelope = {}) {
  const asOfDate = String(raw.asOfDate || raw.as_of_date || envelope.sourceTimestamp || '').slice(0, 10);
  const envCheck = validateObservationEnvelope({
    ...envelope,
    frequency: envelope.frequency || 'quarterly',
    sourceTimestamp: envelope.sourceTimestamp || asOfDate,
  });
  const errors = [...envCheck.errors];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
    errors.push('Fundamentals record requires valid asOfDate (YYYY-MM-DD).');
  }
  const fiscalPeriod = String(raw.fiscalPeriod || raw.fiscal_period || (asOfDate ? `ASOF_${asOfDate}` : '')).trim();
  if (!fiscalPeriod) {
    errors.push('Fundamentals record requires fiscalPeriod (e.g., FY2026_Q2 or TTM).');
  }

  const profitMarginsObj = typeof raw.profitMargins === 'object' && raw.profitMargins !== null ? raw.profitMargins : {};
  const cashFlowObj = typeof raw.cashFlow === 'object' && raw.cashFlow !== null ? raw.cashFlow : {};

  const revenue = toNullableFiniteNumber(raw.revenue, 'revenue', errors);
  const netProfit = toNullableFiniteNumber(raw.netProfit ?? raw.net_profit, 'netProfit', errors);
  const eps = toNullableFiniteNumber(raw.eps, 'eps', errors);
  const peRatio = toNullableFiniteNumber(raw.peRatio ?? raw.pe_ratio, 'peRatio', errors);
  const pbRatio = toNullableFiniteNumber(raw.pbRatio ?? raw.pb_ratio, 'pbRatio', errors);
  const roe = toNullableFiniteNumber(raw.roe, 'roe', errors);
  const roce = toNullableFiniteNumber(raw.roce, 'roce', errors);
  const debtToEquity = toNullableFiniteNumber(raw.debtToEquity ?? raw.debt_to_equity, 'debtToEquity', errors);
  const operatingMarginPct = toNullableFiniteNumber(
    raw.operatingMarginPct ?? raw.operating_margin_pct ?? profitMarginsObj.operatingMarginPct,
    'operatingMarginPct',
    errors
  );
  const netMarginPct = toNullableFiniteNumber(
    raw.netMarginPct ?? raw.net_margin_pct ?? profitMarginsObj.netMarginPct ?? (typeof raw.profitMargins === 'number' ? raw.profitMargins : null),
    'netMarginPct',
    errors
  );
  const operatingCashFlow = toNullableFiniteNumber(
    raw.operatingCashFlow ?? raw.operating_cash_flow ?? cashFlowObj.operatingCashFlow ?? (typeof raw.cashFlow === 'number' ? raw.cashFlow : null),
    'operatingCashFlow',
    errors
  );
  const freeCashFlow = toNullableFiniteNumber(
    raw.freeCashFlow ?? raw.free_cash_flow ?? cashFlowObj.freeCashFlow,
    'freeCashFlow',
    errors
  );

  const roa = toNullableFiniteNumber(raw.roa, 'roa', errors);
  const forwardPe = toNullableFiniteNumber(raw.forwardPe ?? raw.forward_pe, 'forwardPe', errors);
  const marketCap = toNullableFiniteNumber(raw.marketCap ?? raw.market_cap, 'marketCap', errors);
  const revenueGrowthPct = toNullableFiniteNumber(raw.revenueGrowthPct ?? raw.revenue_growth_pct, 'revenueGrowthPct', errors);
  const earningsGrowthPct = toNullableFiniteNumber(raw.earningsGrowthPct ?? raw.earnings_growth_pct, 'earningsGrowthPct', errors);
  const dividendYieldPct = toNullableFiniteNumber(raw.dividendYieldPct ?? raw.dividend_yield_pct, 'dividendYieldPct', errors);
  const analystTargetMean = toNullableFiniteNumber(raw.analystTargetMean ?? raw.analyst_target_mean, 'analystTargetMean', errors);
  const analystOpinionsCount = toNullableFiniteNumber(raw.analystOpinionsCount ?? raw.analyst_opinions_count, 'analystOpinionsCount', errors);
  const nim = toNullableFiniteNumber(raw.nim, 'nim', errors);
  const gnpa = toNullableFiniteNumber(raw.gnpa, 'gnpa', errors);
  const nnpa = toNullableFiniteNumber(raw.nnpa, 'nnpa', errors);

  const hasAnyMetric = [
    revenue, netProfit, eps, peRatio, pbRatio, roe, roce, debtToEquity,
    operatingMarginPct, netMarginPct, operatingCashFlow, freeCashFlow,
    roa, forwardPe, marketCap,
  ].some((v) => v !== null);

  if (!hasAnyMetric) {
    errors.push('Fundamentals record must contain at least one non-null fundamental metric.');
  }

  if (errors.length > 0) {
    return { valid: false, errors, record: null };
  }

  return {
    valid: true,
    errors: [],
    envelope: envCheck.normalized,
    record: {
      symbol: envCheck.normalized.symbol,
      exchange: envCheck.normalized.exchange,
      frequency: envCheck.normalized.frequency,
      periodType: String(raw.periodType || raw.period_type || 'TTM').trim(),
      fiscalPeriod,
      asOfDate,
      revenue,
      netProfit,
      eps,
      peRatio,
      pbRatio,
      roe,
      roce,
      roa,
      forwardPe,
      marketCap,
      revenueGrowthPct,
      earningsGrowthPct,
      dividendYieldPct,
      analystTargetMean,
      analystConsensusKey: raw.analystConsensusKey ? String(raw.analystConsensusKey) : null,
      analystOpinionsCount,
      nim,
      gnpa,
      nnpa,
      debtToEquity,
      profitMargins: {
        operatingMarginPct,
        netMarginPct,
      },
      cashFlow: {
        operatingCashFlow,
        freeCashFlow,
      },
      source: envCheck.normalized.source,
      sourceUrl: envCheck.normalized.sourceUrl,
      sourceTimestamp: envCheck.normalized.sourceTimestamp,
      ingestedAt: envCheck.normalized.ingestedAt,
      permissionCategory: envCheck.normalized.permissionCategory,
    },
  };
}

export function validateCorporateActionsRecords(rawActions = [], envelope = {}) {
  if (!Array.isArray(rawActions) || rawActions.length === 0) {
    return { valid: false, errors: ['Corporate actions dataset requires at least one action item.'], records: [] };
  }
  const envCheck = validateObservationEnvelope({
    ...envelope,
    frequency: envelope.frequency || 'event',
    sourceTimestamp: envelope.sourceTimestamp || rawActions[0]?.exDate || rawActions[0]?.ex_date,
  });
  if (!envCheck.valid) {
    return { valid: false, errors: envCheck.errors, records: [] };
  }

  const errors = [];
  const records = [];
  for (let i = 0; i < rawActions.length; i++) {
    const a = rawActions[i] || {};
    const exDate = String(a.exDate || a.ex_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate)) {
      errors.push(`Action ${i}: invalid exDate '${a.exDate}'. Expected YYYY-MM-DD.`);
      continue;
    }
    const rawType = String(a.actionType || a.action_type || 'OTHER').trim().toUpperCase();
    const actionType = VALID_ACTION_TYPES.has(rawType)
      ? rawType
      : /SPLIT/.test(rawType)
        ? 'SPLIT'
        : /BONUS/.test(rawType)
          ? 'BONUS'
          : /DIVIDEND|DIV/.test(rawType)
            ? 'DIVIDEND'
            : /RIGHTS/.test(rawType)
              ? 'RIGHTS'
              : /DEMERG/.test(rawType)
                ? 'DEMERGER'
                : 'OTHER';

    const adjFactor = a.adjustmentFactor !== undefined && a.adjustmentFactor !== null ? Number(a.adjustmentFactor) : 1.0;
    if (!Number.isFinite(adjFactor) || adjFactor <= 0) {
      errors.push(`Action ${i} (${exDate}): adjustmentFactor must be positive.`);
      continue;
    }

    const divAmount = toNullableFiniteNumber(a.dividendAmount ?? a.dividend_amount, 'dividendAmount', errors);
    const purpose = String(a.purpose || `${actionType} event`).trim().slice(0, 300);

    records.push({
      symbol: envCheck.normalized.symbol,
      exchange: envCheck.normalized.exchange,
      frequency: envCheck.normalized.frequency,
      actionType,
      exDate,
      recordDate: a.recordDate ? String(a.recordDate).slice(0, 10) : null,
      adjustmentFactor: Number(adjFactor.toFixed(6)),
      ratioText: a.ratioText ? String(a.ratioText).slice(0, 60) : null,
      dividendAmount: divAmount,
      purpose,
      source: envCheck.normalized.source,
      sourceUrl: envCheck.normalized.sourceUrl,
      sourceTimestamp: parseNseTimestampToIso(a.sourceTimestamp || exDate) || envCheck.normalized.sourceTimestamp,
      ingestedAt: envCheck.normalized.ingestedAt,
      permissionCategory: envCheck.normalized.permissionCategory,
    });
  }

  return {
    valid: errors.length === 0 && records.length > 0,
    errors,
    envelope: envCheck.normalized,
    records,
  };
}

export function validateMarketActivityRecord(raw = {}, envelope = {}) {
  const sessionDate = String(raw.sessionDate || raw.date || envelope.sourceTimestamp || '').slice(0, 10);
  const envCheck = validateObservationEnvelope({
    ...envelope,
    symbol: envelope.symbol || 'NSE_MARKET',
    frequency: envelope.frequency || '1d',
    sourceTimestamp: envelope.sourceTimestamp || sessionDate,
  });
  const errors = [...envCheck.errors];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
    errors.push('Market activity snapshot requires a valid sessionDate (YYYY-MM-DD).');
  }

  const advancing = Number(raw.advancing ?? raw.advances ?? -1);
  const declining = Number(raw.declining ?? raw.declines ?? -1);
  const unchanged = raw.unchanged !== undefined && raw.unchanged !== null ? Number(raw.unchanged) : 0;

  if (!Number.isFinite(advancing) || advancing < 0 || !Number.isFinite(declining) || declining < 0 || !Number.isFinite(unchanged) || unchanged < 0) {
    errors.push('Market activity requires non-negative advancing, declining, and unchanged counts.');
  }

  const tradingVolume = toNullableFiniteNumber(raw.tradingVolume ?? raw.totalVolume ?? raw.volume, 'tradingVolume', errors);
  const relativeVolume = toNullableFiniteNumber(raw.relativeVolume ?? raw.relative_volume, 'relativeVolume', errors);
  if (tradingVolume !== null && tradingVolume < 0) errors.push('tradingVolume must be >= 0.');
  if (relativeVolume !== null && relativeVolume < 0) errors.push('relativeVolume must be >= 0.');

  if (errors.length > 0) {
    return { valid: false, errors, record: null };
  }

  const total = Math.round(advancing) + Math.round(declining) + Math.round(unchanged);
  const advanceDeclineRatio = declining > 0 ? Number((advancing / declining).toFixed(3)) : advancing > 0 ? advancing : null;
  const breadthPct = total > 0 ? Number(((advancing / total) * 100).toFixed(2)) : null;
  const breadthRegime =
    breadthPct === null ? 'unavailable' : breadthPct >= 60 ? 'broad_advance' : breadthPct <= 40 ? 'broad_decline' : 'mixed';

  return {
    valid: true,
    errors: [],
    envelope: envCheck.normalized,
    record: {
      symbol: envCheck.normalized.symbol,
      exchange: envCheck.normalized.exchange,
      frequency: envCheck.normalized.frequency,
      sessionDate,
      advancing: Math.round(advancing),
      declining: Math.round(declining),
      unchanged: Math.round(unchanged),
      tradingVolume,
      relativeVolume,
      advanceDeclineRatio,
      breadthPct,
      breadthRegime,
      source: envCheck.normalized.source,
      sourceUrl: envCheck.normalized.sourceUrl,
      sourceTimestamp: envCheck.normalized.sourceTimestamp,
      ingestedAt: envCheck.normalized.ingestedAt,
      permissionCategory: envCheck.normalized.permissionCategory,
    },
  };
}

export function parseDatasetCsv(csvText, category = 'stock_ohlcv') {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV input must contain a header row and at least one data row.');
  }
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    if (category === 'stock_ohlcv' || category === 'index_data') {
      rows.push({
        date: obj.date || obj.bar_date || obj.timestamp,
        open: obj.open,
        high: obj.high,
        low: obj.low,
        close: obj.close,
        prevClose: obj.prevclose ?? obj.prev_close ?? null,
        volume: obj.volume ?? 0,
        turnover: obj.turnover ?? null,
      });
    } else if (category === 'corporate_actions') {
      rows.push({
        exDate: obj.exdate || obj.ex_date || obj.date,
        recordDate: obj.recorddate || obj.record_date || null,
        actionType: obj.actiontype || obj.action_type || 'OTHER',
        adjustmentFactor: obj.adjustmentfactor ?? obj.adjustment_factor ?? 1.0,
        ratioText: obj.ratiotext || obj.ratio_text || null,
        dividendAmount: obj.dividendamount ?? obj.dividend_amount ?? null,
        purpose: obj.purpose || obj.notes || 'CSV imported corporate action',
      });
    } else {
      rows.push(obj);
    }
  }
  return rows;
}
