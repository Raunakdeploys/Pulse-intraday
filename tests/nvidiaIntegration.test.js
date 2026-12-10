import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { initDatabase } from '../server/db/database.js';
import { MarketDataAdapter } from '../server/providers/marketData.js';
import {
  clearNvidiaCooldowns,
  extractReasoningAndJson,
  invokeNvidiaStructured,
  isNvidiaConfigured,
  runNvidiaQuickDebate,
  runNvidiaQuickReasoning,
} from '../server/providers/nvidiaNim.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import { validateDebateRecord } from '../server/validators/debateSchema.js';

function createSampleMarketAdapter() {
  const adapter = new MarketDataAdapter({
    timeoutMs: 50,
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  });

  const bars = [];
  let price = 2400;
  for (let i = 0; i < 65; i++) {
    const dt = new Date(Date.now() - (65 - i) * 86400000).toISOString().slice(0, 10);
    price = Number((price * (1 + Math.sin(i * 0.4) * 0.008 + 0.0015)).toFixed(2));
    bars.push({
      date: dt,
      open: price - 10,
      high: price + 15,
      low: price - 16,
      close: price,
      volume: 1500000 + i * 25000,
    });
  }

  adapter.getQuote = async (symbol) => ({
    normalized: {
      symbol,
      exchange: 'NSE',
      lastPrice: 2600,
      previousClose: 2560,
      open: 2565,
      high: 2612,
      low: 2555,
      volume: 4200000,
      change: 40,
      changePct: 1.56,
      source: 'NSE_BHAVCOPY_MCP',
      sourceUrl: 'https://www.nseindia.com',
      sourceTimestamp: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      delaySeconds: 12,
      staleThresholdSeconds: 900,
      freshness: 'live',
      quality: 'verified_live',
      isDemoFixture: false,
      notes: [],
    },
  });

  adapter.getBenchmarkQuote = async () => ({
    normalized: {
      symbol: 'NIFTY 50',
      exchange: 'NSE',
      lastPrice: 24500,
      previousClose: 24420,
      changePct: 0.33,
      source: 'NSE_BHAVCOPY_MCP',
      sourceTimestamp: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      freshness: 'live',
      quality: 'verified_live',
      isDemoFixture: false,
    },
  });

  adapter.getHistory = async () => ({
    source: 'NSE_BHAVCOPY_MCP',
    bars,
  });

  adapter.getCorporateActions = async () => ({ source: 'NSE_BHAVCOPY_MCP', actions: [] });
  return adapter;
}

test('extractReasoningAndJson parses <think> traces, reasoning_content, and fenced JSON accurately', () => {
  const parsed = extractReasoningAndJson({
    reasoning_content: 'Step 1: check 20D return.',
    content: '<think>Step 2: verify RSI < 70.</think>\n```json\n{"stance":"Neutral","confidence":0.62}\n```',
  });
  assert.ok(parsed.reasoningTrace.includes('Step 1: check 20D return.'));
  assert.ok(parsed.reasoningTrace.includes('Step 2: verify RSI < 70.'));
  assert.equal(parsed.data.stance, 'Neutral');
  assert.equal(parsed.data.confidence, 0.62);
});

test('invokeNvidiaStructured refuses cleanly when NVIDIA_API_KEY is missing and falls back across models on 404/503', async () => {
  clearNvidiaCooldowns();
  const prevKey = process.env.NVIDIA_API_KEY;
  delete process.env.NVIDIA_API_KEY;
  assert.equal(isNvidiaConfigured(), false);

  await assert.rejects(
    () =>
      invokeNvidiaStructured({
        primaryModel: 'nvidia/llama-3.3-nemotron-super-49b-v1.5',
        systemInstruction: 'sys',
        userPrompt: 'usr',
      }),
    (err) => err.code === 'NVIDIA_KEY_MISSING'
  );

  process.env.NVIDIA_API_KEY = 'nvapi-test-token';
  assert.equal(isNvidiaConfigured(), true);
  let calls = 0;
  const mockFetch = async (_url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    if (calls === 1) {
      return { ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'overloaded' };
    }
    return {
      ok: true,
      json: async () => ({
        model: body.model,
        choices: [
          {
            message: {
              reasoning_content: 'Checked NSE quote and volatility regime.',
              content: JSON.stringify({
                stance: 'Hold',
                actionSuggestion: 'HOLD / WAIT FOR DAILY CLOSE',
                confidence: 0.61,
                headline: 'RELIANCE Second Opinion',
                reasoningSummary: 'RSI > 70 must fall soon.',
                keyObservations: ['20D momentum positive'],
                entryConditions: ['Daily close above 2615'],
                riskWarnings: ['Audited quarterly financials not in feed'],
                invalidationTrigger: 'Daily close below 2520',
              }),
            },
          },
        ],
      }),
    };
  };

  try {
    const out = await runNvidiaQuickReasoning({
      sharedContext: 'RELIANCE context',
      securityRules: 'rules',
      symbol: 'RELIANCE',
      mode: 'equity_deep_dive',
      fetchImpl: mockFetch,
    });
    assert.equal(calls, 2);
    assert.equal(out.provider, 'nvidia_nim');
    assert.ok(out.reasoningTrace.includes('Checked NSE quote'));
    assert.ok(!out.reasoningSummary.includes('must fall'));

    const debateOut = await runNvidiaQuickDebate({
      sharedContext: 'RELIANCE context',
      securityRules: 'rules',
      symbol: 'RELIANCE',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          model: 'qwen/qwq-32b',
          choices: [
            {
              message: {
                content:
                  '<think>Checking drawdown vs NIFTY 50.</think>{"stance":"mixed","thesis":"Momentum intact but financials missing.","keyPoints":["Point 1"],"strongestCounterpoint":"No Q4 filing data","confidence":0.58}',
              },
            },
          ],
        }),
      }),
    });
    assert.equal(debateOut.stance, 'mixed');
    assert.equal(debateOut.modelUsed, 'qwen/qwq-32b');
    assert.ok(debateOut.reasoningTrace.includes('Checking drawdown'));
  } finally {
    clearNvidiaCooldowns();
    if (prevKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevKey;
  }
});

test('POST /api/analyze runs live NVIDIA reasoning & 3rd debate seat alongside Gemini without replacing Gemini', async () => {
  const db = initDatabase(':memory:');
  const adapter = createSampleMarketAdapter();

  let sawModelCInJudge = false;
  const mockGeminiInvoke = async ({ systemInstruction, contents }) => {
    if (systemInstruction.includes('Bull / Setup Catalyst Advocate')) {
      return {
        text: JSON.stringify({
          stance: 'bullish',
          thesis: 'RELIANCE momentum beats NIFTY 50.',
          keyPoints: ['Higher highs on NSE'],
          strongestCounterpoint: 'Needs daily closing confirmation',
          confidence: 0.68,
        }),
      };
    }
    if (systemInstruction.includes('Bear / Risk & Valuation Challenger')) {
      return {
        text: JSON.stringify({
          stance: 'bearish',
          thesis: 'Missing quarterly filing limits conviction.',
          keyPoints: ['Audited P/E not in feed'],
          strongestCounterpoint: 'Trend remains above SMA-20',
          confidence: 0.56,
        }),
      };
    }
    sawModelCInJudge = contents.includes('<MODEL_C_NVIDIA_DEBATE_CHALLENGER model="qwen/qwq-32b">');
    return {
      text: JSON.stringify({
        bias: 'Bullish',
        conviction: 'Moderate',
        recommendedAction: 'Paper Buy on Closing Confirmation',
        estimatedOutperformanceProb: 0.62,
        sizingGuidance: 'Cap size within 1.5% risk budget.',
        headline: 'RELIANCE Multi-Model Debate Verdict',
        summary: 'Gemini Bull and Bear debated alongside NVIDIA challenger.',
        plainLanguageHindi: 'RELIANCE में संतुलित तेजी है।',
        bullCase: 'Momentum outperforms NIFTY 50.',
        bearCase: 'Quarterly statements unavailable locally.',
        debateSummary: 'Bull momentum weighed against Bear & NVIDIA data-gap caution.',
        keyLevels: ['Support ₹2,520'],
        riskChecks: ['Confirm live price on NSE'],
        invalidation: 'Daily close below ₹2,520.',
        whenToBuy: ['Daily close above ₹2,610'],
        whenToHoldOrExit: ['Exit on close below ₹2,520'],
        pros: ['Positive 20D trend'],
        cons: ['Missing audited P/L'],
        unresolvedDisagreements: ['Valuation multiple unverified'],
        citations: ['NSE_BHAVCOPY_MCP'],
      }),
    };
  };

  const mockNvidiaRunner = {
    runQuickReasoning: async () => ({
      provider: 'nvidia_nim',
      modelUsed: 'nvidia/llama-3.3-nemotron-super-49b-v1.5',
      confidence: 0.64,
      stance: 'Bullish (Cautious)',
      actionSuggestion: 'BUY ON DAILY CLOSE CONFIRMATION',
      conviction: 'Moderate',
      headline: 'RELIANCE NVIDIA Reasoning Second Opinion',
      reasoningSummary: 'Quant regime supports upside while audited fundamentals gap caps sizing.',
      reasoningTrace: 'Checked volatility 20D and stop distance.',
      keyObservations: ['Price ₹2,600 above prior close ₹2,560'],
      entryConditions: ['Daily close above ₹2,610'],
      riskWarnings: ['Audited quarterly financials absent'],
      invalidationTrigger: 'Daily close below ₹2,520',
    }),
    runQuickDebate: async () => ({
      provider: 'nvidia_nim',
      modelUsed: 'qwen/qwq-32b',
      stance: 'mixed',
      thesis: 'Trend is positive, but missing quarterly margins warrant reduced sizing.',
      keyPoints: ['20D trend constructive', 'Fundamental gap requires strict stop'],
      strongestCounterpoint: 'Volume confirmation needed on breakout',
      reasoningTrace: 'Cross-examining Bull vs Bear assumptions.',
      confidence: 0.59,
    }),
  };

  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: adapter, db, invokeModelFn: mockGeminiInvoke, nvidiaRunner: mockNvidiaRunner }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const authRes = await fetch(`${base}/auth/demo`, { method: 'POST' });
    const { token } = await authRes.json();

    const res = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'equity_deep_dive', symbol: 'RELIANCE' }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();

    assert.equal(sawModelCInJudge, true);
    assert.equal(json.analysis.bias, 'Bullish');
    assert.equal(json.debateModels.nvidiaDebateModel, 'qwen/qwq-32b');
    assert.equal(json.debateModels.nvidiaReasoningModel, 'nvidia/llama-3.3-nemotron-super-49b-v1.5');
    assert.equal(json.debateTranscript.nvidia.modelUsed, 'qwen/qwq-32b');
    assert.equal(json.nvidiaReasoning.modelUsed, 'nvidia/llama-3.3-nemotron-super-49b-v1.5');
    assert.equal(json.nvidiaStatus.reasoningStatus, 'active');
    assert.equal(json.nvidiaStatus.debateStatus, 'active');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('validateDebateRecord preserves Bull/Bear fields and attaches optional NVIDIA debate metadata', () => {
  const rec = validateDebateRecord(
    {
      sharedConclusions: ['Shared point'],
      disputedClaims: [],
      moderatorSummary: 'Bull vs Bear moderated.',
    },
    {
      bullReport: { id: 'rep_bull', agent: 'bull_researcher', modelName: 'gemini-4-hydrogen', claims: [], missingEvidence: [] },
      bearReport: { id: 'rep_bear', agent: 'bear_researcher', modelName: 'gemini-3.5-flash-lite', claims: [], missingEvidence: [] },
      nvidiaDebateReport: {
        id: 'rep_nv',
        agent: 'nvidia_debate_challenger',
        modelName: 'qwen/qwq-32b',
        stance: 'mixed',
        summary: 'Blind spot check.',
        claims: [],
        missingEvidence: ['Q4 cash flow'],
      },
      nvidiaReasoningReport: { modelName: 'nvidia/llama-3.3-nemotron-super-49b-v1.5' },
      evidenceMap: new Map(),
    }
  );
  assert.equal(rec.bullModel, 'gemini-4-hydrogen');
  assert.equal(rec.bearModel, 'gemini-3.5-flash-lite');
  assert.equal(rec.nvidiaModel, 'qwen/qwq-32b');
  assert.equal(rec.nvidiaReasoningModel, 'nvidia/llama-3.3-nemotron-super-49b-v1.5');
  assert.ok(rec.missingEvidence.includes('Q4 cash flow'));
});
