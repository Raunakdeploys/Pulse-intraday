import { PERMISSION_CATEGORIES } from '../policy.js';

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

  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const isoSpace = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (isoSpace) {
    const d = new Date(`${isoSpace[1]}T${isoSpace[2]}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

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
    lastPrice: numericPrice,
    previousClose: numericPrev,
    open: typeof open === 'number' && Number.isFinite(open) ? open : null,
    high: typeof high === 'number' && Number.isFinite(high) ? high : null,
    low: typeof low === 'number' && Number.isFinite(low) ? low : null,
    volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : null,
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
    permissionCategory,
    isLive: Boolean(isLive),
    notes,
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
