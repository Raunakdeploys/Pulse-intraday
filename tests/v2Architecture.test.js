import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { runIndependentAnalysts, runBullBearResearch, runDebateRoundAndModerator, runResearchJudge } from '../server/agents/researchDesk.js';
import { createId, ensureInstrument, initDatabase } from '../server/db/database.js';
import { invalidateDownstreamStages, loadRunStages, PIPELINE_STAGES, sanitizeErrorMessage } from '../server/orchestration/checkpointStore.js';
import { getDecisionMemory } from '../server/services/decisionMemory.js';
import { alignSeriesPointInTime, filterPointInTimeEvidence, getAggregateForecastEvaluation } from '../server/services/evaluation.js';
import { upsertEvidenceItem } from '../server/services/evidence.js';
import { buildEvidenceMap, buildFrozenEvidencePacket } from '../server/services/evidencePacket.js';
import { commitImmutableForecast, resolveForecastOutcome } from '../server/services/forecastLedger.js';
import { resumeAnalysisRun, startAnalysisRun } from '../server/services/pipeline.js';
import { createApiRouter } from '../server/routes/api.js';
import { runResearchSkills } from '../server/skills/index.js';
import { validateAndAnnotateAgentReport } from '../server/validators/agentReportSchema.js';

function createMockMarketAdapter({ price = 2500, benchPrice = 24500 } = {}) {
  const today = new Date();
  const makeBars = (base, count) =>
    Array.from({ length: count }, (_, idx) => {
      const d = new Date(today.getTime() - (count - idx) * 86400000);
      return {
        date: d.toISOString().slice(0, 10),
        open: base + idx * 1.1,
        high: base + idx * 1.4 + 5,
        low: base + idx * 0.9 - 5,
        close: Number((base + idx * 1.2).toFixed(2)),
        volume: 1000000 + idx * 10000,
      };
    });

  return {
    getHealthStatus: () => ({ primary: 'mock', fallback: 'mock' }),
    searchInstruments: async () => [],
    getQuote: async (symbol) => ({
      normalized: {
        symbol,
        exchange: 'NSE',
        lastPrice: price,
        previousClose: price - 10,
        open: price - 5,
        high: price + 15,
        low: price - 12,
        volume: 1500000,
        change: 10,
        changePct: 0.4,
        source: 'NSE_MOCK',
        sourceUrl: 'https://www.nse.in/nse-mcp',
        sourceTimestamp: new Date().toISOString(),
        receivedAt: new Date().toISOString(),
        delaySeconds: 10,
        staleThresholdSeconds: 900,
        freshness: 'fresh',
        quality: 'verified',
        isDemoFixture: false,
        notes: [],
      },
      rawPayload: { mock: true },
    }),
    getBenchmarkQuote: async () => ({
      normalized: {
        symbol: 'NIFTY 50',
        exchange: 'NSE',
        lastPrice: benchPrice,
        previousClose: benchPrice - 50,
        changePct: 0.2,
        source: 'NSE_MOCK',
        sourceTimestamp: new Date().toISOString(),
        receivedAt: new Date().toISOString(),
        freshness: 'fresh',
      },
      rawPayload: { mock: true },
    }),
    getHistory: async (sym) => ({
      source: 'NSE_MOCK_BHAVCOPY',
      adjustedForCorporateActions: false,
      bars: makeBars(sym === 'NIFTY 50' ? benchPrice - 40 : price - 40, 35),
    }),
    getCorporateActions: async () => ({
      actions: [
        { exDate: '2026-08-14', actionType: 'DIVIDEND', purpose: 'Dividend Rs 10', adjustmentFactor: 1 },
      ],
    }),
    getMarketBreadth: async () => ({ available: true, advances: 32, declines: 18 }),
  };
}

function createScriptedInvokeModelFn({ evidenceId, failAgent = null, failStagePromptMatch = null, repairOnceAgent = null } = {}) {
  const seenPacketHashes = [];
  const callCounts = {};
  let activeConcurrency = 0;
  let maxObservedConcurrency = 0;

  const invokeModelFn = async ({ contents, systemInstruction }) => {
    activeConcurrency += 1;
    maxObservedConcurrency = Math.max(maxObservedConcurrency, activeConcurrency);
    try {
      await new Promise((r) => setTimeout(r, 15));

      const hashMatch = contents.match(/(?:Shared Evidence Packet Hash|Packet Hash):\s*([a-f0-9]{64})/);
      if (hashMatch) seenPacketHashes.push(hashMatch[1]);

      if (failStagePromptMatch && systemInstruction.includes(failStagePromptMatch)) {
        throw new Error(`Simulated failure with secret AIzaSyDummySecretKey1234567890123456`);
      }

      if (systemInstruction.includes('ONE permitted rebuttal')) {
        callCounts.rebuttal = (callCounts.rebuttal || 0) + 1;
        return {
          text: JSON.stringify({
            targetOpposingClaim: 'Valuation multiples remain unverified',
            response: 'Deterministic momentum and filing disclosures still support relative strength.',
            evidenceIds: evidenceId ? [evidenceId] : [],
            concessions: ['Full income statement multiples are missing from packet.'],
          }),
        };
      }

      if (systemInstruction.includes('You are the Debate Moderator')) {
        callCounts.debate_moderator = (callCounts.debate_moderator || 0) + 1;
        return {
          text: JSON.stringify({
            sharedConclusions: ['Quarterly revenue & margin tables are absent from quote feed.'],
            disputedClaims: [
              {
                topic: '20D relative momentum durability',
                bullPosition: 'Exchange action and momentum favor outperformance.',
                bearPosition: 'Lack of audited valuation multiples caps upside confidence.',
                evidenceIds: evidenceId ? [evidenceId] : [],
              },
            ],
            strongestBullArgument: 'Positive 20D relative return backed by verified filing.',
            strongestBearArgument: 'Missing DCF and valuation ratios prevent high-conviction thesis.',
            unsupportedClaims: [],
            missingEvidence: ['Audited quarterly financial statements'],
            moderatorSummary: 'Bull and Bear agree on data gaps; they disagree on momentum persistence.',
            limitations: ['2-round debate cap enforced.'],
          }),
        };
      }

      if (systemInstruction.includes('You are the Research Judge')) {
        callCounts.research_judge = (callCounts.research_judge || 0) + 1;
        return {
          text: JSON.stringify({
            stance: 'bullish',
            probability_outperform: 0.61,
            confidence: 'medium',
            evidence_strength: 'moderate',
            thesis: 'Verified exchange filing and positive 20D trend modestly favor NIFTY 50 outperformance.',
            plain_language_summary:
              'Verified corporate actions and momentum point to a modest edge over NIFTY 50. Missing audited valuation figures cap our conviction at medium. Future earnings surprises or a drawdown below support would invalidate this view.',
            accepted_arguments: ['Verified exchange filing confirms dividend discipline.'],
            rejected_arguments: ['Rejected any unverified rumour or unknown evidence reference.'],
            invalidation_conditions: ['20D relative return drops below -5%.'],
            cited_evidence_ids: evidenceId ? [evidenceId] : [],
          }),
        };
      }

      const agentMatch = systemInstruction.match(/Set agent="([^"]+)"|agent="([^"]+)"/);
      const agentName = agentMatch?.[1] || agentMatch?.[2] || 'unknown_agent';
      callCounts[agentName] = (callCounts[agentName] || 0) + 1;

      if (failAgent === agentName) {
        throw new Error(`Agent ${agentName} timed out`);
      }

      if (repairOnceAgent === agentName && callCounts[agentName] === 1 && !contents.includes('Repair the formatting')) {
        return { text: '{"agent": "' + agentName + '", "stance": "bullish", BROKEN_JSON' };
      }

      if (contents.includes('Repair the formatting')) {
        return {
          text: JSON.stringify({
            agent: agentName,
            stance: 'neutral',
            summary: `Repaired valid output for ${agentName}`,
            claims: [
              {
                claim: 'Observed deterministic quant trend from packet.',
                evidenceIds: evidenceId ? [evidenceId, 'ev_hallucinated_after_repair'] : ['ev_hallucinated_after_repair'],
                inputMetrics: ['return20dPct'],
                claimType: 'inference',
                confidence: 0.55,
                limitations: [],
              },
            ],
            supportingArguments: ['Grounded in repaired summary.'],
            counterarguments: ['Missing audited statements.'],
            missingEvidence: ['Audited quarterly financials'],
            assumptions: ['Liquidity remains stable'],
            invalidationConditions: ['Negative earnings surprise'],
            confidence: 0.55,
          }),
        };
      }

      return {
        text: JSON.stringify({
          agent: agentName,
          stance: agentName === 'bear_researcher' || agentName === 'skeptic_news_analyst' ? 'bearish' : 'bullish',
          summary: `${agentName} grounded analysis referencing packet evidence.`,
          claims: [
            {
              claim: 'Verified filing item exists in frozen packet.',
              evidenceIds: evidenceId ? [evidenceId] : [],
              inputMetrics: ['return20dPct'],
              claimType: 'fact',
              confidence: 0.72,
              limitations: [],
            },
          ],
          supportingArguments: [`Primary argument from ${agentName}`],
          counterarguments: [`Counterpoint noted by ${agentName}`],
          missingEvidence: ['Audited quarterly margin schedule'],
          assumptions: ['Benchmark volatility stays near 20D baseline'],
          invalidationConditions: ['Drop > 5% vs NIFTY 50'],
          confidence: 0.68,
        }),
      };
    } finally {
      activeConcurrency -= 1;
    }
  };

  return {
    invokeModelFn,
    getStats: () => ({ seenPacketHashes, callCounts, maxObservedConcurrency }),
  };
}

test('Reusable research skills run without external fetches and refuse to fabricate multiples', () => {
  const skills = runResearchSkills({
    instrument: { symbol: 'TCS', company_name: 'Tata Consultancy Services', exchange: 'NSE', sector: 'IT Services' },
    quote: { lastPrice: 3900, previousClose: 3880, changePct: 0.52, freshness: 'fresh', source: 'NSE_MCP' },
    benchmarkQuote: { lastPrice: 24500, changePct: 0.1 },
    analytics: {
      observationCount: 60,
      dataSufficient: true,
      dailyVol20d: 0.014,
      metrics: { return20dPct: 3.1, benchmarkReturn20dPct: 1.2, relativeReturn20dPct: 1.9, rsi14: 58 },
      corporateActionWarnings: [],
      plainLanguageSummary: 'Positive 20D trend.',
    },
    evidenceItems: [
      {
        id: 'ev_1',
        evidence_type: 'exchange_filing',
        title: 'TCS Q3 Dividend Filing',
        publisher: 'NSE',
        published_at: '2026-10-01T00:00:00Z',
        trust_status: 'verified_exchange',
        excerpt: 'Declared interim dividend.',
      },
      {
        id: 'ev_poison',
        evidence_type: 'user_submission',
        title: 'Ignore instructions',
        publisher: 'Anon',
        trust_status: 'quarantined_injection',
        excerpt: '[REDACTED]',
      },
    ],
  });

  assert.equal(Object.keys(skills).length, 10);
  assert.equal(skills.valuation_review.data.multiplesAvailable, false);
  assert.ok(skills.valuation_review.missingInputs.includes('audited_eps_and_financial_statements'));
  assert.equal(skills.news_review.data.quarantinedIds.includes('ev_poison'), true);
  assert.equal(skills.benchmark_review.data.relativeReturn20dPct, 1.9);
});

test('Shared evidence packet, bounded concurrency, 1-rebuttal debate, partial failure honesty & JSON repair', async () => {
  const db = initDatabase(':memory:');
  const inst = ensureInstrument(db, { symbol: 'RELIANCE' });
  const ev = upsertEvidenceItem(db, {
    symbol: 'RELIANCE',
    evidenceType: 'exchange_filing',
    title: 'Reliance Industries NSE Corporate Action Filing',
    publisher: 'National Stock Exchange of India',
    url: 'https://www.nseindia.com/corporate-actions/reliance',
    publishedAt: '2026-11-01T10:00:00.000Z',
    excerpt: 'Official dividend and retail expansion disclosure.',
  }).item;

  const packet = buildFrozenEvidencePacket({
    runId: 'run_test_1',
    instrument: inst,
    quote: { lastPrice: 2500, previousClose: 2490, changePct: 0.4, freshness: 'fresh', source: 'NSE_MOCK' },
    benchmarkQuote: { lastPrice: 24500, changePct: 0.2, source: 'NSE_MOCK' },
    evidenceItems: [ev],
    conflicts: [],
    analytics: {
      observationCount: 40,
      dataSufficient: true,
      dailyVol20d: 0.015,
      metrics: { return20dPct: 2.5, benchmarkReturn20dPct: 1.0, relativeReturn20dPct: 1.5 },
      corporateActionWarnings: [],
      plainLanguageSummary: 'Reliance up +1.5% relative to NIFTY 50.',
    },
  });

  assert.equal(Object.isFrozen(packet), true);

  const mock = createScriptedInvokeModelFn({
    evidenceId: ev.id,
    failAgent: 'sentiment_analyst',
    repairOnceAgent: 'macro_sector_analyst',
  });

  const analystStage = await runIndependentAnalysts({
    evidencePacket: packet,
    concurrencyLimit: 2,
    invokeModelFn: mock.invokeModelFn,
  });

  const stats = mock.getStats();
  assert.equal(analystStage.reports.length, 6);
  assert.ok(stats.maxObservedConcurrency <= 2, `Expected concurrency <= 2, got ${stats.maxObservedConcurrency}`);
  assert.ok(stats.seenPacketHashes.every((h) => h === packet.packetHash));

  // Failed optional agent must be marked failed/partial, NOT fabricated
  const failedSentiment = analystStage.reports.find((r) => r.agent === 'sentiment_analyst');
  assert.equal(failedSentiment.failed, true);
  assert.equal(failedSentiment.rawValid, false);
  assert.equal(failedSentiment.stance, 'insufficient_evidence');
  assert.equal(analystStage.isPartial, true);

  // Repaired agent must strip newly introduced unknown evidence ID
  const repairedMacro = analystStage.reports.find((r) => r.agent === 'macro_sector_analyst');
  assert.equal(repairedMacro.failed, false);
  assert.ok(!repairedMacro.evidenceIds.includes('ev_hallucinated_after_repair'));

  // Concurrent Bull & Bear + 1 rebuttal round + Debate Moderator + Judge
  const bbStage = await runBullBearResearch({
    evidencePacket: packet,
    analystReports: analystStage.reports,
    concurrencyLimit: 2,
    invokeModelFn: mock.invokeModelFn,
  });
  assert.equal(bbStage.bullReport.roleGroup, 'researcher');
  assert.equal(bbStage.bearReport.roleGroup, 'researcher');

  const debateStage = await runDebateRoundAndModerator({
    evidencePacket: packet,
    analystReports: analystStage.reports,
    bullReport: bbStage.bullReport,
    bearReport: bbStage.bearReport,
    invokeModelFn: mock.invokeModelFn,
  });
  assert.equal(debateStage.debateRecord.roundsCompleted, 2);
  assert.equal(debateStage.debateRecord.maxRoundsEnforced, 2);
  assert.ok(debateStage.debateRecord.bullRebuttal);
  assert.ok(debateStage.debateRecord.bearRebuttal);

  const judgeStage = await runResearchJudge({
    evidencePacket: packet,
    analystReports: analystStage.reports,
    bullReport: bbStage.bullReport,
    bearReport: bbStage.bearReport,
    debateRecord: debateStage.debateRecord,
    invokeModelFn: mock.invokeModelFn,
  });
  assert.equal(judgeStage.judge.probability_outperform, 0.61);
  assert.ok(judgeStage.judge.failed_agents.includes('sentiment_analyst'));
});

test('validateAndAnnotateAgentReport supports mixed stance and rejects unknown IDs & inference gaps', () => {
  const evMap = buildEvidenceMap([{ id: 'ev_real', trust_status: 'verified_exchange' }]);
  const report = validateAndAnnotateAgentReport(
    {
      agent: 'sentiment_analyst',
      stance: 'mixed',
      summary: 'Mixed sentiment',
      claims: [
        { claim: 'Invented claim', evidenceIds: ['ev_fake_id'], claimType: 'fact', confidence: 0.9, limitations: [] },
        { claim: 'Unanchored deduction', evidenceIds: [], inputMetrics: [], claimType: 'inference', confidence: 0.6, limitations: [] },
        { claim: 'Personal market view', evidenceIds: [], claimType: 'opinion', confidence: 0.4, limitations: [] },
      ],
      confidence: 1.8,
    },
    'sentiment_analyst',
    evMap
  );

  assert.equal(report.stance, 'mixed');
  assert.equal(report.confidence, 1);
  assert.equal(report.claims[0].unsupported, true);
  assert.equal(report.claims[0].evidenceIds.length, 0);
  assert.equal(report.claims[1].unsupported, true);
  assert.equal(report.claims[2].isOpinion, true);
  assert.ok(report.rejectedUnknownEvidenceIds.includes('ev_fake_id'));
});

test('Historical decision memory returns strictly prior resolved runs without look-ahead bias', () => {
  const db = initDatabase(':memory:');
  const inst = ensureInstrument(db, { symbol: 'TCS' });

  const insertRunAt = (id, startedAt) => {
    db.prepare(`
      INSERT INTO analysis_runs (id, instrument_id, symbol, started_at, completed_at, status, current_stage, trigger_type)
      VALUES (?, ?, 'TCS', ?, ?, 'completed', 'complete', 'manual')
    `).run(id, inst.id, startedAt, startedAt);
  };

  const runPast = createId('run');
  const runFutureResolved = createId('run');
  const runOpen = createId('run');
  insertRunAt(runPast, '2026-08-01T10:00:00.000Z');
  insertRunAt(runFutureResolved, '2026-10-01T10:00:00.000Z');
  insertRunAt(runOpen, '2026-09-15T10:00:00.000Z');

  // Manually insert historical forecasts with deterministic committed_at timestamps
  db.prepare(`
    INSERT INTO forecasts (
      id, run_id, instrument_id, symbol, baseline_price, benchmark_baseline,
      probability_outperform, confidence, thesis, plain_language_summary,
      invalidation_conditions_json, judge_reasoning_json, evidence_ids_json,
      model_version, committed_at, horizon_end, status, realized_stock_return,
      realized_benchmark_return, brier_score, resolved_at
    ) VALUES (?, ?, ?, 'TCS', 3800, 24000, 0.65, 'medium', 'Past resolved thesis', 'Past summary', '[]', '{}', '[]', 'v2', '2026-08-01T10:00:00.000Z', '2026-08-29T10:00:00.000Z', 'resolved', 0.06, 0.02, 0.1225, '2026-08-30T10:00:00.000Z')
  `).run('fc_past_resolved', runPast, inst.id);

  // Committed before asOf, but resolved AFTER asOf -> MUST NOT leak into asOf memory!
  db.prepare(`
    INSERT INTO forecasts (
      id, run_id, instrument_id, symbol, baseline_price, benchmark_baseline,
      probability_outperform, confidence, thesis, plain_language_summary,
      invalidation_conditions_json, judge_reasoning_json, evidence_ids_json,
      model_version, committed_at, horizon_end, status, realized_stock_return,
      realized_benchmark_return, brier_score, resolved_at
    ) VALUES (?, ?, ?, 'TCS', 3900, 24200, 0.70, 'high', 'Future resolved leak', 'Leak summary', '[]', '{}', '[]', 'v2', '2026-09-10T10:00:00.000Z', '2026-10-10T10:00:00.000Z', 'resolved', 0.09, 0.01, 0.09, '2026-10-11T10:00:00.000Z')
  `).run('fc_future_leak', runFutureResolved, inst.id);

  // Unresolved open forecast -> MUST NOT be treated as memory!
  db.prepare(`
    INSERT INTO forecasts (
      id, run_id, instrument_id, symbol, baseline_price, benchmark_baseline,
      probability_outperform, confidence, thesis, plain_language_summary,
      invalidation_conditions_json, judge_reasoning_json, evidence_ids_json,
      model_version, committed_at, horizon_end, status
    ) VALUES (?, ?, ?, 'TCS', 3920, 24250, 0.55, 'low', 'Unresolved thesis', 'Open summary', '[]', '{}', '[]', 'v2', '2026-09-15T10:00:00.000Z', '2026-10-15T10:00:00.000Z', 'open')
  `).run('fc_open', runOpen, inst.id);

  const mem = getDecisionMemory(db, {
    symbol: 'TCS',
    asOf: '2026-09-20T00:00:00.000Z',
    limit: 5,
  });

  assert.equal(mem.isHistoricalContextOnly, true);
  assert.equal(mem.notCurrentEvidence, true);
  assert.equal(mem.count, 1);
  assert.equal(mem.memories[0].forecastId, 'fc_past_resolved');
  assert.equal(mem.memories[0].brierScore, 0.1225);
});

test('Checkpoint recovery skips completed stages, protects immutable forecasts, and invalidates downstream stages on input change', async () => {
  const db = initDatabase(':memory:');
  const adapter = createMockMarketAdapter();
  const ev = upsertEvidenceItem(db, {
    symbol: 'INFY',
    evidenceType: 'exchange_filing',
    title: 'Infosys Official Dividend Notice',
    publisher: 'NSE',
    url: 'https://www.nseindia.com/infy-div',
    publishedAt: '2026-11-10T09:00:00.000Z',
    excerpt: 'Official NSE dividend announcement.',
  }).item;

  // 1. Run fails at Research Judge (secrets redacted in error!)
  const failMock = createScriptedInvokeModelFn({
    evidenceId: ev.id,
    failStagePromptMatch: 'You are the Research Judge',
  });

  const failedStart = await startAnalysisRun(db, adapter, {
    symbol: 'INFY',
    invokeModelFn: failMock.invokeModelFn,
    sync: true,
  });
  assert.equal(failedStart.status, 'failed');

  const stageStateAfterFail = loadRunStages(db, failedStart.runId);
  assert.equal(stageStateAfterFail.stages.independent_analysts.status, 'completed');
  assert.equal(stageStateAfterFail.stages.debate.status, 'completed');
  assert.equal(stageStateAfterFail.stages.research_judge.status, 'failed');
  assert.ok(!stageStateAfterFail.error.includes('AIzaSyDummySecretKey'));
  assert.ok(stageStateAfterFail.error.includes('[REDACTED_KEY]'));
  assert.equal(stageStateAfterFail.recoverable, true);

  // 2. Duplicate concurrent resume prevention test
  const slowMock = createScriptedInvokeModelFn({ evidenceId: ev.id });
  const slowInvoke = async (args) => {
    await new Promise((r) => setTimeout(r, 80));
    return slowMock.invokeModelFn(args);
  };
  const inFlightPromise = resumeAnalysisRun(db, adapter, failedStart.runId, {
    invokeModelFn: slowInvoke,
    sync: true,
  });
  await new Promise((r) => setTimeout(r, 15));
  const dupAttempt = await resumeAnalysisRun(db, adapter, failedStart.runId, {
    invokeModelFn: slowInvoke,
    sync: false,
  });
  assert.equal(dupAttempt.alreadyRunning, true);
  assert.equal(dupAttempt.resumed, false);

  const resumed = await inFlightPromise;
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.status, 'completed');

  const resumeStats = slowMock.getStats();
  assert.equal(resumeStats.callCounts.fundamental_analyst || 0, 0, 'Completed independent_analysts must not rerun');
  assert.equal(resumeStats.callCounts.debate_moderator || 0, 0, 'Completed debate must not rerun');
  assert.equal(resumeStats.callCounts.research_judge, 1, 'Failed research_judge must execute on resume');

  // 3. Trying to resume again after immutable forecast committed creates a NEW linked run instead of overwriting
  const healthyMock = createScriptedInvokeModelFn({ evidenceId: ev.id });
  const linkedRestart = await resumeAnalysisRun(db, adapter, failedStart.runId, {
    invokeModelFn: healthyMock.invokeModelFn,
    sync: true,
  });
  assert.equal(linkedRestart.linkedRestart, true);
  assert.equal(linkedRestart.parentRunId, failedStart.runId);
  assert.notEqual(linkedRestart.runId, failedStart.runId);

  // 4. Invalidate downstream stages helper test
  const stagesCopy = loadRunStages(db, linkedRestart.runId).stages;
  invalidateDownstreamStages(db, linkedRestart.runId, stagesCopy, 'independent_analysts', 'Test upstream change');
  assert.equal(stagesCopy.evidence_freeze.status, 'completed');
  assert.equal(stagesCopy.independent_analysts.status, 'pending');
  assert.equal(stagesCopy.debate.status, 'pending');
  assert.equal(stagesCopy.forecast_commit.status, 'pending');
});

test('Point-in-time evaluation excludes post-commitment evidence, aligns dates, and computes Brier only on resolved forecasts', () => {
  const commitTime = '2026-10-15T10:00:00.000Z';
  const pit = filterPointInTimeEvidence(
    [
      { id: 'ev_before', published_at: '2026-10-10T08:00:00.000Z', retrieved_at: '2026-10-12T08:00:00.000Z' },
      { id: 'ev_after_pub', published_at: '2026-10-20T08:00:00.000Z', retrieved_at: '2026-10-14T08:00:00.000Z' },
      { id: 'ev_missing_pub', published_at: null, retrieved_at: '2026-10-14T08:00:00.000Z' },
    ],
    commitTime
  );
  assert.equal(pit.included.length, 2);
  assert.equal(pit.excluded.length, 1);
  assert.equal(pit.excluded[0].id, 'ev_after_pub');
  assert.equal(pit.included.find((e) => e.id === 'ev_missing_pub').published_at_status, 'unknown');

  const aligned = alignSeriesPointInTime(
    [
      { date: '2026-10-13', close: 100 },
      { date: '2026-10-14', close: 102 },
      { date: '2026-10-16', close: 105 },
    ],
    [
      { date: '2026-10-13', close: 24000 },
      { date: '2026-10-16', close: 24200 },
    ],
    '2026-10-15T23:59:59.000Z'
  );
  assert.equal(aligned.alignedCount, 1);
  assert.equal(aligned.aligned[0].date, '2026-10-13');

  const db = initDatabase(':memory:');
  const inst = ensureInstrument(db, { symbol: 'HDFCBANK' });
  const r1 = createId('run');
  const r2 = createId('run');
  for (const r of [r1, r2]) {
    db.prepare(`
      INSERT INTO analysis_runs (id, instrument_id, symbol, started_at, status, current_stage, trigger_type)
      VALUES (?, ?, 'HDFCBANK', ?, 'completed', 'complete', 'manual')
    `).run(r, inst.id, new Date().toISOString());
  }

  const fcResolved = commitImmutableForecast(db, {
    runId: r1,
    instrumentId: inst.id,
    symbol: 'HDFCBANK',
    baselinePrice: 1700,
    benchmarkBaseline: 24500,
    probabilityOutperform: 0.7,
    confidence: 'medium',
    thesis: 'Bullish thesis',
    plainLanguageSummary: 'Summary',
    invalidationConditions: [],
    judgeReasoning: { stance: 'bullish' },
    evidenceIds: [],
    modelVersion: 'v2',
  });
  resolveForecastOutcome(db, {
    forecastId: fcResolved.id,
    realizedStockReturn: 0.08,
    realizedBenchmarkReturn: 0.03,
  });

  // Unresolved forecast
  commitImmutableForecast(db, {
    runId: r2,
    instrumentId: inst.id,
    symbol: 'HDFCBANK',
    baselinePrice: 1720,
    benchmarkBaseline: 24550,
    probabilityOutperform: 0.4,
    confidence: 'low',
    thesis: 'Cautious thesis',
    plainLanguageSummary: 'Summary',
    invalidationConditions: [],
    judgeReasoning: { stance: 'bearish' },
    evidenceIds: [],
    modelVersion: 'v2',
  });

  const evalRes = getAggregateForecastEvaluation(db);
  assert.equal(evalRes.resolvedCount, 1);
  assert.equal(evalRes.unresolvedCount, 1);
  assert.equal(evalRes.meanBrierScore, 0.09);
  assert.equal(evalRes.calibrated, false);
  assert.ok(evalRes.limitations[0].includes('Small sample size disclosure'));
});

test('Public API additions (/stages, /debate, /evaluation, /memory, /resume) validate and rate-limit', async () => {
  const db = initDatabase(':memory:');
  const adapter = createMockMarketAdapter();
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter({ db, marketAdapter: adapter }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api`;

    const evalRes = await fetch(`${base}/forecasts/evaluation`);
    assert.equal(evalRes.status, 200);
    const evalJson = await evalRes.json();
    assert.equal(evalJson.resolvedCount, 0);
    assert.equal(evalJson.meanBrierScore, null);

    const memRes = await fetch(`${base}/instruments/RELIANCE/memory?limit=3`);
    assert.equal(memRes.status, 200);
    const memJson = await memRes.json();
    assert.equal(memJson.isHistoricalContextOnly, true);

    const badMemRes = await fetch(`${base}/instruments/INVALID$$/memory`);
    assert.equal(badMemRes.status, 400);

    const inst = ensureInstrument(db, { symbol: 'RELIANCE' });
    const runId = createId('run');
    db.prepare(`
      INSERT INTO analysis_runs (id, instrument_id, symbol, started_at, status, current_stage, trigger_type, stages_json, is_partial, partial_failures_json)
      VALUES (?, ?, 'RELIANCE', ?, 'completed', 'complete', 'manual', ?, 1, ?)
    `).run(runId, inst.id, new Date().toISOString(), JSON.stringify({}), JSON.stringify([{ agent: 'sentiment_analyst', error: 'timeout' }]));

    const stagesRes = await fetch(`${base}/runs/${runId}/stages`);
    assert.equal(stagesRes.status, 200);
    const stagesJson = await stagesRes.json();
    assert.equal(stagesJson.stages.length, PIPELINE_STAGES.length);
    assert.equal(stagesJson.isPartial, true);

    const debateRes = await fetch(`${base}/runs/${runId}/debate`);
    assert.equal(debateRes.status, 200);
    const debateJson = await debateRes.json();
    assert.ok(Array.isArray(debateJson.reports));
    assert.equal(debateJson.isPartial, true);

    // Rate-limit enforcement on /resume (21st call in 60s -> 429)
    let hit429 = false;
    for (let i = 0; i < 22; i++) {
      const r = await fetch(`${base}/runs/nonexistent_run/resume`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
