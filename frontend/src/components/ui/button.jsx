import { Button as BaseButton } from '@base-ui/react/button';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'glass-btn inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#0071e3]/35',
  {
    variants: {
      variant: {
        default:
          'bg-[#141720]/88 text-white border border-white/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_18px_rgba(9,13,24,0.22),0_0_0_1px_rgba(37,99,235,0.12)] hover:bg-[#1a2234]/94 hover:border-[#60a5fa]/45 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_24px_rgba(0,113,227,0.26)]',
        primary:
          'bg-gradient-to-b from-[#1e88ff]/92 via-[#0071e3]/92 to-[#0055cc]/94 text-white border border-[#93c5fd]/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.52),inset_0_-1px_0_rgba(0,30,90,0.35),0_8px_22px_rgba(0,113,227,0.32)] hover:from-[#3898ff]/96 hover:to-[#0060df]/96 hover:border-[#bfdbfe]/65 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.68),0_12px_28px_rgba(0,113,227,0.44)]',
        light:
          'bg-white/84 text-[#1d1d1f] border border-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_8px_24px_rgba(0,0,0,0.24),0_0_20px_rgba(41,151,255,0.18)] hover:bg-white/95 hover:border-[#93c5fd]/80 hover:shadow-[inset_0_1px_0_#ffffff,0_12px_30px_rgba(41,151,255,0.32)]',
        outline:
          'bg-white/70 text-[#1d1d1f] border border-black/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_10px_rgba(15,23,42,0.05)] hover:bg-white/90 hover:border-[#0071e3]/35 hover:shadow-[inset_0_1px_0_#ffffff,0_6px_18px_rgba(0,113,227,0.14)]',
        ghost:
          'bg-white/20 text-[#52525b] border border-transparent hover:bg-white/72 hover:border-black/8 hover:text-[#1d1d1f] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_8px_rgba(15,23,42,0.05)]',
        destructive:
          'bg-[#fee2e2]/80 text-[#b91c1c] border border-[#fca5a5]/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_2px_10px_rgba(185,28,28,0.10)] hover:bg-[#fecaca]/92 hover:border-[#f87171]/70',
      },
      size: {
        default: 'h-10 px-5',
        sm: 'h-9 px-4 text-xs',
        lg: 'h-11 px-6 text-sm',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export function Button({ className, variant, size, children, ...props }) {
  return (
    <BaseButton
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      <span className="relative z-10 inline-flex items-center justify-center gap-2 whitespace-nowrap">
        {children}
      </span>
    </BaseButton>
  );
}
