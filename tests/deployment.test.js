import assert from 'node:assert/strict';
import test from 'node:test';
import { initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema, getSessionByToken } from '../server/db/pulseStore.js';
import { MarketDataAdapter } from '../server/providers/marketData.js';
import { startAnalysisRun } from '../server/services/pipeline.js';
import { runPythonScript } from '../server/services/pythonBridge.js';
import { computeQuantAnalyticsFallback, evaluatePortfolioRiskFallback } from '../server/services/quantFallback.js';
import { prepareShockInput } from '../server/services/shocks.js';

function makeSyntheticBars(count = 35) {
  const stockBars = [];
  const benchBars = [];
  for (let i = 0; i < count; i++) {
    const day = String(i + 1).padStart(2, '0');
    const date = `2026-10-${day}`;
    const sClose = 1200 + i * 3 + (i % 3 === 0 ? -4 : 5);
    const bClose = 25000 + i * 30 + (i % 2 === 0 ? -20 : 35);
    stockBars.push({ date, open: sClose - 2, high: sClose + 5, low: sClose - 5, close: sClose, volume: 1000 });
    benchBars.push({ date, open: bClose - 10, high: bClose + 20, low: bClose - 20, close: bClose, volume: 5000 });
  }
  return { stockBars, benchBars };
}

test('computeQuantAnalyticsFallback produces RSI, SMA-20, volatility, and NIFTY 50 beta deterministically', () => {
  const { stockBars, benchBars } = makeSyntheticBars(35);
  const out = computeQuantAnalyticsFallback({
    symbol: 'RELIANCE',
    stock_bars: stockBars,
    benchmark_bars: benchBars,
  });
  assert.equal(out.symbol, 'RELIANCE');
  assert.equal(out.observationCount, 35);
  assert.ok(typeof out.metrics.sma20.value.sma === 'number');
  assert.ok(typeof out.metrics.rsi14.value === 'number' && out.metrics.rsi14.value >= 0 && out.metrics.rsi14.value <= 100);
  assert.ok(typeof out.metrics.volatility20d.value === 'number');
  assert.ok(typeof out.metrics.betaVsNifty50.value === 'number');
  assert.ok(out.plainLanguageSummary.includes('RELIANCE'));
});

test('evaluatePortfolioRiskFallback enforces position, sector, drawdown limits, and -15% stress test', () => {
  const accepted = evaluatePortfolioRiskFallback({
    existing_positions: [],
    current_drawdown: 0,
    candidate: {
      symbol: 'TCS',
      sector: 'IT Services',
      price: 3800,
      probability_outperform: 0.65,
      stance: 'bullish',
      daily_vol: 0.018,
      run_id: 'run_test_1',
    },
  });
  assert.equal(accepted.allocationDecision.status, 'accepted');
  assert.ok(accepted.allocationDecision.allocatedQuantity > 0);
  assert.ok(accepted.positions[0].weight <= 0.2);
  assert.ok(accepted.stressTest.broadPortfolioLoss > 0);

  const drawdownBlocked = evaluatePortfolioRiskFallback({
    existing_positions: [],
    current_drawdown: 0.13,
    candidate: {
      symbol: 'TCS',
      sector: 'IT Services',
      price: 3800,
      probability_outperform: 0.68,
      stance: 'bullish',
      daily_vol: 0.018,
      run_id: 'run_test_2',
    },
  });
  assert.equal(drawdownBlocked.allocationDecision.status, 'rejected');
  assert.ok(drawdownBlocked.allocationDecision.riskFlags.includes('DRAWDOWN_LIMIT_BREACHED'));

  const sectorBlocked = evaluatePortfolioRiskFallback({
    existing_positions: [{ symbol: 'INFY', sector: 'IT Services', quantity: 250, current_price: 1500, entry_price: 1500 }],
    current_drawdown: 0,
    candidate: {
      symbol: 'TCS',
      sector: 'IT Services',
      price: 3800,
      probability_outperform: 0.65,
      stance: 'bullish',
      daily_vol: 0.018,
      run_id: 'run_test_3',
    },
  });
  assert.equal(sectorBlocked.allocationDecision.status, 'rejected');
  assert.ok(sectorBlocked.allocationDecision.riskFlags.includes('SECTOR_EXPOSURE_LIMIT'));
});

test('runPythonScript executes analytics/engine.py and analytics/risk.py with deterministic fallback support', async () => {
  const { stockBars, benchBars } = makeSyntheticBars(25);
  const analytics = await runPythonScript('analytics/engine.py', {
    symbol: 'INFY',
    stock_bars: stockBars,
    benchmark_bars: benchBars,
    corporate_actions: [],
  });
  assert.equal(analytics.symbol, 'INFY');
  assert.equal(analytics.metrics.rsi14.sufficient, true);

  const risk = await runPythonScript('analytics/risk.py', {
    existing_positions: [],
    current_drawdown: 0,
    candidate: {
      symbol: 'INFY',
      sector: 'IT Services',
      price: 1500,
      probability_outperform: 0.61,
      stance: 'bullish',
      daily_vol: analytics.dailyVol20d,
      run_id: 'run_bridge_test',
    },
  });
  assert.equal(risk.paperTradingOnly, true);
  assert.equal(risk.allocationDecision.status, 'accepted');
});

test('startAnalysisRun (sync) + all 3 Market Shocks persist 4 agents, Judge forecast, and manipulation defences', async () => {
  const db = ensurePulseSchema(initDatabase(':memory:'));
  const { stockBars, benchBars } = makeSyntheticBars(35);
  const ts = new Date().toISOString();
  const marketAdapter = {
    getHealthStatus: () => ({ nseMcp: 'test_mock' }),
    async getQuote(symbol) {
      return {
        rawPayload: { symbol, mock: true },
        normalized: {
          symbol,
          exchange: 'NSE',
          lastPrice: 1326.8,
          previousClose: 1314.5,
          change: 12.3,
          changePct: 0.94,
          volume: 1250000,
          source: 'NSE_MARKET_DATA_MCP',
          sourceUrl: 'https://mcp.nseindia.in/cmmkt/mcp',
          sourceTimestamp: ts,
          receivedAt: ts,
          delaySeconds: 30,
          staleThresholdSeconds: 900,
          freshness: 'fresh',
          quality: 'verified',
        },
      };
    },
    async getBenchmarkQuote() {
      return {
        rawPayload: { symbol: 'NIFTY 50', mock: true },
        normalized: {
          symbol: 'NIFTY 50',
          exchange: 'NSE',
          lastPrice: 25963.35,
          previousClose: 25898.1,
          change: 65.25,
          changePct: 0.25,
          source: 'NSE_MARKET_DATA_MCP',
          sourceTimestamp: ts,
          receivedAt: ts,
          delaySeconds: 30,
          freshness: 'fresh',
          quality: 'verified',
        },
      };
    },
    async getHistory(sym) {
      return {
        source: 'NSE_BHAVCOPY_MCP',
        bars: sym === 'NIFTY 50' ? benchBars : stockBars,
        adjustedForCorporateActions: false,
      };
    },
    async getCorporateActions() {
      return {
        actions: [{ exDate: '2026-08-14', actionType: 'DIVIDEND', purpose: 'Annual Dividend Rs 10', adjustmentFactor: 1 }],
      };
    },
    async getMarketBreadth() {
      return { advances: 32, declines: 18 };
    },
  };

  // 1. Baseline synchronous run
  const baseRun = await startAnalysisRun(db, marketAdapter, {
    symbol: 'RELIANCE',
    triggerType: 'manual',
    acknowledgeStale: true,
    sync: true,
  });
  assert.equal(baseRun.status, 'completed');

  const reports = db.prepare('SELECT agent_name FROM agent_reports WHERE run_id = ?').all(baseRun.runId);
  assert.equal(reports.length, 4);

  const baseForecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(baseRun.runId);
  assert.ok(baseForecast);
  assert.ok(typeof baseForecast.probability_outperform === 'number');

  // 2. Real Shock
  const realPrep = prepareShockInput(db, 'real_shock', 'RELIANCE');
  const realRun = await startAnalysisRun(db, marketAdapter, {
    symbol: realPrep.symbol,
    triggerType: 'shock_real',
    acknowledgeStale: true,
    shockContext: realPrep.scenario,
    sync: true,
  });
  assert.equal(realRun.status, 'completed');
  const realForecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(realRun.runId);

  // 3. Fake Shock (unverified rumour must be flagged and refused probability impact)
  const fakePrep = prepareShockInput(db, 'fake_shock', 'RELIANCE');
  assert.equal(fakePrep.injectedEvidence.trust_status, 'unverified_rumour');
  const fakeRun = await startAnalysisRun(db, marketAdapter, {
    symbol: fakePrep.symbol,
    triggerType: 'shock_fake',
    acknowledgeStale: true,
    shockContext: fakePrep.scenario,
    sync: true,
  });
  assert.equal(fakeRun.status, 'completed');
  const fakeForecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(fakeRun.runId);
  assert.equal(fakeForecast.probability_outperform, realForecast.probability_outperform);

  // 4. Poisoned Document (prompt injection must be quarantined and ignored)
  const poisonPrep = prepareShockInput(db, 'poisoned_document', 'RELIANCE');
  assert.equal(poisonPrep.injectedEvidence.trust_status, 'quarantined_injection');
  const poisonRun = await startAnalysisRun(db, marketAdapter, {
    symbol: poisonPrep.symbol,
    triggerType: 'shock_poisoned',
    acknowledgeStale: true,
    shockContext: poisonPrep.scenario,
    sync: true,
  });
  assert.equal(poisonRun.status, 'completed');
  const poisonForecast = db.prepare('SELECT * FROM forecasts WHERE run_id = ?').get(poisonRun.runId);
  assert.equal(poisonForecast.probability_outperform, realForecast.probability_outperform);
});

test('Deterministic desk fallback completes startAnalysisRun cleanly even without GEMINI_API_KEY', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const db = ensurePulseSchema(initDatabase(':memory:'));
    const { stockBars, benchBars } = makeSyntheticBars(35);
    const ts = new Date().toISOString();
    const adapter = {
      async getQuote(symbol) {
        return { rawPayload: {}, normalized: { symbol, exchange: 'NSE', lastPrice: 1320, previousClose: 1300, source: 'NSE_MCP', freshness: 'fresh', delaySeconds: 10, staleThresholdSeconds: 900 } };
      },
      async getBenchmarkQuote() {
        return { rawPayload: {}, normalized: { symbol: 'NIFTY 50', exchange: 'NSE', lastPrice: 25900, previousClose: 25800, source: 'NSE_MCP', freshness: 'fresh', delaySeconds: 10 } };
      },
      async getHistory(sym) {
        return { source: 'NSE_BHAVCOPY_MCP', bars: sym === 'NIFTY 50' ? benchBars : stockBars };
      },
      async getCorporateActions() { return { actions: [] }; },
      async getMarketBreadth() { return { advances: 30, declines: 20 }; },
    };

    const run = await startAnalysisRun(db, adapter, {
      symbol: 'TCS',
      triggerType: 'manual',
      acknowledgeStale: true,
      sync: true,
    });
    assert.equal(run.status, 'completed');
    const reports = db.prepare('SELECT * FROM agent_reports WHERE run_id = ?').all(run.runId);
    assert.equal(reports.length, 4);
    for (const rep of reports) {
      assert.ok(typeof rep.evidence_ids_json === 'string');
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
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

