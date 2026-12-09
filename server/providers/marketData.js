import { createId, ensureInstrument, sha256 } from '../db/database.js';

export const NSE_CMMKT_MCP_URL = 'https://mcp.nseindia.in/cmmkt/mcp';
export const NSE_BHAVCOPY_MCP_URL = 'https://mcp.nseindia.in/bhavcopy/cm/mcp';
export const NSE_MCP_DOCS_URL = 'https://www.nse.in/nse-mcp';

export function getStaleThresholdSeconds() {
  const raw = Number(process.env.STALE_THRESHOLD_SECONDS || 900);
  return Number.isFinite(raw) && raw > 0 ? raw : 900;
}

/**
 * Parse NSE IST timestamps like "2026-12-09 16:00:28" or "09-Dec-2026 15:40:00" into ISO-8601 UTC.
 */
export function parseNseTimestampToIso(ts) {
  if (!ts || typeof ts !== 'string') return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;

  // ISO with Z or explicit offset
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // "2026-12-09 16:00:28" -> IST (+05:30)
  const isoSpace = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (isoSpace) {
    const d = new Date(`${isoSpace[1]}T${isoSpace[2]}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // "09-Dec-2026 15:40:00" or "09-Dec-2026 15:40" -> IST (+05:30)
  const monthNames = {
    Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
    Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
  };
  const dmy = trimmed.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})\s+(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (dmy && monthNames[dmy[2]]) {
    const sec = dmy[5] || '00';
    const d = new Date(`${dmy[3]}-${monthNames[dmy[2]]}-${dmy[1]}T${dmy[4]}:${sec}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function classifyFreshness(sourceTimestampIso, receivedAtIso, thresholdSeconds = getStaleThresholdSeconds()) {
  if (!sourceTimestampIso) {
    return { delaySeconds: null, freshness: 'unknown', thresholdSeconds };
  }
  const sourceMs = Date.parse(sourceTimestampIso);
  const receivedMs = Date.parse(receivedAtIso);
  if (Number.isNaN(sourceMs) || Number.isNaN(receivedMs)) {
    return { delaySeconds: null, freshness: 'unknown', thresholdSeconds };
  }
  const delaySeconds = Math.max(0, Math.round((receivedMs - sourceMs) / 1000));
  if (delaySeconds <= 180) {
    return { delaySeconds, freshness: 'fresh', thresholdSeconds };
  }
  if (delaySeconds <= thresholdSeconds) {
    return { delaySeconds, freshness: 'delayed', thresholdSeconds };
  }
  return { delaySeconds, freshness: 'stale', thresholdSeconds };
}

export function normalizeQuote({
  symbol,
  exchange = 'NSE',
  lastPrice = null,
  previousClose = null,
  open = null,
  high = null,
  low = null,
  volume = null,
  source,
  sourceUrl = null,
  sourceTimestamp = null,
  receivedAt = new Date().toISOString(),
  quality = 'verified',
  thresholdSeconds = getStaleThresholdSeconds(),
  isDemoFixture = false,
  notes = [],
}) {
  const isoSourceTs = parseNseTimestampToIso(sourceTimestamp) || (sourceTimestamp && !Number.isNaN(Date.parse(sourceTimestamp)) ? new Date(sourceTimestamp).toISOString() : null);
  const { delaySeconds, freshness } = classifyFreshness(isoSourceTs, receivedAt, thresholdSeconds);

  const numericPrice = typeof lastPrice === 'number' && Number.isFinite(lastPrice) ? lastPrice : null;
  const numericPrev = typeof previousClose === 'number' && Number.isFinite(previousClose) ? previousClose : null;
  const change = numericPrice !== null && numericPrev !== null ? Number((numericPrice - numericPrev).toFixed(2)) : null;
  const changePct = numericPrice !== null && numericPrev !== null && numericPrev > 0
    ? Number((((numericPrice - numericPrev) / numericPrev) * 100).toFixed(2))
    : null;

  return {
    symbol: String(symbol).toUpperCase(),
    exchange,
    lastPrice: numericPrice,
    previousClose: numericPrev,
    open: typeof open === 'number' && Number.isFinite(open) ? open : null,
    high: typeof high === 'number' && Number.isFinite(high) ? high : null,
    low: typeof low === 'number' && Number.isFinite(low) ? low : null,
    volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : null,
    change,
    changePct,
    source,
    sourceUrl,
    sourceTimestamp: isoSourceTs,
    receivedAt,
    delaySeconds,
    staleThresholdSeconds: thresholdSeconds,
    freshness,
    quality,
    isDemoFixture: Boolean(isDemoFixture),
    notes,
  };
}

class ProviderCircuitBreaker {
  constructor(name, failureThreshold = 3, resetMs = 60000) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetMs = resetMs;
    this.failures = 0;
    this.openUntil = 0;
    this.lastError = null;
  }

  isOpen(now = Date.now()) {
    if (this.failures >= this.failureThreshold && now < this.openUntil) {
      return true;
    }
    if (now >= this.openUntil && this.failures >= this.failureThreshold) {
      this.failures = 0;
      this.openUntil = 0;
    }
    return false;
  }

  recordSuccess() {
    this.failures = 0;
    this.openUntil = 0;
    this.lastError = null;
  }

  recordFailure(err) {
    this.failures += 1;
    this.lastError = err?.message || String(err);
    if (this.failures >= this.failureThreshold) {
      this.openUntil = Date.now() + this.resetMs;
    }
  }

  status() {
    const open = this.isOpen();
    return {
      provider: this.name,
      state: open ? 'circuit_open' : this.failures > 0 ? 'degraded' : 'healthy',
      failures: this.failures,
      openUntil: open ? new Date(this.openUntil).toISOString() : null,
      lastError: this.lastError,
    };
  }
}

export class MarketDataAdapter {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 6000, staleThresholdSeconds = getStaleThresholdSeconds() } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.staleThresholdSeconds = staleThresholdSeconds;
    this.cache = new Map();
    this.breakers = {
      nse_cmmkt: new ProviderCircuitBreaker('NSE_CM_MCP'),
      nse_bhavcopy: new ProviderCircuitBreaker('NSE_BHAVCOPY_MCP'),
      yahoo_fallback: new ProviderCircuitBreaker('YAHOO_FINANCE_FALLBACK'),
    };
  }

  getHealthStatus() {
    return Object.values(this.breakers).map((b) => b.status());
  }

  async _fetchWithTimeoutAndRetry(url, options = {}, retries = 1) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from ${url}`);
        }
        return res;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  async callMcpTool(endpoint, toolName, args, breakerKey) {
    const breaker = this.breakers[breakerKey];
    if (breaker.isOpen()) {
      throw new Error(`${breaker.name} circuit breaker is open until ${new Date(breaker.openUntil).toISOString()}`);
    }
    try {
      const res = await this._fetchWithTimeoutAndRetry(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: { name: toolName, arguments: args },
        }),
      });
      const rpc = await res.json();
      if (rpc?.error) {
        throw new Error(`MCP error: ${rpc.error.message || JSON.stringify(rpc.error)}`);
      }
      if (rpc?.result?.isError) {
        const msg = rpc.result?.content?.[0]?.text || 'MCP tool returned error';
        throw new Error(msg);
      }
      const text = rpc?.result?.content?.[0]?.text;
      if (!text) {
        throw new Error('Malformed MCP response: missing content text');
      }
      const parsed = JSON.parse(text);
      breaker.recordSuccess();
      return parsed;
    } catch (err) {
      breaker.recordFailure(err);
      throw err;
    }
  }

  async getQuote(symbol, { allowFixture = false } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const cacheKey = `quote:${cleanSymbol}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();

    // 1. Primary: Official NSE CM Market Live MCP (1-3 min delayed, never tick-by-tick real-time)
    try {
      const raw = await this.callMcpTool(
        NSE_CMMKT_MCP_URL,
        'cm_get_equity_stocks',
        { limit: 15, symbolFilter: cleanSymbol },
        'nse_cmmkt'
      );
      const match = (raw?.stocks || []).find((s) => String(s.symbol).toUpperCase() === cleanSymbol);
      if (match && typeof match.lastTradedPrice === 'number') {
        const normalized = normalizeQuote({
          symbol: cleanSymbol,
          exchange: 'NSE',
          lastPrice: match.lastTradedPrice,
          previousClose: match.preClosePrice,
          open: match.openPrice,
          high: match.highPrice,
          low: match.lowPrice,
          volume: match.volume,
          source: 'NSE_MARKET_DATA_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          sourceTimestamp: match.latestTimestamp || raw.updatedAt || null,
          receivedAt,
          quality: 'verified',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: ['Official NSE CM Market Live MCP (~1–3 min delayed during market hours; EOD timestamp after close).'],
        });
        const result = { normalized, rawPayload: raw, providerError: null };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (nseErr) {
      // Fall through cleanly to Yahoo Finance fallback
      var nseErrorMsg = nseErr.message;
    }

    // 2. Fallback: Yahoo Finance chart endpoint (query1 + query2 mirrors)
    try {
      const breaker = this.breakers.yahoo_fallback;
      if (!breaker.isOpen()) {
        const yahooUrls = [
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}.NS?range=5d&interval=1d`,
          `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}.NS?range=5d&interval=1d`,
        ];
        let raw = null;
        let lastYfErr = null;
        for (const yfUrl of yahooUrls) {
          try {
            const res = await this._fetchWithTimeoutAndRetry(yfUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
            });
            raw = await res.json();
            if (raw?.chart?.result?.[0]?.meta?.regularMarketPrice) break;
          } catch (e) {
            lastYfErr = e;
          }
        }
        const meta = raw?.chart?.result?.[0]?.meta;
        if (!meta || typeof meta.regularMarketPrice !== 'number') {
          throw lastYfErr || new Error('Malformed Yahoo Finance response: missing regularMarketPrice');
        }
        breaker.recordSuccess();
        const sourceTs = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null;
        const normalized = normalizeQuote({
          symbol: cleanSymbol,
          exchange: 'NSE',
          lastPrice: meta.regularMarketPrice,
          previousClose: meta.chartPreviousClose ?? meta.previousClose ?? null,
          open: null,
          high: meta.regularMarketDayHigh ?? null,
          low: meta.regularMarketDayLow ?? null,
          volume: meta.regularMarketVolume ?? null,
          source: 'YAHOO_FINANCE_FALLBACK',
          sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(cleanSymbol)}.NS`,
          sourceTimestamp: sourceTs,
          receivedAt,
          quality: 'partial',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: [
            `Secondary reference fallback used${nseErrorMsg ? ` (NSE MCP error: ${nseErrorMsg})` : ''}. Delayed/reference data only.`,
          ],
        });
        const result = { normalized, rawPayload: raw, providerError: nseErrorMsg || null };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (yfErr) {
      this.breakers.yahoo_fallback.recordFailure(yfErr);
      var yfErrorMsg = yfErr.message;
    }

    // 3. Explicit labelled demo fixture ONLY if explicitly requested
    if (allowFixture) {
      const fixture = buildDemoQuoteFixture(cleanSymbol, receivedAt, this.staleThresholdSeconds, nseErrorMsg, yfErrorMsg);
      return fixture;
    }

    throw new Error(
      `Market data unavailable for ${cleanSymbol}. NSE MCP: ${nseErrorMsg || 'unavailable'}. Yahoo fallback: ${yfErrorMsg || 'unavailable'}.`
    );
  }

  async getBenchmarkQuote() {
    const cacheKey = 'quote:NIFTY50';
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();
    try {
      const raw = await this.callMcpTool(
        NSE_CMMKT_MCP_URL,
        'cm_get_live_indices',
        { group: 'broad', nameFilter: '' },
        'nse_cmmkt'
      );
      const nifty = (raw?.indices?.broad || []).find(
        (idx) => String(idx.indexName).trim().toUpperCase() === 'NIFTY 50'
      );
      if (nifty && typeof nifty.last === 'number') {
        const normalized = normalizeQuote({
          symbol: 'NIFTY 50',
          exchange: 'NSE',
          lastPrice: nifty.last,
          previousClose: nifty.previousClose,
          open: nifty.open,
          high: nifty.high,
          low: nifty.low,
          volume: null,
          source: 'NSE_MARKET_DATA_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          sourceTimestamp: nifty.timeVal || raw.nseTimestamp || raw.updatedAt || null,
          receivedAt,
          quality: 'verified',
          thresholdSeconds: this.staleThresholdSeconds,
          notes: ['Official NSE NIFTY 50 benchmark snapshot via NSE CM Market Live MCP.'],
        });
        const result = { normalized, rawPayload: nifty };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (err) {
      var nseErr = err.message;
    }

    // Fallback to Yahoo ^NSEI (query1 + query2)
    let raw = null;
    let lastErr = null;
    for (const yfUrl of [
      'https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=5d&interval=1d',
      'https://query2.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=5d&interval=1d',
    ]) {
      try {
        const res = await this._fetchWithTimeoutAndRetry(yfUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
        });
        raw = await res.json();
        if (raw?.chart?.result?.[0]?.meta?.regularMarketPrice) break;
      } catch (e) {
        lastErr = e;
      }
    }
    const meta = raw?.chart?.result?.[0]?.meta;
    if (!meta || typeof meta.regularMarketPrice !== 'number') {
      throw new Error(`Benchmark NIFTY 50 unavailable (${nseErr || lastErr?.message || 'Yahoo error'})`);
    }
    const normalized = normalizeQuote({
      symbol: 'NIFTY 50',
      exchange: 'NSE',
      lastPrice: meta.regularMarketPrice,
      previousClose: meta.chartPreviousClose ?? meta.previousClose ?? null,
      source: 'YAHOO_FINANCE_FALLBACK',
      sourceUrl: 'https://finance.yahoo.com/quote/%5ENSEI',
      sourceTimestamp: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
      receivedAt,
      quality: 'partial',
      thresholdSeconds: this.staleThresholdSeconds,
      notes: [`Yahoo Finance ^NSEI fallback used${nseErr ? ` (${nseErr})` : ''}`],
    });
    const result = { normalized, rawPayload: raw };
    this.cache.set(cacheKey, { at: Date.now(), value: result });
    return result;
  }

  async getHistory(symbol, months = 3) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const cacheKey = `history:${cleanSymbol}:${months}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < 300000) {
      return cached.value;
    }

    const receivedAt = new Date().toISOString();

    try {
      const isIndex = cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50';
      const raw = isIndex
        ? await this.callMcpTool(
            NSE_BHAVCOPY_MCP_URL,
            'get_index_history',
            { indexName: 'Nifty 50', months, endDate: 'today' },
            'nse_bhavcopy'
          )
        : await this.callMcpTool(
            NSE_BHAVCOPY_MCP_URL,
            'get_stock_history',
            { symbol: cleanSymbol, months, endDate: 'today' },
            'nse_bhavcopy'
          );

      const rows = (raw?.data || [])
        .map((row) => ({
          date: row.date,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          prevClose: row.prevClose !== undefined ? Number(row.prevClose) : null,
          volume: row.volume !== undefined ? Number(row.volume) : 0,
        }))
        .filter((r) => r.date && Number.isFinite(r.close) && r.close > 0)
        .sort((a, b) => a.date.localeCompare(b.date));

      if (rows.length > 0) {
        const result = {
          symbol: isIndex ? 'NIFTY 50' : cleanSymbol,
          source: 'NSE_BHAVCOPY_MCP',
          sourceUrl: NSE_MCP_DOCS_URL,
          receivedAt,
          adjustedForCorporateActions: false,
          limitation: 'NSE Bhavcopy prices are unadjusted exchange closing prices; corporate actions are retrieved separately.',
          bars: rows,
          rawSummary: raw.summary || null,
        };
        this.cache.set(cacheKey, { at: Date.now(), value: result });
        return result;
      }
    } catch (nseErr) {
      var bhavError = nseErr.message;
    }

    // Fallback to Yahoo Finance historical bars (adjusted close available)
    const yfTicker = cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50' ? '%5ENSEI' : `${encodeURIComponent(cleanSymbol)}.NS`;
    const yfUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${yfTicker}?range=${months}mo&interval=1d`;
    const res = await this._fetchWithTimeoutAndRetry(yfUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SIGNAL-DESK/1.0)' },
    });
    const raw = await res.json();
    const series = raw?.chart?.result?.[0];
    const timestamps = series?.timestamp || [];
    const quote = series?.indicators?.quote?.[0] || {};
    const adj = series?.indicators?.adjclose?.[0]?.adjclose || [];
    const bars = [];
    for (let i = 0; i < timestamps.length; i++) {
      const close = adj[i] ?? quote.close?.[i];
      if (!Number.isFinite(close) || close <= 0) continue;
      bars.push({
        date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
        open: Number(quote.open?.[i] ?? close),
        high: Number(quote.high?.[i] ?? close),
        low: Number(quote.low?.[i] ?? close),
        close: Number(close.toFixed(2)),
        prevClose: null,
        volume: Number(quote.volume?.[i] ?? 0),
      });
    }
    const result = {
      symbol: cleanSymbol,
      source: 'YAHOO_FINANCE_FALLBACK',
      sourceUrl: `https://finance.yahoo.com/quote/${yfTicker}`,
      receivedAt,
      adjustedForCorporateActions: adj.length > 0,
      limitation: `Yahoo Finance historical fallback used${bhavError ? ` (NSE Bhavcopy error: ${bhavError})` : ''}.`,
      bars,
      rawSummary: null,
    };
    this.cache.set(cacheKey, { at: Date.now(), value: result });
    return result;
  }

  async getCorporateActions(symbol) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const toDate = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 730 * 86400 * 1000).toISOString().slice(0, 10);
    try {
      const raw = await this.callMcpTool(
        NSE_BHAVCOPY_MCP_URL,
        'get_corporate_actions',
        { symbol: cleanSymbol, fromDate, toDate },
        'nse_bhavcopy'
      );
      return {
        source: 'NSE_BHAVCOPY_MCP',
        actions: raw?.actions || [],
      };
    } catch (err) {
      return { source: 'NSE_BHAVCOPY_MCP', actions: [], error: err.message };
    }
  }

  async getMarketBreadth() {
    try {
      const raw = await this.callMcpTool(
        NSE_BHAVCOPY_MCP_URL,
        'get_market_breadth',
        { date: new Date().toISOString().slice(0, 10) },
        'nse_bhavcopy'
      );
      return { source: 'NSE_BHAVCOPY_MCP', ...raw };
    } catch (err) {
      return { source: 'NSE_BHAVCOPY_MCP', error: err.message };
    }
  }

  async searchInstruments(db, query) {
    const q = String(query || '').trim().toUpperCase();
    if (!q) {
      return db.prepare('SELECT * FROM instruments WHERE active = 1 ORDER BY symbol ASC').all();
    }
    const local = db
      .prepare('SELECT * FROM instruments WHERE active = 1 AND (symbol LIKE ? OR UPPER(company_name) LIKE ?) ORDER BY symbol ASC LIMIT 20')
      .all(`%${q}%`, `%${q}%`);

    const bySymbol = new Map(local.map((row) => [row.symbol, row]));

    try {
      const raw = await this.callMcpTool(
        NSE_BHAVCOPY_MCP_URL,
        'search_symbols',
        { query: q },
        'nse_bhavcopy'
      );
      const matches = raw?.matches || raw?.results || raw?.symbols || [];
      for (const m of matches.slice(0, 15)) {
        const sym = String(m.symbol || m.SYMBOL || m).toUpperCase().trim();
        if (!sym || bySymbol.has(sym)) continue;
        bySymbol.set(sym, {
          id: `inst_${sym.toLowerCase()}`,
          symbol: sym,
          company_name: m.companyName || m.name || `${sym} (NSE Equity)`,
          exchange: 'NSE',
          sector: m.sector || m.industry || 'NSE Listed Equity',
          instrument_key: `NSE:${sym}`,
          active: 1,
          fromRemoteDirectory: true,
        });
      }
    } catch {
      // Local seeded directory still works cleanly when remote directory lookup fails
    }

    return Array.from(bySymbol.values());
  }
}

export function buildDemoQuoteFixture(symbol, receivedAt, thresholdSeconds, nseErr, yfErr) {
  const fixtureTimestamp = new Date(Date.now() - (thresholdSeconds + 600) * 1000).toISOString();
  const normalized = normalizeQuote({
    symbol,
    exchange: 'NSE',
    lastPrice: null,
    previousClose: null,
    volume: null,
    source: 'DEMO_FIXTURE_ONLY',
    sourceUrl: null,
    sourceTimestamp: fixtureTimestamp,
    receivedAt,
    quality: 'unverified',
    thresholdSeconds,
    isDemoFixture: true,
    notes: [
      `SYNTHETIC DEGRADED FIXTURE: Upstream feeds unavailable (NSE: ${nseErr || 'n/a'}; Yahoo: ${yfErr || 'n/a'}). No price invented.`,
    ],
  });
  return { normalized, rawPayload: { fixture: true, reason: 'upstream_unavailable' }, providerError: nseErr || yfErr };
}

export function persistMarketObservation(db, { symbol, observationType = 'quote', normalized, rawPayload }) {
  const inst = ensureInstrument(db, { symbol });
  const id = createId('obs');
  const contentHash = sha256(rawPayload);
  db.prepare(`
    INSERT INTO market_observations (
      id, instrument_id, symbol, observation_type, source, source_url,
      source_timestamp, received_at, payload_json, normalized_json, content_hash, freshness
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    inst.id,
    inst.symbol,
    observationType,
    normalized.source || 'UNKNOWN',
    normalized.sourceUrl || null,
    normalized.sourceTimestamp || null,
    normalized.receivedAt || new Date().toISOString(),
    JSON.stringify(rawPayload),
    JSON.stringify(normalized),
    contentHash,
    normalized.freshness || 'unknown'
  );
  return { id, instrumentId: inst.id, contentHash };
}
