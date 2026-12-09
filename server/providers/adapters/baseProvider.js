import { classifyFreshness, getStaleThresholdSeconds, parseNseTimestampToIso } from '../freshness.js';
import { PERMISSION_CATEGORIES } from '../policy.js';

export { classifyFreshness, getStaleThresholdSeconds, parseNseTimestampToIso };

export function normalizeQuote({
  symbol,
  exchange = 'NSE',
  frequency = 'intraday_delayed',
  lastPrice = null,
  previousClose = null,
  open = null,
  high = null,
  low = null,
  volume = null,
  turnover = null,
  source,
  sourceUrl = null,
  sourceTimestamp = null,
  receivedAt = new Date().toISOString(),
  quality = 'verified',
  thresholdSeconds = getStaleThresholdSeconds(),
  isDemoFixture = false,
  permissionCategory = PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN,
  isLive = false,
  notes = [],
}) {
  const isoSourceTs =
    parseNseTimestampToIso(sourceTimestamp) ||
    (sourceTimestamp && !Number.isNaN(Date.parse(sourceTimestamp)) ? new Date(sourceTimestamp).toISOString() : null);
  const { delaySeconds, freshness } = classifyFreshness(isoSourceTs, receivedAt, thresholdSeconds);

  const numericPrice = typeof lastPrice === 'number' && Number.isFinite(lastPrice) ? lastPrice : null;
  const numericPrev = typeof previousClose === 'number' && Number.isFinite(previousClose) ? previousClose : null;
  const change = numericPrice !== null && numericPrev !== null ? Number((numericPrice - numericPrev).toFixed(2)) : null;
  const changePct =
    numericPrice !== null && numericPrev !== null && numericPrev > 0
      ? Number((((numericPrice - numericPrev) / numericPrev) * 100).toFixed(2))
      : null;

  return {
    symbol: String(symbol).toUpperCase(),
    exchange,
    frequency,
    lastPrice: numericPrice,
    previousClose: numericPrev,
    open: typeof open === 'number' && Number.isFinite(open) ? open : null,
    high: typeof high === 'number' && Number.isFinite(high) ? high : null,
    low: typeof low === 'number' && Number.isFinite(low) ? low : null,
    volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : null,
    turnover: typeof turnover === 'number' && Number.isFinite(turnover) ? turnover : null,
    change,
    changePct,
    dailyReturnPct: changePct,
    source,
    sourceUrl,
    sourceTimestamp: isoSourceTs,
    receivedAt,
    ingestedAt: receivedAt,
    delaySeconds,
    staleThresholdSeconds: thresholdSeconds,
    freshness,
    quality,
    isDemoFixture: Boolean(isDemoFixture),
    permissionCategory,
    isLive: Boolean(isLive),
    notes,
  };
}

export function normalizeOhlcvBar(bar, {
  symbol,
  exchange = 'NSE',
  frequency = '1d',
  source,
  sourceUrl = null,
  ingestedAt = new Date().toISOString(),
  permissionCategory = PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN,
  prevCloseFallback = null,
  isIndex = false,
  sectorIndexGroup = null,
  adjustedForCorporateActions = false,
} = {}) {
  const date = String(bar?.date || bar?.bar_date || '').slice(0, 10);
  const close = Number(bar?.close);
  if (!date || !Number.isFinite(close) || close <= 0) return null;
  const open = bar?.open !== undefined && bar?.open !== null ? Number(bar.open) : close;
  const high = bar?.high !== undefined && bar?.high !== null ? Number(bar.high) : Math.max(open, close);
  const low = bar?.low !== undefined && bar?.low !== null ? Number(bar.low) : Math.min(open, close);
  const prevCloseRaw = bar?.prevClose !== undefined && bar?.prevClose !== null
    ? Number(bar.prevClose)
    : bar?.previousClose !== undefined && bar?.previousClose !== null
      ? Number(bar.previousClose)
      : prevCloseFallback;
  const prevClose = typeof prevCloseRaw === 'number' && Number.isFinite(prevCloseRaw) && prevCloseRaw > 0 ? prevCloseRaw : null;
  const dailyChange =
    bar?.dailyChange !== undefined && Number.isFinite(Number(bar.dailyChange))
      ? Number(Number(bar.dailyChange).toFixed(2))
      : prevClose !== null
        ? Number((close - prevClose).toFixed(2))
        : null;
  const dailyReturnPct =
    bar?.dailyReturnPct !== undefined && Number.isFinite(Number(bar.dailyReturnPct))
      ? Number(Number(bar.dailyReturnPct).toFixed(4))
      : prevClose !== null
        ? Number((((close - prevClose) / prevClose) * 100).toFixed(4))
        : null;
  const volume = bar?.volume !== undefined && bar?.volume !== null && Number.isFinite(Number(bar.volume))
    ? Math.max(0, Number(bar.volume))
    : 0;
  const turnover =
    bar?.turnover !== undefined && bar?.turnover !== null && Number.isFinite(Number(bar.turnover))
      ? Math.max(0, Number(bar.turnover))
      : null;
  const sourceTimestamp = parseNseTimestampToIso(bar?.sourceTimestamp || date) || `${date}T10:00:00.000Z`;

  return {
    date,
    symbol: String(symbol || bar?.symbol || '').trim().toUpperCase(),
    exchange,
    frequency,
    isIndex: Boolean(isIndex),
    sectorIndexGroup: sectorIndexGroup || null,
    open: Number.isFinite(open) ? open : close,
    high: Number.isFinite(high) ? Math.max(high, open, close) : close,
    low: Number.isFinite(low) ? Math.min(low, open, close) : close,
    close,
    prevClose,
    dailyChange,
    dailyReturnPct,
    volume,
    turnover,
    adjustedForCorporateActions: Boolean(adjustedForCorporateActions),
    source: bar?.source || source || 'UNKNOWN',
    sourceUrl: bar?.sourceUrl || sourceUrl || null,
    sourceTimestamp,
    ingestedAt,
    receivedAt: ingestedAt,
    permissionCategory,
  };
}

export function normalizeMarketActivity(raw = {}, {
  source = 'UNKNOWN',
  sourceUrl = null,
  exchange = 'NSE',
  symbol = 'NSE_MARKET',
  frequency = '1d',
  sourceTimestamp = null,
  receivedAt = new Date().toISOString(),
  permissionCategory = PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN,
  isLive = false,
  isSynthetic = false,
} = {}) {
  const advancing = Number(raw.advancing ?? raw.advances ?? 0);
  const declining = Number(raw.declining ?? raw.declines ?? 0);
  const unchanged = Number(raw.unchanged ?? 0);
  const totalCount = Math.max(0, advancing) + Math.max(0, declining) + Math.max(0, unchanged);
  const tradingVolume =
    raw.tradingVolume !== undefined && raw.tradingVolume !== null && Number.isFinite(Number(raw.tradingVolume))
      ? Number(raw.tradingVolume)
      : raw.totalVolume !== undefined && raw.totalVolume !== null && Number.isFinite(Number(raw.totalVolume))
        ? Number(raw.totalVolume)
        : null;
  const relativeVolume =
    raw.relativeVolume !== undefined && raw.relativeVolume !== null && Number.isFinite(Number(raw.relativeVolume))
      ? Number(raw.relativeVolume)
      : null;
  const advanceDeclineRatio =
    declining > 0 ? Number((advancing / declining).toFixed(3)) : advancing > 0 ? advancing : null;
  const breadthPct = totalCount > 0 ? Number(((advancing / totalCount) * 100).toFixed(2)) : null;
  const breadthRegime =
    breadthPct === null
      ? 'unavailable'
      : breadthPct >= 60
        ? 'broad_advance'
        : breadthPct <= 40
          ? 'broad_decline'
          : 'mixed';

  const isoTs = parseNseTimestampToIso(sourceTimestamp || raw.sessionDate || raw.date) || receivedAt;

  return {
    available: raw.available !== undefined ? Boolean(raw.available) : totalCount > 0,
    symbol,
    exchange,
    frequency,
    sessionDate: String(raw.sessionDate || raw.date || isoTs.slice(0, 10)).slice(0, 10),
    advancing: Math.max(0, Math.round(advancing)),
    declining: Math.max(0, Math.round(declining)),
    unchanged: Math.max(0, Math.round(unchanged)),
    advances: Math.max(0, Math.round(advancing)),
    declines: Math.max(0, Math.round(declining)),
    tradingVolume,
    relativeVolume,
    advanceDeclineRatio,
    marketBreadth: {
      advanceDeclineRatio,
      breadthPct,
      regime: breadthRegime,
      totalIssuesTracked: totalCount,
    },
    source: raw.source || source,
    sourceUrl: raw.sourceUrl || sourceUrl,
    sourceTimestamp: isoTs,
    receivedAt,
    ingestedAt: receivedAt,
    permissionCategory: raw.permissionCategory || permissionCategory,
    isLive: Boolean(isLive),
    isSynthetic: Boolean(isSynthetic),
    note: raw.note || null,
  };
}

export class ProviderCircuitBreaker {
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

export class ProviderUnavailableError extends Error {
  constructor(message, { providerId = null, code = 'PROVIDER_UNAVAILABLE', status = 503 } = {}) {
    super(message);
    this.name = 'ProviderUnavailableError';
    this.providerId = providerId;
    this.code = code;
    this.status = status;
  }
}

/**
 * Shared interface every market-data provider adapter must implement.
 */
export class BaseMarketDataProvider {
  constructor({ id, displayName, permissionCategory, isLive = false, isSynthetic = false }) {
    this.id = id;
    this.displayName = displayName;
    this.permissionCategory = permissionCategory;
    this.isLive = isLive;
    this.isSynthetic = isSynthetic;
  }

  async getQuote(_symbol, _options) {
    throw new ProviderUnavailableError(`${this.id}.getQuote() not implemented.`, { providerId: this.id });
  }

  async getHistory(_symbol, _options) {
    throw new ProviderUnavailableError(`${this.id}.getHistory() not implemented.`, { providerId: this.id });
  }

  async getIndexData(_indexName, _options) {
    throw new ProviderUnavailableError(`${this.id}.getIndexData() not implemented.`, { providerId: this.id });
  }

  async getMarketBreadth(_options) {
    throw new ProviderUnavailableError(`${this.id}.getMarketBreadth() not implemented.`, { providerId: this.id });
  }

  async getCorporateActions(_symbol, _options) {
    throw new ProviderUnavailableError(`${this.id}.getCorporateActions() not implemented.`, { providerId: this.id });
  }

  async getFundamentals(_symbol, _options) {
    throw new ProviderUnavailableError(`${this.id}.getFundamentals() not implemented.`, { providerId: this.id });
  }

  checkHealth() {
    return {
      provider: this.id,
      displayName: this.displayName,
      enabled: false,
      state: 'disabled',
      permissionCategory: this.permissionCategory,
      isLive: this.isLive,
      isSynthetic: this.isSynthetic,
      failures: 0,
      lastError: null,
      reason: 'Base provider stub',
    };
  }
}
