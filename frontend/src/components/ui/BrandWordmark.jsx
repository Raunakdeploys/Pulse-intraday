import { cn } from '@/lib/utils';

export function BrandWordmark({ size = 'md', dark = false, className }) {
  return (
    <span
      className={cn(
        'brand-wordmark inline-flex items-baseline gap-[0.22em] whitespace-nowrap shrink-0 select-none',
        size === 'sm' ? 'text-[15px]' : 'text-[19px] sm:text-[21px]',
        className
      )}
    >
      <span className={cn('brand-wordmark-pulse', dark && '!text-white')}>pulse</span>
      <span className={cn('brand-wordmark-intraday', dark && '!text-[#2997ff]')}>intraday</span>
    </span>
  );
}
