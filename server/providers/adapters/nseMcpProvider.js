import { PERMISSION_CATEGORIES, evaluateProviderAccess } from '../policy.js';
import {
  BaseMarketDataProvider,
  ProviderCircuitBreaker,
  ProviderUnavailableError,
  getStaleThresholdSeconds,
  normalizeQuote,
} from './baseProvider.js';

export const NSE_CMMKT_MCP_URL = 'https://mcp.nseindia.in/cmmkt/mcp';
export const NSE_BHAVCOPY_MCP_URL = 'https://mcp.nseindia.in/bhavcopy/cm/mcp';
export const NSE_MCP_DOCS_URL = 'https://www.nse.in/nse-mcp';

/**
 * Official NSE Market Data & Bhavcopy MCP adapter.
 * Restricted strictly to private_development / testing unless licensed redistribution is explicitly granted.
 * Never scrapes NSE HTML websites or reverse-engineers undocumented APIs.
 */
export class NseMcpProvider extends BaseMarketDataProvider {
  constructor({
    fetchImpl = globalThis.fetch,
    timeoutMs = 6000,
    staleThresholdSeconds = getStaleThresholdSeconds(),
  } = {}) {
    super({
      id: 'nse_mcp',
      displayName: 'NSE Market Data & Bhavcopy MCP (Private Dev Only)',
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      isSynthetic: false,
    });
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.staleThresholdSeconds = staleThresholdSeconds;
    this.breakers = {
      nse_cmmkt: new ProviderCircuitBreaker('NSE_CM_MCP'),
      nse_bhavcopy: new ProviderCircuitBreaker('NSE_BHAVCOPY_MCP'),
    };
  }

  async _fetchWithTimeoutAndRetry(url, options = {}, retries = 1) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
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
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  async callMcpTool(endpoint, toolName, args, breakerKey) {
    const breaker = this.breakers[breakerKey];
    if (breaker.isOpen()) {
      throw new ProviderUnavailableError(
        `${breaker.name} circuit breaker is open until ${new Date(breaker.openUntil).toISOString()}`,
        { providerId: this.id }
      );
    }
    try {
      const res = await this._fetchWithTimeoutAndRetry(endpoint, {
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
      });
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

  async getQuote(symbol) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const receivedAt = new Date().toISOString();
    const raw = await this.callMcpTool(
      NSE_CMMKT_MCP_URL,
      'cm_get_equity_stocks',
      { limit: 15, symbolFilter: cleanSymbol },
      'nse_cmmkt'
    );
    const match = (raw?.stocks || []).find((s) => String(s.symbol).toUpperCase() === cleanSymbol);
    if (!match || typeof match.lastTradedPrice !== 'number') {
      throw new ProviderUnavailableError(`Symbol ${cleanSymbol} not returned by NSE CM MCP.`, {
        providerId: this.id,
      });
    }
    const normalized = normalizeQuote({
      symbol: cleanSymbol,
      exchange: 'NSE',
      lastPrice: match.lastTradedPrice,
      previousClose: match.preClosePrice,
      open: match.openPrice,
      high: match.highPrice,
      low: match.lowPrice,
      volume: match.volume,
      source: 'NSE_MARKET_DATA_MCP',
      sourceUrl: NSE_MCP_DOCS_URL,
      sourceTimestamp: match.latestTimestamp || raw.updatedAt || null,
      receivedAt,
      quality: 'verified',
      thresholdSeconds: this.staleThresholdSeconds,
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      notes: [
        'Official NSE CM Market Live MCP (~1–3 min delayed; private_development use only, does not grant public redistribution rights).',
      ],
    });
    return {
      normalized,
      rawPayload: raw,
      providerError: null,
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
    };
  }

  async getIndexData(indexName = 'NIFTY 50') {
    const target = String(indexName || 'NIFTY 50').trim().toUpperCase();
    const normalizedName = target === 'NIFTY50' ? 'NIFTY 50' : target;
    const receivedAt = new Date().toISOString();
    const raw = await this.callMcpTool(
      NSE_CMMKT_MCP_URL,
      'cm_get_live_indices',
      { group: 'broad', nameFilter: '' },
      'nse_cmmkt'
    );
    const match = (raw?.indices?.broad || []).find(
      (idx) => String(idx.indexName).trim().toUpperCase() === normalizedName
    );
    if (!match || typeof match.last !== 'number') {
      throw new ProviderUnavailableError(`Index ${normalizedName} not returned by NSE CM MCP.`, {
        providerId: this.id,
      });
    }
    const normalized = normalizeQuote({
      symbol: normalizedName,
      exchange: 'NSE',
      lastPrice: match.last,
      previousClose: match.previousClose,
      open: match.open,
      high: match.high,
      low: match.low,
      volume: null,
      source: 'NSE_MARKET_DATA_MCP',
      sourceUrl: NSE_MCP_DOCS_URL,
      sourceTimestamp: match.timeVal || raw.nseTimestamp || raw.updatedAt || null,
      receivedAt,
      quality: 'verified',
      thresholdSeconds: this.staleThresholdSeconds,
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      notes: ['Official NSE index snapshot via NSE CM Market Live MCP (private_development).'],
    });
    return {
      normalized,
      rawPayload: match,
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
    };
  }

  async getHistory(symbol, months = 3) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const isIndex = cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50';
    const receivedAt = new Date().toISOString();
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

    const bars = (raw?.data || [])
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

    if (bars.length === 0) {
      throw new ProviderUnavailableError(`No Bhavcopy MCP history returned for ${cleanSymbol}.`, {
        providerId: this.id,
      });
    }

    return {
      symbol: isIndex ? 'NIFTY 50' : cleanSymbol,
      source: 'NSE_BHAVCOPY_MCP',
      sourceUrl: NSE_MCP_DOCS_URL,
      receivedAt,
      adjustedForCorporateActions: false,
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      limitation: 'NSE Bhavcopy prices are unadjusted exchange closing prices; corporate actions retrieved separately.',
      bars,
      rawSummary: raw.summary || null,
    };
  }

  async getCorporateActions(symbol) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const toDate = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 730 * 86400 * 1000).toISOString().slice(0, 10);
    const raw = await this.callMcpTool(
      NSE_BHAVCOPY_MCP_URL,
      'get_corporate_actions',
      { symbol: cleanSymbol, fromDate, toDate },
      'nse_bhavcopy'
    );
    return {
      source: 'NSE_BHAVCOPY_MCP',
      actions: raw?.actions || [],
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
    };
  }

  async getMarketBreadth() {
    const raw = await this.callMcpTool(
      NSE_BHAVCOPY_MCP_URL,
      'get_market_breadth',
      { date: new Date().toISOString().slice(0, 10) },
      'nse_bhavcopy'
    );
    return {
      source: 'NSE_BHAVCOPY_MCP',
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      ...raw,
    };
  }

  async getFundamentals(symbol) {
    return {
      symbol: String(symbol || '').trim().toUpperCase(),
      available: false,
      metrics: null,
      source: 'NSE_BHAVCOPY_MCP',
      permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
      isLive: true,
      limitation: 'NSE Market Data & Bhavcopy MCP does not expose audited income statements, balance sheets, or valuation multiples.',
    };
  }

  async searchSymbols(query) {
    const raw = await this.callMcpTool(
      NSE_BHAVCOPY_MCP_URL,
      'search_symbols',
      { query },
      'nse_bhavcopy'
    );
    return raw?.matches || raw?.results || raw?.symbols || [];
  }

  checkHealth(policy) {
    const access = evaluateProviderAccess(
      {
        providerId: this.id,
        permissionCategory: this.permissionCategory,
        isLive: true,
        isSynthetic: false,
        configured: true,
      },
      policy
    );

    const subBreakers = Object.values(this.breakers).map((b) => b.status());
    const openBreaker = subBreakers.find((b) => b.state === 'circuit_open');
    const degradedBreaker = subBreakers.find((b) => b.state === 'degraded');

    return {
      provider: this.id,
      displayName: this.displayName,
      enabled: access.allowed,
      state: !access.allowed
        ? 'disabled'
        : openBreaker
          ? 'circuit_open'
          : degradedBreaker
            ? 'degraded'
            : 'healthy',
      permissionCategory: this.permissionCategory,
      isLive: true,
      isSynthetic: false,
      redistributionAllowed: false,
      failures: subBreakers.reduce((sum, b) => sum + b.failures, 0),
      lastError: subBreakers.map((b) => b.lastError).filter(Boolean).join('; ') || null,
      subProviders: subBreakers,
      reason: access.reason || 'Enabled for private development/testing subject to NSE MCP terms.',
    };
  }
}
