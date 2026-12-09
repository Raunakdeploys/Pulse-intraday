export function runFilingReviewSkill(input = {}) {
  const { evidenceItems = [], corporateActions = [] } = input;
  const missingInputs = [];
  const limitations = [];

  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const filings = items.filter(
    (e) =>
      (e.evidence_type === 'exchange_filing' || e.trust_status === 'verified_exchange') &&
      e.trust_status !== 'quarantined_injection'
  );

  if (filings.length === 0 && (!Array.isArray(corporateActions) || corporateActions.length === 0)) {
    missingInputs.push('exchange_filings_or_corporate_actions');
    limitations.push('No exchange filings or corporate action registers found in frozen packet.');
  }

  const actions = Array.isArray(corporateActions) ? corporateActions : [];
  const recentActions = actions.slice(-6).reverse().map((a) => ({
    exDate: a.exDate || null,
    actionType: a.actionType || 'UNKNOWN',
    purpose: a.purpose || '',
    adjustmentFactor: a.adjustmentFactor ?? 1,
  }));

  return {
    skill: 'filing_review',
    sufficient: filings.length > 0 || recentActions.length > 0,
    summary:
      filings.length > 0 || recentActions.length > 0
        ? `${filings.length} exchange filing item(s) and ${recentActions.length} corporate action event(s) identified.`
        : 'No verified NSE/BSE filings or corporate actions available.',
    data: {
      filings: filings.map((f) => ({
        id: f.id,
        title: f.title,
        publisher: f.publisher,
        publishedAt: f.published_at || null,
        excerpt: f.excerpt,
      })),
      corporateActions: recentActions,
    },
    evidenceIds: filings.map((f) => f.id),
    missingInputs,
    limitations,
  };
}
