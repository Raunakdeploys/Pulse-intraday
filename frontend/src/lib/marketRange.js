function round2(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Number(n.toFixed(2));
}

export function normalizeSymbolCode(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/i, '');
}

export function normalizeExchangeCode(val, fallback = 'NSE') {
  const cleaned = String(val || fallback || 'NSE')
    .trim()
    .toUpperCase();
  return cleaned || 'NSE';
}

export function toFinitePositive(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function formatIstTimestamp(isoString) {
  if (!isoString) return null;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const datePart = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
    }).format(date);
    const timePart = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${datePart}, ${timePart} IST`;
  } catch {
    return null;
  }
}

export function formatAgeLabel(delaySeconds) {
  if (typeof delaySeconds !== 'number' || !Number.isFinite(delaySeconds) || delaySeconds < 0) {
    return null;
  }
  if (delaySeconds < 60) return `${Math.round(delaySeconds)}s ago`;
  if (delaySeconds < 3600) return `${Math.floor(delaySeconds / 60)}m ago`;
  const hrs = Math.floor(delaySeconds / 3600);
  const mins = Math.floor((delaySeconds % 3600) / 60);
  return `${hrs}h ${mins}m ago`;
}

/**
 * Validates that a quote object matches the expected symbol & exchange,
 * carries a valid timestamp, and classifies live / delayed / stale / unavailable state.
 */
export function validateQuoteIntegrity({ symbol, exchange = 'NSE', quote }) {
  const expectedSym = normalizeSymbolCode(symbol);
  const expectedEx = normalizeExchangeCode(exchange, 'NSE');

  if (!quote || typeof quote !== 'object') {
    return {
      valid: false,
      symbol: expectedSym,
      exchange: expectedEx,
      lastPrice: null,
      source: 'UNAVAILABLE',
      sourceTimestamp: null,
      timestampIst: null,
      ageLabel: null,
      freshness: 'unavailable',
      isUnavailable: true,
      isStale: false,
      isDelayed: false,
      isLive: false,
      symbolMismatch: false,
      exchangeMismatch: false,
      reason: 'Market quote unavailable',
    };
  }

  const quoteSym = normalizeSymbolCode(quote.symbol);
  const quoteEx = normalizeExchangeCode(quote.exchange, expectedEx);
  const symbolMismatch = Boolean(expectedSym && quoteSym && expectedSym !== quoteSym);
  const exchangeMismatch = Boolean(expectedEx && quoteEx && expectedEx !== quoteEx);

  const lastPrice = toFinitePositive(quote.lastPrice);
  const timestampIst = formatIstTimestamp(quote.sourceTimestamp);
  const ageLabel = formatAgeLabel(quote.delaySeconds);
  const explicitUnavailable =
    quote.quality === 'unavailable' ||
    quote.source === 'UNAVAILABLE' ||
    lastPrice === null;

  if (symbolMismatch || exchangeMismatch || explicitUnavailable) {
    const reason = symbolMismatch
      ? `Symbol mismatch (${quoteSym} vs ${expectedSym})`
      : exchangeMismatch
        ? `Exchange mismatch (${quoteEx} vs ${expectedEx})`
        : 'Live quote unavailable';

    return {
      valid: false,
      symbol: expectedSym || quoteSym,
      exchange: expectedEx,
      lastPrice: null,
      source: quote.source || 'UNAVAILABLE',
      sourceTimestamp: quote.sourceTimestamp || null,
      timestampIst,
      ageLabel,
      freshness: 'unavailable',
      isUnavailable: true,
      isStale: false,
      isDelayed: false,
      isLive: false,
      symbolMismatch,
      exchangeMismatch,
      reason,
    };
  }

  const rawFreshness = String(quote.freshness || 'unknown').toLowerCase();
  const isStale =
    rawFreshness === 'stale' ||
    rawFreshness === 'unknown' ||
    quote.quality === 'degraded' ||
    !timestampIst;
  const isDelayed = !isStale && rawFreshness === 'delayed';
  const isLive = !isStale && !isDelayed && rawFreshness === 'fresh';

  const freshness = isLive ? 'fresh' : isDelayed ? 'delayed' : 'stale';

  return {
    valid: true,
    symbol: quoteSym || expectedSym,
    exchange: quoteEx,
    lastPrice,
    source: quote.source || 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: quote.sourceTimestamp || null,
    timestampIst,
    ageLabel,
    freshness,
    isUnavailable: false,
    isStale,
    isDelayed,
    isLive,
    symbolMismatch: false,
    exchangeMismatch: false,
    reason: !timestampIst
      ? 'Quote timestamp missing'
      : isStale
        ? 'Stale / after-hours quote'
        : null,
  };
}

/**
 * Dynamically computes 52-week High/Low distances and range position
 * using ONLY verified matching symbol, exchange, and timestamp.
 */
export function compute52WeekMetrics({ symbol, exchange = 'NSE', quote }) {
  const integrity = validateQuoteIntegrity({ symbol, exchange, quote });

  const rawHigh52 = !integrity.symbolMismatch && !integrity.exchangeMismatch
    ? toFinitePositive(quote?.fiftyTwoWeekHigh)
    : null;
  const rawLow52 = !integrity.symbolMismatch && !integrity.exchangeMismatch
    ? toFinitePositive(quote?.fiftyTwoWeekLow)
    : null;

  const hasValidRange = Boolean(rawHigh52 !== null && rawLow52 !== null && rawHigh52 >= rawLow52);
  const high52 = hasValidRange ? rawHigh52 : null;
  const low52 = hasValidRange ? rawLow52 : null;

  if (!integrity.valid || !hasValidRange) {
    const reason = integrity.isUnavailable
      ? integrity.reason
      : '52-week high/low unavailable';

    return {
      available: false,
      symbol: integrity.symbol,
      exchange: integrity.exchange,
      source: integrity.source,
      sourceTimestamp: integrity.sourceTimestamp,
      timestampIst: integrity.timestampIst,
      ageLabel: integrity.ageLabel,
      freshness: integrity.freshness,
      isUnavailable: integrity.isUnavailable,
      isStale: integrity.isStale,
      isDelayed: integrity.isDelayed,
      isLive: integrity.isLive,
      currentPrice: integrity.lastPrice,
      high52,
      low52,
      pctBelow52WHigh: null,
      pctAbove52WLow: null,
      rangePositionPct: null,
      spread52WPct: null,
      reason,
    };
  }

  const currentPrice = integrity.lastPrice;
  const pctBelow52WHigh = round2(((currentPrice - high52) / high52) * 100);
  const pctAbove52WLow = round2(((currentPrice - low52) / low52) * 100);
  const rangePositionPct =
    high52 === low52
      ? currentPrice >= high52
        ? 100
        : 0
      : round2(Math.max(0, Math.min(100, ((currentPrice - low52) / (high52 - low52)) * 100)));
  const spread52WPct = round2(((high52 - low52) / low52) * 100);

  return {
    available: true,
    symbol: integrity.symbol,
    exchange: integrity.exchange,
    source: integrity.source,
    sourceTimestamp: integrity.sourceTimestamp,
    timestampIst: integrity.timestampIst,
    ageLabel: integrity.ageLabel,
    freshness: integrity.freshness,
    isUnavailable: false,
    isStale: integrity.isStale,
    isDelayed: integrity.isDelayed,
    isLive: integrity.isLive,
    currentPrice,
    high52,
    low52,
    pctBelow52WHigh,
    pctAbove52WLow,
    rangePositionPct,
    spread52WPct,
    reason: integrity.reason,
  };
}

/**
 * Dynamically computes intraday High/Low range metrics from verified quote.
 */
export function computeDayRangeMetrics({ symbol, exchange = 'NSE', quote }) {
  const integrity = validateQuoteIntegrity({ symbol, exchange, quote });
  const rawDayHigh = !integrity.symbolMismatch && !integrity.exchangeMismatch
    ? toFinitePositive(quote?.high)
    : null;
  const rawDayLow = !integrity.symbolMismatch && !integrity.exchangeMismatch
    ? toFinitePositive(quote?.low)
    : null;

  const hasValidRange = Boolean(rawDayHigh !== null && rawDayLow !== null && rawDayHigh >= rawDayLow);
  const dayHigh = hasValidRange ? rawDayHigh : null;
  const dayLow = hasValidRange ? rawDayLow : null;

  if (!integrity.valid || !hasValidRange) {
    return {
      available: false,
      symbol: integrity.symbol,
      exchange: integrity.exchange,
      timestampIst: integrity.timestampIst,
      freshness: integrity.freshness,
      isUnavailable: integrity.isUnavailable,
      isStale: integrity.isStale,
      currentPrice: integrity.lastPrice,
      dayHigh,
      dayLow,
      dayPositionPct: null,
      pctFromDayHigh: null,
      pctFromDayLow: null,
      reason: integrity.isUnavailable ? integrity.reason : 'Day high/low unavailable',
    };
  }

  const currentPrice = integrity.lastPrice;
  const dayPositionPct =
    dayHigh === dayLow
      ? currentPrice >= dayHigh
        ? 100
        : 0
      : round2(Math.max(0, Math.min(100, ((currentPrice - dayLow) / (dayHigh - dayLow)) * 100)));

  return {
    available: true,
    symbol: integrity.symbol,
    exchange: integrity.exchange,
    timestampIst: integrity.timestampIst,
    freshness: integrity.freshness,
    isUnavailable: false,
    isStale: integrity.isStale,
    currentPrice,
    dayHigh,
    dayLow,
    dayPositionPct,
    pctFromDayHigh: round2(((currentPrice - dayHigh) / dayHigh) * 100),
    pctFromDayLow: round2(((currentPrice - dayLow) / dayLow) * 100),
    reason: integrity.reason,
  };
}

/**
 * Dynamically recomputes percentage distance from any verified observed peak.
 * Never trusts stale pre-baked percentage fields when live quote price updates.
 */
export function computePeakDistance({ symbol, exchange = 'NSE', quote, observedPeak, high52 }) {
  const integrity = validateQuoteIntegrity({ symbol, exchange, quote });
  const peakPrice = !integrity.symbolMismatch && !integrity.exchangeMismatch
    ? toFinitePositive(observedPeak) ?? toFinitePositive(high52) ?? toFinitePositive(quote?.fiftyTwoWeekHigh)
    : null;

  if (!integrity.valid || peakPrice === null) {
    return {
      available: false,
      symbol: integrity.symbol,
      exchange: integrity.exchange,
      timestampIst: integrity.timestampIst,
      isUnavailable: integrity.isUnavailable,
      isStale: integrity.isStale,
      currentPrice: integrity.lastPrice,
      peakPrice,
      pctFromPeak: null,
      reason: integrity.isUnavailable ? integrity.reason : 'Observed peak price unavailable',
    };
  }

  return {
    available: true,
    symbol: integrity.symbol,
    exchange: integrity.exchange,
    timestampIst: integrity.timestampIst,
    isUnavailable: false,
    isStale: integrity.isStale,
    currentPrice: integrity.lastPrice,
    peakPrice,
    pctFromPeak: round2(((integrity.lastPrice - peakPrice) / peakPrice) * 100),
    reason: integrity.reason,
  };
}

/**
 * Safely unwraps metrics from either structured Python analytics ({ value, sufficient })
 * or flat numeric analytics objects so UI components never render raw objects.
 */
export function unwrapCompareQuantMetrics(metrics) {
  const m = metrics || {};

  const ret20 =
    typeof m.returnsPct?.['20d'] === 'number'
      ? round2(m.returnsPct['20d'])
      : m.return20d?.sufficient && typeof m.return20d?.value === 'number'
        ? round2(m.return20d.value * 100)
        : null;

  const excess20 =
    typeof m.excessReturnVsNifty20dPct === 'number'
      ? round2(m.excessReturnVsNifty20dPct)
      : m.benchmarkRelative20d?.sufficient && typeof m.benchmarkRelative20d?.value?.excessReturn20d === 'number'
        ? round2(m.benchmarkRelative20d.value.excessReturn20d * 100)
        : null;

  const rsi14 =
    typeof m.rsi14 === 'number'
      ? round2(m.rsi14)
      : m.rsi14?.sufficient && typeof m.rsi14?.value === 'number'
        ? round2(m.rsi14.value)
        : null;

  const vol20 =
    typeof m.annualizedVolatility20dPct === 'number'
      ? round2(m.annualizedVolatility20dPct)
      : m.volatility20d?.sufficient && typeof m.volatility20d?.value === 'number'
        ? round2(m.volatility20d.value * 100)
        : null;

  const maxDrawdown =
    typeof m.maxDrawdownPct === 'number'
      ? round2(m.maxDrawdownPct)
      : m.maxDrawdown?.sufficient && typeof m.maxDrawdown?.value?.drawdown === 'number'
        ? round2(m.maxDrawdown.value.drawdown * 100)
        : null;

  const beta =
    typeof m.betaVsNifty50 === 'number'
      ? round2(m.betaVsNifty50)
      : m.betaVsNifty50?.sufficient && typeof m.betaVsNifty50?.value === 'number'
        ? round2(m.betaVsNifty50.value)
        : null;

  return { ret20, excess20, rsi14, vol20, maxDrawdown, beta };
}
