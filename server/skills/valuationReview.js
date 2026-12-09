const VALUATION_REGEX = /(p\/e|pe\s+ratio|ev\/ebitda|valuation|price\s+target|multiple|book\s+value|market\s+cap|dividend\s+yield)/i;

export function runValuationReviewSkill(input = {}) {
  const { quote = null, evidenceItems = [], fundamentals = null } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trusted = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const valuationEvidence = trusted.filter((e) => VALUATION_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`));

  const hasStructuredMultiples = Boolean(
    fundamentals &&
      (fundamentals.peRatio !== null ||
        fundamentals.pbRatio !== null ||
        fundamentals.roe !== null ||
        fundamentals.roce !== null)
  );

  const missingInputs = hasStructuredMultiples
    ? ['peer_valuation_multiples']
    : ['audited_eps_and_financial_statements', 'peer_valuation_multiples'];
  const limitations = hasStructuredMultiples
    ? [`Structured fundamentals sourced from ${fundamentals.source || 'dataset'} (${fundamentals.permissionCategory || 'historical'}); peer multiples not computed.`]
    : ['Live NSE MCP quotes do not include P/E, EV/EBITDA, or DCF cash-flow inputs. Do not fabricate valuation multiples or target prices.'];

  return {
    skill: 'valuation_review',
    sufficient: hasStructuredMultiples,
    summary: hasStructuredMultiples
      ? `Spot price ${quote?.lastPrice ?? 'N/A'}; verified dataset reports P/E ${fundamentals.peRatio ?? 'N/A'}, P/B ${fundamentals.pbRatio ?? 'N/A'}, ROE ${fundamentals.roe ?? 'N/A'}%, ROCE ${fundamentals.roce ?? 'N/A'}%.`
      : valuationEvidence.length > 0
        ? `Spot price ${quote?.lastPrice ?? 'N/A'} observed; ${valuationEvidence.length} trusted item(s) mention valuation context, but full multiples/DCF inputs are absent.`
        : `Spot price ${quote?.lastPrice ?? 'N/A'} observed; valuation multiples and financial statement inputs are unavailable in this packet.`,
    data: {
      spotPrice: quote?.lastPrice ?? null,
      previousClose: quote?.previousClose ?? null,
      multiplesAvailable: hasStructuredMultiples,
      fundamentals: hasStructuredMultiples
        ? {
            eps: fundamentals.eps ?? null,
            peRatio: fundamentals.peRatio ?? null,
            pbRatio: fundamentals.pbRatio ?? null,
            roe: fundamentals.roe ?? null,
            roce: fundamentals.roce ?? null,
            debtToEquity: fundamentals.debtToEquity ?? null,
            asOfDate: fundamentals.asOfDate || null,
            source: fundamentals.source || null,
            permissionCategory: fundamentals.permissionCategory || null,
          }
        : null,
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
