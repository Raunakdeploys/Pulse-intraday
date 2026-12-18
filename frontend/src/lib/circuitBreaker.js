export function getIstTodayStr(now = new Date()) {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function normalizeClientCircuitRules(rules = {}) {
  const maxTradesPerDay = Math.max(1, Math.min(20, Math.round(Number(rules?.maxTradesPerDay) || 3)));
  const dailyMaxLossInr = Math.max(250, Math.min(1_000_000, Math.round(Number(rules?.dailyMaxLossInr) || 2500)));
  const blockRevengeSameSymbol = rules?.blockRevengeSameSymbol !== false;
  return { maxTradesPerDay, dailyMaxLossInr, blockRevengeSameSymbol };
}

export function computeTodayCircuitStatus(trades = [], rules = {}, targetSymbol = '') {
  const norm = normalizeClientCircuitRules(rules);
  const todayStr = getIstTodayStr();
  const todayTrades = (Array.isArray(trades) ? trades : []).filter((t) => {
    const d = String(t.session_date || String(t.created_at || '').slice(0, 10));
    return d === todayStr;
  });

  let todayNetPnlInr = 0;
  const losingSymbols = new Set();

  for (const t of todayTrades) {
    const pnl = Number(t.pnl || 0);
    todayNetPnlInr += pnl;
    const settled =
      String(t.status || '').toUpperCase() === 'CLOSED' ||
      String(t.status || '').toUpperCase() === 'REVIEW' ||
      (t.exit_price !== null && t.exit_price !== undefined);
    if (settled && pnl < 0 && t.symbol) {
      losingSymbols.add(String(t.symbol).trim().toUpperCase());
    }
  }

  const cleanTarget = String(targetSymbol || '').trim().toUpperCase();
  const isRevengeSymbol = Boolean(norm.blockRevengeSameSymbol && cleanTarget && losingSymbols.has(cleanTarget));
  const tradesToday = todayTrades.length;
  const remainingTrades = Math.max(0, norm.maxTradesPerDay - tradesToday);
  const remainingLossBudgetInr = Math.max(0, Math.round(norm.dailyMaxLossInr + todayNetPnlInr));

  const lockReasons = [];
  if (todayNetPnlInr <= -norm.dailyMaxLossInr) {
    lockReasons.push(`Daily stop cap (-₹${norm.dailyMaxLossInr.toLocaleString('en-IN')}) hit today`);
  }
  if (tradesToday >= norm.maxTradesPerDay) {
    lockReasons.push(`Daily setup cap (${tradesToday}/${norm.maxTradesPerDay} trades) reached`);
  }
  if (isRevengeSymbol) {
    lockReasons.push(`${cleanTarget} already closed red today — revenge cooldown active`);
  }

  return {
    sessionDate: todayStr,
    rules: norm,
    tradesToday,
    remainingTrades,
    todayNetPnlInr: Math.round(todayNetPnlInr),
    remainingLossBudgetInr,
    losingSymbolsToday: Array.from(losingSymbols),
    isRevengeSymbol,
    isLocked: lockReasons.length > 0,
    lockReasons,
  };
}
