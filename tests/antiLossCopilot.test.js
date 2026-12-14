import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { ensureSqliteBackendReady, initDatabase } from '../server/db/database.js';
import { createSession, ensurePulseSchema } from '../server/db/pulseStore.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import { parseBrokerTradebook } from '../server/services/brokerParser.js';
import { computeBehavioralDiagnostics } from '../server/services/copilotService.js';

await ensureSqliteBackendReady();
function createInMemoryTestDb() {
  return initDatabase(':memory:');
}

function createMockMarketAdapter() {
  return {
    async resolveSymbol(_db, input) {
      const clean = String(input || '').trim().toUpperCase().replace(/[^A-Z0-9&-]/g, '');
      return {
        input,
        resolvedSymbol: clean || 'RELIANCE',
        companyName: `${clean || 'RELIANCE'} Limited`,
        sector: clean === 'INFY' ? 'IT Services' : 'Energy & Retail',
        matchedVia: 'direct',
        resolutionNote: null,
      };
    },
    async getQuote(symbol) {
      const base = symbol === 'INFY' ? 1850 : 1320;
      return {
        normalized: {
          symbol,
          exchange: 'NSE',
          lastPrice: base,
          previousClose: base - 10,
          open: base - 5,
          high: base + 15,
          low: base - 18,
          volume: 4200000,
          change: 10,
          changePct: 0.76,
          source: 'NSE_LIVE_TEST',
          sourceTimestamp: new Date().toISOString(),
        },
      };
    },
    async getBenchmarkQuote() {
      return {
        normalized: {
          symbol: 'NIFTY 50',
          exchange: 'NSE',
          lastPrice: 25950,
          previousClose: 25880,
          change: 70,
          changePct: 0.27,
          source: 'NSE_LIVE_TEST',
          sourceTimestamp: new Date().toISOString(),
        },
      };
    },
    async getHistory(symbol) {
      const bars = [];
      const base = symbol === 'INFY' ? 1800 : 1280;
      for (let i = 0; i < 30; i += 1) {
        bars.push({
          date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
          open: base + i,
          high: base + i + 10,
          low: base + i - 8,
          close: base + i + 2,
          volume: 2000000 + i * 10000,
        });
      }
      return { bars, source: 'TEST_HIST' };
    },
    async getCorporateActions() {
      return { actions: [{ subject: 'Quarterly Results Filing', exDate: '2026-11-15' }] };
    },
    async getMarketRegimeContext() {
      return { indiaVix: 13.8, niftyPe: 22.1 };
    },
  };
}

async function callRoute(app, method, path, body = null, token = null) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    return { status: res.status, data };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('brokerParser auto-detects Zerodha Kite CSV and pairs same-day BUY/SELL fills', () => {
  const zerodhaCsv = [
    'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time',
    'RELIANCE,INE002A01018,2026-12-10,NSE,EQ,EQ,buy,false,50,1310.00,111,222,2026-12-10T09:30:00',
    'RELIANCE,INE002A01018,2026-12-10,NSE,EQ,EQ,sell,false,50,1328.00,112,223,2026-12-10T11:15:00',
    'INFY,INE009A01021,2026-12-10,NSE,EQ,EQ,buy,false,25,1840.00,113,224,2026-12-10T12:00:00',
  ].join('\n');

  const parsed = parseBrokerTradebook(zerodhaCsv);
  assert.equal(parsed.brokerDetected, 'zerodha');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].symbol, 'RELIANCE');
  assert.equal(parsed.rows[0].status, 'CLOSED');
  assert.equal(parsed.rows[0].entry_price, 1310);
  assert.equal(parsed.rows[0].exit_price, 1328);
  assert.equal(parsed.rows[1].symbol, 'INFY');
  assert.equal(parsed.rows[1].status, 'OPEN');
});

test('brokerParser supports Groww & DhanHQ CSVs and skips rejected orders', () => {
  const growwCsv = [
    'Stock Name,Symbol,Order Status,Type,Qty,Avg Price,Execution Date',
    'Tata Consultancy Services,TCS,Executed,BUY,10,4100,10-12-2026',
    'Infosys,INFY,Rejected,BUY,15,1820,10-12-2026',
  ].join('\n');
  const parsed = parseBrokerTradebook(growwCsv);
  assert.equal(parsed.brokerDetected, 'groww');
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].symbol, 'TCS');
  assert.equal(parsed.rows[0].session_date, '2026-12-10');
});

test('computeBehavioralDiagnostics detects stop slip, same-session revenge entries, and stress-test shocks', () => {
  const db = createInMemoryTestDb();
  ensurePulseSchema(db);
  const trades = [
    {
      id: 't1',
      symbol: 'TCS',
      side: 'LONG',
      setup: 'Mean Reversion',
      quantity: 20,
      entry_price: 4000,
      stop_loss: 3980, // planned max loss = 400
      exit_price: 3940,
      status: 'CLOSED',
      pnl: -1200, // exceeded stop significantly
      session_date: '2026-12-10',
      created_at: '2026-12-10T09:30:00.000Z',
    },
    {
      id: 't2',
      symbol: 'INFY',
      side: 'LONG',
      setup: 'Mean Reversion',
      quantity: 100,
      entry_price: 1850,
      stop_loss: 1650, // risk 20,000 -> > 3% of 5L
      exit_price: 1835,
      status: 'CLOSED',
      pnl: -1500, // same-day revenge loss
      session_date: '2026-12-10',
      created_at: '2026-12-10T10:15:00.000Z',
    },
    {
      id: 't3',
      symbol: 'HDFCBANK',
      side: 'LONG',
      setup: 'VWAP Pullback',
      quantity: 50,
      entry_price: 1700,
      stop_loss: 1680,
      exit_price: null,
      status: 'OPEN',
      pnl: 0,
      session_date: '2026-12-11',
      created_at: '2026-12-11T09:30:00.000Z',
    },
  ];

  const diag = computeBehavioralDiagnostics({ db, userEmail: 'trader@test.in', trades, accountCapital: 500000 });
  assert.ok(diag.disciplineScore < 80, 'Expected discipline score penalty for stop slip + revenge entry + oversized risk');
  const codes = new Set(diag.tiltSignals.map((s) => s.code));
  assert.ok(codes.has('STOP_SLIP'));
  assert.ok(codes.has('REVENGE_REENTRY'));
  assert.ok(codes.has('OVERSIZED_RISK'));
  assert.ok(codes.has('SETUP_LEAK'));
  assert.equal(diag.stressTest.scenarios.length, 4);
  assert.ok(diag.stressTest.scenarios[0].projectedPnlInr < 0);
});

test('Anti-Loss Co-Pilot routes work end-to-end with live auth, Gemini model injection, and Money Saved ledger', async () => {
  const db = createInMemoryTestDb();
  ensurePulseSchema(db);
  const { token } = createSession(db, {
    email: 'copilot@pulseintraday.in',
    displayName: 'CoPilot Tester',
    authMode: 'email',
  });

  const mockInvokeModel = async ({ systemInstruction }) => {
    if (systemInstruction.includes('Forensic Stock Fact-Checker')) {
      return {
        text: JSON.stringify({
          verdictLabel: 'PUMP & DUMP RISK',
          riskScore: 88,
          summaryPlain: 'No NSE filing confirms this WhatsApp forward.',
          summaryPro: 'Exchange evidence shows zero merger disclosure.',
          hindiSummary: 'इस टिप की पुष्टि किसी आधिकारिक NSE फाइलिंग से नहीं होती।',
          redFlags: ['Guaranteed target language', 'Missing exchange filing'],
          nextSafeCheck: 'Check NSE Corporate Announcements directly.',
        }),
      };
    }
    if (systemInstruction.includes("Devil's Advocate")) {
      return {
        text: JSON.stringify({
          riskWarningLevel: 'HIGH',
          bearCounterpoints: ['Price near resistance', 'RSI elevated', 'Tight stop inside noise'],
          bullPoints: ['Positive 20D trend', 'Liquid counter'],
          positionRealityCheck: '2% stop sits inside normal intraday ATR noise.',
          summaryPlain: 'Pause before entering — risk/reward is stretched.',
          summaryPro: 'ATR stop warning triggered.',
          hindiSummary: 'एंट्री से पहले स्टॉप और जोखिम दोबारा जांचें।',
        }),
      };
    }
    return {
      text: JSON.stringify({
        headline: '8:45 AM Live Market & Risk Pulse',
        spokenScript: 'NIFTY 50 is holding steady above 25,900. Respect your pre-planned stops today.',
        watchItems: [{ symbol: 'RELIANCE', note: 'Hold stop near ₹1302', riskTone: 'WATCH' }],
        guardrailTip: 'Do not re-enter immediately after a red trade.',
      }),
    };
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createPulseRouter({
      marketAdapter: createMockMarketAdapter(),
      db,
      invokeModelFn: mockInvokeModel,
    })
  );

  // 1. Tip check
  const tipRes = await callRoute(
    app,
    'POST',
    '/api/copilot/tip-check',
    { rawText: 'SURE SHOT JACKPOT buy RELIANCE today for 2x target guaranteed inside news' },
    token
  );
  assert.equal(tipRes.status, 201);
  assert.equal(tipRes.data.symbol, 'RELIANCE');
  assert.equal(tipRes.data.riskScore, 88);

  // 2. Devil's Advocate Challenge + Decision -> Money Saved
  const chalRes = await callRoute(
    app,
    'POST',
    '/api/copilot/challenge',
    {
      symbol: 'RELIANCE',
      side: 'LONG',
      plannedCapital: 100000,
      entryPrice: 1320,
      stopLoss: 1254, // 5% stop -> ₹5,000 at risk
      userThesis: 'Breakout FOMO buy',
    },
    token
  );
  assert.equal(chalRes.status, 201);
  assert.equal(chalRes.data.riskWarningLevel, 'HIGH');

  const decRes = await callRoute(
    app,
    'POST',
    `/api/copilot/challenge/${chalRes.data.id}/decision`,
    { decision: 'SKIP' },
    token
  );
  assert.equal(decRes.status, 200);
  assert.equal(decRes.data.challenge.savedAmountInr, 5000);
  assert.equal(decRes.data.diagnostics.moneySaved.totalSavedInr, 5000);

  // 3. Morning Chai Brief
  const briefRes = await callRoute(app, 'POST', '/api/copilot/brief', { lang: 'en' }, token);
  assert.equal(briefRes.status, 200);
  assert.ok(briefRes.data.spokenScript.includes('NIFTY 50'));
});

test('Anti-Loss Co-Pilot returns honest 503 GEMINI_KEY_MISSING without fabricating AI output when key is absent', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const db = createInMemoryTestDb();
    ensurePulseSchema(db);
    const { token } = createSession(db, {
      email: 'nokey@pulseintraday.in',
      displayName: 'NoKey Tester',
      authMode: 'email',
    });
    const app = express();
    app.use(express.json());
    app.use('/api', createPulseRouter({ marketAdapter: createMockMarketAdapter(), db }));

    const res = await callRoute(
      app,
      'POST',
      '/api/copilot/tip-check',
      { rawText: 'Buy RELIANCE now before it doubles tomorrow guaranteed' },
      token
    );
    assert.equal(res.status, 503);
    assert.equal(res.data.code, 'GEMINI_KEY_MISSING');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});
