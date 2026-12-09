import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { ingestDatasetByCategory } from '../server/datasets/ingestion.js';
import { listDatasetMetadata } from '../server/datasets/metadata.js';
import { validateObservationEnvelope, validateOhlcvRecords } from '../server/datasets/validator.js';
import { initDatabase } from '../server/db/database.js';
import {
  HistoricalDatasetProvider,
  LicensedMarketDataProvider,
  MarketDataAdapter,
  NseMcpProvider,
  PERMISSION_CATEGORIES,
  SyntheticDemoProvider,
  assertPublicDisplayPermitted,
  classifyDatasetFreshness,
  getDetailedProviderHealth,
  getMarketDataPolicy,
  persistMarketObservation,
} from '../server/providers/marketData.js';
import { DataProviderManager } from '../server/providers/providerManager.js';
import { createApiRouter } from '../server/routes/api.js';
import { runPythonScript } from '../server/services/pythonBridge.js';
import { runEarningsReviewSkill } from '../server/skills/earningsReview.js';
import { runValuationReviewSkill } from '../server/skills/valuationReview.js';

test('Permission guardrails enforce all 5 classifications and block private_development & Upstox personal feeds on public endpoints', () => {
  const publicPolicy = getMarketDataPolicy({ appMode: 'public', marketDataMode: 'demo', publicLiveMarketData: false });
  assert.equal(publicPolicy.isPublicDeployment, true);

  // Upstox personal-use token is always tagged restricted_unknown & disabled
  const upstoxAttempt = new LicensedMarketDataProvider({
    enabled: true,
    providerName: 'Upstox Personal Trading API',
    baseUrl: 'https://api.upstox.com',
    apiKey: 'secret-token',
    publicRightsApproved: true,
  });
  const upstoxHealth = upstoxAttempt.checkHealth(publicPolicy);
  assert.equal(upstoxHealth.permissionCategory, PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN);
  assert.equal(upstoxHealth.enabled, false);
  assert.throws(
    () => assertPublicDisplayPermitted({ permissionCategory: PERMISSION_CATEGORIES.RESTRICTED_UNKNOWN }, publicPolicy, 'public'),
    /Public display blocked/i
  );

  // NSE MCP is private_development -> disabled in public mode, blocked if forced onto public response
  const nseMcp = new NseMcpProvider();
  const nseHealthPublic = nseMcp.checkHealth(publicPolicy);
  assert.equal(nseHealthPublic.permissionCategory, PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT);
  assert.equal(nseHealthPublic.enabled, false);
  assert.throws(
    () => assertPublicDisplayPermitted({ permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT }, publicPolicy, 'public'),
    /Public display blocked/i
  );

  // Approved historical & synthetic demo are allowed on public endpoints
  assert.doesNotThrow(() =>
    assertPublicDisplayPermitted({ permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL }, publicPolicy, 'public')
  );
  assert.doesNotThrow(() =>
    assertPublicDisplayPermitted({ permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO }, publicPolicy, 'public')
  );
});

test('HistoricalDatasetProvider loads CSV/JSON datasets preserving turnover, daily returns, sector indices, fundamentals & provenance', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-hist-'));
  try {
    // 1. Write stock CSV with turnover
    fs.writeFileSync(
      path.join(tmpDir, 'RELIANCE.csv'),
      [
        'date,open,high,low,close,volume,turnover',
        '2026-12-07,1300,1320,1295,1310,4500000,5895000000',
        '2026-12-08,1312,1330,1308,1325,5100000,6757500000',
      ].join('\n')
    );

    // 2. Write NIFTY_BANK sector index + fundamentals JSON for TCS + MARKET_BREADTH.json
    fs.writeFileSync(
      path.join(tmpDir, 'NIFTY_BANK.json'),
      JSON.stringify({
        symbol: 'NIFTY BANK',
        exchange: 'NSE',
        frequency: '1d',
        isIndex: true,
        sectorIndexGroup: 'sectoral',
        source: 'NSE_ARCHIVAL_INDEX_CSV',
        permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
        bars: [
          { date: '2026-12-07', open: 51200, high: 51500, low: 51100, close: 51400, volume: 0 },
          { date: '2026-12-08', open: 51420, high: 51800, low: 51350, close: 51750, volume: 0 },
        ],
      })
    );

    fs.writeFileSync(
      path.join(tmpDir, 'MARKET_BREADTH.json'),
      JSON.stringify({
        sessionDate: '2026-12-08',
        advancing: 1420,
        declining: 780,
        unchanged: 110,
        tradingVolume: 2850000000,
        relativeVolume: 1.24,
        source: 'APPROVED_HISTORICAL_BREADTH',
        permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
      })
    );

    const provider = new HistoricalDatasetProvider({ datasetDir: tmpDir });
    const quoteRes = await provider.getQuote('RELIANCE');
    assert.equal(quoteRes.normalized.lastPrice, 1325);
    assert.equal(quoteRes.normalized.previousClose, 1310);
    assert.equal(quoteRes.normalized.turnover, 6757500000);
    assert.equal(quoteRes.normalized.permissionCategory, PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL);
    assert.equal(quoteRes.normalized.frequency, '1d');

    const histRes = await provider.getHistory('RELIANCE', 3);
    assert.equal(histRes.bars.length, 2);
    assert.equal(histRes.bars[1].dailyChange, 15);
    assert.ok(histRes.bars[1].dailyReturnPct > 1);
    assert.equal(histRes.bars[1].turnover, 6757500000);

    const bankIdx = await provider.getIndexData('NIFTY BANK');
    assert.equal(bankIdx.normalized.symbol, 'NIFTY BANK');
    assert.equal(bankIdx.normalized.lastPrice, 51750);

    const breadth = await provider.getMarketBreadth();
    assert.equal(breadth.advancing, 1420);
    assert.equal(breadth.declining, 780);
    assert.equal(breadth.unchanged, 110);
    assert.equal(breadth.tradingVolume, 2850000000);
    assert.equal(breadth.relativeVolume, 1.24);
    assert.equal(breadth.marketBreadth.regime, 'broad_advance');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Dataset validator rejects bad OHLC / missing provenance and freshness classifies by frequency', () => {
  const badEnv = validateObservationEnvelope({ symbol: 'RELIANCE', source: '', sourceTimestamp: null });
  assert.equal(badEnv.valid, false);
  assert.ok(badEnv.errors.length >= 2);

  const badOhlcv = validateOhlcvRecords(
    [{ date: '2026-12-08', open: 100, high: 95, low: 90, close: 105, volume: 1000 }],
    {
      symbol: 'RELIANCE',
      source: 'TEST_CSV',
      exchange: 'NSE',
      frequency: '1d',
      permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    }
  );
  assert.equal(badOhlcv.valid, false);
  assert.match(badOhlcv.errors[0], /OHLC bounds/i);

  // Daily EOD bar stays fresh across a weekend (e.g. 2 days) whereas intraday would be stale
  const twoDaysAgo = new Date(Date.now() - 2 * 86400 * 1000).toISOString();
  const dailyFresh = classifyDatasetFreshness({ sourceTimestamp: twoDaysAgo, frequency: '1d' });
  const intradayStale = classifyDatasetFreshness({ sourceTimestamp: twoDaysAgo, frequency: '5m' });
  assert.equal(dailyFresh.freshness, 'fresh');
  assert.equal(intradayStale.freshness, 'stale');
});

test('Ingestion pipeline persists all 5 dataset categories, updates dataset_metadata, and feeds Python engine & skills', async () => {
  const db = initDatabase(':memory:');

  // A. Stock OHLCV (CSV)
  const stockIngest = ingestDatasetByCategory(db, {
    category: 'stock_ohlcv',
    symbol: 'TCS',
    exchange: 'NSE',
    frequency: '1d',
    source: 'NSE_PUBLIC_ARCHIVAL_CSV',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    csvText: [
      'date,open,high,low,close,volume,turnover',
      ...Array.from({ length: 25 }, (_, i) => {
        const day = String(i + 1).padStart(2, '0');
        const c = 4000 + i * 12;
        return `2026-11-${day},${c - 5},${c + 15},${c - 10},${c},${1200000 + i * 10000},${(c * (1200000 + i * 10000)).toFixed(0)}`;
      }),
    ].join('\n'),
  });
  assert.equal(stockIngest.ingestedCount, 25);

  // B. Index data (NIFTY 50 & NIFTY IT)
  const niftyBars = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    open: 24500 + i * 20,
    high: 24540 + i * 20,
    low: 24470 + i * 20,
    close: 24510 + i * 20,
    volume: 0,
  }));
  const niftyItBars = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    open: 42000 + i * 45,
    high: 42100 + i * 45,
    low: 41950 + i * 45,
    close: 42020 + i * 45,
    volume: 0,
  }));
  ingestDatasetByCategory(db, {
    category: 'index_data',
    symbol: 'NIFTY 50',
    source: 'NSE_ARCHIVAL_INDEX',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    bars: niftyBars,
  });
  ingestDatasetByCategory(db, {
    category: 'index_data',
    symbol: 'NIFTY IT',
    source: 'NSE_ARCHIVAL_INDEX',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    bars: niftyItBars,
  });

  // C. Company fundamentals
  const fundIngest = ingestDatasetByCategory(db, {
    category: 'fundamentals',
    symbol: 'TCS',
    source: 'BSE_XBRL_FILING_ARCHIVE',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    fundamentals: {
      fiscalPeriod: 'FY2026_Q2',
      periodType: 'TTM',
      asOfDate: '2026-10-15',
      revenue: 2553240000000,
      netProfit: 485530000000,
      eps: 134.2,
      peRatio: 29.8,
      pbRatio: 14.1,
      roe: 51.2,
      roce: 64.3,
      debtToEquity: 0.08,
      profitMargins: { operatingMarginPct: 24.6, netMarginPct: 19.0 },
      cashFlow: { operatingCashFlow: 462000000000, freeCashFlow: 421000000000 },
    },
  });
  assert.equal(fundIngest.fiscalPeriod, 'FY2026_Q2');

  // D. Corporate actions
  const caIngest = ingestDatasetByCategory(db, {
    category: 'corporate_actions',
    symbol: 'TCS',
    source: 'NSE_CORPORATE_FILINGS',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    actions: [
      { exDate: '2026-10-20', actionType: 'DIVIDEND', dividendAmount: 10, purpose: 'Interim Dividend Rs 10 Per Share', adjustmentFactor: 1.0 },
      { exDate: '2024-05-10', actionType: 'SPLIT', ratioText: '10:1', purpose: 'Stock Split', adjustmentFactor: 0.1 },
    ],
  });
  assert.equal(caIngest.ingestedCount, 2);

  // E. Market activity
  const mktIngest = ingestDatasetByCategory(db, {
    category: 'market_activity',
    source: 'NSE_EOD_BREADTH_ARCHIVE',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    activity: {
      sessionDate: '2026-11-25',
      advancing: 1510,
      declining: 890,
      unchanged: 100,
      tradingVolume: 3100000000,
      relativeVolume: 1.18,
    },
  });
  assert.equal(mktIngest.record.breadthRegime, 'broad_advance');

  // Also test private_development record stored internally is hidden when filtering public metadata
  ingestDatasetByCategory(db, {
    category: 'market_activity',
    source: 'NSE_BHAVCOPY_MCP_PRIVATE',
    permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
    activity: {
      sessionDate: '2026-12-09',
      advancing: 900,
      declining: 1300,
      unchanged: 80,
      tradingVolume: 2100000000,
      relativeVolume: 0.92,
    },
  });

  const publicMeta = listDatasetMetadata(db, { publicOnly: true });
  const allMeta = listDatasetMetadata(db, { publicOnly: false });
  assert.equal(publicMeta.length, 6);
  assert.equal(allMeta.length, 7);

  // Verify Python analytics engine handles turnover, benchmarkReturns, and sectorRelative20d
  const tcsBars = db
    .prepare("SELECT bar_date AS date, open, high, low, close, volume, turnover FROM ohlcv_bars WHERE symbol = 'TCS' ORDER BY bar_date ASC")
    .all();
  const pyOut = await runPythonScript('analytics/engine.py', {
    symbol: 'TCS',
    stock_bars: tcsBars,
    benchmark_bars: niftyBars,
    sector_bars: niftyItBars,
    sector_index_name: 'NIFTY IT',
    corporate_actions: [],
  });
  assert.equal(pyOut.benchmarkReturns.return20d.sufficient, true);
  assert.equal(pyOut.metrics.sectorRelative20d.sufficient, true);
  assert.equal(pyOut.metrics.sectorRelative20d.value.sectorIndex, 'NIFTY IT');
  assert.ok(pyOut.latestTurnover > 0);
  assert.ok(pyOut.chartSeries[24].dailyReturnPct !== null);

  // Verify skills leverage structured fundamentals when present
  const storedFund = db.prepare("SELECT * FROM company_fundamentals WHERE symbol = 'TCS'").get();
  const fundPayload = {
    fiscalPeriod: storedFund.fiscal_period,
    asOfDate: storedFund.as_of_date,
    revenue: storedFund.revenue,
    netProfit: storedFund.net_profit,
    eps: storedFund.eps,
    peRatio: storedFund.pe_ratio,
    pbRatio: storedFund.pb_ratio,
    roe: storedFund.roe,
    roce: storedFund.roce,
    debtToEquity: storedFund.debt_to_equity,
    profitMargins: { operatingMarginPct: storedFund.operating_margin_pct, netMarginPct: storedFund.net_margin_pct },
    cashFlow: { operatingCashFlow: storedFund.operating_cash_flow, freeCashFlow: storedFund.free_cash_flow },
    source: storedFund.source,
    permissionCategory: storedFund.permission_category,
  };
  const valSkill = runValuationReviewSkill({ quote: { lastPrice: 4288 }, fundamentals: fundPayload });
  const earnSkill = runEarningsReviewSkill({ fundamentals: fundPayload });
  assert.equal(valSkill.sufficient, true);
  assert.equal(valSkill.data.multiplesAvailable, true);
  assert.equal(earnSkill.sufficient, true);
  assert.equal(earnSkill.data.reportedFinancialMetricsAvailable, true);

  // Verify persistMarketObservation records full envelope columns
  const persisted = persistMarketObservation(db, {
    symbol: 'TCS',
    normalized: {
      source: 'SYNTHETIC_DEMO_FIXTURE',
      exchange: 'NSE',
      frequency: 'snapshot',
      permissionCategory: PERMISSION_CATEGORIES.PUBLIC_DEMO,
      turnover: 1234567,
      freshness: 'stale',
    },
    rawPayload: { demo: true },
  });
  const obsRow = db.prepare('SELECT * FROM market_observations WHERE id = ?').get(persisted.id);
  assert.equal(obsRow.permission_category, PERMISSION_CATEGORIES.PUBLIC_DEMO);
  assert.equal(obsRow.frequency, 'snapshot');
  assert.equal(obsRow.exchange, 'NSE');
  assert.equal(obsRow.turnover, 1234567);
});

test('Public HTTP dataset API endpoints expose approved datasets and block private/restricted data', async () => {
  const db = initDatabase(':memory:');
  const adapter = new MarketDataAdapter({
    policy: getMarketDataPolicy({ appMode: 'public', marketDataMode: 'demo', publicLiveMarketData: false }),
    providers: {
      historical_dataset: new HistoricalDatasetProvider(),
      synthetic_demo: new SyntheticDemoProvider(),
      nse_mcp: new NseMcpProvider(),
      licensed_provider: new LicensedMarketDataProvider({
        enabled: true,
        providerName: 'Upstox',
        baseUrl: 'https://api.upstox.com',
        apiKey: 'secret',
      }),
    },
  });

  // Ingest one approved public dataset & one private dataset
  ingestDatasetByCategory(db, {
    category: 'fundamentals',
    symbol: 'INFY',
    source: 'APPROVED_FILING_ARCHIVE',
    permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
    fundamentals: {
      fiscalPeriod: 'FY2026_Q2',
      asOfDate: '2026-10-18',
      revenue: 1620000000000,
      netProfit: 278000000000,
      eps: 67.1,
      peRatio: 26.5,
      pbRatio: 7.8,
      roe: 31.4,
      roce: 40.2,
      debtToEquity: 0.09,
      operatingMarginPct: 21.1,
      netMarginPct: 17.2,
      operatingCashFlow: 295000000000,
      freeCashFlow: 265000000000,
    },
  });

  ingestDatasetByCategory(db, {
    category: 'market_activity',
    source: 'NSE_BHAVCOPY_MCP_PRIVATE',
    permissionCategory: PERMISSION_CATEGORIES.PRIVATE_DEVELOPMENT,
    activity: {
      sessionDate: '2026-12-09',
      advancing: 1100,
      declining: 900,
      unchanged: 50,
      tradingVolume: 1900000000,
      relativeVolume: 1.05,
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter({ db, marketAdapter: adapter }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    // 1. Provider health exposes policy compliance and blocked providers
    const healthRes = await fetch(`${baseUrl}/providers/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.policy.isPublicDeployment, true);
    assert.ok(healthBody.publicRedistributionCompliance.blockedPrivateOrRestrictedProviders.some((p) => p.provider === 'nse_mcp'));
    assert.ok(healthBody.publicRedistributionCompliance.blockedPrivateOrRestrictedProviders.some((p) => p.provider === 'licensed_provider'));

    // 2. Dataset metadata filters out private_development entries automatically in public mode
    const metaRes = await fetch(`${baseUrl}/datasets/metadata`);
    assert.equal(metaRes.status, 200);
    const metaBody = await metaRes.json();
    assert.equal(metaBody.publicOnlyFiltered, true);
    assert.equal(metaBody.datasets.every((d) => d.public_display_approved === true), true);

    // 3. Approved INFY fundamentals are served cleanly
    const fundRes = await fetch(`${baseUrl}/datasets/stocks/INFY/fundamentals`);
    assert.equal(fundRes.status, 200);
    const fundBody = await fundRes.json();
    assert.equal(fundBody.available, true);
    assert.equal(fundBody.metrics.roe, 31.4);
    assert.equal(fundBody.metrics.cashFlow.freeCashFlow, 265000000000);

    // 4. Private market_activity row is hidden on public endpoint -> falls back to clearly labelled public_demo synthetic stub
    const actRes = await fetch(`${baseUrl}/datasets/market-activity`);
    assert.equal(actRes.status, 200);
    const actBody = await actRes.json();
    assert.equal(actBody.permissionCategory, PERMISSION_CATEGORIES.PUBLIC_DEMO);
    assert.equal(actBody.isSynthetic, true);

    // 5. Indices endpoint exposes full NSE broad + sector catalog
    const idxRes = await fetch(`${baseUrl}/datasets/indices`);
    assert.equal(idxRes.status, 200);
    const idxBody = await idxRes.json();
    assert.ok(idxBody.catalog.some((i) => i.symbol === 'NIFTY BANK' && i.group === 'sectoral'));

    // 6. POST /api/datasets/ingest accepts new approved public OHLCV + queryable via GET
    const postRes = await fetch(`${baseUrl}/datasets/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'stock_ohlcv',
        symbol: 'HDFCBANK',
        source: 'APPROVED_HISTORICAL_ARCHIVE',
        permissionCategory: PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
        bars: [
          { date: '2026-12-07', open: 1730, high: 1745, low: 1722, close: 1740, volume: 6500000, turnover: 11310000000 },
          { date: '2026-12-08', open: 1742, high: 1756, low: 1735, close: 1750, volume: 7200000, turnover: 12600000000 },
        ],
      }),
    });
    assert.equal(postRes.status, 201);

    const ohlcvRes = await fetch(`${baseUrl}/datasets/stocks/HDFCBANK/ohlcv`);
    assert.equal(ohlcvRes.status, 200);
    const ohlcvBody = await ohlcvRes.json();
    assert.equal(ohlcvBody.count, 2);
    assert.equal(ohlcvBody.bars[1].dailyChange, 10);
    assert.equal(ohlcvBody.bars[1].turnover, 12600000000);
    assert.equal(ohlcvBody.publicDisplayApproved, true);

    // 7. DataProviderManager and Health check work directly
    const pm = new DataProviderManager(adapter);
    assert.ok(pm.listProviders().length >= 4);
    assert.equal(getDetailedProviderHealth(adapter, db).policy.appMode, 'public');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
