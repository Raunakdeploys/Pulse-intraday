import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { RevealBlock, ScaleMeter } from '@/components/ScrollReveal';
import { Button } from '@/components/ui/button';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';
import { LaserCollection } from '@/shaders/laser/LaserCollection';

const HERO_TICKERS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

const HOW_IT_WORKS_STEPS = [
  {
    num: '01',
    icon: Eye,
    title: 'Watch the day unfold',
    summary: 'Follow a real NSE trading session from 09:15 to 15:30 as green and red five-minute bars show who has control—buyers or sellers.',
    metric: '72 bars',
    metricNote: 'five-minute slices every market day',
  },
  {
    num: '02',
    icon: Compass,
    title: 'Check the stock health score',
    summary: 'Turn bumpy price moves into one simple 0–100 score built from trend clarity, crowd volume push, and calm stop-loss room.',
    metric: '3 signals',
    metricNote: 'computed live from real NSE quotes',
  },
  {
    num: '03',
    icon: Sparkles,
    title: 'Write your plan & ask Gemini',
    summary: 'Log entries in seconds, turn on price alerts, and run a two-sided Bull vs Bear check so you never trade on a guess.',
    metric: '6 analysts',
    metricNote: 'weighing upside, risk & sizing rules',
  },
];

const SESSION_PHASES = [
  {
    id: 'morning',
    label: '09:15 · Morning Open',
    startIdx: 0,
    endIdx: 21,
    tip: 'Overnight orders meet fresh demand—prices swing fastest in the first ninety minutes.',
    rule: 'Wait for the first 15 minutes to settle before picking a direction.',
  },
  {
    id: 'midday',
    label: '11:00 · Midday Test',
    startIdx: 21,
    endIdx: 51,
    tip: 'Lunch-hour volume slows down while prices retest earlier support or drift sideways.',
    rule: 'Skip tiny chop in the middle; look only for clean bounces off key levels.',
  },
  {
    id: 'close',
    label: '13:30 · Closing Push',
    startIdx: 51,
    endIdx: 72,
    tip: 'Intraday trades wrap up and big funds lock final positioning heading into the 15:30 bell.',
    rule: 'Respect your profit target and save a 1-line note on what happened.',
  },
];

const TIMELINE_MILESTONES = [
  { threshold: 0.15, step: '09:15', label: 'Opening Range', desc: 'Compare open vs yesterday’s close.' },
  { threshold: 0.4, step: '11:00', label: 'Calm Sizing', desc: 'Mark entry, stop line & target.' },
  { threshold: 0.68, step: '13:30', label: 'Alert Guard', desc: 'Let alerts watch support zones.' },
  { threshold: 0.88, step: '15:30', label: 'EOD Review', desc: 'Save your card & ask Gemini.' },
];

function computeSessionMetrics(intraday, quote) {
  const bars = Array.isArray(intraday?.bars) ? intraday.bars : [];
  const lastPrice = Number(intraday?.lastPrice ?? quote?.lastPrice ?? 0);
  const prevClose = Number(intraday?.previousClose ?? quote?.previousClose ?? lastPrice);
  const dayHigh = Number(intraday?.high ?? quote?.high ?? lastPrice);
  const dayLow = Number(intraday?.low ?? quote?.low ?? lastPrice);
  const changePct = Number(intraday?.changePct ?? quote?.changePct ?? 0);

  if (!bars.length || !lastPrice) {
    return {
      overallScore: 74,
      trendScore: 72,
      volumeScore: 76,
      cushionScore: 74,
      swingPct: 0.85,
      greenPct: 54,
      verdictLabel: 'Balanced Session',
      verdictSummary: 'Connects directly to real NSE 5-minute bars to grade trend strength, volume push, and volatility room.',
      bullLine: 'Buyers are defending yesterday’s close while steady volume holds across key morning bars.',
      bearLine: 'Sideways midday pockets can shake out tight stop-losses if you enter late.',
      supportPrice: 0,
      resistancePrice: 0,
    };
  }

  let greenCount = 0;
  let upVolume = 0;
  let totalVolume = 0;
  let abovePrevCount = 0;

  for (const bar of bars) {
    const o = Number(bar.open ?? bar.close ?? lastPrice);
    const c = Number(bar.close ?? lastPrice);
    const v = Math.max(1, Number(bar.volume ?? 100));
    totalVolume += v;
    if (c >= o) {
      greenCount += 1;
      upVolume += v;
    }
    if (prevClose > 0 && c >= prevClose) {
      abovePrevCount += 1;
    }
  }

  const greenPct = Math.round((greenCount / bars.length) * 100);
  const dominance = Math.abs(abovePrevCount / bars.length - 0.5) * 2;
  const directionalLift = Math.min(1, Math.abs(changePct) / 2.2);
  const trendScore = Math.round(Math.min(96, Math.max(34, 44 + dominance * 32 + directionalLift * 20)));

  const volShare = totalVolume > 0 ? upVolume / totalVolume : 0.5;
  const volAlignment = changePct >= 0 ? volShare : 1 - volShare;
  const volumeScore = Math.round(Math.min(95, Math.max(38, 42 + volAlignment * 52)));

  const swingPct = lastPrice > 0 ? ((Math.max(dayHigh, lastPrice) - Math.min(dayLow, lastPrice)) / lastPrice) * 100 : 0;
  const cushionScore = Math.round(Math.min(95, Math.max(36, 92 - swingPct * 11)));

  const overallScore = Math.round(trendScore * 0.4 + volumeScore * 0.3 + cushionScore * 0.3);

  let verdictLabel = 'Balanced Watch';
  let verdictSummary = 'Price sits near yesterday’s baseline with moderate volume—good for waiting on a clean breakout.';
  if (overallScore >= 76 && changePct >= 0) {
    verdictLabel = 'Steady Upward Push';
    verdictSummary = 'Buyers hold control above yesterday’s close with healthy volume backing the climb.';
  } else if (overallScore >= 76 && changePct < 0) {
    verdictLabel = 'Clear Downward Slide';
    verdictSummary = 'Sellers control most 5-minute bars; wait for price to stop making lower lows first.';
  } else if (swingPct > 2.4) {
    verdictLabel = 'Wide Swings — Size Smaller';
    verdictSummary = 'Today’s high-to-low range is wider than usual, so give stop-losses extra breathing room.';
  }

  const bullLine =
    changePct >= 0
      ? `Holding ${formatSignedPct(changePct)} above yesterday’s close (${formatIndex(prevClose)}), with ${greenPct}% green bars showing steady demand.`
      : `Approaching intraday floor near ${formatIndex(dayLow)}, where patient buyers could spark a bounce toward ${formatIndex(prevClose)}.`;

  const bearLine =
    swingPct > 2.0
      ? `Wide ${swingPct.toFixed(2)}% intraday swing can stop out tight entries before the move completes.`
      : `Overhead supply near ${formatIndex(dayHigh)} could slow buyers down if closing volume fades.`;

  return {
    overallScore,
    trendScore,
    volumeScore,
    cushionScore,
    swingPct,
    greenPct,
    verdictLabel,
    verdictSummary,
    bullLine,
    bearLine,
    supportPrice: dayLow,
    resistancePrice: dayHigh,
  };
}

function computePhaseStats(bars, phase, fallbackPrice) {
  if (!Array.isArray(bars) || !bars.length) {
    return {
      peakTime: '09:30 IST',
      greenShare: 54,
      phaseMovePct: 0.35,
      sliceBars: [],
    };
  }
  const slice = bars.slice(phase.startIdx, Math.min(bars.length, phase.endIdx));
  if (!slice.length) {
    return { peakTime: '10:00 IST', greenShare: 50, phaseMovePct: 0, sliceBars: [] };
  }
  let peakBar = slice[0];
  let green = 0;
  let maxVol = 1;
  for (const b of slice) {
    const v = Number(b.volume || 1);
    if (v > Number(peakBar.volume || 0)) peakBar = b;
    if (v > maxVol) maxVol = v;
    if (Number(b.close || 0) >= Number(b.open || 0)) green += 1;
  }
  const firstOpen = Number(slice[0].open ?? slice[0].close ?? fallbackPrice) || 1;
  const lastClose = Number(slice[slice.length - 1].close ?? firstOpen);
  const phaseMovePct = ((lastClose - firstOpen) / firstOpen) * 100;

  const sliceBars = slice.map((b) => ({
    time: b.time,
    ratio: Math.max(0.18, Number(b.volume || 1) / maxVol),
    up: Number(b.close || 0) >= Number(b.open || 0),
  }));

  return {
    peakTime: `${peakBar.time || '10:00'} IST`,
    greenShare: Math.round((green / slice.length) * 100),
    phaseMovePct,
    sliceBars,
  };
}

export default function GuideLandingPage({
  selectedSymbol,
  onSelectSymbol,
  intradayPayload,
  intradayLoading,
  reducedMotion,
  isAuthenticated,
  onEnterWorkspace,
  onOpenAuth,
  onOpenDemo,
  onLaunchAnalyzer,
  launchingAnalyzer,
  onBackToShowcase,
}) {
  const heroStageRef = useRef(null);
  const flowsRef = useRef(null);

  const [scorerInput, setScorerInput] = useState(selectedSymbol || 'NIFTY 50');
  const [selectedPhaseId, setSelectedPhaseId] = useState('morning');
  const [flowProgress, setFlowProgress] = useState(0.24);

  useEffect(() => {
    setScorerInput(selectedSymbol || 'NIFTY 50');
  }, [selectedSymbol]);

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;
  const pctChange = Number(intraday?.changePct ?? quote?.changePct ?? 0);
  const isUp = pctChange >= 0;

  const metrics = useMemo(() => computeSessionMetrics(intraday, quote), [intraday, quote]);
  const activePhase = useMemo(
    () => SESSION_PHASES.find((p) => p.id === selectedPhaseId) || SESSION_PHASES[0],
    [selectedPhaseId]
  );
  const phaseStats = useMemo(
    () => computePhaseStats(intraday?.bars, activePhase, intraday?.lastPrice ?? quote?.lastPrice ?? 1),
    [intraday, activePhase, quote]
  );

  // Bidirectional scroll scrubber for Session Flows meter
  useEffect(() => {
    let rafId = null;
    const updateOnScroll = () => {
      rafId = null;
      if (!flowsRef.current) return;
      const vh = window.innerHeight || 800;
      const r = flowsRef.current.getBoundingClientRect();
      const p = Math.min(1, Math.max(0.12, (vh * 0.85 - r.top) / (vh * 0.65)));
      setFlowProgress(p);
    };
    const onScroll = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(updateOnScroll);
    };
    updateOnScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const forwardHeroPointer = (event) => {
    const host = heroStageRef.current?.querySelector('.laser-variant');
    if (!host || event.target === host) return;
    host.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: event.clientX,
        clientY: event.clientY,
        bubbles: false,
      })
    );
  };

  const resetHeroPointer = (event) => {
    const host = heroStageRef.current?.querySelector('.laser-variant');
    if (!host || event.target === host) return;
    host.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
  };

  const handleScoreSubmit = (e) => {
    e?.preventDefault();
    const cleaned = String(scorerInput || '').trim().toUpperCase();
    if (cleaned) onSelectSymbol(cleaned);
  };

  return (
    <div className="bg-[#09090b] text-white min-h-screen">
      {/* FULL DARK TELEMETRY HERO WITH VANISHING ARRAY LASER */}
      <section
        ref={heroStageRef}
        onPointerMove={forwardHeroPointer}
        onPointerLeave={resetHeroPointer}
        className="relative overflow-hidden bg-[#020305]"
      >
        <div className="absolute inset-0 z-0">
          <div className="shader-frame">
            <LaserCollection
              variant="vanishing-array"
              speed={1.08}
              size={1.55}
              length={1.65}
              density={1.25}
              opacity={1.00}
              hue={0}
              saturation={1.18}
              brightness={1.55}
            />
          </div>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[#09090b]/35 via-transparent to-[#09090b]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_left_center,rgba(9,9,11,0.48)_0%,transparent_60%)]"
        />

        <div className="relative z-10 mx-auto max-w-[1280px] px-6 pt-14 pb-18 sm:pt-20 sm:pb-24 lg:px-10">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <button
              type="button"
              onClick={onBackToShowcase}
              className="glass-btn h-8.5 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-medium text-[#d1d1d6] bg-white/[0.08] border border-white/18 hover:bg-white/[0.16] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to showcase
            </button>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-[#a1a1a6] font-medium">{selectedSymbol}</span>
              <span className="text-white font-semibold">
                {intradayLoading ? 'Loading…' : formatIndex(intraday?.lastPrice ?? quote?.lastPrice)}
              </span>
              <span className={cn('inline-flex items-center gap-1 font-medium', isUp ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                {isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {formatSignedPct(pctChange)}
              </span>
            </div>
          </div>

          <h1 className="max-w-4xl bg-gradient-to-b from-white to-white/75 bg-clip-text text-transparent text-[clamp(2.35rem,5vw,4.15rem)] leading-[1.04] font-semibold tracking-[-0.045em]">
            See how the stock market day works in plain English.
          </h1>
          <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-[#a1a1a6]">
            No confusing charts. Scrub through real NSE trading hours, score any company out of 100 in seconds, and let Gemini review your plan before risking a rupee.
          </p>

          <form onSubmit={handleScoreSubmit} className="mt-7 flex flex-col sm:flex-row gap-2.5 max-w-xl">
            <SymbolSearchInput
              dark
              value={scorerInput}
              onChange={setScorerInput}
              onSelectInstrument={(inst) => {
                setScorerInput(inst.symbol);
                onSelectSymbol(inst.symbol);
              }}
              placeholder="Type a stock to inspect (e.g., RELIANCE, INFY, NIFTY 50)…"
              className="flex-1"
            />
            <Button type="submit" variant="primary" size="default" className="shrink-0">
              Score stock
            </Button>
          </form>

          <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Quick guide tickers">
            {HERO_TICKERS.map((ticker) => {
              const active = selectedSymbol === ticker;
              return (
                <button
                  key={ticker}
                  type="button"
                  onClick={() => onSelectSymbol(ticker)}
                  className={cn(
                    'glass-btn h-8.5 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border',
                    active
                      ? 'bg-white/82 text-[#1d1d1f] border-white/95 shadow-[inset_0_1.5px_0_#ffffff,0_8px_22px_rgba(41,151,255,0.34)]'
                      : 'bg-white/[0.10] text-[#e5e7eb] border-white/20 hover:bg-white/[0.18] hover:text-white'
                  )}
                >
                  {ticker}
                </button>
              );
            })}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            {isAuthenticated ? (
              <Button variant="light" size="lg" onClick={onEnterWorkspace}>
                Open journal workspace
              </Button>
            ) : (
              <Button variant="light" size="lg" onClick={onOpenDemo}>
                Start instant demo
                <ArrowRight className="w-4 h-4" />
              </Button>
            )}
            <button
              type="button"
              onClick={() => {
                document.getElementById('guide-steps')?.scrollIntoView({
                  behavior: reducedMotion ? 'auto' : 'smooth',
                });
              }}
              className="glass-btn h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0 text-[#e5e7eb] bg-white/[0.10] border border-white/20 hover:bg-white/[0.18] hover:text-white cursor-pointer"
            >
              Walk through 5 easy steps
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-12 pt-7 border-t border-white/12 grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-3xl tabular-nums">
            <div>
              <p className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white">72 bars</p>
              <p className="mt-1 text-xs text-[#8e8e93]">Five-minute checkpoints every NSE session</p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white">0–100</p>
              <p className="mt-1 text-xs text-[#8e8e93]">Simple stock health score—zero jargon</p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#2997ff]">6 analysts</p>
              <p className="mt-1 text-xs text-[#8e8e93]">Plain-English Bull vs Bear Gemini review</p>
            </div>
          </div>
        </div>
      </section>

      {/* 01 · HOW IT WORKS (STAGGERED TELEMETRY CARDS) */}
      <section id="guide-steps" className="scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <RevealBlock reducedMotion={reducedMotion} className="max-w-3xl">
            <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums mb-3">
              01 · How it works
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
              From noisy charts to a clear yes or no in three steps.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#a1a1a6]">
              Just like checking a weather forecast before heading out—look at how the morning opened, check the stability score, and confirm your plan.
            </p>
          </RevealBlock>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
            {HOW_IT_WORKS_STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <RevealBlock
                  key={step.num}
                  delay={idx * 75}
                  reducedMotion={reducedMotion}
                  className="rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-7 flex flex-col justify-between space-y-6"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-semibold text-[#2997ff]">Step {step.num}</span>
                      <Icon className="w-4 h-4 text-[#a1a1a6]" />
                    </div>
                    <h3 className="text-xl font-semibold tracking-[-0.025em] text-white">
                      {step.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-[#a1a1a6]">
                      {step.summary}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-white/[0.08] tabular-nums">
                    <p className="text-2xl font-semibold tracking-[-0.03em] text-white">{step.metric}</p>
                    <p className="text-xs text-[#8e8e93] mt-0.5">{step.metricNote}</p>
                  </div>
                </RevealBlock>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02 · LIVE STOCK HEALTH SCORER */}
      <section id="guide-scorer" className="scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <RevealBlock reducedMotion={reducedMotion} className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums">
                02 · Score a stock
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
                Check if a stock is calm or chaotic right now.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-[#a1a1a6]">
                Every stock gets graded out of 100 on three everyday questions: Is it moving steadily? Is the crowd backing it? Are swings calm enough for a clean stop-loss?
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Switch scored stock">
                {HERO_TICKERS.map((ticker) => {
                  const active = selectedSymbol === ticker;
                  return (
                    <button
                      key={ticker}
                      type="button"
                      onClick={() => onSelectSymbol(ticker)}
                      className={cn(
                        'glass-btn h-8.5 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border',
                        active
                          ? 'bg-white/85 text-[#1d1d1f] border-white'
                          : 'bg-white/[0.08] text-[#d1d1d6] border-white/15 hover:bg-white/[0.16] hover:text-white'
                      )}
                    >
                      {ticker}
                    </button>
                  );
                })}
              </div>
            </RevealBlock>

            <RevealBlock
              delay={80}
              reducedMotion={reducedMotion}
              className="lg:col-span-7 rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-7 sm:p-9 space-y-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5 tabular-nums">
                <div>
                  <span className="text-xs font-medium text-[#8e8e93] block">
                    Live Health Score · {selectedSymbol}
                  </span>
                  <div className="mt-1 flex items-baseline gap-2.5">
                    <span className="text-5xl sm:text-6xl font-semibold tracking-[-0.04em] text-white">
                      {metrics.overallScore}
                    </span>
                    <span className="text-sm text-[#8e8e93]">/ 100</span>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <span className="inline-block text-xs font-semibold text-[#2997ff]">
                    {metrics.verdictLabel}
                  </span>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {intradayLoading ? 'Loading…' : formatIndex(intraday?.lastPrice ?? quote?.lastPrice)}
                    <span className={cn('ml-2 text-xs', isUp ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                      {formatSignedPct(pctChange)}
                    </span>
                  </p>
                </div>
              </div>

              <p className="text-sm text-[#a1a1a6] leading-relaxed">{metrics.verdictSummary}</p>

              <div className="space-y-4 tabular-nums">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-white">Trend Clarity</span>
                    <span className="font-semibold text-[#2997ff]">{metrics.trendScore} / 100</span>
                  </div>
                  <ScaleMeter
                    value={metrics.trendScore}
                    trackClassName="bg-white/10"
                    fillClassName="bg-[#2997ff]"
                    reducedMotion={reducedMotion}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-white">Crowd Volume Push</span>
                    <span className="font-semibold text-[#30d158]">{metrics.volumeScore} / 100</span>
                  </div>
                  <ScaleMeter
                    value={metrics.volumeScore}
                    trackClassName="bg-white/10"
                    fillClassName="bg-[#30d158]"
                    reducedMotion={reducedMotion}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-white">Safety Cushion</span>
                    <span className="font-semibold text-[#ff9f0a]">{metrics.cushionScore} / 100</span>
                  </div>
                  <ScaleMeter
                    value={metrics.cushionScore}
                    trackClassName="bg-white/10"
                    fillClassName="bg-[#ff9f0a]"
                    reducedMotion={reducedMotion}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/[0.08] tabular-nums">
                <div>
                  <p className="text-xs text-[#8e8e93]">Day Swing</p>
                  <p className="mt-1 text-base font-semibold text-white">{metrics.swingPct.toFixed(2)}%</p>
                </div>
                <div>
                  <p className="text-xs text-[#8e8e93]">Green Bars</p>
                  <p className="mt-1 text-base font-semibold text-white">{metrics.greenPct}%</p>
                </div>
                <div>
                  <p className="text-xs text-[#8e8e93]">Bars Read</p>
                  <p className="mt-1 text-base font-semibold text-white">{intraday?.bars?.length || 72}</p>
                </div>
              </div>
            </RevealBlock>
          </div>
        </div>
      </section>

      {/* 03 · SESSION FLOWS (INTERACTIVE TIME WINDOW + ANIMATED VOLUME BARS) */}
      <section id="guide-flows" ref={flowsRef} className="scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-8">
          <RevealBlock reducedMotion={reducedMotion} className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums mb-2">
                03 · Intraday flows
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
                Follow the three waves of every trading day.
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#a1a1a6]">
                Morning open rushes work differently from midday lunch hours and the 15:30 closing push. Toggle any window to inspect live activity for {selectedSymbol}.
              </p>
            </div>

            <div className="text-left sm:text-right tabular-nums">
              <span className="text-xs text-[#8e8e93] block">Scroll day meter</span>
              <span className="text-3xl font-semibold tracking-[-0.03em] text-white">
                {Math.round(flowProgress * 100)}%
              </span>
            </div>
          </RevealBlock>

          <ScaleMeter
            value={Math.round(flowProgress * 100)}
            trackClassName="bg-white/10"
            fillClassName="bg-gradient-to-r from-[#0071e3] via-[#2997ff] to-[#ff9f0a]"
            reducedMotion={reducedMotion}
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              className="glass-pill-track inline-flex flex-wrap rounded-full bg-white/[0.07] border border-white/15 p-1 gap-1"
              role="group"
              aria-label="Select session window"
            >
              {SESSION_PHASES.map((phase) => {
                const active = selectedPhaseId === phase.id;
                return (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => setSelectedPhaseId(phase.id)}
                    className={cn(
                      'glass-btn h-8.5 px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
                      active
                        ? 'bg-white/85 text-[#1d1d1f] border-white'
                        : 'bg-transparent border-transparent text-[#a1a1a6] hover:text-white'
                    )}
                  >
                    {phase.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#a1a1a6] max-w-md">{activePhase.tip}</p>
          </div>

          <div className="rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-6 sm:p-8 space-y-6">
            {/* Live Window Volume Bar Sparkline (scaleY GPU-composited bars) */}
            {phaseStats.sliceBars.length > 0 && (
              <div>
                <div className="flex items-center justify-between text-[11px] text-[#8e8e93] mb-3 tabular-nums">
                  <span>5-Minute Crowd Activity ({activePhase.label})</span>
                  <span>{phaseStats.sliceBars.length} intervals shown</span>
                </div>
                <div className="h-24 flex items-end gap-1">
                  {phaseStats.sliceBars.map((b, i) => (
                    <div
                      key={`${b.time}-${i}`}
                      title={`${b.time} IST`}
                      className={cn(
                        'flex-1 h-full origin-bottom rounded-t-sm transition-transform duration-300',
                        b.up ? 'bg-[#30d158]/80' : 'bg-[#ff9f0a]/80'
                      )}
                      style={{ transform: `scaleY(${b.ratio.toFixed(3)})` }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-t border-white/[0.08] pt-6 tabular-nums">
              <div>
                <p className="text-xs text-[#8e8e93]">Busiest 5-Min Slice</p>
                <p className="mt-1 text-xl font-semibold text-white">{phaseStats.peakTime}</p>
              </div>
              <div>
                <p className="text-xs text-[#8e8e93]">Window Move</p>
                <p className={cn('mt-1 text-xl font-semibold', phaseStats.phaseMovePct >= 0 ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                  {formatSignedPct(phaseStats.phaseMovePct)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8e8e93]">Green Bars</p>
                <p className="mt-1 text-xl font-semibold text-white">{phaseStats.greenShare}%</p>
              </div>
              <div>
                <p className="text-xs text-[#8e8e93]">Simple Rule</p>
                <p className="mt-1 text-xs font-medium text-[#d1d1d6] leading-snug">{activePhase.rule}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-2">
            {TIMELINE_MILESTONES.map((m) => {
              const active = flowProgress >= m.threshold;
              return (
                <div
                  key={m.step}
                  className={cn('transition-opacity duration-300', active ? 'opacity-100' : 'opacity-45')}
                >
                  <p className="text-xs font-semibold text-[#2997ff] tabular-nums">{m.step} IST</p>
                  <h3 className="mt-1.5 text-base font-semibold text-white">{m.label}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#a1a1a6]">{m.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 04 · PLAIN-ENGLISH AI REPORT + GLASS AI ORB */}
      <section id="guide-report" className="scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-10">
          <RevealBlock reducedMotion={reducedMotion} className="max-w-3xl">
            <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums mb-2">
              04 · AI Setup Audit
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
              A verdict you can read in ten seconds.
            </h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#a1a1a6]">
              Before you click buy, Gemini prints both sides in plain words—why the trade looks promising, what could go wrong, and your floor and ceiling levels.
            </p>
          </RevealBlock>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <RevealBlock
              reducedMotion={reducedMotion}
              className="lg:col-span-6 rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-7 sm:p-8 flex flex-col justify-between"
            >
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                  <div>
                    <span className="text-[11px] font-semibold tracking-wider text-[#2997ff] uppercase">
                      Sample Report · {selectedSymbol}
                    </span>
                    <h3 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-white">
                      {metrics.verdictLabel}
                    </h3>
                  </div>
                  <span className="text-2xl font-semibold tabular-nums text-[#2997ff]">
                    {metrics.overallScore} / 100
                  </span>
                </div>

                <div className="space-y-4 text-xs sm:text-sm leading-relaxed">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#30d158] mb-1">
                      What looks strong (Bull side)
                    </p>
                    <p className="text-[#d1d1d6]">{metrics.bullLine}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#ff9f0a] mb-1">
                      What to watch out for (Bear side)
                    </p>
                    <p className="text-[#d1d1d6]">{metrics.bearLine}</p>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-5 border-t border-white/10 space-y-4">
                <div className="grid grid-cols-3 gap-3 tabular-nums text-xs">
                  <div>
                    <span className="text-[#8e8e93] block">Day Floor</span>
                    <span className="font-semibold text-white">{formatIndex(metrics.supportPrice)}</span>
                  </div>
                  <div>
                    <span className="text-[#8e8e93] block">Day Ceiling</span>
                    <span className="font-semibold text-white">{formatIndex(metrics.resistancePrice)}</span>
                  </div>
                  <div>
                    <span className="text-[#8e8e93] block">Max Risk</span>
                    <span className="font-semibold text-[#2997ff]">1.5% / trade</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[#8e8e93]">Run live 6-analyst debate</span>
                  <Button variant="light" size="sm" onClick={onLaunchAnalyzer}>
                    Open AI Analyzer
                  </Button>
                </div>
              </div>
            </RevealBlock>

            <RevealBlock
              delay={80}
              reducedMotion={reducedMotion}
              className="lg:col-span-6 flex flex-col justify-between gap-4"
            >
              <div className="h-[280px] sm:h-[320px] flex-1 w-full rounded-3xl overflow-hidden bg-[#a8b0bd] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_14px_38px_rgba(0,113,227,0.22)]">
                <div className="shader-frame">
                  <GlassAiButton onActivate={onLaunchAnalyzer} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a1a6] px-1">
                <span className="font-medium text-white">
                  {launchingAnalyzer ? 'Burst triggered · Opening AI Analyzer…' : 'Click the glass orb to play the burst & open AI Analyzer'}
                </span>
                <span>NSE MCP Grounded</span>
              </div>
            </RevealBlock>
          </div>
        </div>
      </section>

      {/* 05 · TWO WAYS TO START */}
      <section id="guide-start" className="scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <RevealBlock reducedMotion={reducedMotion} className="max-w-2xl mb-12">
            <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums mb-2">
              05 · Pick your starting mode
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
              Try everything free. Zero lock-in.
            </h2>
          </RevealBlock>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <RevealBlock
              reducedMotion={reducedMotion}
              className="rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-7 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xl font-semibold text-white">Instant Demo Mode</h3>
                  <span className="text-xs font-semibold text-[#2997ff]">0 seconds</span>
                </div>
                <p className="text-sm text-[#a1a1a6] leading-relaxed">
                  Explore preloaded NSE trades, price alerts, live charts, and the Gemini AI Analyzer right away—no sign-up needed.
                </p>
                <ul className="space-y-2 text-xs text-[#d1d1d6]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2997ff] shrink-0" />
                    One-click Demo Trader session
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2997ff] shrink-0" />
                    Live NSE quotes & intraday comparisons
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2997ff] shrink-0" />
                    Instant CSV & JSON exports
                  </li>
                </ul>
              </div>

              <div>
                <Button variant="primary" size="lg" onClick={isAuthenticated ? onEnterWorkspace : onOpenDemo}>
                  {isAuthenticated ? 'Enter workspace' : 'Launch instant demo'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </RevealBlock>

            <RevealBlock
              delay={75}
              reducedMotion={reducedMotion}
              className="rounded-3xl bg-[#0a0a0d] border border-white/[0.10] p-7 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xl font-semibold text-white">Personal Trade Journal</h3>
                  <span className="text-xs font-semibold text-[#30d158]">Private ledger</span>
                </div>
                <p className="text-sm text-[#a1a1a6] leading-relaxed">
                  Create your own isolated notebook with a 6-digit email verification code to track custom entries, alert levels, and AI audit history.
                </p>
                <ul className="space-y-2 text-xs text-[#d1d1d6]">
                  <li className="flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    Private session database, zero ad tracking
                  </li>
                  <li className="flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    6-analyst Bull vs Bear AI research desk
                  </li>
                  <li className="flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    Synced Overview, Journal, Alerts & Analyzer
                  </li>
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="light"
                  size="lg"
                  onClick={() => (isAuthenticated ? onEnterWorkspace() : onOpenAuth('signup'))}
                >
                  {isAuthenticated ? 'Open my journal' : 'Create free OTP journal'}
                </Button>
                <Button variant="outline" size="default" onClick={onBackToShowcase} className="text-white bg-white/10 border-white/20 hover:bg-white/20 hover:text-white">
                  Back to main showcase
                </Button>
              </div>
            </RevealBlock>
          </div>
        </div>
      </section>
    </div>
  );
}
