import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compute52WeekMetrics,
  computeDayRangeMetrics,
  computePeakDistance,
  formatIstTimestamp,
  unwrapCompareQuantMetrics,
  validateQuoteIntegrity,
} from '../frontend/src/lib/marketRange.js';
import { extractYahooQuoteFields, normalizeQuote } from '../server/providers/marketData.js';

test('compute52WeekMetrics dynamically computes % above 52W low, % below 52W high, and range position (HAL example)', () => {
  const quote = {
    symbol: 'HAL',
    exchange: 'NSE',
    lastPrice: 5475,
    fiftyTwoWeekLow: 3479.1,
    fiftyTwoWeekHigh: 5696,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10T10:30:28.000Z',
    delaySeconds: 120,
    freshness: 'fresh',
    quality: 'verified',
  };

  const res = compute52WeekMetrics({ symbol: 'HAL', exchange: 'NSE', quote });
  assert.equal(res.available, true);
  assert.equal(res.symbol, 'HAL');
  assert.equal(res.exchange, 'NSE');
  assert.equal(res.pctAbove52WLow, 57.37);
  assert.equal(res.pctBelow52WHigh, -3.88);
  assert.equal(res.rangePositionPct, 90.03);
  assert.equal(res.isLive, true);
  assert.equal(res.isStale, false);
  assert.ok(res.timestampIst && res.timestampIst.includes('IST'));
});

test('compute52WeekMetrics recalculates dynamically when stock price moves without hardcoding', () => {
  const baseQuote = {
    symbol: 'RELIANCE',
    exchange: 'NSE',
    lastPrice: 1300,
    fiftyTwoWeekLow: 1000,
    fiftyTwoWeekHigh: 1600,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10T06:00:00.000Z',
    delaySeconds: 45,
    freshness: 'fresh',
    quality: 'verified',
  };

  const r1 = compute52WeekMetrics({ symbol: 'RELIANCE', exchange: 'NSE', quote: baseQuote });
  assert.equal(r1.pctAbove52WLow, 30);
  assert.equal(r1.pctBelow52WHigh, -18.75);
  assert.equal(r1.rangePositionPct, 50);

  const r2 = compute52WeekMetrics({
    symbol: 'RELIANCE',
    exchange: 'NSE',
    quote: { ...baseQuote, lastPrice: 1600 },
  });
  assert.equal(r2.pctAbove52WLow, 60);
  assert.equal(r2.pctBelow52WHigh, 0);
  assert.equal(r2.rangePositionPct, 100);

  const r3 = compute52WeekMetrics({
    symbol: 'RELIANCE',
    exchange: 'NSE',
    quote: { ...baseQuote, lastPrice: 1000 },
  });
  assert.equal(r3.pctAbove52WLow, 0);
  assert.equal(r3.pctBelow52WHigh, -37.5);
  assert.equal(r3.rangePositionPct, 0);
});

test('compute52WeekMetrics & computePeakDistance reject symbol or exchange mismatches cleanly', () => {
  const halQuote = {
    symbol: 'HAL',
    exchange: 'NSE',
    lastPrice: 5475,
    fiftyTwoWeekLow: 3479.1,
    fiftyTwoWeekHigh: 5696,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10T10:30:28.000Z',
    freshness: 'fresh',
    quality: 'verified',
  };

  const wrongSymbol = compute52WeekMetrics({ symbol: 'RELIANCE', exchange: 'NSE', quote: halQuote });
  assert.equal(wrongSymbol.available, false);
  assert.equal(wrongSymbol.isUnavailable, true);
  assert.equal(wrongSymbol.pctAbove52WLow, null);
  assert.equal(wrongSymbol.pctBelow52WHigh, null);
  assert.match(wrongSymbol.reason, /Symbol mismatch/i);

  const wrongExchange = compute52WeekMetrics({ symbol: 'HAL', exchange: 'BSE', quote: halQuote });
  assert.equal(wrongExchange.available, false);
  assert.equal(wrongExchange.isUnavailable, true);
  assert.match(wrongExchange.reason, /Exchange mismatch/i);

  const wrongPeak = computePeakDistance({
    symbol: 'TCS',
    exchange: 'NSE',
    quote: halQuote,
    observedPeak: 5696,
  });
  assert.equal(wrongPeak.available, false);
  assert.equal(wrongPeak.pctFromPeak, null);
});

test('compute52WeekMetrics flags stale timestamps and rejects unavailable/inverted ranges cleanly', () => {
  const staleQuote = {
    symbol: 'INFY',
    exchange: 'NSE',
    lastPrice: 1850,
    fiftyTwoWeekLow: 1400,
    fiftyTwoWeekHigh: 2000,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10T10:30:00.000Z',
    delaySeconds: 7200,
    freshness: 'stale',
    quality: 'verified',
  };
  const staleRes = compute52WeekMetrics({ symbol: 'INFY', exchange: 'NSE', quote: staleQuote });
  assert.equal(staleRes.available, true);
  assert.equal(staleRes.isStale, true);
  assert.equal(staleRes.pctAbove52WLow, 32.14);
  assert.equal(staleRes.pctBelow52WHigh, -7.5);

  const invertedRange = compute52WeekMetrics({
    symbol: 'INFY',
    exchange: 'NSE',
    quote: { ...staleQuote, fiftyTwoWeekLow: 2200, fiftyTwoWeekHigh: 1800, freshness: 'fresh' },
  });
  assert.equal(invertedRange.available, false);
  assert.equal(invertedRange.high52, null);
  assert.equal(invertedRange.low52, null);
  assert.equal(invertedRange.pctBelow52WHigh, null);

  const equalBound = compute52WeekMetrics({
    symbol: 'INFY',
    exchange: 'NSE',
    quote: { ...staleQuote, lastPrice: 1500, fiftyTwoWeekLow: 1500, fiftyTwoWeekHigh: 1500, freshness: 'fresh' },
  });
  assert.equal(equalBound.available, true);
  assert.equal(equalBound.rangePositionPct, 100);
  assert.equal(equalBound.pctBelow52WHigh, 0);
  assert.equal(equalBound.pctAbove52WLow, 0);

  const unavailableRes = compute52WeekMetrics({
    symbol: 'INFY',
    exchange: 'NSE',
    quote: {
      symbol: 'INFY',
      exchange: 'NSE',
      lastPrice: null,
      source: 'UNAVAILABLE',
      freshness: 'unknown',
      quality: 'unavailable',
    },
  });
  assert.equal(unavailableRes.available, false);
  assert.equal(unavailableRes.isUnavailable, true);
  assert.equal(unavailableRes.pctFromPeak ?? null, null);
});

test('computeDayRangeMetrics & computePeakDistance calculate dynamically and validate IST timestamps', () => {
  const quote = {
    symbol: 'TCS',
    exchange: 'NSE',
    lastPrice: 4100,
    high: 4200,
    low: 4000,
    fiftyTwoWeekHigh: 4500,
    fiftyTwoWeekLow: 3600,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10T09:15:00.000Z', // 14:45 IST
    delaySeconds: 60,
    freshness: 'fresh',
    quality: 'verified',
  };

  const day = computeDayRangeMetrics({ symbol: 'TCS', exchange: 'NSE', quote });
  assert.equal(day.available, true);
  assert.equal(day.dayPositionPct, 50);
  assert.equal(day.pctFromDayLow, 2.5);
  assert.equal(day.pctFromDayHigh, -2.38);

  const peak = computePeakDistance({ symbol: 'TCS', exchange: 'NSE', quote, observedPeak: 4600 });
  assert.equal(peak.available, true);
  assert.equal(peak.pctFromPeak, -10.87);

  const missingTs = validateQuoteIntegrity({
    symbol: 'TCS',
    exchange: 'NSE',
    quote: { ...quote, sourceTimestamp: null },
  });
  assert.equal(missingTs.isStale, true);
  assert.equal(missingTs.timestampIst, null);

  const ist = formatIstTimestamp('2026-12-10T10:30:28.000Z');
  assert.match(ist, /10 Dec.*4:00/i);
  assert.match(ist, /IST$/);
});

test('unwrapCompareQuantMetrics supports both structured engine.py objects and flat metrics safely', () => {
  const structured = unwrapCompareQuantMetrics({
    return20d: { value: 0.0842, sufficient: true },
    benchmarkRelative20d: { value: { excessReturn20d: 0.0315 }, sufficient: true },
    rsi14: { value: 64.2, sufficient: true },
    volatility20d: { value: 0.241, sufficient: true },
    maxDrawdown: { value: { drawdown: -0.095 }, sufficient: true },
    betaVsNifty50: { value: 1.12, sufficient: true },
  });
  assert.deepEqual(structured, {
    ret20: 8.42,
    excess20: 3.15,
    rsi14: 64.2,
    vol20: 24.1,
    maxDrawdown: -9.5,
    beta: 1.12,
  });

  const insufficient = unwrapCompareQuantMetrics({
    rsi14: { value: null, sufficient: false },
    betaVsNifty50: { value: null, sufficient: false },
  });
  assert.equal(insufficient.rsi14, null);
  assert.equal(insufficient.beta, null);
});

test('normalizeQuote & extractYahooQuoteFields reject inverted 52W ranges and mismatched Yahoo symbols', () => {
  const badNormalized = normalizeQuote({
    symbol: 'HAL',
    lastPrice: 5475,
    fiftyTwoWeekHigh: 3000,
    fiftyTwoWeekLow: 4000,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-10 15:30:00',
  });
  assert.equal(badNormalized.fiftyTwoWeekHigh, null);
  assert.equal(badNormalized.fiftyTwoWeekLow, null);

  const mismatchYahoo = extractYahooQuoteFields(
    {
      meta: { symbol: 'TCS.NS', regularMarketPrice: 4100 },
      timestamp: [1765359000],
      indicators: { quote: [{ close: [4100] }] },
    },
    'HAL'
  );
  assert.equal(mismatchYahoo, null);
});
