import { PERMISSION_CATEGORIES, evaluateProviderAccess } from '../policy.js';
import {
  BaseMarketDataProvider,
  getStaleThresholdSeconds,
  normalizeMarketActivity,
  normalizeQuote,
} from './baseProvider.js';

export class SyntheticDemoProvider extends BaseMarketDataProvider {
  constructor({
    staleThresholdSeconds = getStaleThresholdSeconds(),
    syntheticFixtures = null,
  } = {}) {
    super({
      id: 'synthetic_demo',
      displayName: 'Synthetic Demo Dataset Adapter',
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      isSynthetic: true,
    });
    this.staleThresholdSeconds = staleThresholdSeconds;
    this.syntheticFixtures = syntheticFixtures || {};
  }

  async getQuote(symbol, { reason = 'Synthetic demo mode active; real market prices are not invented.' } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const receivedAt = new Date().toISOString();
    const fixtureTimestamp = new Date(Date.now() - (this.staleThresholdSeconds + 600) * 1000).toISOString();
    const explicit = this.syntheticFixtures[cleanSymbol] || null;

    const normalized = normalizeQuote({
      symbol: cleanSymbol,
      exchange: 'NSE',
      frequency: explicit?.frequency || 'snapshot',
      lastPrice: explicit?.lastPrice ?? null,
      previousClose: explicit?.previousClose ?? null,
      open: explicit?.open ?? null,
      high: explicit?.high ?? null,
      low: explicit?.low ?? null,
      volume: explicit?.volume ?? null,
      turnover: explicit?.turnover ?? null,
      source: 'DEMO_FIXTURE_ONLY',
      sourceUrl: null,
      sourceTimestamp: explicit?.sourceTimestamp || fixtureTimestamp,
      receivedAt,
      quality: 'unverified',
      thresholdSeconds: this.staleThresholdSeconds,
      isDemoFixture: true,
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      notes: [
        `SYNTHETIC DEMO FIXTURE (${PERMISSION_CATEGORIES.PUBLIC_DEMO}): ${reason} No live market price invented.`,
      ],
    });

    return {
      normalized,
      rawPayload: {
        fixture: true,
        isSynthetic: true,
        permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
        reason,
      },
      providerError: null,
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      isSynthetic: true,
    };
  }

  async getHistory(symbol) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const explicit = this.syntheticFixtures[cleanSymbol]?.bars || [];
    const now = new Date().toISOString();
    return {
      symbol: cleanSymbol === 'NIFTY50' ? 'NIFTY 50' : cleanSymbol,
      exchange: 'NSE',
      frequency: '1d',
      source: 'SYNTHETIC_DEMO_FIXTURE',
      sourceUrl: null,
      sourceTimestamp: explicit[explicit.length - 1]?.date ? `${explicit[explicit.length - 1].date}T10:00:00.000Z` : now,
      receivedAt: now,
      ingestedAt: now,
      adjustedForCorporateActions: false,
      isDemoFixture: true,
      isSynthetic: true,
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      limitation:
        explicit.length > 0
          ? 'Synthetic fixture bars for testing/demo only; NOT real historical market prices.'
          : 'Synthetic demo adapter does not invent fake OHLCV history.',
      bars: explicit,
      rawSummary: null,
    };
  }

  async getIndexData(indexName = 'NIFTY 50', options = {}) {
    const cleanIdx = String(indexName || 'NIFTY 50').trim().toUpperCase();
    return this.getQuote(cleanIdx === 'NIFTY50' ? 'NIFTY 50' : cleanIdx, options);
  }

  async getMarketBreadth() {
    const now = new Date().toISOString();
    return normalizeMarketActivity(
      {
        available: false,
        note: 'Market breadth unavailable in synthetic demo mode; real breadth data is not fabricated.',
      },
      {
        source: 'SYNTHETIC_DEMO_FIXTURE',
        exchange: 'NSE',
        frequency: '1d',
        sourceTimestamp: now,
        receivedAt: now,
        permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
        isLive: false,
        isSynthetic: true,
      }
    );
  }

  async getCorporateActions(symbol) {
    const now = new Date().toISOString();
    return {
      symbol: String(symbol || '').trim().toUpperCase(),
      exchange: 'NSE',
      frequency: 'event',
      source: 'SYNTHETIC_DEMO_FIXTURE',
      actions: [],
      isDemoFixture: true,
      isSynthetic: true,
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      ingestedAt: now,
    };
  }

  async getFundamentals(symbol) {
    const now = new Date().toISOString();
    return {
      symbol: String(symbol || '').trim().toUpperCase(),
      exchange: 'NSE',
      frequency: 'quarterly',
      available: false,
      metrics: null,
      source: 'SYNTHETIC_DEMO_FIXTURE',
      sourceTimestamp: null,
      receivedAt: now,
      ingestedAt: now,
      isDemoFixture: true,
      isSynthetic: true,
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      isLive: false,
      limitation: 'Synthetic demo mode never fabricates financial statements or valuation multiples.',
    };
  }

  checkHealth(policy) {
    const access = evaluateProviderAccess(
      {
        providerId: this.id,
        permissionCategory: this.permissionCategory,
        isLive: false,
        isSynthetic: true,
        configured: true,
      },
      policy
    );

    return {
      provider: this.id,
      displayName: this.displayName,
      enabled: access.allowed,
      state: access.allowed ? 'healthy' : 'disabled',
      permissionCategory: this.permissionCategory,
      isLive: false,
      isSynthetic: true,
      failures: 0,
      lastError: null,
      reason: access.reason || 'Synthetic demo fixture adapter available (explicitly labelled public_demo, zero invented prices).',
    };
  }
}
