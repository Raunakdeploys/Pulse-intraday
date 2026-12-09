import { PERMISSION_CATEGORIES, evaluateProviderAccess } from '../policy.js';
import {
  BaseMarketDataProvider,
  ProviderUnavailableError,
  getStaleThresholdSeconds,
  normalizeQuote,
} from './baseProvider.js';

/**
 * Adapter interface for future licensed Indian market-data providers.
 * Enforces strict separation between personal-use brokerage APIs (e.g. Upstox personal tokens -> restricted_unknown)
 * and commercial/licensed public redistribution feeds (licensed_public_feed).
 * Keeps itself strictly disabled until properly configured.
 */
export class LicensedMarketDataProvider extends BaseMarketDataProvider {
  constructor({
    enabled = process.env.LICENSED_PROVIDER_ENABLED === 'true',
    providerName = process.env.LICENSED_PROVIDER_NAME || '',
    baseUrl = process.env.LICENSED_PROVIDER_BASE_URL || '',
    apiKey = process.env.LICENSED_PROVIDER_API_KEY || '',
    publicRightsApproved = process.env.LICENSED_PROVIDER_PUBLIC_RIGHTS === 'true',
    client = null,
    staleThresholdSeconds = getStaleThresholdSeconds(),
  } = {}) {
    const cleanName = String(providerName || '').trim();
    const isUpstoxOrPersonal = /upstox|personal[-_ ]?use|non[-_ ]?commercial/i.test(cleanName);
    const resolvedPermission =
      enabled && publicRightsApproved && !isUpstoxOrPersonal && (Boolean(apiKey && baseUrl) || Boolean(client))
        ? PERMISSION_CATEGORIES.LICENSED_PUBLIC_FEED
        : PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN;

    super({
      id: 'licensed_provider',
      displayName: cleanName ? `Licensed Provider (${cleanName})` : 'Licensed Market-Data Provider (Unconfigured)',
      permissionCategory: resolvedPermission,
      isLive: true,
      isSynthetic: false,
    });

    this.configuredFlag = Boolean(enabled);
    this.providerName = cleanName;
    this.baseUrl = String(baseUrl || '').trim();
    // Never serialize or expose apiKey in health checks, responses, or logs
    this._apiKey = String(apiKey || '').trim();
    this.publicRightsApproved = Boolean(publicRightsApproved);
    this.isUpstoxOrPersonal = isUpstoxOrPersonal;
    this.client = client;
    this.staleThresholdSeconds = staleThresholdSeconds;
  }

  _isConfigured() {
    return this.configuredFlag && (Boolean(this.client) || Boolean(this.baseUrl && this._apiKey));
  }

  _requireReady() {
    if (!this._isConfigured()) {
      throw new ProviderUnavailableError(
        'Licensed market-data provider is not configured and remains disabled.',
        { providerId: this.id }
      );
    }
    if (this.isUpstoxOrPersonal) {
      throw new ProviderUnavailableError(
        'Personal-use / Upstox personal data is restricted_unknown and cannot be used for public display.',
        { providerId: this.id, code: 'PERSONAL_USE_RESTRICTED', status: 403 }
      );
    }
    if (!this.client) {
      throw new ProviderUnavailableError(
        `No transport client attached for licensed provider '${this.providerName || 'unnamed'}'.`,
        { providerId: this.id }
      );
    }
  }

  async getQuote(symbol) {
    this._requireReady();
    const raw = await this.client.getQuote(symbol);
    const normalized = normalizeQuote({
      symbol,
      exchange: raw.exchange || 'NSE',
      frequency: raw.frequency || 'intraday_delayed',
      lastPrice: raw.lastPrice ?? null,
      previousClose: raw.previousClose ?? null,
      open: raw.open ?? null,
      high: raw.high ?? null,
      low: raw.low ?? null,
      volume: raw.volume ?? null,
      turnover: raw.turnover ?? null,
      source: this.providerName || 'LICENSED_MARKET_FEED',
      sourceUrl: raw.sourceUrl || null,
      sourceTimestamp: raw.sourceTimestamp || null,
      receivedAt: new Date().toISOString(),
      quality: 'verified',
      thresholdSeconds: this.staleThresholdSeconds,
      permissionCategory: this.permissionCategory,
      isLive: true,
      notes: [`Licensed feed (${this.providerName || 'authorized vendor'})`],
    });
    return {
      normalized,
      rawPayload: { provider: this.providerName, symbol: normalized.symbol },
      providerError: null,
      permissionCategory: this.permissionCategory,
      isLive: true,
    };
  }

  async getHistory(symbol, months = 3) {
    this._requireReady();
    const data = await this.client.getHistory(symbol, months);
    return {
      ...data,
      permissionCategory: this.permissionCategory,
      isLive: true,
    };
  }

  async getIndexData(indexName = 'NIFTY 50') {
    this._requireReady();
    const data = await this.client.getIndexData(indexName);
    return {
      ...data,
      permissionCategory: this.permissionCategory,
      isLive: true,
    };
  }

  async getMarketBreadth() {
    this._requireReady();
    const data = await this.client.getMarketBreadth();
    return {
      ...data,
      permissionCategory: this.permissionCategory,
      isLive: true,
    };
  }

  async getCorporateActions(symbol) {
    this._requireReady();
    const data = await this.client.getCorporateActions(symbol);
    return {
      ...data,
      permissionCategory: this.permissionCategory,
      isLive: true,
    };
  }

  async getFundamentals(symbol) {
    this._requireReady();
    if (typeof this.client.getFundamentals === 'function') {
      const data = await this.client.getFundamentals(symbol);
      return {
        ...data,
        permissionCategory: this.permissionCategory,
        isLive: true,
      };
    }
    return {
      symbol: String(symbol).toUpperCase(),
      available: false,
      metrics: null,
      source: this.providerName || 'LICENSED_MARKET_FEED',
      permissionCategory: this.permissionCategory,
      isLive: true,
      limitation: 'Licensed feed adapter does not include fundamental statements.',
    };
  }

  checkHealth(policy) {
    const configured = this._isConfigured();
    const access = evaluateProviderAccess(
      {
        providerId: this.id,
        permissionCategory: this.permissionCategory,
        isLive: true,
        isSynthetic: false,
        configured,
      },
      policy
    );

    const reason = this.isUpstoxOrPersonal
      ? 'Disabled/restricted: Upstox personal-use data is not permitted for public display.'
      : !configured
        ? 'Disabled: no licensed market-data provider credentials configured.'
        : access.reason || 'Licensed market-data provider enabled.';

    return {
      provider: this.id,
      displayName: this.displayName,
      enabled: access.allowed,
      state: access.allowed ? 'healthy' : 'disabled',
      permissionCategory: this.permissionCategory,
      isLive: true,
      isSynthetic: false,
      publicRightsApproved: this.publicRightsApproved,
      failures: 0,
      lastError: null,
      reason,
    };
  }
}
