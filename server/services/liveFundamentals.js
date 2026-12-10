import { ingestFundamentalsDataset } from '../datasets/ingestion.js';
import { PERMISSION_CATEGORIES } from '../providers/policy.js';

const GENERIC_SECTORS = new Set(['', 'NSE Listed Equity', 'Equities', 'India Equities', 'Market Index']);

/**
 * Ensures live audited fundamentals (TTM + recent quarters) are populated and fresh in SQLite
 * for any NSE ticker on demand without blocking or throwing if upstream feeds are unavailable.
 */
export async function ensureLiveFundamentals(
  db,
  marketAdapter,
  symbol,
  { companyName = null, sector = null, maxAgeHours = 12 } = {}
) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!cleanSymbol || cleanSymbol === 'NIFTY 50' || cleanSymbol === 'NIFTY50' || cleanSymbol.startsWith('^')) {
    return { refreshed: false, row: null };
  }

  const latestExisting = db
    .prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 1')
    .get(cleanSymbol);

  if (latestExisting && latestExisting.ingested_at) {
    const ageMs = Date.now() - Date.parse(latestExisting.ingested_at);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < maxAgeHours * 3600000) {
      return { refreshed: false, row: latestExisting };
    }
  }

  if (typeof marketAdapter?.getCompanyFundamentals !== 'function') {
    return { refreshed: false, row: latestExisting || null };
  }

  try {
    const fetched = await marketAdapter.getCompanyFundamentals(cleanSymbol);
    const ttmRecord =
      fetched?.ttm ||
      (fetched && (fetched.fiscalPeriod || fetched.peRatio !== undefined || fetched.revenue !== undefined || fetched.netProfit !== undefined)
        ? fetched
        : null);
    if (!fetched || !ttmRecord) {
      return { refreshed: false, row: latestExisting || null };
    }

    const resolvedSector = fetched.sector && !GENERIC_SECTORS.has(fetched.sector) ? fetched.sector : sector;
    if (resolvedSector && !GENERIC_SECTORS.has(resolvedSector)) {
      const currentInst = db.prepare('SELECT id, sector FROM instruments WHERE symbol = ?').get(cleanSymbol);
      if (currentInst && GENERIC_SECTORS.has(currentInst.sector || '')) {
        db.prepare('UPDATE instruments SET sector = ? WHERE id = ?').run(resolvedSector, currentInst.id);
      }
    }

    const permissionCategory = fetched.permissionCategory || PERMISSION_CATEGORIES.PUBLIC_DELAYED_API;
    const source = fetched.source || 'YAHOO_FINANCE_FUNDAMENTALS';
    const sourceUrl = fetched.sourceUrl || null;

    ingestFundamentalsDataset(db, {
      symbol: cleanSymbol,
      companyName,
      sector: resolvedSector || undefined,
      exchange: 'NSE',
      frequency: 'ttm',
      source,
      sourceUrl,
      permissionCategory,
      fundamentals: ttmRecord,
      limitations: [
        'TTM and quarterly figures retrieved from live Yahoo Finance / exchange-mapped disclosures; verify against NSE/BSE filings.',
      ],
    });

    if (Array.isArray(fetched.quarterlyStatements)) {
      for (const q of fetched.quarterlyStatements.slice(0, 4)) {
        try {
          ingestFundamentalsDataset(db, {
            symbol: cleanSymbol,
            companyName,
            sector: resolvedSector || undefined,
            exchange: 'NSE',
            frequency: 'quarterly',
            source,
            sourceUrl,
            permissionCategory,
            fundamentals: q,
          });
        } catch {
          // Skip malformed single quarter without failing TTM persistence
        }
      }
    }

    const refreshedRow = db
      .prepare('SELECT * FROM company_fundamentals WHERE symbol = ? ORDER BY as_of_date DESC LIMIT 1')
      .get(cleanSymbol);

    return { refreshed: true, row: refreshedRow || latestExisting || null };
  } catch (err) {
    return { refreshed: false, row: latestExisting || null, error: err?.message || String(err) };
  }
}
