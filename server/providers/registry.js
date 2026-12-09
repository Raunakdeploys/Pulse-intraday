import { HistoricalDatasetProvider } from './adapters/historicalDatasetProvider.js';
import { LicensedMarketDataProvider } from './adapters/licensedMarketDataProvider.js';
import { NseMcpProvider } from './adapters/nseMcpProvider.js';
import { SyntheticDemoProvider } from './adapters/syntheticDemoProvider.js';
import { ProviderUnavailableError, getStaleThresholdSeconds } from './adapters/baseProvider.js';
import {
  assertPublicDisplayPermitted,
  getMarketDataPolicy,
  isPermissionApprovedForPublic,
} from './policy.js';

export class MarketDataProviderRegistry {
  constructor({
    policy = null,
    fetchImpl = globalThis.fetch,
    timeoutMs = 6000,
    staleThresholdSeconds = getStaleThresholdSeconds(),
    datasetDir = process.env.HISTORICAL_DATASET_DIR || '',
    syntheticFixtures = null,
    licensedOptions = {},
    providers = null,
  } = {}) {
    this.policy = policy ? Object.freeze({ ...getMarketDataPolicy(), ...policy }) : getMarketDataPolicy();
    this.staleThresholdSeconds = staleThresholdSeconds;

    if (providers) {
      this.providers = { ...providers };
    } else {
      this.providers = {
        historical_dataset: new HistoricalDatasetProvider({ datasetDir, staleThresholdSeconds }),
        synthetic_demo: new SyntheticDemoProvider({ staleThresholdSeconds, syntheticFixtures }),
        nse_mcp: new NseMcpProvider({ fetchImpl, timeoutMs, staleThresholdSeconds }),
        licensed_provider: new LicensedMarketDataProvider({ ...licensedOptions, staleThresholdSeconds }),
      };
    }

    this.cache = new Map();
  }

  getPolicy() {
    return this.policy;
  }

  getHealthStatus() {
    return Object.values(this.providers).map((adapter) => {
      const status = adapter.checkHealth(this.policy);
      return {
        ...status,
        publicDisplayApproved: isPermissionApprovedForPublic(status.permissionCategory),
      };
    });
  }

  _orderedProviderIds({ allowFixture = false, context = null } = {}) {
    const mode = this.policy.marketDataMode;
    const isPublic = context === 'public' || (context !== 'internal' && this.policy.isPublicDeployment);

    let candidateIds;
    if (mode === 'demo') {
      candidateIds = ['historical_dataset', 'synthetic_demo'];
    } else if (mode === 'historical') {
      candidateIds = ['historical_dataset', ...(allowFixture ? ['synthetic_demo'] : [])];
    } else if (mode === 'live' && isPublic) {
      candidateIds = ['licensed_provider', 'historical_dataset', ...(allowFixture ? ['synthetic_demo'] : [])];
    } else {
      // private_dev or hybrid
      candidateIds = [
        'licensed_provider',
        'nse_mcp',
        'historical_dataset',
        ...(allowFixture ? ['synthetic_demo'] : []),
      ];
    }

    return candidateIds.filter((id) => {
      const adapter = this.providers[id];
      if (!adapter) return false;
      const health = adapter.checkHealth(this.policy);
      if (!health.enabled) return false;
      if (isPublic && !isPermissionApprovedForPublic(health.permissionCategory)) {
        return false;
      }
      if (id === 'synthetic_demo' && !allowFixture && mode !== 'demo') {
        return false;
      }
      return true;
    });
  }

  async _executeWithFallback(methodName, args, { allowFixture = false, context = null, subject = '' } = {}) {
    const orderedIds = this._orderedProviderIds({ allowFixture, context });
    const errors = [];

    for (const id of orderedIds) {
      const adapter = this.providers[id];
      try {
        const result = await adapter[methodName](...args);
        assertPublicDisplayPermitted(result, this.policy, context);
        return result;
      } catch (err) {
        errors.push(`${id}: ${err.message}`);
      }
    }

    const detail = errors.length > 0 ? errors.join('; ') : 'no permitted or enabled providers configured for current mode';
    throw new ProviderUnavailableError(
      `Market data unavailable${subject ? ` for ${subject}` : ''}. ${detail}.`,
      { code: 'MARKET_DATA_UNAVAILABLE', status: 503 }
    );
  }

  async getQuote(symbol, { allowFixture = false, context = null } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const cacheKey = `quote:${cleanSymbol}:${allowFixture}:${context || 'auto'}:${this.policy.appMode}:${this.policy.marketDataMode}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const result = await this._executeWithFallback('getQuote', [cleanSymbol, { allowFixture }], {
      allowFixture,
      context,
      subject: cleanSymbol,
    });
    if (!result?.normalized?.isDemoFixture) {
      this.cache.set(cacheKey, { at: Date.now(), value: result });
    }
    return result;
  }

  async getIndexData(indexName = 'NIFTY 50', { allowFixture = false, context = null } = {}) {
    const cleanIndex = String(indexName || 'NIFTY 50').trim().toUpperCase();
    const normIndex = cleanIndex === 'NIFTY50' ? 'NIFTY 50' : cleanIndex;
    const cacheKey = `index:${normIndex}:${allowFixture}:${context || 'auto'}:${this.policy.appMode}:${this.policy.marketDataMode}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const result = await this._executeWithFallback('getIndexData', [normIndex, { allowFixture }], {
      allowFixture,
      context,
      subject: normIndex,
    });
    if (!result?.normalized?.isDemoFixture) {
      this.cache.set(cacheKey, { at: Date.now(), value: result });
    }
    return result;
  }

  async getBenchmarkQuote(options = {}) {
    return this.getIndexData('NIFTY 50', options);
  }

  async getHistory(symbol, months = 3, { allowFixture = false, context = null } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const cacheKey = `history:${cleanSymbol}:${months}:${allowFixture}:${context || 'auto'}:${this.policy.appMode}:${this.policy.marketDataMode}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 300000) {
      return cached.value;
    }

    const result = await this._executeWithFallback('getHistory', [cleanSymbol, months], {
      allowFixture,
      context,
      subject: `${cleanSymbol} history`,
    });
    if (!result?.isDemoFixture) {
      this.cache.set(cacheKey, { at: Date.now(), value: result });
    }
    return result;
  }

  async getCorporateActions(symbol, { allowFixture = true, context = null } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    try {
      return await this._executeWithFallback('getCorporateActions', [cleanSymbol], {
        allowFixture,
        context,
        subject: `${cleanSymbol} corporate actions`,
      });
    } catch (err) {
      return {
        source: 'UNAVAILABLE',
        actions: [],
        permissionCategory: this.policy.isPublicDeployment ? 'public_demo' : 'private_development',
        error: err.message,
      };
    }
  }

  async getMarketBreadth({ allowFixture = true, context = null } = {}) {
    try {
      return await this._executeWithFallback('getMarketBreadth', [], {
        allowFixture,
        context,
        subject: 'market breadth',
      });
    } catch (err) {
      return {
        source: 'UNAVAILABLE',
        available: false,
        permissionCategory: this.policy.isPublicDeployment ? 'public_demo' : 'private_development',
        error: err.message,
      };
    }
  }

  async getFundamentals(symbol, { allowFixture = true, context = null } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    try {
      return await this._executeWithFallback('getFundamentals', [cleanSymbol], {
        allowFixture,
        context,
        subject: `${cleanSymbol} fundamentals`,
      });
    } catch (err) {
      return {
        symbol: cleanSymbol,
        available: false,
        metrics: null,
        source: 'UNAVAILABLE',
        permissionCategory: this.policy.isPublicDeployment ? 'public_demo' : 'private_development',
        limitation: err.message,
      };
    }
  }

  async searchInstruments(db, query) {
    const q = String(query || '').trim().toUpperCase();
    if (!q) {
      return db.prepare('SELECT * FROM instruments WHERE active = 1 ORDER BY symbol ASC').all();
    }
    const local = db
      .prepare('SELECT * FROM instruments WHERE active = 1 AND (symbol LIKE ? OR UPPER(company_name) LIKE ?) ORDER BY symbol ASC LIMIT 20')
      .all(`%${q}%`, `%${q}%`);

    const bySymbol = new Map(local.map((row) => [row.symbol, row]));

    const nseMcp = this.providers.nse_mcp;
    if (nseMcp && nseMcp.checkHealth(this.policy).enabled && typeof nseMcp.searchSymbols === 'function') {
      try {
        const matches = await nseMcp.searchSymbols(q);
        for (const m of matches.slice(0, 15)) {
          const sym = String(m.symbol || m.SYMBOL || m).toUpperCase().trim();
          if (!sym || bySymbol.has(sym)) continue;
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
      } catch {
        // Local seeded directory remains responsive when remote directory search is unavailable
      }
    }

    return Array.from(bySymbol.values());
  }
}
