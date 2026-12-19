const modelCooldowns = new Map();
const COOLDOWN_TTL_MS = 5 * 60 * 1000;
const LIVE_BACKUP_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

export function getModelTimeoutMs(defaultMs = process.env.VERCEL ? 18000 : 35000) {
  const raw = Number.parseInt(process.env.MODEL_TIMEOUT_MS || '', 10);
  if (Number.isFinite(raw) && raw >= 100 && raw <= 120000) {
    return raw;
  }
  return defaultMs;
}

export function isTransientModelError(err) {
  const msg = String(err?.message || err || '');
  return /503|500|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
}

export function isNonRetryableQuotaOrMissingError(err) {
  const msg = String(err?.message || err || '');
  if (/404|NOT_FOUND|no longer available|not found for API version|is not found|does not exist/i.test(msg)) {
    return true;
  }
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)) {
    return true;
  }
  // Treat true daily exhaustion or tier limit=0 as non-retryable, NOT transient 429 RPM rate limits
  if (/GenerateRequestsPerDay|PerDayPerProject|RequestsPerDay|daily limit|limit:\s*0\b/i.test(msg)) {
    return true;
  }
  return false;
}

function extractRetryDelayMs(err) {
  const msg = String(err?.message || err || '');
  const secMatch = msg.match(/(?:retry\s+in|retryDelay["':\s]+)(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const ms = Math.ceil(Number(secMatch[1]) * 1000) + 250;
    if (Number.isFinite(ms) && ms > 0) {
      return Math.min(6500, Math.max(700, ms));
    }
  }
  return null;
}

export function isModelOnCooldown(modelName) {
  const until = modelCooldowns.get(modelName);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldowns.delete(modelName);
    return false;
  }
  return true;
}

export function markModelCooldown(modelName, ttlMs = COOLDOWN_TTL_MS) {
  modelCooldowns.set(modelName, Date.now() + ttlMs);
}

export function clearModelCooldowns() {
  modelCooldowns.clear();
}

export async function withTimeout(promiseFactory, timeoutMs, label = 'operation') {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timeout after ${timeoutMs}ms during ${label}`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promiseFactory(), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function stripJsonFences(rawText) {
  return String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * Executes an LLM structured-JSON call with bounded retries, fallback model, and 1x strict JSON repair
 * that never introduces new evidence IDs.
 */
export async function executeStructuredCallWithRetry({
  invokeModelFn,
  primaryModel,
  fallbackModel,
  contents,
  systemInstruction,
  schema,
  thinkingLevel = null,
  useQuotaCooldown = false,
  timeoutMs = getModelTimeoutMs(),
  deadlineAt = null,
  maxTransientRetries = 2,
  retryDelayBaseMs = 850,
  allowedEvidenceIds = null,
}) {
  const effectiveTimeout = () => {
    if (!deadlineAt) return timeoutMs;
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1500) {
      throw new Error('Serverless execution time budget exhausted before model call completed.');
    }
    return Math.min(timeoutMs, remaining);
  };

  const callOnce = async (modelName, promptContents) => {
    return withTimeout(
      () =>
        invokeModelFn({
          modelName,
          contents: promptContents,
          systemInstruction,
          schema,
          thinkingLevel,
        }),
      effectiveTimeout(),
      `model ${modelName}`
    );
  };

  const callWithTransientRetries = async (modelName, promptContents, retries) => {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await callOnce(modelName, promptContents);
      } catch (err) {
        lastErr = err;
        if (useQuotaCooldown && isNonRetryableQuotaOrMissingError(err)) {
          markModelCooldown(modelName);
          throw err;
        }
        if (attempt < retries && isTransientModelError(err)) {
          const hintedMs = extractRetryDelayMs(err);
          const jitter = Math.floor(Math.random() * 250);
          const delayMs = hintedMs ?? retryDelayBaseMs * Math.pow(2, attempt) + jitter;
          if (deadlineAt) {
            const remaining = deadlineAt - Date.now();
            if (remaining < delayMs + 2500) {
              throw err;
            }
          }
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  };

  const baseCandidates = [primaryModel, fallbackModel].filter(Boolean);
  const rawCandidates = useQuotaCooldown
    ? [...baseCandidates, ...LIVE_BACKUP_MODELS]
    : baseCandidates;
  const uniqueCandidates = Array.from(new Set(rawCandidates));

  const activeCandidates = useQuotaCooldown
    ? uniqueCandidates.filter((m) => !isModelOnCooldown(m))
    : uniqueCandidates;
  const candidatesToTry = activeCandidates.length > 0 ? activeCandidates : baseCandidates;

  let usedModel = candidatesToTry[0];
  let result;
  let lastAttemptErr = null;

  for (let i = 0; i < candidatesToTry.length; i++) {
    const candidate = candidatesToTry[i];
    const retriesForCandidate = i === 0 ? maxTransientRetries : Math.min(1, maxTransientRetries);
    try {
      usedModel = candidate;
      result = await callWithTransientRetries(candidate, contents, retriesForCandidate);
      lastAttemptErr = null;
      break;
    } catch (err) {
      lastAttemptErr = err;
      if (deadlineAt && deadlineAt - Date.now() <= 2000) {
        break;
      }
    }
  }

  if (lastAttemptErr) {
    throw lastAttemptErr;
  }

  const rawText = typeof result === 'string' ? result : result?.text || '';
  const tokenUsage = typeof result === 'object' ? result?.usageMetadata || null : null;

  try {
    return {
      data: JSON.parse(stripJsonFences(rawText)),
      modelUsed: usedModel,
      repaired: false,
      tokenUsage,
    };
  } catch {
    const repairPrompt = `Repair the formatting of this malformed JSON so it strictly matches the JSON schema.
CRITICAL RULE: Do NOT add any new facts, claims, or evidence IDs that were not already present in the original text. Fix syntax/braces/quotes only.

Malformed output:
${rawText}`;
    const repairResult = await callWithTransientRetries(usedModel, repairPrompt, 0);
    const repairText = typeof repairResult === 'string' ? repairResult : repairResult?.text || '';
    const parsed = JSON.parse(stripJsonFences(repairText));

    // Ensure repair did not hallucinate brand-new evidence IDs outside frozen evidence packet
    if (allowedEvidenceIds && Array.isArray(parsed?.claims)) {
      for (const claim of parsed.claims) {
        if (Array.isArray(claim.evidenceIds)) {
          claim.evidenceIds = claim.evidenceIds.filter((id) => allowedEvidenceIds.has(String(id)));
        }
      }
    }

    return {
      data: parsed,
      modelUsed: usedModel,
      repaired: true,
      tokenUsage: (typeof repairResult === 'object' ? repairResult?.usageMetadata : null) || tokenUsage,
    };
  }
}
