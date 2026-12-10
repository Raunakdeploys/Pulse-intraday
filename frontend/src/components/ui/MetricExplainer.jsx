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
        <div className="space-y-4 text-sm">
          {currentValue && (
            <div className="rounded-2xl bg-[#0071e3]/8 border border-[#0071e3]/20 px-4 py-3 flex items-center justify-between gap-2 tabular-nums">
              <span className="text-xs font-medium text-[#0071e3]">Current Verified Reading</span>
              <span className="font-bold text-[#1d1d1f] text-base">{currentValue}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#6e6e73]">1. WHAT IS IT? (PROFESSIONAL DEFINITION)</p>
            <p className="text-[#1d1d1f] leading-relaxed">{entry.whatIsIt}</p>
          </div>

          <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[#0071e3]">2. WHAT DOES IT MEAN? (IN SIMPLE WORDS)</p>
            <p className="text-[#1d1d1f] leading-relaxed font-medium">{entry.simpleMeaning}</p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#16a34a]">3. WHY SHOULD I CARE?</p>
            <p className="text-[#6e6e73] leading-relaxed">{entry.whyCare}</p>
          </div>

          <div className="rounded-xl border border-black/[0.08] px-3.5 py-2.5 text-xs text-[#6e6e73]">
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
            <div key={item.key} className="py-4 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-sm text-[#1d1d1f]">
                  {item.term} <span className="font-normal text-xs text-[#6e6e73]">— {item.fullName}</span>
                </span>
                <span className="text-[11px] text-[#0071e3] font-medium">{item.category}</span>
              </div>
              <p className="text-sm text-[#1d1d1f] leading-relaxed">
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

export function ReadMoreDisclosure({ label = 'Read more explanation', children, defaultOpen = false, className }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cn('pt-2', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] cursor-pointer transition-colors"
      >
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        {open ? 'Show less' : label}
      </button>
      {open && <div className="mt-3 text-sm text-[#424245] leading-relaxed space-y-2">{children}</div>}
    </div>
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
    <div className="rounded-2xl bg-[#f5f5f7]/80 px-4 sm:px-5 py-3.5 sm:py-4 space-y-2.5">
      <div className="space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#0071e3]">In Everyday Words</span>
        <p className="text-sm sm:text-[15px] text-[#1d1d1f] leading-relaxed">{simpleText}</p>
      </div>

      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowPro((s) => !s)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] cursor-pointer transition-colors"
        >
          {showPro ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showPro ? 'Hide professional details' : 'Read more: Professional interpretation & calculation'}
        </button>

        {showPro && (
          <div className="mt-3 pt-3 border-t border-black/[0.06] space-y-2.5 text-xs sm:text-sm">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e73] block">
                Professional Interpretation
              </span>
              <p className="text-[#1d1d1f] leading-relaxed mt-1">{professionalText}</p>
            </div>
            {calculationText && (
              <div className="text-xs text-[#6e6e73] leading-relaxed">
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
      className="rounded-3xl bg-white border border-black/[0.06] p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6 scroll-mt-20"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-black/[0.06]">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73]">
            <span className="font-bold text-[#0071e3] tabular-nums">{number}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">{proSubtitle || title}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#1d1d1f]">{title}</h2>
          {plainSummary && (
            <p className="text-sm sm:text-base text-[#424245] leading-relaxed pt-1">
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
  const [showTech, setShowTech] = useState(false);

  const selectedId = controlledId !== undefined ? controlledId : internalId;
  const setSelectedId = (id) => {
    if (onSelectId) onSelectId(id);
    setInternalId(id);
    setShowTech(false);
  };
  const active = (items || []).find((i) => i.id === selectedId) || items?.[0] || null;

  if (!items || items.length === 0) return null;

  return (
    <div className="space-y-5">
      {/* Open Screener-style selector strip — crisp horizontal flow, no cramped inner card grid */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {items.map((item) => {
          const isSelected = active?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={cn(
                'px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl text-left transition-all cursor-pointer shrink-0 border tabular-nums',
                isSelected
                  ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                  : 'bg-[#f5f5f7] text-[#1d1d1f] border-transparent hover:bg-[#e8e8ed]'
              )}
            >
              <span className={cn('text-[11px] block', isSelected ? 'text-white/70' : 'text-[#6e6e73]')}>
                {item.label}
              </span>
              <span
                className={cn(
                  'text-sm font-bold block mt-0.5',
                  isSelected ? 'text-white' : TONE_TEXT[item.tone] || 'text-[#1d1d1f]'
                )}
              >
                {item.valueText}
              </span>
            </button>
          );
        })}
      </div>

      {/* BIG HIGHLIGHTED METRIC SPOTLIGHT CANVAS */}
      {active && (
        <div className="rounded-3xl bg-gradient-to-br from-[#f8fafc] to-[#f1f5f9] border border-black/[0.06] p-4 sm:p-6 md:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left Highlighted Value Hero (5 cols) */}
            <div className="lg:col-span-5 space-y-3 lg:pr-6 lg:border-r lg:border-black/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#0071e3]">
                  Metric Spotlight
                </span>
                <span className="text-xs text-[#6e6e73] tabular-nums">{active.period}</span>
              </div>

              <h3 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-[#1d1d1f]">
                {active.label}
              </h3>

              <div className={cn('text-3xl sm:text-5xl font-bold tracking-[-0.04em] tabular-nums', TONE_TEXT[active.tone] || 'text-[#1d1d1f]')}>
                {active.valueText}
              </div>

              <p className="text-xs text-[#6e6e73] leading-relaxed tabular-nums">
                <strong className="text-[#1d1d1f]">Measured reading:</strong> {active.whatIsValue}
              </p>

              {active.glossaryKey && (
                <div className="pt-1">
                  <GlossaryTerm
                    term={active.glossaryKey}
                    label="Open glossary definition & formula"
                    currentValue={active.valueText}
                    className="text-xs font-semibold text-[#0071e3]"
                  />
                </div>
              )}
            </div>

            {/* Right Scannable Plain-Language Breakdown + Read More (7 cols) */}
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#0071e3] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" /> What does this mean for you?
                </span>
                <p className="text-base sm:text-lg font-medium text-[#1d1d1f] leading-relaxed">
                  {active.whatDoesItMean}
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#16a34a] block">
                  Why should I care right now?
                </span>
                <p className="text-sm sm:text-[15px] text-[#424245] leading-relaxed">
                  {active.whyShouldICare}
                </p>
              </div>

              {active.whatItCannotProve && (
                <div className="space-y-1 pt-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#d97706] block">
                    What this indicator cannot prove
                  </span>
                  <p className="text-xs sm:text-sm text-[#424245] leading-relaxed">
                    {active.whatItCannotProve}
                  </p>
                </div>
              )}

              {/* Progressive Read More: Professional Definition & Formula */}
              <div className="pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowTech((s) => !s)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0071e3] hover:text-[#005bb5] cursor-pointer transition-colors"
                >
                  {showTech ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showTech
                    ? 'Hide technical definition & calculation'
                    : 'Read more: Professional definition & exact formula'}
                </button>

                {showTech && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm text-[#424245] leading-relaxed">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e73] block mb-1">
                        Professional Definition
                      </span>
                      <p>{active.whatIsIt}</p>
                    </div>
                    {active.howCalculated && (
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e73] block mb-1">
                          How We Calculated It
                        </span>
                        <p>{active.howCalculated}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
