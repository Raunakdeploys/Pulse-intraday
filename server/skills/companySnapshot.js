export function runCompanySnapshotSkill(input = {}) {
  const { instrument = null, quote = null, evidenceItems = [] } = input;
  const missingInputs = [];
  const limitations = [];

  if (!instrument?.symbol) missingInputs.push('instrument.symbol');
  if (!instrument?.company_name) missingInputs.push('instrument.company_name');
  if (!quote || quote.lastPrice === null || quote.lastPrice === undefined) missingInputs.push('quote.lastPrice');

  if (!instrument?.sector || instrument.sector === 'Equities' || instrument.sector === 'General') {
    limitations.push('Generic or unverified sector classification; do not infer granular sub-industry fundamentals.');
  }
  if (quote?.freshness === 'stale' || quote?.freshness === 'unknown') {
    limitations.push(`Market quote freshness is ${quote.freshness} (source: ${quote.source || 'unknown'}).`);
  }

  const verifiedEvidence = (Array.isArray(evidenceItems) ? evidenceItems : []).filter(
    (e) => e.trust_status === 'verified_exchange' || e.trust_status === 'cited_news' || e.trust_status === 'synthetic_fixture'
  );

  return {
    skill: 'company_snapshot',
    sufficient: Boolean(instrument?.symbol && quote && quote.lastPrice !== null),
    summary: instrument?.symbol
      ? `${instrument.company_name || instrument.symbol} (${instrument.exchange || 'NSE'}:${instrument.symbol}, Sector: ${instrument.sector || 'Unclassified'}) trading at ${quote?.lastPrice ?? 'N/A'} (${quote?.freshness || 'unknown'}).`
      : 'Instrument identity unavailable.',
    data: {
      symbol: instrument?.symbol || null,
      companyName: instrument?.company_name || null,
      exchange: instrument?.exchange || 'NSE',
      sector: instrument?.sector || null,
      lastPrice: quote?.lastPrice ?? null,
      previousClose: quote?.previousClose ?? null,
      changePct: quote?.changePct ?? null,
      source: quote?.source ?? null,
      sourceTimestamp: quote?.sourceTimestamp ?? null,
      freshness: quote?.freshness ?? 'unknown',
      verifiedEvidenceCount: verifiedEvidence.length,
    },
    evidenceIds: verifiedEvidence.slice(0, 5).map((e) => e.id),
    missingInputs,
    limitations,
  };
}
