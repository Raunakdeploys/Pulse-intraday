import { sha256 } from '../db/database.js';
import { runResearchSkills } from '../skills/index.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

export function normalizeEvidenceForPacket(ev) {
  return {
    id: ev.id,
    symbol: ev.symbol,
    evidence_type: ev.evidence_type,
    title: ev.title,
    publisher: ev.publisher,
    url: ev.url || null,
    canonical_url: ev.canonical_url || null,
    published_at: ev.published_at || null,
    retrieved_at: ev.retrieved_at,
    published_at_status: ev.published_at ? 'known' : 'unknown',
    excerpt: ev.excerpt,
    content_hash: ev.content_hash,
    trust_status: ev.trust_status,
    manipulation_flags: Array.isArray(ev.manipulation_flags) ? [...ev.manipulation_flags] : [],
    is_synthetic: Boolean(ev.is_synthetic),
  };
}

export function computeEvidenceInputHash({ symbol, quote, benchmarkQuote, evidenceItems, conflicts }) {
  const sortedEv = [...(evidenceItems || [])]
    .map((e) => ({ id: e.id, hash: e.content_hash, trust: e.trust_status }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return sha256({
    symbol: String(symbol || '').toUpperCase(),
    quote: quote
      ? {
          lastPrice: quote.lastPrice ?? null,
          previousClose: quote.previousClose ?? null,
          source: quote.source ?? null,
          sourceTimestamp: quote.sourceTimestamp ?? null,
          freshness: quote.freshness ?? null,
        }
      : null,
    benchmarkQuote: benchmarkQuote
      ? {
          lastPrice: benchmarkQuote.lastPrice ?? null,
          source: benchmarkQuote.source ?? null,
          sourceTimestamp: benchmarkQuote.sourceTimestamp ?? null,
        }
      : null,
    evidence: sortedEv,
    conflicts: conflicts || [],
  });
}

export function buildFrozenEvidencePacket({
  runId,
  instrument,
  quote,
  benchmarkQuote = null,
  corporateActions = [],
  marketBreadth = null,
  marketRegime = null,
  evidenceItems = [],
  conflicts = [],
  analytics = null,
  fundamentals = null,
  existingPositions = [],
  frozenAt = new Date().toISOString(),
}) {
  const normalizedEvidence = (Array.isArray(evidenceItems) ? evidenceItems : []).map(normalizeEvidenceForPacket);

  const skills = runResearchSkills({
    instrument,
    quote,
    benchmarkQuote,
    corporateActions,
    marketBreadth,
    marketRegime,
    evidenceItems: normalizedEvidence,
    conflicts,
    analytics,
    fundamentals,
    existingPositions,
  });

  const inputHash = computeEvidenceInputHash({
    symbol: instrument?.symbol,
    quote,
    benchmarkQuote,
    evidenceItems: normalizedEvidence,
    conflicts,
  });

  const payloadWithoutHash = {
    version: 'signal-desk-packet-v2.0',
    runId,
    frozenAt,
    inputHash,
    instrument: {
      id: instrument?.id || null,
      symbol: instrument?.symbol || null,
      company_name: instrument?.company_name || null,
      exchange: instrument?.exchange || 'NSE',
      sector: instrument?.sector || 'Equities',
    },
    marketObservation: {
      stockQuote: quote
        ? {
            lastPrice: quote.lastPrice ?? null,
            previousClose: quote.previousClose ?? null,
            open: quote.open ?? null,
            high: quote.high ?? null,
            low: quote.low ?? null,
            fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh ?? null,
            fiftyTwoWeekLow: quote.fiftyTwoWeekLow ?? null,
            changePct: quote.changePct ?? null,
            volume: quote.volume ?? null,
            source: quote.source ?? null,
            sourceTimestamp: quote.sourceTimestamp ?? null,
            receivedAt: quote.receivedAt ?? null,
            freshness: quote.freshness ?? 'unknown',
            delaySeconds: quote.delaySeconds ?? null,
          }
        : null,
      benchmarkQuote: benchmarkQuote
        ? {
            symbol: 'NIFTY 50',
            lastPrice: benchmarkQuote.lastPrice ?? null,
            changePct: benchmarkQuote.changePct ?? null,
            source: benchmarkQuote.source ?? null,
            sourceTimestamp: benchmarkQuote.sourceTimestamp ?? null,
            freshness: benchmarkQuote.freshness ?? 'unknown',
          }
        : null,
      corporateActions: Array.isArray(corporateActions) ? corporateActions.slice(-10) : [],
      marketBreadth: marketBreadth || null,
      marketRegime: marketRegime || null,
    },
    analytics: analytics
      ? {
          observationCount: analytics.observationCount ?? 0,
          dataSufficient: Boolean(analytics.dataSufficient),
          metrics: analytics.metrics || {},
          dailyVol20d: analytics.dailyVol20d ?? null,
          supportResistance: analytics.supportResistance || null,
          corporateActionWarnings: analytics.corporateActionWarnings || [],
          plainLanguageSummary: analytics.plainLanguageSummary || '',
        }
      : null,
    evidenceItems: normalizedEvidence,
    conflicts: Array.isArray(conflicts) ? conflicts : [],
    skills,
  };

  const packetHash = sha256(payloadWithoutHash);
  const packet = {
    ...payloadWithoutHash,
    packetHash,
  };

  return deepFreeze(packet);
}

export function buildEvidenceMap(evidenceItems = []) {
  return new Map((Array.isArray(evidenceItems) ? evidenceItems : []).map((e) => [e.id, e]));
}

export function serializeEvidencePacket(packet) {
  return JSON.stringify(packet);
}

export function deserializeEvidencePacket(jsonStr) {
  if (!jsonStr) return null;
  try {
    const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
    return deepFreeze(parsed);
  } catch {
    return null;
  }
}
