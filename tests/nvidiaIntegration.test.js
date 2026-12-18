import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { ensureSqliteBackendReady, initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema } from '../server/db/pulseStore.js';
import { MarketDataAdapter } from '../server/providers/marketData.js';
import {
  clearNvidiaCooldowns,
  extractReasoningAndJson,
  invokeNvidiaAsStructuredModel,
  invokeNvidiaStructured,
  isNvidiaConfigured,
  pingNvidiaNim,
  runNvidiaQuickDebate,
  runNvidiaQuickReasoning,
} from '../server/providers/nvidiaNim.js';
import { executeStructuredCallWithRetry, parseRobustJson } from '../server/orchestration/retryPolicy.js';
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

test('extractReasoningAndJson parses <think> traces, unclosed <think>, reasoning_content, and fenced JSON accurately', () => {
  const parsed = extractReasoningAndJson({
    reasoning_content: 'Step 1: check 20D return.',
    content: '<think>Step 2: verify RSI < 70.</think>\n```json\n{"stance":"Neutral","confidence":0.62}\n```',
  });
  assert.ok(parsed.reasoningTrace.includes('Step 1: check 20D return.'));
  assert.ok(parsed.reasoningTrace.includes('Step 2: verify RSI < 70.'));
  assert.equal(parsed.data.stance, 'Neutral');
  assert.equal(parsed.data.confidence, 0.62);

  const unclosed = extractReasoningAndJson({
    content: '<think>Reasoning without closing tag\n{"stance":"Bullish","confidence":0.71}',
  });
  assert.ok(unclosed.reasoningTrace.includes('Reasoning without closing tag'));
  assert.equal(unclosed.data.stance, 'Bullish');
});

test('invokeNvidiaStructured refuses cleanly when NVIDIA_API_KEY is missing and falls back across models on 404/503', async () => {
  clearNvidiaCooldowns();
  const prevKey = process.env.NVIDIA_API_KEY;
  delete process.env.NVIDIA_API_KEY;
  assert.equal(isNvidiaConfigured(), false);

  const pingMissing = await pingNvidiaNim();
  assert.equal(pingMissing.ok, false);
  assert.equal(pingMissing.status, 'not_configured');

  await assert.rejects(
    () =>
      invokeNvidiaStructured({
        primaryModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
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
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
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
    assert.equal(debateOut.modelUsed, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.ok(debateOut.reasoningTrace.includes('Checking drawdown'));

    const pingOk = await pingNvidiaNim({
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
          choices: [{ message: { content: '{"ok":true,"provider":"nvidia_nim"}' } }],
        }),
      }),
    });
    assert.equal(pingOk.ok, true);
    assert.equal(pingOk.status, 'live');
    assert.equal(pingOk.modelUsed, 'nvidia/nemotron-3.5-lightning-30b-a3b');
  } finally {
    clearNvidiaCooldowns();
    if (prevKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevKey;
  }
});

test('POST /api/analyze runs live NVIDIA reasoning & 3rd debate seat alongside Gemini without replacing Gemini', async () => {
  await ensureSqliteBackendReady();
  const db = initDatabase(':memory:');
  const adapter = createSampleMarketAdapter();
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO instruments (id, symbol, exchange, company_name, sector, created_at)
     VALUES ('inst_reliance', 'RELIANCE', 'NSE', 'Reliance Industries Limited', 'Energy', ?)`
  ).run(nowIso);
  db.prepare(
    `INSERT INTO evidence_items (
      id, instrument_id, symbol, evidence_type, title, publisher, url, canonical_url,
      published_at, retrieved_at, excerpt, full_text_or_reference, content_hash, trust_status, is_synthetic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    'ev_test_rel_1',
    'inst_reliance',
    'RELIANCE',
    'exchange_filing',
    'Reliance Industries Q4 Retail & Jio Margin Update',
    'NSE Filing',
    'https://www.nseindia.com',
    'https://www.nseindia.com',
    nowIso,
    nowIso,
    'Steady subscriber additions and retail expansion reported.',
    'Steady subscriber additions and retail expansion reported.',
    'hash_rel_1',
    'verified_exchange'
  );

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
    sawModelCInJudge = contents.includes('<MODEL_C_NVIDIA_DEBATE_CHALLENGER model="nvidia/nemotron-3.5-super-vl-120b-a12b">');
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
      modelUsed: 'nvidia/nemotron-3.5-lightning-30b-a3b',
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
      modelUsed: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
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
    ensurePulseSchema(db);
    const { token } = createSession(db, {
      email: 'demo@pulse.local',
      displayName: 'Demo Trader',
      authMode: 'demo',
      emailVerified: true,
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;

    const res = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'equity_deep_dive', symbol: 'RELIANCE' }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();

    assert.equal(sawModelCInJudge, true);
    assert.equal(json.analysis.bias, 'Bullish');
    assert.equal(json.debateModels.nvidiaDebateModel, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.equal(json.debateModels.nvidiaReasoningModel, 'nvidia/nemotron-3.5-lightning-30b-a3b');
    assert.equal(json.debateTranscript.nvidia.modelUsed, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.equal(json.nvidiaReasoning.modelUsed, 'nvidia/nemotron-3.5-lightning-30b-a3b');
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
        modelName: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        stance: 'mixed',
        summary: 'Blind spot check.',
        claims: [],
        missingEvidence: ['Q4 cash flow'],
      },
      nvidiaReasoningReport: { modelName: 'nvidia/nemotron-3.5-lightning-30b-a3b' },
      evidenceMap: new Map(),
    }
  );
  assert.equal(rec.bullModel, 'gemini-4-hydrogen');
  assert.equal(rec.bearModel, 'gemini-3.5-flash-lite');
  assert.equal(rec.nvidiaModel, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.equal(rec.nvidiaReasoningModel, 'nvidia/nemotron-3.5-lightning-30b-a3b');
  assert.ok(rec.missingEvidence.includes('Q4 cash flow'));
});

test('parseRobustJson handles reasoning tags, prose wrapping, and trailing commas, and executeStructuredCallWithRetry fails over to NVIDIA', async () => {
  const messy = `<reasoning>Checking valuation first.</reasoning>
Here is your JSON payload:
\`\`\`json
{
  "stance": "mixed",
  "confidence": 0.65,
  "tags": ["nse", "nifty50",],
}
\`\`\`
Note: check closing prices on NSE.`;
  const parsed = parseRobustJson(messy);
  assert.equal(parsed.stance, 'mixed');
  assert.deepEqual(parsed.tags, ['nse', 'nifty50']);

  // Empty response triggers fallback rotation, then cross-provider failover when all primary/fallback models fail
  const prevNvKey = process.env.NVIDIA_API_KEY;
  process.env.NVIDIA_API_KEY = 'nvapi-test-failover';
  clearNvidiaCooldowns();

  try {
    const calls = [];
    const crossRes = await executeStructuredCallWithRetry({
      invokeModelFn: async ({ modelName }) => {
        calls.push(modelName);
        if (calls.length === 1) return { text: '   ' };
        throw new Error('503 SERVICE_UNAVAILABLE');
      },
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.5-flash-lite',
      contents: 'Analyze TCS',
      systemInstruction: 'Return stance JSON',
      maxTransientRetries: 0,
      crossProviderFallbackFn: async ({ contents, systemInstruction }) =>
        invokeNvidiaAsStructuredModel({
          contents,
          systemInstruction,
          fetchImpl: async () => ({
            ok: true,
            json: async () => ({
              model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
              choices: [{ message: { content: '{"stance":"neutral","summary":"NVIDIA bridge saved run"}' } }],
            }),
          }),
        }),
    });

    assert.equal(calls.length, 2);
    assert.equal(crossRes.provider, 'nvidia_nim');
    assert.equal(crossRes.modelUsed, 'nvidia/nemotron-3.5-lightning-30b-a3b');
    assert.equal(crossRes.data.stance, 'neutral');
  } finally {
    clearNvidiaCooldowns();
    if (prevNvKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvKey;
  }
});

test('POST /api/analyze survives single advocate failure without 502 and preserves daily quota when all models fail', async () => {
  await ensureSqliteBackendReady();
  const db = initDatabase(':memory:');
  const adapter = createSampleMarketAdapter();
  ensurePulseSchema(db);
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO instruments (id, symbol, exchange, company_name, sector, created_at)
     VALUES ('inst_tcs', 'TCS', 'NSE', 'Tata Consultancy Services', 'IT Services', ?)`
  ).run(nowIso);
  db.prepare(
    `INSERT INTO evidence_items (
      id, instrument_id, symbol, evidence_type, title, publisher, url, canonical_url,
      published_at, retrieved_at, excerpt, full_text_or_reference, content_hash, trust_status, is_synthetic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    'ev_test_tcs_1',
    'inst_tcs',
    'TCS',
    'exchange_filing',
    'TCS Q4 Large Deal Pipeline Filing',
    'NSE Filing',
    'https://www.nseindia.com',
    'https://www.nseindia.com',
    nowIso,
    nowIso,
    'Steady deal pipeline reported.',
    'Steady deal pipeline reported.',
    'hash_tcs_1',
    'verified_exchange'
  );

  let mode = 'bear_fails';
  const invoke = async ({ systemInstruction }) => {
    if (mode === 'all_fail') {
      throw new Error('503 All models overloaded');
    }
    if (systemInstruction.includes('Bear / Risk & Valuation Challenger')) {
      throw new Error('429 Bear model throttled');
    }
    if (systemInstruction.includes('Bull / Setup Catalyst Advocate')) {
      return {
        text: JSON.stringify({
          stance: 'bullish',
          thesis: 'TCS deal flow supports steady relative trend.',
          keyPoints: ['Large deal visibility'],
          strongestCounterpoint: 'Margin headwinds in US retail vertical',
          confidence: 0.65,
        }),
      };
    }
    return {
      text: JSON.stringify({
        bias: 'Bullish',
        conviction: 'Moderate',
        recommendedAction: 'Wait for Closing Confirmation',
        estimatedOutperformanceProb: 0.6,
        sizingGuidance: 'Size conservatively with strict stop.',
        headline: 'TCS Resilient Debate Verdict',
        summary: 'Judge synthesized Bull thesis cleanly despite Bear advocate outage.',
        plainLanguageHindi: 'TCS में संतुलित रुझान है।',
        bullCase: 'Deal wins support revenue visibility.',
        bearCase: 'Bear advocate unavailable during run.',
        debateSummary: 'Bull advocate presented verified evidence while Bear seat failed cleanly.',
        keyLevels: ['Support ₹2,500'],
        riskChecks: ['Wait for close'],
        invalidation: 'Daily close below ₹2,500.',
        whenToBuy: ['Close above ₹2,610'],
        whenToHoldOrExit: ['Exit below ₹2,500'],
        pros: ['Verified filing'],
        cons: ['One advocate failed'],
        unresolvedDisagreements: ['Bear perspective unavailable'],
        citations: ['NSE_BHAVCOPY_MCP'],
      }),
    };
  };

  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: adapter, db, invokeModelFn: invoke }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // Use non-guest FREE account to verify exact quota accounting
    db.prepare(
      `INSERT INTO registered_accounts (email, display_name, email_verified, auth_provider, plan_tier, last_login_at, created_at, updated_at)
       VALUES ('trader@test.local', 'Test Trader', 1, 'email_otp', 'FREE', ?, ?, ?)`
    ).run(nowIso, nowIso, nowIso);
    const { token } = createSession(db, {
      email: 'trader@test.local',
      displayName: 'Test Trader',
      authMode: 'email_otp',
      emailVerified: true,
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;

    // 1. All-fail must return 502 and MUST NOT charge daily quota
    mode = 'all_fail';
    const failRes = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'equity_deep_dive', symbol: 'TCS' }),
    });
    assert.equal(failRes.status, 502);
    const acctAfterFail = db.prepare('SELECT daily_ai_used FROM registered_accounts WHERE email = ?').get('trader@test.local');
    assert.equal(acctAfterFail.daily_ai_used, 0);

    // 2. Single-advocate failure must STILL succeed (200) and then charge exactly 1 quota
    mode = 'bear_fails';
    const okRes = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'equity_deep_dive', symbol: 'TCS' }),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.debateModels.bullModel, 'gemini-4-hydrogen');
    assert.equal(okJson.debateModels.bearModel, null);
    assert.equal(okJson.debateTranscript.bear.unavailable, true);
    const acctAfterSuccess = db.prepare('SELECT daily_ai_used FROM registered_accounts WHERE email = ?').get('trader@test.local');
    assert.equal(acctAfterSuccess.daily_ai_used, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
