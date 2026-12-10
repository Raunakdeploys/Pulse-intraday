import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Play,
  RotateCcw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { RevealBlock, ScaleMeter } from '@/components/ScrollReveal';
import ZenSanctuaryCanvas from '@/components/ZenSanctuaryCanvas';
import { Button } from '@/components/ui/button';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { useAnimatedNumber, useInViewReveal } from '@/hooks/useScrollAnimations';
import { validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';

const HERO_TICKERS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

const RAIL_CHAPTERS = [
  { id: 'tutorial-top', num: '00', label: 'Sanctuary Gate' },
  { id: 'sanctuary', num: '01', label: 'The Threshold' },
  { id: 'pathways', num: '02', label: 'Calm Pathways' },
  { id: 'lessons', num: '03', label: 'Day Scrubber' },
  { id: 'afterlight', num: '04', label: 'Moonwater AI' },
];

const HERO_CHAPTER_CHIPS = [
  {
    num: '01',
    title: 'Threshold',
    desc: 'See how green buyer bars and amber seller bars form today’s tug-of-war.',
    target: 'sanctuary',
  },
  {
    num: '02',
    title: 'Calm Score',
    desc: 'Grade any company out of 100 on trend, crowd volume, and safety room.',
    target: 'pathways',
  },
  {
    num: '03',
    title: 'Day Scrubber',
    desc: 'Walk minute-by-minute from 09:15 morning open to the 15:30 bell.',
    target: 'lessons',
  },
  {
    num: '04',
    title: 'Moonwater AI',
    desc: 'Read a 10-second Bull vs Bear verdict before risking a single rupee.',
    target: 'afterlight',
  },
];

const SANCTUARY_LESSONS = [
  {
    id: 'morning',
    num: '01',
    time: '09:15 IST',
    title: 'Opening Race',
    sub: 'Overnight orders burst onto the floor',
    desc: 'When the bell rings, prices swing fastest while yesterday’s news gets priced in. Wait 15 minutes before picking a direction.',
    rule: 'Let the opening crowd settle before sizing your first entry.',
    startIdx: 0,
    endIdx: 16,
    midpointPct: 12,
  },
  {
    id: 'volatility',
    num: '02',
    time: '10:30 IST',
    title: 'True Direction',
    sub: 'Look for tall bars backed by crowd volume',
    desc: 'A steady climb above yesterday’s close supported by thick green pillars shows patient buyers rather than random spikes.',
    rule: 'Check that Crowd Volume scores above 60 before trusting a breakout.',
    startIdx: 16,
    endIdx: 32,
    midpointPct: 34,
  },
  {
    id: 'midday',
    num: '03',
    time: '12:15 IST',
    title: 'Quiet Midday',
    sub: 'Lunchtime chop tests trader patience',
    desc: 'Volume shrinks at noon and bars often drift sideways. Jumping into flat wiggles is the easiest way to get stopped out.',
    rule: 'Sit on your hands during low-volume sideways pockets.',
    startIdx: 32,
    endIdx: 50,
    midpointPct: 58,
  },
  {
    id: 'close',
    num: '04',
    time: '14:30 IST',
    title: 'Closing Push',
    sub: 'Funds lock positions before 15:30 settlement',
    desc: 'Same-day trades wrap up heading into the final bell. Respect your profit target and never hold an unplanned guess overnight.',
    rule: 'Lock wins cleanly and note one honest lesson for tomorrow.',
    startIdx: 50,
    endIdx: 72,
    midpointPct: 82,
  },
  {
    id: 'audit',
    num: '05',
    time: '15:30 IST',
    title: 'Moonwater AI Audit',
    sub: 'Let 6 analysts grade your discipline',
    desc: 'Once the market closes, open Gemini inside your workspace to compare the Bull case, Bear risks, and exact stop-loss discipline.',
    rule: 'Turn every session into a repeatable scorecard.',
    startIdx: 0,
    endIdx: 72,
    midpointPct: 96,
  },
];

function computeSessionMetrics(intraday, quote) {
  const bars = Array.isArray(intraday?.bars) ? intraday.bars : [];
  const lastPrice = Number(intraday?.lastPrice ?? quote?.lastPrice ?? 0);
  const prevClose = Number(intraday?.previousClose ?? quote?.previousClose ?? lastPrice);
  const dayHigh = Number(intraday?.high ?? quote?.high ?? lastPrice);
  const dayLow = Number(intraday?.low ?? quote?.low ?? lastPrice);
  const changePct = Number(intraday?.changePct ?? quote?.changePct ?? 0);

  if (!bars.length || !lastPrice || quote?.quality === 'unavailable') {
    return {
      unavailable: true,
      overallScore: 0,
      trendScore: 0,
      volumeScore: 0,
      cushionScore: 0,
      swingPct: null,
      greenPct: null,
      verdictLabel: 'Awaiting Market Feed',
      verdictSummary:
        'Verified NSE five-minute session bars are currently unavailable or still loading. No placeholder scores invented.',
      bullLine: 'Awaiting verified live NSE buyer/seller slice data.',
      bearLine: 'Session risk metrics will populate once exchange quotes arrive.',
      supportPrice: 0,
      resistancePrice: 0,
      prevClose: 0,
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
  const trendScore = Math.round(Math.min(96, Math.max(36, 46 + dominance * 30 + directionalLift * 20)));

  const volShare = totalVolume > 0 ? upVolume / totalVolume : 0.5;
  const volAlignment = changePct >= 0 ? volShare : 1 - volShare;
  const volumeScore = Math.round(Math.min(95, Math.max(38, 42 + volAlignment * 52)));

  const swingPct =
    lastPrice > 0 ? ((Math.max(dayHigh, lastPrice) - Math.min(dayLow, lastPrice)) / lastPrice) * 100 : 0;
  const cushionScore = Math.round(Math.min(95, Math.max(38, 92 - swingPct * 11)));
  const overallScore = Math.round(trendScore * 0.4 + volumeScore * 0.3 + cushionScore * 0.3);

  let verdictLabel = 'Balanced Session';
  let verdictSummary =
    'Price hovers calmly around yesterday’s closing stone—good conditions for patient confirmation.';
  if (overallScore >= 76 && changePct >= 0) {
    verdictLabel = 'Steady Bull Control';
    verdictSummary =
      'Green pillars outnumber amber sellers above yesterday’s close with supportive crowd volume.';
  } else if (overallScore >= 76 && changePct < 0) {
    verdictLabel = 'Controlled Bear Drift';
    verdictSummary =
      'Amber pillars dominate the tape today; wait for buyers to reclaim support before stepping in.';
  } else if (swingPct > 2.4) {
    verdictLabel = 'Wide Swings · Size Light';
    verdictSummary =
      'Tall price swings mean jumpy candles—smaller share sizing protects your stop-loss.';
  }

  const bullLine =
    changePct >= 0
      ? `Holding ${formatSignedPct(changePct)} above yesterday’s close (${formatIndex(prevClose)}), with ${greenPct}% green buyer bars.`
      : `Approaching day support near ${formatIndex(dayLow)}, where steady buyers could stage a recovery toward ${formatIndex(prevClose)}.`;

  const bearLine =
    swingPct > 2.0
      ? `Wide ${swingPct.toFixed(2)}% daily range raises whipsaw risk if your stop-loss is placed too close.`
      : `Ceiling resistance near today’s high (${formatIndex(dayHigh)}) may slow late afternoon push.`;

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
    prevClose,
  };
}

function formatClockFromPct(pct) {
  const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
  const totalMinutes = 9 * 60 + 15 + Math.round((clamped / 100) * 375);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

function getLessonIndexFromPct(pct) {
  if (pct < 22) return 0;
  if (pct < 46) return 1;
  if (pct < 70) return 2;
  if (pct < 90) return 3;
  return 4;
}

export default function ZenMarketSanctuaryPage({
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
  onOpenShowcase,
}) {
  const containerRef = useRef(null);
  const globalScrollRef = useRef(0);
  const lessonsRef = useRef(null);

  const [activeRailIndex, setActiveRailIndex] = useState(0);
  const [symbolQuery, setSymbolQuery] = useState(selectedSymbol || 'NIFTY 50');
  const [followScroll, setFollowScroll] = useState(true);
  const [manualScrubPct, setManualScrubPct] = useState(12);
  const [scrollLessonPct, setScrollLessonPct] = useState(12);
  const [focusedPathway, setFocusedPathway] = useState(0);

  useEffect(() => {
    setSymbolQuery(selectedSymbol || 'NIFTY 50');
  }, [selectedSymbol]);

  // Continuous page scroll listener driving 3D Sanctuary camera & active chapter rail
  useEffect(() => {
    let rafId = null;

    const measure = () => {
      rafId = null;
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, (docEl.scrollHeight || 1) - (window.innerHeight || 800));
      const norm = Math.min(1, Math.max(0, (window.scrollY || 0) / maxScroll));
      globalScrollRef.current = norm;

      // Determine active chapter rail based on viewport center
      const midY = (window.innerHeight || 800) * 0.44;
      let activeIdx = 0;
      RAIL_CHAPTERS.forEach((ch, idx) => {
        const el = document.getElementById(ch.id);
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.top <= midY) activeIdx = idx;
      });
      setActiveRailIndex(activeIdx);

      // Update lesson scrubber progress when viewing Chapter 03
      if (lessonsRef.current) {
        const r = lessonsRef.current.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        const raw = (vh * 0.72 - r.top) / Math.max(320, r.height * 0.65);
        const pct = Math.round(Math.min(100, Math.max(4, raw * 100)));
        setScrollLessonPct(pct);
      }
    };

    const onScroll = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const effectiveScrubPct = followScroll ? scrollLessonPct : manualScrubPct;
  const activeLessonIdx = useMemo(
    () => getLessonIndexFromPct(effectiveScrubPct),
    [effectiveScrubPct]
  );
  const activeLesson = SANCTUARY_LESSONS[activeLessonIdx] || SANCTUARY_LESSONS[0];

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;
  const expectedSymbol = intradayPayload?.resolvedSymbol || selectedSymbol;
  const quoteIntegrity = useMemo(
    () => validateQuoteIntegrity({ symbol: expectedSymbol, exchange: quote?.exchange || 'NSE', quote }),
    [expectedSymbol, quote]
  );
  const pctChange = quoteIntegrity.valid ? Number(intraday?.changePct ?? quote?.changePct ?? 0) : null;
  const isUp = (pctChange ?? 0) >= 0;

  const metrics = useMemo(
    () => computeSessionMetrics(quoteIntegrity.valid ? intraday : null, quoteIntegrity.valid ? quote : null),
    [intraday, quote, quoteIntegrity.valid]
  );

  const sparkBars = useMemo(() => {
    const bars = Array.isArray(intraday?.bars) ? intraday.bars : [];
    if (!bars.length) return [];
    const maxVol = bars.reduce((acc, b) => Math.max(acc, Number(b.volume || 1)), 1);
    return bars.map((b, idx) => ({
      idx,
      time: b.time || '09:15',
      ratio: Math.max(0.16, Number(b.volume || 1) / maxVol),
      up: Number(b.close || 0) >= Number(b.open || 0),
      inSlice: idx >= activeLesson.startIdx && idx < activeLesson.endIdx,
    }));
  }, [intraday, activeLesson]);

  const [pathwaysRef, pathwaysVisible] = useInViewReveal({ reducedMotion });
  const animOverall = useAnimatedNumber(metrics.overallScore, { active: pathwaysVisible, reducedMotion });
  const animTrend = useAnimatedNumber(metrics.trendScore, { active: pathwaysVisible, reducedMotion });
  const animVolume = useAnimatedNumber(metrics.volumeScore, { active: pathwaysVisible, reducedMotion });
  const animCushion = useAnimatedNumber(metrics.cushionScore, { active: pathwaysVisible, reducedMotion });

  const pathwayCards = useMemo(
    () => [
      {
        num: '01 / 03',
        kicker: 'Steady Direction',
        title: 'Trend Clarity',
        score: animTrend,
        color: '#2997ff',
        glowStyle:
          'radial-gradient(circle at 46% 32%, rgba(41,151,255,0.34) 0%, rgba(0,113,227,0.12) 45%, transparent 74%)',
        question: 'Is price climbing cleanly above yesterday’s baseline?',
        kidTip:
          metrics.trendScore >= 70
            ? 'Clear direction today—green bars are spending steady time above yesterday’s price.'
            : 'Mixed pushes so far—wait for price to break clearly away from yesterday’s close.',
      },
      {
        num: '02 / 03',
        kicker: 'Crowd Energy',
        title: 'Volume Push',
        score: animVolume,
        color: '#30d158',
        glowStyle:
          'radial-gradient(circle at 65% 40%, rgba(48,209,88,0.34) 0%, rgba(48,209,88,0.10) 45%, transparent 74%)',
        question: 'Are enough buyers or sellers backing the move?',
        kidTip:
          metrics.volumeScore >= 65
            ? 'Strong crowd backing—tall activity pillars show real market energy behind moves.'
            : 'Quieter participation right now—avoid chasing thin midday flickers.',
      },
      {
        num: '03 / 03',
        kicker: 'Calm Breathing Room',
        title: 'Safety Cushion',
        score: animCushion,
        color: '#ff9f0a',
        glowStyle:
          'radial-gradient(circle at 48% 26%, rgba(255,159,10,0.30) 0%, rgba(41,151,255,0.10) 48%, transparent 74%)',
        question: 'Can you place a stop-loss without getting shaken out?',
        kidTip:
          metrics.cushionScore >= 65
            ? 'Calm swing size—price ranges are gentle enough for clean stop-loss discipline.'
            : 'Wide bouncy candles today—use smaller trade sizes so random shakes don’t stop you out.',
      },
    ],
    [animTrend, animVolume, animCushion, metrics.trendScore, metrics.volumeScore, metrics.cushionScore]
  );

  const jumpTo = (id) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  };

  const handleTickerSubmit = (e) => {
    e?.preventDefault();
    const cleaned = String(symbolQuery || '').trim().toUpperCase();
    if (cleaned) onSelectSymbol(cleaned);
  };

  return (
    <div ref={containerRef} className="relative bg-[#05070a] text-[#e2e8f0] overflow-x-clip">
      {/* FIXED FULL-SCREEN PROCEDURAL 3D ZEN MARKET SANCTUARY */}
      <ZenSanctuaryCanvas
        scrollProgressRef={globalScrollRef}
        activePhaseIndex={activeLessonIdx}
        intradayData={intraday}
        reducedMotion={reducedMotion}
      />

      {/* EDGE VIGNETTE OVERLAY FOR TEXT LEGIBILITY */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-[radial-gradient(125%_95%_at_50%_40%,transparent_36%,rgba(3,5,8,0.72)_100%)]"
      />

      {/* KAGE-INSPIRED RIGHT-SIDE CHAPTER RAIL */}
      <nav
        aria-label="Sanctuary chapters"
        className="hidden lg:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-3.5"
      >
        {RAIL_CHAPTERS.map((ch, idx) => {
          const active = activeRailIndex === idx;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => jumpTo(ch.id)}
              className="group flex items-center gap-2.5 cursor-pointer py-1"
            >
              <span
                className={cn(
                  'text-[11px] font-medium tracking-wide transition-opacity duration-200 whitespace-nowrap',
                  active ? 'opacity-100 text-[#e2e8f0]' : 'opacity-0 group-hover:opacity-80 text-[#94a3b8]'
                )}
              >
                {ch.num} · {ch.label}
              </span>
              <span
                className={cn(
                  'block h-[2px] rounded-full transition-all duration-300',
                  active ? 'w-7 bg-[#2997ff]' : 'w-3 bg-white/30 group-hover:w-5 group-hover:bg-white/60'
                )}
              />
            </button>
          );
        })}
      </nav>

      {/* SCROLLING EDITORIAL CONTENT OVER THE 3D SANCTUARY */}
      <div className="relative z-10">
        {/* CHAPTER 00 · HERO — THE SANCTUARY GATE */}
        <section
          id="tutorial-top"
          className="scroll-mt-16 min-h-[calc(100vh-3.5rem)] flex flex-col justify-between mx-auto max-w-[1280px] px-6 pt-12 pb-12 sm:pt-16 lg:px-10"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-8">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94a3b8] tabular-nums mb-5">
                <span className="text-[#2997ff] font-medium">Chapter 00</span>
                <span aria-hidden="true">·</span>
                <span>The Market Sanctuary</span>
                <span aria-hidden="true">·</span>
                <span>{quoteIntegrity.exchange}: {selectedSymbol}</span>
                <span className="text-white font-semibold ml-1">
                  {intradayLoading
                    ? 'Connecting…'
                    : quoteIntegrity.isUnavailable
                      ? 'Unavailable'
                      : formatIndex(intraday?.lastPrice ?? quoteIntegrity.lastPrice)}
                </span>
                {pctChange !== null && !intradayLoading && (
                  <span className={cn('inline-flex items-center gap-1 font-medium', isUp ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                    {isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                    {formatSignedPct(pctChange)}
                  </span>
                )}
                {quoteIntegrity.timestampIst && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={quoteIntegrity.isStale ? 'text-[#ff9f0a]' : 'text-[#94a3b8]'}>
                      {quoteIntegrity.timestampIst}{quoteIntegrity.isStale ? ' · Stale' : ''}
                    </span>
                  </>
                )}
              </div>

              <h1 className="max-w-3xl text-balance text-[clamp(2.45rem,5.2vw,4.35rem)] leading-[1.03] font-semibold tracking-[-0.04em] text-white drop-shadow-[0_4px_30px_rgba(0,0,0,0.75)]">
                Where noisy charts turn calm and clear.
              </h1>

              <p className="mt-5 max-w-xl text-base sm:text-lg leading-relaxed text-[#cbd5e1] drop-shadow-[0_2px_18px_rgba(0,0,0,0.85)]">
                Walk through a living bull-and-bear sanctuary synced to real NSE sessions. Learn what moves stock prices, read a 0–100 calm score, and verify your plan with Gemini.
              </p>

              <form onSubmit={handleTickerSubmit} className="mt-7 flex flex-col sm:flex-row gap-2.5 max-w-lg">
                <SymbolSearchInput
                  dark
                  value={symbolQuery}
                  onChange={setSymbolQuery}
                  onSelectInstrument={(inst) => {
                    setSymbolQuery(inst.symbol);
                    onSelectSymbol(inst.symbol);
                  }}
                  placeholder="Pick an NSE stock to walk with (RELIANCE, TCS, INFY)…"
                  className="flex-1"
                />
                <Button type="submit" variant="primary" className="shrink-0">
                  Load stock
                </Button>
              </form>

              <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Select tutorial ticker">
                {HERO_TICKERS.map((ticker) => {
                  const active = selectedSymbol === ticker;
                  return (
                    <button
                      key={ticker}
                      type="button"
                      onClick={() => onSelectSymbol(ticker)}
                      className={cn(
                        'h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border transition-colors',
                        active
                          ? 'bg-white text-[#09090b] border-white'
                          : 'bg-[#0a0e14]/80 text-[#cbd5e1] border-white/15 hover:border-white/40 hover:text-white'
                      )}
                    >
                      {ticker}
                    </button>
                  );
                })}
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                <Button variant="light" size="lg" onClick={isAuthenticated ? onEnterWorkspace : onOpenDemo}>
                  {isAuthenticated ? 'Enter workspace' : 'Start instant demo'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => jumpTo('sanctuary')}
                  className="bg-[#0a0e14]/80 border-white/20 text-white hover:bg-white/15 hover:text-white"
                >
                  Scroll to enter
                  <ArrowDown className="w-4 h-4" />
                </Button>
                <button
                  type="button"
                  onClick={onOpenShowcase}
                  className="text-sm font-medium text-[#2997ff] hover:text-white transition-colors px-2 py-2 whitespace-nowrap cursor-pointer"
                >
                  Open classic 3D Showcase →
                </button>
              </div>
            </div>

            {/* Right Corner Sanctuary Live Peek Card (Modeled after Kage .peek preview) */}
            <div className="lg:col-span-4 lg:flex lg:justify-end">
              <button
                type="button"
                onClick={() => jumpTo('lessons')}
                className="w-full max-w-[290px] text-left rounded-2xl bg-[#0a0e14]/85 border border-white/[0.12] hover:border-[#2997ff]/60 transition-colors p-4 space-y-3 cursor-pointer group"
              >
                <div className="relative h-28 rounded-xl overflow-hidden bg-[#05080f] border border-white/[0.08] flex items-center justify-center">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(41,151,255,0.28),rgba(48,209,88,0.12)_52%,transparent_75%)]"
                  />
                  <span className="relative z-10 h-10 w-10 rounded-full bg-white/12 border border-white/25 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                  </span>
                  <span className="absolute bottom-2 right-2.5 text-[11px] font-medium tabular-nums text-[#30d158]">
                    Score {metrics.overallScore} / 100
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-white">{selectedSymbol} · Guided Scrubber</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#94a3b8] group-hover:text-white transition-colors" />
                </div>
              </button>
            </div>
          </div>

          {/* Kage-Style Bottom 4 Chapter Selector Strip */}
          <div className="mt-14 pt-6 border-t border-white/[0.10] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {HERO_CHAPTER_CHIPS.map((chip) => (
              <button
                key={chip.num}
                type="button"
                onClick={() => jumpTo(chip.target)}
                className="text-left rounded-2xl bg-[#0a0e14]/78 border border-white/[0.09] hover:border-[#2997ff]/55 hover:bg-[#0d1420]/90 transition-colors p-4 cursor-pointer group"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold tabular-nums text-[#2997ff]">{chip.num}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#64748b] group-hover:text-white transition-colors" />
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white">{chip.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#94a3b8]">{chip.desc}</p>
              </button>
            ))}
          </div>
        </section>

        {/* CHAPTER 01 · THE THRESHOLD (OPEN ASYMMETRIC EDITORIAL SPREAD OVER 3D GATE) */}
        <section id="sanctuary" className="scroll-mt-16 border-t border-white/[0.08] py-28 sm:py-36">
          <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-12">
            <div className="flex items-center gap-4 text-xs tabular-nums text-[#94a3b8]">
              <span className="text-[#2997ff] font-semibold">01 — The Threshold</span>
              <span className="flex-1 h-px bg-white/[0.10]" />
              <span>Opening Bell · 09:15 IST</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
              <RevealBlock reducedMotion={reducedMotion} className="lg:col-span-6">
                <h2 className="text-balance text-3xl sm:text-5xl font-semibold tracking-[-0.035em] leading-[1.06] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.8)]">
                  One green pillar, one amber pillar, and zero guesswork.
                </h2>
              </RevealBlock>

              <RevealBlock delay={90} reducedMotion={reducedMotion} className="lg:col-span-6 space-y-5">
                <p className="text-base sm:text-lg leading-relaxed text-[#cbd5e1]">
                  Every trading morning opens beside yesterday’s closing price. As real traders buy and sell in five-minute slices, emerald Bull pillars rise when buyers hold control and warm amber Bear pillars glow when sellers push back.
                </p>
                <p className="text-sm leading-relaxed text-[#94a3b8]">
                  Notice the monolith avenue gliding behind this screen: every pillar height mirrors today’s live five-minute trading volume in <span className="text-white font-medium">{selectedSymbol}</span>. You do not need to memorize dozens of Wall Street indicators—just watch balance vs tilt.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-6 border-t border-white/[0.10] tabular-nums">
                  <div>
                    <p className="text-xs text-[#94a3b8]">Yesterday close</p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {metrics.unavailable ? '—' : formatIndex(metrics.prevClose || intraday?.lastPrice)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#94a3b8]">Green buyer slices</p>
                    <p className="mt-1 text-lg font-semibold text-[#30d158]">
                      {metrics.greenPct !== null ? `${metrics.greenPct}%` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#94a3b8]">Day swing range</p>
                    <p className="mt-1 text-lg font-semibold text-[#ff9f0a]">
                      {metrics.swingPct !== null ? `${metrics.swingPct.toFixed(2)}%` : '—'}
                    </p>
                  </div>
                </div>
              </RevealBlock>
            </div>
          </div>
        </section>

        {/* CHAPTER 02 · THREE LUMINOUS PATHWAY CARDS (KAGE 01/03 · 02/03 · 03/03 ARCHITECTURE) */}
        <section id="pathways" ref={pathwaysRef} className="scroll-mt-16 border-t border-white/[0.08] py-24 sm:py-32">
          <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-12">
            <div className="flex items-center gap-4 text-xs tabular-nums text-[#94a3b8]">
              <span className="text-[#2997ff] font-semibold">02 — Three Calm Signals</span>
              <span className="flex-1 h-px bg-white/[0.10]" />
              <span>Overall Health · {metrics.unavailable ? '—' : animOverall} / 100</span>
            </div>

            <RevealBlock reducedMotion={reducedMotion} className="flex flex-wrap items-end justify-between gap-6">
              <h2 className="max-w-2xl text-balance text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
                Three simple checks before anyone clicks buy.
              </h2>
              <p className="max-w-md text-sm text-[#94a3b8] leading-relaxed">
                Instead of staring at twenty noisy lines, <span className="brand-wordmark text-white">pulse intraday</span> grades {selectedSymbol} across three kid-clear yardsticks. Click a pathway card to inspect its rule.
              </p>
            </RevealBlock>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {pathwayCards.map((card, idx) => {
                const active = focusedPathway === idx;
                return (
                  <button
                    key={card.num}
                    type="button"
                    onClick={() => setFocusedPathway(idx)}
                    className={cn(
                      'relative text-left rounded-3xl overflow-hidden p-7 min-h-[360px] flex flex-col justify-between transition-all duration-300 cursor-pointer border',
                      active
                        ? 'bg-[#0c131d]/92 border-white/30 -translate-y-1'
                        : 'bg-[#080c12]/84 border-white/[0.10] hover:border-white/25'
                    )}
                  >
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: card.glowStyle }} />

                    <div className="relative z-10 flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[#94a3b8]">{card.kicker}</span>
                      <span className="font-semibold text-white/70">{card.num}</span>
                    </div>

                    <div className="relative z-10 space-y-4 my-6">
                      <div className="flex items-baseline gap-2 tabular-nums">
                        <span className="text-5xl font-semibold tracking-[-0.04em] text-white">
                          {card.score}
                        </span>
                        <span className="text-xs text-[#94a3b8]">/ 100</span>
                      </div>
                      <h3 className="text-xl font-semibold text-white">{card.title}</h3>
                      <ScaleMeter
                        value={card.score}
                        trackClassName="bg-white/10"
                        fillClassName={
                          idx === 0
                            ? 'bg-[#2997ff]'
                            : idx === 1
                              ? 'bg-[#30d158]'
                              : 'bg-[#ff9f0a]'
                        }
                        reducedMotion={reducedMotion}
                      />
                    </div>

                    <div className="relative z-10 pt-4 border-t border-white/[0.10] space-y-1.5">
                      <p className="text-xs font-medium text-white">{card.question}</p>
                      <p className="text-xs leading-relaxed text-[#94a3b8]">{card.kidTip}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* CHAPTER 03 · INTERACTIVE NUMBERED LESSONS & GUIDED 09:15-15:30 SESSION SCRUBBER */}
        <section id="lessons" ref={lessonsRef} className="scroll-mt-16 border-t border-white/[0.08] py-24 sm:py-32">
          <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-10">
            <div className="flex items-center gap-4 text-xs tabular-nums text-[#94a3b8]">
              <span className="text-[#2997ff] font-semibold">03 — Step-by-Step Day Scrubber</span>
              <span className="flex-1 h-px bg-white/[0.10]" />
              <span>Clock · {formatClockFromPct(effectiveScrubPct)}</span>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <h2 className="text-balance text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-[1.08]">
                  Five chapters. One calm trading day.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-[#94a3b8]">
                  Scrolling naturally glides through today’s session in <span className="text-white font-medium">{selectedSymbol}</span>, or you can click any chapter below or drag the timeline bar to pause on a lesson.
                </p>
              </div>

              {!followScroll && (
                <button
                  type="button"
                  onClick={() => setFollowScroll(true)}
                  className="h-9 px-4 rounded-full inline-flex items-center gap-1.5 text-xs font-medium bg-[#0071e3]/20 border border-[#2997ff]/45 text-[#93c5fd] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Sync back to scroll
                </button>
              )}
            </div>

            {/* Interactive Day Bar Scrubber Panel */}
            <div className="rounded-3xl bg-[#0a0e14]/88 border border-white/[0.10] p-6 sm:p-8 space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="font-medium text-white">
                    {activeLesson.time} · <span className="text-[#2997ff]">{activeLesson.title}</span>
                  </span>
                  <span className="text-[#94a3b8]">
                    {followScroll ? 'Scroll-synced · drag to pause' : 'Manual scrub active'}
                  </span>
                </div>

                <ScaleMeter
                  value={effectiveScrubPct}
                  trackClassName="bg-white/10"
                  fillClassName="bg-gradient-to-r from-[#0071e3] via-[#2997ff] to-[#30d158]"
                  reducedMotion={reducedMotion}
                />

                <label className="block">
                  <span className="sr-only">Scrub through the trading day</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={effectiveScrubPct}
                    onChange={(e) => {
                      setFollowScroll(false);
                      setManualScrubPct(Number(e.target.value));
                    }}
                    className="w-full accent-[#2997ff] cursor-pointer"
                  />
                </label>
              </div>

              {sparkBars.length > 0 && (
                <div>
                  <div className="flex items-center justify-between text-xs text-[#94a3b8] mb-3 tabular-nums">
                    <span>72 live 5-minute slices ({selectedSymbol})</span>
                    <span>Green = buyers won · Amber = sellers won</span>
                  </div>
                  <div className="h-24 flex items-end gap-[2px]">
                    {sparkBars.map((bar) => (
                      <div
                        key={`${bar.time}-${bar.idx}`}
                        title={`${bar.time} IST`}
                        className={cn(
                          'flex-1 h-full origin-bottom rounded-t-sm transition-[transform,opacity] duration-300',
                          bar.up ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
                          bar.inSlice ? 'opacity-100' : 'opacity-25'
                        )}
                        style={{ transform: `scaleY(${bar.ratio.toFixed(3)})` }}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-white/[0.08] pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-sm text-[#e2e8f0] leading-relaxed max-w-2xl">{activeLesson.desc}</p>
                <p className="text-xs font-medium text-[#30d158] shrink-0 max-w-xs">
                  Rule: {activeLesson.rule}
                </p>
              </div>
            </div>

            {/* Kage-Style Clickable Numbered Curriculum Rows */}
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {SANCTUARY_LESSONS.map((les, idx) => {
                const active = activeLessonIdx === idx;
                return (
                  <button
                    key={les.id}
                    type="button"
                    onClick={() => {
                      setFollowScroll(false);
                      setManualScrubPct(les.midpointPct);
                    }}
                    className={cn(
                      'relative w-full text-left py-5 px-2 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-center transition-colors cursor-pointer',
                      active ? 'bg-[#0c131d]/75' : 'hover:bg-white/[0.03]'
                    )}
                  >
                    <div className="md:col-span-1 text-xs font-semibold tabular-nums text-[#2997ff]">
                      {les.num}
                    </div>
                    <div className="md:col-span-4">
                      <h3 className={cn('text-lg font-semibold transition-colors', active ? 'text-white' : 'text-[#cbd5e1]')}>
                        {les.title}
                      </h3>
                    </div>
                    <div className="md:col-span-5 text-sm text-[#94a3b8]">{les.sub}</div>
                    <div className="md:col-span-2 md:text-right text-xs font-medium tabular-nums text-[#94a3b8]">
                      {les.time}
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-0 bottom-0 h-[2px] w-full origin-left bg-[#2997ff] transition-transform duration-500',
                        active ? 'scale-x-100' : 'scale-x-0'
                      )}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* CHAPTER 04 · MOONWATER AI SANCTUARY & STARTING MODES */}
        <section id="afterlight" className="scroll-mt-16 border-t border-white/[0.08] py-24 sm:py-32">
          <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-12">
            <div className="flex items-center gap-4 text-xs tabular-nums text-[#94a3b8]">
              <span className="text-[#2997ff] font-semibold">04 — Moonwater Sanctuary</span>
              <span className="flex-1 h-px bg-white/[0.10]" />
              <span>AI Verdict & Workspace</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <RevealBlock
                reducedMotion={reducedMotion}
                className="lg:col-span-6 rounded-3xl bg-[#0a0e14]/88 border border-white/[0.10] p-7 sm:p-8 flex flex-col justify-between"
              >
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-4">
                    <div>
                      <span className="text-xs font-medium text-[#2997ff]">
                        10-Second AI Verdict · {selectedSymbol}
                      </span>
                      <h3 className="mt-1 text-2xl font-semibold text-white">{metrics.verdictLabel}</h3>
                    </div>
                    <span className="text-2xl font-semibold tabular-nums text-[#2997ff]">
                      {metrics.overallScore} / 100
                    </span>
                  </div>

                  <div className="space-y-4 text-sm leading-relaxed">
                    <div>
                      <p className="text-xs font-semibold text-[#30d158] mb-1">Strong case (Bull side)</p>
                      <p className="text-[#cbd5e1]">{metrics.bullLine}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#ff9f0a] mb-1">Risk check (Bear side)</p>
                      <p className="text-[#cbd5e1]">{metrics.bearLine}</p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 pt-5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-4 tabular-nums text-xs">
                  <div className="flex items-center gap-5">
                    <div>
                      <span className="text-[#94a3b8] block">Day floor</span>
                      <span className="font-semibold text-white">{formatIndex(metrics.supportPrice)}</span>
                    </div>
                    <div>
                      <span className="text-[#94a3b8] block">Day ceiling</span>
                      <span className="font-semibold text-white">{formatIndex(metrics.resistancePrice)}</span>
                    </div>
                  </div>
                  <Button variant="light" size="sm" onClick={onLaunchAnalyzer}>
                    Open AI Analyzer
                  </Button>
                </div>
              </RevealBlock>

              <RevealBlock delay={80} reducedMotion={reducedMotion} className="lg:col-span-6 flex flex-col justify-between gap-4">
                <div className="h-[280px] sm:h-[320px] flex-1 w-full rounded-3xl overflow-hidden bg-[#a8b0bd] border border-white/[0.14]">
                  <div className="shader-frame">
                    <GlassAiButton onActivate={onLaunchAnalyzer} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94a3b8] px-1">
                  <span className="font-medium text-white">
                    {launchingAnalyzer
                      ? 'Burst triggered · Opening AI Analyzer…'
                      : 'Click the glass orb to play the burst and inspect live AI research'}
                  </span>
                  <span>NSE MCP Grounded</span>
                </div>
              </RevealBlock>
            </div>

            {/* Two Clear Starting Paths + Classic 3D Showcase Link */}
            <div id="guide-start" className="scroll-mt-20 grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
              <div className="rounded-3xl bg-[#0a0e14]/88 border border-white/[0.10] p-7 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-semibold text-white">Instant Demo Mode</h3>
                    <span className="text-xs font-semibold text-[#2997ff]">Zero sign-up</span>
                  </div>
                  <p className="text-sm text-[#94a3b8] leading-relaxed">
                    Open a preloaded demo ledger right away to practice logging entries, setting alerts, and testing Gemini’s 6-analyst review safely.
                  </p>
                  <ul className="space-y-2 text-xs text-[#cbd5e1] pt-1">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#2997ff] shrink-0" />
                      One-click Demo Trader session
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#2997ff] shrink-0" />
                      Live NSE quotes & intraday comparisons
                    </li>
                  </ul>
                </div>

                <Button variant="primary" size="lg" onClick={isAuthenticated ? onEnterWorkspace : onOpenDemo}>
                  {isAuthenticated ? 'Enter workspace' : 'Launch instant demo'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>

              <div className="rounded-3xl bg-[#0a0e14]/88 border border-white/[0.10] p-7 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-semibold text-white">Personal Trade Journal</h3>
                    <span className="text-xs font-semibold text-[#30d158]">Private OTP ledger</span>
                  </div>
                  <p className="text-sm text-[#94a3b8] leading-relaxed">
                    Create an isolated journal verified by a 6-digit email code, or switch over to the classic 3D candlestick showcase page.
                  </p>
                  <ul className="space-y-2 text-xs text-[#cbd5e1] pt-1">
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                      Private session storage & zero ad tracking
                    </li>
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                      Synced Overview, Journal, Alerts & AI Analyzer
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
                  <Button
                    variant="outline"
                    size="default"
                    onClick={onOpenShowcase}
                    className="bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                  >
                    Open 3D Showcase
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
