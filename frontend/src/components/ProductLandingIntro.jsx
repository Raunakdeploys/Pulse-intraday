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
import {
  INTRO_PAGES,
  computeScrollProgress,
  getScrollTopForPage,
} from '@/lib/introBookMath';
import LiveTradePreviewSection from '@/components/LiveTradePreviewSection';
import { cn } from '@/lib/utils';

const EASE_OUT = [0.16, 1, 0.3, 1];
const HEADER_OFFSET_PX = 56;
const TURN_ANIMATION_MS = 780;

const NOTEBOOK_PAGES = INTRO_PAGES.slice(0, 7);
const NOTEBOOK_COUNT = NOTEBOOK_PAGES.length;
const LAUNCH_PAGE = INTRO_PAGES[7];
const BINDER_HOLES = [0, 1, 2, 3, 4, 5, 6];

const ALERT_MODES = [
  {
    id: 'target',
    label: 'Upside Target',
    accentClass: 'text-[#345E4C]',
    cardClass: 'border-[#B9CEC3] bg-[#EEF4F1]',
    symbol: 'INFY',
    condition: 'Alert when price crosses >= ₹1,620',
    why: 'Reminds you the moment a breakout level arrives—no need to watch charts every minute.',
  },
  {
    id: 'stop',
    label: 'Safety Stop',
    accentClass: 'text-[#994332]',
    cardClass: 'border-[#DEC2BB] bg-[#F7EFEC]',
    symbol: 'TCS',
    condition: 'Alert when price drops <= ₹3,840',
    why: 'Warns early if your trade safety floor breaks so one small mistake never grows large.',
  },
];

const DEBATE_ROLES = [
  {
    id: 'bull',
    label: 'Bull Analyst',
    accentClass: 'text-[#345E4C]',
    activeCardClass: 'border-[#9FBDAE] bg-[#EEF4F1]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
    headline: 'Builds the upside case',
    summary: 'Checks price momentum, steady buyer volume, and support strength.',
    example: '“Price held above its 20-day baseline with rising NSE delivery volume.”',
  },
  {
    id: 'bear',
    label: 'Bear Analyst',
    accentClass: 'text-[#994332]',
    activeCardClass: 'border-[#D5B0A7] bg-[#F7EFEC]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
    headline: 'Challenges every flaw',
    summary: 'Flags weak liquidity, stretched valuation, and missing filings.',
    example: '“Margins narrowed last quarter—keep position sizing conservative.”',
  },
  {
    id: 'judge',
    label: 'Neutral Judge',
    accentClass: 'text-[#3B536D]',
    activeCardClass: 'border-[#AFC0D1] bg-[#EEF2F6]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
    headline: 'Weighs both sides fairly',
    summary: 'Turns Gemini & NVIDIA debate points into one calm, factual summary.',
    example: '“Wait for a firm close above support with a defined stop floor.”',
  },
];

const VERDICT_OPTIONS = [
  {
    id: 'BUY',
    label: 'Buy',
    toneClass: 'text-[#345E4C]',
    activeCardClass: 'border-[#9FBDAE] bg-[#EEF4F1]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
    summary: 'Verified numbers and reward clearly favor a measured entry.',
    guidance: 'Shows entry zone, safety stop floor, and suggested paper-trade size.',
  },
  {
    id: 'HOLD',
    label: 'Hold',
    toneClass: 'text-[#7D5A22]',
    activeCardClass: 'border-[#D5C5A3] bg-[#F7F3EA]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
    summary: 'Signals are mixed. Staying patient protects your capital.',
    guidance: 'Names the exact price level or result filing to wait for before acting.',
  },
  {
    id: 'SELL',
    label: 'Sell / Avoid',
    toneClass: 'text-[#994332]',
    activeCardClass: 'border-[#D5B0A7] bg-[#F7EFEC]',
    idleCardClass: 'border-[#E2DFD7] bg-[#F6F5F1] hover:bg-[#EFECE5] hover:border-[#D0CBC0]',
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

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeNotebookTurnState(progress, totalPages = NOTEBOOK_COUNT, reducedMotion = false) {
  const safeTotal = Math.max(1, totalPages);
  const maxIndex = safeTotal - 1;
  const safeProgress = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const floatIndex = safeProgress * maxIndex;
  const activeIndex = Math.max(0, Math.min(maxIndex, Math.round(floatIndex)));
  const floorIndex = Math.floor(floatIndex);
  const activeTurnFraction = floatIndex - floorIndex;

  const pages = Array.from({ length: safeTotal }, (_, index) => {
    const turnProgress = Math.max(0, Math.min(1, floatIndex - index));
    const isTurning = !reducedMotion && turnProgress > 0.002 && turnProgress < 0.998;
    const isTurned = turnProgress >= 0.998;
    const isRevealingUnderneath =
      !reducedMotion &&
      turnProgress === 0 &&
      index === floorIndex + 1 &&
      activeTurnFraction > 0.005;

    const rotateY = reducedMotion ? 0 : Number((-turnProgress * 160).toFixed(3));
    const scale = reducedMotion ? 1 : Number((1 + Math.sin(turnProgress * Math.PI) * 0.016).toFixed(4));
    const translateX = reducedMotion
      ? 0
      : isTurned
        ? -Math.min(10, Math.round((floatIndex - index) * 2.5))
        : 0;

    let opacity = 1;
    if (reducedMotion) {
      opacity = index === activeIndex ? 1 : 0;
    } else if (isTurned) {
      const distanceLeft = floatIndex - index;
      opacity = distanceLeft <= 1.25 ? 0.16 : distanceLeft <= 2.25 ? 0.08 : 0;
    } else if (turnProgress > 0.56) {
      opacity = Number((1 - ((turnProgress - 0.56) / 0.44) * 0.84).toFixed(4));
    }

    const isVisible = reducedMotion
      ? index === activeIndex || Math.abs(floatIndex - index) <= 0.5
      : index <= floorIndex + 2 && index >= floorIndex - 2;

    const zIndex = reducedMotion
      ? index === activeIndex
        ? 30
        : 10
      : turnProgress >= 0.5
        ? 10 + index
        : 40 - index;

    const interactive = index === activeIndex && Math.abs(floatIndex - index) < 0.35;

    const turnShadowOpacity = isTurning ? Number((turnProgress * 0.52).toFixed(3)) : 0;
    const castShadowOpacity = isRevealingUnderneath
      ? Number((Math.sin(activeTurnFraction * Math.PI) * 0.85).toFixed(3))
      : 0;

    return {
      index,
      turnProgress,
      isTurning,
      isTurned,
      rotateY,
      scale,
      translateX,
      opacity,
      zIndex,
      isVisible,
      interactive,
      turnShadowOpacity,
      castShadowOpacity,
    };
  });

  return {
    progress: safeProgress,
    floatIndex,
    activeIndex,
    pages,
  };
}

export default function ProductLandingIntro({
  reducedMotion = false,
  onEnterHome,
}) {
  const trackRef = useRef(null);
  const launchSectionRef = useRef(null);
  const navRef = useRef(null);
  const tabRefs = useRef([]);
  const navigatedRef = useRef(false);
  const animRafRef = useRef(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [inLaunchSection, setInLaunchSection] = useState(false);
  const [alertMode, setAlertMode] = useState('target');
  const [selectedRole, setSelectedRole] = useState('bull');
  const [selectedVerdict, setSelectedVerdict] = useState('BUY');
  const [comparePairId, setComparePairId] = useState('it');
  const [paperCapital, setPaperCapital] = useState(100000);

  const pageState = useMemo(
    () => computeNotebookTurnState(scrollProgress, NOTEBOOK_COUNT, reducedMotion),
    [scrollProgress, reducedMotion],
  );
  const activePage = pageState.activeIndex;
  const activeTabIdx = inLaunchSection ? NOTEBOOK_COUNT : activePage;

  const cancelTimedScroll = useCallback(() => {
    if (animRafRef.current !== null) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  const animateScrollTo = useCallback(
    (targetTop) => {
      cancelTimedScroll();
      if (reducedMotion) {
        window.scrollTo({ top: targetTop, behavior: 'instant' });
        return;
      }

      const startTop = window.scrollY;
      const delta = targetTop - startTop;
      if (Math.abs(delta) < 2) {
        window.scrollTo({ top: targetTop, behavior: 'instant' });
        return;
      }

      const startTime = performance.now();
      const step = (now) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / TURN_ANIMATION_MS);
        const eased = easeInOutCubic(t);
        window.scrollTo({ top: startTop + delta * eased, behavior: 'instant' });
        if (t < 1) {
          animRafRef.current = window.requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
        }
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelTimedScroll, reducedMotion],
  );

  const triggerHomeEntry = useCallback(() => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    onEnterHome?.();
  }, [onEnterHome]);

  const scrollToLaunchSection = useCallback(() => {
    const launchEl = launchSectionRef.current;
    if (!launchEl) return;
    const rect = launchEl.getBoundingClientRect();
    const targetTop = Math.max(
      0,
      Math.round(rect.top + window.scrollY - HEADER_OFFSET_PX - 20),
    );
    animateScrollTo(targetTop);
  }, [animateScrollTo]);

  const jumpToPage = useCallback(
    (targetIdx) => {
      if (targetIdx >= NOTEBOOK_COUNT) {
        scrollToLaunchSection();
        return;
      }

      const clamped = Math.max(0, Math.min(NOTEBOOK_COUNT - 1, targetIdx));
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
        NOTEBOOK_COUNT,
      );
      animateScrollTo(targetTop);
    },
    [animateScrollTo, scrollToLaunchSection],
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

      const launchEl = launchSectionRef.current;
      if (launchEl) {
        const launchRect = launchEl.getBoundingClientRect();
        setInLaunchSection(launchRect.top <= window.innerHeight * 0.55);
      }
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateProgress);
      }
    };

    const onUserInterrupt = () => {
      cancelTimedScroll();
    };

    updateProgress();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.addEventListener('wheel', onUserInterrupt, { passive: true });
    window.addEventListener('touchstart', onUserInterrupt, { passive: true });

    return () => {
      cancelTimedScroll();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('wheel', onUserInterrupt);
      window.removeEventListener('touchstart', onUserInterrupt);
    };
  }, [cancelTimedScroll]);

  useEffect(() => {
    const onKeyDown = (event) => {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (activePage >= NOTEBOOK_COUNT - 1) {
          scrollToLaunchSection();
        } else {
          jumpToPage(activePage + 1);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (inLaunchSection) {
          jumpToPage(NOTEBOOK_COUNT - 1);
        } else {
          jumpToPage(activePage - 1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePage, inLaunchSection, jumpToPage, scrollToLaunchSection]);

  useEffect(() => {
    const navEl = navRef.current;
    const tabEl = tabRefs.current[activeTabIdx];
    if (!navEl || !tabEl) return;
    const targetLeft = tabEl.offsetLeft - navEl.clientWidth / 2 + tabEl.clientWidth / 2;
    navEl.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activeTabIdx, reducedMotion]);

  const activeAlertObj = ALERT_MODES.find((item) => item.id === alertMode) || ALERT_MODES[0];
  const activeRoleObj = DEBATE_ROLES.find((item) => item.id === selectedRole) || DEBATE_ROLES[0];
  const activeVerdictObj = VERDICT_OPTIONS.find((item) => item.id === selectedVerdict) || VERDICT_OPTIONS[0];
  const activeCompareObj = COMPARE_PAIRS.find((item) => item.id === comparePairId) || COMPARE_PAIRS[0];

  const maxRiskAmount = Math.round(paperCapital * 0.01);
  const exampleRiskPerShare = 50;
  const maxSuggestedShares = Math.floor(maxRiskAmount / exampleRiskPerShare);

  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const launchProgress = inLaunchSection ? 1 : pageState.progress;
  const clampedPct = Math.round(launchProgress * 100);
  const ringOffset = ringCircumference * (1 - launchProgress);

  const renderPageContent = (pageIdx) => {
    switch (pageIdx) {
      case 0:
        return (
          <div className="flex flex-col justify-between gap-3.5 sm:gap-5">
            <div>
              <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tracking-tight">
                <span className="brand-wordmark text-[13px] sm:text-[14px]">pulse intraday</span> · Clear Beginner Guide
              </p>
              <h1 className="font-brand mt-1.5 sm:mt-2 text-balance text-[clamp(1.5rem,3.1vw,2.75rem)] font-bold tracking-[-0.02em] leading-[1.08] text-[#1E2022]">
                Learn Indian stocks step by step, in plain English.
              </h1>
              <p className="mt-2 sm:mt-2.5 max-w-2xl text-xs sm:text-[15.5px] leading-[1.52] text-[#4B5158]">
                No intimidating price charts on arrival. Scroll down to flip horizontally through all six tools inside <span className="brand-wordmark text-[#1E2022]">pulse intraday</span>—and see how each one helps beginners trade calmly.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
              {INTRO_PAGES.slice(1, 7).map((item, idx) => {
                const FeatureIcon = PAGE_ICONS[idx + 1];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToPage(idx + 1)}
                    className="matte-paper-inset group text-left rounded-xl border border-[#E2DFD7] hover:border-[#C9C4B8] px-3 py-2 sm:px-3.5 sm:py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#3B536D] tabular-nums">
                        0{idx + 1}
                      </span>
                      <FeatureIcon className="w-3.5 h-3.5 text-[#5E646C] group-hover:text-[#1E2022] transition-colors" />
                    </div>
                    <p className="mt-1 text-xs sm:text-sm font-semibold text-[#1E2022]">
                      {item.shortLabel.replace(/^\d+\s/, '')}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => jumpToPage(1)}
                className="h-10 sm:h-11 px-5 sm:px-6 rounded-full inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold bg-[#1E2022] text-white border border-[#1E2022] hover:bg-[#31353A] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#3B536D]/35"
              >
                Start 6-feature tour
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={triggerHomeEntry}
                className="h-10 sm:h-11 px-4 sm:px-5 rounded-full inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold text-[#1E2022] bg-[#F6F5F1] border border-[#D8D4CA] hover:bg-[#ECEAE4] hover:border-[#C5C0B4] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#3B536D]/30"
              >
                Skip to live workspace
              </button>
            </div>
          </div>
        );

      case 1:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
                01 / 06 · Trade Journal
              </p>
              <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
                Log paper or real NSE trades in seconds.
              </h2>
              <p className="mt-2 sm:mt-2.5 text-xs sm:text-[15px] leading-[1.58] text-[#4B5158]">
                Stop scattering notes across spreadsheets and screenshots. Record why you entered, your target, and your safety exit—Pulse calculates P&amp;L and win rate automatically.
              </p>
              <ul className="mt-3 sm:mt-4 space-y-1.5 sm:space-y-2 text-xs sm:text-[13.5px] text-[#2E3236]">
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#345E4C] shrink-0" />
                  Automatic profit, loss, and win-rate tally on closed trades
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#345E4C] shrink-0" />
                  Practice safely with Paper Mode before using real capital
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#345E4C] shrink-0" />
                  One-click CSV and JSON backup anytime
                </li>
              </ul>
            </div>

            <div className="lg:col-span-5 matte-paper-inset rounded-xl border border-[#DFDCD4] p-3.5 sm:p-5 tabular-nums">
              <div className="flex items-center justify-between text-xs text-[#5E646C] pb-2.5 border-b border-[#E3E0D8]">
                <span className="font-semibold text-[#1E2022]">RELIANCE · Paper Entry</span>
                <span className="text-[#345E4C] font-semibold">+₹2,200 P&amp;L</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 text-xs">
                <div>
                  <span className="text-[#5E646C] block">Entry Price</span>
                  <span className="text-[#1E2022] font-semibold mt-0.5 block">₹2,940</span>
                </div>
                <div>
                  <span className="text-[#5E646C] block">Exit / Target</span>
                  <span className="text-[#345E4C] font-semibold mt-0.5 block">₹3,050</span>
                </div>
                <div>
                  <span className="text-[#5E646C] block">Safety Stop</span>
                  <span className="text-[#994332] font-semibold mt-0.5 block">₹2,885</span>
                </div>
                <div>
                  <span className="text-[#5E646C] block">Quantity</span>
                  <span className="text-[#1E2022] font-semibold mt-0.5 block">20 shares</span>
                </div>
              </div>
              <p className="mt-3 pt-2.5 border-t border-[#E3E0D8] text-xs text-[#4B5158]">
                Note: “Held steady above morning support with rising volume.”
              </p>
            </div>
          </div>
        );

      case 2:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
                02 / 06 · Live NSE Price Alerts
              </p>
              <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
                Set watchpoints instead of staring at screens.
              </h2>
              <p className="mt-2 sm:mt-2.5 text-xs sm:text-[15px] leading-[1.58] text-[#4B5158]">
                Choose a price ceiling for upside entries or a protective floor for downside exits. Pulse monitors NSE quotes and highlights triggered alerts the moment levels hit.
              </p>

              <div className="mt-3.5 sm:mt-4 flex flex-wrap gap-2">
                {ALERT_MODES.map((item) => {
                  const active = alertMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAlertMode(item.id)}
                      className={cn(
                        'h-9 px-4 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                        active
                          ? 'bg-[#1E2022] text-white border-[#1E2022]'
                          : 'bg-[#F6F5F1] text-[#4B5158] border-[#DFDCD4] hover:bg-[#ECEAE4] hover:text-[#1E2022]',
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
                  className={cn('rounded-xl border p-3.5 sm:p-5', activeAlertObj.cardClass)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1E2022]">{activeAlertObj.symbol}</span>
                    <span className={cn('text-xs font-semibold', activeAlertObj.accentClass)}>
                      {activeAlertObj.label}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-[#1E2022] tabular-nums">
                    {activeAlertObj.condition}
                  </p>
                  <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#4B5158]">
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
            <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
              03 / 06 · Multi-AI Debate
            </p>
            <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
              Two AIs argue. One neutral judge decides.
            </h2>
            <p className="mt-1.5 sm:mt-2 max-w-2xl text-xs sm:text-[15px] leading-[1.52] text-[#4B5158]">
              Before you trust any stock tip, Gemini and NVIDIA models debate the upside and hidden risks using verified NSE figures. Tap a role to preview:
            </p>

            <div className="mt-3 sm:mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
              {DEBATE_ROLES.map((role) => {
                const active = selectedRole === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRole(role.id)}
                    className={cn(
                      'text-left p-2.5 sm:p-3.5 rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                      active ? role.activeCardClass : role.idleCardClass,
                    )}
                  >
                    <p className={cn('text-[11px] sm:text-xs font-bold', role.accentClass)}>{role.label}</p>
                    <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm font-semibold text-[#1E2022]">{role.headline}</p>
                    <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-[#4B5158]">{role.summary}</p>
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
                className="mt-2.5 sm:mt-3.5 matte-paper-inset rounded-xl border border-[#DFDCD4] px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-[#2E3236]"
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
            <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
              04 / 06 · Clear Verdict
            </p>
            <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
              One simple call: Buy, Hold, or Sell.
            </h2>
            <p className="mt-1.5 sm:mt-2 max-w-2xl text-xs sm:text-[15px] leading-[1.52] text-[#4B5158]">
              Verified NSE data first—if proof is missing, Pulse stops rather than guessing. Select a verdict below to see what every report includes:
            </p>

            <div className="mt-3 sm:mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
              {VERDICT_OPTIONS.map((v) => {
                const active = selectedVerdict === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVerdict(v.id)}
                    className={cn(
                      'text-left p-2.5 sm:p-3.5 rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                      active ? v.activeCardClass : v.idleCardClass,
                    )}
                  >
                    <span className={cn('text-sm sm:text-lg font-bold', v.toneClass)}>
                      {v.label}
                    </span>
                    <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-[#4B5158]">{v.summary}</p>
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
                className="mt-2.5 sm:mt-3.5 matte-paper-inset rounded-xl border border-[#DFDCD4] px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-[#2E3236]"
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
                <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
                  05 / 06 · Stock Compare
                </p>
                <h2 className="font-brand mt-1 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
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
                      'h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                      comparePairId === pair.id
                        ? 'bg-[#1E2022] text-white border-[#1E2022]'
                        : 'bg-[#F6F5F1] text-[#4B5158] border-[#DFDCD4] hover:bg-[#ECEAE4] hover:text-[#1E2022]',
                    )}
                  >
                    {pair.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-1.5 sm:mt-2 max-w-2xl text-xs sm:text-[15px] leading-[1.52] text-[#4B5158]">
              Look at valuation (P/E), capital efficiency (ROE), and relative risk in one clean glance before picking the stronger company.
            </p>

            <div className="mt-3 sm:mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5 tabular-nums">
              {[activeCompareObj.left, activeCompareObj.right].map((stock) => (
                <div
                  key={stock.symbol}
                  className="matte-paper-inset rounded-xl border border-[#DFDCD4] p-3 sm:p-4"
                >
                  <div className="flex items-center justify-between border-b border-[#E3E0D8] pb-2">
                    <span className="text-sm font-bold text-[#1E2022]">{stock.symbol}</span>
                    <span className="text-xs font-medium text-[#3B536D]">{stock.risk}</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <span className="text-[#5E646C] block">P/E Ratio</span>
                      <span className="text-[#1E2022] font-semibold mt-0.5 block">{stock.pe}</span>
                    </div>
                    <div>
                      <span className="text-[#5E646C] block">ROE</span>
                      <span className="text-[#345E4C] font-semibold mt-0.5 block">{stock.roe}</span>
                    </div>
                  </div>
                  <p className="mt-2 sm:mt-2.5 text-xs text-[#4B5158]">{stock.note}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 6:
      default:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs sm:text-sm font-semibold text-[#3B536D] tabular-nums">
                06 / 06 · Risk Sizing &amp; Paper Practice
              </p>
              <h2 className="font-brand mt-1.5 text-balance text-[clamp(1.35rem,2.75vw,2.35rem)] font-bold tracking-[-0.02em] leading-[1.12] text-[#1E2022]">
                Cap your downside before risking a single rupee.
              </h2>
              <p className="mt-2 sm:mt-2.5 text-xs sm:text-[15px] leading-[1.58] text-[#4B5158]">
                Disciplined traders decide their maximum acceptable loss first (typically 1% of capital), then calculate how many shares fit inside that safety limit.
              </p>

              <div className="mt-3.5 sm:mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#5E646C] mr-1">Sample paper capital:</span>
                {RISK_CAPITAL_PRESETS.map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => setPaperCapital(amount)}
                    className={cn(
                      'h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                      paperCapital === amount
                        ? 'bg-[#1E2022] text-white border-[#1E2022]'
                        : 'bg-[#F6F5F1] text-[#4B5158] border-[#DFDCD4] hover:bg-[#ECEAE4] hover:text-[#1E2022]',
                    )}
                  >
                    {formatInr(amount)}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 matte-paper-inset rounded-xl border border-[#DFDCD4] p-3.5 sm:p-5 tabular-nums">
              <p className="text-xs font-semibold text-[#3B536D]">1% Safety Cap Preview</p>
              <div className="mt-3 space-y-2.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#4B5158]">Paper Capital</span>
                  <span className="font-semibold text-[#1E2022]">{formatInr(paperCapital)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#4B5158]">Max Loss Allowed (1%)</span>
                  <span className="font-semibold text-[#994332]">{formatInr(maxRiskAmount)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#4B5158]">Stop Distance / Share</span>
                  <span className="font-semibold text-[#1E2022]">₹{exampleRiskPerShare}</span>
                </div>
                <div className="pt-2.5 border-t border-[#E3E0D8] flex items-center justify-between">
                  <span className="font-semibold text-[#1E2022]">Safe Position Size</span>
                  <span className="font-bold text-[#345E4C]">{maxSuggestedShares} shares</span>
                </div>
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="matte-stone-backdrop relative text-[#1E2022]">
      {/* Horizontal Page-Turn Notebook Tour (7 pages: Cover through 06 Risk) */}
      <div
        ref={trackRef}
        data-testid="intro-horizontal-book"
        data-active-page={activePage}
        className="relative"
        style={{ height: `${NOTEBOOK_COUNT * 78}vh` }}
      >
        {/* Hidden vertical scroll anchors so top-nav links land on the exact notebook page */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {NOTEBOOK_PAGES.map((page, idx) => {
            const ratio = NOTEBOOK_COUNT > 1 ? idx / (NOTEBOOK_COUNT - 1) : 0;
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

        {/* Pinned Notebook Stage (unpins smoothly once the 7th notebook page completes) */}
        <div className="sticky top-14 h-[calc(100dvh-3.5rem)] w-full overflow-hidden">
          <div className="relative z-10 mx-auto h-full max-w-[1260px] px-3 sm:px-6 lg:px-8 py-2 sm:py-3.5 flex flex-col justify-between gap-2 sm:gap-2.5">
            {/* Top Chapter Stepper (includes Launch pill) */}
            <div className="flex items-center justify-between gap-3">
              <nav
                ref={navRef}
                aria-label="Tutorial pages"
                className="flex items-center gap-1 rounded-2xl border border-[#D8D4CA] bg-[#E3E0D7]/90 p-1 overflow-x-auto no-scrollbar max-w-full"
              >
                {INTRO_PAGES.map((page, idx) => {
                  const isActive = activeTabIdx === idx;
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
                        'relative h-7 sm:h-8 px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40',
                        isActive ? 'text-[#1E2022]' : 'text-[#535961] hover:text-[#1E2022]',
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId={reducedMotion ? undefined : 'intro-book-tab'}
                          transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                          className="absolute inset-0 rounded-xl bg-[#FFFFFF] border border-[#DFDCD4] shadow-[0_1px_3px_rgba(30,32,34,0.08)]"
                        />
                      )}
                      <span className="relative z-10">{page.shortLabel}</span>
                    </button>
                  );
                })}
              </nav>

              <span className="hidden sm:inline-block text-xs font-medium text-[#5E646C] tabular-nums whitespace-nowrap shrink-0">
                Page {activePage + 1} / {NOTEBOOK_COUNT}
              </span>
            </div>

            {/* Center 3D Perspective Notebook Stage */}
            <div
              className="relative flex-1 min-h-0 flex items-center justify-center"
              style={{ perspective: '1600px', transformStyle: 'preserve-3d' }}
            >
              {pageState.pages.map((p, idx) => {
                if (!p.isVisible) return null;
                const pageMeta = NOTEBOOK_PAGES[idx];

                return (
                  <article
                    key={pageMeta.id}
                    data-testid={`intro-page-${idx}`}
                    aria-hidden={!p.interactive}
                    inert={!p.interactive ? true : undefined}
                    className={cn(
                      'notebook-paper-sheet absolute inset-x-0 mx-auto w-full max-w-[1100px] min-h-[min(100%,440px)] sm:min-h-[min(100%,490px)] lg:min-h-[min(100%,530px)] max-h-full overflow-y-auto no-scrollbar flex flex-col rounded-[8px] border border-[#DFDBD0] pl-9 pr-4 py-3.5 sm:pl-20 sm:pr-9 sm:py-5 lg:pl-24 lg:pr-11 lg:py-6',
                      reducedMotion && 'transition-opacity duration-200',
                    )}
                    style={{
                      zIndex: p.zIndex,
                      opacity: p.opacity,
                      transformOrigin: 'left center',
                      transform: reducedMotion
                        ? 'none'
                        : `translate3d(${p.translateX}px, 0, 0) rotateY(${p.rotateY}deg) scale(${p.scale})`,
                      pointerEvents: p.interactive ? 'auto' : 'none',
                      willChange: p.isTurning ? 'transform' : 'auto',
                      backfaceVisibility: 'hidden',
                    }}
                  >
                    {/* Left vertical red/pink margin rule */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-[26px] sm:left-[60px] lg:left-[72px] w-px bg-[#D9727B]/40"
                    />

                    {/* Left binder spiral punched holes (hidden on narrow mobile to preserve readability) */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none hidden sm:flex absolute inset-y-0 left-3.5 lg:left-4 w-4 flex-col justify-between py-6"
                    >
                      {BINDER_HOLES.map((hole) => (
                        <span
                          key={hole}
                          className="w-3.5 h-3.5 rounded-full bg-[#ECEAE4] border border-[#CFCAC0] shadow-[inset_0_1.5px_2.5px_rgba(30,32,34,0.28),0_1px_0_rgba(255,255,255,0.85)]"
                        />
                      ))}
                    </div>

                    {/* Subtle page curl corner accent */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-0 right-0 w-5 h-5 bg-[linear-gradient(135deg,transparent_50%,rgba(222,216,202,0.55)_50%,rgba(255,255,255,0.85)_100%)] rounded-tl-[4px]"
                    />

                    {/* Darkening overlay across the turning sheet */}
                    {p.turnShadowOpacity > 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-20"
                        style={{
                          opacity: p.turnShadowOpacity,
                          background:
                            'linear-gradient(90deg, rgba(30,32,34,0.34) 0%, rgba(30,32,34,0.18) 45%, rgba(30,32,34,0.38) 100%)',
                        }}
                      />
                    )}

                    {/* Cast shadow sweeping onto the page underneath as the top page lifts */}
                    {p.castShadowOpacity > 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-20"
                        style={{
                          opacity: p.castShadowOpacity,
                          background:
                            'linear-gradient(90deg, rgba(30,32,34,0.24) 0%, rgba(30,32,34,0.08) 34%, transparent 72%)',
                        }}
                      />
                    )}

                    <div className="relative z-10 my-auto w-full">{renderPageContent(idx)}</div>
                  </article>
                );
              })}
            </div>

            {/* Bottom Horizontal Page-Turn Controls */}
            <div className="flex items-center justify-between gap-3 pt-0.5">
              <button
                type="button"
                onClick={() => jumpToPage(activePage - 1)}
                disabled={activePage <= 0}
                aria-label="Previous tutorial page"
                className="h-8 sm:h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border border-[#D5D1C7] bg-[#F8F7F3] text-[#1E2022] hover:bg-[#FFFFFF] hover:border-[#BFBAB0] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              <div className="flex-1 max-w-md flex flex-col items-center gap-1 min-w-0">
                <div className="w-full h-1 rounded-full bg-[#D8D5CD] overflow-hidden">
                  <div
                    className="h-full w-full origin-left bg-[#3B536D] transition-transform duration-150 ease-out"
                    style={{ transform: `scaleX(${Math.max(0.05, pageState.progress)})` }}
                  />
                </div>
                <span className="text-[11px] font-medium text-[#5E646C] truncate max-w-full">
                  Scroll down to turn pages · {NOTEBOOK_PAGES[activePage]?.kicker}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  activePage >= NOTEBOOK_COUNT - 1
                    ? scrollToLaunchSection()
                    : jumpToPage(activePage + 1)
                }
                aria-label={
                  activePage >= NOTEBOOK_COUNT - 1
                    ? 'Scroll to launch section'
                    : 'Next tutorial page'
                }
                className="h-8 sm:h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border border-[#1E2022] bg-[#1E2022] text-white hover:bg-[#31353A] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B536D]/40"
              >
                Next
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <LiveTradePreviewSection reducedMotion={reducedMotion} />

      {/* Final Launch Section in normal vertical flow directly after the notebook tour */}
      <section
        id={LAUNCH_PAGE.id}
        ref={launchSectionRef}
        data-testid="intro-launch-section"
        className="border-t border-[#DCD8CE] py-14 sm:py-20 px-3 sm:px-6 lg:px-8"
      >
        <div className="notebook-paper-sheet relative mx-auto max-w-[1100px] rounded-[8px] border border-[#DFDBD0] pl-9 pr-4 py-7 sm:pl-20 sm:pr-10 sm:py-11 lg:pl-24 lg:pr-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-[26px] sm:left-[60px] lg:left-[72px] w-px bg-[#D9727B]/40"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none hidden sm:flex absolute inset-y-0 left-3.5 lg:left-4 w-4 flex-col justify-between py-6"
          >
            {BINDER_HOLES.map((hole) => (
              <span
                key={hole}
                className="w-3.5 h-3.5 rounded-full bg-[#ECEAE4] border border-[#CFCAC0] shadow-[inset_0_1.5px_2.5px_rgba(30,32,34,0.28),0_1px_0_rgba(255,255,255,0.85)]"
              />
            ))}
          </div>

          <div className="relative z-10 text-center flex flex-col items-center py-2 sm:py-4">
            <div className="relative w-16 h-16 flex items-center justify-center mb-4">
              <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                <circle
                  cx="32"
                  cy="32"
                  r={ringRadius}
                  fill="none"
                  stroke="#DFDCD4"
                  strokeWidth="4"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={ringRadius}
                  fill="none"
                  stroke={inLaunchSection || activePage === NOTEBOOK_COUNT - 1 ? '#345E4C' : '#3B536D'}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-150"
                />
              </svg>
              <span className="absolute text-xs font-semibold tabular-nums text-[#1E2022]">
                {inLaunchSection || activePage === NOTEBOOK_COUNT - 1 ? (
                  <Check className="w-5 h-5 text-[#345E4C]" />
                ) : (
                  `${clampedPct}%`
                )}
              </span>
            </div>

            <p className="text-xs sm:text-sm font-semibold text-[#345E4C]">
              All 6 Features Covered
            </p>
            <h2 className="font-brand mt-2 text-balance text-[clamp(1.65rem,3.6vw,2.75rem)] font-bold tracking-[-0.02em] text-[#1E2022]">
              Ready to explore the live NSE workspace?
            </h2>
            <p className="mt-3 max-w-lg text-sm sm:text-base leading-relaxed text-[#4B5158]">
              Step inside <span className="brand-wordmark text-[#1E2022]">pulse intraday</span> to test live NSE quotes, log your first paper trade, and run a real Bull vs. Bear AI debate.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={triggerHomeEntry}
                className="h-11 px-6 rounded-full inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#1E2022] text-white border border-[#1E2022] hover:bg-[#31353A] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#3B536D]/35"
              >
                Enter <span className="brand-wordmark">pulse intraday</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => jumpToPage(0)}
                className="h-11 px-5 rounded-full inline-flex items-center justify-center gap-2 text-sm font-semibold text-[#1E2022] bg-[#F6F5F1] border border-[#D8D4CA] hover:bg-[#ECEAE4] hover:border-[#C5C0B4] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#3B536D]/30"
              >
                <RotateCcw className="w-4 h-4" />
                Back to Cover
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
