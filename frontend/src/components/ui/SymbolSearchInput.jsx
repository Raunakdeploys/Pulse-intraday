import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { pulseApi } from '@/lib/api';
import { cn } from '@/lib/utils';

export function SymbolSearchInput({
  value,
  onChange,
  onSelectInstrument,
  placeholder = 'Search any NSE stock or company (e.g., Infosys, Trent, HDFC, ETERNAL)…',
  required = false,
  dark = false,
  className,
}) {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const q = String(value || '').trim();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await pulseApi.searchInstruments(q);
        setResults(res.instruments || []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [value, open]);

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <div className="relative">
        <Search className={cn('w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none', dark ? 'text-[#8e8e93]' : 'text-[#86868b]')} />
        <Input
          required={required}
          placeholder={placeholder}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value.toUpperCase());
            setOpen(true);
          }}
          className={cn(
            'pl-9',
            dark && 'bg-white/[0.06] border-white/15 text-white placeholder:text-[#8e8e93] focus:bg-white/[0.10] focus-visible:border-[#2997ff]'
          )}
        />
      </div>

      {open && (searching || results.length > 0) && (
        <div
          className={cn(
            'absolute left-0 right-0 top-11 z-30 rounded-2xl shadow-xl max-h-64 overflow-y-auto p-1.5 border',
            dark ? 'bg-[#121218] border-white/15 text-white' : 'bg-white border-black/[0.08] text-[#1d1d1f]'
          )}
        >
          {searching && results.length === 0 ? (
            <p className={cn('px-3 py-2.5 text-xs', dark ? 'text-[#8e8e93]' : 'text-[#86868b]')}>
              Searching NSE equities…
            </p>
          ) : (
            results.slice(0, 12).map((inst) => (
              <button
                key={inst.symbol}
                type="button"
                onClick={() => {
                  onChange(inst.symbol);
                  onSelectInstrument?.(inst);
                  setOpen(false);
                }}
                className={cn(
                  'w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs cursor-pointer',
                  dark ? 'hover:bg-white/[0.08]' : 'hover:bg-[#f5f5f7]'
                )}
              >
                <div className="min-w-0">
                  <span className={cn('font-semibold tabular-nums', dark ? 'text-white' : 'text-[#1d1d1f]')}>
                    {inst.symbol}
                  </span>
                  {inst.aliasMatchedFrom && (
                    <span className="ml-1.5 text-[10px] text-[#2997ff]">
                      (from {inst.aliasMatchedFrom})
                    </span>
                  )}
                  <span className={cn('block text-[11px] truncate', dark ? 'text-[#a1a1a6]' : 'text-[#6e6e73]')}>
                    {inst.company_name}
                  </span>
                </div>
                <span className="text-[10px] text-[#8e8e93] shrink-0">{inst.sector || 'NSE'}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
