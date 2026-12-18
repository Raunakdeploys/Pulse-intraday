import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  Coffee,
  FileUp,
  Flame,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { NSE_GRID_STOCKS, getStockLogoPath } from '@/components/HomeStockLogoGrid';
import { pulseApi } from '@/lib/api';
import { computeTodayCircuitStatus } from '@/lib/circuitBreaker';
import { cn, formatIndex, formatInr, formatSavedDateTime, formatSignedPct } from '@/lib/utils';

const KNOWN_LOGO_SYMBOLS = new Set([
  'NIFTY 50',
  'NIFTY50',
  ...NSE_GRID_STOCKS.map((s) => s.symbol),
  ...NSE_GRID_STOCKS.map((s) => s.id),
]);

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

function getIstSessionCue() {
  try {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const day = map.weekday || '';
    const mins = Number(map.hour || 0) * 60 + Number(map.minute || 0);
    if (day === 'Sat' || day === 'Sun') return 'Weekend Research Desk · Plan Monday setups cleanly';
    if (mins < 555) return 'Pre-Market Prep · Check risk before the 9:15 AM bell';
    if (mins <= 930) return 'Live NSE Session · Protect stops & avoid impulse entries';
    return 'Post-Market Review · Audit execution & fee drag';
  } catch {
    return 'NSE Execution & Anti-Loss Desk';
  }
}

function LogoEmblem({ symbol, side = 'LONG', size = 'md' }) {
  const [failed, setFailed] = useState(false);
  const clean = String(symbol || '').toUpperCase().replace(/\.(NS|BO)$/i, '');
  const hasKnown = KNOWN_LOGO_SYMBOLS.has(clean) || KNOWN_LOGO_SYMBOLS.has(String(symbol || '').toUpperCase());
  const src = hasKnown ? getStockLogoPath(symbol) : null;
  const monogram = (clean || '?').replace(/[^A-Z0-9]/g, '').slice(0, 2) || '?';
  const dim = size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-10 h-10 rounded-xl';

  if (!src || failed) {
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
    <div className={cn(dim, 'shrink-0 overflow-hidden bg-white ring-1 ring-black/[0.08] flex items-center justify-center')}>
      <img
        src={src}
        alt={`${symbol} emblem`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

function InteractiveEquityCurve({ series, isPositive, onHoverPoint }) {
  const [activeIdx, setActiveIdx] = useState(null);

  if (!series || series.length < 2) {
    return (
      <div className="h-[116px] rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-white/80">Equity curve unlocks at 2+ trades</p>
          <p className="text-[11px] text-white/45 mt-0.5">
            Log one more trade or import a Zerodha / Groww CSV to scrub your live curve.
          </p>
        </div>
        <Activity className="w-5 h-5 text-white/25 shrink-0" />
      </div>
    );
  }

  const width = 560;
  const height = 116;
  const padX = 10;
  const padY = 14;
  const vals = series.map((pt) => pt.cumPnl);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const range = Math.max(100, maxVal - minVal);

  const coords = series.map((pt, idx) => {
    const x = padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
    const y = padY + ((maxVal - pt.cumPnl) / range) * (height - padY * 2);
    return { ...pt, x, y };
  });

  const linePath = coords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  const zeroY = padY + ((maxVal - 0) / range) * (height - padY * 2);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  const activeNode = activeIdx !== null ? coords[activeIdx] : coords[coords.length - 1];
  const stroke = isPositive ? '#34d399' : '#f87171';
  const gradId = isPositive ? 'ovCurvePos' : 'ovCurveNeg';

  const handleSelect = (idx) => {
    setActiveIdx(idx);
    onHoverPoint?.(idx !== null ? series[idx] : null);
  };

  return (
    <div
      className="relative select-none"
      onMouseLeave={() => handleSelect(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        aria-label="Interactive cumulative P&L curve"
        className="w-full h-[116px] overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {activeNode && (
          <line
            x1={activeNode.x}
            y1={padY}
            x2={activeNode.x}
            y2={height - padY}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1"
          />
        )}

        {coords.map((pt, idx) => (
          <g key={`${pt.symbol}-${idx}`}>
            <rect
              x={Math.max(0, pt.x - width / (coords.length * 2))}
              y={0}
              width={width / coords.length}
              height={height}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => handleSelect(idx)}
              onFocus={() => handleSelect(idx)}
            />
            {(idx === coords.length - 1 || activeIdx === idx) && (
              <>
                <circle cx={pt.x} cy={pt.y} r="7" fill={stroke} fillOpacity="0.22" />
                <circle cx={pt.x} cy={pt.y} r="3.5" fill={stroke} stroke="#101216" strokeWidth="1.5" />
              </>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function DisciplineRadialRing({ score = 100 }) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const ringColor = clamped >= 80 ? '#34d399' : clamped >= 55 ? '#fbbf24' : '#f87171';

  return (
    <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
      <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="8"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
        <span className="text-xl font-bold text-white leading-none">{clamped}</span>
        <span className="text-[10px] text-white/45 mt-0.5">/100</span>
      </div>
    </div>
  );
}

function RecentTradeRow({ trade, compact, onClick, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const pnlVal = Number(trade.pnl || 0);
  const isPos = pnlVal >= 0;
  const hasExit = trade.exit_price !== null && trade.exit_price !== undefined;
  const isOpenPending = !hasExit && pnlVal === 0;
  const isLong = trade.side === 'LONG';
  const savedStamp = formatSavedDateTime(trade.created_at, trade.session_date);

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
      setConfirming(false);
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
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <LogoEmblem symbol={trade.symbol} side={trade.side} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-[#111827] truncate">{trade.symbol}</span>
            <span className={cn('text-[11px] font-semibold uppercase', isLong ? 'text-[#00b386]' : 'text-[#dc2626]')}>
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
              {trade.status === 'CLOSED' ? 'Closed' : trade.status === 'REVIEW' ? 'Review' : 'Open'}
            </span>
          </div>
          <p className="text-xs text-[#6B7280] tabular-nums mt-0.5 flex flex-wrap items-center gap-x-1.5">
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
            confirming
              ? 'opacity-100'
              : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {confirming ? (
            <div className="inline-flex items-center gap-2 text-xs pl-1">
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                aria-label={`Confirm delete ${trade.symbol}`}
                className="font-semibold text-[#dc2626] hover:text-[#b91c1c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap rounded px-1 py-0.5"
              >
                <Check className="w-3.5 h-3.5" />
                Delete
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirming(false)}
                className="text-[#6B7280] hover:text-[#111827] cursor-pointer rounded px-1 py-0.5"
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
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6B7280] hover:text-[#0071e3] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              {onDelete && (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  aria-label={`Delete ${trade.symbol}`}
                  title="Delete trade"
                  className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#6B7280] hover:text-[#dc2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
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

function ChaiBriefModal({
  open,
  onClose,
  brief,
  briefLang,
  briefLoading,
  briefQuotaError,
  speakingBrief,
  scenarios,
  onGenerate,
  onToggleSpeak,
  onUpgrade,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="chai-brief-modal-title"
    >
      <div
        className="w-full max-w-2xl rounded-[28px] bg-white border border-black/[0.08] shadow-[0_24px_80px_rgba(15,23,42,0.22)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-[#EEF0F3] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="chai-brief-modal-title" className="text-lg font-semibold text-[#111827] flex items-center gap-2">
              <Coffee className="w-4 h-4 text-[#0071e3]" />
              8:45 AM Chai Brief
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              60-sec voice briefing across live NSE quotes &amp; crash stress guardrails
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-[#F3F4F6] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onGenerate('en')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors',
                  briefLang === 'en' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#6B7280] hover:text-[#111827]'
                )}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onGenerate('hi')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors',
                  briefLang === 'hi' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#6B7280] hover:text-[#111827]'
                )}
              >
                हिंदी
              </button>
            </div>
            {brief?.spokenScript && (
              <button
                type="button"
                onClick={onToggleSpeak}
                className="h-8 px-3 rounded-xl border border-[#E5E7EB] text-xs font-medium text-[#111827] hover:border-[#0071e3] hover:text-[#0071e3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {speakingBrief ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                {speakingBrief ? 'Stop' : 'Listen'}
              </button>
            )}
            <button
              type="button"
              disabled={briefLoading}
              onClick={() => onGenerate(briefLang)}
              className="h-8 px-3 rounded-xl border border-[#E5E7EB] text-xs font-medium text-[#374151] hover:text-[#111827] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', briefLoading && 'animate-spin')} />
              {briefLoading ? 'Preparing…' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Chai Brief"
              className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 max-h-[75vh] overflow-y-auto space-y-5">
          {briefLoading && !brief ? (
            <div className="py-10 text-center space-y-2">
              <RefreshCw className="w-5 h-5 text-[#0071e3] animate-spin mx-auto" />
              <p className="text-sm font-medium text-[#111827]">Pulling live NIFTY &amp; watched NSE quotes…</p>
              <p className="text-xs text-[#6B7280]">Personalizing your 60-second morning risk guardrail.</p>
            </div>
          ) : brief ? (
            <>
              <div className="space-y-2.5">
                <h3 className="text-base font-semibold text-[#111827]">{brief.headline}</h3>
                <p className="text-sm text-[#374151] leading-relaxed">{brief.spokenScript}</p>
                {brief.guardrailTip && (
                  <div className="rounded-2xl bg-[#EFF6FF] px-4 py-3 text-xs text-[#1D4ED8] font-medium">
                    Today&apos;s guardrail: {brief.guardrailTip}
                  </div>
                )}
              </div>

              {brief.watchItems?.length > 0 && (
                <div className="border-t border-[#EEF0F3] pt-4 space-y-2">
                  <p className="text-xs font-semibold text-[#6B7280]">Watched NSE Stocks</p>
                  <div className="divide-y divide-[#EEF0F3]">
                    {brief.watchItems.slice(0, 4).map((w, idx) => (
                      <div key={idx} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <span className="font-semibold text-[#111827] shrink-0">{w.symbol}</span>
                        <span className="text-[#4B5563] flex-1">{w.note}</span>
                        <span
                          className={cn(
                            'text-[11px] font-semibold shrink-0',
                            w.riskTone === 'CAUTION'
                              ? 'text-[#dc2626]'
                              : w.riskTone === 'WATCH'
                                ? 'text-[#b45309]'
                                : 'text-[#16a34a]'
                          )}
                        >
                          {w.riskTone}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {scenarios?.length > 0 && (
                <div className="border-t border-[#EEF0F3] pt-4 space-y-2 tabular-nums">
                  <p className="text-xs font-semibold text-[#6B7280]">Portfolio Crash Stress Preview</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {scenarios.slice(0, 2).map((sc) => (
                      <div key={sc.id} className="rounded-2xl bg-[#F8F9FB] px-4 py-3 text-xs">
                        <span className="text-[#374151] font-medium block truncate">{sc.name}</span>
                        <strong className={cn('text-sm block mt-0.5', sc.breachesLimit ? 'text-[#dc2626]' : 'text-[#b45309]')}>
                          {sc.drawdownPct}% ({sc.projectedPnlInr >= 0 ? '+' : '-'}{formatInr(Math.abs(sc.projectedPnlInr))})
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : briefQuotaError ? (
            <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-5 text-center space-y-3">
              <p className="text-sm font-semibold text-[#92400e]">{briefQuotaError}</p>
              {onUpgrade && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onUpgrade();
                  }}
                  className="h-9 px-4 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  Upgrade to Active Trader Pro (100/day)
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#111827]">Ready to brew your live NSE morning brief</p>
              <button
                type="button"
                onClick={() => onGenerate(briefLang)}
                className="h-10 px-5 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Coffee className="w-4 h-4" />
                Generate 8:45 AM Brief
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OverviewShowcaseView({
  trades = [],
  alerts = [],
  compactRows = false,
  diagnostics,
  circuitRules,
  onSelectTrade,
  onDeleteTrade,
  onCreateBatch,
  onOpenLogModal,
  onOpenImportModal,
  onNavigate,
  onNavigateAnalyzer,
}) {
  const prefersReducedMotion = useReducedMotion();
  const [activeLens, setActiveLens] = useState('pnl'); // 'pnl' | 'discipline' | 'shield'
  const [dockTab, setDockTab] = useState('trades'); // 'trades' | 'strategy' | 'watchers'
  const [hoveredCurvePoint, setHoveredCurvePoint] = useState(null);
  const [seedingSample, setSeedingSample] = useState(false);

  const [briefModalOpen, setBriefModalOpen] = useState(false);
  const [briefLang, setBriefLang] = useState('en');
  const [briefLoading, setBriefLoading] = useState(false);
  const [brief, setBrief] = useState(null);
  const [briefQuotaError, setBriefQuotaError] = useState('');
  const [speakingBrief, setSpeakingBrief] = useState(false);

  const sessionCue = useMemo(() => getIstSessionCue(), []);
  const todayCircuit = useMemo(
    () => computeTodayCircuitStatus(trades, circuitRules),
    [trades, circuitRules]
  );
  const disciplineScore = diagnostics?.disciplineScore ?? 100;
  const disciplineGrade = diagnostics?.disciplineGrade || 'Steady';
  const tiltSignals = diagnostics?.tiltSignals || [];
  const moneySaved = diagnostics?.moneySaved || {
    totalSavedInr: 0,
    skippedCount: 0,
    reducedCount: 0,
    flaggedTipsCount: 0,
  };
  const crashScenarios = diagnostics?.stressTest?.scenarios || [];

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

  const equitySeries = useMemo(() => {
    if (!Array.isArray(trades) || trades.length < 2) return [];
    const chronological = [...trades].sort((a, b) => {
      const aTime = String(a.created_at || a.session_date || '');
      const bTime = String(b.created_at || b.session_date || '');
      return aTime.localeCompare(bTime);
    });
    let running = 0;
    return chronological.map((t) => {
      running += Number(t.pnl || 0);
      return {
        symbol: t.symbol,
        date: formatSavedDateTime(t.created_at, t.session_date),
        tradePnl: Number(t.pnl || 0),
        cumPnl: running,
      };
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

  const handleGenerateBrief = async (langToUse = briefLang) => {
    setBriefLang(langToUse);
    setBriefModalOpen(true);
    setBriefLoading(true);
    setBriefQuotaError('');
    try {
      const res = await pulseApi.generateMorningBrief(langToUse);
      setBrief(res);
      toast.success('8:45 AM Chai Brief ready from live NSE market data.');
    } catch (err) {
      if (err?.code === 'QUOTA_EXCEEDED') {
        setBriefQuotaError(err.message);
      }
      toast.error(err.message);
    } finally {
      setBriefLoading(false);
    }
  };

  const handleToggleSpeak = () => {
    if (!window.speechSynthesis || !brief?.spokenScript) return;
    if (speakingBrief) {
      window.speechSynthesis.cancel();
      setSpeakingBrief(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(brief.spokenScript);
    utter.lang = brief.lang === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = 0.96;
    utter.onend = () => setSpeakingBrief(false);
    utter.onerror = () => setSpeakingBrief(false);
    setSpeakingBrief(true);
    window.speechSynthesis.speak(utter);
  };

  const displayNetPnl = hoveredCurvePoint ? hoveredCurvePoint.cumPnl : stats.netPnl;
  const pnlIsPositive = displayNetPnl >= 0;

  return (
    <div className="-mx-4 -my-5 px-4 py-6 sm:-mx-6 sm:-my-8 sm:px-6 sm:py-8 lg:-mx-10 lg:-my-10 lg:px-8 lg:py-8 bg-[#F4F5F7] min-h-[calc(100vh-80px)]">
      <div className="mx-auto max-w-[1160px] space-y-6">
        {/* 1. Calm Session Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#6B7280] flex items-center gap-2">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#00b386]" aria-hidden="true" />
              <span>{sessionCue}</span>
            </p>
            <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#111827] mt-1">
              Overview
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenImportModal}
              className="h-10 px-4 rounded-xl bg-white border border-black/[0.08] hover:border-black/[0.18] text-sm font-medium text-[#111827] inline-flex items-center gap-2 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileUp className="w-4 h-4 text-[#6B7280]" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={onOpenLogModal}
              className="h-10 px-4 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-[0_2px_8px_rgba(0,113,227,0.28)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Log trade
            </button>
          </div>
        </header>

        {/* 2. Tier 1 — Asymmetric Split Command Stage (Dark Portfolio Mirror + Interactive Pull Rail) */}
        <section aria-label="Trading performance and next focus" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* LEFT 7 COLS: High-Contrast Obsidian Focal Stage */}
          <div className="lg:col-span-7 relative rounded-[28px] bg-[#101216] text-white overflow-hidden shadow-[0_20px_50px_-24px_rgba(16,18,22,0.55)] flex flex-col justify-between">
            {/* Ambient subtle corner glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-40"
              style={{
                background:
                  activeLens === 'discipline'
                    ? 'radial-gradient(circle, rgba(251,191,36,0.28) 0%, transparent 70%)'
                    : activeLens === 'shield'
                      ? 'radial-gradient(circle, rgba(0,113,227,0.35) 0%, transparent 70%)'
                      : pnlIsPositive
                        ? 'radial-gradient(circle, rgba(52,211,153,0.28) 0%, transparent 70%)'
                        : 'radial-gradient(circle, rgba(248,113,113,0.28) 0%, transparent 70%)',
              }}
            />

            <div className="relative p-6 sm:p-7 space-y-6 flex-1 flex flex-col justify-between">
              {/* Lens Switcher Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Portfolio focus lens"
                  className="inline-flex rounded-xl bg-white/[0.07] p-1 border border-white/[0.06]"
                >
                  {[
                    { id: 'pnl', label: 'P&L Curve' },
                    { id: 'discipline', label: 'Discipline' },
                    { id: 'shield', label: 'Capital Shielded' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeLens === tab.id}
                      onClick={() => setActiveLens(tab.id)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0',
                        activeLens === tab.id
                          ? 'bg-white text-[#101216] shadow-xs font-semibold'
                          : 'text-white/65 hover:text-white'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <span className="text-[11px] text-white/50 tabular-nums">
                  {trades.length} total trade{trades.length === 1 ? '' : 's'}
                </span>
              </div>

              {/* Animated Lens Viewport */}
              <AnimatePresence mode="wait">
                {activeLens === 'pnl' && (
                  <motion.div
                    key="lens-pnl"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-5"
                  >
                    <div>
                      <p className="text-xs text-white/55 tabular-nums flex flex-wrap items-center gap-2">
                        {hoveredCurvePoint ? (
                          <>
                            <span className="text-white font-medium">{hoveredCurvePoint.symbol}</span>
                            <span aria-hidden="true">·</span>
                            <span>{hoveredCurvePoint.date}</span>
                            <span aria-hidden="true">·</span>
                            <span className={hoveredCurvePoint.tradePnl >= 0 ? 'text-[#34d399]' : 'text-[#f87171]'}>
                              Trade {hoveredCurvePoint.tradePnl >= 0 ? '+' : ''}
                              {formatInr(hoveredCurvePoint.tradePnl)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>Net Paper P&amp;L</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {stats.closedCount} closed · {stats.openCount} open · {stats.reviewCount} review
                            </span>
                          </>
                        )}
                      </p>

                      <div className="mt-2 flex flex-wrap items-baseline gap-3">
                        <p
                          className={cn(
                            'text-[38px] sm:text-[46px] font-bold tracking-[-0.03em] leading-none tabular-nums',
                            pnlIsPositive ? 'text-[#34d399]' : 'text-[#f87171]'
                          )}
                        >
                          {displayNetPnl >= 0 ? '+' : ''}
                          {formatInr(displayNetPnl)}
                        </p>
                      </div>
                    </div>

                    {trades.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-white">Start your paper trading ledger</p>
                          <p className="text-xs text-white/60 mt-0.5">
                            Import Zerodha / Groww CSV or try 3 sample NSE trades to unlock live curves &amp; AI audit.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {onCreateBatch && (
                            <button
                              type="button"
                              disabled={seedingSample}
                              onClick={handleLoadSample}
                              className="h-9 px-3.5 rounded-xl bg-white text-[#101216] hover:bg-white/90 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                            >
                              {seedingSample ? 'Loading…' : 'Try 3 sample trades'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <InteractiveEquityCurve
                        series={equitySeries}
                        isPositive={stats.netPnl >= 0}
                        onHoverPoint={setHoveredCurvePoint}
                      />
                    )}
                  </motion.div>
                )}

                {activeLens === 'discipline' && (
                  <motion.div
                    key="lens-discipline"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-col sm:flex-row items-start sm:items-center gap-5 py-2"
                  >
                    <DisciplineRadialRing score={disciplineScore} />
                    <div className="space-y-2 flex-1">
                      <p className="text-xs text-white/55">
                        Behavioral Discipline Grade · <span className="text-white font-semibold">{disciplineGrade}</span>
                      </p>
                      <h2 className="text-lg font-semibold text-white leading-snug">
                        {tiltSignals.length > 0
                          ? `${tiltSignals.length} habit leak${tiltSignals.length > 1 ? 's' : ''} costing your edge`
                          : 'Clean execution discipline across your logged trades'}
                      </h2>
                      <p className="text-xs text-white/65 leading-relaxed">
                        {tiltSignals.length > 0
                          ? `${tiltSignals[0].title}${tiltSignals[0].leakAmountInr > 0 ? ` — estimated -${formatInr(tiltSignals[0].leakAmountInr)} leak.` : '.'}`
                          : 'No revenge re-entries or overtrading clusters flagged yet. Keep respecting stop levels.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate('journal')}
                        className="pt-1 text-xs font-semibold text-[#60a5fa] hover:text-[#93c5fd] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        Inspect Mistake Autopsy in Journal
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}

                {activeLens === 'shield' && (
                  <motion.div
                    key="lens-shield"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-4 py-1"
                  >
                    <div>
                      <p className="text-xs text-white/55 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#60a5fa]" />
                        <span>Capital Shielded via AI Pre-Trade Guardrails</span>
                      </p>
                      <p className="mt-1.5 text-[38px] sm:text-[44px] font-bold tracking-[-0.03em] leading-none text-[#60a5fa] tabular-nums">
                        {formatInr(moneySaved.totalSavedInr)}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-xs tabular-nums">
                      <div className="rounded-xl bg-white/[0.05] px-3 py-2.5">
                        <p className="text-white/50">Trades Skipped</p>
                        <p className="mt-0.5 text-base font-semibold text-white">{moneySaved.skippedCount}</p>
                      </div>
                      <div className="rounded-xl bg-white/[0.05] px-3 py-2.5">
                        <p className="text-white/50">Size Halved</p>
                        <p className="mt-0.5 text-base font-semibold text-white">{moneySaved.reducedCount}</p>
                      </div>
                      <div className="rounded-xl bg-white/[0.05] px-3 py-2.5">
                        <p className="text-white/50">Tips Flagged</p>
                        <p className="mt-0.5 text-base font-semibold text-white">{moneySaved.flaggedTipsCount}</p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <div>
                        <span className="text-white/55">Today&apos;s Circuit Breaker: </span>
                        <strong className={todayCircuit.isLocked ? 'text-[#f87171]' : 'text-[#34d399]'}>
                          {todayCircuit.isLocked
                            ? 'LOCKED FOR TODAY'
                            : `${todayCircuit.remainingTrades}/${todayCircuit.rules.maxTradesPerDay} setups left`}
                        </strong>
                        <span className="text-white/55 ml-2">
                          · Stop cushion {formatInr(todayCircuit.remainingLossBudgetInr)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('journal')}
                        className="text-[11px] font-semibold text-white/80 hover:text-white underline cursor-pointer whitespace-nowrap"
                      >
                        What-If Simulator
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-white/55">
                        {crashScenarios[0]
                          ? `${crashScenarios[0].name}: ${crashScenarios[0].drawdownPct}% est. drawdown`
                          : 'Challenge your thesis with Bear counterpoints before sizing up.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => (onNavigateAnalyzer ? onNavigateAnalyzer('challenge') : onNavigate('analyzer'))}
                        className="text-xs font-semibold text-[#60a5fa] hover:text-[#93c5fd] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Run Devil&apos;s Advocate
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Interactive Micro-Bar inside Dark Card */}
            <div className="relative border-t border-white/10 grid grid-cols-3 divide-x divide-white/10 tabular-nums bg-white/[0.02]">
              <button
                type="button"
                onClick={() => setActiveLens('pnl')}
                className={cn(
                  'px-4 sm:px-6 py-3.5 text-left transition-colors cursor-pointer',
                  activeLens === 'pnl' ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'
                )}
              >
                <p className="text-[11px] text-white/50">Win Rate</p>
                <p className="mt-0.5 text-base font-semibold text-white">
                  {stats.winRate}%
                  <span className="text-[11px] font-normal text-white/45 ml-1.5">
                    ({stats.winCount}/{stats.closedCount})
                  </span>
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveLens('discipline')}
                className={cn(
                  'px-4 sm:px-6 py-3.5 text-left transition-colors cursor-pointer',
                  activeLens === 'discipline' ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'
                )}
              >
                <p className="text-[11px] text-white/50">Discipline</p>
                <p className="mt-0.5 text-base font-semibold text-white">
                  {disciplineScore}
                  <span className="text-[11px] font-normal text-white/45">/100</span>
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveLens('shield')}
                className={cn(
                  'px-4 sm:px-6 py-3.5 text-left transition-colors cursor-pointer',
                  activeLens === 'shield' ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'
                )}
              >
                <p className="text-[11px] text-white/50">Shielded</p>
                <p className="mt-0.5 text-base font-semibold text-[#60a5fa] truncate">
                  {formatInr(moneySaved.totalSavedInr)}
                </p>
              </button>
            </div>
          </div>

          {/* RIGHT 5 COLS: Interactive Feature Pull Rail */}
          <div className="lg:col-span-5 rounded-[28px] bg-white border border-black/[0.06] shadow-[0_1px_3px_rgba(16,24,40,0.04)] overflow-hidden flex flex-col justify-between divide-y divide-[#EEF0F3]">
            {/* Destination 1: AI Pre-Trade Shield */}
            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-3.5 hover:bg-[#FAFBFD] transition-colors">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0071e3] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Before you trade
                  </p>
                  <h2 className="text-base font-semibold text-[#111827]">
                    Stress-test any NSE stock or tip
                  </h2>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Fact-check Telegram hype against filings, or challenge your trade before risking ₹.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (onNavigateAnalyzer ? onNavigateAnalyzer('multi_agent_desk') : onNavigate('analyzer'))}
                  aria-label="Open AI Stock Analyzer"
                  className="h-9 w-9 rounded-full bg-[#EFF6FF] text-[#0071e3] hover:bg-[#0071e3] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => (onNavigateAnalyzer ? onNavigateAnalyzer('tip_check') : onNavigate('analyzer'))}
                  className="font-semibold text-[#0071e3] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Fact-Check Tip
                </button>
                <span className="text-[#D1D5DB]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => (onNavigateAnalyzer ? onNavigateAnalyzer('challenge') : onNavigate('analyzer'))}
                  className="font-medium text-[#374151] hover:text-[#111827] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Devil&apos;s Advocate
                </button>
                <span className="text-[#D1D5DB]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => (onNavigateAnalyzer ? onNavigateAnalyzer('multi_agent_desk') : onNavigate('analyzer'))}
                  className="font-medium text-[#374151] hover:text-[#111827] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Bull vs Bear Desk
                </button>
              </div>
            </div>

            {/* Destination 2: Mistake Autopsy & Broker CSV */}
            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-3.5 hover:bg-[#FAFBFD] transition-colors">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#d97706] flex items-center gap-1.5">
                    {tiltSignals.length > 0 ? <Flame className="w-3.5 h-3.5" /> : <Scale className="w-3.5 h-3.5" />}
                    {tiltSignals.length > 0 ? `${tiltSignals.length} Habit Leak Found` : 'Journal & Tax Split'}
                  </p>
                  <h2 className="text-base font-semibold text-[#111827]">
                    {tiltSignals.length > 0 ? tiltSignals[0].title : 'Audit fees, mistakes & CA tax turnover'}
                  </h2>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    {tiltSignals.length > 0 && tiltSignals[0].leakAmountInr > 0
                      ? `Estimated -${formatInr(tiltSignals[0].leakAmountInr)} leaked. Inspect exact losing sequences & STT drag.`
                      : 'Auto-FIFO Zerodha, Groww, Dhan & Upstox CSVs with exact STT, GST & Sec 43(5) CA export.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('journal')}
                  aria-label="Open Journal and Mistake Autopsy"
                  className="h-9 w-9 rounded-full bg-[#FFFBEB] text-[#b45309] hover:bg-[#b45309] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => onNavigate('journal')}
                  className="font-semibold text-[#111827] hover:text-[#0071e3] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Mistake Autopsy
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <span className="text-[#D1D5DB]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="font-medium text-[#6B7280] hover:text-[#111827] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Upload Broker CSV
                </button>
              </div>
            </div>

            {/* Destination 3: On-Demand 8:45 AM Chai Brief */}
            <button
              type="button"
              onClick={() => {
                if (!brief) {
                  handleGenerateBrief(briefLang);
                } else {
                  setBriefModalOpen(true);
                }
              }}
              className="p-5 sm:p-6 text-left flex items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#00b386] flex items-center gap-1.5">
                  <Coffee className="w-3.5 h-3.5" />
                  8:45 AM Chai Brief · EN / हिंदी
                </p>
                <h2 className="text-base font-semibold text-[#111827] truncate">
                  {brief ? brief.headline : 'Listen to 60-sec morning pulse & crash check'}
                </h2>
                <p className="text-xs text-[#6B7280] truncate">
                  {briefLoading ? 'Pulling live NSE quotes…' : 'Audio briefing across your watched stocks & guardrails'}
                </p>
              </div>
              <span className="h-9 px-3.5 rounded-xl bg-[#F3F4F6] group-hover:bg-[#111827] group-hover:text-white text-xs font-semibold text-[#111827] inline-flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap">
                {briefLoading ? 'Loading…' : brief ? 'Open' : 'Brief me'}
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>
        </section>

        {/* 3. Tier 2 — Unified Interactive Activity Dock (Recent Trades | Strategy Edge | Price Watchers) */}
        <section
          aria-label="Recent ledger activity"
          className="rounded-[28px] bg-white border border-black/[0.06] shadow-[0_1px_3px_rgba(16,24,40,0.04)] overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 border-b border-[#EEF0F3] flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Activity views" className="inline-flex rounded-xl bg-[#F3F4F6] p-1">
              {[
                { id: 'trades', label: `Recent Trades (${trades.length})` },
                { id: 'strategy', label: `Strategy Edge (${stats.setups.length})` },
                { id: 'watchers', label: `Price Watchers (${stats.activeAlerts})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={dockTab === t.id}
                  onClick={() => setDockTab(t.id)}
                  className={cn(
                    'px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0',
                    dockTab === t.id
                      ? 'bg-white text-[#111827] shadow-2xs font-semibold'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                dockTab === 'watchers'
                  ? onNavigate('alerts')
                  : dockTab === 'strategy'
                    ? onNavigate('analyzer')
                    : onNavigate('journal')
              }
              className="text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              {dockTab === 'watchers'
                ? 'Manage alerts'
                : dockTab === 'strategy'
                  ? 'Audit in AI Desk'
                  : `Open full Journal (${trades.length})`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {dockTab === 'trades' && (
            <div className="divide-y divide-[#EEF0F3]">
              {seedingSample && trades.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-[#6B7280]">Loading 3 sample NSE trades…</div>
              ) : trades.length === 0 ? (
                <div className="py-10 px-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#111827]">No trades logged yet</p>
                  <p className="text-xs text-[#6B7280] max-w-md mx-auto">
                    Log a manual NSE setup, import your Zerodha / Groww tradebook CSV, or explore with 3 sample trades.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onOpenLogModal}
                      className="h-9 px-4 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log first trade
                    </button>
                    <button
                      type="button"
                      onClick={onOpenImportModal}
                      className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] text-xs font-medium text-[#111827] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Import Broker CSV
                    </button>
                    {onCreateBatch && (
                      <button
                        type="button"
                        disabled={seedingSample}
                        onClick={handleLoadSample}
                        className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] text-xs font-medium text-[#4B5563] cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        Load 3 sample trades
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                trades.slice(0, 4).map((trade) => (
                  <RecentTradeRow
                    key={trade.id}
                    trade={trade}
                    compact={compactRows}
                    onClick={onSelectTrade}
                    onDelete={onDeleteTrade}
                  />
                ))
              )}
            </div>
          )}

          {dockTab === 'strategy' && (
            <div className="divide-y divide-[#EEF0F3]">
              {stats.setups.length === 0 ? (
                <div className="py-10 px-6 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#111827]">No strategy edge computed yet</p>
                  <p className="text-xs text-[#6B7280]">
                    Once you log or import trades, we rank setups by net P&amp;L and win rate.
                  </p>
                </div>
              ) : (
                stats.setups.slice(0, 5).map((item) => {
                  const hasRealized = item.closedCount > 0 || item.pnl !== 0;
                  const sharePct = hasRealized
                    ? Math.max(8, Math.round((Math.abs(Number(item.pnl || 0)) / maxAbsStrategyPnl) * 100))
                    : 18;
                  return (
                    <div
                      key={item.setup}
                      className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F9FAFB] transition-colors tabular-nums"
                    >
                      <div className="min-w-0 sm:w-56">
                        <p className="text-sm font-semibold text-[#111827] truncate">{item.setup}</p>
                        <p className="text-xs text-[#6B7280]">
                          {item.count} trade{item.count === 1 ? '' : 's'}
                          {item.closedCount > 0 ? ` · ${item.wins} win${item.wins === 1 ? '' : 's'}` : ''}
                        </p>
                      </div>

                      <div className="flex-1 h-2 rounded-full bg-[#EEF0F3] overflow-hidden" aria-hidden="true">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-200',
                            !hasRealized ? 'bg-[#0071e3]/40' : item.pnl >= 0 ? 'bg-[#16a34a]' : 'bg-[#dc2626]'
                          )}
                          style={{ width: `${sharePct}%` }}
                        />
                      </div>

                      <div className="sm:w-32 sm:text-right shrink-0">
                        {hasRealized ? (
                          <span className={cn('text-sm font-semibold inline-flex items-center gap-1', item.pnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                            {item.pnl >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                            {item.pnl >= 0 ? '+' : ''}
                            {formatInr(item.pnl)}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-[#0071e3]">Open setup</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {dockTab === 'watchers' && (
            <div className="divide-y divide-[#EEF0F3]">
              {alerts.length === 0 ? (
                <div className="py-10 px-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#111827]">No NSE price watchers configured</p>
                  <p className="text-xs text-[#6B7280]">
                    Set threshold alerts on breakouts or support floors so you never chase candles.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('alerts')}
                    className="h-9 px-4 rounded-xl bg-[#0071e3] hover:bg-[#0062c4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Set price watcher
                  </button>
                </div>
              ) : (
                alerts.slice(0, 4).map((al) => {
                  const isActive = Number(al.active) === 1;
                  return (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => onNavigate('alerts')}
                      className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F9FAFB] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <LogoEmblem symbol={al.symbol} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-sm font-semibold text-[#111827]">{al.symbol}</span>
                            <span className="font-medium text-[#0071e3] tabular-nums">
                              {al.condition} {formatIndex(al.target_value)}
                            </span>
                            {al.note && <span className="text-[#6B7280] truncate">· {al.note}</span>}
                          </div>
                        </div>
                      </div>
                      <span className={cn('text-xs font-semibold shrink-0', isActive ? 'text-[#16a34a]' : 'text-[#9CA3AF]')}>
                        {isActive ? 'Active' : 'Paused'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </section>
      </div>

      {/* Focused On-Demand 8:45 AM Chai Brief Modal */}
      <ChaiBriefModal
        open={briefModalOpen}
        onClose={() => {
          if (speakingBrief && window.speechSynthesis) {
            window.speechSynthesis.cancel();
            setSpeakingBrief(false);
          }
          setBriefModalOpen(false);
        }}
        brief={brief}
        briefLang={briefLang}
        briefLoading={briefLoading}
        briefQuotaError={briefQuotaError}
        speakingBrief={speakingBrief}
        scenarios={crashScenarios}
        onGenerate={handleGenerateBrief}
        onToggleSpeak={handleToggleSpeak}
        onUpgrade={() => onNavigate('settings')}
      />
    </div>
  );
}
