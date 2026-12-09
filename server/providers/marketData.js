import { createId, ensureInstrument, sha256 } from '../db/database.js';
import {
  ProviderCircuitBreaker,
  ProviderUnavailableError,
  classifyFreshness,
  getStaleThresholdSeconds,
  normalizeMarketActivity,
  normalizeOhlcvBar,
  normalizeQuote,
  parseNseTimestampToIso,
} from './adapters/baseProvider.js';
import { HistoricalDatasetProvider } from './adapters/historicalDatasetProvider.js';
import { LicensedMarketDataProvider } from './adapters/licensedMarketDataProvider.js';
import {
  NSE_BHAVCOPY_MCP_URL,
  NSE_CMMKT_MCP_URL,
  NSE_MCP_DOCS_URL,
  NseMcpProvider,
} from './adapters/nseMcpProvider.js';
import { SyntheticDemoProvider } from './adapters/syntheticDemoProvider.js';
import { classifyDatasetFreshness } from './freshness.js';
import { getDetailedProviderHealth } from './health.js';
import {
  PERMISSION_CATEGORIES,
  PUBLIC_APPROVED_CATEGORIES,
  assertPublicDisplayPermitted,
  getMarketDataPolicy,
  isPermissionApprovedForPublic,
} from './policy.js';
import { DATASET_CATEGORIES, DataProviderManager } from './providerManager.js';
import { MarketDataProviderRegistry } from './registry.js';

export {
  DATASET_CATEGORIES,
  DataProviderManager,
  HistoricalDatasetProvider,
  LicensedMarketDataProvider,
  MarketDataProviderRegistry,
  NSE_BHAVCOPY_MCP_URL,
  NSE_CMMKT_MCP_URL,
  NSE_MCP_DOCS_URL,
  NseMcpProvider,
  PERMISSION_CATEGORIES,
  PUBLIC_APPROVED_CATEGORIES,
  ProviderCircuitBreaker,
  ProviderUnavailableError,
  SyntheticDemoProvider,
  assertPublicDisplayPermitted,
  classifyDatasetFreshness,
  classifyFreshness,
  getDetailedProviderHealth,
  getMarketDataPolicy,
  getStaleThresholdSeconds,
  isPermissionApprovedForPublic,
  normalizeMarketActivity,
  normalizeOhlcvBar,
  normalizeQuote,
  parseNseTimestampToIso,
};

/**
 * Facade preserving existing MarketDataAdapter interface while delegating to the
 * policy-enforced modular provider registry.
 */
export class MarketDataAdapter extends MarketDataProviderRegistry {}

export function buildDemoQuoteFixture(symbol, receivedAt, thresholdSeconds, nseErr, yfErr) {
  const fixtureTimestamp = new Date(Date.now() - (thresholdSeconds + 600) * 1000).toISOString();
  const normalized = normalizeQuote({
    symbol,
    exchange: 'NSE',
    frequency: 'snapshot',
    lastPrice: null,
    previousClose: null,
    volume: null,
    turnover: null,
    source: 'DEMO_FIXTURE_ONLY',
    sourceUrl: null,
    sourceTimestamp: fixtureTimestamp,
    receivedAt,
    quality: 'unverified',
    thresholdSeconds,
    isDemoFixture: true,
    permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
    isLive: false,
    notes: [
      `SYNTHETIC DEGRADED FIXTURE (public_demo): Upstream feeds unavailable (NSE: ${nseErr || 'n/a'}; fallback: ${yfErr || 'n/a'}). No price invented.`,
    ],
  });
  return {
    normalized,
    rawPayload: { fixture: true, reason: 'upstream_unavailable', permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO },
    providerError: nseErr || yfErr,
    permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
    isLive: false,
  };
}

export function persistMarketObservation(db, { symbol, observationType = 'quote', normalized, rawPayload }) {
  const inst = ensureInstrument(db, { symbol });
  const id = createId('obs');
  const contentHash = sha256(rawPayload);
  const ingestedAt = normalized.receivedAt || normalized.ingestedAt || new Date().toISOString();
  const permissionCategory = normalized.permissionCategory || PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN;
  const frequency = normalized.frequency || 'snapshot';
  const exchange = normalized.exchange || 'NSE';
  const turnover = typeof normalized.turnover === 'number' && Number.isFinite(normalized.turnover) ? normalized.turnover : null;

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
    normalized.source || 'UNKNOWN',
    normalized.sourceUrl || null,
    normalized.sourceTimestamp || null,
    ingestedAt,
    JSON.stringify(rawPayload),
    JSON.stringify(normalized),
    contentHash,
    normalized.freshness || 'unknown',
    permissionCategory,
    frequency,
    exchange,
    turnover
  );
  return { id, instrumentId: inst.id, contentHash, permissionCategory, frequency, exchange };
}
