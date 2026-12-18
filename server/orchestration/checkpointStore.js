import { logAuditEvent } from '../db/database.js';

export const PIPELINE_STAGES = [
  'data_fetch',
  'normalisation',
  'evidence_freeze',
  'analytics',
  'independent_analysts',
  'bull_bear_research',
  'debate',
  'research_judge',
  'forecast_commit',
  'risk',
  'complete',
];

export function sanitizeErrorMessage(err) {
  let raw = String(err?.message || err || 'Unknown error').trim();
  const jsonStart = raw.indexOf('{');
  if (jsonStart >= 0) {
    const jsonCandidate = raw.slice(jsonStart);
    try {
      const parsed = JSON.parse(jsonCandidate);
      const innerMsg = parsed?.error?.message || parsed?.message;
      if (typeof innerMsg === 'string' && innerMsg.trim()) {
        const prefix = raw.slice(0, jsonStart).trim().replace(/[:\-]+$/, '').trim();
        const codeTag = parsed?.error?.code ? ` (${parsed.error.code}${parsed?.error?.status ? ` ${parsed.error.status}` : ''})` : '';
        raw = prefix ? `${prefix}: ${innerMsg.trim()}${codeTag}` : `${innerMsg.trim()}${codeTag}`;
      }
    } catch {
      // Keep original string if not valid trailing JSON
    }
  }
  // Redact any accidental API key/token patterns before persisting or emitting
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .slice(0, 500);
}

export function createInitialStages(runId) {
  const stages = {};
  for (const stage of PIPELINE_STAGES) {
    stages[stage] = {
      runId,
      stage,
      status: 'pending',
      startedAt: null,
      completedAt: null,
      attempt: 0,
      inputHash: null,
      outputRef: null,
      errorCode: null,
      errorSummary: null,
    };
  }
  return stages;
}

export function loadRunStages(db, runId) {
  const row = db.prepare('SELECT id, stages_json, status, current_stage, error, is_partial, partial_failures_json, parent_run_id, evidence_packet_hash FROM analysis_runs WHERE id = ?').get(runId);
  if (!row) return null;

  let stages = createInitialStages(runId);
  if (row.stages_json) {
    try {
      const parsed = JSON.parse(row.stages_json);
      for (const stage of PIPELINE_STAGES) {
        if (parsed[stage]) {
          stages[stage] = { ...stages[stage], ...parsed[stage], runId, stage };
        }
      }
    } catch {
      // fallback to initial structure
    }
  }

  let partialFailures = [];
  if (row.partial_failures_json) {
    try {
      partialFailures = JSON.parse(row.partial_failures_json);
    } catch {
      partialFailures = [];
    }
  }

  const hasCommittedForecast = Boolean(db.prepare('SELECT id FROM forecasts WHERE run_id = ?').get(runId));

  return {
    runId: row.id,
    status: row.status,
    currentStage: row.current_stage,
    error: row.error || null,
    isPartial: Boolean(row.is_partial),
    partialFailures,
    parentRunId: row.parent_run_id || null,
    evidencePacketHash: row.evidence_packet_hash || null,
    hasCommittedForecast,
    recoverable: row.status === 'failed' || (row.status === 'completed' && Boolean(row.is_partial)),
    stages,
    orderedStages: PIPELINE_STAGES.map((name) => stages[name]),
  };
}

export function saveRunStages(db, runId, stages) {
  db.prepare('UPDATE analysis_runs SET stages_json = ? WHERE id = ?').run(JSON.stringify(stages), runId);
}

/**
 * Idempotently transitions a stage and logs an audit transition once per (stage, status, attempt).
 */
export function recordStageTransition(
  db,
  stages,
  { runId, stage, status, inputHash = null, outputRef = null, errorCode = null, errorSummary = null, incrementAttempt = false }
) {
  const prev = stages[stage] || {
    runId,
    stage,
    status: 'pending',
    startedAt: null,
    completedAt: null,
    attempt: 0,
    inputHash: null,
    outputRef: null,
    errorCode: null,
    errorSummary: null,
  };

  const now = new Date().toISOString();
  const nextAttempt = incrementAttempt ? (prev.attempt || 0) + 1 : prev.attempt || 0;

  // Idempotency guard: avoid duplicate identical audit spam if exact state already recorded
  const isDuplicateCompleted =
    prev.status === 'completed' &&
    status === 'completed' &&
    prev.attempt === nextAttempt &&
    prev.inputHash === inputHash;

  const updated = {
    ...prev,
    runId,
    stage,
    status,
    attempt: nextAttempt,
    startedAt: status === 'running' ? now : prev.startedAt || (status === 'completed' || status === 'skipped' ? now : null),
    completedAt: status === 'completed' || status === 'failed' || status === 'skipped' ? now : null,
    inputHash: inputHash ?? prev.inputHash,
    outputRef: outputRef !== null ? outputRef : prev.outputRef,
    errorCode: status === 'failed' ? errorCode || 'STAGE_ERROR' : null,
    errorSummary: status === 'failed' ? sanitizeErrorMessage(errorSummary) : null,
  };

  stages[stage] = updated;
  saveRunStages(db, runId, stages);

  if (!isDuplicateCompleted) {
    logAuditEvent(db, {
      runId,
      actor: 'checkpoint_store',
      eventType: `STAGE_${status.toUpperCase()}`,
      details: {
        stage,
        attempt: updated.attempt,
        inputHash: updated.inputHash,
        outputRef: updated.outputRef,
        errorCode: updated.errorCode,
        errorSummary: updated.errorSummary,
      },
    });
  }

  return updated;
}

/**
 * Invalidates a stage and all dependent downstream stages when upstream inputs/evidence change.
 */
export function invalidateDownstreamStages(db, runId, stages, fromStage, reason = 'Upstream evidence or config changed') {
  const startIdx = PIPELINE_STAGES.indexOf(fromStage);
  if (startIdx === -1) return stages;

  const invalidated = [];
  for (let i = startIdx; i < PIPELINE_STAGES.length; i++) {
    const stageName = PIPELINE_STAGES[i];
    if (stages[stageName] && stages[stageName].status !== 'pending') {
      stages[stageName] = {
        ...stages[stageName],
        status: 'pending',
        completedAt: null,
        outputRef: null,
        errorCode: null,
        errorSummary: null,
        inputHash: null,
      };
      invalidated.push(stageName);
    }
  }

  if (invalidated.length > 0) {
    saveRunStages(db, runId, stages);
    logAuditEvent(db, {
      runId,
      actor: 'checkpoint_store',
      eventType: 'STAGES_INVALIDATED',
      details: { fromStage, invalidated, reason },
    });
  }
  return stages;
}
