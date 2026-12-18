import assert from 'node:assert/strict';
import test from 'node:test';
import { getModelConfig, isGeminiConfigured } from '../server/agents/researchDesk.js';
import { initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema, getSessionByToken } from '../server/db/pulseStore.js';
import {
  clearModelCooldowns,
  executeStructuredCallWithRetry,
  getModelTimeoutMs,
  isModelOnCooldown,
  isNonRetryableQuotaOrMissingError,
} from '../server/orchestration/retryPolicy.js';
import { clearNvidiaCooldowns, invokeNvidiaStructured, isNvidiaConfigured } from '../server/providers/nvidiaNim.js';
import { computeQuantAnalyticsFallback } from '../server/services/quantFallback.js';

test('computeQuantAnalyticsFallback produces RSI, SMA-20, volatility, and NIFTY 50 beta deterministically', () => {
  const stockBars = [];
  const benchBars = [];
  for (let i = 0; i < 35; i++) {
    const day = String(i + 1).padStart(2, '0');
    const date = `2026-10-${day}`;
    const sClose = 1200 + i * 3 + (i % 3 === 0 ? -4 : 5);
    const bClose = 25000 + i * 30 + (i % 2 === 0 ? -20 : 35);
    stockBars.push({ date, open: sClose - 2, high: sClose + 5, low: sClose - 5, close: sClose, volume: 1000 });
    benchBars.push({ date, open: bClose - 10, high: bClose + 20, low: bClose - 20, close: bClose, volume: 5000 });
  }
  const out = computeQuantAnalyticsFallback({
    symbol: 'RELIANCE',
    stock_bars: stockBars,
    benchmark_bars: benchBars,
  });
  assert.equal(out.symbol, 'RELIANCE');
  assert.equal(out.observationCount, 35);
  assert.equal(out.metrics.sma20?.sufficient, true);
  assert.ok(typeof out.metrics.sma20?.value?.sma === 'number');
  assert.equal(out.metrics.rsi14?.sufficient, true);
  assert.ok(typeof out.metrics.rsi14?.value === 'number' && out.metrics.rsi14.value >= 0 && out.metrics.rsi14.value <= 100);
  assert.equal(out.metrics.atr14?.sufficient, true);
  assert.ok(typeof out.metrics.atr14?.value?.atrPct === 'number' && out.metrics.atr14.value.atrPct > 0);
  assert.ok(typeof out.metrics.annualizedVolatility20dPct === 'number');
  assert.equal(out.metrics.betaVsNifty50?.sufficient, true);
  assert.ok(typeof out.metrics.betaVsNifty50?.value === 'number');
  assert.ok(out.plainLanguageSummary.includes('RELIANCE'));
});

test('HMAC-signed session tokens re-hydrate seamlessly on fresh serverless SQLite container', () => {
  const db1 = ensurePulseSchema(initDatabase(':memory:'));
  const sess = createSession(db1, {
    email: 'serverless@pulseintraday.in',
    displayName: 'Serverless Trader',
    authMode: 'demo',
  });
  assert.ok(sess.token.startsWith('pulse_v1.'));

  // Simulate fresh serverless instance with empty user_sessions table
  const db2 = ensurePulseSchema(initDatabase(':memory:'));
  const hydrated = getSessionByToken(db2, sess.token);
  assert.ok(hydrated);
  assert.equal(hydrated.email, 'serverless@pulseintraday.in');
  assert.equal(hydrated.displayName, 'Serverless Trader');
});

test('getModelConfig defaults to valid Gemini 4 & 3.5 models and upgrades legacy gemini-3.1-flash-lite', () => {
  const prevAlt = process.env.MODEL_DEBATE_ALT;
  const prevFb = process.env.MODEL_FALLBACK;
  try {
    process.env.MODEL_FALLBACK = 'gemini-3.1-flash-lite';
    process.env.MODEL_DEBATE_ALT = 'gemini-3.1-flash-lite';
    const cfg = getModelConfig();
    assert.equal(cfg.primaryModel, 'gemini-4-hydrogen');
    assert.equal(cfg.fallbackModel, 'gemini-3.5-flash-lite');
    assert.equal(cfg.challengerModel, 'gemini-3.5-flash-lite');
  } finally {
    if (prevAlt === undefined) delete process.env.MODEL_DEBATE_ALT;
    else process.env.MODEL_DEBATE_ALT = prevAlt;
    if (prevFb === undefined) delete process.env.MODEL_FALLBACK;
    else process.env.MODEL_FALLBACK = prevFb;
  }
});

test('retryPolicy retries transient 429 RPM quota bursts without false cooldown and fails over 404 models', async () => {
  clearModelCooldowns();
  assert.equal(
    isNonRetryableQuotaOrMissingError(
      new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for metric generate_content_free_tier_requests. Please retry in 0.2s')
    ),
    false
  );
  assert.equal(isNonRetryableQuotaOrMissingError(new Error('404 NOT_FOUND: model not found')), true);

  let transientCalls = 0;
  const recovered = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: true,
    retryDelayBaseMs: 25,
    invokeModelFn: async ({ modelName }) => {
      transientCalls += 1;
      if (transientCalls === 1) {
        throw new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for per-minute requests');
      }
      return { text: JSON.stringify({ ok: true, modelName }) };
    },
  });
  assert.equal(recovered.data.ok, true);
  assert.equal(recovered.modelUsed, 'gemini-4-hydrogen');
  assert.equal(isModelOnCooldown('gemini-4-hydrogen'), false);

  const failover = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-nonexistent-test',
    fallbackModel: 'gemini-3.5-flash-lite',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: true,
    retryDelayBaseMs: 10,
    invokeModelFn: async ({ modelName }) => {
      if (modelName === 'gemini-nonexistent-test') {
        throw new Error('404 NOT_FOUND: models/gemini-nonexistent-test is not found');
      }
      return { text: JSON.stringify({ ok: true, modelName }) };
    },
  });
  assert.equal(failover.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(isModelOnCooldown('gemini-nonexistent-test'), true);
  clearModelCooldowns();
});

test('Vercel runtime trims Gemini/NVIDIA env keys, bounds timeouts, and caps NIM fallback chain to 3 models', async () => {
  clearNvidiaCooldowns();
  const prevVercel = process.env.VERCEL;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevNvidia = process.env.NVIDIA_API_KEY;
  const prevTimeout = process.env.MODEL_TIMEOUT_MS;

  try {
    process.env.VERCEL = '1';
    delete process.env.MODEL_TIMEOUT_MS;
    process.env.GEMINI_API_KEY = '  AIza-vercel-trimmed-key\n';
    process.env.NVIDIA_API_KEY = '  nvapi-vercel-trimmed-key\n';

    assert.equal(isGeminiConfigured(), true);
    assert.equal(isNvidiaConfigured(), true);
    assert.equal(getModelTimeoutMs(), 13000);

    let attempts = 0;
    await assert.rejects(
      () =>
        invokeNvidiaStructured({
          primaryModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
          systemInstruction: 'sys',
          userPrompt: 'usr',
          fetchImpl: async () => {
            attempts += 1;
            return { ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'busy' };
          },
        }),
      /HTTP 503/
    );
    assert.equal(attempts, 3);

    // Under VERCEL=1, a Timeout error on primaryModel should rotate immediately to fallbackModel without retrying primary
    const rotatedCalls = [];
    const rotated = await executeStructuredCallWithRetry({
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.5-flash-lite',
      contents: 'test',
      systemInstruction: 'test',
      schema: {},
      maxTransientRetries: 1,
      deadlineAt: Date.now() + 15000,
      invokeModelFn: async ({ modelName }) => {
        rotatedCalls.push(modelName);
        if (modelName === 'gemini-4-hydrogen') {
          throw new Error('Timeout after 8000ms during model gemini-4-hydrogen');
        }
        return { text: JSON.stringify({ ok: true, modelName }) };
      },
    });
    assert.deepEqual(rotatedCalls, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    assert.equal(rotated.modelUsed, 'gemini-3.5-flash-lite');
  } finally {
    clearNvidiaCooldowns();
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevNvidia === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvidia;
    if (prevTimeout === undefined) delete process.env.MODEL_TIMEOUT_MS;
    else process.env.MODEL_TIMEOUT_MS = prevTimeout;
  }
});
