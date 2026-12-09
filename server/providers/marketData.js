import { createId, ensureInstrument, sha256 } from '../db/database.js';
import {
  ProviderCircuitBreaker,
  ProviderUnavailableError,
  classifyFreshness,
  getStaleThresholdSeconds,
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
import {
  PERMISSION_CATEGORIES,
  PUBLIC_APPROVED_CATEGORIES,
  assertPublicDisplayPermitted,
  getMarketDataPolicy,
  isPermissionApprovedForPublic,
} from './policy.js';
import { MarketDataProviderRegistry } from './registry.js';

export {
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
  classifyFreshness,
  getMarketDataPolicy,
  getStaleThresholdSeconds,
  isPermissionApprovedForPublic,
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
  db.prepare(`
    INSERT INTO market_observations (
      id, instrument_id, symbol, observation_type, source, source_url,
      source_timestamp, received_at, payload_json, normalized_json, content_hash, freshness
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    inst.id,
    inst.symbol,
    observationType,
    normalized.source || 'UNKNOWN',
    normalized.sourceUrl || null,
    normalized.sourceTimestamp || null,
    normalized.receivedAt || new Date().toISOString(),
    JSON.stringify(rawPayload),
    JSON.stringify(normalized),
    contentHash,
    normalized.freshness || 'unknown'
  );
  return { id, instrumentId: inst.id, contentHash };
}
