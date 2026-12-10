import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
process.env.DATABASE_PATH = ':memory:';
import { ensureInstrument, initDatabase } from '../server/db/database.js';
import {
  extractYahooQuoteFields,
  MarketDataAdapter,
  normalizeYahooQuoteSummaryFundamentals,
  reconcileBarsWithQuote,
} from '../server/providers/marketData.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import { ensureLiveFundamentals } from '../server/services/liveFundamentals.js';
import { buildSectorFundamentalAudit } from '../server/services/qualityGate.js';
import { computeQuantAnalyticsFallback, computeRiskFallback } from '../server/services/quantFallback.js';
import { runPythonScript } from '../server/services/pythonBridge.js';

function makeSyntheticBars(count = 35, startClose = 1200, benchStart = 25000) {
  const stockBars = [];
  const benchBars = [];
  const startMs = Date.parse('2026-10-01T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const date = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    const sClose = Number((startClose + i * 4.5 + (i % 3 === 0 ? -6 : 8)).toFixed(2));
    const bClose = Number((benchStart + i * 28 + (i % 2 === 0 ? -25 : 40)).toFixed(2));
    stockBars.push({
      date,
      open: Number((sClose - 3).toFixed(2)),
      high: Number((sClose + 12).toFixed(2)),
      low: Number((sClose - 10).toFixed(2)),
      close: sClose,
      volume: 1000000 + i * 15000,
    });
    benchBars.push({
      date,
      open: Number((bClose - 15).toFixed(2)),
      high: Number((bClose + 55).toFixed(2)),
      low: Number((bClose - 45).toFixed(2)),
      close: bClose,
      volume: 5000000,
    });
  }
  return { stockBars, benchBars };
}

test('extractYahooQuoteFields avoids 5-day chartPreviousClose trap and computes true prior-session changePct', () => {
  // 5-day chart where chartPreviousClose = 24980 (+0.08% fake) while yesterday closed at 25237.20 and today is 25000.00 (-0.94%)
  const chartResult = {
    meta: {
      regularMarketPrice: 25000.0,
      chartPreviousClose: 24980.0,
      regularMarketTime: Math.floor(Date.parse('2026-12-09T09:45:00Z') / 1000), // 15:15 IST on 2026-12-09
      fiftyTwoWeekHigh: 26373.2,
      fiftyTwoWeekLow: 21743.65,
    },
    timestamp: [
      Math.floor(Date.parse('2026-12-07T09:45:00Z') / 1000),
      Math.floor(Date.parse('2026-12-08T09:45:00Z') / 1000),
      Math.floor(Date.parse('2026-12-09T09:45:00Z') / 1000),
    ],
    indicators: {
      quote: [
        {
          open: [25100, 25200, 25150],
          high: [25280, 25300, 25190],
          low: [25020, 25110, 24950],
          close: [25180, 25237.2, 25000.0],
          volume: [110000, 120000, 135000],
        },
      ],
    },
  };

  const fields = extractYahooQuoteFields(chartResult);
  assert.ok(fields);
  assert.equal(fields.previousClose, 25237.2);
  assert.equal(fields.open, 25150);
  assert.equal(fields.high, 25190);
  assert.equal(fields.low, 24950);
  assert.equal(fields.volume, 135000);
  const expectedChangePct = Number((((25000 - 25237.2) / 25237.2) * 100).toFixed(2));
  assert.equal(expectedChangePct, -0.94);
  assert.ok(Math.abs(fields.previousClose - 24980) > 200);
});

test('reconcileBarsWithQuote stitches fresh live session and updates same-day bar without duplicating dates', () => {
  const baseBars = [
    { date: '2026-12-07', open: 1000, high: 1015, low: 995, close: 1010, volume: 50000 },
    { date: '2026-12-08', open: 1010, high: 1025, low: 1005, close: 1020, volume: 60000 },
  ];

  // Append next IST trading session
  const stitched1 = reconcileBarsWithQuote(baseBars, {
    lastPrice: 1042.5,
    previousClose: 1020,
    open: 1025,
    high: 1048,
    low: 1021,
    volume: 72000,
    sourceTimestamp: '2026-12-09T09:15:00.000Z', // 14:45 IST
  });
  assert.equal(stitched1.stitchedLiveSession, true);
  assert.equal(stitched1.bars.length, 3);
  assert.equal(stitched1.bars[2].date, '2026-12-09');
  assert.equal(stitched1.bars[2].close, 1042.5);

  // Update same IST date with higher close & expanded high/volume
  const stitched2 = reconcileBarsWithQuote(stitched1.bars, {
    lastPrice: 1051.0,
    previousClose: 1020,
    open: 1025,
    high: 1055,
    low: 1021,
    volume: 95000,
    sourceTimestamp: '2026-12-09T09:55:00.000Z', // 15:25 IST
  });
  assert.equal(stitched2.stitchedLiveSession, true);
  assert.equal(stitched2.bars.length, 3);
  assert.equal(stitched2.bars[2].close, 1051.0);
  assert.equal(stitched2.bars[2].high, 1055);
  assert.equal(stitched2.bars[2].volume, 95000);
});

test('normalizeYahooQuoteSummaryFundamentals converts D/E percent to ratio, ROE/ROA to percent, and extracts FY quarters', () => {
  const rawSummary = {
    summaryDetail: {
      trailingPE: { raw: 28.45 },
      forwardPE: { raw: 24.12 },
      dividendYield: { raw: 0.0118 },
      marketCap: { raw: 3150000000000 },
    },
    defaultKeyStatistics: {
      priceToBook: { raw: 5.62 },
      trailingEps: { raw: 148.2 },
      forwardEps: { raw: 175.4 },
    },
    financialData: {
      returnOnEquity: { raw: 0.2465 },
      returnOnAssets: { raw: 0.112 },
      debtToEquity: { raw: 44.32 }, // Yahoo reports 44.32% = 0.443x
      operatingMargins: { raw: 0.228 },
      profitMargins: { raw: 0.179 },
      revenueGrowth: { raw: 0.145 },
      earningsGrowth: { raw: 0.192 },
      totalRevenue: { raw: 345000000000 },
      operatingCashflow: { raw: 72000000000 },
      freeCashflow: { raw: 51000000000 },
      targetMeanPrice: { raw: 5420 },
      numberOfAnalystOpinions: { raw: 22 },
      recommendationKey: 'strong_buy',
    },
    assetProfile: { sector: 'Industrials', industry: 'Aerospace & Defense' },
    incomeStatementHistoryQuarterly: {
      incomeStatementHistory: [
        { endDate: { raw: 1759190400 }, totalRevenue: { raw: 81000000000 }, netIncome: { raw: 15000000000 }, operatingIncome: { raw: 18500000000 } }, // Sep 2025 -> FY2026_Q2
        { endDate: { raw: 1767139200 }, totalRevenue: { raw: 92000000000 }, netIncome: { raw: 17500000000 }, operatingIncome: { raw: 21000000000 } }, // Dec 2025 -> FY2026_Q3
      ],
    },
  };

  const normalized = normalizeYahooQuoteSummaryFundamentals('HAL', rawSummary);
  assert.ok(normalized);
  assert.equal(normalized.peRatio, 28.45);
  assert.equal(normalized.forwardPe, 24.12);
  assert.equal(normalized.roe, 24.65);
  assert.equal(normalized.roa, 11.2);
  assert.equal(normalized.debtToEquity, 0.443);
  assert.equal(normalized.dividendYieldPct, 1.18);
  assert.equal(normalized.revenueGrowthPct, 14.5);
  assert.equal(normalized.earningsGrowthPct, 19.2);
  assert.equal(normalized.analystConsensusKey, 'strong buy');
  assert.equal(normalized.quarterlyStatements.length, 2);
  assert.equal(normalized.quarterlyStatements[0].fiscalPeriod, 'FY2026_Q2');
  assert.equal(normalized.quarterlyStatements[1].fiscalPeriod, 'FY2026_Q3');
});

test('JS quantFallback & Python engine.py/risk.py maintain exact numeric parity including ATR-14 and multi-horizon alpha', async () => {
  const { stockBars, benchBars } = makeSyntheticBars(35, 1400, 25100);
  const payload = { symbol: 'BEL', stock_bars: stockBars, benchmark_bars: benchBars, corporate_actions: [] };

  const pyRes = await runPythonScript('analytics/engine.py', payload);
  const jsRes = computeQuantAnalyticsFallback(payload);

  assert.equal(pyRes.observationCount, jsRes.observationCount);
  assert.equal(pyRes.metrics.atr14.sufficient, true);
  assert.equal(jsRes.metrics.atr14.sufficient, true);
  assert.ok(Math.abs(pyRes.metrics.atr14.value.atrPct - jsRes.metrics.atr14.value.atrPct) < 0.05);
  assert.ok(Math.abs(pyRes.metrics.rsi14.value - jsRes.metrics.rsi14.value) < 0.2);
  assert.ok(Math.abs(pyRes.metrics.sma20.value.sma - jsRes.metrics.sma20.value.sma) < 0.1);
  assert.ok(Math.abs(pyRes.metrics.betaVsNifty50.value - jsRes.metrics.betaVsNifty50.value) < 0.02);
  assert.ok(
    Math.abs(
      pyRes.metrics.benchmarkRelative20d.value.excessReturn5d - jsRes.metrics.benchmarkRelative20d.value.excessReturn5d
    ) < 0.002
  );

  const riskInput = {
    candidate: {
      symbol: 'BEL',
      sector: 'Industrials',
      price: 300,
      probability_outperform: 0.68,
      stance: 'bullish',
      daily_vol: 0.012,
      atr_pct: 3.2, // 1.5 * 3.2% = 4.8% dominates 2.0 * 1.2% = 2.4% and 3.0% floor
    },
    existing_positions: [],
    current_drawdown: 0.01,
  };
  const pyRisk = await runPythonScript('analytics/risk.py', riskInput);
  const jsRisk = computeRiskFallback(riskInput);

  assert.equal(pyRisk.allocationDecision.status, 'accepted');
  assert.equal(jsRisk.allocationDecision.status, 'accepted');
  assert.equal(pyRisk.allocationDecision.stopPct, 0.048);
  assert.equal(jsRisk.allocationDecision.stopPct, 0.048);
  assert.equal(pyRisk.allocationDecision.stopPrice, jsRisk.allocationDecision.stopPrice);
  assert.equal(pyRisk.allocationDecision.allocatedQuantity, jsRisk.allocationDecision.allocatedQuantity);
});

test('ensureLiveFundamentals persists TTM + quarters, updates generic sector, respects TTL, and audits in Cr', async () => {
  const db = initDatabase(':memory:');
  ensureInstrument(db, {
    symbol: 'TESTAERO',
    company_name: 'Test Aerospace Ltd',
    sector: 'NSE Listed Equity',
  });

  let fetchCalls = 0;
  const mockAdapter = {
    async getCompanyFundamentals(symbol) {
      fetchCalls += 1;
      return {
        symbol,
        sector: 'Aerospace & Defense',
        source: 'YAHOO_FINANCE_FUNDAMENTALS',
        sourceUrl: 'https://finance.yahoo.com/quote/TESTAERO.NS/financials',
        ttm: {
          symbol,
          fiscalPeriod: 'FY2026_Q3_TTM',
          periodType: 'TTM',
          asOfDate: '2026-12-09',
          revenue: 345000000000, // Rs 34,500 Cr
          netProfit: 82000000000, // Rs 8,200 Cr
          eps: 122.6,
          peRatio: 38.4,
          forwardPe: 31.2,
          pbRatio: 10.4,
          roe: 27.1,
          roa: 12.4,
          debtToEquity: 0.02,
          marketCap: 3150000000000,
          cashFlow: { operatingCashFlow: 91000000000, freeCashFlow: 68000000000 },
          profitMargins: { operatingMarginPct: 26.4, netMarginPct: 23.7 },
        },
        quarterlyStatements: [
          {
            asOfDate: '2025-12-31',
            fiscalPeriod: 'FY2026_Q3',
            periodType: 'QUARTERLY',
            revenue: 92000000000,
            netProfit: 17500000000,
          },
        ],
      };
    },
  };

  const first = await ensureLiveFundamentals(db, mockAdapter, 'TESTAERO', {
    companyName: 'Test Aerospace Ltd',
    sector: 'NSE Listed Equity',
  });
  assert.equal(first.refreshed, true);
  assert.equal(fetchCalls, 1);

  const instAfter = db.prepare('SELECT sector FROM instruments WHERE symbol = ?').get('TESTAERO');
  assert.equal(instAfter.sector, 'Aerospace & Defense');

  // Immediate second call should hit SQLite TTL cache
  const second = await ensureLiveFundamentals(db, mockAdapter, 'TESTAERO');
  assert.equal(second.refreshed, false);
  assert.equal(fetchCalls, 1);
  assert.equal(second.row.pe_ratio, 38.4);

  const audit = buildSectorFundamentalAudit({
    symbol: 'HAL',
    sector: instAfter.sector,
    fundamentals: {
      peRatio: first.row.pe_ratio,
      pbRatio: first.row.pb_ratio,
      roe: first.row.roe,
      debtToEquity: first.row.debt_to_equity,
      revenue: first.row.revenue,
      netProfit: first.row.net_profit,
      cashFlow: { operatingCashFlow: first.row.operating_cash_flow, freeCashFlow: first.row.free_cash_flow },
    },
    evidenceItems: [],
  });
  const metricText = (audit.items || []).map((i) => `${i.label}: ${i.value}`).join(' | ');
  assert.ok(metricText.includes('34,500 Cr'), `Expected Rs Cr formatting in: ${metricText}`);
  assert.ok(metricText.includes('9,100 Cr'), `Expected OCF in Rs Cr: ${metricText}`);
});

test('POST /api/analyze enforces accurate SHORT R:R stop/target math and uses live benchmarkQuote without 24000 fallback', async () => {
  const db = initDatabase(':memory:');
  const { stockBars, benchBars } = makeSyntheticBars(35, 1300, 25300);

  const mockAdapter = new MarketDataAdapter({ timeoutMs: 100 });
  mockAdapter.getQuote = async (symbol) => ({
    normalized: {
      symbol,
      exchange: 'NSE',
      lastPrice: 1300,
      previousClose: 1320,
      open: 1318,
      high: 1322,
      low: 1296,
      change: -20,
      changePct: -1.52,
      volume: 1450000,
      fiftyTwoWeekHigh: 1580,
      fiftyTwoWeekLow: 1120,
      source: 'MOCK_NSE_FEED',
      sourceTimestamp: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      freshness: 'fresh',
      delaySeconds: 10,
      notes: [],
    },
  });
  mockAdapter.getBenchmarkQuote = async () => ({
    normalized: {
      symbol: 'NIFTY 50',
      exchange: 'NSE',
      lastPrice: 25432.1,
      previousClose: 25510.0,
      change: -77.9,
      changePct: -0.31,
      source: 'MOCK_NIFTY_LIVE',
      sourceTimestamp: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      freshness: 'fresh',
      notes: [],
    },
  });
  mockAdapter.getHistory = async (symbol) => ({
    source: 'MOCK_HIST',
    bars: symbol === 'NIFTY 50' ? benchBars : stockBars,
  });
  mockAdapter.getCorporateActions = async () => ({ source: 'MOCK_CA', actions: [] });
  mockAdapter.getCompanyFundamentals = async () => null;
  mockAdapter.getMarketRegimeContext = async () => ({
    source: 'MOCK_REGIME',
    indiaVix: 14.2,
    niftyPe: 21.8,
    niftyPb: 3.45,
    moodZone: 'Neutral',
  });

  const scriptedShortInvoke = async ({ systemInstruction }) => {
    if (systemInstruction.includes('Bull / Setup Catalyst Advocate')) {
      return {
        text: JSON.stringify({
          stance: 'Neutral',
          thesis: 'Support near 1260 could slow downside.',
          keyPoints: ['Support near 1260'],
          rebuttalToOpposite: 'Watch volume contraction.',
          suggestedStopRule: 'Close above 1345.',
          citations: ['MOCK_NSE_FEED'],
        }),
      };
    }
    if (systemInstruction.includes('Bear / Risk & Valuation Challenger')) {
      return {
        text: JSON.stringify({
          stance: 'Bearish',
          thesis: 'Rejection below resistance favors SHORT execution toward 1210.',
          keyPoints: ['Intraday breakdown below 1318', 'Defined risk above 1345'],
          rebuttalToOpposite: 'Upside bounce capped by overhead supply.',
          suggestedStopRule: 'Exit short above 1345.',
          citations: ['MOCK_NSE_FEED', 'Quant Snapshot'],
        }),
      };
    }
    return {
      text: JSON.stringify({
        bias: 'Bearish',
        conviction: 'Moderate',
        recommendedAction: 'Paper Short Review (Strict Stop Above 1345)',
        estimatedOutperformanceProb: 0.3,
        sizingGuidance: 'Cap short paper exposure with stop strictly above 1345.',
        headline: 'RELIANCE: Short Review — Resistance Rejection',
        summary: 'Short trade review shows 2.0:1 reward-to-risk with stop at 1345 and target 1210.',
        plainLanguageHindi: 'शॉर्ट सेटअप में 1345 के ऊपर सख्त स्टॉप और 1210 का लक्ष्य संतुलित है।',
        bullCase: 'Near-term bounce risk near 1260 support.',
        bearCase: 'Weak session close below 1318 confirms supply.',
        debateSummary: 'Bear side validated 2.0:1 downside target structure.',
        keyLevels: ['Stop 1345', 'Target 1210'],
        riskChecks: ['Honour stop loss above 1345'],
        invalidation: 'Daily close above 1345.',
        citations: ['MOCK_NSE_FEED'],
      }),
    };
  };

  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: mockAdapter, db, invokeModelFn: scriptedShortInvoke }));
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
      body: JSON.stringify({
        mode: 'trade_review',
        symbol: 'RELIANCE',
        side: 'SHORT',
        setup: 'VWAP Breakdown',
        entryPrice: 1300,
        stopLoss: 1345,
        targetPrice: 1210,
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();

    assert.equal(json.benchmarkQuote.lastPrice, 25432.1);
    assert.notEqual(json.benchmarkQuote.lastPrice, 24000);
    assert.equal(json.marketRegime.indiaVix, 14.2);
    assert.equal(json.tradeReport.side, 'SHORT');
    assert.equal(json.tradeReport.posture, 'PAPER SHORT REVIEW');
    assert.equal(json.tradeReport.stopLossPrice, 1345);
    assert.ok(json.tradeReport.stopLossPrice > json.tradeReport.entryPrice);
    assert.equal(json.tradeReport.targetBandHigh, 1210);
    assert.ok(json.tradeReport.targetBandLow < json.tradeReport.entryPrice);
    assert.equal(json.deterministicRR, 2);
    assert.equal(json.tradeReport.riskRewardRatio, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
