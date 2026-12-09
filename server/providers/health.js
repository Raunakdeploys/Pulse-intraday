import { isPermissionApprovedForPublic } from './policy.js';

/**
 * Reusable Provider Health module combining live adapter circuit-breaker statuses,
 * permission-tier public redistribution checks, and SQLite dataset staleness alerts.
 */
export function getDetailedProviderHealth(registryOrAdapter, db = null) {
  const policy = typeof registryOrAdapter?.getPolicy === 'function'
    ? registryOrAdapter.getPolicy()
    : { appMode: 'public', isPublicDeployment: true, marketDataMode: 'demo', publicLiveMarketData: false, allowSyntheticData: true };
  const providers = typeof registryOrAdapter?.getHealthStatus === 'function'
    ? registryOrAdapter.getHealthStatus()
    : [];

  const healthyCount = providers.filter((p) => p.enabled && p.state === 'healthy').length;
  const degradedCount = providers.filter((p) => p.enabled && p.state === 'degraded').length;
  const openBreakersCount = providers.filter((p) => p.state === 'circuit_open').length;

  let datasetSummary = null;
  if (db) {
    const rows = db
      .prepare('SELECT category, permission_category, freshness, COUNT(*) AS cnt, MAX(last_ingested_at) AS latest FROM dataset_metadata GROUP BY category, permission_category, freshness')
      .all();
    datasetSummary = {
      totalCatalogEntries: rows.reduce((acc, r) => acc + Number(r.cnt || 0), 0),
      publicApprovedEntries: rows
        .filter((r) => isPermissionApprovedForPublic(r.permission_category))
        .reduce((acc, r) => acc + Number(r.cnt || 0), 0),
      staleEntries: rows
        .filter((r) => r.freshness === 'stale')
        .reduce((acc, r) => acc + Number(r.cnt || 0), 0),
      breakdown: rows,
    };
  }

  const publicApprovedEnabled = providers.filter((p) => p.enabled && p.publicDisplayApproved);

  return {
    checkedAt: new Date().toISOString(),
    overallStatus:
      healthyCount > 0 ? (openBreakersCount > 0 || degradedCount > 0 ? 'degraded' : 'healthy') : 'unavailable',
    policy: {
      appMode: policy.appMode,
      isPublicDeployment: policy.isPublicDeployment,
      marketDataMode: policy.marketDataMode,
      publicLiveMarketData: policy.publicLiveMarketData,
      allowSyntheticData: policy.allowSyntheticData,
    },
    publicRedistributionCompliance: {
      enforced: policy.isPublicDeployment,
      publicApprovedEnabledProviders: publicApprovedEnabled.map((p) => p.provider),
      blockedPrivateOrRestrictedProviders: providers
        .filter((p) => !p.publicDisplayApproved)
        .map((p) => ({
          provider: p.provider,
          permissionCategory: p.permissionCategory,
          enabledInCurrentMode: p.enabled,
        })),
    },
    providers,
    datasetCatalogHealth: datasetSummary,
  };
}
