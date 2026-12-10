import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import InteractiveStockGridHero from '@/components/InteractiveStockGridHero';
import IntradayThreeStage from '@/components/IntradayThreeStage';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';

const BEAT_CHAPTERS = [
  {
    id: 'open',
    pill: '01 · Open',
    label: '01. Market Open · 09:15 IST',
    title: 'Compare open to prior close.',
    body: 'See early buyer or seller strength in one glance before committing.',
    progress: 0.08,
  },
  {
    id: 'volatility',
    pill: '02 · Volume',
    label: '02. Real Momentum · 10:30 IST',
    title: 'Follow moves backed by volume.',
    body: 'Strong green bars backed by rising volume signal genuine demand.',
    progress: 0.36,
  },
  {
    id: 'reversal',
    pill: '03 · Risk Cap',
    label: '03. Midday Pullbacks · 12:30 IST',
    title: 'Protect downside with a stop.',
    body: 'Pre-planned stop floors keep sudden dips small and controlled.',
    progress: 0.66,
  },
  {
    id: 'close',
    pill: '04 · Review',
    label: '04. Day End Review · 15:30 IST',
    title: 'Log trades and learn fast.',
    body: 'Track net P&L automatically and back up your journal anytime.',
    progress: 0.96,
  },
];

const CORE_PILLARS = [
  {
    step: '01',
    title: 'Right-Sourced & Hard-to-Fool',
    desc: 'Every check anchors on live NSE prices, official filings, and verified news—automatically quarantining rumours and prompt traps.',
  },
  {
    step: '02',
    title: 'Cited Debate & Locked Forecasts',
    desc: 'Gemini & NVIDIA models debate Bull vs Bear cases and commit to 4-week probabilities backed by verifiable source citations.',
  },
  {
    step: '03',
    title: 'Speculation Rejected, Paper Portfolio Built',
    desc: 'Weak hunches below 52% edge are blocked by hard stop floors and sector caps on a ₹10L virtual portfolio—explained in plain words.',
  },
];

export default function ScrollStoryShowcase({
  selectedSymbol,
  onSelectSymbol,
  intradayPayload,
  intradayLoading,
  reducedMotion,
  isAuthenticated,
  onEnterWorkspace,
  onQuickDemo,
  onLaunchAnalyzer,
  launchingAnalyzer,
  onOpenAuth,
  afterStoryContent,
}) {
  const walkthroughRef = useRef(null);
  const chapterRefs = useRef([]);
  const targetProgressRef = useRef(0.08);
  const [activeBeatIndex, setActiveBeatIndex] = useState(0);

  const intraday = intradayPayload?.intraday;

  // Continuous scroll scrubbing for the 3D trading chart animation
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

  return (
    <div className="bg-white text-[#1d1d1f]">
      {/* 1. CLEAN GROWW-STYLE HERO + INTERACTIVE LOGO GRID + PHONE PREVIEW */}
      <InteractiveStockGridHero
        selectedSymbol={selectedSymbol}
        onSelectSymbol={onSelectSymbol}
        intradayPayload={intradayPayload}
        intradayLoading={intradayLoading}
        isAuthenticated={isAuthenticated}
        onEnterWorkspace={onEnterWorkspace}
        onQuickDemo={onQuickDemo}
        onOpenAuth={onOpenAuth}
      />

      {/* 2. SCROLL-ANIMATED 3D INTRADAY CHART WALKTHROUGH (PRESERVED INTACT) */}
      <section id="story" className="bg-[#09090b] text-white">
        <div
          ref={walkthroughRef}
          className="mx-auto max-w-[1280px] px-6 py-16 lg:px-10 lg:py-24"
        >
          <div className="mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
            <div>
              <h2 className="text-balance text-2xl sm:text-4xl font-semibold tracking-[-0.035em] text-white">
                Watch how an NSE session unfolds.
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#a1a1a6] tabular-nums">
              Scroll to scrub · Live anchor: <span className="text-white font-medium">{selectedSymbol}</span>
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 md:gap-12 items-start">
            {/* RIGHT STICKY 3D CHART CANVAS */}
            <div className="order-1 md:order-2 md:sticky md:top-20 md:col-span-8 mb-8 md:mb-0">
              <div className="relative">
                <IntradayThreeStage
                  targetProgressRef={targetProgressRef}
                  intradayData={intraday}
                  reducedMotion={reducedMotion}
                />

                {/* Desktop 4-Step Selector */}
                <div className="hidden md:flex justify-center mt-5">
                  <div className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] p-1">
                    {BEAT_CHAPTERS.map((ch, idx) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleSelectBeat(idx)}
                        className={cn(
                          'h-8 px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors',
                          activeBeatIndex === idx
                            ? 'bg-white text-[#1d1d1f] font-semibold'
                            : 'text-[#d1d1d6] hover:text-white hover:bg-white/[0.08]'
                        )}
                      >
                        {ch.pill}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mobile 4-Step Selector */}
                <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-white/15 bg-white/[0.06] p-1 mt-3 md:hidden">
                  {BEAT_CHAPTERS.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectBeat(idx)}
                      className={cn(
                        'py-2 px-1.5 rounded-xl text-[11px] font-medium text-center cursor-pointer tabular-nums transition-colors',
                        activeBeatIndex === idx ? 'bg-white text-[#1d1d1f] font-semibold' : 'text-[#d1d1d6]'
                      )}
                    >
                      {ch.pill.replace(/^\d+\s·\s/, '')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* LEFT CONCISE EDITORIAL CHAPTERS */}
            <div className="order-2 md:order-1 md:col-span-4">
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
                      'py-6 md:min-h-[62vh] md:flex md:flex-col md:justify-center md:py-12 transition-opacity duration-300 cursor-pointer',
                      isActive ? 'opacity-100' : 'md:opacity-35 hover:md:opacity-70'
                    )}
                  >
                    <p className="text-xs font-medium text-[#2997ff] tabular-nums mb-2">
                      {ch.label}
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white leading-tight text-balance">
                      {ch.title}
                    </h3>
                    <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#a1a1a6]">
                      {ch.body}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. SCREENER-CLEAN TOOLS & AI ANALYZER LAUNCH */}
      <section id="features" className="bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10 space-y-16">
          <div className="max-w-2xl">
            <h2 className="text-balance text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f]">
              Built for evidence, not market hype.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-b border-black/[0.08] divide-y md:divide-y-0 md:divide-x divide-black/[0.08]">
            {CORE_PILLARS.map((item) => (
              <div key={item.step} className="py-8 md:px-8 md:first:pl-0 md:last:pr-0 space-y-2.5">
                <span className="text-xs font-semibold text-[#00b386] tabular-nums block">
                  {item.step}
                </span>
                <h3 className="text-lg font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#6e6e73]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>

          {/* Interactive AI Research Portal */}
          <div
            id="ai-portal"
            className="rounded-3xl bg-[#f8fafc] border border-black/[0.06] p-7 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
          >
            <div className="lg:col-span-5 space-y-4">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] leading-tight text-balance">
                Challenge any NSE stock with cited AI debate.
              </h2>
              <p className="text-sm leading-relaxed text-[#6e6e73]">
                Inspect real filings, block unverified rumours, size risk on a paper portfolio, and read every verdict in plain English or Hindi.
              </p>
              <div className="pt-1">
                <Button
                  type="button"
                  size="lg"
                  onClick={onLaunchAnalyzer}
                  disabled={launchingAnalyzer}
                  className="rounded-full bg-[#1d1d1f] hover:bg-black text-white px-6"
                >
                  {launchingAnalyzer ? 'Opening Research Desk…' : 'Open AI Research Desk'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="h-[240px] sm:h-[290px] w-full rounded-2xl overflow-hidden bg-[#a8b0bd] border border-black/[0.08]">
                <div className="shader-frame">
                  <GlassAiButton onActivate={onLaunchAnalyzer} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. SIMPLE ONE-CLICK WORKSPACE ENTRY */}
      <div className="bg-white">{afterStoryContent}</div>
    </div>
  );
}
