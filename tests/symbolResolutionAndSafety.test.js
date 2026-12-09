import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
process.env.DATABASE_PATH = ':memory:';
import { initDatabase } from '../server/db/database.js';
import { MarketDataAdapter, NSE_SYMBOL_ALIASES, normalizeSymbolInput, resolveQuickAlias } from '../server/providers/marketData.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import { computeRiskFallback } from '../server/services/quantFallback.js';

test('NSE symbol aliases and resolveSymbol map corporate renames, mergers, and company names accurately', async () => {
  assert.equal(NSE_SYMBOL_ALIASES.HDFC.symbol, 'HDFCBANK');
  assert.equal(NSE_SYMBOL_ALIASES.INFOSYS.symbol, 'INFY');
  assert.equal(NSE_SYMBOL_ALIASES.ZOMATO.symbol, 'ETERNAL');
  assert.equal(NSE_SYMBOL_ALIASES.TATAMOTORS.symbol, 'TMCV');
  assert.equal(normalizeSymbolInput('nse:tcs.ns'), 'TCS');
  assert.equal(resolveQuickAlias('TCS.NS').symbol, 'TCS');

  const db = initDatabase(':memory:');
  const offlineAdapter = new MarketDataAdapter({
    timeoutMs: 50,
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  });

  const hdfc = await offlineAdapter.resolveSymbol(db, 'HDFC');
  assert.equal(hdfc.resolvedSymbol, 'HDFCBANK');
  assert.equal(hdfc.matchedVia, 'alias');
  assert.ok(hdfc.resolutionNote.includes('HDFCBANK'));

  const infy = await offlineAdapter.resolveSymbol(db, 'Infosys');
  assert.equal(infy.resolvedSymbol, 'INFY');

  const zomato = await offlineAdapter.resolveSymbol(db, 'zomato');
  assert.equal(zomato.resolvedSymbol, 'ETERNAL');

  const tataMotors = await offlineAdapter.resolveSymbol(db, 'TATAMOTORS');
  assert.equal(tataMotors.resolvedSymbol, 'TMCV');

  const tcs = await offlineAdapter.resolveSymbol(db, 'TCS.NS');
  assert.equal(tcs.resolvedSymbol, 'TCS');

  const trent = await offlineAdapter.resolveSymbol(db, 'TRENT');
  assert.equal(trent.resolvedSymbol, 'TRENT');
  assert.equal(trent.matchedVia, 'sqlite_exact');
});

test('Pulse API never invents fake 1520 prices and enforces safety refusal when verified data is missing', async () => {
  const offlineAdapter = new MarketDataAdapter({
    timeoutMs: 50,
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  });
  // Prevent external RSS calls in unit test
  offlineAdapter.getCorporateActions = async () => ({ source: 'NSE_BHAVCOPY_MCP', actions: [] });

  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: offlineAdapter }));

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Unavailable ticker must return HTTP 404 with lastPrice: null (never 1520.00)
    const intradayRes = await fetch(`${baseUrl}/pulse/intraday?symbol=INVALID999`);
    assert.equal(intradayRes.status, 404);
    const intradayJson = await intradayRes.json();
    assert.equal(intradayJson.quote.lastPrice, null);
    assert.equal(intradayJson.quote.source, 'UNAVAILABLE');
    assert.equal(intradayJson.intraday, null);
    assert.notEqual(intradayJson.quote.lastPrice, 1520);

    // 2. Demo session token + Analyzer safety refusal on missing exchange data
    const authRes = await fetch(`${baseUrl}/auth/demo`, { method: 'POST' });
    assert.equal(authRes.status, 200);
    const { token } = await authRes.json();
    assert.ok(token);

    const analyzeRes = await fetch(`${baseUrl}/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ mode: 'equity_deep_dive', symbol: 'INVALID999' }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeJson = await analyzeRes.json();
    assert.equal(analyzeJson.insufficientData, true);
    assert.equal(analyzeJson.modelUsed, 'deterministic-safety-guardrail');
    assert.equal(analyzeJson.analysis.bias, 'Insufficient Data');
    assert.equal(analyzeJson.analysis.conviction, 'Withheld');
    assert.equal(analyzeJson.quote.lastPrice, null);
    assert.ok(analyzeJson.educationalDisclaimer.toLowerCase().includes('not sebi-registered'));
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('computeRiskFallback mirrors Python risk limits, rejections, and -15% stress testing', () => {
  // 1. Valid high-conviction acceptance
  const accepted = computeRiskFallback({
    existing_positions: [],
    current_drawdown: 0.01,
    candidate: {
      symbol: 'INFY',
      sector: 'IT Services',
      price: 1600,
      probability_outperform: 0.66,
      stance: 'outperform',
      daily_vol: 0.018,
      stale_blocked: false,
      run_id: 'run_test_1',
    },
  });
  assert.equal(accepted.paperTradingOnly, true);
  assert.equal(accepted.allocationDecision.status, 'accepted');
  assert.ok(accepted.allocationDecision.allocatedQuantity > 0);
  assert.ok(accepted.allocationDecision.allocatedWeight <= 0.2);
  assert.equal(accepted.stressTest.broadMarketShockPct, -0.15);
  assert.ok(accepted.stressTest.broadPortfolioLoss > 0);

  // 2. Low-conviction rejection (< 52%)
  const lowConviction = computeRiskFallback({
    existing_positions: [],
    current_drawdown: 0,
    candidate: {
      symbol: 'TCS',
      sector: 'IT Services',
      price: 3800,
      probability_outperform: 0.49,
      stance: 'neutral',
      daily_vol: 0.015,
      stale_blocked: false,
      run_id: 'run_test_2',
    },
  });
  assert.equal(lowConviction.allocationDecision.status, 'rejected');
  assert.ok(lowConviction.allocationDecision.riskFlags.includes('LOW_CONVICTION_NO_EDGE'));
  assert.equal(lowConviction.allocationDecision.allocatedQuantity, 0);

  // 3. Insufficient-evidence rejection
  const insuff = computeRiskFallback({
    existing_positions: [],
    current_drawdown: 0,
    candidate: {
      symbol: 'ETERNAL',
      sector: 'Consumer Tech',
      price: 250,
      probability_outperform: null,
      stance: 'insufficient_evidence',
      daily_vol: 0.025,
      stale_blocked: false,
      run_id: 'run_test_3',
    },
  });
  assert.equal(insuff.allocationDecision.status, 'rejected');
  assert.ok(insuff.allocationDecision.riskFlags.includes('INSUFFICIENT_EVIDENCE'));
  assert.equal(insuff.positions.length, 0);
});
