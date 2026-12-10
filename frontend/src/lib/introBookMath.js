export const INTRO_PAGES = [
  {
    id: 'why-pulse',
    step: 'Start',
    shortLabel: 'Cover',
    kicker: 'Pulse Intraday · Beginner NSE Guide',
  },
  {
    id: 'nse-data',
    step: '01 / 06',
    shortLabel: '01 Journal',
    kicker: 'Feature 01 · Trade Journal',
  },
  {
    id: 'feature-alerts',
    step: '02 / 06',
    shortLabel: '02 Alerts',
    kicker: 'Feature 02 · Price Alerts',
  },
  {
    id: 'ai-debate',
    step: '03 / 06',
    shortLabel: '03 AI Debate',
    kicker: 'Feature 03 · Multi-AI Debate',
  },
  {
    id: 'verdict',
    step: '04 / 06',
    shortLabel: '04 Verdict',
    kicker: 'Feature 04 · Clear Verdict',
  },
  {
    id: 'feature-compare',
    step: '05 / 06',
    shortLabel: '05 Compare',
    kicker: 'Feature 05 · Stock Compare',
  },
  {
    id: 'feature-risk',
    step: '06 / 06',
    shortLabel: '06 Risk',
    kicker: 'Feature 06 · Risk & Paper',
  },
  {
    id: 'enter-gate',
    step: 'Finish',
    shortLabel: 'Launch',
    kicker: 'Tour Complete · Ready to Start',
  },
];

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return clamp(value, 0, 1);
}

/**
 * Maps vertical container position inside the viewport to a normalized [0..1] scroll progress.
 */
export function computeScrollProgress(containerTopRelativeToStickyTop, containerHeight, stageHeight) {
  const scrollableSpan = containerHeight - stageHeight;
  if (!Number.isFinite(scrollableSpan) || scrollableSpan <= 1) return 0;
  return clamp01(-containerTopRelativeToStickyTop / scrollableSpan);
}

/**
 * Computes 3D perspective page-flip + horizontal slide transform values for every page.
 */
export function computePageTurnState(progress, totalPages = INTRO_PAGES.length, reducedMotion = false) {
  const safeTotal = Math.max(1, totalPages);
  const maxIndex = safeTotal - 1;
  const safeProgress = clamp01(progress);
  const floatIndex = safeProgress * maxIndex;
  const activeIndex = clamp(Math.round(floatIndex), 0, maxIndex);

  const pages = Array.from({ length: safeTotal }, (_, index) => {
    const offset = index - floatIndex;
    const absOffset = Math.abs(offset);
    const isVisible = absOffset <= 1.35;
    const translateXPercent = Number((offset * 86).toFixed(3));
    const rotateY = reducedMotion
      ? 0
      : Number(clamp(offset < 0 ? -offset * 34 : -offset * 24, -42, 48).toFixed(3));
    const scale = reducedMotion ? 1 : Number(clamp(1 - absOffset * 0.085, 0.84, 1).toFixed(4));
    const opacity = Number(clamp(1 - absOffset * (reducedMotion ? 0.92 : 0.62), 0, 1).toFixed(4));
    const zIndex = Math.round(40 - absOffset * 15);
    const transformOrigin = offset < 0 ? 'left center' : 'right center';
    const interactive = absOffset < 0.35;

    return {
      index,
      offset,
      translateXPercent,
      rotateY,
      scale,
      opacity,
      zIndex,
      transformOrigin,
      isVisible,
      interactive,
    };
  });

  return {
    progress: safeProgress,
    floatIndex,
    activeIndex,
    pages,
  };
}

/**
 * Calculates the exact document scrollY required to center a target page index.
 */
export function getScrollTopForPage(
  containerDocTopRelativeToSticky,
  containerHeight,
  stageHeight,
  targetIndex,
  totalPages = INTRO_PAGES.length,
) {
  const maxIndex = Math.max(1, totalPages - 1);
  const clampedIndex = clamp(targetIndex, 0, totalPages - 1);
  const span = Math.max(0, containerHeight - stageHeight);
  const ratio = totalPages > 1 ? clampedIndex / maxIndex : 0;
  return Math.max(0, Math.round(containerDocTopRelativeToSticky + span * ratio));
}
