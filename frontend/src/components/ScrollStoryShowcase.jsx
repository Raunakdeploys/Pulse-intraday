import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import IntradayThreeStage from '@/components/IntradayThreeStage';
import { Button } from '@/components/ui/button';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';
import { LaserCollection } from '@/shaders/laser/LaserCollection';
import { PortalFieldCollection } from '@/shaders/neuform-isolated/NeuformBatchEffects';

const BEAT_CHAPTERS = [
  {
    id: 'open',
    pill: '01 · Open',
    kicker: '01 · OPENING BELL · 09:15 IST',
    title: 'Anchor the opening range before noise takes over.',
    body: 'Every session opens against yesterday’s true close. As the first five-minute bars print, the baseline establishes whether early liquidity is expanding or fading.',
    howToUse: 'Mark the opening 15-minute high and low before sizing your initial intraday entry.',
    progress: 0.08,
  },
  {
    id: 'volatility',
    pill: '02 · Volatility',
    kicker: '02 · MORNING SWING · 10:30 IST',
    title: 'Track upward expansion and volume confirmation.',
    body: 'Wide-range green candles backed by expanding volume bars signal institutional participation rather than thin retail spikes.',
    howToUse: 'Compare candle range against the previous close ribbon before trailing your stop.',
    progress: 0.36,
  },
  {
    id: 'reversal',
    pill: '03 · Dip & Reversal',
    kicker: '03 · MIDDAY TEST · 12:30 IST',
    title: 'Watch price dip below baseline and test conviction.',
    body: 'Intraday pullbacks below the previous close separate reactive chasing from planned entries. Red bars expose weak structure before capital gets trapped.',
    howToUse: 'Respect invalidation levels below the baseline and log why you passed or entered.',
    progress: 0.66,
  },
  {
    id: 'close',
    pill: '04 · Session Close',
    kicker: '04 · CLOSING SETTLEMENT · 15:30 IST',
    title: 'Lock the day’s P&L, notes, and setup scorecard.',
    body: 'As the final settlement ticks print, close out open intraday legs, export clean trade records, and let Gemini audit your risk-to-reward execution.',
    howToUse: 'Review closed trades daily inside the journal so winning setups stay repeatable.',
    progress: 0.96,
  },
];

const HERO_TICKERS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

const DRIFT_ITEMS = [
  {
    title: 'Unstructured screenshots',
    subtitle: 'Chart captures scattered across folders with zero entry or stop metadata.',
    tag: 'BEFORE',
  },
  {
    title: 'Untracked intraday impulses',
    subtitle: 'Midday revenge entries without stop-loss sizing or setup tags.',
    tag: 'NOISE',
  },
  {
    title: 'Disconnected broker exports',
    subtitle: 'Raw contract notes missing context on why a trade was taken.',
    tag: 'FRAGMENTED',
  },
];

const TIMELINE_MILESTONES = [
  { threshold: 0.15, step: '09:15', label: 'Opening Range', desc: 'Anchor prev close & opening bias.' },
  { threshold: 0.4, step: '11:00', label: 'Risk & Sizing', desc: 'Log entry, stop, and setup tag.' },
  { threshold: 0.68, step: '13:30', label: 'Midday Discipline', desc: 'Guard alerts & invalidation zones.' },
  { threshold: 0.88, step: '15:30', label: 'EOD AI Review', desc: 'Structured close audit & export.' },
];

export default function ScrollStoryShowcase({
  selectedSymbol,
  onSelectSymbol,
  intradayPayload,
  intradayLoading,
  reducedMotion,
  onOpenAuth,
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

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;
  const pctChange = Number(intraday?.changePct ?? quote?.changePct ?? 0);
  const isUp = pctChange >= 0;

  const freshnessCopy = useMemo(() => {
    if (!quote) return 'NSE Live Session · Connecting to market feed';
    const ts = quote.sourceTimestamp
      ? new Date(quote.sourceTimestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      : '15:30';
    return `${quote.source || 'NSE_MARKET_DATA_MCP'} · ${quote.freshness || 'verified'} · ${ts} IST`;
  }, [quote]);

  // Continuous scroll scrubbing for Three.js walkthrough + Drift + Timeline
  useEffect(() => {
    let rafId = null;

    const updateOnScroll = () => {
      rafId = null;
      const vh = window.innerHeight || 800;
      const isDesktop = window.innerWidth >= 768;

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
      <section id="story" className="scroll-mt-16 bg-[#09090b] text-white">
        {/* Top Hero Banner with Vanishing Array WebGL Backdrop */}
        <div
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
            className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[#09090b]/30 via-transparent to-[#09090b]/90"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_left_center,rgba(9,9,11,0.42)_0%,transparent_58%)]"
          />

          <div className="relative z-10 mx-auto max-w-[1280px] px-6 pt-16 pb-16 sm:pt-24 sm:pb-20 lg:px-10">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <p className="text-xs font-medium text-[#8e8e93] tabular-nums">
                {freshnessCopy}
              </p>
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

            <h1 className="max-w-4xl bg-gradient-to-b from-white to-white/75 bg-clip-text text-transparent text-[clamp(2.4rem,5.2vw,4.25rem)] leading-[1.04] font-semibold tracking-[-0.045em]">
              Every intraday swing, anchored in discipline.
            </h1>
            <p className="mt-5 max-w-xl text-base sm:text-lg leading-relaxed text-[#a1a1a6]">
              Scrub through the real NSE trading day from opening bell to settlement, then log, alert, and audit every setup inside your minimalist equities journal.
            </p>

            {/* Hero Instrument Ticker Switcher */}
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

            {/* 3-Button CTA Row */}
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              {isAuthenticated ? (
                <Button variant="light" size="lg" onClick={onEnterWorkspace}>
                  Open journal workspace
                </Button>
              ) : (
                <Button variant="light" size="lg" onClick={() => onOpenAuth('signin')}>
                  Open journal workspace
                </Button>
              )}
              <button
                type="button"
                onClick={() => {
                  document.getElementById('workspace-gate')?.scrollIntoView({
                    behavior: reducedMotion ? 'auto' : 'smooth',
                  });
                }}
                className="glass-btn h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0 text-[#bfdbfe] bg-[#0071e3]/24 border border-[#93c5fd]/45 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),0_10px_26px_rgba(0,113,227,0.32)] hover:bg-[#0071e3]/40 hover:border-[#bfdbfe]/80 hover:text-white hover:shadow-[inset_0_1.5px_0_rgba(255,255,255,0.55),0_16px_34px_rgba(0,113,227,0.48)] cursor-pointer"
              >
                Start with instant demo
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleSelectBeat(0)}
                className="glass-btn h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0 text-[#e5e7eb] bg-white/[0.10] border border-white/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_22px_rgba(0,0,0,0.28)] hover:bg-white/[0.18] hover:border-[#93c5fd]/45 hover:text-white hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_14px_30px_rgba(0,113,227,0.26)] cursor-pointer"
              >
                Walk the 09:15–15:30 session
                <ArrowDown className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* 2-Column Editorial Scroll Walkthrough */}
        <div
          ref={walkthroughRef}
          className="mx-auto max-w-[1280px] border-t border-white/[0.08] px-6 py-12 lg:px-10 lg:py-20"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 md:gap-12 items-start">
            {/* RIGHT STICKY 3D CANVAS COLUMN */}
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
                <div className="glass-pill-track grid grid-cols-4 gap-1.5 rounded-2xl border border-white/16 bg-white/[0.08] p-1 mt-3 md:hidden">
                  {BEAT_CHAPTERS.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectBeat(idx)}
                      className={cn(
                        'glass-btn py-2 px-1.5 rounded-xl text-[11px] font-medium text-center cursor-pointer tabular-nums border',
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

            {/* LEFT EDITORIAL CHAPTERS COLUMN */}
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
                opacity={1.00}
                hue={0}
                saturation={1.00}
                brightness={1.00}
              />
            </div>
          </div>
        </div>

        <div className="relative z-10">
          {/* SECTION 2: SCATTERED -> GATHERED DRIFT SHOWCASE */}
          <section id="drift" ref={driftRef} className="scroll-mt-16 bg-transparent py-20 sm:py-28">
            <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
                <div className="lg:col-span-5">
                  <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase mb-3">
                    From scatter to clarity
                  </p>
                  <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1]">
                    Turn raw intraday chaos into a repeatable playbook.
                  </h2>
                  <p className="mt-4 text-base leading-relaxed text-[#6e6e73]">
                    As the market swings from 09:15 to 15:30, loose screenshots and gut calls drift into a structured risk ledger—pairing every entry with verified NSE levels and post-session review.
                  </p>
                  <div className="mt-7 flex items-center gap-4">
                    <Button
                      variant="primary"
                      onClick={() => (isAuthenticated ? onEnterWorkspace() : onOpenAuth('signup'))}
                    >
                      Create your trade log
                    </Button>
                  </div>
                </div>

                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
                  <div className="sm:col-span-6 flex flex-col justify-center">
                    {DRIFT_ITEMS.map((item, idx) => {
                      const spread = reducedMotion ? 0 : (1 - driftProgress) * (idx === 0 ? -18 : idx === 1 ? 22 : -14);
                      const opacity = reducedMotion ? 1 : 0.45 + driftProgress * 0.55;
                      return (
                        <div
                          key={item.title}
                          style={{
                            transform: `translate3d(${spread}px, ${reducedMotion ? 0 : (1 - driftProgress) * (idx - 1) * 10}px, 0)`,
                            opacity,
                          }}
                          className="bg-transparent py-4 border-b border-black/[0.08] last:border-b-0 transition-transform duration-300"
                        >
                          <span className="block text-[11px] font-semibold tracking-wide text-[#86868b] uppercase mb-1">
                            {item.tag}
                          </span>
                          <h3 className="text-sm font-semibold text-[#1d1d1f]">{item.title}</h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">{item.subtitle}</p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="sm:col-span-6 rounded-3xl bg-[#0a0a0d] text-white p-7 flex flex-col justify-between shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
                    <div>
                      <span className="text-[11px] font-semibold tracking-wider text-[#2997ff] uppercase">
                        Structured Journal
                      </span>
                      <h3 className="mt-2 text-xl font-semibold tracking-[-0.02em]">
                        Verified NSE Execution Summary
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-[#a1a1a6]">
                        Every trade row holds symbol, direction, stop loss, realized P&L, and AI audit in one clean register.
                      </p>
                    </div>

                    <div className="mt-6 space-y-3 border-t border-white/10 pt-5 tabular-nums">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#8e8e93]">Tracked Symbol</span>
                        <span className="font-semibold text-white">{selectedSymbol}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#8e8e93]">Session Span</span>
                        <span className="font-medium text-white">09:15 – 15:30 IST</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#8e8e93]">Day Change</span>
                        <span className={cn('font-semibold', isUp ? 'text-[#30d158]' : 'text-[#ff453a]')}>
                          {formatSignedPct(pctChange)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#8e8e93]">Risk Rule</span>
                        <span className="font-medium text-[#2997ff]">Max 1.5% / setup</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 3: SCROLL-FILLING CONTINUOUS TIMELINE */}
          <section id="timeline" ref={timelineRef} className="scroll-mt-16 bg-transparent">
            <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
              <div className="border-t border-black/[0.08] py-16 sm:py-20">
                <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
                  <div>
                    <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase mb-2">
                      Daily Session Cadence
                    </p>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                      One continuous intraday loop.
                    </h2>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-xs text-[#86868b] block">Session completion</span>
                    <span className="text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                      {Math.round(timelineProgress * 100)}%
                    </span>
                  </div>
                </div>

                <div className="h-2 w-full rounded-full bg-black/[0.08] overflow-hidden mb-8">
                  <div
                    className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#0071e3] via-[#2997ff] to-[#ff9f0a] transition-transform duration-200"
                    style={{ transform: `scaleX(${timelineProgress.toFixed(3)})` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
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
          <section id="ai-portal" className="scroll-mt-16 bg-transparent">
            <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
              <div className="border-t border-black/[0.08] py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 space-y-3.5">
                  <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
                    Gemini AI Research & Debate
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] leading-tight">
                    Launch the AI Analyzer with a single pulse.
                  </h2>
                  <p className="text-sm leading-relaxed text-[#6e6e73]">
                    Activate the interactive glass AI trigger to play the particle burst and step straight into Bull vs Bear trade audits, live NSE comparison, and 6-analyst research synthesis.
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3 text-xs text-[#6e6e73]">
                    <span className="font-medium text-[#1d1d1f]">
                      {launchingAnalyzer ? 'Burst triggered · Opening AI Analyzer…' : 'Click the glass AI orb to launch'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>NSE MCP Grounded</span>
                  </div>
                </div>

                <div className="lg:col-span-7">
                  <div className="h-[260px] sm:h-[310px] w-full rounded-2xl overflow-hidden bg-[#a8b0bd] border border-black/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_32px_rgba(15,23,42,0.08)]">
                    <div className="shader-frame">
                      <GlassAiButton onActivate={onLaunchAnalyzer} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 5: PRIVACY & CONTROL STRIP */}
          <section id="privacy" className="scroll-mt-16 bg-transparent">
            <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
              <div className="border-t border-black/[0.08] py-14 sm:py-16 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
                <div className="flex items-start gap-3.5">
                  <Lock className="w-5 h-5 mt-0.5 shrink-0 text-[#1d1d1f]" />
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
