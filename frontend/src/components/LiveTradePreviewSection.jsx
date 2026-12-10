import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import './LiveTradePreviewSection.css';

function BrandMark({ id, className = 'w-full h-full' }) {
  switch (id) {
    case 'RELIANCE':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#0B1F3A" />
          <path
            d="M16 5.5c4 3.2 6.2 6.4 6.2 9.8 0 3.4-2.6 6.2-6.2 6.2s-6.2-2.8-6.2-6.2c0-3.4 2.2-6.6 6.2-9.8Z"
            fill="#C89B3C"
          />
          <path d="M10 23.6h12l-1.8 3.2h-8.4L10 23.6Z" fill="#E3C16E" />
        </svg>
      );
    case 'TCS':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#121212" />
          <path
            d="M7 10.5h18M16 10.5v12M9.2 16.8c2.3-1.9 4.5-2.7 6.8-2.7s4.5.8 6.8 2.7"
            stroke="#FFFFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      );
    case 'INFY':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#007CC3" />
          <circle cx="10.8" cy="8.8" r="1.9" fill="#FFFFFF" />
          <circle cx="15.8" cy="7.3" r="1.6" fill="#E6D5EE" />
          <circle cx="20.8" cy="8.8" r="1.4" fill="#D5B8E8" />
          <path
            d="M10.8 13v11.5M15.6 24.5v-7.2c0-2.2 1.3-3.6 3.3-3.6 1.9 0 3.1 1.3 3.1 3.5v7.3"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );
    case 'HDFC':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#ED232A" />
          <rect x="13.5" y="0" width="5" height="32" fill="#FFFFFF" />
          <rect x="0" y="13.5" width="32" height="5" fill="#FFFFFF" />
          <rect x="6.5" y="6.5" width="19" height="19" fill="#FFFFFF" />
          <rect x="9.5" y="9.5" width="13" height="13" fill="#004C8F" />
        </svg>
      );
    case 'ICICI':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#F37E20" />
          <path
            d="M20.2 8.4c-5.2 2-9 7.2-9 12.8 0 1.6.5 3.1 1.3 4.2 3.2-1.1 5.9-3.9 7-7.8.8-3 1-6.1.7-9.2Z"
            fill="#B02A30"
          />
          <circle cx="20.4" cy="6.6" r="2.3" fill="#FFFFFF" />
        </svg>
      );
    case 'SBIN':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#0095D9" />
          <circle cx="16" cy="14.5" r="4.2" fill="#FFFFFF" />
          <rect x="14.2" y="17.5" width="3.6" height="14.5" fill="#FFFFFF" />
        </svg>
      );
    case 'ITC':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#0E2C69" />
          <path
            d="M16 6.5 25.5 23.5h-19L16 6.5Z"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M16 12.5v7.5" stroke="#93C5FD" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );
    case 'LT':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#004F8A" />
          <path
            d="M9.5 8.5v15h8.2M15.8 8.5h8.4M20 8.5v15"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );
    case 'WIPRO':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#0F2D6B" />
          <circle cx="16" cy="6.6" r="2.4" fill="#00AEEF" />
          <circle cx="24" cy="11.2" r="2.4" fill="#8DC63F" />
          <circle cx="24" cy="20.8" r="2.4" fill="#F7941D" />
          <circle cx="16" cy="25.4" r="2.4" fill="#EC008C" />
          <circle cx="8" cy="20.8" r="2.4" fill="#A855F7" />
          <circle cx="8" cy="11.2" r="2.4" fill="#38BDF8" />
          <circle cx="16" cy="16" r="3.2" fill="#FFFFFF" />
        </svg>
      );
    case 'AXIS':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#9A1447" />
          <path d="M16 6.5 25 24.5h-5.2L16 16.2l-3.8 8.3H7l9-18Z" fill="#FFFFFF" />
        </svg>
      );
    case 'MARUTI':
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#2D3394" />
          <path
            d="M22.5 8.5 10.5 13.6l10.6 4.8L9.5 23.5"
            stroke="#FFFFFF"
            strokeWidth="3"
            strokeLinecap="square"
            strokeLinejoin="miter"
            fill="none"
          />
          <circle cx="24.2" cy="23.5" r="2.1" fill="#E31837" />
        </svg>
      );
    case 'BHARTI':
    default:
      return (
        <svg viewBox="0 0 32 32" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect x="0" y="0" width="32" height="32" fill="#D40000" />
          <path
            d="M20.8 13.2c-1.2-2.2-3.8-3.2-6.4-2.4-3 .9-4.9 3.8-4.5 7 .3 3.1 3 5.4 6.1 5.4 2.6 0 4.8-1.6 5.3-4v4"
            stroke="#FFFFFF"
            strokeWidth="2.7"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      );
  }
}

const NSE_STOCKS = [
  {
    id: 'RELIANCE',
    symbol: 'RELIANCE',
    company: 'Reliance Industries Ltd.',
    kicker: 'Intraday · NSE · Large Cap',
    bg: '#FBF7EE',
    border: '#EDE0C4',
    todayPct: '+0.55%',
    returns: { '1D': '+0.55%', '1W': '+3.18%', '1M': '+7.84%', '3M': '+16.32%', '1Y': '+28.40%', All: '+44.75%' },
  },
  {
    id: 'TCS',
    symbol: 'TCS',
    company: 'Tata Consultancy Services',
    kicker: 'Intraday · NSE · IT Services',
    bg: '#F4F5F7',
    border: '#E1E4E8',
    todayPct: '+0.82%',
    returns: { '1D': '+0.82%', '1W': '+2.64%', '1M': '+6.12%', '3M': '+12.48%', '1Y': '+21.90%', All: '+39.10%' },
  },
  {
    id: 'INFY',
    symbol: 'INFY',
    company: 'Infosys Ltd.',
    kicker: 'Intraday · NSE · IT Services',
    bg: '#EFF7FC',
    border: '#D5E9F6',
    todayPct: '+1.14%',
    returns: { '1D': '+1.14%', '1W': '+4.05%', '1M': '+9.18%', '3M': '+18.74%', '1Y': '+31.20%', All: '+52.30%' },
  },
  {
    id: 'HDFC',
    symbol: 'HDFCBANK',
    company: 'HDFC Bank Ltd.',
    kicker: 'Intraday · NSE · Banking',
    bg: '#EFF4FB',
    border: '#D7E2F3',
    todayPct: '+0.64%',
    returns: { '1D': '+0.64%', '1W': '+2.35%', '1M': '+5.90%', '3M': '+14.15%', '1Y': '+22.60%', All: '+36.85%' },
  },
  {
    id: 'ICICI',
    symbol: 'ICICIBANK',
    company: 'ICICI Bank Ltd.',
    kicker: 'Intraday · NSE · Banking',
    bg: '#FDF4EC',
    border: '#F5DFCA',
    todayPct: '+0.91%',
    returns: { '1D': '+0.91%', '1W': '+3.72%', '1M': '+8.40%', '3M': '+17.65%', '1Y': '+29.80%', All: '+48.90%' },
  },
  {
    id: 'SBIN',
    symbol: 'SBIN',
    company: 'State Bank of India',
    kicker: 'Intraday · NSE · PSU Bank',
    bg: '#EDF7FC',
    border: '#D0E9F6',
    todayPct: '+1.08%',
    returns: { '1D': '+1.08%', '1W': '+4.45%', '1M': '+10.20%', '3M': '+21.14%', '1Y': '+34.50%', All: '+61.20%' },
  },
  {
    id: 'ITC',
    symbol: 'ITC',
    company: 'ITC Limited',
    kicker: 'Intraday · NSE · FMCG',
    bg: '#EFF2F8',
    border: '#D9DFEE',
    todayPct: '+0.42%',
    returns: { '1D': '+0.42%', '1W': '+1.85%', '1M': '+4.70%', '3M': '+11.30%', '1Y': '+19.45%', All: '+42.60%' },
  },
  {
    id: 'LT',
    symbol: 'LT',
    company: 'Larsen & Toubro Ltd.',
    kicker: 'Intraday · NSE · Engineering',
    bg: '#EFF4F9',
    border: '#D6E2EE',
    todayPct: '+0.76%',
    returns: { '1D': '+0.76%', '1W': '+3.10%', '1M': '+7.25%', '3M': '+15.88%', '1Y': '+27.30%', All: '+49.40%' },
  },
  {
    id: 'WIPRO',
    symbol: 'WIPRO',
    company: 'Wipro Limited',
    kicker: 'Intraday · NSE · IT Services',
    bg: '#F4F6FA',
    border: '#DFE4EE',
    todayPct: '+0.95%',
    returns: { '1D': '+0.95%', '1W': '+3.40%', '1M': '+6.85%', '3M': '+13.92%', '1Y': '+24.15%', All: '+35.70%' },
  },
  {
    id: 'AXIS',
    symbol: 'AXISBANK',
    company: 'Axis Bank Ltd.',
    kicker: 'Intraday · NSE · Banking',
    bg: '#FBF0F4',
    border: '#EED4DE',
    todayPct: '+0.71%',
    returns: { '1D': '+0.71%', '1W': '+2.95%', '1M': '+7.10%', '3M': '+15.42%', '1Y': '+25.90%', All: '+43.15%' },
  },
  {
    id: 'MARUTI',
    symbol: 'MARUTI',
    company: 'Maruti Suzuki India Ltd.',
    kicker: 'Intraday · NSE · Auto',
    bg: '#F0F2F9',
    border: '#D9DEF0',
    todayPct: '+0.88%',
    returns: { '1D': '+0.88%', '1W': '+3.25%', '1M': '+8.05%', '3M': '+16.95%', '1Y': '+29.10%', All: '+47.80%' },
  },
  {
    id: 'BHARTI',
    symbol: 'BHARTIARTL',
    company: 'Bharti Airtel Ltd.',
    kicker: 'Intraday · NSE · Telecom',
    bg: '#FDF1F1',
    border: '#F4D7D7',
    todayPct: '+1.22%',
    returns: { '1D': '+1.22%', '1W': '+4.60%', '1M': '+10.85%', '3M': '+22.40%', '1Y': '+38.75%', All: '+64.50%' },
  },
];

const CHART_CURVES = {
  '1D': {
    id: '1D',
    label: '1D',
    pathD:
      'M 6 82 C 26 80, 40 70, 62 72 C 84 74, 102 60, 124 63 C 146 66, 164 52, 188 55 C 212 58, 232 42, 256 44 C 278 46, 298 36, 318 32',
    areaD:
      'M 6 82 C 26 80, 40 70, 62 72 C 84 74, 102 60, 124 63 C 146 66, 164 52, 188 55 C 212 58, 232 42, 256 44 C 278 46, 298 36, 318 32 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 32,
  },
  '1W': {
    id: '1W',
    label: '1W',
    pathD:
      'M 6 84 C 28 82, 46 72, 68 75 C 90 78, 108 58, 132 54 C 156 50, 174 62, 196 50 C 218 39, 238 44, 262 34 C 284 25, 304 28, 318 22',
    areaD:
      'M 6 84 C 28 82, 46 72, 68 75 C 90 78, 108 58, 132 54 C 156 50, 174 62, 196 50 C 218 39, 238 44, 262 34 C 284 25, 304 28, 318 22 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 22,
  },
  '1M': {
    id: '1M',
    label: '1M',
    pathD:
      'M 6 86 C 28 79, 46 83, 68 71 C 90 60, 108 66, 132 56 C 154 47, 174 51, 196 39 C 218 29, 238 36, 262 26 C 284 17, 304 21, 318 15',
    areaD:
      'M 6 86 C 28 79, 46 83, 68 71 C 90 60, 108 66, 132 56 C 154 47, 174 51, 196 39 C 218 29, 238 36, 262 26 C 284 17, 304 21, 318 15 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 15,
  },
  '3M': {
    id: '3M',
    label: '3M',
    pathD:
      'M 6 88 C 26 83, 42 86, 62 74 C 82 62, 100 69, 122 57 C 144 46, 162 54, 184 42 C 206 30, 226 37, 248 27 C 270 18, 294 21, 318 11',
    areaD:
      'M 6 88 C 26 83, 42 86, 62 74 C 82 62, 100 69, 122 57 C 144 46, 162 54, 184 42 C 206 30, 226 37, 248 27 C 270 18, 294 21, 318 11 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 11,
  },
  '1Y': {
    id: '1Y',
    label: '1Y',
    pathD:
      'M 6 90 C 28 85, 50 73, 72 76 C 94 79, 114 60, 138 56 C 162 52, 182 36, 206 39 C 230 42, 248 25, 272 23 C 292 21, 308 12, 318 9',
    areaD:
      'M 6 90 C 28 85, 50 73, 72 76 C 94 79, 114 60, 138 56 C 162 52, 182 36, 206 39 C 230 42, 248 25, 272 23 C 292 21, 308 12, 318 9 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 9,
  },
  All: {
    id: 'All',
    label: 'All',
    pathD:
      'M 6 91 C 30 86, 52 77, 76 68 C 98 60, 116 66, 140 53 C 164 40, 184 46, 208 33 C 232 21, 254 29, 278 18 C 296 10, 310 11, 318 7',
    areaD:
      'M 6 91 C 30 86, 52 77, 76 68 C 98 60, 116 66, 140 53 C 164 40, 184 46, 208 33 C 232 21, 254 29, 278 18 C 296 10, 310 11, 318 7 L 318 96 L 6 96 Z',
    endX: 318,
    endY: 7,
  },
};

const RANGE_IDS = ['1D', '1W', '1M', '3M', '1Y', 'All'];
const FADE_OUT_MS = 350;
const TOUCH_HOLD_MS = 750;

function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function buildGridGeometry(sectionEl, cardEl) {
  const sRect = sectionEl.getBoundingClientRect();
  const width = sRect.width;
  const height = sRect.height;
  if (width <= 0 || height <= 0) {
    return { originX: 0, cellSize: 66, cells: new Map() };
  }

  const isMobile = width < 640;
  const cellSize = isMobile ? 52 : 66;
  const centerX = width / 2;
  const originX = centerX - Math.floor(centerX / cellSize) * cellSize - cellSize / 2;

  let cardBox = null;
  if (cardEl) {
    const r = cardEl.getBoundingClientRect();
    cardBox = {
      left: r.left - sRect.left,
      right: r.right - sRect.left,
      top: r.top - sRect.top,
      bottom: r.bottom - sRect.top,
    };
  }

  const minCol = Math.floor(-originX / cellSize);
  const maxCol = Math.ceil((width - originX) / cellSize) - 1;
  const maxRow = Math.floor(height / cellSize) - 1;
  const cells = new Map();

  for (let row = 0; row <= maxRow; row += 1) {
    const top = row * cellSize;
    const bottom = top + cellSize;
    if (top < 0 || bottom > height) continue;

    for (let col = minCol; col <= maxCol; col += 1) {
      const left = originX + col * cellSize;
      const right = left + cellSize;
      if (left < 0 || right > width) continue;

      const cellBox = { left, top, right, bottom };
      if (cardBox && rectsOverlap(cellBox, cardBox)) continue;

      const key = `${col}:${row}`;
      cells.set(key, {
        key,
        col,
        row,
        left: Math.round(left) + 1,
        top: Math.round(top) + 1,
      });
    }
  }

  return { originX, cellSize, cells };
}

export default function LiveTradePreviewSection({ reducedMotion = false }) {
  const sectionRef = useRef(null);
  const headingRef = useRef(null);
  const cardRef = useRef(null);

  const [hasRevealed, setHasRevealed] = useState(reducedMotion);
  const [tilesReady, setTilesReady] = useState(reducedMotion);
  const [isOnScreen, setIsOnScreen] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [selectedRangeId, setSelectedRangeId] = useState('3M');
  const [drawIteration, setDrawIteration] = useState(0);
  const [gridGeometry, setGridGeometry] = useState({
    originX: 0,
    cellSize: 66,
    cells: new Map(),
  });
  const [hoverTiles, setHoverTiles] = useState([]);

  const hoveredKeyRef = useRef(null);
  const stockIndexRef = useRef(0);
  const tileSeqRef = useRef(1);
  const timersRef = useRef(new Map());

  const clearCellTimers = useCallback((tileId) => {
    const entry = timersRef.current.get(tileId);
    if (!entry) return;
    if (entry.enter) window.clearTimeout(entry.enter);
    if (entry.hold) window.clearTimeout(entry.hold);
    if (entry.remove) window.clearTimeout(entry.remove);
    timersRef.current.delete(tileId);
  }, []);

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((entry) => {
      if (entry.enter) window.clearTimeout(entry.enter);
      if (entry.hold) window.clearTimeout(entry.hold);
      if (entry.remove) window.clearTimeout(entry.remove);
    });
    timersRef.current.clear();
  }, []);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl) return undefined;

    const measure = () => {
      setGridGeometry(buildGridGeometry(sectionEl, cardRef.current));
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(sectionEl);
    if (cardRef.current) ro?.observe(cardRef.current);
    window.addEventListener('resize', measure, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl || typeof IntersectionObserver === 'undefined') {
      setHasRevealed(true);
      setTilesReady(true);
      setIsOnScreen(true);
      return undefined;
    }

    const revealObs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setHasRevealed(true);
          revealObs.disconnect();
        }
      },
      { threshold: 0.12 },
    );

    const activeObs = new IntersectionObserver(
      (entries) => {
        setIsOnScreen(entries.some((e) => e.isIntersecting));
      },
      { threshold: 0.04 },
    );

    revealObs.observe(sectionEl);
    activeObs.observe(sectionEl);

    return () => {
      revealObs.disconnect();
      activeObs.disconnect();
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setHasRevealed(true);
      setTilesReady(true);
      return undefined;
    }
    if (!hasRevealed) return undefined;
    const timer = window.setTimeout(() => setTilesReady(true), 200);
    return () => window.clearTimeout(timer);
  }, [hasRevealed, reducedMotion]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    setTabVisible(document.visibilityState !== 'hidden');
    const handleVisibility = () => {
      setTabVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const fadeOutTileById = useCallback(
    (tileId) => {
      clearCellTimers(tileId);
      setHoverTiles((prev) =>
        prev.map((t) => (t.id === tileId ? { ...t, visible: false } : t)),
      );
      if (reducedMotion) {
        setHoverTiles((prev) => prev.filter((t) => t.id !== tileId));
        return;
      }
      const removeTimer = window.setTimeout(() => {
        timersRef.current.delete(tileId);
        setHoverTiles((prev) => prev.filter((t) => t.id !== tileId));
      }, FADE_OUT_MS);
      timersRef.current.set(tileId, { remove: removeTimer });
    },
    [clearCellTimers, reducedMotion],
  );

  const fadeOutAllVisibleExcept = useCallback(
    (keepKey) => {
      setHoverTiles((prev) => {
        let hasChanges = false;
        const next = [];
        prev.forEach((tile) => {
          if (tile.cellKey === keepKey) {
            next.push(tile);
            return;
          }
          if (tile.visible) {
            hasChanges = true;
            clearCellTimers(tile.id);
            if (!reducedMotion) {
              const removeTimer = window.setTimeout(() => {
                timersRef.current.delete(tile.id);
                setHoverTiles((cur) => cur.filter((item) => item.id !== tile.id));
              }, FADE_OUT_MS);
              timersRef.current.set(tile.id, { remove: removeTimer });
              next.push({ ...tile, visible: false });
            }
          } else {
            next.push(tile);
          }
        });
        return hasChanges ? next : prev;
      });
    },
    [clearCellTimers, reducedMotion],
  );

  const getNextStock = useCallback(() => {
    const idx = stockIndexRef.current % NSE_STOCKS.length;
    stockIndexRef.current += 1;
    return NSE_STOCKS[idx];
  }, []);

  const showTileInCell = useCallback(
    (cell, autoFadeOutAfterTap = false) => {
      const tileId = `hover-tile-${tileSeqRef.current++}`;
      const stock = getNextStock();

      setHoverTiles((prev) => {
        const filtered = prev.filter((t) => {
          if (t.cellKey === cell.key) {
            clearCellTimers(t.id);
            return false;
          }
          return true;
        });
        return [
          ...filtered,
          {
            id: tileId,
            cellKey: cell.key,
            left: cell.left,
            top: cell.top,
            stock,
            visible: reducedMotion,
          },
        ];
      });

      const timers = {};
      if (!reducedMotion) {
        timers.enter = window.setTimeout(() => {
          setHoverTiles((cur) =>
            cur.map((t) => (t.id === tileId ? { ...t, visible: true } : t)),
          );
        }, 16);
      }
      if (autoFadeOutAfterTap) {
        timers.hold = window.setTimeout(() => {
          fadeOutTileById(tileId);
        }, TOUCH_HOLD_MS);
      }
      timersRef.current.set(tileId, timers);
    },
    [clearCellTimers, fadeOutTileById, getNextStock, reducedMotion],
  );

  const resolveCellAtPointer = useCallback(
    (clientX, clientY) => {
      const sectionEl = sectionRef.current;
      if (!sectionEl) return null;
      const rect = sectionEl.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const col = Math.floor((x - gridGeometry.originX) / gridGeometry.cellSize);
      const row = Math.floor(y / gridGeometry.cellSize);
      const key = `${col}:${row}`;
      return gridGeometry.cells.get(key) || null;
    },
    [gridGeometry.cellSize, gridGeometry.cells, gridGeometry.originX],
  );

  const handlePointerMove = useCallback(
    (event) => {
      if (event.pointerType === 'touch') return;
      const cell = resolveCellAtPointer(event.clientX, event.clientY);
      const nextKey = cell ? cell.key : null;
      if (nextKey === hoveredKeyRef.current) return;

      hoveredKeyRef.current = nextKey;
      fadeOutAllVisibleExcept(nextKey);
      if (cell) {
        showTileInCell(cell, false);
      }
    },
    [fadeOutAllVisibleExcept, resolveCellAtPointer, showTileInCell],
  );

  const handlePointerLeave = useCallback(() => {
    hoveredKeyRef.current = null;
    fadeOutAllVisibleExcept(null);
  }, [fadeOutAllVisibleExcept]);

  const handlePointerDown = useCallback(
    (event) => {
      if (event.pointerType !== 'touch') return;
      const cell = resolveCellAtPointer(event.clientX, event.clientY);
      if (!cell) return;
      hoveredKeyRef.current = null;
      fadeOutAllVisibleExcept(cell.key);
      showTileInCell(cell, true);
    },
    [fadeOutAllVisibleExcept, resolveCellAtPointer, showTileInCell],
  );

  const activeStock = NSE_STOCKS[0];
  const activeCurve = CHART_CURVES[selectedRangeId] || CHART_CURVES['3M'];
  const activeReturnPct = activeStock.returns[activeCurve.id] || activeStock.returns['3M'];

  const handleSelectRange = (rangeId) => {
    if (rangeId === selectedRangeId) return;
    setSelectedRangeId(rangeId);
    setDrawIteration((n) => n + 1);
  };

  const chartDrawn = reducedMotion || hasRevealed;
  const pulseActive = !reducedMotion && isOnScreen && tabVisible && hasRevealed;

  return (
    <section
      ref={sectionRef}
      aria-labelledby="ltp-section-heading"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      className="ltp-section border-t border-[#E5E7EB]/80 py-14 sm:py-16 lg:py-20 md:min-h-[82vh] flex flex-col items-center justify-center"
      style={{ '--ltp-grid-ox': `${gridGeometry.originX}px` }}
    >
      {/* Decorative 1px square grid + hover-only edge-to-edge NSE stock tiles */}
      <div
        aria-hidden="true"
        className={`ltp-grid-mask ${tilesReady ? 'ltp-grid-mask--active' : ''}`}
      >
        <div className="ltp-grid-lines" />
        {hoverTiles.map((tile) => (
          <div
            key={tile.id}
            className={`ltp-tile ${tile.visible ? 'ltp-tile--visible' : ''} ${reducedMotion ? 'ltp-tile--reduced' : ''}`}
            style={{
              left: `${tile.left}px`,
              top: `${tile.top}px`,
            }}
          >
            <BrandMark id={tile.stock.id} className="ltp-tile-artwork" />
          </div>
        ))}
      </div>

      {/* Foreground heading + compact focus card + disclaimer */}
      <div className="relative z-10 w-full max-w-[1180px] mx-auto px-3 sm:px-6 flex flex-col items-center pointer-events-none">
        <div
          ref={headingRef}
          className={`ltp-reveal ${hasRevealed ? 'ltp-reveal--visible' : ''} text-center max-w-lg mb-5 sm:mb-7`}
        >
          <h2
            id="ltp-section-heading"
            className="font-brand text-balance text-[clamp(1.45rem,2.9vw,2.15rem)] font-bold tracking-[-0.025em] leading-[1.12] text-[#1D1D1F]"
          >
            See your trades the way pros do
          </h2>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#6E6E73]">
            Track paper P&amp;L, spot patterns, and check every idea with AI before risking real money.
          </p>
        </div>

        {/* Central focus card */}
        <article
          ref={cardRef}
          aria-label={`Sample ${activeStock.symbol} paper trade performance card`}
          className={`ltp-reveal ${hasRevealed ? 'ltp-reveal--visible' : ''} pointer-events-auto relative w-full max-w-[336px] sm:max-w-[356px] rounded-[24px] bg-white border border-[#E5E7EB] p-4 sm:p-5 shadow-[0_16px_40px_-14px_rgba(15,23,42,0.09),0_4px_10px_-2px_rgba(15,23,42,0.04)]`}
        >
          <div className="ltp-card-top-fade" aria-hidden="true" />

          <div className="relative z-10">
            <p className="text-[11px] font-medium text-[#6E6E73] tracking-tight">
              {activeStock.kicker}
            </p>

            <div className="mt-2 flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className="w-8 h-8 rounded-lg overflow-hidden flex items-center justify-center shrink-0"
                style={{ backgroundColor: activeStock.bg, border: `1px solid ${activeStock.border}` }}
              >
                <BrandMark id={activeStock.id} className="w-full h-full" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold tracking-[-0.015em] text-[#1D1D1F] leading-tight">
                  {activeStock.symbol}
                </h3>
                <p className="text-[11px] text-[#6E6E73]">{activeStock.company}</p>
              </div>
            </div>

            <div className="mt-3.5 tabular-nums">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-[1.6rem] sm:text-[1.85rem] font-bold tracking-[-0.03em] leading-none text-[#00B386]">
                  {activeReturnPct}
                </span>
                <span className="text-[11px] font-medium text-[#6E6E73]">
                  Paper P&amp;L ({activeCurve.label})
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-xs font-semibold text-[#00B386]">
                  {activeStock.todayPct}
                </span>
                <span className="text-[11px] text-[#86868B]">Today</span>
              </div>
            </div>

            {/* Inline SVG chart with fixed height to avoid layout shift */}
            <div className="mt-3 h-[96px] w-full">
              <svg
                key={`${activeStock.id}-${activeCurve.id}-${drawIteration}`}
                viewBox="0 0 326 102"
                className="w-full h-full overflow-visible"
                role="img"
                aria-label={`Sample ${activeStock.symbol} paper return curve over ${activeCurve.label}: ${activeReturnPct}`}
              >
                <defs>
                  <linearGradient id="ltp-green-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00B386" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#00B386" stopOpacity="0" />
                  </linearGradient>
                </defs>

                <line
                  x1="6"
                  y1="92"
                  x2="320"
                  y2="92"
                  stroke="#EEF0F3"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />

                <path
                  d={activeCurve.areaD}
                  fill="url(#ltp-green-area)"
                  className={
                    reducedMotion
                      ? 'ltp-chart-area ltp-chart-area--static'
                      : chartDrawn
                        ? 'ltp-chart-area ltp-chart-area--drawn'
                        : 'ltp-chart-area'
                  }
                />

                <path
                  d={activeCurve.pathD}
                  pathLength="1000"
                  fill="none"
                  stroke="#00B386"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={
                    reducedMotion
                      ? 'ltp-chart-line ltp-chart-line--static'
                      : chartDrawn
                        ? 'ltp-chart-line ltp-chart-line--drawn'
                        : 'ltp-chart-line'
                  }
                />

                <circle
                  cx={activeCurve.endX}
                  cy={activeCurve.endY}
                  r="7"
                  fill="#00B386"
                  className={
                    reducedMotion
                      ? 'ltp-dot-halo ltp-dot-halo--paused'
                      : pulseActive
                        ? 'ltp-dot-halo ltp-dot-halo--pulsing'
                        : 'ltp-dot-halo ltp-dot-halo--paused'
                  }
                />
                <circle
                  cx={activeCurve.endX}
                  cy={activeCurve.endY}
                  r="3.5"
                  fill="#00B386"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  className={
                    reducedMotion
                      ? 'ltp-dot-core ltp-dot-core--static'
                      : chartDrawn
                        ? 'ltp-dot-core ltp-dot-core--drawn'
                        : 'ltp-dot-core'
                  }
                />
              </svg>
            </div>

            {/* Time-range selector */}
            <div
              role="group"
              aria-label="Chart time range"
              className="mt-1.5 flex items-center justify-between gap-1"
            >
              {RANGE_IDS.map((id) => {
                const selected = id === activeCurve.id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectRange(id)}
                    className={`h-7 flex-1 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 ${
                      selected
                        ? 'border border-[#1D1D1F] text-[#1D1D1F] bg-[#F5F5F7]'
                        : 'border border-transparent text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]/70'
                    }`}
                  >
                    {id}
                  </button>
                );
              })}
            </div>

            {/* Primary workspace action links */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Link
                to="/workspace/journal"
                onClick={() => window.scrollTo({ top: 0, behavior: 'auto' })}
                className="h-9 px-2.5 rounded-xl border border-[#D1D5DB] bg-white text-[#1D1D1F] text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 hover:bg-[#F5F5F7] hover:border-[#9CA3AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
              >
                Log paper trade
              </Link>
              <Link
                to="/workspace/analyzer"
                onClick={() => window.scrollTo({ top: 0, behavior: 'auto' })}
                className="h-9 px-2.5 rounded-xl border border-[#D1D5DB] bg-white text-[#1D1D1F] text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 hover:bg-[#F5F5F7] hover:border-[#9CA3AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
              >
                Check with AI
              </Link>
            </div>
          </div>
        </article>

        <p className="mt-3.5 text-center text-[11px] text-[#86868B] max-w-md px-2">
          Sample data for illustration. Educational paper trading only, not a broker.
        </p>
      </div>
    </section>
  );
}
