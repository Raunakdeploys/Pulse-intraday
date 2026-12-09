import assert from 'node:assert/strict';
import test from 'node:test';
import { initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema, getSessionByToken } from '../server/db/pulseStore.js';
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
  assert.ok(typeof out.metrics.sma20 === 'number');
  assert.ok(typeof out.metrics.rsi14 === 'number' && out.metrics.rsi14 >= 0 && out.metrics.rsi14 <= 100);
  assert.ok(typeof out.metrics.annualizedVolatility20dPct === 'number');
  assert.ok(typeof out.metrics.betaVsNifty50 === 'number');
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
