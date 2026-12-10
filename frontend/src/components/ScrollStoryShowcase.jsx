import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import IntradayThreeStage from '@/components/IntradayThreeStage';
import { Button } from '@/components/ui/button';
import { validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';
import { PortalFieldCollection } from '@/shaders/neuform-isolated/NeuformBatchEffects';

const BEAT_CHAPTERS = [
  {
    id: 'open',
    pill: '01 · Open',
    kicker: '01 · MARKET OPEN · 09:15 IST',
    title: 'Compare today’s open against yesterday’s close.',
    body: 'Every trading day begins with a simple baseline. The first 15 minutes show whether buyers or sellers have early strength—before you risk a rupee.',
    howToUse: 'Wait for clear direction instead of guessing on the very first candle.',
    progress: 0.08,
  },
  {
    id: 'volatility',
    pill: '02 · Momentum',
    kicker: '02 · MORNING MOVE · 10:30 IST',
    title: 'Spot steady moves backed by real volume.',
    body: 'Taller green bars accompanied by rising trading volume signal genuine demand rather than brief price noise.',
    howToUse: 'Record your entry price and stop-loss limit in the journal before price runs away.',
    progress: 0.36,
  },
  {
    id: 'reversal',
    pill: '03 · Pullbacks',
    kicker: '03 · MIDDAY TEST · 12:30 IST',
    title: 'Protect your downside when prices dip.',
    body: 'Sudden midday drops catch unprepared traders off guard. A pre-planned stop floor limits small mistakes before they grow.',
    howToUse: 'Set an NSE price alert and exit calmly if your safety line breaks.',
    progress: 0.66,
  },
  {
    id: 'close',
    pill: '04 · Review',
    kicker: '04 · DAY END · 15:30 IST',
    title: 'Save every trade, track win rate, and learn.',
    body: 'When the market closes, log your final exit price, see your net profit or loss automatically, and back up your journal in one click.',
    howToUse: 'Review closed trades weekly so you repeat winning habits and drop losing ones.',
    progress: 0.96,
  },
];

const HERO_TICKERS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

const DRIFT_ITEMS = [
  {
    title: 'Scattered screenshots',
    subtitle: 'Saved charts across folders with no record of why you bought or sold.',
    tag: 'BEFORE',
  },
  {
    title: 'Impulse entries',
    subtitle: 'Chasing sudden stock spikes without setting a maximum loss first.',
    tag: 'RISK',
  },
  {
    title: 'Forgotten lessons',
    subtitle: 'No simple ledger to compare which strategies actually work for you.',
    tag: 'GAP',
  },
];

const TIMELINE_MILESTONES = [
  { threshold: 0.15, step: '09:15', label: 'Check Baseline', desc: 'Compare opening price to yesterday’s close.' },
  { threshold: 0.4, step: '11:00', label: 'Plan Your Cap', desc: 'Log entry, safety stop, and reason.' },
  { threshold: 0.68, step: '13:30', label: 'Watch Alerts', desc: 'Get notified at key NSE price levels.' },
  { threshold: 0.88, step: '15:30', label: 'Review & Backup', desc: 'Track P&L, AI check, and CSV/JSON save.' },
];

export default function ScrollStoryShowcase({
  selectedSymbol,
  onSelectSymbol,
  intradayPayload,
  intradayLoading,
  reducedMotion,
  onOpenAuth,
  onQuickDemo,
  onOpenLegal,
  isAuthenticated,
  onEnterWorkspace,
  onLaunchAnalyzer,
  launchingAnalyzer,
  afterStoryContent,
}) {
  const walkthroughRef = useRef(null);
  const heroStageRef = useRef(null);
  const lightBandRef = useRef(null);
  const chapterRefs = useRef([]);
  const driftRef = useRef(null);
  const timelineRef = useRef(null);

  const targetProgressRef = useRef(0.08);
  const [activeBeatIndex, setActiveBeatIndex] = useState(0);
  const [driftProgress, setDriftProgress] = useState(0);
  const [timelineProgress, setTimelineProgress] = useState(0.18);
  const [isCompactViewport, setIsCompactViewport] = useState(false);

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;
  const expectedSymbol = intradayPayload?.resolvedSymbol || selectedSymbol;
  const quoteIntegrity = useMemo(
    () => validateQuoteIntegrity({ symbol: expectedSymbol, exchange: quote?.exchange || 'NSE', quote }),
    [expectedSymbol, quote]
  );
  const pctChange = quoteIntegrity.valid ? Number(intraday?.changePct ?? quote?.changePct ?? 0) : null;
  const isUp = (pctChange ?? 0) >= 0;

  const freshnessCopy = useMemo(() => {
    if (!quote) return 'NSE Live Session · Connecting to market feed';
    if (quoteIntegrity.isUnavailable) {
      return `${quoteIntegrity.exchange}: ${quoteIntegrity.symbol} · ${quoteIntegrity.reason}`;
    }
    const statusLabel = quoteIntegrity.isLive
      ? 'live'
      : quoteIntegrity.isDelayed
        ? 'delayed'
        : 'stale / EOD';
    const tsText = quoteIntegrity.timestampIst || 'Timestamp unavailable';
    return `${quoteIntegrity.exchange} · ${quoteIntegrity.source} · ${statusLabel} · ${tsText}`;
  }, [quote, quoteIntegrity]);

  // Continuous scroll scrubbing for Three.js walkthrough + Drift + Timeline
  useEffect(() => {
    let rafId = null;

    const updateOnScroll = () => {
      rafId = null;
      const vh = window.innerHeight || 800;
      const isDesktop = window.innerWidth >= 768;
      setIsCompactViewport(window.innerWidth < 640);

      if (walkthroughRef.current && isDesktop) {
        const rect = walkthroughRef.current.getBoundingClientRect();
        const scrollable = Math.max(1, rect.height - vh * 0.72);
        const raw = (-rect.top + vh * 0.14) / scrollable;
        const clamped = Math.min(1, Math.max(0, raw));
        targetProgressRef.current = clamped;

        const nextBeat = clamped < 0.25 ? 0 : clamped < 0.55 ? 1 : clamped < 0.82 ? 2 : 3;
        setActiveBeatIndex(nextBeat);
      }

      if (driftRef.current) {
        const r = driftRef.current.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (vh * 0.88 - r.top) / (vh * 0.52)));
        setDriftProgress(p);
      }

      if (timelineRef.current) {
        const r = timelineRef.current.getBoundingClientRect();
        const p = Math.min(1, Math.max(0.08, (vh * 0.86 - r.top) / (vh * 0.55)));
        setTimelineProgress(p);
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateOnScroll);
      }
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

  const handleSelectBeat = (idx) => {
    const chapter = BEAT_CHAPTERS[idx];
    if (!chapter) return;
    setActiveBeatIndex(idx);
    targetProgressRef.current = chapter.progress;
    const el = chapterRefs.current[idx];
    if (el && window.innerWidth >= 768) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
  };

  const forwardHeroPointer = (event) => {
    const host = heroStageRef.current?.querySelector('.bell-field');
    if (!host || event.target === host) return;
    host.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: event.clientX,
        clientY: event.clientY,
        bubbles: false,
      })
    );
  };

  const triggerHeroStrike = (event) => {
    const host = heroStageRef.current?.querySelector('.bell-field');
    if (!host || event.target === host) return;
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: false }));
  };

  const resetHeroPointer = (event) => {
    const host = heroStageRef.current?.querySelector('.bell-field');
    if (!host || event.target === host) return;
    host.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
  };

  const forwardLightPointer = (event) => {
    const iframe = lightBandRef.current?.querySelector('iframe[title="Flow Field"]');
    const frameWindow = iframe?.contentWindow;
    if (!iframe || !frameWindow) return;
    const rect = iframe.getBoundingClientRect();
    frameWindow.postMessage(
      {
        type: 'threeui-pointer',
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        active: true,
      },
      '*'
    );
  };

  const resetLightPointer = () => {
    const iframe = lightBandRef.current?.querySelector('iframe[title="Flow Field"]');
    iframe?.contentWindow?.postMessage({ type: 'threeui-pointer', x: -9999, y: -9999, active: false }, '*');
  };

  return (
    <div>
      {/* SECTION 1: FULL-BLEED CINEMA DARK HERO + SCROLL-SCRUBBED 3D INTRADAY WALKTHROUGH */}
      <section id="story" className="bg-[#09090b] text-white">
        {/* Top Hero Banner with Chladni Bell Field WebGL Backdrop */}
        <div
          ref={heroStageRef}
          onPointerMove={forwardHeroPointer}
          onPointerDown={triggerHeroStrike}
          onPointerLeave={resetHeroPointer}
          className="relative overflow-hidden bg-[#08100f]"
        >
          <div className="absolute inset-0 z-0">
            <div className="shader-frame">
              <PortalFieldCollection
                variant="bell-field"
                speed={1.00}
                pointerAmount={1.00}
                strikeDuration={2400}
                emberAmount={1.00}
                hue={0}
                saturation={1.00}
                brightness={1.00}
                opacity={1.00}
              />
            </div>
          </div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] bg-[#09090b]/40"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[#09090b]/55 via-[#09090b]/25 to-[#09090b]/95"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_left_center,rgba(9,9,11,0.86)_0%,rgba(9,9,11,0.55)_50%,transparent_80%)]"
          />

          <div className="relative z-10 mx-auto max-w-[1280px] px-4 pt-12 pb-12 sm:px-6 sm:pt-20 sm:pb-16 lg:px-10 lg:pt-24 lg:pb-20">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 mb-5 sm:mb-6">
            <p className="text-xs font-medium text-[#8e8e93] tabular-nums">
              {freshnessCopy}
            </p>
            {/* Live Quote Pill inside hero header */}
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-[#a1a1a6] font-medium">
                {quoteIntegrity.exchange}: {selectedSymbol}
              </span>
              <span className="text-white font-semibold">
                {intradayLoading
                  ? 'Loading…'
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
            </div>
          </div>

          <p className="text-[11px] font-medium text-[#8e8e93] mb-3">
            Educational NSE Trade Journal &amp; AI Risk Coach — Not a Broker
          </p>
          <h1 className="max-w-4xl bg-gradient-to-b from-white to-white/75 bg-clip-text text-transparent text-[clamp(2.05rem,4.9vw,4rem)] leading-[1.06] font-semibold tracking-[-0.04em]">
            Learn Indian stocks with discipline, not guesswork.
          </h1>
          <p className="mt-4 max-w-2xl text-base sm:text-lg leading-relaxed text-[#a1a1a6]">
            Log paper or real NSE trades in seconds, cap your downside before entering, and test decisions with Gemini &amp; NVIDIA AI.
          </p>

          {/* Live NSE Preview Switcher */}
          <div className="mt-7 flex flex-wrap items-center gap-2" role="group" aria-label="Select hero instrument">
            {HERO_TICKERS.map((ticker) => {
              const active = selectedSymbol === ticker;
              return (
                <button
                  key={ticker}
                  type="button"
                  onClick={() => onSelectSymbol(ticker)}
                  className={cn(
                    'glass-btn h-9 px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border',
                    active
                      ? 'bg-white/78 text-[#1d1d1f] border-white/90 shadow-[inset_0_1.5px_0_#ffffff,0_10px_24px_rgba(41,151,255,0.34),0_4px_12px_rgba(0,0,0,0.22)]'
                      : 'bg-white/[0.10] text-[#e5e7eb] border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_6px_16px_rgba(0,0,0,0.24)] hover:bg-white/[0.20] hover:border-[#93c5fd]/60 hover:text-white hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_12px_26px_rgba(0,113,227,0.32)]'
                  )}
                >
                  {ticker}
                </button>
              );
            })}
          </div>

          {/* Focused 1 Primary CTA + 1 Quiet Secondary Action */}
          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            {isAuthenticated ? (
              <Button variant="light" size="lg" onClick={onEnterWorkspace}>
                Open journal workspace
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                variant="light"
                size="lg"
                onClick={() => (onQuickDemo ? onQuickDemo() : onOpenAuth('signin'))}
              >
                Try live demo workspace
                <ArrowRight className="w-4 h-4" />
              </Button>
            )}
            <button
              type="button"
              onClick={() => handleSelectBeat(0)}
              className="glass-btn h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0 text-[#e5e7eb] bg-white/[0.10] border border-white/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_22px_rgba(0,0,0,0.28)] hover:bg-white/[0.18] hover:border-[#93c5fd]/45 hover:text-white hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_14px_30px_rgba(0,113,227,0.26)] cursor-pointer"
            >
              See how it works
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>

          {/* 3-Item Plain-Language Value Strip */}
          <div className="mt-8 pt-5 border-t border-white/[0.08] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#a1a1a6]">
            <span>1. Track trades &amp; automatic P&amp;L</span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>2. Watch NSE price alerts</span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>3. Stress-test stocks with multi-AI debate</span>
          </div>
          </div>
        </div>

        {/* 2-Column Editorial Scroll Walkthrough */}
        <div
          ref={walkthroughRef}
          className="mx-auto max-w-[1280px] border-t border-white/[0.08] px-4 sm:px-6 py-10 sm:py-12 lg:px-10 lg:py-20"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 md:gap-8 lg:gap-12 items-start">
            {/* RIGHT STICKY 3D CANVAS COLUMN (order-1 mobile, order-2 desktop) */}
            <div className="order-1 md:order-2 md:sticky md:top-20 md:col-span-7 mb-8 md:mb-0">
              <div className="relative">
                <IntradayThreeStage
                  targetProgressRef={targetProgressRef}
                  intradayData={intraday}
                  reducedMotion={reducedMotion}
                />

                {/* Desktop Bottom Floating Beat Pill Selector */}
                <div className="hidden md:flex justify-center mt-4">
                  <div className="glass-pill-track inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_12px_30px_rgba(0,0,0,0.32)]">
                    {BEAT_CHAPTERS.map((ch, idx) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleSelectBeat(idx)}
                        className={cn(
                          'glass-btn h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border',
                          activeBeatIndex === idx
                            ? 'bg-white/84 text-[#1d1d1f] border-white/90 shadow-[inset_0_1.5px_0_#ffffff,0_8px_20px_rgba(41,151,255,0.30)]'
                            : 'bg-transparent border-transparent text-[#d1d1d6] hover:bg-white/[0.12] hover:border-white/20 hover:text-white'
                        )}
                      >
                        {ch.pill}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mobile 4-Column Beat Selector */}
                <div className="glass-pill-track grid grid-cols-4 gap-1 sm:gap-1.5 rounded-2xl border border-white/16 bg-white/[0.08] p-1 mt-3 md:hidden">
                  {BEAT_CHAPTERS.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectBeat(idx)}
                      className={cn(
                        'glass-btn py-2 px-1 rounded-xl text-[10px] sm:text-[11px] font-medium text-center truncate cursor-pointer tabular-nums border',
                        activeBeatIndex === idx
                          ? 'bg-white/86 text-[#1d1d1f] border-white/90 shadow-[inset_0_1px_0_#ffffff,0_6px_14px_rgba(41,151,255,0.25)]'
                          : 'bg-transparent border-transparent text-[#d1d1d6]'
                      )}
                    >
                      {ch.pill.replace(/^\d+\s·\s/, '')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* LEFT EDITORIAL CHAPTERS COLUMN (order-2 mobile, order-1 desktop) */}
            <div className="order-2 md:order-1 md:col-span-5">
              {BEAT_CHAPTERS.map((ch, idx) => {
                const isActive = activeBeatIndex === idx;
                return (
                  <article
                    key={ch.id}
                    ref={(el) => {
                      chapterRefs.current[idx] = el;
                    }}
                    onClick={() => handleSelectBeat(idx)}
                    className={cn(
                      'py-7 md:min-h-[70vh] md:flex md:flex-col md:justify-center md:py-16 transition-opacity duration-300 cursor-pointer',
                      isActive ? 'opacity-100' : 'md:opacity-30 hover:md:opacity-65'
                    )}
                  >
                    <p className="text-xs font-semibold tracking-wider text-[#2997ff] tabular-nums mb-3">
                      {ch.kicker}
                    </p>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white leading-tight">
                      {ch.title}
                    </h2>
                    <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#a1a1a6]">
                      {ch.body}
                    </p>
                    <div className="mt-5 border-t border-white/10 pt-3">
                      <p className="text-xs leading-relaxed text-[#d1d1d6]">
                        <span className="font-semibold text-white">How to use:</span> {ch.howToUse}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* LIGHT SHOWCASE BAND: MONOCHROME INK FLOW FIELD BACKDROP */}
      <div
        ref={lightBandRef}
        onPointerMove={forwardLightPointer}
        onPointerLeave={resetLightPointer}
        className="relative bg-white overflow-x-clip"
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          <div className="sticky top-0 h-screen w-full">
            <div className="shader-frame">
              <PortalFieldCollection
                variant="flow-field"
                mode="light"
                speed={reducedMotion ? 0.15 : 1.00}
                size={1.00}
                length={1.00}
                density={1.00}
                opacity={0.75}
                hue={0}
                saturation={1.00}
                brightness={1.00}
              />
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/75 backdrop-blur-[1px]" />
          </div>
        </div>

        <div className="relative z-10">
      {/* SECTION 2: SCATTERED -> GATHERED DRIFT SHOWCASE */}
      <section id="drift" ref={driftRef} className="bg-transparent py-14 sm:py-24 lg:py-28">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-5 rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-6 sm:p-8 shadow-[0_4px_24px_rgba(15,23,42,0.05)]">
              <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase mb-3">
                Why Keep a Trade Journal
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1]">
                Turn guesswork into a clear, simple habit.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[#6e6e73]">
                Instead of scattered notes and gut feelings, every trade logs your entry price, safety stop, profit or loss, and timestamp in one searchable ledger.
              </p>
              <div className="mt-7 flex items-center gap-4">
                <Button
                  variant="primary"
                  onClick={() => (isAuthenticated ? onEnterWorkspace() : onQuickDemo ? onQuickDemo() : onOpenAuth('signup'))}
                >
                  Open demo trade journal
                </Button>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
              <div className="sm:col-span-6 flex flex-col gap-3.5">
                {DRIFT_ITEMS.map((item, idx) => {
                  const spread = reducedMotion || isCompactViewport ? 0 : (1 - driftProgress) * (idx === 0 ? -18 : idx === 1 ? 22 : -14);
                  const opacity = reducedMotion ? 1 : 0.45 + driftProgress * 0.55;
                  return (
                    <div
                      key={item.title}
                      style={{
                        transform: `translate3d(${spread}px, ${reducedMotion || isCompactViewport ? 0 : (1 - driftProgress) * (idx - 1) * 10}px, 0)`,
                        opacity,
                      }}
                      className="rounded-2xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-5 shadow-[0_2px_14px_rgba(0,0,0,0.04)] transition-transform duration-300"
                    >
                      <div className="mb-1.5">
                        <span className="text-[11px] font-semibold tracking-wide text-[#86868b] uppercase">
                          {item.tag}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#1d1d1f]">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">{item.subtitle}</p>
                    </div>
                  );
                })}
              </div>

              <div className="sm:col-span-6 rounded-3xl bg-[#0a0a0d] text-white p-5 sm:p-7 flex flex-col justify-between shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
                <div>
                  <span className="text-[11px] font-semibold tracking-wider text-[#2997ff] uppercase">
                    Organized Ledger
                  </span>
                  <h3 className="mt-2 text-xl font-semibold tracking-[-0.02em]">
                    Clear NSE Trade Record
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#a1a1a6]">
                    Every entry stores symbol, direction, safety stop, realized P&amp;L, and exact save time—ready to edit or export anytime.
                  </p>
                </div>

                <div className="mt-6 space-y-3 border-t border-white/10 pt-5 tabular-nums">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8e8e93]">Tracked Symbol</span>
                    <span className="font-semibold text-white">{selectedSymbol}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8e8e93]">Market Hours</span>
                    <span className="font-medium text-white">09:15 – 15:30 IST</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8e8e93]">Day Change</span>
                    <span className={cn('font-semibold', isUp ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                      {formatSignedPct(pctChange)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8e8e93]">Safety Guard</span>
                    <span className="font-medium text-[#2997ff]">Stop floor logged upfront</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: SCROLL-FILLING CONTINUOUS TIMELINE CARD */}
      <section id="timeline" ref={timelineRef} className="bg-transparent pb-14 sm:pb-24">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
          <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-5 sm:p-8 lg:p-12 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase mb-2">
                  Daily Session Cadence
                </p>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                  One continuous intraday loop.
                </h2>
              </div>
              <div className="text-left sm:text-right tabular-nums">
                <span className="text-xs text-[#86868b] block">Session completion</span>
                <span className="text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                  {Math.round(timelineProgress * 100)}%
                </span>
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-[#f5f5f7] overflow-hidden mb-8">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0071e3] via-[#2997ff] to-[#ff9f0a] transition-[width] duration-200"
                style={{ width: `${Math.round(timelineProgress * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
              {TIMELINE_MILESTONES.map((m) => {
                const active = timelineProgress >= m.threshold;
                return (
                  <div
                    key={m.step}
                    className={cn(
                      'transition-opacity duration-300',
                      active ? 'opacity-100' : 'opacity-45'
                    )}
                  >
                    <p className="text-xs font-semibold text-[#0071e3] tabular-nums">{m.step} IST</p>
                    <h3 className="mt-1.5 text-base font-semibold text-[#1d1d1f]">{m.label}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">{m.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: AI ANALYZER GLASS PORTAL */}
      <section id="ai-portal" className="bg-transparent pb-14 sm:pb-20">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
          <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-5 sm:p-7 lg:p-10 shadow-[0_2px_16px_rgba(0,0,0,0.04)] grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
            <div className="lg:col-span-5 space-y-3.5">
              <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
                AI Stock &amp; Trade Check
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] leading-tight">
                Test any NSE stock idea before risking capital.
              </h2>
              <p className="text-sm leading-relaxed text-[#6e6e73]">
                Tap the glass AI orb to launch our Gemini &amp; NVIDIA research debate—pairing live exchange prices with plain-English takeaways and risk caps.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3 text-xs text-[#6e6e73]">
                <span className="font-medium text-[#1d1d1f]">
                  {launchingAnalyzer ? 'Opening AI Analyzer…' : 'Click the glass AI orb to launch'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Live NSE Prices</span>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="h-[220px] sm:h-[290px] lg:h-[310px] w-full rounded-2xl overflow-hidden bg-[#a8b0bd] border border-black/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_32px_rgba(15,23,42,0.08)]">
                <div className="shader-frame">
                  <GlassAiButton onActivate={onLaunchAnalyzer} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 5: PRIVACY & CONTROL STRIP */}
      <section id="privacy" className="bg-transparent pb-14 sm:pb-20">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
          <div className="rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] p-5 sm:p-7 lg:p-9 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex flex-col md:flex-row md:items-center md:justify-between gap-5 sm:gap-6">
            <div className="flex items-start gap-4">
              <div className="h-11 w-11 rounded-2xl bg-[#f5f5f7] flex items-center justify-center shrink-0 text-[#1d1d1f]">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                  Private trade ledger, zero ad tracking.
                </h3>
                <p className="mt-1 max-w-xl text-xs sm:text-sm leading-relaxed text-[#6e6e73]">
                  Your intraday trades, price alerts, and Gemini audit prompts stay isolated in your local session database with instant CSV & JSON export anytime.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <Button variant="outline" size="sm" onClick={() => onOpenLegal('privacy')}>
                Privacy
              </Button>
              <Button variant="outline" size="sm" onClick={() => onOpenLegal('cookies')}>
                Cookies
              </Button>
            </div>
          </div>
        </div>
      </section>

      {afterStoryContent}
        </div>
      </div>
    </div>
  );
}
