const BALANCE_SHEET_REGEX = /(debt|leverage|liquidity|cash\s+reserves|net\s+cash|balance\s+sheet|working\s+capital|interest\s+coverage|credit\s+rating|capex)/i;

export function runBalanceSheetReviewSkill(input = {}) {
  const { evidenceItems = [] } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trusted = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const matches = trusted.filter((e) => BALANCE_SHEET_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`));

  const missingInputs = [];
  const limitations = [
    'Audited balance-sheet line items (total debt, cash, current ratio) are not supplied by live quote endpoints; do not fabricate leverage ratios.',
  ];
  if (matches.length === 0) {
    missingInputs.push('balance_sheet_or_liquidity_disclosures');
  }

  return {
    skill: 'balance_sheet_review',
    sufficient: matches.length > 0,
    summary:
      matches.length > 0
        ? `Identified ${matches.length} trusted evidence item(s) mentioning liquidity, debt, capex, or balance-sheet posture.`
        : 'Insufficient balance-sheet and liquidity disclosures in the current evidence packet.',
    data: {
      mentions: matches.slice(0, 5).map((m) => ({
        id: m.id,
        title: m.title,
        publishedAt: m.published_at || null,
        excerpt: m.excerpt,
      })),
      structuredBalanceSheetAvailable: false,
    },
    evidenceIds: matches.map((m) => m.id),
    missingInputs,
    limitations,
  };
}
