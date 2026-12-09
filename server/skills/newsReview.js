const POS_RE = /(beat|surge|growth|profit|upgrade|expansion|order win|outperform|dividend|strong|approval|record)/i;
const NEG_RE = /(miss|drop|fall|downgrade|loss|investigation|penalty|decline|weak|headwind|layoff|cut|lawsuit|fraud)/i;

export function runNewsReviewSkill(input = {}) {
  const { evidenceItems = [], conflicts = [] } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const missingInputs = [];
  const limitations = [];

  const quarantined = items.filter((e) => e.trust_status === 'quarantined_injection');
  const rumours = items.filter((e) => e.trust_status === 'unverified_rumour');
  const unverified = items.filter((e) => e.trust_status === 'unverified');
  const trusted = items.filter(
    (e) =>
      e.trust_status === 'verified_exchange' ||
      e.trust_status === 'cited_news' ||
      e.trust_status === 'synthetic_fixture' ||
      e.trust_status === 'external_unvetted'
  );

  let positiveCount = 0;
  let negativeCount = 0;
  let neutralCount = 0;

const ANNOUNCEMENT_RE = /(exchange|filing|bse|nse|board|dividend|split|bonus|q[1-4]|results|sebi|rbi|regulation)/i;

  const verifiedPositive = [];
  const verifiedNegative = [];
  const verifiedNeutral = [];

  // Detect unusually repeated headlines/titles across publishers (coordinated narrative signal)
  const titleCounts = new Map();
  for (const item of trusted) {
    const text = `${item.title || ''} ${item.excerpt || ''}`;
    const pos = POS_RE.test(text);
    const neg = NEG_RE.test(text);
    const entry = {
      id: item.id,
      title: item.title,
      publisher: item.publisher,
      publishedAt: item.published_at || null,
      kind: ANNOUNCEMENT_RE.test(`${item.title || ''} ${item.evidence_type || ''}`) ? 'company_announcement' : 'market_commentary',
    };
    if (pos && !neg) {
      positiveCount += 1;
      verifiedPositive.push(entry);
    } else if (neg && !pos) {
      negativeCount += 1;
      verifiedNegative.push(entry);
    } else {
      neutralCount += 1;
      verifiedNeutral.push(entry);
    }

    const normTitle = String(item.title || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().slice(0, 48);
    if (normTitle) {
      titleCounts.set(normTitle, (titleCounts.get(normTitle) || 0) + 1);
    }
  }

  const repeatedClaims = Array.from(titleCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([prefix, count]) => ({ prefix, count }));

  if (trusted.length === 0) {
    missingInputs.push('trusted_news_or_filing_items');
    limitations.push('No trusted news or exchange items available; sentiment coverage is insufficient.');
  }
  if (quarantined.length > 0 || rumours.length > 0) {
    limitations.push(
      `Excluded ${quarantined.length} quarantined injection item(s) and ${rumours.length} unverified rumour item(s) from factual sentiment counts.`
    );
  }
  if (items.some((e) => !e.published_at)) {
    limitations.push('One or more evidence items lack a verified published_at timestamp (do not conflate retrieved_at with published_at).');
  }

  let aggregateTone = 'insufficient_evidence';
  if (trusted.length > 0) {
    if (positiveCount > 0 && negativeCount > 0) aggregateTone = 'mixed';
    else if (positiveCount > negativeCount) aggregateTone = 'positive';
    else if (negativeCount > positiveCount) aggregateTone = 'negative';
    else aggregateTone = 'neutral';
  }

  return {
    skill: 'news_review',
    sufficient: trusted.length > 0,
    summary: `Trusted items: ${trusted.length} (tone: ${aggregateTone}; positive=${positiveCount}, negative=${negativeCount}, neutral=${neutralCount}); quarantined=${quarantined.length}, rumours=${rumours.length}, unverified=${unverified.length}.`,
    data: {
      aggregateTone,
      trustedCount: trusted.length,
      positiveCount,
      negativeCount,
      neutralCount,
      verifiedPositive: verifiedPositive.slice(0, 6),
      verifiedNegative: verifiedNegative.slice(0, 6),
      verifiedNeutral: verifiedNeutral.slice(0, 6),
      quarantinedIds: quarantined.map((e) => e.id),
      rumourIds: rumours.map((e) => e.id),
      unverifiedIds: unverified.map((e) => e.id),
      repeatedClaims,
      conflictCount: Array.isArray(conflicts) ? conflicts.length : 0,
    },
    evidenceIds: trusted.map((e) => e.id),
    missingInputs,
    limitations,
  };
}
