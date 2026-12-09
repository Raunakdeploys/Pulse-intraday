export function getConfiguredConcurrency(defaultLimit = 3) {
  const raw = Number.parseInt(process.env.AGENT_CONCURRENCY || '', 10);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 10) {
    return raw;
  }
  return defaultLimit;
}

/**
 * Executes async tasks concurrently with a bounded ceiling while recording actual start/end timestamps.
 */
export async function runWithConcurrency(items, concurrencyLimit, workerFn, { staggerMs = 0 } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(list.length, concurrencyLimit || getConfiguredConcurrency()));

  const results = new Array(list.length);
  let nextIndex = 0;

  async function worker(workerIdx) {
    if (staggerMs > 0 && workerIdx > 0) {
      await new Promise((r) => setTimeout(r, staggerMs * workerIdx));
    }
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= list.length) break;

      const startedAt = new Date().toISOString();
      const startMs = Date.now();
      const output = await workerFn(list[currentIndex], currentIndex);
      const completedAt = new Date().toISOString();
      const latencyMs = Date.now() - startMs;

      results[currentIndex] = {
        ...output,
        timing: {
          startedAt,
          completedAt,
          latencyMs,
        },
      };
    }
  }

  const workers = Array.from({ length: limit }, (_, idx) => worker(idx));
  await Promise.all(workers);
  return results;
}
