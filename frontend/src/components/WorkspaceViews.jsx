import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronRight,
  Download,
  FileUp,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { DualLayerBox, GlossaryTerm } from '@/components/ui/MetricExplainer';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import ResearchDeskHub from '@/components/ResearchDeskHub';
import { ActionAndScenariosInfographic, EpistemicBadge } from '@/components/ResearchInfographics';
import StockCompareView from '@/components/StockCompareView';
import { pulseApi, getStoredToken } from '@/lib/api';
import { cn, formatIndex, formatInr, formatSignedPct } from '@/lib/utils';
import { GlassAiButton } from '@/shaders/glass-ai-button/GlassAiButton';

const STATUS_BADGE = {
  OPEN: 'text-[#0071e3] bg-[#0071e3]/10',
  CLOSED: 'text-[#16a34a] bg-[#16a34a]/10',
  REVIEW: 'text-[#d97706] bg-[#d97706]/12',
};

function TradeRow({ trade, compact, onClick }) {
  const isPos = Number(trade.pnl || 0) >= 0;
  return (
    <button
      type="button"
      onClick={() => onClick(trade)}
      className={cn(
        'w-full flex items-center justify-between gap-4 text-left hover:bg-[#f5f5f7]/60 transition-colors rounded-2xl px-3 cursor-pointer',
        compact ? 'py-2.5' : 'py-3.5'
      )}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="h-10 w-10 rounded-2xl bg-[#f5f5f7] text-[#1d1d1f] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
          {trade.symbol.slice(0, 3)}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[#1d1d1f] truncate">{trade.symbol}</span>
            <span
              className={cn(
                'px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide',
                STATUS_BADGE[trade.status] || 'bg-[#e8e8ed] text-[#6e6e73]'
              )}
            >
              {trade.status}
            </span>
          </div>
          <p className="text-xs text-[#6e6e73] truncate tabular-nums">
            {trade.side} · {trade.setup} · {trade.quantity} qty @ {formatInr(trade.entry_price)}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0 tabular-nums">
        <div className="text-right">
          <p className={cn('text-sm font-semibold', isPos ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
            {trade.pnl >= 0 ? '+' : ''}
            {formatInr(trade.pnl)}
          </p>
          <p className="text-[11px] text-[#86868b]">{formatSignedPct(trade.pnl_pct)}</p>
        </div>
        <ChevronRight className="w-4 h-4 text-[#86868b]" />
      </div>
    </button>
  );
}

export function OverviewView({
  trades,
  alerts,
  compactRows,
  onSelectTrade,
  onOpenLogModal,
  onOpenImportModal,
  onNavigate,
}) {
  const stats = useMemo(() => {
    const netPnl = trades.reduce((acc, t) => acc + Number(t.pnl || 0), 0);
    const closed = trades.filter((t) => t.status === 'CLOSED');
    const wins = closed.filter((t) => Number(t.pnl || 0) > 0);
    const winRate = closed.length > 0 ? Math.round((wins.length / closed.length) * 100) : 0;
    const openCount = trades.filter((t) => t.status === 'OPEN').length;
    const reviewCount = trades.filter((t) => t.status === 'REVIEW').length;
    const activeAlerts = alerts.filter((a) => Number(a.active) === 1).length;
    const total = Math.max(1, trades.length);

    const setupMap = new Map();
    for (const t of trades) {
      const key = t.setup || 'Other';
      const cur = setupMap.get(key) || { setup: key, count: 0, pnl: 0 };
      cur.count += 1;
      cur.pnl += Number(t.pnl || 0);
      setupMap.set(key, cur);
    }
    const setups = Array.from(setupMap.values()).sort((a, b) => b.count - a.count);

    return {
      netPnl,
      winRate,
      openCount,
      closedCount: closed.length,
      reviewCount,
      activeAlerts,
      openPct: Math.round((openCount / total) * 100),
      closedPct: Math.round((closed.length / total) * 100),
      reviewPct: Math.max(0, 100 - Math.round((openCount / total) * 100) - Math.round((closed.length / total) * 100)),
      setups,
    };
  }, [trades, alerts]);

  return (
    <div className="space-y-8">
      {/* Top Action Strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6e6e73]">Session Performance Ledger</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
            Intraday Overview
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={onOpenImportModal}>
            <FileUp className="w-3.5 h-3.5" />
            Upload CSV
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenLogModal}>
            <Plus className="w-3.5 h-3.5" />
            Log trade
          </Button>
        </div>
      </div>

      {/* 4-Column Metric Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <p className="text-xs font-medium text-[#6e6e73]">Net Intraday P&L</p>
          <p
            className={cn(
              'mt-2 text-3xl sm:text-4xl font-semibold tracking-[-0.04em] tabular-nums',
              stats.netPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
            )}
          >
            {stats.netPnl >= 0 ? '+' : ''}
            {formatInr(stats.netPnl)}
          </p>
          <p className="mt-1.5 text-xs text-[#86868b] tabular-nums">{trades.length} logged setups</p>
        </div>

        <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <p className="text-xs font-medium text-[#6e6e73]">Closed Win Rate</p>
          <p className="mt-2 text-3xl sm:text-4xl font-semibold tracking-[-0.04em] text-[#1d1d1f] tabular-nums">
            {stats.winRate}%
          </p>
          <p className="mt-1.5 text-xs text-[#86868b] tabular-nums">{stats.closedCount} closed legs</p>
        </div>

        <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <p className="text-xs font-medium text-[#6e6e73]">Open & Review</p>
          <p className="mt-2 text-3xl sm:text-4xl font-semibold tracking-[-0.04em] text-[#1d1d1f] tabular-nums">
            {stats.openCount + stats.reviewCount}
          </p>
          <p className="mt-1.5 text-xs text-[#86868b] tabular-nums">
            {stats.openCount} active · {stats.reviewCount} audit
          </p>
        </div>

        <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <p className="text-xs font-medium text-[#6e6e73]">Live Price Alerts</p>
          <p className="mt-2 text-3xl sm:text-4xl font-semibold tracking-[-0.04em] text-[#0071e3] tabular-nums">
            {stats.activeAlerts}
          </p>
          <p className="mt-1.5 text-xs text-[#86868b]">NSE threshold watchers</p>
        </div>
      </div>

      {/* Proportional Segmented Breakdown Bar */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="text-xs font-semibold text-[#1d1d1f]">Ledger Status Distribution</p>
          <div className="flex items-center gap-4 text-xs text-[#6e6e73] tabular-nums">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#16a34a]" />
              Closed ({stats.closedCount})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0071e3]" />
              Open ({stats.openCount})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#d97706]" />
              Review ({stats.reviewCount})
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#f5f5f7] overflow-hidden flex gap-0.5">
          <div className="h-full bg-[#16a34a] transition-all" style={{ width: `${stats.closedPct}%` }} />
          <div className="h-full bg-[#0071e3] transition-all" style={{ width: `${stats.openPct}%` }} />
          <div className="h-full bg-[#d97706] transition-all" style={{ width: `${stats.reviewPct}%` }} />
        </div>
      </div>

      {/* 12-Column Bento: 7 Recent Trades + 5 Setup Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#1d1d1f]">Recent Intraday Trades</h2>
              <p className="text-xs text-[#86868b]">Select any row to open the inspector drawer.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('journal')}
              className="text-xs font-medium text-[#0071e3] hover:underline cursor-pointer"
            >
              View all ({trades.length})
            </button>
          </div>

          <div className="divide-y divide-black/[0.04]">
            {trades.slice(0, 6).map((t) => (
              <TradeRow key={t.id} trade={t} compact={compactRows} onClick={onSelectTrade} />
            ))}
            {trades.length === 0 && (
              <p className="py-10 text-center text-sm text-[#86868b]">
                No trades logged yet. Click Log trade to record your first intraday position.
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#1d1d1f]">Playbook Mix</h2>
              <p className="text-xs text-[#86868b]">Performance grouped by setup tag</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analyzer')}
              className="text-xs font-medium text-[#0071e3] hover:underline cursor-pointer"
            >
              AI Audit
            </button>
          </div>

          <div className="space-y-4">
            {stats.setups.map((item) => {
              const pct = Math.round((item.count / Math.max(1, trades.length)) * 100);
              return (
                <div key={item.setup} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-medium text-[#1d1d1f]">{item.setup}</span>
                    <span className={cn('font-semibold', item.pnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                      {item.pnl >= 0 ? '+' : ''}
                      {formatInr(item.pnl)} ({item.count})
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#f5f5f7] overflow-hidden">
                    <div className="h-full rounded-full bg-[#0071e3]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* AI Analyzer Glass Launch Stage */}
      <div className="rounded-3xl bg-white p-6 sm:p-7 shadow-[0_2px_16px_rgba(0,0,0,0.04)] grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-5 space-y-2.5">
          <p className="text-xs font-semibold tracking-wider text-[#0071e3] uppercase">
            AI Research & Debate Hub
          </p>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-[#1d1d1f]">
            Run a multi-model trade & symbol audit
          </h2>
          <p className="text-xs sm:text-sm leading-relaxed text-[#6e6e73]">
            Activate the glass AI trigger to play the particle burst and jump directly into 6-analyst research, stock comparison, or quick equity audit.
          </p>
        </div>
        <div className="lg:col-span-7">
          <div className="h-[220px] sm:h-[250px] w-full rounded-2xl overflow-hidden bg-[#a8b0bd] border border-black/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_8px_24px_rgba(15,23,42,0.08)]">
            <div className="shader-frame">
              <GlassAiButton
                onActivate={() => {
                  const reduced =
                    typeof window !== 'undefined' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  window.setTimeout(() => onNavigate('analyzer'), reduced ? 80 : 800);
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function JournalView({
  trades,
  compactRows,
  onSelectTrade,
  onOpenLogModal,
  onOpenImportModal,
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [setupFilter, setSetupFilter] = useState('ALL');
  const [sideFilter, setSideFilter] = useState('ALL');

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6e6e73]">Searchable Execution Ledger</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
            Trade Journal
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={onOpenImportModal}>
            <FileUp className="w-3.5 h-3.5" />
            Upload CSV
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenLogModal}>
            <Plus className="w-3.5 h-3.5" />
            Log trade
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-3xl bg-white p-5 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search symbol, setup, or notes…"
            className="pl-10"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Status Pill Tabs */}
          <div className="glass-pill-track inline-flex rounded-full bg-[#e4e9f2]/65 border border-white/75 ring-1 ring-black/[0.05] p-1 gap-0.5">
            {['ALL', 'OPEN', 'CLOSED', 'REVIEW'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={cn(
                  'glass-btn h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
                  statusFilter === st
                    ? 'glass-pill-active bg-white/84 text-[#1d1d1f] border-white/95'
                    : 'bg-transparent border-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white/55'
                )}
              >
                {st === 'ALL' ? 'All' : st}
              </button>
            ))}
          </div>

          <Select value={sideFilter} onChange={(e) => setSideFilter(e.target.value)}>
            <option value="ALL">All sides</option>
            <option value="LONG">LONG</option>
            <option value="SHORT">SHORT</option>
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

      {/* Full Interactive List */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <div className="flex items-center justify-between mb-3 text-xs text-[#86868b] tabular-nums">
          <span>Showing {filtered.length} of {trades.length} entries</span>
          <span>Click any row to edit exit or notes</span>
        </div>

        <div className="divide-y divide-black/[0.04]">
          {filtered.map((t) => (
            <TradeRow key={t.id} trade={t} compact={compactRows} onClick={onSelectTrade} />
          ))}
          {filtered.length === 0 && (
            <p className="py-12 text-center text-sm text-[#86868b]">
              No matching trades found for the current filters.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function AlertsView({ alerts, onCreateAlert, onToggleAlert, onDeleteAlert }) {
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [condition, setCondition] = useState('ABOVE');
  const [targetValue, setTargetValue] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onCreateAlert({
        symbol: symbol.trim().toUpperCase(),
        condition,
        target_value: Number(targetValue),
        note,
      });
      toast.success(`Price alert created for ${symbol.trim().toUpperCase()}.`);
      setTargetValue('');
      setNote('');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[#6e6e73]">Threshold Watchlist</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
          NSE Price Alerts
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-4"
        >
          <h2 className="text-base font-semibold text-[#1d1d1f]">Create New Alert</h2>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol</label>
            <SymbolSearchInput
              required
              placeholder="RELIANCE, INFY, TRENT or NIFTY 50"
              value={symbol}
              onChange={setSymbol}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Condition</label>
              <Select value={condition} onChange={(e) => setCondition(e.target.value)} className="w-full">
                <option value="ABOVE">Crosses ABOVE</option>
                <option value="BELOW">Crosses BELOW</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target Level</label>
              <Input
                type="number"
                step="0.05"
                required
                placeholder="26000"
                className="tabular-nums"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Desk Note</label>
            <Input
              placeholder="Opening range breakout trigger..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            <Bell className="w-4 h-4" />
            {submitting ? 'Adding alert…' : 'Set threshold alert'}
          </Button>
        </form>

        <div className="lg:col-span-7 rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] space-y-3">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-base font-semibold text-[#1d1d1f]">Configured Watchers</h2>
            <span className="text-xs text-[#86868b] tabular-nums">{alerts.length} total</span>
          </div>

          <div className="divide-y divide-black/[0.04]">
            {alerts.map((al) => {
              const active = Number(al.active) === 1;
              return (
                <div key={al.id} className="py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-semibold text-[#1d1d1f]">{al.symbol}</span>
                      <span className="text-xs font-medium text-[#0071e3] tabular-nums">
                        {al.condition} {formatIndex(al.target_value)}
                      </span>
                      {Number(al.triggered) === 1 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#16a34a]/10 text-[#16a34a] text-[10px] font-semibold">
                          TRIGGERED
                        </span>
                      )}
                    </div>
                    {al.note && <p className="text-xs text-[#6e6e73] mt-1 truncate">{al.note}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleAlert(al.id, !active)}
                      className={cn(
                        'glass-btn h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border',
                        active
                          ? 'bg-[#16a34a]/16 text-[#15803d] border-[#86efac]/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_6px_16px_rgba(22,163,74,0.16)]'
                          : 'bg-white/58 text-[#6e6e73] border-white/80 ring-1 ring-black/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_4px_12px_rgba(15,23,42,0.06)] hover:text-[#1d1d1f] hover:bg-white/82'
                      )}
                    >
                      {active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(al.id)}
                      aria-label="Delete alert"
                      className="h-8 w-8 rounded-full bg-[#f5f5f7] text-[#6e6e73] hover:text-[#dc2626] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {alerts.length === 0 && (
              <p className="py-10 text-center text-sm text-[#86868b]">No price alerts configured yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiAnalyzerView({ seedTrade }) {
  const [mode, setMode] = useState(seedTrade ? 'trade_review' : 'multi_agent_desk');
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
      if (res.insufficientData) {
        toast.warning(`Insufficient verified exchange data for ${res.symbol}. Directional advice withheld.`);
      } else {
        toast.success(`Gemini audit ready for ${res.symbol}.`);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-[#6e6e73]">Signal Desk · NSE Live Research & Paper Simulation</p>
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
                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                      <span className="font-semibold text-[#0071e3]">{report.symbol}</span>
                      <span className="text-[#86868b]">·</span>
                      <span className="text-[#6e6e73]">{report.quote?.lastPrice ? formatInr(report.quote.lastPrice) : 'Price unavailable'}</span>
                      <span className="text-[#86868b]">·</span>
                      <span className="text-[#6e6e73]">{report.quote?.source || '—'}</span>
                      <span className="text-[#86868b]">·</span>
                      <span className="text-[#86868b]">{report.modelUsed}</span>
                    </div>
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

                  {report.quantSnapshot?.metrics && (
                    <div className="grid grid-cols-3 sm:grid-cols-6 border border-black/[0.06] rounded-2xl divide-x divide-black/[0.06] text-xs tabular-nums">
                      <div className="p-2.5">
                        <span className="text-[10px] text-[#86868b] block">20D Ret</span>
                        <span className="font-semibold text-[#1d1d1f]">
                          {report.quantSnapshot.metrics.returnsPct?.['20d'] !== undefined ? `${report.quantSnapshot.metrics.returnsPct['20d']}%` : '—'}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <GlossaryTerm term="Relative strength" label="vs NIFTY" className="text-[10px] text-[#86868b]" />
                        <span className="font-semibold text-[#1d1d1f] block">
                          {report.quantSnapshot.metrics.excessReturnVsNifty20dPct !== undefined ? `${report.quantSnapshot.metrics.excessReturnVsNifty20dPct}%` : '—'}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <GlossaryTerm term="RSI" label="RSI-14" className="text-[10px] text-[#86868b]" />
                        <span className="font-semibold text-[#1d1d1f] block">{report.quantSnapshot.metrics.rsi14 ?? '—'}</span>
                      </div>
                      <div className="p-2.5">
                        <GlossaryTerm term="Volatility" label="20D Vol" className="text-[10px] text-[#86868b]" />
                        <span className="font-semibold text-[#1d1d1f] block">
                          {report.quantSnapshot.metrics.annualizedVolatility20dPct !== undefined ? `${report.quantSnapshot.metrics.annualizedVolatility20dPct}%` : '—'}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <GlossaryTerm term="Drawdown" label="Max DD" className="text-[10px] text-[#86868b]" />
                        <span className="font-semibold text-[#1d1d1f] block">
                          {report.quantSnapshot.metrics.maxDrawdownPct !== undefined ? `${report.quantSnapshot.metrics.maxDrawdownPct}%` : '—'}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <GlossaryTerm term="Beta" label="Beta" className="text-[10px] text-[#86868b]" />
                        <span className="font-semibold text-[#1d1d1f] block">{report.quantSnapshot.metrics.betaVsNifty50 ?? '—'}</span>
                      </div>
                    </div>
                  )}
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

export function SettingsView({ user, onUpdatePreferences }) {
  const prefs = user?.preferences || {};
  const [busyKey, setBusyKey] = useState('');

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
      toast.success(`Exported ${format.toUpperCase()} ledger.`);
    } catch (err) {
      toast.error(err.message);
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-medium text-[#6e6e73]">Profile & Data Portability</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#1d1d1f] mt-1">
          Workspace Settings
        </h1>
      </div>

      {/* Trader Profile Card */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-full bg-[#1d1d1f] text-white font-semibold text-base flex items-center justify-center uppercase">
            {(user?.displayName || 'DT').slice(0, 2)}
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#1d1d1f]">{user?.displayName || 'Demo Trader'}</h2>
            <p className="text-xs text-[#6e6e73]">{user?.email}</p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full bg-[#f5f5f7] text-xs font-medium text-[#6e6e73] capitalize">
          {user?.authMode || 'demo'} session
        </span>
      </div>

      {/* Preference Toggles */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] divide-y divide-black/[0.06]">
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

      {/* Export Controls */}
      <div className="rounded-3xl bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1d1d1f]">Export Trade Ledger</h3>
          <p className="text-xs text-[#6e6e73] mt-0.5">
            Download your complete intraday history as structured JSON or spreadsheet-ready CSV.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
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
