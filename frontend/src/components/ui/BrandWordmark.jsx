import { cn } from '@/lib/utils';

export function BrandWordmark({ size = 'md', className }) {
  return (
    <span
      className={cn(
        'brand-wordmark inline-flex items-center whitespace-nowrap shrink-0 select-none text-[#1d1d1f] dark:text-white',
        size === 'sm' ? 'text-[15.5px]' : 'text-[18.5px] sm:text-[19.5px]',
        className
      )}
    >
      pulse intraday
    </span>
  );
}
