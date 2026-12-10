function filterEvidenceIds(ids, evidenceMap) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (const raw of ids) {
    const id = String(raw);
    if (evidenceMap && evidenceMap.has(id)) {
      const ev = evidenceMap.get(id);
      if (ev.trust_status !== 'quarantined_injection') {
        out.push(id);
      }
    }
  }
  return Array.from(new Set(out));
}

export function validateRebuttal(rawRebuttal, side, evidenceMap) {
  const validIds = filterEvidenceIds(rawRebuttal?.evidenceIds, evidenceMap);
  const rawCount = Array.isArray(rawRebuttal?.evidenceIds) ? rawRebuttal.evidenceIds.length : 0;
  return {
    side,
    targetOpposingClaim: String(rawRebuttal?.targetOpposingClaim || 'No opposing claim targeted.'),
    response: String(rawRebuttal?.response || 'No rebuttal provided.'),
    evidenceIds: validIds,
    concessions: Array.isArray(rawRebuttal?.concessions) ? rawRebuttal.concessions.map(String).slice(0, 5) : [],
    unsupported: rawCount > 0 && validIds.length === 0,
  };
}

export function validateDebateRecord(
  rawDebate,
  { bullReport, bearReport, bullRebuttal, bearRebuttal, nvidiaDebateReport = null, nvidiaReasoningReport = null, evidenceMap }
) {
  const disputedClaims = Array.isArray(rawDebate?.disputedClaims)
    ? rawDebate.disputedClaims.slice(0, 8).map((d) => ({
        topic: String(d?.topic || ''),
        bullPosition: String(d?.bullPosition || ''),
        bearPosition: String(d?.bearPosition || ''),
        evidenceIds: filterEvidenceIds(d?.evidenceIds, evidenceMap),
      }))
    : [];

  // Aggregate unsupported claims from validated Bull & Bear reports plus moderator detections
  const autoUnsupported = [];
  for (const rep of [bullReport, bearReport, nvidiaDebateReport].filter(Boolean)) {
    for (const c of rep.claims || []) {
      if (c.unsupported) {
        autoUnsupported.push({
          agent: rep.agent,
          claim: c.claim,
          reason: (c.limitations || []).join(' ') || 'Unsupported factual or ungrounded inference.',
        });
      }
    }
  }

  const moderatorUnsupported = Array.isArray(rawDebate?.unsupportedClaims)
    ? rawDebate.unsupportedClaims.slice(0, 8).map((u) => ({
        agent: String(u?.agent || 'debate_participant'),
        claim: String(u?.claim || ''),
        reason: String(u?.reason || 'Flagged by Debate Moderator.'),
      }))
    : [];

  const mergedUnsupported = [...autoUnsupported];
  for (const item of moderatorUnsupported) {
    if (item.claim && !mergedUnsupported.some((x) => x.claim === item.claim)) {
      mergedUnsupported.push(item);
    }
  }

  const missingEvidence = Array.from(
    new Set([
      ...(Array.isArray(rawDebate?.missingEvidence) ? rawDebate.missingEvidence.map(String) : []),
      ...(bullReport?.missingEvidence || []),
      ...(bearReport?.missingEvidence || []),
      ...(nvidiaDebateReport?.missingEvidence || []),
    ])
  ).slice(0, 12);

  return {
    bullReportId: bullReport?.id || null,
    bearReportId: bearReport?.id || null,
    bullModel: rawDebate?.bullModel || bullReport?.modelName || null,
    bearModel: rawDebate?.bearModel || bearReport?.modelName || null,
    moderatorModel: rawDebate?.moderatorModel || null,
    nvidiaDebateReportId: nvidiaDebateReport?.id || null,
    nvidiaModel: nvidiaDebateReport?.modelName || null,
    nvidiaStance: nvidiaDebateReport?.stance || null,
    nvidiaSummary: nvidiaDebateReport?.summary || null,
    nvidiaReasoningModel: nvidiaReasoningReport?.modelName || null,
    roundsCompleted: 2,
    maxRoundsEnforced: 2,
    sharedConclusions: Array.isArray(rawDebate?.sharedConclusions)
      ? rawDebate.sharedConclusions.map(String).slice(0, 8)
      : [],
    disputedClaims,
    strongestBullArgument: String(
      rawDebate?.strongestBullArgument || bullReport?.supportingArguments?.[0] || bullReport?.summary || ''
    ),
    strongestBearArgument: String(
      rawDebate?.strongestBearArgument || bearReport?.supportingArguments?.[0] || bearReport?.summary || ''
    ),
    bullRebuttal: bullRebuttal || null,
    bearRebuttal: bearRebuttal || null,
    unsupportedClaims: mergedUnsupported,
    missingEvidence,
    moderatorSummary: String(rawDebate?.moderatorSummary || 'Debate summary unavailable.'),
    limitations: Array.isArray(rawDebate?.limitations)
      ? rawDebate.limitations.map(String).slice(0, 8)
      : ['Debate capped at 2 rounds (initial theses + 1 rebuttal round) over frozen run evidence.'],
  };
}
