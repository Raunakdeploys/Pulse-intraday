import { classifySectorFramework } from '../services/qualityGate.js';

const MACRO_SECTOR_REGEX = /(rbi|repo\s+rate|inflation|cpi|gdp|fed|tariff|rupee|inr|crude|sector|industry|policy|ministry|regulation|sebi|it\s+spend|credit\s+growth)/i;

export function runSectorReviewSkill(input = {}) {
  const { instrument = null, quote = null, benchmarkQuote = null, marketBreadth = null, evidenceItems = [] } = input;
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const trusted = items.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const macroItems = trusted.filter((e) => MACRO_SECTOR_REGEX.test(`${e.title || ''} ${e.excerpt || ''}`));
  const sectorFramework = classifySectorFramework(instrument?.symbol, instrument?.sector);

  const missingInputs = ['dedicated_sector_index_series'];
  const limitations = [
    'Dedicated NSE sectoral index history is not fetched separately; sector comparison relies on instrument sector metadata, market breadth, and timestamped macro/sector evidence.',
  ];

  if (!marketBreadth || marketBreadth.available === false) {
    missingInputs.push('nse_market_breadth');
  }
  if (macroItems.length === 0) {
    missingInputs.push('macro_or_sector_news_evidence');
  }

  return {
    skill: 'sector_review',
    sufficient: Boolean(instrument?.sector && (benchmarkQuote?.lastPrice !== null || macroItems.length > 0)),
    summary: `Sector: ${instrument?.sector || 'Unknown'} (${sectorFramework.label}). Stock day move ${quote?.changePct ?? 'N/A'}% vs NIFTY 50 ${benchmarkQuote?.changePct ?? 'N/A'}%; ${macroItems.length} macro/sector evidence item(s).`,
    data: {
      sector: instrument?.sector || 'Unknown',
      sectorFramework,
      stockDayChangePct: quote?.changePct ?? null,
      benchmarkDayChangePct: benchmarkQuote?.changePct ?? null,
      marketBreadth: marketBreadth || null,
      macroEvidenceIds: macroItems.map((e) => e.id),
    },
    evidenceIds: macroItems.map((e) => e.id),
    missingInputs,
    limitations,
  };
}
