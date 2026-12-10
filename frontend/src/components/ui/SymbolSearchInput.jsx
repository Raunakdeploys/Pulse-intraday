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
        <Search className="w-3.5 h-3.5 text-[#86868b] dark:text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          required={required}
          placeholder={placeholder}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value.toUpperCase());
            setOpen(true);
          }}
          className="pl-9"
        />
      </div>

      {open && (searching || results.length > 0) && (
        <div className="absolute left-0 right-0 top-11 z-30 rounded-2xl bg-white border border-black/[0.08] shadow-xl dark:bg-zinc-950 dark:border-white/15 dark:shadow-[0_20px_50px_rgba(0,0,0,0.85)] max-h-64 overflow-y-auto p-1.5">
          {searching && results.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-[#86868b] dark:text-zinc-400">Searching NSE equities…</p>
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
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#f5f5f7] dark:hover:bg-white/10 flex items-center justify-between gap-2 text-xs cursor-pointer"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[#1d1d1f] dark:text-white tabular-nums">{inst.symbol}</span>
                  {inst.aliasMatchedFrom && (
                    <span className="ml-1.5 text-[10px] text-[#0071e3] dark:text-blue-400">
                      (from {inst.aliasMatchedFrom})
                    </span>
                  )}
                  <span className="block text-[11px] text-[#6e6e73] dark:text-zinc-400 truncate">{inst.company_name}</span>
                </div>
                <span className="text-[10px] text-[#86868b] dark:text-zinc-500 shrink-0">{inst.sector || 'NSE'}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
