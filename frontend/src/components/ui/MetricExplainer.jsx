import { useState } from 'react';
import { BookOpen, Calculator, ChevronDown, ChevronUp, HelpCircle, Search, X } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { GLOSSARY_TERMS, lookupGlossaryTerm } from '@/lib/financialExplainers';
import { cn } from '@/lib/utils';

const TONE_TEXT = {
  positive: 'text-[#16a34a]',
  negative: 'text-[#dc2626]',
  warning: 'text-[#d97706]',
  info: 'text-[#0071e3]',
  neutral: 'text-[#1d1d1f]',
};

export function GlossaryTerm({ term, label, currentValue, className }) {
  const [open, setOpen] = useState(false);
  const entry = lookupGlossaryTerm(term);

  if (!entry) {
    return <span className={className}>{label || term}</span>;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`${entry.fullName}: ${entry.simpleMeaning}`}
        className={cn(
          'inline-flex items-center gap-1 border-b border-dotted border-[#0071e3]/60 text-inherit hover:text-[#0071e3] transition-colors cursor-pointer text-left',
          className
        )}
      >
        <span>{label || entry.term}</span>
        <HelpCircle className="w-3 h-3 text-[#0071e3]/80 shrink-0" />
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={entry.fullName}
        subtitle={`${entry.category} · Interactive Term Guide`}
      >
        <div className="space-y-4 text-xs">
          {currentValue && (
            <div className="rounded-2xl bg-[#0071e3]/8 border border-[#0071e3]/20 px-4 py-3 flex items-center justify-between gap-2 tabular-nums">
              <span className="font-medium text-[#0071e3]">Current Verified Reading</span>
              <span className="font-semibold text-[#1d1d1f] text-sm">{currentValue}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="font-semibold text-[#1d1d1f]">1. What is it? (Professional Definition)</p>
            <p className="text-[#6e6e73] leading-relaxed">{entry.whatIsIt}</p>
          </div>

          <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-1.5">
            <p className="font-semibold text-[#1d1d1f]">2. What does it mean? (In Simple Words)</p>
            <p className="text-[#1d1d1f] leading-relaxed">{entry.simpleMeaning}</p>
          </div>

          <div className="space-y-1.5">
            <p className="font-semibold text-[#1d1d1f]">3. Why should I care?</p>
            <p className="text-[#6e6e73] leading-relaxed">{entry.whyCare}</p>
          </div>

          <div className="rounded-xl border border-black/[0.08] px-3.5 py-2.5 text-[11px] text-[#6e6e73]">
            <span className="font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5 mr-1.5">
              <Calculator className="w-3.5 h-3.5 text-[#0071e3]" />
              Formula:
            </span>
            <span className="font-mono">{entry.formula}</span>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function GlossaryModal({ open, onClose }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');

  const categories = ['ALL', ...Array.from(new Set(GLOSSARY_TERMS.map((t) => t.category)))];
  const q = query.trim().toLowerCase();
  const filtered = GLOSSARY_TERMS.filter((t) => {
    if (category !== 'ALL' && t.category !== category) return false;
    if (!q) return true;
    return (
      t.term.toLowerCase().includes(q) ||
      t.fullName.toLowerCase().includes(q) ||
      t.simpleMeaning.toLowerCase().includes(q)
    );
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Financial Terms Explained Simply"
      subtitle={`${GLOSSARY_TERMS.length} essential market & risk terms — plain English + exact formulas`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search RSI, MACD, GNPA, VaR, P/E, Beta…"
              className="w-full h-9 pl-9 pr-8 rounded-xl border border-black/10 bg-[#f5f5f7] text-xs text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#1d1d1f] cursor-pointer"
                aria-label="Clear glossary search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={cn(
                  'h-8 px-3 rounded-lg text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  category === cat
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                )}
              >
                {cat === 'ALL' ? 'All terms' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-black/[0.06] pr-1">
          {filtered.map((item) => (
            <div key={item.key} className="py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-sm text-[#1d1d1f]">
                  {item.term} <span className="font-normal text-xs text-[#6e6e73]">— {item.fullName}</span>
                </span>
                <span className="text-[11px] text-[#0071e3] font-medium">{item.category}</span>
              </div>
              <p className="text-[#1d1d1f] leading-relaxed">
                <strong className="font-semibold">Simple:</strong> {item.simpleMeaning}
              </p>
              <p className="text-[#6e6e73] leading-relaxed">
                <strong className="text-[#1d1d1f] font-semibold">Professional:</strong> {item.whatIsIt}
              </p>
              <p className="text-[#6e6e73] leading-relaxed">
                <strong className="text-[#1d1d1f] font-semibold">Why it matters:</strong> {item.whyCare}
              </p>
              <p className="text-[11px] font-mono text-[#86868b]">{item.formula}</p>
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="py-10 text-center text-[#86868b]">No matching glossary terms found.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function DualLayerBox({
  professionalText,
  simpleText,
  calculationText,
  defaultExpanded = false,
}) {
  const [showPro, setShowPro] = useState(defaultExpanded);

  return (
    <div className="rounded-2xl border border-black/[0.07] bg-[#fafafa] p-4 space-y-2.5 text-xs">
      <div className="space-y-1">
        <span className="text-[11px] font-semibold text-[#0071e3]">Explain It Simply</span>
        <p className="text-sm text-[#1d1d1f] leading-relaxed">{simpleText}</p>
      </div>

      <div className="pt-2 border-t border-black/[0.06]">
        <button
          type="button"
          onClick={() => setShowPro((s) => !s)}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
        >
          {showPro ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showPro ? 'Hide Professional Interpretation & Calculation' : 'Show Professional Interpretation & Calculation'}
        </button>

        {showPro && (
          <div className="mt-2.5 space-y-2 text-xs">
            <div>
              <span className="text-[11px] font-semibold text-[#1d1d1f] block">Professional Interpretation</span>
              <p className="text-[#6e6e73] leading-relaxed mt-0.5">{professionalText}</p>
            </div>
            {calculationText && (
              <div className="rounded-xl bg-white border border-black/[0.06] px-3 py-2 text-[11px] text-[#6e6e73]">
                <strong className="text-[#1d1d1f]">How calculated: </strong>
                {calculationText}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ReportSection({
  id,
  number,
  title,
  plainSummary,
  proSubtitle,
  rightSlot,
  children,
}) {
  return (
    <section
      id={id}
      className="rounded-3xl bg-white border border-black/[0.06] p-6 sm:p-7 shadow-[0_1px_12px_rgba(0,0,0,0.03)] space-y-5 scroll-mt-20"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-black/[0.06]">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73]">
            <span className="font-semibold text-[#0071e3] tabular-nums">{number}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">{proSubtitle || title}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#1d1d1f]">{title}</h2>
          {plainSummary && (
            <p className="text-sm text-[#1d1d1f] leading-relaxed bg-[#f5f5f7] rounded-2xl px-4 py-2.5 mt-2">
              <span className="font-semibold text-[#0071e3] mr-1.5">Plain summary:</span>
              {plainSummary}
            </p>
          )}
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>

      {children}
    </section>
  );
}

export function FourQuestionMetricGrid({ items, selectedId: controlledId, onSelectId }) {
  const [internalId, setInternalId] = useState(items?.[0]?.id || null);
  const selectedId = controlledId !== undefined ? controlledId : internalId;
  const setSelectedId = (id) => {
    if (onSelectId) onSelectId(id);
    setInternalId(id);
  };
  const active = (items || []).find((i) => i.id === selectedId) || items?.[0] || null;

  if (!items || items.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-[#6e6e73]">
        <span>Click any metric below to inspect all 4 answers (Definition, Value, Simple Meaning, Why It Matters)</span>
        <span className="hidden sm:inline text-[#0071e3] font-medium">Screener-grade clarity</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 border border-black/[0.07] rounded-2xl overflow-hidden bg-white divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06]">
        {items.map((item) => {
          const isSelected = active?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={cn(
                'p-3.5 text-left transition-colors cursor-pointer border-b border-black/[0.05] sm:border-b-0',
                isSelected ? 'bg-[#0071e3]/[0.06]' : 'hover:bg-[#f5f5f7]/80'
              )}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[#6e6e73]">
                <span className="truncate font-medium">{item.label}</span>
                <BookOpen className="w-3 h-3 text-[#0071e3] shrink-0" />
              </div>
              <div className={cn('mt-1 text-base font-semibold tabular-nums', TONE_TEXT[item.tone] || 'text-[#1d1d1f]')}>
                {item.valueText}
              </div>
              <div className="mt-0.5 text-[11px] text-[#86868b] truncate">{item.period}</div>
            </button>
          );
        })}
      </div>

      {active && (
        <div className="rounded-2xl border border-[#0071e3]/20 bg-[#f5f5f7]/75 p-4 sm:p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[#1d1d1f]">{active.label}</span>
              <span className={cn('text-sm font-semibold tabular-nums', TONE_TEXT[active.tone] || 'text-[#1d1d1f]')}>
                {active.valueText}
              </span>
            </div>
            {active.glossaryKey && (
              <GlossaryTerm
                term={active.glossaryKey}
                label="Open formula & glossary"
                currentValue={active.valueText}
                className="text-[11px] font-medium text-[#0071e3]"
              />
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[#6e6e73] block">1. What is it?</span>
              <p className="text-[#1d1d1f] leading-relaxed">{active.whatIsIt}</p>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[#6e6e73] block">2. What is the value?</span>
              <p className="text-[#1d1d1f] font-medium leading-relaxed tabular-nums">{active.whatIsValue}</p>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[#0071e3] block">3. What does it mean?</span>
              <p className="text-[#1d1d1f] leading-relaxed">{active.whatDoesItMean}</p>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[#16a34a] block">4. Why should I care?</span>
              <p className="text-[#1d1d1f] leading-relaxed">{active.whyShouldICare}</p>
            </div>
          </div>

          {active.howCalculated && (
            <p className="text-[11px] text-[#6e6e73] pt-2 border-t border-black/[0.05]">
              <strong className="text-[#1d1d1f]">How calculated:</strong> {active.howCalculated}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
