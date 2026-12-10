import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { initDatabase } from '../server/db/database.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import { parseJournalImportInput } from '../frontend/src/lib/journalBackup.js';

function startTestServer() {
  const db = initDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: { getHealthStatus: () => ({}) }, db }));
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, db });
    });
  });
}

async function apiJson(baseUrl, path, { method = 'GET', token = '', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text };
  }
  return { status: res.status, json, rawText: text };
}

test('Journal CRUD lifecycle: create with timestamps, full edit, ownership isolation, and verified delete', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const demoAuth = await apiJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const otherAuth = await apiJson(baseUrl, '/api/auth/google-demo', { method: 'POST' });
    const token = demoAuth.json.token;
    const otherToken = otherAuth.json.token;

    // 1. Create a valid trade
    const createRes = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: {
        symbol: 'TRENT',
        side: 'LONG',
        setup: 'ORB Breakout',
        quantity: 20,
        entry_price: 5400,
        stop_loss: 5340,
        target_price: 5520,
        status: 'OPEN',
        notes: 'Initial entry above morning high',
      },
    });
    assert.equal(createRes.status, 201);
    const created = createRes.json.trade;
    assert.ok(created.id);
    assert.ok(created.created_at);
    assert.ok(created.updated_at);
    assert.equal(created.symbol, 'TRENT');
    assert.equal(created.pnl, 0);

    // 2. Other user cannot read, edit, or delete Demo Trader's trade
    const otherList = await apiJson(baseUrl, '/api/trades', { token: otherToken });
    assert.equal(otherList.json.trades.length, 0);

    const crossEdit = await apiJson(baseUrl, `/api/trades/${created.id}`, {
      method: 'PATCH',
      token: otherToken,
      body: { notes: 'Unauthorized edit' },
    });
    assert.equal(crossEdit.status, 404);

    const crossDelete = await apiJson(baseUrl, `/api/trades/${created.id}`, {
      method: 'DELETE',
      token: otherToken,
    });
    assert.equal(crossDelete.status, 404);

    // 3. Full field edit updates symbol, qty, prices, and recomputes P&L + updated_at
    await new Promise((r) => setTimeout(r, 15));
    const editRes = await apiJson(baseUrl, `/api/trades/${created.id}`, {
      method: 'PATCH',
      token,
      body: {
        symbol: 'TITAN',
        side: 'SHORT',
        setup: 'Mean Reversion',
        quantity: 10,
        entry_price: 3500,
        stop_loss: 3540,
        target_price: 3420,
        exit_price: 3450,
        status: 'CLOSED',
        notes: '=SUM(1+1) updated thesis',
      },
    });
    assert.equal(editRes.status, 200);
    const edited = editRes.json.trade;
    assert.equal(edited.symbol, 'TITAN');
    assert.equal(edited.side, 'SHORT');
    assert.equal(edited.quantity, 10);
    assert.equal(edited.pnl, 500);
    assert.equal(edited.pnl_pct, 1.43);
    assert.notEqual(edited.updated_at, created.updated_at);

    // 4. Clearing exit_price back to null resets P&L to 0 when reopened
    const reopenRes = await apiJson(baseUrl, `/api/trades/${created.id}`, {
      method: 'PATCH',
      token,
      body: { status: 'OPEN', exit_price: null },
    });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.json.trade.exit_price, null);
    assert.equal(reopenRes.json.trade.pnl, 0);

    // 5. Verified delete removes the row and second delete returns 404
    const del1 = await apiJson(baseUrl, `/api/trades/${created.id}`, { method: 'DELETE', token });
    assert.equal(del1.status, 200);
    assert.equal(del1.json.deleted, true);

    const del2 = await apiJson(baseUrl, `/api/trades/${created.id}`, { method: 'DELETE', token });
    assert.equal(del2.status, 404);
  } finally {
    server.close();
  }
});

test('Validation guards & duplicate prevention block bad formats, missing fields, and duplicate trades', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const auth = await apiJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const token = auth.json.token;

    // Empty required fields
    const emptyRes = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: '', quantity: '', entry_price: '', stop_loss: '' },
    });
    assert.equal(emptyRes.status, 400);

    // Text in number field
    const textQty = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'INFY', side: 'LONG', setup: 'ORB Breakout', quantity: 'abc', entry_price: 1800, stop_loss: 1780 },
    });
    assert.equal(textQty.status, 400);

    // Negative / fractional quantities & zero stop loss
    const negEntry = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'INFY', side: 'LONG', setup: 'ORB Breakout', quantity: 10.5, entry_price: -1800, stop_loss: 0 },
    });
    assert.equal(negEntry.status, 400);

    // Stop loss equals entry price
    const sameStop = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'INFY', side: 'LONG', setup: 'ORB Breakout', quantity: 10, entry_price: 1800, stop_loss: 1800 },
    });
    assert.equal(sameStop.status, 400);

    // CLOSED without exit_price
    const closedNoExit = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'INFY', side: 'LONG', setup: 'ORB Breakout', quantity: 10, entry_price: 1800, stop_loss: 1780, status: 'CLOSED' },
    });
    assert.equal(closedNoExit.status, 400);

    // Inverted directional stop loss (LONG with stop above entry, SHORT with stop below entry)
    const badLongStop = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'ICICIBANK', side: 'LONG', setup: 'ORB Breakout', quantity: 50, entry_price: 10000, stop_loss: 12000 },
    });
    assert.equal(badLongStop.status, 400);

    const badShortStop = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token,
      body: { symbol: 'TCS', side: 'SHORT', setup: 'Mean Reversion', quantity: 10, entry_price: 4100, stop_loss: 3900 },
    });
    assert.equal(badShortStop.status, 400);

    // Valid create followed by exact duplicate -> 409 Conflict
    const payload = {
      symbol: 'SBIN',
      side: 'LONG',
      setup: 'Gap & Go',
      quantity: 35,
      entry_price: 810,
      stop_loss: 798,
      session_date: '2026-12-10',
    };
    const first = await apiJson(baseUrl, '/api/trades', { method: 'POST', token, body: payload });
    assert.equal(first.status, 201);

    const dup = await apiJson(baseUrl, '/api/trades', { method: 'POST', token, body: payload });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.code, 'DUPLICATE_TRADE');
  } finally {
    server.close();
  }
});

test('CSV & JSON export neutralizes formula injection and round-trip restores via import & serverless sync', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const auth = await apiJson(baseUrl, '/api/auth/google-demo', { method: 'POST' });
    const token = auth.json.token;

    // Seed two trades including formula-like notes
    const batch = await apiJson(baseUrl, '/api/trades/import', {
      method: 'POST',
      token,
      body: {
        trades: [
          {
            symbol: 'WIPRO',
            side: 'LONG',
            setup: 'ORB Breakout',
            quantity: 100,
            entry_price: 295.4,
            stop_loss: 291.8,
            target_price: 304.0,
            exit_price: 301.0,
            status: 'CLOSED',
            notes: '=HYPERLINK("http://evil.test","click")',
          },
          {
            symbol: 'WIPRO',
            side: 'LONG',
            setup: 'ORB Breakout',
            quantity: 100,
            entry_price: 295.4,
            stop_loss: 291.8,
            target_price: 304.0,
            exit_price: 301.0,
            status: 'CLOSED',
            notes: 'Duplicate row inside same import batch',
          },
          {
            symbol: 'BAD',
            side: 'LONG',
            setup: 'ORB',
            quantity: -5,
            entry_price: 'nope',
            stop_loss: 100,
          },
        ],
      },
    });
    assert.equal(batch.status, 201);
    assert.equal(batch.json.importedCount, 1);
    assert.equal(batch.json.skippedDuplicates.length, 1);
    assert.equal(batch.json.invalidRows.length, 1);

    // Export CSV and verify formula prefix neutralization & timestamp columns
    const csvRes = await fetch(`${baseUrl}/api/trades/export?format=csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('target_price,status,pnl,pnl_pct,session_date,notes,created_at,updated_at'));
    assert.ok(csvText.includes("'=HYPERLINK"));

    // Parse exported CSV with frontend parser and verify full round-trip compatibility
    const parsedCsv = parseJournalImportInput(csvText);
    assert.equal(parsedCsv.format, 'csv-header');
    assert.equal(parsedCsv.rows.length, 1);
    assert.equal(parsedCsv.rows[0].symbol, 'WIPRO');
    assert.equal(parsedCsv.rows[0].target_price, 304);
    assert.equal(parsedCsv.rows[0].notes, '=HYPERLINK("http://evil.test","click")');

    // Export JSON and test serverless sync after wiping SQLite rows
    const jsonExport = await apiJson(baseUrl, '/api/trades/export?format=json', { token });
    assert.equal(jsonExport.status, 200);
    assert.equal(jsonExport.json.count, 1);

    const parsedJson = parseJournalImportInput(JSON.stringify(jsonExport.json));
    assert.equal(parsedJson.format, 'json');
    assert.equal(parsedJson.rows.length, 1);

    // Delete from DB, then verify /api/trades/sync restores client backup cleanly
    const tradeId = jsonExport.json.trades[0].id;
    await apiJson(baseUrl, `/api/trades/${tradeId}`, { method: 'DELETE', token });
    const afterDelete = await apiJson(baseUrl, '/api/trades', { token });
    assert.equal(afterDelete.json.trades.length, 0);

    const synced = await apiJson(baseUrl, '/api/trades/sync', {
      method: 'POST',
      token,
      body: { trades: jsonExport.json.trades, deletedIds: [] },
    });
    assert.equal(synced.status, 200);
    assert.equal(synced.json.trades.length, 1);
    assert.equal(synced.json.trades[0].symbol, 'WIPRO');
  } finally {
    server.close();
  }
});
