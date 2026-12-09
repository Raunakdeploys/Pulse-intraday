import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAndAnnotateAgentReport } from '../server/agents/researchDesk.js';
import { createId, ensureInstrument, initDatabase } from '../server/db/database.js';
import {
  commitImmutableForecast,
  computeBrierScore,
  getForecastHistoryForSymbol,
} from '../server/services/forecastLedger.js';

test('validateAndAnnotateAgentReport flags factual claims missing valid evidence IDs as unsupported', () => {
  const evidenceMap = new Map([
    ['ev_valid_1', { id: 'ev_valid_1', trust_status: 'verified_exchange' }],
    ['ev_poison', { id: 'ev_poison', trust_status: 'quarantined_injection' }],
  ]);

  const report = validateAndAnnotateAgentReport(
    {
      agent: 'fundamental_analyst',
      stance: 'bullish',
      summary: 'Test summary',
      claims: [
        { claim: 'NSE dividend recorded', evidenceIds: ['ev_valid_1'], claimType: 'fact', confidence: 0.8, limitations: [] },
        { claim: 'Unverified revenue claim', evidenceIds: ['ev_nonexistent'], claimType: 'fact', confidence: 0.7, limitations: [] },
        { claim: 'Claim citing quarantined input', evidenceIds: ['ev_poison'], claimType: 'fact', confidence: 0.9, limitations: [] },
      ],
      counterarguments: ['Margin risk'],
      missingEvidence: [],
      confidence: 0.75,
    },
    'fundamental_analyst',
    evidenceMap
  );

  assert.equal(report.claims[0].unsupported, false);
  assert.equal(report.claims[1].unsupported, true);
  assert.equal(report.claims[2].unsupported, true);
});

test('Forecast ledger keeps immutable versions and computes Brier scores accurately', () => {
  const db = initDatabase(':memory:');
  const inst = ensureInstrument(db, { symbol: 'INFY' });

  const createRun = (id) => {
    db.prepare(`
      INSERT INTO analysis_runs (id, instrument_id, symbol, started_at, status, current_stage, trigger_type)
      VALUES (?, ?, 'INFY', ?, 'completed', 'complete', 'manual')
    `).run(id, inst.id, new Date().toISOString());
  };

  const run1 = createId('run');
  const run2 = createId('run');
  createRun(run1);
  createRun(run2);

  const fc1 = commitImmutableForecast(db, {
    runId: run1,
    instrumentId: inst.id,
    symbol: 'INFY',
    baselinePrice: 1600,
    benchmarkBaseline: 24500,
    probabilityOutperform: 0.62,
    confidence: 'medium',
    thesis: 'Initial thesis',
    plainLanguageSummary: 'Initial summary',
    invalidationConditions: ['Drop below 1500'],
    judgeReasoning: { stance: 'bullish' },
    evidenceIds: ['ev_1'],
    modelVersion: 'gemini-4-hydrogen/v1',
  });

  const fc2 = commitImmutableForecast(db, {
    runId: run2,
    instrumentId: inst.id,
    symbol: 'INFY',
    baselinePrice: 1610,
    benchmarkBaseline: 24520,
    probabilityOutperform: 0.58,
    confidence: 'medium',
    thesis: 'Updated thesis',
    plainLanguageSummary: 'Updated summary',
    invalidationConditions: ['Drop below 1500'],
    judgeReasoning: { stance: 'bullish' },
    evidenceIds: ['ev_1', 'ev_2'],
    modelVersion: 'gemini-4-hydrogen/v1',
  });

  assert.notEqual(fc1.id, fc2.id);
  const ledger = getForecastHistoryForSymbol(db, 'INFY');
  assert.equal(ledger.forecasts.length, 2);
  assert.equal(ledger.calibration.calibrated, false);
  assert.match(ledger.calibration.disclosure, /Not enough resolved forecasts/);

  // Brier score checks
  // Forecast 0.70, stock outperformed (0.05 > 0.02 -> outcome 1) => (0.70 - 1)^2 = 0.09
  assert.equal(computeBrierScore(0.7, 0.05, 0.02), 0.09);
  // Forecast 0.70, stock underperformed (0.01 < 0.03 -> outcome 0) => (0.70 - 0)^2 = 0.49
  assert.equal(computeBrierScore(0.7, 0.01, 0.03), 0.49);
});
