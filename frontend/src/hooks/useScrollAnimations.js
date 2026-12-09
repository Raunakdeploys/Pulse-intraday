import { useEffect, useRef, useState } from 'react';

export function useInViewReveal({
  threshold = 0.14,
  rootMargin = '0px 0px -6% 0px',
  reducedMotion = false,
} = {}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(Boolean(reducedMotion));

  useEffect(() => {
    if (reducedMotion) {
      setVisible(true);
      return undefined;
    }

    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight * 0.92) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold, rootMargin }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold, rootMargin, reducedMotion]);

  return [ref, visible];
}

export function useScrollSectionProgress({
  min = 0.04,
  max = 1,
  reducedMotion = false,
} = {}) {
  const ref = useRef(null);
  const [progress, setProgress] = useState(reducedMotion ? 0.5 : min);

  useEffect(() => {
    if (reducedMotion) {
      setProgress(0.5);
      return undefined;
    }

    let rafId = null;
    const measure = () => {
      rafId = null;
      const el = ref.current;
      if (!el) return;
      const vh = window.innerHeight || 800;
      const rect = el.getBoundingClientRect();
      const raw = (vh * 0.82 - rect.top) / Math.max(240, vh * 0.78);
      const clamped = Math.min(max, Math.max(min, raw));
      setProgress((prev) => (Math.abs(prev - clamped) < 0.004 ? prev : clamped));
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(measure);
      }
    };

    measure();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [min, max, reducedMotion]);

  return [ref, progress];
}

export function useAnimatedNumber(
  target,
  { duration = 520, active = true, reducedMotion = false } = {}
) {
  const numericTarget = Number(target) || 0;
  const [displayValue, setDisplayValue] = useState(numericTarget);
  const currentRef = useRef(numericTarget);

  useEffect(() => {
    if (!active) return undefined;
    if (reducedMotion || typeof window === 'undefined') {
      currentRef.current = numericTarget;
      setDisplayValue(numericTarget);
      return undefined;
    }

    const startVal = currentRef.current;
    const diff = numericTarget - startVal;
    if (Math.abs(diff) < 0.5) {
      currentRef.current = numericTarget;
      setDisplayValue(Math.round(numericTarget));
      return undefined;
    }

    let rafId = null;
    const startTime = performance.now();

    const tick = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + diff * eased;
      currentRef.current = next;
      setDisplayValue(Math.round(next));

      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = numericTarget;
        setDisplayValue(Math.round(numericTarget));
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [numericTarget, duration, active, reducedMotion]);

  return displayValue;
}
