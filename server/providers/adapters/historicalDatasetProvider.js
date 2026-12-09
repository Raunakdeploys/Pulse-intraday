import fs from 'node:fs';
import path from 'node:path';
import { NSE_INDEX_CATALOG } from '../../db/database.js';
import { PERMISSION_CATEGORIES, evaluateProviderAccess } from '../policy.js';
import {
  BaseMarketDataProvider,
  ProviderUnavailableError,
  getStaleThresholdSeconds,
  normalizeMarketActivity,
  normalizeOhlcvBar,
  normalizeQuote,
} from './baseProvider.js';

function sanitizeSymbolFileStem(symbol) {
  const clean = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_-]/g, '');
  if (!clean) {
    throw new ProviderUnavailableError('Invalid symbol for historical dataset lookup.', {
      providerId: 'historical_dataset',
      code: 'INVALID_SYMBOL',
      status: 400,
    });
  }
  return clean;
}

function parseCsvOhlcv(csvText) {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idxDate = headers.indexOf('date');
  const idxOpen = headers.indexOf('open');
  const idxHigh = headers.indexOf('high');
  const idxLow = headers.indexOf('low');
  const idxClose = headers.indexOf('close');
  const idxPrevClose = headers.indexOf('prevclose');
  const idxVol = headers.indexOf('volume');
  const idxTurnover = headers.indexOf('turnover');

  if (idxDate === -1 || idxClose === -1) return [];

  const bars = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const date = cols[idxDate];
    const close = Number(cols[idxClose]);
    if (!date || !Number.isFinite(close) || close <= 0) continue;
    const open = idxOpen !== -1 ? Number(cols[idxOpen]) : close;
    const high = idxHigh !== -1 ? Number(cols[idxHigh]) : close;
    const low = idxLow !== -1 ? Number(cols[idxLow]) : close;
    const prevClose = idxPrevClose !== -1 && cols[idxPrevClose] !== '' ? Number(cols[idxPrevClose]) : null;
    const volume = idxVol !== -1 && cols[idxVol] !== '' ? Number(cols[idxVol]) : 0;
    const turnover = idxTurnover !== -1 && cols[idxTurnover] !== '' ? Number(cols[idxTurnover]) : null;

    bars.push({
      date: date.slice(0, 10),
      open: Number.isFinite(open) ? open : close,
      high: Number.isFinite(high) ? high : close,
      low: Number.isFinite(low) ? low : close,
      close,
      prevClose: Number.isFinite(prevClose) ? prevClose : null,
      volume: Number.isFinite(volume) ? volume : 0,
      turnover: Number.isFinite(turnover) ? turnover : null,
    });
  }

  return bars.sort((a, b) => a.date.localeCompare(b.date));
}

export class HistoricalDatasetProvider extends BaseMarketDataProvider {
  constructor({
    datasetDir = process.env.HISTORICAL_DATASET_DIR || '',
    staleThresholdSeconds = getStaleThresholdSeconds(),
    permissionCategory = PERMISSION_CATEGORIES.APPROVED_PUBLIC_HISTORICAL,
  } = {}) {
    super({
      id: 'historical_dataset',
      displayName: 'Historical CSV/JSON Dataset Adapter',
      permissionCategory,
      isLive: false,
      isSynthetic: false,
    });
    this.datasetDir = datasetDir ? path.resolve(datasetDir) : null;
    this.staleThresholdSeconds = staleThresholdSeconds;
  }

  _hasAvailableFiles() {
    if (!this.datasetDir || !fs.existsSync(this.datasetDir)) return false;
    try {
      const entries = fs.readdirSync(this.datasetDir);
      return entries.some((f) => f.endsWith('.csv') || f.endsWith('.json'));
    } catch {
      return false;
    }
  }

  _resolveSafePath(stem, ext) {
    if (!this.datasetDir) return null;
    const candidate = path.resolve(this.datasetDir, `${stem}.${ext}`);
    const baseWithSep = this.datasetDir.endsWith(path.sep) ? this.datasetDir : `${this.datasetDir}${path.sep}`;
    if (!candidate.startsWith(baseWithSep)) {
      throw new ProviderUnavailableError('Blocked path traversal in historical dataset lookup.', {
        providerId: this.id,
        code: 'PATH_TRAVERSAL_BLOCKED',
        status: 400,
      });
    }
    return fs.existsSync(candidate) ? candidate : null;
  }

  _loadSymbolRecord(symbol) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const stem = sanitizeSymbolFileStem(cleanSymbol === 'NIFTY50' ? 'NIFTY_50' : cleanSymbol);
    const knownIndex = NSE_INDEX_CATALOG.find((idx) => idx.symbol === cleanSymbol);
    const ingestedAt = new Date().toISOString();

    const jsonPath = this._resolveSafePath(stem, 'json');
    if (jsonPath) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      const filePermission = raw.permissionCategory || this.permissionCategory;
      const source = raw.source || 'HISTORICAL_JSON_DATASET';
      const frequency = raw.frequency || '1d';
      const exchange = raw.exchange || 'NSE';
      const rawBars = Array.isArray(raw.bars) ? [...raw.bars].sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))) : [];
      const bars = [];
      for (let i = 0; i < rawBars.length; i++) {
        const bar = normalizeOhlcvBar(rawBars[i], {
          symbol: raw.symbol || cleanSymbol,
          exchange,
          frequency,
          source,
          sourceUrl: raw.sourceUrl || null,
          ingestedAt,
          permissionCategory: filePermission,
          prevCloseFallback: i > 0 ? bars[bars.length - 1]?.close : null,
          isIndex: Boolean(raw.isIndex || knownIndex),
          sectorIndexGroup: raw.sectorIndexGroup || knownIndex?.group || null,
          adjustedForCorporateActions: Boolean(raw.adjustedForCorporateActions),
        });
        if (bar) bars.push(bar);
      }

      return {
        symbol: raw.symbol || cleanSymbol,
        exchange,
        frequency,
        source,
        sourceUrl: raw.sourceUrl || null,
        permissionCategory: filePermission,
        adjustedForCorporateActions: Boolean(raw.adjustedForCorporateActions),
        isIndex: Boolean(raw.isIndex || knownIndex),
        quote: raw.quote || null,
        bars,
        corporateActions: Array.isArray(raw.corporateActions) ? raw.corporateActions : [],
        fundamentals: raw.fundamentals || null,
        marketBreadth: raw.marketBreadth || null,
        limitation: raw.limitation || 'Static historical JSON dataset; end-of-day snapshot only.',
        rawPayload: raw,
      };
    }

    const csvPath = this._resolveSafePath(stem, 'csv');
    if (csvPath) {
      const csvText = fs.readFileSync(csvPath, 'utf8');
      const rawBars = parseCsvOhlcv(csvText);
      const bars = [];
      for (let i = 0; i < rawBars.length; i++) {
        const bar = normalizeOhlcvBar(rawBars[i], {
          symbol: cleanSymbol,
          exchange: 'NSE',
          frequency: '1d',
          source: 'HISTORICAL_CSV_DATASET',
          ingestedAt,
          permissionCategory: this.permissionCategory,
          prevCloseFallback: i > 0 ? bars[bars.length - 1]?.close : null,
          isIndex: Boolean(knownIndex),
          sectorIndexGroup: knownIndex?.group || null,
        });
        if (bar) bars.push(bar);
      }
      return {
        symbol: cleanSymbol,
        exchange: 'NSE',
        frequency: '1d',
        source: 'HISTORICAL_CSV_DATASET',
        sourceUrl: null,
        permissionCategory: this.permissionCategory,
        adjustedForCorporateActions: false,
        isIndex: Boolean(knownIndex),
        quote: null,
        bars,
        corporateActions: [],
        fundamentals: null,
        marketBreadth: null,
        limitation: 'Static historical CSV OHLCV dataset; not adjusted for unrecorded corporate actions.',
        rawPayload: { format: 'csv', file: path.basename(csvPath), barCount: bars.length },
      };
    }

    return null;
  }

  async getQuote(symbol) {
    const rec = this._loadSymbolRecord(symbol);
    if (!rec) {
      throw new ProviderUnavailableError(`No historical CSV/JSON dataset available for ${symbol}.`, {
        providerId: this.id,
      });
    }
    const receivedAt = new Date().toISOString();
    const latestBar = rec.bars[rec.bars.length - 1] || null;
    const prevBar = rec.bars.length >= 2 ? rec.bars[rec.bars.length - 2] : null;
    const q = rec.quote || {};

    const lastPrice = typeof q.lastPrice === 'number' ? q.lastPrice : latestBar?.close ?? null;
    const prevClose =
      typeof q.previousClose === 'number'
        ? q.previousClose
        : latestBar?.prevClose ?? prevBar?.close ?? null;

    if (lastPrice === null) {
      throw new ProviderUnavailableError(`Historical dataset for ${symbol} contains no valid price bars.`, {
        providerId: this.id,
      });
    }

    const sourceTs = q.sourceTimestamp || latestBar?.sourceTimestamp || (latestBar?.date ? `${latestBar.date}T10:00:00.000Z` : null);
    const normalized = normalizeQuote({
      symbol: rec.symbol,
      exchange: rec.exchange || 'NSE',
      frequency: rec.frequency || '1d',
      lastPrice,
      previousClose: prevClose,
      open: q.open ?? latestBar?.open ?? null,
      high: q.high ?? latestBar?.high ?? null,
      low: q.low ?? latestBar?.low ?? null,
      volume: q.volume ?? latestBar?.volume ?? null,
      turnover: q.turnover ?? latestBar?.turnover ?? null,
      source: rec.source,
      sourceUrl: rec.sourceUrl,
      sourceTimestamp: sourceTs,
      receivedAt,
      quality: 'historical',
      thresholdSeconds: this.staleThresholdSeconds,
      isDemoFixture: false,
      permissionCategory: rec.permissionCategory,
      isLive: false,
      notes: [rec.limitation],
    });

    return {
      normalized,
      rawPayload: rec.rawPayload,
      providerError: null,
      permissionCategory: rec.permissionCategory,
      isLive: false,
    };
  }

  async getHistory(symbol, months = 3) {
    const rec = this._loadSymbolRecord(symbol);
    if (!rec || rec.bars.length === 0) {
      throw new ProviderUnavailableError(`No historical OHLCV bars in CSV/JSON dataset for ${symbol}.`, {
        providerId: this.id,
      });
    }
    const maxBars = Math.max(1, Number(months || 3) * 22);
    const slicedBars = rec.bars.slice(-maxBars);
    const lastBar = slicedBars[slicedBars.length - 1];
    return {
      symbol: rec.symbol,
      exchange: rec.exchange || 'NSE',
      frequency: rec.frequency || '1d',
      source: rec.source,
      sourceUrl: rec.sourceUrl,
      sourceTimestamp: lastBar?.sourceTimestamp || null,
      receivedAt: new Date().toISOString(),
      ingestedAt: new Date().toISOString(),
      adjustedForCorporateActions: rec.adjustedForCorporateActions,
      isIndex: rec.isIndex,
      limitation: rec.limitation,
      permissionCategory: rec.permissionCategory,
      isLive: false,
      bars: slicedBars,
      rawSummary: null,
    };
  }

  async getIndexData(indexName = 'NIFTY 50') {
    return this.getQuote(indexName);
  }

  async getMarketBreadth() {
    if (!this.datasetDir) {
      throw new ProviderUnavailableError('Historical dataset directory not configured.', { providerId: this.id });
    }
    const receivedAt = new Date().toISOString();
    const breadthPath = this._resolveSafePath('MARKET_BREADTH', 'json');
    if (!breadthPath) {
      return normalizeMarketActivity(
        {
          available: false,
          note: 'No market breadth JSON file present in historical dataset directory.',
        },
        {
          source: 'HISTORICAL_DATASET',
          exchange: 'NSE',
          frequency: '1d',
          receivedAt,
          permissionCategory: this.permissionCategory,
          isLive: false,
        }
      );
    }
    const data = JSON.parse(fs.readFileSync(breadthPath, 'utf8'));
    return normalizeMarketActivity(data, {
      source: data.source || 'HISTORICAL_JSON_DATASET',
      sourceUrl: data.sourceUrl || null,
      exchange: data.exchange || 'NSE',
      frequency: data.frequency || '1d',
      sourceTimestamp: data.sourceTimestamp || data.sessionDate || data.date || receivedAt,
      receivedAt,
      permissionCategory: data.permissionCategory || this.permissionCategory,
      isLive: false,
    });
  }

  async getCorporateActions(symbol) {
    const rec = this._loadSymbolRecord(symbol);
    const ingestedAt = new Date().toISOString();
    const actions = (rec?.corporateActions || []).map((a) => ({
      ...a,
      symbol: rec?.symbol || String(symbol).toUpperCase(),
      exchange: rec?.exchange || 'NSE',
      frequency: 'event',
      source: rec?.source || 'HISTORICAL_DATASET',
      sourceTimestamp: a.sourceTimestamp || (a.exDate ? `${a.exDate}T10:00:00.000Z` : ingestedAt),
      ingestedAt,
      permissionCategory: rec?.permissionCategory || this.permissionCategory,
    }));
    return {
      symbol: rec?.symbol || String(symbol).toUpperCase(),
      exchange: rec?.exchange || 'NSE',
      frequency: 'event',
      source: rec?.source || 'HISTORICAL_DATASET',
      actions,
      permissionCategory: rec?.permissionCategory || this.permissionCategory,
      isLive: false,
      ingestedAt,
    };
  }

  async getFundamentals(symbol) {
    const rec = this._loadSymbolRecord(symbol);
    const receivedAt = new Date().toISOString();
    if (!rec || !rec.fundamentals) {
      return {
        symbol: String(symbol).toUpperCase(),
        exchange: 'NSE',
        frequency: 'quarterly',
        available: false,
        metrics: null,
        source: rec?.source || 'HISTORICAL_DATASET',
        sourceTimestamp: null,
        receivedAt,
        ingestedAt: receivedAt,
        permissionCategory: rec?.permissionCategory || this.permissionCategory,
        isLive: false,
        limitation: 'Historical dataset does not contain verified financial statement fundamentals for this symbol.',
      };
    }
    const f = rec.fundamentals;
    return {
      symbol: rec.symbol,
      exchange: rec.exchange || 'NSE',
      frequency: f.frequency || 'quarterly',
      available: true,
      metrics: {
        revenue: f.revenue ?? null,
        netProfit: f.netProfit ?? null,
        eps: f.eps ?? null,
        peRatio: f.peRatio ?? null,
        pbRatio: f.pbRatio ?? null,
        roe: f.roe ?? null,
        roce: f.roce ?? null,
        debtToEquity: f.debtToEquity ?? null,
        profitMargins: f.profitMargins ?? {
          operatingMarginPct: f.operatingMarginPct ?? null,
          netMarginPct: f.netMarginPct ?? null,
        },
        cashFlow: f.cashFlow ?? {
          operatingCashFlow: f.operatingCashFlow ?? null,
          freeCashFlow: f.freeCashFlow ?? null,
        },
        fiscalPeriod: f.fiscalPeriod || null,
        asOfDate: f.asOfDate || null,
      },
      source: rec.source,
      sourceUrl: rec.sourceUrl || null,
      sourceTimestamp: f.asOfDate ? `${f.asOfDate}T10:00:00.000Z` : receivedAt,
      receivedAt,
      ingestedAt: receivedAt,
      permissionCategory: rec.permissionCategory,
      isLive: false,
      limitation: rec.limitation,
    };
  }

  checkHealth(policy) {
    const hasFiles = this._hasAvailableFiles();
    const access = evaluateProviderAccess(
      {
        providerId: this.id,
        permissionCategory: this.permissionCategory,
        isLive: false,
        isSynthetic: false,
        configured: hasFiles,
      },
      policy
    );

    return {
      provider: this.id,
      displayName: this.displayName,
      enabled: access.allowed,
      state: access.allowed ? 'healthy' : 'disabled',
      permissionCategory: this.permissionCategory,
      isLive: false,
      isSynthetic: false,
      failures: 0,
      lastError: null,
      datasetDirConfigured: Boolean(this.datasetDir),
      reason: access.reason || 'Approved historical CSV/JSON dataset directory ready.',
    };
  }
}
