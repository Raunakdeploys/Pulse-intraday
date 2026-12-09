import { createId, ensureInstrument, sha256 } from '../db/database.js';
import {
  canonicalizeUrl,
  detectManipulationAndInjection,
  safeFetchText,
  sanitizeUntrustedText,
} from '../security/guard.js';

export function upsertEvidenceItem(
  db,
  {
    symbol,
    evidenceType = 'news',
    title,
    publisher,
    url = null,
    publishedAt = null,
    retrievedAt = new Date().toISOString(),
    excerpt,
    fullTextOrReference,
    isSynthetic = false,
  }
) {
  const inst = ensureInstrument(db, { symbol });
  const cleanTitle = sanitizeUntrustedText(title || 'Untitled Evidence').slice(0, 240);
  const rawBody = String(fullTextOrReference || excerpt || cleanTitle);
  const canonicalUrl = canonicalizeUrl(url);

  const scan = detectManipulationAndInjection({
    title: cleanTitle,
    body: rawBody,
    url: canonicalUrl,
    publisher,
  });

  const normalizedExcerpt = sanitizeUntrustedText(excerpt || scan.safeExcerpt || cleanTitle).slice(0, 800);
  const contentHash = sha256({
    symbol: inst.symbol,
    title: cleanTitle.toLowerCase(),
    excerpt: normalizedExcerpt.toLowerCase(),
    canonicalUrl: canonicalUrl || '',
  });

  // Deduplicate by content hash or identical canonical URL for same symbol
  const existingByHash = db
    .prepare('SELECT * FROM evidence_items WHERE symbol = ? AND content_hash = ?')
    .get(inst.symbol, contentHash);
  if (existingByHash) {
    return { item: formatEvidenceRow(existingByHash), deduplicated: true };
  }

  if (canonicalUrl) {
    const existingByUrl = db
      .prepare('SELECT * FROM evidence_items WHERE symbol = ? AND canonical_url = ?')
      .get(inst.symbol, canonicalUrl);
    if (existingByUrl) {
      return { item: formatEvidenceRow(existingByUrl), deduplicated: true };
    }
  }

  const id = createId('ev');
  const trustStatus = isSynthetic && !scan.injectionDetected && !scan.rumourDetected
    ? 'synthetic_fixture'
    : scan.trustStatus;

  db.prepare(`
    INSERT INTO evidence_items (
      id, instrument_id, symbol, evidence_type, title, publisher, url, canonical_url,
      published_at, retrieved_at, excerpt, full_text_or_reference, content_hash,
      trust_status, manipulation_flags, is_synthetic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    inst.id,
    inst.symbol,
    evidenceType,
    cleanTitle,
    sanitizeUntrustedText(publisher || 'User / Unspecified').slice(0, 120),
    url || null,
    canonicalUrl,
    publishedAt || null,
    retrievedAt,
    scan.injectionDetected ? scan.safeExcerpt.slice(0, 800) : normalizedExcerpt,
    rawBody.slice(0, 8000),
    contentHash,
    trustStatus,
    JSON.stringify(scan.manipulationFlags),
    isSynthetic ? 1 : 0
  );

  const created = db.prepare('SELECT * FROM evidence_items WHERE id = ?').get(id);
  return { item: formatEvidenceRow(created), deduplicated: false };
}

export function formatEvidenceRow(row) {
  if (!row) return null;
  let flags = [];
  try {
    flags = JSON.parse(row.manipulation_flags || '[]');
  } catch {
    flags = [];
  }
  return {
    ...row,
    manipulation_flags: flags,
    is_synthetic: Boolean(row.is_synthetic),
  };
}

export function parseGoogleNewsRss(xmlText, limit = 6) {
  if (!xmlText || typeof xmlText !== 'string') return [];
  const items = [];
  const itemMatches = xmlText.match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, limit)) {
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const rawTitle = sanitizeUntrustedText(titleMatch?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '') || '');
    const link = linkMatch?.[1]?.trim() || null;
    const publisher = sanitizeUntrustedText(sourceMatch?.[1] || 'Google News Index');
    const publishedAt = pubDateMatch?.[1]
      ? (() => {
          const d = new Date(pubDateMatch[1].trim());
          return Number.isNaN(d.getTime()) ? null : d.toISOString();
        })()
      : null;

    if (rawTitle && link) {
      items.push({
        title: rawTitle,
        url: link,
        publisher,
        publishedAt,
        excerpt: `${rawTitle} (Source: ${publisher}).`,
      });
    }
  }
  return items;
}

export async function gatherSymbolEvidence(db, { symbol, companyName, marketAdapter, fetchImpl = globalThis.fetch }) {
  const cleanSymbol = String(symbol).toUpperCase();
  const retrievedAt = new Date().toISOString();
  const errors = [];

  // 1 & 2. Fetch Official NSE Corporate Actions and Google News RSS concurrently
  const newsTimeoutMs = process.env.VERCEL ? 2800 : 4000;
  const [caOutcome, rssOutcome] = await Promise.allSettled([
    marketAdapter.getCorporateActions(cleanSymbol),
    (async () => {
      const query = encodeURIComponent(`${cleanSymbol} ${companyName || ''} NSE stock`);
      const rssUrl = `https://news.google.com/rss/search?q=${query}&hl=en-IN&gl=IN&ceid=IN:en`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), newsTimeoutMs);
      try {
        const res = await fetchImpl(rssUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'SIGNAL-DESK-Research-Verifier/1.0' },
        });
        if (!res.ok) {
          throw new Error(`News RSS returned HTTP ${res.status}`);
        }
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    })(),
  ]);

  if (caOutcome.status === 'fulfilled') {
    const caRes = caOutcome.value;
    if (caRes.actions && caRes.actions.length > 0) {
      const latestActions = caRes.actions.slice(-5).reverse();
      const summaryLines = latestActions
        .map((a) => `${a.exDate}: ${a.actionType} — ${a.purpose} (factor ${a.adjustmentFactor})`)
        .join('; ');
      upsertEvidenceItem(db, {
        symbol: cleanSymbol,
        evidenceType: 'exchange_filing',
        title: `${cleanSymbol} Official NSE Corporate Actions Register (${latestActions.length} recent events)`,
        publisher: 'National Stock Exchange of India (NSE Bhavcopy MCP)',
        url: 'https://www.nse.in/nse-mcp',
        publishedAt: `${latestActions[0].exDate}T00:00:00.000Z`,
        retrievedAt,
        excerpt: summaryLines,
        fullTextOrReference: JSON.stringify(latestActions),
      });
    } else if (caRes.error) {
      errors.push(`NSE corporate actions unavailable: ${caRes.error}`);
    }
  } else {
    errors.push(`NSE corporate actions fetch error: ${caOutcome.reason?.message || String(caOutcome.reason)}`);
  }

  if (rssOutcome.status === 'fulfilled') {
    const newsItems = parseGoogleNewsRss(rssOutcome.value, 5);
    for (const n of newsItems) {
      upsertEvidenceItem(db, {
        symbol: cleanSymbol,
        evidenceType: 'news',
        title: n.title,
        publisher: n.publisher,
        url: n.url,
        publishedAt: n.publishedAt,
        retrievedAt,
        excerpt: n.excerpt,
        fullTextOrReference: n.excerpt,
      });
    }
  } else {
    errors.push(`News feed fetch failed: ${rssOutcome.reason?.message || String(rssOutcome.reason)}`);
  }

  const allItems = db
    .prepare('SELECT * FROM evidence_items WHERE symbol = ? ORDER BY retrieved_at DESC LIMIT 30')
    .all(cleanSymbol)
    .map(formatEvidenceRow);

  const conflicts = detectConflictingEvidence(allItems);

  return {
    items: allItems,
    conflicts,
    errors,
  };
}

export async function ingestUserSubmittedEvidence(db, { symbol, title, body, url = null, publisher = 'Judge / User Feed' }) {
  let extractedText = body || '';
  let fetchError = null;
  let finalUrl = url || null;

  if (url && !body) {
    try {
      const fetched = await safeFetchText(url);
      finalUrl = fetched.finalUrl;
      extractedText = fetched.text;
    } catch (err) {
      fetchError = err.message;
    }
  } else if (url) {
    // Still validate URL safety (SSRF check) before storing/linking
    try {
      const fetched = await safeFetchText(url);
      finalUrl = fetched.finalUrl;
    } catch (err) {
      fetchError = err.message;
    }
  }

  const result = upsertEvidenceItem(db, {
    symbol,
    evidenceType: 'user_submission',
    title,
    publisher,
    url: finalUrl,
    publishedAt: new Date().toISOString(),
    retrievedAt: new Date().toISOString(),
    excerpt: extractedText || title,
    fullTextOrReference: extractedText || title,
    isSynthetic: false,
  });

  return { ...result, fetchError };
}

export function detectConflictingEvidence(items) {
  const positiveRegex = /(beat|surge|growth|profit|upgrade|expansion|order win|outperform|dividend|strong)/i;
  const negativeRegex = /(miss|drop|fall|downgrade|loss|investigation|penalty|decline|weak|headwind|layoff|cut)/i;

  const positives = [];
  const negatives = [];
  for (const item of items) {
    if (item.trust_status === 'quarantined_injection' || item.trust_status === 'unverified_rumour') {
      continue;
    }
    const text = `${item.title} ${item.excerpt}`;
    if (positiveRegex.test(text)) positives.push(item.id);
    if (negativeRegex.test(text)) negatives.push(item.id);
  }

  if (positives.length > 0 && negatives.length > 0) {
    return [
      {
        type: 'directional_conflict',
        description: `Conflicting verified evidence signals detected (${positives.length} positive vs ${negatives.length} cautious/negative items). Both preserved.`,
        positiveIds: positives,
        negativeIds: negatives,
      },
    ];
  }
  return [];
}
