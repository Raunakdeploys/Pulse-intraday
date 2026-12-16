import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Calculator,
  Check,
  Download,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { NSE_GRID_STOCKS, getStockLogoPath } from '@/components/HomeStockLogoGrid';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { DualLayerBox, GlossaryTerm } from '@/components/ui/MetricExplainer';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import ResearchDeskHub from '@/components/ResearchDeskHub';
import { ActionAndScenariosInfographic, EpistemicBadge } from '@/components/ResearchInfographics';
import StockCompareView from '@/components/StockCompareView';
import {
  BehavioralCopilotSection,
  DevilsAdvocateChallenge,
  TipRealityChecker,
} from '@/components/AntiLossCopilot';
import { pulseApi, getStoredToken } from '@/lib/api';
import { buildScorecardShareText, downloadDisciplineScorecardPng } from '@/lib/disciplineScorecard';
import { validateTradeFields } from '@/lib/journalBackup';
import { validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatIndex, formatInr, formatSavedDateTime, formatSignedPct } from '@/lib/utils';

const KNOWN_LOGO_SYMBOLS = new Set([
  'NIFTY 50',
  'NIFTY50',
  ...NSE_GRID_STOCKS.map((s) => s.symbol),
  ...NSE_GRID_STOCKS.map((s) => s.id),
]);

function CompanyLogoBadge({ symbol, side = 'LONG', size = 'md' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const clean = String(symbol || '').toUpperCase().replace(/\.(NS|BO)$/i, '');
  const hasKnownLogo = KNOWN_LOGO_SYMBOLS.has(clean) || KNOWN_LOGO_SYMBOLS.has(String(symbol || '').toUpperCase());
  const logoSrc = hasKnownLogo ? getStockLogoPath(symbol) : null;
  const monogram = (clean || '?').replace(/[^A-Z0-9]/g, '').slice(0, 2) || '?';
  const dim = size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl';

  if (!logoSrc || imgFailed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          dim,
          'shrink-0 flex items-center justify-center text-[11px] font-bold tracking-tight border border-black/[0.06]',
          side === 'SHORT' ? 'bg-[#fef2f2] text-[#b91c1c]' : 'bg-[#f1f5f9] text-[#1d1d1f]'
        )}
      >
        {monogram}
      </div>
    );
  }

  return (
    <div
      className={cn(
        dim,
        'shrink-0 overflow-hidden bg-white ring-1 ring-black/[0.08] flex items-center justify-center'
      )}
    >
      <img
        src={logoSrc}
        alt={`${symbol} emblem`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

const STATUS_META = {
  OPEN: { label: 'Open', cls: 'text-[#0071e3]' },
  CLOSED: { label: 'Closed', cls: 'text-[#16a34a]' },
  REVIEW: { label: 'Review', cls: 'text-[#d97706]' },
};

const STARTER_SAMPLE_TRADES = [
  {
    symbol: 'RELIANCE',
    side: 'LONG',
    setup: 'VWAP Pullback',
    quantity: 25,
    entry_price: 1312.4,
    stop_loss: 1302.0,
    target_price: 1332.0,
    exit_price: 1326.8,
    status: 'CLOSED',
    notes: 'Sample trade: held morning support with steady buying volume.',
  },
  {
    symbol: 'INFY',
    side: 'LONG',
    setup: 'ORB Breakout',
    quantity: 30,
    entry_price: 1842.0,
    stop_loss: 1828.0,
    target_price: 1875.0,
    exit_price: null,
    status: 'OPEN',
    notes: 'Sample open setup: tracking opening 15-minute breakout.',
  },
  {
    symbol: 'TCS',
    side: 'SHORT',
    setup: 'Mean Reversion',
    quantity: 10,
    entry_price: 4148.0,
    stop_loss: 4172.0,
    target_price: 4105.0,
    exit_price: 4169.0,
    status: 'REVIEW',
    notes: 'Sample loss review: exited strictly at planned stop floor.',
  },
];

async function triggerJournalDownload(format) {
  const token = getStoredToken();
  const res = await fetch(`/api/trades/export?format=${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Export failed.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pulse-intraday-journal.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}

async function triggerTaxReportDownload() {
  const token = getStoredToken();
  const res = await fetch('/api/trades/tax-report', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('CA Tax report export failed.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pulse-intraday-ca-tax-report.csv';
  a.click();
  URL.revokeObjectURL(url);
}

const OVERVIEW_STATUS_BADGE = {
  OPEN: { label: 'Open', cls: 'bg-[#EFF6FF] text-[#1D4ED8]' },
  CLOSED: { label: 'Closed', cls: 'bg-[#ECFDF5] text-[#15803D]' },
  REVIEW: { label: 'Review', cls: 'bg-[#FFFBEB] text-[#B45309]' },
};

function CumulativePnlSparkline({ points, isPositive }) {
  if (!points || points.length < 2) return null;

  const width = 220;
  const height = 64;
  const padX = 6;
  const padY = 8;
  const minVal = Math.min(0, ...points);
  const maxVal = Math.max(0, ...points);
  const range = maxVal - minVal || 1;

  const coords = points.map((val, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = padY + ((maxVal - val) / range) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const zeroY = padY + ((maxVal - 0) / range) * (height - padY * 2);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const strokeColor = isPositive ? '#16a34a' : '#dc2626';
  const fillColor = isPositive ? 'rgba(22, 163, 74, 0.12)' : 'rgba(220, 38, 38, 0.12)';
  const lastPt = coords[coords.length - 1];

  return (
    <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-label="Cumulative paper P&L sparkline"
        className="w-full max-w-[220px] h-16 overflow-visible"
      >
        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="#E5E7EB"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <path d={areaPath} fill={fillColor} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={lastPt.x} cy={lastPt.y} r="3" fill={strokeColor} />
      </svg>
      <span className="text-xs text-[#6B7280] tabular-nums">
        Cumulative curve ({points.length} trades)
      </span>
    </div>
  );
}

function OverviewTradeRow({ trade, compact, onClick, onDelete }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const pnlVal = Number(trade.pnl || 0);
  const isPos = pnlVal >= 0;
  const hasExit = trade.exit_price !== null && trade.exit_price !== undefined;
  const isOpenPending = !hasExit && pnlVal === 0;
  const savedStamp = formatSavedDateTime(trade.created_at, trade.session_date);
  const statusMeta = OVERVIEW_STATUS_BADGE[trade.status] || {
    label: trade.status,
    cls: 'bg-[#F3F4F6] text-[#4B5563]',
  };
  const isLong = trade.side === 'LONG';

  const handleConfirmDelete = async (e) => {
    e.stopPropagation();
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(trade.id);
      toast.success(`${trade.symbol} deleted from journal.`);
    } catch (err) {
      toast.error(err.message || 'Could not delete trade.');
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <div
      onClick={() => onClick(trade)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(trade);
        }
      }}
      className={cn(
        'group w-full flex items-center justify-between gap-3 sm:gap-4 text-left px-5 sm:px-6 hover:bg-[#F9FAFB] transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0071e3]/35',
        compact ? 'py-3' : 'py-4'
      )}
    >
      {/* Left: Company Emblem + Symbol, Metadata & Setup */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <CompanyLogoBadge symbol={trade.symbol} side={trade.side} />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-[#111827] truncate">{trade.symbol}</span>
            <span
              className={cn(
                'text-[11px] font-semibold uppercase',
                isLong ? 'text-[#00b386]' : 'text-[#dc2626]'
              )}
            >
              {isLong ? 'Buy' : 'Sell'}
            </span>
            <span className="text-[#d1d5db]" aria-hidden="true">·</span>
            <span
              className={cn(
                'text-[11px] font-medium',
                trade.status === 'CLOSED'
                  ? 'text-[#15803d]'
                  : trade.status === 'REVIEW'
                    ? 'text-[#b45309]'
                    : 'text-[#0071e3]'
              )}
            >
              {statusMeta.label}
            </span>
          </div>

          <p className="text-xs text-[#6B7280] tabular-nums mt-1 flex flex-wrap items-center gap-x-1.5">
            <span>{savedStamp}</span>
            <span aria-hidden="true">·</span>
            <span>{trade.setup}</span>
            <span className="sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-150">
              · {trade.quantity} qty @ {formatInr(trade.entry_price)}
              {hasExit ? ` → ${formatInr(trade.exit_price)}` : ` · Stop ${formatInr(trade.stop_loss)}`}
            </span>
          </p>
        </div>
      </div>

      {/* Right: Outcome P&L + Hover/Mobile Icon Actions */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="text-right tabular-nums">
          {isOpenPending ? (
            <>
              <p className="text-sm font-semibold text-[#0071e3]">Active</p>
              <p className="text-xs text-[#6B7280]">No exit yet</p>
            </>
          ) : (
            <>
              <p className={cn('text-sm font-semibold', isPos ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                {pnlVal >= 0 ? '+' : ''}
                {formatInr(pnlVal)}
              </p>
              <p className="text-xs text-[#6B7280]">{formatSignedPct(trade.pnl_pct)}</p>
            </>
          )}
        </div>

        <div
          className={cn(
            'flex items-center gap-1 shrink-0 transition-opacity duration-150',
            confirmingDelete
              ? 'opacity-100'
              : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {confirmingDelete ? (
            <div className="inline-flex items-center gap-2 text-xs pl-1">
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                aria-label={`Confirm delete ${trade.symbol}`}
                className="font-semibold text-[#dc2626] hover:text-[#b91c1c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]/35 rounded px-1 py-0.5"
              >
                <Check className="w-3.5 h-3.5" />
                Delete
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
                className="text-[#6B7280] hover:text-[#111827] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/35 rounded px-1 py-0.5"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onClick(trade)}
                aria-label={`Edit ${trade.symbol}`}
                title="Edit trade"
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6B7280] hover:text-[#0071e3] hover:bg-[#EFF6FF] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              {onDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  aria-label={`Delete ${trade.symbol}`}
                  title="Delete trade"
                  className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6B7280] hover:text-[#dc2626] hover:bg-[#FEF2F2] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function OverviewView({
  trades,
  alerts,
  compactRows,
  diagnostics,
  onSelectTrade,
  onDeleteTrade,
  onCreateBatch,
  onOpenLogModal,
  onOpenImportModal,
  onNavigate,
  onNavigateAnalyzer,
}) {
  const [seedingSample, setSeedingSample] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [launchingAnalyzer, setLaunchingAnalyzer] = useState(false);

  const stats = useMemo(() => {
    const netPnl = trades.reduce((acc, t) => acc + Number(t.pnl || 0), 0);
    const closed = trades.filter((t) => t.status === 'CLOSED');
    const wins = closed.filter((t) => Number(t.pnl || 0) > 0);
    const winRate = closed.length > 0 ? Math.round((wins.length / closed.length) * 100) : 0;
    const openCount = trades.filter((t) => t.status === 'OPEN').length;
    const reviewCount = trades.filter((t) => t.status === 'REVIEW').length;
    const activeAlerts = alerts.filter((a) => Number(a.active) === 1).length;

    const setupMap = new Map();
    for (const t of trades) {
      const key = t.setup || 'Other';
      const cur = setupMap.get(key) || { setup: key, count: 0, wins: 0, closedCount: 0, pnl: 0 };
      cur.count += 1;
      cur.pnl += Number(t.pnl || 0);
      if (t.status === 'CLOSED' || t.exit_price !== null) {
        cur.closedCount += 1;
        if (Number(t.pnl || 0) > 0) cur.wins += 1;
      }
      setupMap.set(key, cur);
    }
    const setups = Array.from(setupMap.values()).sort((a, b) => b.pnl - a.pnl || b.count - a.count);

    return {
      netPnl,
      winRate,
      winCount: wins.length,
      openCount,
      closedCount: closed.length,
      reviewCount,
      activeAlerts,
      setups,
    };
  }, [trades, alerts]);

  const cumulativeSeries = useMemo(() => {
    if (!Array.isArray(trades) || trades.length < 2) return [];
    const chronological = [...trades].sort((a, b) => {
      const aTime = String(a.created_at || a.session_date || '');
      const bTime = String(b.created_at || b.session_date || '');
      return aTime.localeCompare(bTime);
    });
    let running = 0;
    return chronological.map((t) => {
      running += Number(t.pnl || 0);
      return running;
    });
  }, [trades]);

  const maxAbsStrategyPnl = useMemo(() => {
    if (!stats.setups.length) return 1;
    const maxVal = Math.max(...stats.setups.map((s) => Math.abs(Number(s.pnl || 0))));
    return maxVal > 0 ? maxVal : 1;
  }, [stats.setups]);

  const handleLoadSample = async () => {
    if (!onCreateBatch) return;
    setSeedingSample(true);
    try {
      await onCreateBatch(STARTER_SAMPLE_TRADES);
      toast.success('Loaded 3 sample NSE paper trades.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSeedingSample(false);
    }
  };

  const handleOpenAnalyzer = () => {
    if (launchingAnalyzer) return;
    setLaunchingAnalyzer(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => {
      setLaunchingAnalyzer(false);
      onNavigate('analyzer');
    }, reduced ? 80 : 300);
  };

  return (
    <div className="-mx-4 -my-5 px-6 py-6 sm:-mx-6 sm:-my-8 sm:px-8 sm:py-8 lg:-mx-10 lg:-my-10 lg:px-8 lg:py-8 bg-[#F7F8FA]">
      <div className="mx-auto max-w-[1120px] space-y-6">
        {/* 1. Top Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#6B7280]">
              Educational NSE Paper Journal · Track entries, stop limits, and strategy habits
            </p>
            <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15] text-[#111827] mt-1">
              Intraday Overview
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenImportModal}
              className="h-10 px-3.5 rounded-[10px] text-sm font-medium text-[#4B5563] hover:text-[#111827] hover:bg-[#EEF0F3]/80 inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
            >
              <FileUp className="w-4 h-4" />
              Import backup
            </button>
            <button
              type="button"
              onClick={onOpenLogModal}
              className="h-10 px-4 rounded-[10px] bg-[#0071e3] hover:bg-[#0062c4] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(16,24,40,0.08)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/45 focus-visible:ring-offset-2"
            >
              <Plus className="w-4 h-4" />
              Log trade
            </button>
          </div>
        </header>

        {/* 2. Hero P&L Card (Focal Point) */}
        <section
          aria-labelledby="overview-hero-pnl"
          className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 sm:p-7"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div>
              <p id="overview-hero-pnl" className="text-xs font-medium text-[#6B7280]">
                Net Paper / Trade P&amp;L
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <p
                  className={cn(
                    'text-[40px] sm:text-[48px] font-bold tracking-[-0.03em] leading-none tabular-nums',
                    stats.netPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                  )}
                >
                  {stats.netPnl >= 0 ? '+' : ''}
                  {formatInr(stats.netPnl)}
                </p>
                <span className="inline-flex items-center rounded-full bg-[#F3F4F6] border border-[#E5E7EB] px-3 py-1 text-xs font-medium text-[#4B5563] tabular-nums">
                  {stats.closedCount} closed · {stats.openCount} open · {stats.reviewCount} review
                </span>
              </div>
              {trades.length === 0 && (
                <p className="mt-2 text-xs text-[#6B7280]">
                  Log your first paper or live NSE trade to see net return and curve updates.
                </p>
              )}
            </div>

            {cumulativeSeries.length >= 2 && (
              <CumulativePnlSparkline
                points={cumulativeSeries}
                isPositive={stats.netPnl >= 0}
              />
            )}
          </div>
        </section>

        {/* 3. KPI Row: 3 Separate Compact Stat Cards */}
        <section aria-label="Key trading metrics" className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {/* Win Rate */}
          <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5">
            <p className="text-xs font-medium text-[#6B7280]">Win Rate</p>
            <p className="mt-2 text-[28px] font-bold tracking-[-0.02em] leading-tight text-[#111827] tabular-nums">
              {stats.winRate}%
            </p>
            <div className="mt-3 h-1.5 w-full rounded-full bg-[#EEF0F3] overflow-hidden" aria-hidden="true">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-150',
                  stats.closedCount > 0 ? 'bg-[#16a34a]' : 'bg-[#D1D5DB]'
                )}
                style={{ width: `${Math.min(100, Math.max(0, stats.winRate))}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#6B7280] tabular-nums">
              {stats.winCount} winning of {stats.closedCount} closed
            </p>
          </div>

          {/* Open & Needs Review */}
          <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5">
            <p className="text-xs font-medium text-[#6B7280]">Open &amp; Needs Review</p>
            <p className="mt-2 text-[28px] font-bold tracking-[-0.02em] leading-tight text-[#111827] tabular-nums">
              {stats.openCount + stats.reviewCount}
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 text-xs text-[#4B5563] tabular-nums">
              <span className="font-medium text-[#0071e3]">{stats.openCount} active</span>
              <span className="text-[#D1D5DB]" aria-hidden="true">·</span>
              <span className="font-medium text-[#B45309]">{stats.reviewCount} needs review</span>
            </p>
          </div>

          {/* Active Price Alerts */}
          <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5">
            <p className="text-xs font-medium text-[#6B7280]">Active Price Alerts</p>
            <p className="mt-2 text-[28px] font-bold tracking-[-0.02em] leading-tight text-[#0071e3] tabular-nums">
              {stats.activeAlerts}
            </p>
            <p className="mt-2 text-xs text-[#6B7280]">
              Threshold watchers tracking NSE levels
            </p>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="mt-2 text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] hover:underline inline-flex items-center gap-1 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
            >
              Manage NSE watchers
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* 3.5 Anti-Loss Co-Pilot: Discipline Score, Capital Protected, Tilt Autopsy, 8:45 AM Chai Brief */}
        <BehavioralCopilotSection
          diagnostics={diagnostics}
          onNavigateAnalyzer={(targetMode) =>
            onNavigateAnalyzer ? onNavigateAnalyzer(targetMode) : onNavigate('analyzer')
          }
        />

        {/* 4. Slim Dismissible-Style "How to use" Stepper */}
        {!guideDismissed ? (
          <section
            aria-label="How to use this workspace"
            className="rounded-2xl bg-[#F2F7FF] border border-[#DCE8FA] px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex flex-col md:flex-row md:items-center gap-2.5 md:gap-4 flex-1 min-w-0">
              <span className="text-xs font-semibold text-[#374151] whitespace-nowrap shrink-0">
                How to use
              </span>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={onOpenLogModal}
                  className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] hover:text-[#0071e3] transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
                >
                  <span className="w-5 h-5 rounded-full bg-[#0071e3]/12 text-[#0071e3] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                    1
                  </span>
                  <span>Log a trade &amp; safety stop</span>
                </button>

                <div className="hidden md:block flex-1 h-px bg-[#D5E4FA] min-w-4" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => onNavigate('journal')}
                  className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] hover:text-[#0071e3] transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
                >
                  <span className="w-5 h-5 rounded-full bg-[#0071e3]/12 text-[#0071e3] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                    2
                  </span>
                  <span>Close &amp; track P&amp;L</span>
                </button>

                <div className="hidden md:block flex-1 h-px bg-[#D5E4FA] min-w-4" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => onNavigate('analyzer')}
                  className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] hover:text-[#0071e3] transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
                >
                  <span className="w-5 h-5 rounded-full bg-[#0071e3]/12 text-[#0071e3] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                    3
                  </span>
                  <span>Check any stock with AI</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setGuideDismissed(true)}
              aria-label="Dismiss quick guide"
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-[#6B7280] hover:text-[#111827] hover:bg-white/70 transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </section>
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setGuideDismissed(false)}
              className="text-xs font-medium text-[#6B7280] hover:text-[#0071e3] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
            >
              Show 3-step guide
            </button>
          </div>
        )}

        {/* 5. Two-Column Section (2/3 Recent Trades + 1/3 By Strategy) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 2/3: Recent Trades */}
          <div className="lg:col-span-8 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[#EEF0F3] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-[#111827]">
                  Recent Trades
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Tap any entry to edit, close, or review details.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('journal')}
                className="text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
              >
                View all ({trades.length})
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {seedingSample && trades.length === 0 ? (
              <div className="divide-y divide-[#EEF0F3]" aria-busy="true" aria-label="Loading trades">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4 animate-pulse motion-reduce:animate-none">
                    <div className="flex items-center gap-3.5">
                      <div className="w-9 h-9 rounded-full bg-[#EEF0F3]" />
                      <div className="space-y-2">
                        <div className="h-3.5 w-28 rounded bg-[#EEF0F3]" />
                        <div className="h-3 w-44 rounded bg-[#F3F4F6]" />
                      </div>
                    </div>
                    <div className="space-y-2 text-right">
                      <div className="h-3.5 w-16 rounded bg-[#EEF0F3] ml-auto" />
                      <div className="h-3 w-10 rounded bg-[#F3F4F6] ml-auto" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-[#EEF0F3]">
                {trades.slice(0, 5).map((t) => (
                  <OverviewTradeRow
                    key={t.id}
                    trade={t}
                    compact={compactRows}
                    onClick={onSelectTrade}
                    onDelete={onDeleteTrade}
                  />
                ))}
                {trades.length === 0 && (
                  <div className="py-12 px-6 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#111827]">
                      Your trade journal is empty yet.
                    </p>
                    <p className="text-xs text-[#6B7280] max-w-md mx-auto leading-relaxed">
                      Start by logging an NSE paper trade, restoring a backup, or loading 3 sample trades to explore.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={onOpenLogModal}
                        className="h-9 px-4 rounded-[10px] bg-[#0071e3] hover:bg-[#0062c4] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Log first trade
                      </button>
                      {onCreateBatch && (
                        <button
                          type="button"
                          disabled={seedingSample}
                          onClick={handleLoadSample}
                          className="h-9 px-4 rounded-[10px] border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] text-xs font-medium text-[#374151] transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
                        >
                          {seedingSample ? 'Loading…' : 'Load 3 sample trades'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right 1/3: By Strategy */}
          <div className="lg:col-span-4 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[#EEF0F3] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-[#111827]">
                  By Strategy
                </h2>
                <p className="text-xs text-[#6B7280] mt-0.5">Ranked by net profit</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analyzer')}
                className="text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 rounded"
              >
                AI Audit
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {seedingSample && stats.setups.length === 0 ? (
              <div className="divide-y divide-[#EEF0F3]" aria-busy="true" aria-label="Loading strategy totals">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="px-5 sm:px-6 py-4 space-y-2 animate-pulse motion-reduce:animate-none">
                    <div className="flex items-center justify-between">
                      <div className="h-3.5 w-24 rounded bg-[#EEF0F3]" />
                      <div className="h-3.5 w-14 rounded bg-[#EEF0F3]" />
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F3F4F6]" />
                  </div>
                ))}
              </div>
            ) : stats.setups.length === 0 ? (
              <div className="px-5 sm:px-6 py-10 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#111827]">No strategy totals yet</p>
                <p className="text-xs text-[#6B7280]">
                  Strategy rankings appear once you log your first setup.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF0F3]">
                {stats.setups.map((item) => {
                  const hasRealized = item.closedCount > 0 || item.pnl !== 0;
                  const sharePct = hasRealized
                    ? Math.max(8, Math.round((Math.abs(Number(item.pnl || 0)) / maxAbsStrategyPnl) * 100))
                    : 0;
                  return (
                    <div
                      key={item.setup}
                      className="px-5 sm:px-6 py-3.5 hover:bg-[#F9FAFB] transition-colors duration-150 tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#111827] truncate">{item.setup}</p>
                          <p className="text-xs text-[#6B7280] mt-0.5">
                            {item.count} trade{item.count === 1 ? '' : 's'}
                            {item.closedCount > 0 ? ` · ${item.wins} win${item.wins === 1 ? '' : 's'}` : ''}
                          </p>
                        </div>
                        {hasRealized ? (
                          <span
                            className={cn(
                              'text-sm font-semibold shrink-0',
                              item.pnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                            )}
                          >
                            {item.pnl >= 0 ? '+' : ''}
                            {formatInr(item.pnl)}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-[#0071e3] shrink-0">Open</span>
                        )}
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-[#EEF0F3] overflow-hidden" aria-hidden="true">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-150',
                            !hasRealized
                              ? 'bg-[#0071e3]/35'
                              : item.pnl >= 0
                                ? 'bg-[#16a34a]'
                                : 'bg-[#dc2626]'
                          )}
                          style={{ width: `${hasRealized ? sharePct : 24}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 6. Full-Width AI Research & Debate Banner (Single Elevation) */}
        <section
          aria-labelledby="overview-ai-debate-title"
          className="rounded-2xl border border-[#DCE8FA] bg-gradient-to-r from-[#EFF6FF] via-[#F7FAFF] to-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 sm:p-7"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="max-w-xl">
              <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
                AI Research &amp; Debate
              </p>
              <h2
                id="overview-ai-debate-title"
                className="text-[20px] font-semibold tracking-[-0.015em] text-[#111827] mt-1"
              >
                Check any stock before risking capital
              </h2>
              <p className="text-sm text-[#6B7280] mt-1 leading-relaxed">
                Pick any NSE symbol to run our live Gemini &amp; NVIDIA Bull vs Bear debate with cited filings and stop limits.
              </p>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                disabled={launchingAnalyzer}
                onClick={handleOpenAnalyzer}
                className="h-11 px-5 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-sm font-semibold text-white inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/45"
              >
                <Sparkles className="w-4 h-4" />
                {launchingAnalyzer ? 'Opening analyzer…' : 'Open AI Analyzer'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

const RISK_CALC_STORAGE_KEY = 'pulse_risk_calc_defaults_v1';
const JOURNAL_SETUPS = ['ORB Breakout', 'VWAP Pullback', 'Gap & Go', 'Mean Reversion', 'Range Reclaim', 'Momentum Scalp'];
const RISK_POLICY_CAPS = {
  singleStockPct: 20,
  totalInvestedPct: 80,
  minCashPct: 20,
  maxShockDrawdownPct: 12,
  shockDropRatio: 0.15,
};

function loadSavedCalcDefaults() {
  try {
    const raw = window.localStorage.getItem(RISK_CALC_STORAGE_KEY);
    if (!raw) return { capital: '1000000', riskPct: '1' };
    const parsed = JSON.parse(raw);
    return {
      capital: Number(parsed?.capital) > 0 ? String(parsed.capital) : '1000000',
      riskPct: Number(parsed?.riskPct) > 0 ? String(parsed.riskPct) : '1',
    };
  } catch {
    return { capital: '1000000', riskPct: '1' };
  }
}

function GrowwJournalChart({ trades, netPnl, capital, openExposure, shockLoss }) {
  const [chartTab, setChartTab] = useState('curve');
  const [hoverIdx, setHoverIdx] = useState(null);

  const realizedSequence = useMemo(() => {
    const ordered = [...trades]
      .filter((t) => t.status === 'CLOSED' || t.status === 'REVIEW' || (t.exit_price !== null && t.exit_price !== undefined))
      .sort((a, b) => String(a.session_date || a.created_at || '').localeCompare(String(b.session_date || b.created_at || '')));

    let running = 0;
    const pts = ordered.map((t) => {
      const val = Number(t.pnl || 0);
      running += val;
      return {
        id: t.id,
        symbol: t.symbol,
        date: t.session_date || formatSavedDateTime(t.created_at),
        pnl: val,
        cumPnl: running,
      };
    });
    return pts;
  }, [trades]);

  const width = 640;
  const height = 210;
  const padX = 16;
  const padY = 20;

  const curveGeometry = useMemo(() => {
    if (realizedSequence.length === 0) return null;
    const series = [
      { symbol: 'Start', date: 'Baseline', pnl: 0, cumPnl: 0 },
      ...realizedSequence,
    ];
    const values = series.map((s) => s.cumPnl);
    const minVal = Math.min(0, ...values);
    const maxVal = Math.max(0, ...values);
    const span = Math.max(100, maxVal - minVal);
    const coords = series.map((pt, idx) => {
      const x = padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
      const y = padY + ((maxVal - pt.cumPnl) / span) * (height - padY * 2);
      return { ...pt, x, y };
    });
    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const zeroY = padY + ((maxVal - 0) / span) * (height - padY * 2);
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`;
    return { coords, linePath, areaPath, zeroY };
  }, [realizedSequence]);

  const activePoint =
    chartTab === 'curve' && curveGeometry && hoverIdx !== null && curveGeometry.coords[hoverIdx]
      ? curveGeometry.coords[hoverIdx]
      : null;

  const isPositive = (activePoint ? activePoint.cumPnl : netPnl) >= 0;
  const lineColor = isPositive ? '#00b386' : '#dc2626';
  const shockPct = capital > 0 ? (shockLoss / capital) * 100 : 0;
  const shockBreached = shockPct >= RISK_POLICY_CAPS.maxShockDrawdownPct;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="tabular-nums">
          <p className="text-xs font-medium text-[#6e6e73]">
            {chartTab === 'curve'
              ? activePoint
                ? `${activePoint.symbol} · ${activePoint.date}`
                : `Cumulative realized growth (${realizedSequence.length} settled trade${realizedSequence.length === 1 ? '' : 's'})`
              : chartTab === 'bars'
                ? 'Individual profit or loss per closed trade'
                : 'Stress Test: impact if the broad NSE market drops 15%'}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <span
              className={cn(
                'text-2xl sm:text-3xl font-bold tracking-[-0.03em]',
                chartTab === 'shock'
                  ? shockBreached
                    ? 'text-[#dc2626]'
                    : 'text-[#00b386]'
                  : isPositive
                    ? 'text-[#00b386]'
                    : 'text-[#dc2626]'
              )}
            >
              {chartTab === 'shock'
                ? `-${formatInr(shockLoss)}`
                : `${(activePoint ? activePoint.cumPnl : netPnl) >= 0 ? '+' : ''}${formatInr(activePoint ? activePoint.cumPnl : netPnl)}`}
            </span>
            <span className="text-xs font-semibold text-[#6e6e73]">
              {chartTab === 'shock'
                ? `-${shockPct.toFixed(2)}% portfolio shock vs 12.0% safety limit`
                : formatSignedPct(capital > 0 ? ((activePoint ? activePoint.cumPnl : netPnl) / capital) * 100 : 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Chart Viewport */}
      <div className="relative h-[210px] w-full flex items-center justify-center">
        {chartTab === 'curve' && (
          curveGeometry ? (
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-full overflow-visible select-none"
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                const idx = Math.round(relX * (curveGeometry.coords.length - 1));
                setHoverIdx(idx);
              }}
              aria-label="Paper portfolio growth curve"
            >
              <defs>
                <linearGradient id="journal-groww-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={lineColor} stopOpacity="0.16" />
                  <stop offset="100%" stopColor={lineColor} stopOpacity="0.0" />
                </linearGradient>
              </defs>

              <line
                x1={padX}
                y1={curveGeometry.zeroY}
                x2={width - padX}
                y2={curveGeometry.zeroY}
                stroke="rgba(0,0,0,0.08)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              <path d={curveGeometry.areaPath} fill="url(#journal-groww-grad)" />
              <path
                d={curveGeometry.linePath}
                fill="none"
                stroke={lineColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {activePoint && (
                <>
                  <line
                    x1={activePoint.x}
                    y1={padY / 2}
                    x2={activePoint.x}
                    y2={height - padY / 2}
                    stroke="rgba(29,29,31,0.18)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <circle cx={activePoint.x} cy={activePoint.y} r="5" fill="#ffffff" stroke={lineColor} strokeWidth="2.5" />
                </>
              )}

              {!activePoint && curveGeometry.coords.length > 0 && (
                <circle
                  cx={curveGeometry.coords[curveGeometry.coords.length - 1].x}
                  cy={curveGeometry.coords[curveGeometry.coords.length - 1].y}
                  r="4"
                  fill={lineColor}
                />
              )}
            </svg>
          ) : (
            <div className="w-full text-center py-8 border-t border-b border-dashed border-black/[0.08]">
              <p className="text-sm font-medium text-[#1d1d1f]">Your growth curve starts after your first closed trade.</p>
              <p className="text-xs text-[#6e6e73] mt-1">Log a trade below or load the 3 starter paper trades to see the curve in action.</p>
            </div>
          )
        )}

        {chartTab === 'bars' && (
          realizedSequence.length > 0 ? (
            <div className="w-full h-full flex items-end justify-around gap-3 pt-6 pb-2 border-b border-black/[0.08] overflow-x-auto">
              {realizedSequence.map((item) => {
                const maxAbs = Math.max(1, ...realizedSequence.map((r) => Math.abs(r.pnl)));
                const barH = Math.max(14, Math.round((Math.abs(item.pnl) / maxAbs) * 125));
                const pos = item.pnl >= 0;
                return (
                  <div key={item.id} className="flex flex-col items-center gap-1.5 min-w-[54px] tabular-nums">
                    <span className={cn('text-[11px] font-semibold', pos ? 'text-[#00b386]' : 'text-[#dc2626]')}>
                      {pos ? '+' : ''}
                      {formatInr(item.pnl)}
                    </span>
                    <div
                      style={{ height: `${barH}px` }}
                      className={cn('w-7 rounded-t-md transition-all', pos ? 'bg-[#00b386]' : 'bg-[#dc2626]')}
                      title={`${item.symbol}: ${item.pnl}`}
                    />
                    <span className="text-[10px] font-semibold text-[#6e6e73] truncate max-w-[60px]">{item.symbol}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="w-full text-center py-8 border-t border-b border-dashed border-black/[0.08]">
              <p className="text-sm font-medium text-[#1d1d1f]">No closed trades to compare yet.</p>
              <p className="text-xs text-[#6e6e73] mt-1">Once you record an exit price, each trade appears here as a clean win/loss bar.</p>
            </div>
          )
        )}

        {chartTab === 'shock' && (
          <div className="w-full space-y-4 py-2 tabular-nums">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-black/[0.07] rounded-xl p-4 bg-[#fafafa]">
              <div>
                <p className="text-[11px] text-[#6e6e73]">Open Paper Exposure</p>
                <p className="text-lg font-bold text-[#1d1d1f] mt-0.5">{formatInr(openExposure)}</p>
                <p className="text-[11px] text-[#86868b]">At risk in live market drops</p>
              </div>
              <div>
                <p className="text-[11px] text-[#6e6e73]">Cash Held Safely</p>
                <p className="text-lg font-bold text-[#00b386] mt-0.5">{formatInr(Math.max(0, capital - openExposure))}</p>
                <p className="text-[11px] text-[#86868b]">Min 20% buffer policy</p>
              </div>
              <div>
                <p className="text-[11px] text-[#6e6e73]">If NIFTY Drops -15%</p>
                <p className={cn('text-lg font-bold mt-0.5', shockBreached ? 'text-[#dc2626]' : 'text-[#1d1d1f]')}>
                  -{formatInr(shockLoss)} ({shockPct.toFixed(2)}%)
                </p>
                <p className="text-[11px] text-[#86868b]">{shockBreached ? 'Exceeds 12% limit' : 'Within 12% limit'}</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#6e6e73]">
              <strong className="text-[#1d1d1f]">Plain meaning:</strong> If the whole Indian market crashes 15% tomorrow, your open paper positions would drop by {formatInr(shockLoss)} ({shockPct.toFixed(2)}% of total capital). Keeping at least 20% in cash prevents wipeout.
            </p>
          </div>
        )}
      </div>

      {/* Groww-Style Horizon Switcher */}
      <div className="flex items-center justify-center pt-1">
        <div className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#f8f9fa] p-1">
          {[
            { id: 'curve', label: 'Growth Curve' },
            { id: 'bars', label: 'Per-Trade P&L' },
            { id: 'shock', label: '-15% Shock Test' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setChartTab(tab.id)}
              className={cn(
                'px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                chartTab === tab.id
                  ? 'bg-white text-[#1d1d1f] border border-black/[0.08] shadow-2xs'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f] border border-transparent'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function TradeMiniSparkline({ trade }) {
  const isPos = Number(trade.pnl || 0) >= 0;
  const isClosed = trade.exit_price !== null && trade.exit_price !== undefined;
  const stroke = isClosed ? (isPos ? '#00b386' : '#dc2626') : '#0071e3';
  const points = isClosed
    ? isPos
      ? '2,22 14,19 26,20 38,12 50,14 62,5'
      : '2,6 14,9 26,8 38,16 50,15 62,22'
    : trade.side === 'LONG'
      ? '2,18 18,16 34,13 50,14 62,9'
      : '2,9 18,11 34,14 50,13 62,18';

  return (
    <svg width="64" height="26" viewBox="0 0 64 26" className="shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function StopTargetRangeBar({ trade }) {
  const entry = Number(trade.entry_price || 0);
  const stop = Number(trade.stop_loss || 0);
  const target = trade.target_price ? Number(trade.target_price) : null;
  const current = trade.exit_price !== null && trade.exit_price !== undefined ? Number(trade.exit_price) : entry;

  if (!stop || !target || Math.abs(target - stop) < 0.01) {
    return (
      <div className="text-[11px] text-[#6e6e73] tabular-nums">
        Stop {formatInr(stop)}
      </div>
    );
  }

  const low = Math.min(stop, target);
  const high = Math.max(stop, target);
  const pct = Math.min(100, Math.max(0, ((current - low) / (high - low)) * 100));
  const stopIsLeft = stop < target;

  return (
    <div className="w-full max-w-[170px] space-y-1 tabular-nums">
      <div className="flex items-center justify-between text-[10px] text-[#86868b]">
        <span>{stopIsLeft ? `S ${formatInr(stop)}` : `T ${formatInr(target)}`}</span>
        <span>{stopIsLeft ? `T ${formatInr(target)}` : `S ${formatInr(stop)}`}</span>
      </div>
      <div className="relative h-1.5 w-full rounded-full bg-[#e5e7eb]">
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[#1d1d1f] border-2 border-white shadow-2xs"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function JournalTradeRow({ trade, compact, onClick, onDelete, onSendToCalculator, onRunAiAudit }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const pnlVal = Number(trade.pnl || 0);
  const isPos = pnlVal >= 0;
  const hasExit = trade.exit_price !== null && trade.exit_price !== undefined;
  const isOpenPending = !hasExit && pnlVal === 0;
  const savedStamp = formatSavedDateTime(trade.created_at, trade.session_date);
  const statusMeta = STATUS_META[trade.status] || { label: trade.status, cls: 'text-[#6e6e73]' };
  const isLong = trade.side === 'LONG';

  const handleConfirmDelete = async (e) => {
    e.stopPropagation();
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(trade.id);
      toast.success(`${trade.symbol} removed from journal.`);
    } catch (err) {
      toast.error(err.message || 'Could not delete trade.');
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <div
      onClick={() => onClick(trade)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(trade);
        }
      }}
      className={cn(
        'group w-full grid grid-cols-1 lg:grid-cols-12 lg:items-center gap-3 text-left px-5 hover:bg-[#fafafa] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00b386]/40',
        compact ? 'py-3' : 'py-4'
      )}
    >
      {/* 1. Stock Emblem + Name + Setup */}
      <div className="lg:col-span-4 flex items-center gap-3 min-w-0">
        <CompanyLogoBadge symbol={trade.symbol} side={trade.side} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-bold text-[#1d1d1f] truncate">{trade.symbol}</span>
            <span className={cn('text-[11px] font-semibold uppercase', isLong ? 'text-[#00b386]' : 'text-[#dc2626]')}>
              {isLong ? 'Buy' : 'Sell'}
            </span>
            <span className="text-[#d1d5db]" aria-hidden="true">·</span>
            <span className={cn('text-[11px] font-medium', statusMeta.cls)}>{statusMeta.label}</span>
          </div>
          <p className="text-xs text-[#6e6e73] truncate mt-0.5 tabular-nums">
            {trade.setup} · {trade.quantity} qty · {savedStamp}
          </p>
        </div>
      </div>

      {/* 2. Mini Curve + Entry/Exit */}
      <div className="lg:col-span-3 flex items-center gap-3 tabular-nums">
        <div className="hidden sm:block">
          <TradeMiniSparkline trade={trade} />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1d1d1f] truncate">
            {formatInr(trade.entry_price)}
            {hasExit ? ` → ${formatInr(trade.exit_price)}` : ' (Open)'}
          </p>
          <p className="text-[11px] text-[#86868b] truncate">
            Value {formatInr(Number(trade.entry_price || 0) * Number(trade.quantity || 0))}
          </p>
        </div>
      </div>

      {/* 3. Stop / Target Range Bar */}
      <div className="lg:col-span-2 hidden sm:flex items-center">
        <StopTargetRangeBar trade={trade} />
      </div>

      {/* 4. Outcome P&L */}
      <div className="lg:col-span-1 flex lg:block items-center justify-between lg:text-right tabular-nums">
        {isOpenPending ? (
          <>
            <p className="text-xs font-semibold text-[#0071e3]">Open</p>
            <p className="text-[11px] text-[#86868b]">Paper</p>
          </>
        ) : (
          <>
            <p className={cn('text-sm font-bold', isPos ? 'text-[#00b386]' : 'text-[#dc2626]')}>
              {pnlVal >= 0 ? '+' : ''}
              {formatInr(pnlVal)}
            </p>
            <p className="text-[11px] text-[#86868b]">{formatSignedPct(trade.pnl_pct)}</p>
          </>
        )}
      </div>

      {/* 5. Clean Action Controls */}
      <div
        className="lg:col-span-2 flex items-center justify-end gap-1.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {confirmingDelete ? (
          <div className="inline-flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="font-semibold text-[#dc2626] hover:text-[#b91c1c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap px-1.5 py-1"
            >
              <Check className="w-3.5 h-3.5" />
              Delete
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmingDelete(false)}
              className="text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer px-1.5 py-1"
            >
              Cancel
            </button>
          </div>
        ) : (
          <>
            {onSendToCalculator && (
              <button
                type="button"
                onClick={() => onSendToCalculator(trade)}
                aria-label={`Size ${trade.symbol} in calculator`}
                title="Load into Position Calculator"
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6e6e73] hover:text-[#00b386] hover:bg-[#ecfdf5] transition-colors cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
              </button>
            )}
            {onRunAiAudit && (
              <button
                type="button"
                onClick={() => onRunAiAudit(trade)}
                aria-label={`Run AI audit on ${trade.symbol}`}
                title="Run AI Research Audit"
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6e6e73] hover:text-[#0071e3] hover:bg-[#eff6ff] transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onClick(trade)}
              aria-label={`Edit ${trade.symbol}`}
              title="Edit trade"
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-[#f3f4f6] transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            {onDelete && (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                aria-label={`Delete ${trade.symbol}`}
                title="Delete trade"
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#86868b] hover:text-[#dc2626] hover:bg-[#fef2f2] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function PositionSizeCalculator({
  trades,
  capital,
  onCapitalChange,
  openExposure,
  onCreateTrade,
  loadedTradeRequest,
}) {
  const savedDefaults = useMemo(() => loadSavedCalcDefaults(), []);
  const [riskPct, setRiskPct] = useState(savedDefaults.riskPct);
  const [selectedSeedId, setSelectedSeedId] = useState('');
  const [side, setSide] = useState('LONG');
  const [symbol, setSymbol] = useState('RELIANCE');
  const [setup, setSetup] = useState('ORB Breakout');
  const [entryPrice, setEntryPrice] = useState('1324.90');
  const [stopLoss, setStopLoss] = useState('1298.00');
  const [targetPrice, setTargetPrice] = useState('1378.00');
  const [capAt20Pct, setCapAt20Pct] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loadedTradeRequest?.trade) return;
    const t = loadedTradeRequest.trade;
    setSelectedSeedId(t.id || '');
    setSide(t.side || 'LONG');
    setSymbol(t.symbol || 'RELIANCE');
    setSetup(JOURNAL_SETUPS.includes(t.setup) ? t.setup : 'ORB Breakout');
    setEntryPrice(t.entry_price ? String(t.entry_price) : '');
    setStopLoss(t.stop_loss ? String(t.stop_loss) : '');
    setTargetPrice(t.target_price ? String(t.target_price) : '');
    setCapAt20Pct(false);
  }, [loadedTradeRequest]);

  const handleLoadFromSelect = (tradeId) => {
    setSelectedSeedId(tradeId);
    const match = trades.find((t) => t.id === tradeId);
    if (!match) return;
    setSide(match.side || 'LONG');
    setSymbol(match.symbol || 'RELIANCE');
    setSetup(JOURNAL_SETUPS.includes(match.setup) ? match.setup : 'ORB Breakout');
    setEntryPrice(match.entry_price ? String(match.entry_price) : '');
    setStopLoss(match.stop_loss ? String(match.stop_loss) : '');
    setTargetPrice(match.target_price ? String(match.target_price) : '');
    setCapAt20Pct(false);
    toast.info(`Loaded ${match.symbol} values into Position Calculator.`);
  };

  const handleSaveDefaults = () => {
    try {
      window.localStorage.setItem(
        RISK_CALC_STORAGE_KEY,
        JSON.stringify({ capital: Number(capital) || 1000000, riskPct: Number(riskPct) || 1 })
      );
      toast.success('Saved default capital and risk percentage.');
    } catch {
      toast.error('Could not save defaults locally.');
    }
  };

  const handleReset = () => {
    const def = loadSavedCalcDefaults();
    onCapitalChange(def.capital);
    setRiskPct(def.riskPct);
    setSelectedSeedId('');
    setSide('LONG');
    setSymbol('RELIANCE');
    setSetup('ORB Breakout');
    setEntryPrice('1324.90');
    setStopLoss('1298.00');
    setTargetPrice('1378.00');
    setCapAt20Pct(false);
  };

  const calc = useMemo(() => {
    const capNum = Number(capital);
    const riskNum = Number(riskPct);
    const entryNum = Number(entryPrice);
    const stopNum = Number(stopLoss);
    const targetNum = targetPrice.trim() ? Number(targetPrice) : null;

    const validBase =
      Number.isFinite(capNum) && capNum > 0 &&
      Number.isFinite(riskNum) && riskNum > 0 && riskNum <= 25 &&
      Number.isFinite(entryNum) && entryNum > 0 &&
      Number.isFinite(stopNum) && stopNum > 0;

    if (!validBase) {
      return { valid: false, error: 'Enter positive capital, risk %, entry price, and stop-loss.' };
    }
    if (Math.abs(entryNum - stopNum) < 0.01) {
      return { valid: false, error: 'Stop-loss price cannot equal entry price.' };
    }
    if (side === 'LONG' && stopNum >= entryNum) {
      return { valid: false, error: 'For a Buy (LONG) trade, stop-loss must be below entry price.' };
    }
    if (side === 'SHORT' && stopNum <= entryNum) {
      return { valid: false, error: 'For a Sell (SHORT) trade, stop-loss must be above entry price.' };
    }

    const riskBudget = capNum * (riskNum / 100);
    const riskPerShare = Math.abs(entryNum - stopNum);
    const rawQty = Math.floor(riskBudget / riskPerShare);
    const max20Qty = Math.floor((capNum * (RISK_POLICY_CAPS.singleStockPct / 100)) / entryNum);
    const finalQty = capAt20Pct ? Math.min(rawQty, max20Qty) : rawQty;

    const positionValue = finalQty * entryNum;
    const positionWeightPct = (positionValue / capNum) * 100;
    const potentialLoss = finalQty * riskPerShare;
    const rewardPerShare = targetNum && Number.isFinite(targetNum) && targetNum > 0 ? Math.abs(targetNum - entryNum) : null;
    const potentialReward = rewardPerShare !== null ? finalQty * rewardPerShare : null;
    const rrRatio = rewardPerShare !== null && riskPerShare > 0 ? rewardPerShare / riskPerShare : null;
    const breakEvenWinRate = rrRatio ? Math.round((1 / (1 + rrRatio)) * 100) : null;

    const exceedsSingleCap = positionWeightPct > RISK_POLICY_CAPS.singleStockPct;
    const totalProjectedExposurePct = ((openExposure + positionValue) / capNum) * 100;
    const exceedsTotalCap = totalProjectedExposurePct > RISK_POLICY_CAPS.totalInvestedPct;

    return {
      valid: true,
      capNum,
      riskBudget,
      riskPerShare,
      rawQty,
      max20Qty,
      finalQty,
      positionValue,
      positionWeightPct,
      potentialLoss,
      potentialReward,
      rrRatio,
      breakEvenWinRate,
      exceedsSingleCap,
      totalProjectedExposurePct,
      exceedsTotalCap,
      stopDistancePct: (riskPerShare / entryNum) * 100,
    };
  }, [capital, riskPct, entryPrice, stopLoss, targetPrice, side, capAt20Pct, openExposure]);

  const handleLogSizedTrade = async () => {
    if (!onCreateTrade || !calc.valid || calc.finalQty <= 0) return;

    const payload = {
      symbol: symbol.trim().toUpperCase(),
      side,
      setup,
      quantity: calc.finalQty,
      entry_price: Number(entryPrice),
      stop_loss: Number(stopLoss),
      target_price: targetPrice.trim() ? Number(targetPrice) : null,
      exit_price: null,
      status: 'OPEN',
      session_date: new Date().toISOString().slice(0, 10),
      notes: `Sized at ${riskPct}% risk (${formatInr(calc.potentialLoss)} max loss) · ${calc.positionWeightPct.toFixed(1)}% of paper capital.`,
    };

    const validation = validateTradeFields(payload);
    if (!validation.valid) {
      toast.error(Object.values(validation.errors)[0]);
      return;
    }

    setSubmitting(true);
    try {
      await onCreateTrade(payload);
      toast.success(`Logged ${payload.symbol} (${payload.quantity} paper shares) to journal.`);
    } catch (err) {
      toast.error(err.message || 'Could not log sized paper trade.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="position-calculator"
      aria-labelledby="position-calc-title"
      className="rounded-2xl bg-white border border-black/[0.07] p-6 sm:p-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/[0.06] pb-5">
        <div>
          <p className="text-xs font-semibold text-[#00b386] uppercase tracking-wider">
            Paper Position Sizer &amp; Risk Check
          </p>
          <h2 id="position-calc-title" className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-[#1d1d1f] mt-1">
            How many shares should I buy?
          </h2>
          <p className="text-xs text-[#6e6e73] mt-1">
            Enter how much you are willing to lose if wrong—we compute safe share quantity and check 20% single-stock and 80% portfolio caps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {trades.length > 0 && (
            <Select
              aria-label="Load from journal"
              value={selectedSeedId}
              onChange={(e) => handleLoadFromSelect(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="">Load from journal…</option>
              {trades.slice(0, 15).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.symbol} · {t.side} · ₹{t.entry_price}
                </option>
              ))}
            </Select>
          )}
          <button
            type="button"
            onClick={handleSaveDefaults}
            className="h-9 px-3 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] transition-colors cursor-pointer"
          >
            Save defaults
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset calculator"
            className="h-9 px-3 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Clean Form Inputs */}
        <div className="lg:col-span-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 tabular-nums">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Paper Capital (₹)</label>
              <Input
                type="number"
                min="1000"
                step="1000"
                inputMode="numeric"
                value={capital}
                onChange={(e) => {
                  onCapitalChange(e.target.value);
                  setCapAt20Pct(false);
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Max Risk per Trade (%)</label>
              <div className="flex items-center gap-1.5">
                {['0.5', '1', '1.5', '2'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setRiskPct(preset);
                      setCapAt20Pct(false);
                    }}
                    className={cn(
                      'h-10 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer',
                      riskPct === preset
                        ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                        : 'bg-[#f8f9fa] text-[#6e6e73] border-black/[0.07] hover:text-[#1d1d1f]'
                    )}
                  >
                    {preset}%
                  </button>
                ))}
                <Input
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.1"
                  inputMode="decimal"
                  aria-label="Custom risk percent"
                  value={riskPct}
                  onChange={(e) => {
                    setRiskPct(e.target.value);
                    setCapAt20Pct(false);
                  }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Direction</label>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-black/[0.08] bg-[#f8f9fa] p-1">
                <button
                  type="button"
                  onClick={() => setSide('LONG')}
                  className={cn(
                    'h-8 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                    side === 'LONG' ? 'bg-white text-[#00b386] shadow-2xs' : 'text-[#6e6e73]'
                  )}
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SHORT')}
                  className={cn(
                    'h-8 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                    side === 'SHORT' ? 'bg-white text-[#dc2626] shadow-2xs' : 'text-[#6e6e73]'
                  )}
                >
                  Sell
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol</label>
              <SymbolSearchInput value={symbol} onChange={setSymbol} />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Setup Strategy</label>
              <Select value={setup} onChange={(e) => setSetup(e.target.value)} className="w-full">
                {JOURNAL_SETUPS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 tabular-nums">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Entry Price (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                value={entryPrice}
                onChange={(e) => {
                  setEntryPrice(e.target.value);
                  setCapAt20Pct(false);
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">
                Safety Stop (₹) {calc.valid && <span className="text-[#86868b]">(-{calc.stopDistancePct.toFixed(1)}%)</span>}
              </label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                value={stopLoss}
                onChange={(e) => {
                  setStopLoss(e.target.value);
                  setCapAt20Pct(false);
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target Price (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                placeholder="Optional"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Right: Highlighted Output + Policy Guard + Log Action */}
        <div className="lg:col-span-6 space-y-5">
          {!calc.valid ? (
            <div className="rounded-xl border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-xs text-[#b91c1c] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{calc.error}</span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-3 tabular-nums">
                <div>
                  <span className="text-xs font-medium text-[#6e6e73] block">Recommended Paper Quantity</span>
                  <span className="text-4xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1d1d1f]">
                    {calc.finalQty} <span className="text-lg font-semibold text-[#6e6e73]">shares</span>
                  </span>
                </div>
                {calc.exceedsSingleCap && !capAt20Pct && calc.max20Qty > 0 && (
                  <button
                    type="button"
                    onClick={() => setCapAt20Pct(true)}
                    className="h-9 px-3.5 rounded-xl border border-[#d97706]/40 bg-[#fffbeb] hover:bg-[#fef3c7] text-xs font-semibold text-[#b45309] cursor-pointer transition-colors"
                  >
                    Cap at 20% rule ({calc.max20Qty} sh)
                  </button>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[#6e6e73]">
                <strong className="text-[#1d1d1f]">Plain meaning:</strong> Buying {calc.finalQty} shares of {symbol || 'this stock'} keeps your maximum loss at{' '}
                <strong className="text-[#dc2626]">{formatInr(calc.potentialLoss)}</strong> if your safety stop triggers.
              </p>

              {/* 4-cell hairline summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-black/[0.07] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] tabular-nums">
                <div className="p-3.5">
                  <span className="text-[11px] text-[#6e6e73] block">Max Loss at Stop</span>
                  <span className="text-sm font-bold text-[#dc2626] mt-0.5 block">-{formatInr(calc.potentialLoss)}</span>
                </div>
                <div className="p-3.5">
                  <span className="text-[11px] text-[#6e6e73] block">Capital Used</span>
                  <span className={cn('text-sm font-bold mt-0.5 block', calc.exceedsSingleCap ? 'text-[#d97706]' : 'text-[#1d1d1f]')}>
                    {formatInr(calc.positionValue)}
                  </span>
                  <span className="text-[10px] text-[#86868b]">{calc.positionWeightPct.toFixed(1)}% of cap</span>
                </div>
                <div className="p-3.5">
                  <span className="text-[11px] text-[#6e6e73] block">Target Profit</span>
                  <span className="text-sm font-bold text-[#00b386] mt-0.5 block">
                    {calc.potentialReward !== null ? `+${formatInr(calc.potentialReward)}` : '—'}
                  </span>
                </div>
                <div className="p-3.5">
                  <span className="text-[11px] text-[#6e6e73] block">Reward / Risk</span>
                  <span className="text-sm font-bold text-[#1d1d1f] mt-0.5 block">
                    {calc.rrRatio !== null ? `1 : ${calc.rrRatio.toFixed(2)}` : '—'}
                  </span>
                  {calc.breakEvenWinRate !== null && (
                    <span className="text-[10px] text-[#86868b]">Needs {calc.breakEvenWinRate}% win</span>
                  )}
                </div>
              </div>

              {(calc.exceedsSingleCap || calc.exceedsTotalCap) && (
                <div className="rounded-xl border border-[#fcd34d] bg-[#fffbeb] px-4 py-3 text-xs text-[#92400e] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
                  <span>
                    {calc.exceedsSingleCap
                      ? `Single-stock exposure (${calc.positionWeightPct.toFixed(1)}%) exceeds the 20% portfolio limit. Consider widening your stop slightly or clicking "Cap at 20% rule".`
                      : `Total open exposure (${calc.totalProjectedExposurePct.toFixed(1)}%) would leave less than the required 20% cash reserve.`}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-[#86868b]">
                  Paper trading only · No real money or broker connection
                </span>
                <button
                  type="button"
                  disabled={submitting || calc.finalQty <= 0 || !onCreateTrade}
                  onClick={handleLogSizedTrade}
                  className="h-11 px-6 rounded-xl bg-[#00b386] hover:bg-[#009c75] disabled:opacity-45 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? 'Saving paper trade…' : `Log paper trade (${calc.finalQty} qty)`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function JournalView({
  trades,
  compactRows,
  onSelectTrade,
  onCreateTrade,
  onDeleteTrade,
  onCreateBatch,
  onRunAiAudit,
  onOpenLogModal,
  onOpenImportModal,
}) {
  const savedCalcDefaults = useMemo(() => loadSavedCalcDefaults(), []);
  const [capitalInput, setCapitalInput] = useState(savedCalcDefaults.capital);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [setupFilter, setSetupFilter] = useState('ALL');
  const [sideFilter, setSideFilter] = useState('ALL');
  const [exportingFmt, setExportingFmt] = useState('');
  const [seedingSample, setSeedingSample] = useState(false);
  const [calcSeedReq, setCalcSeedReq] = useState(null);

  const paperCapital = Math.max(1000, Number(capitalInput) || 1000000);
  const autopsySignature = `${trades.length}_${trades[0]?.id || ''}_${trades[0]?.status || ''}_${trades[0]?.pnl ?? ''}`;
  const { data: autopsyData } = useQuery({
    queryKey: ['pulse-autopsy', autopsySignature],
    queryFn: () => pulseApi.getTradeAutopsy(),
    staleTime: 20_000,
    retry: false,
  });
  const autopsy = autopsyData?.autopsy || null;

  const journalMetrics = useMemo(() => {
    const netPnl = trades.reduce((acc, t) => acc + Number(t.pnl || 0), 0);
    const netPnlPct = paperCapital > 0 ? (netPnl / paperCapital) * 100 : 0;

    const settled = trades.filter(
      (t) => t.status === 'CLOSED' || (t.exit_price !== null && t.exit_price !== undefined)
    );
    const wins = settled.filter((t) => Number(t.pnl || 0) > 0);
    const losses = settled.filter((t) => Number(t.pnl || 0) < 0);
    const winRate = settled.length > 0 ? Math.round((wins.length / settled.length) * 100) : 0;
    const grossProfit = wins.reduce((s, t) => s + Number(t.pnl || 0), 0);
    const grossLossAbs = Math.abs(losses.reduce((s, t) => s + Number(t.pnl || 0), 0));
    const profitFactor =
      grossLossAbs > 0 ? grossProfit / grossLossAbs : grossProfit > 0 ? null : 0;

    const rrSamples = trades
      .map((t) => {
        const entry = Number(t.entry_price || 0);
        const stop = Number(t.stop_loss || 0);
        const target = t.target_price ? Number(t.target_price) : null;
        const risk = Math.abs(entry - stop);
        const reward = target ? Math.abs(target - entry) : null;
        return risk > 0 && reward ? reward / risk : null;
      })
      .filter((n) => n !== null);
    const avgRR =
      rrSamples.length > 0
        ? rrSamples.reduce((s, v) => s + v, 0) / rrSamples.length
        : null;

    const openTrades = trades.filter((t) => t.status === 'OPEN');
    const openExposure = openTrades.reduce(
      (s, t) => s + Number(t.entry_price || 0) * Number(t.quantity || 0),
      0
    );
    const openWeightPct = paperCapital > 0 ? (openExposure / paperCapital) * 100 : 0;
    const cashPct = Math.max(0, 100 - openWeightPct);

    const perStockExposure = new Map();
    for (const t of openTrades) {
      const sym = String(t.symbol || '').toUpperCase();
      perStockExposure.set(
        sym,
        (perStockExposure.get(sym) || 0) + Number(t.entry_price || 0) * Number(t.quantity || 0)
      );
    }
    let largestStockSymbol = '';
    let largestStockExposure = 0;
    perStockExposure.forEach((val, sym) => {
      if (val > largestStockExposure) {
        largestStockExposure = val;
        largestStockSymbol = sym;
      }
    });
    const largestStockWeightPct = paperCapital > 0 ? (largestStockExposure / paperCapital) * 100 : 0;

    const openRiskAtStop = openTrades.reduce(
      (s, t) =>
        s + Math.abs(Number(t.entry_price || 0) - Number(t.stop_loss || 0)) * Number(t.quantity || 0),
      0
    );
    const shockLoss = openExposure * RISK_POLICY_CAPS.shockDropRatio;
    const shockDrawdownPct = paperCapital > 0 ? (shockLoss / paperCapital) * 100 : 0;

    const hasAlert =
      largestStockWeightPct > RISK_POLICY_CAPS.singleStockPct ||
      openWeightPct > RISK_POLICY_CAPS.totalInvestedPct ||
      shockDrawdownPct >= RISK_POLICY_CAPS.maxShockDrawdownPct;

    return {
      netPnl,
      netPnlPct,
      settledCount: settled.length,
      openCount: openTrades.length,
      winRate,
      winCount: wins.length,
      profitFactor,
      avgRR,
      openExposure,
      openWeightPct,
      cashPct,
      largestStockSymbol,
      largestStockWeightPct,
      openRiskAtStop,
      shockLoss,
      shockDrawdownPct,
      hasAlert,
    };
  }, [trades, paperCapital]);

  const uniqueSetups = useMemo(
    () => Array.from(new Set(trades.map((t) => t.setup).filter(Boolean))),
    [trades]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return trades.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (setupFilter !== 'ALL' && t.setup !== setupFilter) return false;
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (!q) return true;
      return (
        t.symbol.toLowerCase().includes(q) ||
        (t.company_name || '').toLowerCase().includes(q) ||
        (t.setup || '').toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q)
      );
    });
  }, [trades, query, statusFilter, setupFilter, sideFilter]);

  const handleExport = async (fmt) => {
    setExportingFmt(fmt);
    try {
      await triggerJournalDownload(fmt);
      toast.success(`Downloaded ${fmt.toUpperCase()} journal backup.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExportingFmt('');
    }
  };

  const handleLoadStarterTrades = async () => {
    if (!onCreateBatch) return;
    setSeedingSample(true);
    try {
      await onCreateBatch(STARTER_SAMPLE_TRADES);
      toast.success('Loaded 3 sample NSE paper trades.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSeedingSample(false);
    }
  };

  const handleSendToCalculator = (trade) => {
    setCalcSeedReq({ trade, ts: Date.now() });
    document.getElementById('position-calculator')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast.info(`Loaded ${trade.symbol} into Position Sizer below.`);
  };

  return (
    <div className="space-y-8">
      {/* 1. Calm Screener-Grade Page Header */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6e6e73]">
            Paper trading only · No real money or brokerage orders · Checked against loss &amp; shock rules
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#1d1d1f] mt-1">
            Paper Trade Journal
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(exportingFmt)}
            onClick={() => handleExport('csv')}
            className="h-9 px-3.5 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={Boolean(exportingFmt)}
            onClick={() => handleExport('json')}
            className="h-9 px-3.5 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="h-9 px-3.5 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileUp className="w-3.5 h-3.5" />
            Import
          </button>
          <button
            type="button"
            onClick={onOpenLogModal}
            className="h-9 px-4 rounded-xl bg-[#00b386] hover:bg-[#009c75] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Log paper trade
          </button>
        </div>
      </header>

      {/* 2. Single Hairline 4-Column Highlight Strip (Zero Slop Cardboard Boxes) */}
      <section
        aria-label="Paper portfolio summary"
        className="rounded-2xl bg-white border border-black/[0.07] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] tabular-nums"
      >
        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-[#6e6e73]">Net Paper P&amp;L</span>
          <p
            className={cn(
              'mt-1.5 text-3xl sm:text-[32px] font-bold tracking-[-0.03em] leading-none',
              journalMetrics.netPnl >= 0 ? 'text-[#00b386]' : 'text-[#dc2626]'
            )}
          >
            {journalMetrics.netPnl >= 0 ? '+' : ''}
            {formatInr(journalMetrics.netPnl)}
          </p>
          <p className="mt-2 text-xs text-[#6e6e73]">
            {formatSignedPct(journalMetrics.netPnlPct)} return · {journalMetrics.settledCount} closed · {journalMetrics.openCount} open
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-[#6e6e73]">Win Rate &amp; Profit Ratio</span>
          <p className="mt-1.5 text-3xl sm:text-[32px] font-bold tracking-[-0.03em] leading-none text-[#1d1d1f]">
            {journalMetrics.winRate}%
          </p>
          <p className="mt-2 text-xs text-[#6e6e73]">
            {journalMetrics.profitFactor === null
              ? 'All settled trades profitable'
              : journalMetrics.settledCount === 0
                ? 'Log and close a trade to score'
                : `Profit factor ${journalMetrics.profitFactor.toFixed(2)}x (${journalMetrics.winCount}/${journalMetrics.settledCount} wins)`}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-[#6e6e73]">Planned Reward-to-Risk</span>
          <p className="mt-1.5 text-3xl sm:text-[32px] font-bold tracking-[-0.03em] leading-none text-[#1d1d1f]">
            {journalMetrics.avgRR !== null ? `1 : ${journalMetrics.avgRR.toFixed(2)}` : '—'}
          </p>
          <p className="mt-2 text-xs text-[#6e6e73]">
            {journalMetrics.avgRR !== null
              ? 'Target upside compared to your safety stop'
              : 'Add targets to measure payoff vs risk'}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-[#6e6e73]">Portfolio Risk Guard</span>
          <p
            className={cn(
              'mt-1.5 text-3xl sm:text-[32px] font-bold tracking-[-0.03em] leading-none flex items-center gap-2',
              journalMetrics.hasAlert ? 'text-[#d97706]' : 'text-[#00b386]'
            )}
          >
            {journalMetrics.hasAlert ? 'Limit Alert' : 'Safe'}
          </p>
          <p className="mt-2 text-xs text-[#6e6e73]">
            {journalMetrics.openWeightPct.toFixed(1)}% deployed · {journalMetrics.cashPct.toFixed(1)}% cash reserve
          </p>
        </div>
      </section>

      {/* 3. Groww Interactive Chart + Portfolio Guardrails */}
      <section className="rounded-2xl bg-white border border-black/[0.07] p-6 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8">
          <GrowwJournalChart
            trades={trades}
            netPnl={journalMetrics.netPnl}
            capital={paperCapital}
            openExposure={journalMetrics.openExposure}
            shockLoss={journalMetrics.shockLoss}
          />
        </div>

        <div className="lg:col-span-4 lg:border-l lg:border-black/[0.06] lg:pl-7 space-y-5 tabular-nums">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73]">
              Live Portfolio Rules
            </p>
            <h2 className="text-base font-bold text-[#1d1d1f] mt-1">
              Risk Limits &amp; -15% Shock Check
            </h2>
            <p className="text-xs text-[#6e6e73] mt-0.5 leading-relaxed">
              Keeps single-stock bets, total exposure, and market-crash losses within safe bounds.
            </p>
          </div>

          <div className="space-y-4">
            {/* Cap 1: Single Stock <= 20% */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[#424245] font-medium">
                  Largest Stock {journalMetrics.largestStockSymbol ? `(${journalMetrics.largestStockSymbol})` : ''}
                </span>
                <span className={cn('font-semibold', journalMetrics.largestStockWeightPct > 20 ? 'text-[#dc2626]' : 'text-[#1d1d1f]')}>
                  {journalMetrics.largestStockWeightPct.toFixed(1)}% / 20% max
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#e5e7eb] overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all', journalMetrics.largestStockWeightPct > 20 ? 'bg-[#dc2626]' : 'bg-[#00b386]')}
                  style={{ width: `${Math.min(100, (journalMetrics.largestStockWeightPct / 20) * 100)}%` }}
                />
              </div>
            </div>

            {/* Cap 2: Total Invested <= 80% */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[#424245] font-medium">Open Capital Used</span>
                <span className={cn('font-semibold', journalMetrics.openWeightPct > 80 ? 'text-[#dc2626]' : 'text-[#1d1d1f]')}>
                  {journalMetrics.openWeightPct.toFixed(1)}% / 80% max
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#e5e7eb] overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all', journalMetrics.openWeightPct > 80 ? 'bg-[#dc2626]' : 'bg-[#0071e3]')}
                  style={{ width: `${Math.min(100, (journalMetrics.openWeightPct / 80) * 100)}%` }}
                />
              </div>
            </div>

            {/* Cap 3: -15% Broad Shock <= 12% drawdown */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[#424245] font-medium">-15% Market Shock Loss</span>
                <span className={cn('font-semibold', journalMetrics.shockDrawdownPct >= 12 ? 'text-[#dc2626]' : 'text-[#1d1d1f]')}>
                  {journalMetrics.shockDrawdownPct.toFixed(2)}% / 12% max
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#e5e7eb] overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all', journalMetrics.shockDrawdownPct >= 12 ? 'bg-[#dc2626]' : 'bg-[#00b386]')}
                  style={{ width: `${Math.min(100, (journalMetrics.shockDrawdownPct / 12) * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-black/[0.06] flex items-start gap-2.5 text-xs text-[#424245]">
            <ShieldCheck className={cn('w-4 h-4 shrink-0 mt-0.5', journalMetrics.hasAlert ? 'text-[#d97706]' : 'text-[#00b386]')} />
            <span>
              {journalMetrics.openCount === 0
                ? '100% paper cash right now. No open risk on the table.'
                : journalMetrics.hasAlert
                  ? 'One of your open positions exceeds recommended weight or drawdown caps. Review sizing below.'
                  : `Open stop-loss risk is capped at ${formatInr(journalMetrics.openRiskAtStop)} with ${journalMetrics.cashPct.toFixed(1)}% held safely in cash.`}
            </span>
          </div>
        </div>
      </section>

      {/* 3.5 Post-Market Mistake Autopsy & Indian Statutory Charges */}
      {autopsy && (
        <section
          aria-label="Post-market mistake autopsy"
          className="rounded-2xl bg-white border border-black/[0.07] p-6 sm:p-7 space-y-5 tabular-nums"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73]">
                Post-Market Mistake Autopsy · Indian Statutory Net P&amp;L
              </p>
              <h2 className="text-lg font-bold tracking-[-0.02em] text-[#1d1d1f] mt-1">
                Discipline Score: {autopsy.disciplineScore}/100
                {autopsy.settledTrades > 0
                  ? autopsy.leaks?.length > 0
                    ? ` · ${autopsy.leaks.length} habit leak${autopsy.leaks.length === 1 ? '' : 's'} detected`
                    : ' · Clean discipline across closed trades'
                  : ' · Close or import trades to unlock behavioral audit'}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await triggerTaxReportDownload();
                    toast.success('Downloaded CA-ready ITR-3 Speculative Turnover & Charges CSV.');
                  } catch (err) {
                    toast.error(err.message);
                  }
                }}
                className="h-9 px-3 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                CA Tax CSV
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await downloadDisciplineScorecardPng(autopsy);
                    const text = buildScorecardShareText(autopsy);
                    if (navigator.clipboard?.writeText && text) {
                      navigator.clipboard.writeText(text).catch(() => {});
                    }
                    toast.success('Downloaded Verified Discipline Scorecard PNG (summary copied).');
                  } catch (err) {
                    toast.error(err.message);
                  }
                }}
                className="h-9 px-3 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                Scorecard PNG
              </button>
              {onRunAiAudit && (
                <button
                  type="button"
                  onClick={() => {
                    const leakTarget =
                      trades.find((t) => t.status === 'CLOSED' && Number(t.pnl || 0) < 0) ||
                      trades.find((t) => t.status === 'CLOSED') ||
                      trades[0];
                    onRunAiAudit({
                      symbol: leakTarget?.symbol || 'RELIANCE',
                      side: leakTarget?.side || 'LONG',
                      setup: leakTarget?.setup || 'Mean Reversion',
                      entry_price: leakTarget?.entry_price || 1312,
                      stop_loss: leakTarget?.stop_loss || 1300,
                      target_price: leakTarget?.target_price || 1332,
                      notes: autopsy.coachPromptNotes,
                    });
                  }}
                  className="h-9 px-4 rounded-xl bg-[#1d1d1f] hover:bg-[#323236] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00b386]" />
                  Audit Leak with AI Coach
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#f5f5f7] p-3.5">
              <span className="text-[11px] font-medium text-[#6e6e73]">Gross P&amp;L</span>
              <p
                className={cn(
                  'mt-1 text-lg font-bold',
                  autopsy.grossPnlInr >= 0 ? 'text-[#00b386]' : 'text-[#dc2626]'
                )}
              >
                {autopsy.grossPnlInr >= 0 ? '+' : ''}
                {formatInr(autopsy.grossPnlInr)}
              </p>
            </div>
            <div className="rounded-xl bg-[#f5f5f7] p-3.5">
              <span className="text-[11px] font-medium text-[#6e6e73]">Est. NSE Charges &amp; STT</span>
              <p className="mt-1 text-lg font-bold text-[#d97706]">-{formatInr(autopsy.totalChargesInr)}</p>
            </div>
            <div className="rounded-xl bg-[#f5f5f7] p-3.5">
              <span className="text-[11px] font-medium text-[#6e6e73]">Net Take-Home P&amp;L</span>
              <p
                className={cn(
                  'mt-1 text-lg font-bold',
                  autopsy.netAfterChargesInr >= 0 ? 'text-[#00b386]' : 'text-[#dc2626]'
                )}
              >
                {autopsy.netAfterChargesInr >= 0 ? '+' : ''}
                {formatInr(autopsy.netAfterChargesInr)}
              </p>
            </div>
            <div className="rounded-xl bg-[#f5f5f7] p-3.5">
              <span className="text-[11px] font-medium text-[#6e6e73]">₹ Leaked to Bad Habits</span>
              <p
                className={cn(
                  'mt-1 text-lg font-bold',
                  autopsy.totalLeakInr > 0 ? 'text-[#dc2626]' : 'text-[#00b386]'
                )}
              >
                {autopsy.totalLeakInr > 0 ? `-${formatInr(autopsy.totalLeakInr)}` : '₹0.00'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6e6e73] border-t border-black/[0.06] pt-3">
            <span>
              ICAI Speculative Turnover (sum |P&amp;L|):{' '}
              <strong className="text-[#1d1d1f]">{formatInr(autopsy.speculativeTurnoverInr || 0)}</strong>
              {' · '}
              Brokerage split: <strong className="text-[#1d1d1f]">{autopsy.brokerageSharePct || 0}%</strong>
              {' · '}
              Govt STT/GST/Stamp: <strong className="text-[#1d1d1f]">{formatInr(autopsy.govTaxesInr || 0)}</strong>
            </span>
            <span>Educational risk &amp; tax ledger analytics · Verify with your CA before ITR-3 filing</span>
          </div>

          {autopsy.leaks?.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {autopsy.leaks.map((leak) => (
                <div
                  key={leak.id}
                  className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1d1d1f] flex items-center gap-1.5">
                        <AlertTriangle
                          className={cn(
                            'w-3.5 h-3.5 shrink-0',
                            leak.severity === 'HIGH' ? 'text-[#dc2626]' : 'text-[#d97706]'
                          )}
                        />
                        {leak.title}
                      </span>
                      <span className="text-xs font-bold text-[#dc2626]">-{formatInr(leak.leakInr)}</span>
                    </div>
                    <p className="text-xs text-[#6e6e73] mt-1.5 leading-relaxed">{leak.detail}</p>
                  </div>
                  <p className="text-[11px] font-medium text-[#1d1d1f] pt-2 border-t border-black/[0.05]">
                    Fix: {leak.prescription}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4. Groww-Screener Style Interactive Trade Ledger */}
      <section className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        {/* Clean Toolbar */}
        <div className="p-4 sm:p-5 border-b border-black/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search stock, setup, or notes…"
              className="pl-10"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl bg-[#f4f5f7] p-1 gap-0.5">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'OPEN', label: 'Open' },
                { id: 'CLOSED', label: 'Closed' },
                { id: 'REVIEW', label: 'Review' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={cn(
                    'h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                    statusFilter === st.id
                      ? 'bg-white text-[#1d1d1f] shadow-2xs'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  )}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <Select value={sideFilter} onChange={(e) => setSideFilter(e.target.value)}>
              <option value="ALL">All sides</option>
              <option value="LONG">Buy (LONG)</option>
              <option value="SHORT">Sell (SHORT)</option>
            </Select>

            <Select value={setupFilter} onChange={(e) => setSetupFilter(e.target.value)}>
              <option value="ALL">All setups</option>
              {uniqueSetups.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#86868b] tabular-nums">
          <span>Showing {filtered.length} of {trades.length} paper trades</span>
          <span>Click any row to edit details or record your exit price</span>
        </div>

        {filtered.length > 0 && (
          <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-5 py-2.5 bg-[#f9fafb] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            <span className="col-span-4">Company &amp; Setup</span>
            <span className="col-span-3">Trend &amp; Entry Price</span>
            <span className="col-span-2">Stop → Target</span>
            <span className="col-span-1 text-right">P&amp;L</span>
            <span className="col-span-2 text-right">Tools</span>
          </div>
        )}

        <div className="divide-y divide-black/[0.06]">
          {filtered.map((t) => (
            <JournalTradeRow
              key={t.id}
              trade={t}
              compact={compactRows}
              onClick={onSelectTrade}
              onDelete={onDeleteTrade}
              onSendToCalculator={handleSendToCalculator}
              onRunAiAudit={onRunAiAudit}
            />
          ))}
          {filtered.length === 0 && (
            <div className="py-12 px-5 text-center space-y-3">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                {trades.length === 0
                  ? 'No paper trades recorded yet.'
                  : 'No matching trades found for these filters.'}
              </p>
              <p className="text-xs text-[#6e6e73] max-w-md mx-auto">
                {trades.length === 0
                  ? 'Use the Position Sizer below, click Log paper trade, or load 3 sample trades to explore the ledger.'
                  : 'Clear your search query or switch filters above to view all entries.'}
              </p>
              {trades.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onOpenLogModal}
                    className="h-9 px-4 rounded-xl bg-[#00b386] hover:bg-[#009c75] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Log paper trade
                  </button>
                  {onCreateBatch && (
                    <button
                      type="button"
                      disabled={seedingSample}
                      onClick={handleLoadStarterTrades}
                      className="h-9 px-4 rounded-xl border border-black/[0.08] bg-white hover:bg-[#f8f9fa] text-xs font-medium text-[#1d1d1f] cursor-pointer disabled:opacity-50"
                    >
                      {seedingSample ? 'Loading…' : 'Load 3 starter paper trades'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 5. Integrated Working Position Size & Risk Calculator */}
      <PositionSizeCalculator
        trades={trades}
        capital={capitalInput}
        onCapitalChange={setCapitalInput}
        openExposure={journalMetrics.openExposure}
        onCreateTrade={onCreateTrade}
        loadedTradeRequest={calcSeedReq}
      />
    </div>
  );
}

export function AlertsView({ alerts, onCreateAlert, onToggleAlert, onDeleteAlert }) {
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [condition, setCondition] = useState('ABOVE');
  const [targetValue, setTargetValue] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingLive, setCheckingLive] = useState(false);
  const [liveAudit, setLiveAudit] = useState(null);

  const handleCheckLive = async () => {
    setCheckingLive(true);
    try {
      const res = await pulseApi.checkLiveAlerts();
      setLiveAudit(res);
      toast.success('Evaluated live NSE prices & thesis drift across your active watchers.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCheckingLive(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const cleanSym = symbol.trim().toUpperCase();
    const numTarget = targetValue.trim() === '' ? NaN : Number(targetValue.trim());
    if (!cleanSym) {
      setFormError('Enter a stock or index symbol.');
      return;
    }
    if (!Number.isFinite(numTarget) || numTarget <= 0) {
      setFormError('Enter a positive target price above ₹0.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateAlert({
        symbol: cleanSym,
        condition,
        target_value: numTarget,
        note: note.trim(),
      });
      toast.success(`Price alert created for ${cleanSym}.`);
      setTargetValue('');
      setNote('');
    } catch (err) {
      setFormError(err.message);
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const liveMap = useMemo(() => {
    const m = new Map();
    if (Array.isArray(liveAudit?.alerts)) {
      liveAudit.alerts.forEach((a) => m.set(a.id, a));
    }
    return m;
  }, [liveAudit]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#6e6e73]">
            Threshold &amp; Thesis Drift Watchlist · Track NSE trigger levels and sudden red-flag news
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
            NSE Price &amp; Thesis Alerts
          </h1>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={checkingLive} onClick={handleCheckLive}>
          <ShieldCheck className="w-4 h-4 text-[#0071e3]" />
          {checkingLive ? 'Scanning NSE quotes & news…' : 'Check Live Prices & Thesis Drift'}
        </Button>
      </div>

      {Array.isArray(liveAudit?.openTradeDrift) && liveAudit.openTradeDrift.length > 0 && (
        <div className="rounded-2xl bg-white border border-black/[0.07] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1d1d1f]">Open Position Thesis Drift Scanner</h2>
            <span className="text-[11px] text-[#6e6e73] tabular-nums">
              Scanned {liveAudit.checkedAt ? formatSavedDateTime(liveAudit.checkedAt) : 'now'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {liveAudit.openTradeDrift.map((tr) => (
              <div key={tr.tradeId} className="rounded-xl bg-[#F9FAFB] border border-[#EEF0F3] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#111827]">
                    {tr.symbol} ({tr.side}) · LTP {tr.livePrice ? formatIndex(tr.livePrice) : '—'}
                  </span>
                  <span
                    className={cn(
                      'font-semibold',
                      tr.thesisStatus === 'STOP BREACHED'
                        ? 'text-[#dc2626]'
                        : tr.thesisStatus === 'WEAKENED BY NEWS'
                          ? 'text-[#b45309]'
                          : 'text-[#16a34a]'
                    )}
                  >
                    {tr.thesisStatus}
                  </span>
                </div>
                {tr.riskHeadlines?.length > 0 ? (
                  <p className="text-[#b45309]">Risk news: {tr.riskHeadlines[0].title}</p>
                ) : (
                  <p className="text-[#6B7280] tabular-nums">
                    Stop level: {formatIndex(tr.stopLoss)} · No negative corporate catalyst detected
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-5 rounded-2xl bg-white border border-black/[0.07] p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-[#1d1d1f]">Create New Alert</h2>

          {formError && (
            <div className="rounded-xl bg-[#fee2e2]/65 border border-[#fca5a5]/70 px-3.5 py-2.5 text-xs text-[#b91c1c] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol</label>
            <SymbolSearchInput
              placeholder="RELIANCE, INFY, TRENT or NIFTY 50"
              value={symbol}
              onChange={setSymbol}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Condition</label>
              <Select value={condition} onChange={(e) => setCondition(e.target.value)} className="w-full">
                <option value="ABOVE">Crosses ABOVE</option>
                <option value="BELOW">Crosses BELOW</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target Level (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                placeholder="26000"
                className="tabular-nums"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Note</label>
            <Input
              placeholder="e.g. Watch breakout above morning high"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            <Bell className="w-4 h-4" />
            {submitting ? 'Adding alert…' : 'Set threshold alert'}
          </Button>
        </form>

        <div className="lg:col-span-7 rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
          <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1d1d1f]">Configured Watchers</h2>
            <span className="text-xs text-[#86868b] tabular-nums">{alerts.length} total</span>
          </div>

          <div className="divide-y divide-black/[0.06]">
            {alerts.map((al) => {
              const active = Number(al.active) === 1;
              const live = liveMap.get(al.id);
              const isTriggered = Number(live?.triggered ?? al.triggered) === 1;
              return (
                <div key={al.id} className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#f9fafb] transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <CompanyLogoBadge symbol={al.symbol} size="sm" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-sm font-semibold text-[#1d1d1f]">{al.symbol}</span>
                        <span className="font-medium text-[#0071e3] tabular-nums">
                          {al.condition} {formatIndex(al.target_value)}
                        </span>
                        {live?.livePrice && (
                          <span className="text-[#374151] tabular-nums">· Live {formatIndex(live.livePrice)}</span>
                        )}
                        {isTriggered && (
                          <span className="text-[#16a34a] font-semibold">· TRIGGERED</span>
                        )}
                        {al.created_at && (
                          <span className="text-[11px] text-[#86868b] tabular-nums">
                            · {formatSavedDateTime(al.created_at)}
                          </span>
                        )}
                      </div>
                      {al.note && <p className="text-xs text-[#6e6e73] mt-0.5 truncate">{al.note}</p>}
                      {live?.riskHeadlines?.length > 0 && (
                        <p className="text-[11px] text-[#b45309] mt-0.5 truncate">
                          Risk headline: {live.riskHeadlines[0].title}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleAlert(al.id, !active)}
                      className={cn(
                        'h-7 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border transition-colors',
                        active
                          ? 'bg-[#ecfdf5] text-[#15803d] border-[#86efac]/70 hover:bg-[#dcfce7]'
                          : 'bg-[#f5f5f7] text-[#6e6e73] border-black/[0.06] hover:text-[#1d1d1f]'
                      )}
                    >
                      {active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(al.id)}
                      aria-label="Delete alert"
                      className="text-[#86868b] hover:text-[#dc2626] p-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {alerts.length === 0 && (
              <p className="py-10 px-5 text-center text-sm text-[#86868b]">No price alerts configured yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiAnalyzerView({ seedTrade, initialMode, userEmail, diagnostics, onDiagnosticsUpdated, user, onNavigate }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState(
    seedTrade ? 'trade_review' : initialMode || 'multi_agent_desk'
  );
  useEffect(() => {
    if (initialMode && !seedTrade) {
      setMode(initialMode);
    }
  }, [initialMode, seedTrade]);
  const [symbol, setSymbol] = useState(seedTrade?.symbol || 'RELIANCE');
  const [side, setSide] = useState(seedTrade?.side || 'LONG');
  const [setup, setSetup] = useState(seedTrade?.setup || 'VWAP Pullback');
  const [entryPrice, setEntryPrice] = useState(seedTrade?.entry_price ? String(seedTrade.entry_price) : '1312.40');
  const [stopLoss, setStopLoss] = useState(seedTrade?.stop_loss ? String(seedTrade.stop_loss) : '1302.00');
  const [targetPrice, setTargetPrice] = useState(seedTrade?.target_price ? String(seedTrade.target_price) : '1332.00');
  const [notes, setNotes] = useState(seedTrade?.notes || '');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);
  const [lang, setLang] = useState('en');
  const [speaking, setSpeaking] = useState(false);

  const { data: planData } = useQuery({
    queryKey: ['pulse-plan'],
    queryFn: () => pulseApi.getPlanStatus(),
    staleTime: 30_000,
    retry: false,
    enabled: Boolean(user?.email || userEmail),
  });
  const liveQuota = report?.quota || planData?.plan || user?.plan || null;

  const handleSpeak = (text, locale = 'en-IN') => {
    if (!window.speechSynthesis || !text) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = locale;
    utter.rate = 0.98;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const handleAnalyze = async (e) => {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await pulseApi.analyze({
        mode,
        symbol: symbol.trim().toUpperCase(),
        side,
        setup,
        entryPrice: entryPrice ? Number(entryPrice) : undefined,
        stopLoss: stopLoss ? Number(stopLoss) : undefined,
        targetPrice: targetPrice ? Number(targetPrice) : undefined,
        notes,
      });
      setReport(res);
      queryClient.invalidateQueries({ queryKey: ['pulse-me'] });
      queryClient.invalidateQueries({ queryKey: ['pulse-plan'] });
      if (res.insufficientData) {
        toast.warning(`Insufficient verified exchange data for ${res.symbol}. Directional advice withheld.`);
      } else {
        toast.success(`Gemini audit ready for ${res.symbol}.`);
      }
    } catch (err) {
      if (err?.code === 'QUOTA_EXCEEDED') {
        queryClient.invalidateQueries({ queryKey: ['pulse-me'] });
        queryClient.invalidateQueries({ queryKey: ['pulse-plan'] });
      }
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-[#6e6e73] flex flex-wrap items-center gap-2">
            <span>Signal Desk · NSE Live Research &amp; Paper Simulation</span>
            {liveQuota && (
              <span className="inline-flex items-center gap-1.5 text-[#1d1d1f] tabular-nums">
                ·{' '}
                <strong>
                  {liveQuota.planLabel}: {liveQuota.remainingToday}/{liveQuota.dailyAiLimit} AI audits left today
                </strong>
                {liveQuota.remainingToday === 0 && liveQuota.tier === 'FREE' && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="underline text-[#0071e3] cursor-pointer"
                  >
                    Upgrade in Settings
                  </button>
                )}
              </span>
            )}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.03em] text-[#1d1d1f]">
            AI Stock Analyzer
          </h1>
        </div>

        {/* Mode Switcher */}
        <div className="glass-pill-track inline-flex flex-wrap rounded-2xl bg-[#e1e7f0]/68 border border-white/80 ring-1 ring-black/[0.05] p-1 gap-1 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setMode('multi_agent_desk')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'multi_agent_desk'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Stock & AI Desk
          </button>
          <button
            type="button"
            onClick={() => setMode('compare')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'compare'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Compare Stocks
          </button>
          <button
            type="button"
            onClick={() => setMode('tip_check')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'tip_check'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Tip BS Check
          </button>
          <button
            type="button"
            onClick={() => setMode('challenge')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'challenge'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Devil&apos;s Advocate
          </button>
          <button
            type="button"
            onClick={() => setMode('equity_deep_dive')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'equity_deep_dive'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Quick Audit
          </button>
          <button
            type="button"
            onClick={() => setMode('trade_review')}
            className={cn(
              'glass-btn h-8 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
              mode === 'trade_review'
                ? 'glass-pill-active bg-white/90 text-[#1d1d1f] border-white/95 font-semibold'
                : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
            )}
          >
            Trade Review
          </button>
        </div>
      </div>

      {mode === 'multi_agent_desk' ? (
        <ResearchDeskHub initialSymbol={symbol} />
      ) : mode === 'compare' ? (
        <StockCompareView />
      ) : mode === 'tip_check' ? (
        <TipRealityChecker
          userEmail={userEmail}
          recentChecks={diagnostics?.recentTipChecks || []}
          onCheckComplete={() => onDiagnosticsUpdated?.()}
        />
      ) : mode === 'challenge' ? (
        <DevilsAdvocateChallenge
          userEmail={userEmail}
          onDecisionRecorded={() => onDiagnosticsUpdated?.()}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAnalyze}
            className="lg:col-span-5 lg:sticky lg:top-20 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol or Company Name</label>
              <SymbolSearchInput
                required
                placeholder="Search Infosys, HDFC, Zomato, Trent, Dixon…"
                value={symbol}
                onChange={setSymbol}
              />
            </div>

            {mode === 'trade_review' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Direction</label>
                    <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-full">
                      <option value="LONG">LONG</option>
                      <option value="SHORT">SHORT</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Setup</label>
                    <Input value={setup} onChange={(e) => setSetup(e.target.value)} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div>
                    <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Entry (₹)</label>
                    <Input type="number" step="0.05" value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Stop (₹)</label>
                    <Input type="number" step="0.05" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target (₹)</label>
                    <Input type="number" step="0.05" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Execution context</label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Describe why you entered or where hesitation crept in..."
                    className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3 text-sm text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
                  />
                </div>
              </>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
              <Sparkles className="w-4 h-4" />
              {loading ? 'Querying NSE MCP & Gemini…' : 'Run grounded AI analysis'}
            </Button>
          </form>

          <div className="lg:col-span-7 rounded-3xl bg-white p-7 shadow-[0_2px_16px_rgba(0,0,0,0.04)] min-h-[380px]">
            {!report ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-16">
                <div className="h-12 w-12 rounded-2xl bg-[#f5f5f7] flex items-center justify-center text-[#0071e3] mb-4">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h2 className="text-base font-semibold text-[#1d1d1f]">Ready to audit</h2>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#6e6e73]">
                  Search any NSE stock or company name (e.g., Infosys, Trent, HDFC, Eternal) for live NSE MCP pricing, news grounding, and Bull vs Bear analysis.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {report.resolutionNote && (
                  <div className="rounded-2xl bg-[#0071e3]/8 px-4 py-2.5 text-xs text-[#0071e3] font-medium">
                    {report.resolutionNote}
                  </div>
                )}

                {report.insufficientData && (
                  <div className="rounded-2xl bg-[#d97706]/12 px-4 py-3 text-xs text-[#92400e] flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" />
                    <div>
                      <strong>Safety Refusal Active:</strong> Verified live exchange price or historical bars unavailable. No price levels or directional bias were invented.
                    </div>
                  </div>
                )}

                {report.securityAudit?.inputQuarantined && (
                  <div className="rounded-2xl bg-[#dc2626]/10 border border-[#dc2626]/20 px-4 py-3 text-xs text-[#991b1b] flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                    <div>
                      <strong>Input Guardrail Active:</strong> Suspicious prompt-override instructions inside notes/setup were quarantined before the multi-model debate.
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-black/[0.06]">
                  <div>
                    {(() => {
                      const qi = validateQuoteIntegrity({
                        symbol: report.symbol,
                        exchange: report.quote?.exchange || 'NSE',
                        quote: report.quote,
                      });
                      return (
                        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                          <span className="font-semibold text-[#0071e3]">
                            {qi.exchange}: {report.symbol}
                          </span>
                          <span className="text-[#86868b]">·</span>
                          <span className={cn('font-medium', qi.isUnavailable ? 'text-[#dc2626]' : 'text-[#6e6e73]')}>
                            {qi.valid ? formatInr(qi.lastPrice) : 'Price unavailable'}
                          </span>
                          <span className="text-[#86868b]">·</span>
                          <span className="text-[#6e6e73]">{qi.source}</span>
                          <span className="text-[#86868b]">·</span>
                          <span className={cn(qi.isUnavailable ? 'text-[#dc2626]' : qi.isStale ? 'text-[#d97706] font-medium' : 'text-[#6e6e73]')}>
                            {qi.timestampIst ? `Updated ${qi.timestampIst}` : 'Timestamp unavailable'}
                            {qi.isStale && !qi.isUnavailable ? ' (Stale / EOD)' : ''}
                          </span>
                          <span className="text-[#86868b]">·</span>
                          <span className="text-[#86868b]">{report.modelUsed}</span>
                        </div>
                      );
                    })()}
                    <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f]">
                      {report.analysis?.headline}
                    </h2>
                    {report.analysis?.recommendedAction && (
                      <p className="mt-1 text-xs font-medium text-[#0071e3]">
                        Action Posture: {report.analysis.recommendedAction}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="px-3 py-1 rounded-full bg-[#f5f5f7] text-xs font-semibold text-[#1d1d1f]">
                      Bias: {report.analysis?.bias}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#0071e3]/10 text-xs font-semibold text-[#0071e3]">
                      {report.analysis?.conviction} Conviction
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="glass-pill-track inline-flex rounded-full bg-[#e8ecf2]/75 border border-black/[0.06] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setLang('en')}
                        className={cn(
                          'glass-btn px-3 py-1 rounded-full font-medium cursor-pointer border',
                          lang === 'en'
                            ? 'glass-pill-active bg-white/92 text-[#1d1d1f] border-white/80'
                            : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
                        )}
                      >
                        EN
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang('hi')}
                        className={cn(
                          'glass-btn px-3 py-1 rounded-full font-medium cursor-pointer border',
                          lang === 'hi'
                            ? 'glass-pill-active bg-white/92 text-[#1d1d1f] border-white/80'
                            : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
                        )}
                      >
                        हिन्दी
                      </button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const text =
                          lang === 'hi' && report.analysis?.plainLanguageHindi
                            ? report.analysis.plainLanguageHindi
                            : report.analysis?.summary;
                        handleSpeak(text, lang === 'hi' ? 'hi-IN' : 'en-IN');
                      }}
                    >
                      {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {speaking ? 'Stop Voice' : 'Listen'}
                    </Button>
                  </div>

                  <p className="text-sm leading-relaxed text-[#1d1d1f]">
                    {lang === 'hi'
                      ? report.analysis?.plainLanguageHindi ||
                        `${report.symbol}: ${report.analysis?.recommendedAction || 'निगरानी रखें'}। यह केवल शैक्षिक विश्लेषण है, SEBI सलाह नहीं।`
                      : report.analysis?.summary}
                  </p>

                  {report.qualityGate && (
                    <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.05] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#424245]">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[#1d1d1f]">Quality Gate:</strong>
                        {report.qualityGate.scorecard && (
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-md font-bold tabular-nums',
                              report.qualityGate.scorecard.totalScore >= 90
                                ? 'bg-[#16a34a]/12 text-[#16a34a]'
                                : 'bg-[#0071e3]/12 text-[#0071e3]'
                            )}
                          >
                            {report.qualityGate.scorecard.totalScore}/100
                          </span>
                        )}
                        <span>
                          {report.qualityGate.sectorFramework?.label || 'General Equity'} framework ·{' '}
                          {report.qualityGate.newsAudit?.verifiedCount ?? 0} verified / {report.qualityGate.newsAudit?.quarantinedCount ?? 0} quarantined news
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <EpistemicBadge label={report.qualityGate.scorecard?.criticalFailureOverride ? 'CONTESTED' : 'VERIFIED'} />
                        <span className="text-[11px] font-semibold text-[#16a34a]">
                          False-Reasoning Guardrails Active
                          {report.qualityGate.falseReasoningFixesCount > 0 && ` (${report.qualityGate.falseReasoningFixesCount} sanitized)`}
                        </span>
                      </div>
                    </div>
                  )}

                  {report.actionSummary && (
                    <ActionAndScenariosInfographic
                      symbol={report.symbol}
                      quote={report.quote}
                      actionSummary={report.actionSummary}
                    />
                  )}

                  {report.tradeReport && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 border border-black/[0.06] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] bg-[#f5f5f7]/60 text-xs tabular-nums overflow-hidden">
                      <div className="p-3">
                        <span className="text-[11px] text-[#6e6e73] block">Action Posture</span>
                        <span
                          className={cn(
                            'font-semibold mt-0.5 block',
                            report.tradeReport.posture?.startsWith('BUY')
                              ? 'text-[#16a34a]'
                              : report.tradeReport.posture?.startsWith('AVOID')
                                ? 'text-[#dc2626]'
                                : 'text-[#1d1d1f]'
                          )}
                        >
                          {report.tradeReport.posture}
                        </span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] text-[#6e6e73] block">Entry LTP</span>
                        <span className="font-semibold text-[#1d1d1f] mt-0.5 block">{formatInr(report.tradeReport.entryPrice)}</span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] text-[#6e6e73] block">Hard Stop Loss</span>
                        <span className="font-semibold text-[#dc2626] mt-0.5 block">{formatInr(report.tradeReport.stopLossPrice)}</span>
                        <span className="text-[10px] text-[#86868b] block">Exit floor to cap loss</span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] text-[#6e6e73] block">Indicative Target</span>
                        <span className="font-semibold text-[#16a34a] mt-0.5 block">
                          {formatInr(report.tradeReport.targetBandLow)} – {formatInr(report.tradeReport.targetBandHigh)}
                        </span>
                        <span className="text-[10px] text-[#86868b] block">Volatility range band</span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] text-[#6e6e73] block">Paper Size (R:R {report.tradeReport.riskRewardRatio || '—'})</span>
                        <span className="font-semibold text-[#1d1d1f] mt-0.5 block">
                          {report.tradeReport.suggestedShares} qty ({report.tradeReport.weightPct || 0}%)
                        </span>
                      </div>
                    </div>
                  )}

                  {report.quantSnapshot?.metrics && (() => {
                    const m = report.quantSnapshot.metrics;
                    const ret20 =
                      m.returnsPct?.['20d'] ??
                      (m.return20d?.sufficient && typeof m.return20d?.value === 'number'
                        ? Number((m.return20d.value * 100).toFixed(2))
                        : null);
                    const excess20 =
                      m.excessReturnVsNifty20dPct ??
                      (m.benchmarkRelative20d?.sufficient && typeof m.benchmarkRelative20d?.value?.excessReturn20d === 'number'
                        ? Number((m.benchmarkRelative20d.value.excessReturn20d * 100).toFixed(2))
                        : null);
                    const rsiVal =
                      typeof m.rsi14 === 'number'
                        ? m.rsi14
                        : m.rsi14?.sufficient && typeof m.rsi14?.value === 'number'
                          ? m.rsi14.value
                          : null;
                    const vol20 =
                      m.annualizedVolatility20dPct ??
                      (m.volatility20d?.sufficient && typeof m.volatility20d?.value === 'number'
                        ? Number((m.volatility20d.value * 100).toFixed(2))
                        : null);
                    const mddVal =
                      m.maxDrawdownPct ??
                      (m.maxDrawdown?.sufficient && typeof m.maxDrawdown?.value?.drawdown === 'number'
                        ? Number((m.maxDrawdown.value.drawdown * 100).toFixed(2))
                        : null);
                    const betaVal =
                      typeof m.betaVsNifty50 === 'number'
                        ? m.betaVsNifty50
                        : m.betaVsNifty50?.sufficient && typeof m.betaVsNifty50?.value === 'number'
                          ? m.betaVsNifty50.value
                          : null;
                    return (
                      <div className="grid grid-cols-3 sm:grid-cols-6 border border-black/[0.06] rounded-2xl divide-x divide-black/[0.06] text-xs tabular-nums">
                        <div className="p-2.5">
                          <span className="text-[10px] text-[#86868b] block">20D Ret</span>
                          <span className="font-semibold text-[#1d1d1f]">
                            {ret20 !== null && ret20 !== undefined ? `${ret20}%` : '—'}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <GlossaryTerm term="Relative strength" label="vs NIFTY" className="text-[10px] text-[#86868b]" />
                          <span className="font-semibold text-[#1d1d1f] block">
                            {excess20 !== null && excess20 !== undefined ? `${excess20}%` : '—'}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <GlossaryTerm term="RSI" label="RSI-14" className="text-[10px] text-[#86868b]" />
                          <span className="font-semibold text-[#1d1d1f] block">{rsiVal ?? '—'}</span>
                        </div>
                        <div className="p-2.5">
                          <GlossaryTerm term="Volatility" label="20D Vol" className="text-[10px] text-[#86868b]" />
                          <span className="font-semibold text-[#1d1d1f] block">
                            {vol20 !== null && vol20 !== undefined ? `${vol20}%` : '—'}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <GlossaryTerm term="Drawdown" label="Max DD" className="text-[10px] text-[#86868b]" />
                          <span className="font-semibold text-[#1d1d1f] block">
                            {mddVal !== null && mddVal !== undefined ? `${mddVal}%` : '—'}
                          </span>
                        </div>
                        <div className="p-2.5">
                          <GlossaryTerm term="Beta" label="Beta" className="text-[10px] text-[#86868b]" />
                          <span className="font-semibold text-[#1d1d1f] block">{betaVal ?? '—'}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {report.analysis?.debateSummary && (
                  <DualLayerBox
                    simpleText={`Two independent models debated ${report.symbol}: one highlighted upside catalysts, the other challenged risk and timing before issuing the ${report.analysis?.recommendedAction || 'research'} conclusion.`}
                    professionalText={`${report.debateModels?.bullModel || 'Bull'} vs ${report.debateModels?.bearModel || 'Bear'}: ${report.analysis.debateSummary}`}
                  />
                )}

                {(report.analysis?.bullCase || report.analysis?.bearCase) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="rounded-2xl bg-[#16a34a]/[0.05] p-4 space-y-1">
                      <strong className="text-[#16a34a] block">
                        Bull Case ({report.debateModels?.bullModel || 'Bull Model'})
                      </strong>
                      <p className="text-[#1d1d1f] leading-relaxed">{report.analysis.bullCase}</p>
                    </div>
                    <div className="rounded-2xl bg-[#dc2626]/[0.05] p-4 space-y-1">
                      <strong className="text-[#dc2626] block">
                        Bear Case ({report.debateModels?.bearModel || 'Bear Challenger'})
                      </strong>
                      <p className="text-[#1d1d1f] leading-relaxed">{report.analysis.bearCase}</p>
                    </div>
                  </div>
                )}

                {report.debateTranscript?.nvidia && (
                  <div className="rounded-2xl border border-[#76b900]/30 bg-[#76b900]/[0.05] p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#4d7c0f] block">
                          3rd Live Debate Seat · NVIDIA NIM
                        </span>
                        <strong className="text-[#1d1d1f] text-sm">
                          NVIDIA Debate Challenger ({report.debateTranscript.nvidia.modelUsed})
                        </strong>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#76b900]/30 font-semibold capitalize text-[#365314]">
                          {report.debateTranscript.nvidia.stance}
                        </span>
                        <span className="font-bold text-[#365314]">
                          {Math.round(Number(report.debateTranscript.nvidia.confidence || 0) * 100)}%
                        </span>
                      </div>
                    </div>
                    <p className="text-[#1d1d1f] leading-relaxed">{report.debateTranscript.nvidia.thesis}</p>
                    {(report.debateTranscript.nvidia.keyPoints || []).length > 0 && (
                      <ul className="space-y-1 text-[#424245]">
                        {report.debateTranscript.nvidia.keyPoints.map((pt, idx) => (
                          <li key={idx}>• {pt}</li>
                        ))}
                      </ul>
                    )}
                    {report.debateTranscript.nvidia.strongestCounterpoint && (
                      <p className="text-[#365314] bg-white/75 rounded-xl px-3 py-2 border border-[#76b900]/20">
                        <strong>Blind-Spot Challenge:</strong> {report.debateTranscript.nvidia.strongestCounterpoint}
                      </p>
                    )}
                    {report.debateTranscript.nvidia.reasoningTrace && (
                      <details className="pt-1">
                        <summary className="cursor-pointer font-medium text-[#4d7c0f] hover:underline">
                          View NVIDIA model reasoning trace
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-white/85 border border-black/[0.06] p-3 text-[11px] leading-relaxed text-[#424245] max-h-52 overflow-y-auto">
                          {report.debateTranscript.nvidia.reasoningTrace}
                        </pre>
                      </details>
                    )}
                  </div>
                )}

                {report.nvidiaReasoning ? (
                  <div className="rounded-2xl border border-[#0071e3]/25 bg-[#f8fafc] p-4 text-xs space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#0071e3] block">
                          Side-by-Side Second Opinion · NVIDIA Reasoning Advisor
                        </span>
                        <strong className="text-[#1d1d1f] text-sm block">{report.nvidiaReasoning.headline}</strong>
                        <span className="text-[11px] text-[#6e6e73]">
                          Model: {report.nvidiaReasoning.modelUsed} · Posture: {report.nvidiaReasoning.actionSuggestion}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="px-2.5 py-0.5 rounded-full bg-white border border-black/[0.08] font-semibold text-[#1d1d1f]">
                          {report.nvidiaReasoning.stance}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-[#0071e3]/10 font-semibold text-[#0071e3]">
                          {Math.round(Number(report.nvidiaReasoning.confidence || 0) * 100)}%
                        </span>
                      </div>
                    </div>

                    <p className="text-[#1d1d1f] leading-relaxed">{report.nvidiaReasoning.reasoningSummary}</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(report.nvidiaReasoning.entryConditions || []).length > 0 && (
                        <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
                          <strong className="text-[#16a34a] block">Confirmation / Entry Suggestions</strong>
                          <ul className="space-y-1 text-[#424245]">
                            {report.nvidiaReasoning.entryConditions.map((item, idx) => (
                              <li key={idx}>• {item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {(report.nvidiaReasoning.riskWarnings || []).length > 0 && (
                        <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
                          <strong className="text-[#dc2626] block">NVIDIA Risk Warnings & Gaps</strong>
                          <ul className="space-y-1 text-[#424245]">
                            {report.nvidiaReasoning.riskWarnings.map((item, idx) => (
                              <li key={idx}>• {item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {report.nvidiaReasoning.invalidationTrigger && (
                      <p className="text-[11px] text-[#6e6e73]">
                        <strong className="text-[#1d1d1f]">NVIDIA Invalidation Trigger:</strong> {report.nvidiaReasoning.invalidationTrigger}
                      </p>
                    )}

                    {report.nvidiaReasoning.reasoningTrace && (
                      <details>
                        <summary className="cursor-pointer font-medium text-[#0071e3] hover:underline">
                          Inspect NVIDIA step-by-step reasoning trace
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-white border border-black/[0.06] p-3 text-[11px] leading-relaxed text-[#424245] max-h-52 overflow-y-auto">
                          {report.nvidiaReasoning.reasoningTrace}
                        </pre>
                      </details>
                    )}
                  </div>
                ) : report.nvidiaStatus && (
                  <div className="rounded-2xl border border-black/[0.06] bg-[#f5f5f7]/70 px-4 py-3 text-xs text-[#6e6e73]">
                    <strong className="text-[#1d1d1f]">NVIDIA NIM Reasoning & Extra Debate Seat:</strong>{' '}
                    {!report.nvidiaStatus.configured
                      ? 'Add NVIDIA_API_KEY in Vercel Environment Variables (and redeploy) to run live NVIDIA NIM reasoning suggestions and the 3rd NVIDIA debate model alongside Gemini.'
                      : `Live NVIDIA call unavailable (${report.nvidiaStatus.reasoningError || report.nvidiaStatus.debateError || 'timeout'}). No fake output was generated; Gemini results above remain verified.`}
                  </div>
                )}

                {(report.analysis?.sizingGuidance || report.suggestedRiskPlan?.allocationDecision) && (
                  <div className="rounded-2xl border border-black/[0.06] p-4 text-xs space-y-1.5 tabular-nums">
                    <strong className="text-[#1d1d1f] block">Position Sizing & Paper Risk Limits</strong>
                    {report.analysis?.sizingGuidance && (
                      <p className="text-[#6e6e73] leading-relaxed">{report.analysis.sizingGuidance}</p>
                    )}
                    {report.suggestedRiskPlan?.allocationDecision && (
                      <p className="text-[#1d1d1f] font-medium">
                        Paper Allocation ({report.suggestedRiskPlan.allocationDecision.status?.toUpperCase()}):{' '}
                        {report.suggestedRiskPlan.allocationDecision.allocatedQuantity > 0
                          ? `${report.suggestedRiskPlan.allocationDecision.allocatedQuantity} qty (${formatInr(report.suggestedRiskPlan.allocationDecision.allocatedValue)}, ${(report.suggestedRiskPlan.allocationDecision.allocatedWeight * 100).toFixed(1)}% weight)`
                          : report.suggestedRiskPlan.allocationDecision.reasons?.[0] || '0 qty (held in cash)'}
                      </p>
                    )}
                  </div>
                )}

                {report.analyticsSummary && (
                  <div className="rounded-2xl bg-[#f5f5f7] p-4 text-xs leading-relaxed text-[#6e6e73]">
                    <strong className="text-[#1d1d1f] block mb-1">Deterministic Quant Context</strong>
                    {report.analyticsSummary}
                    {report.deterministicRR && (
                      <span className="block mt-1 font-semibold text-[#1d1d1f] tabular-nums">
                        Computed Risk/Reward: 1 : {report.deterministicRR}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-black/[0.06] p-4">
                    <h3 className="text-xs font-semibold text-[#1d1d1f] mb-2">Key Levels to Watch</h3>
                    <ul className="space-y-1.5 text-xs text-[#6e6e73] tabular-nums">
                      {(report.analysis?.keyLevels || []).map((lvl) => (
                        <li key={lvl}>• {lvl}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-black/[0.06] p-4">
                    <h3 className="text-xs font-semibold text-[#1d1d1f] mb-2">Risk Guardrails</h3>
                    <ul className="space-y-1.5 text-xs text-[#6e6e73]">
                      {(report.analysis?.riskChecks || []).map((rc) => (
                        <li key={rc}>• {rc}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {(report.analysis?.citations || []).length > 0 && (
                  <div className="rounded-2xl border border-black/[0.06] p-4 text-xs">
                    <h3 className="font-semibold text-[#1d1d1f] mb-1.5">Verified Data & News Citations</h3>
                    <ul className="space-y-1 text-[#6e6e73]">
                      {report.analysis.citations.map((cit) => (
                        <li key={cit}>• {cit}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-2xl bg-[#fee2e2]/40 p-4 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed text-[#1d1d1f]">
                    <strong className="block">Invalidation Trigger</strong>
                    <span className="text-[#6e6e73]">{report.analysis?.invalidation}</span>
                  </div>
                </div>

                <p className="text-[11px] text-[#86868b] border-t border-black/[0.06] pt-3">
                  {report.educationalDisclaimer || 'Research & educational analysis only — not SEBI-registered investment advice.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsView({ user, onUpdatePreferences, onOpenImportModal }) {
  const queryClient = useQueryClient();
  const prefs = user?.preferences || {};
  const [busyKey, setBusyKey] = useState('');
  const [billingCycle, setBillingCycle] = useState('annual');
  const [upgrading, setUpgrading] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [checkoutNote, setCheckoutNote] = useState('');

  const { data: planRes } = useQuery({
    queryKey: ['pulse-plan'],
    queryFn: () => pulseApi.getPlanStatus(),
    staleTime: 30_000,
    retry: false,
  });
  const plan = planRes?.plan || user?.plan || null;

  const handleToggle = async (key) => {
    setBusyKey(key);
    try {
      await onUpdatePreferences({ [key]: !prefs[key] });
      toast.success('Workspace preference saved.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleDownload = async (format) => {
    try {
      await triggerJournalDownload(format);
      toast.success(`Exported ${format.toUpperCase()} ledger.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleStartUpgrade = async () => {
    setUpgrading(true);
    setCheckoutNote('');
    try {
      const order = await pulseApi.createPlanCheckout(billingCycle);
      setCheckoutNote(`Razorpay ${order.billingCycle} order ${order.orderId} ready (₹${(order.amount / 100).toFixed(0)} ${order.currency}).`);
      toast.success('Razorpay Pro checkout order created.');
    } catch (err) {
      setCheckoutNote(err.message);
      toast.info(err.message);
    } finally {
      setUpgrading(false);
    }
  };

  const handleRedeemInvite = async (e) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setRedeeming(true);
    try {
      await pulseApi.activateProPass(inviteCode.trim());
      setInviteCode('');
      setCheckoutNote('');
      queryClient.invalidateQueries({ queryKey: ['pulse-plan'] });
      queryClient.invalidateQueries({ queryKey: ['pulse-me'] });
      toast.success('Active Trader Pro unlocked (100 AI debates/day).');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRedeeming(false);
    }
  };

  const rows = [
    {
      key: 'compactRows',
      label: 'Compact journal rows',
      desc: 'Reduce vertical row padding inside the Overview and Trade Journal lists.',
    },
    {
      key: 'autoRefreshQuotes',
      label: 'Auto-refresh NSE quotes',
      desc: 'Periodically poll NSE Market Data MCP during active market hours.',
    },
    {
      key: 'staleAlertGuard',
      label: 'Stale quote guard',
      desc: 'Flag EOD or delayed market quotes cleanly before running AI audits.',
    },
  ];

  const usagePct = plan && plan.dailyAiLimit > 0 ? Math.min(100, (plan.dailyAiUsed / plan.dailyAiLimit) * 100) : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-medium text-[#6e6e73]">Profile & Data Portability</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
          Workspace Settings
        </h1>
      </div>

      {/* Trader Profile Card */}
      <div className="rounded-2xl bg-white border border-black/[0.07] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.displayName || 'Google profile'}
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-full object-cover ring-1 ring-black/[0.08] shrink-0"
            />
          ) : (
            <div className="h-12 w-12 rounded-full bg-[#1d1d1f] text-white font-semibold text-base flex items-center justify-center uppercase shrink-0">
              {(user?.displayName || 'TR').slice(0, 2)}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#1d1d1f] truncate">{user?.displayName || 'Trader'}</h2>
            <p className="text-xs text-[#6e6e73] truncate">{user?.email}</p>
          </div>
        </div>
        <span className="text-xs font-medium text-[#6e6e73] capitalize shrink-0">
          {user?.authMode === 'google' ? 'Google Account' : `${user?.authMode || 'account'} session`}
        </span>
      </div>

      {/* Plan, Daily AI Quota & Unit Economics */}
      {plan && (
        <div className="rounded-2xl bg-white border border-black/[0.07] p-6 space-y-5 tabular-nums">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73]">
                Plan, Daily AI Quota &amp; Unit Economics
              </p>
              <h2 className="text-lg font-bold text-[#1d1d1f] mt-1">
                {plan.planLabel} ·{' '}
                {plan.monthlyPriceInr > 0 ? `₹${plan.monthlyPriceInr}/month` : '₹0/month'}
              </h2>
            </div>
            <span className="text-xs font-semibold text-[#1d1d1f]">
              {plan.remainingToday} / {plan.dailyAiLimit} AI debates remaining today
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#6e6e73]">
              <span>Today&apos;s AI usage ({plan.usageDate} IST)</span>
              <span className="font-semibold text-[#1d1d1f]">
                {plan.dailyAiUsed} / {plan.dailyAiLimit} used · {plan.totalAiCalls} lifetime calls (~
                {formatInr(plan.estimatedAiCostInr)} est. compute)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#e5e7eb] overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  plan.remainingToday === 0 ? 'bg-[#dc2626]' : 'bg-[#00b386]'
                )}
                style={{ width: `${usagePct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(plan.catalog || []).map((item) => {
              const isCurrent = item.tier === plan.tier;
              const priceText =
                item.monthlyPriceInr > 0
                  ? billingCycle === 'annual' && item.annualPriceInr
                    ? `₹${item.annualPriceInr}/yr (save ₹${item.annualSavingsInr || 1989})`
                    : `₹${item.monthlyPriceInr}/mo`
                  : 'Free';
              return (
                <div
                  key={item.tier}
                  className={cn(
                    'rounded-xl border p-4 space-y-2',
                    isCurrent ? 'border-[#00b386] bg-[#00b386]/[0.04]' : 'border-black/[0.08] bg-[#fafafa]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1d1d1f]">{item.label}</span>
                    <span className="text-xs font-bold text-[#1d1d1f] whitespace-nowrap">{priceText}</span>
                  </div>
                  <ul className="space-y-1 text-xs text-[#6e6e73]">
                    {(item.features || []).map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5">
                        <Check className="w-3.5 h-3.5 text-[#00b386] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {plan.tier !== 'PRO' && (
            <div className="pt-3 border-t border-black/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex rounded-lg bg-[#f4f5f7] p-0.5 gap-0.5">
                  {[
                    { id: 'annual', label: 'Annual ₹3,999/yr' },
                    { id: 'monthly', label: 'Monthly ₹499/mo' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBillingCycle(opt.id)}
                      className={cn(
                        'h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        billingCycle === opt.id ? 'bg-white text-[#1d1d1f] shadow-2xs' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <Button variant="primary" size="sm" disabled={upgrading} onClick={handleStartUpgrade}>
                  {upgrading
                    ? 'Initializing Razorpay…'
                    : billingCycle === 'annual'
                      ? 'Upgrade Annual (₹3,999)'
                      : 'Upgrade Monthly (₹499)'}
                </Button>
                {checkoutNote && <span className="text-xs text-[#6e6e73]">{checkoutNote}</span>}
              </div>
              <form onSubmit={handleRedeemInvite} className="flex items-center gap-2">
                <Input
                  type="text"
                  placeholder="Founder pass code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className="h-9 w-40 text-xs"
                />
                <Button type="submit" variant="outline" size="sm" disabled={redeeming || !inviteCode.trim()}>
                  {redeeming ? 'Checking…' : 'Apply Pass'}
                </Button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Preference Toggles */}
      <div className="rounded-2xl bg-white border border-black/[0.07] p-6 divide-y divide-black/[0.06]">
        {rows.map((r) => {
          const enabled = Boolean(prefs[r.key]);
          return (
            <div key={r.key} className="py-4 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#1d1d1f]">{r.label}</h3>
                <p className="text-xs text-[#6e6e73] mt-0.5">{r.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={busyKey === r.key}
                onClick={() => handleToggle(r.key)}
                className={cn(
                  'w-11 h-6.5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0',
                  enabled ? 'bg-[#0071e3]' : 'bg-[#e8e8ed]'
                )}
              >
                <span
                  className={cn(
                    'block h-5.5 w-5.5 rounded-full bg-white shadow-xs transition-transform',
                    enabled ? 'translate-x-4.5' : 'translate-x-0'
                  )}
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* Backup & Restore Controls */}
      <div className="rounded-2xl bg-white border border-black/[0.07] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1d1d1f]">Backup &amp; Restore Trade Ledger</h3>
          <p className="text-xs text-[#6e6e73] mt-0.5">
            Download your complete intraday history (CSV or JSON) or restore trades from a previous backup.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenImportModal && (
            <Button variant="outline" size="sm" onClick={onOpenImportModal}>
              <FileUp className="w-3.5 h-3.5" />
              Import / Restore
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                await triggerTaxReportDownload();
                toast.success('Exported CA ITR-3 Tax & Charges CSV.');
              } catch (err) {
                toast.error(err.message);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            CA Tax CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleDownload('csv')}>
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </Button>
          <Button variant="default" size="sm" onClick={() => handleDownload('json')}>
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </Button>
        </div>
      </div>
    </div>
  );
}
