import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Coffee,
  ExternalLink,
  Flame,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { pulseApi } from '@/lib/api';
import { recordChallengeBackup, recordTipCheckBackup } from '@/lib/copilotBackup';
import { cn } from '@/lib/utils';

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatPrice(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getVerdictTone(verdict = '', riskScore = 50) {
  const v = String(verdict).toUpperCase();
  if (v.includes('BLOCKED') || v.includes('PUMP') || riskScore >= 75) {
    return { text: 'text-[#dc2626]', bg: 'bg-[#FEF2F2]', border: 'border-[#FECACA]', bar: 'bg-[#dc2626]' };
  }
  if (v.includes('UNVERIFIED') || v.includes('CONTESTED') || riskScore >= 50) {
    return { text: 'text-[#b45309]', bg: 'bg-[#FFFBEB]', border: 'border-[#FDE68A]', bar: 'bg-[#d97706]' };
  }
  return { text: 'text-[#15803d]', bg: 'bg-[#ECFDF5]', border: 'border-[#BBF7D0]', bar: 'bg-[#16a34a]' };
}

/**
 * 1. Forward-a-Tip / Claim BS Detector
 */
export function TipRealityChecker({ userEmail, recentChecks = [], onCheckComplete }) {
  const [rawText, setRawText] = useState('');
  const [symbol, setSymbol] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [layer, setLayer] = useState('plain');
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rawText.trim().length < 8) {
      toast.error('Paste the full WhatsApp/Telegram forward or stock claim first.');
      return;
    }
    setLoading(true);
    try {
      const res = await pulseApi.checkTip({
        rawText: rawText.trim(),
        symbol: symbol.trim().toUpperCase() || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
      });
      setResult(res);
      if (userEmail) recordTipCheckBackup(userEmail, res);
      onCheckComplete?.(res);
      toast.success(`Verified ${res.symbol} against live NSE filings.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const tone = result ? getVerdictTone(result.verdictLabel, result.riskScore) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-4"
      >
        <div>
          <p className="text-xs font-semibold text-[#0071e3] uppercase tracking-wider">Anti-Scam Guardrail</p>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#111827] mt-1">
            Forward-a-Tip BS Detector
          </h2>
          <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
            Paste any WhatsApp/Telegram stock tip, YouTube target, or breaking rumour. We cross-check live NSE filings, volume spikes, and corporate announcements.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
            Forwarded Message or Claim
          </label>
          <textarea
            rows={4}
            required
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="e.g. SURE SHOT JACKPOT: Buy TATAMOTORS before 2 PM, huge operator buying + secret merger news coming, target 2x guaranteed..."
            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
              Stock Symbol (auto-detected if blank)
            </label>
            <SymbolSearchInput
              placeholder="Optional e.g. RELIANCE"
              value={symbol}
              onChange={setSymbol}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
              Source URL (optional)
            </label>
            <Input
              type="url"
              placeholder="https://..."
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </div>
        </div>

        <Button type="submit" variant="primary" className="w-full" disabled={loading}>
          <ShieldAlert className="w-4 h-4" />
          {loading ? 'Auditing live NSE filings…' : 'Run BS & Filing Reality Check'}
        </Button>

        {recentChecks.length > 0 && !result && (
          <div className="pt-3 border-t border-[#EEF0F3] space-y-2">
            <p className="text-[11px] font-medium text-[#6B7280] uppercase tracking-wider">Recent Checks</p>
            <div className="space-y-1.5">
              {recentChecks.slice(0, 3).map((tc) => (
                <button
                  key={tc.id}
                  type="button"
                  onClick={() => setResult(tc)}
                  className="w-full text-left px-3 py-2 rounded-xl border border-[#EEF0F3] hover:bg-[#F9FAFB] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-[#111827] truncate">
                    {tc.symbol} · <span className="font-normal text-[#6B7280]">{tc.inputText?.slice(0, 42)}…</span>
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums shrink-0 text-[#4B5563]">
                    {tc.riskScore}/100
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </form>

      <div className="lg:col-span-7 space-y-4">
        {!result ? (
          <div className="rounded-2xl bg-white border border-[#EEF0F3] p-8 sm:p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#0071e3] inline-flex items-center justify-center mx-auto">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-[#111827]">
              Verify before you fall for hype
            </h3>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto leading-relaxed">
              Over 75% of retail investment fraud starts on Telegram or WhatsApp tips. Paste any message on the left to check whether official NSE corporate filings actually back it up.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                  <span className="font-semibold text-[#111827]">{result.symbol}</span>
                  <span>·</span>
                  <span>{result.companyName}</span>
                  {result.quote?.lastPrice && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums font-medium text-[#111827]">
                        LTP {formatPrice(result.quote.lastPrice)}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <span className={cn('text-xl font-bold tracking-[-0.02em]', tone.text)}>
                    {result.verdictLabel}
                  </span>
                  <span className="text-xs text-[#6B7280] tabular-nums">
                    Hype / Manipulation Risk: <strong className={tone.text}>{result.riskScore}/100</strong>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-[#F3F4F6] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLayer('plain')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors',
                      layer === 'plain' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                    )}
                  >
                    Plain
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayer('pro')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors',
                      layer === 'pro' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                    )}
                  >
                    Forensic
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayer('hi')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors',
                      layer === 'hi' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                    )}
                  >
                    हिंदी
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleSpeak(
                      layer === 'hi' ? result.hindiSummary : layer === 'pro' ? result.summaryPro : result.summaryPlain,
                      layer === 'hi' ? 'hi-IN' : 'en-IN'
                    )
                  }
                  aria-label="Listen to tip audit"
                  className="h-8 w-8 rounded-lg border border-[#E5E7EB] inline-flex items-center justify-center text-[#4B5563] hover:text-[#0071e3] cursor-pointer"
                >
                  {speaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#EEF0F3] overflow-hidden">
              <div className={cn('h-full rounded-full transition-all', tone.bar)} style={{ width: `${result.riskScore}%` }} />
            </div>

            <p className="text-sm text-[#1F2937] leading-relaxed">
              {layer === 'hi'
                ? result.hindiSummary || result.summaryPlain
                : layer === 'pro'
                  ? result.summaryPro || result.summaryPlain
                  : result.summaryPlain}
            </p>

            {result.redFlags?.length > 0 && (
              <div className={cn('rounded-xl border p-4 space-y-1.5', tone.bg, tone.border)}>
                <p className={cn('text-xs font-semibold', tone.text)}>Detected Red Flags</p>
                <ul className="space-y-1 text-xs text-[#374151]">
                  {result.redFlags.map((flag, i) => (
                    <li key={i}>• {flag}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2 border-t border-[#EEF0F3] space-y-2">
              <p className="text-xs font-semibold text-[#111827]">Official Filings &amp; Evidence Checked</p>
              {result.matchedEvidence?.length > 0 ? (
                <div className="divide-y divide-[#EEF0F3]">
                  {result.matchedEvidence.map((ev, i) => (
                    <div key={i} className="py-2 text-xs flex items-start justify-between gap-3">
                      <span className="text-[#374151]">{ev.title}</span>
                      <span className="text-[#6B7280] shrink-0">{ev.publisher}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#6B7280]">
                  No supporting official NSE filing matched this forward in the live evidence feed.
                </p>
              )}
              {result.nextSafeCheck && (
                <p className="text-xs text-[#0071e3] font-medium pt-1">
                  Next safe check: {result.nextSafeCheck}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 2. Pre-Trade Devil's Advocate Challenge ("Convince Me Not To Buy") + Money Saved Tracker
 */
export function DevilsAdvocateChallenge({ userEmail, onDecisionRecorded }) {
  const [symbol, setSymbol] = useState('RELIANCE');
  const [side, setSide] = useState('LONG');
  const [plannedCapital, setPlannedCapital] = useState('50000');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [userThesis, setUserThesis] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingDecision, setSavingDecision] = useState(false);
  const [challenge, setChallenge] = useState(null);

  const handleRunChallenge = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await pulseApi.runChallenge({
        symbol: symbol.trim().toUpperCase(),
        side,
        plannedCapital: Number(plannedCapital) || 25000,
        entryPrice: entryPrice ? Number(entryPrice) : undefined,
        stopLoss: stopLoss ? Number(stopLoss) : undefined,
        userThesis,
      });
      setChallenge(res);
      if (userEmail) recordChallengeBackup(userEmail, res);
      toast.success(`Devil's Advocate stress-test ready for ${res.symbol}.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = async (decision) => {
    if (!challenge?.id) return;
    setSavingDecision(true);
    try {
      const res = await pulseApi.recordChallengeDecision(challenge.id, decision);
      setChallenge(res.challenge);
      if (userEmail && res.challenge) recordChallengeBackup(userEmail, res.challenge);
      onDecisionRecorded?.(res);
      if (decision === 'SKIP') {
        toast.success(`Smart skip! Protected ${formatInr(res.challenge.savedAmountInr)} of at-risk capital.`);
      } else if (decision === 'REDUCE_50') {
        toast.success(`Size halved — protected ${formatInr(res.challenge.savedAmountInr)} of risk exposure.`);
      } else {
        toast.info('Proceeding with strict stop-loss discipline recorded.');
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingDecision(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleRunChallenge}
        className="lg:col-span-5 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-4"
      >
        <div>
          <p className="text-xs font-semibold text-[#0071e3] uppercase tracking-wider">Pre-Trade Stress Test</p>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#111827] mt-1">
            Devil&apos;s Advocate Challenge
          </h2>
          <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
            Before placing an order with your broker, try to survive our AI Bear &amp; Risk Officer. Skipping weak setups logs real ₹ capital saved.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#4B5563] mb-1.5">NSE Symbol</label>
          <SymbolSearchInput value={symbol} onChange={setSymbol} placeholder="RELIANCE, TCS, ZOMATO…" />
        </div>

        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Direction</label>
            <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-full">
              <option value="LONG">BUY (LONG)</option>
              <option value="SHORT">SELL (SHORT)</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Planned Capital (₹)</label>
            <Input
              type="number"
              min="1000"
              step="500"
              value={plannedCapital}
              onChange={(e) => setPlannedCapital(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Planned Entry (optional)</label>
            <Input
              type="number"
              step="0.05"
              placeholder="Live LTP"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Stop Loss (₹)</label>
            <Input
              type="number"
              step="0.05"
              placeholder="Recommended"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Your 1-line reason to enter</label>
          <textarea
            rows={2}
            value={userThesis}
            onChange={(e) => setUserThesis(e.target.value)}
            placeholder="e.g. Stock is up 3% today on high volume, chasing breakout..."
            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
          />
        </div>

        <Button type="submit" variant="primary" className="w-full" disabled={loading}>
          <Flame className="w-4 h-4" />
          {loading ? 'Challenging thesis on live NSE data…' : 'Challenge My Trade Idea'}
        </Button>
      </form>

      <div className="lg:col-span-7">
        {!challenge ? (
          <div className="rounded-2xl bg-white border border-[#EEF0F3] p-8 sm:p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#FEF2F2] text-[#dc2626] inline-flex items-center justify-center mx-auto">
              <Scale className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-[#111827]">
              Convince the Bear before risking ₹{Number(plannedCapital || 50000).toLocaleString('en-IN')}
            </h3>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto leading-relaxed">
              We audit live RSI, 20-day NIFTY relative strength, ATR-14 stop distance, and recent risk filings so you catch FOMO entries before clicking Buy.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#6B7280] tabular-nums">
                  {challenge.symbol} · {challenge.side} · Planned {formatInr(challenge.plannedCapital)} · LTP {formatPrice(challenge.entryPrice)}
                </p>
                <h3 className="text-lg font-bold text-[#111827] mt-0.5">
                  Risk Warning: <span className={challenge.riskWarningLevel === 'HIGH' ? 'text-[#dc2626]' : challenge.riskWarningLevel === 'ELEVATED' ? 'text-[#b45309]' : 'text-[#0071e3]'}>{challenge.riskWarningLevel}</span>
                </h3>
              </div>

              {challenge.decision !== 'PENDING' && (
                <span className="text-xs font-semibold text-[#15803d] tabular-nums">
                  Logged: {challenge.decision} {challenge.savedAmountInr > 0 ? `(Saved ${formatInr(challenge.savedAmountInr)})` : ''}
                </span>
              )}
            </div>

            <p className="text-sm text-[#1F2937] leading-relaxed">{challenge.summaryPlain}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#dc2626]">3 Bear Counter-Punches (Why it can fail)</p>
                <ul className="space-y-1.5 text-xs text-[#374151] leading-relaxed">
                  {(challenge.bearCounterpoints || []).map((pt, idx) => (
                    <li key={idx}>• {pt}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#15803d]">2 Bull Confirmations</p>
                <ul className="space-y-1.5 text-xs text-[#374151] leading-relaxed">
                  {(challenge.bullPoints || []).map((pt, idx) => (
                    <li key={idx}>• {pt}</li>
                  ))}
                </ul>
              </div>
            </div>

            {challenge.positionRealityCheck && (
              <div className="rounded-xl bg-[#F9FAFB] border border-[#E5E7EB] px-4 py-3 text-xs text-[#374151]">
                <strong className="text-[#111827]">Stop &amp; Sizing Reality Check: </strong>
                {challenge.positionRealityCheck}
              </div>
            )}

            <div className="pt-3 border-t border-[#EEF0F3] flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-medium text-[#4B5563]">Your final call:</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={challenge.decision === 'SKIP' ? 'primary' : 'outline'}
                  disabled={savingDecision}
                  onClick={() => handleDecision('SKIP')}
                >
                  Skip Trade &amp; Save Risk
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={challenge.decision === 'REDUCE_50' ? 'primary' : 'outline'}
                  disabled={savingDecision}
                  onClick={() => handleDecision('REDUCE_50')}
                >
                  Cut Size 50%
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={challenge.decision === 'PROCEED' ? 'default' : 'ghost'}
                  disabled={savingDecision}
                  onClick={() => handleDecision('PROCEED')}
                >
                  Proceed With Strict Stop
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 3. Overview Anti-Loss Dashboard Strip + Behavioral Tilt Autopsy + 8:45 AM Chai Brief + Crash Stress-Test
 */
export function BehavioralCopilotSection({ diagnostics, onNavigateAnalyzer }) {
  const [briefLang, setBriefLang] = useState('en');
  const [briefLoading, setBriefLoading] = useState(false);
  const [brief, setBrief] = useState(null);
  const [speakingBrief, setSpeakingBrief] = useState(false);

  const moneySaved = diagnostics?.moneySaved || { totalSavedInr: 0, skippedCount: 0, reducedCount: 0, flaggedTipsCount: 0 };
  const disciplineScore = diagnostics?.disciplineScore ?? 100;
  const disciplineGrade = diagnostics?.disciplineGrade || 'Steady';
  const tiltSignals = diagnostics?.tiltSignals || [];
  const scenarios = diagnostics?.stressTest?.scenarios || [];

  const handleGenerateBrief = async (langToUse = briefLang) => {
    setBriefLoading(true);
    try {
      const res = await pulseApi.generateMorningBrief(langToUse);
      setBrief(res);
      toast.success('8:45 AM Chai Brief ready from live NSE market data.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBriefLoading(false);
    }
  };

  const handleSpeakBrief = () => {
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

  return (
    <section aria-label="Anti-Loss Co-Pilot Guardrails" className="space-y-5">
      {/* Row 1: Anti-Loss Guardrail KPIs + Quick Launchers */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#6B7280]">Discipline Score</p>
            <span
              className={cn(
                'text-xs font-semibold',
                disciplineScore >= 80 ? 'text-[#16a34a]' : disciplineScore >= 60 ? 'text-[#b45309]' : 'text-[#dc2626]'
              )}
            >
              {disciplineGrade}
            </span>
          </div>
          <p className="mt-2 text-[28px] font-bold tracking-[-0.02em] text-[#111827] tabular-nums">
            {disciplineScore}<span className="text-base font-medium text-[#9CA3AF]">/100</span>
          </p>
          <div className="mt-3 h-1.5 w-full rounded-full bg-[#EEF0F3] overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                disciplineScore >= 80 ? 'bg-[#16a34a]' : disciplineScore >= 60 ? 'bg-[#d97706]' : 'bg-[#dc2626]'
              )}
              style={{ width: `${disciplineScore}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-[#6B7280] tabular-nums">
            {tiltSignals.length === 0
              ? 'Zero emotional tilt leaks detected'
              : `${tiltSignals.length} behavioral leak${tiltSignals.length > 1 ? 's' : ''} flagged below`}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5">
          <p className="text-xs font-medium text-[#6B7280]">Capital Protected by Co-Pilot</p>
          <p className="mt-2 text-[28px] font-bold tracking-[-0.02em] text-[#16a34a] tabular-nums">
            {formatInr(moneySaved.totalSavedInr)}
          </p>
          <p className="mt-2 text-xs text-[#6B7280] tabular-nums">
            {moneySaved.skippedCount} bad setups skipped · {moneySaved.reducedCount} halved · {moneySaved.flaggedTipsCount} hype tips blocked
          </p>
          <button
            type="button"
            onClick={() => onNavigateAnalyzer?.('challenge')}
            className="mt-2 text-xs font-semibold text-[#0071e3] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            Test next trade idea
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-[#6B7280]">WhatsApp / Telegram Tip Audit</p>
            <p className="mt-1.5 text-sm font-semibold text-[#111827]">
              Got a forwarded &quot;sure-shot&quot; stock tip?
            </p>
            <p className="mt-1 text-xs text-[#6B7280]">
              Verify against live NSE corporate filings before risking a single rupee.
            </p>
          </div>
          <div className="pt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateAnalyzer?.('tip_check')}
              className="h-9 px-3.5 rounded-[10px] bg-[#111827] hover:bg-[#1f2937] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Check a Tip
            </button>
            <button
              type="button"
              onClick={() => onNavigateAnalyzer?.('challenge')}
              className="h-9 px-3 rounded-[10px] border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] text-xs font-medium text-[#374151] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Devil&apos;s Advocate
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Tilt Autopsy + 8:45 AM Chai Brief + Portfolio Shock Stress-Test */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Tilt Autopsy & Behavioral Leaks */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#111827]">Tilt &amp; Habit Autopsy</h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Computed deterministically from your real journal executions
              </p>
            </div>
            <Activity className="w-4 h-4 text-[#0071e3] shrink-0" />
          </div>

          {tiltSignals.length === 0 ? (
            <div className="rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] px-4 py-3 text-xs text-[#15803d] flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Clean execution habits so far — no stop-loss slips, revenge re-entries, or oversized single-trade risks detected.
              </span>
            </div>
          ) : (
            <div className="divide-y divide-[#EEF0F3]">
              {tiltSignals.map((sig) => (
                <div key={sig.code} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                      <AlertTriangle
                        className={cn(
                          'w-3.5 h-3.5 shrink-0',
                          sig.severity === 'HIGH' ? 'text-[#dc2626]' : 'text-[#d97706]'
                        )}
                      />
                      {sig.title}
                    </span>
                    {sig.leakAmountInr > 0 && (
                      <span className="text-xs font-semibold text-[#dc2626] tabular-nums shrink-0">
                        -{formatInr(sig.leakAmountInr)} leak
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed pl-5">{sig.detail}</p>
                </div>
              ))}
            </div>
          )}

          {/* Crash Stress-Test Preview */}
          {scenarios.length > 0 && (
            <div className="pt-4 border-t border-[#EEF0F3] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#111827]">Portfolio Crash Stress-Test</p>
                <span className="text-[11px] text-[#6B7280]">{diagnostics?.stressTest?.basisLabel}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 tabular-nums">
                {scenarios.map((sc) => (
                  <div key={sc.id} className="rounded-xl bg-[#F9FAFB] border border-[#EEF0F3] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#374151] truncate">{sc.name}</span>
                      <span className={cn('font-semibold shrink-0', sc.breachesLimit ? 'text-[#dc2626]' : 'text-[#b45309]')}>
                        {sc.drawdownPct}%
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6B7280] mt-0.5">
                      Est. impact: {sc.projectedPnlInr >= 0 ? '+' : '-'}{formatInr(sc.projectedPnlInr)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Personalized 8:45 AM Chai Brief */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-[#EEF0F3] shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
                <Coffee className="w-4 h-4 text-[#0071e3]" />
                8:45 AM Chai Brief
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Live 60-sec briefing across your watched NSE stocks &amp; recent habits
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#F3F4F6] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setBriefLang('en')}
                  className={cn(
                    'px-2.5 py-1 rounded-lg font-medium cursor-pointer',
                    briefLang === 'en' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                  )}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setBriefLang('hi')}
                  className={cn(
                    'px-2.5 py-1 rounded-lg font-medium cursor-pointer',
                    briefLang === 'hi' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#6B7280]'
                  )}
                >
                  हिंदी
                </button>
              </div>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={briefLoading}
                onClick={() => handleGenerateBrief(briefLang)}
              >
                <RefreshCw className={cn('w-3.5 h-3.5', briefLoading && 'animate-spin')} />
                {briefLoading ? 'Generating…' : brief ? 'Refresh' : 'Generate Brief'}
              </Button>
            </div>
          </div>

          {!brief ? (
            <div className="rounded-xl bg-[#F9FAFB] border border-[#EEF0F3] p-5 text-xs text-[#6B7280] leading-relaxed space-y-2">
              <p className="font-medium text-[#111827]">
                Ready before 9:15 AM bell — grounded 100% in live NSE quotes &amp; filings.
              </p>
              <p>
                Click <strong>Generate Brief</strong> for a personalized audio &amp; text pulse of NIFTY 50, your active holdings, and one risk guardrail for today.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-[#111827]">{brief.headline}</p>
                <button
                  type="button"
                  onClick={handleSpeakBrief}
                  className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] text-xs font-medium text-[#374151] hover:text-[#0071e3] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {speakingBrief ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {speakingBrief ? 'Stop' : 'Listen'}
                </button>
              </div>

              <p className="text-xs text-[#374151] leading-relaxed bg-[#F9FAFB] border border-[#EEF0F3] rounded-xl p-3.5">
                {brief.spokenScript}
              </p>

              {brief.watchItems?.length > 0 && (
                <div className="divide-y divide-[#EEF0F3]">
                  {brief.watchItems.slice(0, 4).map((w, i) => (
                    <div key={i} className="py-2 flex items-start justify-between gap-3 text-xs">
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
              )}

              {brief.guardrailTip && (
                <p className="text-xs text-[#0071e3] font-medium">
                  Today&apos;s guardrail: {brief.guardrailTip}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
