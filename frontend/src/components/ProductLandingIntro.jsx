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
import { PredictiveArcCanvas } from '@/shaders/neuform-isolated/NeuformCraftEffects';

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

  const floatProps = (delay = 0, distance = 6, duration = 5.2) =>
    reducedMotion
      ? {}
      : {
          animate: { y: [0, -distance, 0] },
          transition: {
            duration,
            delay,
            repeat: Infinity,
            ease: 'easeInOut',
          },
        };

  return (
    <div
      className={cn(
        'relative bg-white text-[#0f172a] transition-opacity duration-500',
        isEnteringHome ? 'opacity-90' : 'opacity-100'
      )}
    >
      {/* THREEUI HALFTONE FLOW BACKGROUND (WHITE CANVAS + BLACK HALFTONE DOTS, LANDING VIEW ONLY) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        <div className="shader-frame">
          <PredictiveArcCanvas
            variant="halftone-flow"
            mode="light"
            hue={0}
            saturation={1.00}
            brightness={1.00}
          />
        </div>
      </div>

      {/* MAIN SCROLLYTELLING CONTAINER */}
      <div ref={storyRef} className="relative z-10 mx-auto max-w-[1280px] px-6 lg:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-12 items-start">
          {/* STICKY RIGHT: 2D BLACK NSE GRAPH & REAL NSE STATS (PRESERVED) */}
          <div className="order-1 lg:order-2 lg:col-span-6 pt-6 lg:pt-0 lg:sticky lg:top-20 z-10">
            <div className="rounded-[24px] border border-black/[0.14] bg-[#09090b] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.22)] overflow-hidden">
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

          {/* LEFT EDITORIAL PITCH CHAPTERS — FLOATING DIRECTLY ON WHITE + BLACK HALFTONE BACKGROUND (ZERO TEXT CARDS) */}
          <div className="order-2 lg:order-1 lg:col-span-6">
            {/* HERO BEAT */}
            <section
              id="why-pulse"
              className="py-10 sm:py-14 lg:min-h-[84vh] flex flex-col justify-center"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              >
                <motion.p
                  {...floatProps(0, 4, 5)}
                  className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase"
                >
                  Pulse Intraday · NSE Clarity
                </motion.p>

                <motion.h1
                  {...floatProps(0.15, 6, 5.6)}
                  className="mt-4 text-balance text-[clamp(2.45rem,5.1vw,4.15rem)] font-semibold tracking-[-0.045em] leading-[1.03] text-[#09090b]"
                >
                  Know when to buy, hold, or sell.
                </motion.h1>

                <motion.p
                  {...floatProps(0.3, 4, 6)}
                  className="mt-5 max-w-lg text-base sm:text-xl leading-relaxed text-[#27272a]"
                >
                  Live NSE market stats, a clean 2D session graph, and a Bull vs. Bear AI debate—made simple so anyone can invest with clarity.
                </motion.p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Button variant="primary" size="lg" onClick={triggerHomeEntry}>
                    Enter Pulse Intraday
                    <ArrowRight className="w-4 h-4" />
                  </Button>

                  <button
                    type="button"
                    onClick={() => jumpToSection('nse-data')}
                    className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium text-[#09090b] bg-white/90 border border-black/[0.14] hover:bg-white hover:border-black/[0.28] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    See how it works
                    <motion.span
                      animate={reducedMotion ? undefined : { y: [0, 3, 0] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                      className="inline-flex"
                    >
                      <ArrowDown className="w-4 h-4 text-[#0071e3]" />
                    </motion.span>
                  </button>
                </div>

                <p className="mt-7 text-xs font-medium text-[#52525b] tabular-nums">
                  Live NSE Stats · Bull vs. Bear AI · Scroll to enter the live app
                </p>
              </motion.div>
            </section>

            {/* BEAT 01: HOW IT IS DIFFERENT (CARD-FREE FLOATING TEXT) */}
            <section
              id="nse-data"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-black/[0.10]"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              >
                <motion.p
                  {...floatProps(0.1, 4, 5)}
                  className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase tabular-nums"
                >
                  01 · How we are different
                </motion.p>

                <motion.h2
                  {...floatProps(0.2, 6, 5.8)}
                  className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-[#09090b]"
                >
                  Real NSE numbers. Zero made-up prices.
                </motion.h2>

                <motion.p
                  {...floatProps(0.35, 4, 6.2)}
                  className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#27272a]"
                >
                  Ordinary AI tools guess stock numbers. Pulse Intraday checks live NSE market feeds first—if verified proof isn’t there, it stops cleanly.
                </motion.p>

                <div className="mt-8 space-y-5">
                  <motion.div
                    {...floatProps(0.15, 5, 4.8)}
                    className="flex items-center justify-between gap-4 border-b border-black/[0.10] pb-4"
                  >
                    <div className="flex items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-[#0071e3] shrink-0" />
                      <span className="text-sm sm:text-base font-semibold text-[#09090b]">
                        Verified NSE Market Data
                      </span>
                    </div>
                    <span className="text-xs sm:text-sm font-medium text-[#3f3f46] text-right">
                      Live intraday ticks &amp; volume
                    </span>
                  </motion.div>

                  <motion.div
                    {...floatProps(0.45, 5, 5.3)}
                    className="flex items-center justify-between gap-4 border-b border-black/[0.10] pb-4"
                  >
                    <div className="flex items-center gap-3">
                      <TrendingUp className="w-4 h-4 text-[#15803d] shrink-0" />
                      <span className="text-sm sm:text-base font-semibold text-[#09090b]">
                        Strict Grounding
                      </span>
                    </div>
                    <span className="text-xs sm:text-sm font-medium text-[#3f3f46] text-right">
                      Refuses to invent missing quotes
                    </span>
                  </motion.div>

                  <motion.div
                    {...floatProps(0.75, 5, 5.7)}
                    className="flex items-center justify-between gap-4 border-b border-black/[0.10] pb-4"
                  >
                    <div className="flex items-center gap-3">
                      <Scale className="w-4 h-4 text-[#09090b] shrink-0" />
                      <span className="text-sm sm:text-base font-semibold text-[#09090b]">
                        Beginner Clear
                      </span>
                    </div>
                    <span className="text-xs sm:text-sm font-medium text-[#3f3f46] text-right">
                      Plain English, zero broker clutter
                    </span>
                  </motion.div>
                </div>
              </motion.div>
            </section>

            {/* BEAT 02: MULTI-MODEL BULL VS. BEAR DEBATE (CARD-FREE FLOATING TEXT) */}
            <section
              id="ai-debate"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-black/[0.10]"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              >
                <motion.p
                  {...floatProps(0.1, 4, 5)}
                  className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase tabular-nums"
                >
                  02 · AI model debate
                </motion.p>

                <motion.h2
                  {...floatProps(0.25, 6, 5.6)}
                  className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-[#09090b]"
                >
                  Two AIs argue. One neutral judge decides.
                </motion.h2>

                <motion.p
                  {...floatProps(0.4, 4, 6)}
                  className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#27272a]"
                >
                  Watch the Bull and Bear zones light up right on the NSE chart—testing the upside thesis against every hidden risk before you trade.
                </motion.p>

                <div className="mt-9 grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <motion.div {...floatProps(0.1, 6, 4.9)} className="pt-2 border-t-2 border-[#15803d]">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#15803d]">
                      Bull Analyst
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#09090b]">
                      Builds the upside case
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#3f3f46]">
                      Checks momentum, strength, and support levels.
                    </p>
                  </motion.div>

                  <motion.div {...floatProps(0.4, 6, 5.4)} className="pt-2 border-t-2 border-[#b91c1c]">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#b91c1c]">
                      Bear Analyst
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#09090b]">
                      Challenges every flaw
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#3f3f46]">
                      Flags high risk, sharp drops, and weak volume.
                    </p>
                  </motion.div>

                  <motion.div {...floatProps(0.7, 6, 5.9)} className="pt-2 border-t-2 border-[#0071e3]">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#0071e3]">
                      Neutral Judge
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#09090b]">
                      Weighs both sides fairly
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#3f3f46]">
                      Delivers one calm, balanced takeaway.
                    </p>
                  </motion.div>
                </div>
              </motion.div>
            </section>

            {/* BEAT 03: CLEAR BUY / HOLD / SELL VERDICT (CARD-FREE FLOATING TEXT) */}
            <section
              id="verdict"
              className="py-14 lg:min-h-[82vh] flex flex-col justify-center border-t border-black/[0.10]"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              >
                <motion.p
                  {...floatProps(0.1, 4, 5)}
                  className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase tabular-nums"
                >
                  03 · Actionable clarity
                </motion.p>

                <motion.h2
                  {...floatProps(0.25, 6, 5.7)}
                  className="mt-3 text-balance text-[clamp(2rem,3.9vw,3.15rem)] font-semibold tracking-[-0.04em] leading-[1.07] text-[#09090b]"
                >
                  One simple call: Buy, Hold, or Sell.
                </motion.h2>

                <motion.p
                  {...floatProps(0.4, 4, 6.1)}
                  className="mt-4 max-w-lg text-base sm:text-lg leading-relaxed text-[#27272a]"
                >
                  Leave with a clear decision, safety stop-loss levels, and a risk-free paper trading journal to practice first.
                </motion.p>

                <div className="mt-9 grid grid-cols-3 gap-5">
                  <motion.div {...floatProps(0.1, 6, 4.7)} className="pt-2 border-t-2 border-[#15803d]">
                    <span className="text-base sm:text-lg font-bold tracking-tight text-[#15803d]">
                      BUY
                    </span>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#3f3f46]">
                      Data &amp; reward favor entering carefully.
                    </p>
                  </motion.div>

                  <motion.div {...floatProps(0.4, 6, 5.2)} className="pt-2 border-t-2 border-[#b45309]">
                    <span className="text-base sm:text-lg font-bold tracking-tight text-[#b45309]">
                      HOLD
                    </span>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#3f3f46]">
                      Signals are mixed. Stay patient.
                    </p>
                  </motion.div>

                  <motion.div {...floatProps(0.7, 6, 5.7)} className="pt-2 border-t-2 border-[#b91c1c]">
                    <span className="text-base sm:text-lg font-bold tracking-tight text-[#b91c1c]">
                      SELL
                    </span>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#3f3f46]">
                      Risk outweighs gain. Protect capital.
                    </p>
                  </motion.div>
                </div>
              </motion.div>
            </section>
          </div>
        </div>
      </div>

      {/* FINAL SCROLL-COMPLETION RUNWAY: AUTOMATICALLY ENTERS THE MAIN HOME PAGE */}
      <section
        id="enter-gate"
        aria-live="polite"
        className="relative z-10 bg-transparent border-t border-black/[0.08] min-h-[68vh] flex items-center justify-center px-6 py-20"
      >
        <motion.div
          {...floatProps(0.15, 5, 6)}
          className="mx-auto max-w-2xl w-full text-center flex flex-col items-center"
        >
          <div className="relative w-16 h-16 flex items-center justify-center mb-6">
            <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
              <circle
                cx="32"
                cy="32"
                r={ringRadius}
                fill="none"
                stroke="rgba(15,23,42,0.12)"
                strokeWidth="4"
              />
              <circle
                cx="32"
                cy="32"
                r={ringRadius}
                fill="none"
                stroke={isEnteringHome ? '#15803d' : '#0071e3'}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset,stroke] duration-150"
              />
            </svg>
            <span className="absolute text-xs font-semibold tabular-nums text-[#09090b]">
              {isEnteringHome ? (
                <Check className="w-5 h-5 text-[#15803d]" />
              ) : (
                `${clampedPct}%`
              )}
            </span>
          </div>

          <p className="text-xs font-semibold tracking-wider uppercase text-[#0071e3]">
            {isEnteringHome ? 'Scroll complete' : '04 · Almost there'}
          </p>

          <h2 className="mt-3 text-balance text-3xl sm:text-5xl font-semibold tracking-[-0.04em] text-[#09090b]">
            {isEnteringHome
              ? 'Opening Pulse Intraday…'
              : 'Keep scrolling to enter the live workspace.'}
          </h2>

          <p className="mt-4 max-w-md text-sm sm:text-base text-[#3f3f46]">
            {isEnteringHome
              ? 'Taking you straight into the interactive NSE market stage and trade workspace.'
              : 'Reaching the bottom automatically launches the full Pulse Intraday platform.'}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button variant="primary" size="lg" onClick={triggerHomeEntry}>
              Enter Pulse Intraday now
              <ArrowRight className="w-4 h-4" />
            </Button>

            <button
              type="button"
              onClick={scrollBackToTop}
              className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium text-[#09090b] bg-white/90 border border-black/[0.14] hover:bg-white hover:border-black/[0.28] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
              Back to top
            </button>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
