import { createId, ensureInstrument, logAuditEvent, sha256 } from '../db/database.js';
import { canonicalizeUrl, detectManipulationAndInjection, safeFetchText, sanitizeUntrustedText } from '../security/guard.js';
import { formatEvidenceRow } from './evidence.js';

export const CLAIM_VERIFICATION_LABELS = Object.freeze([
  'Verified',
  'Partially Supported',
  'Contested',
  'Unverified',
  'Blocked',
]);

const BENEFICIARY_SIGNALS = [
  { code: 'PROMOTER_PLEDGE', label: 'Promoter shareholding pledge mentioned', regex: /(promoter\s+pledge|pledged\s+shares|encumbrance)/i },
  { code: 'INSIDER_SELLING', label: 'Insider / promoter stake sale mentioned', regex: /(insider\s+sell|promoter\s+sold|stake\s+sale|block\s+deal\s+exit|ofs\b)/i },
  { code: 'EQUITY_DILUTION', label: 'Potential equity dilution (QIP / preferential / warrants)', regex: /(qip|preferential\s+allotment|warrants|rights\s+issue|dilution)/i },
  { code: 'RELATED_PARTY_TXN', label: 'Related-party transaction mentioned', regex: /(related[- ]party|rpt\b|promoter\s+entity)/i },
];

const STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'will', 'this', 'that', 'with', 'from', 'have', 'has',
  'stock', 'share', 'shares', 'company', 'very', 'soon', 'today', 'tomorrow', 'about', 'into',
  'over', 'under', 'for', 'and', 'but', 'not', 'are', 'buy', 'sell', 'hold', 'high', 'low',
]);

function extractAtomicClaimsDeterministic(rawText) {
  const clean = sanitizeUntrustedText(rawText);
  if (!clean) return [];

  const clauses = clean
    .split(/(?<=[.!?])\s+|;\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8)
    .slice(0, 6);

  if (clauses.length === 0) {
    return [{ claimText: clean.slice(0, 220), category: 'general_assertion' }];
  }

  return clauses.map((c) => {
    let category = 'general_assertion';
    if (/(revenue|profit|ebitda|margin|earnings|pat|sales|demand|growth|capacity|order)/i.test(c)) {
      category = 'fundamental_claim';
    } else if (/(undervalued|overvalued|p\/e|target|multibagger|upside|valuation|cheap)/i.test(c)) {
      category = 'valuation_claim';
    } else if (/(sebi|rbi|filing|dividend|bonus|split|contract|merger|acquisition|court|lawsuit)/i.test(c)) {
      category = 'corporate_event_claim';
    } else if (/(volume|breakout|rally|surge|upper\s+circuit|momentum)/i.test(c)) {
      category = 'price_volume_claim';
    }
    return {
      claimText: c.slice(0, 240),
      category,
    };
  });
}

function extractKeywords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

function detectBeneficiarySignals(text, evidenceItems) {
  const found = [];
  const texts = [text, ...(evidenceItems || []).map((e) => `${e.title || ''} ${e.excerpt || ''}`)];
  const combined = texts.join('\n');

  for (const sig of BENEFICIARY_SIGNALS) {
    if (sig.regex.test(combined)) {
      found.push({ code: sig.code, label: sig.label, presentInCorpus: true });
    }
  }
  return found;
}

function classifyAtomicClaim(claimObj, { evidenceItems, analytics, scan }) {
  if (scan.injectionDetected) {
    return {
      ...claimObj,
      status: 'Blocked',
      matchedEvidenceIds: [],
      reasoning: `Blocked due to prompt-injection / manipulation flags (${scan.manipulationFlags.join(', ')}).`,
    };
  }

  if (scan.rumourDetected) {
    // Check whether ANY verified exchange filing contradicts or supports it
    const filings = evidenceItems.filter((e) => e.trust_status === 'verified_exchange');
    return {
      ...claimObj,
      status: filings.length > 0 ? 'Contested' : 'Unverified',
      matchedEvidenceIds: filings.slice(0, 2).map((f) => f.id),
      reasoning:
        'Unverified rumour or coordinated hype language detected; social claims without primary exchange filings are treated as Unverified/Contested.',
    };
  }

  const claimKeywords = extractKeywords(claimObj.claimText);
  const trustedEvidence = evidenceItems.filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );

  // Weight verified_exchange items higher than news or external submissions
  const matches = [];
  for (const ev of trustedEvidence) {
    const evText = `${ev.title || ''} ${ev.excerpt || ''}`.toLowerCase();
    const overlap = claimKeywords.filter((kw) => evText.includes(kw));
    if (overlap.length > 0) {
      matches.push({
        ev,
        overlapCount: overlap.length,
        weight: ev.trust_status === 'verified_exchange' ? 3 : ev.trust_status === 'cited_news' ? 2 : 1,
      });
    }
  }
  matches.sort((a, b) => b.weight * b.overlapCount - a.weight * a.overlapCount);

  const exchangeMatches = matches.filter((m) => m.ev.trust_status === 'verified_exchange');
  const newsMatches = matches.filter((m) => m.ev.trust_status === 'cited_news' || m.ev.trust_status === 'synthetic_fixture');

  // Check contradictions in evidence
  const negWords = /(miss|drop|fall|downgrade|loss|investigation|penalty|decline|weak|cut|deny|denied|false)/i;
  const posWords = /(beat|surge|growth|profit|upgrade|expansion|order win|approved|confirmed|dividend)/i;
  const claimIsPositive = posWords.test(claimObj.claimText);
  const claimIsNegative = negWords.test(claimObj.claimText);

  const hasContradictingEvidence = matches.some((m) => {
    const txt = `${m.ev.title} ${m.ev.excerpt}`;
    return (claimIsPositive && negWords.test(txt)) || (claimIsNegative && posWords.test(txt));
  });

  if (claimObj.category === 'valuation_claim') {
    return {
      ...claimObj,
      status: matches.length > 0 ? 'Partially Supported' : 'Unverified',
      matchedEvidenceIds: matches.slice(0, 3).map((m) => m.ev.id),
      reasoning:
        'Valuation claims require audited financial statements and peer multiples; only disclosed excerpts can partially support them.',
    };
  }

  if (claimObj.category === 'price_volume_claim' && analytics?.dataSufficient && analytics?.metrics) {
    const ret = analytics.metrics.return20dPct;
    const volRatio = analytics.metrics.volumeAnomalyRatio;
    const supportsPositive = claimIsPositive && typeof ret === 'number' && ret > 0;
    const supportsVolumeSpike = /volume/i.test(claimObj.claimText) && typeof volRatio === 'number' && volRatio > 1.3;
    if (supportsPositive || supportsVolumeSpike) {
      return {
        ...claimObj,
        status: exchangeMatches.length > 0 ? 'Verified' : 'Partially Supported',
        matchedEvidenceIds: matches.slice(0, 2).map((m) => m.ev.id),
        deterministicSupport: { return20dPct: ret, volumeAnomalyRatio: volRatio },
        reasoning: `Deterministic analytics show 20D return ${ret}% and volume ratio ${volRatio}x.`,
      };
    }
    if (claimIsPositive && typeof ret === 'number' && ret < -2) {
      return {
        ...claimObj,
        status: 'Contested',
        matchedEvidenceIds: matches.slice(0, 2).map((m) => m.ev.id),
        deterministicSupport: { return20dPct: ret, volumeAnomalyRatio: volRatio },
        reasoning: `Narrative conflicts with deterministic 20D price return (${ret}%).`,
      };
    }
  }

  if (hasContradictingEvidence) {
    return {
      ...claimObj,
      status: 'Contested',
      matchedEvidenceIds: matches.slice(0, 3).map((m) => m.ev.id),
      reasoning: 'Matching evidence contains conflicting/contradictory disclosures.',
    };
  }

  if (exchangeMatches.length > 0) {
    return {
      ...claimObj,
      status: 'Verified',
      matchedEvidenceIds: exchangeMatches.slice(0, 3).map((m) => m.ev.id),
      reasoning: 'Corroborated by verified exchange filing / corporate action register.',
    };
  }

  if (newsMatches.length > 0) {
    return {
      ...claimObj,
      status: 'Partially Supported',
      matchedEvidenceIds: newsMatches.slice(0, 3).map((m) => m.ev.id),
      reasoning: 'Mentioned in cited news coverage, but primary exchange filing confirmation is absent.',
    };
  }

  return {
    ...claimObj,
    status: 'Unverified',
    matchedEvidenceIds: [],
    reasoning: 'No corroborating primary exchange filing or cited news item found in the symbol evidence vault.',
  };
}

function aggregateVerificationStatus(extractedClaims, scan) {
  if (scan.injectionDetected || extractedClaims.some((c) => c.status === 'Blocked')) return 'Blocked';
  if (extractedClaims.some((c) => c.status === 'Contested')) return 'Contested';
  if (extractedClaims.length > 0 && extractedClaims.every((c) => c.status === 'Verified')) return 'Verified';
  if (extractedClaims.some((c) => c.status === 'Verified' || c.status === 'Partially Supported')) {
    return 'Partially Supported';
  }
  return 'Unverified';
}

export async function inspectUserClaim(
  db,
  {
    symbol,
    claimText,
    sourceType = 'user_tip',
    originSource = 'User / Claim Inspector',
    sourceUrl = null,
    analytics = null,
  }
) {
  const inst = ensureInstrument(db, { symbol });
  const rawText = String(claimText || '').trim();
  if (rawText.length < 5) {
    throw new Error('Claim text must be at least 5 characters.');
  }

  let validatedUrl = null;
  let urlSafetyWarning = null;
  if (sourceUrl) {
    try {
      await safeFetchText(sourceUrl, { maxBytes: 64 * 1024, timeoutMs: 2500 });
      validatedUrl = canonicalizeUrl(sourceUrl);
    } catch (err) {
      urlSafetyWarning = err.message;
      validatedUrl = canonicalizeUrl(sourceUrl);
    }
  }

  const scan = detectManipulationAndInjection({
    title: rawText.slice(0, 120),
    body: rawText,
    url: validatedUrl,
    publisher: originSource,
  });

  const evidenceItems = db
    .prepare('SELECT * FROM evidence_items WHERE symbol = ? ORDER BY retrieved_at DESC LIMIT 35')
    .all(inst.symbol)
    .map(formatEvidenceRow);

  const atomic = extractAtomicClaimsDeterministic(scan.injectionDetected ? scan.safeExcerpt : rawText);
  const verifiedClaims = atomic.map((c) => classifyAtomicClaim(c, { evidenceItems, analytics, scan }));
  const overallStatus = aggregateVerificationStatus(verifiedClaims, scan);

  const allEvidenceIds = Array.from(new Set(verifiedClaims.flatMap((c) => c.matchedEvidenceIds || [])));
  const beneficiarySignals = detectBeneficiarySignals(rawText, evidenceItems);
  if (beneficiarySignals.length === 0) {
    beneficiarySignals.push({
      code: 'SHAREHOLDING_DISCLOSURE_UNAVAILABLE',
      label: 'Promoter pledge/insider-sale feed not connected for this run; verify BSE/NSE shareholding pattern before acting.',
      presentInCorpus: false,
    });
  }

  // Detect narrative spike: repeated unverified/social claim or volume anomaly without exchange catalyst
  const hasExchangeEvidence = evidenceItems.some((e) => e.trust_status === 'verified_exchange');
  const narrativeSpikeWarning =
    (scan.rumourDetected || sourceType === 'telegram_tip' || sourceType === 'social_post' || sourceType === 'youtube_tip') &&
    !hasExchangeEvidence
      ? 'Narrative spike risk: social/tip claim lacks supporting exchange filings. Social sentiment is never a standalone buy signal.'
      : null;

  const normHash = sha256({
    symbol: inst.symbol,
    normalized: sanitizeUntrustedText(rawText).toLowerCase(),
  });

  const existing = db
    .prepare('SELECT * FROM claim_ledger WHERE symbol = ? AND normalized_claim_hash = ?')
    .get(inst.symbol, normHash);

  const now = new Date().toISOString();
  let ledgerId;
  let spreadCount;

  if (existing) {
    ledgerId = existing.id;
    spreadCount = Number(existing.spread_count || 1) + 1;
    db.prepare(`
      UPDATE claim_ledger
      SET spread_count = ?, extracted_claims_json = ?, verification_status = ?,
          evidence_ids_json = ?, manipulation_flags_json = ?, beneficiary_signals_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      spreadCount,
      JSON.stringify(verifiedClaims),
      overallStatus,
      JSON.stringify(allEvidenceIds),
      JSON.stringify(scan.manipulationFlags),
      JSON.stringify(beneficiarySignals),
      now,
      ledgerId
    );
  } else {
    ledgerId = createId('clm');
    spreadCount = 1;
    db.prepare(`
      INSERT INTO claim_ledger (
        id, instrument_id, symbol, source_type, raw_input_text, normalized_claim_hash,
        origin_source, source_url, extracted_claims_json, verification_status,
        evidence_ids_json, manipulation_flags_json, beneficiary_signals_json,
        spread_count, resolution_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending', ?, ?)
    `).run(
      ledgerId,
      inst.id,
      inst.symbol,
      sourceType,
      scan.injectionDetected ? scan.safeExcerpt : rawText.slice(0, 2000),
      normHash,
      sanitizeUntrustedText(originSource).slice(0, 120),
      validatedUrl,
      JSON.stringify(verifiedClaims),
      overallStatus,
      JSON.stringify(allEvidenceIds),
      JSON.stringify(scan.manipulationFlags),
      JSON.stringify(beneficiarySignals),
      now,
      now
    );
  }

  logAuditEvent(db, {
    actor: 'claim_inspector',
    eventType: 'CLAIM_INSPECTED',
    details: {
      claimId: ledgerId,
      symbol: inst.symbol,
      sourceType,
      verificationStatus: overallStatus,
      spreadCount,
      manipulationFlags: scan.manipulationFlags,
    },
  });

  const row = formatClaimRow(db.prepare('SELECT * FROM claim_ledger WHERE id = ?').get(ledgerId));

  return {
    ...row,
    urlSafetyWarning,
    narrativeSpikeWarning,
    researchOnlyTrigger: true,
    disclosure:
      'Claim verification prioritizes official exchange filings over social posts or tips. Educational research only; social sentiment never produces a buy recommendation.',
  };
}

export function formatClaimRow(row) {
  if (!row) return null;
  const parse = (s, fallback) => {
    try {
      return JSON.parse(s || '');
    } catch {
      return fallback;
    }
  };
  return {
    ...row,
    extracted_claims: parse(row.extracted_claims_json, []),
    evidence_ids: parse(row.evidence_ids_json, []),
    manipulation_flags: parse(row.manipulation_flags_json, []),
    beneficiary_signals: parse(row.beneficiary_signals_json, []),
  };
}

export function listClaimLedger(db, { symbol = null, limit = 25 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));
  const rows = symbol
    ? db.prepare('SELECT * FROM claim_ledger WHERE symbol = ? ORDER BY updated_at DESC LIMIT ?').all(String(symbol).toUpperCase(), safeLimit)
    : db.prepare('SELECT * FROM claim_ledger ORDER BY updated_at DESC LIMIT ?').all(safeLimit);
  return rows.map(formatClaimRow);
}

export function resolveClaimLedgerEntry(db, { claimId, resolutionStatus, resolutionNotes = '' }) {
  if (!['validated', 'refuted', 'pending'].includes(resolutionStatus)) {
    throw new Error("resolutionStatus must be 'validated', 'refuted', or 'pending'.");
  }
  const existing = db.prepare('SELECT * FROM claim_ledger WHERE id = ?').get(claimId);
  if (!existing) {
    const err = new Error(`Claim ${claimId} not found.`);
    err.status = 404;
    throw err;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE claim_ledger SET resolution_status = ?, resolution_notes = ?, updated_at = ? WHERE id = ?').run(
    resolutionStatus,
    sanitizeUntrustedText(resolutionNotes).slice(0, 500),
    now,
    claimId
  );
  logAuditEvent(db, {
    actor: 'claim_inspector',
    eventType: 'CLAIM_RESOLVED',
    details: { claimId, symbol: existing.symbol, resolutionStatus },
  });
  return formatClaimRow(db.prepare('SELECT * FROM claim_ledger WHERE id = ?').get(claimId));
}
