import { Button as BaseButton } from '@base-ui/react/button';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium whitespace-nowrap transition-all duration-200 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#0071e3]/25 active:scale-[0.985]',
  {
    variants: {
      variant: {
        default: 'bg-[#1d1d1f] text-white hover:bg-[#333336]',
        primary: 'bg-[#0071e3] text-white hover:bg-[#0077ed]',
        light: 'bg-white text-[#1d1d1f] hover:bg-[#f5f5f7]',
        outline: 'border border-black/12 bg-white text-[#1d1d1f] hover:bg-[#f5f5f7]',
        ghost: 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04]',
        destructive: 'bg-[#fee2e2] text-[#b91c1c] hover:bg-[#fecaca]',
      },
      size: {
        default: 'h-10 px-5',
        sm: 'h-8.5 px-4 text-xs',
        lg: 'h-11 px-6 text-sm',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export function Button({ className, variant, size, ...props }) {
  return (
    <BaseButton
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
