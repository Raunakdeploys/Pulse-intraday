function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

/**
 * Computes realistic NSE intraday equity statutory + discount brokerage charges.
 * Rates (NSE Equity Intraday):
 * - Brokerage: min(₹20, 0.03%) per executed side
 * - STT: 0.025% on sell turnover
 * - NSE Exchange Txn: 0.00297% on total turnover
 * - SEBI Turnover Fee: ₹10 per crore (0.0001%)
 * - Stamp Duty: 0.003% on buy turnover
 * - GST: 18% on (brokerage + exchange txn + SEBI fee)
 */
export function computeIndianIntradayCharges({ side, quantity, entry_price, exit_price }) {
  const qty = Number(quantity);
  const entry = Number(entry_price);
  const exit = exit_price === null || exit_price === undefined || exit_price === '' ? null : Number(exit_price);

  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(exit) || exit <= 0) {
    return {
      hasExit: false,
      grossPnl: 0,
      totalCharges: 0,
      netAfterCharges: 0,
      turnover: Number.isFinite(qty * entry) ? round2(qty * entry) : 0,
      breakdown: {
        brokerage: 0,
        stt: 0,
        exchangeTxn: 0,
        sebiCharges: 0,
        stampDuty: 0,
        gst: 0,
      },
    };
  }

  const isShort = String(side || 'LONG').toUpperCase() === 'SHORT';
  const buyValue = isShort ? exit * qty : entry * qty;
  const sellValue = isShort ? entry * qty : exit * qty;
  const turnover = buyValue + sellValue;

  const grossPnl = round2(isShort ? (entry - exit) * qty : (exit - entry) * qty);
  const brokerage = round2(Math.min(20, buyValue * 0.0003) + Math.min(20, sellValue * 0.0003));
  const stt = round2(sellValue * 0.00025);
  const exchangeTxn = round2(turnover * 0.0000297);
  const sebiCharges = round2(turnover * 0.000001);
  const stampDuty = round2(buyValue * 0.00003);
  const gst = round2((brokerage + exchangeTxn + sebiCharges) * 0.18);
  const totalCharges = round2(brokerage + stt + exchangeTxn + sebiCharges + stampDuty + gst);
  const netAfterCharges = round2(grossPnl - totalCharges);

  return {
    hasExit: true,
    grossPnl,
    totalCharges,
    netAfterCharges,
    turnover: round2(turnover),
    breakdown: {
      brokerage,
      stt,
      exchangeTxn,
      sebiCharges,
      stampDuty,
      gst,
    },
  };
}

export function normalizeCircuitRules(rules = {}) {
  const rawMaxTrades = Number(rules?.maxTradesPerDay);
  const rawDailyLoss = Number(rules?.dailyMaxLossInr);
  const maxTradesPerDay = Number.isFinite(rawMaxTrades)
    ? Math.max(1, Math.min(20, Math.round(rawMaxTrades)))
    : 3;
  const dailyMaxLossInr = Number.isFinite(rawDailyLoss)
    ? Math.max(250, Math.min(1_000_000, Math.round(rawDailyLoss)))
    : 2500;
  const blockRevengeSameSymbol = rules?.blockRevengeSameSymbol !== false;
  return {
    maxTradesPerDay,
    dailyMaxLossInr,
    blockRevengeSameSymbol,
  };
}

export function simulateDisciplinedLedger(enrichedTrades = [], rules = {}) {
  const normRules = normalizeCircuitRules(rules);
  const byDay = new Map();
  for (const t of enrichedTrades) {
    const day = String(t.session_date || String(t.created_at || '').slice(0, 10) || 'Unknown');
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(t);
  }

  let actualNetPnlInr = 0;
  let disciplinedNetPnlInr = 0;
  let avoidedChargesInr = 0;
  let keptTradesCount = 0;
  let blockedTradesCount = 0;
  let dailyLossLocks = 0;
  let revengeBlocks = 0;
  let overtradeBlocks = 0;
  let ruleBreachDays = 0;
  const blockedTrades = [];

  const sortedDays = Array.from(byDay.keys()).sort((a, b) => a.localeCompare(b));
  for (const day of sortedDays) {
    const dayTrades = byDay.get(day) || [];
    let dayExecutedCount = 0;
    let dayRunningNetPnl = 0;
    const losingSymbolsToday = new Set();
    let dayHasBreach = false;

    for (const t of dayTrades) {
      const sym = String(t.symbol || '').toUpperCase();
      const tradeNet = Number(t.netAfterCharges ?? t.pnl ?? 0);
      const tradeCharges = Number(t.chargesInr || 0);
      actualNetPnlInr += tradeNet;

      let reasonCode = null;
      let reasonText = '';

      if (dayRunningNetPnl <= -normRules.dailyMaxLossInr) {
        reasonCode = 'DAILY_LOSS_LOCK';
        reasonText = `Daily stop (-₹${normRules.dailyMaxLossInr.toLocaleString('en-IN')}) already hit before this entry.`;
        dailyLossLocks += 1;
      } else if (normRules.blockRevengeSameSymbol && sym && losingSymbolsToday.has(sym)) {
        reasonCode = 'SAME_SYMBOL_REVENGE';
        reasonText = `Same-session revenge re-entry in ${sym} blocked after earlier loss.`;
        revengeBlocks += 1;
      } else if (dayExecutedCount >= normRules.maxTradesPerDay) {
        reasonCode = 'OVERTRADING_CAP';
        reasonText = `Exceeded ${normRules.maxTradesPerDay} disciplined setup${normRules.maxTradesPerDay === 1 ? '' : 's'}/day cap (Trade #${dayExecutedCount + 1}).`;
        overtradeBlocks += 1;
      }

      if (reasonCode) {
        dayHasBreach = true;
        blockedTradesCount += 1;
        avoidedChargesInr += tradeCharges;
        blockedTrades.push({
          id: t.id || `${day}-${sym}-${blockedTradesCount}`,
          symbol: sym || t.symbol,
          side: t.side || 'LONG',
          session_date: day,
          entry_price: Number(t.entry_price || 0),
          exit_price: t.exit_price !== null && t.exit_price !== undefined ? Number(t.exit_price) : null,
          grossPnlInr: round2(t.grossPnl ?? 0),
          chargesInr: round2(tradeCharges),
          netAfterChargesInr: round2(tradeNet),
          equityImpactInr: round2(-tradeNet),
          reasonCode,
          reasonText,
        });
      } else {
        keptTradesCount += 1;
        dayExecutedCount += 1;
        dayRunningNetPnl += tradeNet;
        disciplinedNetPnlInr += tradeNet;
        if (tradeNet < 0 && sym) {
          losingSymbolsToday.add(sym);
        }
      }
    }

    if (dayHasBreach) {
      ruleBreachDays += 1;
    }
  }

  actualNetPnlInr = round2(actualNetPnlInr);
  disciplinedNetPnlInr = round2(disciplinedNetPnlInr);
  const recoverableEdgeInr = round2(disciplinedNetPnlInr - actualNetPnlInr);

  blockedTrades.sort((a, b) => b.equityImpactInr - a.equityImpactInr);

  return {
    rules: normRules,
    actualNetPnlInr,
    disciplinedNetPnlInr,
    recoverableEdgeInr,
    avoidedChargesInr: round2(avoidedChargesInr),
    keptTradesCount,
    blockedTradesCount,
    ruleBreachDays,
    reasonCounts: {
      dailyLossLocks,
      revengeBlocks,
      overtradeBlocks,
    },
    blockedTrades: blockedTrades.slice(0, 15),
  };
}

export function evaluateTodayCircuitBreaker(trades = [], rules = {}, referenceDate = null) {
  const normRules = normalizeCircuitRules(rules);
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const sessionDate =
    typeof referenceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : istNow.toISOString().slice(0, 10);

  const ordered = [...(Array.isArray(trades) ? trades : [])]
    .filter((t) => {
      const d = String(t.session_date || String(t.created_at || '').slice(0, 10));
      return d === sessionDate;
    })
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

  let todayNetPnlInr = 0;
  let todayChargesInr = 0;
  const losingSymbols = new Set();

  for (const t of ordered) {
    const charges = computeIndianIntradayCharges(t);
    const hasExit = charges.hasExit || String(t.status || '').toUpperCase() === 'CLOSED';
    const net = charges.hasExit ? charges.netAfterCharges : Number(t.pnl || 0);
    if (hasExit || Number(t.pnl || 0) !== 0) {
      todayNetPnlInr += net;
    }
    todayChargesInr += charges.totalCharges;
    if (hasExit && net < 0 && t.symbol) {
      losingSymbols.add(String(t.symbol).toUpperCase());
    }
  }

  todayNetPnlInr = round2(todayNetPnlInr);
  todayChargesInr = round2(todayChargesInr);

  const tradesToday = ordered.length;
  const remainingTrades = Math.max(0, normRules.maxTradesPerDay - tradesToday);
  const remainingLossBudgetInr = Math.max(0, round2(normRules.dailyMaxLossInr + todayNetPnlInr));

  const lockReasons = [];
  if (todayNetPnlInr <= -normRules.dailyMaxLossInr) {
    lockReasons.push(
      `Daily stop limit (-₹${normRules.dailyMaxLossInr.toLocaleString('en-IN')}) reached today (${todayNetPnlInr < 0 ? '-' : ''}₹${Math.abs(todayNetPnlInr).toLocaleString('en-IN')}).`
    );
  }
  if (tradesToday >= normRules.maxTradesPerDay) {
    lockReasons.push(
      `Daily execution cap reached (${tradesToday}/${normRules.maxTradesPerDay} trades logged today).`
    );
  }

  return {
    sessionDate,
    rules: normRules,
    tradesToday,
    remainingTrades,
    todayNetPnlInr,
    todayChargesInr,
    remainingLossBudgetInr,
    losingSymbolsToday: Array.from(losingSymbols),
    isLocked: lockReasons.length > 0,
    lockReasons,
    estimatedNextTradeChargeInr: 48,
  };
}

export function analyzeTradeAutopsy(trades = [], rules = {}) {
  const ordered = [...(Array.isArray(trades) ? trades : [])].sort((a, b) => {
    const da = String(a.session_date || a.created_at || '');
    const db = String(b.session_date || b.created_at || '');
    if (da !== db) return da.localeCompare(db);
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });

  let grossPnlInr = 0;
  let totalChargesInr = 0;
  let totalTurnoverInr = 0;
  let speculativeTurnoverInr = 0;
  const chargesBreakdown = {
    brokerageInr: 0,
    sttInr: 0,
    exchangeTxnInr: 0,
    sebiChargesInr: 0,
    stampDutyInr: 0,
    gstInr: 0,
  };
  const settled = [];
  const openTrades = [];
  const byDay = new Map();
  const byDaySymbol = new Map();

  for (const t of ordered) {
    const charges = computeIndianIntradayCharges(t);
    const hasExit = charges.hasExit || String(t.status || '').toUpperCase() === 'CLOSED';
    const tradeGross = charges.hasExit ? charges.grossPnl : Number(t.pnl || 0);
    const tradeNet = charges.hasExit ? charges.netAfterCharges : Number(t.pnl || 0);

    grossPnlInr += tradeGross;
    totalChargesInr += charges.totalCharges;
    totalTurnoverInr += charges.turnover;
    if (hasExit) {
      speculativeTurnoverInr += Math.abs(tradeGross);
    }
    chargesBreakdown.brokerageInr += charges.breakdown.brokerage;
    chargesBreakdown.sttInr += charges.breakdown.stt;
    chargesBreakdown.exchangeTxnInr += charges.breakdown.exchangeTxn;
    chargesBreakdown.sebiChargesInr += charges.breakdown.sebiCharges;
    chargesBreakdown.stampDutyInr += charges.breakdown.stampDuty;
    chargesBreakdown.gstInr += charges.breakdown.gst;

    const enriched = {
      ...t,
      grossPnl: round2(tradeGross),
      chargesInr: charges.totalCharges,
      netAfterCharges: round2(tradeNet),
      chargesDetail: charges.breakdown,
    };

    if (hasExit) {
      settled.push(enriched);
    } else {
      openTrades.push(enriched);
    }

    const day = String(t.session_date || String(t.created_at || '').slice(0, 10) || 'Unknown');
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(enriched);

    const daySymKey = `${day}::${String(t.symbol || '').toUpperCase()}`;
    if (!byDaySymbol.has(daySymKey)) byDaySymbol.set(daySymKey, []);
    byDaySymbol.get(daySymKey).push(enriched);
  }

  grossPnlInr = round2(grossPnlInr);
  totalChargesInr = round2(totalChargesInr);
  speculativeTurnoverInr = round2(speculativeTurnoverInr);
  Object.keys(chargesBreakdown).forEach((k) => {
    chargesBreakdown[k] = round2(chargesBreakdown[k]);
  });
  const netAfterChargesInr = round2(grossPnlInr - totalChargesInr);

  const wins = settled.filter((t) => t.netAfterCharges > 0);
  const losses = settled.filter((t) => t.netAfterCharges < 0);
  const avgWinInr = wins.length > 0 ? round2(wins.reduce((s, t) => s + t.netAfterCharges, 0) / wins.length) : 0;
  const avgLossInr =
    losses.length > 0 ? round2(Math.abs(losses.reduce((s, t) => s + t.netAfterCharges, 0)) / losses.length) : 0;
  const winRatePct = settled.length > 0 ? Math.round((wins.length / settled.length) * 100) : 0;
  const expectancyInr =
    settled.length > 0 ? round2(settled.reduce((s, t) => s + t.netAfterCharges, 0) / settled.length) : 0;
  const grossWins = wins.reduce((s, t) => s + t.netAfterCharges, 0);
  const grossLossesAbs = Math.abs(losses.reduce((s, t) => s + t.netAfterCharges, 0));
  const profitFactor =
    grossLossesAbs > 0 ? round2(grossWins / grossLossesAbs) : grossWins > 0 ? null : 0;

  const leaks = [];

  // 1. Revenge re-entry leak: re-entering same symbol on same day after a losing closed trade
  let revengeLossInr = 0;
  let revengeCount = 0;
  const revengeExamples = [];
  for (const [, list] of byDaySymbol.entries()) {
    let sawLoss = false;
    for (const t of list) {
      if (sawLoss) {
        revengeCount += 1;
        if (t.netAfterCharges < 0) {
          revengeLossInr += Math.abs(t.netAfterCharges);
          revengeExamples.push(`${t.symbol} (${t.session_date || 'session'})`);
        }
      }
      if (t.netAfterCharges < 0) {
        sawLoss = true;
      }
    }
  }
  if (revengeCount > 0 && revengeLossInr > 0) {
    leaks.push({
      id: 'REVENGE_REENTRY',
      severity: revengeLossInr >= 1000 ? 'HIGH' : 'MEDIUM',
      title: 'Revenge Re-Entries After Red Trades',
      leakInr: round2(revengeLossInr),
      occurrences: revengeCount,
      detail: `You re-entered the same stock on the same session after a loss ${revengeCount} time(s) (${Array.from(new Set(revengeExamples)).slice(0, 3).join(', ')}).`,
      prescription: 'Hard cooldown: freeze re-entry in the same symbol for 30 minutes after a stop-out.',
    });
  }

  // 2. Stop-loss overrun leak: actual closed loss > planned risk by >15%
  let stopOverrunExcessInr = 0;
  let stopOverrunCount = 0;
  const stopOverrunSymbols = [];
  for (const t of losses) {
    const qty = Number(t.quantity || 0);
    const entry = Number(t.entry_price || 0);
    const stop = Number(t.stop_loss || 0);
    const plannedRisk = Math.abs(entry - stop) * qty;
    const actualLoss = Math.abs(t.grossPnl);
    if (plannedRisk > 0 && actualLoss > plannedRisk * 1.15) {
      stopOverrunCount += 1;
      stopOverrunExcessInr += actualLoss - plannedRisk;
      stopOverrunSymbols.push(t.symbol);
    }
  }
  if (stopOverrunCount > 0 && stopOverrunExcessInr > 0) {
    leaks.push({
      id: 'STOP_LOSS_OVERRUN',
      severity: stopOverrunExcessInr >= 1000 ? 'HIGH' : 'MEDIUM',
      title: 'Widened or Ignored Stop Losses',
      leakInr: round2(stopOverrunExcessInr),
      occurrences: stopOverrunCount,
      detail: `${stopOverrunCount} losing trade(s) (${Array.from(new Set(stopOverrunSymbols)).slice(0, 3).join(', ')}) bled ₹${round2(stopOverrunExcessInr).toLocaleString('en-IN')} beyond your planned stop level.`,
      prescription: 'Place broker SL-M orders immediately at entry—never average down or widen stops.',
    });
  }

  // 3. Overtrading session leak: >= 5 trades in a single session with negative net P&L
  let overtradingLossInr = 0;
  let overtradingDays = 0;
  let overtradingChargesInr = 0;
  const overtradingDates = [];
  for (const [day, dayTrades] of byDay.entries()) {
    const dayNet = dayTrades.reduce((s, t) => s + t.netAfterCharges, 0);
    if (dayTrades.length >= 5 && dayNet < 0) {
      overtradingDays += 1;
      overtradingLossInr += Math.abs(dayNet);
      overtradingChargesInr += dayTrades.reduce((s, t) => s + t.chargesInr, 0);
      overtradingDates.push(`${day} (${dayTrades.length} trades)`);
    }
  }
  if (overtradingDays > 0) {
    leaks.push({
      id: 'OVERTRADING_SESSIONS',
      severity: overtradingLossInr >= 1500 ? 'HIGH' : 'MEDIUM',
      title: 'Overtrading Churn Sessions',
      leakInr: round2(overtradingLossInr),
      occurrences: overtradingDays,
      detail: `${overtradingDays} session(s) had 5+ trades and finished red (${overtradingDates.slice(0, 2).join(', ')}), burning ₹${round2(overtradingChargesInr).toLocaleString('en-IN')} in fees alone.`,
      prescription: 'Cap intraday executions at 3 setups per session; walk away after 2 consecutive losses.',
    });
  }

  // 4. Payoff asymmetry (cutting winners smaller than losers)
  if (settled.length >= 2 && avgLossInr > 0 && avgLossInr > avgWinInr * 1.2) {
    const excessAvgLoss = round2((avgLossInr - avgWinInr) * losses.length);
    leaks.push({
      id: 'ASYMMETRIC_PAYOFF',
      severity: 'MEDIUM',
      title: 'Losers Larger Than Winners',
      leakInr: excessAvgLoss,
      occurrences: losses.length,
      detail: `Avg loser (₹${avgLossInr.toLocaleString('en-IN')}) exceeds avg winner (₹${avgWinInr.toLocaleString('en-IN')}), forcing a high win rate just to break even.`,
      prescription: 'Require minimum 1:1.5 planned reward-to-risk and trail stops only after +1R.',
    });
  }

  leaks.sort((a, b) => b.leakInr - a.leakInr);
  const totalLeakInr = round2(leaks.reduce((s, l) => s + l.leakInr, 0));

  let disciplineScore = 100;
  if (settled.length === 0) {
    disciplineScore = ordered.length > 0 ? 78 : 0;
  } else {
    disciplineScore -= Math.min(35, revengeCount * 12);
    disciplineScore -= Math.min(30, stopOverrunCount * 12);
    disciplineScore -= Math.min(20, overtradingDays * 15);
    if (avgLossInr > avgWinInr * 1.2) disciplineScore -= 10;
    disciplineScore = Math.max(15, Math.min(100, Math.round(disciplineScore)));
  }

  const feeDragPct =
    grossPnlInr > 0
      ? round2((totalChargesInr / grossPnlInr) * 100)
      : totalTurnoverInr > 0
        ? round2((totalChargesInr / totalTurnoverInr) * 100)
        : 0;

  const topLeak = leaks[0] || null;
  const coachPromptNotes = topLeak
    ? `Post-market mistake autopsy: Net after charges ₹${netAfterChargesInr}, total Indian charges ₹${totalChargesInr}. Top habit leak: ${topLeak.title} (~₹${topLeak.leakInr}). ${topLeak.detail}`
    : `Post-market ledger check: ${settled.length} closed trades, net after charges ₹${netAfterChargesInr}, charges ₹${totalChargesInr}, win rate ${winRatePct}%.`;

  const brokerageSharePct =
    totalChargesInr > 0 ? round2((chargesBreakdown.brokerageInr / totalChargesInr) * 100) : 0;
  const govTaxesInr = round2(chargesBreakdown.sttInr + chargesBreakdown.stampDutyInr + chargesBreakdown.gstInr);
  const counterfactual = simulateDisciplinedLedger(settled, rules);

  return {
    totalTrades: ordered.length,
    settledTrades: settled.length,
    openTrades: openTrades.length,
    grossPnlInr,
    totalChargesInr,
    netAfterChargesInr,
    speculativeTurnoverInr,
    totalVolumeInr: round2(totalTurnoverInr),
    chargesBreakdown,
    brokerageSharePct,
    govTaxesInr,
    feeDragPct,
    winRatePct,
    avgWinInr,
    avgLossInr,
    expectancyInr,
    profitFactor,
    disciplineScore,
    totalLeakInr,
    topLeak,
    leaks,
    counterfactual,
    coachPromptNotes,
  };
}

export function buildTaxAuditRows(trades = []) {
  return [...(Array.isArray(trades) ? trades : [])]
    .sort((a, b) => String(a.session_date || '').localeCompare(String(b.session_date || '')))
    .map((t) => {
      const c = computeIndianIntradayCharges(t);
      const gross = c.hasExit ? c.grossPnl : Number(t.pnl || 0);
      const net = c.hasExit ? c.netAfterCharges : Number(t.pnl || 0);
      return {
        session_date: t.session_date || String(t.created_at || '').slice(0, 10),
        symbol: t.symbol,
        side: t.side,
        setup: t.setup || '',
        status: t.status,
        quantity: Number(t.quantity || 0),
        entry_price: Number(t.entry_price || 0),
        exit_price: t.exit_price !== null && t.exit_price !== undefined ? Number(t.exit_price) : '',
        gross_pnl_inr: round2(gross),
        abs_speculative_turnover_inr: c.hasExit ? round2(Math.abs(gross)) : 0,
        brokerage_inr: c.breakdown.brokerage,
        stt_inr: c.breakdown.stt,
        exchange_txn_inr: c.breakdown.exchangeTxn,
        sebi_fee_inr: c.breakdown.sebiCharges,
        stamp_duty_inr: c.breakdown.stampDuty,
        gst_inr: c.breakdown.gst,
        total_charges_inr: c.totalCharges,
        net_after_charges_inr: round2(net),
      };
    });
}
