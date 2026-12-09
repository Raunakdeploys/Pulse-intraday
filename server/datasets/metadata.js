import { createId, sha256 } from '../db/database.js';
import { classifyDatasetFreshness } from '../providers/freshness.js';
import { isPermissionApprovedForPublic } from '../providers/policy.js';

function safeJsonParse(s, fallback) {
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function upsertDatasetMetadata(
  db,
  {
    category,
    symbol = null,
    exchange = 'NSE',
    frequency = '1d',
    source,
    sourceUrl = null,
    permissionCategory,
    recordCount = 0,
    coverageStart = null,
    coverageEnd = null,
    lastSourceTimestamp = null,
    lastIngestedAt = new Date().toISOString(),
    limitations = [],
    contentPayload = {},
    schemaVersion = '1.0',
  }
) {
  const cleanSymbol = symbol ? String(symbol).trim().toUpperCase() : null;
  const datasetKey = `${category}:${cleanSymbol || 'MARKET'}:${exchange}:${frequency}:${source}:${permissionCategory}`;
  const freshnessInfo = classifyDatasetFreshness({
    sourceTimestamp: lastSourceTimestamp,
    ingestedAt: lastIngestedAt,
    frequency,
  });
  const publicApproved = isPermissionApprovedForPublic(permissionCategory) ? 1 : 0;
  const contentHash = sha256({ datasetKey, recordCount, coverageStart, coverageEnd, contentPayload });

  const existing = db.prepare('SELECT id FROM dataset_metadata WHERE dataset_key = ?').get(datasetKey);
  if (existing) {
    db.prepare(`
      UPDATE dataset_metadata
      SET source_url = ?, public_display_approved = ?, record_count = ?, coverage_start = ?, coverage_end = ?,
          last_source_timestamp = ?, last_ingested_at = ?, freshness = ?, content_hash = ?, limitations_json = ?, schema_version = ?
      WHERE id = ?
    `).run(
      sourceUrl,
      publicApproved,
      recordCount,
      coverageStart,
      coverageEnd,
      freshnessInfo.sourceTimestamp,
      lastIngestedAt,
      freshnessInfo.freshness,
      contentHash,
      JSON.stringify(Array.isArray(limitations) ? limitations : []),
      schemaVersion,
      existing.id
    );
    return formatMetadataRow(db.prepare('SELECT * FROM dataset_metadata WHERE id = ?').get(existing.id));
  }

  const id = createId('dsm');
  db.prepare(`
    INSERT INTO dataset_metadata (
      id, dataset_key, category, symbol, exchange, frequency, source, source_url,
      permission_category, public_display_approved, record_count, coverage_start,
      coverage_end, last_source_timestamp, last_ingested_at, freshness, content_hash,
      limitations_json, schema_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    datasetKey,
    category,
    cleanSymbol,
    exchange,
    frequency,
    source,
    sourceUrl,
    permissionCategory,
    publicApproved,
    recordCount,
    coverageStart,
    coverageEnd,
    freshnessInfo.sourceTimestamp,
    lastIngestedAt,
    freshnessInfo.freshness,
    contentHash,
    JSON.stringify(Array.isArray(limitations) ? limitations : []),
    schemaVersion
  );

  return formatMetadataRow(db.prepare('SELECT * FROM dataset_metadata WHERE id = ?').get(id));
}

export function formatMetadataRow(row) {
  if (!row) return null;
  return {
    ...row,
    public_display_approved: Boolean(row.public_display_approved),
    limitations: safeJsonParse(row.limitations_json, []),
  };
}

export function listDatasetMetadata(db, { category = null, symbol = null, permissionCategory = null, publicOnly = false, limit = 100 } = {}) {
  const clauses = [];
  const params = [];

  if (category) {
    clauses.push('category = ?');
    params.push(String(category));
  }
  if (symbol) {
    clauses.push('symbol = ?');
    params.push(String(symbol).trim().toUpperCase());
  }
  if (permissionCategory) {
    clauses.push('permission_category = ?');
    params.push(String(permissionCategory));
  }
  if (publicOnly) {
    clauses.push('public_display_approved = 1');
  }

  let sql = 'SELECT * FROM dataset_metadata';
  if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`;
  sql += ' ORDER BY last_ingested_at DESC LIMIT ?';
  params.push(Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 100)));

  return db.prepare(sql).all(...params).map(formatMetadataRow);
}

export function getDatasetCoverageSummary(db) {
  const byCategory = db
    .prepare(`
      SELECT category, COUNT(*) AS datasets, SUM(record_count) AS total_records,
             SUM(CASE WHEN public_display_approved = 1 THEN 1 ELSE 0 END) AS public_approved_datasets,
             MAX(last_ingested_at) AS last_ingested_at
      FROM dataset_metadata
      GROUP BY category
    `)
    .all();
  return {
    generatedAt: new Date().toISOString(),
    categories: byCategory,
  };
}
