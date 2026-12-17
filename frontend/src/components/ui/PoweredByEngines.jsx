import { useId } from 'react';
import { cn } from '@/lib/utils';

export function NvidiaOriginalMark({ className }) {
  return (
    <svg
      className={cn('h-4 w-[18px] shrink-0 text-[#76b900]', className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M10.5 6.2C6.2 6.6 2.8 9.9 2.2 12c.9 2.6 4.1 5.6 8.3 5.8v-2.1c-2.9-.2-5.1-2-5.9-3.7.7-1.4 2.7-3.4 5.9-3.7V6.2Zm0 4c-1.8.3-3.1 1.4-3.6 2.1.6.9 1.8 1.9 3.6 2.1v-1.7c-.8-.1-1.3-.5-1.6-.8.3-.4.8-.8 1.6-.9v-.8Zm1.5-5.7v2c4.9.3 8.4 3.4 9.5 5.5-1.1 2.2-4.4 5.4-9.5 5.7v2.1c6.2-.3 10.6-4.4 11.8-7.8-1.2-3.4-5.7-7.2-11.8-7.5Zm0 4v1.9c2.2.2 3.8 1.5 4.4 2.6-.6 1.1-2.2 2.4-4.4 2.6v1.9c3.4-.2 5.9-2.2 6.8-4.5-.9-2.2-3.4-4.3-6.8-4.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GeminiOriginalMark({ className }) {
  const gradId = useId();

  return (
    <svg
      className={cn('h-4 w-4 shrink-0', className)}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="3" x2="25" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1C7ED6" />
          <stop offset="48%" stopColor="#4285F4" />
          <stop offset="82%" stopColor="#8E75FF" />
          <stop offset="100%" stopColor="#C06CF6" />
        </linearGradient>
      </defs>
      <path
        d="M14 1.5C14 8.4 8.4 14 1.5 14C8.4 14 14 19.6 14 26.5C14 19.6 19.6 14 26.5 14C19.6 14 14 8.4 14 1.5Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}

export function PoweredByEngines({ className }) {
  return (
    <div
      className={cn('flex flex-wrap items-center gap-2.5 text-xs text-[#6e6e73]', className)}
      aria-label="Powered by NVIDIA and Gemini"
    >
      <span className="font-medium text-[#86868b]">Powered by</span>

      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <NvidiaOriginalMark />
        <span className="font-brand text-[12.5px] font-bold tracking-[0.04em] text-[#1d1d1f]">
          NVIDIA
        </span>
      </span>

      <span className="h-3 w-px bg-black/[0.14]" aria-hidden="true" />

      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <GeminiOriginalMark />
        <span className="font-brand text-[13px] font-semibold tracking-[-0.015em] text-[#1d1d1f]">
          Gemini
        </span>
      </span>
    </div>
  );
}
