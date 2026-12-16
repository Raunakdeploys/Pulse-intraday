import { parseJournalImportInput } from './journalBackup.js';

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function splitCsvLine(line) {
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
    } else if (ch === ',' && !inQuotes) {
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

export function normalizeBrokerSymbol(raw) {
  let sym = stripFormulaPrefix(String(raw || ''))
    .trim()
    .toUpperCase();
  sym = sym.replace(/\.(NS|BO)$/i, '');
  sym = sym.replace(/-(EQ|BE|BL|BZ|SM|ST)$/i, '');
  return sym;
}

function normalizeTradeSide(raw) {
  const val = stripFormulaPrefix(String(raw || ''))
    .trim()
    .toUpperCase();
  if (val === 'B' || val === 'BUY' || val === 'LONG' || val === 'BOUGHT') return 'BUY';
  if (val === 'S' || val === 'SELL' || val === 'SHORT' || val === 'SOLD') return 'SELL';
  return null;
}

export function normalizeSessionDate(rawDate, rawExecTime) {
  const candidate = String(rawDate || rawExecTime || '').trim();
  if (!candidate) return new Date().toISOString().slice(0, 10);

  const isoMatch = candidate.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = candidate.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }

  const monthMap = {
    JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
    JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
  };
  const dMonY = candidate.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})/);
  if (dMonY && monthMap[dMonY[2].toUpperCase()]) {
    return `${dMonY[3]}-${monthMap[dMonY[2].toUpperCase()]}-${dMonY[1].padStart(2, '0')}`;
  }

  return new Date().toISOString().slice(0, 10);
}

function extractSortTimestamp(rawDate, rawExecTime, idx) {
  const combined = String(rawExecTime || rawDate || '').trim();
  const parsed = Date.parse(combined);
  if (!Number.isNaN(parsed)) return parsed;
  const isoDay = normalizeSessionDate(rawDate, rawExecTime);
  const timeMatch = combined.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    const tStr = `${isoDay}T${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}:${(timeMatch[3] || '00').padStart(2, '0')}+05:30`;
    const tMs = Date.parse(tStr);
    if (!Number.isNaN(tMs)) return tMs;
  }
  return Date.parse(`${isoDay}T09:15:00+05:30`) + idx;
}

export function computeIndianIntradayChargesClient({ side, quantity, entry_price, exit_price }) {
  const qty = Number(quantity);
  const entry = Number(entry_price);
  const exit = exit_price === null || exit_price === undefined || exit_price === '' ? null : Number(exit_price);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0) {
    return { hasExit: false, grossPnl: 0, totalCharges: 0, netAfterCharges: 0 };
  }
  const isShort = String(side || 'LONG').toUpperCase() === 'SHORT';
  const buyValue = isShort ? exit * qty : entry * qty;
  const sellValue = isShort ? entry * qty : exit * qty;
  const turnover = buyValue + sellValue;
  const grossPnl = round2(isShort ? (entry - exit) * qty : (exit - entry) * qty);
  const brokerage = round2(Math.min(20, buyValue * 0.0003) + Math.min(20, sellValue * 0.0003));
  const stt = round2(sellValue * 0.00025);
  const exchangeTxn = round2(turnover * 0.0000297);
  const sebiCharges = round2(turnover * 0.000001);
  const stampDuty = round2(buyValue * 0.00003);
  const gst = round2((brokerage + exchangeTxn + sebiCharges) * 0.18);
  const totalCharges = round2(brokerage + stt + exchangeTxn + sebiCharges + stampDuty + gst);
  return {
    hasExit: true,
    grossPnl,
    totalCharges,
    netAfterCharges: round2(grossPnl - totalCharges),
  };
}

function detectBrokerLabel(normalizedHeaders) {
  const set = new Set(normalizedHeaders);
  if (set.has('trade_type') && set.has('order_execution_time')) return 'Zerodha Kite CSV';
  if (set.has('stock name') || set.has('execution date and time')) return 'Groww CSV';
  if (set.has('scrip name') || set.has('exchange order no') || set.has('buy/sell')) return 'Dhan / Upstox CSV';
  return 'Broker Tradebook CSV';
}

function buildPairedTrade({ symbol, side, quantity, entryPrice, exitPrice, sessionDate, brokerLabel, orderNote }) {
  const cleanEntry = round2(entryPrice);
  const stopRef = side === 'LONG' ? round2(cleanEntry * 0.9925) : round2(cleanEntry * 1.0075);
  const hasExit = exitPrice !== null && exitPrice !== undefined;
  const status = hasExit ? 'CLOSED' : 'OPEN';
  const charges = computeIndianIntradayChargesClient({
    side,
    quantity,
    entry_price: cleanEntry,
    exit_price: hasExit ? round2(exitPrice) : null,
  });

  const noteParts = [`${brokerLabel} (FIFO)`];
  if (orderNote) noteParts.push(orderNote);
  if (charges.hasExit) {
    noteParts.push(`Est. NSE charges ₹${charges.totalCharges.toFixed(2)}`);
  } else {
    noteParts.push('Unmatched open leg');
  }

  return {
    symbol,
    side,
    setup: 'Broker Import (FIFO)',
    quantity,
    entry_price: cleanEntry,
    stop_loss: Math.max(0.05, stopRef),
    target_price: null,
    exit_price: hasExit ? round2(exitPrice) : null,
    status,
    session_date: sessionDate,
    notes: noteParts.join(' · '),
    _previewGrossPnl: charges.grossPnl,
    _previewCharges: charges.totalCharges,
    _previewNetPnl: charges.netAfterCharges,
  };
}

export function parseBrokerOrBackupImport(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return {
      format: 'empty',
      brokerLabel: null,
      fillsCount: 0,
      rows: [],
      invalidLines: [],
      summary: { closedCount: 0, openCount: 0, grossPnlInr: 0, totalChargesInr: 0, netAfterChargesInr: 0 },
    };
  }

  // Delegate JSON or Pulse backup/snippet directly if not a broker execution CSV
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const res = parseJournalImportInput(trimmed);
    return {
      ...res,
      brokerLabel: 'Pulse JSON Backup',
      fillsCount: res.rows.length,
      summary: summarizeParsedRows(res.rows),
    };
  }

  const lines = trimmed
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      format: 'empty',
      brokerLabel: null,
      fillsCount: 0,
      rows: [],
      invalidLines: [],
      summary: { closedCount: 0, openCount: 0, grossPnlInr: 0, totalChargesInr: 0, netAfterChargesInr: 0 },
    };
  }

  const headerCells = splitCsvLine(lines[0]).map((c) => stripFormulaPrefix(c).toLowerCase().trim());

  // Check if this is already a Pulse Intraday paired export CSV
  const isPulsePairedCsv =
    headerCells.includes('symbol') &&
    (headerCells.includes('entry_price') || headerCells.includes('entry')) &&
    headerCells.includes('stop_loss');

  if (isPulsePairedCsv || (!headerCells.includes('symbol') && !headerCells.includes('tradingsymbol') && !headerCells.includes('stock name') && !headerCells.includes('scrip name') && !headerCells.includes('instrument'))) {
    const res = parseJournalImportInput(trimmed);
    return {
      ...res,
      brokerLabel: res.format === 'csv-header' ? 'Pulse CSV Backup' : 'Quick CSV Snippet',
      fillsCount: res.rows.length,
      summary: summarizeParsedRows(res.rows),
    };
  }

  const colMap = new Map();
  headerCells.forEach((h, i) => colMap.set(h, i));
  const findCol = (...aliases) => {
    for (const a of aliases) {
      if (colMap.has(a)) return colMap.get(a);
    }
    return -1;
  };

  const symbolCol = findCol('symbol', 'tradingsymbol', 'trading symbol', 'stock name', 'scrip name', 'scrip', 'instrument', 'company');
  const sideCol = findCol('trade_type', 'type', 'buy/sell', 'transaction type', 'transaction_type', 'side', 'action');
  const qtyCol = findCol('quantity', 'qty', 'filled qty', 'filled_qty', 'trade qty', 'shares');
  const priceCol = findCol('price', 'trade price', 'trade_price', 'avg price', 'avg_price', 'average price', 'rate', 'execution price');
  const dateCol = findCol('trade_date', 'date', 'order date', 'trade date', 'session_date');
  const timeCol = findCol('order_execution_time', 'execution date and time', 'execution time', 'exchange time', 'order time', 'time', 'trade_time');
  const orderCol = findCol('order_id', 'trade_id', 'order no', 'exchange order no');

  if (symbolCol === -1 || sideCol === -1 || qtyCol === -1 || priceCol === -1) {
    const fallback = parseJournalImportInput(trimmed);
    return {
      ...fallback,
      brokerLabel: 'CSV Import',
      fillsCount: fallback.rows.length,
      summary: summarizeParsedRows(fallback.rows),
    };
  }

  const brokerLabel = detectBrokerLabel(headerCells);
  const invalidLines = [];
  const fills = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    const symbol = normalizeBrokerSymbol(cells[symbolCol]);
    const action = normalizeTradeSide(cells[sideCol]);
    const qtyNum = Number(String(cells[qtyCol] || '').replace(/,/g, '').trim());
    const priceNum = Number(String(cells[priceCol] || '').replace(/[₹,\s]/g, '').trim());
    const rawDate = dateCol >= 0 ? cells[dateCol] : '';
    const rawTime = timeCol >= 0 ? cells[timeCol] : '';
    const sessionDate = normalizeSessionDate(rawDate, rawTime);
    const orderId = orderCol >= 0 ? stripFormulaPrefix(cells[orderCol] || '') : '';

    if (!symbol || (!/^[A-Z0-9&-]{1,20}$/.test(symbol) && symbol !== 'NIFTY 50')) {
      invalidLines.push({ line: i + 1, message: `Line ${i + 1}: Invalid NSE ticker "${cells[symbolCol] || ''}".` });
      continue;
    }
    if (!action) {
      invalidLines.push({ line: i + 1, message: `Line ${i + 1} (${symbol}): Expected BUY or SELL.` });
      continue;
    }
    if (!Number.isFinite(qtyNum) || !Number.isInteger(qtyNum) || qtyNum <= 0) {
      invalidLines.push({ line: i + 1, message: `Line ${i + 1} (${symbol}): Quantity must be a positive whole number.` });
      continue;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      invalidLines.push({ line: i + 1, message: `Line ${i + 1} (${symbol}): Execution price must be positive.` });
      continue;
    }

    fills.push({
      symbol,
      action,
      quantity: qtyNum,
      price: priceNum,
      sessionDate,
      orderId,
      ts: extractSortTimestamp(rawDate, rawTime, i),
    });
  }

  // Group chronologically by (sessionDate, symbol) and pair FIFO
  const groups = new Map();
  for (const f of fills) {
    const key = `${f.sessionDate}::${f.symbol}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }

  const rows = [];
  for (const [, groupFills] of groups.entries()) {
    groupFills.sort((a, b) => a.ts - b.ts);
    const openLots = [];

    for (const fill of groupFills) {
      let remaining = fill.quantity;

      while (remaining > 0 && openLots.length > 0 && openLots[0].action !== fill.action) {
        const lot = openLots[0];
        const matchedQty = Math.min(remaining, lot.quantity);
        const side = lot.action === 'BUY' ? 'LONG' : 'SHORT';
        rows.push(
          buildPairedTrade({
            symbol: fill.symbol,
            side,
            quantity: matchedQty,
            entryPrice: lot.price,
            exitPrice: fill.price,
            sessionDate: fill.sessionDate,
            brokerLabel,
            orderNote: lot.orderId ? `Order #${lot.orderId.slice(-6)}` : '',
          })
        );
        lot.quantity -= matchedQty;
        remaining -= matchedQty;
        if (lot.quantity <= 0) openLots.shift();
      }

      if (remaining > 0) {
        openLots.push({
          ...fill,
          quantity: remaining,
        });
      }
    }

    for (const remLot of openLots) {
      rows.push(
        buildPairedTrade({
          symbol: remLot.symbol,
          side: remLot.action === 'BUY' ? 'LONG' : 'SHORT',
          quantity: remLot.quantity,
          entryPrice: remLot.price,
          exitPrice: null,
          sessionDate: remLot.sessionDate,
          brokerLabel,
          orderNote: remLot.orderId ? `Order #${remLot.orderId.slice(-6)}` : '',
        })
      );
    }
  }

  return {
    format: 'broker-fifo',
    brokerLabel,
    fillsCount: fills.length,
    rows,
    invalidLines,
    summary: summarizeParsedRows(rows),
  };
}

function summarizeParsedRows(rows = []) {
  let closedCount = 0;
  let openCount = 0;
  let grossPnlInr = 0;
  let totalChargesInr = 0;

  for (const r of rows) {
    const charges = computeIndianIntradayChargesClient({
      side: r.side,
      quantity: r.quantity,
      entry_price: r.entry_price,
      exit_price: r.exit_price,
    });
    if (charges.hasExit) {
      closedCount += 1;
      grossPnlInr += charges.grossPnl;
      totalChargesInr += charges.totalCharges;
    } else {
      openCount += 1;
    }
  }

  return {
    closedCount,
    openCount,
    grossPnlInr: round2(grossPnlInr),
    totalChargesInr: round2(totalChargesInr),
    netAfterChargesInr: round2(grossPnlInr - totalChargesInr),
  };
}

export const SAMPLE_ZERODHA_CSV = `symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
RELIANCE,INE002A01018,2026-12-15,NSE,EQ,EQ,buy,false,50,1310.00,TRD101,ORD5001,2026-12-15T09:24:10
RELIANCE,INE002A01018,2026-12-15,NSE,EQ,EQ,sell,false,50,1328.40,TRD102,ORD5002,2026-12-15T10:12:35
TCS,INE467B01029,2026-12-15,NSE,EQ,EQ,buy,false,25,4160.00,TRD103,ORD5003,2026-12-15T10:40:00
TCS,INE467B01029,2026-12-15,NSE,EQ,EQ,sell,false,25,4124.00,TRD104,ORD5004,2026-12-15T11:02:18
TCS,INE467B01029,2026-12-15,NSE,EQ,EQ,buy,false,25,4132.00,TRD105,ORD5005,2026-12-15T11:11:44
TCS,INE467B01029,2026-12-15,NSE,EQ,EQ,sell,false,25,4102.00,TRD106,ORD5006,2026-12-15T11:39:05
HDFCBANK,INE040A01034,2026-12-15,NSE,EQ,EQ,sell,false,40,1748.00,TRD107,ORD5007,2026-12-15T12:15:12
HDFCBANK,INE040A01034,2026-12-15,NSE,EQ,EQ,buy,false,40,1734.50,TRD108,ORD5008,2026-12-15T13:20:49
INFY,INE009A01021,2026-12-15,NSE,EQ,EQ,buy,false,30,1850.00,TRD109,ORD5009,2026-12-15T14:48:00`;
