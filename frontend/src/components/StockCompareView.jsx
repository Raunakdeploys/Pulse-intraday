import { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Scale, ShieldAlert, Trash2, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { DualLayerBox, GlossaryTerm } from '@/components/ui/MetricExplainer';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { pulseApi } from '@/lib/api';
import { compute52WeekMetrics, unwrapCompareQuantMetrics, validateQuoteIntegrity } from '@/lib/marketRange';
import { cn, formatInr, formatSignedPct } from '@/lib/utils';

const COMPARE_PRESETS = [
  { label: 'RELIANCE vs TCS', symbols: ['RELIANCE', 'TCS'] },
  { label: 'HDFCBANK vs ICICIBANK', symbols: ['HDFCBANK', 'ICICIBANK'] },
  { label: 'IT Trio (INFY · TCS · HCLTECH)', symbols: ['INFY', 'TCS', 'HCLTECH'] },
  { label: 'ETERNAL vs TRENT', symbols: ['ETERNAL', 'TRENT'] },
];

const LINE_COLORS = ['#0071e3', '#16a34a', '#d97706', '#dc2626'];

function NormalizedPerformanceChart({ series, symbols }) {
  const layout = useMemo(() => {
    if (!Array.isArray(series) || series.length < 3 || symbols.length === 0) return null;
    const allKeys = [...symbols, ...(series[0]?.['NIFTY 50'] !== undefined ? ['NIFTY 50'] : [])];
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const row of series) {
      for (const k of allKeys) {
        const v = Number(row[k]);
        if (Number.isFinite(v)) {
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return null;
    const pad = Math.max(2, (maxVal - minVal) * 0.12);
    const yMin = minVal - pad;
    const yMax = maxVal + pad;
    const w = 680;
    const h = 210;
    const pl = 42;
    const pr = 16;
    const pt = 14;
    const pb = 26;
    const innerW = w - pl - pr;
    const innerH = h - pt - pb;

    const toX = (idx) => pl + (idx / Math.max(1, series.length - 1)) * innerW;
    const toY = (val) => pt + (1 - (val - yMin) / Math.max(0.01, yMax - yMin)) * innerH;

    const paths = allKeys.map((key, idx) => {
      const pts = series
        .map((row, i) => {
          const val = Number(row[key]);
          if (!Number.isFinite(val)) return null;
          return `${toX(i).toFixed(1)},${toY(val).toFixed(1)}`;
        })
        .filter(Boolean);
      const lastVal = Number(series[series.length - 1]?.[key]);
      return {
        key,
        isBenchmark: key === 'NIFTY 50',
        color: key === 'NIFTY 50' ? '#86868b' : LINE_COLORS[idx % LINE_COLORS.length],
        points: pts.join(' '),
        lastVal,
      };
    });

    const baselineY = toY(100);
    return {
      w,
      h,
      pl,
      pr,
      pt,
      pb,
      yMin,
      yMax,
      baselineY,
      paths,
      startDate: series[0]?.date,
      endDate: series[series.length - 1]?.date,
    };
  }, [series, symbols]);

  if (!layout) {
    return (
      <div className="rounded-2xl bg-[#f5f5f7] p-6 text-center text-xs text-[#6e6e73]">
        Aligned 3-month benchmark comparison series unavailable for this ticker combination.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#1d1d1f]">Normalized 3-Month Performance (Base = 100)</span>
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          {layout.paths.map((p) => (
            <span key={p.key} className="inline-flex items-center gap-1.5 text-[#1d1d1f]">
              <span
                className="h-2 w-3 rounded-xs inline-block"
                style={{
                  backgroundColor: p.isBenchmark ? 'transparent' : p.color,
                  borderBottom: p.isBenchmark ? '2px dashed #86868b' : 'none',
                }}
              />
              <span className="font-medium">{p.key}</span>
              <span className="text-[#6e6e73]">{Number.isFinite(p.lastVal) ? p.lastVal.toFixed(1) : '—'}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="w-full overflow-x-auto no-scrollbar">
        <svg viewBox={`0 0 ${layout.w} ${layout.h}`} className="w-full min-w-[460px] sm:min-w-0 h-48 sm:h-52 select-none">
          <line
            x1={layout.pl}
            y1={layout.baselineY}
            x2={layout.w - layout.pr}
            y2={layout.baselineY}
            stroke="rgba(0,0,0,0.12)"
            strokeDasharray="3 3"
          />
          <text x={4} y={layout.pt + 10} fontSize="10" fill="#86868b">
            {layout.yMax.toFixed(0)}
          </text>
          <text x={4} y={layout.baselineY + 3} fontSize="10" fill="#86868b">
            100
          </text>
          <text x={4} y={layout.h - layout.pb} fontSize="10" fill="#86868b">
            {layout.yMin.toFixed(0)}
          </text>

          {layout.paths.map((p) => (
            <polyline
              key={p.key}
              fill="none"
              stroke={p.color}
              strokeWidth={p.isBenchmark ? 1.5 : 2.2}
              strokeDasharray={p.isBenchmark ? '4 4' : undefined}
              points={p.points}
            />
          ))}

          <text x={layout.pl} y={layout.h - 6} fontSize="10" fill="#86868b">
            {layout.startDate}
          </text>
          <text x={layout.w - layout.pr} y={layout.h - 6} fontSize="10" fill="#86868b" textAnchor="end">
            {layout.endDate}
          </text>
        </svg>
      </div>
    </div>
  );
}

export default function StockCompareView() {
  const [symbols, setSymbols] = useState(['RELIANCE', 'TCS']);
  const [capital, setCapital] = useState('1000000');
  const [riskPct, setRiskPct] = useState('1.5');
  const [horizonDays, setHorizonDays] = useState('20');
  const [userGoal, setUserGoal] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);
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

  const handleSymbolChange = (idx, nextVal) => {
    setSymbols((prev) => prev.map((s, i) => (i === idx ? nextVal : s)));
  };

  const handleAddSlot = () => {
    if (symbols.length >= 4) return;
    const defaults = ['INFY', 'HDFCBANK', 'TRENT', 'SBIN'];
    const pick = defaults.find((d) => !symbols.map((s) => s.trim().toUpperCase()).includes(d)) || 'INFY';
    setSymbols((prev) => [...prev, pick]);
  };

  const handleRemoveSlot = (idx) => {
    if (symbols.length <= 2) return;
    setSymbols((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCompare = async (e) => {
    e?.preventDefault();
    const cleaned = symbols.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length < 2) {
      toast.error('Enter at least 2 NSE stocks to compare.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await pulseApi.compareStocks({
        symbols: cleaned,
        capital: Number(capital) || 1000000,
        riskPct: Number(riskPct) || 1.5,
        horizonDays: Number(horizonDays) || 20,
        userGoal,
      });
      setResult(data);
      if (data.insufficientData) {
        toast.warning('Verified NSE pricing unavailable for one or more selected stocks.');
      } else {
        toast.success(`Comparison verdict ready (${data.verdict?.winnerSymbol || 'Completed'}).`);
      }
    } catch (err) {
      setErrorMsg(err.message);
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const verdict = result?.verdict;
  const stocks = result?.stocks || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleCompare}
          className="lg:col-span-4 lg:sticky lg:top-20 rounded-3xl bg-white p-4 sm:p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-[#1d1d1f]">Head-to-Head NSE Comparison</h2>
            <p className="text-xs text-[#6e6e73] mt-0.5">
              Compare 2 to 4 stocks with live NSE pricing, pairwise return correlation, and a cross-model AI debate.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {COMPARE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setSymbols(preset.symbols)}
                className="glass-btn px-3 py-1 rounded-full bg-white/58 border border-white/75 ring-1 ring-black/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_12px_rgba(15,23,42,0.06)] hover:bg-white/86 hover:border-[#93c5fd]/75 hover:shadow-[inset_0_1px_0_#ffffff,0_10px_22px_rgba(0,113,227,0.16)] text-[11px] font-medium text-[#1d1d1f] whitespace-normal text-left sm:whitespace-nowrap cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#6e6e73]">Selected Equities ({symbols.length}/4)</label>
              {symbols.length < 4 && (
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0071e3] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add stock
                </button>
              )}
            </div>
            {symbols.map((sym, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#86868b] w-4 tabular-nums">{idx + 1}.</span>
                <SymbolSearchInput
                  required
                  value={sym}
                  onChange={(val) => handleSymbolChange(idx, val)}
                  onSelectInstrument={(inst) => handleSymbolChange(idx, inst.symbol)}
                  placeholder="NSE ticker or company name..."
                  className="flex-1"
                />
                {symbols.length > 2 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSlot(idx)}
                    aria-label="Remove stock"
                    className="glass-btn h-9 w-9 rounded-full bg-white/75 border border-black/10 text-[#6e6e73] hover:text-[#dc2626] hover:border-[#fca5a5]/60 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums">
            <div>
              <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">Capital (₹)</label>
              <Input type="number" min="10000" step="10000" value={capital} onChange={(e) => setCapital(e.target.value)} />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">Risk/Trade (%)</label>
              <Input type="number" min="0.25" max="5" step="0.25" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">Horizon</label>
              <Select value={horizonDays} onChange={(e) => setHorizonDays(e.target.value)} className="w-full">
                <option value="10">10 days</option>
                <option value="20">20 days</option>
                <option value="60">60 days</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Investment Objective (Optional)</label>
            <textarea
              rows={2}
              value={userGoal}
              onChange={(e) => setUserGoal(e.target.value)}
              placeholder="e.g., Looking for lower drawdown and uncorrelated sector exposure..."
              className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3 text-xs text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3]"
            />
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
            <Scale className="w-4 h-4" />
            {loading ? 'Debating Across Models…' : 'Compare & Debate Stocks'}
          </Button>
        </form>

        <div className="lg:col-span-8 space-y-6">
          {errorMsg && (
            <div className="rounded-3xl bg-white border border-[#dc2626]/25 p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed text-[#1d1d1f] space-y-1">
                <strong className="block text-sm text-[#dc2626]">Comparison Could Not Complete</strong>
                <p className="text-[#6e6e73]">{errorMsg}</p>
              </div>
            </div>
          )}

          {!result && !errorMsg && (
            <div className="rounded-3xl bg-white p-6 sm:p-12 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] text-center space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-[#f5f5f7] flex items-center justify-center text-[#0071e3] mx-auto">
                <Scale className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">Compare Stocks Side by Side</h3>
              <p className="text-xs text-[#6e6e73] max-w-md mx-auto leading-relaxed">
                Pick 2 to 4 NSE stocks. We fetch verified live prices, compute returns, RSI-14, volatility, and pairwise return correlations, then have two distinct Gemini models debate before sizing any position.
              </p>
            </div>
          )}

          {result && (
            <>
              {result.insufficientData && (
                <div className="rounded-3xl bg-[#d97706]/10 border border-[#d97706]/25 p-5 flex items-start gap-3 text-xs text-[#92400e]">
                  <AlertTriangle className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" />
                  <div>
                    <strong>Safety Refusal Active:</strong> {verdict?.plainLanguageSummary}
                  </div>
                </div>
              )}

              {result.securityAudit?.inputQuarantined && (
                <div className="rounded-2xl bg-[#dc2626]/10 border border-[#dc2626]/20 px-4 py-3 flex items-center gap-2.5 text-xs text-[#991b1b]">
                  <ShieldAlert className="w-4 h-4 text-[#dc2626] shrink-0" />
                  <span>
                    Suspicious prompt-override language in the goal input was quarantined ({result.securityAudit.flags.join(', ')}).
                  </span>
                </div>
              )}

              {/* 1. Judge Verdict & Allocation Table */}
              {verdict && (
                <div className="rounded-3xl bg-white p-4 sm:p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/[0.06] pb-4">
                    <div>
                      <p className="text-xs font-medium text-[#0071e3] uppercase tracking-wide">
                        Portfolio Judge Verdict · {result.parameters?.horizonDays || 20}-Session Horizon
                      </p>
                      <h3 className="text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f] mt-1">
                        {verdict.winnerSymbol === 'CASH_HOLD'
                          ? 'Stand Aside / Hold Cash Reserve'
                          : `Top Preference: ${verdict.winnerSymbol}`}
                      </h3>
                      <p className="text-xs text-[#6e6e73] mt-0.5">{verdict.recommendedAction}</p>
                    </div>
                    <div className="text-left sm:text-right text-xs text-[#6e6e73] tabular-nums">
                      <span className="block font-medium text-[#1d1d1f]">{result.modelUsed}</span>
                      <span>
                        Cash Reserve: {verdict.cashReservePct ?? 100}% · Invested: {verdict.totalInvestedPct ?? 0}%
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="glass-pill-track inline-flex rounded-full bg-[#e8ecf2]/75 border border-black/[0.06] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setLang('en')}
                          className={cn(
                            'glass-btn px-3 py-1 rounded-full font-medium cursor-pointer border',
                            lang === 'en'
                              ? 'glass-pill-active bg-white/92 text-[#1d1d1f] border-white/80'
                              : 'bg-transparent border-transparent text-[#6e6e73]'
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
                              : 'bg-transparent border-transparent text-[#6e6e73]'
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
                          const txt =
                            lang === 'hi' && verdict.plainLanguageHindi
                              ? verdict.plainLanguageHindi
                              : verdict.plainLanguageSummary;
                          handleSpeak(txt, lang === 'hi' ? 'hi-IN' : 'en-IN');
                        }}
                      >
                        {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        {speaking ? 'Stop Voice' : 'Listen'}
                      </Button>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1d1d1f]">
                      {lang === 'hi'
                        ? verdict.plainLanguageHindi ||
                          `शीर्ष पसंद: ${verdict.winnerSymbol}। यह तुलना केवल शैक्षिक पेपर पोर्टफोलियो रिसर्च के लिए है, SEBI निवेश सलाह नहीं।`
                        : verdict.plainLanguageSummary}
                    </p>
                  </div>

                  {verdict.ranking?.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {verdict.ranking.map((r) => (
                        <div key={r.symbol} className="rounded-2xl bg-[#f5f5f7] p-4 space-y-1.5">
                          <div className="flex items-center justify-between text-xs tabular-nums">
                            <span className="font-semibold text-[#1d1d1f]">
                              #{r.rank} · {r.symbol}
                            </span>
                            <span
                              className={cn(
                                'font-semibold',
                                r.stance === 'Bullish'
                                  ? 'text-[#16a34a]'
                                  : r.stance === 'Bearish'
                                    ? 'text-[#dc2626]'
                                    : 'text-[#6e6e73]'
                              )}
                            >
                              {r.verdict} · {r.stance} ({r.conviction})
                            </span>
                          </div>
                          <p className="text-xs text-[#6e6e73] leading-relaxed">{r.oneLineRationale}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {verdict.allocationPlan?.length > 0 && (
                    <div className="overflow-x-auto border-t border-black/[0.06] pt-4">
                      <p className="text-xs font-semibold text-[#1d1d1f] mb-2.5">
                        Capped Paper Allocation Plan (Max 20% Stock · Max 35% Sector · Min 20% Cash)
                      </p>
                      <table className="w-full min-w-[540px] text-left text-xs tabular-nums">
                        <thead>
                          <tr className="text-[#86868b] border-b border-black/[0.06]">
                            <th className="py-2 pr-3 font-medium">Stock</th>
                            <th className="py-2 pr-3 font-medium">Weight</th>
                            <th className="py-2 pr-3 font-medium">Paper Size</th>
                            <th className="py-2 pr-3 font-medium">Shares @ LTP</th>
                            <th className="py-2 pr-3 font-medium">Hard Stop</th>
                            <th className="py-2 font-medium">Max Loss @ Stop</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.04]">
                          {verdict.allocationPlan.map((pos) => (
                            <tr key={pos.symbol}>
                              <td className="py-2.5 pr-3 font-semibold text-[#1d1d1f]">{pos.symbol}</td>
                              <td className="py-2.5 pr-3">{pos.targetWeightPct}%</td>
                              <td className="py-2.5 pr-3">{formatInr(pos.suggestedCapitalInr)}</td>
                              <td className="py-2.5 pr-3">
                                {pos.suggestedShares} qty @ {formatInr(pos.entryPrice)}
                              </td>
                              <td className="py-2.5 pr-3 text-[#dc2626] font-medium">{formatInr(pos.stopLossPrice)}</td>
                              <td className="py-2.5 text-[#6e6e73]">
                                {formatInr(pos.riskAtStopInr)} ({pos.riskAtStopPct}%)
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {verdict.riskWarnings?.length > 0 && (
                    <div className="rounded-2xl bg-[#d97706]/10 p-3.5 space-y-1 text-xs text-[#92400e]">
                      <strong className="block">Risk & Cap Guardrails</strong>
                      {verdict.riskWarnings.map((w) => (
                        <p key={w}>• {w}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 2. Normalized Performance Chart & Pairwise Correlation */}
              {!result.insufficientData && (
                <div className="rounded-3xl bg-white p-4 sm:p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] space-y-6">
                  <NormalizedPerformanceChart series={result.chartSeries} symbols={stocks.filter((s) => s.hasVerifiedData).map((s) => s.symbol)} />

                  {/* Head-to-Head Quant Metrics Table */}
                  <div className="overflow-x-auto border-t border-black/[0.06] pt-4">
                    <p className="text-xs font-semibold text-[#1d1d1f] mb-2.5">Live NSE Quote & Deterministic Quant Matrix</p>
                    <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="text-[#86868b] border-b border-black/[0.06]">
                          <th className="py-2 pr-3 font-medium">Stock</th>
                          <th className="py-2 pr-3 font-medium">LTP</th>
                          <th className="py-2 pr-3 font-medium">52W L–H</th>
                          <th className="py-2 pr-3 font-medium">1D</th>
                          <th className="py-2 pr-3 font-medium">20D Ret</th>
                          <th className="py-2 pr-3 font-medium">
                            <GlossaryTerm term="Relative strength" label="vs NIFTY" />
                          </th>
                          <th className="py-2 pr-3 font-medium">
                            <GlossaryTerm term="RSI" label="RSI-14" />
                          </th>
                          <th className="py-2 pr-3 font-medium">
                            <GlossaryTerm term="Volatility" label="20D Vol" />
                          </th>
                          <th className="py-2 pr-3 font-medium">
                            <GlossaryTerm term="Drawdown" label="Max DD" />
                          </th>
                          <th className="py-2 font-medium">
                            <GlossaryTerm term="Beta" label="Beta" />
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.04]">
                        {stocks.map((s) => {
                          const { ret20, excess20: excess, rsi14, vol20, maxDrawdown, beta } = unwrapCompareQuantMetrics(
                            s.analytics?.metrics
                          );
                          const integrity = validateQuoteIntegrity({
                            symbol: s.symbol,
                            exchange: s.quote?.exchange || 'NSE',
                            quote: s.quote,
                          });
                          const r52 = compute52WeekMetrics({
                            symbol: s.symbol,
                            exchange: s.quote?.exchange || 'NSE',
                            quote: s.quote,
                          });
                          return (
                            <tr key={s.symbol}>
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-[#1d1d1f] block">
                                  {integrity.exchange}: {s.symbol}
                                </span>
                                <span className="text-[11px] text-[#86868b] block">{s.sector}</span>
                                <span className={cn(
                                  'text-[10px] block mt-0.5',
                                  integrity.isUnavailable
                                    ? 'text-[#dc2626] font-medium'
                                    : integrity.isStale
                                      ? 'text-[#d97706]'
                                      : 'text-[#86868b]'
                                )}>
                                  {integrity.isUnavailable
                                    ? integrity.reason
                                    : `${integrity.timestampIst || 'Timestamp unavailable'}${integrity.isStale ? ' · Stale' : ''}`}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 font-medium">
                                {integrity.valid ? formatInr(integrity.lastPrice) : 'Unavailable'}
                              </td>
                              <td className="py-2.5 pr-3 text-[#6e6e73]">
                                {r52.available ? (
                                  <>
                                    <span className="block text-[#1d1d1f]">
                                      {formatInr(r52.low52)} – {formatInr(r52.high52)}
                                    </span>
                                    <span className="block text-[10px] text-[#6e6e73]">
                                      <span className="text-[#16a34a]">{formatSignedPct(r52.pctAbove52WLow)} low</span>
                                      {' · '}
                                      <span className={r52.pctBelow52WHigh >= -3 ? 'text-[#16a34a]' : 'text-[#d97706]'}>
                                        {formatSignedPct(r52.pctBelow52WHigh)} high
                                      </span>
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-[11px] text-[#86868b]">{r52.reason || 'Unavailable'}</span>
                                )}
                              </td>
                              <td className={cn('py-2.5 pr-3', integrity.valid && (s.quote?.changePct ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                                {integrity.valid ? formatSignedPct(s.quote?.changePct) : '—'}
                              </td>
                              <td className={cn('py-2.5 pr-3', (ret20 ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                                {ret20 !== null && ret20 !== undefined ? `${ret20 >= 0 ? '+' : ''}${ret20}%` : '—'}
                              </td>
                              <td className={cn('py-2.5 pr-3', (excess ?? 0) >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]')}>
                                {excess !== null && excess !== undefined ? `${excess >= 0 ? '+' : ''}${excess}%` : '—'}
                              </td>
                              <td className="py-2.5 pr-3">{rsi14 ?? '—'}</td>
                              <td className="py-2.5 pr-3">{vol20 !== null && vol20 !== undefined ? `${vol20}%` : '—'}</td>
                              <td className="py-2.5 pr-3">{maxDrawdown !== null && maxDrawdown !== undefined ? `${maxDrawdown}%` : '—'}</td>
                              <td className="py-2.5">{beta ?? '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Pairwise Return Correlation Matrix */}
                  {result.correlations?.symbols?.length >= 2 && (
                    <div className="border-t border-black/[0.06] pt-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-[#1d1d1f] block">Daily Return Correlation Matrix</span>
                          <span className="text-[11px] text-[#6e6e73]">
                            Plain meaning: Numbers near 1.00 mean two stocks move together (less diversification); lower numbers spread out risk better.
                          </span>
                        </div>
                        {result.correlations.highPairs?.length > 0 && (
                          <span className="text-xs text-[#d97706] font-medium">
                            High correlation warning ({result.correlations.highPairs.map((p) => `${p.pair}: ${p.correlation}`).join(', ')})
                          </span>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[360px] text-left text-xs tabular-nums">
                          <thead>
                            <tr className="text-[#86868b]">
                              <th className="py-1.5 pr-3 font-medium">Symbol</th>
                              {result.correlations.symbols.map((sym) => (
                                <th key={sym} className="py-1.5 pr-3 font-medium">
                                  {sym}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.04]">
                            {result.correlations.symbols.map((rowSym) => (
                              <tr key={rowSym}>
                                <td className="py-1.5 pr-3 font-semibold text-[#1d1d1f]">{rowSym}</td>
                                {result.correlations.symbols.map((colSym) => {
                                  const val = result.correlations.matrix?.[rowSym]?.[colSym];
                                  return (
                                    <td
                                      key={colSym}
                                      className={cn(
                                        'py-1.5 pr-3',
                                        rowSym !== colSym && val >= 0.7 ? 'text-[#d97706] font-semibold' : 'text-[#6e6e73]'
                                      )}
                                    >
                                      {val !== null && val !== undefined ? val.toFixed(2) : '—'}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Multi-Model Debate Clash */}
              {result.debateTranscript && (
                <div className="rounded-3xl bg-white p-4 sm:p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-[#0071e3] uppercase">Cross-Model Adversarial Debate</p>
                    <h3 className="text-base font-semibold text-[#1d1d1f] mt-0.5">
                      {result.debateModels?.strategistModel} vs {result.debateModels?.contrarianModel}
                    </h3>
                  </div>

                  {verdict?.debateClashSummary && (
                    <DualLayerBox
                      simpleText={`Two separate AI models debated which stock offers the best balance of strength and safety. ${verdict.winnerSymbol === 'CASH_HOLD' ? 'Because risk limits or weak momentum outweighed upside, holding cash won.' : `${verdict.winnerSymbol} came out ahead after checking correlation and downside risk.`}`}
                      professionalText={verdict.debateClashSummary}
                    />
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="rounded-2xl border border-[#16a34a]/20 bg-[#16a34a]/[0.03] p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <strong className="text-[#16a34a]">Growth & Relative Strength Advocate</strong>
                        <span className="text-[11px] text-[#6e6e73]">{result.debateModels?.strategistModel}</span>
                      </div>
                      <p className="text-[#1d1d1f] font-medium">
                        Pick: {result.debateTranscript.strategist?.topPickSymbol} ({result.debateTranscript.strategist?.preferredPosture})
                      </p>
                      <p className="text-[#6e6e73] leading-relaxed">{result.debateTranscript.strategist?.thesis}</p>
                    </div>

                    <div className="rounded-2xl border border-[#dc2626]/20 bg-[#dc2626]/[0.03] p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <strong className="text-[#dc2626]">Contrarian Risk & Correlation Auditor</strong>
                        <span className="text-[11px] text-[#6e6e73]">{result.debateModels?.contrarianModel}</span>
                      </div>
                      <p className="text-[#1d1d1f] font-medium">
                        Preference: {result.debateTranscript.contrarian?.topPickSymbol} ({result.debateTranscript.contrarian?.preferredPosture})
                      </p>
                      <p className="text-[#6e6e73] leading-relaxed">{result.debateTranscript.contrarian?.thesis}</p>
                      {result.debateTranscript.contrarian?.correlationAndSectorWarning && (
                        <p className="text-[#92400e] bg-[#d97706]/10 rounded-xl p-2.5 leading-relaxed">
                          {result.debateTranscript.contrarian.correlationAndSectorWarning}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Per-Stock Bull/Bear & Invalidation Cards */}
              {verdict?.perStockAnalysis?.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {verdict.perStockAnalysis.map((item) => (
                    <div key={item.symbol} className="rounded-3xl bg-white p-5 shadow-[0_2px_16px_rgba(0,0,0,0.04)] border border-black/[0.05] space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-[#1d1d1f]">{item.symbol}</h4>
                        <span className="text-[#6e6e73]">Why:</span>
                      </div>
                      <p className="text-[#1d1d1f] leading-relaxed">{item.whyChosenOrRejected}</p>
                      <div className="rounded-2xl bg-[#16a34a]/[0.05] p-3 space-y-1">
                        <strong className="text-[#16a34a] block">Bull Case</strong>
                        <p className="text-[#6e6e73] leading-relaxed">{item.bullCase}</p>
                      </div>
                      <div className="rounded-2xl bg-[#dc2626]/[0.05] p-3 space-y-1">
                        <strong className="text-[#dc2626] block">Bear Case</strong>
                        <p className="text-[#6e6e73] leading-relaxed">{item.bearCase}</p>
                      </div>
                      <div className="border-t border-black/[0.06] pt-2.5 text-[#6e6e73]">
                        <strong className="text-[#1d1d1f]">Invalidation: </strong>
                        {item.invalidationCondition}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-[#86868b] px-1">
                {result.educationalDisclaimer}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
