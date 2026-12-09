const EARNINGS_REGEX = /(quarter|q[1-4]|fy\d{2,4}|revenue|ebitda|profit|pat|net income|margin|results|guidance|cash flow)/i;

export function runEarningsReviewSkill(input = {}) {
  const { evidenceItems = [] } = input;
  const missingInputs = [];
  const limitations = [
    'Structured quarterly income statement / cash-flow tables are not provided by the quote MCP; only cited filings or news excerpts are inspected.',
  ];

  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trustedItems = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const earningsEvidence = trustedItems.filter((e) =>
    EARNINGS_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`)
  );

  if (earningsEvidence.length === 0) {
    missingInputs.push('verified_earnings_filings_or_quarterly_statements');
  }

  return {
    skill: 'earnings_review',
    sufficient: earningsEvidence.length > 0,
    summary:
      earningsEvidence.length > 0
        ? `Found ${earningsEvidence.length} trusted evidence item(s) referencing earnings, revenue, or margins.`
        : 'No verified quarterly revenue, margin, or cash-flow statements present in the frozen evidence packet.',
    data: {
      matchedItems: earningsEvidence.slice(0, 6).map((e) => ({
        id: e.id,
        title: e.title,
        publisher: e.publisher,
        publishedAt: e.published_at || null,
        trustStatus: e.trust_status,
        excerpt: e.excerpt,
      })),
      reportedFinancialMetricsAvailable: false,
    },
    evidenceIds: earningsEvidence.map((e) => e.id),
    missingInputs,
    limitations,
  };
}
