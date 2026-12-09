import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { DualLayerBox, GlossaryTerm } from '@/components/ui/MetricExplainer';
import { buildEvidenceQualityStats, unwrapMetricNumber } from '@/lib/financialExplainers';
import { cn, formatInr, formatSignedPct } from '@/lib/utils';

/* 1. MARKET OVERVIEW: Indexed Stock vs NIFTY 50 + 52W Position + Breadth */
export function MarketOverviewInfographic({ symbol, quote, bench, analytics, marketBreadth }) {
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
    const w = 680;
    const h = 210;
    const pl = 44;
    const pr = 16;
    const pt = 14;
    const pb = 26;
    const iw = w - pl - pr;
    const ih = h - pt - pb;
    const toX = (i) => pl + (i / Math.max(1, valid.length - 1)) * iw;
    const toY = (v) => pt + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * ih;

    const stockPts = valid.map((d, i) => `${toX(i).toFixed(1)},${toY(d.stockIndexed).toFixed(1)}`).join(' ');
    const benchPts = hasBench
      ? valid
          .filter((d) => Number.isFinite(d.benchmarkIndexed))
          .map((d) => {
            const idx = valid.indexOf(d);
            return `${toX(idx).toFixed(1)},${toY(d.benchmarkIndexed).toFixed(1)}`;
          })
          .join(' ')
      : '';

    const last = valid[valid.length - 1];
    const stockDelta = last.stockIndexed - 100;
    const benchDelta = hasBench && Number.isFinite(last.benchmarkIndexed) ? last.benchmarkIndexed - 100 : null;
    return { valid, hasBench, yMin, yMax, w, h, pl, pr, pt, pb, toX, toY, stockPts, benchPts, stockDelta, benchDelta };
  }, [series]);

  const activePoint = chart && hoverIdx !== null ? chart.valid[hoverIdx] : chart?.valid?.[chart.valid.length - 1];

  // 52-week range position
  const low52 = quote?.fiftyTwoWeekLow;
  const high52 = quote?.fiftyTwoWeekHigh;
  const ltp = quote?.lastPrice;
  const pos52Pct =
    low52 && high52 && ltp && high52 > low52
      ? Math.max(0, Math.min(100, ((ltp - low52) / (high52 - low52)) * 100))
      : null;

  // Market breadth
  const adv = marketBreadth?.advances ?? 0;
  const dec = marketBreadth?.declines ?? 0;
  const totalBreadth = adv + dec;
  const advPct = totalBreadth > 0 ? Math.round((adv / totalBreadth) * 100) : null;

  const excess20 = analytics?.metrics?.benchmarkRelative20d?.sufficient
    ? analytics.metrics.benchmarkRelative20d.value.excessReturn20d * 100
    : analytics?.metrics?.excessReturnVsNifty20dPct ?? null;

  return (
    <div className="space-y-4">
      {/* Top visual comparison cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 tabular-nums">
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-1.5">
          <span className="text-[11px] font-medium text-[#6e6e73] block">Latest Stock Price & Daily Move</span>
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-[#1d1d1f]">{formatInr(quote?.lastPrice)}</span>
            {quote?.changePct !== null && quote?.changePct !== undefined && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-xs font-semibold',
                  quote.changePct >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                )}
              >
                {quote.changePct >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {formatSignedPct(quote.changePct)} today
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            {quote?.changePct >= 0
              ? 'Up today compared to previous close.'
              : quote?.changePct < 0
                ? 'Down today compared to previous close.'
                : 'Flat today compared to previous close.'}{' '}
            Source: {quote?.source || 'Unavailable'}
          </p>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#6e6e73]">
            <GlossaryTerm term="Benchmark outperformance" label="20D vs NIFTY 50" />
            <span>NIFTY: {bench?.lastPrice ? bench.lastPrice.toLocaleString('en-IN') : '—'}</span>
          </div>
          <div className="text-2xl font-semibold">
            {excess20 !== null ? (
              <span className={excess20 >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                {excess20 >= 0 ? `+${excess20.toFixed(2)}% Ahead` : `${excess20.toFixed(2)}% Behind`}
              </span>
            ) : (
              <span className="text-[#6e6e73] text-base">Insufficient aligned bars</span>
            )}
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            {excess20 === null
              ? 'Need 21 matching trading days with NIFTY 50.'
              : excess20 >= 0
                ? `${symbol} gained ${excess20.toFixed(2)} percentage points more than the broad market over 4 weeks.`
                : `${symbol} trailed the broad NIFTY 50 index by ${Math.abs(excess20).toFixed(2)} percentage points over 4 weeks.`}
          </p>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[#6e6e73]">
            <span>52-Week Price Range</span>
            <span>{pos52Pct !== null ? `${pos52Pct.toFixed(0)}th percentile` : '—'}</span>
          </div>
          {pos52Pct !== null ? (
            <>
              <div className="relative h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0071e3]"
                  style={{ width: `${pos52Pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#6e6e73]">
                <span>Low: {formatInr(low52)}</span>
                <span>High: {formatInr(high52)}</span>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#6e6e73]">52-week high/low unavailable from current quote feed.</p>
          )}
          {advPct !== null && (
            <div className="pt-1 border-t border-black/[0.06] flex items-center justify-between text-[11px] text-[#6e6e73]">
              <span>NIFTY Breadth</span>
              <span className="font-medium text-[#1d1d1f]">
                {adv} advancing / {dec} declining ({advPct}% up)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Indexed Performance Chart (Stock vs NIFTY 50) */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-[#1d1d1f]">
              {symbol} vs NIFTY 50 Indexed Comparison (<GlossaryTerm term="Relative strength" label="Relative Strength" /> · Start = 100)
            </span>
            <p className="text-[11px] text-[#6e6e73]">
              If you invested ₹100 at the start of this chart, this shows what it would be worth today in {symbol} vs NIFTY 50.
            </p>
          </div>
          {activePoint && (
            <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums bg-[#f5f5f7] px-3 py-1.5 rounded-xl">
              <span className="font-medium text-[#1d1d1f]">{activePoint.date}</span>
              <span className="text-[#0071e3] font-semibold">
                {symbol}: {activePoint.stockIndexed?.toFixed(1)} ({formatInr(activePoint.close)})
              </span>
              {Number.isFinite(activePoint.benchmarkIndexed) && (
                <span className="text-[#6e6e73] font-medium">
                  NIFTY 50: {activePoint.benchmarkIndexed.toFixed(1)}
                </span>
              )}
            </div>
          )}
        </div>

        {chart ? (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chart.w} ${chart.h}`}
              className="w-full h-52 select-none"
              onMouseLeave={() => setHoverIdx(null)}
            >
              <line
                x1={chart.pl}
                y1={chart.toY(100)}
                x2={chart.w - chart.pr}
                y2={chart.toY(100)}
                stroke="rgba(0,0,0,0.14)"
                strokeDasharray="3 3"
              />
              <text x={4} y={chart.pt + 10} fontSize="10" fill="#86868b">
                {chart.yMax.toFixed(0)}
              </text>
              <text x={4} y={chart.toY(100) + 3} fontSize="10" fill="#86868b">
                100
              </text>
              <text x={4} y={chart.h - chart.pb} fontSize="10" fill="#86868b">
                {chart.yMin.toFixed(0)}
              </text>

              {chart.benchPts && (
                <polyline
                  fill="none"
                  stroke="#86868b"
                  strokeWidth="1.6"
                  strokeDasharray="4 4"
                  points={chart.benchPts}
                />
              )}
              <polyline fill="none" stroke="#0071e3" strokeWidth="2.4" points={chart.stockPts} />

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
                    r="4"
                    fill="#0071e3"
                    stroke="#ffffff"
                    strokeWidth="1.5"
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
                  onMouseEnter={() => setHoverIdx(i)}
                />
              ))}

              <text x={chart.pl} y={chart.h - 6} fontSize="10" fill="#86868b">
                {chart.valid[0]?.date}
              </text>
              <text x={chart.w - chart.pr} y={chart.h - 6} fontSize="10" fill="#86868b" textAnchor="end">
                {chart.valid[chart.valid.length - 1]?.date}
              </text>
            </svg>
          </div>
        ) : (
          <div className="rounded-xl bg-[#f5f5f7] p-6 text-center text-xs text-[#6e6e73]">
            Aligned historical closing bars are currently unavailable to plot the relative performance chart.
          </div>
        )}
      </div>
    </div>
  );
}

/* 2. FUNDAMENTAL HEALTH: Revenue/Profit Trends, Profitability, Valuation, Banking Asset Quality */
export function FundamentalHealthInfographic({
  symbol,
  sector,
  fundamentals,
  fundamentalsHistory = [],
  corporateActions = [],
  skills = null,
  onSelectEvidence,
  evidenceById,
}) {
  const isBank = /bank|financial/i.test(sector || '');
  const earningsSkill = skills?.earnings_review;
  const valSkill = skills?.valuation_review;
  const bsSkill = skills?.balance_sheet_review;

  const hasStructured = Boolean(fundamentals);
  const revTrend = fundamentalsHistory.filter((f) => f.revenue !== null || f.netProfit !== null);
  const maxRev = Math.max(1, ...revTrend.map((f) => Math.max(Number(f.revenue || 0), Number(f.netProfit || 0))));

  return (
    <div className="space-y-4">
      {hasStructured ? (
        <>
          {/* Verified Key Fundamental Ratios Table (Screener.in inspired) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-black/[0.07] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] bg-white text-xs tabular-nums overflow-hidden">
            <div className="p-3.5">
              <GlossaryTerm term="P/E" label="P/E Ratio" currentValue={fundamentals.peRatio ?? 'N/A'} className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 text-lg font-semibold text-[#1d1d1f]">{fundamentals.peRatio ?? '—'}</p>
              <p className="text-[11px] text-[#86868b]">Price paid per ₹1 profit</p>
            </div>
            <div className="p-3.5">
              <GlossaryTerm term="P/B" label="P/B Ratio" currentValue={fundamentals.pbRatio ?? 'N/A'} className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 text-lg font-semibold text-[#1d1d1f]">{fundamentals.pbRatio ?? '—'}</p>
              <p className="text-[11px] text-[#86868b]">Price vs net book value</p>
            </div>
            <div className="p-3.5">
              <GlossaryTerm term="ROE" label="ROE (%)" currentValue={fundamentals.roe !== null ? `${fundamentals.roe}%` : 'N/A'} className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 text-lg font-semibold text-[#16a34a]">{fundamentals.roe !== null ? `${fundamentals.roe}%` : '—'}</p>
              <p className="text-[11px] text-[#86868b]">Return on shareholder equity</p>
            </div>
            <div className="p-3.5">
              <GlossaryTerm term="ROA" label={fundamentals.roa !== null ? 'ROA (%)' : 'ROCE (%)'} currentValue={fundamentals.roa !== null ? `${fundamentals.roa}%` : fundamentals.roce !== null ? `${fundamentals.roce}%` : 'N/A'} className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 text-lg font-semibold text-[#1d1d1f]">
                {fundamentals.roa !== null ? `${fundamentals.roa}%` : fundamentals.roce !== null ? `${fundamentals.roce}%` : '—'}
              </p>
              <p className="text-[11px] text-[#86868b]">{fundamentals.roa !== null ? 'Return on total assets' : 'Capital efficiency'}</p>
            </div>
          </div>

          {/* Revenue & Profit Trend Bars + Margins */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1d1d1f]">Revenue & Net Profit Trend ({fundamentals.fiscalPeriod})</span>
                <span className="text-[11px] text-[#6e6e73]">Source: {fundamentals.source}</span>
              </div>
              {revTrend.length > 0 ? (
                <div className="space-y-3 tabular-nums">
                  {revTrend.map((row) => (
                    <div key={row.fiscalPeriod} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#1d1d1f]">{row.fiscalPeriod}</span>
                        <span className="text-[#6e6e73]">
                          Rev: {row.revenue ?? '—'} · Profit: <strong className="text-[#16a34a]">{row.netProfit ?? '—'}</strong>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
                          <div className="h-full bg-[#0071e3] rounded-full" style={{ width: `${Math.min(100, (Number(row.revenue || 0) / maxRev) * 100)}%` }} />
                        </div>
                        <div className="h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
                          <div className="h-full bg-[#16a34a] rounded-full" style={{ width: `${Math.min(100, (Number(row.netProfit || 0) / maxRev) * 100)}%` }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#6e6e73]">Single snapshot loaded; multi-quarter trend bars populate as additional quarterly datasets are ingested.</p>
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3 text-xs tabular-nums">
              <span className="font-semibold text-[#1d1d1f] block">
                {isBank ? 'Banking Quality & Profitability' : 'Profitability & Leverage'}
              </span>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#6e6e73]">Operating Margin</span>
                  <span className="font-semibold text-[#1d1d1f]">{fundamentals.profitMargins?.operatingMarginPct ?? '—'}%</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6e6e73]">Net Profit Margin</span>
                  <span className="font-semibold text-[#16a34a]">{fundamentals.profitMargins?.netMarginPct ?? '—'}%</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6e6e73]">Debt / Equity</span>
                  <span className="font-semibold text-[#1d1d1f]">{fundamentals.debtToEquity ?? '—'}</span>
                </div>
                {isBank && (
                  <>
                    <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between">
                      <GlossaryTerm term="NIM" label="Net Interest Margin (NIM)" className="text-[#6e6e73]" />
                      <span className="font-semibold text-[#1d1d1f]">{fundamentals.nim !== null ? `${fundamentals.nim}%` : 'Not in feed'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <GlossaryTerm term="GNPA" label="GNPA / NNPA" className="text-[#6e6e73]" />
                      <span className="font-semibold text-[#1d1d1f]">
                        {fundamentals.gnpa !== null ? `${fundamentals.gnpa}% / ${fundamentals.nnpa ?? '—'}%` : 'Not in feed'}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Honest Missing-Data Infographic (Zero fabricated P/E or revenue) */
        <div className="rounded-2xl border border-[#d97706]/25 bg-[#d97706]/[0.06] p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-[#1d1d1f]">
                Structured Audited Financial Statements Not Included in Live Exchange Quote Feed
              </p>
              <p className="text-[#6e6e73] leading-relaxed">
                Live NSE quote endpoints return price, range, and corporate actions—not audited quarterly income statements. Rather than inventing fake{' '}
                <GlossaryTerm term="P/E" label="P/E" />, <GlossaryTerm term="P/B" label="P/B" />, <GlossaryTerm term="ROE" label="ROE" />, or{' '}
                {isBank ? (
                  <>
                    banking <GlossaryTerm term="NIM" label="NIM" /> / <GlossaryTerm term="GNPA" label="GNPA & NNPA" />
                  </>
                ) : (
                  <GlossaryTerm term="ROA" label="ROA" />
                )}{' '}
                numbers, this desk keeps missing ratios unfabricated and surfaces only verified corporate actions and cited filings/news below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
            <div className="rounded-xl bg-white border border-black/[0.06] p-3">
              <GlossaryTerm term="P/E" label="P/E & P/B Valuation" className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 font-semibold text-[#d97706]">Awaiting filing dataset</p>
            </div>
            <div className="rounded-xl bg-white border border-black/[0.06] p-3">
              <GlossaryTerm term="ROE" label="ROE & ROA Profitability" className="text-[11px] text-[#6e6e73]" />
              <p className="mt-1 font-semibold text-[#d97706]">Awaiting filing dataset</p>
            </div>
            <div className="rounded-xl bg-white border border-black/[0.06] p-3">
              <span className="text-[11px] text-[#6e6e73] block">Corporate Actions</span>
              <p className="mt-1 font-semibold text-[#1d1d1f]">{corporateActions.length} verified event(s)</p>
            </div>
            <div className="rounded-xl bg-white border border-black/[0.06] p-3">
              {isBank ? (
                <GlossaryTerm term="GNPA" label="NIM / GNPA / NNPA" className="text-[11px] text-[#6e6e73]" />
              ) : (
                <span className="text-[11px] text-[#6e6e73] block">Cited Financial Mentions</span>
              )}
              <p className="mt-1 font-semibold text-[#1d1d1f]">
                {(earningsSkill?.data?.matchedItems?.length || 0) + (bsSkill?.data?.mentions?.length || 0)} cited item(s)
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Verified Corporate Actions & Cited Earnings/Balance Sheet Evidence */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2">
          <span className="font-semibold text-[#1d1d1f] block">NSE Corporate Actions Timeline</span>
          {corporateActions.length > 0 ? (
            <div className="divide-y divide-black/[0.06] tabular-nums">
              {corporateActions.slice(0, 4).map((ca, idx) => (
                <div key={`${ca.exDate}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                  <span className="text-[#1d1d1f] font-medium truncate">{ca.purpose || ca.actionType}</span>
                  <span className="text-[#6e6e73] shrink-0">Ex: {ca.exDate || '—'}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[#6e6e73]">No recent dividend, split, or bonus corporate actions recorded in this window.</p>
          )}
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2">
          <span className="font-semibold text-[#1d1d1f] block">Verified Earnings, Margin & Balance-Sheet Mentions</span>
          {(earningsSkill?.data?.matchedItems?.length || 0) + (valSkill?.data?.valuationMentions?.length || 0) > 0 ? (
            <div className="space-y-2">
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
                    className="w-full text-left rounded-xl bg-white border border-black/[0.06] px-3 py-2 hover:border-[#0071e3]/40 transition-colors cursor-pointer"
                  >
                    <span className="font-medium text-[#1d1d1f] block truncate">{m.title}</span>
                    <span className="text-[11px] text-[#0071e3]">Inspect cited source · {m.publishedAt?.slice(0, 10) || 'Recent'}</span>
                  </button>
                ))}
            </div>
          ) : (
            <p className="text-[#6e6e73]">No verified quarterly earnings or balance-sheet disclosures found in the current news vault for {symbol}.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/* 3. TECHNICAL HEALTH: Price + Moving Average Chart, RSI Gauge, Volume Bar, Support/Resistance */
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
    const w = 680;
    const h = 230;
    const pl = 56;
    const pr = 16;
    const pt = 14;
    const pb = 26;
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
    <div className="space-y-4">
      {/* Price & Moving Average Chart */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-[#1d1d1f]">
              Price, <GlossaryTerm term="SMA" label="SMA-20 / SMA-50" /> & Support/Resistance Chart
            </span>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-[#6e6e73]">
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#1d1d1f] inline-block" /> Close Price</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#0071e3] inline-block" /> SMA-20 ({sma20 ? formatInr(sma20) : '—'})</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#d97706] inline-block" /> SMA-50 ({sma50 ? formatInr(sma50) : '—'})</span>
              {ema20 && (
                <span>
                  <GlossaryTerm term="EMA" label="EMA-20" currentValue={formatInr(ema20)} />: {formatInr(ema20)}
                </span>
              )}
            </div>
          </div>

          {activeBar && (
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-1.5 text-[11px] tabular-nums flex flex-wrap gap-3">
              <span className="font-medium text-[#1d1d1f]">{activeBar.date}</span>
              <span>Close: <strong>{formatInr(activeBar.close)}</strong></span>
              {activeBar.sma20 && <span className="text-[#0071e3]">SMA-20: {formatInr(activeBar.sma20)}</span>}
              {activeBar.sma50 && <span className="text-[#d97706]">SMA-50: {formatInr(activeBar.sma50)}</span>}
            </div>
          )}
        </div>

        {priceChart ? (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${priceChart.w} ${priceChart.h}`}
              className="w-full h-56 select-none"
              onMouseLeave={() => setHoverIdx(null)}
            >
              {/* Support & Resistance dashed guides */}
              {sr?.resistance20d && (
                <>
                  <line
                    x1={priceChart.pl}
                    y1={priceChart.toY(sr.resistance20d)}
                    x2={priceChart.w - priceChart.pr}
                    y2={priceChart.toY(sr.resistance20d)}
                    stroke="#dc2626"
                    strokeOpacity="0.35"
                    strokeDasharray="3 3"
                  />
                  <text x={priceChart.w - priceChart.pr - 4} y={priceChart.toY(sr.resistance20d) - 4} fontSize="9" fill="#dc2626" textAnchor="end">
                    20D Resistance ₹{sr.resistance20d}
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
                    strokeOpacity="0.4"
                    strokeDasharray="3 3"
                  />
                  <text x={priceChart.w - priceChart.pr - 4} y={priceChart.toY(sr.support20d) - 4} fontSize="9" fill="#16a34a" textAnchor="end">
                    20D Support ₹{sr.support20d}
                  </text>
                </>
              )}

              <text x={4} y={priceChart.pt + 10} fontSize="10" fill="#86868b">
                ₹{priceChart.yMax.toFixed(0)}
              </text>
              <text x={4} y={priceChart.h - priceChart.pb} fontSize="10" fill="#86868b">
                ₹{priceChart.yMin.toFixed(0)}
              </text>

              {priceChart.sma50Pts && <polyline fill="none" stroke="#d97706" strokeWidth="1.6" points={priceChart.sma50Pts} />}
              {priceChart.sma20Pts && <polyline fill="none" stroke="#0071e3" strokeWidth="1.8" points={priceChart.sma20Pts} />}
              <polyline fill="none" stroke="#1d1d1f" strokeWidth="2.2" points={priceChart.closePts} />

              {hoverIdx !== null && series[hoverIdx] && (
                <circle
                  cx={priceChart.toX(hoverIdx)}
                  cy={priceChart.toY(series[hoverIdx].close)}
                  r="4"
                  fill="#1d1d1f"
                  stroke="#ffffff"
                  strokeWidth="1.5"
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
                  onMouseEnter={() => setHoverIdx(i)}
                />
              ))}

              <text x={priceChart.pl} y={priceChart.h - 6} fontSize="10" fill="#86868b">
                {series[0]?.date}
              </text>
              <text x={priceChart.w - priceChart.pr} y={priceChart.h - 6} fontSize="10" fill="#86868b" textAnchor="end">
                {series[series.length - 1]?.date}
              </text>
            </svg>
          </div>
        ) : (
          <p className="text-xs text-[#6e6e73] py-6 text-center">Insufficient price bars to render moving-average chart.</p>
        )}
      </div>

      {/* RSI Visual Gauge + Volume Comparison + MACD & Support/Resistance */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        {/* RSI Gauge */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <GlossaryTerm term="RSI" label="RSI (14-Day) Gauge" currentValue={rsi14 !== null ? rsi14.toFixed(1) : 'Insufficient'} className="font-semibold text-[#1d1d1f]" />
            <span className="text-base font-semibold tabular-nums text-[#1d1d1f]">{rsi14 !== null ? rsi14.toFixed(1) : '—'}</span>
          </div>

          <div className="space-y-1.5">
            <div className="relative h-3 rounded-full overflow-hidden flex">
              <div className="w-[30%] bg-[#0071e3]/25" title="Oversold (<30)" />
              <div className="w-[40%] bg-[#16a34a]/20" title="Neutral / Healthy (30-70)" />
              <div className="w-[30%] bg-[#dc2626]/25" title="Overbought (>70)" />
              {rsi14 !== null && (
                <div
                  className="absolute top-0 bottom-0 w-1.5 -ml-0.5 rounded-full bg-[#1d1d1f]"
                  style={{ left: `${Math.max(2, Math.min(98, rsi14))}%` }}
                />
              )}
            </div>
            <div className="flex justify-between text-[10px] text-[#86868b] tabular-nums">
              <span>0 Oversold</span>
              <span>30</span>
              <span>50</span>
              <span>70</span>
              <span>100 Overbought</span>
            </div>
          </div>

          <DualLayerBox
            simpleText={
              rsi14 === null
                ? `Need at least 15 days of prices to measure momentum for ${symbol}.`
                : rsi14 >= 70
                  ? `${symbol} has been rising very quickly. It is in an overheated zone where short cool-offs often happen, though this alone does not guarantee a drop.`
                  : rsi14 <= 30
                    ? `${symbol} has dropped sharply recently and sits in oversold territory.`
                    : rsi14 >= 55
                      ? `${symbol} has steady upward momentum—buyers are stronger than sellers without extreme overheating.`
                      : `Momentum is balanced—neither buyers nor sellers have pushed prices to an extreme.`
            }
            professionalText={
              rsi14 !== null
                ? `14-period Wilder RSI stands at ${rsi14.toFixed(1)} across ${analytics?.observationCount ?? 0} sessions.`
                : 'Insufficient observations for Wilder RSI-14.'
            }
          />
        </div>

        {/* Volume Comparison Bar */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3 tabular-nums">
          <div className="flex items-center justify-between">
            <GlossaryTerm term="Relative volume" label="Volume vs 20D Avg" currentValue={volRatio !== null ? `${volRatio.toFixed(2)}×` : 'Insufficient'} className="font-semibold text-[#1d1d1f]" />
            <span className="text-base font-semibold text-[#1d1d1f]">{volRatio !== null ? `${volRatio.toFixed(2)}×` : '—'}</span>
          </div>

          {volRatio !== null ? (
            <div className="space-y-2">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[#6e6e73]">
                  <span>Latest session</span>
                  <span className="font-medium text-[#1d1d1f]">{latestVol?.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className={cn('h-full rounded-full', volRatio >= 1.5 ? 'bg-[#0071e3]' : volRatio < 0.75 ? 'bg-[#d97706]' : 'bg-[#16a34a]')}
                    style={{ width: `${Math.min(100, (volRatio / Math.max(2, volRatio)) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[#6e6e73]">
                  <span>20-session average</span>
                  <span className="font-medium text-[#1d1d1f]">{avgVol?.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#86868b]"
                    style={{ width: `${Math.min(100, (1 / Math.max(2, volRatio)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[#6e6e73]">20-session volume baseline unavailable.</p>
          )}

          <DualLayerBox
            simpleText={
              volRatio === null
                ? 'Volume history is incomplete, so trading crowd strength cannot be measured.'
                : volRatio < 0.75
                  ? `Only about ${Math.round(volRatio * 100)}% of the usual shares traded. The move lacks strong crowd confirmation.`
                  : volRatio >= 1.5
                    ? `${volRatio.toFixed(2)}× normal volume traded—strong participation backing recent price movement.`
                    : `Normal trading volume (${volRatio.toFixed(2)}× of average)—steady day-to-day participation.`
            }
            professionalText={
              volRatio !== null
                ? `Relative volume ratio is ${volRatio.toFixed(2)}× (${latestVol?.toLocaleString('en-IN')} vs ${avgVol?.toLocaleString('en-IN')} 20D mean).`
                : 'Insufficient non-zero volume series.'
            }
          />
        </div>

        {/* Support, Resistance & MACD */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3 tabular-nums">
          <div className="flex items-center justify-between">
            <GlossaryTerm term="MACD" label="Momentum & Levels" className="font-semibold text-[#1d1d1f]" />
            <span className="text-[11px] text-[#6e6e73]">From OHLCV bars</span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#6e6e73]">MACD (12,26,9)</span>
              <span className={cn('font-semibold', macdVal ? (macdVal.histogram >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]') : 'text-[#6e6e73]')}>
                {macdVal ? `${macdVal.macdLine} / Sig ${macdVal.signalLine} (${macdVal.trend.replace('_', ' ')})` : 'Need ≥ 35 bars'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6e6e73]">20D Resistance (Ceiling)</span>
              <span className="font-semibold text-[#dc2626]">{sr?.resistance20d ? formatInr(sr.resistance20d) : '—'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6e6e73]">20D Support (Floor)</span>
              <span className="font-semibold text-[#16a34a]">{sr?.support20d ? formatInr(sr.support20d) : '—'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6e6e73]">60D Range (Low – High)</span>
              <span className="font-medium text-[#1d1d1f]">
                {sr?.support60d ? `${formatInr(sr.support60d)} – ${formatInr(sr.resistance60d)}` : '—'}
              </span>
            </div>
          </div>

          <DualLayerBox
            simpleText="Support is a recent price floor where buyers stepped in; resistance is a recent ceiling where rallies paused. MACD tracks whether price speed is picking up or slowing down."
            professionalText={`Deterministic 20D/60D extremes and standard 12-26-9 EMA MACD computed from verified closing/high/low bars.${sr?.pivot ? ` Daily pivot ₹${sr.pivot} (S1 ₹${sr.s1}, R1 ₹${sr.r1}).` : ''}`}
          />
        </div>
      </div>
    </div>
  );
}

/* 4. BULL VS BEAR DEBATE + WHY AGENTS DISAGREED + JUDGE RESOLUTION */
export function DebateInfographic({
  bullReport,
  bearReport,
  debateRecord,
  forecast,
  analystReports = [],
  evidenceById,
  onSelectEvidence,
}) {
  const bullConf = bullReport ? Math.round(Number(bullReport.confidence || 0) * 100) : null;
  const bearConf = bearReport ? Math.round(Number(bearReport.confidence || 0) * 100) : null;

  const bullCount = analystReports.filter((r) => r.stance === 'bullish').length;
  const bearCount = analystReports.filter((r) => r.stance === 'bearish').length;
  const neutralCount = analystReports.filter((r) => ['neutral', 'mixed', 'insufficient_evidence'].includes(r.stance)).length;

  return (
    <div className="space-y-4">
      {/* Analyst Stance Distribution Bar */}
      {analystReports.length > 0 && (
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2 text-xs tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1d1d1f]">Analyst Vote Split ({analystReports.length} Independent Specialists)</span>
            <div className="flex items-center gap-4">
              <span className="text-[#16a34a] font-medium">Bullish: {bullCount}</span>
              <span className="text-[#6e6e73] font-medium">Neutral / Mixed: {neutralCount}</span>
              <span className="text-[#dc2626] font-medium">Bearish: {bearCount}</span>
            </div>
          </div>
          <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden flex gap-0.5">
            <div className="bg-[#16a34a] h-full" style={{ width: `${(bullCount / analystReports.length) * 100}%` }} />
            <div className="bg-[#9ca3af] h-full" style={{ width: `${(neutralCount / analystReports.length) * 100}%` }} />
            <div className="bg-[#dc2626] h-full" style={{ width: `${(bearCount / analystReports.length) * 100}%` }} />
          </div>
        </div>
      )}

      {/* Side-by-Side Bull vs Bear Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-2xl border border-[#16a34a]/25 bg-[#16a34a]/[0.03] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-[#16a34a] block">Bull Case (Why the stock could beat NIFTY 50)</span>
              <span className="text-[11px] text-[#6e6e73]">{bullReport?.model_name || debateRecord?.bullModel || 'Primary Researcher'}</span>
            </div>
            {bullConf !== null && <span className="font-semibold tabular-nums text-[#16a34a]">{bullConf}% conf</span>}
          </div>
          <p className="text-sm text-[#1d1d1f] leading-relaxed">
            {bullReport?.summary || debateRecord?.strongestBullArgument || 'No bull case generated yet.'}
          </p>
          {(bullReport?.supporting_arguments || []).length > 0 && (
            <ul className="space-y-1 text-[#6e6e73]">
              {bullReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                <li key={i}>• {arg}</li>
              ))}
            </ul>
          )}
          {debateRecord?.bullRebuttal?.response && (
            <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
              <span className="font-semibold text-[#1d1d1f] block">Round 2 Rebuttal to Bear</span>
              <p className="text-[#6e6e73] leading-relaxed">{debateRecord.bullRebuttal.response}</p>
            </div>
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
                  className="px-2 py-0.5 rounded-md bg-white border border-[#16a34a]/30 text-[11px] font-medium text-[#16a34a] hover:bg-[#16a34a]/10 cursor-pointer"
                >
                  Source [{evId.slice(0, 8)}]
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#dc2626]/25 bg-[#dc2626]/[0.03] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-[#dc2626] block">Bear Case (Why the stock could lag or drop)</span>
              <span className="text-[11px] text-[#6e6e73]">{bearReport?.model_name || debateRecord?.bearModel || 'Challenger Researcher'}</span>
            </div>
            {bearConf !== null && <span className="font-semibold tabular-nums text-[#dc2626]">{bearConf}% conf</span>}
          </div>
          <p className="text-sm text-[#1d1d1f] leading-relaxed">
            {bearReport?.summary || debateRecord?.strongestBearArgument || 'No bear case generated yet.'}
          </p>
          {(bearReport?.supporting_arguments || []).length > 0 && (
            <ul className="space-y-1 text-[#6e6e73]">
              {bearReport.supporting_arguments.slice(0, 3).map((arg, i) => (
                <li key={i}>• {arg}</li>
              ))}
            </ul>
          )}
          {debateRecord?.bearRebuttal?.response && (
            <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
              <span className="font-semibold text-[#1d1d1f] block">Round 2 Rebuttal to Bull</span>
              <p className="text-[#6e6e73] leading-relaxed">{debateRecord.bearRebuttal.response}</p>
            </div>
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
                  className="px-2 py-0.5 rounded-md bg-white border border-[#dc2626]/30 text-[11px] font-medium text-[#dc2626] hover:bg-[#dc2626]/10 cursor-pointer"
                >
                  Source [{evId.slice(0, 8)}]
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Why Agents Disagreed + Judge's Final Resolution */}
      {(debateRecord || forecast?.judge_reasoning) && (
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0071e3]" />
            <span className="text-sm font-semibold text-[#1d1d1f]">Why the Agents Disagreed & How the Judge Decided</span>
          </div>

          {debateRecord?.moderatorSummary && (
            <p className="text-[#1d1d1f] leading-relaxed">{debateRecord.moderatorSummary}</p>
          )}

          {(debateRecord?.disputedClaims || []).length > 0 && (
            <div className="space-y-2">
              <span className="font-semibold text-[#1d1d1f] block">Core Disagreements</span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {debateRecord.disputedClaims.map((d, idx) => (
                  <div key={idx} className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1.5">
                    <span className="font-semibold text-[#0071e3] block">{d.topic}</span>
                    <p className="text-[#16a34a]"><strong>Bull view:</strong> {d.bullPosition}</p>
                    <p className="text-[#dc2626]"><strong>Bear view:</strong> {d.bearPosition}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl bg-white border border-[#16a34a]/25 p-3.5 space-y-1.5">
              <span className="font-semibold text-[#16a34a] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Why the Judge Accepted These Arguments
              </span>
              {(forecast?.judge_reasoning?.accepted_arguments || []).length > 0 ? (
                forecast.judge_reasoning.accepted_arguments.map((a, i) => (
                  <p key={i} className="text-[#1d1d1f]">• {a}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">Pending Judge synthesis.</p>
              )}
            </div>

            <div className="rounded-xl bg-white border border-[#dc2626]/25 p-3.5 space-y-1.5">
              <span className="font-semibold text-[#dc2626] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" /> Arguments Rejected or Filtered Out
              </span>
              {(forecast?.judge_reasoning?.rejected_arguments || []).length > 0 ? (
                forecast.judge_reasoning.rejected_arguments.map((r, i) => (
                  <p key={i} className="text-[#1d1d1f]">• {r}</p>
                ))
              ) : (
                <p className="text-[#6e6e73]">No ungrounded claims or poisoned inputs needed rejection in this run.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* 5. FORECAST INFOGRAPHIC: 4-Week Outperformance Probability + Calibration + History */
export function ForecastInfographic({ symbol, forecast, priorForecast, history = [], evaluationData }) {
  const probPct =
    forecast?.probability_outperform !== null && forecast?.probability_outperform !== undefined
      ? Number((forecast.probability_outperform * 100).toFixed(1))
      : null;
  const priorPct =
    priorForecast?.probability_outperform !== null && priorForecast?.probability_outperform !== undefined
      ? Number((priorForecast.probability_outperform * 100).toFixed(1))
      : null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-5 space-y-4 tabular-nums">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <GlossaryTerm
              term="Benchmark outperformance"
              label="4-Week (20-Session) Chance of Beating NIFTY 50"
              currentValue={probPct !== null ? `${probPct}%` : 'Withheld'}
              className="text-xs font-semibold text-[#0071e3]"
            />
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-3xl sm:text-4xl font-semibold text-[#1d1d1f]">
                {probPct !== null ? `${probPct}%` : 'Withheld'}
              </span>
              {priorPct !== null && (
                <span className="text-xs text-[#6e6e73]">
                  Prior run: {priorPct}% ({probPct !== null ? `${probPct - priorPct >= 0 ? '+' : ''}${(probPct - priorPct).toFixed(1)} pts` : ''})
                </span>
              )}
            </div>
          </div>

          <div className="text-xs text-[#6e6e73] text-right">
            <span className="block font-semibold text-[#1d1d1f]">
              Confidence: {forecast?.confidence || 'low'} · Evidence: {forecast?.judge_reasoning?.evidence_strength || 'weak'}
            </span>
            <span>Horizon ends: {forecast?.horizon_end?.slice(0, 10) || '—'}</span>
          </div>
        </div>

        {/* Visual Probability Scale (0% to 100% with 50% Coin-Flip & 52% Entry Threshold) */}
        <div className="space-y-1.5">
          <div className="relative h-4 rounded-full bg-[#e5e7eb] overflow-hidden">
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
            <div className="absolute top-0 bottom-0 w-0.5 bg-[#0071e3]" style={{ left: '52%' }} title="52% Paper Risk Allocation Threshold" />
          </div>
          <div className="flex justify-between text-[10px] text-[#6e6e73]">
            <span>0% (Unlikely to beat NIFTY)</span>
            <span>50% Coin Flip · 52% Min Entry Edge</span>
            <span>100% (Strong Edge)</span>
          </div>
        </div>

        <DualLayerBox
          simpleText={
            probPct === null
              ? 'The Judge withheld a probability score because verified exchange data or evidence was insufficient.'
              : `Think of ${probPct}% like this: out of 100 similar 4-week setups, the system expects ${symbol} to earn a higher return than the NIFTY 50 index in roughly ${Math.round(probPct)} cases—and trail NIFTY 50 in roughly ${Math.round(100 - probPct)} cases. It is NOT a guaranteed profit.`
          }
          professionalText={
            forecast?.thesis ||
            '20-trading-session outperformance probability conditioned on the frozen evidence packet and deterministic analytics.'
          }
        />
      </div>

      {/* Uncertainty, Calibration & Version History */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
        <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-2">
          <span className="font-semibold text-[#1d1d1f] block">Forecast Calibration & Uncertainty</span>
          <p className="text-[#6e6e73] leading-relaxed">
            <strong>Historical Calibration:</strong>{' '}
            {evaluationData?.calibrated
              ? `Brier Score ${evaluationData.meanBrierScore} across ${evaluationData.resolvedCount} resolved forecasts (0.00 = perfect, 0.25 = random guess).`
              : `${evaluationData?.resolvedCount ?? 0} resolved forecast(s) so far — historical accuracy is not yet statistically calibrated.`}
          </p>
          <p className="text-[#6e6e73] leading-relaxed">
            <strong>Baseline Anchor:</strong> {symbol} {formatInr(forecast?.baseline_price)} vs NIFTY 50{' '}
            {forecast?.benchmark_baseline?.toLocaleString('en-IN') || '—'}.
          </p>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-2">
          <span className="font-semibold text-[#1d1d1f] block">Immutable Forecast History ({history.length})</span>
          {history.length > 0 ? (
            <div className="space-y-1.5">
              {history.slice(0, 4).map((h) => (
                <div key={h.id} className="flex items-center justify-between text-[#6e6e73]">
                  <span className="truncate">{h.committed_at?.slice(0, 16).replace('T', ' ')} UTC</span>
                  <span className="font-semibold text-[#1d1d1f]">
                    {h.probability_outperform !== null && h.probability_outperform !== undefined
                      ? `${(h.probability_outperform * 100).toFixed(1)}%`
                      : 'Withheld'}{' '}
                    ({h.confidence})
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[#6e6e73]">First forecast version will be committed once you run the research pipeline.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/* 6. PORTFOLIO RISK INFOGRAPHIC: Allocation, Sector Exposure, Drawdown, Risk Budget, Limit Breaches */
export function PortfolioRiskInfographic({ riskData, analytics, decisionCard }) {
  if (!riskData) return null;

  const capital = riskData.virtualCapital || riskData.virtual_capital || 1000000;
  const equityVal = riskData.equity_value ?? riskData.equityValue ?? 0;
  const cashVal = riskData.cash ?? capital - equityVal;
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
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs tabular-nums">
        {/* Allocation Breakdown */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#1d1d1f]">Capital Allocation</span>
            <span className="text-[#6e6e73]">{formatInr(capital)} virtual</span>
          </div>
          <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden flex">
            <div className="bg-[#0071e3] h-full" style={{ width: `${Math.min(100, investedPct)}%` }} />
            <div className="bg-[#16a34a]/45 h-full" style={{ width: `${Math.min(100, cashPct)}%` }} />
          </div>
          <div className="flex justify-between text-[11px]">
            <span className="text-[#0071e3] font-medium">Invested: {investedPct.toFixed(1)}% (Cap 80%)</span>
            <span className="text-[#16a34a] font-medium">Cash: {cashPct.toFixed(1)}% (Min 20%)</span>
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            At least 20% stays in cash as a safety cushion, and no single stock can exceed 20%.
          </p>
        </div>

        {/* Sector Exposure */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#1d1d1f]">Sector Exposure</span>
            <span className="text-[#6e6e73]">Cap {maxSectorLimitPct.toFixed(0)}%</span>
          </div>
          {Object.keys(sectorWeights).length > 0 ? (
            <div className="space-y-2">
              {Object.entries(sectorWeights).map(([sec, wt]) => {
                const pct = Number(wt) * 100;
                return (
                  <div key={sec} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#1d1d1f] truncate">{sec}</span>
                      <span className="font-medium">{pct.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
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
            <p className="text-[#6e6e73]">100% in cash — zero sector concentration right now.</p>
          )}
        </div>

        {/* Drawdown, Stress Test & Tail Risk (VaR / CVaR) */}
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <GlossaryTerm term="Drawdown" label="Stress Drawdown & VaR" className="font-semibold text-[#1d1d1f]" />
            <span className={cn('font-semibold', stressDdPct >= maxDdLimitPct ? 'text-[#dc2626]' : 'text-[#16a34a]')}>
              {stressDdPct.toFixed(2)}% / {maxDdLimitPct.toFixed(0)}% max
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#e5e7eb] overflow-hidden">
            <div
              className={cn('h-full rounded-full', stressDdPct >= maxDdLimitPct ? 'bg-[#dc2626]' : 'bg-[#16a34a]')}
              style={{ width: `${Math.min(100, (stressDdPct / maxDdLimitPct) * 100)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1">
            <GlossaryTerm term="VaR & CVaR" label="Stock 1-Day VaR / CVaR (95%)" className="text-[#6e6e73]" />
            <span className="font-semibold text-[#1d1d1f]">
              {varCvar ? `-${varCvar.var95DailyPct}% / -${varCvar.cvar95DailyPct}%` : 'Need ≥ 20 returns'}
            </span>
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            Each position risks at most 1.5% of virtual capital to its stop-loss.
          </p>
        </div>
      </div>

      {/* Allocation Status & Limit Breaches */}
      {(allocDecision || riskFlags.length > 0 || decisionCard?.humanReviewEscalation?.requiresHumanReview) && (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1d1d1f]">
              Paper Portfolio Decision:{' '}
              <span className={allocDecision?.status === 'accepted' ? 'text-[#16a34a]' : 'text-[#d97706]'}>
                {allocDecision?.status ? allocDecision.status.toUpperCase() : 'CASH HOLD'}
              </span>
            </span>
            {riskFlags.length > 0 && (
              <span className="text-[11px] font-medium text-[#d97706]">Guardrails triggered: {riskFlags.join(', ')}</span>
            )}
          </div>
          {(allocDecision?.reasons || []).map((r, i) => (
            <p key={i} className="text-[#6e6e73]">• {r}</p>
          ))}
          {decisionCard?.humanReviewEscalation?.requiresHumanReview && (
            <div className="rounded-xl bg-[#d97706]/10 px-3 py-2 text-[#92400e] flex items-start gap-2">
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

/* 7. EVIDENCE QUALITY INFOGRAPHIC: Verified Facts, Calculations, Supported Inferences, Contested, Unsupported */
export function EvidenceQualityInfographic({ evidence = [], analystReports = [], debateRecord = null, analytics = null }) {
  const stats = useMemo(
    () => buildEvidenceQualityStats({ evidence, analystReports, debateRecord, analytics }),
    [evidence, analystReports, debateRecord, analytics]
  );

  const buckets = [
    { label: 'Verified Facts', count: stats.verifiedFacts, color: '#16a34a', desc: 'Official exchange quotes & cited news records' },
    { label: 'Verified Calculations', count: stats.verifiedCalculations, color: '#0071e3', desc: 'Deterministic Python/JS metrics with sufficient bars' },
    { label: 'Supported Inferences', count: stats.supportedInferences, color: '#0ea5e9', desc: 'Analyst claims citing valid evidence IDs' },
    { label: 'Contested Claims', count: stats.contestedClaims, color: '#d97706', desc: 'Disputed topics between Bull & Bear agents' },
    { label: 'Unsupported / Blocked', count: stats.unsupportedClaims, color: '#dc2626', desc: 'Missing citations, rumours, or prompt injections quarantined' },
  ];

  const total = Math.max(1, stats.totalItems);

  return (
    <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 space-y-3.5 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#1d1d1f] flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#16a34a]" />
          Evidence Quality & Claim Verification Breakdown
        </span>
        <span className="text-[#6e6e73]">{stats.totalItems} total verified & audited items</span>
      </div>

      <div className="h-3 rounded-full bg-[#e5e7eb] overflow-hidden flex gap-0.5">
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

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
        {buckets.map((b) => (
          <div key={b.label} className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-[#6e6e73]">{b.label}</span>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
            </div>
            <p className="text-lg font-semibold text-[#1d1d1f]">{b.count}</p>
            <p className="text-[10px] text-[#86868b] leading-snug">{b.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
