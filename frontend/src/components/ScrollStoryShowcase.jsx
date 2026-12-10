import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import HomeStockLogoGrid from '@/components/HomeStockLogoGrid';
import IntradayThreeStage from '@/components/IntradayThreeStage';
import { Button } from '@/components/ui/button';
import { validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatIndex, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';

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

const PROOF_ITEMS = [
  {
    num: '01',
    title: 'Right-Sourced & Hard-to-Fool',
    body: 'Every check anchors on live NSE prices, official filings, and verified news—automatically quarantining rumours and prompt traps.',
  },
  {
    num: '02',
    title: 'Cited Debate & Locked Forecasts',
    body: 'Gemini & NVIDIA models debate Bull vs Bear cases and commit to 4-week probabilities backed by verifiable source citations.',
  },
  {
    num: '03',
    title: 'Speculation Rejected, Paper Portfolio Built',
    body: 'Weak hunches below 52% edge are blocked by hard stop floors and sector caps on a ₹10L virtual portfolio—explained in plain words.',
  },
];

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

const SYMBOL_LABELS = {
  'NIFTY 50': { name: 'NIFTY 50 Index', tag: 'NSE Benchmark · Large Cap' },
  RELIANCE: { name: 'Reliance Industries', tag: 'NSE Equity · Energy & Retail' },
  TCS: { name: 'Tata Consultancy', tag: 'NSE Equity · IT Services' },
  INFY: { name: 'Infosys Ltd', tag: 'NSE Equity · IT Services' },
  HDFCBANK: { name: 'HDFC Bank Ltd', tag: 'NSE Equity · Banking' },
};

function buildHeroSparkline(bars = []) {
  const prices = (bars || [])
    .map((b) => Number(b?.close ?? b?.price))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (prices.length < 2) return null;

  const w = 340;
  const h = 138;
  const padX = 6;
  const padY = 12;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(0.01, max - min);

  const pts = prices
    .map((val, i) => {
      const x = padX + (i / (prices.length - 1)) * (w - padX * 2);
      const y = h - padY - ((val - min) / span) * (h - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return { w, h, pts };
}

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
  const spark = useMemo(() => buildHeroSparkline(intraday?.bars || []), [intraday?.bars]);

  const cardMeta = SYMBOL_LABELS[selectedSymbol] || {
    name: intradayPayload?.companyName || selectedSymbol,
    tag: `${quoteIntegrity.exchange || 'NSE'} Listed Equity`,
  };

  const freshnessLabel = useMemo(() => {
    if (!quote) return 'Connecting to NSE feed';
    if (quoteIntegrity.isUnavailable) return quoteIntegrity.reason;
    const status = quoteIntegrity.isLive ? 'Live' : quoteIntegrity.isDelayed ? 'Delayed' : 'EOD';
    return `${status}${quoteIntegrity.timestampIst ? ` · ${quoteIntegrity.timestampIst}` : ''}`;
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

  const scrollToStage = () => {
    walkthroughRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="bg-white text-[#1d1d1f]">
      {/* 1. CALM GROWW + SCREENER INSPIRED LIGHT HERO */}
      <section className="bg-white pt-10 sm:pt-16 pb-2">
        <div className="mx-auto max-w-[920px] px-4 sm:px-6 text-center">
          <p className="text-xs font-medium text-[#6e6e73] tracking-wide mb-3">
            NSE Research Desk &amp; Disciplined Trade Journal
          </p>

          <h1 className="text-[clamp(2.25rem,5.4vw,4.25rem)] font-bold tracking-[-0.04em] leading-[1.05] text-[#1d1d1f] text-balance">
            Fact-checked stock research, in plain words.
          </h1>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="h-12 px-7 rounded-full bg-[#00b386] hover:bg-[#009c75] text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                Open workspace
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => (onQuickDemo ? onQuickDemo() : onOpenAuth('signin'))}
                className="h-12 px-7 rounded-full bg-[#00b386] hover:bg-[#009c75] text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                Get started
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={scrollToStage}
              className="h-12 px-4 rounded-full text-sm font-medium text-[#424245] hover:text-[#1d1d1f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              See how a session unfolds
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Faint Square Logo Grid Framing Central Live Index Preview Card */}
        <div className="mt-10 sm:mt-12">
          <HomeStockLogoGrid onSelectSymbol={onSelectSymbol}>
            <div className="rounded-[28px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_24px_60px_rgba(15,23,42,0.08)]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-[#eef4ff] flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 28 28" className="w-5 h-5" aria-hidden="true">
                      <circle cx="11" cy="12" r="5" fill="#38bdf8" />
                      <circle cx="17" cy="16" r="5" fill="#1d4ed8" fillOpacity="0.88" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold tracking-[-0.02em] text-[#1d1d1f] truncate">
                      {cardMeta.name}
                    </h2>
                    <p className="text-[11px] text-[#6e6e73] truncate">{cardMeta.tag}</p>
                  </div>
                </div>
                <span className="text-[10px] font-medium text-[#6e6e73] tabular-nums shrink-0 pt-0.5">
                  {freshnessLabel}
                </span>
              </div>

              <div className="mt-4 flex items-baseline gap-2.5 tabular-nums">
                <span className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#1d1d1f]">
                  {intradayLoading
                    ? 'Loading…'
                    : quoteIntegrity.isUnavailable
                      ? 'Unavailable'
                      : formatIndex(intraday?.lastPrice ?? quoteIntegrity.lastPrice)}
                </span>
                {pctChange !== null && !intradayLoading && (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 text-xs font-semibold',
                      isUp ? 'text-[#00b386]' : 'text-[#dc2626]'
                    )}
                  >
                    {isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                    {formatSignedPct(pctChange)} 1D
                  </span>
                )}
              </div>

              {/* Clean Live Intraday Curve */}
              <div className="mt-4 h-[138px] w-full flex items-center justify-center">
                {spark ? (
                  <svg viewBox={`0 0 ${spark.w} ${spark.h}`} className="w-full h-full overflow-visible" aria-label={`${selectedSymbol} intraday trend`}>
                    <polyline
                      fill="none"
                      stroke={isUp ? '#00b386' : '#dc2626'}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={spark.pts}
                    />
                  </svg>
                ) : (
                  <div className="w-full border-t border-dashed border-black/[0.08] pt-3 text-center text-xs text-[#86868b]">
                    {intradayLoading ? 'Fetching exchange price bars…' : 'Price curve ready when session bars load'}
                  </div>
                )}
              </div>

              {/* Quiet Ticker Switcher matching Groww Horizon Bar */}
              <div
                className="mt-4 pt-3 border-t border-black/[0.06] flex items-center justify-between gap-1 overflow-x-auto no-scrollbar"
                role="group"
                aria-label="Select featured NSE instrument"
              >
                {HERO_TICKERS.map((ticker) => {
                  const active = selectedSymbol === ticker;
                  return (
                    <button
                      key={ticker}
                      type="button"
                      onClick={() => onSelectSymbol(ticker)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                        active
                          ? 'border border-[#1d1d1f]/25 bg-[#f5f5f7] text-[#1d1d1f]'
                          : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                      )}
                    >
                      {ticker}
                    </button>
                  );
                })}
              </div>
            </div>
          </HomeStockLogoGrid>
        </div>
      </section>

      {/* 2. HAIRLINE EVIDENCE PROOF STRIP (ZERO CLUTTERED CARDS) */}
      <section className="bg-white py-14 sm:py-20">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#1d1d1f] mb-8">
            Built for evidence, not market hype.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-b border-black/[0.08] divide-y md:divide-y-0 md:divide-x divide-black/[0.08]">
            {PROOF_ITEMS.map((item) => (
              <div key={item.num} className="py-7 md:py-8 md:px-7 first:md:pl-0 last:md:pr-0 space-y-2.5">
                <span className="text-xs font-bold text-[#00b386] tabular-nums block">{item.num}</span>
                <h3 className="text-base sm:text-lg font-bold tracking-[-0.02em] text-[#1d1d1f]">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#6e6e73]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. SCROLL-SCRUBBED 3D INTRADAY CHART WALKTHROUGH (PRESERVED INTACT) */}
      <section id="story" className="bg-[#09090b] text-white">
        <div
          id="session-stage"
          ref={walkthroughRef}
          className="mx-auto max-w-[1280px] px-4 sm:px-6 py-12 sm:py-16 lg:px-10 lg:py-24"
        >
          <div className="max-w-2xl mb-10 sm:mb-12">
            <p className="text-xs font-semibold tracking-wider text-[#2997ff] uppercase mb-2">
              Interactive Session Walkthrough
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-white leading-tight text-balance">
              Watch how an NSE session unfolds.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 md:gap-8 lg:gap-12 items-start">
            {/* RIGHT STICKY 3D CANVAS COLUMN (order-1 mobile, order-2 desktop) */}
            <div className="order-1 md:order-2 md:sticky md:top-20 md:col-span-7 mb-8 md:mb-0">
              <div className="relative">
                <IntradayThreeStage
                  targetProgressRef={targetProgressRef}
                  intradayData={intraday}
                  reducedMotion={reducedMotion}
                />

                {/* Desktop Bottom Floating Beat Selector */}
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
                      'py-7 md:min-h-[68vh] md:flex md:flex-col md:justify-center md:py-16 transition-opacity duration-300 cursor-pointer',
                      isActive ? 'opacity-100' : 'md:opacity-30 hover:md:opacity-65'
                    )}
                  >
                    <p className="text-xs font-semibold tracking-wider text-[#2997ff] tabular-nums mb-3">
                      {ch.kicker}
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white leading-tight">
                      {ch.title}
                    </h3>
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

      {/* 4. CALM SCREENER-GRADE DISCIPLINE SECTION (#drift) */}
      <section id="drift" ref={driftRef} className="bg-white py-16 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold tracking-wider text-[#00b386] uppercase">
                Why Keep a Trade Journal
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.035em] text-[#1d1d1f] leading-[1.1] text-balance">
                Turn guesswork into a clear, simple habit.
              </h2>
              <p className="text-base leading-relaxed text-[#6e6e73]">
                Instead of scattered notes and gut feelings, every trade logs your entry price, safety stop, profit or loss, and timestamp in one searchable ledger.
              </p>
              <div className="pt-2">
                <Button
                  variant="primary"
                  onClick={() => (isAuthenticated ? onEnterWorkspace() : onQuickDemo ? onQuickDemo() : onOpenAuth('signup'))}
                >
                  Open demo trade journal
                </Button>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-5 items-stretch">
              <div className="sm:col-span-6 divide-y divide-black/[0.07] border-t border-b border-black/[0.07]">
                {DRIFT_ITEMS.map((item, idx) => {
                  const spread = reducedMotion || isCompactViewport ? 0 : (1 - driftProgress) * (idx === 0 ? -10 : idx === 1 ? 12 : -8);
                  const opacity = reducedMotion ? 1 : 0.55 + driftProgress * 0.45;
                  return (
                    <div
                      key={item.title}
                      style={{
                        transform: `translate3d(${spread}px, 0, 0)`,
                        opacity,
                      }}
                      className="py-5 transition-transform duration-300"
                    >
                      <span className="text-[10px] font-semibold tracking-wide text-[#86868b] uppercase">
                        {item.tag}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-[#1d1d1f]">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">{item.subtitle}</p>
                    </div>
                  );
                })}
              </div>

              <div className="sm:col-span-6 rounded-3xl bg-[#09090b] text-white p-6 flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-semibold tracking-wider text-[#00b386] uppercase">
                    Organized Ledger
                  </span>
                  <h3 className="mt-2 text-xl font-semibold tracking-[-0.02em]">
                    Clear NSE Trade Record
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#a1a1a6]">
                    Every entry stores symbol, direction, safety stop, realized P&amp;L, and exact save time—ready to edit or export anytime.
                  </p>
                </div>

                <div className="mt-6 space-y-2.5 border-t border-white/10 pt-4 tabular-nums">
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
                    <span className={cn('font-semibold', isUp ? 'text-[#00b386]' : 'text-[#ff453a]')}>
                      {formatSignedPct(pctChange)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8e8e93]">Safety Guard</span>
                    <span className="font-medium text-[#38bdf8]">Stop floor logged upfront</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. DAILY SESSION CADENCE (#timeline) */}
      <section id="timeline" ref={timelineRef} className="bg-[#f8fafc] border-t border-b border-black/[0.06] py-14 sm:py-20">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#00b386] uppercase mb-1.5">
                Daily Session Cadence
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#1d1d1f]">
                One continuous intraday loop.
              </h2>
            </div>
            <div className="text-left sm:text-right tabular-nums">
              <span className="text-xs text-[#86868b] block">Session completion</span>
              <span className="text-2xl font-bold tracking-[-0.03em] text-[#1d1d1f]">
                {Math.round(timelineProgress * 100)}%
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full rounded-full bg-black/[0.06] overflow-hidden mb-8">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#00b386] via-[#0071e3] to-[#2997ff] transition-[width] duration-200"
              style={{ width: `${Math.round(timelineProgress * 100)}%` }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {TIMELINE_MILESTONES.map((m) => {
              const active = timelineProgress >= m.threshold;
              return (
                <div
                  key={m.step}
                  className={cn('transition-opacity duration-300', active ? 'opacity-100' : 'opacity-45')}
                >
                  <p className="text-xs font-semibold text-[#0071e3] tabular-nums">{m.step} IST</p>
                  <h3 className="mt-1 text-base font-bold text-[#1d1d1f]">{m.label}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">{m.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. AI ANALYZER GLASS PORTAL (#ai-portal) */}
      <section id="ai-portal" className="bg-white py-14 sm:py-20">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-3.5">
            <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
              AI Stock &amp; Trade Check
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#1d1d1f] leading-tight text-balance">
              Challenge any NSE stock with cited AI debate.
            </h2>
            <p className="text-sm leading-relaxed text-[#6e6e73]">
              Tap the glass AI orb to launch our Gemini &amp; NVIDIA research debate—pairing live exchange prices with plain-English takeaways and hard risk limits.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3 text-xs text-[#6e6e73]">
              <span className="font-semibold text-[#1d1d1f]">
                {launchingAnalyzer ? 'Opening AI Analyzer…' : 'Click the glass AI orb to launch'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Live NSE Prices</span>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="h-[220px] sm:h-[280px] lg:h-[300px] w-full rounded-3xl overflow-hidden bg-[#a8b0bd] border border-black/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_32px_rgba(15,23,42,0.08)]">
              <div className="shader-frame">
                <GlassAiButton onActivate={onLaunchAnalyzer} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. QUIET PRIVACY BAR (#privacy) */}
      <section id="privacy" className="bg-white border-t border-black/[0.06] py-10 sm:py-12">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="flex items-start gap-3.5">
            <div className="h-10 w-10 rounded-xl bg-[#f5f5f7] flex items-center justify-center shrink-0 text-[#1d1d1f]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold tracking-[-0.02em] text-[#1d1d1f]">
                Private trade ledger, zero ad tracking.
              </h3>
              <p className="mt-0.5 max-w-xl text-xs sm:text-sm leading-relaxed text-[#6e6e73]">
                Your intraday trades, price alerts, and audit prompts stay isolated in your session workspace with instant CSV &amp; JSON export anytime.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button variant="outline" size="sm" onClick={() => onOpenLegal('privacy')}>
              Privacy
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenLegal('cookies')}>
              Cookies
            </Button>
          </div>
        </div>
      </section>

      {afterStoryContent}
    </div>
  );
}
