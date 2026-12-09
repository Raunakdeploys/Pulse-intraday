import { runCompanySnapshotSkill } from './companySnapshot.js';
import { runEarningsReviewSkill } from './earningsReview.js';
import { runFilingReviewSkill } from './filingReview.js';
import { runBalanceSheetReviewSkill } from './balanceSheetReview.js';
import { runValuationReviewSkill } from './valuationReview.js';
import { runTechnicalReviewSkill } from './technicalReview.js';
import { runSectorReviewSkill } from './sectorReview.js';
import { runBenchmarkReviewSkill } from './benchmarkReview.js';
import { runNewsReviewSkill } from './newsReview.js';
import { runRiskReviewSkill } from './riskReview.js';

export function runResearchSkills(input = {}) {
  const companySnapshot = runCompanySnapshotSkill(input);
  const earningsReview = runEarningsReviewSkill(input);
  const filingReview = runFilingReviewSkill(input);
  const balanceSheetReview = runBalanceSheetReviewSkill(input);
  const valuationReview = runValuationReviewSkill(input);
  const technicalReview = runTechnicalReviewSkill(input);
  const sectorReview = runSectorReviewSkill(input);
  const benchmarkReview = runBenchmarkReviewSkill(input);
  const newsReview = runNewsReviewSkill(input);
  const riskReview = runRiskReviewSkill(input);

  return {
    company_snapshot: companySnapshot,
    earnings_review: earningsReview,
    filing_review: filingReview,
    balance_sheet_review: balanceSheetReview,
    valuation_review: valuationReview,
    technical_review: technicalReview,
    sector_review: sectorReview,
    benchmark_review: benchmarkReview,
    news_review: newsReview,
    risk_review: riskReview,
  };
}

export {
  runCompanySnapshotSkill,
  runEarningsReviewSkill,
  runFilingReviewSkill,
  runBalanceSheetReviewSkill,
  runValuationReviewSkill,
  runTechnicalReviewSkill,
  runSectorReviewSkill,
  runBenchmarkReviewSkill,
  runNewsReviewSkill,
  runRiskReviewSkill,
};
