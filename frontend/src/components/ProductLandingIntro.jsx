import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  BookOpen,
  Check,
  GitCompare,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  INTRO_PAGES,
  computePageTurnState,
  computeScrollProgress,
  getScrollTopForPage,
} from '@/lib/introBookMath';
import { cn } from '@/lib/utils';

const EASE_OUT = [0.16, 1, 0.3, 1];
const HEADER_OFFSET_PX = 56;

const ALERT_MODES = [
  {
    id: 'target',
    label: 'Upside Target',
    accentClass: 'text-[#30d158]',
    borderClass: 'border-[#30d158]/40 bg-[#30d158]/[0.08]',
    symbol: 'INFY',
    condition: 'Alert when price crosses >= ₹1,620',
    why: 'Reminds you the moment a breakout level arrives—no need to watch charts every minute.',
  },
  {
    id: 'stop',
    label: 'Safety Stop',
    accentClass: 'text-[#ff453a]',
    borderClass: 'border-[#ff453a]/40 bg-[#ff453a]/[0.08]',
    symbol: 'TCS',
    condition: 'Alert when price drops <= ₹3,840',
    why: 'Warns early if your trade safety floor breaks so one small mistake never grows large.',
  },
];

const DEBATE_ROLES = [
  {
    id: 'bull',
    label: 'Bull Analyst',
    accentClass: 'text-[#30d158]',
    borderClass: 'border-[#30d158]',
    headline: 'Builds the upside case',
    summary: 'Checks price momentum, steady buyer volume, and support strength.',
    example: '“Price held above its 20-day baseline with rising NSE delivery volume.”',
  },
  {
    id: 'bear',
    label: 'Bear Analyst',
    accentClass: 'text-[#ff453a]',
    borderClass: 'border-[#ff453a]',
    headline: 'Challenges every flaw',
    summary: 'Flags weak liquidity, stretched valuation, and missing filings.',
    example: '“Margins narrowed last quarter—keep position sizing conservative.”',
  },
  {
    id: 'judge',
    label: 'Neutral Judge',
    accentClass: 'text-[#60a5fa]',
    borderClass: 'border-[#60a5fa]',
    headline: 'Weighs both sides fairly',
    summary: 'Turns Gemini & NVIDIA debate points into one calm, factual summary.',
    example: '“Wait for a firm close above support with a defined stop floor.”',
  },
];

const VERDICT_OPTIONS = [
  {
    id: 'BUY',
    label: 'Buy',
    toneClass: 'text-[#30d158]',
    borderClass: 'border-[#30d158]',
    activeBg: 'bg-[#30d158]/[0.12]',
    summary: 'Verified numbers and reward clearly favor a measured entry.',
    guidance: 'Shows entry zone, safety stop floor, and suggested paper-trade size.',
  },
  {
    id: 'HOLD',
    label: 'Hold',
    toneClass: 'text-[#f59e0b]',
    borderClass: 'border-[#f59e0b]',
    activeBg: 'bg-[#f59e0b]/[0.12]',
    summary: 'Signals are mixed. Staying patient protects your capital.',
    guidance: 'Names the exact price level or result filing to wait for before acting.',
  },
  {
    id: 'SELL',
    label: 'Sell / Avoid',
    toneClass: 'text-[#ff453a]',
    borderClass: 'border-[#ff453a]',
    activeBg: 'bg-[#ff453a]/[0.12]',
    summary: 'Downside risk outweighs potential reward right now.',
    guidance: 'Highlights broken support or weak fundamentals so you step aside calmly.',
  },
];

const COMPARE_PAIRS = [
  {
    id: 'it',
    label: 'TCS vs INFY',
    left: { symbol: 'TCS', pe: '29.4x', roe: '51.2%', risk: 'Low-Moderate', note: 'Steady margins & cash flow' },
    right: { symbol: 'INFY', pe: '26.8x', roe: '31.8%', risk: 'Moderate', note: 'Faster recent price bounce' },
  },
  {
    id: 'heavy',
    label: 'RELIANCE vs HDFCBANK',
    left: { symbol: 'RELIANCE', pe: '27.1x', roe: '9.8%', risk: 'Moderate', note: 'Broad multi-sector scale' },
    right: { symbol: 'HDFCBANK', pe: '18.9x', roe: '16.4%', risk: 'Low-Moderate', note: 'Discounted bank valuation' },
  },
];

const RISK_CAPITAL_PRESETS = [50000, 100000, 250000];

const PAGE_ICONS = [
  Sparkles,
  BookOpen,
  BellRing,
  MessageSquare,
  Check,
  GitCompare,
  ShieldCheck,
  ArrowRight,
];

function formatInr(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

export default function ProductLandingIntro({
  reducedMotion = false,
  onEnterHome,
}) {
  const trackRef = useRef(null);
  const navRef = useRef(null);
  const tabRefs = useRef([]);
  const navigatedRef = useRef(false);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [alertMode, setAlertMode] = useState('target');
  const [selectedRole, setSelectedRole] = useState('bull');
  const [selectedVerdict, setSelectedVerdict] = useState('BUY');
  const [comparePairId, setComparePairId] = useState('it');
  const [paperCapital, setPaperCapital] = useState(100000);

  const pageState = useMemo(
    () => computePageTurnState(scrollProgress, INTRO_PAGES.length, reducedMotion),
    [scrollProgress, reducedMotion],
  );
  const activePage = pageState.activeIndex;

  const triggerHomeEntry = useCallback(() => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    onEnterHome?.();
  }, [onEnterHome]);

  const jumpToPage = useCallback(
    (targetIdx) => {
      const clamped = Math.max(0, Math.min(INTRO_PAGES.length - 1, targetIdx));
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const stageHeight = Math.max(320, window.innerHeight - HEADER_OFFSET_PX);
      const docTopRelativeToSticky = rect.top + window.scrollY - HEADER_OFFSET_PX;
      const targetTop = getScrollTopForPage(
        docTopRelativeToSticky,
        rect.height,
        stageHeight,
        clamped,
        INTRO_PAGES.length,
      );
      window.scrollTo({
        top: targetTop,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    },
    [reducedMotion],
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    navigatedRef.current = false;

    let rafId = null;

    const updateProgress = () => {
      rafId = null;
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const stageHeight = Math.max(320, window.innerHeight - HEADER_OFFSET_PX);
      const next = computeScrollProgress(rect.top - HEADER_OFFSET_PX, rect.height, stageHeight);
      setScrollProgress(next);
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateProgress);
      }
    };

    updateProgress();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToPage(activePage + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToPage(activePage - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePage, jumpToPage]);

  useEffect(() => {
    const navEl = navRef.current;
    const tabEl = tabRefs.current[activePage];
    if (!navEl || !tabEl) return;
    const targetLeft = tabEl.offsetLeft - navEl.clientWidth / 2 + tabEl.clientWidth / 2;
    navEl.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activePage, reducedMotion]);

  const activeAlertObj = ALERT_MODES.find((item) => item.id === alertMode) || ALERT_MODES[0];
  const activeRoleObj = DEBATE_ROLES.find((item) => item.id === selectedRole) || DEBATE_ROLES[0];
  const activeVerdictObj = VERDICT_OPTIONS.find((item) => item.id === selectedVerdict) || VERDICT_OPTIONS[0];
  const activeCompareObj = COMPARE_PAIRS.find((item) => item.id === comparePairId) || COMPARE_PAIRS[0];

  const maxRiskAmount = Math.round(paperCapital * 0.01);
  const exampleRiskPerShare = 50;
  const maxSuggestedShares = Math.floor(maxRiskAmount / exampleRiskPerShare);

  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const clampedPct = Math.round(pageState.progress * 100);
  const ringOffset = ringCircumference * (1 - pageState.progress);

  const renderPageContent = (pageIdx) => {
    switch (pageIdx) {
      case 0:
        return (
          <div className="flex flex-col justify-between gap-5 sm:gap-7">
            <div>
              <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tracking-tight">
                Pulse Intraday · Clear Beginner Guide
              </p>
              <h1 className="font-brand mt-2.5 text-balance text-[clamp(1.75rem,4.2vw,3.35rem)] font-bold tracking-[-0.02em] leading-[1.08] text-white">
                Learn Indian stocks step by step, in plain English.
              </h1>
              <p className="mt-3.5 max-w-2xl text-sm sm:text-base lg:text-[17px] leading-[1.62] text-[#a1a1aa]">
                No intimidating price charts on arrival. Scroll down to flip horizontally through all six tools inside Pulse Intraday—and see how each one helps beginners trade calmly.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {INTRO_PAGES.slice(1, 7).map((item, idx) => {
                const FeatureIcon = PAGE_ICONS[idx + 1];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToPage(idx + 1)}
                    className="group text-left rounded-2xl border border-white/[0.10] bg-white/[0.03] hover:bg-white/[0.07] hover:border-white/[0.22] px-3.5 py-3 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#60a5fa] tabular-nums">
                        0{idx + 1}
                      </span>
                      <FeatureIcon className="w-3.5 h-3.5 text-[#a1a1aa] group-hover:text-white transition-colors" />
                    </div>
                    <p className="mt-1.5 text-xs sm:text-sm font-semibold text-white">
                      {item.shortLabel.replace(/^\d+\s/, '')}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="light" size="lg" onClick={() => jumpToPage(1)}>
                Start 6-feature tour
                <ArrowRight className="w-4 h-4" />
              </Button>
              <button
                type="button"
                onClick={triggerHomeEntry}
                className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-semibold text-white bg-white/[0.07] border border-white/[0.16] hover:bg-white/[0.14] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Skip to live workspace
              </button>
            </div>
          </div>
        );

      case 1:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
                01 / 06 · Trade Journal
              </p>
              <h2 className="font-brand mt-2 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
                Log paper or real NSE trades in seconds.
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-[1.65] text-[#a1a1aa]">
                Stop scattering notes across spreadsheets and screenshots. Record why you entered, your target, and your safety exit—Pulse calculates P&amp;L and win rate automatically.
              </p>
              <ul className="mt-5 space-y-2.5 text-xs sm:text-sm text-[#e4e4e7]">
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-[#30d158] shrink-0" />
                  Automatic profit, loss, and win-rate tally on closed trades
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-[#30d158] shrink-0" />
                  Practice safely with Paper Mode before using real capital
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-[#30d158] shrink-0" />
                  One-click CSV and JSON backup anytime
                </li>
              </ul>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-white/[0.10] bg-[#09090b] p-4 sm:p-5 tabular-nums">
              <div className="flex items-center justify-between text-xs text-[#a1a1aa] pb-3 border-b border-white/[0.08]">
                <span className="font-semibold text-white">RELIANCE · Paper Entry</span>
                <span className="text-[#30d158] font-semibold">+₹2,200 P&amp;L</span>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[#71717a] block">Entry Price</span>
                  <span className="text-white font-semibold mt-0.5 block">₹2,940</span>
                </div>
                <div>
                  <span className="text-[#71717a] block">Exit / Target</span>
                  <span className="text-[#30d158] font-semibold mt-0.5 block">₹3,050</span>
                </div>
                <div>
                  <span className="text-[#71717a] block">Safety Stop</span>
                  <span className="text-[#ff453a] font-semibold mt-0.5 block">₹2,885</span>
                </div>
                <div>
                  <span className="text-[#71717a] block">Quantity</span>
                  <span className="text-white font-semibold mt-0.5 block">20 shares</span>
                </div>
              </div>
              <p className="mt-4 pt-3 border-t border-white/[0.08] text-xs text-[#a1a1aa]">
                Note: “Held steady above morning support with rising volume.”
              </p>
            </div>
          </div>
        );

      case 2:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
                02 / 06 · Live NSE Price Alerts
              </p>
              <h2 className="font-brand mt-2 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
                Set watchpoints instead of staring at screens.
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-[1.65] text-[#a1a1aa]">
                Choose a price ceiling for upside entries or a protective floor for downside exits. Pulse monitors NSE quotes and highlights triggered alerts the moment levels hit.
              </p>

              <div className="mt-5 flex flex-wrap gap-2">
                {ALERT_MODES.map((item) => {
                  const active = alertMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAlertMode(item.id)}
                      className={cn(
                        'h-9 px-4 rounded-xl text-xs font-semibold border transition-colors cursor-pointer',
                        active
                          ? 'bg-white text-[#09090b] border-white'
                          : 'bg-white/[0.04] text-[#d4d4d8] border-white/[0.12] hover:bg-white/[0.09]',
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeAlertObj.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className={cn('rounded-2xl border p-4 sm:p-5', activeAlertObj.borderClass)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{activeAlertObj.symbol}</span>
                    <span className={cn('text-xs font-semibold', activeAlertObj.accentClass)}>
                      {activeAlertObj.label}
                    </span>
                  </div>
                  <p className="mt-2.5 text-sm font-semibold text-white tabular-nums">
                    {activeAlertObj.condition}
                  </p>
                  <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#d4d4d8]">
                    {activeAlertObj.why}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        );

      case 3:
        return (
          <div>
            <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
              03 / 06 · Multi-AI Debate
            </p>
            <h2 className="font-brand mt-2 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
              Two AIs argue. One neutral judge decides.
            </h2>
            <p className="mt-2.5 max-w-2xl text-sm sm:text-base leading-[1.6] text-[#a1a1aa]">
              Before you trust any stock tip, Gemini and NVIDIA models debate the upside and hidden risks using verified NSE figures. Tap a role to preview:
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {DEBATE_ROLES.map((role) => {
                const active = selectedRole === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRole(role.id)}
                    className={cn(
                      'text-left p-3.5 rounded-2xl border-t-2 transition-colors cursor-pointer border border-white/[0.08]',
                      role.borderClass,
                      active ? 'bg-white/[0.09]' : 'bg-white/[0.02] hover:bg-white/[0.05]',
                    )}
                  >
                    <p className={cn('text-xs font-bold', role.accentClass)}>{role.label}</p>
                    <p className="mt-1 text-sm font-semibold text-white">{role.headline}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">{role.summary}</p>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeRoleObj.id}
                initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="mt-4 rounded-xl border border-white/[0.08] bg-[#09090b] px-4 py-3 text-xs sm:text-sm text-[#e4e4e7]"
              >
                <span className={cn('font-semibold mr-1.5', activeRoleObj.accentClass)}>
                  {activeRoleObj.label}:
                </span>
                {activeRoleObj.example}
              </motion.div>
            </AnimatePresence>
          </div>
        );

      case 4:
        return (
          <div>
            <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
              04 / 06 · Clear Verdict
            </p>
            <h2 className="font-brand mt-2 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
              One simple call: Buy, Hold, or Sell.
            </h2>
            <p className="mt-2.5 max-w-2xl text-sm sm:text-base leading-[1.6] text-[#a1a1aa]">
              Verified NSE data first—if proof is missing, Pulse stops rather than guessing. Select a verdict below to see what every report includes:
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {VERDICT_OPTIONS.map((v) => {
                const active = selectedVerdict === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVerdict(v.id)}
                    className={cn(
                      'text-left p-3.5 rounded-2xl border-t-2 border border-white/[0.08] transition-colors cursor-pointer',
                      v.borderClass,
                      active ? v.activeBg : 'bg-white/[0.02] hover:bg-white/[0.05]',
                    )}
                  >
                    <span className={cn('text-base sm:text-lg font-bold', v.toneClass)}>
                      {v.label}
                    </span>
                    <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">{v.summary}</p>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeVerdictObj.id}
                initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="mt-4 rounded-xl border border-white/[0.08] bg-[#09090b] px-4 py-3 text-xs sm:text-sm text-[#e4e4e7]"
              >
                <span className={cn('font-semibold mr-1.5', activeVerdictObj.toneClass)}>
                  What “{activeVerdictObj.label}” includes:
                </span>
                {activeVerdictObj.guidance}
              </motion.div>
            </AnimatePresence>
          </div>
        );

      case 5:
        return (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
                  05 / 06 · Stock Compare
                </p>
                <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
                  Compare two NSE stocks side by side.
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {COMPARE_PAIRS.map((pair) => (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() => setComparePairId(pair.id)}
                    className={cn(
                      'h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer',
                      comparePairId === pair.id
                        ? 'bg-white text-[#09090b] border-white'
                        : 'bg-white/[0.04] text-[#d4d4d8] border-white/[0.12] hover:bg-white/[0.08]',
                    )}
                  >
                    {pair.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-2.5 max-w-2xl text-sm sm:text-base leading-[1.6] text-[#a1a1aa]">
              Look at valuation (P/E), capital efficiency (ROE), and relative risk in one clean glance before picking the stronger company.
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 tabular-nums">
              {[activeCompareObj.left, activeCompareObj.right].map((stock) => (
                <div
                  key={stock.symbol}
                  className="rounded-2xl border border-white/[0.10] bg-[#09090b] p-4"
                >
                  <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                    <span className="text-sm font-bold text-white">{stock.symbol}</span>
                    <span className="text-xs font-medium text-[#60a5fa]">{stock.risk}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[#71717a] block">P/E Ratio</span>
                      <span className="text-white font-semibold mt-0.5 block">{stock.pe}</span>
                    </div>
                    <div>
                      <span className="text-[#71717a] block">ROE</span>
                      <span className="text-[#30d158] font-semibold mt-0.5 block">{stock.roe}</span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#a1a1aa]">{stock.note}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 6:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#60a5fa] tabular-nums">
                06 / 06 · Risk Sizing &amp; Paper Practice
              </p>
              <h2 className="font-brand mt-2 text-balance text-[clamp(1.55rem,3.3vw,2.6rem)] font-bold tracking-[-0.02em] leading-[1.12] text-white">
                Cap your downside before risking a single rupee.
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-[1.65] text-[#a1a1aa]">
                Disciplined traders decide their maximum acceptable loss first (typically 1% of capital), then calculate how many shares fit inside that safety limit.
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#a1a1aa] mr-1">Sample paper capital:</span>
                {RISK_CAPITAL_PRESETS.map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => setPaperCapital(amount)}
                    className={cn(
                      'h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums',
                      paperCapital === amount
                        ? 'bg-white text-[#09090b] border-white'
                        : 'bg-white/[0.04] text-[#d4d4d8] border-white/[0.12] hover:bg-white/[0.08]',
                    )}
                  >
                    {formatInr(amount)}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-white/[0.10] bg-[#09090b] p-4 sm:p-5 tabular-nums">
              <p className="text-xs font-semibold text-[#60a5fa]">1% Safety Cap Preview</p>
              <div className="mt-3.5 space-y-3 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#a1a1aa]">Paper Capital</span>
                  <span className="font-semibold text-white">{formatInr(paperCapital)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#a1a1aa]">Max Loss Allowed (1%)</span>
                  <span className="font-semibold text-[#ff453a]">{formatInr(maxRiskAmount)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#a1a1aa]">Stop Distance / Share</span>
                  <span className="font-semibold text-white">₹{exampleRiskPerShare}</span>
                </div>
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
                  <span className="font-semibold text-white">Safe Position Size</span>
                  <span className="font-bold text-[#30d158]">{maxSuggestedShares} shares</span>
                </div>
              </div>
            </div>
          </div>
        );

      case 7:
      default:
        return (
          <div className="text-center flex flex-col items-center py-2 sm:py-4">
            <div className="relative w-16 h-16 flex items-center justify-center mb-4">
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
                  stroke={activePage === INTRO_PAGES.length - 1 ? '#30d158' : '#0071e3'}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-150"
                />
              </svg>
              <span className="absolute text-xs font-semibold tabular-nums text-white">
                {activePage === INTRO_PAGES.length - 1 ? (
                  <Check className="w-5 h-5 text-[#30d158]" />
                ) : (
                  `${clampedPct}%`
                )}
              </span>
            </div>

            <p className="text-xs sm:text-sm font-semibold text-[#30d158]">
              All 6 Features Covered
            </p>
            <h2 className="font-brand mt-2 text-balance text-[clamp(1.65rem,3.6vw,2.75rem)] font-bold tracking-[-0.02em] text-white">
              Ready to explore the live NSE workspace?
            </h2>
            <p className="mt-3 max-w-lg text-sm sm:text-base leading-relaxed text-[#a1a1aa]">
              Step inside Pulse Intraday to test live NSE quotes, log your first paper trade, and run a real Bull vs. Bear AI debate.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3.5">
              <Button variant="light" size="lg" onClick={triggerHomeEntry}>
                Enter Pulse Intraday
                <ArrowRight className="w-4 h-4" />
              </Button>

              <button
                type="button"
                onClick={() => jumpToPage(0)}
                className="h-11 px-5 rounded-full inline-flex items-center gap-2 text-sm font-semibold text-white bg-white/[0.07] border border-white/[0.16] hover:bg-white/[0.14] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                Back to Cover
              </button>
            </div>
          </div>
        );
    }
  };

  return (
    <div
      ref={trackRef}
      data-testid="intro-horizontal-book"
      data-active-page={activePage}
      className="relative bg-[#09090b] text-white"
      style={{ height: `${INTRO_PAGES.length * 85}vh` }}
    >
      {/* Hidden vertical scroll anchors so top-nav links land on the exact horizontal page */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {INTRO_PAGES.map((page, idx) => {
          const ratio = INTRO_PAGES.length > 1 ? idx / (INTRO_PAGES.length - 1) : 0;
          return (
            <div
              key={page.id}
              id={page.id}
              className="absolute left-0 w-px"
              style={{
                height: 'calc(100vh - 3.5rem)',
                top: `calc(${ratio} * (100% - (100vh - 3.5rem)))`,
              }}
            />
          );
        })}
      </div>

      {/* Pinned Black 3D Page-Flip Viewport */}
      <div className="sticky top-14 h-[calc(100dvh-3.5rem)] w-full overflow-hidden bg-[#09090b]">
        {/* Subtle black ambient vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(0,113,227,0.12)_0%,rgba(9,9,11,0)_62%)]"
        />

        <div className="relative z-10 mx-auto h-full max-w-[1180px] px-3 sm:px-6 lg:px-10 py-3 sm:py-5 flex flex-col justify-between gap-3">
          {/* Top Chapter Stepper */}
          <div className="flex items-center justify-between gap-3">
            <nav
              ref={navRef}
              aria-label="Tutorial pages"
              className="flex items-center gap-1 rounded-2xl border border-white/[0.10] bg-[#111216]/90 p-1 overflow-x-auto no-scrollbar max-w-full"
            >
              {INTRO_PAGES.map((page, idx) => {
                const isActive = activePage === idx;
                return (
                  <button
                    key={page.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    onClick={() => jumpToPage(idx)}
                    className={cn(
                      'relative h-8 px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums',
                      isActive ? 'text-[#09090b]' : 'text-[#a1a1aa] hover:text-white',
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={reducedMotion ? undefined : 'intro-book-tab'}
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-white"
                      />
                    )}
                    <span className="relative z-10">{page.shortLabel}</span>
                  </button>
                );
              })}
            </nav>

            <span className="hidden sm:inline-block text-xs font-medium text-[#71717a] tabular-nums whitespace-nowrap shrink-0">
              Page {activePage + 1} / {INTRO_PAGES.length}
            </span>
          </div>

          {/* Center 3D Perspective Horizontal Book Stage */}
          <div
            className="relative flex-1 min-h-0 flex items-center justify-center"
            style={{ perspective: '1600px', transformStyle: 'preserve-3d' }}
          >
            {pageState.pages.map((p, idx) => {
              if (!p.isVisible) return null;
              const pageMeta = INTRO_PAGES[idx];

              return (
                <article
                  key={pageMeta.id}
                  data-testid={`intro-page-${idx}`}
                  aria-hidden={!p.interactive}
                  className="absolute inset-x-0 mx-auto w-full max-w-[940px] max-h-full overflow-y-auto no-scrollbar rounded-[24px] sm:rounded-[28px] border border-white/[0.12] bg-[#111216] p-5 sm:p-8 lg:p-10 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.92)]"
                  style={{
                    zIndex: p.zIndex,
                    opacity: p.opacity,
                    transformOrigin: p.transformOrigin,
                    transform: `translate3d(${p.translateXPercent}%, 0, 0) rotateY(${p.rotateY}deg) scale(${p.scale})`,
                    pointerEvents: p.interactive ? 'auto' : 'none',
                    willChange: 'transform, opacity',
                    backfaceVisibility: 'hidden',
                  }}
                >
                  {renderPageContent(idx)}
                </article>
              );
            })}
          </div>

          {/* Bottom Horizontal Page-Turn Controls */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => jumpToPage(activePage - 1)}
              disabled={activePage <= 0}
              aria-label="Previous tutorial page"
              className="h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border border-white/[0.12] bg-white/[0.04] text-white hover:bg-white/[0.10] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Prev
            </button>

            <div className="flex-1 max-w-md flex flex-col items-center gap-1.5 min-w-0">
              <div className="w-full h-1 rounded-full bg-white/[0.10] overflow-hidden">
                <div
                  className="h-full w-full origin-left bg-[#0071e3] transition-transform duration-150 ease-out"
                  style={{ transform: `scaleX(${Math.max(0.05, pageState.progress)})` }}
                />
              </div>
              <span className="text-[11px] font-medium text-[#71717a] truncate max-w-full">
                Scroll down to turn pages · {INTRO_PAGES[activePage]?.kicker}
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                activePage >= INTRO_PAGES.length - 1
                  ? triggerHomeEntry()
                  : jumpToPage(activePage + 1)
              }
              aria-label={
                activePage >= INTRO_PAGES.length - 1
                  ? 'Enter Pulse Intraday'
                  : 'Next tutorial page'
              }
              className="h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border border-white/80 bg-white text-[#09090b] hover:bg-white/90 transition-colors cursor-pointer shrink-0"
            >
              {activePage >= INTRO_PAGES.length - 1 ? 'Enter' : 'Next'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
