import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import EntryThreeCanvas from '@/components/EntryThreeCanvas';
import { Button } from '@/components/ui/button';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';

const INTRO_TICKERS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

const INTRO_CHAPTERS = [
  {
    id: 'why-pulse',
    stageLabel: '2D NSE Intraday Graph',
    progress: 0.04,
  },
  {
    id: 'nse-data',
    stageLabel: '01 · Verified NSE Stats',
    progress: 0.34,
  },
  {
    id: 'ai-debate',
    stageLabel: '02 · Bull vs. Bear Zones',
    progress: 0.66,
  },
  {
    id: 'verdict',
    stageLabel: '03 · Clear Buy, Hold, or Sell',
    progress: 0.94,
  },
];

function formatCompactVolume(vol) {
  const n = Number(vol);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return String(Math.round(n));
}

export default function ProductLandingIntro({
  selectedSymbol = 'NIFTY 50',
  onSelectSymbol,
  intradayPayload,
  intradayLoading = false,
  reducedMotion = false,
  onEnterHome,
}) {
  const storyRef = useRef(null);
  const targetProgressRef = useRef(0.04);
  const hasUserScrolledRef = useRef(false);
  const autoAdvanceTimerRef = useRef(null);
  const navigatedRef = useRef(false);

  const [activeChapter, setActiveChapter] = useState(0);
  const [pageProgress, setPageProgress] = useState(0);
  const [isEnteringHome, setIsEnteringHome] = useState(false);
  const [cursorInfo, setCursorInfo] = useState(null);

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;

  useEffect(() => {
    setCursorInfo(null);
  }, [selectedSymbol]);

  const triggerHomeEntry = () => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    window.clearTimeout(autoAdvanceTimerRef.current);
    onEnterHome?.();
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    navigatedRef.current = false;
    hasUserScrolledRef.current = false;

    let rafId = null;

    const handleFrame = () => {
      rafId = null;
      const doc = document.documentElement;
      const scrollY = window.scrollY || doc.scrollTop || 0;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      const totalRatio = Math.min(1, Math.max(0, scrollY / maxScroll));

      if (scrollY > 40) {
        hasUserScrolledRef.current = true;
      }

      setPageProgress(totalRatio);

      if (storyRef.current) {
        const rect = storyRef.current.getBoundingClientRect();
        const storySpan = Math.max(1, rect.height - window.innerHeight * 0.72);
        const storyRaw = Math.min(1, Math.max(0, (-rect.top + window.innerHeight * 0.12) / storySpan));
        targetProgressRef.current = storyRaw;
      } else {
        targetProgressRef.current = totalRatio;
      }

      const nextChapter =
        totalRatio < 0.2 ? 0 : totalRatio < 0.46 ? 1 : totalRatio < 0.74 ? 2 : 3;
      setActiveChapter(nextChapter);

      const bottomGap = doc.scrollHeight - (scrollY + window.innerHeight);
      const reachedEnd = hasUserScrolledRef.current && (totalRatio >= 0.96 || bottomGap <= 48);

      if (reachedEnd && !navigatedRef.current) {
        setIsEnteringHome(true);
        if (!autoAdvanceTimerRef.current) {
          const settleMs = reducedMotion ? 120 : 520;
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            triggerHomeEntry();
          }, settleMs);
        }
      } else if (totalRatio < 0.9 && bottomGap > 140) {
        setIsEnteringHome(false);
        if (autoAdvanceTimerRef.current) {
          window.clearTimeout(autoAdvanceTimerRef.current);
          autoAdvanceTimerRef.current = null;
        }
      }
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(handleFrame);
      }
    };

    handleFrame();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.clearTimeout(autoAdvanceTimerRef.current);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [reducedMotion]);

  const jumpToSection = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    hasUserScrolledRef.current = true;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
  };

  const scrollBackToTop = () => {
    window.clearTimeout(autoAdvanceTimerRef.current);
    autoAdvanceTimerRef.current = null;
    setIsEnteringHome(false);
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  // Live NSE stats computed cleanly from active feed + scroll cursor
  const liveStats = useMemo(() => {
    const prevClose = Number(intraday?.previousClose ?? quote?.previousClose ?? 0);
    const activePrice = Number(cursorInfo?.bar?.close ?? intraday?.lastPrice ?? quote?.lastPrice ?? 0);
    const changePct =
      prevClose > 0 && activePrice > 0
        ? ((activePrice - prevClose) / prevClose) * 100
        : Number(intraday?.changePct ?? quote?.changePct ?? 0);

    const open = Number(intraday?.open ?? quote?.open ?? prevClose);
    const high = Number(intraday?.high ?? quote?.high ?? activePrice);
    const low = Number(intraday?.low ?? quote?.low ?? activePrice);
    const bars = Array.isArray(intraday?.bars) ? intraday.bars : [];
    const totalVol = quote?.volume || bars.reduce((acc, b) => acc + Number(b.volume || 0), 0);

    return {
      price: activePrice,
      prevClose,
      open,
      high,
      low,
      changePct,
      isUp: changePct >= 0,
      timeLabel: cursorInfo?.bar?.time || '15:30',
      volumeLabel: formatCompactVolume(totalVol),
      feedLabel: quote?.freshness === 'live' ? 'NSE Live' : quote?.symbol ? 'NSE Feed' : 'NSE Session',
    };
  }, [cursorInfo, intraday, quote]);

  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const clampedPct = Math.round(pageProgress * 100);
  const ringOffset = ringCircumference * (1 - Math.min(1, Math.max(0, pageProgress)));

  return (
    <div
      className={cn(
        'relative bg-[#09090b] text-white transition-opacity duration-500',
        isEnteringHome ? 'opacity-90' : 'opacity-100'
      )}
    >
      {/* Subtle dark cobalt radial top light */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-[radial-gradient(ellipse_at_72%_18%,rgba(41,151,255,0.14),transparent_62%)]"
      />

      {/* MAIN SCROLLYTELLING CONTAINER */}
      <div ref={storyRef} className="relative mx-auto max-w-[1280px] px-6 lg:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-12 items-start">
          {/* STICKY RIGHT: 2D BLACK NSE GRAPH & REAL NSE STATS FIRST */}
          <div className="order-1 lg:order-2 lg:col-span-6 pt-6 lg:pt-0 lg:sticky lg:top-20 z-10">
            <div className="rounded-[24px] border border-white/[0.10] bg-[#09090b] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)] overflow-hidden">
              {/* Top Ticker Switcher + Live NSE Quote Strip */}
              <div className="px-5 pt-4 pb-3 border-b border-white/[0.08] bg-[#0f1014]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Select NSE stock">
                    {INTRO_TICKERS.map((ticker) => {
                      const active = selectedSymbol === ticker;
                      return (
                        <button
                          key={ticker}
                          type="button"
                          onClick={() => onSelectSymbol?.(ticker)}
                          className={cn(
                            'h-7 px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums',
                            active
                              ? 'bg-white text-[#09090b]'
                              : 'bg-white/[0.06] text-[#a1a1aa] hover:bg-white/[0.12] hover:text-white'
                          )}
                        >
                          {ticker}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-medium text-[#8e8e93] tabular-nums">
                    {liveStats.feedLabel} · {liveStats.timeLabel} IST
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-4 tabular-nums">
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.03em] text-white">
                      {intradayLoading && !liveStats.price ? 'Loading…' : formatIndex(liveStats.price)}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs sm:text-sm font-semibold',
                        liveStats.isUp ? 'text-[#30d158]' : 'text-[#ff453a]'
                      )}
                    >
                      {liveStats.isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      {formatSignedPct(liveStats.changePct)}
                    </span>
                  </div>

                  <span className="text-xs font-medium text-[#2997ff] truncate">
                    {INTRO_CHAPTERS[activeChapter]?.stageLabel}
                  </span>
                </div>
              </div>

              {/* Center 2D Orthographic Three.js Graph on Pure #09090b Black */}
              <div className="h-[235px] sm:h-[290px] lg:h-[330px] w-full bg-[#09090b]">
                <EntryThreeCanvas
                  targetProgressRef={targetProgressRef}
                  intradayData={intraday}
                  selectedSymbol={selectedSymbol}
                  reducedMotion={reducedMotion}
                  onCursorUpdate={setCursorInfo}
                />
              </div>

              {/* Clean 2D Time Axis Strip */}
              <div className="px-5 py-1.5 border-t border-white/[0.06] bg-[#09090b] flex items-center justify-between text-[10px] font-medium text-[#71717a] tabular-nums">
                <span>09:15 IST</span>
                <span>10:45</span>
                <span>12:20</span>
                <span>13:55</span>
                <span>15:30 IST</span>
              </div>

              {/* Bottom Real NSE Stats Strip */}
              <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0f1014] grid grid-cols-4 gap-3 tabular-nums">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#71717a]">Open</span>
                  <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-white">
                    {liveStats.open > 0 ? formatIndex(liveStats.open) : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#71717a]">Prev Close</span>
                  <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-white">
                    {liveStats.prevClose > 0 ? formatIndex(liveStats.prevClose) : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#71717a]">Day High / Low</span>
                  <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-white truncate">
                    {liveStats.high > 0 ? `${formatIndex(liveStats.high)} / ${formatIndex(liveStats.low)}` : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#71717a]">Session Vol</span>
                  <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-white">
                    {liveStats.volumeLabel}
                  </span>
                </div>
              </div>

              {/* Smooth scroll progress bar */}
              <div className="h-1 w-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full w-full origin-left bg-[#2997ff] transition-transform duration-150 ease-out"
                  style={{ transform: `scaleX(${Math.max(0.04, pageProgress)})` }}
                />
              </div>
            </div>
          </div>

          {/* LEFT EDITORIAL PITCH CHAPTERS */}
          <div className="order-2 lg:order-1 lg:col-span-6">
            {/* HERO BEAT */}
            <section
              id="why-pulse"
              className="py-10 sm:py-14 lg:min-h-[84vh] flex flex-col justify-center"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              >
                <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase">
                  Pulse Intraday · NSE Clarity
                </p>

                <h1 className="mt-4 text-balance text-[clamp(2.45rem,5.1vw,4.15rem)] font-semibold tracking-[-0.045em] leading-[1.03] text-white">
                  Know when to buy, hold, or sell.
                </h1>

                <p className="mt-5 max-w-lg text-base sm:text-xl leading-relaxed text-[#a1a1aa]">
                  Live NSE market stats, a clean 2D session graph, and a Bull vs. Bear AI debate—made simple so anyone can invest with clarity.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Button variant="light" size="lg" onClick={triggerHomeEntry}>
                    Enter Pulse Intraday
                    <ArrowRight className="w-4 h-4" />
                  </Button>

                  <button
                    type="button"
                    onClick={() => jumpToSection('nse-data')}
                    className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium text-white bg-white/[0.08] border border-white/[0.14] hover:bg-white/[0.14] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    See how it works
                    <motion.span
                      animate={reducedMotion ? undefined : { y: [0, 3, 0] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                      className="inline-flex"
                    >
                      <ArrowDown className="w-4 h-4 text-[#2997ff]" />
                    </motion.span>
                  </button>
                </div>

                <p className="mt-7 text-xs font-medium text-[#71717a] tabular-nums">
                  Live NSE Stats · Bull vs. Bear AI · Scroll to enter the live app
                </p>
              </motion.div>
            </section>

            {/* BEAT 01: HOW IT IS DIFFERENT (VERIFIED NSE DATA) */}
            <section
              id="nse-data"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-white/[0.08]"
            >
              <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums">
                01 · How we are different
              </p>

              <h2 className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-white">
                Real NSE numbers. Zero made-up prices.
              </h2>

              <p className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#a1a1aa]">
                Ordinary AI tools guess stock numbers. Pulse Intraday checks live NSE market feeds first—if verified proof isn’t there, it stops cleanly.
              </p>

              <div className="mt-8 divide-y divide-white/[0.08] border border-white/[0.10] bg-[#111216] rounded-2xl px-5">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="w-4 h-4 text-[#2997ff] shrink-0" />
                    <span className="text-sm font-semibold text-white">Verified NSE Market Data</span>
                  </div>
                  <span className="text-xs sm:text-sm text-[#a1a1aa] text-right">
                    Live intraday ticks &amp; volume
                  </span>
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <TrendingUp className="w-4 h-4 text-[#30d158] shrink-0" />
                    <span className="text-sm font-semibold text-white">Strict Grounding</span>
                  </div>
                  <span className="text-xs sm:text-sm text-[#a1a1aa] text-right">
                    Refuses to invent missing quotes
                  </span>
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Scale className="w-4 h-4 text-white shrink-0" />
                    <span className="text-sm font-semibold text-white">Beginner Clear</span>
                  </div>
                  <span className="text-xs sm:text-sm text-[#a1a1aa] text-right">
                    Plain English, zero broker clutter
                  </span>
                </div>
              </div>
            </section>

            {/* BEAT 02: MULTI-MODEL BULL VS. BEAR DEBATE */}
            <section
              id="ai-debate"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-white/[0.08]"
            >
              <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums">
                02 · AI model debate
              </p>

              <h2 className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-white">
                Two AIs argue. One neutral judge decides.
              </h2>

              <p className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#a1a1aa]">
                Watch the Bull and Bear zones light up right on the NSE chart—testing the upside thesis against every hidden risk before you trade.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="rounded-2xl bg-[#111216] border border-white/[0.10] p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#30d158]">
                    Bull Analyst
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    Builds the upside case
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">
                    Checks momentum, strength, and support levels.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#111216] border border-white/[0.10] p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#ff453a]">
                    Bear Analyst
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    Challenges every flaw
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">
                    Flags high risk, sharp drops, and weak volume.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#111216] border border-[#2997ff]/45 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#2997ff]">
                    Neutral Judge
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    Weighs both sides fairly
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">
                    Delivers one calm, balanced takeaway.
                  </p>
                </div>
              </div>
            </section>

            {/* BEAT 03: CLEAR BUY / HOLD / SELL VERDICT */}
            <section
              id="verdict"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-white/[0.08]"
            >
              <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase tabular-nums">
                03 · Actionable clarity
              </p>

              <h2 className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-white">
                One simple call: Buy, Hold, or Sell.
              </h2>

              <p className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#a1a1aa]">
                Leave with a clear decision, safety stop-loss levels, and a risk-free paper trading journal to practice first.
              </p>

              <div className="mt-8 grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#111216] border border-white/[0.10] p-4 sm:p-5">
                  <span className="text-sm sm:text-base font-bold tracking-tight text-[#30d158]">
                    BUY
                  </span>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a1a1aa]">
                    Data &amp; reward favor entering carefully.
                  </p>
                </div>
                <div className="rounded-2xl bg-[#111216] border border-white/[0.10] p-4 sm:p-5">
                  <span className="text-sm sm:text-base font-bold tracking-tight text-[#f59e0b]">
                    HOLD
                  </span>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a1a1aa]">
                    Signals are mixed. Stay patient.
                  </p>
                </div>
                <div className="rounded-2xl bg-[#111216] border border-white/[0.10] p-4 sm:p-5">
                  <span className="text-sm sm:text-base font-bold tracking-tight text-[#ff453a]">
                    SELL
                  </span>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a1a1aa]">
                    Risk outweighs gain. Protect capital.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* FINAL SCROLL-COMPLETION RUNWAY: AUTOMATICALLY ENTERS THE MAIN HOME PAGE */}
      <section
        id="enter-gate"
        aria-live="polite"
        className="relative bg-[#09090b] border-t border-white/[0.08] min-h-[68vh] flex items-center justify-center px-6 py-20"
      >
        <div className="mx-auto max-w-2xl w-full text-center flex flex-col items-center">
          <div className="relative w-16 h-16 flex items-center justify-center mb-6">
            <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
              <circle
                cx="32"
                cy="32"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="4"
              />
              <circle
                cx="32"
                cy="32"
                r={ringRadius}
                fill="none"
                stroke={isEnteringHome ? '#30d158' : '#2997ff'}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset,stroke] duration-150"
              />
            </svg>
            <span className="absolute text-xs font-semibold tabular-nums text-white">
              {isEnteringHome ? (
                <Check className="w-5 h-5 text-[#30d158]" />
              ) : (
                `${clampedPct}%`
              )}
            </span>
          </div>

          <p className="text-xs font-semibold tracking-wider uppercase text-[#2997ff]">
            {isEnteringHome ? 'Scroll complete' : '04 · Almost there'}
          </p>

          <h2 className="mt-3 text-balance text-3xl sm:text-5xl font-semibold tracking-[-0.04em] text-white">
            {isEnteringHome
              ? 'Opening Pulse Intraday…'
              : 'Keep scrolling to enter the live workspace.'}
          </h2>

          <p className="mt-4 max-w-md text-sm sm:text-base text-[#a1a1aa]">
            {isEnteringHome
              ? 'Taking you straight into the interactive NSE market stage and trade workspace.'
              : 'Reaching the bottom automatically launches the full Pulse Intraday platform.'}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button variant="light" size="lg" onClick={triggerHomeEntry}>
              Enter Pulse Intraday now
              <ArrowRight className="w-4 h-4" />
            </Button>

            <button
              type="button"
              onClick={scrollBackToTop}
              className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium text-[#d4d4d8] bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.14] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
              Back to top
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
