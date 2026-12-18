import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import express from 'express';
import { ensureSqliteBackendReady, initDatabase } from '../server/db/database.js';
import {
  consumeAiQuota,
  createSession,
  ensurePulseSchema,
  getUserQuotaSnapshot,
  upsertAccount,
} from '../server/db/pulseStore.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import {
  analyzeTradeAutopsy,
  computeIndianIntradayCharges,
  evaluateTodayCircuitBreaker,
} from '../server/services/tradeAutopsy.js';
import { SAMPLE_ZERODHA_CSV, parseBrokerOrBackupImport } from '../frontend/src/lib/brokerTradebookParser.js';

await ensureSqliteBackendReady();

function createMockMarketAdapter() {
  const bars = Array.from({ length: 12 }, (_, idx) => ({
    date: `2026-12-${String(idx + 1).padStart(2, '0')}`,
    open: 1300 + idx,
    high: 1310 + idx,
    low: 1295 + idx,
    close: 1305 + idx,
    volume: 1500000 + idx * 10000,
  }));

  return {
    async resolveSymbol(_db, raw) {
      return {
        input: raw,
        resolvedSymbol: String(raw || 'RELIANCE').trim().toUpperCase(),
        companyName: 'Reliance Industries Limited',
        sector: 'Energy & Retail',
        resolutionNote: null,
      };
    },
    async getQuote(symbol) {
      return {
        normalized: {
          symbol,
          lastPrice: 1316,
          previousClose: 1308,
          open: 1310,
          high: 1322,
          low: 1305,
          volume: 1850000,
          change: 8,
          changePct: 0.61,
          source: 'MOCK_NSE',
          sourceTimestamp: new Date().toISOString(),
          freshness: 'fresh',
          delaySeconds: 12,
        },
      };
    },
    async getBenchmarkQuote() {
      return {
        normalized: {
          symbol: 'NIFTY 50',
          lastPrice: 24500,
          previousClose: 24420,
          open: 24430,
          high: 24560,
          low: 24390,
          change: 80,
          changePct: 0.33,
          source: 'MOCK_NSE',
          sourceTimestamp: new Date().toISOString(),
          freshness: 'fresh',
          delaySeconds: 12,
        },
      };
    },
    async getHistory() {
      return { bars, source: 'MOCK_NSE' };
    },
    async getCorporateActions() {
      return { actions: [] };
    },
    async getFundamentals() {
      return null;
    },
    async getEvidence() {
      return { items: [] };
    },
    async getMarketRegimeContext() {
      return { regime: 'NEUTRAL' };
    },
  };
}

async function startTestApp({ invokeModelFn, fetchFn } = {}) {
  const db = initDatabase(':memory:');
  ensurePulseSchema(db);
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(
    '/api',
    createPulseRouter({
      marketAdapter: createMockMarketAdapter(),
      db,
      invokeModelFn,
      fetchFn,
    })
  );
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    db,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('Zerodha Kite tradebook CSV pairs BUY/SELL FIFO including SHORT and open remainder', () => {
  const parsed = parseBrokerOrBackupImport(SAMPLE_ZERODHA_CSV);
  assert.equal(parsed.format, 'broker-fifo');
  assert.equal(parsed.brokerLabel, 'Zerodha Kite CSV');
  assert.equal(parsed.fillsCount, 9);
  assert.equal(parsed.invalidLines.length, 0);
  // RELIANCE (1 closed LONG), TCS (2 closed LONGs), HDFCBANK (1 closed SHORT), INFY (1 open LONG)
  assert.equal(parsed.rows.length, 5);

  const reliance = parsed.rows.find((r) => r.symbol === 'RELIANCE');
  assert.equal(reliance.side, 'LONG');
  assert.equal(reliance.status, 'CLOSED');
  assert.equal(reliance.quantity, 50);
  assert.equal(reliance.entry_price, 1310);
  assert.equal(reliance.exit_price, 1328.4);

  const hdfc = parsed.rows.find((r) => r.symbol === 'HDFCBANK');
  assert.equal(hdfc.side, 'SHORT');
  assert.equal(hdfc.status, 'CLOSED');
  assert.equal(hdfc.entry_price, 1748);
  assert.equal(hdfc.exit_price, 1734.5);

  const infy = parsed.rows.find((r) => r.symbol === 'INFY');
  assert.equal(infy.status, 'OPEN');
  assert.equal(infy.exit_price, null);

  assert.ok(parsed.summary.totalChargesInr > 0, 'Expected realistic Indian brokerage & STT estimate');
});

test('Groww / Dhan partial fills FIFO-pair accurately and normalize -EQ ticker suffixes', () => {
  const growwCsv = [
    'Stock Name,Transaction Type,Qty,Avg Price,Execution Date and Time',
    'TATAMOTORS-EQ,BUY,40,920.00,15-12-2026 09:30:00',
    'TATAMOTORS-EQ,SELL,15,930.00,15-12-2026 10:05:00',
    'TATAMOTORS-EQ,SELL,25,935.00,15-12-2026 10:45:00',
  ].join('\n');

  const parsed = parseBrokerOrBackupImport(growwCsv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].symbol, 'TATAMOTORS');
  assert.equal(parsed.rows[0].quantity, 15);
  assert.equal(parsed.rows[1].quantity, 25);
  assert.equal(parsed.rows[0].session_date, '2026-12-15');
  assert.ok(parsed.summary.grossPnlInr === 15 * 10 + 25 * 15);
});

test('computeIndianIntradayCharges and analyzeTradeAutopsy flag revenge, stop-overrun, and overtrading leaks', () => {
  const charges = computeIndianIntradayCharges({
    side: 'LONG',
    quantity: 100,
    entry_price: 1000,
    exit_price: 1010,
  });
  assert.equal(charges.grossPnl, 1000);
  assert.ok(charges.totalCharges > 40 && charges.totalCharges < 120);
  assert.equal(charges.netAfterCharges, Number((1000 - charges.totalCharges).toFixed(2)));

  const sampleTrades = [
    {
      id: 't1',
      symbol: 'TCS',
      side: 'LONG',
      quantity: 20,
      entry_price: 4100,
      stop_loss: 4090, // planned risk = ₹200
      exit_price: 4060, // actual loss = ₹800 -> stop overrun ₹600
      status: 'CLOSED',
      pnl: -800,
      session_date: '2026-12-15',
      created_at: '2026-12-15T09:30:00Z',
    },
    {
      id: 't2',
      symbol: 'TCS', // Revenge re-entry in TCS on same session after loss
      side: 'LONG',
      quantity: 20,
      entry_price: 4070,
      stop_loss: 4060,
      exit_price: 4040,
      status: 'CLOSED',
      pnl: -600,
      session_date: '2026-12-15',
      created_at: '2026-12-15T10:00:00Z',
    },
    {
      id: 't3',
      symbol: 'INFY',
      side: 'LONG',
      quantity: 20,
      entry_price: 1800,
      stop_loss: 1790,
      exit_price: 1792,
      status: 'CLOSED',
      pnl: -160,
      session_date: '2026-12-15',
      created_at: '2026-12-15T10:30:00Z',
    },
    {
      id: 't4',
      symbol: 'SBIN',
      side: 'LONG',
      quantity: 30,
      entry_price: 800,
      stop_loss: 794,
      exit_price: 795,
      status: 'CLOSED',
      pnl: -150,
      session_date: '2026-12-15',
      created_at: '2026-12-15T11:00:00Z',
    },
    {
      id: 't5',
      symbol: 'WIPRO',
      side: 'LONG',
      quantity: 50,
      entry_price: 300,
      stop_loss: 296,
      exit_price: 302,
      status: 'CLOSED',
      pnl: 100,
      session_date: '2026-12-15',
      created_at: '2026-12-15T11:30:00Z',
    },
  ];

  const autopsy = analyzeTradeAutopsy(sampleTrades);
  const leakIds = autopsy.leaks.map((l) => l.id);
  assert.ok(leakIds.includes('REVENGE_REENTRY'));
  assert.ok(leakIds.includes('STOP_LOSS_OVERRUN'));
  assert.ok(leakIds.includes('OVERTRADING_SESSIONS'));
  assert.ok(autopsy.totalChargesInr > 0);
  assert.ok(autopsy.disciplineScore < 80);
  assert.equal(autopsy.speculativeTurnoverInr, 800 + 600 + 160 + 150 + 100);
  assert.ok(autopsy.chargesBreakdown.brokerageInr > 0);
  assert.ok(autopsy.chargesBreakdown.sttInr > 0);
  assert.ok(autopsy.govTaxesInr > 0);
});

test('API enforces daily AI quota metering, returns 429 on exhaustion, and serves autopsy + plan endpoints', async () => {
  const prevPass = process.env.PRO_INVITE_CODE;
  process.env.PRO_INVITE_CODE = 'TEST-PRO-2026';

  const mockInvokeModelFn = async () => ({
    text: JSON.stringify({
      stance: 'Neutral',
      thesis: 'Range-bound session around VWAP.',
      keyPoints: ['Steady volume near 1316'],
      rebuttalToOpposite: 'No breakdown confirmed.',
      suggestedStopRule: 'Exit below 1305',
      citations: ['NSE Quote 1316'],
      bias: 'Neutral',
      conviction: 'Moderate',
      recommendedAction: 'Wait for Confirmation',
      estimatedOutperformanceProb: 0.52,
      sizingGuidance: 'Limit risk to 1% of paper capital.',
      headline: 'RELIANCE: Consolidation near VWAP',
      summary: 'Price is holding steady near 1316 with neutral momentum.',
      plainLanguageHindi: 'रिलायंस अभी संतुलित दायरे में है।',
      bullCase: 'Holding above 1305 support.',
      bearCase: 'Resistance near 1322.',
      debateSummary: 'Bull and Bear agree range is tight.',
      keyLevels: ['Support 1305', 'Resistance 1322'],
      riskChecks: ['Verify live bid/ask depth'],
      invalidation: 'Close below 1305',
      whenToBuy: ['Break above 1322 with volume'],
      whenToHoldOrExit: ['Exit below 1305'],
      pros: ['Stable liquidity'],
      cons: ['Tight intraday range'],
      unresolvedDisagreements: ['Follow-through volume'],
    }),
  });

  const app = await startTestApp({ invokeModelFn: mockInvokeModelFn });
  try {
    // 1. Register user
    const regRes = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'quota.trader@pulse.in',
        password: 'StrongPassword123',
        displayName: 'Quota Trader',
      }),
    });
    assert.equal(regRes.status, 201);
    const { token } = await regRes.json();

    // 2. Import parsed Zerodha CSV rows & fetch /api/trades/autopsy
    const parsed = parseBrokerOrBackupImport(SAMPLE_ZERODHA_CSV);
    const cleanRows = parsed.rows.map(({ _previewGrossPnl, _previewCharges, _previewNetPnl, ...r }) => r);
    const impRes = await fetch(`${app.baseUrl}/api/trades/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trades: cleanRows }),
    });
    assert.equal(impRes.status, 201);

    const autRes = await fetch(`${app.baseUrl}/api/trades/autopsy`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(autRes.status, 200);
    const autJson = await autRes.json();
    assert.equal(autJson.autopsy.totalTrades, 5);
    assert.ok(autJson.autopsy.leaks.some((l) => l.id === 'REVENGE_REENTRY'));
    assert.ok(autJson.autopsy.speculativeTurnoverInr > 0);

    const taxJsonRes = await fetch(`${app.baseUrl}/api/trades/tax-report?format=json`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(taxJsonRes.status, 200);
    const taxJson = await taxJsonRes.json();
    assert.equal(taxJson.summary.settledTrades, 4);
    assert.equal(taxJson.summary.speculativeTurnoverInr, autJson.autopsy.speculativeTurnoverInr);
    assert.equal(taxJson.rows.length, 5);

    const taxCsvRes = await fetch(`${app.baseUrl}/api/trades/tax-report`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(taxCsvRes.status, 200);
    const taxCsv = await taxCsvRes.text();
    assert.ok(taxCsv.includes('abs_speculative_turnover_inr'));
    assert.ok(taxCsv.includes('brokerage_inr'));

    // 3. Burn 5 Free-tier AI calls -> 6th returns 429 QUOTA_EXCEEDED
    for (let i = 0; i < 4; i += 1) {
      const q = consumeAiQuota(app.db, 'quota.trader@pulse.in', { estimatedCostInr: 0.45 });
      assert.equal(q.allowed, true);
    }

    const fifthRes = await fetch(`${app.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'RELIANCE', mode: 'equity_deep_dive' }),
    });
    assert.equal(fifthRes.status, 200);
    const fifthJson = await fifthRes.json();
    assert.equal(fifthJson.quota.dailyAiUsed, 5);
    assert.equal(fifthJson.quota.remainingToday, 0);

    const sixthRes = await fetch(`${app.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'RELIANCE', mode: 'equity_deep_dive' }),
    });
    assert.equal(sixthRes.status, 429);
    const sixthJson = await sixthRes.json();
    assert.equal(sixthJson.code, 'QUOTA_EXCEEDED');

    // 4. Activate founder Pro invite pass -> unlocks 100/day limit
    const passRes = await fetch(`${app.baseUrl}/api/plan/activate-pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ code: 'TEST-PRO-2026' }),
    });
    assert.equal(passRes.status, 200);
    const passJson = await passRes.json();
    assert.equal(passJson.plan.tier, 'PRO');
    assert.equal(passJson.plan.dailyAiLimit, 100);
    assert.equal(getUserQuotaSnapshot(app.db, 'quota.trader@pulse.in').remainingToday, 95);
  } finally {
    if (prevPass === undefined) delete process.env.PRO_INVITE_CODE;
    else process.env.PRO_INVITE_CODE = prevPass;
    await app.close();
  }
});

test('Razorpay checkout creates order, verifies HMAC signature idempotently, handles webhooks, and unlocks Pro copilot quota', async () => {
  const prevKeyId = process.env.RAZORPAY_KEY_ID;
  const prevSecret = process.env.RAZORPAY_KEY_SECRET;
  const prevHookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_pulse123';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_pulse_verify_999';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_888';

  const mockFetch = async (url, opts) => {
    if (String(url).endsWith('/v1/orders')) {
      const payload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'order_PulseTest001',
          amount: payload.amount,
          currency: payload.currency,
          notes: payload.notes,
        }),
      };
    }
    throw new Error(`Unexpected fetch URL in billing test: ${url}`);
  };

  const mockInvoke = async () => ({
    text: JSON.stringify({
      verdictLabel: 'UNVERIFIED HYPE',
      riskScore: 72,
      summaryPlain: 'Tip claim unverified against NSE filings.',
      summaryPro: 'Zero corporate filing confirms this target.',
      hindiSummary: 'इस दावे की कोई आधिकारिक पुष्टि नहीं मिली।',
      redFlags: ['No NSE filing match'],
      nextSafeCheck: 'Check NSE corporate announcements.',
    }),
  });

  const app = await startTestApp({ invokeModelFn: mockInvoke, fetchFn: mockFetch });
  try {
    const regRes = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'billing.trader@pulse.in',
        password: 'StrongPassword123',
        displayName: 'Billing Trader',
      }),
    });
    assert.equal(regRes.status, 201);
    const { token } = await regRes.json();

    // Burn all 5 daily AI calls on Free plan, verify Co-Pilot tip-check enforces 429
    for (let i = 0; i < 5; i += 1) {
      const q = consumeAiQuota(app.db, 'billing.trader@pulse.in', { estimatedCostInr: 0.35 });
      assert.equal(q.allowed, true);
    }

    const blockedTipRes = await fetch(`${app.baseUrl}/api/copilot/tip-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rawText: 'Buy RELIANCE urgent jackpot call tomorrow 2x' }),
    });
    assert.equal(blockedTipRes.status, 429);
    const blockedJson = await blockedTipRes.json();
    assert.equal(blockedJson.code, 'QUOTA_EXCEEDED');

    // 1. Create Razorpay annual checkout order
    const orderRes = await fetch(`${app.baseUrl}/api/plan/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ billingCycle: 'annual' }),
    });
    assert.equal(orderRes.status, 201);
    const orderJson = await orderRes.json();
    assert.equal(orderJson.orderId, 'order_PulseTest001');
    assert.equal(orderJson.amount, 399900);
    assert.equal(orderJson.keyId, 'rzp_test_pulse123');

    // 2. Reject forged signature
    const badVerify = await fetch(`${app.baseUrl}/api/plan/verify-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        razorpay_order_id: 'order_PulseTest001',
        razorpay_payment_id: 'pay_Fake999',
        razorpay_signature: 'deadbeef',
      }),
    });
    assert.equal(badVerify.status, 400);
    assert.equal((await badVerify.json()).code, 'INVALID_PAYMENT_SIGNATURE');

    // 3. Reject ownership hijack from another user even with valid HMAC
    const reg2 = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'other.trader@pulse.in',
        password: 'StrongPassword123',
        displayName: 'Other Trader',
      }),
    });
    const { token: otherToken } = await reg2.json();
    const validPaymentId = 'pay_RealRazorpay001';
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`order_PulseTest001|${validPaymentId}`)
      .digest('hex');

    const hijackRes = await fetch(`${app.baseUrl}/api/plan/verify-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({
        razorpay_order_id: 'order_PulseTest001',
        razorpay_payment_id: validPaymentId,
        razorpay_signature: validSig,
      }),
    });
    assert.equal(hijackRes.status, 403);
    assert.equal((await hijackRes.json()).code, 'ORDER_OWNERSHIP_MISMATCH');

    // 4. Legitimate owner verifies payment -> idempotent PRO upgrade & receipt stored
    const okVerify = await fetch(`${app.baseUrl}/api/plan/verify-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        razorpay_order_id: 'order_PulseTest001',
        razorpay_payment_id: validPaymentId,
        razorpay_signature: validSig,
      }),
    });
    assert.equal(okVerify.status, 200);
    const okJson = await okVerify.json();
    assert.equal(okJson.ok, true);
    assert.equal(okJson.plan.tier, 'PRO');
    assert.equal(okJson.plan.dailyAiLimit, 100);

    // Co-Pilot tip-check now succeeds and deducts 1 Pro quota!
    const unlockedTipRes = await fetch(`${app.baseUrl}/api/copilot/tip-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rawText: 'Buy RELIANCE urgent jackpot call tomorrow 2x' }),
    });
    assert.equal(unlockedTipRes.status, 201);
    const unlockedTipJson = await unlockedTipRes.json();
    assert.equal(unlockedTipJson.quota.tier, 'PRO');
    assert.equal(unlockedTipJson.quota.dailyAiUsed, 6);

    // Plan endpoint includes verified billing receipt
    const planRes = await fetch(`${app.baseUrl}/api/plan`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const planJson = await planRes.json();
    assert.equal(planJson.orders[0].status, 'PAID');
    assert.equal(planJson.orders[0].razorpay_payment_id, validPaymentId);

    // 5. Webhook verification works with signed payload for order.paid
    const hookPayload = JSON.stringify({
      event: 'order.paid',
      payload: {
        order: {
          entity: {
            id: 'order_WebhookMonthly002',
            amount: 49900,
            currency: 'INR',
            notes: { email: 'other.trader@pulse.in', billingCycle: 'monthly' },
          },
        },
        payment: {
          entity: { id: 'pay_Hook002' },
        },
      },
    });
    const hookSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(hookPayload)
      .digest('hex');

    const hookRes = await fetch(`${app.baseUrl}/api/plan/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': hookSig,
      },
      body: hookPayload,
    });
    assert.equal(hookRes.status, 200);
    assert.equal(getUserQuotaSnapshot(app.db, 'other.trader@pulse.in').tier, 'PRO');
  } finally {
    if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = prevKeyId;
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = prevSecret;
    if (prevHookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = prevHookSecret;
    await app.close();
  }
});

test('Verified founder Google account gets Founder Unlimited AI access while unverified password registration is blocked', async () => {
  const prevFounderEnv = process.env.FOUNDER_EMAILS;
  process.env.FOUNDER_EMAILS = 'cofounder@pulse.in';

  const mockInvokeModelFn = async () => ({
    text: JSON.stringify({
      stance: 'Bullish',
      thesis: 'Strong institutional accumulation above VWAP.',
      keyPoints: ['Rising volume near 1316'],
      rebuttalToOpposite: 'Pullbacks held.',
      suggestedStopRule: 'Exit below 1305',
      citations: ['NSE Quote 1316'],
      bias: 'Bullish',
      conviction: 'High',
      recommendedAction: 'Monitor Breakout',
      estimatedOutperformanceProb: 0.64,
      sizingGuidance: 'Limit risk to 1% of paper capital.',
      headline: 'RELIANCE: Constructive uptrend',
      summary: 'Momentum remains constructive.',
      plainLanguageHindi: 'रिलायंस में मजबूत खरीदारी दिख रही है।',
      bullCase: 'Sustained hold above 1310.',
      bearCase: 'Supply near 1330.',
      debateSummary: 'Consensus leans constructive.',
      keyLevels: ['Support 1305', 'Resistance 1330'],
      riskChecks: ['Verify live market depth'],
      invalidation: 'Close below 1305',
      whenToBuy: ['Break above 1322'],
      whenToHoldOrExit: ['Exit below 1305'],
      pros: ['Institutional volume'],
      cons: ['Overhead resistance'],
      unresolvedDisagreements: ['Follow-through persistence'],
    }),
  });

  const app = await startTestApp({ invokeModelFn: mockInvokeModelFn });
  try {
    // 1. Reject unverified password registration attempting to claim default or configured founder email
    const spoofDefault = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'topmostproffesor234@gmail.com',
        password: 'StrongPassword123',
        displayName: 'Spoofer',
      }),
    });
    assert.equal(spoofDefault.status, 403);
    assert.equal((await spoofDefault.json()).code, 'FOUNDER_GOOGLE_AUTH_REQUIRED');

    const spoofEnv = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'cofounder@pulse.in',
        password: 'StrongPassword123',
        displayName: 'Spoofer 2',
      }),
    });
    assert.equal(spoofEnv.status, 403);

    const spoofSecondFounder = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'roy.raunak0607@gmail.com',
        password: 'StrongPassword123',
        displayName: 'Spoofer 3',
      }),
    });
    assert.equal(spoofSecondFounder.status, 403);

    const spoofThirdFounder = await fetch(`${app.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'sohomb52@gmail.com',
        password: 'StrongPassword123',
        displayName: 'Spoofer 4',
      }),
    });
    assert.equal(spoofThirdFounder.status, 403);

    // 2. Unverified account row in DB does NOT receive unlimited quota
    upsertAccount(app.db, {
      email: 'topmostproffesor234@gmail.com',
      displayName: 'Unverified Row',
      emailVerified: false,
      authProvider: 'session',
    });
    assert.equal(getUserQuotaSnapshot(app.db, 'topmostproffesor234@gmail.com').tier, 'FREE');
    assert.equal(getUserQuotaSnapshot(app.db, 'topmostproffesor234@gmail.com').unlimited, false);

    // 3. Verified Google Sign-In grants Founder Unlimited automatically for all configured founder emails
    for (const extraEmail of ['roy.raunak0607@gmail.com', 'sohomb52@gmail.com']) {
      upsertAccount(app.db, {
        email: extraEmail,
        displayName: extraEmail.split('@')[0],
        emailVerified: true,
        authProvider: 'google',
        googleSub: `google-sub-${extraEmail}`,
      });
      assert.equal(getUserQuotaSnapshot(app.db, extraEmail).tier, 'FOUNDER');
      assert.equal(getUserQuotaSnapshot(app.db, extraEmail).unlimited, true);
    }

    const account = upsertAccount(app.db, {
      email: 'topmostproffesor234@gmail.com',
      displayName: 'Founder',
      emailVerified: true,
      authProvider: 'google',
      googleSub: 'google-sub-founder-1',
    });
    const { token } = createSession(app.db, {
      email: account.email,
      displayName: account.displayName,
      authMode: 'google',
      emailVerified: true,
      googleSub: 'google-sub-founder-1',
    });

    const planRes = await fetch(`${app.baseUrl}/api/plan`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(planRes.status, 200);
    const planJson = await planRes.json();
    assert.equal(planJson.plan.tier, 'FOUNDER');
    assert.equal(planJson.plan.planLabel, 'Founder Unlimited');
    assert.equal(planJson.plan.unlimited, true);

    // Burn past the 5/day Free limit -> 8th live /api/analyze call still succeeds with 200!
    for (let i = 0; i < 7; i += 1) {
      const q = consumeAiQuota(app.db, 'topmostproffesor234@gmail.com', { estimatedCostInr: 0.65 });
      assert.equal(q.allowed, true);
    }

    const eighthRes = await fetch(`${app.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'RELIANCE', mode: 'equity_deep_dive' }),
    });
    assert.equal(eighthRes.status, 200);
    const eighthJson = await eighthRes.json();
    assert.equal(eighthJson.quota.tier, 'FOUNDER');
    assert.equal(eighthJson.quota.unlimited, true);
    assert.equal(eighthJson.quota.dailyAiUsed, 8);
  } finally {
    if (prevFounderEnv === undefined) delete process.env.FOUNDER_EMAILS;
    else process.env.FOUNDER_EMAILS = prevFounderEnv;
    await app.close();
  }
});

test('Guest mode requires code quant, grants unlimited AI access, and persists zero progress to database', async () => {
  const mockInvokeModelFn = async () => ({
    text: JSON.stringify({
      verdictLabel: 'UNVERIFIED HYPE',
      riskScore: 70,
      riskWarningLevel: 'MODERATE',
      summaryPlain: 'Range-bound session around VWAP.',
      summaryPro: 'Evidence neutral with balanced order flow.',
      hindiSummary: 'रिलायंस अभी संतुलित दायरे में है।',
      plainLanguageHindi: 'रिलायंस अभी संतुलित दायरे में है।',
      redFlags: ['Verify NSE filing directly'],
      nextSafeCheck: 'Check NSE corporate announcements.',
      bearCounterpoints: ['Overhead resistance near 1322'],
      bullPoints: ['Holding above 1305 support'],
      positionRealityCheck: 'Keep risk within 1% capital.',
      stance: 'Neutral',
      thesis: 'Range-bound session around VWAP.',
      keyPoints: ['Steady volume near 1316'],
      rebuttalToOpposite: 'No breakdown confirmed.',
      suggestedStopRule: 'Exit below 1305',
      citations: ['NSE Quote 1316'],
      bias: 'Neutral',
      conviction: 'Moderate',
      recommendedAction: 'Wait for Confirmation',
      estimatedOutperformanceProb: 0.52,
      sizingGuidance: 'Limit risk to 1% of paper capital.',
      headline: 'RELIANCE: Consolidation near VWAP',
      summary: 'Price is holding steady near 1316.',
      bullCase: 'Holding above 1305 support.',
      bearCase: 'Resistance near 1322.',
      debateSummary: 'Balanced session.',
      keyLevels: ['Support 1305', 'Resistance 1322'],
      riskChecks: ['Verify live bid/ask depth'],
      invalidation: 'Close below 1305',
      whenToBuy: ['Break above 1322'],
      whenToHoldOrExit: ['Exit below 1305'],
      pros: ['Stable liquidity'],
      cons: ['Tight intraday range'],
      unresolvedDisagreements: ['Follow-through volume'],
    }),
  });

  const app = await startTestApp({ invokeModelFn: mockInvokeModelFn });
  try {
    // 1. Wrong code fails
    const badRes = await fetch(`${app.baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'wrong' }),
    });
    assert.equal(badRes.status, 401);
    assert.equal((await badRes.json()).code, 'INVALID_GUEST_CODE');

    // 2. Correct code "quant" unlocks ephemeral Guest Unlimited session
    const guestRes = await fetch(`${app.baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'quant' }),
    });
    assert.equal(guestRes.status, 200);
    const guestJson = await guestRes.json();
    assert.equal(guestJson.user.authMode, 'guest');
    assert.equal(guestJson.user.isGuest, true);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guestJson.token}`,
    };

    const meRes = await fetch(`${app.baseUrl}/api/auth/me`, { headers });
    const meJson = await meRes.json();
    assert.equal(meJson.user.plan.tier, 'GUEST');
    assert.equal(meJson.user.plan.unlimited, true);

    // 3. Guest can run 7+ AI calls in a row without hitting 5/day limit
    for (let i = 0; i < 6; i += 1) {
      const aRes = await fetch(`${app.baseUrl}/api/analyze`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ symbol: 'RELIANCE', mode: 'equity_deep_dive' }),
      });
      assert.equal(aRes.status, 200);
    }

    const tipRes = await fetch(`${app.baseUrl}/api/copilot/tip-check`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText: 'Buy RELIANCE urgent jackpot call tomorrow 2x' }),
    });
    assert.equal(tipRes.status, 201);

    const chgRes = await fetch(`${app.baseUrl}/api/copilot/challenge`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'RELIANCE', side: 'LONG', plannedCapital: 50000, entryPrice: 1316, stopLoss: 1300 }),
    });
    assert.equal(chgRes.status, 201);
    const chgJson = await chgRes.json();

    const decRes = await fetch(`${app.baseUrl}/api/copilot/challenge/${encodeURIComponent(chgJson.id)}/decision`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        decision: 'SKIP',
        plannedCapital: 50000,
        entryPrice: 1316,
        stopLoss: 1300,
      }),
    });
    assert.equal(decRes.status, 200);
    const decJson = await decRes.json();
    assert.equal(decJson.challenge.decision, 'SKIP');
    assert.ok(decJson.challenge.savedAmountInr > 0);

    // 4. Guest can log & import trades, compute POST /api/trades/autopsy, create alerts, update preferences...
    const tradeRes = await fetch(`${app.baseUrl}/api/trades`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'RELIANCE',
        side: 'LONG',
        setup: 'ORB Breakout',
        quantity: 10,
        entry_price: 1310,
        stop_loss: 1300,
        exit_price: 1325,
        status: 'CLOSED',
      }),
    });
    assert.equal(tradeRes.status, 201);
    const tradeJson = await tradeRes.json();
    assert.equal(tradeJson.guestNoSave, true);

    const autRes = await fetch(`${app.baseUrl}/api/trades/autopsy`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ trades: [tradeJson.trade] }),
    });
    assert.equal(autRes.status, 200);
    assert.equal((await autRes.json()).autopsy.settledTrades, 1);

    const alertRes = await fetch(`${app.baseUrl}/api/alerts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'RELIANCE', condition: 'ABOVE', target_value: 1350 }),
    });
    assert.equal(alertRes.status, 201);

    // 5. ...and ZERO rows were written for the guest to any account/session/progress SQLite table!
    assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM registered_accounts').get().c, 0);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM user_sessions').get().c, 0);
    assert.equal(
      app.db.prepare("SELECT COUNT(*) AS c FROM journal_trades WHERE user_email != 'demo@pulseintraday.in'").get().c,
      0
    );
    assert.equal(
      app.db.prepare("SELECT COUNT(*) AS c FROM price_alerts WHERE user_email != 'demo@pulseintraday.in'").get().c,
      0
    );
    assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM user_tip_checks').get().c, 0);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM user_challenge_decisions').get().c, 0);

    // Billing endpoints cleanly block guest sessions
    const billRes = await fetch(`${app.baseUrl}/api/plan/checkout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ billingCycle: 'annual' }),
    });
    assert.equal(billRes.status, 403);
  } finally {
    await app.close();
  }
});

test('Counterfactual circuit-breaker simulator & live today breaker block revenge, daily stop, and churn cleanly', async () => {
  const trades = [
    // Trade 1: Winning setup in RELIANCE
    {
      id: 'c1',
      symbol: 'RELIANCE',
      side: 'LONG',
      quantity: 20,
      entry_price: 1300,
      stop_loss: 1290,
      exit_price: 1350,
      status: 'CLOSED',
      session_date: '2026-12-17',
      created_at: '2026-12-17T09:20:00Z',
    },
    // Trade 2: Loss in TCS -> adds TCS to losingSymbolsToday
    {
      id: 'c2',
      symbol: 'TCS',
      side: 'LONG',
      quantity: 10,
      entry_price: 4100,
      stop_loss: 4050,
      exit_price: 4000,
      status: 'CLOSED',
      session_date: '2026-12-17',
      created_at: '2026-12-17T10:15:00Z',
    },
    // Trade 3: Same-symbol revenge re-entry in TCS -> blocked by SAME_SYMBOL_REVENGE
    {
      id: 'c3',
      symbol: 'TCS',
      side: 'LONG',
      quantity: 10,
      entry_price: 4000,
      stop_loss: 3950,
      exit_price: 3880,
      status: 'CLOSED',
      session_date: '2026-12-17',
      created_at: '2026-12-17T11:00:00Z',
    },
    // Trade 4: 3rd setup on same day when cap is 2/day -> blocked by OVERTRADING_CAP
    {
      id: 'c4',
      symbol: 'INFY',
      side: 'LONG',
      quantity: 15,
      entry_price: 1850,
      stop_loss: 1830,
      exit_price: 1810,
      status: 'CLOSED',
      session_date: '2026-12-17',
      created_at: '2026-12-17T13:30:00Z',
    },
  ];

  const autopsy = analyzeTradeAutopsy(trades, {
    maxTradesPerDay: 2,
    dailyMaxLossInr: 2500,
    blockRevengeSameSymbol: true,
  });
  const cf = autopsy.counterfactual;
  assert.equal(cf.keptTradesCount, 2);
  assert.equal(cf.blockedTradesCount, 2);
  assert.equal(cf.reasonCounts.revengeBlocks, 1);
  assert.equal(cf.reasonCounts.overtradeBlocks, 1);
  assert.ok(cf.disciplinedNetPnlInr > cf.actualNetPnlInr);
  assert.ok(cf.recoverableEdgeInr > 1500);
  assert.ok(cf.avoidedChargesInr > 50);

  const breaker = evaluateTodayCircuitBreaker(
    trades,
    { maxTradesPerDay: 2, dailyMaxLossInr: 1500, blockRevengeSameSymbol: true },
    '2026-12-17'
  );
  assert.equal(breaker.isLocked, true);
  assert.equal(breaker.remainingTrades, 0);
  assert.equal(breaker.remainingLossBudgetInr, 0);
  assert.ok(breaker.losingSymbolsToday.includes('TCS'));

  // API check via POST /api/trades/autopsy with custom rules
  const app = await startTestApp();
  try {
    const guestRes = await fetch(`${app.baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'quant' }),
    });
    const guest = await guestRes.json();
    const res = await fetch(`${app.baseUrl}/api/trades/autopsy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`,
      },
      body: JSON.stringify({
        trades,
        rules: { maxTradesPerDay: 2, dailyMaxLossInr: 2500, blockRevengeSameSymbol: true },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.autopsy.counterfactual.blockedTradesCount, 2);
    assert.ok(body.circuitBreaker);
  } finally {
    await app.close();
  }
});




