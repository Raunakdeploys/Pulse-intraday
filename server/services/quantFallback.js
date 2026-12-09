function round(n, digits = 4) {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function metric(value, window, observationCount, computedAt, sufficient = true, limitation = null) {
  return {
    value,
    window,
    observationCount,
    computedAt,
    sufficient,
    limitation,
  };
}

function safeReturn(start, end) {
  if (!start || !end || start <= 0 || end <= 0) return null;
  return (end - start) / start;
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

export function computeQuantAnalyticsFallback(payload) {
  const computedAt = new Date().toISOString();
  const symbol = String(payload?.symbol || 'UNKNOWN').toUpperCase();

  const stockBars = (payload?.stock_bars || [])
    .filter((b) => b?.date && Number.isFinite(Number(b.close)) && Number(b.close) > 0)
    .map((b) => ({
      date: String(b.date),
      close: Number(b.close),
      volume: Number(b.volume || 0),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const benchBars = (payload?.benchmark_bars || [])
    .filter((b) => b?.date && Number.isFinite(Number(b.close)) && Number(b.close) > 0)
    .map((b) => ({
      date: String(b.date),
      close: Number(b.close),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const corpActions = payload?.corporate_actions || [];
  const n = stockBars.length;
  const closes = stockBars.map((b) => b.close);
  const volumes = stockBars.map((b) => b.volume);

  const periodMetric = (lookback, label) => {
    if (n > lookback) {
      const r = safeReturn(closes[n - 1 - lookback], closes[n - 1]);
      return r !== null
        ? metric(round(r, 4), label, lookback + 1, computedAt, true)
        : metric(null, label, n, computedAt, false, 'Invalid non-positive price.');
    }
    return metric(null, label, n, computedAt, false, `Insufficient bars (need ${lookback + 1}, got ${n}).`);
  };

  const ret1d = periodMetric(1, '1 trading session');
  const ret5d = periodMetric(5, '5 trading sessions');
  const ret20d = periodMetric(20, '20 trading sessions');
  const ret60d = periodMetric(60, '60 trading sessions');
  const retPeriod =
    n >= 2
      ? metric(round(safeReturn(closes[0], closes[n - 1]), 4), `${stockBars[0].date} to ${stockBars[n - 1].date}`, n, computedAt, true)
      : metric(null, 'full window', n, computedAt, false, 'Need at least 2 bars.');

  const dailyRets = [];
  for (let i = 1; i < n; i++) {
    const r = safeReturn(closes[i - 1], closes[i]);
    if (r !== null) dailyRets.push({ date: stockBars[i].date, ret: r });
  }

  let dailyVol20d = null;
  let vol20d;
  if (dailyRets.length >= 20) {
    const slice = dailyRets.slice(-20).map((d) => d.ret);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / (slice.length - 1);
    dailyVol20d = Math.sqrt(variance);
    vol20d = metric(round(dailyVol20d * Math.sqrt(252), 4), '20D annualized', 20, computedAt, true);
  } else {
    vol20d = metric(null, '20D annualized', dailyRets.length, computedAt, false, `Need 20 daily returns; got ${dailyRets.length}.`);
  }

  let vol60d;
  if (dailyRets.length >= 60) {
    const slice = dailyRets.slice(-60).map((d) => d.ret);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / (slice.length - 1);
    vol60d = metric(round(Math.sqrt(variance) * Math.sqrt(252), 4), '60D annualized', 60, computedAt, true);
  } else {
    vol60d = metric(null, '60D annualized', dailyRets.length, computedAt, false, `Need 60 daily returns; got ${dailyRets.length}.`);
  }

  const sma20 =
    n >= 20
      ? (() => {
          const val = closes.slice(-20).reduce((a, b) => a + b, 0) / 20;
          return metric({ sma: round(val, 2), priceVsSmaPct: round((closes[n - 1] - val) / val, 4) }, '20D SMA', 20, computedAt, true);
        })()
      : metric(null, '20D SMA', n, computedAt, false, `Need 20 bars; got ${n}.`);

  const sma50 =
    n >= 50
      ? (() => {
          const val = closes.slice(-50).reduce((a, b) => a + b, 0) / 50;
          return metric({ sma: round(val, 2), priceVsSmaPct: round((closes[n - 1] - val) / val, 4) }, '50D SMA', 50, computedAt, true);
        })()
      : metric(null, '50D SMA', n, computedAt, false, `Need 50 bars; got ${n}.`);

  const rsiVal = wilderRsi(closes, 14);
  const rsi14 =
    rsiVal !== null
      ? metric(rsiVal, '14-day Wilder RSI', n, computedAt, true)
      : metric(null, '14-day Wilder RSI', n, computedAt, false, `Need 15+ bars; got ${n}.`);

  const nonZeroVols = volumes.slice(-21, -1).filter((v) => v > 0);
  const volumeVs20d =
    n >= 21 && nonZeroVols.length >= 10 && volumes[n - 1] > 0
      ? (() => {
          const avg = nonZeroVols.reduce((a, b) => a + b, 0) / nonZeroVols.length;
          return metric({ latestVolume: volumes[n - 1], avg20dVolume: Math.round(avg), ratio: round(volumes[n - 1] / avg, 2) }, 'Latest vs 20D avg', nonZeroVols.length, computedAt, true);
        })()
      : metric(null, 'Latest vs 20D avg', n, computedAt, false, 'Insufficient non-zero volume bars.');

  let maxDd = metric(null, 'window max drawdown', n, computedAt, false, 'Need 2+ bars.');
  if (n >= 2) {
    let peak = closes[0];
    let peakDate = stockBars[0].date;
    let worst = 0;
    let worstPeak = peakDate;
    let worstTrough = peakDate;
    for (const b of stockBars) {
      if (b.close > peak) {
        peak = b.close;
        peakDate = b.date;
      }
      const dd = (b.close - peak) / peak;
      if (dd < worst) {
        worst = dd;
        worstPeak = peakDate;
        worstTrough = b.date;
      }
    }
    maxDd = metric({ drawdown: round(worst, 4), peakDate: worstPeak, troughDate: worstTrough }, `${stockBars[0].date} to ${stockBars[n - 1].date}`, n, computedAt, true);
  }

  const stockByDate = new Map(stockBars.map((b) => [b.date, b]));
  const benchByDate = new Map(benchBars.map((b) => [b.date, b]));
  const alignedDates = stockBars.map((b) => b.date).filter((d) => benchByDate.has(d));

  let benchRel20d;
  if (alignedDates.length >= 21) {
    const s20 = safeReturn(stockByDate.get(alignedDates[alignedDates.length - 21]).close, stockByDate.get(alignedDates[alignedDates.length - 1]).close);
    const b20 = safeReturn(benchByDate.get(alignedDates[alignedDates.length - 21]).close, benchByDate.get(alignedDates[alignedDates.length - 1]).close);
    benchRel20d = metric(
      { stockReturn20d: round(s20, 4), benchmarkReturn20d: round(b20, 4), excessReturn20d: round(s20 - b20, 4) },
      '20 aligned trading sessions vs NIFTY 50',
      21,
      computedAt,
      true
    );
  } else {
    benchRel20d = metric(null, '20 aligned trading sessions vs NIFTY 50', alignedDates.length, computedAt, false, `Need 21 aligned dates; got ${alignedDates.length}.`);
  }

  const alignedS = [];
  const alignedB = [];
  for (let i = 1; i < alignedDates.length; i++) {
    const sr = safeReturn(stockByDate.get(alignedDates[i - 1]).close, stockByDate.get(alignedDates[i]).close);
    const br = safeReturn(benchByDate.get(alignedDates[i - 1]).close, benchByDate.get(alignedDates[i]).close);
    if (sr !== null && br !== null) {
      alignedS.push(sr);
      alignedB.push(br);
    }
  }
  let betaMetric;
  if (alignedS.length >= 20) {
    const ms = alignedS.reduce((a, b) => a + b, 0) / alignedS.length;
    const mb = alignedB.reduce((a, b) => a + b, 0) / alignedB.length;
    const cov = alignedS.reduce((acc, s, idx) => acc + (s - ms) * (alignedB[idx] - mb), 0) / (alignedS.length - 1);
    const varB = alignedB.reduce((acc, b) => acc + (b - mb) ** 2, 0) / (alignedB.length - 1);
    betaMetric = varB > 1e-12
      ? metric(round(cov / varB, 3), `${alignedS.length} aligned sessions vs NIFTY 50`, alignedS.length, computedAt, true)
      : metric(null, 'rolling beta', alignedS.length, computedAt, false, 'Zero benchmark variance.');
  } else {
    betaMetric = metric(null, 'rolling beta vs NIFTY 50', alignedS.length, computedAt, false, `Need 20 aligned pairs; got ${alignedS.length}.`);
  }

  const caWarnings = [];
  const caByDate = new Map(corpActions.filter((c) => c.exDate).map((c) => [c.exDate, c]));
  for (const dr of dailyRets) {
    if (Math.abs(dr.ret) >= 0.15 && caByDate.has(dr.date)) {
      const m = caByDate.get(dr.date);
      caWarnings.push(`Single-day move ${(dr.ret * 100).toFixed(1)}% on ${dr.date} coincides with NSE corporate action (${m.purpose || m.actionType}).`);
    }
  }

  const summaryParts = [];
  if (n >= 2) {
    summaryParts.push(`Across ${n} trading sessions (${stockBars[0].date} to ${stockBars[n - 1].date}), ${symbol} closed at INR ${closes[n - 1].toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`);
  }
  if (ret20d.sufficient) {
    summaryParts.push(`20-session return is ${(ret20d.value * 100).toFixed(2)}%.`);
  }
  if (benchRel20d.sufficient) {
    const ex = benchRel20d.value.excessReturn20d * 100;
    summaryParts.push(`Over 20 aligned sessions, ${symbol} ${ex >= 0 ? 'outperformed' : 'trailed'} NIFTY 50 by ${Math.abs(ex).toFixed(2)} percentage points.`);
  }
  if (vol20d.sufficient) {
    summaryParts.push(`20-day annualized volatility stands at ${(vol20d.value * 100).toFixed(1)}%.`);
  }
  if (rsi14.sufficient) {
    summaryParts.push(`14-day Wilder RSI is ${rsi14.value}.`);
  }

  return {
    symbol,
    computedAt,
    observationCount: n,
    alignedBenchmarkCount: alignedDates.length,
    dataSufficient: n >= 15 && ret5d.sufficient,
    latestClose: closes[n - 1] ?? null,
    latestDate: stockBars[n - 1]?.date ?? null,
    dailyVol20d: dailyVol20d !== null ? round(dailyVol20d, 6) : null,
    metrics: {
      return1d: ret1d,
      return5d: ret5d,
      return20d: ret20d,
      return60d: ret60d,
      returnPeriod: retPeriod,
      volatility20d: vol20d,
      volatility60d: vol60d,
      sma20,
      sma50,
      rsi14,
      volumeVs20d,
      maxDrawdown: maxDd,
      benchmarkRelative20d: benchRel20d,
      betaVsNifty50: betaMetric,
    },
    corporateActionWarnings: caWarnings,
    chartSeries: [],
    plainLanguageSummary: summaryParts.length ? summaryParts.join(' ') : 'Insufficient historical observations to compute deterministic analytics.',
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

export function evaluatePortfolioRiskFallback(payload) {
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
  const runId = candidate.run_id;

  const retained = [];
  for (const pos of existingPositions) {
    const pSym = String(pos.symbol || '').toUpperCase();
    if (pSym === symbol) continue;
    const qty = Math.trunc(Number(pos.quantity || 0));
    const currP = Number(pos.current_price || pos.entry_price || 0);
    if (qty > 0 && currP > 0) {
      const mv = Math.round(qty * currP * 100) / 100;
      retained.push({
        instrument_id: pos.instrument_id || `inst_${pSym.toLowerCase()}`,
        symbol: pSym,
        sector: pos.sector || 'Equities',
        quantity: qty,
        entry_price: Number(pos.entry_price || currP),
        current_price: currP,
        market_value: mv,
        weight: round(mv / virtualCapital, 4),
        stop_or_exit_rule: pos.stop_or_exit_rule || 'Hard stop -6.0% from entry',
        rationale: pos.rationale || 'Retained existing paper allocation.',
        status: 'active',
        risk_flags: pos.risk_flags || [],
      });
    }
  }

  const retainedEquity = retained.reduce((a, p) => a + p.market_value, 0);
  const retainedCash = Math.round((virtualCapital - retainedEquity) * 100) / 100;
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
    decisionReasons.push(`Portfolio drawdown ${(currentDrawdown * 100).toFixed(2)}% reached/exceeded max limit ${(policy.maxPortfolioDrawdown * 100).toFixed(1)}%. New risk halted.`);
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
    decisionReasons.push(`Forecast outperformance probability (${(Number(prob) * 100).toFixed(1)}%) is below minimum threshold (${(policy.minForecastProbability * 100).toFixed(1)}%). No paper position opened.`);
  }

  let newPosition = null;
  if (allocationStatus === 'accepted') {
    const volEst = typeof dailyVol === 'number' && dailyVol > 0 ? dailyVol : 0.025;
    const stopPct = Math.min(0.08, Math.max(0.03, 2.0 * volEst));
    const riskBudgetInr = virtualCapital * policy.riskBudgetPerPosition;
    const convictionScalar = Math.min(1.0, Math.max(0.25, (Number(prob) - 0.5) / 0.25));
    const rawTargetNotional = (riskBudgetInr / stopPct) * convictionScalar;

    const maxSingleInr = virtualCapital * policy.maxSingleStockWeight;
    const sectorUsedWeight = sectorExposure[sector] || 0;
    const sectorHeadroomInr = Math.max(0, (policy.maxSectorWeight - sectorUsedWeight) * virtualCapital);
    const totalInvestedHeadroomInr = Math.max(0, policy.maxTotalInvested * virtualCapital - retainedEquity);
    const cashAvailableInr = Math.max(0, retainedCash);
    const cappedNotional = Math.min(rawTargetNotional, maxSingleInr, sectorHeadroomInr, totalInvestedHeadroomInr, cashAvailableInr);

    if (sectorHeadroomInr <= 0) {
      allocationStatus = 'rejected';
      riskFlags.push('SECTOR_EXPOSURE_LIMIT');
      decisionReasons.push(`Sector '${sector}' already at ${(sectorUsedWeight * 100).toFixed(1)}% (limit ${(policy.maxSectorWeight * 100).toFixed(1)}%).`);
    } else if (totalInvestedHeadroomInr <= 0) {
      allocationStatus = 'rejected';
      riskFlags.push('MAX_TOTAL_EXPOSURE_LIMIT');
      decisionReasons.push(`Total invested exposure already at ${((retainedEquity / virtualCapital) * 100).toFixed(1)}% (limit ${(policy.maxTotalInvested * 100).toFixed(1)}%).`);
    } else if (cashAvailableInr < price) {
      allocationStatus = 'rejected';
      riskFlags.push('INSUFFICIENT_CASH');
      decisionReasons.push(`Available paper cash INR ${cashAvailableInr.toFixed(2)} is below 1 share price INR ${price.toFixed(2)}.`);
    } else {
      const qty = Math.floor(cappedNotional / price);
      if (qty <= 0) {
        allocationStatus = 'rejected';
        riskFlags.push('POSITION_BELOW_ONE_SHARE');
        decisionReasons.push(`Allowed notional INR ${cappedNotional.toFixed(2)} cannot buy 1 whole share at INR ${price.toFixed(2)}.`);
      } else {
        const mv = Math.round(qty * price * 100) / 100;
        const weight = round(mv / virtualCapital, 4);
        const stopPrice = Math.round(price * (1 - stopPct) * 100) / 100;
        if (cappedNotional < rawTargetNotional) {
          riskFlags.push('SIZE_CAPPED_BY_LIMIT');
          decisionReasons.push(`Risk-budget size INR ${Math.round(rawTargetNotional)} capped to INR ${Math.round(mv)} (${(weight * 100).toFixed(2)}% weight) by portfolio limits.`);
        } else {
          decisionReasons.push(`Sized ${qty} paper shares at INR ${price.toFixed(2)} (${(weight * 100).toFixed(2)}% weight) using ${(policy.riskBudgetPerPosition * 100).toFixed(2)}% risk budget and ${(stopPct * 100).toFixed(1)}% volatility stop.`);
        }
        newPosition = {
          instrument_id: candidate.instrument_id || `inst_${symbol.toLowerCase()}`,
          symbol,
          sector,
          quantity: qty,
          entry_price: price,
          current_price: price,
          market_value: mv,
          weight,
          stop_or_exit_rule: `Stop-loss at INR ${stopPrice.toFixed(2)} (-${(stopPct * 100).toFixed(1)}%); invalidate if probability drops below 50%`,
          rationale: `Run ${runId}: ${(Number(prob) * 100).toFixed(1)}% 20-session NIFTY 50 outperformance probability.`,
          status: 'active',
          risk_flags: riskFlags,
        };
      }
    }
  }

  const finalPositions = newPosition ? [...retained, newPosition] : retained;
  const equityValue = Math.round(finalPositions.reduce((a, p) => a + p.market_value, 0) * 100) / 100;
  const cash = Math.round((virtualCapital - equityValue) * 100) / 100;
  const totalValue = Math.round((cash + equityValue) * 100) / 100;

  const finalSectorWeights = {};
  for (const p of finalPositions) {
    finalSectorWeights[p.sector] = round((finalSectorWeights[p.sector] || 0) + p.weight, 4);
  }

  const singleShock = Number(policy.stressSingleStockShock);
  const broadShock = Number(policy.stressBroadMarketShock);
  const largestPosMv = Math.max(0, ...finalPositions.map((p) => p.market_value));
  const stressSingleLoss = Math.round(largestPosMv * Math.abs(singleShock) * 100) / 100;
  const stressBroadLoss = Math.round(equityValue * Math.abs(broadShock) * 100) / 100;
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
  };
}
