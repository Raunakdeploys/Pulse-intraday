import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

const TARGET_BRAND = 'pulse intraday';
const COLS = TARGET_BRAND.length; // 14 columns
const ROWS = 5;
const CENTER_ROW = 2;
const GLYPH_POOL = 'PULSEINTRADAY091530NSX';

function buildInitialGrid() {
  const cells = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const idx = r * COLS + c;
      cells.push({
        key: `${r}-${c}`,
        row: r,
        col: c,
        isCenterRow: r === CENTER_ROW,
        targetChar: r === CENTER_ROW ? TARGET_BRAND[c] : '',
        glyph: GLYPH_POOL[(idx * 7 + r * 3 + c) % GLYPH_POOL.length],
      });
    }
  }
  return cells;
}

export default function LetterGridPreloader({ active, reducedMotion, onComplete }) {
  const [visible, setVisible] = useState(() => Boolean(active && !reducedMotion));
  const [lockedCount, setLockedCount] = useState(0);
  const [soloPhase, setSoloPhase] = useState(false);
  const [zoomPhase, setZoomPhase] = useState(false);
  const [tick, setTick] = useState(0);
  const completedRef = useRef(false);

  const cells = useMemo(() => buildInitialGrid(), []);

  const dismiss = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setVisible(false);
  }, []);

  useEffect(() => {
    if (reducedMotion || !active) {
      dismiss();
      onComplete?.();
    }
  }, [active, reducedMotion, dismiss, onComplete]);

  // Keep viewport stationary while matrix resolves (no background scroll drift)
  useEffect(() => {
    if (!visible) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [visible]);

  // Keyboard Escape / Enter / Space immediate dissolve
  useEffect(() => {
    if (!visible) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, dismiss]);

  // Sequence: scramble matrix -> settle "pulse intraday" -> solo hold -> zoom-through reveal
  useEffect(() => {
    if (!visible || reducedMotion) return undefined;

    let cancelled = false;
    let currentLock = 0;
    let lockIntervalId = null;

    const scrambleId = window.setInterval(() => {
      if (!cancelled) {
        setTick((t) => t + 1);
      }
    }, 52);

    const lockDelayTimer = window.setTimeout(() => {
      lockIntervalId = window.setInterval(() => {
        if (cancelled) return;
        currentLock += 1;
        setLockedCount(currentLock);
        if (currentLock >= COLS) {
          window.clearInterval(lockIntervalId);
          window.clearInterval(scrambleId);
        }
      }, 52);
    }, 140);

    const soloTimer = window.setTimeout(() => {
      if (!cancelled) setSoloPhase(true);
    }, 960);

    // Coordinate zoom-through with document.fonts.ready (capped cleanly so slow CDNs never stall)
    let fontsDone = false;
    const fontsReadyPromise =
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([
            document.fonts.ready.catch(() => {}),
            new Promise((r) => window.setTimeout(r, 900)),
          ])
        : Promise.resolve();

    fontsReadyPromise.then(() => {
      fontsDone = true;
    });

    let finishTimer = null;

    const triggerZoom = () => {
      if (cancelled) return;
      setZoomPhase(true);
      finishTimer = window.setTimeout(() => {
        if (!cancelled) dismiss();
      }, 880);
    };

    const zoomTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (fontsDone) {
        triggerZoom();
      } else {
        fontsReadyPromise.then(() => {
          triggerZoom();
        });
      }
    }, 1260);

    return () => {
      cancelled = true;
      window.clearInterval(scrambleId);
      if (lockIntervalId) window.clearInterval(lockIntervalId);
      window.clearTimeout(lockDelayTimer);
      window.clearTimeout(soloTimer);
      window.clearTimeout(zoomTimer);
      if (finishTimer) window.clearTimeout(finishTimer);
    };
  }, [visible, reducedMotion, dismiss]);

  return (
    <AnimatePresence onExitComplete={() => onComplete?.()}>
      {visible && (
        <motion.div
          key="pulse-lettergrid-preloader"
          role="dialog"
          aria-modal="true"
          aria-label="pulse intraday intro reveal"
          initial={{ opacity: 1 }}
          animate={{
            opacity: zoomPhase ? 0 : 1,
            transition: zoomPhase
              ? { duration: 0.72, delay: 0.14, ease: [0.22, 1, 0.36, 1] }
              : { duration: 0.2 },
          }}
          exit={{
            opacity: 0,
            transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
          }}
          className={cn(
            'fixed inset-0 z-[100] bg-[#0b0c0e] text-white flex flex-col items-center justify-center px-5 sm:px-10 select-none overflow-hidden',
            zoomPhase && 'pointer-events-none'
          )}
        >
          {/* Stationary frame holding the zoomable typography & non-zoomed captions */}
          <div className="relative w-full max-w-[780px] flex flex-col items-center justify-center">
            {/* Zoom-through portal: scales cleanly outward toward camera centered on the wordmark gap */}
            <motion.div
              initial={{ scale: 1, opacity: 1 }}
              animate={
                zoomPhase
                  ? {
                      scale: 26,
                      opacity: [1, 1, 0],
                    }
                  : {
                      scale: 1,
                      opacity: 1,
                    }
              }
              transition={
                zoomPhase
                  ? {
                      scale: { duration: 0.88, ease: [0.76, 0, 0.24, 1] },
                      opacity: { duration: 0.84, times: [0, 0.45, 1], ease: 'easeOut' },
                    }
                  : { duration: 0.2 }
              }
              style={{ transformOrigin: '50% 50%' }}
              className="w-full will-change-transform"
            >
              <div
                className="w-full grid grid-cols-[repeat(14,minmax(0,1fr))] gap-y-2.5 gap-x-1 sm:gap-y-4 sm:gap-x-2"
                aria-label="pulse intraday"
              >
                {cells.map((cell) => {
                  const isLocked = cell.isCenterRow && cell.col < lockedCount;
                  const isSpace = cell.isCenterRow && cell.targetChar === ' ';
                  const scrambledGlyph =
                    GLYPH_POOL[(cell.row * 13 + cell.col * 7 + tick) % GLYPH_POOL.length];

                  const displayChar = isLocked
                    ? isSpace
                      ? '\u00A0'
                      : cell.targetChar
                    : scrambledGlyph;

                  const hideSurround = !cell.isCenterRow && soloPhase;

                  return (
                    <div
                      key={cell.key}
                      className={cn(
                        'h-8 sm:h-11 lg:h-13 flex items-center justify-center transition-[opacity,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
                        hideSurround && 'opacity-0 scale-90'
                      )}
                    >
                      <span
                        className={cn(
                          'leading-none transition-[opacity,transform,color] duration-200',
                          isLocked
                            ? 'font-brand text-[20px] sm:text-[32px] lg:text-[42px] font-semibold tracking-[-0.025em] text-white opacity-100 translate-y-0'
                            : cell.isCenterRow
                              ? 'font-mono text-[14px] sm:text-[22px] lg:text-[26px] font-medium text-white/30 translate-y-0.5'
                              : 'font-mono text-[12px] sm:text-[16px] lg:text-[18px] font-normal text-white/[0.14]'
                        )}
                      >
                        {displayChar}
                      </span>
                    </div>
                  );
                })}
              </div>
            </motion.div>

            {/* Settling hairline & caption fade cleanly BEFORE zoom-through so only crisp letters fly past */}
            <div
              className={cn(
                'mt-5 sm:mt-7 w-full max-w-[260px] flex flex-col items-center gap-3 transition-opacity duration-200',
                zoomPhase ? 'opacity-0' : 'opacity-100'
              )}
            >
              <div className="w-full h-px bg-white/[0.12] overflow-hidden">
                <div
                  className={cn(
                    'h-full w-full origin-left bg-white/80 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]',
                    soloPhase ? 'scale-x-100' : 'scale-x-[0.35]'
                  )}
                />
              </div>

              <p
                className={cn(
                  'text-[11px] sm:text-xs font-medium tracking-[0.02em] text-white/55 transition-opacity duration-300',
                  soloPhase ? 'opacity-100' : 'opacity-40'
                )}
              >
                Indian equities journal &amp; NSE workspace
              </p>
            </div>
          </div>

          {!zoomPhase && (
            <button
              type="button"
              onClick={dismiss}
              className="fixed bottom-6 right-6 min-h-[40px] px-4 py-2 text-xs font-medium text-white/55 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
            >
              Skip
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
