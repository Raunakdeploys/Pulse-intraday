const BALANCE_SHEET_REGEX = /(debt|leverage|liquidity|cash\s+reserves|net\s+cash|balance\s+sheet|working\s+capital|interest\s+coverage|credit\s+rating|capex)/i;

function fmtInrCr(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function runBalanceSheetReviewSkill(input = {}) {
  const { evidenceItems = [], fundamentals = null } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trusted = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const matches = trusted.filter((e) => BALANCE_SHEET_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`));

  const dte = fundamentals?.debtToEquity ?? null;
  const ocf = fundamentals?.cashFlow?.operatingCashFlow ?? null;
  const fcf = fundamentals?.cashFlow?.freeCashFlow ?? null;
  const hasStructured = dte !== null || ocf !== null || fcf !== null;

  const missingInputs = [];
  const limitations = hasStructured
    ? [`Debt/Equity and cash-flow ratios sourced from ${fundamentals?.source || 'verified dataset'} (${fundamentals?.asOfDate || 'latest'}); granular debt maturity schedule requires annual report notes.`]
    : ['Audited balance-sheet line items (total debt, cash, current ratio) are not supplied by live quote endpoints; do not fabricate leverage ratios.'];
  if (!hasStructured && matches.length === 0) {
    missingInputs.push('balance_sheet_or_liquidity_disclosures');
  }

  const summary = hasStructured
    ? `Structured balance-sheet metrics (${fundamentals?.fiscalPeriod || 'TTM'}): Debt/Equity ${dte !== null ? `${dte}×` : 'N/A'}, Operating Cash Flow ${fmtInrCr(ocf)}, Free Cash Flow ${fmtInrCr(fcf)}.`
    : matches.length > 0
      ? `Identified ${matches.length} trusted evidence item(s) mentioning liquidity, debt, capex, or balance-sheet posture.`
      : 'Insufficient balance-sheet and liquidity disclosures in the current evidence packet.';

  return {
    skill: 'balance_sheet_review',
    sufficient: hasStructured || matches.length > 0,
    summary,
    data: {
      mentions: matches.slice(0, 5).map((m) => ({
        id: m.id,
        title: m.title,
        publishedAt: m.published_at || null,
        excerpt: m.excerpt,
      })),
      structuredBalanceSheetAvailable: hasStructured,
      debtToEquity: dte,
      operatingCashFlow: ocf,
      freeCashFlow: fcf,
    },
    evidenceIds: matches.map((m) => m.id),
    missingInputs,
    limitations,
  };
}
