import crypto from 'node:crypto';
import { createId, getDb, sha256 } from './database.js';

let initialized = false;

export function ensurePulseSchema(customDb = null) {
  const db = customDb || getDb();
  if (!customDb && initialized) return db;

  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_trades (
      id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      symbol TEXT NOT NULL,
      company_name TEXT NOT NULL,
      side TEXT NOT NULL,
      setup TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      entry_price REAL NOT NULL,
      exit_price REAL,
      stop_loss REAL NOT NULL,
      target_price REAL,
      status TEXT NOT NULL,
      pnl REAL NOT NULL DEFAULT 0,
      pnl_pct REAL NOT NULL DEFAULT 0,
      session_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS price_alerts (
      id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      symbol TEXT NOT NULL,
      condition TEXT NOT NULL,
      target_value REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      triggered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      auth_mode TEXT NOT NULL,
      preferences_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const tradeCols = db.prepare('PRAGMA table_info(journal_trades)').all().map((c) => c.name);
  if (!tradeCols.includes('updated_at')) {
    db.exec('ALTER TABLE journal_trades ADD COLUMN updated_at TEXT;');
  }
  db.exec('UPDATE journal_trades SET updated_at = created_at WHERE updated_at IS NULL;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_journal_user_created ON journal_trades(user_email, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_alerts_user_created ON price_alerts(user_email, created_at DESC);');

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM journal_trades').get();
  if (countRow.count === 0) {
    const baseMs = Date.now();
    const now = new Date(baseMs).toISOString();
    const today = now.slice(0, 10);
    const seedTrades = [
      {
        symbol: 'RELIANCE',
        company_name: 'Reliance Industries Limited',
        side: 'LONG',
        setup: 'VWAP Pullback',
        quantity: 60,
        entry_price: 1312.4,
        exit_price: 1326.8,
        stop_loss: 1302.0,
        target_price: 1332.0,
        status: 'CLOSED',
        pnl: 864.0,
        pnl_pct: 1.1,
        session_date: today,
        notes: 'Held morning VWAP reclaim with strong institutional volume delta.',
        offsetMinutes: 185,
      },
      {
        symbol: 'INFY',
        company_name: 'Infosys Limited',
        side: 'LONG',
        setup: 'ORB Breakout',
        quantity: 45,
        entry_price: 1842.0,
        exit_price: 1868.5,
        stop_loss: 1828.0,
        target_price: 1875.0,
        status: 'CLOSED',
        pnl: 1192.5,
        pnl_pct: 1.44,
        session_date: today,
        notes: '15-minute opening range breakout above prior day high.',
        offsetMinutes: 140,
      },
      {
        symbol: 'TCS',
        company_name: 'Tata Consultancy Services Limited',
        side: 'SHORT',
        setup: 'Mean Reversion',
        quantity: 20,
        entry_price: 4148.0,
        exit_price: 4169.0,
        stop_loss: 4172.0,
        target_price: 4105.0,
        status: 'REVIEW',
        pnl: -420.0,
        pnl_pct: -0.51,
        session_date: today,
        notes: 'Faded extension too early before NIFTY IT momentum peaked.',
        offsetMinutes: 95,
      },
      {
        symbol: 'HDFCBANK',
        company_name: 'HDFC Bank Limited',
        side: 'LONG',
        setup: 'Gap & Go',
        quantity: 50,
        entry_price: 1738.5,
        exit_price: null,
        stop_loss: 1721.0,
        target_price: 1765.0,
        status: 'OPEN',
        pnl: 415.0,
        pnl_pct: 0.48,
        session_date: today,
        notes: 'Tracking Bank Nifty relative strength; trailing stop below higher low.',
        offsetMinutes: 45,
      },
      {
        symbol: 'ICICIBANK',
        company_name: 'ICICI Bank Limited',
        side: 'LONG',
        setup: 'VWAP Pullback',
        quantity: 70,
        entry_price: 1288.0,
        exit_price: 1299.5,
        stop_loss: 1279.0,
        target_price: 1304.0,
        status: 'CLOSED',
        pnl: 805.0,
        pnl_pct: 0.89,
        session_date: today,
        notes: 'Clean bounce off intraday demand shelf at 11:20 IST.',
        offsetMinutes: 15,
      },
    ];

    const insertTrade = db.prepare(`
      INSERT INTO journal_trades (
        id, user_email, symbol, company_name, side, setup, quantity,
        entry_price, exit_price, stop_loss, target_price, status,
        pnl, pnl_pct, session_date, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const t of seedTrades) {
      const ts = new Date(baseMs - (t.offsetMinutes || 0) * 60_000).toISOString();
      insertTrade.run(
        createId('trd'),
        'demo@pulseintraday.in',
        t.symbol,
        t.company_name,
        t.side,
        t.setup,
        t.quantity,
        t.entry_price,
        t.exit_price,
        t.stop_loss,
        t.target_price,
        t.status,
        t.pnl,
        t.pnl_pct,
        t.session_date,
        t.notes,
        ts,
        ts
      );
    }

    const insertAlert = db.prepare(`
      INSERT INTO price_alerts (id, user_email, symbol, condition, target_value, note, active, triggered, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    insertAlert.run(createId('alr'), 'demo@pulseintraday.in', 'NIFTY 50', 'ABOVE', 26000, 'Breakout watch above 26,000 psychological level', 0, now);
    insertAlert.run(createId('alr'), 'demo@pulseintraday.in', 'RELIANCE', 'BELOW', 1305, 'Intraday demand zone re-entry alert', 0, now);
    insertAlert.run(createId('alr'), 'demo@pulseintraday.in', 'HDFCBANK', 'ABOVE', 1755, 'Scale-out target 1 alert', 1, now);
  }

  initialized = true;
  return db;
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || process.env.GEMINI_API_KEY || 'pulse_intraday_default_hmac_key_v1';
}

function signSessionPayload(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `pulse_v1.${encoded}.${sig}`;
}

function verifySignedSessionToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('pulse_v1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.email) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createSession(db, { email, displayName, authMode }) {
  const defaultPrefs = {
    compactRows: false,
    autoRefreshQuotes: true,
    staleAlertGuard: true,
    defaultRiskPct: 1.0,
    theme: 'light-editorial',
  };
  const now = new Date().toISOString();
  const token = signSessionPayload({
    email,
    displayName,
    authMode,
    iat: Date.now(),
    jti: crypto.randomBytes(8).toString('hex'),
  });
  db.prepare(`
    INSERT OR REPLACE INTO user_sessions (token, email, display_name, auth_mode, preferences_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(token, email, displayName, authMode, JSON.stringify(defaultPrefs), now);
  return {
    token,
    user: {
      email,
      displayName,
      authMode,
      preferences: defaultPrefs,
    },
  };
}

export function getSessionByToken(db, token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM user_sessions WHERE token = ?').get(token);
  if (row) {
    return {
      token: row.token,
      email: row.email,
      displayName: row.display_name,
      authMode: row.auth_mode,
      preferences: JSON.parse(row.preferences_json || '{}'),
    };
  }
  const verified = verifySignedSessionToken(token);
  if (!verified) return null;

  // Re-hydrate across ephemeral serverless containers
  const defaultPrefs = {
    compactRows: false,
    autoRefreshQuotes: true,
    staleAlertGuard: true,
    defaultRiskPct: 1.0,
    theme: 'light-editorial',
  };
  db.prepare(`
    INSERT OR IGNORE INTO user_sessions (token, email, display_name, auth_mode, preferences_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(token, verified.email, verified.displayName || 'Trader', verified.authMode || 'demo', JSON.stringify(defaultPrefs), new Date().toISOString());

  return {
    token,
    email: verified.email,
    displayName: verified.displayName || 'Trader',
    authMode: verified.authMode || 'demo',
    preferences: defaultPrefs,
  };
}

export function hashOtp(email, code) {
  return sha256(`${String(email).trim().toLowerCase()}:${String(code).trim()}`);
}
