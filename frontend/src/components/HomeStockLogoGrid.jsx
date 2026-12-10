import { useState } from 'react';
import { cn } from '@/lib/utils';

export const NSE_GRID_STOCKS = [
  { id: 'HDFCBANK', name: 'HDFC Bank', symbol: 'HDFCBANK', logo: '/logos/hdfcbank.svg', bg: 'bg-[#eff6ff]' },
  { id: 'ICICIBANK', name: 'ICICI Bank', symbol: 'ICICIBANK', logo: '/logos/icicibank.svg', bg: 'bg-[#fff7ed]' },
  { id: 'SBIN', name: 'SBI', symbol: 'SBIN', logo: '/logos/sbin.svg', bg: 'bg-[#eef2ff]' },
  { id: 'AXISBANK', name: 'Axis Bank', symbol: 'AXISBANK', logo: '/logos/axisbank.svg', bg: 'bg-[#fdf2f8]' },
  { id: 'KOTAKBANK', name: 'Kotak Bank', symbol: 'KOTAKBANK', logo: '/logos/kotakbank.svg', bg: 'bg-[#fef2f2]' },
  { id: 'COALINDIA', name: 'Coal India', symbol: 'COALINDIA', logo: '/logos/coalindia.svg', bg: 'bg-[#ecfdf5]' },
  { id: 'RELIANCE', name: 'Reliance', symbol: 'RELIANCE', logo: '/logos/reliance.svg', bg: 'bg-[#fffbeb]' },
  { id: 'TCS', name: 'TCS', symbol: 'TCS', logo: '/logos/tcs.svg', bg: 'bg-[#eff6ff]' },
  { id: 'INFY', name: 'Infosys', symbol: 'INFY', logo: '/logos/infy.svg', bg: 'bg-[#eff6ff]' },
  { id: 'BHARTIARTL', name: 'Airtel', symbol: 'BHARTIARTL', logo: '/logos/bhartiartl.svg', bg: 'bg-[#fef2f2]' },
  { id: 'ITC', name: 'ITC', symbol: 'ITC', logo: '/logos/itc.svg', bg: 'bg-[#f0f9ff]' },
  { id: 'LT', name: 'L&T', symbol: 'LT', logo: '/logos/lt.svg', bg: 'bg-[#eff6ff]' },
  { id: 'BAJFINANCE', name: 'Bajaj Fin', symbol: 'BAJFINANCE', logo: '/logos/bajfinance.svg', bg: 'bg-[#eff6ff]' },
  { id: 'WIPRO', name: 'Wipro', symbol: 'WIPRO', logo: '/logos/wipro.svg', bg: 'bg-[#f8fafc]' },
  { id: 'SUNPHARMA', name: 'Sun Pharma', symbol: 'SUNPHARMA', logo: '/logos/sunpharma.svg', bg: 'bg-[#fff7ed]' },
  { id: 'TITAN', name: 'Titan', symbol: 'TITAN', logo: '/logos/titan.svg', bg: 'bg-[#f8fafc]' },
  { id: 'MARUTI', name: 'Maruti', symbol: 'MARUTI', logo: '/logos/maruti.svg', bg: 'bg-[#eff6ff]' },
  { id: 'HCLTECH', name: 'HCLTech', symbol: 'HCLTECH', logo: '/logos/hcltech.svg', bg: 'bg-[#eff6ff]' },
  { id: 'HINDUNILVR', name: 'HUL', symbol: 'HINDUNILVR', logo: '/logos/hindunilvr.svg', bg: 'bg-[#eef2ff]' },
  { id: 'NTPC', name: 'NTPC', symbol: 'NTPC', logo: '/logos/ntpc.svg', bg: 'bg-[#f0f9ff]' },
  { id: 'M&M', name: 'Mahindra', symbol: 'M&M', logo: '/logos/mnm.svg', bg: 'bg-[#fef2f2]' },
  { id: 'ASIANPAINT', name: 'Asian Paints', symbol: 'ASIANPAINT', logo: '/logos/asianpaint.svg', bg: 'bg-[#fff1f2]' },
  { id: 'ULTRACEMCO', name: 'UltraTech', symbol: 'ULTRACEMCO', logo: '/logos/ultracemco.svg', bg: 'bg-[#fefce8]' },
  { id: 'ADANIPORTS', name: 'Adani Ports', symbol: 'ADANIPORTS', logo: '/logos/adaniports.svg', bg: 'bg-[#f5f3ff]' },
];

export function getStockLogoPath(symbol) {
  if (!symbol || symbol === 'NIFTY 50' || symbol === 'NIFTY50') {
    return '/logos/nifty50.svg';
  }
  const clean = String(symbol).toUpperCase().replace(/\.(NS|BO)$/i, '');
  const match = NSE_GRID_STOCKS.find((s) => s.symbol === clean || s.id === clean);
  return match ? match.logo : '/logos/nifty50.svg';
}

function CompanyLogoTileImg({ src, name, symbol }) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#f1f5f9] text-[#1d1d1f] text-[10px] font-bold flex items-center justify-center">
        {symbol.slice(0, 3)}
      </span>
    );
  }

  return (
    <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden shadow-xs ring-1 ring-black/[0.06] bg-white shrink-0 flex items-center justify-center">
      <img
        src={src}
        alt={`${name} logo`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </span>
  );
}

// 90 compact cells (15x6 on desktop, 10x6 md, 8x6 sm, 5x6 mobile)
const TOTAL_CELLS = 90;

function cellResponsiveVisibility(idx) {
  if (idx >= 60) return 'hidden lg:flex';
  if (idx >= 48) return 'hidden md:flex';
  if (idx >= 30) return 'hidden sm:flex';
  return 'flex';
}

export default function HomeStockLogoGrid({ onSelectSymbol, children }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  return (
    <div className="relative mx-auto w-full max-w-[1360px] overflow-hidden border-t border-black/[0.045]">
      {/* Compact Architectural Hairline Grid — quiet at rest, authentic corporate logo reveal on hover/focus */}
      <div
        className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-[repeat(15,minmax(0,1fr))]"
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
                'relative aspect-square border-r border-b border-black/[0.045] flex-col items-center justify-center p-1.5 transition-colors duration-200 cursor-pointer focus:outline-none',
                cellResponsiveVisibility(idx),
                isHovered ? item.bg : 'bg-white'
              )}
            >
              <div
                className={cn(
                  'w-full flex flex-col items-center justify-center gap-1 transition-all duration-200 pointer-events-none select-none',
                  isHovered ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
                )}
              >
                <CompanyLogoTileImg src={item.logo} name={item.name} symbol={item.symbol} />
                <span className="max-w-full px-0.5 truncate text-[9.5px] font-semibold tracking-tight text-[#1d1d1f] leading-none text-center">
                  {item.name}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Centered Rounded Preview Card Floating Cleanly Above Grid Center */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 py-6">
        <div className="pointer-events-auto w-full max-w-[360px] sm:max-w-[400px]">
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
