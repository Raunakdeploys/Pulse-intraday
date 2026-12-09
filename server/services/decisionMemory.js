function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

/**
 * Bounded, deterministic SQL retrieval of prior RESOLVED forecasts for historical context only.
 * Prevents look-ahead bias by strictly requiring committed_at < asOf AND outcome resolution <= asOf.
 */
export function getDecisionMemory(db, { symbol, sector = null, asOf = new Date().toISOString(), limit = 5 } = {}) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  const safeLimit = Math.min(10, Math.max(1, Number.parseInt(limit, 10) || 5));
  const asOfIso = (() => {
    const d = new Date(asOf);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  })();

  let targetSector = sector;
  if (!targetSector && cleanSymbol) {
    const inst = db.prepare('SELECT sector FROM instruments WHERE symbol = ?').get(cleanSymbol);
    targetSector = inst?.sector || null;
  }

  // Only prior resolved runs strictly before asOf (never unresolved runs, never future resolutions)
  const rows = db
    .prepare(
      `
      SELECT
        f.*,
        i.sector AS instrument_sector,
        ar.debate_json AS run_debate_json,
        ar.is_partial AS run_is_partial,
        ar.evidence_packet_hash AS run_packet_hash
      FROM forecasts f
      JOIN instruments i ON i.id = f.instrument_id
      LEFT JOIN analysis_runs ar ON ar.id = f.run_id
      WHERE f.status = 'resolved'
        AND f.committed_at < ?
        AND (
          (f.resolved_at IS NOT NULL AND f.resolved_at <= ?)
          OR (f.resolved_at IS NULL AND f.horizon_end <= ?)
        )
        AND (
          f.symbol = ?
          OR (? IS NOT NULL AND i.sector = ?)
        )
      ORDER BY
        CASE WHEN f.symbol = ? THEN 0 ELSE 1 END ASC,
        f.committed_at DESC
      LIMIT ?
    `
    )
    .all(asOfIso, asOfIso, asOfIso, cleanSymbol, targetSector, targetSector, cleanSymbol, safeLimit);

  const selectReports = db.prepare(
    'SELECT agent_name, stance, summary, confidence, supporting_arguments_json FROM agent_reports WHERE run_id = ?'
  );
  const selectEvidenceCats = db.prepare(
    'SELECT id, evidence_type, trust_status FROM evidence_items WHERE symbol = ? AND retrieved_at <= ?'
  );
  const selectAuditLimitations = db.prepare(
    "SELECT event_type, details_json FROM audit_events WHERE run_id = ? AND event_type IN ('RUN_PARTIAL', 'PROVIDER_DEGRADED', 'FORECAST_COMMITTED')"
  );

  const memories = rows.map((row) => {
    const reports = selectReports.all(row.run_id);
    const debate = safeJsonParse(row.run_debate_json, null);
    const judgeReasoning = safeJsonParse(row.judge_reasoning_json, {});
    const invalidationConditions = safeJsonParse(row.invalidation_conditions_json, []);
    const evidenceIds = safeJsonParse(row.evidence_ids_json, []);

    const bullRep = reports.find((r) => r.agent_name === 'bull_researcher');
    const bearRep = reports.find((r) => r.agent_name === 'bear_researcher');

    const evSet = new Set(evidenceIds);
    const matchingEv = selectEvidenceCats
      .all(row.symbol, row.committed_at)
      .filter((e) => evSet.size === 0 || evSet.has(e.id));

    const evidenceCategories = Array.from(
      new Set(matchingEv.map((e) => `${e.evidence_type}:${e.trust_status}`))
    );

    const auditRows = selectAuditLimitations.all(row.run_id);
    const dataQualityLimitations = [];
    if (row.run_is_partial) {
      dataQualityLimitations.push('Historical run completed with partial agent coverage.');
    }
    if (judgeReasoning?.stale_acknowledged) {
      dataQualityLimitations.push('Historical run was committed on stale/EOD quote data.');
    }
    for (const a of auditRows) {
      const details = safeJsonParse(a.details_json, {});
      if (details?.error) dataQualityLimitations.push(String(details.error));
    }

    const realizedRel =
      typeof row.realized_stock_return === 'number' && typeof row.realized_benchmark_return === 'number'
        ? Number((row.realized_stock_return - row.realized_benchmark_return).toFixed(4))
        : null;

    return {
      forecastId: row.id,
      runId: row.run_id,
      symbol: row.symbol,
      sector: row.instrument_sector,
      sameInstrument: row.symbol === cleanSymbol,
      committedAt: row.committed_at,
      horizonDays: row.horizon_days,
      horizonEnd: row.horizon_end,
      resolvedAt: row.resolved_at || row.horizon_end,
      probabilityOutperform: row.probability_outperform,
      confidence: row.confidence,
      thesis: row.thesis,
      plainLanguageSummary: row.plain_language_summary,
      invalidationConditions,
      bullArgument:
        debate?.strongestBullArgument ||
        bullRep?.summary ||
        null,
      bearArgument:
        debate?.strongestBearArgument ||
        bearRep?.summary ||
        null,
      judgeReasoning: {
        stance: judgeReasoning?.stance || null,
        evidence_strength: judgeReasoning?.evidence_strength || null,
        accepted_arguments: judgeReasoning?.accepted_arguments || [],
        rejected_arguments: judgeReasoning?.rejected_arguments || [],
      },
      realizedStockReturn: row.realized_stock_return,
      realizedBenchmarkReturn: row.realized_benchmark_return,
      realisedRelativeReturn: realizedRel,
      brierScore: row.brier_score,
      outcome:
        realizedRel === null
          ? 'unknown'
          : realizedRel > 0
            ? 'outperformed'
            : 'underperformed',
      evidenceCategories,
      dataQualityLimitations,
    };
  });

  return {
    symbol: cleanSymbol,
    sector: targetSector,
    asOf: asOfIso,
    limit: safeLimit,
    count: memories.length,
    isHistoricalContextOnly: true,
    notCurrentEvidence: true,
    disclosure:
      memories.length > 0
        ? `Retrieved ${memories.length} prior resolved forecast(s) committed and resolved strictly before ${asOfIso}. Historical memory is contextual only and must never be treated as current evidence or proof of future performance.`
        : `No prior resolved forecasts exist for ${cleanSymbol} (or sector ${targetSector || 'N/A'}) strictly before ${asOfIso}.`,
    memories,
  };
}
