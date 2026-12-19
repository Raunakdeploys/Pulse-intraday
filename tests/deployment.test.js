import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@google/genai';
import { buildDefaultInvokeModelFn, getModelConfig, normalizeJsonSchema } from '../server/agents/researchDesk.js';
import { initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema, getSessionByToken } from '../server/db/pulseStore.js';
import {
  clearModelCooldowns,
  executeStructuredCallWithRetry,
  isModelOnCooldown,
  isNonRetryableQuotaOrMissingError,
} from '../server/orchestration/retryPolicy.js';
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

test('getModelConfig defaults to gemini-helium & gemini-3.5-flash-lite and upgrades legacy gemini-3.1-flash-lite / gemini-4-hydrogen', () => {
  const prevPrimary = process.env.MODEL_PRIMARY;
  const prevAlt = process.env.MODEL_DEBATE_ALT;
  const prevFb = process.env.MODEL_FALLBACK;
  const prevForce = process.env.FORCE_PRIMARY_MODEL;
  try {
    delete process.env.FORCE_PRIMARY_MODEL;
    process.env.MODEL_PRIMARY = 'gemini-4-hydrogen';
    process.env.MODEL_FALLBACK = 'gemini-3.1-flash-lite';
    process.env.MODEL_DEBATE_ALT = 'gemini-3.1-flash-lite';
    const cfg = getModelConfig();
    assert.equal(cfg.primaryModel, 'gemini-helium');
    assert.equal(cfg.fallbackModel, 'gemini-3.5-flash-lite');
    assert.equal(cfg.challengerModel, 'gemini-3.5-flash-lite');
    assert.equal(cfg.backupModel, 'gemini-4-hydrogen');

    process.env.FORCE_PRIMARY_MODEL = '1';
    assert.equal(getModelConfig().primaryModel, 'gemini-4-hydrogen');
  } finally {
    if (prevPrimary === undefined) delete process.env.MODEL_PRIMARY;
    else process.env.MODEL_PRIMARY = prevPrimary;
    if (prevAlt === undefined) delete process.env.MODEL_DEBATE_ALT;
    else process.env.MODEL_DEBATE_ALT = prevAlt;
    if (prevFb === undefined) delete process.env.MODEL_FALLBACK;
    else process.env.MODEL_FALLBACK = prevFb;
    if (prevForce === undefined) delete process.env.FORCE_PRIMARY_MODEL;
    else process.env.FORCE_PRIMARY_MODEL = prevForce;
  }
});

test('buildDefaultInvokeModelFn uses Interactions API with store: false and lowercase JSON schema', async () => {
  let capturedReq = null;
  const mockClient = {
    interactions: {
      create: async (req) => {
        capturedReq = req;
        return {
          output_text: '{"stance":"bullish","confidence":0.72}',
          usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150 },
        };
      },
    },
  };
  const invoke = buildDefaultInvokeModelFn(mockClient);
  const res = await invoke({
    modelName: 'gemini-helium',
    contents: 'Analyze TCS',
    systemInstruction: 'Return JSON',
    thinkingLevel: 'LOW',
    schema: {
      type: Type.OBJECT,
      properties: {
        stance: { type: Type.STRING },
        confidence: { type: Type.NUMBER },
        nested: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['stance', 'confidence', 'missingKey'],
    },
  });
  assert.equal(capturedReq.model, 'gemini-helium');
  assert.equal(capturedReq.store, false);
  assert.equal(capturedReq.system_instruction, 'Return JSON');
  assert.equal(capturedReq.generation_config.thinking_level, 'low');
  assert.equal(capturedReq.response_format.type, 'text');
  assert.equal(capturedReq.response_format.mime_type, 'application/json');
  assert.equal(capturedReq.response_format.schema.type, 'object');
  assert.equal(capturedReq.response_format.schema.properties.stance.type, 'string');
  assert.equal(capturedReq.response_format.schema.properties.nested.type, 'array');
  assert.equal(capturedReq.response_format.schema.properties.nested.items.type, 'string');
  assert.deepEqual(capturedReq.response_format.schema.required, ['stance', 'confidence']);
  assert.equal(JSON.parse(res.text).stance, 'bullish');
  assert.equal(res.usageMetadata.totalTokenCount, 150);

  const normalized = normalizeJsonSchema({ type: Type.OBJECT, properties: { ok: { type: Type.BOOLEAN } } });
  assert.equal(normalized.type, 'object');
  assert.equal(normalized.properties.ok.type, 'boolean');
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
  assert.equal(
    isNonRetryableQuotaOrMissingError(
      new Error('429 RESOURCE_EXHAUSTED: Generate content requests per day limit exceeded on Free Tier.')
    ),
    true
  );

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

test('retryPolicy fails over rapidly on 503 UNAVAILABLE high demand under tight deadline budget and handles empty text', async () => {
  clearModelCooldowns();

  // 1. Primary stalls with 503 UNAVAILABLE under tight 9s deadline -> must still fail over cleanly to fallbackModel
  let calls = [];
  const deadlineAt = Date.now() + 9000;
  const started = Date.now();
  const res = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: true,
    deadlineAt,
    retryDelayBaseMs: 50,
    invokeModelFn: async ({ modelName }) => {
      calls.push(modelName);
      if (modelName === 'gemini-4-hydrogen') {
        throw new Error(
          '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
        );
      }
      return { text: JSON.stringify({ ok: true, recoveredOn: modelName }) };
    },
  });
  const elapsed = Date.now() - started;
  assert.equal(res.data.ok, true);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
  assert.ok(elapsed < 4000, `Expected fast failover under 4s, took ${elapsed}ms`);
  assert.equal(isModelOnCooldown('gemini-4-hydrogen'), true);

  // 2. Subsequent call skips the cooled-down 503 model directly
  calls = [];
  const second = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: true,
    invokeModelFn: async ({ modelName }) => {
      calls.push(modelName);
      return { text: JSON.stringify({ ok: true, modelName }) };
    },
  });
  assert.equal(second.modelUsed, 'gemini-3.5-flash-lite');
  assert.deepEqual(calls, ['gemini-3.5-flash-lite']);

  // 3. Empty/blocked response from primary fails over cleanly to fallbackModel
  clearModelCooldowns();
  const emptyFailover = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: false,
    retryDelayBaseMs: 10,
    invokeModelFn: async ({ modelName }) => {
      if (modelName === 'gemini-4-hydrogen') {
        return { text: '' };
      }
      return { text: JSON.stringify({ ok: true, modelName }) };
    },
  });
  assert.equal(emptyFailover.data.ok, true);
  assert.equal(emptyFailover.modelUsed, 'gemini-3.5-flash-lite');
  clearModelCooldowns();
});

test('retryPolicy recovers via patient survivor retries when primary hits 503 and fallbacks hit 429 per day limit', async () => {
  clearModelCooldowns();
  assert.equal(
    isNonRetryableQuotaOrMissingError(
      new Error('429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier)')
    ),
    true
  );
  let flashLiteCalls = 0;
  let hydrogenCalls = 0;
  let heliumCalls = 0;
  let lite31Calls = 0;
  const res = await executeStructuredCallWithRetry({
    primaryModel: 'gemini-3.5-flash-lite',
    fallbackModel: 'gemini-4-hydrogen',
    contents: 'test',
    systemInstruction: 'test',
    schema: {},
    useQuotaCooldown: true,
    retryDelayBaseMs: 20,
    invokeModelFn: async ({ modelName }) => {
      if (modelName === 'gemini-4-hydrogen') {
        hydrogenCalls += 1;
        throw new Error(
          '429 RESOURCE_EXHAUSTED: Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, description: Generate content requests per day limit exceeded on Free Tier.'
        );
      }
      if (modelName === 'gemini-helium') {
        heliumCalls += 1;
        throw new Error('429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier)');
      }
      if (modelName === 'gemini-3.1-flash-lite') {
        lite31Calls += 1;
        throw new Error('429 Rate limit exceeded for model gemini-3.1-flash-lite (limit: 20 requests per day on Free Tier)');
      }
      flashLiteCalls += 1;
      if (flashLiteCalls <= 2) {
        throw new Error(
          '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
        );
      }
      return { text: JSON.stringify({ ok: true, survived: true, modelName }) };
    },
  });
  assert.equal(res.data.survived, true);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(hydrogenCalls, 1);
  assert.equal(heliumCalls, 1);
  assert.equal(lite31Calls, 1);
  assert.ok(flashLiteCalls >= 3);
  assert.equal(isModelOnCooldown('gemini-4-hydrogen'), true);
  assert.equal(isModelOnCooldown('gemini-helium'), true);
  assert.equal(isModelOnCooldown('gemini-3.1-flash-lite'), true);
  clearModelCooldowns();
});


