import { Button as BaseButton } from '@base-ui/react/button';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'glass-btn inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium sm:whitespace-nowrap shrink-0 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#0071e3]/35',
  {
    variants: {
      variant: {
        default:
          'bg-[#141720]/78 text-white border border-white/24 shadow-[inset_0_1px_0_rgba(255,255,255,0.34),inset_0_-1px_0_rgba(96,165,250,0.18),0_10px_24px_rgba(9,13,24,0.26),0_2px_6px_rgba(0,0,0,0.14)] hover:bg-[#1a2234]/88 hover:border-[#93c5fd]/55 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_16px_34px_rgba(0,113,227,0.34),0_4px_12px_rgba(0,0,0,0.18)]',
        primary:
          'bg-gradient-to-b from-[#3898ff]/86 via-[#0071e3]/88 to-[#004fc4]/92 text-white border border-[#bfdbfe]/55 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.62),inset_0_-1px_0_rgba(0,24,80,0.38),0_12px_28px_rgba(0,113,227,0.38),0_4px_10px_rgba(0,70,180,0.22)] hover:from-[#52a8ff]/92 hover:to-[#005ce0]/95 hover:border-[#dbeafe]/80 hover:shadow-[inset_0_1.5px_0_rgba(255,255,255,0.78),0_18px_38px_rgba(0,113,227,0.52),0_6px_14px_rgba(41,151,255,0.28)]',
        light:
          'bg-white/72 text-[#1d1d1f] border border-white/85 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.98),inset_0_-1px_0_rgba(147,197,253,0.35),0_12px_30px_rgba(0,0,0,0.28),0_0_24px_rgba(41,151,255,0.24)] hover:bg-white/88 hover:border-[#bfdbfe]/90 hover:shadow-[inset_0_1.5px_0_#ffffff,0_18px_38px_rgba(41,151,255,0.42),0_6px_18px_rgba(0,0,0,0.22)]',
        outline:
          'bg-white/56 text-[#1d1d1f] border border-white/75 ring-1 ring-black/[0.06] shadow-[inset_0_1.5px_0_rgba(255,255,255,0.95),inset_0_-1px_0_rgba(15,23,42,0.05),0_6px_18px_rgba(15,23,42,0.08)] hover:bg-white/78 hover:border-[#93c5fd]/75 hover:ring-[#0071e3]/20 hover:shadow-[inset_0_1.5px_0_#ffffff,0_12px_26px_rgba(0,113,227,0.18)]',
        ghost:
          'bg-white/24 text-[#4b5563] border border-white/40 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:bg-white/64 hover:border-white/80 hover:text-[#1d1d1f] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_20px_rgba(0,113,227,0.12)]',
        destructive:
          'bg-[#fee2e2]/68 text-[#b91c1c] border border-[#fca5a5]/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.82),0_6px_18px_rgba(185,28,28,0.14)] hover:bg-[#fecaca]/85 hover:border-[#f87171]/85 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_12px_24px_rgba(220,38,38,0.22)]',
      },
      size: {
        default: 'min-h-10 px-4 sm:px-5 py-2 sm:py-0',
        sm: 'min-h-9 px-3.5 sm:px-4 py-1.5 sm:py-0 text-xs',
        lg: 'min-h-11 px-5 sm:px-6 py-2.5 sm:py-0 text-sm',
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
      <span className="relative z-10 inline-flex items-center justify-center gap-2 text-center leading-snug sm:whitespace-nowrap">
        {children}
      </span>
    </BaseButton>
  );
}
