import { cn } from '@/lib/utils';

export function BrandWordmark({ size = 'md', className }) {
  return (
    <span
      className={cn(
        'brand-wordmark inline-flex items-center whitespace-nowrap shrink-0 select-none',
        size === 'sm' ? 'text-[14px]' : 'text-[16px] sm:text-[17px]',
        className
      )}
    >
      Pulse Intraday
    </span>
  );
}
