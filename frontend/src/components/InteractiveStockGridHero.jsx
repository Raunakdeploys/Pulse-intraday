import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  COMPANY_LOOKUP,
  NIFTY_50_META,
  REAL_NSE_COMPANIES,
  RealCompanyMark,
} from '@/components/RealIndianLogos';
import { formatIstTimestamp, validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatIndex, formatInr, formatSignedPct } from '@/lib/utils';

const PHONE_QUICK_SYMBOLS = ['NIFTY 50', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK'];

function ArchitecturalGridCell({
  company,
  index,
  isRevealed,
  onReveal,
  onHide,
  onSelect,
}) {
  // Exact rectangular counts per breakpoint (zero orphan cells):
  // mobile (5 cols): 30 cells | sm (8 cols): 48 cells | lg (12 cols): 72 cells | xl (14 cols): 84 cells
  const visibilityClass =
    index >= 72
      ? 'hidden xl:flex'
      : index >= 48
        ? 'hidden lg:flex'
        : index >= 30
          ? 'hidden sm:flex'
          : 'flex';

  return (
    <button
      type="button"
      onPointerEnter={() => onReveal(company.symbol)}
      onPointerLeave={() => onHide(company.symbol)}
      onFocus={() => onReveal(company.symbol)}
      onBlur={() => onHide(company.symbol)}
      onClick={() => onSelect(company.symbol)}
      aria-label={`${company.name} (${company.symbol})`}
      style={
        isRevealed
          ? {
              backgroundColor: company.bg,
              boxShadow: `inset 0 0 0 1px ${company.accent}38, 0 10px 26px -8px ${company.accent}2b`,
            }
          : undefined
      }
      className={cn(
        visibilityClass,
        'relative aspect-square w-full items-center justify-center p-1.5 sm:p-2 cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:z-10',
        'shadow-[inset_-1px_-1px_0_0_rgba(15,23,42,0.052)]',
        isRevealed ? 'z-10' : 'bg-transparent'
      )}
    >
      <div
        className={cn(
          'flex flex-col items-center justify-center text-center gap-1 transition-all duration-200 pointer-events-none select-none w-full',
          isRevealed ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
        )}
      >
        <RealCompanyMark company={company} size={28} />
        <span
          className="text-[10px] font-bold tracking-tight leading-[1.08] max-w-full truncate px-0.5"
          style={{ color: company.accent }}
        >
          {company.label}
        </span>
        <span className="text-[8.5px] font-semibold tracking-wider text-[#64748b] leading-none uppercase">
          {company.symbol}
        </span>
      </div>
    </button>
  );
}

export default function InteractiveStockGridHero({
  selectedSymbol,
  onSelectSymbol,
  intradayPayload,
  intradayLoading,
  isAuthenticated,
  onEnterWorkspace,
  onQuickDemo,
  onOpenAuth,
}) {
  const [hoveredSymbol, setHoveredSymbol] = useState(null);
  const [hoverIdx, setHoverIdx] = useState(null);
  const touchClearTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (touchClearTimerRef.current) {
        clearTimeout(touchClearTimerRef.current);
      }
    };
  }, []);

  const quote = intradayPayload?.quote;
  const intraday = intradayPayload?.intraday;
  const expectedSymbol = intradayPayload?.resolvedSymbol || selectedSymbol;
  const quoteIntegrity = useMemo(
    () => validateQuoteIntegrity({ symbol: expectedSymbol, exchange: quote?.exchange || 'NSE', quote }),
    [expectedSymbol, quote]
  );

  const activePrice = quoteIntegrity.valid ? (intraday?.lastPrice ?? quoteIntegrity.lastPrice) : null;
  const activePct = quoteIntegrity.valid ? Number(intraday?.changePct ?? quote?.changePct ?? 0) : null;
  const isPositive = (activePct ?? 0) >= 0;
  const strokeHex = isPositive ? '#00b386' : '#dc2626';

  const activeMeta =
    COMPANY_LOOKUP[selectedSymbol] || {
      ...NIFTY_50_META,
      symbol: selectedSymbol,
      name: quote?.symbol || selectedSymbol,
      label: selectedSymbol,
      sector: 'NSE Equity',
    };

  const chartLayout = useMemo(() => {
    const rawBars = Array.isArray(intraday?.bars) ? intraday.bars : [];
    const points = rawBars
      .map((b) => ({
        time: b.time || '',
        close: Number(b.close),
      }))
      .filter((p) => Number.isFinite(p.close) && p.close > 0);

    if (points.length < 2) return null;

    const w = 312;
    const h = 152;
    const padX = 4;
    const padY = 12;
    const closes = points.map((p) => p.close);
    const prevClose = Number(intraday?.previousClose ?? quote?.previousClose ?? points[0].close);
    const minVal = Math.min(...closes, prevClose);
    const maxVal = Math.max(...closes, prevClose);
    const span = Math.max(0.01, maxVal - minVal);

    const toX = (i) => padX + (i / (points.length - 1)) * (w - padX * 2);
    const toY = (v) => padY + (1 - (v - minVal) / span) * (h - padY * 2);

    const linePts = points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.close).toFixed(1)}`).join(' ');
    const areaPts = `${toX(0).toFixed(1)},${h} ${linePts} ${toX(points.length - 1).toFixed(1)},${h}`;

    return {
      w,
      h,
      points,
      toX,
      toY,
      linePts,
      areaPts,
      baseY: toY(prevClose),
    };
  }, [intraday, quote]);

  const hoveredBar = chartLayout && hoverIdx !== null ? chartLayout.points[hoverIdx] : null;
  const displayPrice = hoveredBar ? hoveredBar.close : activePrice;
  const isIndex = selectedSymbol === 'NIFTY 50';

  const handleTileSelect = (symbol) => {
    onSelectSymbol(symbol);
    // Keep touch tap feedback brief then return cleanly to empty architectural grid
    if (touchClearTimerRef.current) {
      clearTimeout(touchClearTimerRef.current);
    }
    setHoveredSymbol(symbol);
    touchClearTimerRef.current = setTimeout(() => {
      setHoveredSymbol((cur) => (cur === symbol ? null : cur));
    }, 1100);
  };

  const handlePrimaryCta = () => {
    if (isAuthenticated) {
      onEnterWorkspace();
    } else if (onQuickDemo) {
      onQuickDemo();
    } else {
      onOpenAuth('signin');
    }
  };

  const phoneSymbols = useMemo(() => {
    if (PHONE_QUICK_SYMBOLS.includes(selectedSymbol)) {
      return PHONE_QUICK_SYMBOLS;
    }
    return ['NIFTY 50', selectedSymbol, 'RELIANCE', 'TCS', 'HDFCBANK'];
  }, [selectedSymbol]);

  return (
    <section id="overview" className="relative bg-white text-[#1d1d1f] overflow-hidden">
      {/* CLEAN HERO HEADLINE + SINGLE CTA */}
      <div className="mx-auto max-w-[1280px] px-6 pt-12 pb-6 sm:pt-16 sm:pb-8 lg:px-10 text-center">
        <h1 className="mx-auto max-w-3xl text-balance text-[clamp(2.35rem,5vw,4.15rem)] font-bold tracking-[-0.045em] leading-[1.04] text-[#1d1d1f]">
          Fact-checked stock research, in plain words.
        </h1>

        <div className="mt-6 flex justify-center">
          <Button
            type="button"
            size="lg"
            onClick={handlePrimaryCta}
            className="h-12 px-8 rounded-full bg-[#00b386] hover:bg-[#009c75] text-white text-sm font-semibold shadow-[0_10px_26px_-6px_rgba(0,179,134,0.45)] cursor-pointer transition-all duration-200"
          >
            {isAuthenticated ? 'Open research desk' : 'Try research desk'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* FULL-BLEED ARCHITECTURAL GRID SURROUNDING CENTERED NIFTY 50 WINDOW */}
      <div className="relative w-full pb-12 sm:pb-16">
        <div
          className="relative mx-auto w-full max-w-[1640px] min-h-[500px] sm:min-h-[560px] flex items-center justify-center px-3 sm:px-6"
          onPointerLeave={() => setHoveredSymbol(null)}
        >
          {/* CONTINUOUS GRAPH-PAPER INTERACTIVE GRID LAYER BEHIND & ALL AROUND PHONE */}
          <div
            aria-label="Interactive NSE company grid"
            className={cn(
              'w-full grid',
              'grid-cols-5 sm:grid-cols-8 lg:grid-cols-12 xl:grid-cols-[repeat(14,minmax(0,1fr))]',
              '[mask-image:radial-gradient(ellipse_92%_88%_at_50%_50%,#000_64%,transparent_100%)]',
              '[-webkit-mask-image:radial-gradient(ellipse_92%_88%_at_50%_50%,#000_64%,transparent_100%)]'
            )}
          >
            {REAL_NSE_COMPANIES.map((company, idx) => (
              <ArchitecturalGridCell
                key={company.symbol}
                company={company}
                index={idx}
                isRevealed={hoveredSymbol === company.symbol}
                onReveal={(sym) => {
                  if (touchClearTimerRef.current) clearTimeout(touchClearTimerRef.current);
                  setHoveredSymbol(sym);
                }}
                onHide={(sym) => setHoveredSymbol((cur) => (cur === sym ? null : cur))}
                onSelect={handleTileSelect}
              />
            ))}
          </div>

          {/* FLOATING CENTERED NIFTY 50 PHONE WINDOW */}
          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none px-4">
            <div className="pointer-events-auto w-full max-w-[336px] sm:max-w-[356px] rounded-[2.25rem] bg-white border border-black/[0.08] p-5 sm:p-6 shadow-[0_26px_70px_-18px_rgba(15,23,42,0.16)]">
              {/* Top Phone Notch Line */}
              <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-black/[0.08]" aria-hidden="true" />

              {/* Brand Mark + Exchange Metadata */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-2xl bg-[#f4f7fa] border border-black/[0.05] flex items-center justify-center shrink-0">
                    <RealCompanyMark company={activeMeta} size={26} />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="text-base font-semibold tracking-[-0.02em] text-[#1d1d1f] truncate">
                      {activeMeta.name}
                    </p>
                    <p className="text-[11px] text-[#6e6e73] truncate">
                      {quoteIntegrity.exchange}: {selectedSymbol} · {activeMeta.sector}
                    </p>
                  </div>
                </div>
              </div>

              {/* Price & Dynamic Day Return */}
              <div className="mt-5 text-left tabular-nums">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl font-bold tracking-[-0.035em] text-[#1d1d1f]">
                    {intradayLoading
                      ? 'Loading…'
                      : quoteIntegrity.isUnavailable || displayPrice === null
                        ? 'Unavailable'
                        : isIndex
                          ? formatIndex(displayPrice)
                          : formatInr(displayPrice)}
                  </span>
                  {hoveredBar && (
                    <span className="text-xs text-[#6e6e73]">{hoveredBar.time} IST</span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {quoteIntegrity.valid && activePct !== null ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 font-semibold',
                        isPositive ? 'text-[#00b386]' : 'text-[#dc2626]'
                      )}
                    >
                      {isPositive ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {formatSignedPct(activePct)} 1D
                    </span>
                  ) : (
                    <span className="text-[#dc2626] font-medium">
                      {quoteIntegrity.reason || 'Feed unavailable'}
                    </span>
                  )}
                  <span className="text-[#86868b]" aria-hidden="true">·</span>
                  <span className={cn('text-[11px]', quoteIntegrity.isStale ? 'text-[#d97706]' : 'text-[#86868b]')}>
                    {quoteIntegrity.timestampIst || formatIstTimestamp(quote?.sourceTimestamp) || 'Timestamp unavailable'}
                    {quoteIntegrity.isStale && !quoteIntegrity.isUnavailable ? ' (EOD)' : ''}
                  </span>
                </div>
              </div>

              {/* Live SVG Intraday Chart */}
              <div className="mt-4">
                {chartLayout ? (
                  <svg
                    viewBox={`0 0 ${chartLayout.w} ${chartLayout.h}`}
                    className="w-full h-36 select-none overflow-visible"
                    onMouseLeave={() => setHoverIdx(null)}
                  >
                    <defs>
                      <linearGradient id={`phone-grad-${isPositive ? 'up' : 'dn'}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={strokeHex} stopOpacity="0.18" />
                        <stop offset="100%" stopColor={strokeHex} stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    <line
                      x1="4"
                      y1={chartLayout.baseY}
                      x2={chartLayout.w - 4}
                      y2={chartLayout.baseY}
                      stroke="rgba(0,0,0,0.12)"
                      strokeDasharray="3 3"
                    />
                    <polygon
                      fill={`url(#phone-grad-${isPositive ? 'up' : 'dn'})`}
                      points={chartLayout.areaPts}
                    />
                    <polyline
                      fill="none"
                      stroke={strokeHex}
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={chartLayout.linePts}
                    />

                    {hoverIdx !== null && chartLayout.points[hoverIdx] && (
                      <circle
                        cx={chartLayout.toX(hoverIdx)}
                        cy={chartLayout.toY(chartLayout.points[hoverIdx].close)}
                        r="4"
                        fill={strokeHex}
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                    )}

                    {chartLayout.points.map((_, i) => (
                      <rect
                        key={i}
                        x={chartLayout.toX(i) - (chartLayout.w - 8) / Math.max(2, chartLayout.points.length * 2)}
                        y={0}
                        width={(chartLayout.w - 8) / Math.max(1, chartLayout.points.length - 1)}
                        height={chartLayout.h}
                        fill="transparent"
                        className="cursor-crosshair"
                        onMouseEnter={() => setHoverIdx(i)}
                      />
                    ))}
                  </svg>
                ) : (
                  <div className="h-36 rounded-2xl bg-[#f8fafc] flex items-center justify-center text-xs text-[#6e6e73]">
                    {intradayLoading ? 'Connecting live NSE chart…' : 'Live session chart unavailable'}
                  </div>
                )}
              </div>

              {/* Quick Instrument Switcher inside Phone */}
              <div
                className="mt-4 pt-3 border-t border-black/[0.06] flex items-center justify-between gap-1 overflow-x-auto no-scrollbar"
                role="group"
                aria-label="Select NSE instrument"
              >
                {phoneSymbols.map((sym) => {
                  const active = selectedSymbol === sym;
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onSelectSymbol(sym)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        active
                          ? 'bg-[#1d1d1f] text-white'
                          : 'text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-[#f5f5f7]'
                      )}
                    >
                      {sym === 'NIFTY 50' ? 'NIFTY' : sym}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <p className="mt-2 text-center text-xs text-[#86868b]">
          Move your cursor across the surrounding grid to reveal Indian companies · Click any glowing emblem to inspect live
        </p>
      </div>
    </section>
  );
}
