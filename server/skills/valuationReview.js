const VALUATION_REGEX = /(p\/e|pe\s+ratio|ev\/ebitda|valuation|price\s+target|multiple|book\s+value|market\s+cap|dividend\s+yield)/i;

export function runValuationReviewSkill(input = {}) {
  const { quote = null, evidenceItems = [] } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trusted = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const valuationEvidence = trusted.filter((e) => VALUATION_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`));

  const missingInputs = ['audited_eps_and_financial_statements', 'peer_valuation_multiples'];
  const limitations = [
    'Live NSE MCP quotes do not include P/E, EV/EBITDA, or DCF cash-flow inputs. Do not fabricate valuation multiples or target prices.',
  ];

  return {
    skill: 'valuation_review',
    sufficient: false,
    summary:
      valuationEvidence.length > 0
        ? `Spot price ${quote?.lastPrice ?? 'N/A'} observed; ${valuationEvidence.length} trusted item(s) mention valuation context, but full multiples/DCF inputs are absent.`
        : `Spot price ${quote?.lastPrice ?? 'N/A'} observed; valuation multiples and financial statement inputs are unavailable in this packet.`,
    data: {
      spotPrice: quote?.lastPrice ?? null,
      previousClose: quote?.previousClose ?? null,
      multiplesAvailable: false,
      valuationMentions: valuationEvidence.slice(0, 4).map((e) => ({
        id: e.id,
        title: e.title,
        publisher: e.publisher,
      })),
    },
    evidenceIds: valuationEvidence.map((e) => e.id),
    missingInputs,
    limitations,
  };
}
