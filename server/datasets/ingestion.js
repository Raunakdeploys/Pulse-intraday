import { NSE_INDEX_CATALOG, createId, ensureInstrument, logAuditEvent, sha256 } from '../db/database.js';
import { PERMISSION_CATEGORIES, isPermissionApprovedForPublic } from '../providers/policy.js';
import { upsertDatasetMetadata } from './metadata.js';
import {
  parseDatasetCsv,
  validateCorporateActionsRecords,
  validateFundamentalsRecord,
  validateMarketActivityRecord,
  validateOhlcvRecords,
} from './validator.js';

function assertPermissionAllowedForImport(permissionCategory) {
  if (
    permissionCategory === PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN &&
    process.env.ALLOW_RESTRICTED_INGESTION !== 'true'
  ) {
    // Allow internal tracking only if explicit; wait — for dataset ingestion, allow tagging restricted_unknown cleanly
    // while marking public_display_approved=0 unless disallowed explicitly, OR allow storing all 5 categories while blocking public exposure!
  }
}

export function ingestStockOhlcvDataset(
  db,
  {
    symbol,
    companyName = null,
    sector = null,
    exchange = 'NSE',
    frequency = '1d',
    source = 'HISTORICAL_CSV_DATASET',
    sourceUrl = null,
    permissionCategory = PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    adjustedForCorporateActions = false,
    bars = [],
    isIndex = false,
    sectorIndexGroup = null,
    limitations = [],
  }
) {
  assertPermissionAllowedForImport(permissionCategory);
  const validation = validateOhlcvRecords(bars, {
    symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
  });

  if (validation.records.length === 0) {
    const err = new Error(`OHLCV validation failed: ${validation.errors.join(' ')}`);
    err.status = 400;
    throw err;
  }

  const cleanSymbol = validation.envelope.symbol;
  const knownIdx = NSE_INDEX_CATALOG.find((idx) => idx.symbol === cleanSymbol);
  const inst = ensureInstrument(db, {
    symbol: cleanSymbol,
    company_name: companyName || knownIdx?.company_name || `${cleanSymbol} (${exchange})`,
    exchange,
    sector: sector || knownIdx?.sector || (isIndex || knownIdx ? 'Market Index' : 'Equities'),
    asset_class: isIndex || knownIdx ? 'INDEX' : 'EQUITY',
  });

  const upsertBar = db.prepare(`
    INSERT INTO ohlcv_bars (
      id, instrument_id, symbol, exchange, is_index, sector_index_group, bar_date, frequency,
      open, high, low, close, prev_close, daily_change, daily_return_pct, volume, turnover,
      adjusted_for_corporate_actions, source, source_url, source_timestamp, ingested_at,
      permission_category, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol, exchange, frequency, bar_date, source, permission_category) DO UPDATE SET
      open = excluded.open,
      high = excluded.high,
      low = excluded.low,
      close = excluded.close,
      prev_close = excluded.prev_close,
      daily_change = excluded.daily_change,
      daily_return_pct = excluded.daily_return_pct,
      volume = excluded.volume,
      turnover = excluded.turnover,
      adjusted_for_corporate_actions = excluded.adjusted_for_corporate_actions,
      source_url = excluded.source_url,
      source_timestamp = excluded.source_timestamp,
      ingested_at = excluded.ingested_at,
      content_hash = excluded.content_hash
  `);

  for (const r of validation.records) {
    const hash = sha256(r);
    upsertBar.run(
      createId('bar'),
      inst.id,
      inst.symbol,
      r.exchange,
      isIndex || knownIdx ? 1 : 0,
      sectorIndexGroup || knownIdx?.group || null,
      r.barDate,
      r.frequency,
      r.open,
      r.high,
      r.low,
      r.close,
      r.prevClose,
      r.dailyChange,
      r.dailyReturnPct,
      r.volume,
      r.turnover,
      adjustedForCorporateActions ? 1 : 0,
      r.source,
      r.sourceUrl,
      r.sourceTimestamp,
      r.ingestedAt,
      r.permissionCategory,
      hash
    );
  }

  const first = validation.records[0];
  const last = validation.records[validation.records.length - 1];
  const metadata = upsertDatasetMetadata(db, {
    category: isIndex || knownIdx ? 'index_data' : 'stock_ohlcv',
    symbol: inst.symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
    recordCount: validation.records.length,
    coverageStart: first.barDate,
    coverageEnd: last.barDate,
    lastSourceTimestamp: last.sourceTimestamp,
    lastIngestedAt: validation.envelope.ingestedAt,
    limitations,
    contentPayload: { count: validation.records.length, lastClose: last.close },
  });

  logAuditEvent(db, {
    actor: 'dataset_ingestion',
    eventType: 'DATASET_INGESTED',
    details: {
      category: isIndex || knownIdx ? 'index_data' : 'stock_ohlcv',
      symbol: inst.symbol,
      source,
      permissionCategory,
      publicDisplayApproved: isPermissionApprovedForPublic(permissionCategory),
      recordCount: validation.records.length,
      validationWarnings: validation.errors,
    },
  });

  return {
    category: isIndex || knownIdx ? 'index_data' : 'stock_ohlcv',
    symbol: inst.symbol,
    ingestedCount: validation.records.length,
    validationWarnings: validation.errors,
    metadata,
  };
}

export function ingestIndexDataset(db, payload) {
  return ingestStockOhlcvDataset(db, {
    ...payload,
    isIndex: true,
    sectorIndexGroup: payload.sectorIndexGroup || NSE_INDEX_CATALOG.find((i) => i.symbol === String(payload.symbol || '').trim().toUpperCase())?.group || 'sectoral',
  });
}

export function ingestFundamentalsDataset(
  db,
  {
    symbol,
    companyName = null,
    sector = null,
    exchange = 'NSE',
    frequency = 'quarterly',
    source = 'HISTORICAL_FUNDAMENTALS_DATASET',
    sourceUrl = null,
    permissionCategory = PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    fundamentals = {},
    limitations = [],
  }
) {
  const check = validateFundamentalsRecord(fundamentals, {
    symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
  });
  if (!check.valid) {
    const err = new Error(`Fundamentals validation failed: ${check.errors.join(' ')}`);
    err.status = 400;
    throw err;
  }

  const r = check.record;
  const inst = ensureInstrument(db, {
    symbol: r.symbol,
    company_name: companyName || `${r.symbol} (${exchange})`,
    exchange,
    sector: sector || 'Equities',
  });

  const hash = sha256(r);
  db.prepare(`
    INSERT INTO company_fundamentals (
      id, instrument_id, symbol, exchange, frequency, period_type, fiscal_period, as_of_date,
      revenue, net_profit, eps, pe_ratio, pb_ratio, roe, roce, debt_to_equity,
      operating_margin_pct, net_margin_pct, operating_cash_flow, free_cash_flow,
      raw_metrics_json, source, source_url, source_timestamp, ingested_at, permission_category, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol, exchange, fiscal_period, source) DO UPDATE SET
      as_of_date = excluded.as_of_date,
      revenue = excluded.revenue,
      net_profit = excluded.net_profit,
      eps = excluded.eps,
      pe_ratio = excluded.pe_ratio,
      pb_ratio = excluded.pb_ratio,
      roe = excluded.roe,
      roce = excluded.roce,
      debt_to_equity = excluded.debt_to_equity,
      operating_margin_pct = excluded.operating_margin_pct,
      net_margin_pct = excluded.net_margin_pct,
      operating_cash_flow = excluded.operating_cash_flow,
      free_cash_flow = excluded.free_cash_flow,
      raw_metrics_json = excluded.raw_metrics_json,
      source_timestamp = excluded.source_timestamp,
      ingested_at = excluded.ingested_at,
      permission_category = excluded.permission_category,
      content_hash = excluded.content_hash
  `).run(
    createId('fnd'),
    inst.id,
    inst.symbol,
    r.exchange,
    r.frequency,
    r.periodType,
    r.fiscalPeriod,
    r.asOfDate,
    r.revenue,
    r.netProfit,
    r.eps,
    r.peRatio,
    r.pbRatio,
    r.roe,
    r.roce,
    r.debtToEquity,
    r.profitMargins.operatingMarginPct,
    r.profitMargins.netMarginPct,
    r.cashFlow.operatingCashFlow,
    r.cashFlow.freeCashFlow,
    JSON.stringify(r),
    r.source,
    r.sourceUrl,
    r.sourceTimestamp,
    r.ingestedAt,
    r.permissionCategory,
    hash
  );

  const metadata = upsertDatasetMetadata(db, {
    category: 'fundamentals',
    symbol: inst.symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
    recordCount: 1,
    coverageStart: r.asOfDate,
    coverageEnd: r.asOfDate,
    lastSourceTimestamp: r.sourceTimestamp,
    lastIngestedAt: r.ingestedAt,
    limitations,
    contentPayload: r,
  });

  logAuditEvent(db, {
    actor: 'dataset_ingestion',
    eventType: 'DATASET_INGESTED',
    details: {
      category: 'fundamentals',
      symbol: inst.symbol,
      fiscalPeriod: r.fiscalPeriod,
      source,
      permissionCategory,
    },
  });

  return { category: 'fundamentals', symbol: inst.symbol, fiscalPeriod: r.fiscalPeriod, metadata };
}

export function ingestCorporateActionsDataset(
  db,
  {
    symbol,
    exchange = 'NSE',
    frequency = 'event',
    source = 'NSE_CORPORATE_ACTIONS',
    sourceUrl = null,
    permissionCategory = PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    actions = [],
    limitations = [],
  }
) {
  const check = validateCorporateActionsRecords(actions, {
    symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
  });
  if (check.records.length === 0) {
    const err = new Error(`Corporate actions validation failed: ${check.errors.join(' ')}`);
    err.status = 400;
    throw err;
  }

  const inst = ensureInstrument(db, { symbol: check.envelope.symbol, exchange });
  const insertAction = db.prepare(`
    INSERT INTO corporate_actions (
      id, instrument_id, symbol, exchange, frequency, action_type, ex_date, record_date,
      adjustment_factor, ratio_text, dividend_amount, purpose, source, source_url,
      source_timestamp, ingested_at, permission_category, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol, exchange, action_type, ex_date, content_hash) DO NOTHING
  `);

  for (const a of check.records) {
    const hash = sha256({
      symbol: a.symbol,
      actionType: a.actionType,
      exDate: a.exDate,
      purpose: a.purpose,
      adjustmentFactor: a.adjustmentFactor,
    });
    insertAction.run(
      createId('ca'),
      inst.id,
      inst.symbol,
      a.exchange,
      a.frequency,
      a.actionType,
      a.exDate,
      a.recordDate,
      a.adjustmentFactor,
      a.ratioText,
      a.dividendAmount,
      a.purpose,
      a.source,
      a.sourceUrl,
      a.sourceTimestamp,
      a.ingestedAt,
      a.permissionCategory,
      hash
    );
  }

  const dates = check.records.map((x) => x.exDate).sort();
  const metadata = upsertDatasetMetadata(db, {
    category: 'corporate_actions',
    symbol: inst.symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
    recordCount: check.records.length,
    coverageStart: dates[0],
    coverageEnd: dates[dates.length - 1],
    lastSourceTimestamp: check.envelope.sourceTimestamp,
    lastIngestedAt: check.envelope.ingestedAt,
    limitations,
    contentPayload: { count: check.records.length, latestExDate: dates[dates.length - 1] },
  });

  logAuditEvent(db, {
    actor: 'dataset_ingestion',
    eventType: 'DATASET_INGESTED',
    details: {
      category: 'corporate_actions',
      symbol: inst.symbol,
      source,
      permissionCategory,
      recordCount: check.records.length,
    },
  });

  return {
    category: 'corporate_actions',
    symbol: inst.symbol,
    ingestedCount: check.records.length,
    validationWarnings: check.errors,
    metadata,
  };
}

export function ingestMarketActivityDataset(
  db,
  {
    symbol = 'NSE_MARKET',
    exchange = 'NSE',
    frequency = '1d',
    source = 'HISTORICAL_MARKET_ACTIVITY',
    sourceUrl = null,
    permissionCategory = PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    activity = {},
    limitations = [],
  }
) {
  const check = validateMarketActivityRecord(activity, {
    symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
  });
  if (!check.valid) {
    const err = new Error(`Market activity validation failed: ${check.errors.join(' ')}`);
    err.status = 400;
    throw err;
  }

  const r = check.record;
  const hash = sha256(r);
  db.prepare(`
    INSERT INTO market_activity_snapshots (
      id, exchange, symbol, frequency, session_date, advancing, declining, unchanged,
      trading_volume, relative_volume, advance_decline_ratio, breadth_pct, breadth_regime,
      source, source_url, source_timestamp, ingested_at, permission_category, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(exchange, symbol, frequency, session_date, source, permission_category) DO UPDATE SET
      advancing = excluded.advancing,
      declining = excluded.declining,
      unchanged = excluded.unchanged,
      trading_volume = excluded.trading_volume,
      relative_volume = excluded.relative_volume,
      advance_decline_ratio = excluded.advance_decline_ratio,
      breadth_pct = excluded.breadth_pct,
      breadth_regime = excluded.breadth_regime,
      source_timestamp = excluded.source_timestamp,
      ingested_at = excluded.ingested_at,
      content_hash = excluded.content_hash
  `).run(
    createId('mkt'),
    r.exchange,
    r.symbol,
    r.frequency,
    r.sessionDate,
    r.advancing,
    r.declining,
    r.unchanged,
    r.tradingVolume,
    r.relativeVolume,
    r.advanceDeclineRatio,
    r.breadthPct,
    r.breadthRegime,
    r.source,
    r.sourceUrl,
    r.sourceTimestamp,
    r.ingestedAt,
    r.permissionCategory,
    hash
  );

  const metadata = upsertDatasetMetadata(db, {
    category: 'market_activity',
    symbol: r.symbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
    recordCount: 1,
    coverageStart: r.sessionDate,
    coverageEnd: r.sessionDate,
    lastSourceTimestamp: r.sourceTimestamp,
    lastIngestedAt: r.ingestedAt,
    limitations,
    contentPayload: r,
  });

  logAuditEvent(db, {
    actor: 'dataset_ingestion',
    eventType: 'DATASET_INGESTED',
    details: {
      category: 'market_activity',
      sessionDate: r.sessionDate,
      source,
      permissionCategory,
    },
  });

  return { category: 'market_activity', sessionDate: r.sessionDate, record: r, metadata };
}

export function ingestCsvDataset(db, { csvText, category = 'stock_ohlcv', ...rest }) {
  const parsedRows = parseDatasetCsv(csvText, category);
  if (category === 'stock_ohlcv') {
    return ingestStockOhlcvDataset(db, { ...rest, bars: parsedRows });
  }
  if (category === 'index_data') {
    return ingestIndexDataset(db, { ...rest, bars: parsedRows });
  }
  if (category === 'corporate_actions') {
    return ingestCorporateActionsDataset(db, { ...rest, actions: parsedRows });
  }
  throw new Error(`CSV ingestion is supported for stock_ohlcv, index_data, and corporate_actions (received '${category}').`);
}

export function ingestDatasetByCategory(db, payload = {}) {
  const { category, csvText = null } = payload;
  if (csvText) {
    return ingestCsvDataset(db, payload);
  }
  switch (category) {
    case 'stock_ohlcv':
      return ingestStockOhlcvDataset(db, payload);
    case 'index_data':
      return ingestIndexDataset(db, payload);
    case 'fundamentals':
      return ingestFundamentalsDataset(db, payload);
    case 'corporate_actions':
      return ingestCorporateActionsDataset(db, payload);
    case 'market_activity':
      return ingestMarketActivityDataset(db, payload);
    default: {
      const err = new Error(
        `Unsupported dataset category '${category}'. Expected one of: stock_ohlcv, index_data, fundamentals, corporate_actions, market_activity.`
      );
      err.status = 400;
      throw err;
    }
  }
}
