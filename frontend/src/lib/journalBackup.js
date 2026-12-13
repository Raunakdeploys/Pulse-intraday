const BACKUP_PREFIX = 'pulse_journal_backup_v1:';

function getBackupKey(email) {
  return `${BACKUP_PREFIX}${String(email || 'anon').trim().toLowerCase()}`;
}

export function loadJournalBackup(email) {
  if (!email) return { trades: [], deletedIds: [], initialized: false };
  try {
    const raw = window.localStorage.getItem(getBackupKey(email));
    if (!raw) return { trades: [], deletedIds: [], initialized: false };
    const parsed = JSON.parse(raw);
    return {
      trades: Array.isArray(parsed?.trades) ? parsed.trades : [],
      deletedIds: Array.isArray(parsed?.deletedIds) ? parsed.deletedIds : [],
      initialized: Boolean(parsed?.initialized),
    };
  } catch {
    return { trades: [], deletedIds: [], initialized: false };
  }
}

export function saveJournalBackup(email, trades, deletedIds = []) {
  if (!email) return;
  try {
    window.localStorage.setItem(
      getBackupKey(email),
      JSON.stringify({
        initialized: true,
        updatedAt: new Date().toISOString(),
        trades: Array.isArray(trades) ? trades : [],
        deletedIds: Array.from(new Set(Array.isArray(deletedIds) ? deletedIds : [])).slice(-250),
      })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function recordBackupUpsert(email, trade) {
  if (!email || !trade?.id) return;
  const current = loadJournalBackup(email);
  const nextTrades = [trade, ...current.trades.filter((t) => t.id !== trade.id)];
  const nextDeleted = current.deletedIds.filter((id) => id !== trade.id);
  saveJournalBackup(email, nextTrades, nextDeleted);
}

export function recordBackupDelete(email, tradeId) {
  if (!email || !tradeId) return;
  const current = loadJournalBackup(email);
  const nextTrades = current.trades.filter((t) => t.id !== tradeId);
  const nextDeleted = Array.from(new Set([...current.deletedIds, tradeId]));
  saveJournalBackup(email, nextTrades, nextDeleted);
}

export function computeSyncPayloadIfNeeded(email, serverTrades = []) {
  if (!email) return null;
  const backup = loadJournalBackup(email);
  if (!backup.initialized) {
    saveJournalBackup(email, serverTrades, []);
    return null;
  }

  const serverMap = new Map(serverTrades.map((t) => [t.id, t]));
  const deletedSet = new Set(backup.deletedIds);

  const missingOnServer = backup.trades.filter((bt) => {
    if (!bt?.id || deletedSet.has(bt.id)) return false;
    const srv = serverMap.get(bt.id);
    if (!srv) return true;
    return Date.parse(bt.updated_at || bt.created_at || 0) > Date.parse(srv.updated_at || srv.created_at || 0);
  });

  const needsDeleteOnServer = serverTrades.some((st) => deletedSet.has(st.id));

  if (missingOnServer.length === 0 && !needsDeleteOnServer) {
    saveJournalBackup(email, serverTrades, backup.deletedIds);
    return null;
  }

  return {
    trades: missingOnServer,
    deletedIds: backup.deletedIds.filter((id) => serverMap.has(id)),
  };
}

const ALERTS_BACKUP_PREFIX = 'pulse_alerts_backup_v1:';

function getAlertsBackupKey(email) {
  return `${ALERTS_BACKUP_PREFIX}${String(email || 'anon').trim().toLowerCase()}`;
}

export function loadAlertsBackup(email) {
  if (!email) return { alerts: [], deletedIds: [], initialized: false };
  try {
    const raw = window.localStorage.getItem(getAlertsBackupKey(email));
    if (!raw) return { alerts: [], deletedIds: [], initialized: false };
    const parsed = JSON.parse(raw);
    return {
      alerts: Array.isArray(parsed?.alerts) ? parsed.alerts : [],
      deletedIds: Array.isArray(parsed?.deletedIds) ? parsed.deletedIds : [],
      initialized: Boolean(parsed?.initialized),
    };
  } catch {
    return { alerts: [], deletedIds: [], initialized: false };
  }
}

export function saveAlertsBackup(email, alerts, deletedIds = []) {
  if (!email) return;
  try {
    window.localStorage.setItem(
      getAlertsBackupKey(email),
      JSON.stringify({
        initialized: true,
        updatedAt: new Date().toISOString(),
        alerts: Array.isArray(alerts) ? alerts : [],
        deletedIds: Array.from(new Set(Array.isArray(deletedIds) ? deletedIds : [])).slice(-150),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordAlertBackupUpsert(email, alertItem) {
  if (!email || !alertItem?.id) return;
  const current = loadAlertsBackup(email);
  const nextAlerts = [alertItem, ...current.alerts.filter((a) => a.id !== alertItem.id)];
  const nextDeleted = current.deletedIds.filter((id) => id !== alertItem.id);
  saveAlertsBackup(email, nextAlerts, nextDeleted);
}

export function recordAlertBackupDelete(email, alertId) {
  if (!email || !alertId) return;
  const current = loadAlertsBackup(email);
  const nextAlerts = current.alerts.filter((a) => a.id !== alertId);
  const nextDeleted = Array.from(new Set([...current.deletedIds, alertId]));
  saveAlertsBackup(email, nextAlerts, nextDeleted);
}

export function computeAlertsSyncPayloadIfNeeded(email, serverAlerts = []) {
  if (!email) return null;
  const backup = loadAlertsBackup(email);
  if (!backup.initialized) {
    saveAlertsBackup(email, serverAlerts, []);
    return null;
  }

  const serverIds = new Set(serverAlerts.map((a) => a.id));
  const deletedSet = new Set(backup.deletedIds);
  const missingOnServer = backup.alerts.filter((ba) => ba?.id && !deletedSet.has(ba.id) && !serverIds.has(ba.id));
  const needsDeleteOnServer = serverAlerts.some((sa) => deletedSet.has(sa.id));

  if (missingOnServer.length === 0 && !needsDeleteOnServer) {
    saveAlertsBackup(email, serverAlerts, backup.deletedIds);
    return null;
  }

  return {
    alerts: missingOnServer,
    deletedIds: backup.deletedIds.filter((id) => serverIds.has(id)),
  };
}

export function validateTradeFields({
  symbol,
  side,
  setup,
  quantity,
  entry_price,
  stop_loss,
  target_price,
  exit_price,
  status,
  session_date,
}) {
  const errors = {};
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!cleanSymbol) {
    errors.symbol = 'Enter an NSE stock symbol (e.g., RELIANCE or INFY).';
  } else if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSymbol) && cleanSymbol !== 'NIFTY 50') {
    errors.symbol = 'Use a valid NSE ticker symbol (letters, numbers, & or -).';
  }

  if (side !== 'LONG' && side !== 'SHORT') {
    errors.side = 'Choose LONG (Buy) or SHORT (Sell).';
  }

  const cleanSetup = String(setup || '').trim();
  if (cleanSetup.length < 2) {
    errors.setup = 'Choose or enter a setup name (at least 2 characters).';
  }

  const qtyRaw = String(quantity ?? '').trim();
  const qtyNum = qtyRaw === '' ? NaN : Number(qtyRaw);
  if (!qtyRaw || !Number.isFinite(qtyNum) || !Number.isInteger(qtyNum) || qtyNum < 1) {
    errors.quantity = 'Enter a whole number of shares (1 or more).';
  }

  const entryRaw = String(entry_price ?? '').trim();
  const entryNum = entryRaw === '' ? NaN : Number(entryRaw);
  if (!entryRaw || !Number.isFinite(entryNum) || entryNum <= 0) {
    errors.entry_price = 'Enter a positive entry price.';
  }

  const stopRaw = String(stop_loss ?? '').trim();
  const stopNum = stopRaw === '' ? NaN : Number(stopRaw);
  const checkDirectionalStop = !status || status === 'OPEN';
  if (!stopRaw || !Number.isFinite(stopNum) || stopNum <= 0) {
    errors.stop_loss = 'Enter a positive stop-loss price.';
  } else if (Number.isFinite(entryNum) && Math.abs(stopNum - entryNum) < 0.0001) {
    errors.stop_loss = 'Stop loss cannot be identical to entry price.';
  } else if (checkDirectionalStop && Number.isFinite(entryNum)) {
    if (side === 'LONG' && stopNum > entryNum) {
      errors.stop_loss = 'For a LONG (Buy) trade, stop loss must be lower than entry price.';
    } else if (side === 'SHORT' && stopNum < entryNum) {
      errors.stop_loss = 'For a SHORT (Sell) trade, stop loss must be higher than entry price.';
    }
  }

  const targetRaw = String(target_price ?? '').trim();
  if (targetRaw !== '') {
    const tNum = Number(targetRaw);
    if (!Number.isFinite(tNum) || tNum <= 0) {
      errors.target_price = 'Target price must be a positive number.';
    }
  }

  const exitRaw = String(exit_price ?? '').trim();
  let exitNum = null;
  if (exitRaw !== '') {
    exitNum = Number(exitRaw);
    if (!Number.isFinite(exitNum) || exitNum <= 0) {
      errors.exit_price = 'Exit price must be a positive number.';
    }
  }

  if (status === 'CLOSED' && (exitRaw === '' || exitNum === null)) {
    errors.exit_price = 'Enter the exit price to mark a trade as CLOSED.';
  }

  if (session_date) {
    const cleanDate = String(session_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      errors.session_date = 'Use YYYY-MM-DD format.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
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

function stripCsvFormulaPrefix(str) {
  if (typeof str !== 'string') return '';
  return str.startsWith("'") && /^[=+\-@\t\r]/.test(str.slice(1)) ? str.slice(1) : str;
}

export function parseJournalImportInput(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { format: 'empty', rows: [], invalidLines: [] };
  }

  // 1. Try JSON backup format ({ trades: [...] } or [...])
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.trades) ? parsed.trades : null;
      if (!arr) {
        return {
          format: 'json',
          rows: [],
          invalidLines: [{ line: 1, message: 'JSON must be an array of trades or an exported { trades: [...] } backup.' }],
        };
      }
      const rows = [];
      const invalidLines = [];
      arr.forEach((item, idx) => {
        if (!item || typeof item !== 'object') {
          invalidLines.push({ line: idx + 1, message: 'Invalid JSON trade object.' });
          return;
        }
        const check = validateTradeFields({
          symbol: item.symbol,
          side: String(item.side || 'LONG').toUpperCase(),
          setup: item.setup || 'Imported Setup',
          quantity: item.quantity,
          entry_price: item.entry_price,
          stop_loss: item.stop_loss,
          target_price: item.target_price,
          exit_price: item.exit_price,
          status: String(item.status || (item.exit_price ? 'CLOSED' : 'REVIEW')).toUpperCase(),
          session_date: item.session_date,
        });
        if (!check.valid) {
          invalidLines.push({
            line: idx + 1,
            message: `${item.symbol || `Row ${idx + 1}`}: ${Object.values(check.errors)[0]}`,
          });
          return;
        }
        rows.push({
          symbol: String(item.symbol).trim().toUpperCase(),
          side: String(item.side || 'LONG').toUpperCase(),
          setup: String(item.setup || 'Imported Setup').trim(),
          quantity: Number(item.quantity),
          entry_price: Number(item.entry_price),
          stop_loss: Number(item.stop_loss),
          target_price: item.target_price !== null && item.target_price !== '' && item.target_price !== undefined ? Number(item.target_price) : null,
          exit_price: item.exit_price !== null && item.exit_price !== '' && item.exit_price !== undefined ? Number(item.exit_price) : null,
          status: String(item.status || (item.exit_price ? 'CLOSED' : 'REVIEW')).toUpperCase(),
          session_date: item.session_date || undefined,
          notes: item.notes ? String(item.notes) : '',
          created_at: item.created_at,
          updated_at: item.updated_at,
        });
      });
      return { format: 'json', rows, invalidLines };
    } catch {
      return {
        format: 'json',
        rows: [],
        invalidLines: [{ line: 1, message: 'Invalid JSON syntax. Check brackets and quotes.' }],
      };
    }
  }

  // 2. Parse CSV (either full exported header CSV or compact 7-col snippet)
  const lines = trimmed
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return { format: 'csv', rows: [], invalidLines: [] };

  const firstCells = splitCsvLine(lines[0]).map((c) => stripCsvFormulaPrefix(c).toLowerCase());
  const hasHeader = firstCells.includes('symbol') && (firstCells.includes('entry_price') || firstCells.includes('entry'));

  const rows = [];
  const invalidLines = [];

  if (hasHeader) {
    const startIdx = 1;
    const colIndex = {};
    firstCells.forEach((h, i) => {
      colIndex[h] = i;
    });
    const readCol = (cells, ...names) => {
      for (const n of names) {
        if (colIndex[n] !== undefined) return stripCsvFormulaPrefix(cells[colIndex[n]] ?? '');
      }
      return '';
    };

    for (let i = startIdx; i < lines.length; i += 1) {
      const cells = splitCsvLine(lines[i]);
      const symbol = readCol(cells, 'symbol').toUpperCase();
      const side = (readCol(cells, 'side') || 'LONG').toUpperCase();
      const setup = readCol(cells, 'setup') || 'ORB Breakout';
      const quantity = readCol(cells, 'quantity', 'qty');
      const entry_price = readCol(cells, 'entry_price', 'entry');
      const stop_loss = readCol(cells, 'stop_loss', 'stop');
      const target_price = readCol(cells, 'target_price', 'target');
      const exit_price = readCol(cells, 'exit_price', 'exit');
      const status = (readCol(cells, 'status') || (exit_price ? 'CLOSED' : 'REVIEW')).toUpperCase();
      const session_date = readCol(cells, 'session_date', 'date');
      const notes = readCol(cells, 'notes');
      const created_at = readCol(cells, 'created_at');
      const updated_at = readCol(cells, 'updated_at');

      const check = validateTradeFields({
        symbol,
        side,
        setup,
        quantity,
        entry_price,
        stop_loss,
        target_price,
        exit_price,
        status,
        session_date,
      });

      if (!check.valid) {
        invalidLines.push({ line: i + 1, message: `${symbol || `Row ${i + 1}`}: ${Object.values(check.errors)[0]}` });
        continue;
      }

      rows.push({
        symbol,
        side,
        setup,
        quantity: Number(quantity),
        entry_price: Number(entry_price),
        stop_loss: Number(stop_loss),
        target_price: target_price ? Number(target_price) : null,
        exit_price: exit_price ? Number(exit_price) : null,
        status,
        session_date: session_date || undefined,
        notes,
        created_at: created_at || undefined,
        updated_at: updated_at || undefined,
      });
    }
    return { format: 'csv-header', rows, invalidLines };
  }

  // Headerless 7-column snippet: SYMBOL,SIDE,SETUP,QTY,ENTRY,STOP,EXIT
  lines.forEach((line, idx) => {
    const cells = splitCsvLine(line).map(stripCsvFormulaPrefix);
    if (cells.length < 6) {
      invalidLines.push({
        line: idx + 1,
        message: `Line ${idx + 1}: Needs at least 6 columns (SYMBOL,SIDE,SETUP,QTY,ENTRY,STOP[,EXIT]).`,
      });
      return;
    }
    const [symbol, rawSide, setup, qty, entry, stop, exit] = cells;
    const cleanSymbol = (symbol || '').toUpperCase();
    const side = (rawSide || 'LONG').toUpperCase();
    const status = exit ? 'CLOSED' : 'OPEN';
    const check = validateTradeFields({
      symbol: cleanSymbol,
      side,
      setup: setup || 'ORB Breakout',
      quantity: qty,
      entry_price: entry,
      stop_loss: stop,
      exit_price: exit,
      status,
    });
    if (!check.valid) {
      invalidLines.push({ line: idx + 1, message: `Line ${idx + 1} (${cleanSymbol || '—'}): ${Object.values(check.errors)[0]}` });
      return;
    }
    rows.push({
      symbol: cleanSymbol,
      side,
      setup: setup || 'ORB Breakout',
      quantity: Number(qty),
      entry_price: Number(entry),
      stop_loss: Number(stop),
      exit_price: exit ? Number(exit) : null,
      status,
      notes: 'Imported from execution snippet.',
    });
  });

  return { format: 'csv-snippet', rows, invalidLines };
}
