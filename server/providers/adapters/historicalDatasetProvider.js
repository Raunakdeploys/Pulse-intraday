import fs from 'node:fs';
import path from 'node:path';
import { PERMISSION_CATEGORIES, evaluateProviderAccess } from '../policy.js';
import {
  BaseMarketDataProvider,
  ProviderUnavailableError,
  getStaleThresholdSeconds,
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

    bars.push({
      date: date.slice(0, 10),
      open: Number.isFinite(open) ? open : close,
      high: Number.isFinite(high) ? high : close,
      low: Number.isFinite(low) ? low : close,
      close,
      prevClose: Number.isFinite(prevClose) ? prevClose : null,
      volume: Number.isFinite(volume) ? volume : 0,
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

    const jsonPath = this._resolveSafePath(stem, 'json');
    if (jsonPath) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      const filePermission = raw.permissionCategory || this.permissionCategory;
      const bars = Array.isArray(raw.bars)
        ? raw.bars
            .map((b) => ({
              date: String(b.date || '').slice(0, 10),
              open: Number(b.open ?? b.close),
              high: Number(b.high ?? b.close),
              low: Number(b.low ?? b.close),
              close: Number(b.close),
              prevClose: b.prevClose !== undefined ? Number(b.prevClose) : null,
              volume: Number(b.volume ?? 0),
            }))
            .filter((b) => b.date && Number.isFinite(b.close) && b.close > 0)
            .sort((a, b) => a.date.localeCompare(b.date))
        : [];
      return {
        symbol: raw.symbol || cleanSymbol,
        source: raw.source || 'HISTORICAL_JSON_DATASET',
        sourceUrl: raw.sourceUrl || null,
        permissionCategory: filePermission,
        adjustedForCorporateActions: Boolean(raw.adjustedForCorporateActions),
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
      const bars = parseCsvOhlcv(csvText);
      return {
        symbol: cleanSymbol,
        source: 'HISTORICAL_CSV_DATASET',
        sourceUrl: null,
        permissionCategory: this.permissionCategory,
        adjustedForCorporateActions: false,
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

    const sourceTs = q.sourceTimestamp || (latestBar?.date ? `${latestBar.date}T10:00:00.000Z` : null);
    const normalized = normalizeQuote({
      symbol: rec.symbol,
      exchange: 'NSE',
      lastPrice,
      previousClose: prevClose,
      open: q.open ?? latestBar?.open ?? null,
      high: q.high ?? latestBar?.high ?? null,
      low: q.low ?? latestBar?.low ?? null,
      volume: q.volume ?? latestBar?.volume ?? null,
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
    return {
      symbol: rec.symbol,
      source: rec.source,
      sourceUrl: rec.sourceUrl,
      receivedAt: new Date().toISOString(),
      adjustedForCorporateActions: rec.adjustedForCorporateActions,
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
    const breadthPath = this._resolveSafePath('MARKET_BREADTH', 'json');
    if (!breadthPath) {
      return {
        source: 'HISTORICAL_DATASET',
        available: false,
        permissionCategory: this.permissionCategory,
        isLive: false,
        note: 'No market breadth JSON file present in historical dataset directory.',
      };
    }
    const data = JSON.parse(fs.readFileSync(breadthPath, 'utf8'));
    return {
      source: 'HISTORICAL_JSON_DATASET',
      available: true,
      permissionCategory: data.permissionCategory || this.permissionCategory,
      isLive: false,
      ...data,
    };
  }

  async getCorporateActions(symbol) {
    const rec = this._loadSymbolRecord(symbol);
    return {
      source: rec?.source || 'HISTORICAL_DATASET',
      actions: rec?.corporateActions || [],
      permissionCategory: rec?.permissionCategory || this.permissionCategory,
      isLive: false,
    };
  }

  async getFundamentals(symbol) {
    const rec = this._loadSymbolRecord(symbol);
    if (!rec || !rec.fundamentals) {
      return {
        symbol: String(symbol).toUpperCase(),
        available: false,
        metrics: null,
        source: rec?.source || 'HISTORICAL_DATASET',
        permissionCategory: rec?.permissionCategory || this.permissionCategory,
        isLive: false,
        limitation: 'Historical dataset does not contain verified financial statement fundamentals for this symbol.',
      };
    }
    return {
      symbol: rec.symbol,
      available: true,
      metrics: rec.fundamentals,
      source: rec.source,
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
