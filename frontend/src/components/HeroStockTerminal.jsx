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
import {
  compute52WeekMetrics,
  computeDayRangeMetrics,
  computePeakDistance,
  normalizeSymbolCode,
  validateQuoteIntegrity,
} from '@/lib/marketRange';
import { cn, formatDelay, formatInr, formatSignedPct } from '@/lib/utils';

const TIMEFRAMES = [
  { id: '1W', label: '1W', count: 5 },
  { id: '1M', label: '1M', count: 22 },
  { id: '3M', label: '3M', count: 90 },
];

const ABBR_END_RE = /\b(?:Rs|Dr|Mr|Mrs|Ms|Vs|vs|Approx|approx|No|Fig|Ltd|Inc|Pvt|Co|e\.g|i\.e)\.$/;

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitSummaryBeats(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [];

  const sentences = [];
  let start = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '।') continue;
    const next = clean[i + 1];
    if (next !== ' ') continue;
    const slice = clean.slice(start, i + 1).trim();
    if (!slice) continue;
    // Skip decimal numbers (shouldn't have trailing space, but guard) and common abbreviations
    if (ch === '.' && ABBR_END_RE.test(slice)) continue;
    const afterSpace = clean[i + 2] || '';
    if (!/[A-Z0-9₹\u0900-\u097F]/.test(afterSpace)) continue;
    sentences.push(slice);
    start = i + 2;
  }
  const tail = clean.slice(start).trim();
  if (tail) sentences.push(tail);

  if (sentences.length <= 1) return [clean];
  if (sentences.length <= 3) return sentences;

  // Group into at most 3 calm visual beats for effortless scanning
  return [
    sentences.slice(0, 2).join(' '),
    sentences.slice(2, -1).join(' '),
    sentences[sentences.length - 1],
  ].filter(Boolean);
}

const POSITIVE_PHRASES = [
  'solid relative momentum',
  'strong relative momentum',
  'positive relative momentum',
  'short-term trend remains positive',
  'trend remains positive',
  'remains positive',
  'beaten the broader market benchmark',
  'beaten the broader market',
  'outperformed the broader market',
  'outperformed NIFTY 50',
  'outperforming',
  'outperformed',
  'ahead of NIFTY 50',
  'fresh defense contract wins',
  'contract wins',
  'strong technical indicators',
  'strong technical',
  'technical strength',
  'moderately confident bullish stance',
  'bullish stance',
  'bullish momentum',
  'positive momentum',
  'healthy momentum',
  'upward momentum',
  'constructive setup',
  'paper buy eligible',
  'paper buy',
  'favorable risk-reward',
  'buying interest',
  'buying pressure',
  'supportive volume',
  'volume expansion',
  'steady growth',
  'earnings growth',
  'strong support',
  'above SMA-20',
  'above key moving averages',
  'upside potential',
  'uptrend',
  'bullish',
];

const CAUTION_PHRASES = [
  'nearing overbought levels',
  'overbought levels',
  'overbought territory',
  'overheated zone',
  'overbought',
  'overheated',
  'overstretched',
  'valuation scrutiny',
  'high valuation',
  'execution risks',
  'execution risk',
  'execution speeds',
  'execution speed',
  'bearish posture',
  'bearish stance',
  'bearish momentum',
  'bearish',
  'below SMA-20',
  'downside risk',
  'elevated risk',
  'pullback risk',
  'high volatility',
  'sharp drawdown',
  'drawdown',
  'pullback',
  'stop-loss',
  'stop floor',
  'insufficient evidence',
  'insufficient data',
  'avoid entry',
  'stay in cash',
  'wait in cash',
  'withheld',
  'risk cap',
  'disclosure gap',
  'data gaps',
  'data gap',
  'missing audited',
  'not available',
  'unverified',
  'quarantined',
  'underperforming',
  'underperformed',
  'downtrend',
  'selling pressure',
  'mixed signals',
  'headwinds',
  'headwind',
  'uncertainty',
  'caution',
  'volatility',
  'risks',
  'risk',
];

const HINDI_POSITIVE = [
  'मजबूत गति',
  'मजबूत',
  'सकारात्मक रुख',
  'सकारात्मक',
  'बेहतर प्रदर्शन',
  'पेपर खरीदारी',
  'तेज़ी',
  'तेजी',
  'बढ़त',
  'अनुकूल',
];

const HINDI_CAUTION = [
  'अधिक खरीदा',
  'नकदी में प्रतीक्षा',
  'अपर्याप्त डेटा',
  'मूल्यांकन चिंता',
  'रोका गया',
  'सावधानी',
  'जोखिम',
  'गिरावट',
  'मंदी',
];

function buildSummaryHighlighterRegex(symbol) {
  const posPattern = POSITIVE_PHRASES.map(escapeRegExp).join('|');
  const cautPattern = CAUTION_PHRASES.map(escapeRegExp).join('|');
  const hiPosPattern = HINDI_POSITIVE.map(escapeRegExp).join('|');
  const hiCautPattern = HINDI_CAUTION.map(escapeRegExp).join('|');
  const symPattern = symbol ? `|\\b${escapeRegExp(symbol)}\\b` : '';

  const metricPattern = [
    '₹\\s?[\\d,]+(?:\\.\\d+)?',
    '[+-]?\\d+(?:\\.\\d+)?%',
    '\\b\\d+(?:\\.\\d+)?×',
    '\\b\\d+\\s+(?:trading\\s+sessions?|sessions?|weeks?|days?|months?|qty|shares?|सत्र)\\b',
    '\\b(?:NIFTY\\s?50|RSI-14|RSI|MACD|SMA-20|SMA-50|EMA-20|P\\/E|P\\/B|ROE|ROCE|GNPA|4-week|20-day|52-week)\\b',
  ].join('|');

  return new RegExp(
    `(\\b(?:${posPattern})\\b|${hiPosPattern})|(\\b(?:${cautPattern})\\b|${hiCautPattern})|(${metricPattern}${symPattern})`,
    'gi'
  );
}

function renderHighlightedParagraph(text, regex, beatKey) {
  if (!text) return null;
  const nodes = [];
  let lastIndex = 0;
  regex.lastIndex = 0;

  let match;
  let partIdx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (!match[0]) break;
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const [full, posHit, cautHit] = match;
    if (posHit) {
      nodes.push(
        <mark
          key={`${beatKey}-${partIdx}`}
          className="bg-[#16a34a]/[0.10] text-[#14532d] font-semibold px-1 py-px rounded-[5px]"
        >
          {full}
        </mark>
      );
    } else if (cautHit) {
      nodes.push(
        <mark
          key={`${beatKey}-${partIdx}`}
          className="bg-[#d97706]/[0.12] text-[#92400e] font-semibold px-1 py-px rounded-[5px]"
        >
          {full}
        </mark>
      );
    } else {
      nodes.push(
        <strong
          key={`${beatKey}-${partIdx}`}
          className="font-semibold text-[#1d1d1f] tabular-nums"
        >
          {full}
        </strong>
      );
    }
    lastIndex = match.index + full.length;
    partIdx += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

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

  const expectedExchange = instrument?.exchange || 'NSE';
  const quoteIntegrity = useMemo(
    () => validateQuoteIntegrity({ symbol, exchange: expectedExchange, quote }),
    [symbol, expectedExchange, quote]
  );
  const range52 = useMemo(
    () => compute52WeekMetrics({ symbol, exchange: expectedExchange, quote }),
    [symbol, expectedExchange, quote]
  );
  const dayRange = useMemo(
    () => computeDayRangeMetrics({ symbol, exchange: expectedExchange, quote }),
    [symbol, expectedExchange, quote]
  );

  const scopedDecisionCard =
    decisionCard && (!decisionCard.symbol || normalizeSymbolCode(decisionCard.symbol) === normalizeSymbolCode(symbol))
      ? decisionCard
      : null;

  const hoveredPoint = chart && hoverIdx !== null ? chart.points[hoverIdx] : null;
  const lastClose = quoteIntegrity.valid ? quoteIntegrity.lastPrice : null;
  const prevClose = quoteIntegrity.valid ? quote?.previousClose ?? null : null;
  const absChange =
    quoteIntegrity.valid && typeof quote?.change === 'number'
      ? quote.change
      : lastClose && prevClose
        ? lastClose - prevClose
        : null;
  const changePct =
    quoteIntegrity.valid
      ? (quote?.changePct ?? (absChange !== null && prevClose ? (absChange / prevClose) * 100 : null))
      : null;
  const isUpToday = (changePct ?? 0) >= 0;

  // Day High / Low & 52W High / Low (strictly verified against symbol, exchange & timestamp)
  const dayHigh = dayRange.dayHigh;
  const dayLow = dayRange.dayLow;
  const dayPosPct = dayRange.dayPositionPct;
  const high52 = range52.high52;
  const low52 = range52.low52;
  const pos52Pct = range52.rangePositionPct;

  const probPct =
    forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
      ? Number((forecast.probability_outperform * 100).toFixed(1))
      : null;
  const stance = forecast?.judge_reasoning?.stance || null;
  const actionDecision = scopedDecisionCard?.actionSummary?.yesNoDecision || null;
  const highestPeak = scopedDecisionCard?.actionSummary?.highestPeak || null;
  const suggestedQty = scopedDecisionCard?.riskPlan?.suggestedPosition?.quantity || 0;

  const isBuyVerdict = actionDecision?.verdict === 'YES' || suggestedQty > 0;
  const isNoVerdict = actionDecision?.verdict === 'NO' || stance === 'bearish' || stance === 'insufficient_evidence';
  const isWithheldVerdict =
    stance === 'insufficient_evidence' || /withheld|insufficient/i.test(actionDecision?.badge || '');

  const verdictCode = !forecast && !scopedDecisionCard
    ? null
    : isBuyVerdict
      ? 'YES'
      : isNoVerdict
        ? 'NO'
        : 'HOLD';

  const verdictActionText = !forecast && !scopedDecisionCard
    ? 'Ready to Analyze'
    : isBuyVerdict
      ? suggestedQty > 0
        ? `Paper Buy (${suggestedQty} qty)`
        : 'Paper Buy Eligible'
      : isWithheldVerdict
        ? 'Withheld (Low Data)'
        : isNoVerdict
          ? 'Avoid · Stay in Cash'
          : /risk cap/i.test(actionDecision?.badge || '')
            ? 'Risk Cap Blocked'
            : 'Wait in Cash';

  const oddsInterpreter =
    probPct === null
      ? 'Awaiting run'
      : probPct >= 60
        ? 'Favorable edge vs index'
        : probPct >= 52
          ? 'Modest edge vs index'
          : probPct >= 48
            ? 'Near coin-flip'
            : 'Trails index odds';

  const stopPrice = scopedDecisionCard?.downsideScenario?.indicativeStopPrice ?? null;
  const targetPrice = scopedDecisionCard?.upsideScenario?.indicativeTargetPrice ?? null;
  const peakPrice = highestPeak?.observedPeak ?? high52 ?? null;
  const peakMetrics = useMemo(
    () =>
      computePeakDistance({
        symbol,
        exchange: expectedExchange,
        quote,
        observedPeak: peakPrice,
        high52,
      }),
    [symbol, expectedExchange, quote, peakPrice, high52]
  );

  const stopDeltaPct =
    stopPrice && lastClose ? ((stopPrice - lastClose) / lastClose) * 100 : null;
  const targetDeltaPct =
    targetPrice && lastClose ? ((targetPrice - lastClose) / lastClose) * 100 : null;
  const peakDeltaPct = peakMetrics.pctFromPeak;

  const summaryRawText = useMemo(() => {
    if (!forecast) return '';
    if (summaryLang === 'hi') {
      return (
        forecast.judge_reasoning?.plain_language_hindi ||
        `${symbol}: संभावित आउटपरफॉर्मेंस ${probPct !== null ? `${probPct}%` : 'रोका गया'}। यह केवल शैक्षिक पेपर रिसर्च है।`
      );
    }
    return forecast.plain_language_summary || forecast.thesis || '';
  }, [forecast, summaryLang, symbol, probPct]);

  const summaryBeats = useMemo(() => splitSummaryBeats(summaryRawText), [summaryRawText]);
  const summaryHighlighter = useMemo(() => buildSummaryHighlighterRegex(symbol), [symbol]);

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
              <span className="font-semibold text-[#0071e3]">
                {quoteIntegrity.exchange}: {symbol}
              </span>
              <span aria-hidden="true">·</span>
              <span>{instrument?.sector || 'Listed Equity'}</span>
              <span aria-hidden="true">·</span>
              <span
                className={cn(
                  'font-medium',
                  quoteIntegrity.isLive
                    ? 'text-[#16a34a]'
                    : quoteIntegrity.isDelayed
                      ? 'text-[#0071e3]'
                      : quoteIntegrity.isStale
                        ? 'text-[#d97706]'
                        : 'text-[#dc2626]'
                )}
              >
                {quoteIntegrity.isLive
                  ? `Live (${quoteIntegrity.ageLabel || formatDelay(quote?.delaySeconds)})`
                  : quoteIntegrity.isDelayed
                    ? `Delayed (${quoteIntegrity.ageLabel || formatDelay(quote?.delaySeconds)})`
                    : quoteIntegrity.isStale
                      ? `Stale / EOD (${quoteIntegrity.ageLabel || formatDelay(quote?.delaySeconds)})`
                      : `Unavailable (${quoteIntegrity.reason})`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {quoteIntegrity.timestampIst ? `Updated ${quoteIntegrity.timestampIst}` : 'Timestamp unavailable'}
              </span>
              {quoteIntegrity.source && quoteIntegrity.source !== 'UNAVAILABLE' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{quoteIntegrity.source}</span>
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
                {overviewLoading
                  ? 'Loading…'
                  : hoveredPoint && !chart?.isBenchMode
                    ? formatInr(hoveredPoint.close)
                    : quoteIntegrity.isUnavailable
                      ? 'Unavailable'
                      : formatInr(lastClose)}
              </span>

              {hoveredPoint ? (
                <span className={cn('inline-flex items-center gap-1 text-base sm:text-lg font-semibold', hoveredPoint.periodPct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                  {hoveredPoint.periodPct >= 0 ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
                  {hoveredPoint.periodPct >= 0 ? '+' : ''}
                  {hoveredPoint.periodPct.toFixed(2)}% ({hoveredPoint.date})
                </span>
              ) : quoteIntegrity.isUnavailable ? (
                <span className="text-xs font-medium text-[#dc2626]">
                  {quoteIntegrity.reason}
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
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#6e6e73]">
              <span>Today’s Range ({dayRange.exchange}: {dayRange.symbol})</span>
              {quoteIntegrity.valid && quote?.open ? (
                <span>Open {formatInr(quote.open)}</span>
              ) : (
                <span className="text-[#dc2626]">{dayRange.isUnavailable ? 'Unavailable' : 'Open —'}</span>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <span className="text-[11px] font-medium text-[#dc2626] block">TODAY’S LOW</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {dayLow ? formatInr(dayLow) : '—'}
                </span>
                {dayRange.available && dayRange.pctFromDayLow !== null && (
                  <span className="text-[11px] font-medium text-[#16a34a] block mt-0.5">
                    {formatSignedPct(dayRange.pctFromDayLow)} above low
                  </span>
                )}
              </div>
              <div className="text-right">
                <span className="text-[11px] font-medium text-[#16a34a] block">TODAY’S HIGH</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {dayHigh ? formatInr(dayHigh) : '—'}
                </span>
                {dayRange.available && dayRange.pctFromDayHigh !== null && (
                  <span className={cn('text-[11px] font-medium block mt-0.5', dayRange.pctFromDayHigh >= 0 ? 'text-[#16a34a]' : 'text-[#d97706]')}>
                    {formatSignedPct(dayRange.pctFromDayHigh)} vs high
                  </span>
                )}
              </div>
            </div>
            {dayPosPct !== null ? (
              <div className="relative h-2 rounded-full bg-[#e5e7eb]">
                <div
                  className="absolute top-1/2 -translate-y-1/2 -ml-1.5 w-3 h-3 rounded-full bg-[#1d1d1f] border-2 border-white shadow-xs"
                  style={{ left: `${dayPosPct}%` }}
                  title={`Current price is at ${dayPosPct.toFixed(0)}% of today's range`}
                />
              </div>
            ) : (
              <p className="text-[11px] text-[#86868b]">{dayRange.reason}</p>
            )}
          </div>

          {/* 52-Week High & Low Highlight */}
          <div className="rounded-2xl bg-[#fafafa] border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#6e6e73]">
              <span>52-Week Range ({range52.exchange}: {range52.symbol})</span>
              {range52.available && pos52Pct !== null ? (
                <span className={cn(range52.isStale ? 'text-[#d97706]' : 'text-[#6e6e73]')}>
                  Range pos: {pos52Pct.toFixed(0)}%
                </span>
              ) : (
                <span className="text-[#dc2626] font-medium">Unavailable</span>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <span className="text-[11px] font-medium text-[#dc2626] block">52W LOWEST</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {low52 ? formatInr(low52) : '—'}
                </span>
                <span className={cn('text-[11px] font-semibold block mt-0.5', range52.available && (range52.pctAbove52WLow ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#86868b]')}>
                  {range52.available && range52.pctAbove52WLow !== null
                    ? `${formatSignedPct(range52.pctAbove52WLow)} vs 52W low`
                    : '—'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11px] font-medium text-[#16a34a] block">52W HIGHEST</span>
                <span className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
                  {high52 ? formatInr(high52) : '—'}
                </span>
                <span className={cn('text-[11px] font-semibold block mt-0.5', range52.available ? (range52.pctBelow52WHigh >= -3 ? 'text-[#16a34a]' : 'text-[#d97706]') : 'text-[#86868b]')}>
                  {range52.available && range52.pctBelow52WHigh !== null
                    ? `${formatSignedPct(range52.pctBelow52WHigh)} vs 52W high`
                    : '—'}
                </span>
              </div>
            </div>
            {range52.available && pos52Pct !== null && (
              <div className="relative h-2 rounded-full bg-[#e5e7eb]">
                <div
                  className="h-full rounded-full bg-[#0071e3]/35"
                  style={{ width: `${pos52Pct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -ml-1.5 w-3 h-3 rounded-full bg-[#0071e3] border-2 border-white shadow-xs"
                  style={{ left: `${pos52Pct}%` }}
                  title={`52W range position: ${pos52Pct.toFixed(1)}%`}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6e6e73] pt-0.5">
              <span>
                {range52.timestampIst ? `Updated ${range52.timestampIst}` : 'Timestamp unavailable'}
              </span>
              <span className={cn(
                'font-medium',
                !range52.available || range52.isUnavailable
                  ? 'text-[#dc2626]'
                  : range52.isStale
                    ? 'text-[#d97706]'
                    : 'text-[#16a34a]'
              )}>
                {!range52.available
                  ? range52.reason
                  : range52.isStale
                    ? `Stale / EOD${range52.ageLabel ? ` · ${range52.ageLabel}` : ''}`
                    : range52.isDelayed
                      ? `Delayed · ${range52.source}`
                      : `Verified · ${range52.source}`}
              </span>
            </div>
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

      {/* RIGHT 4 COLS: CALM INSTITUTIONAL VERDICT & PLAIN-ENGLISH RESEARCH BRIEF */}
      <div className="lg:col-span-4 rounded-3xl bg-white border border-black/[0.06] p-6 flex flex-col justify-between gap-5">
        <div className="space-y-4">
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
                      'px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-85 whitespace-nowrap shrink-0',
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
                  <span className="text-[11px] text-[#6e6e73] whitespace-nowrap">
                    {forecast.confidence} conf. · {forecast.judge_reasoning?.evidence_strength || 'weak'} evidence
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

          {/* 1. CLEAN INSTITUTIONAL DECISION & BEAT-MARKET ODDS SHEET (NO CANDY PILLS OR RAINBOW CAPS) */}
          <div className="rounded-2xl bg-[#fbfbfd] border border-black/[0.06] overflow-hidden tabular-nums">
            {/* Band A: Unboxed Editorial Verdict Header */}
            <div className="px-4 pt-3.5 pb-3 border-b border-black/[0.06]">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#6e6e73]">
                <span>Decision Verdict</span>
                <span>20-session horizon</span>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'w-2 h-2 rounded-full shrink-0',
                    verdictCode === 'YES'
                      ? 'bg-[#16a34a]'
                      : verdictCode === 'NO'
                        ? 'bg-[#dc2626]'
                        : verdictCode === 'HOLD'
                          ? 'bg-[#d97706]'
                          : 'bg-[#9ca3af]'
                  )}
                />
                <div className="text-[15px] sm:text-base font-bold tracking-[-0.015em] text-[#1d1d1f] leading-snug">
                  {verdictCode && (
                    <>
                      <span
                        className={cn(
                          verdictCode === 'YES'
                            ? 'text-[#15803d]'
                            : verdictCode === 'NO'
                              ? 'text-[#dc2626]'
                              : 'text-[#b45309]'
                        )}
                      >
                        {verdictCode}
                      </span>
                      <span className="mx-1.5 text-black/20 font-normal">·</span>
                    </>
                  )}
                  <span>{verdictActionText}</span>
                </div>
              </div>
            </div>

            {/* Band B: Calibrated Probability vs 50% Coin-Flip Benchmark */}
            <div className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <GlossaryTerm
                  term="Benchmark outperformance"
                  label="4W Beat-NIFTY Odds"
                  currentValue={probPct !== null ? `${probPct}%` : 'Pending'}
                  className="text-xs font-medium text-[#52525b] whitespace-nowrap"
                />
                <span
                  className={cn(
                    'text-[11px] font-medium whitespace-nowrap',
                    probPct === null
                      ? 'text-[#86868b]'
                      : probPct >= 55
                        ? 'text-[#15803d]'
                        : probPct >= 50
                          ? 'text-[#0071e3]'
                          : 'text-[#b45309]'
                  )}
                >
                  {oddsInterpreter}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[28px] leading-none font-bold tracking-[-0.03em] text-[#1d1d1f]">
                  {probPct !== null ? `${probPct}%` : '—'}
                </span>
                <span className="text-[11px] text-[#6e6e73]">
                  vs 50% coin-flip
                </span>
              </div>

              {probPct !== null && (
                <div className="space-y-1">
                  <div className="relative h-1.5 rounded-full bg-black/[0.07]">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-300',
                        probPct >= 55 ? 'bg-[#16a34a]' : probPct >= 50 ? 'bg-[#0071e3]' : 'bg-[#d97706]'
                      )}
                      style={{ width: `${Math.max(3, Math.min(100, probPct))}%` }}
                    />
                    <span
                      aria-hidden="true"
                      title="50% Coin-Flip Benchmark"
                      className="absolute left-1/2 -top-0.5 -bottom-0.5 w-px bg-[#1d1d1f]/30"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#86868b]">
                    <span>0%</span>
                    <span>50% benchmark</span>
                    <span>100%</span>
                  </div>
                </div>
              )}
            </div>

            {/* Band C: Hairline-Divided Key Price Guardrails */}
            {scopedDecisionCard && (
              <div className="grid grid-cols-3 border-t border-black/[0.06] divide-x divide-black/[0.06] bg-white">
                <div className="px-3 py-3 text-left min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6e6e73] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#dc2626] shrink-0" />
                    Stop floor
                  </span>
                  <span className="text-[13px] sm:text-sm font-bold text-[#1d1d1f] block mt-0.5 truncate">
                    {stopPrice ? formatInr(stopPrice) : '—'}
                  </span>
                  <span className="text-[10px] text-[#dc2626]/85 block mt-0.5 truncate">
                    {stopDeltaPct !== null ? `${stopDeltaPct.toFixed(1)}% risk cap` : 'Downside exit'}
                  </span>
                </div>

                <div className="px-3 py-3 text-left min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6e6e73] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] shrink-0" />
                    4W target
                  </span>
                  <span className="text-[13px] sm:text-sm font-bold text-[#1d1d1f] block mt-0.5 truncate">
                    {targetPrice ? formatInr(targetPrice) : '—'}
                  </span>
                  <span className="text-[10px] text-[#15803d] block mt-0.5 truncate">
                    {targetDeltaPct !== null ? `${targetDeltaPct >= 0 ? '+' : ''}${targetDeltaPct.toFixed(1)}% upside` : 'Bull scenario'}
                  </span>
                </div>

                <div className="px-3 py-3 text-left min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6e6e73] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0071e3] shrink-0" />
                    Prior peak
                  </span>
                  <span className="text-[13px] sm:text-sm font-bold text-[#1d1d1f] block mt-0.5 truncate">
                    {peakMetrics.peakPrice ? formatInr(peakMetrics.peakPrice) : peakPrice ? formatInr(peakPrice) : '—'}
                  </span>
                  <span className={cn('text-[10px] block mt-0.5 truncate', peakMetrics.isStale ? 'text-[#d97706]' : 'text-[#6e6e73]')}>
                    {peakDeltaPct !== null
                      ? `${formatSignedPct(peakDeltaPct)} vs peak`
                      : peakMetrics.reason || 'Observed high'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 2. HIGHLIGHTED "IN SIMPLE WORDS" BRIEF WITH SMART INLINE KEY-PHRASE EMPHASIS */}
          {forecast ? (
            <div className="rounded-2xl bg-[#f5f7fb] border border-[#0071e3]/[0.12] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/[0.06]">
                <span className="text-xs font-bold text-[#1d1d1f] tracking-[-0.01em] whitespace-nowrap">
                  In Simple Words
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex rounded-lg bg-white border border-black/[0.06] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => onChangeSummaryLang('en')}
                      className={cn(
                        'px-2 py-0.5 rounded-md cursor-pointer transition-colors whitespace-nowrap shrink-0',
                        summaryLang === 'en' ? 'bg-[#1d1d1f] text-white font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                      )}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSummaryLang('hi')}
                      className={cn(
                        'px-2 py-0.5 rounded-md cursor-pointer transition-colors whitespace-nowrap shrink-0',
                        summaryLang === 'hi' ? 'bg-[#1d1d1f] text-white font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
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
                    className="h-7 px-2.5 rounded-lg bg-white border border-black/[0.06] hover:bg-[#eef1f6] text-[11px] font-medium text-[#1d1d1f] inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    {speaking ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    {speaking ? 'Stop' : 'Listen'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-[13px] sm:text-sm text-[#2c2c2e] leading-[1.65]">
                {summaryBeats.map((beat, idx) => (
                  <p key={idx}>{renderHighlightedParagraph(beat, summaryHighlighter, `beat-${idx}`)}</p>
                ))}
              </div>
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
