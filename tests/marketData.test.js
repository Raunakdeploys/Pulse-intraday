import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyFreshness,
  MarketDataAdapter,
  normalizeQuote,
  parseNseTimestampToIso,
} from '../server/providers/marketData.js';

test('parseNseTimestampToIso parses NSE IST strings accurately', () => {
  const iso = parseNseTimestampToIso('2026-12-09 16:00:28');
  assert.equal(iso, '2026-12-09T10:30:28.000Z');
});

test('normalizeQuote handles valid quote, missing timestamp, and stale quote', () => {
  const receivedAt = '2026-12-09T10:32:00.000Z';
  const fresh = normalizeQuote({
    symbol: 'RELIANCE',
    lastPrice: 1324.9,
    previousClose: 1327.1,
    volume: 1000,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: '2026-12-09 16:00:28',
    receivedAt,
    thresholdSeconds: 900,
  });
  assert.equal(fresh.freshness, 'fresh');
  assert.equal(fresh.delaySeconds, 92);
  assert.equal(fresh.change, -2.2);

  const missingTs = normalizeQuote({
    symbol: 'RELIANCE',
    lastPrice: 1324.9,
    source: 'NSE_MARKET_DATA_MCP',
    sourceTimestamp: null,
    receivedAt,
  });
  assert.equal(missingTs.freshness, 'unknown');
  assert.equal(missingTs.delaySeconds, null);

  const stale = classifyFreshness('2026-12-09T09:00:00.000Z', receivedAt, 900);
  assert.equal(stale.freshness, 'stale');
  assert.ok(stale.delaySeconds > 900);
});

test('MarketDataAdapter handles provider timeout, malformed response, and unavailable provider', async () => {
  // 1. Timeout simulation
  const timeoutAdapter = new MarketDataAdapter({
    timeoutMs: 25,
    fetchImpl: () => new Promise((_, reject) => setTimeout(() => reject(new Error('Aborted')), 5)),
  });
  await assert.rejects(() => timeoutAdapter.getQuote('TCS'), /Market data unavailable/);

  // 2. Malformed JSON response
  const malformedAdapter = new MarketDataAdapter({
    timeoutMs: 500,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ result: { content: [{ text: 'not-valid-json' }] } }),
    }),
  });
  await assert.rejects(() => malformedAdapter.getQuote('INFY'), /Market data unavailable/);

  // 3. Explicit demo fixture fallback only when allowFixture=true
  const fixtureRes = await malformedAdapter.getQuote('INFY', { allowFixture: true });
  assert.equal(fixtureRes.normalized.source, 'DEMO_FIXTURE_ONLY');
  assert.equal(fixtureRes.normalized.isDemoFixture, true);
  assert.equal(fixtureRes.normalized.lastPrice, null);
  assert.equal(fixtureRes.normalized.freshness, 'stale');
});
