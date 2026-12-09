import { PERMISSION_CATEGORIES, assertPublicDisplayPermitted, isPermissionApprovedForPublic } from './policy.js';
import { MarketDataProviderRegistry } from './registry.js';

export const DATASET_CATEGORIES = Object.freeze([
  'stock_ohlcv',
  'index_data',
  'fundamentals',
  'corporate_actions',
  'market_activity',
]);

/**
 * Reusable Data Provider Management module.
 * Coordinates provider lifecycle, permission-tier routing, category capability inspection,
 * and safe public-boundary filtering across registered market-data providers.
 */
export class DataProviderManager {
  constructor(registryOrOptions = {}) {
    if (registryOrOptions instanceof MarketDataProviderRegistry) {
      this.registry = registryOrOptions;
    } else {
      this.registry = new MarketDataProviderRegistry(registryOrOptions);
    }
  }

  getPolicy() {
    return this.registry.getPolicy();
  }

  listProviders() {
    return Object.entries(this.registry.providers).map(([id, adapter]) => ({
      id,
      displayName: adapter.displayName,
      permissionCategory: adapter.permissionCategory,
      publicDisplayApproved: isPermissionApprovedForPublic(adapter.permissionCategory),
      isLive: Boolean(adapter.isLive),
      isSynthetic: Boolean(adapter.isSynthetic),
      capabilities: {
        stock_ohlcv: typeof adapter.getHistory === 'function',
        index_data: typeof adapter.getIndexData === 'function',
        fundamentals: typeof adapter.getFundamentals === 'function',
        corporate_actions: typeof adapter.getCorporateActions === 'function',
        market_activity: typeof adapter.getMarketBreadth === 'function',
      },
      health: adapter.checkHealth(this.getPolicy()),
    }));
  }

  registerProvider(id, adapter) {
    if (!id || !adapter) {
      throw new Error('Provider id and adapter instance are required.');
    }
    this.registry.providers[id] = adapter;
    this.registry.cache.clear();
    return this.listProviders();
  }

  resolvePermittedProviders({ allowFixture = false, context = null } = {}) {
    const ids = this.registry._orderedProviderIds({ allowFixture, context });
    return ids.map((id) => ({
      id,
      permissionCategory: this.registry.providers[id]?.permissionCategory || PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN,
    }));
  }

  filterPublicRows(rows = [], context = null) {
    const policy = this.getPolicy();
    const enforcePublic = context === 'public' || (context !== 'internal' && policy.isPublicDeployment);
    if (!enforcePublic) return rows;
    return (Array.isArray(rows) ? rows : []).filter((row) =>
      isPermissionApprovedForPublic(row.permission_category || row.permissionCategory)
    );
  }

  assertPayloadPublicPermitted(payload, context = null) {
    return assertPublicDisplayPermitted(payload, this.getPolicy(), context);
  }
}
