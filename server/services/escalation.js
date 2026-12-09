const LITIGATION_REGEX = /(lawsuit|litigation|sebi\s+(?:notice|order|probe|penalty)|enforcement|fraud|insolvency|nclt|default|regulatory\s+action|show[- ]cause)/i;
const ACCOUNTING_REGEX = /(auditor\s+(?:resign|qualification|remark)|restatement|accounting\s+(?:irregularit|discrepanc|ambiguity)|related[- ]party|qualified\s+opinion|forensic\s+audit)/i;
const CORP_ACTION_DILUTION_REGEX = /(rights\s+issue|qip|preferential\s+allotment|dilution|promoter\s+pledge|pledged\s+shares|demerger|bonus|split|insider\s+sale)/i;

/**
 * Evaluates deterministic triggers that require human review escalation per anti-hallucination rules:
 * ambiguous accounting, litigation/regulatory probes, unusual corporate actions/dilution,
 * conflicting evidence, quarantined manipulation, or stale inputs.
 */
export function evaluateHumanReviewEscalation({
  evidenceItems = [],
  conflicts = [],
  corporateActions = [],
  quote = null,
  analytics = null,
} = {}) {
  const items = Array.isArray(evidenceItems) ? evidenceItems : [];
  const reasons = [];
  const triggerCodes = [];

  if (Array.isArray(conflicts) && conflicts.length > 0) {
    triggerCodes.push('CONFLICTING_EVIDENCE');
    reasons.push(`Conflicting evidence detected (${conflicts.length} directional conflict(s)); human review advised before sizing.`);
  }

  const trustedOrNews = items.filter((e) => e.trust_status !== 'quarantined_injection');
  for (const ev of trustedOrNews) {
    const text = `${ev.title || ''} ${ev.excerpt || ''}`;
    if (LITIGATION_REGEX.test(text) && !triggerCodes.includes('LITIGATION_OR_REGULATORY_RISK')) {
      triggerCodes.push('LITIGATION_OR_REGULATORY_RISK');
      reasons.push(`Litigation, regulatory notice, or enforcement risk mentioned in evidence (${ev.id}).`);
    }
    if (ACCOUNTING_REGEX.test(text) && !triggerCodes.includes('ACCOUNTING_AMBIGUITY')) {
      triggerCodes.push('ACCOUNTING_AMBIGUITY');
      reasons.push(`Ambiguous accounting, audit qualification, or related-party disclosure flagged in evidence (${ev.id}).`);
    }
    if (CORP_ACTION_DILUTION_REGEX.test(text) && !triggerCodes.includes('UNUSUAL_CORPORATE_ACTION')) {
      triggerCodes.push('UNUSUAL_CORPORATE_ACTION');
      reasons.push(`Promoter pledge, dilution, insider sale, or corporate action event flagged in evidence (${ev.id}).`);
    }
  }

  const recentNonDividendActions = (Array.isArray(corporateActions) ? corporateActions : []).filter(
    (a) => a.actionType && !/DIVIDEND/i.test(String(a.actionType))
  );
  if (recentNonDividendActions.length > 0 && !triggerCodes.includes('UNUSUAL_CORPORATE_ACTION')) {
    triggerCodes.push('UNUSUAL_CORPORATE_ACTION');
    reasons.push(`Non-dividend corporate action(s) present (${recentNonDividendActions.map((a) => a.actionType).join(', ')}); check adjusted history.`);
  }

  const quarantined = items.filter((e) => e.trust_status === 'quarantined_injection');
  const rumours = items.filter((e) => e.trust_status === 'unverified_rumour');
  if (quarantined.length > 0 || rumours.length > 0) {
    triggerCodes.push('QUARANTINED_MANIPULATION');
    reasons.push(`Detected ${quarantined.length} quarantined injection(s) and ${rumours.length} unverified rumour(s); verify primary filings independently.`);
  }

  const freshnessDisclosures = [];
  if (quote?.freshness === 'stale' || quote?.freshness === 'unknown') {
    triggerCodes.push('STALE_MARKET_DATA');
    reasons.push(`Quote freshness is '${quote.freshness}' as of ${quote.sourceTimestamp || 'unknown timestamp'}.`);
    freshnessDisclosures.push(`Quote as-of ${quote.sourceTimestamp || 'unknown'} (${quote.freshness}).`);
  }
  if (items.some((e) => !e.published_at)) {
    freshnessDisclosures.push('One or more evidence items lack an upstream published_at date; freshness cannot be verified.');
  }
  if (analytics && !analytics.dataSufficient) {
    triggerCodes.push('INSUFFICIENT_OBSERVATION_HISTORY');
    reasons.push('Historical price series is insufficient for deterministic trend/beta metrics.');
  }

  const severeCodes = new Set([
    'LITIGATION_OR_REGULATORY_RISK',
    'ACCOUNTING_AMBIGUITY',
    'CONFLICTING_EVIDENCE',
    'QUARANTINED_MANIPULATION',
  ]);
  const hasSevere = triggerCodes.some((c) => severeCodes.has(c));

  return {
    requiresHumanReview: triggerCodes.length > 0,
    severity: hasSevere ? 'review_required' : triggerCodes.length > 0 ? 'advisory' : 'none',
    triggerCodes,
    escalationReasons: reasons,
    freshnessDisclosures,
  };
}
