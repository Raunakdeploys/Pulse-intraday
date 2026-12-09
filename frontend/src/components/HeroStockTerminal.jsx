import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Play,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GlossaryTerm } from '@/components/ui/MetricExplainer';
import { cn, formatDelay, formatInr, formatSignedPct } from '@/lib/utils';

const TIMEFRAMES = [
  { id: '1W', label: '1W', count: 5 },
  { id: '1M', label: '1M', count: 22 },
  { id: '3M', label: '3M', count: 90 },
];

export default function HeroStockTerminal({
  symbol,
  instrument,
  quote,
  bench,
  analytics,
  forecast,
  decisionCard,
  qualityGate,
  onOpenQualityScorecard,
  overviewLoading,
  isRunning,
  runStatus,
  runDetail,
  acknowledgeStale,
  onToggleAcknowledgeStale,
  onRunPipeline,
  onResumeRun,
  summaryLang,
  onChangeSummaryLang,
  speaking,
  onSpeakSummary,
  onInspectMetric,
}) {
  const [timeframe, setTimeframe] = useState('3M');
  const [chartMode, setChartMode] = useState('price'); // 'price' | 'vs_nifty'
  const [hoverIdx, setHoverIdx] = useState(null);

  const seriesAll = analytics?.chartSeries || [];
  const activeSeries = useMemo(() => {
    const tf = TIMEFRAMES.find((t) => t.id === timeframe) || TIMEFRAMES[2];
    if (seriesAll.length <= tf.count) return seriesAll;
    return seriesAll.slice(-tf.count);
  }, [seriesAll, timeframe]);

  const chart = useMemo(() => {
    if (activeSeries.length < 2) return null;
    const isBenchMode = chartMode === 'vs_nifty' && activeSeries.some((d) => Number.isFinite(d.benchmarkIndexed));
    const baseStock = activeSeries[0]?.close || 1;
    const baseBench = activeSeries[0]?.benchmarkClose || 1;

    const points = activeSeries.map((d) => {
      const stockPct = ((d.close - baseStock) / baseStock) * 100;
      const benchPct =
        isBenchMode && Number.isFinite(d.benchmarkClose) && baseBench > 0
          ? ((d.benchmarkClose - baseBench) / baseBench) * 100
          : null;
      return {
        ...d,
        val: isBenchMode ? stockPct : d.close,
        benchVal: benchPct,
        periodPct: stockPct,
      };
    });

    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of points) {
      if (p.val < minV) minV = p.val;
      if (p.val > maxV) maxV = p.val;
      if (isBenchMode && Number.isFinite(p.benchVal)) {
        if (p.benchVal < minV) minV = p.benchVal;
        if (p.benchVal > maxV) maxV = p.benchVal;
      }
    }

    const span = Math.max(isBenchMode ? 1 : 2, maxV - minV);
    const yMin = minV - span * 0.12;
    const yMax = maxV + span * 0.12;
    const w = 720;
    const h = 240;
    const pl = 12;
    const pr = 12;
    const pt = 18;
    const pb = 24;
    const iw = w - pl - pr;
    const ih = h - pt - pb;

    const toX = (idx) => pl + (idx / Math.max(1, points.length - 1)) * iw;
    const toY = (v) => pt + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * ih;

    const linePts = points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.val).toFixed(1)}`).join(' ');
    const areaPts = `${toX(0).toFixed(1)},${(h - pb).toFixed(1)} ${linePts} ${toX(points.length - 1).toFixed(1)},${(h - pb).toFixed(1)}`;
    const benchPts = isBenchMode
      ? points
          .map((p, i) => (Number.isFinite(p.benchVal) ? `${toX(i).toFixed(1)},${toY(p.benchVal).toFixed(1)}` : null))
          .filter(Boolean)
          .join(' ')
      : '';

    const periodHigh = Math.max(...points.map((p) => p.high || p.close));
    const periodLow = Math.min(...points.map((p) => p.low || p.close));
    const periodChangePct = points[points.length - 1]?.periodPct ?? 0;
    const baselineVal = isBenchMode ? 0 : points[0].close;

    return {
      isBenchMode,
      points,
      w,
      h,
      pl,
      pr,
      pt,
      pb,
      yMin,
      yMax,
      toX,
      toY,
      linePts,
      areaPts,
      benchPts,
      periodHigh,
      periodLow,
      periodChangePct,
      baselineVal,
      isPositive: periodChangePct >= 0,
    };
  }, [activeSeries, chartMode]);

  const hoveredPoint = chart && hoverIdx !== null ? chart.points[hoverIdx] : null;
  const lastClose = quote?.lastPrice ?? analytics?.latestClose ?? null;
  const prevClose = quote?.previousClose ?? (seriesAll.length >= 2 ? seriesAll[seriesAll.length - 2].close : null);
  const absChange =
    typeof quote?.change === 'number'
      ? quote.change
      : lastClose && prevClose
        ? lastClose - prevClose
        : null;
  const changePct = quote?.changePct ?? (absChange !== null && prevClose ? (absChange / prevClose) * 100 : null);
  const isUpToday = (changePct ?? 0) >= 0;

  // Day High / Low & 52W High / Low
  const dayHigh = quote?.high ?? (seriesAll.length ? seriesAll[seriesAll.length - 1].high : null);
  const dayLow = quote?.low ?? (seriesAll.length ? seriesAll[seriesAll.length - 1].low : null);
  const dayPosPct =
    dayHigh && dayLow && lastClose && dayHigh > dayLow
      ? Math.max(0, Math.min(100, ((lastClose - dayLow) / (dayHigh - dayLow)) * 100))
      : null;

  const high52 = quote?.fiftyTwoWeekHigh ?? null;
  const low52 = quote?.fiftyTwoWeekLow ?? null;
  const pos52Pct =
    high52 && low52 && lastClose && high52 > low52
      ? Math.max(0, Math.min(100, ((lastClose - low52) / (high52 - low52)) * 100))
      : null;

  const probPct =
    forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
      ? Number((forecast.probability_outperform * 100).toFixed(1))
      : null;
  const stance = forecast?.judge_reasoning?.stance || null;
  const actionDecision = decisionCard?.actionSummary?.yesNoDecision || null;
  const highestPeak = decisionCard?.actionSummary?.highestPeak || null;
  const suggestedQty = decisionCard?.riskPlan?.suggestedPosition?.quantity || 0;
  const postureLabel =
    actionDecision?.badge ||
    (suggestedQty > 0
      ? `YES — PAPER BUY (${suggestedQty} qty)`
      : stance === 'bearish'
        ? 'NO — AVOID / CASH'
        : forecast
          ? 'HOLD / WAIT IN CASH'
          : 'READY TO ANALYZE');

  const strokeColor = chart?.isPositive !== false ? '#16a34a' : '#dc2626';

  const excess20 = analytics?.metrics?.benchmarkRelative20d?.sufficient
    ? analytics.metrics.benchmarkRelative20d.value.excessReturn20d * 100
    : analytics?.metrics?.excessReturnVsNifty20dPct ?? null;
  const rsiVal =
    typeof analytics?.metrics?.rsi14 === 'number'
      ? analytics.metrics.rsi14
      : analytics?.metrics?.rsi14?.sufficient
        ? analytics.metrics.rsi14.value
        : null;
  const volVal =
    analytics?.metrics?.volatility20d?.sufficient
      ? analytics.metrics.volatility20d.value * 100
      : analytics?.metrics?.annualizedVolatility20dPct ?? null;
  const betaVal =
    typeof analytics?.metrics?.betaVsNifty50 === 'number'
      ? analytics.metrics.betaVsNifty50
      : analytics?.metrics?.betaVsNifty50?.sufficient
        ? analytics.metrics.betaVsNifty50.value
        : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* LEFT 8 COLS: GROWW + SCREENER HERO STOCK TERMINAL */}
      <div className="lg:col-span-8 rounded-3xl bg-white border border-black/[0.06] p-6 sm:p-7 flex flex-col justify-between gap-6">
        {/* 1. Stock Name + Live Price + Up/Down */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            {/* Unboxed Metadata Strip */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73] tabular-nums">
              <span className="font-semibold text-[#0071e3]">NSE: {symbol}</span>
              <span aria-hidden="true">·</span>
              <span>{instrument?.sector || 'Listed Equity'}</span>
              <span aria-hidden="true">·</span>
              <span
                className={cn(
                  'font-medium',
                  quote?.freshness === 'fresh'
                    ? 'text-[#16a34a]'
                    : quote?.freshness === 'stale'
                      ? 'text-[#d97706]'
                      : 'text-[#6e6e73]'
                )}
              >
                {quote?.freshness === 'fresh' ? 'Live' : quote?.freshness === 'delayed' ? 'Delayed' : 'EOD'} ({formatDelay(quote?.delaySeconds)})
              </span>
              {quote?.source && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{quote.source}</span>
                </>
              )}
            </div>

            {/* BIG STOCK NAME */}
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-[-0.03em] text-[#1d1d1f] leading-tight text-balance">
              {instrument?.company_name || symbol}
            </h1>

            {/* HUGE PRICE + CLEAR UP/DOWN MOVEMENT BELOW */}
            <div className="flex flex-wrap items-baseline gap-3 pt-1 tabular-nums">
              <span className="text-4xl sm:text-5xl font-bold tracking-[-0.04em] text-[#1d1d1f]">
                {overviewLoading ? 'Loading…' : hoveredPoint && !chart?.isBenchMode ? formatInr(hoveredPoint.close) : formatInr(lastClose)}
              </span>

              {hoveredPoint ? (
                <span className={cn('inline-flex items-center gap-1 text-base sm:text-lg font-semibold', hoveredPoint.periodPct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                  {hoveredPoint.periodPct >= 0 ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
                  {hoveredPoint.periodPct >= 0 ? '+' : ''}
                  {hoveredPoint.periodPct.toFixed(2)}% ({hoveredPoint.date})
                </span>
              ) : (
                changePct !== null &&
                changePct !== undefined && (
                  <span className={cn('inline-flex items-center gap-1 text-base sm:text-lg font-semibold', isUpToday ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                    {isUpToday ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
                    {absChange !== null ? `${absChange >= 0 ? '+' : ''}₹${Math.abs(absChange).toFixed(2)} ` : ''}
                    ({formatSignedPct(changePct)}) today
                  </span>
                )
              )}
            </div>

            {bench?.lastPrice && (
              <p className="text-xs text-[#6e6e73] tabular-nums">
                NIFTY 50 Index: <strong className="text-[#1d1d1f]">{bench.lastPrice.toLocaleString('en-IN')}</strong>
                {typeof bench.changePct === 'number' && (
                  <span className={cn('ml-1.5 font-medium', bench.changePct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                    ({formatSignedPct(bench.changePct)})
                  </span>
                )}
                {excess20 !== null && (
                  <span className="ml-2">
                    · 1M vs Market:{' '}
                    <strong className={excess20 >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                      {excess20 >= 0 ? `+${excess20.toFixed(2)}% ahead` : `${excess20.toFixed(2)}% behind`}
                    </strong>
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Chart Timeframe & Mode Controls */}
          <div className="flex flex-wrap sm:flex-col sm:items-end gap-2 shrink-0">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#f5f5f7] text-xs font-medium tabular-nums">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0',
                    timeframe === tf.id ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  )}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-[#f5f5f7] text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setChartMode('price')}
                className={cn(
                  'px-2.5 py-1 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  chartMode === 'price' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                )}
              >
                Price (₹)
              </button>
              <button
                type="button"
                onClick={() => setChartMode('vs_nifty')}
                className={cn(
                  'px-2.5 py-1 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  chartMode === 'vs_nifty' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                )}
              >
                vs NIFTY (%)
              </button>
            </div>
          </div>
        </div>

        {/* 2. CLEAN GROWW-STYLE INTERACTIVE PRICE GRAPH */}
        <div className="relative">
          {chart ? (
            <div className="w-full">
              <div className="flex items-center justify-between text-[11px] text-[#6e6e73] mb-1.5 tabular-nums">
                <span>
                  {timeframe} Trend:{' '}
                  <strong className={chart.isPositive ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                    {chart.periodChangePct >= 0 ? '+' : ''}
                    {chart.periodChangePct.toFixed(2)}%
                  </strong>
                  {chart.isBenchMode && ' (Dashed gray = NIFTY 50)'}
                </span>
                <span>
                  Window High <strong className="text-[#1d1d1f]">{formatInr(chart.periodHigh)}</strong> · Low{' '}
                  <strong className="text-[#1d1d1f]">{formatInr(chart.periodLow)}</strong>
                </span>
              </div>

              <svg
                viewBox={`0 0 ${chart.w} ${chart.h}`}
                className="w-full h-56 sm:h-64 select-none overflow-visible"
                onMouseLeave={() => setHoverIdx(null)}
              >
                <defs>
                  <linearGradient id={`grad-${symbol}-${chart.isPositive ? 'up' : 'dn'}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Baseline dashed guide */}
                <line
                  x1={chart.pl}
                  y1={chart.toY(chart.baselineVal)}
                  x2={chart.w - chart.pr}
                  y2={chart.toY(chart.baselineVal)}
                  stroke="rgba(0,0,0,0.14)"
                  strokeDasharray="4 4"
                />

                {/* Area fill under price curve (only in price mode) */}
                {!chart.isBenchMode && (
                  <polygon
                    fill={`url(#grad-${symbol}-${chart.isPositive ? 'up' : 'dn'})`}
                    points={chart.areaPts}
                  />
                )}

                {/* NIFTY 50 dashed comparison in vs_nifty mode */}
                {chart.benchPts && (
                  <polyline
                    fill="none"
                    stroke="#86868b"
                    strokeWidth="1.7"
                    strokeDasharray="4 4"
                    points={chart.benchPts}
                  />
                )}

                {/* Main price curve */}
                <polyline
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={chart.linePts}
                />

                {/* Interactive hover vertical cursor & dot */}
                {hoverIdx !== null && chart.points[hoverIdx] && (
                  <>
                    <line
                      x1={chart.toX(hoverIdx)}
                      y1={chart.pt}
                      x2={chart.toX(hoverIdx)}
                      y2={chart.h - chart.pb}
                      stroke="#1d1d1f"
                      strokeOpacity="0.25"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={chart.toX(hoverIdx)}
                      cy={chart.toY(chart.points[hoverIdx].val)}
                      r="5"
                      fill={strokeColor}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </>
                )}

                {/* Invisible hover hitboxes */}
                {chart.points.map((_, i) => (
                  <rect
                    key={i}
                    x={chart.toX(i) - (chart.w - chart.pl - chart.pr) / Math.max(2, chart.points.length * 2)}
                    y={chart.pt}
                    width={(chart.w - chart.pl - chart.pr) / Math.max(1, chart.points.length - 1)}
                    height={chart.h - chart.pt - chart.pb}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoverIdx(i)}
                  />
                ))}

                <text x={chart.pl} y={chart.h - 4} fontSize="11" fill="#86868b">
                  {chart.points[0]?.date}
                </text>
                <text x={chart.w - chart.pr} y={chart.h - 4} fontSize="11" fill="#86868b" textAnchor="end">
                  {chart.points[chart.points.length - 1]?.date}
                </text>
              </svg>
            </div>
          ) : (
            <div className="h-56 rounded-2xl bg-[#f5f5f7] flex items-center justify-center text-xs text-[#6e6e73]">
              {overviewLoading ? 'Loading live NSE price history…' : 'Price history chart unavailable for this ticker.'}
            </div>
          )}
        </div>

        {/* 3. HIGHLIGHTED BIG-LETTER HIGHEST & LOWEST PRICE + KEY STATS */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-black/[0.06] tabular-nums">
          {/* Today's High & Low Highlight */}
          <div className="rounded-2xl bg-[#fafafa] border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#6e6e73]">
              <span>Today’s Price Range</span>
              {quote?.open && <span>Open {formatInr(quote.open)}</span>}
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <span className="text-[11px] font-medium text-[#dc2626] block">TODAY’S LOW</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {dayLow ? formatInr(dayLow) : '—'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11px] font-medium text-[#16a34a] block">TODAY’S HIGH</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {dayHigh ? formatInr(dayHigh) : '—'}
                </span>
              </div>
            </div>
            {dayPosPct !== null && (
              <div className="relative h-2 rounded-full bg-[#e5e7eb]">
                <div
                  className="absolute top-1/2 -translate-y-1/2 -ml-1.5 w-3 h-3 rounded-full bg-[#1d1d1f] border-2 border-white shadow-xs"
                  style={{ left: `${dayPosPct}%` }}
                  title={`Current price is at ${dayPosPct.toFixed(0)}% of today's range`}
                />
              </div>
            )}
          </div>

          {/* 52-Week High & Low Highlight */}
          <div className="rounded-2xl bg-[#fafafa] border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#6e6e73]">
              <span>52-Week (1-Year) Range</span>
              {pos52Pct !== null && <span>{pos52Pct.toFixed(0)}% from 1Y low</span>}
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <span className="text-[11px] font-medium text-[#dc2626] block">52W LOWEST</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {low52 ? formatInr(low52) : '—'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11px] font-medium text-[#16a34a] block">52W HIGHEST</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {high52 ? formatInr(high52) : '—'}
                </span>
              </div>
            </div>
            {pos52Pct !== null && (
              <div className="relative h-2 rounded-full bg-[#e5e7eb]">
                <div
                  className="h-full rounded-full bg-[#0071e3]/35"
                  style={{ width: `${pos52Pct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -ml-1.5 w-3 h-3 rounded-full bg-[#0071e3] border-2 border-white shadow-xs"
                  style={{ left: `${pos52Pct}%` }}
                />
              </div>
            )}
          </div>
        </div>

        {/* 4. Compact Screener-Style Interactive Strip (Click any metric to inspect 4 questions) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-black/[0.06] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] bg-white text-xs tabular-nums overflow-hidden">
          <button
            type="button"
            onClick={() => onInspectMetric?.('benchmark_outperformance')}
            className="p-3.5 text-left hover:bg-[#f5f5f7]/70 transition-colors cursor-pointer"
          >
            <span className="text-[11px] text-[#6e6e73] block">1M vs NIFTY 50</span>
            <span className={cn('text-base font-bold mt-0.5 block', (excess20 ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
              {excess20 !== null ? `${excess20 >= 0 ? '+' : ''}${excess20.toFixed(2)}%` : '—'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onInspectMetric?.('rsi_14')}
            className="p-3.5 text-left hover:bg-[#f5f5f7]/70 transition-colors cursor-pointer"
          >
            <span className="text-[11px] text-[#6e6e73] block">RSI-14 Momentum</span>
            <span className="text-base font-bold text-[#1d1d1f] mt-0.5 block">
              {rsiVal !== null ? rsiVal.toFixed(1) : '—'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onInspectMetric?.('volatility_20d')}
            className="p-3.5 text-left hover:bg-[#f5f5f7]/70 transition-colors cursor-pointer"
          >
            <span className="text-[11px] text-[#6e6e73] block">20D Volatility</span>
            <span className="text-base font-bold text-[#1d1d1f] mt-0.5 block">
              {volVal !== null ? `${volVal.toFixed(1)}%` : '—'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onInspectMetric?.('beta')}
            className="p-3.5 text-left hover:bg-[#f5f5f7]/70 transition-colors cursor-pointer"
          >
            <span className="text-[11px] text-[#6e6e73] block">Market Beta</span>
            <span className="text-base font-bold text-[#1d1d1f] mt-0.5 block">
              {betaVal !== null ? `${betaVal.toFixed(2)}×` : '—'}
            </span>
          </button>
        </div>
      </div>

      {/* RIGHT 4 COLS: GROWW-INSPIRED AI RESEARCH VERDICT & ACTION PANEL */}
      <div className="lg:col-span-4 rounded-3xl bg-white border border-black/[0.06] p-6 flex flex-col justify-between gap-5">
        <div className="space-y-5">
          {/* Primary Run Action */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0071e3]">AI Research Verdict</span>
              <div className="flex items-center gap-2 tabular-nums">
                {qualityGate && (
                  <button
                    type="button"
                    onClick={() => onOpenQualityScorecard?.()}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-85',
                      qualityGate.criticalFailureOverride
                        ? 'bg-[#dc2626]/12 text-[#dc2626]'
                        : qualityGate.finalScore >= 90
                          ? 'bg-[#16a34a]/12 text-[#16a34a]'
                          : 'bg-[#d97706]/12 text-[#92400e]'
                    )}
                    title="Inspect 100-point Quality Gate Scorecard"
                  >
                    Quality {qualityGate.finalScore}/100
                  </button>
                )}
                {forecast && (
                  <span className="text-[11px] text-[#6e6e73]">
                    {forecast.confidence} confidence · {forecast.judge_reasoning?.evidence_strength || 'weak'} evidence
                  </span>
                )}
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={isRunning}
              onClick={onRunPipeline}
            >
              <Play className="w-4 h-4" />
              {isRunning ? 'Running 6 Analysts + Debate…' : forecast ? `Re-Run AI Analysis (${symbol})` : `Analyze ${symbol} Now`}
            </Button>

            {(runStatus?.status === 'failed' || runDetail?.recoverable) && !isRunning && (
              <Button variant="outline" size="sm" className="w-full" onClick={onResumeRun}>
                <RotateCcw className="w-3.5 h-3.5" />
                Resume From Last Checkpoint
              </Button>
            )}

            {quote?.freshness === 'stale' && (
              <label className="flex items-center gap-2 text-xs text-[#6e6e73] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={acknowledgeStale}
                  onChange={(e) => onToggleAcknowledgeStale(e.target.checked)}
                  className="accent-[#0071e3]"
                />
                Allow run on delayed/EOD quote
              </label>
            )}
          </div>

          {/* Forecast Score + Posture Highlight */}
          <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-3 tabular-nums">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <GlossaryTerm
                  term="Benchmark outperformance"
                  label="4-Week Beat-Market Odds"
                  currentValue={probPct !== null ? `${probPct}%` : 'Pending'}
                  className="text-[11px] font-medium text-[#6e6e73]"
                />
                <div className="text-3xl font-bold text-[#1d1d1f] mt-0.5">
                  {probPct !== null ? `${probPct}%` : '—'}
                </div>
              </div>

              <div className="text-right">
                <span className="text-[11px] text-[#6e6e73] block">Decision Verdict</span>
                <span
                  className={cn(
                    'inline-block mt-1 px-2.5 py-0.5 rounded-lg text-xs font-bold',
                    actionDecision?.verdict === 'YES' || suggestedQty > 0
                      ? 'bg-[#16a34a] text-white'
                      : actionDecision?.verdict === 'NO' || stance === 'bearish'
                        ? 'bg-[#dc2626] text-white'
                        : forecast
                          ? 'bg-[#d97706] text-white'
                          : 'bg-[#e5e7eb] text-[#1d1d1f]'
                  )}
                >
                  {postureLabel}
                </span>
              </div>
            </div>

            {probPct !== null && (
              <div className="h-2 rounded-full bg-[#e5e7eb] overflow-hidden relative">
                <div
                  className={cn(
                    'h-full rounded-full',
                    probPct >= 55 ? 'bg-[#16a34a]' : probPct >= 50 ? 'bg-[#0071e3]' : 'bg-[#d97706]'
                  )}
                  style={{ width: `${probPct}%` }}
                />
              </div>
            )}

            {/* Key Guardrail Numbers (Target Band / Volatility Stop / Highest Peak) */}
            {decisionCard && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-black/[0.06] text-xs">
                <div>
                  <span className="text-[10px] text-[#dc2626] font-semibold block">STOP FLOOR</span>
                  <span className="font-bold text-[#1d1d1f]">
                    {decisionCard.downsideScenario?.indicativeStopPrice
                      ? formatInr(decisionCard.downsideScenario.indicativeStopPrice)
                      : '—'}
                  </span>
                </div>
                <div className="text-center">
                  <span className="text-[10px] text-[#16a34a] font-semibold block">4W UPSIDE BAND</span>
                  <span className="font-bold text-[#1d1d1f]">
                    {decisionCard.upsideScenario?.indicativeTargetPrice
                      ? formatInr(decisionCard.upsideScenario.indicativeTargetPrice)
                      : '—'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-[#0071e3] font-semibold block">HIGHEST PEAK</span>
                  <span className="font-bold text-[#1d1d1f]">
                    {highestPeak?.observedPeak ? formatInr(highestPeak.observedPeak) : high52 ? formatInr(high52) : '—'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Plain-English Bottom Line + EN/HI Voice */}
          {forecast ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1d1d1f]">In Simple Words</span>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex rounded-lg bg-[#f5f5f7] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => onChangeSummaryLang('en')}
                      className={cn(
                        'px-2 py-0.5 rounded-md cursor-pointer',
                        summaryLang === 'en' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73]'
                      )}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSummaryLang('hi')}
                      className={cn(
                        'px-2 py-0.5 rounded-md cursor-pointer',
                        summaryLang === 'hi' ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold' : 'text-[#6e6e73]'
                      )}
                    >
                      हिन्दी
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const txt =
                        summaryLang === 'hi' && forecast.judge_reasoning?.plain_language_hindi
                          ? forecast.judge_reasoning.plain_language_hindi
                          : forecast.plain_language_summary || forecast.thesis;
                      onSpeakSummary(txt, summaryLang === 'hi' ? 'hi-IN' : 'en-IN');
                    }}
                    className="h-7 px-2.5 rounded-lg bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[11px] font-medium text-[#1d1d1f] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {speaking ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    {speaking ? 'Stop' : 'Listen'}
                  </button>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
                {summaryLang === 'hi'
                  ? forecast.judge_reasoning?.plain_language_hindi ||
                    `${symbol}: संभावित आउटपरफॉर्मेंस ${probPct !== null ? `${probPct}%` : 'रोका गया'}। यह केवल शैक्षिक पेपर रिसर्च है।`
                  : forecast.plain_language_summary || forecast.thesis}
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-black/[0.12] p-4 text-xs text-[#6e6e73] leading-relaxed">
              Click <strong className="text-[#1d1d1f]">Analyze {symbol} Now</strong> above to launch 6 independent specialist AI analysts, a 2-round Bull vs Bear debate, and a paper-portfolio risk check.
            </div>
          )}
        </div>

        {/* Bottom Guardrail Assurance */}
        <div className="pt-3 border-t border-black/[0.06] flex items-center gap-2 text-[11px] text-[#6e6e73]">
          <ShieldCheck className="w-4 h-4 text-[#16a34a] shrink-0" />
          <span>Educational paper portfolio only · Max 20% per stock · Zero fabricated numbers</span>
        </div>
      </div>
    </div>
  );
}
