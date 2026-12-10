import { cn } from '@/lib/utils';

export function Input({ className, ...props }) {
  return (
    <input
      className={cn(
        'h-10 w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 px-3.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] transition-colors focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15 dark:border-white/15 dark:bg-black/60 dark:text-white dark:placeholder:text-zinc-500 dark:focus:bg-black/90 dark:focus-visible:border-white/60 dark:focus-visible:ring-white/15',
        className
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }) {
  return (
    <select
      className={cn(
        'h-10 rounded-xl border border-black/10 bg-[#f5f5f7]/70 px-3 text-sm text-[#1d1d1f] transition-colors focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15 dark:border-white/15 dark:bg-black/80 dark:text-white dark:focus:bg-black dark:focus-visible:border-white/60 dark:focus-visible:ring-white/15',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}
