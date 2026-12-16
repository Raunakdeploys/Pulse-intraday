import crypto from 'node:crypto';
import { createId, getDb, sha256 } from './database.js';

let initialized = false;

export const DEFAULT_USER_PREFERENCES = {
  compactRows: false,
  autoRefreshQuotes: true,
  staleAlertGuard: true,
  defaultRiskPct: 1.0,
  theme: 'light-editorial',
};

export const DEFAULT_FOUNDER_EMAILS = [
  'topmostproffesor234@gmail.com',
  'roy.raunak0607@gmail.com',
  'sohomb52@gmail.com',
];

const FOUNDER_PLAN_META = {
  tier: 'FOUNDER',
  label: 'Founder Unlimited',
  monthlyPriceInr: 0,
  annualPriceInr: 0,
  annualSavingsInr: 0,
  dailyAiLimit: 999999,
  unlimited: true,
};

const GUEST_PLAN_META = {
  tier: 'GUEST',
  label: 'Guest Unlimited',
  monthlyPriceInr: 0,
  annualPriceInr: 0,
  annualSavingsInr: 0,
  dailyAiLimit: 999999,
  unlimited: true,
  isGuest: true,
};

export function getFounderEmailSet() {
  const envList = String(process.env.FOUNDER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_FOUNDER_EMAILS, ...envList]);
}

export function isFounderUnlimitedAccount(account, email = '') {
  const cleanEmail = String(account?.email || email || '').trim().toLowerCase();
  if (!cleanEmail || !getFounderEmailSet().has(cleanEmail)) return false;
  return Boolean(account?.email_verified) || String(account?.plan_tier || '').toUpperCase() === 'FOUNDER';
}

export const PLAN_CATALOG = {
  FREE: {
    tier: 'FREE',
    label: 'Starter Free',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    annualSavingsInr: 0,
    dailyAiLimit: 5,
    features: [
      '5 multi-model AI debates per day',
      'Zerodha / Groww / Upstox / Dhan CSV FIFO tradebook import',
      'Indian brokerage & STT charges + Mistake Autopsy + Scorecard',
    ],
  },
  PRO: {
    tier: 'PRO',
    label: 'Active Trader Pro',
    monthlyPriceInr: 499,
    annualPriceInr: 3999,
    annualSavingsInr: 1989,
    dailyAiLimit: 100,
    features: [
      '100 multi-model AI debates per day',
      'Priority multi-stock head-to-head comparisons',
      'CA ITR-3 Speculative Turnover CSV + Mistake Autopsy & AI Coach',
    ],
  },
};

export function getTodayIstDate(now = new Date()) {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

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

    CREATE TABLE IF NOT EXISTS registered_accounts (
      email TEXT PRIMARY KEY,
      google_sub TEXT,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      email_verified INTEGER NOT NULL DEFAULT 0,
      auth_provider TEXT NOT NULL DEFAULT 'google',
      password_hash TEXT,
      preferences_json TEXT NOT NULL DEFAULT '{}',
      login_count INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      nonce_hash TEXT,
      code_challenge TEXT,
      redirect_uri TEXT NOT NULL,
      flow_mode TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS revoked_sessions (
      token_hash TEXT PRIMARY KEY,
      revoked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_tip_checks (
      id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      symbol TEXT NOT NULL,
      input_text TEXT NOT NULL,
      source_url TEXT,
      verdict_label TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 50,
      summary_plain TEXT NOT NULL,
      summary_pro TEXT NOT NULL DEFAULT '',
      hindi_summary TEXT NOT NULL DEFAULT '',
      matched_evidence_json TEXT NOT NULL DEFAULT '[]',
      red_flags_json TEXT NOT NULL DEFAULT '[]',
      next_safe_check TEXT NOT NULL DEFAULT '',
      model_used TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_challenge_decisions (
      id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      planned_capital REAL NOT NULL,
      entry_price REAL,
      stop_loss REAL,
      user_thesis TEXT NOT NULL DEFAULT '',
      bull_points_json TEXT NOT NULL DEFAULT '[]',
      bear_counterpoints_json TEXT NOT NULL DEFAULT '[]',
      decision TEXT NOT NULL DEFAULT 'PENDING',
      saved_amount_inr REAL NOT NULL DEFAULT 0,
      risk_warning_level TEXT NOT NULL DEFAULT 'MODERATE',
      ai_verdict_json TEXT NOT NULL DEFAULT '{}',
      model_used TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS symbol_research_cache (
      cache_key TEXT PRIMARY KEY,
      symbol TEXT NOT NULL,
      evidence_hash TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_orders (
      id TEXT PRIMARY KEY,
      user_email TEXT NOT NULL,
      razorpay_order_id TEXT NOT NULL UNIQUE,
      razorpay_payment_id TEXT,
      billing_cycle TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'CREATED',
      created_at TEXT NOT NULL,
      verified_at TEXT
    );
  `);

  ensureColumn(db, 'journal_trades', 'updated_at', 'TEXT');
  ensureColumn(db, 'user_sessions', 'google_sub', 'TEXT');
  ensureColumn(db, 'user_sessions', 'avatar_url', 'TEXT');
  ensureColumn(db, 'user_sessions', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'user_sessions', 'updated_at', 'TEXT');

  ensureColumn(db, 'registered_accounts', 'google_sub', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'display_name', "TEXT NOT NULL DEFAULT 'Trader'");
  ensureColumn(db, 'registered_accounts', 'avatar_url', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'registered_accounts', 'auth_provider', "TEXT NOT NULL DEFAULT 'google'");
  ensureColumn(db, 'registered_accounts', 'password_hash', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'preferences_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'registered_accounts', 'login_count', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'registered_accounts', 'last_login_at', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'created_at', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'updated_at', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'plan_tier', "TEXT NOT NULL DEFAULT 'FREE'");
  ensureColumn(db, 'registered_accounts', 'usage_date', 'TEXT');
  ensureColumn(db, 'registered_accounts', 'daily_ai_used', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'registered_accounts', 'total_ai_calls', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'registered_accounts', 'estimated_ai_cost_inr', 'REAL NOT NULL DEFAULT 0');

  db.exec('UPDATE journal_trades SET updated_at = created_at WHERE updated_at IS NULL;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_journal_user_created ON journal_trades(user_email, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_alerts_user_created ON price_alerts(user_email, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_accounts_sub ON registered_accounts(google_sub);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tip_checks_user_created ON user_tip_checks(user_email, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_challenges_user_created ON user_challenge_decisions(user_email, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_research_cache_symbol ON symbol_research_cache(symbol, expires_at);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_billing_orders_user ON billing_orders(user_email, created_at DESC);');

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

  if (!customDb) {
    initialized = true;
  }
  return db;
}

export function getSessionSecret() {
  return (
    process.env.SESSION_SECRET ||
    process.env.GOOGLE_CLIENT_SECRET ||
    process.env.GEMINI_API_KEY ||
    'pulse_intraday_default_hmac_key_v1'
  );
}

export function getOtpSecret() {
  return process.env.OTP_SECRET || getSessionSecret();
}

export function signHmacToken(payload, prefix = 'pulse_v1') {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${prefix}.${encoded}.${sig}`;
}

export function verifyHmacToken(token, prefix = 'pulse_v1') {
  if (!token || typeof token !== 'string' || !token.startsWith(`${prefix}.`)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function parseJsonSafe(raw, fallback = {}) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !String(storedHash).startsWith('scrypt$')) return false;
  const [, salt, hexDigest] = String(storedHash).split('$');
  if (!salt || !hexDigest) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hexDigest, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getAccountByEmail(db, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  return db.prepare('SELECT * FROM registered_accounts WHERE email = ?').get(cleanEmail) || null;
}

export function upsertAccount(
  db,
  {
    email,
    displayName,
    avatarUrl = null,
    googleSub = null,
    emailVerified = false,
    authProvider = 'google',
    passwordHash = null,
  }
) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Valid email address is required.');

  const now = new Date().toISOString();
  const existing = getAccountByEmail(db, cleanEmail);
  const cleanName =
    String(displayName || '').trim() ||
    existing?.display_name ||
    cleanEmail.split('@')[0].replace(/[._-]+/g, ' ');

  if (!existing) {
    const prefs = { ...DEFAULT_USER_PREFERENCES };
    db.prepare(`
      INSERT INTO registered_accounts (
        email, google_sub, display_name, avatar_url, email_verified,
        auth_provider, password_hash, preferences_json, login_count,
        last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      cleanEmail,
      googleSub || null,
      cleanName,
      avatarUrl || null,
      emailVerified ? 1 : 0,
      authProvider,
      passwordHash || null,
      JSON.stringify(prefs),
      now,
      now,
      now
    );
  } else {
    db.prepare(`
      UPDATE registered_accounts
      SET google_sub = COALESCE(?, google_sub),
          display_name = ?,
          avatar_url = COALESCE(?, avatar_url),
          email_verified = CASE WHEN ? = 1 THEN 1 ELSE email_verified END,
          auth_provider = CASE WHEN auth_provider = 'google' OR ? = 'google' THEN ? ELSE auth_provider END,
          password_hash = COALESCE(?, password_hash),
          login_count = COALESCE(login_count, 0) + 1,
          last_login_at = ?,
          updated_at = ?
      WHERE email = ?
    `).run(
      googleSub || null,
      cleanName,
      avatarUrl || null,
      emailVerified ? 1 : 0,
      authProvider,
      authProvider,
      passwordHash || null,
      now,
      now,
      cleanEmail
    );
  }

  const row = getAccountByEmail(db, cleanEmail);
  return {
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || null,
    googleSub: row.google_sub || null,
    emailVerified: Boolean(row.email_verified),
    authProvider: row.auth_provider,
    loginCount: row.login_count || 1,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    preferences: { ...DEFAULT_USER_PREFERENCES, ...parseJsonSafe(row.preferences_json, {}) },
  };
}

export function updateAccountPreferences(db, email, nextPrefs) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const merged = { ...DEFAULT_USER_PREFERENCES, ...(nextPrefs || {}) };
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE registered_accounts
    SET preferences_json = ?, updated_at = ?
    WHERE email = ?
  `).run(JSON.stringify(merged), now, cleanEmail);
  return merged;
}

export function createSession(
  db,
  {
    email,
    displayName,
    authMode,
    avatarUrl = null,
    googleSub = null,
    emailVerified = false,
  }
) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const account = getAccountByEmail(db, cleanEmail);
  const existingPrefs = account
    ? { ...DEFAULT_USER_PREFERENCES, ...parseJsonSafe(account.preferences_json, {}) }
    : { ...DEFAULT_USER_PREFERENCES };

  const cleanName = String(displayName || account?.display_name || 'Trader').trim();
  const resolvedAvatar = avatarUrl || account?.avatar_url || null;
  const resolvedSub = googleSub || account?.google_sub || null;
  const resolvedVerified = Boolean(emailVerified || account?.email_verified);
  const now = new Date().toISOString();

  const token = signHmacToken(
    {
      email: cleanEmail,
      displayName: cleanName,
      authMode,
      avatarUrl: resolvedAvatar,
      googleSub: resolvedSub,
      emailVerified: resolvedVerified,
      iat: Date.now(),
      jti: crypto.randomBytes(10).toString('hex'),
    },
    'pulse_v1'
  );

  db.prepare(`
    INSERT OR REPLACE INTO user_sessions (
      token, email, display_name, auth_mode, preferences_json,
      google_sub, avatar_url, email_verified, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    token,
    cleanEmail,
    cleanName,
    authMode,
    JSON.stringify(existingPrefs),
    resolvedSub,
    resolvedAvatar,
    resolvedVerified ? 1 : 0,
    now,
    now
  );

  return {
    token,
    user: {
      email: cleanEmail,
      displayName: cleanName,
      authMode,
      avatarUrl: resolvedAvatar,
      googleSub: resolvedSub,
      emailVerified: resolvedVerified,
      preferences: existingPrefs,
    },
  };
}

export function createGuestSession(displayName = 'Guest Trader') {
  const cleanName = String(displayName || 'Guest Trader').trim() || 'Guest Trader';
  const guestEmail = `guest_${crypto.randomBytes(6).toString('hex')}@guest.pulse.local`;
  const token = signHmacToken(
    {
      email: guestEmail,
      displayName: cleanName,
      authMode: 'guest',
      isGuest: true,
      emailVerified: false,
      iat: Date.now(),
      jti: crypto.randomBytes(10).toString('hex'),
    },
    'pulse_v1'
  );

  return {
    token,
    user: {
      email: guestEmail,
      displayName: cleanName,
      authMode: 'guest',
      isGuest: true,
      avatarUrl: null,
      googleSub: null,
      emailVerified: false,
      preferences: { ...DEFAULT_USER_PREFERENCES },
    },
  };
}

export function getSessionByToken(db, token) {
  if (!token || typeof token !== 'string') return null;

  const tokenHash = sha256(token);
  const revoked = db.prepare('SELECT token_hash FROM revoked_sessions WHERE token_hash = ?').get(tokenHash);
  if (revoked) return null;

  const row = db.prepare('SELECT * FROM user_sessions WHERE token = ?').get(token);
  if (row) {
    const account = getAccountByEmail(db, row.email);
    const prefs = {
      ...DEFAULT_USER_PREFERENCES,
      ...parseJsonSafe(account?.preferences_json, {}),
      ...parseJsonSafe(row.preferences_json, {}),
    };
    return {
      token: row.token,
      email: row.email,
      displayName: row.display_name,
      authMode: row.auth_mode,
      isGuest: false,
      avatarUrl: row.avatar_url || account?.avatar_url || null,
      googleSub: row.google_sub || account?.google_sub || null,
      emailVerified: Boolean(row.email_verified || account?.email_verified),
      preferences: prefs,
    };
  }

  const verified = verifyHmacToken(token, 'pulse_v1');
  if (!verified?.email) return null;

  // Ephemeral guest sessions never touch registered_accounts or user_sessions
  if (verified.isGuest || verified.authMode === 'guest') {
    return {
      token,
      email: verified.email,
      displayName: verified.displayName || 'Guest Trader',
      authMode: 'guest',
      isGuest: true,
      avatarUrl: null,
      googleSub: null,
      emailVerified: false,
      preferences: { ...DEFAULT_USER_PREFERENCES },
    };
  }

  const account = getAccountByEmail(db, verified.email);
  const prefs = account
    ? { ...DEFAULT_USER_PREFERENCES, ...parseJsonSafe(account.preferences_json, {}) }
    : { ...DEFAULT_USER_PREFERENCES };
  const now = new Date().toISOString();

  // Re-hydrate across ephemeral serverless containers
  db.prepare(`
    INSERT OR IGNORE INTO user_sessions (
      token, email, display_name, auth_mode, preferences_json,
      google_sub, avatar_url, email_verified, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    token,
    verified.email,
    verified.displayName || 'Trader',
    verified.authMode || 'google',
    JSON.stringify(prefs),
    verified.googleSub || null,
    verified.avatarUrl || null,
    verified.emailVerified ? 1 : 0,
    now,
    now
  );

  if (!account && (verified.authMode === 'google' || verified.googleSub)) {
    db.prepare(`
      INSERT OR IGNORE INTO registered_accounts (
        email, google_sub, display_name, avatar_url, email_verified,
        auth_provider, preferences_json, login_count, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      verified.email,
      verified.googleSub || null,
      verified.displayName || 'Trader',
      verified.avatarUrl || null,
      verified.emailVerified ? 1 : 0,
      verified.authMode || 'google',
      JSON.stringify(prefs),
      now,
      now,
      now
    );
  }

  return {
    token,
    email: verified.email,
    displayName: verified.displayName || 'Trader',
    authMode: verified.authMode || 'google',
    avatarUrl: verified.avatarUrl || account?.avatar_url || null,
    googleSub: verified.googleSub || account?.google_sub || null,
    emailVerified: Boolean(verified.emailVerified || account?.email_verified),
    preferences: prefs,
  };
}

export function revokeSessionToken(db, token) {
  if (!token) return;
  const now = new Date().toISOString();
  db.prepare('DELETE FROM user_sessions WHERE token = ?').run(token);
  db.prepare('INSERT OR REPLACE INTO revoked_sessions (token_hash, revoked_at) VALUES (?, ?)').run(
    sha256(token),
    now
  );
}

export function hashOtp(email, code) {
  return sha256(`${String(email).trim().toLowerCase()}:${String(code).trim()}`);
}

export function getUserQuotaSnapshot(db, emailOrSession, now = new Date()) {
  const isGuest =
    typeof emailOrSession === 'object' &&
    Boolean(emailOrSession?.isGuest || emailOrSession?.authMode === 'guest');
  const todayIst = getTodayIstDate(now);
  if (isGuest) {
    return {
      tier: GUEST_PLAN_META.tier,
      planLabel: GUEST_PLAN_META.label,
      unlimited: true,
      isGuest: true,
      monthlyPriceInr: 0,
      annualPriceInr: 0,
      annualSavingsInr: 0,
      dailyAiUsed: 0,
      dailyAiLimit: GUEST_PLAN_META.dailyAiLimit,
      remainingToday: GUEST_PLAN_META.dailyAiLimit,
      totalAiCalls: 0,
      estimatedAiCostInr: 0,
      usageDate: todayIst,
      paymentGatewayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      catalog: Object.values(PLAN_CATALOG),
    };
  }

  const cleanEmail = String(
    typeof emailOrSession === 'object' ? emailOrSession?.email || '' : emailOrSession || ''
  )
    .trim()
    .toLowerCase();
  const account = cleanEmail ? getAccountByEmail(db, cleanEmail) : null;
  const isFounder = isFounderUnlimitedAccount(account, cleanEmail);
  const rawTier = isFounder ? 'FOUNDER' : String(account?.plan_tier || 'FREE').toUpperCase();
  const planMeta = isFounder ? FOUNDER_PLAN_META : PLAN_CATALOG[rawTier] || PLAN_CATALOG.FREE;
  const sameDay = account?.usage_date === todayIst;
  const dailyAiUsed = sameDay ? Math.max(0, Number(account?.daily_ai_used || 0)) : 0;
  const remainingToday = isFounder
    ? planMeta.dailyAiLimit
    : Math.max(0, planMeta.dailyAiLimit - dailyAiUsed);

  return {
    tier: planMeta.tier,
    planLabel: planMeta.label,
    unlimited: Boolean(planMeta.unlimited),
    isGuest: false,
    monthlyPriceInr: planMeta.monthlyPriceInr,
    annualPriceInr: planMeta.annualPriceInr,
    annualSavingsInr: planMeta.annualSavingsInr,
    dailyAiUsed,
    dailyAiLimit: planMeta.dailyAiLimit,
    remainingToday,
    totalAiCalls: Math.max(0, Number(account?.total_ai_calls || 0)),
    estimatedAiCostInr: Number(Number(account?.estimated_ai_cost_inr || 0).toFixed(2)),
    usageDate: todayIst,
    paymentGatewayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    catalog: Object.values(PLAN_CATALOG),
  };
}

export function consumeAiQuota(db, emailOrSession, { estimatedCostInr = 0.65, now = new Date() } = {}) {
  const isGuest =
    typeof emailOrSession === 'object' &&
    Boolean(emailOrSession?.isGuest || emailOrSession?.authMode === 'guest');
  if (isGuest) {
    return {
      allowed: true,
      quota: getUserQuotaSnapshot(db, emailOrSession, now),
    };
  }

  const cleanEmail = String(
    typeof emailOrSession === 'object' ? emailOrSession?.email || '' : emailOrSession || ''
  )
    .trim()
    .toLowerCase();
  if (!cleanEmail) {
    return { allowed: false, quota: getUserQuotaSnapshot(db, '', now) };
  }

  const todayIst = getTodayIstDate(now);
  let account = getAccountByEmail(db, cleanEmail);
  if (!account) {
    upsertAccount(db, {
      email: cleanEmail,
      displayName: cleanEmail.split('@')[0],
      authProvider: 'session',
    });
    account = getAccountByEmail(db, cleanEmail);
  }

  const currentSnapshot = getUserQuotaSnapshot(db, cleanEmail, now);
  if (!currentSnapshot.unlimited && currentSnapshot.dailyAiUsed >= currentSnapshot.dailyAiLimit) {
    return {
      allowed: false,
      quota: currentSnapshot,
    };
  }

  const nextDaily = currentSnapshot.dailyAiUsed + 1;
  const nextTotal = Math.max(0, Number(account?.total_ai_calls || 0)) + 1;
  const nextCost = Number(
    (Math.max(0, Number(account?.estimated_ai_cost_inr || 0)) + Math.max(0, Number(estimatedCostInr || 0))).toFixed(2)
  );
  const nowIso = now.toISOString();

  db.prepare(`
    UPDATE registered_accounts
    SET usage_date = ?,
        daily_ai_used = ?,
        total_ai_calls = ?,
        estimated_ai_cost_inr = ?,
        updated_at = ?
    WHERE email = ?
  `).run(todayIst, nextDaily, nextTotal, nextCost, nowIso, cleanEmail);

  return {
    allowed: true,
    quota: getUserQuotaSnapshot(db, cleanEmail, now),
  };
}

export function setUserPlanTier(db, email, tier = 'PRO') {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const targetTier = PLAN_CATALOG[String(tier || '').toUpperCase()] ? String(tier).toUpperCase() : 'FREE';
  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE registered_accounts
    SET plan_tier = ?, updated_at = ?
    WHERE email = ?
  `).run(targetTier, nowIso, cleanEmail);
  return getUserQuotaSnapshot(db, cleanEmail);
}

export function recordBillingOrder(
  db,
  { userEmail, orderId, billingCycle = 'annual', amountPaise = 399900, currency = 'INR' }
) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanEmail || !cleanOrderId) return null;
  const nowIso = new Date().toISOString();
  const id = createId('ord');
  db.prepare(`
    INSERT OR IGNORE INTO billing_orders (
      id, user_email, razorpay_order_id, billing_cycle, amount_paise, currency, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'CREATED', ?)
  `).run(id, cleanEmail, cleanOrderId, billingCycle === 'monthly' ? 'monthly' : 'annual', Number(amountPaise), currency, nowIso);
  return getBillingOrderByOrderId(db, cleanOrderId);
}

export function getBillingOrderByOrderId(db, orderId) {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) return null;
  return db.prepare('SELECT * FROM billing_orders WHERE razorpay_order_id = ?').get(cleanOrderId) || null;
}

export function markBillingOrderPaidAndUpgrade(
  db,
  { orderId, paymentId, userEmail, billingCycle = 'annual', amountPaise = 399900, currency = 'INR' }
) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const cleanOrderId = String(orderId || '').trim();
  const cleanPaymentId = String(paymentId || '').trim();
  const nowIso = new Date().toISOString();

  const existing = getBillingOrderByOrderId(db, cleanOrderId);
  const alreadyProcessed = Boolean(existing && existing.status === 'PAID');

  if (!existing && cleanEmail && cleanOrderId) {
    db.prepare(`
      INSERT INTO billing_orders (
        id, user_email, razorpay_order_id, razorpay_payment_id, billing_cycle,
        amount_paise, currency, status, created_at, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PAID', ?, ?)
    `).run(
      createId('ord'),
      cleanEmail,
      cleanOrderId,
      cleanPaymentId || null,
      billingCycle === 'monthly' ? 'monthly' : 'annual',
      Number(amountPaise),
      currency,
      nowIso,
      nowIso
    );
  } else if (existing && existing.status !== 'PAID') {
    db.prepare(`
      UPDATE billing_orders
      SET status = 'PAID',
          razorpay_payment_id = COALESCE(?, razorpay_payment_id),
          verified_at = ?
      WHERE razorpay_order_id = ?
    `).run(cleanPaymentId || null, nowIso, cleanOrderId);
  }

  let account = getAccountByEmail(db, cleanEmail);
  if (!account && cleanEmail) {
    upsertAccount(db, {
      email: cleanEmail,
      displayName: cleanEmail.split('@')[0],
      authProvider: 'google',
    });
  }

  const plan = setUserPlanTier(db, cleanEmail, 'PRO');
  return {
    alreadyProcessed,
    plan,
    order: getBillingOrderByOrderId(db, cleanOrderId),
  };
}

export function getUserBillingOrders(db, email, limit = 5) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return [];
  return db
    .prepare(
      `SELECT razorpay_order_id, razorpay_payment_id, billing_cycle, amount_paise, currency, status, created_at, verified_at
       FROM billing_orders
       WHERE user_email = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(cleanEmail, Math.max(1, Math.min(20, Number(limit) || 5)));
}


