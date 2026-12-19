const modelCooldowns = new Map();
const COOLDOWN_TTL_MS = 5 * 60 * 1000;
const OVERLOAD_COOLDOWN_TTL_MS = 45 * 1000;
const LIVE_BACKUP_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium'];

export function getModelTimeoutMs(defaultMs = process.env.VERCEL ? 16000 : 30000) {
  const raw = Number.parseInt(process.env.MODEL_TIMEOUT_MS || '', 10);
  if (Number.isFinite(raw) && raw >= 100 && raw <= 120000) {
    return raw;
  }
  return defaultMs;
}

export function isOverloadOrUnavailableError(err) {
  const msg = String(err?.message || err || '');
  return /503|500|UNAVAILABLE|high demand|overloaded|ECONNRESET|ETIMEDOUT|fetch failed|Timeout after|Empty model response|blocked candidate|INVALID_ARGUMENT|thinking_level|thinkingConfig|response_format|unsupported.*parameter/i.test(msg);
}

export function isTransientModelError(err) {
  const msg = String(err?.message || err || '');
  return /503|500|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout|ECONNRESET|ETIMEDOUT|fetch failed|Empty model response|blocked candidate/i.test(msg);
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
  if (/GenerateRequestsPerDay|PerDayPerProject|RequestsPerDay|requests?\s+per\s+day|per\s+day\s+on\s+free\s+tier|per\s+day\s+limit|daily\s+limit|daily\s+quota|\bRPD\b|limit:\s*0\b/i.test(msg)) {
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
      return Math.min(4500, Math.max(250, ms));
    }
  }
  return null;
}

function getCooldownEntry(modelName) {
  const entry = modelCooldowns.get(modelName);
  if (!entry) return null;
  const until = typeof entry === 'number' ? entry : entry.until;
  if (!until || Date.now() >= until) {
    modelCooldowns.delete(modelName);
    return null;
  }
  return typeof entry === 'number' ? { until: entry, reason: 'hard' } : entry;
}

export function isModelOnCooldown(modelName) {
  return Boolean(getCooldownEntry(modelName));
}

export function markModelCooldown(modelName, ttlMs = COOLDOWN_TTL_MS, reason = 'hard') {
  modelCooldowns.set(modelName, { until: Date.now() + ttlMs, reason });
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

function parseJsonSafely(rawText) {
  const cleaned = stripJsonFences(rawText);
  if (!cleaned) {
    throw new Error('Model returned an empty response body.');
  }
  try {
    return JSON.parse(cleaned);
  } catch (directErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw directErr;
  }
}

/**
 * Executes an LLM structured-JSON call with bounded retries, fast 503 failover,
 * overload cooldown protection, and 1x strict JSON repair that never introduces new evidence IDs.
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
  retryDelayBaseMs = 700,
  allowedEvidenceIds = null,
}) {
  const effectiveTimeout = (hasUntriedFallback = false, modelName = '') => {
    const isSlowProneBackup =
      (String(modelName || '').includes('gemini-4') || String(modelName || '').includes('gemini-helium')) &&
      hasUntriedFallback;
    if (!deadlineAt) {
      if (isSlowProneBackup) return Math.min(timeoutMs, 7500);
      if (hasUntriedFallback) return Math.min(timeoutMs, useQuotaCooldown ? 10500 : 18000);
      return timeoutMs;
    }
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1200) {
      throw new Error('Serverless execution time budget exhausted before model call completed.');
    }
    if (hasUntriedFallback && remaining > 4500) {
      // Reserve enough serverless budget so healthy fast fallback models always run cleanly if Candidate 0 stalls
      const cap = isSlowProneBackup ? 6500 : 9500;
      return Math.min(timeoutMs, cap, Math.max(3000, Math.floor(remaining * 0.5)));
    }
    return Math.min(timeoutMs, remaining);
  };

  const callOnce = async (modelName, promptContents, hasUntriedFallback = false) => {
    return withTimeout(
      () =>
        invokeModelFn({
          modelName,
          contents: promptContents,
          systemInstruction,
          schema,
          thinkingLevel,
        }),
      effectiveTimeout(hasUntriedFallback, modelName),
      `model ${modelName}`
    );
  };

  const baseCandidates = [primaryModel, fallbackModel].filter(Boolean);
  const rawCandidates = useQuotaCooldown
    ? [...baseCandidates, ...LIVE_BACKUP_MODELS]
    : baseCandidates;
  const uniqueCandidates = Array.from(new Set(rawCandidates));

  const callWithTransientRetries = async (modelName, promptContents, retries, hasUntriedFallback = false) => {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await callOnce(modelName, promptContents, hasUntriedFallback);
        const textVal = typeof res === 'string' ? res : res?.text || '';
        if (!stripJsonFences(textVal)) {
          throw new Error(`Empty model response returned by ${modelName}`);
        }
        return res;
      } catch (err) {
        lastErr = err;
        const errMsg = String(err?.message || err || '');
        if (useQuotaCooldown && isNonRetryableQuotaOrMissingError(err)) {
          markModelCooldown(modelName, COOLDOWN_TTL_MS, 'hard');
          throw err;
        }

        const overloaded = isOverloadOrUnavailableError(err);
        const isTimeoutErr = /Timeout after/i.test(errMsg);
        const isUnavailable503 = /503|UNAVAILABLE|high demand|overloaded/i.test(errMsg);
        if (overloaded && hasUntriedFallback) {
          // On live calls (or timeout/503), fail over immediately to a healthy sibling instead of stalling twice
          const failFastNow = (useQuotaCooldown && (isTimeoutErr || isUnavailable503)) || attempt >= 1 || retries === 0;
          if (failFastNow) {
            if (useQuotaCooldown) {
              const hasOtherHealthyModel = uniqueCandidates.some((m) => {
                if (m === modelName) return false;
                const entry = getCooldownEntry(m);
                return !entry || entry.reason !== 'hard';
              });
              if (hasOtherHealthyModel) {
                markModelCooldown(modelName, isTimeoutErr ? 20000 : OVERLOAD_COOLDOWN_TTL_MS, 'overload');
              }
            }
            throw err;
          }
        }

        if (attempt < retries && isTransientModelError(err)) {
          const hintedMs = extractRetryDelayMs(err);
          const jitter = Math.floor(Math.random() * 180);
          let delayMs = hintedMs ?? retryDelayBaseMs * Math.pow(2, attempt) + jitter;
          if (overloaded && hasUntriedFallback) {
            delayMs = Math.min(delayMs, 350);
          } else if (hasUntriedFallback) {
            delayMs = Math.min(delayMs, 1500);
          }
          if (deadlineAt) {
            const remaining = deadlineAt - Date.now();
            const reserveNeeded = hasUntriedFallback ? 3000 : 1800;
            if (remaining < delayMs + reserveNeeded) {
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

  let candidatesToTry = uniqueCandidates;
  if (useQuotaCooldown) {
    const activeCandidates = uniqueCandidates.filter((m) => !isModelOnCooldown(m));
    if (activeCandidates.length > 0) {
      candidatesToTry = activeCandidates;
    } else {
      // If all models are on cooldown, prefer overload-cooled models BEFORE hard 404/429-RPD-cooled models
      const overloadOnly = uniqueCandidates.filter((m) => getCooldownEntry(m)?.reason !== 'hard');
      candidatesToTry = overloadOnly.length > 0 ? overloadOnly : uniqueCandidates;
    }
  }

  let usedModel = candidatesToTry[0];
  let result;
  let lastAttemptErr = null;
  let lastTransientErr = null;
  const recoverableCandidates = [];

  for (let i = 0; i < candidatesToTry.length; i++) {
    const candidate = candidatesToTry[i];
    const hasNonHardSibling = candidatesToTry.some(
      (m) => m !== candidate && (!useQuotaCooldown || getCooldownEntry(m)?.reason !== 'hard')
    );
    if (useQuotaCooldown && getCooldownEntry(candidate)?.reason === 'hard' && hasNonHardSibling) {
      continue;
    }
    const hasUntriedFallback = candidatesToTry.slice(i + 1).some(
      (m) => !useQuotaCooldown || getCooldownEntry(m)?.reason !== 'hard'
    );
    const retriesForCandidate =
      !hasUntriedFallback ? Math.max(maxTransientRetries, 4) : i === 0 ? maxTransientRetries : Math.min(1, maxTransientRetries);
    try {
      usedModel = candidate;
      result = await callWithTransientRetries(candidate, contents, retriesForCandidate, hasUntriedFallback);
      lastAttemptErr = null;
      break;
    } catch (err) {
      const isHardFail = isNonRetryableQuotaOrMissingError(err);
      if (!isHardFail) {
        lastTransientErr = err;
        recoverableCandidates.push(candidate);
      }
      // Preserve transient 503 context if a hard-exhausted fallback failed after it
      lastAttemptErr = isHardFail && lastTransientErr ? lastTransientErr : err;

      // On 503/overload from candidate, mark brief overload cooldown ONLY if another non-hard model exists
      if (useQuotaCooldown && isOverloadOrUnavailableError(err)) {
        const hasAlternate = candidatesToTry.some(
          (m) => m !== candidate && getCooldownEntry(m)?.reason !== 'hard'
        );
        if (hasAlternate) {
          markModelCooldown(candidate, OVERLOAD_COOLDOWN_TTL_MS, 'overload');
        }
      }
      if (deadlineAt && deadlineAt - Date.now() <= 1200) {
        break;
      }
    }
  }

  // If the first transient candidate cut retries short to try a fallback, and that fallback turned out
  // to be permanently/daily-exhausted (404 / 429 per-day), retry the surviving transient model patiently!
  if (lastAttemptErr && recoverableCandidates.length > 0 && (!deadlineAt || deadlineAt - Date.now() > 3500)) {
    const survivor = recoverableCandidates[0];
    const isTestFast = retryDelayBaseMs < 200;
    const extraRetries = isTestFast ? Math.max(1, maxTransientRetries) : deadlineAt ? 1 : 2;
    for (let extra = 0; extra < extraRetries; extra++) {
      if (deadlineAt && deadlineAt - Date.now() <= 2000) break;
      const waitMs = isTestFast ? retryDelayBaseMs : Math.min(2500, retryDelayBaseMs * Math.pow(1.45, extra + 1));
      await new Promise((r) => setTimeout(r, waitMs));
      try {
        usedModel = survivor;
        result = await callOnce(survivor, contents, false);
        const textVal = typeof result === 'string' ? result : result?.text || '';
        if (!stripJsonFences(textVal)) {
          throw new Error(`Empty model response returned by ${survivor}`);
        }
        lastAttemptErr = null;
        break;
      } catch (retryErr) {
        lastAttemptErr = retryErr;
        if (isNonRetryableQuotaOrMissingError(retryErr)) {
          if (useQuotaCooldown) markModelCooldown(survivor, COOLDOWN_TTL_MS, 'hard');
          break;
        }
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
      data: parseJsonSafely(rawText),
      modelUsed: usedModel,
      repaired: false,
      tokenUsage,
    };
  } catch (parseErr) {
    const repairPrompt = `Repair the formatting of this malformed JSON so it strictly matches the JSON schema.
CRITICAL RULE: Do NOT add any new facts, claims, or evidence IDs that were not already present in the original text. Fix syntax/braces/quotes only.

Malformed output:
${rawText}`;
    let repairedModel = usedModel;
    try {
      const repairResult = await callWithTransientRetries(usedModel, repairPrompt, 0, false);
      const repairText = typeof repairResult === 'string' ? repairResult : repairResult?.text || '';
      const parsed = parseJsonSafely(repairText);

      if (allowedEvidenceIds && Array.isArray(parsed?.claims)) {
        for (const claim of parsed.claims) {
          if (Array.isArray(claim.evidenceIds)) {
            claim.evidenceIds = claim.evidenceIds.filter((id) => allowedEvidenceIds.has(String(id)));
          }
        }
      }

      return {
        data: parsed,
        modelUsed: repairedModel,
        repaired: true,
        tokenUsage: (typeof repairResult === 'object' ? repairResult?.usageMetadata : null) || tokenUsage,
      };
    } catch (repairErr) {
      // Last-chance clean retry on alternate fallback candidate if available and budget permits
      const altModel = candidatesToTry.find((m) => m !== usedModel && getCooldownEntry(m)?.reason !== 'hard');
      if (altModel && (!deadlineAt || deadlineAt - Date.now() > 3000)) {
        const altRes = await callWithTransientRetries(altModel, contents, 0, false);
        const altText = typeof altRes === 'string' ? altRes : altRes?.text || '';
        const parsedAlt = parseJsonSafely(altText);
        if (allowedEvidenceIds && Array.isArray(parsedAlt?.claims)) {
          for (const claim of parsedAlt.claims) {
            if (Array.isArray(claim.evidenceIds)) {
              claim.evidenceIds = claim.evidenceIds.filter((id) => allowedEvidenceIds.has(String(id)));
            }
          }
        }
        return {
          data: parsedAlt,
          modelUsed: altModel,
          repaired: false,
          tokenUsage: (typeof altRes === 'object' ? altRes?.usageMetadata : null) || tokenUsage,
        };
      }
      throw repairErr || parseErr;
    }
  }
}
