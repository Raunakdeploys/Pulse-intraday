import { createId, ensureInstrument, sha256 } from '../db/database.js';
import { MarketDataProviderRegistry } from './registry.js';

export const NSE_CMMKT_MCP_URL = 'https://mcp.nseindia.in/cmmkt/mcp';
export const NSE_BHAVCOPY_MCP_URL = 'https://mcp.nseindia.in/bhavcopy/cm/mcp';
export const NSE_MCP_DOCS_URL = 'https://www.nse.in/nse-mcp';

export function getStaleThresholdSeconds() {
  const raw = Number(process.env.STALE_THRESHOLD_SECONDS || 900);
  return Number.isFinite(raw) && raw > 0 ? raw : 900;
}

/**
 * Parse NSE IST timestamps like "2026-12-09 16:00:28" or "09-Dec-2026 15:40:00" into ISO-8601 UTC.
 */
export function parseNseTimestampToIso(ts) {
  if (!ts || typeof ts !== 'string') return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;

  // ISO with Z or explicit offset
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // "2026-12-09 16:00:28" -> IST (+05:30)
  const isoSpace = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (isoSpace) {
    const d = new Date(`${isoSpace[1]}T${isoSpace[2]}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // "09-Dec-2026 15:40:00" or "09-Dec-2026 15:40" -> IST (+05:30)
  const monthNames = {
    Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
    Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
  };
  const dmy = trimmed.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})\s+(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (dmy && monthNames[dmy[2]]) {
    const sec = dmy[5] || '00';
    const d = new Date(`${dmy[3]}-${monthNames[dmy[2]]}-${dmy[1]}T${dmy[4]}:${sec}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function classifyFreshness(sourceTimestampIso, receivedAtIso, thresholdSeconds = getStaleThresholdSeconds()) {
  if (!sourceTimestampIso) {
    return { delaySeconds: null, freshness: 'unknown', thresholdSeconds };
  }
  const sourceMs = Date.parse(sourceTimestampIso);
  const receivedMs = Date.parse(receivedAtIso);
  if (Number.isNaN(sourceMs) || Number.isNaN(receivedMs)) {
    return { delaySeconds: null, freshness: 'unknown', thresholdSeconds };
  }
  const delaySeconds = Math.max(0, Math.round((receivedMs - sourceMs) / 1000));
  if (delaySeconds <= 180) {
    return { delaySeconds, freshness: 'fresh', thresholdSeconds };
  }
  if (delaySeconds <= thresholdSeconds) {
    return { delaySeconds, freshness: 'delayed', thresholdSeconds };
  }
  return { delaySeconds, freshness: 'stale', thresholdSeconds };
}

export function normalizeQuote({
  symbol,
  exchange = 'NSE',
  lastPrice = null,
  previousClose = null,
  open = null,
  high = null,
  low = null,
  volume = null,
  fiftyTwoWeekHigh = null,
  fiftyTwoWeekLow = null,
  perChange30d = null,
  source,
  sourceUrl = null,
  sourceTimestamp = null,
  receivedAt = new Date().toISOString(),
  quality = 'verified',
  thresholdSeconds = getStaleThresholdSeconds(),
  isDemoFixture = false,
  notes = [],
}) {
  const isoSourceTs = parseNseTimestampToIso(sourceTimestamp) || (sourceTimestamp && !Number.isNaN(Date.parse(sourceTimestamp)) ? new Date(sourceTimestamp).toISOString() : null);
  const { delaySeconds, freshness } = classifyFreshness(isoSourceTs, receivedAt, thresholdSeconds);

  const numericPrice = typeof lastPrice === 'number' && Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : null;
  const numericPrev = typeof previousClose === 'number' && Number.isFinite(previousClose) && previousClose > 0 ? previousClose : null;
  const rawHigh52 = typeof fiftyTwoWeekHigh === 'number' && Number.isFinite(fiftyTwoWeekHigh) && fiftyTwoWeekHigh > 0 ? fiftyTwoWeekHigh : null;
  const rawLow52 = typeof fiftyTwoWeekLow === 'number' && Number.isFinite(fiftyTwoWeekLow) && fiftyTwoWeekLow > 0 ? fiftyTwoWeekLow : null;
  const valid52W = rawHigh52 !== null && rawLow52 !== null && rawHigh52 >= rawLow52;
  const change = numericPrice !== null && numericPrev !== null ? Number((numericPrice - numericPrev).toFixed(2)) : null;
  const changePct = numericPrice !== null && numericPrev !== null && numericPrev > 0
    ? Number((((numericPrice - numericPrev) / numericPrev) * 100).toFixed(2))
    : null;

  return {
    symbol: String(symbol).toUpperCase(),
    exchange: String(exchange || 'NSE').toUpperCase(),
    lastPrice: numericPrice,
    previousClose: numericPrev,
    open: typeof open === 'number' && Number.isFinite(open) && open > 0 ? open : null,
    high: typeof high === 'number' && Number.isFinite(high) && high > 0 ? high : null,
    low: typeof low === 'number' && Number.isFinite(low) && low > 0 ? low : null,
    volume: typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 ? volume : null,
    fiftyTwoWeekHigh: valid52W ? rawHigh52 : null,
    fiftyTwoWeekLow: valid52W ? rawLow52 : null,
    perChange30d: typeof perChange30d === 'number' && Number.isFinite(perChange30d) ? perChange30d : null,
    change,
    changePct,
    source,
    sourceUrl,
    sourceTimestamp: isoSourceTs,
    receivedAt,
    delaySeconds,
    staleThresholdSeconds: thresholdSeconds,
    freshness,
    quality,
    isDemoFixture: Boolean(isDemoFixture),
    notes,
  };
}

export const NSE_SYMBOL_ALIASES = {
  HDFC: { symbol: 'HDFCBANK', companyName: 'HDFC Bank Limited', sector: 'Financials', reason: 'HDFC Ltd merged into HDFC Bank (HDFCBANK)' },
  'HDFC BANK': { symbol: 'HDFCBANK', companyName: 'HDFC Bank Limited', sector: 'Financials', reason: 'Company name resolved to NSE symbol HDFCBANK' },
  INFOSYS: { symbol: 'INFY', companyName: 'Infosys Limited', sector: 'IT Services', reason: 'Company name Infosys resolved to NSE symbol INFY' },
  ZOMATO: { symbol: 'ETERNAL', companyName: 'Eternal Limited', sector: 'Consumer Tech', reason: 'Zomato Ltd renamed on NSE to ETERNAL' },
  TATAMOTORS: { symbol: 'TMCV', companyName: 'Tata Motors Commercial Vehicles / Passenger Vehicles', sector: 'Automobiles', reason: 'Tata Motors demerged on NSE into TMCV & TMPV' },
  'TATA MOTORS': { symbol: 'TMCV', companyName: 'Tata Motors Commercial Vehicles', sector: 'Automobiles', reason: 'Company name Tata Motors resolved to demerged NSE ticker TMCV' },
  SBI: { symbol: 'SBIN', companyName: 'State Bank of India', sector: 'Financials', reason: 'Abbreviation SBI resolved to SBIN' },
  'STATE BANK': { symbol: 'SBIN', companyName: 'State Bank of India', sector: 'Financials', reason: 'Company name resolved to SBIN' },
  'L&T': { symbol: 'LT', companyName: 'Larsen & Toubro Limited', sector: 'Infrastructure', reason: 'Abbreviation L&T resolved to LT' },
  LARSEN: { symbol: 'LT', companyName: 'Larsen & Toubro Limited', sector: 'Infrastructure', reason: 'Company name resolved to LT' },
  AIRTEL: { symbol: 'BHARTIARTL', companyName: 'Bharti Airtel Limited', sector: 'Telecom', reason: 'Company name Airtel resolved to BHARTIARTL' },
  'BHARTI AIRTEL': { symbol: 'BHARTIARTL', companyName: 'Bharti Airtel Limited', sector: 'Telecom', reason: 'Company name resolved to BHARTIARTL' },
  HUL: { symbol: 'HINDUNILVR', companyName: 'Hindustan Unilever Limited', sector: 'Consumer Goods', reason: 'Abbreviation HUL resolved to HINDUNILVR' },
  'HINDUSTAN UNILEVER': { symbol: 'HINDUNILVR', companyName: 'Hindustan Unilever Limited', sector: 'Consumer Goods', reason: 'Company name resolved to HINDUNILVR' },
  ICICI: { symbol: 'ICICIBANK', companyName: 'ICICI Bank Limited', sector: 'Financials', reason: 'Company name ICICI resolved to ICICIBANK' },
  'ICICI BANK': { symbol: 'ICICIBANK', companyName: 'ICICI Bank Limited', sector: 'Financials', reason: 'Company name resolved to ICICIBANK' },
  KOTAK: { symbol: 'KOTAKBANK', companyName: 'Kotak Mahindra Bank Limited', sector: 'Financials', reason: 'Company name Kotak resolved to KOTAKBANK' },
  'KOTAK BANK': { symbol: 'KOTAKBANK', companyName: 'Kotak Mahindra Bank Limited', sector: 'Financials', reason: 'Company name resolved to KOTAKBANK' },
  AXIS: { symbol: 'AXISBANK', companyName: 'Axis Bank Limited', sector: 'Financials', reason: 'Company name Axis resolved to AXISBANK' },
  'AXIS BANK': { symbol: 'AXISBANK', companyName: 'Axis Bank Limited', sector: 'Financials', reason: 'Company name resolved to AXISBANK' },
  'MARUTI SUZUKI': { symbol: 'MARUTI', companyName: 'Maruti Suzuki India Limited', sector: 'Automobiles', reason: 'Company name resolved to MARUTI' },
  'BAJAJ FINANCE': { symbol: 'BAJFINANCE', companyName: 'Bajaj Finance Limited', sector: 'Financials', reason: 'Company name resolved to BAJFINANCE' },
  'BAJAJ FINSERV': { symbol: 'BAJAJFINSV', companyName: 'Bajaj Finserv Limited', sector: 'Financials', reason: 'Company name resolved to BAJAJFINSV' },
  'BAJAJ AUTO': { symbol: 'BAJAJ-AUTO', companyName: 'Bajaj Auto Limited', sector: 'Automobiles', reason: 'Company name resolved to BAJAJ-AUTO' },
  RIL: { symbol: 'RELIANCE', companyName: 'Reliance Industries Limited', sector: 'Energy & Retail', reason: 'Abbreviation RIL resolved to RELIANCE' },
  'RELIANCE INDUSTRIES': { symbol: 'RELIANCE', companyName: 'Reliance Industries Limited', sector: 'Energy & Retail', reason: 'Company name resolved to RELIANCE' },
  'TATA CONSULTANCY': { symbol: 'TCS', companyName: 'Tata Consultancy Services Limited', sector: 'IT Services', reason: 'Company name resolved to TCS' },
  'TATA STEEL': { symbol: 'TATASTEEL', companyName: 'Tata Steel Limited', sector: 'Metals', reason: 'Company name resolved to TATASTEEL' },
  'TATA POWER': { symbol: 'TATAPOWER', companyName: 'The Tata Power Company Limited', sector: 'Utilities', reason: 'Company name resolved to TATAPOWER' },
  'TATA CONSUMER': { symbol: 'TATACONSUM', companyName: 'Tata Consumer Products Limited', sector: 'Consumer Goods', reason: 'Company name resolved to TATACONSUM' },
  'ASIAN PAINTS': { symbol: 'ASIANPAINT', companyName: 'Asian Paints Limited', sector: 'Materials', reason: 'Company name resolved to ASIANPAINT' },
  'SUN PHARMA': { symbol: 'SUNPHARMA', companyName: 'Sun Pharmaceutical Industries Limited', sector: 'Healthcare', reason: 'Company name resolved to SUNPHARMA' },
  'DR REDDY': { symbol: 'DRREDDY', companyName: "Dr. Reddy's Laboratories Limited", sector: 'Healthcare', reason: 'Company name resolved to DRREDDY' },
  NESTLE: { symbol: 'NESTLEIND', companyName: 'Nestle India Limited', sector: 'Consumer Goods', reason: 'Company name resolved to NESTLEIND' },
  ULTRATECH: { symbol: 'ULTRACEMCO', companyName: 'UltraTech Cement Limited', sector: 'Materials', reason: 'Company name resolved to ULTRACEMCO' },
  'COAL INDIA': { symbol: 'COALINDIA', companyName: 'Coal India Limited', sector: 'Energy', reason: 'Company name resolved to COALINDIA' },
  'POWER GRID': { symbol: 'POWERGRID', companyName: 'Power Grid Corporation of India Limited', sector: 'Utilities', reason: 'Company name resolved to POWERGRID' },
  'JSW STEEL': { symbol: 'JSWSTEEL', companyName: 'JSW Steel Limited', sector: 'Metals', reason: 'Company name resolved to JSWSTEEL' },
  'ADANI ENTERPRISES': { symbol: 'ADANIENT', companyName: 'Adani Enterprises Limited', sector: 'Conglomerate', reason: 'Company name resolved to ADANIENT' },
  'ADANI PORTS': { symbol: 'ADANIPORTS', companyName: 'Adani Ports and Special Economic Zone Limited', sector: 'Infrastructure', reason: 'Company name resolved to ADANIPORTS' },
  'HCL TECH': { symbol: 'HCLTECH', companyName: 'HCL Technologies Limited', sector: 'IT Services', reason: 'Company name resolved to HCLTECH' },
  'TECH MAHINDRA': { symbol: 'TECHM', companyName: 'Tech Mahindra Limited', sector: 'IT Services', reason: 'Company name resolved to TECHM' },
  'M&M': { symbol: 'M&M', companyName: 'Mahindra & Mahindra Limited', sector: 'Automobiles', reason: 'Exact NSE ticker M&M' },
  MAHINDRA: { symbol: 'M&M', companyName: 'Mahindra & Mahindra Limited', sector: 'Automobiles', reason: 'Company name resolved to M&M' },
  'EICHER MOTORS': { symbol: 'EICHERMOT', companyName: 'Eicher Motors Limited', sector: 'Automobiles', reason: 'Company name resolved to EICHERMOT' },
  'HERO MOTOCORP': { symbol: 'HEROMOTOCO', companyName: 'Hero MotoCorp Limited', sector: 'Automobiles', reason: 'Company name resolved to HEROMOTOCO' },
  'AVENUE SUPERMARTS': { symbol: 'DMART', companyName: 'Avenue Supermarts Limited', sector: 'Retail', reason: 'Company name resolved to DMART' },
  ONE97: { symbol: 'PAYTM', companyName: 'One 97 Communications Limited', sector: 'Fintech', reason: 'Company name resolved to PAYTM' },
  'JIO FINANCIAL': { symbol: 'JIOFIN', companyName: 'Jio Financial Services Limited', sector: 'Financials', reason: 'Company name resolved to JIOFIN' },
  POLICYBAZAAR: { symbol: 'POLICYBZR', companyName: 'PB Fintech Limited', sector: 'Fintech', reason: 'Brand Policybazaar resolved to POLICYBZR' },
  'HINDUSTAN AERONAUTICS': { symbol: 'HAL', companyName: 'Hindustan Aeronautics Limited', sector: 'Defence & Aerospace', reason: 'Company name resolved to HAL' },
  'BHARAT ELECTRONICS': { symbol: 'BEL', companyName: 'Bharat Electronics Limited', sector: 'Defence & Aerospace', reason: 'Company name resolved to BEL' },
  'MAZAGON DOCK': { symbol: 'MAZDOCK', companyName: 'Mazagon Dock Shipbuilders Limited', sector: 'Defence & Aerospace', reason: 'Company name resolved to MAZDOCK' },
  NIFTY: { symbol: 'NIFTY 50', companyName: 'NIFTY 50 Index', sector: 'Benchmark Index', reason: 'Resolved to NIFTY 50 benchmark index' },
  NIFTY50: { symbol: 'NIFTY 50', companyName: 'NIFTY 50 Index', sector: 'Benchmark Index', reason: 'Resolved to NIFTY 50 benchmark index' },
};

export function normalizeSymbolInput(rawInput) {
  let s = String(rawInput || '').trim().toUpperCase();
  if (!s) return '';
  s = s.replace(/^(NSE|BSE):/, '').replace(/\.(NS|BO)$/i, '').replace(/\s+/g, ' ').trim();
  return s;
}

export function resolveQuickAlias(rawInput) {
  const cleaned = normalizeSymbolInput(rawInput);
  if (!cleaned) return { symbol: '', aliasInfo: null };
  const alias = NSE_SYMBOL_ALIASES[cleaned];
  if (alias) {
    return { symbol: alias.symbol, aliasInfo: alias };
  }
  return { symbol: cleaned, aliasInfo: null };
}

class ProviderCircuitBreaker {
  constructor(name, failureThreshold = 3, resetMs = 60000) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetMs = resetMs;
    this.failures = 0;
    this.openUntil = 0;
    this.lastError = null;
  }

  isOpen(now = Date.now()) {
    if (this.failures >= this.failureThreshold && now < this.openUntil) {
      return true;
    }
    if (now >= this.openUntil && this.failures >= this.failureThreshold) {
      this.failures = 0;
      this.openUntil = 0;
    }
    return false;
  }

  recordSuccess() {
    this.failures = 0;
    this.openUntil = 0;
    this.lastError = null;
  }

  recordFailure(err) {
    this.failures += 1;
    this.lastError = err?.message || String(err);
    if (this.failures >= this.failureThreshold) {
      this.openUntil = Date.now() + this.resetMs;
    }
  }

  status() {
    const open = this.isOpen();
    return {
      provider: this.name,
      state: open ? 'circuit_open' : this.failures > 0 ? 'degraded' : 'healthy',
      failures: this.failures,
      openUntil: open ? new Date(this.openUntil).toISOString() : null,
      lastError: this.lastError,
    };
  }
}

export const IST_OFFSET_MS = 19800 * 1000;

export function toIstDateString(tsInput) {
  if (!tsInput) return null;
  let ms = null;
  if (typeof tsInput === 'number' && Number.isFinite(tsInput)) {
    ms = tsInput < 1e12 ? tsInput * 1000 : tsInput;
  } else if (tsInput instanceof Date) {
    ms = tsInput.getTime();
  } else {
    const parsedIso = parseNseTimestampToIso(String(tsInput));
    ms = parsedIso ? Date.parse(parsedIso) : Date.parse(String(tsInput));
  }
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Extract accurate quote metrics from a Yahoo Finance v8 chart response.
 * CRITICAL: Yahoo's `meta.chartPreviousClose` is the close BEFORE the requested chart range
 * (e.g., 5 trading days ago on `?range=5d`), NOT yesterday's prior-session close!
 * Always compute `previousClose` from the last completed bar strictly before the latest bar's IST session.
 */
export function extractYahooQuoteFields(chartResult, expectedSymbol = null) {
  const meta = chartResult?.meta;
  if (!meta || typeof meta.regularMarketPrice !== 'number' || !Number.isFinite(meta.regularMarketPrice) || meta.regularMarketPrice <= 0) {
    return null;
  }
  if (expectedSymbol && meta.symbol) {
    const cleanExpected = String(expectedSymbol).trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
    const cleanMetaSym = String(meta.symbol).trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
    if (cleanExpected && cleanMetaSym && cleanExpected !== cleanMetaSym) {
      return null;
    }
  }

  const timestamps = chartResult?.timestamp || [];
  const q = chartResult?.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = q.close?.[i];
    if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
    const dateIst = toIstDateString(timestamps[i]);
    if (!dateIst) continue;
    bars.push({
      date: dateIst,
      open: typeof q.open?.[i] === 'number' && Number.isFinite(q.open[i]) ? q.open[i] : c,
      high: typeof q.high?.[i] === 'number' && Number.isFinite(q.high[i]) ? q.high[i] : c,
      low: typeof q.low?.[i] === 'number' && Number.isFinite(q.low[i]) ? q.low[i] : c,
      close: c,
      volume: typeof q.volume?.[i] === 'number' && Number.isFinite(q.volume[i]) ? q.volume[i] : 0,
    });
  }

  // Deduplicate by date preserving chronological order
  const dedupMap = new Map();
  for (const b of bars) dedupMap.set(b.date, b);
  const sortedBars = Array.from(dedupMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const sessionDateIst = meta.regularMarketTime
    ? toIstDateString(meta.regularMarketTime)
    : sortedBars[sortedBars.length - 1]?.date || null;

  let computedPrevClose =
    typeof meta.previousClose === 'number' && Number.isFinite(meta.previousClose) && meta.previousClose > 0
      ? meta.previousClose
      : null;

  if (computedPrevClose === null && sortedBars.length >= 2) {
    const priorBars = sessionDateIst
      ? sortedBars.filter((b) => b.date < sessionDateIst)
      : sortedBars.slice(0, -1);
    const priorBar = priorBars.length > 0 ? priorBars[priorBars.length - 1] : sortedBars[sortedBars.length - 2];
    if (priorBar && Number.isFinite(priorBar.close) && priorBar.close > 0) {
      computedPrevClose = Number(priorBar.close.toFixed(2));
    }
  }
  if (computedPrevClose === null && typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0) {
    computedPrevClose = meta.chartPreviousClose;
  }

  const latestBar =
    (sessionDateIst && sortedBars.find((b) => b.date === sessionDateIst)) ||
    sortedBars[sortedBars.length - 1] ||
    null;

  return {
    lastPrice: Number(meta.regularMarketPrice.toFixed(2)),
    previousClose: computedPrevClose,
    open:
      typeof meta.regularMarketOpen === 'number' && Number.isFinite(meta.regularMarketOpen)
        ? Number(meta.regularMarketOpen.toFixed(2))
        : latestBar
          ? Number(latestBar.open.toFixed(2))
          : null,
    high:
      typeof meta.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh)
        ? Number(meta.regularMarketDayHigh.toFixed(2))
        : latestBar
          ? Number(latestBar.high.toFixed(2))
          : null,
    low:
      typeof meta.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow)
        ? Number(meta.regularMarketDayLow.toFixed(2))
        : latestBar
          ? Number(latestBar.low.toFixed(2))
          : null,
    volume:
      typeof meta.regularMarketVolume === 'number' && Number.isFinite(meta.regularMarketVolume)
        ? Math.round(meta.regularMarketVolume)
        : latestBar
          ? Math.round(latestBar.volume)
          : null,
    fiftyTwoWeekHigh:
      typeof meta.fiftyTwoWeekHigh === 'number' && Number.isFinite(meta.fiftyTwoWeekHigh)
        ? Number(meta.fiftyTwoWeekHigh.toFixed(2))
        : null,
    fiftyTwoWeekLow:
      typeof meta.fiftyTwoWeekLow === 'number' && Number.isFinite(meta.fiftyTwoWeekLow)
        ? Number(meta.fiftyTwoWeekLow.toFixed(2))
        : null,
    sourceTimestamp: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    sessionDateIst,
  };
}

/**
 * Stitches today's live/latest session quote onto historical EOD bars before running analytics
 * so 1D returns, RSI-14, SMA-20, ATR-14, and Support/Resistance match live spot prices
 * even before post-market Bhavcopy (~6:30 PM IST) is published.
 */
export function reconcileBarsWithQuote(bars = [], quote = null) {
  const cleanBars = (Array.isArray(bars) ? bars : [])
    .filter((b) => b?.date && Number.isFinite(Number(b.close)) && Number(b.close) > 0)
    .map((b) => ({
      date: String(b.date).slice(0, 10),
      open: Number(b.open) || Number(b.close),
      high: Number(b.high) || Number(b.close),
      low: Number(b.low) || Number(b.close),
      close: Number(b.close),
      prevClose: b.prevClose != null && Number.isFinite(Number(b.prevClose)) ? Number(b.prevClose) : null,
      volume: Number(b.volume) || 0,
      turnover: b.turnover != null && Number.isFinite(Number(b.turnover)) ? Number(b.turnover) : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const lastPrice = typeof quote?.lastPrice === 'number' && Number.isFinite(quote.lastPrice) && quote.lastPrice > 0
    ? Number(quote.lastPrice)
    : null;
  if (!lastPrice || quote?.isDemoFixture) {
    return { bars: cleanBars, stitchedLiveSession: false, sessionDate: cleanBars[cleanBars.length - 1]?.date || null };
  }

  const sessionDate = toIstDateString(quote.sourceTimestamp || quote.receivedAt || new Date().toISOString());
  if (!sessionDate) {
    return { bars: cleanBars, stitchedLiveSession: false, sessionDate: cleanBars[cleanBars.length - 1]?.date || null };
  }

  const lastBar = cleanBars[cleanBars.length - 1] || null;
  const qOpen = typeof quote.open === 'number' && quote.open > 0 ? quote.open : lastPrice;
  const qHigh = Math.max(lastPrice, qOpen, typeof quote.high === 'number' && quote.high > 0 ? quote.high : lastPrice);
  const qLow = Math.min(lastPrice, qOpen, typeof quote.low === 'number' && quote.low > 0 ? quote.low : lastPrice);
  const qVol = typeof quote.volume === 'number' && quote.volume >= 0 ? quote.volume : 0;

  if (!lastBar || sessionDate > lastBar.date) {
    // Also sanity-check previousClose gap when appending
    cleanBars.push({
      date: sessionDate,
      open: Number(qOpen.toFixed(2)),
      high: Number(qHigh.toFixed(2)),
      low: Number(qLow.toFixed(2)),
      close: Number(lastPrice.toFixed(2)),
      prevClose: typeof quote.previousClose === 'number' && quote.previousClose > 0 ? quote.previousClose : lastBar?.close ?? null,
      volume: Math.round(qVol),
      turnover: null,
      isLiveSessionBar: true,
    });
    return { bars: cleanBars, stitchedLiveSession: true, sessionDate };
  }

  if (sessionDate === lastBar.date) {
    // Update today's existing bar only with fresher/more complete live quote fields
    lastBar.close = Number(lastPrice.toFixed(2));
    lastBar.high = Number(Math.max(lastBar.high, qHigh).toFixed(2));
    lastBar.low = Number(Math.min(lastBar.low, qLow).toFixed(2));
    if (qVol > lastBar.volume) lastBar.volume = Math.round(qVol);
    return { bars: cleanBars, stitchedLiveSession: true, sessionDate };
  }

  return { bars: cleanBars, stitchedLiveSession: false, sessionDate: lastBar.date };
}

function roundFund(val, digits = 2) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  const f = 10 ** digits;
  return Math.round(Number(val) * f) / f;
}

export function normalizeYahooQuoteSummaryFundamentals(symbol, quoteSummaryResult = {}) {
  const sd = quoteSummaryResult?.summaryDetail || {};
  const ks = quoteSummaryResult?.defaultKeyStatistics || {};
  const fd = quoteSummaryResult?.financialData || {};
  const ap = quoteSummaryResult?.assetProfile || {};
  const isq = quoteSummaryResult?.incomeStatementHistoryQuarterly?.incomeStatementHistory || [];
  const cfq = quoteSummaryResult?.cashflowStatementHistoryQuarterly?.cashflowStatements || [];

  const rawNum = (obj) => {
    const v = obj && typeof obj === 'object' ? obj.raw : obj;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };

  const trailingPe = roundFund(rawNum(sd.trailingPE), 2);
  const forwardPe = roundFund(rawNum(sd.forwardPE) ?? rawNum(ks.forwardPE), 2);
  const pbRatio = roundFund(rawNum(ks.priceToBook), 2);
  const eps = roundFund(rawNum(ks.trailingEps), 2);
  const forwardEps = roundFund(rawNum(ks.forwardEps), 2);
  const roe = rawNum(fd.returnOnEquity) !== null ? roundFund(rawNum(fd.returnOnEquity) * 100, 2) : null;
  const roa = rawNum(fd.returnOnAssets) !== null ? roundFund(rawNum(fd.returnOnAssets) * 100, 2) : null;
  // IMPORTANT: Yahoo financialData.debtToEquity is expressed as percentage (e.g. 44.32 = 0.443x D/E)
  const debtToEquity = rawNum(fd.debtToEquity) !== null ? roundFund(rawNum(fd.debtToEquity) / 100, 3) : null;
  const operatingMarginPct = rawNum(fd.operatingMargins) !== null ? roundFund(rawNum(fd.operatingMargins) * 100, 2) : null;
  const netMarginPct = rawNum(fd.profitMargins) !== null ? roundFund(rawNum(fd.profitMargins) * 100, 2) : null;
  const revenueGrowthPct = rawNum(fd.revenueGrowth) !== null ? roundFund(rawNum(fd.revenueGrowth) * 100, 2) : null;
  const earningsGrowthPct = rawNum(fd.earningsGrowth) !== null ? roundFund(rawNum(fd.earningsGrowth) * 100, 2) : null;
  const dividendYieldPct = rawNum(sd.dividendYield) !== null ? roundFund(rawNum(sd.dividendYield) * 100, 2) : null;
  const marketCap = rawNum(sd.marketCap);
  const revenue = rawNum(fd.totalRevenue);

  const quarterlyStatements = isq
    .map((q) => {
      const endEpoch = rawNum(q.endDate);
      const asOfDate = endEpoch ? toIstDateString(endEpoch) : null;
      const qRev = rawNum(q.totalRevenue);
      const qNet = rawNum(q.netIncome);
      const qOp = rawNum(q.operatingIncome);
      if (!asOfDate || (qRev === null && qNet === null)) return null;
      const month = Number(asOfDate.slice(5, 7));
      const year = Number(asOfDate.slice(0, 4));
      // Indian Fiscal Year Apr-Mar: Q1=Jun, Q2=Sep, Q3=Dec, Q4=Mar
      const fyYear = month >= 4 ? year + 1 : year;
      const qNum = month >= 4 && month <= 6 ? 1 : month >= 7 && month <= 9 ? 2 : month >= 10 && month <= 12 ? 3 : 4;
      return {
        asOfDate,
        fiscalPeriod: `FY${fyYear}_Q${qNum}`,
        periodType: 'QUARTERLY',
        revenue: qRev,
        netProfit: qNet,
        operatingIncome: qOp,
        operatingMarginPct: qRev && qOp ? roundFund((qOp / qRev) * 100, 2) : null,
        netMarginPct: qRev && qNet ? roundFund((qNet / qRev) * 100, 2) : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));

  const ttmNetFromQuarters =
    quarterlyStatements.length >= 4 && quarterlyStatements.slice(-4).every((q) => q.netProfit !== null)
      ? quarterlyStatements.slice(-4).reduce((sum, q) => sum + q.netProfit, 0)
      : null;
  const netProfit =
    ttmNetFromQuarters ??
    rawNum(ks.netIncomeToCommon) ??
    (revenue !== null && netMarginPct !== null ? Math.round((revenue * netMarginPct) / 100) : null);

  const operatingCashFlow =
    rawNum(fd.operatingCashflow) ??
    (cfq.length >= 4 && cfq.slice(-4).every((c) => rawNum(c.totalCashFromOperatingActivities) !== null)
      ? cfq.slice(-4).reduce((sum, c) => sum + rawNum(c.totalCashFromOperatingActivities), 0)
      : null);
  const freeCashFlow = rawNum(fd.freeCashflow);

  const latestQuarter = quarterlyStatements[quarterlyStatements.length - 1] || null;
  const asOfDate = latestQuarter?.asOfDate || toIstDateString(Date.now());

  const hasAny = [
    revenue,
    netProfit,
    eps,
    trailingPe,
    pbRatio,
    roe,
    roa,
    debtToEquity,
    operatingMarginPct,
    netMarginPct,
    operatingCashFlow,
    freeCashFlow,
  ].some((v) => v !== null);

  if (!hasAny) return null;

  return {
    symbol: String(symbol).toUpperCase(),
    fiscalPeriod: latestQuarter ? `${latestQuarter.fiscalPeriod}_TTM` : `TTM_${asOfDate.slice(0, 7)}`,
    periodType: 'TTM',
    asOfDate,
    source: 'YAHOO_FINANCE_FUNDAMENTALS',
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}.NS/financials`,
    revenue,
    netProfit,
    eps,
    forwardEps,
    peRatio: trailingPe,
    forwardPe,
    pbRatio,
    roe,
    roa,
    roce: null,
    debtToEquity,
    dividendYieldPct,
    marketCap,
    revenueGrowthPct,
    earningsGrowthPct,
    analystTargetMean: roundFund(rawNum(fd.targetMeanPrice), 2),
    analystOpinionsCount: rawNum(fd.numberOfAnalystOpinions),
    analystConsensusKey: fd.recommendationKey ? String(fd.recommendationKey).replace(/_/g, ' ') : null,
    sector: ap.sector || null,
    industry: ap.industry || null,
    profitMargins: {
      operatingMarginPct,
      netMarginPct,
    },
    cashFlow: {
      operatingCashFlow,
      freeCashFlow,
    },
    quarterlyStatements: quarterlyStatements.slice(-4),
  };
}

export class MarketDataAdapter extends MarketDataProviderRegistry {
  constructor(options = {}) {
    super(options);
    if (!options.policy && !options.providers) {
      this.fetch = options.fetchImpl || globalThis.fetch;
      this.timeoutMs = options.timeoutMs || (process.env.VERCEL ? 2500 : 4000);
      this.mcpTimeoutMs = options.timeoutMs || (process.env.VERCEL ? 2000 : 3200);
      this.staleThresholdSeconds = options.staleThresholdSeconds || getStaleThresholdSeconds();
      this.cache = new Map();
      this.yahooCrumb = null;
      const mcpThreshold = process.env.VERCEL ? 2 : 3;
      this.breakers = {
        nse_cmmkt: new ProviderCircuitBreaker('NSE_CM_MCP', mcpThreshold, 120000),
        nse_bhavcopy: new ProviderCircuitBreaker('NSE_BHAVCOPY_MCP', mcpThreshold, 120000),
        yahoo_fallback: new ProviderCircuitBreaker('YAHOO_FINANCE_FALLBACK', 4, 45000),
      };
    }
  }

  getHealthStatus() {
    if (this.providers && typeof super.getHealthStatus === 'function') {
      return super.getHealthStatus();
    }
    return Object.values(this.breakers).map((b) => b.status());
  }

  async _fetchWithTimeoutAndRetry(url, options = {}, retries = 1, customTimeoutMs = null) {
    let lastErr;
    const effectiveTimeout = customTimeoutMs ?? this.timeoutMs;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), effectiveTimeout);
      try {
        const res = await this.fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from ${url}`);
        }
        return res;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  async _getYahooCrumb() {
    if (this.yahooCrumb && Date.now() - this.yahooCrumb.at < 25 * 60 * 1000) {
      return this.yahooCrumb;
    }
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 3500));
    try {
      const cookieRes = await this.fetch('https://fc.yahoo.com', {
        headers: { 'User-Agent': ua },
        redirect: 'manual',
        signal: controller.signal,
      });
      const rawCookies =
        typeof cookieRes.headers?.getSetCookie === 'function'
          ? cookieRes.headers.getSetCookie()
          : [cookieRes.headers?.get?.('set-cookie')].filter(Boolean);
      const cookieHeader = rawCookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
      if (!cookieHeader) {
        throw new Error('Yahoo cookie missing');
      }
      const crumbRes = await this.fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
        headers: { 'User-Agent': ua, Cookie: cookieHeader },
        signal: controller.signal,
      });
      if (!crumbRes.ok) {
        throw new Error(`Yahoo crumb HTTP ${crumbRes.status}`);
      }
      const crumb = (await crumbRes.text()).trim();
      if (!crumb || crumb.startsWith('{') || crumb.startsWith('<')) {
        throw new Error('Invalid Yahoo crumb response');
      }
      this.yahooCrumb = { crumb, cookie: cookieHeader, at: Date.now() };
      return this.yahooCrumb;
    } finally {
      clearTimeout(timer);
    }
  }

  async callMcpTool(endpoint, toolName, args, breakerKey) {
    const breaker = this.breakers[breakerKey];
    if (breaker.isOpen()) {
      throw new Error(`${breaker.name} circuit breaker is open until ${new Date(breaker.openUntil).toISOString()}`);
    }
    try {
      // Fail-fast on MCP endpoints (0 retries) so blocked/offline datacenter IPs fall back cleanly
      const res = await this._fetchWithTimeoutAndRetry(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: Date.now(),
            method: 'tools/call',
            params: { name: toolName, arguments: args },
          }),
        },
        0,
        this.mcpTimeoutMs
      );
      const rpc = await res.json();
      if (rpc?.error) {
        throw new Error(`MCP error: ${rpc.error.message || JSON.stringify(rpc.error)}`);
      }
      if (rpc?.result?.isError) {
        const msg = rpc.result?.content?.[0]?.text || 'MCP tool returned error';
        throw new Error(msg);
      }
      const text = rpc?.result?.content?.[0]?.text;
      if (!text) {
        throw new Error('Malformed MCP response: missing content text');
      }
      const parsed = JSON.parse(text);
      breaker.recordSuccess();
      return parsed;
    } catch (err) {
      breaker.recordFailure(err);
      throw err;
    }
  }

  async resolveSymbol(db, rawInput) {
    const cleaned = normalizeSymbolInput(rawInput);
    if (!cleaned) {
      return { input: rawInput, resolvedSymbol: '', companyName: null, sector: null, matchedVia: null, resolutionNote: null };
    }

    const alias = NSE_SYMBOL_ALIASES[cleaned];
    if (alias) {
      return {
        input: rawInput,
        resolvedSymbol: alias.symbol,
        companyName: alias.companyName,
        sector: alias.sector,
        matchedVia: 'alias',
        resolutionNote: cleaned !== alias.symbol ? `Resolved "${cleaned}" -> ${alias.symbol} (${alias.reason}).` : null,
      };
    }

    if (db) {
      const exactRow = db.prepare('SELECT * FROM instruments WHERE symbol = ? AND active = 1').get(cleaned);
      if (exactRow) {
        return {
          input: rawInput,
          resolvedSymbol: exactRow.symbol,
          companyName: exactRow.company_name,
          sector: exactRow.sector,
          matchedVia: 'sqlite_exact',
          resolutionNote: null,
        };
      }
      const nameRow = db
        .prepare('SELECT * FROM instruments WHERE active = 1 AND UPPER(company_name) LIKE ? ORDER BY LENGTH(company_name) ASC LIMIT 1')
        .get(`%${cleaned}%`);
      if (nameRow) {
        return {
          input: rawInput,
          resolvedSymbol: nameRow.symbol,
          companyName: nameRow.company_name,
          sector: nameRow.sector,
          matchedVia: 'sqlite_name',
          resolutionNote: cleaned !== nameRow.symbol ? `Matched company name "${cleaned}" -> ${nameRow.symbol} (${nameRow.company_name}).` : null,
        };
      }
    }

    // Remote search: NSE Bhavcopy MCP symbol lookup (prefer active 2025/2026 stocks)
    try {
      const raw = await this.callMcpTool(NSE_BHAVCOPY_MCP_URL, 'search_symbols', { query: cleaned }, 'nse_bhavcopy');
      const matches = raw?.matches || raw?.results || raw?.symbols || [];
      if (matches.length > 0) {
        const sorted = [...matches].sort((a, b) => String(b.last_date || '').localeCompare(String(a.last_date || '')));
        const exactRemote = sorted.find((m) => String(m.symbol || m.SYMBOL || m).toUpperCase() === cleaned);
        const picked = exactRemote || sorted[0];
        const sym = String(picked.symbol || picked.SYMBOL || picked).toUpperCase().trim();
        if (sym && /^[A-Z0-9&-]{1,20}$/.test(sym)) {
          return {
            input: rawInput,
            resolvedSymbol: sym,
            companyName: picked.companyName || picked.name || `${sym} (NSE Equity)`,
            sector: picked.sector || 'NSE Listed Equity',
            matchedVia: 'nse_bhavcopy_search',
            resolutionNote: cleaned !== sym ? `Resolved "${cleaned}" -> ${sym} via NSE Bhavcopy directory.` : null,
          };
        }
      }
    } catch {
      // Fall through to Yahoo Search
    }

    // Yahoo Finance equity search filtered strictly to .NS equities
    try {
      const yfSearchUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(cleaned)}&quotesCount=8&newsCount=0`;
      const res = await this._fetchWithTimeoutAndRetry(yfSearchUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
      });
      const data = await res.json();
      const nsMatch = (data?.quotes || []).find(
        (q) => q?.quoteType === 'EQUITY' && typeof q?.symbol === 'string' && q.symbol.endsWith('.NS')
      );
      if (nsMatch) {
        const sym = nsMatch.symbol.replace(/\.NS$/i, '').toUpperCase();
        if (/^[A-Z0-9&-]{1,20}$/.test(sym)) {
          return {
            input: rawInput,
            resolvedSymbol: sym,
            companyName: nsMatch.longname || nsMatch.shortname || `${sym} (NSE Equity)`,
            sector: nsMatch.sectorDisp || nsMatch.industryDisp || 'NSE Listed Equity',
            matchedVia: 'yahoo_ns_search',
            resolutionNote: cleaned !== sym ? `Resolved "${cleaned}" -> ${sym} (${nsMatch.longname || nsMatch.shortname || sym}).` : null,
          };
        }
      }
    } catch {
      // Return literal cleaned input cleanly if valid ticker pattern
    }

    return {
      input: rawInput,
      resolvedSymbol: cleaned,
      companyName: null,
      sector: null,
      matchedVia: null,
      resolutionNote: null,
    };
  }

  async getQuote(symbol, { allowFixture = false } = {}) {
    const { symbol: resolvedSym, aliasInfo } = resolveQuickAlias(symbol);
    const cleanSymbol = resolvedSym || String(symbol || '').trim().toUpperCase();
    const cacheKey = `quote:${cleanSymbol}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();
    const extraNotes = aliasInfo ? [`Resolved input "${normalizeSymbolInput(symbol)}" to ${cleanSymbol} (${aliasInfo.reason}).`] : [];

    // 1. Primary: Official NSE CM Market Live MCP (exact single-stock quote first, equity list fallback)
    try {
      let match = null;
      let raw = null;
      try {
        const single = await this.callMcpTool(
          NSE_CMMKT_MCP_URL,
          'cm_get_stock_quote',
          { symbol: cleanSymbol },
          'nse_cmmkt'
        );
        const candidate = single?.quote || single?.stock || single?.data || single;
        const candidateSym = candidate?.symbol ? String(candidate.symbol).trim().toUpperCase() : null;
        if (
          candidate &&
          typeof candidate.lastTradedPrice === 'number' &&
          Number.isFinite(candidate.lastTradedPrice) &&
          candidate.lastTradedPrice > 0 &&
          (!candidateSym || candidateSym === cleanSymbol)
        ) {
          match = candidate;
          raw = single;
        }
      } catch {
        // Fallback to list query below
      }

      if (!match) {
        raw = await this.callMcpTool(
          NSE_CMMKT_MCP_URL,
          'cm_get_equity_stocks',
          { limit: 15, symbolFilter: cleanSymbol },
          'nse_cmmkt'
        );
        match = (raw?.stocks || []).find((s) => String(s.symbol).toUpperCase() === cleanSymbol) || null;
      }

      if (match && typeof match.lastTradedPrice === 'number') {
        const normalized = normalizeQuote({
          symbol: cleanSymbol,
          exchange: 'NSE',
          lastPrice: match.lastTradedPrice,
          previousClose: match.preClosePrice ?? match.previousClose ?? null,
          open: match.openPrice ?? match.open ?? null,
          high: match.highPrice ?? match.dayHigh ?? match.high ?? null,
          low: match.lowPrice ?? match.dayLow ?? match.low ?? null,
          volume: match.volume ?? match.totalTradedVolume ?? null,
          fiftyTwoWeekHigh: match.fiftyTwoWeekHigh ?? match.yearHigh ?? null,
          fiftyTwoWeekLow: match.fiftyTwoWeekLow ?? match.yearLow ?? null,
          perChange30d: match.perChange30d ?? null,
          source: 'NSE_MARKET_DATA_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          sourceTimestamp: match.latestTimestamp || raw?.updatedAt || null,
          receivedAt,
          quality: 'verified',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: [...extraNotes, 'Official NSE CM Market Live MCP (~1–3 min delayed during market hours; EOD timestamp after close).'],
        });
        const result = { normalized, rawPayload: raw, providerError: null };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (nseErr) {
      var nseErrorMsg = nseErr.message;
    }

    // 2. Fallback: Yahoo Finance chart endpoint (query1 + query2 mirrors) with accurate IST prior-session close
    try {
      const breaker = this.breakers.yahoo_fallback;
      if (!breaker.isOpen()) {
        const yahooUrls = [
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}.NS?range=10d&interval=1d`,
          `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}.NS?range=10d&interval=1d`,
        ];
        let raw = null;
        let lastYfErr = null;
        for (const yfUrl of yahooUrls) {
          try {
            const res = await this._fetchWithTimeoutAndRetry(yfUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
            });
            raw = await res.json();
            if (raw?.chart?.result?.[0]?.meta?.regularMarketPrice) break;
          } catch (e) {
            lastYfErr = e;
          }
        }
        const extracted = extractYahooQuoteFields(raw?.chart?.result?.[0], cleanSymbol);
        if (!extracted) {
          throw lastYfErr || new Error(`Malformed or symbol-mismatched Yahoo Finance response for ${cleanSymbol}`);
        }
        breaker.recordSuccess();
        const normalized = normalizeQuote({
          symbol: cleanSymbol,
          exchange: 'NSE',
          lastPrice: extracted.lastPrice,
          previousClose: extracted.previousClose,
          open: extracted.open,
          high: extracted.high,
          low: extracted.low,
          volume: extracted.volume,
          fiftyTwoWeekHigh: extracted.fiftyTwoWeekHigh,
          fiftyTwoWeekLow: extracted.fiftyTwoWeekLow,
          source: 'YAHOO_FINANCE_FALLBACK',
          sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(cleanSymbol)}.NS`,
          sourceTimestamp: extracted.sourceTimestamp,
          receivedAt,
          quality: 'partial',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: [
            ...extraNotes,
            `Secondary reference fallback used${nseErrorMsg ? ` (NSE MCP error: ${nseErrorMsg})` : ''}. Delayed/reference data only.`,
          ],
        });
        const result = { normalized, rawPayload: raw, providerError: nseErrorMsg || null };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (yfErr) {
      this.breakers.yahoo_fallback.recordFailure(yfErr);
      var yfErrorMsg = yfErr.message;
    }

    // 3. Tier-3 Fallback: Official NSE Bhavcopy MCP latest closing bar (verified EOD exchange price for all listed NSE equities)
    try {
      const bhav = await this.callMcpTool(
        NSE_BHAVCOPY_MCP_URL,
        'get_stock_history',
        { symbol: cleanSymbol, months: 1, endDate: 'today' },
        'nse_bhavcopy'
      );
      const rows = (bhav?.data || [])
        .map((row) => ({
          date: row.date,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          prevClose: row.prevClose !== undefined ? Number(row.prevClose) : null,
          volume: row.volume !== undefined ? Number(row.volume) : null,
        }))
        .filter((r) => r.date && Number.isFinite(r.close) && r.close > 0)
        .sort((a, b) => a.date.localeCompare(b.date));

      const latest = rows[rows.length - 1];
      if (latest) {
        const normalized = normalizeQuote({
          symbol: cleanSymbol,
          exchange: 'NSE',
          lastPrice: latest.close,
          previousClose: latest.prevClose ?? (rows.length >= 2 ? rows[rows.length - 2].close : null),
          open: latest.open,
          high: latest.high,
          low: latest.low,
          volume: latest.volume,
          source: 'NSE_BHAVCOPY_EOD_FALLBACK',
          sourceUrl: NSE_MCP_DOCS_URL,
          sourceTimestamp: `${latest.date} 15:30:00`,
          receivedAt,
          quality: 'partial',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: [
            ...extraNotes,
            `Official NSE Bhavcopy EOD close (${latest.date}) used because live CM/Yahoo feed was unavailable for ${cleanSymbol}.`,
          ],
        });
        const result = { normalized, rawPayload: latest, providerError: nseErrorMsg || yfErrorMsg || null };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (bhavErr) {
      var bhavErrorMsg = bhavErr.message;
    }

    // 4. Explicit labelled demo fixture ONLY if explicitly requested
    if (allowFixture) {
      const fixture = buildDemoQuoteFixture(cleanSymbol, receivedAt, this.staleThresholdSeconds, nseErrorMsg, yfErrorMsg);
      return fixture;
    }

    throw new Error(
      `Market data unavailable for ${cleanSymbol}. NSE CM: ${nseErrorMsg || 'unavailable'}. Yahoo: ${yfErrorMsg || 'unavailable'}. Bhavcopy: ${bhavErrorMsg || 'no bars'}.`
    );
  }

  async getBenchmarkQuote() {
    const cacheKey = 'quote:NIFTY50';
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();
    let nseErr = null;
    try {
      // Primary: cm_get_index_quote returns exact NIFTY 50 snapshot (unlike cm_get_live_indices which truncates at 18 indices!)
      let nifty = null;
      let raw = null;
      try {
        raw = await this.callMcpTool(
          NSE_CMMKT_MCP_URL,
          'cm_get_index_quote',
          { indexName: 'NIFTY 50' },
          'nse_cmmkt'
        );
        const candidate = raw?.index || raw?.quote || raw?.data || raw;
        if (candidate && typeof (candidate.last ?? candidate.lastPrice ?? candidate.lastTradedPrice) === 'number') {
          nifty = candidate;
        }
      } catch {
        raw = await this.callMcpTool(
          NSE_CMMKT_MCP_URL,
          'cm_get_live_indices',
          { group: 'broad', nameFilter: 'NIFTY 50' },
          'nse_cmmkt'
        );
        nifty = (raw?.indices?.broad || []).find(
          (idx) => String(idx.indexName).trim().toUpperCase() === 'NIFTY 50'
        ) || null;
      }

      const lastVal = nifty ? (nifty.last ?? nifty.lastPrice ?? nifty.lastTradedPrice) : null;
      if (nifty && typeof lastVal === 'number') {
        const normalized = normalizeQuote({
          symbol: 'NIFTY 50',
          exchange: 'NSE',
          lastPrice: lastVal,
          previousClose: nifty.previousClose ?? nifty.preClosePrice ?? null,
          open: nifty.open ?? nifty.openPrice ?? null,
          high: nifty.high ?? nifty.highPrice ?? null,
          low: nifty.low ?? nifty.lowPrice ?? null,
          volume: null,
          fiftyTwoWeekHigh: nifty.yearHigh ?? nifty.fiftyTwoWeekHigh ?? null,
          fiftyTwoWeekLow: nifty.yearLow ?? nifty.fiftyTwoWeekLow ?? null,
          source: 'NSE_MARKET_DATA_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          sourceTimestamp: nifty.timeVal || raw?.nseTimestamp || raw?.updatedAt || null,
          receivedAt,
          quality: 'verified',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: ['Official NSE NIFTY 50 benchmark snapshot via NSE CM Market Live MCP.'],
        });
        const result = { normalized, rawPayload: nifty };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (err) {
      nseErr = err.message;
    }

    // Fallback to Yahoo ^NSEI (query1 + query2) using accurate prior-session close extraction
    let raw = null;
    let lastErr = null;
    for (const yfUrl of [
      'https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=10d&interval=1d',
      'https://query2.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=10d&interval=1d',
    ]) {
      try {
        const res = await this._fetchWithTimeoutAndRetry(yfUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
        });
        raw = await res.json();
        if (raw?.chart?.result?.[0]?.meta?.regularMarketPrice) break;
      } catch (e) {
        lastErr = e;
      }
    }
    const extracted = extractYahooQuoteFields(raw?.chart?.result?.[0]);
    if (!extracted) {
      throw new Error(`Benchmark NIFTY 50 unavailable (${nseErr || lastErr?.message || 'Yahoo error'})`);
    }
    const normalized = normalizeQuote({
      symbol: 'NIFTY 50',
      exchange: 'NSE',
      lastPrice: extracted.lastPrice,
      previousClose: extracted.previousClose,
      open: extracted.open,
      high: extracted.high,
      low: extracted.low,
      fiftyTwoWeekHigh: extracted.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: extracted.fiftyTwoWeekLow,
      source: 'YAHOO_FINANCE_FALLBACK',
      sourceUrl: 'https://finance.yahoo.com/quote/%5ENSEI',
      sourceTimestamp: extracted.sourceTimestamp,
      receivedAt,
      quality: 'partial',
      thresholdSeconds: this.staleThresholdSeconds,
      notes: [`Yahoo Finance ^NSEI fallback used${nseErr ? ` (${nseErr})` : ''}`],
    });
    const result = { normalized, rawPayload: raw };
    this.cache.set(cacheKey, { at: Date.now(), value: result });
    return result;
  }

  async getHistory(symbol, months = 3) {
    const { symbol: resolvedSym } = resolveQuickAlias(symbol);
    const cleanSymbol = resolvedSym || String(symbol || '').trim().toUpperCase();
    const cacheKey = `history:${cleanSymbol}:${months}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 300000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();

    try {
      const isIndex = cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50';
      const raw = isIndex
        ? await this.callMcpTool(
            NSE_BHAVCOPY_MCP_URL,
            'get_index_history',
            { indexName: 'Nifty 50', months, endDate: 'today' },
            'nse_bhavcopy'
          )
        : await this.callMcpTool(
            NSE_BHAVCOPY_MCP_URL,
            'get_stock_history',
            { symbol: cleanSymbol, months, endDate: 'today' },
            'nse_bhavcopy'
          );

      const rows = (raw?.data || [])
        .map((row) => ({
          date: row.date,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          prevClose: row.prevClose !== undefined ? Number(row.prevClose) : null,
          volume: row.volume !== undefined ? Number(row.volume) : 0,
        }))
        .filter((r) => r.date && Number.isFinite(r.close) && r.close > 0)
        .sort((a, b) => a.date.localeCompare(b.date));

      if (rows.length > 0) {
        const result = {
          symbol: isIndex ? 'NIFTY 50' : cleanSymbol,
          source: 'NSE_BHAVCOPY_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          receivedAt,
          adjustedForCorporateActions: false,
          limitation: 'NSE Bhavcopy prices are unadjusted exchange closing prices; corporate actions are retrieved separately.',
          bars: rows,
          rawSummary: raw.summary || null,
        };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (nseErr) {
      var bhavError = nseErr.message;
    }

    // Fallback to Yahoo Finance historical bars (query1 + query2 mirrors, adjusted close available, IST dates)
    const yfTicker = cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50' ? '%5ENSEI' : `${encodeURIComponent(cleanSymbol)}.NS`;
    let raw = null;
    let lastYfErr = null;
    for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
      try {
        const res = await this._fetchWithTimeoutAndRetry(
          `https://${host}/v8/finance/chart/${yfTicker}?range=${months}mo&interval=1d`,
          { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' } }
        );
        raw = await res.json();
        if (raw?.chart?.result?.[0]?.timestamp?.length) break;
      } catch (e) {
        lastYfErr = e;
      }
    }
    if (!raw?.chart?.result?.[0]) {
      throw lastYfErr || new Error(`Historical series unavailable for ${cleanSymbol}`);
    }
    const series = raw.chart.result[0];
    const timestamps = series?.timestamp || [];
    const quote = series?.indicators?.quote?.[0] || {};
    const adj = series?.indicators?.adjclose?.[0]?.adjclose || [];
    const barsByDate = new Map();
    for (let i = 0; i < timestamps.length; i++) {
      const close = adj[i] ?? quote.close?.[i];
      if (!Number.isFinite(close) || close <= 0) continue;
      const dateIst = toIstDateString(timestamps[i]) || new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
      barsByDate.set(dateIst, {
        date: dateIst,
        open: Number(quote.open?.[i] ?? close),
        high: Number(quote.high?.[i] ?? close),
        low: Number(quote.low?.[i] ?? close),
        close: Number(close.toFixed(2)),
        prevClose: null,
        volume: Number(quote.volume?.[i] ?? 0),
      });
    }
    const bars = Array.from(barsByDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    const result = {
      symbol: cleanSymbol,
      source: 'YAHOO_FINANCE_FALLBACK',
      sourceUrl: `https://finance.yahoo.com/quote/${yfTicker}`,
      receivedAt,
      adjustedForCorporateActions: adj.length > 0,
      limitation: `Yahoo Finance historical fallback used${bhavError ? ` (NSE Bhavcopy error: ${bhavError})` : ''}.`,
      bars,
      rawSummary: null,
    };
    this.cache.set(cacheKey, { at: Date.now(), value: result });
    return result;
  }

  async getCompanyFundamentals(symbol) {
    const { symbol: resolvedSym } = resolveQuickAlias(symbol);
    const cleanSymbol = resolvedSym || String(symbol || '').trim().toUpperCase();
    if (!cleanSymbol || cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50') return null;

    const cacheKey = `fundamentals:${cleanSymbol}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
      return cached.value;
    }

    try {
      const { crumb, cookie } = await this._getYahooCrumb();
      const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
      const modules = 'assetProfile,summaryDetail,defaultKeyStatistics,financialData,incomeStatementHistoryQuarterly,cashflowStatementHistoryQuarterly';
      let summaryRes = null;
      for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
        try {
          const url = `https://${host}/v10/finance/quoteSummary/${encodeURIComponent(cleanSymbol)}.NS?modules=${modules}&crumb=${encodeURIComponent(crumb)}`;
          const res = await this._fetchWithTimeoutAndRetry(
            url,
            { headers: { 'User-Agent': ua, Cookie: cookie } },
            0,
            Math.min(this.timeoutMs, 3500)
          );
          const json = await res.json();
          const resultObj = json?.quoteSummary?.result?.[0];
          if (resultObj) {
            summaryRes = resultObj;
            break;
          }
        } catch {
          // Try mirror host
        }
      }

      if (!summaryRes) return null;
      const normalized = normalizeYahooQuoteSummaryFundamentals(cleanSymbol, summaryRes);
      if (normalized) {
        this.cache.set(cacheKey, { at: Date.now(), value: normalized });
      }
      return normalized;
    } catch {
      return null;
    }
  }

  async getCorporateActions(symbol) {
    const { symbol: resolvedSym } = resolveQuickAlias(symbol);
    const cleanSymbol = resolvedSym || String(symbol || '').trim().toUpperCase();
    const toDate = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 730 * 86400 * 1000).toISOString().slice(0, 10);
    try {
      const raw = await this.callMcpTool(
        NSE_BHAVCOPY_MCP_URL,
        'get_corporate_actions',
        { symbol: cleanSymbol, fromDate, toDate },
        'nse_bhavcopy'
      );
      return {
        source: 'NSE_BHAVCOPY_MCP',
        actions: raw?.actions || [],
      };
    } catch (err) {
      return { source: 'NSE_BHAVCOPY_MCP', actions: [], error: err.message };
    }
  }

  async getMarketBreadth() {
    const cacheKey = 'breadth:nse_market';
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 60000) {
      return cached.value;
    }

    const [wrapRes, bhavRes] = await Promise.allSettled([
      this.callMcpTool(NSE_CMMKT_MCP_URL, 'cm_get_market_wrap', {}, 'nse_cmmkt'),
      this.callMcpTool(NSE_BHAVCOPY_MCP_URL, 'get_market_breadth', { date: toIstDateString(Date.now()) || new Date().toISOString().slice(0, 10) }, 'nse_bhavcopy'),
    ]);

    const wrap = wrapRes.status === 'fulfilled' ? wrapRes.value : null;
    const bhav = bhavRes.status === 'fulfilled' ? bhavRes.value : null;
    const wrapAdv = wrap?.stocks?.advanced ?? wrap?.breadth?.advances ?? wrap?.advances ?? wrap?.advancing ?? null;
    const wrapDec = wrap?.stocks?.declined ?? wrap?.breadth?.declines ?? wrap?.declines ?? wrap?.declining ?? null;

    if (wrapAdv !== null && wrapDec !== null) {
      const result = {
        source: 'NSE_CMMKT_WRAP',
        sessionDate: toIstDateString(wrap?.updatedAt || Date.now()),
        advances: Number(wrapAdv),
        declines: Number(wrapDec),
        unchanged: Number(wrap?.stocks?.unchanged ?? wrap?.breadth?.unchanged ?? wrap?.unchanged ?? 0),
        sectorGainers: wrap?.sectoral?.gainers || wrap?.sectorGainers || wrap?.topGainerSectors || null,
        sectorLosers: wrap?.sectoral?.losers || wrap?.sectorLosers || wrap?.topLoserSectors || null,
        eodBhavcopyBreadth: bhav || null,
      };
      this.cache.set(cacheKey, { at: Date.now(), value: result });
      return result;
    }

    if (bhav) {
      const result = { source: 'NSE_BHAVCOPY_MCP', ...bhav };
      this.cache.set(cacheKey, { at: Date.now(), value: result });
      return result;
    }

    return { source: 'NSE_BHAVCOPY_MCP', error: 'Market breadth feed unavailable' };
  }

  async getMarketRegimeContext() {
    const cacheKey = 'regime:nse_macro';
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 120000) {
      return cached.value;
    }

    const [moodRes, valRes, wrapRes] = await Promise.allSettled([
      this.callMcpTool(NSE_BHAVCOPY_MCP_URL, 'get_market_mood', {}, 'nse_bhavcopy'),
      this.callMcpTool(NSE_BHAVCOPY_MCP_URL, 'get_index_valuation', { indexName: 'Nifty 50', months: 24, date: 'today' }, 'nse_bhavcopy'),
      this.callMcpTool(NSE_CMMKT_MCP_URL, 'cm_get_market_wrap', {}, 'nse_cmmkt'),
    ]);

    const mood = moodRes.status === 'fulfilled' ? moodRes.value : null;
    const valuation = valRes.status === 'fulfilled' ? valRes.value : null;
    const wrap = wrapRes.status === 'fulfilled' ? wrapRes.value : null;

    let vixLast = wrap?.vix?.last ?? mood?.india_vix?.level ?? mood?.vix?.current ?? mood?.indiaVix ?? mood?.vix ?? null;
    let vixChangePct =
      wrap?.vix?.percChange ?? mood?.india_vix?.change_1d_pct ?? mood?.vix?.changePct ?? mood?.vixChangePct ?? null;
    if (vixLast === null) {
      try {
        const res = await this._fetchWithTimeoutAndRetry(
          'https://query1.finance.yahoo.com/v8/finance/chart/%5EINDIAVIX?range=5d&interval=1d',
          { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' } },
          0,
          Math.min(this.timeoutMs, 2500)
        );
        const yf = await res.json();
        const extracted = extractYahooQuoteFields(yf?.chart?.result?.[0]);
        if (extracted) {
          vixLast = extracted.lastPrice;
          if (extracted.previousClose > 0) {
            vixChangePct = Number((((extracted.lastPrice - extracted.previousClose) / extracted.previousClose) * 100).toFixed(2));
          }
        }
      } catch {
        // Leave null
      }
    }

    const niftyPe = valuation?.pe?.current ?? valuation?.pe ?? valuation?.current?.pe ?? null;
    const niftyPb = valuation?.pb?.current ?? valuation?.pb ?? valuation?.current?.pb ?? null;
    const niftyDivYield = valuation?.div_yield_pct?.current ?? valuation?.divYield ?? valuation?.current?.divYield ?? null;
    const niftyPePercentile = valuation?.pe?.percentile ?? valuation?.pePercentile ?? valuation?.percentiles?.pe ?? null;
    const niftyPbPercentile = valuation?.pb?.percentile ?? null;

    const advCount = wrap?.stocks?.advanced ?? wrap?.breadth?.advances ?? wrap?.advances ?? mood?.stock_breadth?.up ?? null;
    const decCount = wrap?.stocks?.declined ?? wrap?.breadth?.declines ?? wrap?.declines ?? mood?.stock_breadth?.down ?? null;
    const adRatio =
      typeof advCount === 'number' && typeof decCount === 'number' && decCount > 0
        ? Number((advCount / decCount).toFixed(2))
        : null;

    const regime = {
      capturedAt: new Date().toISOString(),
      indiaVix: typeof vixLast === 'number' ? Number(vixLast.toFixed(2)) : null,
      indiaVixChangePct: typeof vixChangePct === 'number' ? Number(vixChangePct.toFixed(2)) : null,
      vixPercentile1y: mood?.india_vix?.range?.percentile ?? null,
      vixRegime:
        typeof vixLast === 'number'
          ? vixLast < 13
            ? 'low_volatility_complacent'
            : vixLast <= 18
              ? 'normal_balanced'
              : vixLast <= 24
                ? 'elevated_caution'
                : 'high_fear_stress'
          : null,
      nifty50Valuation:
        niftyPe !== null || niftyPb !== null
          ? {
              asOfDate: valuation?.date || null,
              pe: niftyPe,
              peMedian24m: valuation?.pe?.median ?? null,
              pePercentile24m: niftyPePercentile,
              pb: niftyPb,
              pbPercentile24m: niftyPbPercentile,
              divYieldPct: niftyDivYield,
            }
          : null,
      intradayMarketWrap:
        advCount !== null || wrap?.sectoral
          ? {
              advances: advCount,
              declines: decCount,
              unchanged: wrap?.stocks?.unchanged ?? mood?.stock_breadth?.unchanged ?? null,
              advanceDeclineRatio: adRatio,
              breadthReading:
                adRatio !== null
                  ? adRatio >= 1.5
                    ? 'broad_advance'
                    : adRatio <= 0.67
                      ? 'broad_decline'
                      : 'mixed'
                  : mood?.stock_breadth?.reading ?? null,
              sectorGainers: wrap?.sectoral?.gainers || wrap?.sectorGainers || null,
              sectorLosers: wrap?.sectoral?.losers || wrap?.sectorLosers || null,
            }
          : null,
    };

    this.cache.set(cacheKey, { at: Date.now(), value: regime });
    return regime;
  }

  async searchInstruments(db, query) {
    const q = normalizeSymbolInput(query);
    if (!q) {
      return db ? db.prepare('SELECT * FROM instruments WHERE active = 1 ORDER BY symbol ASC').all() : [];
    }

    const bySymbol = new Map();

    // 1. High-priority alias matches (e.g., HDFC -> HDFCBANK, INFOSYS -> INFY, ZOMATO -> ETERNAL, TATAMOTORS -> TMCV)
    for (const [aliasKey, aliasVal] of Object.entries(NSE_SYMBOL_ALIASES)) {
      if (aliasKey.includes(q) || aliasVal.symbol.includes(q) || aliasVal.companyName.toUpperCase().includes(q)) {
        if (!bySymbol.has(aliasVal.symbol)) {
          bySymbol.set(aliasVal.symbol, {
            id: `inst_${aliasVal.symbol.toLowerCase().replace(/\s+/g, '_')}`,
            symbol: aliasVal.symbol,
            company_name: aliasVal.companyName,
            exchange: 'NSE',
            sector: aliasVal.sector,
            instrument_key: `NSE:${aliasVal.symbol}`,
            active: 1,
            aliasMatchedFrom: aliasKey !== aliasVal.symbol ? aliasKey : null,
          });
        }
      }
    }

    // 2. Local SQLite seeded/cached NSE directory
    if (db) {
      const local = db
        .prepare('SELECT * FROM instruments WHERE active = 1 AND (symbol LIKE ? OR UPPER(company_name) LIKE ?) ORDER BY symbol ASC LIMIT 25')
        .all(`%${q}%`, `%${q}%`);
      for (const row of local) {
        if (!bySymbol.has(row.symbol)) {
          bySymbol.set(row.symbol, row);
        }
      }
    }

    // 3. Remote NSE Bhavcopy + Yahoo Finance .NS equity search in parallel
    const remoteQueries = await Promise.allSettled([
      this.callMcpTool(NSE_BHAVCOPY_MCP_URL, 'search_symbols', { query: q }, 'nse_bhavcopy'),
      this._fetchWithTimeoutAndRetry(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`,
        { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' } }
      ).then((r) => r.json()),
    ]);

    if (remoteQueries[0].status === 'fulfilled') {
      const raw = remoteQueries[0].value;
      const matches = (raw?.matches || raw?.results || raw?.symbols || []).slice().sort(
        (a, b) => String(b.last_date || '').localeCompare(String(a.last_date || ''))
      );
      for (const m of matches.slice(0, 15)) {
        const sym = String(m.symbol || m.SYMBOL || m).toUpperCase().trim();
        if (!sym || !/^[A-Z0-9&-]{1,20}$/.test(sym) || bySymbol.has(sym)) continue;
        // Skip clearly delisted pre-2024 symbols unless explicitly matching exact name
        if (m.last_date && String(m.last_date) < '2024-01-01' && sym !== q) continue;
        bySymbol.set(sym, {
          id: `inst_${sym.toLowerCase()}`,
          symbol: sym,
          company_name: m.companyName || m.name || `${sym} (NSE Equity)`,
          exchange: 'NSE',
          sector: m.sector || m.industry || 'NSE Listed Equity',
          instrument_key: `NSE:${sym}`,
          active: 1,
          fromRemoteDirectory: true,
        });
      }
    }

    if (remoteQueries[1].status === 'fulfilled') {
      const yfQuotes = remoteQueries[1].value?.quotes || [];
      for (const item of yfQuotes) {
        if (item?.quoteType !== 'EQUITY' || typeof item?.symbol !== 'string' || !item.symbol.endsWith('.NS')) continue;
        const sym = item.symbol.replace(/\.NS$/i, '').toUpperCase().trim();
        if (!sym || !/^[A-Z0-9&-]{1,20}$/.test(sym) || bySymbol.has(sym)) continue;
        bySymbol.set(sym, {
          id: `inst_${sym.toLowerCase()}`,
          symbol: sym,
          company_name: item.longname || item.shortname || `${sym} (NSE Equity)`,
          exchange: 'NSE',
          sector: item.sectorDisp || item.industryDisp || 'NSE Listed Equity',
          instrument_key: `NSE:${sym}`,
          active: 1,
          fromRemoteDirectory: true,
        });
      }
    }

    return Array.from(bySymbol.values()).slice(0, 25);
  }
}

export function buildDemoQuoteFixture(symbol, receivedAt, thresholdSeconds, nseErr, yfErr) {
  const fixtureTimestamp = new Date(Date.now() - (thresholdSeconds + 600) * 1000).toISOString();
  const normalized = normalizeQuote({
    symbol,
    exchange: 'NSE',
    lastPrice: null,
    previousClose: null,
    volume: null,
    source: 'DEMO_FIXTURE_ONLY',
    sourceUrl: null,
    sourceTimestamp: fixtureTimestamp,
    receivedAt,
    quality: 'unverified',
    thresholdSeconds,
    isDemoFixture: true,
    notes: [
      `SYNTHETIC DEGRADED FIXTURE: Upstream feeds unavailable (NSE: ${nseErr || 'n/a'}; Yahoo: ${yfErr || 'n/a'}). No price invented.`,
    ],
  });
  return { normalized, rawPayload: { fixture: true, reason: 'upstream_unavailable' }, providerError: nseErr || yfErr };
}

export function persistMarketObservation(db, { symbol, observationType = 'quote', normalized, rawPayload }) {
  const inst = ensureInstrument(db, { symbol });
  const id = createId('obs');
  const contentHash = sha256(rawPayload);
  const permCat = normalized?.permissionCategory || 'public_demo';
  const freq = normalized?.frequency || 'snapshot';
  const ex = normalized?.exchange || 'NSE';
  const turnover = normalized?.turnover ?? null;
  db.prepare(`
    INSERT INTO market_observations (
      id, instrument_id, symbol, observation_type, source, source_url,
      source_timestamp, received_at, payload_json, normalized_json, content_hash, freshness,
      permission_category, frequency, exchange, turnover
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    inst.id,
    inst.symbol,
    observationType,
    normalized?.source || 'UNKNOWN',
    normalized?.sourceUrl || null,
    normalized?.sourceTimestamp || null,
    normalized?.receivedAt || new Date().toISOString(),
    JSON.stringify(rawPayload),
    JSON.stringify(normalized || {}),
    contentHash,
    normalized?.freshness || 'unknown',
    permCat,
    freq,
    ex,
    turnover
  );
  return { id, instrumentId: inst.id, contentHash };
}

export { HistoricalDatasetProvider } from './adapters/historicalDatasetProvider.js';
export { LicensedMarketDataProvider } from './adapters/licensedMarketDataProvider.js';
export { NseMcpProvider } from './adapters/nseMcpProvider.js';
export { SyntheticDemoProvider } from './adapters/syntheticDemoProvider.js';
export { PERMISSION_CATEGORIES, getMarketDataPolicy, assertPublicDisplayPermitted } from './policy.js';
export { classifyDatasetFreshness } from './freshness.js';
export { getDetailedProviderHealth } from './health.js';
export { MarketDataProviderRegistry } from './registry.js';

