export const PERMISSION_CATEGORIES = Object.freeze({
  PUBLIC_DEMO: 'public_demo',
  APPROVED_PUBLIC_HISTORICAL: 'approved_public_historical',
  PRIVATE_DEVELOPMENT: 'private_development',
  LICENSED_PUBLIC_FEED: 'licensed_public_feed',
  RESTRICTED_UNKNOWN: 'restricted_unknown',
});

export const VALID_PERMISSION_CATEGORIES = new Set(Object.values(PERMISSION_CATEGORIES));

export const PUBLIC_APPROVED_CATEGORIES = new Set([
  PERMISSION_CATEGORIES.PUBLIC_DEMO,
  PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
  PERMISSION_CATEGORIES.LICENSED_PUBLIC_FEED,
]);

function parseBoolEnv(raw, defaultValue) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const norm = String(raw).trim().toLowerCase();
  if (norm === 'true' || norm === '1' || norm === 'yes') return true;
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  return defaultValue;
}

/**
 * Resolves deployment and market-data permissions from environment variables or explicit overrides.
 */
export function getMarketDataPolicy(overrides = {}) {
  const rawAppMode = overrides.appMode ?? process.env.APP_MODE;
  const appMode = rawAppMode
    ? String(rawAppMode).trim().toLowerCase()
    : process.env.NODE_ENV === 'production'
      ? 'public'
      : 'private_development';

  const rawDataMode = overrides.marketDataMode ?? process.env.MARKET_DATA_MODE;
  const marketDataMode = rawDataMode
    ? String(rawDataMode).trim().toLowerCase()
    : appMode === 'public'
      ? 'demo'
      : 'private_dev';

  const publicLiveMarketData =
    typeof overrides.publicLiveMarketData === 'boolean'
      ? overrides.publicLiveMarketData
      : parseBoolEnv(process.env.PUBLIC_LIVE_MARKET_DATA, false);

  const allowSyntheticData =
    typeof overrides.allowSyntheticData === 'boolean'
      ? overrides.allowSyntheticData
      : parseBoolEnv(process.env.ALLOW_SYNTHETIC_DATA, true);

  return Object.freeze({
    appMode,
    isPublicDeployment: appMode === 'public',
    marketDataMode,
    publicLiveMarketData,
    allowSyntheticData,
  });
}

export function isPermissionApprovedForPublic(category) {
  return PUBLIC_APPROVED_CATEGORIES.has(category);
}

/**
 * Evaluates whether a given adapter + its permissionCategory is enabled under the active policy.
 */
export function evaluateProviderAccess({ providerId, permissionCategory, isLive = false, isSynthetic = false, configured = true }, policy) {
  if (!configured) {
    return {
      allowed: false,
      reason: `Provider '${providerId}' is not configured and remains disabled.`,
    };
  }

  if (!VALID_PERMISSION_CATEGORIES.has(permissionCategory)) {
    return {
      allowed: false,
      reason: `Provider '${providerId}' has unrecognized permission category '${permissionCategory}'.`,
    };
  }

  if (isSynthetic && !policy.allowSyntheticData) {
    return {
      allowed: false,
      reason: `Provider '${providerId}' disabled because ALLOW_SYNTHETIC_DATA=false.`,
    };
  }

  if (policy.isPublicDeployment) {
    if (!isPermissionApprovedForPublic(permissionCategory)) {
      return {
        allowed: false,
        reason: `Provider '${providerId}' (${permissionCategory}) is not permitted in APP_MODE=public.`,
      };
    }
    if (isLive && !policy.publicLiveMarketData) {
      return {
        allowed: false,
        reason: `Live provider '${providerId}' disabled because PUBLIC_LIVE_MARKET_DATA=false.`,
      };
    }
    if (policy.marketDataMode === 'demo' && isLive) {
      return {
        allowed: false,
        reason: `Live provider '${providerId}' disabled when MARKET_DATA_MODE=demo.`,
      };
    }
  } else if (policy.marketDataMode === 'demo' && isLive) {
    return {
      allowed: false,
      reason: `Live provider '${providerId}' disabled when MARKET_DATA_MODE=demo.`,
    };
  }

  return { allowed: true, reason: null };
}

/**
 * Enforces public endpoint boundary: blocks any payload tagged private_development or restricted_unknown
 * when APP_MODE=public (or when context='public' is requested).
 */
export function assertPublicDisplayPermitted(payload, policy = getMarketDataPolicy(), context = null) {
  const enforcePublic = context === 'public' || (context !== 'internal' && policy.isPublicDeployment);
  if (!enforcePublic || !payload) return payload;

  const category =
    payload.permissionCategory ||
    payload?.normalized?.permissionCategory ||
    PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN;

  if (!isPermissionApprovedForPublic(category)) {
    const err = new Error(
      `Public display blocked: dataset permission category '${category}' is restricted and cannot be exposed on public endpoints.`
    );
    err.status = 403;
    err.code = 'MARKET_DATA_PERMISSION_DENIED';
    throw err;
  }

  const isLivePayload =
    Boolean(payload.isLive) ||
    Boolean(payload?.normalized?.isLive) ||
    category === PERMISSION_CATEGORIES.LICENSED_PUBLIC_FEED;

  if (isLivePayload && !policy.publicLiveMarketData) {
    const err = new Error('Public live market data is disabled (PUBLIC_LIVE_MARKET_DATA=false).');
    err.status = 403;
    err.code = 'PUBLIC_LIVE_DATA_DISABLED';
    throw err;
  }

  return payload;
}
