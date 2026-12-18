import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

const LEFT_WORD = 'pulse';
const RIGHT_WORD = 'intraday';
const REEL_EASE = [0.16, 1, 0.3, 1];
const PORTAL_EASE = [0.65, 0, 0.35, 1];
const LOWER_POOL = 'acdeilnoprstuy';

function buildLetterReel(char, globalIndex) {
  const direction = globalIndex % 2 === 0 ? 1 : -1;
  const steps = 4;
  const targetIdx = LOWER_POOL.indexOf(char);
  const baseIdx = targetIdx >= 0 ? targetIdx : globalIndex;

  const trail = Array.from({ length: steps - 1 }, (_, i) => {
    const offset = (i + 1) * 3 + globalIndex;
    return LOWER_POOL[(baseIdx + offset) % LOWER_POOL.length];
  });

  // Even indices roll downward (top -> bottom); odd indices roll upward (bottom -> top)
  const glyphs = direction > 0 ? [...trail, char] : [char, ...trail];
  return {
    key: `${globalIndex}-${char}`,
    char,
    direction,
    steps,
    glyphs,
    delay: 0.06 + globalIndex * 0.036,
  };
}

function LetterReel({ reel, locked }) {
  const stepPct = 100 / reel.steps;
  const restY = reel.direction > 0 ? `-${(reel.steps - 1) * stepPct}%` : '0%';
  const startY = reel.direction > 0 ? '0%' : `-${(reel.steps - 1) * stepPct}%`;

  return (
    <span
      className="relative inline-block overflow-hidden h-[1.16em] leading-[1.16em] align-bottom"
      style={{
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
        maskImage:
          'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
      }}
    >
      {/* Invisible baseline glyph locks exact kerning & optical width */}
      <span className="opacity-0 pointer-events-none select-none" aria-hidden="true">
        {reel.char}
      </span>

      <motion.span
        aria-hidden="true"
        initial={{ y: startY, opacity: 0.35 }}
        animate={
          locked
            ? { y: restY, opacity: 1 }
            : { y: startY, opacity: 0.35 }
        }
        transition={{
          y: { duration: 0.78, delay: reel.delay, ease: REEL_EASE },
          opacity: { duration: 0.45, delay: reel.delay, ease: 'easeOut' },
        }}
        className="absolute inset-x-0 top-0 flex flex-col items-center will-change-transform"
      >
        {reel.glyphs.map((g, idx) => {
          const isTarget = reel.direction > 0 ? idx === reel.steps - 1 : idx === 0;
          return (
            <span
              key={`${reel.key}-${idx}`}
              className={cn(
                'block h-[1.16em] leading-[1.16em]',
                isTarget ? 'text-white' : 'text-white/30'
              )}
            >
              {g}
            </span>
          );
        })}
      </motion.span>
    </span>
  );
}

export default function LetterGridPreloader({ active, reducedMotion, onComplete }) {
  const [visible, setVisible] = useState(() => Boolean(active && !reducedMotion));
  const [reelsActive, setReelsActive] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const completedRef = useRef(false);

  const leftReels = useMemo(
    () => LEFT_WORD.split('').map((ch, idx) => buildLetterReel(ch, idx)),
    []
  );
  const rightReels = useMemo(
    () =>
      RIGHT_WORD.split('').map((ch, idx) =>
        buildLetterReel(ch, idx + LEFT_WORD.length)
      ),
    []
  );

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

  // Lock page scroll while preloader covers the viewport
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

  // Choreograph: reel lock -> brief optical hold -> smooth feathered portal reveal
  useEffect(() => {
    if (!visible || reducedMotion) return undefined;

    let cancelled = false;
    let finishTimer = null;

    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) setReelsActive(true);
    });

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

    const openPortal = () => {
      if (cancelled) return;
      setPortalOpen(true);
      finishTimer = window.setTimeout(() => {
        if (!cancelled) dismiss();
      }, 900);
    };

    const portalTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (fontsDone) {
        openPortal();
      } else {
        fontsReadyPromise.then(() => {
          openPortal();
        });
      }
    }, 1180);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(portalTimer);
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
          animate={{ opacity: 1 }}
          exit={{
            opacity: 0,
            transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] },
          }}
          className={cn(
            'fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 select-none overflow-hidden',
            portalOpen && 'pointer-events-none'
          )}
        >
          {/* Feathered radial aperture SVG curtain: punches smoothly outward from center to expose live landing page */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <defs>
              <radialGradient id="pulseApertureFeather" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="black" />
                <stop offset="65%" stopColor="black" />
                <stop offset="100%" stopColor="white" />
              </radialGradient>
              <mask id="pulseApertureMask">
                <rect width="1000" height="1000" fill="white" />
                <g transform="translate(500, 500)">
                  <motion.circle
                    cx="0"
                    cy="0"
                    r="760"
                    fill="url(#pulseApertureFeather)"
                    initial={{ scale: 0 }}
                    animate={portalOpen ? { scale: 2.05 } : { scale: 0 }}
                    transition={{ duration: 0.88, ease: PORTAL_EASE }}
                  />
                </g>
              </mask>
            </defs>
            <rect
              width="1000"
              height="1000"
              fill="#0b0c0e"
              mask="url(#pulseApertureMask)"
            />
          </svg>

          {/* Subtle architectural 4-column structural grid lines */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: portalOpen ? 0 : 1 }}
            transition={{ duration: 0.32, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-0 mx-auto max-w-[1280px] grid grid-cols-4 px-6 sm:px-10"
          >
            <div className="border-x border-white/[0.04]" />
            <div className="border-r border-white/[0.04]" />
            <div className="border-r border-white/[0.04]" />
            <div className="border-r border-white/[0.04]" />
          </motion.div>

          {/* Center typographic anchor */}
          <div className="relative z-10 flex flex-col items-center">
            <motion.div
              aria-label="pulse intraday"
              animate={
                portalOpen
                  ? { scale: 2.05, opacity: 0, filter: 'blur(8px)' }
                  : { scale: 1, opacity: 1, filter: 'blur(0px)' }
              }
              transition={{
                duration: 0.78,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="flex items-baseline gap-[0.26em] font-brand text-[34px] sm:text-[54px] lg:text-[66px] font-semibold tracking-[-0.03em] text-white will-change-transform"
            >
              <motion.span
                animate={portalOpen ? { x: -34 } : { x: 0 }}
                transition={{ duration: 0.76, ease: PORTAL_EASE }}
                className="inline-flex items-baseline"
              >
                {leftReels.map((reel) => (
                  <LetterReel key={reel.key} reel={reel} locked={reelsActive} />
                ))}
              </motion.span>

              <motion.span
                animate={portalOpen ? { x: 34 } : { x: 0 }}
                transition={{ duration: 0.76, ease: PORTAL_EASE }}
                className="inline-flex items-baseline"
              >
                {rightReels.map((reel) => (
                  <LetterReel key={reel.key} reel={reel} locked={reelsActive} />
                ))}
              </motion.span>
            </motion.div>

            {/* Center-outward architectural baseline + calm subtitle */}
            <motion.div
              animate={{ opacity: portalOpen ? 0 : 1, y: portalOpen ? 6 : 0 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
              className="mt-4 sm:mt-5 w-full max-w-[260px] flex flex-col items-center gap-3"
            >
              <div className="w-full h-px bg-white/[0.1] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={reelsActive ? { scaleX: 1 } : { scaleX: 0 }}
                  transition={{ duration: 0.65, delay: 0.32, ease: REEL_EASE }}
                  className="h-full w-full origin-center bg-white/70"
                />
              </div>

              <motion.p
                initial={{ opacity: 0, y: 6 }}
                animate={reelsActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                transition={{ duration: 0.45, delay: 0.45, ease: REEL_EASE }}
                className="text-[11px] sm:text-xs font-medium tracking-[0.02em] text-white/55 text-center"
              >
                Indian equities journal &amp; NSE workspace
              </motion.p>
            </motion.div>
          </div>

          {!portalOpen && (
            <button
              type="button"
              onClick={dismiss}
              className="fixed bottom-6 right-6 z-20 min-h-[40px] px-4 py-2 text-xs font-medium text-white/55 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
            >
              Skip
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
