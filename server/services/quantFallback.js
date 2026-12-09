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
  if (avgLoss === 0) return avgGain > 0 ? 100 : 50;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 2);
}

function volatilityStats(closes, lookback) {
  if (!closes || closes.length <= lookback) return { annualizedPct: null, dailyVol: null };
  const slice = closes.slice(-(lookback + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i - 1] > 0) {
      rets.push((slice[i] - slice[i - 1]) / slice[i - 1]);
    }
  }
  if (rets.length < Math.min(lookback, 10)) return { annualizedPct: null, dailyVol: null };
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (rets.length - 1);
  const dailyVol = Math.sqrt(variance);
  return {
    annualizedPct: round(dailyVol * Math.sqrt(252) * 100, 2),
    dailyVol: round(dailyVol, 6),
  };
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
  if (aligned.length < 20) return null;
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
  if (bVar <= 1e-12) return null;
  return round(cov / bVar, 3);
}

function computeEmaSeries(closes, period = 20) {
  if (!closes || closes.length < period) return [];
  const k = 2 / (period + 1);
  let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const series = Array(period - 1).fill(null);
  series.push(round(ema, 2));
  for (let i = period; i < closes.length; i++) {
    ema = (closes[i] - ema) * k + ema;
    series.push(round(ema, 2));
  }
  return series;
}

function computeMacd(closes, fast = 12, slow = 26, signal = 9) {
  if (!closes || closes.length < slow + signal) return null;
  const kf = 2 / (fast + 1);
  const ks = 2 / (slow + 1);
  let ef = closes.slice(0, fast).reduce((a, b) => a + b, 0) / fast;
  let es = closes.slice(0, slow).reduce((a, b) => a + b, 0) / slow;
  const macdVals = [];
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    if (i > fast - 1) ef = (c - ef) * kf + ef;
    if (i > slow - 1) es = (c - es) * ks + es;
    if (i >= slow - 1) macdVals.push(ef - es);
  }
  if (macdVals.length < signal) return null;
  const ksig = 2 / (signal + 1);
  let sigVal = macdVals.slice(0, signal).reduce((a, b) => a + b, 0) / signal;
  for (let i = signal; i < macdVals.length; i++) {
    sigVal = (macdVals[i] - sigVal) * ksig + sigVal;
  }
  const macdLine = macdVals[macdVals.length - 1];
  const hist = macdLine - sigVal;
  const trend =
    hist > 0 && macdLine > 0
      ? 'bullish'
      : hist < 0 && macdLine < 0
        ? 'bearish'
        : hist > 0
          ? 'bullish_crossover'
          : hist < 0
            ? 'bearish_crossover'
            : 'neutral';
  return {
    macdLine: round(macdLine, 2),
    signalLine: round(sigVal, 2),
    histogram: round(hist, 2),
    trend,
  };
}

function computeVarCvar(closes, confidence = 0.95) {
  if (!closes || closes.length < 21) return { var95: null, cvar95: null, count: 0 };
  const rets = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0) rets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  }
  if (rets.length < 20) return { var95: null, cvar95: null, count: rets.length };
  rets.sort((a, b) => a - b);
  const tailIdx = Math.max(0, Math.min(rets.length - 1, Math.floor((1 - confidence) * rets.length)));
  const varVal = rets[tailIdx];
  const tailSlice = rets.slice(0, tailIdx + 1);
  const cvarVal = tailSlice.reduce((a, b) => a + b, 0) / tailSlice.length;
  return {
    var95: round(Math.abs(varVal) * 100, 2),
    cvar95: round(Math.abs(cvarVal) * 100, 2),
    count: rets.length,
  };
}

export function computeQuantAnalyticsFallback(payload) {
  const computedAt = new Date().toISOString();
  const symbol = String(payload?.symbol || 'UNKNOWN').toUpperCase();
  const stockByDate = new Map();
  for (const b of payload?.stock_bars || []) {
    const close = Number(b?.close);
    if (b?.date && Number.isFinite(close) && close > 0) {
      stockByDate.set(b.date, {
        date: b.date,
        open: Number(b.open) || close,
        high: Number(b.high) || close,
        low: Number(b.low) || close,
        close,
        volume: Number(b.volume) || 0,
      });
    }
  }
  const stockBars = Array.from(stockByDate.keys())
    .sort()
    .map((k) => stockByDate.get(k));

  const benchByDate = new Map();
  for (const b of payload?.benchmark_bars || []) {
    const close = Number(b?.close);
    if (b?.date && Number.isFinite(close) && close > 0) {
      benchByDate.set(b.date, { date: b.date, close });
    }
  }
  const benchBars = Array.from(benchByDate.keys())
    .sort()
    .map((k) => benchByDate.get(k));

  const closes = stockBars.map((b) => b.close);
  const volumes = stockBars.map((b) => b.volume);
  const benchCloses = benchBars.map((b) => b.close);
  const n = stockBars.length;
  const lastClose = n ? closes[n - 1] : null;
  const latestDate = n ? stockBars[n - 1].date : null;

  const ret1d = pctReturn(closes, 1);
  const ret5d = pctReturn(closes, 5);
  const ret20d = pctReturn(closes, 20);
  const ret60d = pctReturn(closes, 60);

  const alignedDates = stockBars.filter((b) => benchByDate.has(b.date)).map((b) => b.date);
  let alignedStock20 = null;
  let alignedBench20 = null;
  let excess20d = null;
  if (alignedDates.length >= 21) {
    const sStart = stockByDate.get(alignedDates[alignedDates.length - 21]).close;
    const sEnd = stockByDate.get(alignedDates[alignedDates.length - 1]).close;
    const bStart = benchByDate.get(alignedDates[alignedDates.length - 21]).close;
    const bEnd = benchByDate.get(alignedDates[alignedDates.length - 1]).close;
    alignedStock20 = round(((sEnd - sStart) / sStart) * 100, 2);
    alignedBench20 = round(((bEnd - bStart) / bStart) * 100, 2);
    excess20d = round(alignedStock20 - alignedBench20, 2);
  } else {
    alignedBench20 = pctReturn(benchCloses, 20);
    if (ret20d !== null && alignedBench20 !== null) {
      excess20d = round(ret20d - alignedBench20, 2);
    }
  }

  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const ema20Series = computeEmaSeries(closes, 20);
  const ema20Val = ema20Series.length ? ema20Series[ema20Series.length - 1] : null;
  const macdVal = computeMacd(closes);
  const { var95, cvar95, count: retCount } = computeVarCvar(closes, 0.95);
  const rsi14 = wilderRsi(closes, 14);
  const volStats20 = volatilityStats(closes, 20);
  const volStats60 = volatilityStats(closes, 60);
  const mdd = maxDrawdown(closes);
  const beta = betaAgainstBenchmark(stockBars, benchBars);

  let supportResistance = null;
  if (n >= 5) {
    const recent20 = stockBars.slice(-20);
    const recent60 = stockBars.slice(-60);
    const lastB = stockBars[n - 1];
    const pivot = round((lastB.high + lastB.low + lastB.close) / 3, 2);
    supportResistance = {
      support20d: round(Math.min(...recent20.map((b) => b.low)), 2),
      resistance20d: round(Math.max(...recent20.map((b) => b.high)), 2),
      support60d: round(Math.min(...recent60.map((b) => b.low)), 2),
      resistance60d: round(Math.max(...recent60.map((b) => b.high)), 2),
      pivot,
      s1: round(2 * pivot - lastB.high, 2),
      r1: round(2 * pivot - lastB.low, 2),
      windowSessions: { shortTerm: recent20.length, mediumTerm: recent60.length },
      methodology: '20-session and 60-session rolling swing low/high extremes paired with classic floor-trader Pivot (H+L+C)/3 and S1/R1 levels.',
      confirmationRule: 'Require daily closing-price confirmation over 1-2 sessions rather than intraday wicks before declaring level breakdown/breakout.',
    };
  }

  const validVols = volumes.filter((v) => v > 0);
  let volumeVs20d = { value: null, sufficient: false, limitation: 'Insufficient non-zero volume history for 20D baseline.' };
  if (validVols.length >= 21 && volumes[volumes.length - 1] > 0) {
    const avg20 = volumes.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
    const ratio = avg20 > 0 ? round(volumes[volumes.length - 1] / avg20, 2) : null;
    volumeVs20d = {
      value: {
        latestVolume: Math.round(volumes[volumes.length - 1]),
        avg20dVolume: Math.round(avg20),
        ratio,
        anomalyFlag: ratio !== null && ratio >= 2.0,
      },
      sufficient: ratio !== null,
      limitation: null,
    };
  }

  const rollingByDate = new Map();
  for (let i = 0; i < stockBars.length; i++) {
    const s20 = i >= 19 ? round(closes.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20, 2) : null;
    const s50 = i >= 49 ? round(closes.slice(i - 49, i + 1).reduce((a, b) => a + b, 0) / 50, 2) : null;
    const e20 = i < ema20Series.length ? ema20Series[i] : null;
    rollingByDate.set(stockBars[i].date, { sma20: s20, sma50: s50, ema20: e20 });
  }

  const chartSeries = [];
  if (alignedDates.length > 0) {
    const s0 = stockByDate.get(alignedDates[0]).close;
    const b0 = benchByDate.get(alignedDates[0]).close;
    for (let i = 0; i < alignedDates.length; i++) {
      const d = alignedDates[i];
      const sb = stockByDate.get(d);
      const bb = benchByDate.get(d);
      const ma = rollingByDate.get(d) || {};
      const prevC = i > 0 ? stockByDate.get(alignedDates[i - 1]).close : null;
      chartSeries.push({
        date: d,
        high: sb.high,
        low: sb.low,
        close: sb.close,
        volume: Math.round(sb.volume),
        dailyChange: prevC ? round(sb.close - prevC, 2) : null,
        dailyReturnPct: prevC ? round(((sb.close - prevC) / prevC) * 100, 4) : null,
        sma20: ma.sma20 ?? null,
        sma50: ma.sma50 ?? null,
        ema20: ma.ema20 ?? null,
        benchmarkClose: bb.close,
        stockIndexed: round((sb.close / s0) * 100, 2),
        benchmarkIndexed: round((bb.close / b0) * 100, 2),
      });
    }
  } else {
    for (let i = 0; i < stockBars.length; i++) {
      const sb = stockBars[i];
      const ma = rollingByDate.get(sb.date) || {};
      const prevC = i > 0 ? stockBars[i - 1].close : null;
      chartSeries.push({
        date: sb.date,
        high: sb.high,
        low: sb.low,
        close: sb.close,
        volume: Math.round(sb.volume),
        dailyChange: prevC ? round(sb.close - prevC, 2) : null,
        dailyReturnPct: prevC ? round(((sb.close - prevC) / prevC) * 100, 4) : null,
        sma20: ma.sma20 ?? null,
        sma50: ma.sma50 ?? null,
        ema20: ma.ema20 ?? null,
        benchmarkClose: null,
        stockIndexed: closes[0] ? round((sb.close / closes[0]) * 100, 2) : 100,
        benchmarkIndexed: null,
      });
    }
  }

  const dataSufficient = n >= 15 && ret5d !== null;

  const metrics = {
    lastClose: round(lastClose, 2),
    returnsPct: { '1d': ret1d, '5d': ret5d, '20d': ret20d, '60d': ret60d },
    benchmarkReturnsPct: { '20d': alignedBench20 },
    excessReturnVsNifty20dPct: excess20d,
    sma20,
    sma50,
    ema20: ema20Val !== null ? { value: { ema: ema20Val, priceVsEmaPct: round((lastClose - ema20Val) / ema20Val, 4) }, sufficient: true, observations: 20 } : { value: null, sufficient: false, observations: n },
    macd: macdVal !== null ? { value: macdVal, sufficient: true, observations: n } : { value: null, sufficient: false, observations: n },
    varCvar: var95 !== null ? { value: { var95DailyPct: var95, cvar95DailyPct: cvar95 }, sufficient: true, observations: retCount } : { value: null, sufficient: false, observations: retCount },
    rsi14,
    annualizedVolatility20dPct: volStats20.annualizedPct,
    annualizedVolatility60dPct: volStats60.annualizedPct,
    maxDrawdownPct: mdd,
    betaVsNifty50: beta,
    // Full nested v2 structured entries for UI + skills compatibility
    return1d: { value: ret1d !== null ? round(ret1d / 100, 4) : null, sufficient: ret1d !== null, observations: n },
    return5d: { value: ret5d !== null ? round(ret5d / 100, 4) : null, sufficient: ret5d !== null, observations: n },
    return20d: { value: ret20d !== null ? round(ret20d / 100, 4) : null, sufficient: ret20d !== null, observations: n },
    return60d: { value: ret60d !== null ? round(ret60d / 100, 4) : null, sufficient: ret60d !== null, observations: n },
    volatility20d: {
      value: volStats20.annualizedPct !== null ? round(volStats20.annualizedPct / 100, 4) : null,
      sufficient: volStats20.annualizedPct !== null,
      observations: n,
    },
    volatility60d: {
      value: volStats60.annualizedPct !== null ? round(volStats60.annualizedPct / 100, 4) : null,
      sufficient: volStats60.annualizedPct !== null,
      observations: n,
    },
    volumeVs20d,
    maxDrawdown: {
      value: mdd !== null ? { drawdown: round(Math.abs(mdd) / 100, 4) } : null,
      sufficient: mdd !== null,
      observations: n,
    },
    benchmarkRelative20d: {
      value:
        excess20d !== null
          ? {
              stockReturn20d: alignedStock20 !== null ? round(alignedStock20 / 100, 4) : round((ret20d || 0) / 100, 4),
              benchmarkReturn20d: alignedBench20 !== null ? round(alignedBench20 / 100, 4) : null,
              excessReturn20d: round(excess20d / 100, 4),
            }
          : null,
      sufficient: excess20d !== null,
      observations: alignedDates.length,
    },
  };

  const parts = [];
  if (lastClose !== null) parts.push(`${symbol} last daily close ₹${lastClose.toFixed(2)}`);
  if (ret20d !== null) parts.push(`20D return ${ret20d >= 0 ? '+' : ''}${ret20d}%`);
  if (sma20 !== null) parts.push(`SMA-20 ₹${sma20}`);
  if (rsi14 !== null) parts.push(`RSI-14 ${rsi14}`);
  if (volStats20.annualizedPct !== null) parts.push(`20D annualized volatility ${volStats20.annualizedPct}%`);
  if (beta !== null) parts.push(`NIFTY 50 beta ${beta}`);

  return {
    symbol,
    computedAt,
    observationCount: n,
    alignedBenchmarkCount: alignedDates.length,
    dataSufficient,
    latestClose: round(lastClose, 2),
    latestDate,
    dailyVol20d: volStats20.dailyVol,
    supportResistance,
    metrics,
    corporateActionWarnings: [],
    chartSeries,
    plainLanguageSummary: parts.length ? `${parts.join('; ')}.` : `Limited historical window (${n} bars) for ${symbol}.`,
    engine: 'js-quant-fallback',
  };
}

const DEFAULT_RISK_POLICY = {
  virtualCapital: 1000000.0,
  maxSingleStockWeight: 0.2,
  maxSectorWeight: 0.35,
  maxTotalInvested: 0.8,
  maxPortfolioDrawdown: 0.12,
  riskBudgetPerPosition: 0.015,
  minForecastProbability: 0.52,
  stressSingleStockShock: -0.1,
  stressBroadMarketShock: -0.15,
};

/**
 * Pure JavaScript mirror of analytics/risk.py so Node-only serverless platforms (e.g., Vercel)
 * still enforce full deterministic risk caps and stress testing when python3 is absent.
 */
export function computeRiskFallback(payload) {
  const now = new Date().toISOString();
  const policy = { ...DEFAULT_RISK_POLICY, ...(payload?.policy || {}) };
  const virtualCapital = Number(policy.virtualCapital);
  const existingPositions = payload?.existing_positions || [];
  const candidate = payload?.candidate || {};
  const currentDrawdown = Number(payload?.current_drawdown || 0);

  const symbol = String(candidate.symbol || '').toUpperCase();
  const sector = String(candidate.sector || 'Equities');
  const price = candidate.price;
  const prob = candidate.probability_outperform;
  const stance = candidate.stance || 'neutral';
  const dailyVol = candidate.daily_vol;
  const staleBlocked = Boolean(candidate.stale_blocked);
  const runId = candidate.run_id || 'unknown';

  const retained = [];
  for (const pos of existingPositions) {
    const pSym = String(pos.symbol || '').toUpperCase();
    if (pSym === symbol) continue;
    const qty = Math.trunc(Number(pos.quantity) || 0);
    const currP = Number(pos.current_price ?? pos.entry_price ?? 0);
    if (qty > 0 && currP > 0) {
      const mv = round(qty * currP, 2);
      retained.push({
        instrument_id: pos.instrument_id || `inst_${pSym.toLowerCase()}`,
        symbol: pSym,
        sector: pos.sector || 'Equities',
        quantity: qty,
        entry_price: Number(pos.entry_price ?? currP),
        current_price: currP,
        market_value: mv,
        weight: round(mv / virtualCapital, 4),
        stop_or_exit_rule: pos.stop_or_exit_rule || 'Hard stop -6.0% from entry',
        rationale: pos.rationale || 'Retained existing paper allocation.',
        status: 'active',
        risk_flags: Array.isArray(pos.risk_flags) ? pos.risk_flags : [],
      });
    }
  }

  const retainedEquity = retained.reduce((acc, p) => acc + p.market_value, 0);
  const retainedCash = round(virtualCapital - retainedEquity, 2);

  const sectorExposure = {};
  for (const p of retained) {
    sectorExposure[p.sector] = (sectorExposure[p.sector] || 0) + p.weight;
  }

  const decisionReasons = [];
  const riskFlags = [];
  let allocationStatus = 'accepted';

  if (currentDrawdown >= policy.maxPortfolioDrawdown) {
    allocationStatus = 'rejected';
    riskFlags.push('DRAWDOWN_LIMIT_BREACHED');
    decisionReasons.push(
      `Portfolio drawdown ${(currentDrawdown * 100).toFixed(2)}% reached/exceeded max limit ${(policy.maxPortfolioDrawdown * 100).toFixed(1)}%. New risk halted.`
    );
  } else if (staleBlocked) {
    allocationStatus = 'rejected';
    riskFlags.push('STALE_MARKET_DATA');
    decisionReasons.push('Market quote is stale and unacknowledged; allocation refused.');
  } else if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    allocationStatus = 'rejected';
    riskFlags.push('INVALID_PRICE');
    decisionReasons.push('Missing or non-positive market price; deterministic sizing impossible.');
  } else if (stance === 'insufficient_evidence' || prob === null || prob === undefined) {
    allocationStatus = 'rejected';
    riskFlags.push('INSUFFICIENT_EVIDENCE');
    decisionReasons.push('Research Judge returned insufficient evidence; paper capital held in cash.');
  } else if (Number(prob) < policy.minForecastProbability) {
    allocationStatus = 'rejected';
    riskFlags.push('LOW_CONVICTION_NO_EDGE');
    decisionReasons.push(
      `Forecast outperformance probability (${(Number(prob) * 100).toFixed(1)}%) is below minimum threshold (${(policy.minForecastProbability * 100).toFixed(1)}%). No paper position opened.`
    );
  }

  let newPosition = null;
  if (allocationStatus === 'accepted') {
    const pNum = Number(price);
    const prNum = Number(prob);
    const volEst = typeof dailyVol === 'number' && dailyVol > 0 ? dailyVol : 0.025;
    const stopPct = Math.min(0.08, Math.max(0.03, 2.0 * volEst));
    const riskBudgetInr = virtualCapital * policy.riskBudgetPerPosition;
    const convictionScalar = Math.min(1.0, Math.max(0.25, (prNum - 0.5) / 0.25));
    const rawTargetNotional = (riskBudgetInr / stopPct) * convictionScalar;

    const maxSingleInr = virtualCapital * policy.maxSingleStockWeight;
    const sectorUsed = sectorExposure[sector] || 0;
    const sectorHeadroomInr = Math.max(0, (policy.maxSectorWeight - sectorUsed) * virtualCapital);
    const totalHeadroomInr = Math.max(0, policy.maxTotalInvested * virtualCapital - retainedEquity);
    const cashAvailableInr = Math.max(0, retainedCash);

    const cappedNotional = Math.min(
      rawTargetNotional,
      maxSingleInr,
      sectorHeadroomInr,
      totalHeadroomInr,
      cashAvailableInr
    );

    if (sectorHeadroomInr <= 0) {
      allocationStatus = 'rejected';
      riskFlags.push('SECTOR_EXPOSURE_LIMIT');
      decisionReasons.push(`Sector '${sector}' already at ${(sectorUsed * 100).toFixed(1)}% (limit ${(policy.maxSectorWeight * 100).toFixed(1)}%).`);
    } else if (totalHeadroomInr <= 0) {
      allocationStatus = 'rejected';
      riskFlags.push('MAX_TOTAL_EXPOSURE_LIMIT');
      decisionReasons.push(`Total invested exposure already at ${((retainedEquity / virtualCapital) * 100).toFixed(1)}%.`);
    } else if (cashAvailableInr < pNum) {
      allocationStatus = 'rejected';
      riskFlags.push('INSUFFICIENT_CASH');
      decisionReasons.push(`Available paper cash INR ${cashAvailableInr.toFixed(2)} is below 1 share price INR ${pNum.toFixed(2)}.`);
    } else {
      const qty = Math.floor(cappedNotional / pNum);
      if (qty <= 0) {
        allocationStatus = 'rejected';
        riskFlags.push('POSITION_BELOW_ONE_SHARE');
        decisionReasons.push(`Allowed notional INR ${cappedNotional.toFixed(2)} cannot buy 1 whole share at INR ${pNum.toFixed(2)}.`);
      } else {
        const mv = round(qty * pNum, 2);
        const weight = round(mv / virtualCapital, 4);
        const stopPrice = round(pNum * (1 - stopPct), 2);
        if (cappedNotional < rawTargetNotional) {
          riskFlags.push('SIZE_CAPPED_BY_LIMIT');
          decisionReasons.push(`Risk-budget size INR ${Math.round(rawTargetNotional)} capped to INR ${Math.round(mv)} (${(weight * 100).toFixed(2)}% weight) by portfolio limits.`);
        } else {
          decisionReasons.push(`Sized ${qty} paper shares at INR ${pNum.toFixed(2)} (${(weight * 100).toFixed(2)}% weight) using ${(policy.riskBudgetPerPosition * 100).toFixed(2)}% risk budget and ${(stopPct * 100).toFixed(1)}% volatility stop.`);
        }
        newPosition = {
          instrument_id: candidate.instrument_id || `inst_${symbol.toLowerCase()}`,
          symbol,
          sector,
          quantity: qty,
          entry_price: pNum,
          current_price: pNum,
          market_value: mv,
          weight,
          stop_or_exit_rule: `Stop-loss at INR ${stopPrice} (-${(stopPct * 100).toFixed(1)}%); invalidate if probability drops below 50%`,
          rationale: `Run ${runId}: ${(prNum * 100).toFixed(1)}% 20-session NIFTY 50 outperformance probability.`,
          status: 'active',
          risk_flags: riskFlags,
        };
      }
    }
  }

  const finalPositions = newPosition ? [...retained, newPosition] : retained;
  const equityValue = round(finalPositions.reduce((acc, p) => acc + p.market_value, 0), 2);
  const cash = round(virtualCapital - equityValue, 2);
  const totalValue = round(cash + equityValue, 2);

  const finalSectorWeights = {};
  for (const p of finalPositions) {
    finalSectorWeights[p.sector] = round((finalSectorWeights[p.sector] || 0) + p.weight, 4);
  }

  const singleShock = Number(policy.stressSingleStockShock);
  const broadShock = Number(policy.stressBroadMarketShock);
  const largestPosMv = finalPositions.reduce((m, p) => Math.max(m, p.market_value), 0);
  const stressSingleLoss = round(largestPosMv * Math.abs(singleShock), 2);
  const stressBroadLoss = round(equityValue * Math.abs(broadShock), 2);
  const stressBroadDrawdown = totalValue > 0 ? round(stressBroadLoss / totalValue, 4) : 0;

  return {
    computedAt: now,
    paperTradingOnly: true,
    virtualCapital,
    cash,
    cashWeight: virtualCapital > 0 ? round(cash / virtualCapital, 4) : 1.0,
    equityValue,
    investedWeight: virtualCapital > 0 ? round(equityValue / virtualCapital, 4) : 0.0,
    totalValue,
    currentDrawdown,
    allocationDecision: {
      symbol,
      status: allocationStatus,
      riskFlags,
      reasons: decisionReasons,
      allocatedQuantity: newPosition ? newPosition.quantity : 0,
      allocatedValue: newPosition ? newPosition.market_value : 0.0,
      allocatedWeight: newPosition ? newPosition.weight : 0.0,
    },
    positions: finalPositions,
    sectorWeights: finalSectorWeights,
    policy,
    stressTest: {
      singleStockShockPct: singleShock,
      largestPositionLoss: stressSingleLoss,
      broadMarketShockPct: broadShock,
      broadPortfolioLoss: stressBroadLoss,
      resultingDrawdown: stressBroadDrawdown,
      breachesMaxDrawdown: stressBroadDrawdown >= policy.maxPortfolioDrawdown,
    },
    engine: 'js-risk-fallback',
  };
}
