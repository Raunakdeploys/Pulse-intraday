import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'signal_desk.db');

let CachedNativeDatabaseSync = null;
let CachedSqlJsModule = null;
let backendInitPromise = null;

function tryLoadNativeDatabaseSync() {
  if (process.env.FORCE_SQLJS === '1') return null;
  if (CachedNativeDatabaseSync) return CachedNativeDatabaseSync;
  try {
    const mod = require('node:sqlite');
    if (mod && typeof mod.DatabaseSync === 'function') {
      CachedNativeDatabaseSync = mod.DatabaseSync;
      return CachedNativeDatabaseSync;
    }
  } catch {
    // node:sqlite is unavailable on older Node runtimes (e.g. Vercel Node 20)
  }
  return null;
}

export async function ensureSqliteBackendReady() {
  if (tryLoadNativeDatabaseSync()) return 'node:sqlite';
  if (CachedSqlJsModule) return 'sql.js';
  if (!backendInitPromise) {
    backendInitPromise = import('sql.js/dist/sql-wasm-inline.js').then(async (mod) => {
      const initSqlJs = mod.default || mod;
      CachedSqlJsModule = await initSqlJs();
      return CachedSqlJsModule;
    });
  }
  await backendInitPromise;
  return 'sql.js';
}

function createSqlJsDatabaseSyncAdapter(safePath) {
  if (!CachedSqlJsModule) {
    throw new Error(
      'SQLite fallback backend was not preloaded. Call ensureSqliteBackendReady() before initDatabase().'
    );
  }

  let initialBytes = null;
  if (safePath !== ':memory:' && fs.existsSync(safePath)) {
    try {
      initialBytes = fs.readFileSync(safePath);
    } catch {
      initialBytes = null;
    }
  }

  const rawDb = initialBytes
    ? new CachedSqlJsModule.Database(initialBytes)
    : new CachedSqlJsModule.Database();

  let txDepth = 0;

  const persistIfNeeded = () => {
    if (safePath === ':memory:' || txDepth > 0) return;
    try {
      fs.writeFileSync(safePath, Buffer.from(rawDb.export()));
    } catch {
      // Ignore ephemeral/read-only filesystem persistence errors
    }
  };

  const sanitizeParams = (params) =>
    params.map((v) => (v === undefined ? null : v));

  return {
    exec(sql) {
      const upper = String(sql || '').trim().toUpperCase();
      if (upper.startsWith('BEGIN')) {
        rawDb.exec(sql);
        txDepth += 1;
        return;
      }
      rawDb.exec(sql);
      if (upper.startsWith('COMMIT') || upper.startsWith('ROLLBACK')) {
        txDepth = Math.max(0, txDepth - 1);
      }
      persistIfNeeded();
    },
    prepare(sql) {
      return {
        run(...params) {
          const stmt = rawDb.prepare(sql);
          try {
            const clean = sanitizeParams(params);
            if (clean.length > 0) stmt.bind(clean);
            while (stmt.step()) {
              // Drain statements such as INSERT ... RETURNING if present
            }
          } finally {
            stmt.free();
          }
          const changes = rawDb.getRowsModified();
          persistIfNeeded();
          return { changes, lastInsertRowid: 0 };
        },
        get(...params) {
          const stmt = rawDb.prepare(sql);
          try {
            const clean = sanitizeParams(params);
            if (clean.length > 0) stmt.bind(clean);
            if (stmt.step()) {
              return stmt.getAsObject();
            }
            return undefined;
          } finally {
            stmt.free();
          }
        },
        all(...params) {
          const stmt = rawDb.prepare(sql);
          const rows = [];
          try {
            const clean = sanitizeParams(params);
            if (clean.length > 0) stmt.bind(clean);
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
            return rows;
          } finally {
            stmt.free();
          }
        },
      };
    },
    close() {
      persistIfNeeded();
      rawDb.close();
    },
  };
}

export const SEEDED_INSTRUMENTS = [
  { symbol: 'RELIANCE', company_name: 'Reliance Industries Limited', exchange: 'NSE', sector: 'Energy & Retail' },
  { symbol: 'TCS', company_name: 'Tata Consultancy Services Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'INFY', company_name: 'Infosys Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'HDFCBANK', company_name: 'HDFC Bank Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'ICICIBANK', company_name: 'ICICI Bank Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'BHARTIARTL', company_name: 'Bharti Airtel Limited', exchange: 'NSE', sector: 'Telecom' },
  { symbol: 'ITC', company_name: 'ITC Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'LT', company_name: 'Larsen & Toubro Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'SBIN', company_name: 'State Bank of India', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'SUNPHARMA', company_name: 'Sun Pharmaceutical Industries Limited', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'WIPRO', company_name: 'Wipro Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'BAJFINANCE', company_name: 'Bajaj Finance Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'BAJAJFINSV', company_name: 'Bajaj Finserv Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'BAJAJ-AUTO', company_name: 'Bajaj Auto Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'MARUTI', company_name: 'Maruti Suzuki India Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'HINDUNILVR', company_name: 'Hindustan Unilever Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'TATASTEEL', company_name: 'Tata Steel Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'ETERNAL', company_name: 'Eternal Limited (formerly Zomato)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'TMCV', company_name: 'Tata Motors Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'TMPV', company_name: 'Tata Motors Passenger Vehicles Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'TATAPOWER', company_name: 'Tata Power Company Limited', exchange: 'NSE', sector: 'Utilities' },
  { symbol: 'TATACONSUM', company_name: 'Tata Consumer Products Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'TATAELXSI', company_name: 'Tata Elxsi Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'KOTAKBANK', company_name: 'Kotak Mahindra Bank Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'AXISBANK', company_name: 'Axis Bank Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'INDUSINDBK', company_name: 'IndusInd Bank Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'HCLTECH', company_name: 'HCL Technologies Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'TECHM', company_name: 'Tech Mahindra Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'LTIM', company_name: 'LTIMindtree Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'PERSISTENT', company_name: 'Persistent Systems Limited', exchange: 'NSE', sector: 'IT Services' },
  { symbol: 'ADANIENT', company_name: 'Adani Enterprises Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'ADANIPORTS', company_name: 'Adani Ports and Special Economic Zone Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'NTPC', company_name: 'NTPC Limited', exchange: 'NSE', sector: 'Utilities' },
  { symbol: 'POWERGRID', company_name: 'Power Grid Corporation of India Limited', exchange: 'NSE', sector: 'Utilities' },
  { symbol: 'ONGC', company_name: 'Oil & Natural Gas Corporation Limited', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'COALINDIA', company_name: 'Coal India Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'JSWSTEEL', company_name: 'JSW Steel Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'ULTRACEMCO', company_name: 'UltraTech Cement Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'GRASIM', company_name: 'Grasim Industries Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'TITAN', company_name: 'Titan Company Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'TRENT', company_name: 'Trent Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'ASIANPAINT', company_name: 'Asian Paints Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'M&M', company_name: 'Mahindra & Mahindra Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'EICHERMOT', company_name: 'Eicher Motors Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'HEROMOTOCO', company_name: 'Hero MotoCorp Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'CIPLA', company_name: 'Cipla Limited', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'DRREDDY', company_name: 'Dr. Reddys Laboratories Limited', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'DIVISLAB', company_name: 'Divis Laboratories Limited', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'APOLLOHOSP', company_name: 'Apollo Hospitals Enterprise Limited', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'HAL', company_name: 'Hindustan Aeronautics Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'BEL', company_name: 'Bharat Electronics Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'BHEL', company_name: 'Bharat Heavy Electricals Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'MAZDOCK', company_name: 'Mazagon Dock Shipbuilders Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'DIXON', company_name: 'Dixon Technologies (India) Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'POLYCAB', company_name: 'Polycab India Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'DMART', company_name: 'Avenue Supermarts Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'INDIGO', company_name: 'InterGlobe Aviation Limited', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'IRCTC', company_name: 'Indian Railway Catering and Tourism Corporation Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'PAYTM', company_name: 'One 97 Communications Limited (Paytm)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'NYKAA', company_name: 'FSN E-Commerce Ventures Limited (Nykaa)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'SWIGGY', company_name: 'Swiggy Limited', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'JIOFIN', company_name: 'Jio Financial Services Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'SHRIRAMFIN', company_name: 'Shriram Finance Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'HDFCLIFE', company_name: 'HDFC Life Insurance Company Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'SBILIFE', company_name: 'SBI Life Insurance Company Limited', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'NESTLEIND', company_name: 'Nestle India Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'BRITANNIA', company_name: 'Britannia Industries Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'VBL', company_name: 'Varun Beverages Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'PIDILITIND', company_name: 'Pidilite Industries Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'SUZLON', company_name: 'Suzlon Energy Limited', exchange: 'NSE', sector: 'Industrials' },
];

export const NSE_INDEX_CATALOG = [
  { symbol: 'NIFTY 50', company_name: 'NIFTY 50 Benchmark Index', exchange: 'NSE', sector: 'Broad Market Index', group: 'broad' },
  { symbol: 'NIFTY NEXT 50', company_name: 'NIFTY Next 50 Index', exchange: 'NSE', sector: 'Broad Market Index', group: 'broad' },
  { symbol: 'NIFTY BANK', company_name: 'NIFTY Bank Sector Index', exchange: 'NSE', sector: 'Financials', group: 'sectoral' },
  { symbol: 'NIFTY IT', company_name: 'NIFTY IT Sector Index', exchange: 'NSE', sector: 'IT Services', group: 'sectoral' },
  { symbol: 'NIFTY AUTO', company_name: 'NIFTY Auto Sector Index', exchange: 'NSE', sector: 'Automobiles', group: 'sectoral' },
  { symbol: 'NIFTY PHARMA', company_name: 'NIFTY Pharma Sector Index', exchange: 'NSE', sector: 'Healthcare', group: 'sectoral' },
  { symbol: 'NIFTY FMCG', company_name: 'NIFTY FMCG Sector Index', exchange: 'NSE', sector: 'Consumer Staples', group: 'sectoral' },
  { symbol: 'NIFTY METAL', company_name: 'NIFTY Metal Sector Index', exchange: 'NSE', sector: 'Materials', group: 'sectoral' },
  { symbol: 'NIFTY ENERGY', company_name: 'NIFTY Energy Sector Index', exchange: 'NSE', sector: 'Energy & Retail', group: 'sectoral' },
  { symbol: 'NIFTY FIN SERVICE', company_name: 'NIFTY Financial Services Index', exchange: 'NSE', sector: 'Financials', group: 'sectoral' },
  { symbol: 'INDIA VIX', company_name: 'India Volatility Index', exchange: 'NSE', sector: 'Volatility Index', group: 'broad' },
];

export function sha256(value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  return crypto.createHash('sha256').update(str).digest('hex');
}

export function createId(prefix = 'id') {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

let singletonDb = null;

function resolveWritableDbPath(requestedPath) {
  if (requestedPath === ':memory:') return ':memory:';
  if (process.env.VERCEL && !process.env.SQLITE_DB_PATH) {
    return '/tmp/pulse_intraday.db';
  }
  const candidates = [requestedPath, '/tmp/pulse_intraday.db'];
  for (const candidate of candidates) {
    try {
      const dir = path.dirname(candidate);
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return candidate;
    } catch {
      // Try next writable candidate
    }
  }
  return ':memory:';
}

export function initDatabase(dbPath = process.env.SQLITE_DB_PATH || DEFAULT_DB_PATH) {
  const safePath = resolveWritableDbPath(dbPath);
  const NativeDb = tryLoadNativeDatabaseSync();
  let db;
  if (NativeDb) {
    try {
      db = new NativeDb(safePath);
      db.exec('PRAGMA busy_timeout = 3000;');
      if (safePath !== ':memory:') {
        try {
          db.exec('PRAGMA journal_mode = WAL;');
        } catch {
          // Fallback silently when WAL shm is unsupported on ephemeral fs
        }
      }
    } catch {
      db = new NativeDb(':memory:');
      db.exec('PRAGMA busy_timeout = 3000;');
    }
  } else {
    db = createSqlJsDatabaseSyncAdapter(safePath);
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS instruments (
      id TEXT PRIMARY KEY,
      symbol TEXT NOT NULL UNIQUE,
      company_name TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      sector TEXT NOT NULL DEFAULT 'General',
      instrument_key TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_observations (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      observation_type TEXT NOT NULL DEFAULT 'quote',
      source TEXT NOT NULL,
      source_url TEXT,
      source_timestamp TEXT,
      received_at TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      normalized_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      freshness TEXT NOT NULL,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS evidence_items (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      evidence_type TEXT NOT NULL,
      title TEXT NOT NULL,
      publisher TEXT NOT NULL,
      url TEXT,
      canonical_url TEXT,
      published_at TEXT,
      retrieved_at TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      full_text_or_reference TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      trust_status TEXT NOT NULL,
      manipulation_flags TEXT NOT NULL DEFAULT '[]',
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS analysis_runs (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      status TEXT NOT NULL,
      current_stage TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      feed_item_id TEXT,
      data_snapshot_id TEXT,
      analytics_json TEXT,
      model_provider TEXT,
      model_name TEXT,
      prompt_version TEXT,
      error TEXT,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS agent_reports (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      stance TEXT NOT NULL,
      summary TEXT NOT NULL,
      claims_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL,
      counterarguments_json TEXT NOT NULL,
      missing_evidence_json TEXT NOT NULL,
      confidence REAL NOT NULL,
      limitations_json TEXT NOT NULL,
      raw_valid INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (run_id) REFERENCES analysis_runs(id)
    );

    CREATE TABLE IF NOT EXISTS forecasts (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      benchmark_symbol TEXT NOT NULL DEFAULT 'NIFTY 50',
      horizon_days INTEGER NOT NULL DEFAULT 20,
      baseline_price REAL,
      benchmark_baseline REAL,
      probability_outperform REAL,
      confidence TEXT NOT NULL,
      thesis TEXT NOT NULL,
      plain_language_summary TEXT NOT NULL,
      invalidation_conditions_json TEXT NOT NULL,
      judge_reasoning_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL,
      model_version TEXT NOT NULL,
      committed_at TEXT NOT NULL,
      horizon_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      realized_stock_return REAL,
      realized_benchmark_return REAL,
      brier_score REAL,
      FOREIGN KEY (run_id) REFERENCES analysis_runs(id),
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS portfolio_snapshots (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      virtual_capital REAL NOT NULL,
      cash REAL NOT NULL,
      equity_value REAL NOT NULL,
      total_value REAL NOT NULL,
      drawdown REAL NOT NULL,
      stress_shock_pct REAL NOT NULL,
      stress_drawdown REAL NOT NULL,
      policy_json TEXT NOT NULL,
      decision_log_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS paper_positions (
      id TEXT PRIMARY KEY,
      snapshot_id TEXT NOT NULL,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      sector TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      entry_price REAL NOT NULL,
      current_price REAL NOT NULL,
      market_value REAL NOT NULL,
      weight REAL NOT NULL,
      stop_or_exit_rule TEXT NOT NULL,
      rationale TEXT NOT NULL,
      status TEXT NOT NULL,
      risk_flags_json TEXT NOT NULL,
      FOREIGN KEY (snapshot_id) REFERENCES portfolio_snapshots(id),
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS user_feed_items (
      id TEXT PRIMARY KEY,
      item_type TEXT NOT NULL,
      symbol TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      source_url TEXT,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued'
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      actor TEXT NOT NULL,
      event_type TEXT NOT NULL,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_obs_symbol_time ON market_observations(symbol, received_at DESC);
    CREATE INDEX IF NOT EXISTS idx_obs_hash ON market_observations(content_hash);
    CREATE INDEX IF NOT EXISTS idx_ev_symbol_hash ON evidence_items(symbol, content_hash);
    CREATE INDEX IF NOT EXISTS idx_ev_canonical ON evidence_items(symbol, canonical_url);
    CREATE INDEX IF NOT EXISTS idx_runs_symbol_time ON analysis_runs(symbol, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_run ON agent_reports(run_id);
    CREATE INDEX IF NOT EXISTS idx_forecasts_symbol_time ON forecasts(symbol, committed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_run_time ON audit_events(run_id, created_at ASC);
  `);

  const ensureColumn = (table, column, definition) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
    }
  };

  // v2.0 TradingAgents-inspired schema extensions (reusing existing tables)
  ensureColumn('analysis_runs', 'stages_json', 'TEXT');
  ensureColumn('analysis_runs', 'evidence_packet_json', 'TEXT');
  ensureColumn('analysis_runs', 'evidence_packet_hash', 'TEXT');
  ensureColumn('analysis_runs', 'debate_json', 'TEXT');
  ensureColumn('analysis_runs', 'parent_run_id', 'TEXT');
  ensureColumn('analysis_runs', 'is_partial', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('analysis_runs', 'partial_failures_json', 'TEXT');

  ensureColumn('agent_reports', 'role_group', "TEXT NOT NULL DEFAULT 'analyst'");
  ensureColumn('agent_reports', 'supporting_arguments_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('agent_reports', 'assumptions_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('agent_reports', 'invalidation_conditions_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('agent_reports', 'latency_ms', 'INTEGER');
  ensureColumn('agent_reports', 'token_usage_json', 'TEXT');
  ensureColumn('agent_reports', 'model_provider', 'TEXT');
  ensureColumn('agent_reports', 'model_name', 'TEXT');
  ensureColumn('agent_reports', 'prompt_version', 'TEXT');
  ensureColumn('agent_reports', 'created_at', 'TEXT');

  ensureColumn('forecasts', 'evidence_packet_hash', 'TEXT');
  ensureColumn('forecasts', 'revision_reason', 'TEXT');
  ensureColumn('forecasts', 'resolved_at', 'TEXT');
  ensureColumn('forecasts', 'outcome_notes', 'TEXT');

  // Indian Market Dataset Infrastructure extensions
  ensureColumn('instruments', 'asset_class', "TEXT NOT NULL DEFAULT 'EQUITY'");
  ensureColumn('market_observations', 'permission_category', "TEXT NOT NULL DEFAULT 'restricted_unknown'");
  ensureColumn('market_observations', 'frequency', "TEXT NOT NULL DEFAULT 'snapshot'");
  ensureColumn('market_observations', 'exchange', "TEXT NOT NULL DEFAULT 'NSE'");
  ensureColumn('market_observations', 'turnover', 'REAL');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_runs_parent ON analysis_runs(parent_run_id);
    CREATE INDEX IF NOT EXISTS idx_forecasts_status_time ON forecasts(status, committed_at DESC);

    CREATE TABLE IF NOT EXISTS claim_ledger (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'user_tip',
      raw_input_text TEXT NOT NULL,
      normalized_claim_hash TEXT NOT NULL,
      origin_source TEXT NOT NULL DEFAULT 'User submission',
      source_url TEXT,
      extracted_claims_json TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL DEFAULT '[]',
      manipulation_flags_json TEXT NOT NULL DEFAULT '[]',
      beneficiary_signals_json TEXT NOT NULL DEFAULT '[]',
      spread_count INTEGER NOT NULL DEFAULT 1,
      resolution_status TEXT NOT NULL DEFAULT 'pending',
      resolution_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS user_decisions (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      choice TEXT NOT NULL,
      notes TEXT,
      decision_card_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS watchlist_items (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL UNIQUE,
      run_id TEXT,
      reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS paper_trade_journal (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      decision_id TEXT,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      sector TEXT NOT NULL,
      side TEXT NOT NULL DEFAULT 'LONG',
      quantity INTEGER NOT NULL,
      entry_price REAL NOT NULL,
      current_price REAL NOT NULL,
      exit_price REAL,
      stop_price REAL NOT NULL,
      target_price REAL,
      weight REAL NOT NULL,
      thesis TEXT NOT NULL,
      entry_reason TEXT NOT NULL,
      invalidation_condition TEXT NOT NULL,
      upside_scenario TEXT NOT NULL,
      downside_scenario TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      thesis_status TEXT NOT NULL DEFAULT 'intact',
      realized_pnl REAL,
      realized_pnl_pct REAL,
      post_trade_review_json TEXT,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE INDEX IF NOT EXISTS idx_claim_symbol_time ON claim_ledger(symbol, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_claim_hash ON claim_ledger(symbol, normalized_claim_hash);
    CREATE INDEX IF NOT EXISTS idx_decisions_run ON user_decisions(run_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ptj_symbol_status ON paper_trade_journal(symbol, status, opened_at DESC);

    -- Indian Market Dataset Infrastructure tables
    CREATE TABLE IF NOT EXISTS dataset_metadata (
      id TEXT PRIMARY KEY,
      dataset_key TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      symbol TEXT,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      frequency TEXT NOT NULL DEFAULT '1d',
      source TEXT NOT NULL,
      source_url TEXT,
      permission_category TEXT NOT NULL,
      public_display_approved INTEGER NOT NULL DEFAULT 0,
      record_count INTEGER NOT NULL DEFAULT 0,
      coverage_start TEXT,
      coverage_end TEXT,
      last_source_timestamp TEXT,
      last_ingested_at TEXT NOT NULL,
      freshness TEXT NOT NULL DEFAULT 'unknown',
      content_hash TEXT NOT NULL,
      limitations_json TEXT NOT NULL DEFAULT '[]',
      schema_version TEXT NOT NULL DEFAULT '1.0'
    );

    CREATE TABLE IF NOT EXISTS ohlcv_bars (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      is_index INTEGER NOT NULL DEFAULT 0,
      sector_index_group TEXT,
      bar_date TEXT NOT NULL,
      frequency TEXT NOT NULL DEFAULT '1d',
      open REAL NOT NULL,
      high REAL NOT NULL,
      low REAL NOT NULL,
      close REAL NOT NULL,
      prev_close REAL,
      daily_change REAL,
      daily_return_pct REAL,
      volume REAL NOT NULL DEFAULT 0,
      turnover REAL,
      adjusted_for_corporate_actions INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      source_url TEXT,
      source_timestamp TEXT NOT NULL,
      ingested_at TEXT NOT NULL,
      permission_category TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      UNIQUE(symbol, exchange, frequency, bar_date, source, permission_category),
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS company_fundamentals (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      frequency TEXT NOT NULL DEFAULT 'quarterly',
      period_type TEXT NOT NULL DEFAULT 'TTM',
      fiscal_period TEXT NOT NULL,
      as_of_date TEXT NOT NULL,
      revenue REAL,
      net_profit REAL,
      eps REAL,
      pe_ratio REAL,
      pb_ratio REAL,
      roe REAL,
      roce REAL,
      debt_to_equity REAL,
      operating_margin_pct REAL,
      net_margin_pct REAL,
      operating_cash_flow REAL,
      free_cash_flow REAL,
      raw_metrics_json TEXT NOT NULL DEFAULT '{}',
      source TEXT NOT NULL,
      source_url TEXT,
      source_timestamp TEXT NOT NULL,
      ingested_at TEXT NOT NULL,
      permission_category TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      UNIQUE(symbol, exchange, fiscal_period, source),
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS corporate_actions (
      id TEXT PRIMARY KEY,
      instrument_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      frequency TEXT NOT NULL DEFAULT 'event',
      action_type TEXT NOT NULL,
      ex_date TEXT NOT NULL,
      record_date TEXT,
      adjustment_factor REAL NOT NULL DEFAULT 1.0,
      ratio_text TEXT,
      dividend_amount REAL,
      purpose TEXT NOT NULL,
      source TEXT NOT NULL,
      source_url TEXT,
      source_timestamp TEXT NOT NULL,
      ingested_at TEXT NOT NULL,
      permission_category TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      UNIQUE(symbol, exchange, action_type, ex_date, content_hash),
      FOREIGN KEY (instrument_id) REFERENCES instruments(id)
    );

    CREATE TABLE IF NOT EXISTS market_activity_snapshots (
      id TEXT PRIMARY KEY,
      exchange TEXT NOT NULL DEFAULT 'NSE',
      symbol TEXT NOT NULL DEFAULT 'NSE_MARKET',
      frequency TEXT NOT NULL DEFAULT '1d',
      session_date TEXT NOT NULL,
      advancing INTEGER NOT NULL DEFAULT 0,
      declining INTEGER NOT NULL DEFAULT 0,
      unchanged INTEGER NOT NULL DEFAULT 0,
      trading_volume REAL,
      relative_volume REAL,
      advance_decline_ratio REAL,
      breadth_pct REAL,
      breadth_regime TEXT,
      source TEXT NOT NULL,
      source_url TEXT,
      source_timestamp TEXT NOT NULL,
      ingested_at TEXT NOT NULL,
      permission_category TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      UNIQUE(exchange, symbol, frequency, session_date, source, permission_category)
    );

    CREATE INDEX IF NOT EXISTS idx_ds_meta_cat ON dataset_metadata(category, symbol);
    CREATE INDEX IF NOT EXISTS idx_ohlcv_sym_date ON ohlcv_bars(symbol, frequency, bar_date DESC);
    CREATE INDEX IF NOT EXISTS idx_fund_sym_date ON company_fundamentals(symbol, as_of_date DESC);
    CREATE INDEX IF NOT EXISTS idx_ca_sym_date ON corporate_actions(symbol, ex_date DESC);
    CREATE INDEX IF NOT EXISTS idx_mkt_act_date ON market_activity_snapshots(exchange, session_date DESC);
  `);

  const now = new Date().toISOString();
  const upsertInst = db.prepare(`
    INSERT INTO instruments (id, symbol, company_name, exchange, sector, instrument_key, asset_class, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(symbol) DO NOTHING
  `);

  for (const inst of SEEDED_INSTRUMENTS) {
    upsertInst.run(
      `inst_${inst.symbol.toLowerCase()}`,
      inst.symbol,
      inst.company_name,
      inst.exchange,
      inst.sector,
      `NSE:${inst.symbol}`,
      'EQUITY',
      now
    );
  }

  for (const idx of NSE_INDEX_CATALOG) {
    const slug = idx.symbol.toLowerCase().replace(/\s+/g, '_');
    upsertInst.run(
      `inst_${slug}`,
      idx.symbol,
      idx.company_name,
      idx.exchange,
      idx.sector,
      `NSE:${idx.symbol}`,
      'INDEX',
      now
    );
  }

  return db;
}

export function getDb() {
  if (!singletonDb) {
    singletonDb = initDatabase();
  }
  return singletonDb;
}

export function ensureInstrument(
  db,
  { symbol, company_name, exchange = 'NSE', sector = 'Equities', asset_class = 'EQUITY' }
) {
  const cleanSymbol = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9&\-\s]/g, '')
    .replace(/\s+/g, ' ');
  if (!cleanSymbol) {
    throw new Error('Valid NSE symbol is required');
  }
  const existing = db.prepare('SELECT * FROM instruments WHERE symbol = ?').get(cleanSymbol);
  if (existing) {
    return existing;
  }
  const slug = cleanSymbol.toLowerCase().replace(/\s+/g, '_');
  const id = `inst_${slug}`;
  const isKnownIndex = NSE_INDEX_CATALOG.some((idx) => idx.symbol === cleanSymbol) || asset_class === 'INDEX';
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO instruments (id, symbol, company_name, exchange, sector, instrument_key, asset_class, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    cleanSymbol,
    company_name || `${cleanSymbol} (${exchange})`,
    exchange,
    sector,
    `${exchange}:${cleanSymbol}`,
    isKnownIndex ? 'INDEX' : 'EQUITY',
    now
  );
  return db.prepare('SELECT * FROM instruments WHERE id = ?').get(id);
}

export function logAuditEvent(db, { runId = null, actor, eventType, details = {} }) {
  const id = createId('aud');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO audit_events (id, run_id, actor, event_type, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, runId, actor, eventType, JSON.stringify(details), now);
  return { id, runId, actor, eventType, details, created_at: now };
}
