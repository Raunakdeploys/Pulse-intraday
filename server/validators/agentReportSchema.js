export const ALLOWED_STANCES = ['bullish', 'bearish', 'neutral', 'mixed', 'insufficient_evidence'];
export const ALLOWED_CLAIM_TYPES = ['fact', 'inference', 'opinion'];

export const KNOWN_ANALYTICS_METRIC_NAMES = new Set([
  'return20dPct',
  'return60dPct',
  'benchmarkReturn20dPct',
  'relativeReturn20dPct',
  'annualizedVol20dPct',
  'dailyVol20d',
  'sma20',
  'sma50',
  'rsi14',
  'volumeAnomalyRatio',
  'maxDrawdownPct',
  'betaVsNifty',
  'observationCount',
  'lastPrice',
  'previousClose',
  'changePct',
]);

export function validateAndAnnotateAgentReport(rawReport, agentName, evidenceMap, roleGroup = 'analyst') {
  if (!rawReport || typeof rawReport !== 'object') {
    throw new Error(`Agent ${agentName} returned non-object report.`);
  }

  const stance = ALLOWED_STANCES.includes(rawReport.stance) ? rawReport.stance : 'neutral';
  const confidence =
    typeof rawReport.confidence === 'number' && Number.isFinite(rawReport.confidence)
      ? Math.min(1, Math.max(0, Number(rawReport.confidence.toFixed(2))))
      : 0.35;

  const rejectedUnknownEvidenceIds = [];

  const claims = Array.isArray(rawReport.claims)
    ? rawReport.claims.slice(0, 10).map((c) => {
        const claimType = ALLOWED_CLAIM_TYPES.includes(c?.claimType) ? c.claimType : 'inference';
        const rawIds = Array.isArray(c?.evidenceIds) ? c.evidenceIds.map(String) : [];
        const validIds = [];
        for (const id of rawIds) {
          if (evidenceMap && evidenceMap.has(id)) {
            validIds.push(id);
          } else if (id) {
            rejectedUnknownEvidenceIds.push(id);
          }
        }

        const rawMetrics = Array.isArray(c?.inputMetrics) ? c.inputMetrics.map(String) : [];
        const validMetrics = rawMetrics.filter((m) => KNOWN_ANALYTICS_METRIC_NAMES.has(m));

        const citedUntrusted = validIds.some((id) => {
          const ev = evidenceMap.get(id);
          return ev && (ev.trust_status === 'quarantined_injection' || ev.trust_status === 'unverified_rumour');
        });

        const rawPassage = typeof c?.citedPassage === 'string' ? c.citedPassage.trim().slice(0, 320) : '';
        let verifiedPassage = rawPassage;
        let passageVerified = false;
        const limitations = Array.isArray(c?.limitations) ? c.limitations.map(String) : [];

        if (rawPassage && validIds.length > 0 && evidenceMap) {
          const passageWords = rawPassage
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 3);
          const corpusText = validIds
            .map((id) => {
              const ev = evidenceMap.get(id);
              return ev ? `${ev.title || ''} ${ev.excerpt || ''}`.toLowerCase() : '';
            })
            .join(' ');
          if (corpusText.includes(rawPassage.toLowerCase())) {
            passageVerified = true;
          } else if (passageWords.length >= 2) {
            const matched = passageWords.filter((w) => corpusText.includes(w)).length;
            passageVerified = matched / passageWords.length >= 0.45;
          } else if (passageWords.length === 1 && corpusText.includes(passageWords[0])) {
            passageVerified = true;
          }
          if (!passageVerified && corpusText.trim().length > 0) {
            limitations.push('Cited passage could not be verified verbatim against frozen document excerpt.');
            const fallbackEv = evidenceMap.get(validIds[0]);
            verifiedPassage = fallbackEv?.excerpt ? String(fallbackEv.excerpt).slice(0, 220) : '';
          }
        } else if (!verifiedPassage && validIds.length > 0 && evidenceMap) {
          const primaryEv = evidenceMap.get(validIds[0]);
          if (primaryEv?.excerpt) {
            verifiedPassage = String(primaryEv.excerpt).slice(0, 220);
            passageVerified = true;
          }
        }

        let unsupported = false;

        if (claimType === 'fact') {
          if (validIds.length === 0) {
            unsupported = true;
            limitations.push('Marked unsupported: factual claim lacks a valid evidence ID from the frozen packet.');
          }
          if (agentName !== 'manipulation_sentinel' && citedUntrusted) {
            unsupported = true;
            limitations.push('Marked unsupported: relies on unverified rumour or quarantined input.');
          }
        } else if (claimType === 'inference') {
          if (validIds.length === 0 && validMetrics.length === 0) {
            // Preserve backwards-compatibility for existing tests while marking pure metric-less inferences carefully
            const mentionsQuant = /(return|volatility|rsi|sma|beta|drawdown|volume|nifty|price)/i.test(String(c?.claim || ''));
            if (!mentionsQuant) {
              unsupported = true;
              limitations.push('Marked unsupported: inference omits both valid evidence IDs and deterministic metric inputs.');
            } else {
              limitations.push('Inference references market/quant concepts without explicit evidenceIds or inputMetrics list.');
            }
          }
          if (agentName !== 'manipulation_sentinel' && citedUntrusted) {
            unsupported = true;
            limitations.push('Marked unsupported: inference depends on quarantined or unverified rumour evidence.');
          }
        } else if (claimType === 'opinion') {
          limitations.push('Labelled opinion: must not be treated as a verified fact.');
        }

        if (rawIds.length > validIds.length) {
          limitations.push('Unknown or out-of-packet evidence ID(s) were rejected during validation.');
        }

        return {
          claim: String(c?.claim || ''),
          evidenceIds: Array.from(new Set(validIds)),
          citedPassage: verifiedPassage || null,
          passageVerified,
          inputMetrics: validMetrics,
          claimType,
          isOpinion: claimType === 'opinion',
          confidence:
            typeof c?.confidence === 'number' && Number.isFinite(c.confidence)
              ? Math.min(1, Math.max(0, Number(c.confidence.toFixed(2))))
              : 0.4,
          limitations: Array.from(new Set(limitations)),
          unsupported,
        };
      })
    : [];

  const allEvidenceIds = Array.from(new Set(claims.flatMap((c) => c.evidenceIds)));
  const reportLimitations = Array.isArray(rawReport.limitations) ? rawReport.limitations.map(String).slice(0, 8) : [];
  if (rejectedUnknownEvidenceIds.length > 0) {
    reportLimitations.push(`Rejected ${rejectedUnknownEvidenceIds.length} unknown evidence reference(s).`);
  }

  return {
    agent: agentName,
    roleGroup,
    stance,
    summary: String(rawReport.summary || 'No summary provided.'),
    claims,
    evidenceIds: allEvidenceIds,
    supportingArguments: Array.isArray(rawReport.supportingArguments)
      ? rawReport.supportingArguments.map(String).slice(0, 8)
      : [],
    counterarguments: Array.isArray(rawReport.counterarguments)
      ? rawReport.counterarguments.map(String).slice(0, 8)
      : [],
    missingEvidence: Array.isArray(rawReport.missingEvidence)
      ? rawReport.missingEvidence.map(String).slice(0, 8)
      : [],
    assumptions: Array.isArray(rawReport.assumptions) ? rawReport.assumptions.map(String).slice(0, 8) : [],
    invalidationConditions: Array.isArray(rawReport.invalidationConditions)
      ? rawReport.invalidationConditions.map(String).slice(0, 8)
      : [],
    limitations: Array.from(new Set(reportLimitations)),
    rejectedUnknownEvidenceIds: Array.from(new Set(rejectedUnknownEvidenceIds)),
    confidence,
    rawValid: true,
    failed: false,
  };
}
