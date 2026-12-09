function round(n, digits = 2) {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function pctReturn(closes, lookback) {
  if (!closes || closes.length <= lookback) return null;
  const start = closes[closes.length - 1 - lookback];
  const end = closes[closes.length - 1];
  if (!start || start <= 0) return null;
  return round(((end - start) / start) * 100, 2);
}

function sma(closes, window) {
  if (!closes || closes.length < window) return null;
  const slice = closes.slice(-window);
  return round(slice.reduce((a, b) => a + b, 0) / window, 2);
}

function wilderRsi(closes, period = 14) {
  if (!closes || closes.length <= period) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 2);
}

function annualizedVolatility(closes, lookback) {
  if (!closes || closes.length <= lookback) return null;
  const slice = closes.slice(-(lookback + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i - 1] > 0) {
      rets.push((slice[i] - slice[i - 1]) / slice[i - 1]);
    }
  }
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (rets.length - 1);
  return round(Math.sqrt(variance) * Math.sqrt(252) * 100, 2);
}

function maxDrawdown(closes) {
  if (!closes || closes.length < 2) return null;
  let peak = closes[0];
  let worst = 0;
  for (const c of closes) {
    if (c > peak) peak = c;
    if (peak > 0) {
      const dd = ((c - peak) / peak) * 100;
      if (dd < worst) worst = dd;
    }
  }
  return round(worst, 2);
}

function betaAgainstBenchmark(stockBars, benchBars) {
  if (!stockBars?.length || !benchBars?.length) return null;
  const benchMap = new Map(benchBars.map((b) => [b.date, Number(b.close)]));
  const aligned = [];
  for (const s of stockBars) {
    const bc = benchMap.get(s.date);
    if (bc > 0 && Number(s.close) > 0) {
      aligned.push([Number(s.close), bc]);
    }
  }
  if (aligned.length < 10) return null;
  const sr = [];
  const br = [];
  for (let i = 1; i < aligned.length; i++) {
    sr.push((aligned[i][0] - aligned[i - 1][0]) / aligned[i - 1][0]);
    br.push((aligned[i][1] - aligned[i - 1][1]) / aligned[i - 1][1]);
  }
  const sMean = sr.reduce((a, b) => a + b, 0) / sr.length;
  const bMean = br.reduce((a, b) => a + b, 0) / br.length;
  let cov = 0;
  let bVar = 0;
  for (let i = 0; i < sr.length; i++) {
    cov += (sr[i] - sMean) * (br[i] - bMean);
    bVar += (br[i] - bMean) ** 2;
  }
  if (bVar === 0) return null;
  return round(cov / bVar, 2);
}

export function computeQuantAnalyticsFallback(payload) {
  const symbol = payload?.symbol || 'UNKNOWN';
  const stockBars = (payload?.stock_bars || []).filter((b) => Number.isFinite(Number(b.close)) && Number(b.close) > 0);
  const benchBars = (payload?.benchmark_bars || []).filter((b) => Number.isFinite(Number(b.close)) && Number(b.close) > 0);

  const closes = stockBars.map((b) => Number(b.close));
  const benchCloses = benchBars.map((b) => Number(b.close));
  const lastClose = closes.length ? closes[closes.length - 1] : null;

  const ret5d = pctReturn(closes, 5);
  const ret20d = pctReturn(closes, 20);
  const ret60d = pctReturn(closes, 60);
  const bench20d = pctReturn(benchCloses, 20);
  const excess20d = ret20d !== null && bench20d !== null ? round(ret20d - bench20d, 2) : null;

  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const rsi14 = wilderRsi(closes, 14);
  const vol20 = annualizedVolatility(closes, 20);
  const vol60 = annualizedVolatility(closes, 60);
  const mdd = maxDrawdown(closes);
  const beta = betaAgainstBenchmark(stockBars, benchBars);

  const metrics = {
    lastClose: round(lastClose, 2),
    returnsPct: { '5d': ret5d, '20d': ret20d, '60d': ret60d },
    benchmarkReturnsPct: { '20d': bench20d },
    excessReturnVsNifty20dPct: excess20d,
    sma20,
    sma50,
    rsi14,
    annualizedVolatility20dPct: vol20,
    annualizedVolatility60dPct: vol60,
    maxDrawdownPct: mdd,
    betaVsNifty50: beta,
  };

  const parts = [];
  if (lastClose !== null) parts.push(`${symbol} last daily close ₹${lastClose.toFixed(2)}`);
  if (ret20d !== null) parts.push(`20D return ${ret20d >= 0 ? '+' : ''}${ret20d}%`);
  if (sma20 !== null) parts.push(`SMA-20 ₹${sma20}`);
  if (rsi14 !== null) parts.push(`RSI-14 ${rsi14}`);
  if (vol20 !== null) parts.push(`20D annualized volatility ${vol20}%`);
  if (beta !== null) parts.push(`NIFTY 50 beta ${beta}`);

  return {
    symbol,
    observationCount: stockBars.length,
    metrics,
    plainLanguageSummary: parts.length ? `${parts.join('; ')}.` : `Limited historical window (${stockBars.length} bars) for ${symbol}.`,
    engine: 'js-quant-fallback',
  };
}
