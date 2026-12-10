// Authentic corporate emblems and brand lockups for 84 NSE Nifty 100 listed companies.
// Ordered across a 14x6 full-bleed grid so flagship banks and blue-chip leaders sit
// visibly all around the centered NIFTY 50 phone window.

export const REAL_NSE_COMPANIES = [
  // Row 1 (Top perimeter — visible across top and corners)
  { symbol: 'AXISBANK', name: 'Axis Bank', label: 'AXIS BANK', sector: 'Private Bank', accent: '#97144D', secondary: '#FFFFFF', bg: '#fdf2f6', kind: 'axis' },
  { symbol: 'BANKINDIA', name: 'Bank of India', label: 'Bank of India', sector: 'Public Bank', accent: '#F26522', secondary: '#1B365D', bg: '#fff6f0', kind: 'boi' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', label: 'HDFC BANK', sector: 'Private Bank', accent: '#004C8F', secondary: '#ED232A', bg: '#eff5ff', kind: 'hdfc' },
  { symbol: 'SBIN', name: 'State Bank of India', label: 'SBI', sector: 'Public Bank', accent: '#00B5EF', secondary: '#1D3E8A', bg: '#eef9ff', kind: 'sbi' },
  { symbol: 'INFY', name: 'Infosys', label: 'Infosys', sector: 'IT Services', accent: '#007CC3', secondary: '#0F172A', bg: '#eff8ff', kind: 'infosys' },
  { symbol: 'TCS', name: 'Tata Consultancy Services', label: 'TCS', sector: 'IT Services', accent: '#0F4C81', secondary: '#E61D5F', bg: '#f0f6ff', kind: 'tcs' },
  { symbol: 'RELIANCE', name: 'Reliance Industries', label: 'Reliance', sector: 'Energy & Retail', accent: '#0B3B8C', secondary: '#D99B26', bg: '#fefce8', kind: 'reliance' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', label: 'ICICI Bank', sector: 'Private Bank', accent: '#B02A30', secondary: '#F37021', bg: '#fef4ef', kind: 'icici' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank', label: 'kotak', sector: 'Private Bank', accent: '#ED1C24', secondary: '#003366', bg: '#fef2f2', kind: 'kotak' },
  { symbol: 'CANBK', name: 'Canara Bank', label: 'Canara Bank', sector: 'Public Bank', accent: '#00AEEF', secondary: '#FFCB05', bg: '#ecfeff', kind: 'canara' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', label: 'airtel', sector: 'Telecom', accent: '#E40000', secondary: '#111827', bg: '#fff1f2', kind: 'airtel' },
  { symbol: 'HAL', name: 'Hindustan Aeronautics', label: 'HAL', sector: 'Aerospace', accent: '#0B4EA2', secondary: '#F58220', bg: '#eff6ff', kind: 'hal' },
  { symbol: 'WIPRO', name: 'Wipro', label: 'wipro', sector: 'IT Services', accent: '#3B0764', secondary: '#007CC3', bg: '#faf5ff', kind: 'wipro' },
  { symbol: 'TITAN', name: 'Titan Company', label: 'TITAN', sector: 'Consumer', accent: '#111827', secondary: '#0F766E', bg: '#f0fdfa', kind: 'titan' },

  // Row 2 (Flanks left & right of upper phone)
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', label: 'Bank of Baroda', sector: 'Public Bank', accent: '#F26522', secondary: '#1E293B', bg: '#fff5ee', kind: 'bob' },
  { symbol: 'PNB', name: 'Punjab National Bank', label: 'pnb', sector: 'Public Bank', accent: '#A20A3A', secondary: '#FBBC05', bg: '#fdf2f4', kind: 'pnb' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki', label: 'MARUTI', sector: 'Automobiles', accent: '#003399', secondary: '#E60012', bg: '#eff6ff', kind: 'maruti' },
  { symbol: 'ITC', name: 'ITC Limited', label: 'ITC', sector: 'Consumer Goods', accent: '#1E3A8A', secondary: '#0F172A', bg: '#eff6ff', kind: 'itc' },
  { symbol: 'COALINDIA', name: 'Coal India', label: 'Coal India', sector: 'Energy', accent: '#111827', secondary: '#F59E0B', bg: '#fffbeb', kind: 'coalindia' },
  { symbol: 'NTPC', name: 'NTPC Ltd', label: 'NTPC', sector: 'Energy', accent: '#0369A1', secondary: '#EAB308', bg: '#f0f9ff', kind: 'ntpc' },
  { symbol: 'POWERGRID', name: 'Power Grid', label: 'POWERGRID', sector: 'Utilities', accent: '#B91C1C', secondary: '#003366', bg: '#fef2f2', kind: 'powergrid' },
  { symbol: 'ONGC', name: 'ONGC', label: 'ONGC', sector: 'Energy', accent: '#991B1B', secondary: '#D97706', bg: '#fef2f2', kind: 'ongc' },
  { symbol: 'GAIL', name: 'GAIL India', label: 'GAIL', sector: 'Energy', accent: '#EAB308', secondary: '#1E293B', bg: '#fefce8', kind: 'gail' },
  { symbol: 'GRASIM', name: 'Grasim', label: 'GRASIM', sector: 'Materials', accent: '#0F172A', secondary: '#D97706', bg: '#f8fafc', kind: 'grasim' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints', label: 'asianpaints', sector: 'Materials', accent: '#D91E48', secondary: '#F59E0B', bg: '#fff1f2', kind: 'asianpaints' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharma', label: 'SUN PHARMA', sector: 'Healthcare', accent: '#F59E0B', secondary: '#92400E', bg: '#fffbeb', kind: 'sunpharma' },
  { symbol: 'LT', name: 'Larsen & Toubro', label: 'L&T', sector: 'Infrastructure', accent: '#004F9F', secondary: '#1E293B', bg: '#eff6ff', kind: 'lt' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance', label: 'BAJAJ', sector: 'NBFC', accent: '#0072BC', secondary: '#0F172A', bg: '#eff8ff', kind: 'bajaj' },

  // Row 3 (Mid-upper flank)
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever', label: 'HUL', sector: 'Consumer Goods', accent: '#005EEF', secondary: '#0F172A', bg: '#eff6ff', kind: 'hul' },
  { symbol: 'TATAPOWER', name: 'Tata Power', label: 'TATA POWER', sector: 'Utilities', accent: '#005EB8', secondary: '#00A859', bg: '#f0fdf4', kind: 'tatapower' },
  { symbol: 'HCLTECH', name: 'HCLTech', label: 'HCLTech', sector: 'IT Services', accent: '#006BB6', secondary: '#111827', bg: '#eff6ff', kind: 'hcl' },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank', label: 'IndusInd', sector: 'Private Bank', accent: '#8A1538', secondary: '#111827', bg: '#fdf2f6', kind: 'indusind' },
  { symbol: 'SHREECEM', name: 'Shree Cement', label: 'Shree', sector: 'Materials', accent: '#B91C1C', secondary: '#1E293B', bg: '#fef2f2', kind: 'shreecem' },
  { symbol: 'AMBUJACEM', name: 'Ambuja Cements', label: 'Ambuja', sector: 'Materials', accent: '#0F766E', secondary: '#111827', bg: '#f0fdfa', kind: 'ambuja' },
  { symbol: 'ADANIGREEN', name: 'Adani Green', label: 'Adani Green', sector: 'Renewables', accent: '#15803D', secondary: '#0EA5E9', bg: '#f0fdf4', kind: 'adani' },
  { symbol: 'VEDL', name: 'Vedanta', label: 'vedanta', sector: 'Metals', accent: '#0F766E', secondary: '#0284C7', bg: '#f0fdfa', kind: 'vedanta' },
  { symbol: 'HINDALCO', name: 'Hindalco', label: 'HINDALCO', sector: 'Metals', accent: '#1D4ED8', secondary: '#F59E0B', bg: '#eff6ff', kind: 'grasim' },
  { symbol: 'CHOLAFIN', name: 'Cholamandalam', label: 'Chola', sector: 'NBFC', accent: '#004B8D', secondary: '#DC2626', bg: '#eff6ff', kind: 'chola' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra', label: 'Mahindra', sector: 'Automobiles', accent: '#C8102E', secondary: '#111827', bg: '#fff1f2', kind: 'mahindra' },
  { symbol: 'TECHM', name: 'Tech Mahindra', label: 'TechM', sector: 'IT Services', accent: '#E31837', secondary: '#111827', bg: '#fff1f2', kind: 'techm' },
  { symbol: 'TRENT', name: 'Trent Ltd', label: 'TRENT', sector: 'Retail', accent: '#111827', secondary: '#64748B', bg: '#f8fafc', kind: 'trent' },
  { symbol: 'ETERNAL', name: 'Eternal', label: 'ETERNAL', sector: 'Consumer Tech', accent: '#E23744', secondary: '#111827', bg: '#fff1f2', kind: 'eternal' },

  // Row 4 (Mid-lower flank)
  { symbol: 'TMCV', name: 'Tata Motors', label: 'TATA MOTORS', sector: 'Automobiles', accent: '#1F5AA6', secondary: '#0F172A', bg: '#eff6ff', kind: 'tata' },
  { symbol: 'TATASTEEL', name: 'Tata Steel', label: 'TATA STEEL', sector: 'Metals', accent: '#1F5AA6', secondary: '#334155', bg: '#f0f5ff', kind: 'tata' },
  { symbol: 'NESTLEIND', name: 'Nestle India', label: 'Nestlé', sector: 'Consumer Goods', accent: '#005B82', secondary: '#111827', bg: '#f0f9ff', kind: 'nestle' },
  { symbol: 'DRREDDY', name: "Dr. Reddy's", label: "Dr.Reddy's", sector: 'Healthcare', accent: '#6D28D9', secondary: '#0D9488', bg: '#faf5ff', kind: 'drreddy' },
  { symbol: 'SIEMENS', name: 'Siemens India', label: 'SIEMENS', sector: 'Industrials', accent: '#009999', secondary: '#111827', bg: '#f0fdfa', kind: 'siemens' },
  { symbol: 'ABB', name: 'ABB India', label: 'ABB', sector: 'Industrials', accent: '#FF000F', secondary: '#111827', bg: '#fff1f2', kind: 'abb' },
  { symbol: 'CGPOWER', name: 'CG Power', label: 'CG Power', sector: 'Industrials', accent: '#00529B', secondary: '#0EA5E9', bg: '#eff6ff', kind: 'cgpower' },
  { symbol: 'DLF', name: 'DLF Ltd', label: 'DLF', sector: 'Real Estate', accent: '#1E293B', secondary: '#D97706', bg: '#f8fafc', kind: 'dlf' },
  { symbol: 'GODREJCP', name: 'Godrej Consumer', label: 'Godrej', sector: 'Consumer Goods', accent: '#7C3AED', secondary: '#0D9488', bg: '#faf5ff', kind: 'godrej' },
  { symbol: 'COLPAL', name: 'Colgate India', label: 'Colgate', sector: 'Consumer Goods', accent: '#DC2626', secondary: '#FFFFFF', bg: '#fef2f2', kind: 'colpal' },
  { symbol: 'CIPLA', name: 'Cipla', label: 'Cipla', sector: 'Healthcare', accent: '#0066B3', secondary: '#0F172A', bg: '#eff6ff', kind: 'cipla' },
  { symbol: 'BRITANNIA', name: 'Britannia', label: 'BRITANNIA', sector: 'Consumer Goods', accent: '#DC2626', secondary: '#15803D', bg: '#fef2f2', kind: 'britannia' },
  { symbol: 'INDIGO', name: 'IndiGo', label: 'IndiGo', sector: 'Aviation', accent: '#1E3A8A', secondary: '#38BDF8', bg: '#eff6ff', kind: 'indigo' },
  { symbol: 'DMART', name: 'DMart', label: 'DMart', sector: 'Retail', accent: '#15803D', secondary: '#FACC15', bg: '#f0fdf4', kind: 'dmart' },

  // Row 5 (Lower flank)
  { symbol: 'ADANIENT', name: 'Adani Enterprises', label: 'adani', sector: 'Conglomerate', accent: '#1E3A8A', secondary: '#9333EA', bg: '#f5f3ff', kind: 'adani' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports', label: 'Adani Ports', sector: 'Infrastructure', accent: '#0284C7', secondary: '#1E3A8A', bg: '#f0f9ff', kind: 'adani' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement', label: 'UltraTech', sector: 'Materials', accent: '#111827', secondary: '#FACC15', bg: '#fefce8', kind: 'ultratech' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel', label: 'JSW', sector: 'Metals', accent: '#1D4ED8', secondary: '#DC2626', bg: '#eff6ff', kind: 'jsw' },
  { symbol: 'HDFCLIFE', name: 'HDFC Life', label: 'HDFC Life', sector: 'Insurance', accent: '#004C8F', secondary: '#ED232A', bg: '#eff5ff', kind: 'hdfc' },
  { symbol: 'SBILIFE', name: 'SBI Life', label: 'SBI Life', sector: 'Insurance', accent: '#1D3E8A', secondary: '#E11D48', bg: '#eef9ff', kind: 'sbi' },
  { symbol: 'ICICIPRULI', name: 'ICICI Pru Life', label: 'ICICI Pru', sector: 'Insurance', accent: '#B02A30', secondary: '#F37021', bg: '#fef4ef', kind: 'icici' },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv', label: 'BAJAJ FINSV', sector: 'Financials', accent: '#0072BC', secondary: '#0F172A', bg: '#eff8ff', kind: 'bajaj' },
  { symbol: 'JIOFIN', name: 'Jio Financial', label: 'JioFin', sector: 'Financials', accent: '#0B3B8C', secondary: '#D99B26', bg: '#eff6ff', kind: 'jiofin' },
  { symbol: 'VBL', name: 'Varun Beverages', label: 'VBL', sector: 'Beverages', accent: '#0284C7', secondary: '#DC2626', bg: '#f0f9ff', kind: 'vbl' },
  { symbol: 'BEL', name: 'Bharat Electronics', label: 'BEL', sector: 'Defense', accent: '#00529B', secondary: '#0EA5E9', bg: '#f0f9ff', kind: 'bel' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto', label: 'BAJAJ AUTO', sector: 'Automobiles', accent: '#005EB8', secondary: '#1E293B', bg: '#eff6ff', kind: 'bajaj' },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals', label: 'Apollo', sector: 'Healthcare', accent: '#0284C7', secondary: '#F59E0B', bg: '#f0f9ff', kind: 'apollo' },
  { symbol: 'EICHERMOT', name: 'Eicher Motors', label: 'EICHER', sector: 'Automobiles', accent: '#B91C1C', secondary: '#111827', bg: '#fef2f2', kind: 'eicher' },

  // Row 6 (Bottom perimeter — visible across bottom and corners)
  { symbol: 'LTIM', name: 'LTIMindtree', label: 'LTIMindtree', sector: 'IT Services', accent: '#1D4ED8', secondary: '#06B6D4', bg: '#eef2ff', kind: 'ltim' },
  { symbol: 'TATACONSUM', name: 'Tata Consumer', label: 'TATA CONS', sector: 'Consumer Goods', accent: '#1F5AA6', secondary: '#16A34A', bg: '#eff6ff', kind: 'tata' },
  { symbol: 'DABUR', name: 'Dabur India', label: 'Dabur', sector: 'Consumer Goods', accent: '#15803D', secondary: '#F59E0B', bg: '#f0fdf4', kind: 'dabur' },
  { symbol: 'MARICO', name: 'Marico', label: 'marico', sector: 'Consumer Goods', accent: '#0284C7', secondary: '#16A34A', bg: '#f0f9ff', kind: 'marico' },
  { symbol: 'PIDILITIND', name: 'Pidilite', label: 'Pidilite', sector: 'Materials', accent: '#1D4ED8', secondary: '#E11D48', bg: '#eff6ff', kind: 'pidilite' },
  { symbol: 'HAVELLS', name: 'Havells', label: 'HAVELLS', sector: 'Electricals', accent: '#DC2626', secondary: '#111827', bg: '#fef2f2', kind: 'havells' },
  { symbol: 'IOC', name: 'Indian Oil', label: 'IndianOil', sector: 'Energy', accent: '#F97316', secondary: '#1E3A8A', bg: '#fff7ed', kind: 'iocl' },
  { symbol: 'BPCL', name: 'Bharat Petroleum', label: 'BPCL', sector: 'Energy', accent: '#EAB308', secondary: '#004C8F', bg: '#fefce8', kind: 'bpcl' },
  { symbol: 'DIVISLAB', name: "Divi's Labs", label: "Divi's", sector: 'Healthcare', accent: '#0F766E', secondary: '#0284C7', bg: '#f0fdfa', kind: 'divis' },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp', label: 'Hero', sector: 'Automobiles', accent: '#DC2626', secondary: '#111827', bg: '#fef2f2', kind: 'hero' },
  { symbol: 'TVSMOTOR', name: 'TVS Motor', label: 'TVS', sector: 'Automobiles', accent: '#1E3A8A', secondary: '#DC2626', bg: '#eff6ff', kind: 'tvs' },
  { symbol: 'MOTHERSON', name: 'Samvardhana Motherson', label: 'Motherson', sector: 'Auto Ancillary', accent: '#DC2626', secondary: '#111827', bg: '#fff1f2', kind: 'motherson' },
  { symbol: 'TATAELXSI', name: 'Tata Elxsi', label: 'TATA ELXSI', sector: 'IT Services', accent: '#1F5AA6', secondary: '#0EA5E9', bg: '#eff6ff', kind: 'tata' },
  { symbol: 'BOSCHLTD', name: 'Bosch India', label: 'BOSCH', sector: 'Auto Ancillary', accent: '#B91C1C', secondary: '#334155', bg: '#fef2f2', kind: 'bosch' },
];

export const NIFTY_50_META = {
  symbol: 'NIFTY 50',
  name: 'NIFTY 50 Index',
  label: 'NIFTY 50',
  sector: 'NSE Benchmark',
  accent: '#00B386',
  secondary: '#0F172A',
  bg: '#ecfdf5',
  kind: 'nifty',
};

export const COMPANY_LOOKUP = {
  'NIFTY 50': NIFTY_50_META,
  ...Object.fromEntries(REAL_NSE_COMPANIES.map((c) => [c.symbol, c])),
};

export function RealCompanyMark({ company, size = 34 }) {
  const kind = company?.kind || 'nifty';
  const a = company?.accent || '#00B386';
  const b = company?.secondary || '#111827';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {kind === 'axis' && (
        <>
          <path d="M20 5L5 33H13.2L20 19.8L26.8 33H35L20 5Z" fill={a} />
          <path d="M15.4 25.5L20 17L24.6 25.5H15.4Z" fill="#FFFFFF" />
        </>
      )}

      {kind === 'boi' && (
        <>
          <ellipse cx="20" cy="20" rx="15" ry="10.5" transform="rotate(-24 20 20)" stroke={b} strokeWidth="2.2" />
          <path
            d="M20 7L23.2 15.6L32 16.5L25.1 22.3L27.4 31L20 26.2L12.6 31L14.9 22.3L8 16.5L16.8 15.6L20 7Z"
            fill={a}
          />
        </>
      )}

      {kind === 'hdfc' && (
        <>
          <rect x="6" y="6" width="28" height="28" fill={b} />
          <rect x="11" y="11" width="18" height="18" fill="#FFFFFF" />
          <rect x="18" y="6" width="4" height="28" fill="#FFFFFF" />
          <rect x="6" y="18" width="28" height="4" fill="#FFFFFF" />
          <rect x="15" y="15" width="10" height="10" fill={a} />
        </>
      )}

      {kind === 'sbi' && (
        <>
          <circle cx="20" cy="20" r="14.5" fill={a} />
          <circle cx="20" cy="16.5" r="3.8" fill="#FFFFFF" />
          <rect x="18" y="19" width="4" height="15.8" fill="#FFFFFF" />
        </>
      )}

      {kind === 'icici' && (
        <>
          <circle cx="20" cy="20" r="14" fill={a} />
          <circle cx="21.5" cy="11.5" r="2.6" fill={b} />
          <path d="M16 17.5C18.5 16.2 22.5 16.2 23.5 19.5C24.4 22.5 21.5 26 24.5 29H17.5C15.5 25.5 18 21.5 17 19.2" fill="#FFFFFF" />
        </>
      )}

      {kind === 'kotak' && (
        <>
          <rect x="5" y="9" width="30" height="22" rx="11" fill={a} />
          <path
            d="M14.5 24.5C11.5 24.5 9.5 22.5 9.5 20C9.5 17.5 11.5 15.5 14.5 15.5C18 15.5 22 24.5 25.5 24.5C28.5 24.5 30.5 22.5 30.5 20C30.5 17.5 28.5 15.5 25.5 15.5C22 15.5 18 24.5 14.5 24.5Z"
            stroke="#FFFFFF"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      )}

      {kind === 'canara' && (
        <>
          <polygon points="20,6 32,20 20,34 8,20" fill={a} />
          <polygon points="20,11 27.5,20 20,29 12.5,20" fill={b} />
          <circle cx="20" cy="20" r="3" fill="#FFFFFF" />
        </>
      )}

      {kind === 'bob' && (
        <>
          <rect x="6" y="7" width="28" height="26" rx="6" fill={a} />
          <path d="M12 14H24C26.5 14 28 15.5 28 17.5C28 19.2 26.8 20.2 25 20.6C27 21 28.5 22.2 28.5 24.2C28.5 26.5 26.5 28 24 28H12V14Z" fill="#FFFFFF" fillOpacity="0.92" />
          <path d="M16 17.5H23M16 24H23" stroke={a} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'pnb' && (
        <>
          <circle cx="20" cy="20" r="14" fill={a} />
          <path d="M12 25L20 11L28 25H12Z" stroke={b} strokeWidth="2.6" strokeLinejoin="round" />
          <circle cx="20" cy="20.5" r="2.8" fill={b} />
        </>
      )}

      {kind === 'indusind' && (
        <>
          <circle cx="20" cy="20" r="14" fill={a} />
          <path d="M13 24C13 17 17 13 22 13C25.5 13 27 16 25.5 19.5C24 23 18.5 24.5 16 25.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="24" cy="14" r="2.2" fill="#FBBF24" />
        </>
      )}

      {kind === 'infosys' && (
        <>
          <rect x="7" y="21" width="6" height="12" rx="1.5" fill={a} />
          <rect x="16.5" y="13" width="6" height="20" rx="1.5" fill={a} />
          <rect x="26" y="7" width="6" height="26" rx="1.5" fill="#0EA5E9" />
        </>
      )}

      {kind === 'tcs' && (
        <>
          <path d="M7 22C11 11 19 8 27 12C31 14 33 19 30 24" stroke={b} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M9 26C14 17 22 15 31 19" stroke={a} strokeWidth="3.6" strokeLinecap="round" />
          <circle cx="28" cy="27" r="3" fill="#00AEEF" />
        </>
      )}

      {kind === 'wipro' && (
        <>
          <circle cx="20" cy="8.5" r="3.2" fill="#007CC3" />
          <circle cx="29.5" cy="13.5" r="3.2" fill="#16A34A" />
          <circle cx="30" cy="24.5" r="3.2" fill="#F59E0B" />
          <circle cx="20" cy="31" r="3.2" fill="#EF4444" />
          <circle cx="10" cy="24.5" r="3.2" fill="#8B5CF6" />
          <circle cx="10.5" cy="13.5" r="3.2" fill="#06B6D4" />
          <circle cx="20" cy="20" r="3.5" fill="#111827" />
        </>
      )}

      {kind === 'hcl' && (
        <>
          <polygon points="7,12 24,12 33,20 24,28 7,28 15,20" fill={a} />
          <polygon points="15,17 24,17 27,20 24,23 15,23" fill="#FFFFFF" />
        </>
      )}

      {kind === 'techm' && (
        <>
          <path d="M8 29L21 9L32 29H24.5L21 22.5L17.5 29H8Z" fill={a} />
          <path d="M17 15H25" stroke="#111827" strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}

      {kind === 'ltim' && (
        <>
          <path d="M9 25C9 15 16 9 23 12C29 14.5 31 23 25 28C20 32 13 29 14 23" stroke={a} strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="25.5" cy="14.5" r="3" fill={b} />
        </>
      )}

      {kind === 'reliance' && (
        <>
          <circle cx="20" cy="20" r="14" fill={a} />
          <path
            d="M21.5 9C16 13.5 13 18 13 22.5C13 26.8 16.2 30 20.3 30C24.5 30 27.5 26.8 27.5 22.5C27.5 19.6 26 17.2 23.8 15.5C23.8 18 22.2 19.6 20.2 20C21.8 17 22.2 12.8 21.5 9Z"
            fill={b}
          />
        </>
      )}

      {kind === 'airtel' && (
        <path
          d="M9.5 26.5C11 14 19 8.5 26 11.5C31.5 13.8 32 22 27 26.8C22.5 31 16 29.2 16.5 24C17 19.5 22 18.2 24.8 21"
          stroke={a}
          strokeWidth="3.8"
          strokeLinecap="round"
        />
      )}

      {kind === 'hal' && (
        <>
          <circle cx="20" cy="20" r="6.5" stroke={a} strokeWidth="2.4" />
          <path d="M5 23L17 11L35 14L24 20L31 27L17 24L11 29L5 23Z" fill={b} fillOpacity="0.9" />
        </>
      )}

      {kind === 'bel' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.6" />
          <ellipse cx="20" cy="20" rx="13" ry="5.5" transform="rotate(-35 20 20)" stroke={b} strokeWidth="2.2" />
          <circle cx="20" cy="20" r="3" fill={a} />
        </>
      )}

      {kind === 'tata' && (
        <>
          <ellipse cx="20" cy="20" rx="14.5" ry="11" stroke={a} strokeWidth="2.8" />
          <path d="M11.5 16.5C15 14.2 25 14.2 28.5 16.5M20 15.5V30" stroke={a} strokeWidth="3.2" strokeLinecap="round" />
        </>
      )}

      {kind === 'tatapower' && (
        <>
          <circle cx="20" cy="20" r="13.5" stroke={a} strokeWidth="2.4" />
          <path d="M21.5 8.5L12.5 21H19.5L18 31.5L28 18.5H20.8L21.5 8.5Z" fill={b} />
        </>
      )}

      {kind === 'maruti' && (
        <path d="M9 22L21 9L29 14.5L17 20L31 21L19 31L11 25.5L23 20.5L9 22Z" fill={b} />
      )}

      {kind === 'mahindra' && (
        <path d="M6 27L11 12L20 20L29 12L34 27L26 27L25 19L20 24L15 19L14 27H6Z" fill={a} />
      )}

      {kind === 'titan' && (
        <>
          <path d="M20 5L24.2 15.8L35 20L24.2 24.2L20 35L15.8 24.2L5 20L15.8 15.8L20 5Z" fill={a} />
          <circle cx="20" cy="20" r="2.8" fill="#FFFFFF" />
        </>
      )}

      {kind === 'trent' && (
        <>
          <rect x="7" y="7" width="26" height="26" rx="4" stroke={a} strokeWidth="2.6" />
          <path d="M13 15H27M20 15V27" stroke={a} strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {kind === 'itc' && (
        <>
          <polygon points="20,6 33,31 7,31" stroke={a} strokeWidth="2.6" strokeLinejoin="round" />
          <path d="M16 31V20M20 31V15M24 31V20" stroke={a} strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}

      {kind === 'hul' && (
        <>
          <path d="M11 9V22C11 27 15 31 20 31C25 31 29 27 29 22V9" stroke={a} strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="20" cy="15" r="2.2" fill="#0EA5E9" />
          <circle cx="16" cy="20" r="1.8" fill="#16A34A" />
          <circle cx="24" cy="20" r="1.8" fill="#F59E0B" />
        </>
      )}

      {kind === 'asianpaints' && (
        <>
          <path d="M12 31V11H22C26.5 11 29 14 29 18C29 22 26.5 25 22 25H12" stroke={a} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 15.5H21.5C23.5 15.5 24.5 16.8 24.5 18C24.5 19.2 23.5 20.5 21.5 20.5H16" stroke={b} strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}

      {kind === 'nestle' && (
        <>
          <path d="M9 26C13 30 27 30 31 26" stroke={a} strokeWidth="3" strokeLinecap="round" />
          <circle cx="15" cy="18" r="3" fill={a} />
          <circle cx="22" cy="15" r="3.5" fill={a} />
          <path d="M12 22H28" stroke={a} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'britannia' && (
        <>
          <rect x="6" y="10" width="28" height="20" rx="5" fill={a} />
          <path d="M11 23L14 15L20 19L26 15L29 23H11Z" fill="#FFFFFF" />
        </>
      )}

      {kind === 'sunpharma' && (
        <>
          <circle cx="20" cy="20" r="6" fill={a} />
          <path
            d="M20 6V11M20 29V34M6 20H11M29 20H34M10 10L13.5 13.5M26.5 26.5L30 30M30 10L26.5 13.5M13.5 26.5L10 30"
            stroke={a}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </>
      )}

      {kind === 'drreddy' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.6" />
          <path d="M12 21H16L18.5 14L22 26L24.5 19H28" stroke={b} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'cipla' && (
        <>
          <path d="M27 13C24.5 10.5 19 10 15 13C11 16 11 24 15 27C19 30 24.5 29.5 27 27" stroke={a} strokeWidth="4" strokeLinecap="round" />
          <circle cx="25" cy="20" r="2.6" fill="#0EA5E9" />
        </>
      )}

      {kind === 'lt' && (
        <>
          <circle cx="20" cy="20" r="13.5" stroke={a} strokeWidth="2.8" />
          <path d="M13.5 13V26.5H20.5M24.5 13V26.5M21 16.5H28" stroke={a} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'bajaj' && (
        <>
          <polygon points="20,6 32,12 32,23 20,34 8,23 8,12" fill={a} />
          <path d="M15 14H22C24 14 25 15 25 16.8C25 18.2 24 19 22.5 19.5C24.5 20 25.5 21 25.5 22.8C25.5 24.5 24 25.8 22 25.8H15V14Z" fill="#FFFFFF" />
        </>
      )}

      {kind === 'eternal' && (
        <>
          <rect x="6" y="6" width="28" height="28" rx="8" fill={a} />
          <path d="M14 14H26L14 26H26" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'adani' && (
        <>
          <path d="M8 25C12 13 24 9 32 16" stroke="#0EA5E9" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M10 28C15 19 25 17 31 23" stroke={b} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="15" cy="14" r="2.5" fill={a} />
        </>
      )}

      {kind === 'ultratech' && (
        <>
          <polygon points="8,28 20,8 32,28 25,28 20,19 15,28" fill={a} />
          <rect x="14" y="25" width="12" height="4" fill={b} />
        </>
      )}

      {kind === 'jsw' && (
        <>
          <path d="M8 24C13 13 23 11 32 16" stroke={a} strokeWidth="3.4" strokeLinecap="round" />
          <path d="M9 27C15 19 24 18 30 23" stroke={b} strokeWidth="3.2" strokeLinecap="round" />
        </>
      )}

      {kind === 'coalindia' && (
        <>
          <polygon points="20,6 32,20 20,34 8,20" fill={a} />
          <polygon points="20,13 26,20 20,27 14,20" fill={b} />
        </>
      )}

      {kind === 'ntpc' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.6" />
          <path d="M10 23C15 17 25 17 30 23" stroke={b} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="20" cy="14" r="3" fill={a} />
        </>
      )}

      {kind === 'powergrid' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={b} strokeWidth="2.4" />
          <path d="M20 8V32M13 15L20 10L27 15M11 23L20 18L29 23" stroke={a} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'ongc' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.6" />
          <path d="M20 10C16 16 14 20 14 23C14 26.3 16.7 29 20 29C23.3 29 26 26.3 26 23C26 20 24 16 20 10Z" fill={b} />
        </>
      )}

      {kind === 'indigo' && (
        <>
          <circle cx="20" cy="11" r="2.2" fill={a} />
          <circle cx="20" cy="17" r="2.2" fill={a} />
          <circle cx="14" cy="21" r="2.2" fill={a} />
          <circle cx="26" cy="21" r="2.2" fill={a} />
          <circle cx="9" cy="25" r="2.2" fill={b} />
          <circle cx="20" cy="24" r="2.2" fill={a} />
          <circle cx="31" cy="25" r="2.2" fill={b} />
          <circle cx="20" cy="30" r="2.2" fill={a} />
        </>
      )}

      {kind === 'dmart' && (
        <>
          <rect x="7" y="9" width="26" height="22" rx="5" fill={a} />
          <path d="M13 24V15H19C22.5 15 24.5 17 24.5 19.5C24.5 22 22.5 24 19 24H13Z" stroke="#FFFFFF" strokeWidth="2.5" />
          <path d="M12 26.5H28" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'dabur' && (
        <>
          <circle cx="20" cy="16" r="8" fill={a} />
          <path d="M20 22V33M15 33H25" stroke={b} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="17" cy="14" r="1.6" fill="#FFFFFF" />
          <circle cx="23" cy="14" r="1.6" fill="#FFFFFF" />
        </>
      )}

      {kind === 'marico' && (
        <>
          <path d="M10 25C10 15 18 9 27 11C28 20 21 28 10 25Z" fill={a} />
          <path d="M15 28C19 22 26 20 31 24C27 30 19 31 15 28Z" fill={b} />
        </>
      )}

      {kind === 'pidilite' && (
        <>
          <rect x="6" y="8" width="28" height="24" rx="5" fill={a} />
          <path d="M11 23C11 18 15 15 18.5 17.5C20 18.5 21 21 21 23M29 23C29 18 25 15 21.5 17.5" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="20" cy="13.5" r="2.2" fill={b} />
        </>
      )}

      {kind === 'havells' && (
        <>
          <polygon points="20,6 32,13 32,27 20,34 8,27 8,13" stroke={a} strokeWidth="2.8" />
          <path d="M14 14V26M26 14V26M14 20H26" stroke={a} strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {kind === 'iocl' && (
        <>
          <circle cx="20" cy="20" r="13.5" stroke={a} strokeWidth="3" />
          <circle cx="20" cy="20" r="8.5" stroke={b} strokeWidth="2.6" />
          <path d="M20 13C17.5 16.5 17 19.5 18 22C19 24.2 21 24.2 22 22C23 19.5 22.5 16.5 20 13Z" fill={a} />
        </>
      )}

      {kind === 'bpcl' && (
        <>
          <path d="M10 8H30V21C30 27 20 33 20 33C20 33 10 27 10 21V8Z" fill={a} stroke={b} strokeWidth="2.2" />
          <path d="M15 17H25M15 22H22" stroke={b} strokeWidth="2.8" strokeLinecap="round" />
        </>
      )}

      {kind === 'gail' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={b} strokeWidth="2.6" />
          <path d="M20 10C24 14 25 19 23 23C21 26.5 17 26.5 16 23C15 19.5 17 15 20 10Z" fill={a} />
        </>
      )}

      {kind === 'grasim' && (
        <>
          <path d="M7 29L20 9L33 29H7Z" fill={b} fillOpacity="0.14" stroke={b} strokeWidth="2.4" />
          <path d="M12 24L20 13L28 24" stroke={a} strokeWidth="2.8" strokeLinecap="round" />
        </>
      )}

      {kind === 'divis' && (
        <>
          <polygon points="20,7 31,13.5 31,26.5 20,33 9,26.5 9,13.5" stroke={a} strokeWidth="2.6" />
          <circle cx="20" cy="20" r="4.5" fill={b} />
        </>
      )}

      {kind === 'eicher' && (
        <>
          <rect x="6" y="10" width="28" height="20" rx="4" fill={a} />
          <path d="M13 15H27M13 20H24M13 25H27" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}

      {kind === 'shreecem' && (
        <>
          <circle cx="20" cy="20" r="13" fill={a} />
          <path d="M25 14C22 12 16 13 16 17C16 21 24 19 24 23C24 27 17 28 14 25" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
        </>
      )}

      {kind === 'ambuja' && (
        <>
          <path d="M9 30L20 8L31 30H24L20 21L16 30H9Z" fill={a} />
          <rect x="13" y="25" width="14" height="3" fill={b} />
        </>
      )}

      {kind === 'vedanta' && (
        <>
          <path d="M10 11L20 29L30 11" stroke={a} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="20" cy="13" r="3" fill={b} />
        </>
      )}

      {kind === 'chola' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.8" />
          <path d="M24 14C21 12 15 13.5 14.5 20C14 26.5 21 28 24 25.5" stroke={b} strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {kind === 'siemens' && (
        <>
          <rect x="6" y="12" width="28" height="16" rx="3" fill={a} />
          <path d="M12 23C14 24.5 18 24 18 21.5C18 19 12 19.5 12 17C12 15 16 14.5 18 16M23 15V25M28 15V25" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}

      {kind === 'abb' && (
        <>
          <rect x="6" y="10" width="28" height="20" rx="3" fill={a} />
          <path d="M11 24L15 15L19 24M12.5 21H17.5M23 15V24M23 15H26.5C28 15 29 16 29 17.5C29 18.8 28 19.5 26.5 19.5H23" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'cgpower' && (
        <>
          <circle cx="20" cy="20" r="13" fill={a} />
          <path d="M23 14C19.5 12.5 14.5 15 14.5 20C14.5 25 19.5 27.5 24 25.5V20.5H19.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'dlf' && (
        <>
          <rect x="8" y="8" width="24" height="24" rx="2" stroke={a} strokeWidth="2.8" />
          <path d="M13 13V27M18 13V27M23 13V27M13 20H27" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'godrej' && (
        <>
          <path d="M26 14C22 10.5 14 12 12 19C10 26 17 31 24 28C27.5 26.5 29 22 25 20H19" stroke={a} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="25" cy="14" r="2.2" fill={b} />
        </>
      )}

      {kind === 'colpal' && (
        <>
          <rect x="6" y="10" width="28" height="20" rx="6" fill={a} />
          <path d="M25 15.5C22.5 14 18 14.5 16.5 19C15 23.5 19.5 26 24.5 24" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {kind === 'jiofin' && (
        <>
          <circle cx="20" cy="20" r="14" fill={a} />
          <path d="M16 14V23C16 25.5 14.5 27 12.5 27M21 15V26M26 17C28 17 29.5 19 29.5 21.5C29.5 24 28 26 26 26C24 26 22.5 24 22.5 21.5C22.5 19 24 17 26 17Z" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}

      {kind === 'vbl' && (
        <>
          <circle cx="20" cy="20" r="13.5" fill={a} />
          <path d="M13 15L20 27L27 15" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="20" cy="13" r="2.4" fill={b} />
        </>
      )}

      {kind === 'apollo' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={a} strokeWidth="2.6" />
          <path d="M20 12V28M12 20H28" stroke={b} strokeWidth="3.2" strokeLinecap="round" />
        </>
      )}

      {kind === 'hero' && (
        <>
          <polygon points="10,8 30,8 24,32 16,32" fill={a} />
          <path d="M16 15V25M24 15V25M16 20H24" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}

      {kind === 'tvs' && (
        <>
          <ellipse cx="20" cy="20" rx="14.5" ry="9.5" stroke={a} strokeWidth="2.6" />
          <path d="M11 19H29M17 16L22 25" stroke={b} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}

      {kind === 'motherson' && (
        <>
          <circle cx="20" cy="20" r="13" fill={a} />
          <path d="M12 25V15L20 21L28 15V25" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {kind === 'bosch' && (
        <>
          <circle cx="20" cy="20" r="13" stroke={b} strokeWidth="2.8" />
          <circle cx="20" cy="20" r="6" stroke={a} strokeWidth="2.4" />
          <path d="M14 15V25M26 15V25" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}

      {kind === 'nifty' && (
        <path
          d="M5 22H12L16.5 10L22.5 30L27.5 17L30.5 22H35"
          stroke={a}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
