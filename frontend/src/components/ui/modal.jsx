import { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function useBodyScrollLock(locked) {
  useEffect(() => {
    if (!locked) return undefined;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [locked]);
}

export function Modal({ open, onClose, title, subtitle, maxWidth = 'max-w-lg', children }) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
    >
      <div
        className={cn(
          'relative w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 sm:p-7 shadow-2xl',
          maxWidth
        )}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            {title && <h3 className="text-lg font-semibold tracking-[-0.02em] text-[#1d1d1f]">{title}</h3>}
            {subtitle && <p className="text-xs text-[#6e6e73] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="glass-btn h-8 w-8 rounded-full bg-white/75 border border-black/10 text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, subtitle, children }) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Inspector Drawer'}
    >
      <div className="w-full max-w-lg h-full overflow-y-auto overscroll-contain bg-white p-5 sm:p-7 shadow-2xl flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-black/[0.06]">
            <div>
              {title && <h3 className="text-xl font-semibold tracking-[-0.025em] text-[#1d1d1f]">{title}</h3>}
              {subtitle && <p className="text-xs text-[#6e6e73] mt-0.5 tabular-nums">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="glass-btn h-8 w-8 rounded-full bg-white/75 border border-black/10 text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-white shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
