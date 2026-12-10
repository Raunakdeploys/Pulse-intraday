const EARNINGS_REGEX = /(quarter|q[1-4]|fy\d{2,4}|revenue|ebitda|profit|pat|net income|margin|results|guidance|cash flow)/i;

function fmtInrCr(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function runEarningsReviewSkill(input = {}) {
  const { evidenceItems = [], fundamentals = null } = input;
  const missingInputs = [];
  const hasFinancialMetrics = Boolean(
    fundamentals &&
      (fundamentals.revenue !== null ||
        fundamentals.netProfit !== null ||
        fundamentals.cashFlow?.operatingCashFlow !== null ||
        fundamentals.profitMargins?.netMarginPct !== null)
  );
  const limitations = hasFinancialMetrics
    ? [`Structured financials sourced from ${fundamentals.source || 'dataset'} (${fundamentals.fiscalPeriod || 'period'}, as-of ${fundamentals.asOfDate || 'unknown'}).`]
    : ['Structured quarterly income statement / cash-flow tables are not provided by the quote MCP; only cited filings or news excerpts are inspected.'];

  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trustedItems = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const earningsEvidence = trustedItems.filter((e) =>
    EARNINGS_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`)
  );

  if (earningsEvidence.length === 0 && !hasFinancialMetrics) {
    missingInputs.push('verified_earnings_filings_or_quarterly_statements');
  }

  return {
    skill: 'earnings_review',
    sufficient: earningsEvidence.length > 0 || hasFinancialMetrics,
    summary: hasFinancialMetrics
      ? `Verified financial dataset (${fundamentals.fiscalPeriod || 'TTM'}) reports revenue ${fmtInrCr(fundamentals.revenue)}, net profit ${fmtInrCr(fundamentals.netProfit)}, net margin ${fundamentals.profitMargins?.netMarginPct ?? 'N/A'}%, operating cash flow ${fmtInrCr(fundamentals.cashFlow?.operatingCashFlow)}.`
      : earningsEvidence.length > 0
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
      reportedFinancialMetricsAvailable: hasFinancialMetrics,
      financialMetrics: hasFinancialMetrics
        ? {
            revenue: fundamentals.revenue ?? null,
            netProfit: fundamentals.netProfit ?? null,
            revenueGrowthPct: fundamentals.revenueGrowthPct ?? null,
            earningsGrowthPct: fundamentals.earningsGrowthPct ?? null,
            profitMargins: fundamentals.profitMargins ?? null,
            cashFlow: fundamentals.cashFlow ?? null,
            fiscalPeriod: fundamentals.fiscalPeriod || null,
            asOfDate: fundamentals.asOfDate || null,
          }
        : null,
    },
    evidenceIds: earningsEvidence.map((e) => e.id),
    missingInputs,
    limitations,
  };
}
