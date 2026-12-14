import { resolveQuickAlias } from '../providers/marketData.js';

function splitDelimitedLine(line, delimiter = ',') {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function stripFormulaPrefix(str) {
  if (typeof str !== 'string') return '';
  return str.startsWith("'") && /^[=+\-@\t\r]/.test(str.slice(1)) ? str.slice(1) : str;
}

function normalizeHeaderName(raw) {
  return stripFormulaPrefix(String(raw || ''))
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeDateToIso(rawDate) {
  const val = String(rawDate || '').trim();
  if (!val) return new Date().toISOString().slice(0, 10);

  // YYYY-MM-DD or YYYY-MM-DD HH:MM:SS
  const isoMatch = val.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = val.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }

  // DD MMM YYYY (e.g., 12 May 2025 or 12-May-2025)
  const parsed = Date.parse(val);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function cleanNumeric(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeBrokerSymbol(rawSymbol) {
  const s = String(rawSymbol || '')
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/i, '')
    .replace(/-(EQ|BE|BZ|SM|ST)$/i, '');
  if (!s) return '';
  const { symbol } = resolveQuickAlias(s);
  return symbol || s.replace(/\s+/g, '');
}

export function detectBrokerFormat(headers = [], requestedBroker = 'auto') {
  const req = String(requestedBroker || 'auto').trim().toLowerCase();
  if (['zerodha', 'dhan', 'upstox', 'groww', 'angelone', 'pulse'].includes(req)) {
    return req;
  }

  const hSet = new Set(headers);
  if (hSet.has('trade_type') && (hSet.has('isin') || hSet.has('order_execution_time') || hSet.has('series'))) {
    return 'zerodha';
  }
  if ((hSet.has('trading_symbol') || hSet.has('symbol')) && (hSet.has('transaction_type') || hSet.has('buy_sell'))) {
    if (hSet.has('dhan_order_id') || hSet.has('exchange_segment') || hSet.has('drv_expiry_date')) return 'dhan';
    if (hSet.has('scrip_name') || hSet.has('trade_num') || hSet.has('trade_price')) return 'upstox';
  }
  if (hSet.has('stock_name') && (hSet.has('avg_price') || hSet.has('execution_date') || hSet.has('order_status'))) {
    return 'groww';
  }
  if (hSet.has('scrip') || hSet.has('buy_sell_type') || hSet.has('net_rate')) {
    return 'angelone';
  }
  if (hSet.has('symbol') && (hSet.has('entry_price') || hSet.has('entry'))) {
    return 'pulse';
  }
  return 'generic_broker';
}

function readCell(cells, idxMap, candidates) {
  for (const key of candidates) {
    const idx = idxMap[key];
    if (idx !== undefined && cells[idx] !== undefined) {
      const val = stripFormulaPrefix(cells[idx]).trim();
      if (val !== '') return val;
    }
  }
  return '';
}

/**
 * Pairs sequential equity fills per (symbol, session_date) into complete journal trades,
 * or keeps unmatched open legs with an explicit 2% protective reference stop so nothing fails silently.
 */
function foldFillsIntoJournalTrades(fills, brokerLabel) {
  const openInventory = new Map();
  const trades = [];

  for (const fill of fills) {
    const key = `${fill.symbol}__${fill.session_date}`;
    const queue = openInventory.get(key) || [];

    // Look for opposite fill in same symbol + session to close/pair intraday round-trip
    const oppIdx = queue.findIndex((leg) => leg.txSide !== fill.txSide && leg.remainingQty > 0);
    if (oppIdx >= 0) {
      let qtyToMatch = fill.quantity;
      while (qtyToMatch > 0) {
        const idx = queue.findIndex((leg) => leg.txSide !== fill.txSide && leg.remainingQty > 0);
        if (idx < 0) break;
        const openLeg = queue[idx];
        const matchedQty = Math.min(qtyToMatch, openLeg.remainingQty);
        openLeg.remainingQty -= matchedQty;
        qtyToMatch -= matchedQty;

        const journalSide = openLeg.txSide === 'BUY' ? 'LONG' : 'SHORT';
        const stopLoss =
          journalSide === 'LONG'
            ? Number((openLeg.price * 0.985).toFixed(2))
            : Number((openLeg.price * 1.015).toFixed(2));
        const targetPrice =
          journalSide === 'LONG'
            ? Number((openLeg.price * 1.03).toFixed(2))
            : Number((openLeg.price * 0.97).toFixed(2));

        trades.push({
          symbol: fill.symbol,
          side: journalSide,
          setup: `${brokerLabel} Tradebook`,
          quantity: matchedQty,
          entry_price: Number(openLeg.price.toFixed(2)),
          exit_price: Number(fill.price.toFixed(2)),
          stop_loss: stopLoss,
          target_price: targetPrice,
          status: 'CLOSED',
          session_date: fill.session_date,
          notes: `Auto-paired from ${brokerLabel} tradebook (${openLeg.rawSide} ${matchedQty} @ ₹${openLeg.price} -> ${fill.rawSide} @ ₹${fill.price}).`,
        });
      }

      if (qtyToMatch > 0) {
        queue.push({ ...fill, remainingQty: qtyToMatch });
      }
      openInventory.set(key, queue.filter((q) => q.remainingQty > 0));
    } else {
      queue.push({ ...fill, remainingQty: fill.quantity });
      openInventory.set(key, queue);
    }
  }

  // Remaining unpaired fills become OPEN positions with explicit default 2% guardrail stop
  for (const queue of openInventory.values()) {
    for (const leg of queue) {
      if (leg.remainingQty <= 0) continue;
      const journalSide = leg.txSide === 'BUY' ? 'LONG' : 'SHORT';
      const stopLoss =
        journalSide === 'LONG'
          ? Number((leg.price * 0.98).toFixed(2))
          : Number((leg.price * 1.02).toFixed(2));
      const targetPrice =
        journalSide === 'LONG'
          ? Number((leg.price * 1.04).toFixed(2))
          : Number((leg.price * 0.96).toFixed(2));
      trades.push({
        symbol: leg.symbol,
        side: journalSide,
        setup: `${brokerLabel} Tradebook`,
        quantity: leg.remainingQty,
        entry_price: Number(leg.price.toFixed(2)),
        exit_price: null,
        stop_loss: stopLoss,
        target_price: targetPrice,
        status: 'OPEN',
        session_date: leg.session_date,
        notes: `Imported ${brokerLabel} ${leg.rawSide} leg with default 2% reference stop — adjust to your actual chart stop.`,
      });
    }
  }

  return trades;
}

/**
 * Deterministic multi-broker CSV/TSV tradebook parser supporting:
 * - Zerodha Kite Console CSV
 * - DhanHQ Tradebook CSV
 * - Upstox Trade Report CSV
 * - Groww Order History CSV
 * - Angel One Tradebook CSV
 * - Pulse Intraday CSV / Headerless Snippet
 */
export function parseBrokerTradebook(rawText, { broker = 'auto' } = {}) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { brokerDetected: 'empty', rows: [], invalidLines: [], rawFillCount: 0 };
  }

  const lines = trimmed
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { brokerDetected: 'empty', rows: [], invalidLines: [], rawFillCount: 0 };
  }

  // Detect delimiter (comma vs tab)
  const commaCount = (lines[0].match(/,/g) || []).length;
  const tabCount = (lines[0].match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount ? '\t' : ',';

  // Skip leading broker report title banners if first row doesn't look like headers
  let headerIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const cols = splitDelimitedLine(lines[i], delimiter).map(normalizeHeaderName);
    if (
      cols.some((c) => ['symbol', 'trading_symbol', 'tradingsymbol', 'scrip_name', 'stock_name', 'scrip', 'instrument'].includes(c))
    ) {
      headerIdx = i;
      break;
    }
  }

  const headerCols = splitDelimitedLine(lines[headerIdx], delimiter).map(normalizeHeaderName);
  const brokerDetected = detectBrokerFormat(headerCols, broker);
  const idxMap = {};
  headerCols.forEach((h, i) => {
    if (h && idxMap[h] === undefined) idxMap[h] = i;
  });

  const brokerTitleMap = {
    zerodha: 'Zerodha Kite',
    dhan: 'DhanHQ',
    upstox: 'Upstox',
    groww: 'Groww',
    angelone: 'Angel One',
    pulse: 'Pulse CSV',
    generic_broker: 'Broker CSV',
  };
  const brokerLabel = brokerTitleMap[brokerDetected] || 'Broker CSV';

  // Direct Pulse format (already paired trades with entry_price & stop_loss)
  if (brokerDetected === 'pulse') {
    const rows = [];
    const invalidLines = [];
    for (let i = headerIdx + 1; i < lines.length; i += 1) {
      const cells = splitDelimitedLine(lines[i], delimiter);
      const sym = normalizeBrokerSymbol(readCell(cells, idxMap, ['symbol', 'tradingsymbol']));
      const sideRaw = readCell(cells, idxMap, ['side', 'trade_type', 'type']).toUpperCase();
      const side = sideRaw === 'SHORT' || sideRaw === 'SELL' ? 'SHORT' : 'LONG';
      const qty = cleanNumeric(readCell(cells, idxMap, ['quantity', 'qty']));
      const entry = cleanNumeric(readCell(cells, idxMap, ['entry_price', 'entry', 'price', 'avg_price']));
      const exit = cleanNumeric(readCell(cells, idxMap, ['exit_price', 'exit']));
      const stop = cleanNumeric(readCell(cells, idxMap, ['stop_loss', 'stop'])) || (entry ? Number((side === 'LONG' ? entry * 0.98 : entry * 1.02).toFixed(2)) : null);
      const target = cleanNumeric(readCell(cells, idxMap, ['target_price', 'target']));
      const status = (readCell(cells, idxMap, ['status']) || (exit ? 'CLOSED' : 'OPEN')).toUpperCase();
      const sessionDate = normalizeDateToIso(readCell(cells, idxMap, ['session_date', 'trade_date', 'date']));
      const setup = readCell(cells, idxMap, ['setup']) || 'Imported Setup';
      const notes = readCell(cells, idxMap, ['notes']) || '';

      if (!sym || !qty || qty < 1 || !entry || entry <= 0) {
        invalidLines.push({ line: i + 1, message: `Row ${i + 1}: missing valid symbol, quantity, or entry price.` });
        continue;
      }
      rows.push({
        symbol: sym,
        side,
        setup,
        quantity: Math.round(qty),
        entry_price: Number(entry.toFixed(2)),
        exit_price: exit && exit > 0 ? Number(exit.toFixed(2)) : null,
        stop_loss: Number(stop.toFixed(2)),
        target_price: target && target > 0 ? Number(target.toFixed(2)) : null,
        status,
        session_date: sessionDate,
        notes,
      });
    }
    return {
      brokerDetected,
      brokerLabel,
      rows,
      invalidLines,
      rawFillCount: rows.length,
    };
  }

  // Broker execution fills (Zerodha / Dhan / Upstox / Groww / Angel One / Generic)
  const fills = [];
  const invalidLines = [];

  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    if (cells.length < 3) continue;

    const orderStatus = readCell(cells, idxMap, ['order_status', 'status']).toLowerCase();
    if (orderStatus && /(reject|cancel|failed|expired)/i.test(orderStatus)) {
      continue; // Skip cancelled/rejected broker orders
    }

    const rawSym = readCell(cells, idxMap, [
      'symbol',
      'trading_symbol',
      'tradingsymbol',
      'scrip_name',
      'scrip',
      'stock_name',
      'instrument',
      'security_name',
    ]);
    const symbol = normalizeBrokerSymbol(rawSym);

    const rawType = readCell(cells, idxMap, [
      'trade_type',
      'transaction_type',
      'buy_sell',
      'buy_sell_type',
      'side',
      'type',
      'order_type',
    ]).toUpperCase();

    const txSide =
      rawType.startsWith('B') || rawType === 'LONG'
        ? 'BUY'
        : rawType.startsWith('S') || rawType === 'SHORT'
          ? 'SELL'
          : '';

    const qty = cleanNumeric(
      readCell(cells, idxMap, ['quantity', 'qty', 'filled_qty', 'executed_qty', 'shares', 'volume'])
    );
    const price = cleanNumeric(
      readCell(cells, idxMap, ['price', 'trade_price', 'avg_price', 'average_price', 'execution_price', 'net_rate', 'rate'])
    );
    const rawDate = readCell(cells, idxMap, [
      'trade_date',
      'order_execution_time',
      'execution_date',
      'date',
      'trade_time',
      'session_date',
      'created_at',
    ]);
    const session_date = normalizeDateToIso(rawDate);

    if (!symbol || !txSide || !qty || qty < 1 || !price || price <= 0) {
      invalidLines.push({
        line: i + 1,
        message: `Row ${i + 1}: could not read symbol (${rawSym || '—'}), BUY/SELL side (${rawType || '—'}), qty, or price.`,
      });
      continue;
    }

    fills.push({
      symbol,
      txSide,
      rawSide: txSide,
      quantity: Math.round(qty),
      price,
      session_date,
    });
  }

  const rows = foldFillsIntoJournalTrades(fills, brokerLabel);
  return {
    brokerDetected,
    brokerLabel,
    rows,
    invalidLines,
    rawFillCount: fills.length,
  };
}
