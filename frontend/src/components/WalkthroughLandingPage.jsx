import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Check,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { Button } from '@/components/ui/button';
import { cn, formatIndex, formatInr, formatSignedPct } from '@/lib/utils';

const TICKER_BUTTONS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];
const SHARE_OPTIONS = [10, 25, 50];

const MARQUEE_QUOTES = [
  { symbol: 'NIFTY 50', price: '25,869.70', pct: 0.66 },
  { symbol: 'RELIANCE', price: '2,914.35', pct: 0.42 },
  { symbol: 'TCS', price: '4,112.80', pct: -0.18 },
  { symbol: 'INFY', price: '1,864.25', pct: 0.27 },
  { symbol: 'HDFCBANK', price: '1,742.60', pct: -0.31 },
  { symbol: 'ICICIBANK', price: '1,306.90', pct: 0.55 },
  { symbol: 'SBIN', price: '812.45', pct: 0.12 },
];

const WALKTHROUGH_STEPS = [
  {
    id: 'quotes',
    num: '01',
    shortLabel: 'Live Quotes',
    time: '09:15 IST',
    phase: 'Opening range',
    title: 'Follow live quotes',
    body: 'Quotes stream into your workspace through MCP, so price, range, and day change sit directly beside your journal.',
    checkpointGoal: 'Advance the session past 10:00 IST by scrolling',
    checkpointDone: 'Opening range tracked past 10:00 IST',
    targetProgress: 0.1,
  },
  {
    id: 'flow',
    num: '02',
    shortLabel: 'Order Flow',
    time: '10:45 IST',
    phase: 'Mid-session flow',
    title: 'Read buyer and seller pressure',
    body: 'Order flow shows which side is in control. A strong lean on either side often precedes a directional expansion.',
    checkpointGoal: 'Observe pressure leaning toward both buyers and sellers',
    checkpointDone: 'Buyer and seller pressure shifts observed',
    targetProgress: 0.3,
  },
  {
    id: 'trade',
    num: '03',
    shortLabel: 'Paper Trade',
    time: '12:15 IST',
    phase: 'Trade execution',
    title: 'Log a paper trade',
    body: 'Record entries and exits as the tape unfolds. Click Buy to anchor an entry marker, scroll forward, then click Sell to close.',
    checkpointGoal: 'Place a paper Buy, advance the tape, then Sell',
    checkpointDone: 'Paper Buy and Sell execution completed',
    targetProgress: 0.52,
  },
  {
    id: 'review',
    num: '04',
    shortLabel: 'AI Review',
    time: '14:15 IST',
    phase: 'Post-trade audit',
    title: 'Get an AI review',
    body: 'Gemini reviews each trade against the full intraday session and highlights what held up and what to question.',
    checkpointGoal: 'Run the simulated review on your paper trade',
    checkpointDone: 'AI session review generated',
    targetProgress: 0.74,
  },
  {
    id: 'replay',
    num: '05',
    shortLabel: 'Replay',
    time: '15:30 IST',
    phase: 'Market close',
    title: 'Replay the session',
    body: 'Every session is saved in your ledger. Scroll back through the day anytime to compare your decisions with the tape.',
    checkpointGoal: 'Scroll to the 15:30 IST closing bell',
    checkpointDone: 'Reached the 15:30 IST market close',
    targetProgress: 0.96,
  },
];

function buildSampleBars(symbol = 'NIFTY 50') {
  const count = 75;
  let seed = 7;
  for (let i = 0; i < symbol.length; i += 1) {
    seed = (seed * 31 + symbol.charCodeAt(i)) % 997;
  }
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const scale = symbol === 'NIFTY 50' ? 24.5 : 14.2;
  let pr = 100;
  const prevClose = Number((pr * scale * 0.997).toFixed(2));
  const bars = [];

  for (let i = 0; i < count; i += 1) {
    const step = (i < 18 ? -0.03 : i < 58 ? 0.13 : -0.04) + (rnd() - 0.5) * 0.9;
    const open = Number((pr * scale).toFixed(2));
    pr += step;
    const close = Number((pr * scale).toFixed(2));
    const spread = Math.max(Math.abs(close - open), scale * 0.18);
    const high = Number((Math.max(open, close) + spread * (0.25 + rnd() * 0.35)).toFixed(2));
    const low = Number((Math.min(open, close) - spread * (0.25 + rnd() * 0.35)).toFixed(2));
    const t = i / (count - 1);
    const vol = Math.round((0.18 + 0.62 * Math.pow(Math.abs(Math.cos(t * Math.PI)), 1.4) + rnd() * 0.2) * 180);
    const totalMin = 9 * 60 + 15 + i * 5;
    const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');

    bars.push({
      index: i,
      time: `${hh}:${mm}`,
      open,
      high,
      low,
      close,
      volume: vol,
    });
  }
  return { prevClose, bars };
}

function formatSignedInr(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const absFormatted = Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n >= 0 ? '+' : '−'}₹${absFormatted}`;
}

export default function WalkthroughLandingPage({
  selectedSymbol = 'NIFTY 50',
  onSelectSymbol,
  intradayPayload,
  intradayLoading = false,
  reducedMotion = false,
  isAuthenticated = false,
  onEnterWorkspace,
  onOpenInnerSite,
  onOpenAuth,
}) {
  const tourRef = useRef(null);
  const typewriterTimerRef = useRef(null);

  const [scrollProgress, setScrollProgress] = useState(0.05);
  const [activeStep, setActiveStep] = useState(0);
  const [quantity, setQuantity] = useState(10);
  const [paperTrade, setPaperTrade] = useState({ buyIdx: null, sellIdx: null });
  const [flowSeen, setFlowSeen] = useState({ buyers: false, sellers: false });
  const [reviewText, setReviewText] = useState(
    'Place a paper trade in step 3, then run the review to inspect your timing.'
  );
  const [completed, setCompleted] = useState({
    quotes: false,
    flow: false,
    trade: false,
    review: false,
    replay: false,
  });

  const intraday = intradayPayload?.intraday;
  const sessionSeries = useMemo(() => {
    const rawBars = Array.isArray(intraday?.bars) && intraday.bars.length >= 12
      ? intraday.bars
      : null;
    if (rawBars) {
      return {
        prevClose: Number(intraday.previousClose || rawBars[0].open || rawBars[0].close),
        bars: rawBars,
        isLiveAnchored: true,
      };
    }
    const sample = buildSampleBars(selectedSymbol);
    return {
      prevClose: sample.prevClose,
      bars: sample.bars,
      isLiveAnchored: false,
    };
  }, [intraday, selectedSymbol]);

  const bars = sessionSeries.bars;
  const maxBarIdx = Math.max(1, bars.length - 1);

  // Reset simulated paper trade when user switches symbol
  useEffect(() => {
    setPaperTrade({ buyIdx: null, sellIdx: null });
    setReviewText('Place a paper trade in step 3, then run the review to inspect your timing.');
  }, [selectedSymbol]);

  useEffect(() => {
    return () => {
      if (typewriterTimerRef.current) window.clearInterval(typewriterTimerRef.current);
    };
  }, []);

  // Scroll-scrubbing loop with smooth damping (compositor-friendly updates)
  useEffect(() => {
    let rafId = null;
    let current = 0.05;
    let target = 0.05;
    let lastCommitted = -1;

    const measureTarget = () => {
      const el = tourRef.current;
      if (!el) return 0.05;
      const vh = window.innerHeight || 800;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(240, rect.height - vh * 0.85);
      const raw = (-rect.top + vh * 0.14) / scrollable;
      return Math.min(1, Math.max(0, raw));
    };

    const tick = () => {
      target = measureTarget();
      if (reducedMotion) {
        current = target;
      } else {
        current += (target - current) * 0.16;
        if (Math.abs(target - current) < 0.001) current = target;
      }

      if (Math.abs(current - lastCommitted) >= 0.0015) {
        lastCommitted = current;
        setScrollProgress(current);
        const nextStep = Math.min(4, Math.floor(current * 5));
        setActiveStep(nextStep);
      }

      if (!reducedMotion && Math.abs(target - current) >= 0.001) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    tick();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [reducedMotion]);

  const currentFloatIdx = scrollProgress * maxBarIdx;
  const currentIdx = Math.min(maxBarIdx, Math.max(0, Math.round(currentFloatIdx)));
  const currentBar = bars[currentIdx] || bars[0];
  const currentPrice = Number(currentBar?.close ?? 0);

  // Order flow pressure calculation from recent bar momentum
  const { buyerPct, sellerPct, flowLabel } = useMemo(() => {
    const i0 = Math.max(0, currentIdx - 3);
    const i1 = Math.min(maxBarIdx, currentIdx + 1);
    const p0 = Number(bars[i0]?.close ?? currentPrice);
    const p1 = Number(bars[i1]?.close ?? currentPrice);
    const pctMove = p0 > 0 ? ((p1 - p0) / p0) * 100 : 0;
    const bp = Math.round(50 + Math.max(-34, Math.min(34, pctMove * 42)));
    const sp = 100 - bp;
    const label =
      bp >= 58
        ? 'Buyers are in control.'
        : bp <= 42
          ? 'Sellers are in control.'
          : 'Pressure is balanced.';
    return { buyerPct: bp, sellerPct: sp, flowLabel: label };
  }, [bars, currentIdx, currentPrice, maxBarIdx]);

  // Passive checkpoint completions driven by scroll & order flow observation
  useEffect(() => {
    if (activeStep === 1) {
      if (buyerPct >= 58 && !flowSeen.buyers) {
        setFlowSeen((prev) => ({ ...prev, buyers: true }));
      }
      if (sellerPct >= 58 && !flowSeen.sellers) {
        setFlowSeen((prev) => ({ ...prev, sellers: true }));
      }
    }
  }, [activeStep, buyerPct, sellerPct, flowSeen.buyers, flowSeen.sellers]);

  useEffect(() => {
    setCompleted((prev) => {
      const next = { ...prev };
      let changed = false;
      if (!prev.quotes && currentIdx >= 9) {
        next.quotes = true;
        changed = true;
      }
      if (!prev.flow && flowSeen.buyers && flowSeen.sellers) {
        next.flow = true;
        changed = true;
      }
      if (!prev.replay && scrollProgress >= 0.95) {
        next.replay = true;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [currentIdx, flowSeen.buyers, flowSeen.sellers, scrollProgress]);

  // SVG chart layout
  const chart = useMemo(() => {
    const W = 780;
    const H = 350;
    const priceTop = 24;
    const priceBottom = 232;
    const volBottom = 322;
    const volMaxHeight = 60;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    for (const b of bars) {
      minP = Math.min(minP, Number(b.low ?? b.close));
      maxP = Math.max(maxP, Number(b.high ?? b.close));
      maxV = Math.max(maxV, Number(b.volume || 1));
    }
    const pad = Math.max(0.5, (maxP - minP) * 0.08);
    minP -= pad;
    maxP += pad;
    const spanP = Math.max(0.01, maxP - minP);

    const xFor = (idx) => (idx / maxBarIdx) * W;
    const yFor = (val) => priceBottom - ((val - minP) / spanP) * (priceBottom - priceTop);

    const pathD = bars
      .map((b, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)} ${yFor(b.close).toFixed(1)}`)
      .join(' ');
    const areaD = `${pathD} L${W} ${priceBottom} L0 ${priceBottom} Z`;
    const baselineY = yFor(sessionSeries.prevClose);

    const volRects = bars.map((b, i) => {
      const h = Math.max(3, (Number(b.volume || 0) / maxV) * volMaxHeight);
      const up = Number(b.close) >= Number(b.open ?? sessionSeries.prevClose);
      return {
        i,
        x: xFor(i) - 3.2,
        y: volBottom - h,
        w: 6.4,
        h,
        up,
      };
    });

    return {
      W,
      H,
      priceTop,
      priceBottom,
      volBottom,
      xFor,
      yFor,
      pathD,
      areaD,
      baselineY,
      volRects,
      orbWidth: xFor(Math.min(6, maxBarIdx)),
    };
  }, [bars, maxBarIdx, sessionSeries.prevClose]);

  const cursorX = chart.xFor(currentFloatIdx);
  const cursorY = chart.yFor(currentPrice);

  const { runningHigh, runningLow } = useMemo(() => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = 0; i <= currentIdx; i += 1) {
      const b = bars[i];
      if (!b) continue;
      hi = Math.max(hi, Number(b.high ?? b.close));
      lo = Math.min(lo, Number(b.low ?? b.close));
    }
    return {
      runningHigh: Number.isFinite(hi) ? hi : currentPrice,
      runningLow: Number.isFinite(lo) ? lo : currentPrice,
    };
  }, [bars, currentIdx, currentPrice]);

  const dayChangePct =
    sessionSeries.prevClose > 0
      ? ((currentPrice - sessionSeries.prevClose) / sessionSeries.prevClose) * 100
      : 0;
  const isSessionUp = dayChangePct >= 0;

  // Paper Trade Simulator state
  const hasBought = paperTrade.buyIdx !== null;
  const hasSold = paperTrade.sellIdx !== null;
  const buyBar = hasBought ? bars[paperTrade.buyIdx] : null;
  const sellBar = hasSold ? bars[paperTrade.sellIdx] : null;

  const evalIdx = hasSold ? paperTrade.sellIdx : currentIdx;
  const entryPrice = buyBar ? Number(buyBar.close) : null;
  const markPrice = hasSold
    ? Number(sellBar?.close ?? currentPrice)
    : hasBought && currentIdx >= paperTrade.buyIdx
      ? currentPrice
      : entryPrice;
  const heldMinutes =
    hasBought && evalIdx >= paperTrade.buyIdx ? (evalIdx - paperTrade.buyIdx) * 5 : 0;
  const simPnl =
    hasBought && entryPrice !== null && markPrice !== null
      ? (markPrice - entryPrice) * quantity
      : null;
  const simPnlPct =
    hasBought && entryPrice > 0 && markPrice !== null
      ? ((markPrice - entryPrice) / entryPrice) * 100
      : null;

  const canBuy = !hasBought;
  const canSell = hasBought && !hasSold && currentIdx > paperTrade.buyIdx;

  const handlePaperBuy = () => {
    if (!canBuy) return;
    const entryIdx = Math.min(currentIdx, maxBarIdx - 1);
    const entryObj = bars[entryIdx] || currentBar;
    setPaperTrade({ buyIdx: entryIdx, sellIdx: null });
    toast.success(`Paper Buy logged: ${quantity} × ${selectedSymbol} at ${formatInr(entryObj?.close ?? currentPrice)}`);
  };

  const handlePaperSell = () => {
    if (!canSell) return;
    const exitIdx = currentIdx;
    setPaperTrade((prev) => ({ ...prev, sellIdx: exitIdx }));
    setCompleted((prev) => ({ ...prev, trade: true }));
    const realized = (Number(bars[exitIdx]?.close ?? currentPrice) - Number(buyBar?.close ?? currentPrice)) * quantity;
    toast.success(`Step 03 complete: Closed paper trade (${formatSignedInr(realized)})`);
  };

  const handlePaperReset = () => {
    setPaperTrade({ buyIdx: null, sellIdx: null });
  };

  const handleRunReview = () => {
    if (typewriterTimerRef.current) window.clearInterval(typewriterTimerRef.current);

    let fullText;
    if (!hasBought) {
      fullText =
        'No trade to review yet. Place a paper Buy and Sell in step 3, then run the review again.';
    } else {
      const endIdx = hasSold ? paperTrade.sellIdx : currentIdx;
      const endBar = bars[endIdx] || currentBar;
      const exitVal = Number(endBar?.close ?? currentPrice);
      const entryVal = Number(buyBar?.close ?? currentPrice);
      const pl = (exitVal - entryVal) * quantity;
      const pc = entryVal > 0 ? ((exitVal - entryVal) / entryVal) * 100 : 0;
      let hi = Number(bars[0]?.high ?? entryVal);
      for (let i = 0; i <= endIdx; i += 1) {
        hi = Math.max(hi, Number(bars[i]?.high ?? bars[i]?.close ?? entryVal));
      }
      const mins = Math.max(0, (endIdx - paperTrade.buyIdx) * 5);
      fullText = `Entry ${formatInr(entryVal)}, ${hasSold ? 'exit' : 'mark'} ${formatInr(exitVal)}: ${formatSignedInr(pl)} on ${quantity} shares (${pc >= 0 ? '+' : '−'}${Math.abs(pc).toFixed(2)}%), held ${mins} minutes. Session high through that point was ${formatInr(hi)}. Compare your exit timing against that high and note whether volume backed the move.`;
      setCompleted((prev) => ({ ...prev, review: true }));
      toast.success('Step 04 complete: AI review generated');
    }

    if (reducedMotion) {
      setReviewText(fullText);
      return;
    }

    setReviewText('');
    let cursor = 0;
    typewriterTimerRef.current = window.setInterval(() => {
      cursor += 2;
      setReviewText(fullText.slice(0, cursor));
      if (cursor >= fullText.length) {
        window.clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
    }, 14);
  };

  const scrollToSection = (id) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  };

  const jumpToStep = (idx) => {
    const step = WALKTHROUGH_STEPS[idx];
    if (!step || !tourRef.current) return;
    setActiveStep(idx);
    const el = tourRef.current;
    const vh = window.innerHeight || 800;
    const sectionTop = el.getBoundingClientRect().top + window.scrollY;
    const scrollable = Math.max(240, el.offsetHeight - vh * 0.85);
    const targetY = sectionTop - vh * 0.14 + step.targetProgress * scrollable;
    window.scrollTo({
      top: Math.max(0, targetY),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  };

  const handleOpenApp = () => {
    if (onOpenInnerSite) {
      onOpenInnerSite();
      return;
    }
    if (isAuthenticated) {
      onEnterWorkspace();
    } else {
      onOpenAuth('signin');
    }
  };

  const handleGoToWorkspace = () => {
    if (isAuthenticated) {
      onEnterWorkspace();
    } else {
      onOpenAuth('signin');
    }
  };

  const completedCount = Object.values(completed).filter(Boolean).length;
  const activeStepMeta = WALKTHROUGH_STEPS[activeStep] || WALKTHROUGH_STEPS[0];

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] relative">
      {/* Subtle Light Broadsheet Architectural Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-45 bg-[linear-gradient(to_right,rgba(15,23,42,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,23,42,0.04)_1px,transparent_1px)] bg-[size:64px_64px]"
      />

      {/* STANDALONE 3-ZONE LIGHT EDITORIAL TOP BAR */}
      <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[#f5f5f7]/88 backdrop-blur-xl">
        <div className="mx-auto max-w-[1280px] h-14 px-6 lg:px-10 flex items-center justify-between gap-8">
          <a
            href="#wt-top"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('wt-top');
            }}
            aria-label="pulse intraday walkthrough top"
            className="group inline-flex items-center whitespace-nowrap shrink-0"
          >
            <BrandWordmark size="md" />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-[#6e6e73]" aria-label="Walkthrough sections">
            <button
              type="button"
              onClick={() => scrollToSection('wt-top')}
              className="hover:text-[#1d1d1f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => jumpToStep(0)}
              className="hover:text-[#1d1d1f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Walkthrough
            </button>
            <button
              type="button"
              onClick={() => jumpToStep(2)}
              className="hover:text-[#1d1d1f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Simulator
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('wt-summary')}
              className="hover:text-[#1d1d1f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Summary
            </button>
          </nav>

          <div className="shrink-0">
            <Button variant="primary" size="sm" onClick={handleOpenApp}>
              Open app
            </Button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* SECTION 1: LIGHT PAPER HERO & TICKER STRIP */}
        <section id="wt-top" className="mx-auto max-w-[1280px] px-6 lg:px-10 pt-14 pb-16 sm:pt-20 sm:pb-24">
          <div className="rounded-[28px] bg-white border border-black/[0.08] shadow-[0_24px_60px_-18px_rgba(15,23,42,0.10),0_4px_12px_rgba(15,23,42,0.03)] p-8 sm:p-12 lg:p-14">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#6e6e73] tabular-nums mb-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#0071e3]">Guided Walkthrough</span>
                <span aria-hidden="true">·</span>
                <span>09:15 to 15:30 IST</span>
                <span aria-hidden="true">·</span>
                <span>5 interactive checkpoints</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="font-medium text-[#1d1d1f]">{selectedSymbol}</span>
                <span className="font-semibold text-[#1d1d1f]">
                  {intradayLoading ? 'Loading…' : formatInr(currentPrice)}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-semibold',
                    isSessionUp ? 'text-[#15803d]' : 'text-[#b91c1c]'
                  )}
                >
                  {isSessionUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  {formatSignedPct(dayChangePct)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
              <div className="lg:col-span-8">
                <h1 className="text-balance text-[clamp(2.35rem,5.2vw,4.35rem)] leading-[1.03] font-semibold tracking-[-0.045em] text-[#1d1d1f]">
                  Your intraday session,{' '}
                  <span className="text-[#6e6e73]">logged, reviewed and replayed.</span>
                </h1>
                <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-[#6e6e73]">
                  Take a two-minute guided tour through crisp floating paper cards. Scroll across a sample NSE trading day and try live quotes, order flow, paper Buy/Sell logging, and AI review.
                </p>

                {/* Instrument Selector Row */}
                <div className="mt-7 flex flex-wrap items-center gap-2" role="group" aria-label="Select walkthrough symbol">
                  {TICKER_BUTTONS.map((ticker) => {
                    const active = selectedSymbol === ticker;
                    return (
                      <button
                        key={ticker}
                        type="button"
                        onClick={() => onSelectSymbol(ticker)}
                        className={cn(
                          'h-9 px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums border transition-colors',
                          active
                            ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                            : 'bg-[#f5f5f7] text-[#1d1d1f] border-black/[0.08] hover:bg-[#e5e7eb]'
                        )}
                      >
                        {ticker}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Button variant="primary" size="lg" onClick={() => jumpToStep(0)}>
                    Start the walkthrough
                    <ArrowDown className="w-4 h-4" />
                  </Button>
                  <Button variant="outline" size="lg" onClick={handleOpenApp}>
                    Open the live app
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Right Paper Preview Summary Card */}
              <div className="lg:col-span-4 rounded-2xl bg-[#fbfbfd] border border-black/[0.07] p-6 space-y-4">
                <p className="text-xs font-semibold text-[#0071e3]">Inside this tour</p>
                <div className="space-y-3 text-xs text-[#6e6e73] divide-y divide-black/[0.06]">
                  <div className="flex items-center justify-between pt-0">
                    <span>01 · Live session scrubbing</span>
                    <span className="font-medium text-[#1d1d1f] tabular-nums">75 bars</span>
                  </div>
                  <div className="flex items-center justify-between pt-3">
                    <span>02 · Order flow balance</span>
                    <span className="font-medium text-[#1d1d1f] tabular-nums">Buy vs Sell</span>
                  </div>
                  <div className="flex items-center justify-between pt-3">
                    <span>03 · Interactive paper trade</span>
                    <span className="font-medium text-[#1d1d1f] tabular-nums">Buy · Sell · Reset</span>
                  </div>
                  <div className="flex items-center justify-between pt-3">
                    <span>04 · Post-trade AI audit</span>
                    <span className="font-medium text-[#1d1d1f] tabular-nums">Session high check</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Paper Ticker Ribbon inside Hero */}
            <div className="mt-10 pt-5 border-t border-black/[0.06] overflow-hidden relative">
              <div className="wt-marquee-track">
                {[...MARQUEE_QUOTES, ...MARQUEE_QUOTES].map((item, idx) => (
                  <span
                    key={`${item.symbol}-${idx}`}
                    className="px-6 text-xs text-[#6e6e73] whitespace-nowrap tabular-nums inline-flex items-center gap-2"
                  >
                    <span>{item.symbol}</span>
                    <strong className="font-semibold text-[#1d1d1f]">{item.price}</strong>
                    <span className={item.pct >= 0 ? 'text-[#15803d] font-medium' : 'text-[#b91c1c] font-medium'}>
                      {item.pct >= 0 ? '▲' : '▼'} {Math.abs(item.pct).toFixed(2)}%
                    </span>
                  </span>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[#86868b]">
                Ticker strip values are illustrative sample quotes; select a symbol above to load session data.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION 2: TWO-ZONE FLOATING PAPER CARD WALKTHROUGH */}
        <section
          id="tour"
          ref={tourRef}
          aria-label="Guided paper-card walkthrough"
          className="mx-auto max-w-[1280px] px-6 lg:px-10 pb-20 lg:min-h-[340vh]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* LEFT STICKY CRISP PAPER STAGE */}
            <div className="lg:col-span-7 lg:sticky lg:top-20">
              <div className="rounded-[24px] bg-white border border-black/[0.08] shadow-[0_24px_54px_-16px_rgba(15,23,42,0.12),0_4px_10px_rgba(15,23,42,0.04)] overflow-hidden">
                {/* 5-Segment Checkpoint Track */}
                <div className="grid grid-cols-5 gap-1.5 px-6 pt-5 pb-3" role="tablist" aria-label="Walkthrough steps">
                  {WALKTHROUGH_STEPS.map((st, idx) => {
                    const isActive = activeStep === idx;
                    const isDone = completed[st.id];
                    const segFill =
                      isDone || idx < activeStep
                        ? 1
                        : isActive
                          ? Math.min(1, Math.max(0.14, scrollProgress * 5 - idx))
                          : 0;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => jumpToStep(idx)}
                        aria-label={`Jump to step ${st.num}: ${st.shortLabel}`}
                        className="group py-1.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3] rounded-sm"
                      >
                        <div className="h-1 w-full rounded-full bg-[#e5e7eb] overflow-hidden">
                          <div
                            className={cn(
                              'h-full w-full origin-left rounded-full transition-transform duration-300',
                              isDone ? 'bg-[#15803d]' : 'bg-[#0071e3]'
                            )}
                            style={{ transform: `scaleX(${segFill})` }}
                          />
                        </div>
                        <span
                          className={cn(
                            'mt-1.5 block text-[11px] font-medium tabular-nums truncate transition-colors',
                            isActive ? 'text-[#1d1d1f]' : 'text-[#86868b] group-hover:text-[#1d1d1f]'
                          )}
                        >
                          {st.num} · {st.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Live Quote Header inside Sticky Paper Card */}
                <div className="px-6 py-3 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-xs text-[#6e6e73] tabular-nums">
                    <span className="font-semibold text-[#1d1d1f]">{selectedSymbol}</span>
                    <span aria-hidden="true">·</span>
                    <span>{currentBar?.time || '09:15'} IST</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeStepMeta.phase}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sessionSeries.isLiveAnchored ? 'Live NSE feed' : 'Sample tape'}</span>
                  </div>

                  <div className="flex items-baseline gap-3 tabular-nums">
                    <span className="text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
                      {formatInr(currentPrice)}
                    </span>
                    <span
                      className={cn(
                        'text-xs font-semibold',
                        isSessionUp ? 'text-[#15803d]' : 'text-[#b91c1c]'
                      )}
                    >
                      {formatSignedPct(dayChangePct)}
                    </span>
                  </div>
                </div>

                {/* Scroll-Scrubbed Intraday Chart */}
                <div className="px-4 sm:px-6 pt-2 pb-1 bg-[#fbfbfd]">
                  <svg
                    viewBox={`0 0 ${chart.W} ${chart.H}`}
                    className="w-full h-auto block select-none"
                    role="img"
                    aria-label={`Scroll-driven session chart for ${selectedSymbol} from 09:15 to 15:30 IST`}
                  >
                    <defs>
                      <clipPath id="wt-paper-clip">
                        <rect x="0" y="0" width={Math.max(2, cursorX)} height={chart.H} />
                      </clipPath>
                      <linearGradient id="wt-paper-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0071e3" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="#0071e3" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    <rect
                      x="0"
                      y={chart.priceTop}
                      width={chart.orbWidth}
                      height={chart.priceBottom - chart.priceTop}
                      fill="rgba(0, 113, 227, 0.05)"
                    />

                    <g stroke="rgba(15, 23, 42, 0.07)" strokeWidth="1">
                      <line x1="0" x2={chart.W} y1={chart.priceTop + 20} y2={chart.priceTop + 20} />
                      <line x1="0" x2={chart.W} y1={(chart.priceTop + chart.priceBottom) / 2} y2={(chart.priceTop + chart.priceBottom) / 2} />
                      <line x1="0" x2={chart.W} y1={chart.priceBottom} y2={chart.priceBottom} />
                      <line x1="0" x2={chart.W} y1={chart.volBottom} y2={chart.volBottom} />
                    </g>

                    {Number.isFinite(chart.baselineY) && (
                      <line
                        x1="0"
                        x2={chart.W}
                        y1={chart.baselineY}
                        y2={chart.baselineY}
                        stroke="rgba(15, 23, 42, 0.22)"
                        strokeDasharray="4 4"
                        strokeWidth="1"
                      />
                    )}

                    <path d={chart.pathD} fill="none" stroke="rgba(15, 23, 42, 0.09)" strokeWidth="1.5" />

                    <g clipPath="url(#wt-paper-clip)">
                      <path d={chart.areaD} fill="url(#wt-paper-fill)" />
                      <path
                        d={chart.pathD}
                        fill="none"
                        stroke="#0071e3"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {chart.volRects.map((v) => (
                        <rect
                          key={v.i}
                          x={v.x}
                          y={v.y}
                          width={v.w}
                          height={v.h}
                          rx="1.5"
                          fill={v.up ? 'rgba(21, 128, 61, 0.34)' : 'rgba(185, 28, 28, 0.28)'}
                        />
                      ))}
                    </g>

                    <line
                      x1={cursorX}
                      x2={cursorX}
                      y1={chart.priceTop}
                      y2={chart.volBottom}
                      stroke="rgba(0, 113, 227, 0.35)"
                      strokeDasharray="3 4"
                      strokeWidth="1.2"
                    />
                    <circle cx={cursorX} cy={cursorY} r="10" fill="rgba(0, 113, 227, 0.16)" />
                    <circle cx={cursorX} cy={cursorY} r="4.5" fill="#ffffff" stroke="#0071e3" strokeWidth="2.5" />

                    {hasBought && bars[paperTrade.buyIdx] && (
                      <g
                        transform={`translate(${chart.xFor(paperTrade.buyIdx)} ${chart.yFor(bars[paperTrade.buyIdx].close) + 16})`}
                        opacity={currentIdx >= paperTrade.buyIdx ? 1 : 0.35}
                      >
                        <path d="M0 -8 L7 5 L-7 5 Z" fill="#15803d" />
                        <text y="20" textAnchor="middle" fill="#15803d" fontSize="11" fontWeight="700">
                          BUY
                        </text>
                      </g>
                    )}

                    {hasSold && bars[paperTrade.sellIdx] && (
                      <g
                        transform={`translate(${chart.xFor(paperTrade.sellIdx)} ${chart.yFor(bars[paperTrade.sellIdx].close) - 16})`}
                        opacity={currentIdx >= paperTrade.sellIdx ? 1 : 0.35}
                      >
                        <path d="M0 8 L7 -5 L-7 -5 Z" fill="#b91c1c" />
                        <text y="-12" textAnchor="middle" fill="#b91c1c" fontSize="11" fontWeight="700">
                          SELL
                        </text>
                      </g>
                    )}

                    <g fill="#86868b" fontSize="11" fontWeight="500">
                      <text x="2" y="342">09:15</text>
                      <text x={chart.W * 0.28} y="342" textAnchor="middle">11:00</text>
                      <text x={chart.W * 0.62} y="342" textAnchor="middle">13:00</text>
                      <text x={chart.W - 2} y="342" textAnchor="end">15:30</text>
                    </g>
                  </svg>
                </div>

                {/* ACTIVE INTERACTIVE STAGE TRAY */}
                <div className="px-6 py-5 border-t border-black/[0.06] bg-white min-h-[176px]">
                  {activeStep === 0 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                        <span className="font-semibold text-[#1d1d1f]">Live Quote Readout</span>
                        <span>Anchored to {currentBar?.time || '09:15'} IST</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Last</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {formatInr(currentPrice)}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Change</span>
                          <span className={cn('mt-0.5 block text-sm font-semibold', isSessionUp ? 'text-[#15803d]' : 'text-[#b91c1c]')}>
                            {formatSignedPct(dayChangePct)}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Day High</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {formatInr(runningHigh)}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Day Low</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {formatInr(runningLow)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeStep === 1 && (
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                        <span className="font-semibold text-[#1d1d1f]">Buyer vs Seller Order Flow</span>
                        <span className="tabular-nums">
                          Buyers seen: {flowSeen.buyers ? 'Yes' : 'Not yet'} · Sellers seen: {flowSeen.sellers ? 'Yes' : 'Not yet'}
                        </span>
                      </div>
                      <div className="h-3 w-full rounded-full bg-[#f5f5f7] overflow-hidden flex">
                        <span
                          className="h-full bg-[#15803d] transition-all duration-200"
                          style={{ width: `${buyerPct}%` }}
                        />
                        <span
                          className="h-full bg-[#b91c1c] transition-all duration-200"
                          style={{ width: `${sellerPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                        <span className="text-[#15803d]">Buyers {buyerPct}%</span>
                        <span className="text-[#6e6e73] font-medium">{flowLabel}</span>
                        <span className="text-[#b91c1c]">Sellers {sellerPct}%</span>
                      </div>
                    </div>
                  )}

                  {activeStep === 2 && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="block text-xs font-semibold text-[#1d1d1f]">
                            Paper Trade Simulator · {quantity} shares
                          </span>
                          <span className="text-xs text-[#6e6e73]">
                            {!hasBought
                              ? `Click Buy at ${currentBar?.time || '09:15'} IST to place a simulated entry.`
                              : !hasSold
                                ? currentIdx <= paperTrade.buyIdx
                                  ? 'Scroll forward past your entry bar to unlock Sell.'
                                  : `Entered at ${buyBar?.time} IST — click Sell to close and lock P&L.`
                                : `Closed leg from ${buyBar?.time} to ${sellBar?.time} IST.`}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#f5f5f7] border border-black/[0.06]">
                          {SHARE_OPTIONS.map((qty) => (
                            <button
                              key={qty}
                              type="button"
                              onClick={() => setQuantity(qty)}
                              className={cn(
                                'px-2.5 py-1 rounded-md text-xs font-medium tabular-nums cursor-pointer whitespace-nowrap shrink-0 transition-colors',
                                quantity === qty
                                  ? 'bg-white text-[#1d1d1f] shadow-xs'
                                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                              )}
                            >
                              {qty} sh
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={!canBuy}
                          onClick={handlePaperBuy}
                          className="h-10 px-5 rounded-full text-xs font-semibold bg-[#15803d] text-white hover:bg-[#166534] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          Buy {quantity} @ {formatIndex(currentPrice)}
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={handlePaperSell}
                          className="h-10 px-5 rounded-full text-xs font-semibold bg-[#b91c1c] text-white hover:bg-[#991b1b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          Sell {hasBought && !hasSold ? `@ ${formatIndex(currentPrice)}` : ''}
                        </button>
                        <button
                          type="button"
                          disabled={!hasBought && !hasSold}
                          onClick={handlePaperReset}
                          className="h-10 px-4 rounded-full inline-flex items-center gap-1.5 text-xs font-medium bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e7eb] border border-black/[0.06] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reset
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-black/[0.06] tabular-nums">
                        <div>
                          <span className="block text-[11px] text-[#6e6e73]">Entry</span>
                          <span className="text-sm font-semibold text-[#1d1d1f]">
                            {entryPrice !== null ? formatInr(entryPrice) : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#6e6e73]">{hasSold ? 'Exit' : 'Last'}</span>
                          <span className="text-sm font-semibold text-[#1d1d1f]">
                            {hasBought && markPrice !== null ? formatInr(markPrice) : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#6e6e73]">Held</span>
                          <span className="text-sm font-semibold text-[#1d1d1f]">
                            {hasBought ? `${heldMinutes} min` : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#6e6e73]">P&amp;L</span>
                          <span
                            className={cn(
                              'text-sm font-semibold',
                              simPnl === null ? 'text-[#1d1d1f]' : simPnl >= 0 ? 'text-[#15803d]' : 'text-[#b91c1c]'
                            )}
                          >
                            {simPnl !== null ? formatSignedInr(simPnl) : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeStep === 3 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-[#1d1d1f]">
                          AI Trade Audit Preview
                        </span>
                        <Button variant="primary" size="sm" onClick={handleRunReview}>
                          <Sparkles className="w-3.5 h-3.5" />
                          Run review
                        </Button>
                      </div>
                      <p className="text-sm leading-relaxed text-[#1d1d1f] min-h-[3.5rem]">
                        {reviewText}
                      </p>
                      <p className="text-[11px] text-[#86868b]">
                        Illustrative walkthrough readout. In the live workspace, Gemini audits your actual trade ledger.
                      </p>
                    </div>
                  )}

                  {activeStep === 4 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                        <span className="font-semibold text-[#1d1d1f]">Session Summary</span>
                        <span>09:15 – 15:30 IST</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Net P&amp;L</span>
                          <span
                            className={cn(
                              'mt-0.5 block text-sm font-semibold',
                              simPnl === null ? 'text-[#1d1d1f]' : simPnl >= 0 ? 'text-[#15803d]' : 'text-[#b91c1c]'
                            )}
                          >
                            {simPnl !== null ? formatSignedInr(simPnl) : '—'}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Return</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {simPnlPct !== null ? formatSignedPct(simPnlPct) : '—'}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Trades</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {hasSold ? '1 closed' : hasBought ? '1 open' : '0'}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#f5f5f7] p-3">
                          <span className="block text-[11px] text-[#6e6e73]">Checkpoints</span>
                          <span className="mt-0.5 block text-sm font-semibold text-[#1d1d1f]">
                            {completedCount} / 5
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT FLOATING CRISP PAPER CHECKPOINT CARDS */}
            <div className="lg:col-span-5 flex flex-col gap-8 lg:gap-12 lg:py-2">
              {WALKTHROUGH_STEPS.map((st, idx) => {
                const isActive = activeStep === idx;
                const isDone = completed[st.id];
                const center = (idx + 0.5) / WALKTHROUGH_STEPS.length;
                const dist = scrollProgress - center;
                const clampedDist = Math.max(-0.55, Math.min(0.55, dist));

                const translateY = reducedMotion ? 0 : clampedDist * -24;
                const translateX = reducedMotion
                  ? 0
                  : Math.sin((idx + 1) * 1.35 + scrollProgress * 2.4) * 5 * (1 - Math.abs(clampedDist));
                const rotateDeg = reducedMotion
                  ? 0
                  : isActive
                    ? 0
                    : (idx % 2 === 0 ? -1.05 : 1.05) * Math.min(1, Math.abs(clampedDist) * 1.5);
                const scale = reducedMotion ? 1 : isActive ? 1.015 : 0.975;

                return (
                  <article
                    key={st.id}
                    style={{
                      transform: `translate3d(${translateX.toFixed(1)}px, ${translateY.toFixed(1)}px, 0) rotate(${rotateDeg.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
                    }}
                    className={cn(
                      'rounded-[22px] bg-white border p-6 sm:p-8 transition-[opacity,box-shadow,border-color] duration-300 will-change-transform',
                      isActive
                        ? 'opacity-100 border-black/[0.12] shadow-[0_24px_48px_-14px_rgba(15,23,42,0.14),0_4px_12px_rgba(15,23,42,0.05)]'
                        : 'opacity-80 hover:opacity-100 border-black/[0.07] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.07)]'
                    )}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs tabular-nums text-[#6e6e73] mb-3">
                      <span>
                        <span className="font-semibold text-[#0071e3]">STEP {st.num}</span>
                        {' · '}
                        {st.time}
                        {' · '}
                        {st.phase}
                      </span>
                      {isDone && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#15803d]">
                          <Check className="w-3.5 h-3.5" />
                          Complete
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => jumpToStep(idx)}
                      className="text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3] rounded-md"
                    >
                      <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f] leading-snug">
                        {st.title}
                      </h2>
                    </button>

                    <p className="mt-3 text-sm leading-relaxed text-[#6e6e73]">{st.body}</p>

                    {st.id === 'trade' && (
                      <div className="mt-4 pt-4 border-t border-black/[0.06] flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!canBuy}
                          onClick={handlePaperBuy}
                          className="h-9 px-4 rounded-full text-xs font-semibold bg-[#15803d] text-white hover:bg-[#166534] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          Buy {quantity}
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={handlePaperSell}
                          className="h-9 px-4 rounded-full text-xs font-semibold bg-[#b91c1c] text-white hover:bg-[#991b1b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          Sell
                        </button>
                        <button
                          type="button"
                          disabled={!hasBought && !hasSold}
                          onClick={handlePaperReset}
                          className="h-9 px-3.5 rounded-full text-xs font-medium bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e7eb] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                        >
                          Reset
                        </button>
                      </div>
                    )}

                    {st.id === 'review' && (
                      <div className="mt-4 pt-4 border-t border-black/[0.06]">
                        <Button variant="primary" size="sm" onClick={handleRunReview}>
                          <Sparkles className="w-3.5 h-3.5" />
                          Run review
                        </Button>
                      </div>
                    )}

                    <div className="mt-5 pt-3.5 border-t border-black/[0.06] flex items-center justify-between gap-3">
                      <span className={cn('text-xs font-medium', isDone ? 'text-[#15803d]' : 'text-[#6e6e73]')}>
                        {isDone ? st.checkpointDone : st.checkpointGoal}
                      </span>
                      <button
                        type="button"
                        onClick={() => jumpToStep(idx)}
                        className="text-xs font-semibold text-[#0071e3] hover:text-[#005bb8] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Focus
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 3: LIGHT PAPER CLOSING SCORECARD */}
        <section id="wt-summary" className="mx-auto max-w-[1280px] px-6 lg:px-10 pb-20">
          <div className="rounded-[28px] bg-white border border-black/[0.08] shadow-[0_20px_50px_-14px_rgba(15,23,42,0.10)] p-8 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-8">
            <div className="space-y-3 max-w-xl">
              <p className="text-xs font-semibold text-[#0071e3] tabular-nums">
                {completedCount} of 5 checkpoints complete
              </p>
              <h2 className="text-balance text-3xl sm:text-4xl font-semibold tracking-[-0.035em] text-[#1d1d1f] leading-[1.08]">
                Ready to run your own session?
              </h2>
              <p className="text-base leading-relaxed text-[#6e6e73]">
                Open <span className="brand-wordmark text-[#1d1d1f]">pulse intraday</span> to log your first trade, monitor live NSE quotes, and review your day with Gemini.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3.5 shrink-0">
              <Button variant="primary" size="lg" onClick={handleOpenApp}>
                Open <span className="brand-wordmark">pulse intraday</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={() => {
                  handlePaperReset();
                  jumpToStep(0);
                }}
              >
                <RotateCcw className="w-4 h-4" />
                Restart walkthrough
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET STANDALONE LIGHT FOOTER */}
      <footer className="relative z-10 border-t border-black/[0.06] bg-white/75 backdrop-blur-md">
        <div className="mx-auto max-w-[1280px] px-6 py-7 lg:px-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#6e6e73]">
          <div className="flex flex-wrap items-center gap-3">
            <BrandWordmark size="sm" />
            <span>Chart, prices, and review text are an illustrative sample, not live investment advice.</span>
          </div>
          <button
            type="button"
            onClick={handleGoToWorkspace}
            className="font-medium text-[#1d1d1f] hover:text-[#0071e3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Go to workspace
          </button>
        </div>
      </footer>
    </div>
  );
}
