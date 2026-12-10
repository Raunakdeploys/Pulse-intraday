import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Newspaper,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { DualLayerBox, GlossaryTerm, ReadMoreDisclosure } from '@/components/ui/MetricExplainer';
import { buildEvidenceQualityStats, unwrapMetricNumber } from '@/lib/financialExplainers';
import { compute52WeekMetrics, computePeakDistance, validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatInr, formatSignedPct } from '@/lib/utils';

function formatCompactInr(val) {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L`;
  return formatInr(num);
}

const EPISTEMIC_BADGE_STYLE = {
  VERIFIED: 'bg-[#16a34a]/10 text-[#16a34a]',
  'VERIFIED FACT': 'bg-[#16a34a]/10 text-[#16a34a]',
  CALCULATED: 'bg-[#0071e3]/10 text-[#0071e3]',
  'VERIFIED CALCULATION': 'bg-[#0071e3]/10 text-[#0071e3]',
  'SUPPORTED INFERENCE': 'bg-[#0ea5e9]/10 text-[#0284c7]',
  UNVERIFIED: 'bg-[#d97706]/12 text-[#92400e]',
  UNSUPPORTED: 'bg-[#d97706]/12 text-[#92400e]',
  CONTESTED: 'bg-[#dc2626]/10 text-[#dc2626]',
  UNAVAILABLE: 'bg-[#e5e7eb] text-[#6e6e73]',
  UNVERIFIABLE: 'bg-[#e5e7eb] text-[#6e6e73]',
};

const EPISTEMIC_DISPLAY = {
  VERIFIED: 'VERIFIED FACT',
  CALCULATED: 'VERIFIED CALCULATION',
  UNVERIFIED: 'UNSUPPORTED',
  UNAVAILABLE: 'UNVERIFIABLE',
};

export function EpistemicBadge({ label }) {
  const raw = String(label || 'UNAVAILABLE').toUpperCase();
  const display = EPISTEMIC_DISPLAY[raw] || raw;
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase shrink-0',
        EPISTEMIC_BADGE_STYLE[raw] || EPISTEMIC_BADGE_STYLE[display] || EPISTEMIC_BADGE_STYLE.UNAVAILABLE
      )}
    >
      {display}
    </span>
  );
}

/* 1. MARKET OVERVIEW: Big Highlighted Stock vs NIFTY 50 Visual Story (Zero duplicate quote mini-cards) */
export function MarketOverviewInfographic({ symbol, bench, analytics, marketBreadth }) {
  const series = analytics?.chartSeries || [];
  const [hoverIdx, setHoverIdx] = useState(null);

  const chart = useMemo(() => {
    const valid = series.filter((d) => Number.isFinite(d.stockIndexed));
    if (valid.length < 3) return null;
    const hasBench = valid.some((d) => Number.isFinite(d.benchmarkIndexed));
    let minV = Infinity;
    let maxV = -Infinity;
    for (const d of valid) {
      if (d.stockIndexed < minV) minV = d.stockIndexed;
      if (d.stockIndexed > maxV) maxV = d.stockIndexed;
      if (hasBench && Number.isFinite(d.benchmarkIndexed)) {
        if (d.benchmarkIndexed < minV) minV = d.benchmarkIndexed;
        if (d.benchmarkIndexed > maxV) maxV = d.benchmarkIndexed;
      }
    }
    const pad = Math.max(1.5, (maxV - minV) * 0.14);
    const yMin = minV - pad;
    const yMax = maxV + pad;
    const w = 760;
    const h = 250;
    const pl = 44;
    const pr = 16;
    const pt = 18;
    const pb = 28;
    const iw = w - pl - pr;
    const ih = h - pt - pb;
    const toX = (i) => pl + (i / Math.max(1, valid.length - 1)) * iw;
    const toY = (v) => pt + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * ih;

    const stockPts = valid.map((d, i) => `${toX(i).toFixed(1)},${toY(d.stockIndexed).toFixed(1)}`).join(' ');
    const areaPts = `${toX(0).toFixed(1)},${(h - pb).toFixed(1)} ${stockPts} ${toX(valid.length - 1).toFixed(1)},${(h - pb).toFixed(1)}`;
    const benchPts = hasBench
      ? valid
          .filter((d) => Number.isFinite(d.benchmarkIndexed))
          .map((d) => {
            const idx = valid.indexOf(d);
            return `${toX(idx).toFixed(1)},${toY(d.benchmarkIndexed).toFixed(1)}`;
          })
          .join(' ')
      : '';

    return { valid, hasBench, yMin, yMax, w, h, pl, pr, pt, pb, toX, toY, stockPts, areaPts, benchPts };
  }, [series]);

  const activePoint = chart && hoverIdx !== null ? chart.valid[hoverIdx] : chart?.valid?.[chart.valid.length - 1];

  const adv = marketBreadth?.advances ?? 0;
  const dec = marketBreadth?.declines ?? 0;
  const totalBreadth = adv + dec;
  const advPct = totalBreadth > 0 ? Math.round((adv / totalBreadth) * 100) : null;

  const excess20 = analytics?.metrics?.benchmarkRelative20d?.sufficient
    ? analytics.metrics.benchmarkRelative20d.value.excessReturn20d * 100
    : analytics?.metrics?.excessReturnVsNifty20dPct ?? null;
  const stock20Pct = analytics?.metrics?.return20d?.sufficient
    ? analytics.metrics.return20d.value * 100
    : analytics?.metrics?.returnsPct?.['20d'] ?? null;
  const nifty20Pct =
    stock20Pct !== null && excess20 !== null ? stock20Pct - excess20 : null;

  const isAhead = (excess20 ?? 0) >= 0;

  return (
    <div className="space-y-6">
      {/* BIG HIGHLIGHTED BENCHMARK HERO CANVAS */}
      <div
        className={cn(
          'rounded-3xl p-4 sm:p-6 lg:p-8 border space-y-6',
          excess20 === null
            ? 'bg-[#fafafa] border-black/[0.06]'
            : isAhead
              ? 'bg-gradient-to-br from-[#f0fdf4] via-white to-[#f8fafc] border-[#16a34a]/20'
              : 'bg-gradient-to-br from-[#fef2f2] via-white to-[#f8fafc] border-[#dc2626]/20'
        )}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Hero Story */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73]">
              <GlossaryTerm term="Relative strength" label="4-Week Market Race" className="font-semibold text-[#0071e3]" />
              {bench?.lastPrice && (
                <>
                  <span>·</span>
                  <span className="tabular-nums">NIFTY 50 at {bench.lastPrice.toLocaleString('en-IN')}</span>
                </>
              )}
            </div>

            <div className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-[-0.04em] tabular-nums">
              {excess20 !== null ? (
                <span className={isAhead ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                  {isAhead ? `+${excess20.toFixed(2)}% Ahead` : `${Math.abs(excess20).toFixed(2)}% Behind`}
                </span>
              ) : (
                <span className="text-[#6e6e73] text-2xl">Aligned Comparison Pending</span>
              )}
            </div>

            <p className="text-sm sm:text-base text-[#3a3a3c] leading-relaxed">
              {excess20 === null
                ? `We need 21 date-matched closing sessions between ${symbol} and NIFTY 50 to measure fair relative performance.`
                : isAhead
                  ? `Over the last 20 trading days, ${symbol} outperformed India’s NIFTY 50 benchmark by ${excess20.toFixed(2)} percentage points.`
                  : `Over the last 20 trading days, ${symbol} trailed the broad NIFTY 50 market index by ${Math.abs(excess20).toFixed(2)} percentage points.`}
            </p>
          </div>

          {/* Right Visual Head-to-Head Return & Market Breadth Bars */}
          <div className="lg:col-span-7 space-y-4 tabular-nums">
            {stock20Pct !== null && nifty20Pct !== null && (
              <div className="rounded-2xl bg-white/90 border border-black/[0.06] p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#1d1d1f]">
                  <span>20-Session Return Comparison</span>
                  <span className="text-[#6e6e73] font-normal">Identical trading dates</span>
                </div>

                {/* Stock bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#1d1d1f]">{symbol}</span>
                    <span className={cn('font-bold', stock20Pct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                      {stock20Pct >= 0 ? '+' : ''}
                      {stock20Pct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                    <div
                      className={cn('h-full rounded-full', stock20Pct >= 0 ? 'bg-[#16a34a]' : 'bg-[#dc2626]')}
                      style={{ width: `${Math.min(100, Math.max(6, Math.abs(stock20Pct) * 6))}%` }}
                    />
                  </div>
                </div>

                {/* Benchmark bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-[#6e6e73]">NIFTY 50 Benchmark</span>
                    <span className={cn('font-bold', nifty20Pct >= 0 ? 'text-[#0071e3]' : 'text-[#dc2626]')}>
                      {nifty20Pct >= 0 ? '+' : ''}
                      {nifty20Pct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                    <div
                      className={cn('h-full rounded-full', nifty20Pct >= 0 ? 'bg-[#0071e3]' : 'bg-[#94a3b8]')}
                      style={{ width: `${Math.min(100, Math.max(6, Math.abs(nifty20Pct) * 6))}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {advPct !== null && (
              <div className="rounded-2xl bg-white/90 border border-black/[0.06] px-4 sm:px-5 py-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1d1d1f]">Today’s NIFTY 50 Market Mood</span>
                  <span className="text-[#6e6e73]">
                    <strong className="text-[#16a34a]">{adv} rising</strong> ·{' '}
                    <strong className="text-[#dc2626]">{dec} falling</strong> ({advPct}% positive)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#dc2626]/30 overflow-hidden">
                  <div className="h-full rounded-full bg-[#16a34a]" style={{ width: `${advPct}%` }} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Integrated Large Indexed Growth Chart (₹100 Investment Comparison) */}
        <div className="pt-4 border-t border-black/[0.07] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#1d1d1f]">
                If You Invested ₹100: {symbol} vs NIFTY 50
              </h3>
              <p className="text-xs text-[#6e6e73]">
                Both lines start at ₹100 on day 1 so you can see immediately which one grew faster.
              </p>
            </div>

            {activePoint && (
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums bg-white border border-black/[0.06] px-3.5 py-2 rounded-xl">
                <span className="font-medium text-[#6e6e73]">{activePoint.date}</span>
                <span className="text-[#0071e3] font-bold">
                  {symbol}: ₹{activePoint.stockIndexed?.toFixed(1)}
                </span>
                {Number.isFinite(activePoint.benchmarkIndexed) && (
                  <span className="text-[#6e6e73] font-semibold">
                    NIFTY 50: ₹{activePoint.benchmarkIndexed.toFixed(1)}
                  </span>
                )}
              </div>
            )}
          </div>

          {chart ? (
            <div className="w-full overflow-x-auto no-scrollbar">
              <svg
                viewBox={`0 0 ${chart.w} ${chart.h}`}
                className="w-full min-w-[460px] sm:min-w-0 h-52 sm:h-64 md:h-68 select-none"
                onMouseLeave={() => setHoverIdx(null)}
              >
                <defs>
                  <linearGradient id={`inf-idx-${symbol}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0071e3" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#0071e3" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                <line
                  x1={chart.pl}
                  y1={chart.toY(100)}
                  x2={chart.w - chart.pr}
                  y2={chart.toY(100)}
                  stroke="rgba(0,0,0,0.16)"
                  strokeDasharray="4 4"
                />
                <text x={4} y={chart.pt + 10} fontSize="10" fill="#86868b">
                  ₹{chart.yMax.toFixed(0)}
                </text>
                <text x={4} y={chart.toY(100) + 3} fontSize="10" fill="#86868b">
                  ₹100
                </text>
                <text x={4} y={chart.h - chart.pb} fontSize="10" fill="#86868b">
                  ₹{chart.yMin.toFixed(0)}
                </text>

                <polygon fill={`url(#inf-idx-${symbol})`} points={chart.areaPts} />

                {chart.benchPts && (
                  <polyline
                    fill="none"
                    stroke="#86868b"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                    points={chart.benchPts}
                  />
                )}
                <polyline fill="none" stroke="#0071e3" strokeWidth="2.8" strokeLinecap="round" points={chart.stockPts} />

                {hoverIdx !== null && chart.valid[hoverIdx] && (
                  <>
                    <line
                      x1={chart.toX(hoverIdx)}
                      y1={chart.pt}
                      x2={chart.toX(hoverIdx)}
                      y2={chart.h - chart.pb}
                      stroke="#0071e3"
                      strokeOpacity="0.3"
                    />
                    <circle
                      cx={chart.toX(hoverIdx)}
                      cy={chart.toY(chart.valid[hoverIdx].stockIndexed)}
                      r="5"
                      fill="#0071e3"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </>
                )}

                {chart.valid.map((_, i) => (
                  <rect
                    key={i}
                    x={chart.toX(i) - (chart.w - chart.pl - chart.pr) / Math.max(2, chart.valid.length * 2)}
                    y={chart.pt}
                    width={(chart.w - chart.pl - chart.pr) / Math.max(1, chart.valid.length - 1)}
                    height={chart.h - chart.pt - chart.pb}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoverIdx(i)}
                  />
                ))}

                <text x={chart.pl} y={chart.h - 6} fontSize="11" fill="#86868b">
                  {chart.valid[0]?.date}
                </text>
                <text x={chart.w - chart.pr} y={chart.h - 6} fontSize="11" fill="#86868b" textAnchor="end">
                  {chart.valid[chart.valid.length - 1]?.date}
                </text>
              </svg>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#f5f5f7] p-8 text-center text-sm text-[#6e6e73]">
              Aligned historical closing bars are currently unavailable to plot the relative performance chart.
            </div>
          )}

          <ReadMoreDisclosure label="Read more: Why compare against NIFTY 50 instead of looking at price alone?">
            <p>
              Even a stock going up 5% can be a weak investment if the overall Indian market (NIFTY 50) went up 10% over the same period with lower risk. Comparing {symbol} side-by-side against NIFTY 50 over identical trading dates reveals whether buyers truly prefer this business over a simple index fund.
            </p>
            <p className="text-xs text-[#6e6e73]">
              <strong>Blue solid line:</strong> ₹100 invested in {symbol}. <strong>Dashed gray line:</strong> ₹100 invested in NIFTY 50.
            </p>
          </ReadMoreDisclosure>
        </div>
      </div>
    </div>
  );
}

/* 2. FUNDAMENTAL HEALTH: Big Highlighted Financial Scorecard & Clean Revenue/Profit Visuals */
export function FundamentalHealthInfographic({
  symbol,
  sector,
  fundamentals,
  fundamentalsHistory = [],
  corporateActions = [],
  skills = null,
  sectorAudit = null,
  onSelectEvidence,
  evidenceById,
}) {
  const isBank = sectorAudit?.framework?.code === 'BANKING_FINANCE' || /bank|financial/i.test(sector || '');
  const isTelecom = sectorAudit?.framework?.code === 'TELECOM' || /telecom|wireless/i.test(sector || '');
  const earningsSkill = skills?.earnings_review;
  const valSkill = skills?.valuation_review;
  const bsSkill = skills?.balance_sheet_review;

  const hasStructured = Boolean(fundamentals);
  const revTrend = fundamentalsHistory.filter((f) => f.revenue !== null || f.netProfit !== null);
  const maxRev = Math.max(1, ...revTrend.map((f) => Math.max(Number(f.revenue || 0), Number(f.netProfit || 0))));

  return (
    <div className="space-y-6">
      {sectorAudit && (
        <div className="rounded-3xl bg-white border border-black/[0.06] p-4 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0071e3] block">
                Sector-Specific Fundamental Framework
              </span>
              <h3 className="text-base font-bold text-[#1d1d1f]">
                {sectorAudit.framework?.label || 'General Listed Equity'} Checklist ({sectorAudit.availableCount}/{sectorAudit.totalChecked} verified)
              </h3>
            </div>
            <EpistemicBadge label={sectorAudit.availableCount >= 4 ? 'VERIFIED' : sectorAudit.availableCount > 0 ? 'UNVERIFIED' : 'UNAVAILABLE'} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-black/[0.05] tabular-nums">
            {(sectorAudit.checklist || []).map((item) => (
              <div key={item.metric} className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] text-[#6e6e73] truncate">{item.label || item.metric}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-sm font-bold text-[#1d1d1f] truncate">
                    {item.value !== null && item.value !== undefined ? item.value : '—'}
                  </span>
                  <EpistemicBadge label={item.status} />
                </div>
              </div>
            ))}
          </div>
          {sectorAudit.honestGapDisclosure && (
            <p className="text-xs text-[#6e6e73] leading-relaxed">{sectorAudit.honestGapDisclosure}</p>
          )}
        </div>
      )}

      {hasStructured ? (
        <div className="rounded-3xl bg-gradient-to-br from-[#f8fafc] to-[#f1f5f9] border border-black/[0.06] p-4 sm:p-6 lg:p-8 space-y-6">
          {/* Open Highlighted Valuation & Profitability Band (No cramped sub-cards) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 pb-6 border-b border-black/[0.07] tabular-nums">
            <div>
              <GlossaryTerm term="P/E" label="P/E Ratio" currentValue={fundamentals.peRatio ?? 'N/A'} className="text-xs font-medium text-[#6e6e73]" />
              <p className="mt-1 text-3xl sm:text-4xl font-bold tracking-tight text-[#1d1d1f]">{fundamentals.peRatio ?? '—'}</p>
              <p className="text-xs text-[#6e6e73] mt-1">Rupees paid per ₹1 annual profit</p>
            </div>

            <div>
              <GlossaryTerm term="P/B" label="P/B Ratio" currentValue={fundamentals.pbRatio ?? 'N/A'} className="text-xs font-medium text-[#6e6e73]" />
              <p className="mt-1 text-3xl sm:text-4xl font-bold tracking-tight text-[#1d1d1f]">{fundamentals.pbRatio ?? '—'}</p>
              <p className="text-xs text-[#6e6e73] mt-1">Price compared to net book value</p>
            </div>

            <div>
              <GlossaryTerm term="ROE" label="ROE (%)" currentValue={fundamentals.roe !== null ? `${fundamentals.roe}%` : 'N/A'} className="text-xs font-medium text-[#6e6e73]" />
              <p className="mt-1 text-3xl sm:text-4xl font-bold tracking-tight text-[#16a34a]">
                {fundamentals.roe !== null ? `${fundamentals.roe}%` : '—'}
              </p>
              <p className="text-xs text-[#6e6e73] mt-1">Profit earned on shareholder money</p>
            </div>

            <div>
              <GlossaryTerm
                term="ROA"
                label={fundamentals.roa !== null ? 'ROA (%)' : 'ROCE (%)'}
                currentValue={fundamentals.roa !== null ? `${fundamentals.roa}%` : fundamentals.roce !== null ? `${fundamentals.roce}%` : 'N/A'}
                className="text-xs font-medium text-[#6e6e73]"
              />
              <p className="mt-1 text-3xl sm:text-4xl font-bold tracking-tight text-[#0071e3]">
                {fundamentals.roa !== null ? `${fundamentals.roa}%` : fundamentals.roce !== null ? `${fundamentals.roce}%` : '—'}
              </p>
              <p className="text-xs text-[#6e6e73] mt-1">{fundamentals.roa !== null ? 'Return on total assets' : 'Capital efficiency'}</p>
            </div>
          </div>

          {/* Revenue & Profit Trend Bars + Margins */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <h3 className="text-base font-bold text-[#1d1d1f]">Revenue vs Net Profit ({fundamentals.fiscalPeriod})</h3>
                <span className="text-[#6e6e73]">Source: {fundamentals.source}</span>
              </div>

              {revTrend.length > 0 ? (
                <div className="space-y-4 tabular-nums">
                  {revTrend.map((row) => (
                    <div key={row.fiscalPeriod} className="space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold text-[#1d1d1f]">{row.fiscalPeriod}</span>
                        <span className="text-[#6e6e73]">
                          Sales: <strong className="text-[#1d1d1f]">{formatCompactInr(row.revenue)}</strong> · Profit:{' '}
                          <strong className="text-[#16a34a]">{formatCompactInr(row.netProfit)}</strong>
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                          <div className="h-full bg-[#0071e3] rounded-full" style={{ width: `${Math.min(100, (Number(row.revenue || 0) / maxRev) * 100)}%` }} />
                        </div>
                        <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                          <div className="h-full bg-[#16a34a] rounded-full" style={{ width: `${Math.min(100, (Number(row.netProfit || 0) / maxRev) * 100)}%` }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#6e6e73]">Single snapshot loaded; multi-quarter trend bars populate automatically as historical filings are added.</p>
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white border border-black/[0.06] p-5 space-y-3 text-sm tabular-nums">
              <span className="font-bold text-[#1d1d1f] block">
                {isBank ? 'Banking Quality & Margins' : isTelecom ? 'Telecom ARPU, Margins & Leverage' : 'Margins, Cash Flow & Debt'}
              </span>
              <div className="divide-y divide-black/[0.06]">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-xs text-[#6e6e73]">Operating Margin</span>
                  <span className="font-bold text-[#1d1d1f]">{fundamentals.profitMargins?.operatingMarginPct ?? '—'}%</span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-xs text-[#6e6e73]">Net Profit Margin</span>
                  <span className="font-bold text-[#16a34a]">{fundamentals.profitMargins?.netMarginPct ?? '—'}%</span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-xs text-[#6e6e73]">Debt / Equity</span>
                  <span className="font-bold text-[#1d1d1f]">{fundamentals.debtToEquity ?? '—'}</span>
                </div>
                {fundamentals.forwardPe !== null && fundamentals.forwardPe !== undefined && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-xs text-[#6e6e73]">Forward P/E</span>
                    <span className="font-bold text-[#1d1d1f]">{fundamentals.forwardPe}×</span>
                  </div>
                )}
                {fundamentals.cashFlow?.operatingCashFlow !== null && fundamentals.cashFlow?.operatingCashFlow !== undefined && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-xs text-[#6e6e73]">Operating / Free Cash Flow</span>
                    <span className="font-bold text-[#1d1d1f]">
                      {formatCompactInr(fundamentals.cashFlow.operatingCashFlow)}
                      {fundamentals.cashFlow?.freeCashFlow !== null && fundamentals.cashFlow?.freeCashFlow !== undefined
                        ? ` / ${formatCompactInr(fundamentals.cashFlow.freeCashFlow)}`
                        : ''}
                    </span>
                  </div>
                )}
                {(fundamentals.revenueGrowthPct !== null && fundamentals.revenueGrowthPct !== undefined) && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-xs text-[#6e6e73]">YoY Sales / Profit Growth</span>
                    <span className="font-bold text-[#1d1d1f]">
                      {fundamentals.revenueGrowthPct}% / {fundamentals.earningsGrowthPct ?? '—'}%
                    </span>
                  </div>
                )}
                {fundamentals.marketCap !== null && fundamentals.marketCap !== undefined && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-xs text-[#6e6e73]">Market Cap</span>
                    <span className="font-bold text-[#1d1d1f]">{formatCompactInr(fundamentals.marketCap)}</span>
                  </div>
                )}
                {isBank && (
                  <>
                    <div className="py-2 flex items-center justify-between">
                      <GlossaryTerm term="NIM" label="Net Interest Margin (NIM)" className="text-xs text-[#6e6e73]" />
                      <span className="font-bold text-[#1d1d1f]">{fundamentals.nim !== null ? `${fundamentals.nim}%` : 'Not in feed'}</span>
                    </div>
                    <div className="py-2 flex items-center justify-between">
                      <GlossaryTerm term="GNPA" label="GNPA / NNPA" className="text-xs text-[#6e6e73]" />
                      <span className="font-bold text-[#1d1d1f]">
                        {fundamentals.gnpa !== null ? `${fundamentals.gnpa}% / ${fundamentals.nnpa ?? '—'}%` : 'Not in feed'}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <ReadMoreDisclosure label="Read more: How beginners should read P/E, ROE, and profit margins">
            <p>
              <strong>Valuation vs Quality:</strong> Think of <strong>P/E</strong> as the price tag you pay for ₹1 of yearly company profit, while <strong>ROE</strong> shows how efficiently management compounds shareholders’ money. High ROE with reasonable P/E and steady profit margins typically marks a higher-quality business.
            </p>
          </ReadMoreDisclosure>
        </div>
      ) : (
        /* HIGHLIGHTED HONEST MISSING-DATA CANVAS (Zero fabricated P/E or revenue) */
        <div className="rounded-3xl border border-[#d97706]/30 bg-gradient-to-br from-[#fffbeb] to-white p-4 sm:p-6 lg:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-[#d97706] shrink-0 mt-0.5" />
            <div className="space-y-2 max-w-3xl">
              <h3 className="text-lg font-bold text-[#1d1d1f]">
                Audited Financial Statements Not Included in Live Exchange Quote Feed
              </h3>
              <p className="text-sm sm:text-base text-[#424245] leading-relaxed">
                Live NSE feeds provide stock prices and corporate actions—not quarterly income statements. To guarantee zero hallucinated numbers, we leave{' '}
                <GlossaryTerm term="P/E" label="P/E" />, <GlossaryTerm term="P/B" label="P/B" />, <GlossaryTerm term="ROE" label="ROE" />, and{' '}
                {isBank ? <GlossaryTerm term="GNPA" label="NIM / GNPA / CAR" /> : isTelecom ? 'ARPU / Subscribers / EBITDA Margin' : <GlossaryTerm term="ROA" label="ROA" />}{' '}
                blank until audited filings are ingested.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#d97706]/15 text-sm tabular-nums">
            <div>
              <span className="text-xs text-[#6e6e73] block">Valuation & Profitability Ratios</span>
              <span className="font-bold text-[#d97706] mt-0.5 block">Awaiting audited filing dataset</span>
            </div>
            <div>
              <span className="text-xs text-[#6e6e73] block">Verified Corporate Actions</span>
              <span className="font-bold text-[#1d1d1f] mt-0.5 block">{corporateActions.length} event(s) loaded</span>
            </div>
            <div>
              <span className="text-xs text-[#6e6e73] block">Cited Financial News & Filings</span>
              <span className="font-bold text-[#1d1d1f] mt-0.5 block">
                {(earningsSkill?.data?.matchedItems?.length || 0) + (bsSkill?.data?.mentions?.length || 0)} cited item(s)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Clean Open Timeline Strip for Corporate Actions & Earnings Mentions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
        <div className="space-y-3">
          <h4 className="text-sm font-bold text-[#1d1d1f]">NSE Corporate Actions Timeline</h4>
          {corporateActions.length > 0 ? (
            <div className="divide-y divide-black/[0.06] text-xs sm:text-sm tabular-nums">
              {corporateActions.slice(0, 4).map((ca, idx) => (
                <div key={`${ca.exDate}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#1d1d1f] font-medium truncate">{ca.purpose || ca.actionType}</span>
                  <span className="text-xs text-[#6e6e73] shrink-0">Ex: {ca.exDate || '—'}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#6e6e73]">No recent dividend, split, or bonus announcements recorded in this window.</p>
          )}
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-bold text-[#1d1d1f]">Verified Earnings & Margin Mentions</h4>
          {(earningsSkill?.data?.matchedItems?.length || 0) + (valSkill?.data?.valuationMentions?.length || 0) > 0 ? (
            <div className="divide-y divide-black/[0.06]">
              {[...(earningsSkill?.data?.matchedItems || []), ...(bsSkill?.data?.mentions || [])]
                .slice(0, 3)
                .map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      const found = evidenceById?.get(m.id);
                      if (found && onSelectEvidence) onSelectEvidence(found);
                    }}
                    className="w-full text-left py-2.5 hover:text-[#0071e3] transition-colors cursor-pointer flex items-center justify-between gap-3"
                  >
                    <span className="text-xs sm:text-sm font-medium text-[#1d1d1f] truncate">{m.title}</span>
                    <span className="text-[11px] font-semibold text-[#0071e3] shrink-0">Inspect source →</span>
                  </button>
                ))}
            </div>
          ) : (
            <p className="text-xs text-[#6e6e73]">No verified quarterly earnings or balance-sheet disclosures found in the current news vault for {symbol}.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/* 3. TECHNICAL HEALTH: Big Highlighted Trend Chart + Two Spacious Interactive Visual Panels */
export function TechnicalHealthInfographics({ symbol, analytics, quote }) {
  const series = analytics?.chartSeries || [];
  const m = analytics?.metrics || {};
  const sr = analytics?.supportResistance;
  const [hoverIdx, setHoverIdx] = useState(null);

  const rsi14 = unwrapMetricNumber(m.rsi14);
  const volRatio = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.ratio : null;
  const latestVol = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.latestVolume : quote?.volume ?? null;
  const avgVol = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.avg20dVolume : null;
  const macdVal = m.macd?.sufficient ? m.macd.value : null;
  const sma20 = m.sma20?.sufficient ? m.sma20.value.sma : typeof m.sma20 === 'number' ? m.sma20 : null;
  const sma50 = m.sma50?.sufficient ? m.sma50.value.sma : typeof m.sma50 === 'number' ? m.sma50 : null;
  const ema20 = m.ema20?.sufficient ? m.ema20.value.ema : null;

  const priceChart = useMemo(() => {
    if (series.length < 3) return null;
    let minP = Infinity;
    let maxP = -Infinity;
    for (const d of series) {
      for (const v of [d.close, d.sma20, d.sma50]) {
        if (Number.isFinite(v)) {
          if (v < minP) minP = v;
          if (v > maxP) maxP = v;
        }
      }
    }
    if (sr?.support20d && sr.support20d < minP) minP = sr.support20d;
    if (sr?.resistance20d && sr.resistance20d > maxP) maxP = sr.resistance20d;
    const pad = Math.max(1, (maxP - minP) * 0.12);
    const yMin = minP - pad;
    const yMax = maxP + pad;
    const w = 760;
    const h = 260;
    const pl = 58;
    const pr = 16;
    const pt = 18;
    const pb = 28;
    const iw = w - pl - pr;
    const ih = h - pt - pb;
    const toX = (i) => pl + (i / Math.max(1, series.length - 1)) * iw;
    const toY = (v) => pt + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * ih;

    const closePts = series.map((d, i) => `${toX(i).toFixed(1)},${toY(d.close).toFixed(1)}`).join(' ');
    const sma20Pts = series
      .map((d, i) => (Number.isFinite(d.sma20) ? `${toX(i).toFixed(1)},${toY(d.sma20).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');
    const sma50Pts = series
      .map((d, i) => (Number.isFinite(d.sma50) ? `${toX(i).toFixed(1)},${toY(d.sma50).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');

    return { yMin, yMax, w, h, pl, pr, pt, pb, toX, toY, closePts, sma20Pts, sma50Pts };
  }, [series, sr]);

  const activeBar = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="space-y-6">
      {/* FULL-WIDTH MOVING AVERAGES + SUPPORT/RESISTANCE HERO CHART */}
      <div className="rounded-3xl bg-[#fafafa] border border-black/[0.06] p-4 sm:p-6 lg:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#1d1d1f]">
              Trend & Key Floors: <GlossaryTerm term="SMA" label="SMA-20 / SMA-50" /> & Support/Resistance
            </h3>
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-1.5 text-xs text-[#6e6e73] tabular-nums">
              <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-0.5 bg-[#1d1d1f] inline-block" /> Close Price</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-0.5 bg-[#0071e3] inline-block" /> 20D Avg ({sma20 ? formatInr(sma20) : '—'})</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-0.5 bg-[#d97706] inline-block" /> 50D Avg ({sma50 ? formatInr(sma50) : '—'})</span>
              {ema20 && (
                <span>
                  <GlossaryTerm term="EMA" label="EMA-20" currentValue={formatInr(ema20)} />: {formatInr(ema20)}
                </span>
              )}
            </div>
          </div>

          {activeBar && (
            <div className="rounded-xl bg-white border border-black/[0.06] px-3.5 sm:px-4 py-2 text-xs tabular-nums flex flex-wrap gap-2.5 sm:gap-3">
              <span className="font-medium text-[#6e6e73]">{activeBar.date}</span>
              <span>Close: <strong className="text-[#1d1d1f]">{formatInr(activeBar.close)}</strong></span>
              {activeBar.sma20 && <span className="text-[#0071e3] font-medium">SMA-20: {formatInr(activeBar.sma20)}</span>}
              {activeBar.sma50 && <span className="text-[#d97706] font-medium">SMA-50: {formatInr(activeBar.sma50)}</span>}
            </div>
          )}
        </div>

        {priceChart ? (
          <div className="w-full overflow-x-auto no-scrollbar">
            <svg
              viewBox={`0 0 ${priceChart.w} ${priceChart.h}`}
              className="w-full min-w-[460px] sm:min-w-0 h-56 sm:h-64 md:h-72 select-none"
              onMouseLeave={() => setHoverIdx(null)}
            >
              {sr?.resistance20d && (
                <>
                  <line
                    x1={priceChart.pl}
                    y1={priceChart.toY(sr.resistance20d)}
                    x2={priceChart.w - priceChart.pr}
                    y2={priceChart.toY(sr.resistance20d)}
                    stroke="#dc2626"
                    strokeOpacity="0.4"
                    strokeDasharray="4 4"
                  />
                  <text x={priceChart.w - priceChart.pr - 4} y={priceChart.toY(sr.resistance20d) - 5} fontSize="10" fill="#dc2626" textAnchor="end" fontWeight="600">
                    20D Ceiling ₹{sr.resistance20d}
                  </text>
                </>
              )}
              {sr?.support20d && (
                <>
                  <line
                    x1={priceChart.pl}
                    y1={priceChart.toY(sr.support20d)}
                    x2={priceChart.w - priceChart.pr}
                    y2={priceChart.toY(sr.support20d)}
                    stroke="#16a34a"
                    strokeOpacity="0.45"
                    strokeDasharray="4 4"
                  />
                  <text x={priceChart.w - priceChart.pr - 4} y={priceChart.toY(sr.support20d) - 5} fontSize="10" fill="#16a34a" textAnchor="end" fontWeight="600">
                    20D Floor ₹{sr.support20d}
                  </text>
                </>
              )}

              <text x={4} y={priceChart.pt + 10} fontSize="10" fill="#86868b">
                ₹{priceChart.yMax.toFixed(0)}
              </text>
              <text x={4} y={priceChart.h - priceChart.pb} fontSize="10" fill="#86868b">
                ₹{priceChart.yMin.toFixed(0)}
              </text>

              {priceChart.sma50Pts && <polyline fill="none" stroke="#d97706" strokeWidth="1.8" points={priceChart.sma50Pts} />}
              {priceChart.sma20Pts && <polyline fill="none" stroke="#0071e3" strokeWidth="2.1" points={priceChart.sma20Pts} />}
              <polyline fill="none" stroke="#1d1d1f" strokeWidth="2.5" strokeLinecap="round" points={priceChart.closePts} />

              {hoverIdx !== null && series[hoverIdx] && (
                <circle
                  cx={priceChart.toX(hoverIdx)}
                  cy={priceChart.toY(series[hoverIdx].close)}
                  r="5"
                  fill="#1d1d1f"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              )}

              {series.map((_, i) => (
                <rect
                  key={i}
                  x={priceChart.toX(i) - (priceChart.w - priceChart.pl - priceChart.pr) / Math.max(2, series.length * 2)}
                  y={priceChart.pt}
                  width={(priceChart.w - priceChart.pl - priceChart.pr) / Math.max(1, series.length - 1)}
                  height={priceChart.h - priceChart.pt - priceChart.pb}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              ))}

              <text x={priceChart.pl} y={priceChart.h - 6} fontSize="11" fill="#86868b">
                {series[0]?.date}
              </text>
              <text x={priceChart.w - priceChart.pr} y={priceChart.h - 6} fontSize="11" fill="#86868b" textAnchor="end">
                {series[series.length - 1]?.date}
              </text>
            </svg>
          </div>
        ) : (
          <p className="text-sm text-[#6e6e73] py-8 text-center">Insufficient price bars to render moving-average chart.</p>
        )}
      </div>

      {/* TWO SPACIOUS HIGHLIGHTED VISUAL PANELS (INSTEAD OF 3 CRAMPED MICRO-CARDS) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Panel A: RSI Momentum Visual Meter + MACD */}
        <div className="rounded-3xl bg-gradient-to-br from-[#f8fafc] to-[#f1f5f9] border border-black/[0.06] p-4 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <GlossaryTerm term="RSI" label="Momentum Health (RSI-14)" currentValue={rsi14 !== null ? rsi14.toFixed(1) : 'Insufficient'} className="text-xs font-semibold text-[#0071e3]" />
              <div className="text-4xl font-bold tracking-tight text-[#1d1d1f] tabular-nums mt-1">
                {rsi14 !== null ? rsi14.toFixed(1) : '—'}{' '}
                <span className="text-sm font-medium text-[#6e6e73]">/ 100</span>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#1d1d1f]">
              {rsi14 === null
                ? 'Pending'
                : rsi14 >= 70
                  ? 'Overheated Zone'
                  : rsi14 <= 30
                    ? 'Oversold Zone'
                    : rsi14 >= 55
                      ? 'Healthy Positive'
                      : 'Balanced Zone'}
            </span>
          </div>

          <div className="space-y-2">
            <div className="relative h-4 rounded-full overflow-hidden flex">
              <div className="w-[30%] bg-[#0071e3]/25" title="Oversold (<30)" />
              <div className="w-[40%] bg-[#16a34a]/25" title="Healthy / Neutral (30-70)" />
              <div className="w-[30%] bg-[#dc2626]/25" title="Overbought (>70)" />
              {rsi14 !== null && (
                <div
                  className="absolute top-0 bottom-0 w-2 -ml-1 rounded-full bg-[#1d1d1f] ring-2 ring-white"
                  style={{ left: `${Math.max(2, Math.min(98, rsi14))}%` }}
                />
              )}
            </div>
            <div className="flex justify-between text-[11px] font-medium text-[#6e6e73] tabular-nums">
              <span>0 Oversold</span>
              <span>30</span>
              <span>50 Balanced</span>
              <span>70</span>
              <span>100 Overheated</span>
            </div>
          </div>

          <p className="text-sm text-[#1d1d1f] leading-relaxed">
            {rsi14 === null
              ? `Need at least 15 days of prices to measure momentum for ${symbol}.`
              : rsi14 >= 70
                ? `${symbol} has been rising rapidly and sits in an overheated zone where pullbacks become more plausible, though RSI alone never guarantees a decline.`
                : rsi14 <= 30
                  ? `${symbol} dropped sharply recently and sits in oversold territory where bounces become more plausible, though not guaranteed.`
                  : rsi14 >= 55
                    ? `${symbol} has steady upward momentum — buyers are stronger than sellers without extreme overheating.`
                    : `Momentum is balanced — neither buyers nor sellers have pushed prices to an extreme.`}
          </p>

          {/* MACD (12,26,9) Clear Trend Indicator */}
          <div className="rounded-2xl bg-white/90 border border-black/[0.06] p-4 space-y-1.5 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <GlossaryTerm term="MACD" label="MACD (12, 26, 9)" currentValue={macdVal ? `${macdVal.macdLine}` : 'Pending'} className="text-xs font-bold text-[#1d1d1f]" />
              <EpistemicBadge label={macdVal ? 'CALCULATED' : 'UNAVAILABLE'} />
            </div>
            {macdVal ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6e6e73]">
                <span>
                  MACD Line: <strong className="text-[#1d1d1f]">{macdVal.macdLine}</strong> · Signal: <strong className="text-[#1d1d1f]">{macdVal.signalLine}</strong> · Hist: <strong className={macdVal.histogram >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>{macdVal.histogram}</strong>
                </span>
                <span className={cn('font-bold uppercase', /bullish/i.test(macdVal.trend) ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                  {String(macdVal.trend || '').replace(/_/g, ' ')}
                </span>
              </div>
            ) : (
              <p className="text-xs text-[#6e6e73]">Need at least 35 daily closing sessions for MACD (12,26,9) calculation.</p>
            )}
          </div>

          <ReadMoreDisclosure label="Read more: Exact RSI & MACD trend formulas">
            <p>
              <strong>14-Period Wilder RSI:</strong> {rsi14 !== null ? `${rsi14.toFixed(1)} across ${analytics?.observationCount ?? 0} sessions.` : 'Insufficient bars.'}
            </p>
            <p>
              <strong>MACD (12,26,9):</strong> Compares the 12-session Exponential Moving Average minus the 26-session EMA against its 9-session signal line to spot momentum shifts.
            </p>
          </ReadMoreDisclosure>
        </div>

        {/* Panel B: Volume Crowd Strength & Support/Resistance Ladder + Confirmation Rule */}
        <div className="rounded-3xl bg-gradient-to-br from-[#f8fafc] to-[#f1f5f9] border border-black/[0.06] p-4 sm:p-6 space-y-4 tabular-nums">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <GlossaryTerm term="Relative volume" label="Volume Crowd Participation" currentValue={volRatio !== null ? `${volRatio.toFixed(2)}×` : 'Insufficient'} className="text-xs font-semibold text-[#0071e3]" />
              <div className="text-4xl font-bold tracking-tight text-[#1d1d1f] mt-1">
                {volRatio !== null ? `${volRatio.toFixed(2)}×` : '—'}{' '}
                <span className="text-sm font-medium text-[#6e6e73]">vs 20D avg</span>
              </div>
            </div>
            <EpistemicBadge label={volRatio !== null ? 'CALCULATED' : 'UNAVAILABLE'} />
          </div>

          {volRatio !== null ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#6e6e73]">
                  <span>Latest Session Volume</span>
                  <strong className="text-[#1d1d1f]">{latestVol?.toLocaleString('en-IN')} shares</strong>
                </div>
                <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className={cn('h-full rounded-full', volRatio >= 1.5 ? 'bg-[#0071e3]' : volRatio < 0.75 ? 'bg-[#d97706]' : 'bg-[#16a34a]')}
                    style={{ width: `${Math.min(100, (volRatio / Math.max(2, volRatio)) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#6e6e73]">
                  <span>20-Day Average Volume</span>
                  <strong className="text-[#1d1d1f]">{avgVol?.toLocaleString('en-IN')} shares</strong>
                </div>
                <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#94a3b8]"
                    style={{ width: `${Math.min(100, (1 / Math.max(2, volRatio)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#6e6e73]">20-session volume baseline unavailable.</p>
          )}

          {/* Clean Floor & Ceiling Reference */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-black/[0.06]">
            <div>
              <span className="text-[10px] font-semibold text-[#16a34a] block">20D SUPPORT</span>
              <span className="text-base font-bold text-[#1d1d1f]">{sr?.support20d ? formatInr(sr.support20d) : '—'}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-[#dc2626] block">20D RESISTANCE</span>
              <span className="text-base font-bold text-[#1d1d1f]">{sr?.resistance20d ? formatInr(sr.resistance20d) : '—'}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-[#6e6e73] block">PIVOT / S1</span>
              <span className="text-base font-bold text-[#1d1d1f]">{sr?.pivot ? formatInr(sr.s1 || sr.pivot) : '—'}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-[#6e6e73] block">60D RANGE</span>
              <span className="text-xs font-bold text-[#1d1d1f] block mt-0.5">
                {sr?.support60d ? `${formatInr(sr.support60d)}–${formatInr(sr.resistance60d)}` : '—'}
              </span>
            </div>
          </div>

          {(sr?.methodology || sr?.confirmationRule) && (
            <div className="rounded-xl bg-white/90 border border-black/[0.05] px-3.5 py-2.5 text-xs text-[#424245] space-y-1">
              {sr.methodology && (
                <p><strong className="text-[#1d1d1f]">Methodology:</strong> {sr.methodology}</p>
              )}
              {sr.confirmationRule && (
                <p><strong className="text-[#1d1d1f]">Confirmation Rule:</strong> {sr.confirmationRule}</p>
              )}
            </div>
          )}

          <ReadMoreDisclosure label="Read more: Why low volume does not prove institutions are absent">
            <p>
              <strong>Volume vs Institutional Presence:</strong>{' '}
              {volRatio === null
                ? 'Volume history is incomplete.'
                : volRatio < 0.75
                  ? `Total volume is ${Math.round(volRatio * 100)}% of the 20-day average. Lighter broad volume reflects quieter participation overall, but institutional activity cannot be ruled out without NSE delivery-percentage or bulk/block trade disclosures.`
                  : volRatio >= 1.5
                    ? `${volRatio.toFixed(2)}× normal volume shows elevated trading participation supporting the session move.`
                    : `Normal trading activity (${volRatio.toFixed(2)}× average).`}
            </p>
            <p>
              <strong>Closing Confirmation:</strong> An intraday touch of support or resistance alone does not confirm a trend reversal without daily closing confirmation.
            </p>
          </ReadMoreDisclosure>
        </div>
      </div>
    </div>
  );
}

/* 4. BULL VS BEAR DEBATE + WHY AGENTS DISAGREED + JUDGE RESOLUTION */
export function DebateInfographic({
  bullReport,
  bearReport,
  nvidiaDebateReport = null,
  nvidiaReasoningReport = null,
  nvidiaConfigured = false,
  debateRecord,
  forecast,
  analystReports = [],
  evidenceById,
  onSelectEvidence,
}) {
  const bullConf = bullReport ? Math.round(Number(bullReport.confidence || 0) * 100) : null;
  const bearConf = bearReport ? Math.round(Number(bearReport.confidence || 0) * 100) : null;
  const nvDebateConf = nvidiaDebateReport ? Math.round(Number(nvidiaDebateReport.confidence || 0) * 100) : null;
  const nvAdvisorConf = nvidiaReasoningReport ? Math.round(Number(nvidiaReasoningReport.confidence || 0) * 100) : null;

  const bullCount = analystReports.filter((r) => r.stance === 'bullish').length;
  const bearCount = analystReports.filter((r) => r.stance === 'bearish').length;
  const neutralCount = analystReports.filter((r) => ['neutral', 'mixed', 'insufficient_evidence'].includes(r.stance)).length;

  return (
    <div className="space-y-6">
      {/* BIG HIGHLIGHTED ANALYST VOTE SPLIT METER */}
      {analystReports.length > 0 && (
        <div className="rounded-3xl bg-[#fafafa] border border-black/[0.06] p-4 sm:p-6 space-y-3 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <h3 className="text-base font-bold text-[#1d1d1f]">
              6 Independent Analyst Vote Split
            </h3>
            <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs font-semibold">
              <span className="text-[#16a34a]">Bullish: {bullCount}</span>
              <span className="text-[#6e6e73]">Neutral / Mixed: {neutralCount}</span>
              <span className="text-[#dc2626]">Bearish: {bearCount}</span>
            </div>
          </div>
          <div className="h-4 rounded-full bg-[#e5e7eb] overflow-hidden flex gap-0.5">
            <div className="bg-[#16a34a] h-full" style={{ width: `${(bullCount / analystReports.length) * 100}%` }} />
            <div className="bg-[#9ca3af] h-full" style={{ width: `${(neutralCount / analystReports.length) * 100}%` }} />
            <div className="bg-[#dc2626] h-full" style={{ width: `${(bearCount / analystReports.length) * 100}%` }} />
          </div>
        </div>
      )}

      {/* Side-by-Side Bull vs Bear Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-[#16a34a]/25 bg-[#f0fdf4]/70 p-4 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="text-base font-bold text-[#16a34a] block">Bull Case (Why It Could Win)</span>
              <span className="text-xs text-[#6e6e73]">{bullReport?.model_name || debateRecord?.bullModel || 'Primary Researcher'}</span>
            </div>
            {bullConf !== null && <span className="text-xl font-bold tabular-nums text-[#16a34a]">{bullConf}%</span>}
          </div>

          <p className="text-sm sm:text-base text-[#1d1d1f] leading-relaxed">
            {bullReport?.summary || debateRecord?.strongestBullArgument || 'No bull case generated yet.'}
          </p>

          {(bullReport?.supporting_arguments || []).length > 0 && (
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#424245]">
              {bullReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                <li key={i}>• {arg}</li>
              ))}
            </ul>
          )}

          {(debateRecord?.bullRebuttal?.response || (bullReport?.evidence_ids || []).length > 0) && (
            <ReadMoreDisclosure label="Read more: Round 2 Bull rebuttal & source citations">
              {debateRecord?.bullRebuttal?.response && (
                <p><strong>Round 2 Rebuttal:</strong> {debateRecord.bullRebuttal.response}</p>
              )}
              {(bullReport?.evidence_ids || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {bullReport.evidence_ids.slice(0, 4).map((evId) => (
                    <button
                      key={evId}
                      type="button"
                      onClick={() => {
                        const found = evidenceById?.get(evId);
                        if (found && onSelectEvidence) onSelectEvidence(found);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#16a34a]/30 text-xs font-medium text-[#16a34a] hover:bg-[#16a34a]/10 cursor-pointer"
                    >
                      Source [{evId.slice(0, 8)}]
                    </button>
                  ))}
                </div>
              )}
            </ReadMoreDisclosure>
          )}
        </div>

        <div className="rounded-3xl border border-[#dc2626]/25 bg-[#fef2f2]/70 p-4 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="text-base font-bold text-[#dc2626] block">Bear Case (Risks & Why It Could Lag)</span>
              <span className="text-xs text-[#6e6e73]">{bearReport?.model_name || debateRecord?.bearModel || 'Challenger Researcher'}</span>
            </div>
            {bearConf !== null && <span className="text-xl font-bold tabular-nums text-[#dc2626]">{bearConf}%</span>}
          </div>

          <p className="text-sm sm:text-base text-[#1d1d1f] leading-relaxed">
            {bearReport?.summary || debateRecord?.strongestBearArgument || 'No bear case generated yet.'}
          </p>

          {(bearReport?.supporting_arguments || []).length > 0 && (
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#424245]">
              {bearReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                <li key={i}>• {arg}</li>
              ))}
            </ul>
          )}

          {(debateRecord?.bearRebuttal?.response || (bearReport?.evidence_ids || []).length > 0) && (
            <ReadMoreDisclosure label="Read more: Round 2 Bear rebuttal & source citations">
              {debateRecord?.bearRebuttal?.response && (
                <p><strong>Round 2 Rebuttal:</strong> {debateRecord.bearRebuttal.response}</p>
              )}
              {(bearReport?.evidence_ids || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {bearReport.evidence_ids.slice(0, 4).map((evId) => (
                    <button
                      key={evId}
                      type="button"
                      onClick={() => {
                        const found = evidenceById?.get(evId);
                        if (found && onSelectEvidence) onSelectEvidence(found);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#dc2626]/30 text-xs font-medium text-[#dc2626] hover:bg-[#dc2626]/10 cursor-pointer"
                    >
                      Source [{evId.slice(0, 8)}]
                    </button>
                  ))}
                </div>
              )}
            </ReadMoreDisclosure>
          )}
        </div>
      </div>

      {/* Additive Live NVIDIA NIM 3rd Debate Seat & Reasoning Advisor */}
      {(nvidiaDebateReport || nvidiaReasoningReport) ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {nvidiaDebateReport && (
            <div className="rounded-3xl border border-[#76b900]/30 bg-[#f7fee7]/70 p-4 sm:p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#4d7c0f] block">
                    Extra Debate Model · NVIDIA NIM
                  </span>
                  <span className="text-base font-bold text-[#365314] block">NVIDIA Debate Challenger</span>
                  <span className="text-xs text-[#6e6e73]">
                    {nvidiaDebateReport.model_name} · Stance: <strong className="capitalize">{nvidiaDebateReport.stance}</strong>
                  </span>
                </div>
                {nvDebateConf !== null && <span className="text-xl font-bold tabular-nums text-[#4d7c0f]">{nvDebateConf}%</span>}
              </div>

              <p className="text-sm sm:text-base text-[#1d1d1f] leading-relaxed">{nvidiaDebateReport.summary}</p>

              {(nvidiaDebateReport.supporting_arguments || []).length > 0 && (
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#424245]">
                  {nvidiaDebateReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                    <li key={i}>• {arg}</li>
                  ))}
                </ul>
              )}

              {(nvidiaDebateReport.token_usage?.reasoningTrace || (nvidiaDebateReport.evidence_ids || []).length > 0) && (
                <ReadMoreDisclosure label="Read more: NVIDIA reasoning trace & source citations">
                  {nvidiaDebateReport.token_usage?.reasoningTrace && (
                    <pre className="whitespace-pre-wrap rounded-xl bg-white/85 border border-black/[0.06] p-3 text-[11px] leading-relaxed text-[#424245] max-h-52 overflow-y-auto">
                      {nvidiaDebateReport.token_usage.reasoningTrace}
                    </pre>
                  )}
                  {(nvidiaDebateReport.evidence_ids || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {nvidiaDebateReport.evidence_ids.slice(0, 4).map((evId) => (
                        <button
                          key={evId}
                          type="button"
                          onClick={() => {
                            const found = evidenceById?.get(evId);
                            if (found && onSelectEvidence) onSelectEvidence(found);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#76b900]/35 text-xs font-medium text-[#365314] hover:bg-[#76b900]/10 cursor-pointer"
                        >
                          Source [{evId.slice(0, 8)}]
                        </button>
                      ))}
                    </div>
                  )}
                </ReadMoreDisclosure>
              )}
            </div>
          )}

          {nvidiaReasoningReport && (
            <div className="rounded-3xl border border-[#0071e3]/25 bg-[#f0f7ff]/70 p-4 sm:p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0071e3] block">
                    Independent Reasoning Suggestions · NVIDIA NIM
                  </span>
                  <span className="text-base font-bold text-[#1d1d1f] block">NVIDIA Reasoning Advisor</span>
                  <span className="text-xs text-[#6e6e73]">
                    {nvidiaReasoningReport.model_name} · Posture: <strong className="capitalize">{nvidiaReasoningReport.stance}</strong>
                  </span>
                </div>
                {nvAdvisorConf !== null && <span className="text-xl font-bold tabular-nums text-[#0071e3]">{nvAdvisorConf}%</span>}
              </div>

              <p className="text-sm sm:text-base text-[#1d1d1f] leading-relaxed">{nvidiaReasoningReport.summary}</p>

              {(nvidiaReasoningReport.supporting_arguments || []).length > 0 && (
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#424245]">
                  {nvidiaReasoningReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                    <li key={i}>• {arg}</li>
                  ))}
                </ul>
              )}

              {(nvidiaReasoningReport.token_usage?.reasoningTrace || (nvidiaReasoningReport.invalidation_conditions || []).length > 0) && (
                <ReadMoreDisclosure label="Read more: NVIDIA reasoning trace & invalidation triggers">
                  {(nvidiaReasoningReport.invalidation_conditions || []).length > 0 && (
                    <p className="text-xs text-[#424245]">
                      <strong>Invalidation:</strong> {nvidiaReasoningReport.invalidation_conditions.join(' · ')}
                    </p>
                  )}
                  {nvidiaReasoningReport.token_usage?.reasoningTrace && (
                    <pre className="whitespace-pre-wrap rounded-xl bg-white/85 border border-black/[0.06] p-3 text-[11px] leading-relaxed text-[#424245] max-h-52 overflow-y-auto">
                      {nvidiaReasoningReport.token_usage.reasoningTrace}
                    </pre>
                  )}
                </ReadMoreDisclosure>
              )}
            </div>
          )}
        </div>
      ) : !nvidiaConfigured ? (
        <div className="rounded-2xl border border-black/[0.06] bg-[#f5f5f7] px-5 py-3.5 text-xs text-[#6e6e73]">
          <strong className="text-[#1d1d1f]">NVIDIA NIM Side-by-Side Debate & Reasoning:</strong> Set <code className="text-[#1d1d1f]">NVIDIA_API_KEY</code> in Vercel Environment Variables and redeploy to activate the live 3rd NVIDIA debate voice and reasoning advisor alongside Gemini.
        </div>
      ) : null}

      {/* Why Agents Disagreed + Judge Resolution */}
      {(debateRecord || forecast?.judge_reasoning) && (
        <div className="rounded-3xl border border-black/[0.06] bg-[#fafafa] p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#0071e3]" />
            <h3 className="text-base font-bold text-[#1d1d1f]">Why Agents Disagreed & How the Independent Judge Decided</h3>
          </div>

          {debateRecord?.moderatorSummary && (
            <p className="text-sm sm:text-base text-[#1d1d1f] leading-relaxed">{debateRecord.moderatorSummary}</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-black/[0.06] text-xs sm:text-sm">
            <div className="space-y-2">
              <span className="font-bold text-[#16a34a] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Accepted by Judge
              </span>
              {(forecast?.judge_reasoning?.accepted_arguments || []).length > 0 ? (
                forecast.judge_reasoning.accepted_arguments.map((a, i) => (
                  <p key={i} className="text-[#1d1d1f] leading-relaxed">• {a}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">Pending Judge synthesis.</p>
              )}
            </div>

            <div className="space-y-2">
              <span className="font-bold text-[#dc2626] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" /> Rejected / Filtered Out
              </span>
              {(forecast?.judge_reasoning?.rejected_arguments || []).length > 0 ? (
                forecast.judge_reasoning.rejected_arguments.map((r, i) => (
                  <p key={i} className="text-[#1d1d1f] leading-relaxed">• {r}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">No ungrounded claims or poisoned inputs needed rejection in this run.</p>
              )}
            </div>
          </div>

          {(forecast?.judge_reasoning?.unresolved_disagreements?.length > 0 ||
            (debateRecord?.disputedClaims || []).length > 0) && (
            <div className="rounded-2xl bg-white border border-[#d97706]/25 p-4 space-y-2">
              <span className="text-xs font-bold text-[#92400e] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#d97706]" />
                Preserved Unresolved Disagreements (Not Flattened into Fake Consensus)
              </span>
              <ul className="space-y-1.5 text-xs text-[#1d1d1f]">
                {(forecast?.judge_reasoning?.unresolved_disagreements?.length > 0
                  ? forecast.judge_reasoning.unresolved_disagreements
                  : debateRecord.disputedClaims.map(
                      (d) => `${d.topic}: Bull — "${d.bullPosition}" vs Bear — "${d.bearPosition}"`
                    )
                ).map((item, idx) => (
                  <li key={idx}>• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {(debateRecord?.disputedClaims || []).length > 0 && (
            <ReadMoreDisclosure label={`Read more: Inspect ${debateRecord.disputedClaims.length} specific disputed topic(s)`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {debateRecord.disputedClaims.map((d, idx) => (
                  <div key={idx} className="rounded-2xl bg-white border border-black/[0.06] p-4 space-y-1.5 text-xs">
                    <span className="font-bold text-[#0071e3] block">{d.topic}</span>
                    <p className="text-[#16a34a]"><strong>Bull:</strong> {d.bullPosition}</p>
                    <p className="text-[#dc2626]"><strong>Bear:</strong> {d.bearPosition}</p>
                  </div>
                ))}
              </div>
            </ReadMoreDisclosure>
          )}
        </div>
      )}
    </div>
  );
}

/* 5. FORECAST INFOGRAPHIC: Highlighted Probability Hero + Benchmark vs Absolute Return Separation */
export function ForecastInfographic({ symbol, forecast, priorForecast, history = [], evaluationData, forecastControl = null }) {
  const probPct =
    forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
      ? Number((forecast.probability_outperform * 100).toFixed(1))
      : null;
  const priorPct =
    priorForecast?.probability_outperform !== null && priorForecast?.probability_outperform !== undefined
      ? Number((priorForecast.probability_outperform * 100).toFixed(1))
      : null;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-[#0071e3]/15 bg-gradient-to-br from-[#eff6ff] via-white to-[#f8fafc] p-4 sm:p-6 lg:p-8 space-y-5 tabular-nums">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <GlossaryTerm
              term="Benchmark outperformance"
              label="4-Week (20-Session) Chance of Beating NIFTY 50"
              currentValue={probPct !== null ? `${probPct}%` : 'Withheld'}
              className="text-xs font-semibold text-[#0071e3]"
            />
            <div className="flex items-baseline gap-3 mt-1.5">
              <span className="text-4xl sm:text-5xl font-bold tracking-[-0.04em] text-[#1d1d1f]">
                {probPct !== null ? `${probPct}%` : 'Withheld'}
              </span>
              {priorPct !== null && (
                <span className="text-xs text-[#6e6e73]">
                  Prior run: {priorPct}% ({probPct !== null ? `${probPct - priorPct >= 0 ? '+' : ''}${(probPct - priorPct).toFixed(1)} pts` : ''})
                </span>
              )}
            </div>
          </div>

          <div className="text-xs sm:text-sm text-[#6e6e73] sm:text-right space-y-1">
            <div className="flex items-center sm:justify-end gap-2">
              <EpistemicBadge label={probPct !== null ? 'SUPPORTED INFERENCE' : 'UNAVAILABLE'} />
              <span className="font-bold text-[#1d1d1f]">
                Confidence: {forecast?.confidence || 'low'} · Evidence: {forecast?.judge_reasoning?.evidence_strength || 'weak'}
              </span>
            </div>
            <span className="block">Horizon ends: {forecast?.horizon_end?.slice(0, 10) || '—'}</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative h-5 rounded-full bg-[#e5e7eb] overflow-hidden">
            {probPct !== null && (
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  probPct >= 55 ? 'bg-[#16a34a]' : probPct >= 50 ? 'bg-[#0071e3]' : 'bg-[#d97706]'
                )}
                style={{ width: `${probPct}%` }}
              />
            )}
            <div className="absolute top-0 bottom-0 w-0.5 bg-[#1d1d1f]/60" style={{ left: '50%' }} title="50% Coin Flip (Equal Odds)" />
            <div className="absolute top-0 bottom-0 w-1 bg-[#0071e3]" style={{ left: '52%' }} title="52% Paper Risk Allocation Threshold" />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-[10px] sm:text-xs font-medium text-[#6e6e73]">
            <span>0% Unlikely to beat NIFTY</span>
            <span>50% Coin Flip · 52% Min Entry Edge</span>
            <span>100% Strong Edge</span>
          </div>
        </div>

        {/* Benchmark Outperformance vs Standalone Absolute Return Separation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="rounded-2xl bg-white border border-black/[0.06] p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#0071e3]">
                1. Benchmark Relative Forecast (vs NIFTY 50)
              </span>
              <EpistemicBadge label={probPct !== null ? 'SUPPORTED INFERENCE' : 'UNAVAILABLE'} />
            </div>
            <p className="text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
              {forecastControl?.insufficientEvidenceDisclosure
                ? forecastControl.insufficientEvidenceDisclosure
                : probPct !== null
                  ? `${probPct}% probability that ${symbol} outperforms NIFTY 50 over 20 sessions. Beating NIFTY 50 can still occur in a down market if NIFTY falls steeper.`
                  : 'Insufficient validated evidence to provide a reliable numerical probability.'}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-black/[0.06] p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#1d1d1f]">
                2. Absolute Return & Downside Scenario
              </span>
              <EpistemicBadge label={forecastControl?.downsideRiskScenario ? 'CALCULATED' : 'UNAVAILABLE'} />
            </div>
            <p className="text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
              {forecastControl?.absoluteReturnNote ||
                `Absolute standalone return (${forecastControl?.absoluteReturnAssessment || 'unverified'}) depends on broad market direction and cannot be guaranteed from benchmark odds alone.`}
            </p>
            {forecastControl?.downsideRiskScenario && (
              <p className="text-[11px] text-[#dc2626] font-medium pt-0.5">
                Downside Risk: {forecastControl.downsideRiskScenario}
              </p>
            )}
          </div>
        </div>

        <DualLayerBox
          simpleText={
            probPct === null
              ? 'Insufficient validated evidence to provide a reliable numerical probability. Directional speculation was withheld cleanly.'
              : `Think of ${probPct}% like this: out of 100 similar 4-week setups, the system expects ${symbol} to earn a higher return than the NIFTY 50 index in roughly ${Math.round(probPct)} cases — and trail NIFTY 50 in roughly ${Math.round(100 - probPct)} cases. It is NOT a guaranteed profit.`
          }
          professionalText={
            forecast?.thesis ||
            '20-trading-session outperformance probability conditioned on the frozen evidence packet and deterministic analytics.'
          }
        />

        <ReadMoreDisclosure label={`Read more: Historical accuracy calibration & ${history.length} saved forecast versions`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1 text-xs sm:text-sm">
            <div className="space-y-1.5">
              <strong className="text-[#1d1d1f] block">Calibration & Baseline Anchor</strong>
              <p className="text-[#6e6e73]">
                {evaluationData?.calibrated
                  ? `Brier Score ${evaluationData.meanBrierScore} across ${evaluationData.resolvedCount} resolved forecasts (0.00 = perfect, 0.25 = random guess).`
                  : `${evaluationData?.resolvedCount ?? 0} resolved forecast(s) so far — historical accuracy is not yet statistically calibrated.`}
              </p>
              <p className="text-[#6e6e73]">
                Anchor: {symbol} {formatInr(forecast?.baseline_price)} vs NIFTY 50 {forecast?.benchmark_baseline?.toLocaleString('en-IN') || '—'}.
              </p>
            </div>

            <div className="space-y-1.5">
              <strong className="text-[#1d1d1f] block">Immutable Forecast History ({history.length})</strong>
              {history.length > 0 ? (
                history.slice(0, 4).map((h) => (
                  <div key={h.id} className="flex items-center justify-between text-xs text-[#6e6e73]">
                    <span className="truncate">{h.committed_at?.slice(0, 16).replace('T', ' ')} UTC</span>
                    <span className="font-semibold text-[#1d1d1f]">
                      {h.probability_outperform !== null && h.probability_outperform !== undefined
                        ? `${(h.probability_outperform * 100).toFixed(1)}%`
                        : 'Withheld'}{' '}
                      ({h.confidence})
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-[#6e6e73]">First forecast version will be committed after running analysis.</p>
              )}
            </div>
          </div>
        </ReadMoreDisclosure>
      </div>
    </div>
  );
}

/* 6. PORTFOLIO RISK INFOGRAPHIC: Clean Highlighted Capital & Stress Budget Bars */
export function PortfolioRiskInfographic({ riskData, analytics, decisionCard }) {
  if (!riskData) return null;

  const capital = riskData.virtualCapital || riskData.virtual_capital || 1000000;
  const equityVal = riskData.equity_value ?? riskData.equityValue ?? 0;
  const investedPct = capital > 0 ? (equityVal / capital) * 100 : 0;
  const cashPct = Math.max(0, 100 - investedPct);

  const stressDdPct = Math.abs((riskData.stress_drawdown ?? riskData.decision_log?.stressTest?.resultingDrawdown ?? 0) * 100);
  const maxDdLimitPct = (riskData.policy?.maxPortfolioDrawdown ?? 0.12) * 100;
  const maxSectorLimitPct = (riskData.policy?.maxSectorWeight ?? 0.35) * 100;
  const sectorWeights = riskData.decision_log?.sectorWeights || riskData.sectorWeights || {};
  const varCvar = analytics?.metrics?.varCvar?.sufficient ? analytics.metrics.varCvar.value : null;
  const allocDecision = riskData.decision_log?.allocationDecision;
  const riskFlags = allocDecision?.riskFlags || [];

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[#fafafa] border border-black/[0.06] p-4 sm:p-6 lg:p-8 space-y-6 tabular-nums">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Capital Allocation */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#1d1d1f]">Virtual Capital Safety Split</span>
              <span className="text-[#6e6e73]">{formatInr(capital)}</span>
            </div>
            <div className="h-4 rounded-full bg-[#e5e7eb] overflow-hidden flex">
              <div className="bg-[#0071e3] h-full" style={{ width: `${Math.min(100, investedPct)}%` }} />
              <div className="bg-[#16a34a]/55 h-full" style={{ width: `${Math.min(100, cashPct)}%` }} />
            </div>
            <div className="flex justify-between text-xs font-medium">
              <span className="text-[#0071e3]">Invested: {investedPct.toFixed(1)}%</span>
              <span className="text-[#16a34a]">Cash Cushion: {cashPct.toFixed(1)}%</span>
            </div>
          </div>

          {/* Stress Drawdown Budget */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <GlossaryTerm term="Drawdown" label="-15% Crash Stress Drawdown" className="font-bold text-[#1d1d1f]" />
              <span className={cn('font-bold', stressDdPct >= maxDdLimitPct ? 'text-[#dc2626]' : 'text-[#16a34a]')}>
                {stressDdPct.toFixed(2)}% / {maxDdLimitPct.toFixed(0)}% cap
              </span>
            </div>
            <div className="h-4 rounded-full bg-[#e5e7eb] overflow-hidden">
              <div
                className={cn('h-full rounded-full', stressDdPct >= maxDdLimitPct ? 'bg-[#dc2626]' : 'bg-[#16a34a]')}
                style={{ width: `${Math.min(100, (stressDdPct / maxDdLimitPct) * 100)}%` }}
              />
            </div>
            <p className="text-xs text-[#6e6e73]">
              <GlossaryTerm term="VaR & CVaR" label="1-Day Tail Risk (95%)" />:{' '}
              <strong className="text-[#1d1d1f]">
                {varCvar ? `-${varCvar.var95DailyPct}% / -${varCvar.cvar95DailyPct}%` : 'Need ≥ 20 returns'}
              </strong>
            </p>
          </div>

          {/* Sector Exposure */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#1d1d1f]">Sector Concentration</span>
              <span className="text-[#6e6e73]">Max {maxSectorLimitPct.toFixed(0)}%</span>
            </div>
            {Object.keys(sectorWeights).length > 0 ? (
              <div className="space-y-2">
                {Object.entries(sectorWeights).map(([sec, wt]) => {
                  const pct = Number(wt) * 100;
                  return (
                    <div key={sec} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#1d1d1f] truncate">{sec}</span>
                        <span className="font-semibold">{pct.toFixed(1)}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                        <div
                          className={cn('h-full rounded-full', pct >= maxSectorLimitPct ? 'bg-[#dc2626]' : 'bg-[#0071e3]')}
                          style={{ width: `${Math.min(100, (pct / maxSectorLimitPct) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#6e6e73]">100% cash right now — zero sector concentration risk.</p>
            )}
          </div>
        </div>

        <ReadMoreDisclosure label="Read more: Portfolio risk caps & stop-loss protection rules">
          <p>
            Every trade is simulated with hard safety caps: at least <strong>20% cash reserve</strong>, maximum <strong>20% in any single stock</strong>, maximum <strong>35% in one sector</strong>, and max <strong>1.5% capital risk</strong> to the volatility stop-loss.
          </p>
        </ReadMoreDisclosure>
      </div>

      {(allocDecision || riskFlags.length > 0 || decisionCard?.humanReviewEscalation?.requiresHumanReview) && (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-5 space-y-2 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#1d1d1f]">
              Paper Portfolio Decision:{' '}
              <span className={allocDecision?.status === 'accepted' ? 'text-[#16a34a]' : 'text-[#d97706]'}>
                {allocDecision?.status ? allocDecision.status.toUpperCase() : 'CASH HOLD'}
              </span>
            </span>
            {riskFlags.length > 0 && (
              <span className="text-xs font-medium text-[#d97706]">Guardrails triggered: {riskFlags.join(', ')}</span>
            )}
          </div>
          {(allocDecision?.reasons || []).map((r, i) => (
            <p key={i} className="text-[#6e6e73]">• {r}</p>
          ))}
          {decisionCard?.humanReviewEscalation?.requiresHumanReview && (
            <div className="rounded-xl bg-[#d97706]/10 px-4 py-2.5 text-xs text-[#92400e] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
              <span>
                <strong>Human Review Required:</strong> {(decisionCard.humanReviewEscalation.reasons || []).join(' ')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* 7. EVIDENCE QUALITY INFOGRAPHIC: Large Clean Stacked Bar + Clear Counters */
export function EvidenceQualityInfographic({ evidence = [], analystReports = [], debateRecord = null, analytics = null }) {
  const stats = useMemo(
    () => buildEvidenceQualityStats({ evidence, analystReports, debateRecord, analytics }),
    [evidence, analystReports, debateRecord, analytics]
  );

  const buckets = [
    { label: 'Verified Facts', count: stats.verifiedFacts, color: '#16a34a', desc: 'Official quotes & cited news' },
    { label: 'Verified Calculations', count: stats.verifiedCalculations, color: '#0071e3', desc: 'Deterministic quant metrics' },
    { label: 'Supported Inferences', count: stats.supportedInferences, color: '#0ea5e9', desc: 'Claims backed by evidence IDs' },
    { label: 'Contested Claims', count: stats.contestedClaims, color: '#d97706', desc: 'Bull vs Bear disputes' },
    { label: 'Blocked / Unsupported', count: stats.unsupportedClaims, color: '#dc2626', desc: 'Rumours or quarantined text' },
  ];

  const total = Math.max(1, stats.totalItems);

  return (
    <div className="rounded-3xl border border-black/[0.06] bg-[#fafafa] p-4 sm:p-6 space-y-4 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold text-[#1d1d1f] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#16a34a]" />
          Evidence Quality & Claim Verification
        </span>
        <span className="text-xs text-[#6e6e73]">{stats.totalItems} audited records & claims</span>
      </div>

      <div className="h-4 rounded-full bg-[#e5e7eb] overflow-hidden flex gap-0.5">
        {buckets.map((b) =>
          b.count > 0 ? (
            <div
              key={b.label}
              title={`${b.label}: ${b.count}`}
              style={{ width: `${(b.count / total) * 100}%`, backgroundColor: b.color }}
              className="h-full"
            />
          ) : null
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-1">
        {buckets.map((b) => (
          <div key={b.label} className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
              <span className="text-xs font-medium text-[#6e6e73]">{b.label}</span>
            </div>
            <p className="text-2xl font-bold text-[#1d1d1f]">{b.count}</p>
            <p className="text-[11px] text-[#86868b] leading-snug">{b.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 8. NEWS AUDIT & QUARANTINE SEPARATION (Section E) */
export function NewsAuditInfographic({ newsAudit, evidenceById, onSelectEvidence }) {
  if (!newsAudit) return null;

  const groups = [
    {
      key: 'positive',
      title: 'Verified Positive News',
      badge: 'VERIFIED',
      tone: 'border-[#16a34a]/20 bg-[#f0fdf4]/60',
      titleColor: 'text-[#16a34a]',
      items: newsAudit.verifiedPositive || [],
      empty: 'No verified positive news or company announcements in current feed.',
    },
    {
      key: 'negative',
      title: 'Verified Negative / Risk News',
      badge: 'VERIFIED',
      tone: 'border-[#dc2626]/20 bg-[#fef2f2]/60',
      titleColor: 'text-[#dc2626]',
      items: newsAudit.verifiedNegative || [],
      empty: 'No verified negative news alerts in current feed.',
    },
    {
      key: 'quarantined',
      title: 'Unverified / Quarantined',
      badge: 'CONTESTED',
      tone: 'border-[#d97706]/25 bg-[#fffbeb]/70',
      titleColor: 'text-[#92400e]',
      items: newsAudit.unverifiedOrQuarantined || [],
      empty: 'Zero unverified rumours or injection attempts flagged.',
    },
  ];

  return (
    <div className="rounded-3xl border border-black/[0.06] bg-white p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Newspaper className="w-5 h-5 text-[#0071e3] shrink-0" />
          <div>
            <h3 className="text-base font-bold text-[#1d1d1f]">Verified News vs Unverified Rumour Audit</h3>
            <p className="text-xs text-[#6e6e73]">
              Separates verified company announcements and cited press from unverified rumours & injection attempts.
            </p>
          </div>
        </div>
        <span className="text-xs text-[#6e6e73] tabular-nums">
          {newsAudit.verifiedCount} verified · {newsAudit.quarantinedCount} filtered
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {groups.map((grp) => (
          <div key={grp.key} className={cn('rounded-2xl border p-4 space-y-3', grp.tone)}>
            <div className="flex items-center justify-between gap-2">
              <span className={cn('text-xs font-bold', grp.titleColor)}>
                {grp.title} ({grp.items.length})
              </span>
              <EpistemicBadge label={grp.badge} />
            </div>

            {grp.items.length > 0 ? (
              <div className="space-y-2.5">
                {grp.items.slice(0, 4).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const found = evidenceById?.get(item.id);
                      if (found && onSelectEvidence) onSelectEvidence(found);
                    }}
                    className="w-full text-left rounded-xl bg-white/95 border border-black/[0.06] p-3 space-y-1 hover:border-[#0071e3]/40 transition-colors cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold text-[#6e6e73]">
                      <span className="uppercase text-[#0071e3]">
                        {item.kind === 'company_announcement' ? 'Company Announcement' : 'Market Commentary'}
                      </span>
                      <span className="tabular-nums">{item.publishedAt ? String(item.publishedAt).slice(0, 10) : 'Recent'}</span>
                    </div>
                    <p className="text-xs font-semibold text-[#1d1d1f] line-clamp-2">{item.title}</p>
                    <p className="text-[11px] text-[#6e6e73] truncate">{item.publisher || 'Source vault'}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#6e6e73] leading-relaxed">{grp.empty}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* 9. CHIEF RESEARCH EDITOR QUALITY GATE SCORECARD & 5-STEP CHAINS (Section K) */
const PILLAR_LABELS = {
  marketTechnical: 'Market & Technical',
  fundamental: 'Fundamental',
  newsSentiment: 'News & Sentiment',
  agentReconciliation: 'Agent Reconciliation',
  forecast: '4-Week Forecast',
  risk: 'Risk & Sizing',
};

export function QualityGateScorecard({ qualityGate }) {
  const [selectedChainKey, setSelectedChainKey] = useState('marketTechnical');

  if (!qualityGate) {
    return (
      <div className="rounded-3xl border border-black/[0.06] bg-[#fafafa] p-6 text-center text-xs text-[#6e6e73]">
        Run the multi-agent research pipeline above to audit the report against the 100-point Chief Research Editor Quality Gate.
      </div>
    );
  }

  const score = qualityGate.finalScore ?? 0;
  const categories = Object.entries(qualityGate.breakdown || {});
  const chains = qualityGate.reasoningChains || {};
  const activeChain = chains[selectedChainKey] || Object.values(chains)[0] || null;
  const repairLog = qualityGate.repairLog || [];

  const bandColor = qualityGate.criticalFailureOverride
    ? 'border-[#dc2626]/30 bg-gradient-to-br from-[#fef2f2] to-white'
    : score >= 90
      ? 'border-[#16a34a]/25 bg-gradient-to-br from-[#f0fdf4] via-white to-[#f8fafc]'
      : score >= 80
        ? 'border-[#0071e3]/25 bg-gradient-to-br from-[#eff6ff] via-white to-[#f8fafc]'
        : 'border-[#d97706]/30 bg-gradient-to-br from-[#fffbeb] to-white';

  return (
    <div className="space-y-6">
      {/* Critical Failure Override Banner */}
      {qualityGate.criticalFailureOverride && (
        <div className="rounded-2xl border border-[#dc2626]/35 bg-[#fef2f2] p-5 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-[#991b1b]">
              Critical Integrity Override — Publication Hold
            </h4>
            {(qualityGate.criticalFailures || []).map((cf, i) => (
              <p key={i} className="text-xs text-[#7f1d1d]">• {cf}</p>
            ))}
          </div>
        </div>
      )}

      {/* Main 100-Point Scorecard Canvas */}
      <div className={cn('rounded-3xl border p-4 sm:p-6 lg:p-8 space-y-6 tabular-nums', bandColor)}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-black/[0.06]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0071e3]">
              <Award className="w-4 h-4" />
              <span>{qualityGate.auditorRole}</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-[#1d1d1f]">
              {qualityGate.bandLabel}
            </h3>
            <p className="text-xs text-[#6e6e73]">
              {qualityGate.standard} · Auto-repair cycles executed: {qualityGate.repairCyclesExecuted}/{qualityGate.maxRepairCycles}
              {qualityGate.repairCyclesExecuted > 0 && ` (Score ${qualityGate.initialScore} → ${score})`}
            </p>
          </div>

          <div className="flex items-baseline gap-2 md:text-right">
            <span
              className={cn(
                'text-5xl font-bold tracking-[-0.04em]',
                qualityGate.criticalFailureOverride
                  ? 'text-[#dc2626]'
                  : score >= 90
                    ? 'text-[#16a34a]'
                    : score >= 80
                      ? 'text-[#0071e3]'
                      : 'text-[#d97706]'
              )}
            >
              {score}
            </span>
            <span className="text-lg font-semibold text-[#6e6e73]">/ 100</span>
          </div>
        </div>

        {/* 6-Category Master Rubric Progress Bars (20/20/20/20/10/10) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
          {categories.map(([key, item]) => {
            const pct = item.max > 0 ? Math.round((item.score / item.max) * 100) : 0;
            return (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1d1d1f]">{item.label}</span>
                  <span className="font-bold text-[#1d1d1f]">
                    {item.score} / {item.max}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      pct >= 90 ? 'bg-[#16a34a]' : pct >= 70 ? 'bg-[#0071e3]' : 'bg-[#d97706]'
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Findings & False Reasoning Guardrail Disclosure */}
        <ReadMoreDisclosure
          label={`Read more: Editor repair log (${repairLog.length} checkpoints) & false-reasoning checks`}
        >
          <div className="space-y-3 text-xs">
            <div>
              <strong className="text-[#1d1d1f] block mb-1">Audit Findings & Missing Data Disclosures:</strong>
              {(qualityGate.findings || []).length > 0 ? (
                <ul className="space-y-1 text-[#424245]">
                  {qualityGate.findings.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#16a34a] font-medium">All data verification, reconciliation, and risk checks passed cleanly.</p>
              )}
            </div>

            {repairLog.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-black/[0.06]">
                <strong className="text-[#1d1d1f] block">Auto-Repair Cycle History (Max 2):</strong>
                {repairLog.map((entry) => (
                  <div key={entry.cycle} className="rounded-xl bg-white border border-black/[0.05] p-3 space-y-1">
                    <div className="flex items-center justify-between font-semibold text-[#1d1d1f]">
                      <span>{entry.cycle === 0 ? 'Initial Draft Audit' : `Repair Cycle ${entry.cycle}`}</span>
                      <span>Score {entry.score}/100 ({entry.band})</span>
                    </div>
                    {(entry.actions || []).length > 0 && (
                      <p className="text-[#0071e3]">Actions: {entry.actions.join(' · ')}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </ReadMoreDisclosure>
      </div>

      {/* Forced 5-Step Reasoning Chains Explorer */}
      {Object.keys(chains).length > 0 && (
        <div className="rounded-3xl border border-black/[0.06] bg-white p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0071e3] block">
                Disciplined Reasoning Structure
              </span>
              <h4 className="text-base font-bold text-[#1d1d1f]">
                5-Step Evidence Chain (Observation → Evidence → Interpretation → Limitation → Implication)
              </h4>
            </div>
            {activeChain?.status && <EpistemicBadge label={activeChain.status} />}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {Object.keys(chains).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedChainKey(key)}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors border',
                  selectedChainKey === key
                    ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] font-semibold'
                    : 'bg-[#f5f5f7] text-[#52525b] border-transparent hover:bg-[#e8e8ed]'
                )}
              >
                {PILLAR_LABELS[key] || key}
              </button>
            ))}
          </div>

          {activeChain && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
              {[
                { num: '1. Observation', val: activeChain.observation },
                { num: '2. Evidence', val: activeChain.evidence },
                { num: '3. Interpretation', val: activeChain.interpretation },
                { num: '4. Limitation', val: activeChain.limitation },
                { num: '5. Implication', val: activeChain.implication },
              ].map((step) => (
                <div key={step.num} className="rounded-2xl bg-[#fafafa] border border-black/[0.05] p-3.5 space-y-1.5">
                  <span className="text-[11px] font-bold text-[#0071e3] block">{step.num}</span>
                  <p className="text-xs text-[#1d1d1f] leading-relaxed">{step.val}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* 10. ACTIONABLE YES/HOLD/NO VERDICT, HIGHEST PEAK, 4W SCENARIOS, PROS/CONS & QUANT ALGORITHMS */
export function ActionAndScenariosInfographic({ symbol, quote, actionSummary }) {
  if (!actionSummary) return null;

  const { yesNoDecision, highestPeak, expected4WeekScenarios, pros = [], cons = [], algorithmsUsed = [] } = actionSummary;
  const expectedExchange = quote?.exchange || 'NSE';
  const quoteIntegrity = validateQuoteIntegrity({ symbol, exchange: expectedExchange, quote });
  const range52 = compute52WeekMetrics({ symbol, exchange: expectedExchange, quote });
  const lastPrice = quoteIntegrity.valid ? quoteIntegrity.lastPrice : null;
  const peakMetrics = computePeakDistance({
    symbol,
    exchange: expectedExchange,
    quote,
    observedPeak: highestPeak?.observedPeak,
    high52: range52.high52 ?? highestPeak?.fiftyTwoWeekHigh,
  });
  const dynamicPctFromPeak = peakMetrics.pctFromPeak;
  const effectiveLow52 = range52.low52 ?? highestPeak?.fiftyTwoWeekLow ?? null;
  const dynamicPctAboveLow52 =
    lastPrice !== null && effectiveLow52 !== null && effectiveLow52 > 0
      ? Number((((lastPrice - effectiveLow52) / effectiveLow52) * 100).toFixed(2))
      : null;

  const verdictStyle =
    yesNoDecision?.verdict === 'YES'
      ? {
          wrap: 'border-[#16a34a]/30 bg-gradient-to-br from-[#f0fdf4] via-white to-[#f8fafc]',
          badge: 'bg-[#16a34a] text-white',
          title: 'text-[#15803d]',
        }
      : yesNoDecision?.verdict === 'NO'
        ? {
            wrap: 'border-[#dc2626]/30 bg-gradient-to-br from-[#fef2f2] via-white to-[#f8fafc]',
            badge: 'bg-[#dc2626] text-white',
            title: 'text-[#b91c1c]',
          }
        : {
            wrap: 'border-[#d97706]/30 bg-gradient-to-br from-[#fffbeb] via-white to-[#f8fafc]',
            badge: 'bg-[#d97706] text-white',
            title: 'text-[#92400e]',
          };

  // Visual horizontal range scale values (Stop -> Current -> Bull -> Highest Peak)
  const stopP = expected4WeekScenarios?.bearCase?.price ?? null;
  const bullP = expected4WeekScenarios?.bullCase?.price ?? null;
  const peakP = highestPeak?.observedPeak ?? null;
  const scaleNums = [stopP, lastPrice, bullP, peakP].filter((n) => typeof n === 'number' && Number.isFinite(n));
  const minScale = scaleNums.length ? Math.min(...scaleNums) * 0.985 : 0;
  const maxScale = scaleNums.length ? Math.max(...scaleNums) * 1.015 : 100;
  const spanScale = Math.max(1, maxScale - minScale);
  const posPct = (v) => (typeof v === 'number' ? Math.max(2, Math.min(98, ((v - minScale) / spanScale) * 100)) : null);

  return (
    <div className="space-y-6">
      {/* A. YES / HOLD / NO DIRECT DECISION & WHEN-TO-BUY / HOLD-OR-EXIT RULES */}
      {yesNoDecision && (
        <div className={cn('rounded-3xl border p-4 sm:p-6 lg:p-7 space-y-5', verdictStyle.wrap)}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-black/[0.06]">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className={cn('px-3 py-1 rounded-xl text-xs font-bold tracking-wide uppercase', verdictStyle.badge)}>
                  {yesNoDecision.badge}
                </span>
                <span className="text-xs font-medium text-[#6e6e73]">
                  Direct Educational Action Guide for {symbol}
                </span>
              </div>
              <h3 className={cn('text-lg sm:text-xl font-bold leading-snug', verdictStyle.title)}>
                {yesNoDecision.headline}
              </h3>
            </div>
            <EpistemicBadge label="SUPPORTED INFERENCE" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-white/95 border border-[#16a34a]/20 p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#16a34a]">
                  When to Buy (Paper Entry Checklist)
                </span>
                <CheckCircle2 className="w-4 h-4 text-[#16a34a]" />
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
                {(yesNoDecision.whenToBuy || []).map((rule, i) => (
                  <li key={i}>• {rule}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl bg-white/95 border border-[#dc2626]/20 p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#dc2626]">
                  When to Hold or Exit (Risk Discipline)
                </span>
                <ShieldAlert className="w-4 h-4 text-[#dc2626]" />
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
                {(yesNoDecision.whenToHoldOrExit || []).map((rule, i) => (
                  <li key={i}>• {rule}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* B. VERIFIED HIGHEST PEAK & EXPECTED 4-WEEK SCENARIO BANDS */}
      {(highestPeak || expected4WeekScenarios) && (
        <div className="rounded-3xl border border-black/[0.06] bg-white p-4 sm:p-6 lg:p-7 space-y-6 tabular-nums">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#1d1d1f]">
                Verified Highest Peak & 4-Week Expected Range
              </h3>
              <p className="text-xs text-[#6e6e73]">
                {expected4WeekScenarios?.disclosure || 'Volatility-derived statistical band for educational simulation only.'}
              </p>
              <p className="text-[11px] text-[#6e6e73] mt-1">
                {quoteIntegrity.exchange}: {quoteIntegrity.symbol} ·{' '}
                {quoteIntegrity.timestampIst ? `Updated ${quoteIntegrity.timestampIst}` : 'Timestamp unavailable'}
                {quoteIntegrity.isUnavailable && (
                  <span className="ml-1.5 font-semibold text-[#dc2626]">· {quoteIntegrity.reason}</span>
                )}
                {!quoteIntegrity.isUnavailable && quoteIntegrity.isStale && (
                  <span className="ml-1.5 font-semibold text-[#d97706]">· Stale / EOD quote</span>
                )}
              </p>
            </div>
            <EpistemicBadge label={quoteIntegrity.isUnavailable ? 'UNAVAILABLE' : 'CALCULATED'} />
          </div>

          {/* Highlighted Peak Strip */}
          {highestPeak && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-2xl bg-[#fafafa] border border-black/[0.06] p-4">
              <div>
                <span className="text-[11px] font-medium text-[#6e6e73] block">
                  {highestPeak.peakSourceLabel || 'Highest Peak'}
                </span>
                <span className="text-xl font-bold text-[#1d1d1f] block mt-0.5">
                  {peakMetrics.peakPrice ? formatInr(peakMetrics.peakPrice) : highestPeak.observedPeak ? formatInr(highestPeak.observedPeak) : '—'}
                </span>
                {dynamicPctFromPeak !== null ? (
                  <span className={cn('text-[11px] font-semibold', dynamicPctFromPeak >= -3 ? 'text-[#16a34a]' : 'text-[#d97706]')}>
                    {formatSignedPct(dynamicPctFromPeak)} vs peak
                  </span>
                ) : (
                  <span className="text-[11px] text-[#dc2626]">{peakMetrics.reason || 'Unavailable'}</span>
                )}
              </div>
              <div>
                <span className="text-[11px] font-medium text-[#6e6e73] block">52W Low / Floor</span>
                <span className="text-xl font-bold text-[#1d1d1f] block mt-0.5">
                  {effectiveLow52 ? formatInr(effectiveLow52) : '—'}
                </span>
                <span className={cn('text-[11px] font-semibold', dynamicPctAboveLow52 !== null ? 'text-[#16a34a]' : 'text-[#6e6e73]')}>
                  {dynamicPctAboveLow52 !== null ? `${formatSignedPct(dynamicPctAboveLow52)} vs 52W low` : 'Exchange reference'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-[#6e6e73] block">60-Session Ceiling</span>
                <span className="text-xl font-bold text-[#1d1d1f] block mt-0.5">
                  {highestPeak.swing60dHigh ? formatInr(highestPeak.swing60dHigh) : '—'}
                </span>
                <span className="text-[11px] text-[#6e6e73]">3-month swing peak</span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-[#6e6e73] block">20-Session Ceiling</span>
                <span className="text-xl font-bold text-[#1d1d1f] block mt-0.5">
                  {highestPeak.swing20dHigh ? formatInr(highestPeak.swing20dHigh) : '—'}
                </span>
                <span className="text-[11px] text-[#6e6e73]">1-month resistance</span>
              </div>
            </div>
          )}

          {/* Visual Horizontal Price Map (Stop -> Current -> Bull -> Highest Peak) */}
          {scaleNums.length >= 2 && (
            <div className="space-y-2 pt-1">
              <div className="relative h-8 rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-visible">
                {stopP && bullP && (
                  <div
                    className="absolute top-2 bottom-2 rounded-full bg-gradient-to-r from-[#dc2626]/25 via-[#0071e3]/25 to-[#16a34a]/30"
                    style={{
                      left: `${posPct(stopP)}%`,
                      width: `${Math.max(4, (posPct(bullP) || 50) - (posPct(stopP) || 10))}%`,
                    }}
                  />
                )}
                {[
                  { label: 'Stop', val: stopP, color: 'bg-[#dc2626]' },
                  { label: 'LTP', val: lastPrice, color: 'bg-[#1d1d1f]' },
                  { label: '4W Bull', val: bullP, color: 'bg-[#16a34a]' },
                  { label: 'Peak', val: peakP, color: 'bg-[#0071e3]' },
                ]
                  .filter((m) => m.val !== null)
                  .map((m) => (
                    <div
                      key={m.label}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center"
                      style={{ left: `${posPct(m.val)}%` }}
                      title={`${m.label}: ${formatInr(m.val)}`}
                    >
                      <span className={cn('w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm', m.color)} />
                    </div>
                  ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#6e6e73]">
                {stopP && <span><strong className="text-[#dc2626]">● Stop:</strong> {formatInr(stopP)}</span>}
                {lastPrice && <span><strong className="text-[#1d1d1f]">● Spot:</strong> {formatInr(lastPrice)}</span>}
                {bullP && <span><strong className="text-[#16a34a]">● 4W Bull Band:</strong> {formatInr(bullP)}</span>}
                {peakP && <span><strong className="text-[#0071e3]">● Highest Peak:</strong> {formatInr(peakP)}</span>}
              </div>
            </div>
          )}

          {/* 3 Expected 4-Week Scenario Cards */}
          {expected4WeekScenarios && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-[#dc2626]/20 bg-[#fef2f2]/60 p-4 space-y-1.5">
                <span className="text-[11px] font-bold uppercase text-[#dc2626]">
                  {expected4WeekScenarios.bearCase?.label}
                </span>
                <p className="text-xl font-bold text-[#1d1d1f]">
                  {expected4WeekScenarios.bearCase?.price ? formatInr(expected4WeekScenarios.bearCase.price) : '—'}{' '}
                  <span className="text-xs font-semibold text-[#dc2626]">
                    ({expected4WeekScenarios.bearCase?.pct}%)
                  </span>
                </p>
                <p className="text-xs text-[#424245] leading-relaxed">{expected4WeekScenarios.bearCase?.condition}</p>
              </div>

              <div className="rounded-2xl border border-black/[0.08] bg-[#fafafa] p-4 space-y-1.5">
                <span className="text-[11px] font-bold uppercase text-[#0071e3]">
                  {expected4WeekScenarios.baseCase?.label}
                </span>
                <p className="text-xl font-bold text-[#1d1d1f]">
                  {expected4WeekScenarios.baseCase?.lowPrice && expected4WeekScenarios.baseCase?.highPrice
                    ? `${formatInr(expected4WeekScenarios.baseCase.lowPrice)} – ${formatInr(expected4WeekScenarios.baseCase.highPrice)}`
                    : '—'}
                </p>
                <p className="text-xs text-[#424245] leading-relaxed">{expected4WeekScenarios.baseCase?.condition}</p>
              </div>

              <div className="rounded-2xl border border-[#16a34a]/20 bg-[#f0fdf4]/60 p-4 space-y-1.5">
                <span className="text-[11px] font-bold uppercase text-[#16a34a]">
                  {expected4WeekScenarios.bullCase?.label}
                </span>
                <p className="text-xl font-bold text-[#1d1d1f]">
                  {expected4WeekScenarios.bullCase?.price ? formatInr(expected4WeekScenarios.bullCase.price) : '—'}{' '}
                  <span className="text-xs font-semibold text-[#16a34a]">
                    (+{expected4WeekScenarios.bullCase?.pct}%)
                  </span>
                </p>
                <p className="text-xs text-[#424245] leading-relaxed">{expected4WeekScenarios.bullCase?.condition}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* C. EVIDENCE-GROUNDED PROS VS CONS */}
      {(pros.length > 0 || cons.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-3xl border border-[#16a34a]/20 bg-[#f0fdf4]/50 p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#16a34a] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Verified Strengths (Pros)
              </span>
              <EpistemicBadge label="VERIFIED" />
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
              {pros.length > 0 ? (
                pros.map((p, i) => <li key={i}>• {p}</li>)
              ) : (
                <li className="text-[#6e6e73]">No verified bullish fundamental or momentum advantages verified in current snapshot.</li>
              )}
            </ul>
          </div>

          <div className="rounded-3xl border border-[#dc2626]/20 bg-[#fef2f2]/50 p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#dc2626] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" /> Risks & Data Gaps (Cons)
              </span>
              <EpistemicBadge label="CONTESTED" />
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-[#1d1d1f] leading-relaxed">
              {cons.length > 0 ? (
                cons.map((c, i) => <li key={i}>• {c}</li>)
              ) : (
                <li className="text-[#6e6e73]">No material downside or disclosure gap flagged in current snapshot.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* D. REAL-TIME QUANT ALGORITHMS USED */}
      {algorithmsUsed.length > 0 && (
        <div className="rounded-3xl border border-black/[0.06] bg-white p-4 sm:p-6 lg:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#1d1d1f]">
                Real-Time Quantitative & Risk Algorithms Used
              </h3>
              <p className="text-xs text-[#6e6e73]">
                Reproducible mathematical models run by our Python/JS engine — never guessed by language models.
              </p>
            </div>
            <EpistemicBadge label="CALCULATED" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
            {algorithmsUsed.map((alg) => (
              <div key={alg.id} className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1d1d1f]">{alg.name}</span>
                  <EpistemicBadge label={alg.status} />
                </div>
                <p className="text-sm font-bold text-[#0071e3]">{alg.liveValue}</p>
                <p className="text-[11px] font-mono text-[#6e6e73] bg-white rounded-lg px-2.5 py-1 border border-black/[0.04]">
                  {alg.formula}
                </p>
                <p className="text-xs text-[#424245] leading-relaxed">{alg.simpleMeaning}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
