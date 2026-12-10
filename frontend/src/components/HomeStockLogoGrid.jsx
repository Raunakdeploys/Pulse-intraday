import { useState } from 'react';
import { cn } from '@/lib/utils';

function StockSvgEmblem({ id, color, accent }) {
  switch (id) {
    case 'HDFCBANK':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <rect x="3" y="3" width="30" height="30" rx="5" fill="#ed232a" />
          <rect x="9" y="9" width="18" height="18" fill="#ffffff" />
          <rect x="13" y="13" width="10" height="10" fill="#004c8f" />
          <rect x="16.5" y="3" width="3" height="30" fill="#ffffff" fillOpacity="0.85" />
          <rect x="3" y="16.5" width="30" height="3" fill="#ffffff" fillOpacity="0.85" />
        </svg>
      );
    case 'ICICIBANK':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <circle cx="18" cy="18" r="15" fill="#b02a30" />
          <path d="M18 8c4.2 0 7 2.8 7 6.8 0 3.7-3.2 6.2-7 11.2-3.8-5-7-7.5-7-11.2C11 10.8 13.8 8 18 8z" fill="#f37e20" />
          <circle cx="18" cy="14" r="2.6" fill="#ffffff" />
        </svg>
      );
    case 'SBIN':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <circle cx="18" cy="18" r="15" fill="#00b5ef" />
          <circle cx="18" cy="16" r="4" fill="#ffffff" />
          <rect x="16.3" y="19" width="3.4" height="14" fill="#ffffff" />
        </svg>
      );
    case 'AXISBANK':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <path d="M18 5L30 29h-6.4L18 17.5 12.4 29H6L18 5z" fill="#97144d" />
          <path d="M15 24l6 0-3 5-3-5z" fill="#ed1164" />
        </svg>
      );
    case 'KOTAKBANK':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <rect x="3" y="6" width="30" height="24" rx="12" fill="#ed1c24" />
          <path d="M11.5 18c0-3.2 2.5-5 5-3.2 1.2.9 1.5 1.8 1.5 3.2s-.3 2.3-1.5 3.2c-2.5 1.8-5 0-5-3.2zm13 0c0 3.2-2.5 5-5 3.2-1.2-.9-1.5-1.8-1.5-3.2s.3-2.3 1.5-3.2c2.5-1.8 5 0 5 3.2z" fill="#ffffff" />
        </svg>
      );
    case 'COALINDIA':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <polygon points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5" fill="#0f766e" />
          <polygon points="18,9 25,13 25,23 18,27 11,23 11,13" fill="#ffffff" fillOpacity="0.92" />
          <circle cx="18" cy="18" r="3.5" fill="#0f766e" />
        </svg>
      );
    case 'RELIANCE':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <circle cx="18" cy="18" r="15" fill="#1d4ed8" />
          <path d="M18 7c5 3.5 8 7.6 8 11.5 0 4.5-3.6 8-8 8s-8-3.5-8-8C10 14.6 13 10.5 18 7z" fill="#f59e0b" />
          <circle cx="18" cy="19.5" r="3.2" fill="#ffffff" />
        </svg>
      );
    case 'TCS':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <rect x="4" y="4" width="28" height="28" rx="8" fill="#1e293b" />
          <path d="M10 14h16M18 14v12" stroke="#38bdf8" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="25" cy="23" r="2.5" fill="#f43f5e" />
        </svg>
      );
    case 'INFY':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <rect x="4" y="4" width="28" height="28" rx="8" fill="#007cc3" />
          <circle cx="18" cy="11" r="2.2" fill="#ffffff" />
          <path d="M18 16v11M12 21.5h12" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'BHARTIARTL':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <circle cx="18" cy="18" r="15" fill="#e40000" />
          <path d="M12.5 22.5c0-6 5-10 9.5-10 2.5 0 3.5 2 2.2 4.2-1.2 2-4.8 3.2-7.5 3.2 2.5 1.8 4.8 2.8 7 2.5" fill="none" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );
    case 'ITC':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <polygon points="18,4 32,29 4,29" fill="#0284c7" />
          <polygon points="18,13 24,25 12,25" fill="#ffffff" />
        </svg>
      );
    case 'LT':
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <circle cx="18" cy="18" r="15" fill="#facc15" />
          <path d="M12 10v15h10M18 11l6 7-6 7" fill="none" stroke="#1e3a8a" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
          <rect x="4" y="4" width="28" height="28" rx="8" fill={color} />
          <circle cx="13" cy="14" r="3" fill={accent} />
          <path d="M11 24l5-6 4 3 5-7" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

export const NSE_GRID_STOCKS = [
  { id: 'HDFCBANK', name: 'HDFC Bank', symbol: 'HDFCBANK', bg: 'bg-[#fef2f2]', color: '#ed232a', accent: '#ffffff' },
  { id: 'ICICIBANK', name: 'ICICI Bank', symbol: 'ICICIBANK', bg: 'bg-[#fff7ed]', color: '#b02a30', accent: '#f37e20' },
  { id: 'SBIN', name: 'State Bank', symbol: 'SBIN', bg: 'bg-[#f0f9ff]', color: '#00b5ef', accent: '#ffffff' },
  { id: 'AXISBANK', name: 'Axis Bank', symbol: 'AXISBANK', bg: 'bg-[#fdf2f8]', color: '#97144d', accent: '#ffffff' },
  { id: 'KOTAKBANK', name: 'Kotak Bank', symbol: 'KOTAKBANK', bg: 'bg-[#fef2f2]', color: '#ed1c24', accent: '#ffffff' },
  { id: 'COALINDIA', name: 'Coal India', symbol: 'COALINDIA', bg: 'bg-[#f0fdfa]', color: '#0f766e', accent: '#ffffff' },
  { id: 'RELIANCE', name: 'Reliance', symbol: 'RELIANCE', bg: 'bg-[#eff6ff]', color: '#1d4ed8', accent: '#f59e0b' },
  { id: 'TCS', name: 'TCS', symbol: 'TCS', bg: 'bg-[#f8fafc]', color: '#1e293b', accent: '#38bdf8' },
  { id: 'INFY', name: 'Infosys', symbol: 'INFY', bg: 'bg-[#eff6ff]', color: '#007cc3', accent: '#ffffff' },
  { id: 'BHARTIARTL', name: 'Bharti Airtel', symbol: 'BHARTIARTL', bg: 'bg-[#fef2f2]', color: '#e40000', accent: '#ffffff' },
  { id: 'ITC', name: 'ITC Ltd', symbol: 'ITC', bg: 'bg-[#f0f9ff]', color: '#0284c7', accent: '#ffffff' },
  { id: 'LT', name: 'Larsen & Toubro', symbol: 'LT', bg: 'bg-[#fefce8]', color: '#1e3a8a', accent: '#facc15' },
  { id: 'BAJFINANCE', name: 'Bajaj Finance', symbol: 'BAJFINANCE', bg: 'bg-[#eff6ff]', color: '#005baa', accent: '#38bdf8' },
  { id: 'WIPRO', name: 'Wipro', symbol: 'WIPRO', bg: 'bg-[#faf5ff]', color: '#6b21a8', accent: '#ec4899' },
  { id: 'SUNPHARMA', name: 'Sun Pharma', symbol: 'SUNPHARMA', bg: 'bg-[#fff7ed]', color: '#ea580c', accent: '#fde047' },
  { id: 'TITAN', name: 'Titan Co', symbol: 'TITAN', bg: 'bg-[#f0fdfa]', color: '#0f766e', accent: '#5eead4' },
  { id: 'MARUTI', name: 'Maruti Suzuki', symbol: 'MARUTI', bg: 'bg-[#eff6ff]', color: '#1d4ed8', accent: '#ef4444' },
  { id: 'HCLTECH', name: 'HCLTech', symbol: 'HCLTECH', bg: 'bg-[#eef2ff]', color: '#4338ca', accent: '#a5b4fc' },
  { id: 'HINDUNILVR', name: 'HUL', symbol: 'HINDUNILVR', bg: 'bg-[#eff6ff]', color: '#2563eb', accent: '#93c5fd' },
  { id: 'NTPC', name: 'NTPC Ltd', symbol: 'NTPC', bg: 'bg-[#fef2f2]', color: '#dc2626', accent: '#fde047' },
  { id: 'M&M', name: 'Mahindra', symbol: 'M&M', bg: 'bg-[#fef2f2]', color: '#b91c1c', accent: '#ffffff' },
  { id: 'ASIANPAINT', name: 'Asian Paints', symbol: 'ASIANPAINT', bg: 'bg-[#fff1f2]', color: '#e11d48', accent: '#fde047' },
  { id: 'ULTRACEMCO', name: 'UltraTech', symbol: 'ULTRACEMCO', bg: 'bg-[#fefce8]', color: '#ca8a04', accent: '#ffffff' },
  { id: 'ADANIPORTS', name: 'Adani Ports', symbol: 'ADANIPORTS', bg: 'bg-[#f5f3ff]', color: '#4f46e5', accent: '#38bdf8' },
];

// Deterministic sparse grid slots (48 cells across 12x4 or 8x5) surrounding the central card
const TOTAL_CELLS = 40;

export default function HomeStockLogoGrid({ onSelectSymbol, children }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  return (
    <div className="relative mx-auto w-full max-w-[1360px] overflow-hidden border-t border-black/[0.045]">
      {/* Architectural Hairline Square Grid Backdrop — silent at rest, single-cell SVG logo reveal on hover/focus */}
      <div
        className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {Array.from({ length: TOTAL_CELLS }, (_, idx) => {
          const item = NSE_GRID_STOCKS[idx % NSE_GRID_STOCKS.length];
          const isHovered = hoveredIdx === idx;
          return (
            <button
              key={`${idx}-${item.id}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              onClick={() => onSelectSymbol?.(item.symbol)}
              aria-label={`Inspect ${item.name} (${item.symbol})`}
              className={cn(
                'relative aspect-square border-r border-b border-black/[0.045] flex flex-col items-center justify-center p-2 transition-colors duration-200 cursor-pointer focus:outline-none',
                isHovered ? item.bg : 'bg-white'
              )}
            >
              <div
                className={cn(
                  'flex flex-col items-center justify-center gap-1.5 transition-all duration-200 pointer-events-none select-none',
                  isHovered ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
                )}
              >
                <StockSvgEmblem id={item.id} color={item.color} accent={item.accent} />
                <span className="text-[11px] font-semibold tracking-tight text-[#1d1d1f] leading-none text-center">
                  {item.name}
                </span>
                <span className="text-[9px] font-medium tracking-wide text-[#6e6e73] uppercase leading-none">
                  {item.symbol}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Centered Rounded Preview Card Floating Cleanly Above Grid Center */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 py-6">
        <div className="pointer-events-auto w-full max-w-[380px] sm:max-w-[410px]">
          {children}
        </div>
      </div>

      {/* Subtle bottom fade into clean white section */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-white via-white/75 to-transparent"
      />
    </div>
  );
}
