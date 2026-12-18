const modelCooldowns = new Map();
const COOLDOWN_TTL_MS = 5 * 60 * 1000;
const LIVE_BACKUP_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];

export function getModelTimeoutMs(defaultMs = process.env.VERCEL ? 13000 : 35000) {
  const raw = Number.parseInt(process.env.MODEL_TIMEOUT_MS || '', 10);
  if (Number.isFinite(raw) && raw >= 100 && raw <= 120000) {
    return raw;
  }
  return defaultMs;
}

export function isTransientModelError(err) {
  const msg = String(err?.message || err || '');
  return /503|502|504|500|429|408|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout|ECONNRESET|ECONNABORTED|ETIMEDOUT|socket hang up|fetch failed|empty response|returned empty/i.test(msg);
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
      const capMs = process.env.VERCEL ? 2400 : 6500;
      const minMs = process.env.VERCEL ? 350 : 700;
      return Math.min(capMs, Math.max(minMs, ms));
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
  const controller = new AbortController();
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Timeout after ${timeoutMs}ms during ${label}`);
      controller.abort(err);
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([promiseFactory(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function stripJsonFences(rawText) {
  let s = String(rawText || '')
    .replace(/<(?:think|reasoning)>[\s\S]*?<\/(?:think|reasoning)>/gi, '')
    .trim();

  // Strip unclosed leading <think> or <reasoning> before the JSON payload
  if (/^<(?:think|reasoning)>/i.test(s) && !/<\/(?:think|reasoning)>/i.test(s)) {
    const firstObj = s.indexOf('{');
    const firstArr = s.indexOf('[');
    const startIdx =
      firstObj !== -1 && firstArr !== -1
        ? Math.min(firstObj, firstArr)
        : firstObj !== -1
          ? firstObj
          : firstArr;
    if (startIdx > 0) {
      s = s.slice(startIdx).trim();
    }
  }

  const fenceMatch = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    s = fenceMatch[1].trim();
  }

  return s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function removeTrailingCommas(jsonStr) {
  return String(jsonStr || '').replace(/,\s*([}\]])/g, '$1');
}

function extractBalancedJsonSlice(text) {
  const objIdx = text.indexOf('{');
  const arrIdx = text.indexOf('[');
  let start = -1;
  if (objIdx !== -1 && arrIdx !== -1) start = Math.min(objIdx, arrIdx);
  else start = objIdx !== -1 ? objIdx : arrIdx;
  if (start === -1) return null;

  const openChar = text[start];
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function parseRobustJson(rawText) {
  const cleaned = stripJsonFences(rawText);
  if (!cleaned) {
    throw new Error('Model returned empty response before JSON.');
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    // Try trailing-comma repair first
  }

  const noTrailing = removeTrailingCommas(cleaned);
  try {
    return JSON.parse(noTrailing);
  } catch {
    // Fall through to balanced slice extraction
  }

  const balanced = extractBalancedJsonSlice(cleaned);
  if (balanced) {
    try {
      return JSON.parse(balanced);
    } catch {
      try {
        return JSON.parse(removeTrailingCommas(balanced));
      } catch {
        // Fall through
      }
    }
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = cleaned.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(slice);
    } catch {
      return JSON.parse(removeTrailingCommas(slice));
    }
  }

  throw new Error('Model output did not contain valid JSON.');
}

function sanitizeRepairedEvidenceIds(parsed, allowedEvidenceIds) {
  if (allowedEvidenceIds && Array.isArray(parsed?.claims)) {
    for (const claim of parsed.claims) {
      if (Array.isArray(claim.evidenceIds)) {
        claim.evidenceIds = claim.evidenceIds.filter((id) => allowedEvidenceIds.has(String(id)));
      }
    }
  }
  return parsed;
}

/**
 * Executes an LLM structured-JSON call with bounded retries, fallback model, 1x strict JSON repair
 * that never introduces new evidence IDs, and optional cross-provider failover.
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
  maxTransientRetries = process.env.VERCEL ? 1 : 2,
  retryDelayBaseMs = process.env.VERCEL ? 400 : 850,
  allowedEvidenceIds = null,
  crossProviderFallbackFn = null,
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
    const res = await withTimeout(
      (abortSignal) =>
        invokeModelFn({
          modelName,
          contents: promptContents,
          systemInstruction,
          schema,
          thinkingLevel,
          abortSignal,
        }),
      effectiveTimeout(),
      `model ${modelName}`
    );
    const txt = typeof res === 'string' ? res : res?.text || '';
    if (!String(txt).trim()) {
      throw new Error(`Model ${modelName} returned empty response.`);
    }
    return res;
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
        const errMsg = String(err?.message || err || '');
        const isTimedOut = /timeout after|aborted|ETIMEDOUT|ECONNABORTED/i.test(errMsg);
        // On Vercel serverless, skip retrying the exact same timed-out model; rotate straight to fallback/NVIDIA NIM
        if (attempt < retries && isTransientModelError(err) && !(process.env.VERCEL && isTimedOut)) {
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
  let usedIdx = 0;

  for (let i = 0; i < candidatesToTry.length; i++) {
    const candidate = candidatesToTry[i];
    const retriesForCandidate = i === 0 ? maxTransientRetries : Math.min(1, maxTransientRetries);
    try {
      usedModel = candidate;
      usedIdx = i;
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

  const tryCrossProvider = async (errCause) => {
    if (typeof crossProviderFallbackFn !== 'function') {
      throw errCause;
    }
    if (deadlineAt && deadlineAt - Date.now() <= 2500) {
      throw errCause;
    }
    const crossRes = await crossProviderFallbackFn({
      error: errCause,
      contents,
      systemInstruction,
      schema,
      allowedEvidenceIds,
    });
    if (crossRes && crossRes.data && typeof crossRes.data === 'object') {
      return {
        data: crossRes.data,
        modelUsed: crossRes.modelUsed || 'nvidia_nim',
        provider: crossRes.provider || 'nvidia_nim',
        repaired: Boolean(crossRes.repaired),
        tokenUsage: crossRes.tokenUsage || crossRes.usage || null,
      };
    }
    const crossText = typeof crossRes === 'string' ? crossRes : crossRes?.text || '';
    const parsedCross = sanitizeRepairedEvidenceIds(parseRobustJson(crossText), allowedEvidenceIds);
    return {
      data: parsedCross,
      modelUsed: crossRes?.modelUsed || 'nvidia_nim',
      provider: crossRes?.provider || 'nvidia_nim',
      repaired: Boolean(crossRes?.repaired),
      tokenUsage: crossRes?.tokenUsage || crossRes?.usageMetadata || null,
    };
  };

  if (lastAttemptErr) {
    return tryCrossProvider(lastAttemptErr);
  }

  const rawText = typeof result === 'string' ? result : result?.text || '';
  const tokenUsage = typeof result === 'object' ? result?.usageMetadata || null : null;

  try {
    return {
      data: parseRobustJson(rawText),
      modelUsed: usedModel,
      repaired: false,
      tokenUsage,
    };
  } catch (parseErr) {
    const repairPrompt = `Repair the formatting of this malformed JSON so it strictly matches the JSON schema.
CRITICAL RULE: Do NOT add any new facts, claims, or evidence IDs that were not already present in the original text. Fix syntax/braces/quotes only.

Malformed output:
${rawText}`;
    try {
      const repairResult = await callWithTransientRetries(usedModel, repairPrompt, 0);
      const repairText = typeof repairResult === 'string' ? repairResult : repairResult?.text || '';
      const parsed = sanitizeRepairedEvidenceIds(parseRobustJson(repairText), allowedEvidenceIds);

      return {
        data: parsed,
        modelUsed: usedModel,
        repaired: true,
        tokenUsage: (typeof repairResult === 'object' ? repairResult?.usageMetadata : null) || tokenUsage,
      };
    } catch (repairErr) {
      // If repair on primary failed, rotate through remaining Gemini candidates before giving up
      let fallbackErr = repairErr || parseErr;
      for (let j = usedIdx + 1; j < candidatesToTry.length; j++) {
        if (deadlineAt && deadlineAt - Date.now() <= 2500) break;
        const altModel = candidatesToTry[j];
        try {
          const altResult = await callWithTransientRetries(altModel, contents, 0);
          const altText = typeof altResult === 'string' ? altResult : altResult?.text || '';
          const parsedAlt = sanitizeRepairedEvidenceIds(parseRobustJson(altText), allowedEvidenceIds);
          return {
            data: parsedAlt,
            modelUsed: altModel,
            repaired: false,
            tokenUsage: (typeof altResult === 'object' ? altResult?.usageMetadata : null) || tokenUsage,
          };
        } catch (altErr) {
          fallbackErr = altErr;
        }
      }
      return tryCrossProvider(fallbackErr);
    }
  }
}
