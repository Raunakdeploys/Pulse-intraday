import { cn } from '@/lib/utils';

export function BrandWordmark({ size = 'md', className }) {
  return (
    <span
      className={cn(
        'brand-wordmark inline-flex items-baseline gap-[0.22em] whitespace-nowrap shrink-0 select-none',
        size === 'sm' ? 'text-[15px]' : 'text-[19px] sm:text-[21px]',
        className
      )}
    >
      <span className="brand-wordmark-pulse">pulse</span>
      <span className="brand-wordmark-intraday">intraday</span>
    </span>
  );
}
