export function getStaleThresholdSeconds() {
  const raw = Number(process.env.STALE_THRESHOLD_SECONDS || 900);
  return Number.isFinite(raw) && raw > 0 ? raw : 900;
}

const FREQUENCY_THRESHOLD_SECONDS = Object.freeze({
  tick: 120,
  '1m': 300,
  '5m': 900,
  intraday: 900,
  snapshot: 900,
  '1d': 4 * 86400, // Daily EOD bars remain fresh across weekends/market holidays
  daily: 4 * 86400,
  weekly: 10 * 86400,
  quarterly: 120 * 86400,
  event: 365 * 86400,
});

/**
 * Parse NSE IST timestamps like "2026-12-09 16:00:28", "09-Dec-2026 15:40:00", or "2026-12-09" into ISO-8601 UTC.
 */
export function parseNseTimestampToIso(ts) {
  if (!ts || typeof ts !== 'string') return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    // End of NSE cash session (15:30 IST = 10:00 UTC)
    const d = new Date(`${trimmed}T15:30:00+05:30`);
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
  const dmy = trimmed.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{2}:\d{2})(?::(\d{2}))?)?$/);
  if (dmy && monthNames[dmy[2]]) {
    const hm = dmy[4] || '15:30';
    const sec = dmy[5] || '00';
    const d = new Date(`${dmy[3]}-${monthNames[dmy[2]]}-${dmy[1]}T${hm}:${sec}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function classifyFreshness(
  sourceTimestampIso,
  receivedAtIso = new Date().toISOString(),
  thresholdSeconds = getStaleThresholdSeconds()
) {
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

/**
 * Frequency-aware dataset freshness classifier (e.g. '1d' EOD datasets vs 'intraday' quotes).
 */
export function classifyDatasetFreshness({
  sourceTimestamp,
  ingestedAt = new Date().toISOString(),
  frequency = '1d',
  thresholdSeconds = null,
} = {}) {
  const isoTs = parseNseTimestampToIso(sourceTimestamp);
  const resolvedThreshold =
    typeof thresholdSeconds === 'number' && thresholdSeconds > 0
      ? thresholdSeconds
      : FREQUENCY_THRESHOLD_SECONDS[String(frequency || '1d').toLowerCase()] || getStaleThresholdSeconds();

  if (!isoTs) {
    return {
      sourceTimestamp: null,
      ingestedAt,
      frequency,
      delaySeconds: null,
      freshness: 'unknown',
      staleThresholdSeconds: resolvedThreshold,
    };
  }

  const sourceMs = Date.parse(isoTs);
  const ingestedMs = Date.parse(ingestedAt);
  if (Number.isNaN(sourceMs) || Number.isNaN(ingestedMs)) {
    return {
      sourceTimestamp: isoTs,
      ingestedAt,
      frequency,
      delaySeconds: null,
      freshness: 'unknown',
      staleThresholdSeconds: resolvedThreshold,
    };
  }

  const delaySeconds = Math.max(0, Math.round((ingestedMs - sourceMs) / 1000));
  let freshness = 'stale';
  if (delaySeconds <= Math.min(180, resolvedThreshold)) {
    freshness = 'fresh';
  } else if (delaySeconds <= resolvedThreshold) {
    freshness = frequency === '1d' || frequency === 'daily' || frequency === 'quarterly' ? 'fresh' : 'delayed';
  }

  return {
    sourceTimestamp: isoTs,
    ingestedAt,
    frequency,
    delaySeconds,
    freshness,
    staleThresholdSeconds: resolvedThreshold,
  };
}
