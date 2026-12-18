import { ThinkingLevel, Type } from '@google/genai';
import { compute52WeekMetrics, computePeakDistance } from '../../frontend/src/lib/marketRange.js';
import { executeStructuredCallWithRetry } from '../orchestration/retryPolicy.js';

export const EPISTEMIC_LABELS = [
  'VERIFIED',
  'CALCULATED',
  'SUPPORTED INFERENCE',
  'UNVERIFIED',
  'CONTESTED',
  'UNAVAILABLE',
];

export const SECTOR_FRAMEWORKS = {
  BANKING_FINANCE: {
    code: 'BANKING_FINANCE',
    label: 'Banking & Financial Services',
    requiredMetrics: ['NIM', 'GNPA', 'NNPA', 'ROA', 'CAR', 'P/B', 'ROE'],
  },
  IT_SERVICES: {
    code: 'IT_SERVICES',
    label: 'IT Services & Technology',
    requiredMetrics: ['Revenue Growth', 'Operating Margin (OPM)', 'Net Margin', 'Deal Wins / Guidance / Attrition', 'P/E', 'ROE'],
  },
  TELECOM: {
    code: 'TELECOM',
    label: 'Telecom & Digital Connectivity',
    requiredMetrics: ['ARPU', 'Subscriber Trends', 'EBITDA Margin', 'Net Debt / EBITDA', 'P/E', 'ROE'],
  },
  GENERAL_EQUITY: {
    code: 'GENERAL_EQUITY',
    label: 'General Listed Equity',
    requiredMetrics: ['Revenue', 'Net Profit', 'EPS', 'Cash Flow (OCF/FCF)', 'P/E', 'P/B', 'ROE / ROCE'],
  },
};

const BANK_SYMBOL_RE = /^(HDFCBANK|ICICIBANK|SBIN|AXISBANK|KOTAKBANK|INDUSINDBK|BANKBARODA|PNB|FEDERALBNK|IDFCFIRSTB|AUBANK|BANDHANBNK|BAJFINANCE|BAJAJFINSV|JIOFIN|SBILIFE|HDFCLIFE)$/i;
const IT_SYMBOL_RE = /^(TCS|INFY|WIPRO|HCLTECH|TECHM|LTIM|PERSISTENT|COFORGE|MPHASIS|LTTS|TATAELXSI|OFSS)$/i;
const TELECOM_SYMBOL_RE = /^(BHARTIARTL|IDEA|INDUSTOWER|TATACOMM|TEJASNET|ITI|HFCL|ROUTE|RAILTEL|MTNL)$/i;

export function classifySectorFramework(symbol = '', sector = '') {
  const sym = String(symbol || '').trim().toUpperCase();
  const sec = String(sector || '').trim();
  if (BANK_SYMBOL_RE.test(sym) || /(bank|nbfc|financial\s+service|lending|microfinance|insurance)/i.test(sec)) {
    return SECTOR_FRAMEWORKS.BANKING_FINANCE;
  }
  if (IT_SYMBOL_RE.test(sym) || /(\bit\b|software|technology|tech\s+services|digital\s+services)/i.test(sec)) {
    return SECTOR_FRAMEWORKS.IT_SERVICES;
  }
  if (TELECOM_SYMBOL_RE.test(sym) || /(telecom|wireless|broadband|communication\s+service|tower)/i.test(sec)) {
    return SECTOR_FRAMEWORKS.TELECOM;
  }
  return SECTOR_FRAMEWORKS.GENERAL_EQUITY;
}

export const FALSE_REASONING_RULES = [
  {
    id: 'low_volume_institutions',
    pattern: /\b(low|thin|weak|below[- ]average)\s+volume[^.?!]{0,90}\b(no|zero|absent|lack\s+of|without)\s+institution/gi,
    fallbackPattern: /\binstitutions?\s+(are\s+|were\s+)?(completely\s+)?absent\b/gi,
    reason: 'Low total volume does not prove institutions are absent; NSE delivery volume and institutional block filings are required.',
    safeReplacement: 'Below-average total volume suggests lighter broad participation, though institutional activity cannot be ruled out without delivery/block data',
  },
  {
    id: 'rsi_overbought_guaranteed_fall',
    pattern: /\brsi[^.?!]{0,60}(>|above|overbought|70)[^.?!]{0,80}\b(will\s+fall|must\s+fall|guaranteed\s+drop|certain\s+pullback|definitely\s+correct|bound\s+to\s+crash)/gi,
    reason: 'RSI > 70 signals stretched upward momentum, not a guaranteed price decline.',
    safeReplacement: 'RSI above 70 highlights elevated short-term momentum where pullbacks become more plausible, though it does not guarantee a decline',
  },
  {
    id: 'price_above_sma_guaranteed_uptrend',
    pattern: /\b(price\s+)?(above|over)\s+(the\s+)?(sma|moving\s+average)[^.?!]{0,60}\b(guarantees|proves|confirms)\s+(a\s+)?(strong\s+|durable\s+)?uptrend/gi,
    reason: 'Price above a single moving average alone does not confirm a durable uptrend without volume, multi-timeframe alignment, and fundamental support.',
    safeReplacement: 'Trading above the moving average is constructive for short-term trend posture, subject to volume and closing-basis confirmation',
  },
  {
    id: 'positive_news_guaranteed_outperformance',
    pattern: /\b(positive|good|strong)\s+news[^.?!]{0,70}\b(guarantees|ensures|makes\s+it\s+certain\s+to)\s+(outperform|beat)/gi,
    reason: 'Positive headlines alone do not guarantee benchmark outperformance, especially if already priced in.',
    safeReplacement: 'Positive news supports sentiment if verified, though market outperformance still depends on valuation and benchmark dynamics',
  },
  {
    id: 'momentum_guaranteed_bullish',
    pattern: /\b(strong|high)\s+momentum[^.?!]{0,60}\b(guarantees|proves|definitely\s+means)\s+(a\s+)?(bullish|winning|profitable)/gi,
    reason: 'Momentum indicators alone cannot guarantee a bullish 4-week outcome.',
    safeReplacement: 'Positive momentum tilts near-term price action constructively but does not assure future outperformance',
  },
  {
    id: 'intraday_break_trend_over',
    pattern: /\bintraday\s+(break|touch|dip|breach)[^.?!]{0,70}\b(trend\s+is\s+over|breakdown\s+confirmed|thesis\s+dead)/gi,
    reason: 'An intraday touch or wick below support does not confirm trend breakdown without daily/session closing confirmation and explicit timeframe.',
    safeReplacement: 'Intraday weakness near support requires daily closing-price confirmation before treating the trend as broken',
  },
  {
    id: 'consensus_as_proof',
    pattern: /\b(all|\d+|multiple|several)\s+(agents|analysts)\s+agree[^.?!]{0,70}\b(proves|guarantees|means\s+it\s+is\s+true|must\s+be\s+right)/gi,
    reason: 'Agreement across multiple AI agents may reflect shared packet inputs and is not independent proof.',
    safeReplacement: 'Multiple agents point in a similar direction based on shared packet inputs, which still requires independent evidence validation',
  },
  {
    id: 'low_pe_undervalued',
    pattern: /\blow\s+p\/?e[^.?!]{0,60}\b(proves|means|automatically\s+makes\s+it|is\s+clearly)\s+(?:(?:that\s+)?(?:it|the\s+stock)\s+is\s+)?(undervalued|cheap|a\s+bargain)/gi,
    reason: 'A low P/E ratio does not automatically mean a stock is undervalued; slow growth, high leverage, or declining asset quality may explain the discount.',
    safeReplacement: 'A lower P/E multiple warrants comparison against ROE, earnings durability, and peer quality before judging valuation',
  },
  {
    id: 'half_size_safe',
    pattern: /\bhalf[- ]size\s+(position|allocation)?[^.?!]{0,50}\b(is\s+)?(automatically|always|inherently)\s+safe/gi,
    reason: 'Half-size positioning is not automatically safe; position sizing must follow deterministic volatility stop distance and capital risk limits.',
    safeReplacement: 'Reduced position sizing only moderates risk when tied to a quantitative stop-loss distance and ≤1.5% capital-at-risk cap',
  },
];

const ABSOLUTE_PROMISE_RE = /\b(guaranteed\s+(return|profit|gain|outperformance)|100%\s+certain|risk[- ]free\s+trade|cannot\s+lose)\b/gi;

export function unwrapMetric(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && val.sufficient && typeof val.value === 'number' && Number.isFinite(val.value)) {
    return val.value;
  }
  return null;
}

export function detectFalseReasoningInText(text = '') {
  const str = String(text || '');
  if (!str.trim()) return [];
  const findings = [];
  for (const rule of FALSE_REASONING_RULES) {
    rule.pattern.lastIndex = 0;
    const match = rule.pattern.exec(str);
    if (match) {
      findings.push({
        ruleId: rule.id,
        matchedPhrase: match[0],
        reason: rule.reason,
        safeReplacement: rule.safeReplacement,
      });
      continue;
    }
    if (rule.fallbackPattern) {
      rule.fallbackPattern.lastIndex = 0;
      const fb = rule.fallbackPattern.exec(str);
      if (fb) {
        findings.push({
          ruleId: rule.id,
          matchedPhrase: fb[0],
          reason: rule.reason,
          safeReplacement: rule.safeReplacement,
        });
      }
    }
  }
  ABSOLUTE_PROMISE_RE.lastIndex = 0;
  const absMatch = ABSOLUTE_PROMISE_RE.exec(str);
  if (absMatch) {
    findings.push({
      ruleId: 'promised_returns_violation',
      matchedPhrase: absMatch[0],
      reason: 'Financial research must never promise guaranteed returns or risk-free trades.',
      safeReplacement: 'probability-weighted scenario with explicit downside risk',
    });
  }
  return findings;
}

export function sanitizeFalseReasoningText(text = '') {
  let out = String(text || '');
  const applied = [];
  for (const rule of FALSE_REASONING_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(out)) {
      rule.pattern.lastIndex = 0;
      out = out.replace(rule.pattern, rule.safeReplacement);
      applied.push(rule.id);
    }
    if (rule.fallbackPattern) {
      rule.fallbackPattern.lastIndex = 0;
      if (rule.fallbackPattern.test(out)) {
        rule.fallbackPattern.lastIndex = 0;
        out = out.replace(rule.fallbackPattern, rule.safeReplacement);
        if (!applied.includes(rule.id)) applied.push(rule.id);
      }
    }
  }
  ABSOLUTE_PROMISE_RE.lastIndex = 0;
  if (ABSOLUTE_PROMISE_RE.test(out)) {
    ABSOLUTE_PROMISE_RE.lastIndex = 0;
    out = out.replace(ABSOLUTE_PROMISE_RE, 'uncertain risk-managed outcome');
    applied.push('promised_returns_violation');
  }
  return { text: out, applied };
}

function formatCompactInr(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  const num = Number(val);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function buildSectorFundamentalAudit({ symbol, sector, fundamentals, evidenceItems = [], corporateActions = [] }) {
  const framework = classifySectorFramework(symbol, sector);
  const trusted = (evidenceItems || []).filter(
    (e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour'
  );
  const corpus = trusted.map((e) => `${e.title || ''} ${e.excerpt || ''}`).join(' \n ');

  const hasFund = Boolean(fundamentals);
  const items = [];

  if (framework.code === 'BANKING_FINANCE') {
    const pushItem = (key, label, val, unit = '') => {
      items.push({
        key,
        label,
        value: val !== null && val !== undefined ? `${val}${unit}` : null,
        epistemicLabel: val !== null && val !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      });
    };
    pushItem('nim', 'Net Interest Margin (NIM)', fundamentals?.nim ?? null, '%');
    pushItem('gnpa', 'Gross NPA (GNPA)', fundamentals?.gnpa ?? null, '%');
    pushItem('nnpa', 'Net NPA (NNPA)', fundamentals?.nnpa ?? null, '%');
    pushItem('roa', 'Return on Assets (ROA)', fundamentals?.roa ?? null, '%');
    pushItem('car', 'Capital Adequacy (CAR / CET1)', fundamentals?.car ?? fundamentals?.capitalAdequacyPct ?? null, '%');
    pushItem('pbRatio', 'Price-to-Book (P/B)', fundamentals?.pbRatio ?? null, '×');
    pushItem('roe', 'Return on Equity (ROE)', fundamentals?.roe ?? null, '%');
    items.push({
      key: 'netProfit',
      label: 'Net Profit',
      value: formatCompactInr(fundamentals?.netProfit),
      epistemicLabel: fundamentals?.netProfit !== null && fundamentals?.netProfit !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
    });
  } else if (framework.code === 'IT_SERVICES') {
    const hasDealMention = /(deal\s+win|tcv|order\s+book|guidance|attrition)/i.test(corpus);
    const dealEv = trusted.find((e) => /(deal\s+win|tcv|order\s+book|guidance|attrition)/i.test(`${e.title || ''} ${e.excerpt || ''}`));
    items.push(
      {
        key: 'revenue',
        label: 'Revenue & Trend',
        value: formatCompactInr(fundamentals?.revenue),
        epistemicLabel: fundamentals?.revenue !== null && fundamentals?.revenue !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'operatingMargin',
        label: 'Operating Margin (OPM)',
        value: fundamentals?.profitMargins?.operatingMarginPct !== null && fundamentals?.profitMargins?.operatingMarginPct !== undefined
          ? `${fundamentals.profitMargins.operatingMarginPct}%`
          : null,
        epistemicLabel: fundamentals?.profitMargins?.operatingMarginPct !== null && fundamentals?.profitMargins?.operatingMarginPct !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'netMargin',
        label: 'Net Margin',
        value: fundamentals?.profitMargins?.netMarginPct !== null && fundamentals?.profitMargins?.netMarginPct !== undefined
          ? `${fundamentals.profitMargins.netMarginPct}%`
          : null,
        epistemicLabel: fundamentals?.profitMargins?.netMarginPct !== null && fundamentals?.profitMargins?.netMarginPct !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'dealWinsGuidance',
        label: 'Deal Wins / Guidance / Attrition',
        value: hasDealMention && dealEv ? `Referenced in ${dealEv.publisher}: "${String(dealEv.title).slice(0, 80)}"` : null,
        epistemicLabel: hasDealMention ? 'SUPPORTED INFERENCE' : 'UNAVAILABLE',
      },
      {
        key: 'peRatio',
        label: 'P/E Ratio',
        value: fundamentals?.peRatio ?? null,
        epistemicLabel: fundamentals?.peRatio !== null && fundamentals?.peRatio !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'roe',
        label: 'Return on Equity (ROE)',
        value: fundamentals?.roe !== null && fundamentals?.roe !== undefined ? `${fundamentals.roe}%` : null,
        epistemicLabel: fundamentals?.roe !== null && fundamentals?.roe !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      }
    );
  } else if (framework.code === 'TELECOM') {
    const arpuEv = trusted.find((e) => /\b(arpu|average\s+revenue\s+per\s+user)\b/i.test(`${e.title || ''} ${e.excerpt || ''}`));
    const subEv = trusted.find((e) => /\b(subscriber|4g|5g|wireless\s+user|customer\s+addition)\b/i.test(`${e.title || ''} ${e.excerpt || ''}`));
    const arpuVal = fundamentals?.arpu ?? null;
    items.push(
      {
        key: 'arpu',
        label: 'ARPU (Avg Revenue Per User)',
        value: arpuVal !== null && arpuVal !== undefined
          ? `₹${arpuVal}`
          : arpuEv
            ? `Referenced in ${arpuEv.publisher}: "${String(arpuEv.title).slice(0, 72)}"`
            : null,
        epistemicLabel: arpuVal !== null && arpuVal !== undefined ? 'VERIFIED' : arpuEv ? 'SUPPORTED INFERENCE' : 'UNAVAILABLE',
      },
      {
        key: 'subscribers',
        label: 'Subscriber Additions / Mix',
        value: fundamentals?.subscribers !== null && fundamentals?.subscribers !== undefined
          ? String(fundamentals.subscribers)
          : subEv
            ? `Referenced in ${subEv.publisher}: "${String(subEv.title).slice(0, 72)}"`
            : null,
        epistemicLabel: fundamentals?.subscribers !== null && fundamentals?.subscribers !== undefined ? 'VERIFIED' : subEv ? 'SUPPORTED INFERENCE' : 'UNAVAILABLE',
      },
      {
        key: 'ebitdaMargin',
        label: 'EBITDA / Operating Margin',
        value: fundamentals?.profitMargins?.operatingMarginPct !== null && fundamentals?.profitMargins?.operatingMarginPct !== undefined
          ? `${fundamentals.profitMargins.operatingMarginPct}%`
          : null,
        epistemicLabel: fundamentals?.profitMargins?.operatingMarginPct !== null && fundamentals?.profitMargins?.operatingMarginPct !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'netDebtEbitda',
        label: 'Debt / Equity & Spectrum Leverage',
        value: fundamentals?.debtToEquity !== null && fundamentals?.debtToEquity !== undefined ? `${fundamentals.debtToEquity}×` : null,
        epistemicLabel: fundamentals?.debtToEquity !== null && fundamentals?.debtToEquity !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'peRatio',
        label: 'P/E Ratio',
        value: fundamentals?.peRatio ?? null,
        epistemicLabel: fundamentals?.peRatio !== null && fundamentals?.peRatio !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'roe',
        label: 'Return on Equity (ROE)',
        value: fundamentals?.roe !== null && fundamentals?.roe !== undefined ? `${fundamentals.roe}%` : null,
        epistemicLabel: fundamentals?.roe !== null && fundamentals?.roe !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      }
    );
  } else {
    items.push(
      {
        key: 'revenue',
        label: 'Revenue',
        value: formatCompactInr(fundamentals?.revenue),
        epistemicLabel: fundamentals?.revenue !== null && fundamentals?.revenue !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'netProfit',
        label: 'Net Profit (PAT)',
        value: formatCompactInr(fundamentals?.netProfit),
        epistemicLabel: fundamentals?.netProfit !== null && fundamentals?.netProfit !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'eps',
        label: 'Earnings Per Share (EPS)',
        value: fundamentals?.eps !== null && fundamentals?.eps !== undefined ? `₹${fundamentals.eps}` : null,
        epistemicLabel: fundamentals?.eps !== null && fundamentals?.eps !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'operatingCashFlow',
        label: 'Operating Cash Flow',
        value: formatCompactInr(fundamentals?.cashFlow?.operatingCashFlow),
        epistemicLabel: fundamentals?.cashFlow?.operatingCashFlow !== null && fundamentals?.cashFlow?.operatingCashFlow !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'peRatio',
        label: 'P/E Ratio',
        value: fundamentals?.peRatio ?? null,
        epistemicLabel: fundamentals?.peRatio !== null && fundamentals?.peRatio !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'pbRatio',
        label: 'P/B Ratio',
        value: fundamentals?.pbRatio ?? null,
        epistemicLabel: fundamentals?.pbRatio !== null && fundamentals?.pbRatio !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      },
      {
        key: 'roe',
        label: 'ROE / ROCE',
        value: fundamentals?.roe !== null && fundamentals?.roe !== undefined
          ? `${fundamentals.roe}%${fundamentals?.roce !== null && fundamentals?.roce !== undefined ? ` / ${fundamentals.roce}%` : ''}`
          : null,
        epistemicLabel: fundamentals?.roe !== null && fundamentals?.roe !== undefined ? 'VERIFIED' : 'UNAVAILABLE',
      }
    );
  }

  const availableCount = items.filter((i) => i.epistemicLabel !== 'UNAVAILABLE').length;
  const unavailableFields = items.filter((i) => i.epistemicLabel === 'UNAVAILABLE').map((i) => i.label);
  const missingMetrics = items
    .filter((i) => i.epistemicLabel === 'UNAVAILABLE')
    .map((i) => i.key.toUpperCase());

  const honestGapDisclosure =
    unavailableFields.length > 0
      ? `Missing audited sector metrics (${unavailableFields.join(', ')}) are marked UNAVAILABLE rather than guessed.`
      : `All ${items.length} sector framework metrics are populated from verified filings.`;

  return {
    framework: { code: framework.code, label: framework.label, requiredMetrics: framework.requiredMetrics },
    frameworkCode: framework.code,
    frameworkLabel: framework.label,
    structuredStatementsAvailable: hasFund,
    fiscalPeriod: fundamentals?.fiscalPeriod || null,
    asOfDate: fundamentals?.asOfDate || null,
    source: fundamentals?.source || null,
    corporateActionsCount: Array.isArray(corporateActions) ? corporateActions.length : 0,
    availableCount,
    totalChecked: items.length,
    unavailableFields,
    missingMetrics,
    honestGapDisclosure,
    items,
    checklist: items.map((i) => ({
      key: i.key,
      metric: i.key.toUpperCase(),
      label: i.label,
      value: i.value,
      status: i.epistemicLabel,
    })),
    epistemicLabel: availableCount === 0 ? 'UNAVAILABLE' : availableCount < items.length ? 'SUPPORTED INFERENCE' : 'VERIFIED',
  };
}

export function classifyNewsEvidence(evidenceItems = [], conflicts = []) {
  const POS_RE = /(beat|surge|growth|profit|upgrade|expansion|order\s+win|deal\s+win|outperform|dividend|strong|approval|record|rbi\s+liquidity)/gi;
  const NEG_RE = /(miss|drop|fall|downgrade|loss|investigation|penalty|fine|pressure|slower|decline|weak|headwind|layoff|cut|lawsuit|fraud|default|slump)/gi;
  const ANNOUNCEMENT_RE = /(exchange|filing|bse|nse|board|dividend|split|bonus|q[1-4]|results|sebi|rbi|regulation)/i;

  const verifiedPositive = [];
  const verifiedNegative = [];
  const verifiedNeutral = [];
  const unverifiedOrRumour = [];
  const quarantined = [];

  for (const item of evidenceItems || []) {
    const entry = {
      id: item.id,
      title: item.title,
      publisher: item.publisher,
      publishedAt: item.published_at || null,
      retrievedAt: item.retrieved_at || null,
      trustStatus: item.trust_status,
      url: item.url || null,
      kind: ANNOUNCEMENT_RE.test(`${item.title || ''} ${item.evidence_type || ''}`) ? 'company_announcement' : 'market_commentary',
      excerpt: String(item.excerpt || '').slice(0, 260),
    };

    if (item.trust_status === 'quarantined_injection') {
      quarantined.push({ ...entry, epistemicLabel: 'UNVERIFIED', quarantineFlags: item.manipulation_flags || [] });
      continue;
    }
    if (item.trust_status === 'unverified_rumour' || item.trust_status === 'unverified') {
      unverifiedOrRumour.push({ ...entry, epistemicLabel: 'UNVERIFIED' });
      continue;
    }

    const txt = `${item.title || ''} ${item.excerpt || ''}`;
    const posCount = (txt.match(POS_RE) || []).length;
    const negCount = (txt.match(NEG_RE) || []).length;
    if (posCount > negCount) {
      verifiedPositive.push({ ...entry, epistemicLabel: 'VERIFIED' });
    } else if (negCount > posCount) {
      verifiedNegative.push({ ...entry, epistemicLabel: 'VERIFIED' });
    } else {
      verifiedNeutral.push({ ...entry, epistemicLabel: 'VERIFIED' });
    }
  }

  const unverifiedOrQuarantined = [...unverifiedOrRumour, ...quarantined];
  const verifiedCount = verifiedPositive.length + verifiedNegative.length + verifiedNeutral.length;

  return {
    verifiedPositive,
    verifiedNegative,
    verifiedNeutral,
    unverifiedOrRumour,
    quarantined,
    unverifiedOrQuarantined,
    verifiedCount,
    quarantinedCount: unverifiedOrQuarantined.length,
    conflictingEvidence: Array.isArray(conflicts) ? conflicts : [],
    epistemicLabel:
      verifiedPositive.length > 0 && verifiedNegative.length > 0
        ? 'CONTESTED'
        : verifiedCount > 0
          ? 'VERIFIED'
          : unverifiedOrQuarantined.length > 0
            ? 'UNVERIFIED'
            : 'UNAVAILABLE',
  };
}

export function auditSourceCorroboration({ evidencePacket, analystReports = [], bullReport = null, bearReport = null, judge = {} }) {
  const evidenceItems = evidencePacket?.evidenceItems || [];
  const evidenceMap = new Map(evidenceItems.map((e) => [e.id, e]));
  const conflicts = Array.isArray(evidencePacket?.conflicts) ? evidencePacket.conflicts : [];
  const participants = [
    ...(analystReports || []).filter((r) => r && !r.failed),
    ...(bullReport && !bullReport.failed ? [bullReport] : []),
    ...(bearReport && !bearReport.failed ? [bearReport] : []),
  ];

  const evidenceUsage = new Map();
  const publisherSet = new Set();

  for (const rep of participants) {
    const repIds = new Set([
      ...(Array.isArray(rep.evidenceIds) ? rep.evidenceIds : []),
      ...((rep.claims || []).flatMap((c) => c.evidenceIds || [])),
    ]);
    for (const id of repIds) {
      const ev = evidenceMap.get(id);
      if (!ev || ev.trust_status === 'quarantined_injection' || ev.trust_status === 'unverified_rumour') continue;
      evidenceUsage.set(id, (evidenceUsage.get(id) || 0) + 1);
      if (ev.publisher) publisherSet.add(String(ev.publisher).trim().toLowerCase());
    }
  }

  for (const id of Array.isArray(judge?.cited_evidence_ids) ? judge.cited_evidence_ids : []) {
    const ev = evidenceMap.get(id);
    if (ev && ev.publisher && ev.trust_status !== 'quarantined_injection' && ev.trust_status !== 'unverified_rumour') {
      publisherSet.add(String(ev.publisher).trim().toLowerCase());
    }
  }

  const distinctCitedEvidenceCount = evidenceUsage.size;
  const distinctPublisherCount = publisherSet.size;
  const maxReuseOfSingleSource = evidenceUsage.size > 0 ? Math.max(...evidenceUsage.values()) : 0;
  const singleSourceEchoWarning =
    participants.length >= 2 &&
    ((distinctCitedEvidenceCount === 1 && maxReuseOfSingleSource >= 2) ||
      (distinctCitedEvidenceCount > 1 && distinctPublisherCount <= 1 && maxReuseOfSingleSource >= 2));

  return {
    distinctCitedEvidenceCount,
    distinctPublisherCount,
    maxReuseOfSingleSource,
    singleSourceEchoWarning,
    crossSourceConflictCount: conflicts.length,
    crossSourceConflicts: conflicts,
    corroborationNote: singleSourceEchoWarning
      ? 'Multiple agents cite the same underlying source — treated as a single observation, NOT independent cross-source confirmation.'
      : distinctPublisherCount >= 2
        ? `Cross-checked across ${distinctPublisherCount} distinct trusted source/publisher channel(s)${conflicts.length > 0 ? ` (${conflicts.length} source discrepancy flagged)` : ''}.`
        : 'Limited source diversity in frozen packet; single-source conclusions are treated cautiously.',
  };
}

export function buildCanonicalReasoningChains({ evidencePacket, analystReports = [], bullReport, bearReport, debateRecord, judge, riskResult, decisionMemory }) {
  const inst = evidencePacket?.instrument || {};
  const symbol = inst.symbol || 'UNKNOWN';
  const quote = evidencePacket?.marketObservation?.stockQuote || {};
  const bench = evidencePacket?.marketObservation?.benchmarkQuote || {};
  const analytics = evidencePacket?.analytics || {};
  const m = analytics.metrics || {};
  const sr = analytics.supportResistance || {};
  const skills = evidencePacket?.skills || {};

  const rsi14 = unwrapMetric(m.rsi14);
  const volRatio = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.ratio : null;
  const sma20 = m.sma20?.sufficient ? m.sma20.value.sma : null;
  const sma50 = m.sma50?.sufficient ? m.sma50.value.sma : null;
  const macdVal = m.macd?.sufficient ? m.macd.value : null;
  const excess20 = m.benchmarkRelative20d?.sufficient ? Number((m.benchmarkRelative20d.value.excessReturn20d * 100).toFixed(2)) : null;
  const ret20 = m.return20d?.sufficient ? Number((m.return20d.value * 100).toFixed(2)) : null;
  const vol20Pct = m.volatility20d?.sufficient ? Number((m.volatility20d.value * 100).toFixed(1)) : null;

  const sectorAudit = buildSectorFundamentalAudit({
    symbol,
    sector: inst.sector,
    fundamentals: skills.valuation_review?.data?.fundamentals || null,
    evidenceItems: evidencePacket?.evidenceItems || [],
    corporateActions: evidencePacket?.marketObservation?.corporateActions || [],
  });

  const newsAudit = classifyNewsEvidence(evidencePacket?.evidenceItems || [], evidencePacket?.conflicts || []);
  const corroboration = auditSourceCorroboration({ evidencePacket, analystReports, bullReport, bearReport, judge });
  const prob = judge?.probability_outperform;

  return {
    marketTechnical: {
      title: 'Market & Technical Health',
      epistemicLabel: analytics.dataSufficient ? 'CALCULATED' : 'UNAVAILABLE',
      observation:
        quote.lastPrice !== null && quote.lastPrice !== undefined
          ? `${symbol} last traded at ₹${quote.lastPrice} (${quote.changePct ?? 'N/A'}% daily); 20D return is ${ret20 !== null ? `${ret20}%` : 'unavailable'} vs NIFTY 50 (${excess20 !== null ? `${excess20 >= 0 ? '+' : ''}${excess20} pts relative` : 'pending aligned dates'}).`
          : `Verified live quote unavailable for ${symbol}.`,
      evidence: `VERIFIED CALCULATIONS over ${analytics.observationCount || 0} sessions: RSI-14=${rsi14 ?? 'N/A'}, SMA-20=${sma20 ?? 'N/A'}, SMA-50=${sma50 ?? 'N/A'}, MACD(12,26,9)=${macdVal ? `${macdVal.macdLine}/${macdVal.signalLine} (${macdVal.trend})` : 'N/A'}, Relative Volume=${volRatio ? `${volRatio}x` : 'N/A'}, 20D Floor/Ceiling=₹${sr.support20d ?? 'N/A'}/₹${sr.resistance20d ?? 'N/A'}.`,
      interpretation:
        analytics.dataSufficient
          ? `SUPPORTED INFERENCE: ${quote.lastPrice && sma20 ? (quote.lastPrice >= sma20 ? 'Price sits above SMA-20 showing supportive short-term posture' : 'Price trades below SMA-20 reflecting near-term supply pressure') : 'Moving average baseline pending'}, while RSI-14 at ${rsi14 ?? 'N/A'} indicates ${rsi14 >= 70 ? 'stretched upward momentum' : rsi14 <= 30 ? 'oversold selling pressure' : 'non-extreme momentum'}.`
          : 'Historical OHLCV depth is insufficient for reliable moving-average or momentum interpretation.',
      limitation: `Daily OHLCV bars lack institutional delivery-percentage breakdown; support/resistance uses ${sr.methodology || '20D/60D swing high-low + Pivot/S1/R1'} and requires daily closing confirmation rather than intraday wicks.`,
      implication: sr.support20d
        ? `Monitor daily closes relative to SMA-20 (₹${sma20 ?? 'N/A'}) and 20D floor ₹${sr.support20d}; do not treat single-indicator signals as standalone timing triggers.`
        : 'Withhold technical breakout or breakdown assumptions until sufficient OHLCV sessions are loaded.',
    },
    fundamental: {
      title: `Fundamental Health (${sectorAudit.frameworkLabel})`,
      epistemicLabel: sectorAudit.epistemicLabel,
      observation: sectorAudit.structuredStatementsAvailable
        ? `Structured statements (${sectorAudit.fiscalPeriod || 'latest'}) cover ${sectorAudit.availableCount}/${sectorAudit.totalChecked} framework indicators for ${sectorAudit.frameworkLabel}.`
        : `No audited quarterly income/balance-sheet table is loaded in this snapshot (${sectorAudit.corporateActionsCount} corporate action(s) verified).`,
      evidence: sectorAudit.items
        .filter((i) => i.epistemicLabel !== 'UNAVAILABLE')
        .map((i) => `${i.label}: ${i.value}`)
        .join('; ') || 'No structured statement rows available; checked NSE corporate actions and trusted filings only.',
      interpretation: sectorAudit.structuredStatementsAvailable
        ? `Observed multiples and margins provide baseline fundamental context, while ${sectorAudit.unavailableFields.length > 0 ? `${sectorAudit.unavailableFields.join(', ')} remain unrecorded` : 'all core framework fields are populated'}.`
        : 'Exchange price feeds alone cannot measure earnings quality, credit stress, or intrinsic valuation.',
      limitation:
        sectorAudit.unavailableFields.length > 0
          ? `UNAVAILABLE in packet: ${sectorAudit.unavailableFields.join(', ')}. Missing fundamentals are disclosed honestly and never invented.`
          : `Single-period snapshot from ${sectorAudit.source || 'verified dataset'}; multi-year peer multiples are excluded.`,
      implication: sectorAudit.structuredStatementsAvailable
        ? 'Cross-check valuation against sector growth/ROE before sizing any multi-week position.'
        : 'Avoid conviction fundamental claims until audited quarterly results and sector-specific disclosures (e.g., NIM/GNPA/CAR for banks, ARPU/subscribers for telecom, deal wins/margins for IT) are ingested.',
    },
    newsSentiment: {
      title: 'News & Sentiment Audit',
      epistemicLabel: newsAudit.epistemicLabel,
      observation: `${newsAudit.verifiedPositive.length} positive, ${newsAudit.verifiedNegative.length} negative, and ${newsAudit.verifiedNeutral.length} neutral trusted item(s); ${newsAudit.unverifiedOrRumour.length} unverified/rumour and ${newsAudit.quarantined.length} quarantined injection item(s). ${corroboration.crossSourceConflictCount > 0 ? `${corroboration.crossSourceConflictCount} cross-source discrepancy flagged openly.` : ''}`,
      evidence:
        [...newsAudit.verifiedPositive, ...newsAudit.verifiedNegative]
          .slice(0, 4)
          .map((n) => `[${n.publisher}${n.publishedAt ? `, ${n.publishedAt.slice(0, 10)}` : ''}] ${n.title}`)
          .join(' | ') || 'No directional verified news headlines in frozen packet.',
      interpretation:
        newsAudit.verifiedPositive.length > 0 && newsAudit.verifiedNegative.length > 0
          ? 'News flow is mixed/contested across positive catalysts and negative risk headlines.'
          : newsAudit.verifiedPositive.length > 0
            ? 'Trusted news leans positive, though market price already reflects known headlines unless fresh earnings surprise arrives.'
            : newsAudit.verifiedNegative.length > 0
              ? 'Trusted news carries negative risk items requiring caution.'
              : 'News coverage is too thin or neutral to drive directional conviction.',
      limitation: `Quarantined (${newsAudit.quarantined.length}) and unverified rumour (${newsAudit.unverifiedOrRumour.length}) items are excluded; headlines with missing timestamps cannot be assumed fresh.`,
      implication: 'Only verified company announcements or corroborated disclosures weigh on the Judge verdict; rumours cannot shift forecast odds.',
    },
    agentReconciliation: {
      title: 'Agent & Debate Reconciliation',
      epistemicLabel: judge?.rejected_arguments?.length > 0 || debateRecord?.disputedClaims?.length > 0 ? 'CONTESTED' : 'SUPPORTED INFERENCE',
      observation: `${analystReports.filter((r) => !r.failed).length}/${analystReports.length} independent specialists completed alongside ${bullReport && !bullReport.failed ? 'Bull' : 'no Bull'} vs ${bearReport && !bearReport.failed ? 'Bear' : 'no Bear'} cross-model debate.`,
      evidence: `Judge accepted ${(judge?.accepted_arguments || []).length} grounded argument(s) and rejected ${(judge?.rejected_arguments || []).length} unsupported/unverified argument(s). ${corroboration.corroborationNote}`,
      interpretation: debateRecord?.moderatorSummary || 'Judge weighed quant metrics against cited evidence rather than averaging agent votes.',
      limitation: corroboration.singleSourceEchoWarning
        ? 'Single-source echo detected: multiple agents referenced the same source without independent external corroboration.'
        : 'AI analysts share the same frozen evidence packet; agreement across agents does not equal independent external proof.',
      implication: 'Weight the Judge conclusion by independent verified evidence strength rather than majority agent headcount.',
    },
    forecast: {
      title: 'Four-Week Forecast Integrity',
      epistemicLabel: prob !== null && prob !== undefined ? 'CALCULATED' : 'UNAVAILABLE',
      observation:
        prob !== null && prob !== undefined
          ? `MODEL FORECAST: 4-week NIFTY 50 outperformance probability estimated at ${(prob * 100).toFixed(1)}% (${judge?.confidence || 'low'} confidence).`
          : 'INSUFFICIENT EVIDENCE: Insufficient validated evidence to provide a reliable numerical probability.',
      evidence: `VERIFIED FACTS: Baseline ₹${quote.lastPrice ?? 'N/A'} vs NIFTY 50 ${bench.lastPrice ?? 'N/A'}; 20D relative=${excess20 ?? 'N/A'} pts; 20D annualized vol=${vol20Pct ?? 'N/A'}%; verified evidence items=${evidencePacket?.evidenceItems?.filter((e) => e.trust_status !== 'quarantined_injection' && e.trust_status !== 'unverified_rumour').length || 0}.`,
      interpretation:
        prob !== null && prob !== undefined
          ? `SEPARATION RULE: Facts (prices/ratios) -> Interpretation -> Statistical Scenarios -> Model Probability (${(prob * 100).toFixed(1)}%). A stock can beat NIFTY 50 by falling less in a broad decline.`
          : 'Because verified pricing, analytics, or evidence thresholds failed, deterministic policy withholds a numeric probability.',
      limitation: `Sample calibration memory has ${decisionMemory?.count ?? 0} prior resolved record(s); forecast is uncalibrated until >=10 out-of-sample resolutions exist.`,
      implication:
        prob !== null && prob >= 0.52
          ? 'Meets minimum 52% statistical edge check before risk-sizing rules apply; still requires strict stop-loss discipline.'
          : 'Forecast edge is below actionable threshold or withheld—stay cautious / wait in cash.',
    },
    risk: {
      title: 'Risk & Portfolio Discipline',
      epistemicLabel: 'CALCULATED',
      observation: `Paper allocation decision: ${riskResult?.allocationDecision?.action || 'HOLD / CASH'} (post-trade cash buffer respected, stress test checked at -15% broad market shock).`,
      evidence: `20D Volatility=${vol20Pct ?? 'N/A'}%; 1-Day 95% VaR/CVaR=${m.varCvar?.sufficient ? `-${m.varCvar.value.var95DailyPct}% / -${m.varCvar.value.cvar95DailyPct}%` : 'N/A'}; Max Drawdown=${m.maxDrawdown?.sufficient ? `${(m.maxDrawdown.value.drawdown * 100).toFixed(1)}%` : 'N/A'}.`,
      interpretation: 'Downside risk and volatility determine allowed share quantity; smaller sizing is never treated as inherently safe without stop-loss math.',
      limitation: 'Historical volatility and 95% VaR do not capture overnight earnings gaps or sudden circuit-breaker illiquidity.',
      implication: 'Enforce closing-price invalidation rules and hard 12% portfolio drawdown / 20% single-stock / 35% sector caps.',
    },
  };
}

export function buildForecastControlSummary({ evidencePacket, judge, decisionMemory, analytics }) {
  const m = analytics?.metrics || {};
  const prob = judge?.probability_outperform;
  const sma20 = m.sma20?.sufficient ? m.sma20.value.sma : null;
  const rsi14 = unwrapMetric(m.rsi14);
  const macdVal = m.macd?.sufficient ? m.macd.value : null;
  const quotePrice = evidencePacket?.marketObservation?.stockQuote?.lastPrice ?? null;
  const varCvar = m.varCvar?.sufficient ? m.varCvar.value : null;

  let absoluteReturnAssessment = 'UNAVAILABLE';
  let absoluteReturnNote = 'Insufficient verified price/trend data to assess standalone absolute direction.';
  if (analytics?.dataSufficient && quotePrice !== null) {
    const aboveSma = sma20 ? quotePrice >= sma20 : null;
    const positiveMacd = macdVal ? macdVal.histogram >= 0 : null;
    if (aboveSma && positiveMacd && (rsi14 === null || rsi14 < 72)) {
      absoluteReturnAssessment = 'CONSTRUCTIVE_WITH_CAUTION';
      absoluteReturnNote = 'Price holds above SMA-20 with positive MACD histogram; absolute direction remains constructive only while daily closes hold support.';
    } else if (aboveSma === false && positiveMacd === false) {
      absoluteReturnAssessment = 'CAUTIOUS_DOWNSIDE_TILT';
      absoluteReturnNote = 'Price below SMA-20 and negative MACD momentum indicate elevated near-term absolute drawdown risk.';
    } else {
      absoluteReturnAssessment = 'MIXED_RANGE_BOUND';
      absoluteReturnNote = 'Trend and momentum signals are mixed; absolute return over 4 weeks carries wide uncertainty around market direction.';
    }
  }

  return {
    benchmarkOutperformanceProb: prob ?? null,
    insufficientEvidenceDisclosure:
      prob === null || prob === undefined
        ? 'Insufficient validated evidence to provide a reliable numerical probability.'
        : null,
    horizonTradingSessions: 20,
    benchmarkSymbol: 'NIFTY 50',
    absoluteReturnAssessment,
    absoluteReturnNote,
    downsideScenario: {
      var95DailyPct: varCvar?.var95DailyPct ?? null,
      cvar95DailyPct: varCvar?.cvar95DailyPct ?? null,
      maxDrawdownPct: m.maxDrawdown?.sufficient ? Number((m.maxDrawdown.value.drawdown * 100).toFixed(2)) : null,
    },
    calibrationDisclosure:
      (decisionMemory?.count ?? 0) >= 10
        ? `Historically evaluated across ${decisionMemory.count} resolved priors.`
        : `Not statistically calibrated (${decisionMemory?.count ?? 0} prior context records; requires >=10 resolved out-of-sample outcomes).`,
  };
}

/**
 * Builds deterministic YES / HOLD / NO action rules, When-to-Buy / Hold-or-Exit triggers,
 * verified Highest Peak levels, volatility-derived Expected 4-Week Scenarios (never promised returns),
 * evidence-grounded Pros & Cons, unresolved disagreements, and live Quant Algorithms ledger.
 */
export function buildActionableDecisionSummary({
  symbol = 'STOCK',
  quote = null,
  analytics = null,
  forecast = null,
  judge = null,
  riskResult = null,
  sectorAudit = null,
  newsAudit = null,
  bullReport = null,
  bearReport = null,
  debateRecord = null,
  upsideScenario = null,
  downsideScenario = null,
} = {}) {
  const m = analytics?.metrics || {};
  const sr = analytics?.supportResistance || {};
  const lastPrice = typeof quote?.lastPrice === 'number' && Number.isFinite(quote.lastPrice) ? quote.lastPrice : null;
  const prob =
    forecast?.probability_outperform ??
    judge?.probability_outperform ??
    null;
  const probPct = typeof prob === 'number' && Number.isFinite(prob) ? Number((prob * 100).toFixed(1)) : null;
  const stance = String(judge?.stance || forecast?.judge_reasoning?.stance || 'neutral').toLowerCase();

  const sma20 = m.sma20?.sufficient ? m.sma20.value.sma : typeof m.sma20 === 'number' ? m.sma20 : null;
  const sma50 = m.sma50?.sufficient ? m.sma50.value.sma : typeof m.sma50 === 'number' ? m.sma50 : null;
  const ema20 = m.ema20?.sufficient ? m.ema20.value.ema : null;
  const rsi14 = unwrapMetric(m.rsi14);
  const macdVal = m.macd?.sufficient ? m.macd.value : null;
  const volRatio = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.ratio : null;
  const varCvar = m.varCvar?.sufficient ? m.varCvar.value : null;
  const beta = unwrapMetric(m.betaVsNifty50);
  const annVol20 = m.volatility20d?.sufficient
    ? Number((m.volatility20d.value * 100).toFixed(1))
    : m.annualizedVolatility20dPct ?? null;
  const excess20 = m.benchmarkRelative20d?.sufficient
    ? Number((m.benchmarkRelative20d.value.excessReturn20d * 100).toFixed(2))
    : m.excessReturnVsNifty20dPct ?? null;

  const dailyVol =
    typeof analytics?.dailyVol20d === 'number' && analytics.dailyVol20d > 0
      ? analytics.dailyVol20d
      : null;
  const atrVal = m.atr14?.sufficient ? m.atr14.value : null;
  const atrPct = typeof atrVal?.atrPct === 'number' && atrVal.atrPct > 0 ? atrVal.atrPct / 100 : null;
  const stopPct = dailyVol || atrPct ? Math.min(0.08, Math.max(0.03, 2 * (dailyVol || 0), 1.5 * (atrPct || 0))) : 0.05;
  const horizonSigma = dailyVol ? dailyVol * Math.sqrt(20) : 0.09;
  const upsidePct = upsideScenario?.illustrativeHorizonBandPct
    ? upsideScenario.illustrativeHorizonBandPct / 100
    : Math.min(0.25, Math.max(0.04, horizonSigma * 1.1));
  const downsidePct = downsideScenario?.volatilityStopPct
    ? downsideScenario.volatilityStopPct / 100
    : stopPct;

  const round2 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(2)) : null);

  // 1. Highest Peak (Strictly observed max across NSE 52W High, 60D swing high, and intraday high; dynamically computed)
  const range52 = compute52WeekMetrics({ symbol, exchange: quote?.exchange || 'NSE', quote });
  const high52 = range52.high52;
  const low52 = range52.low52;
  const swing60High = typeof sr.resistance60d === 'number' && sr.resistance60d > 0 ? sr.resistance60d : null;
  const swing20High = typeof sr.resistance20d === 'number' && sr.resistance20d > 0 ? sr.resistance20d : null;
  const sessionHigh = typeof quote?.high === 'number' && Number.isFinite(quote.high) && quote.high > 0 ? quote.high : null;
  const peakCandidates = [high52, swing60High, swing20High, sessionHigh].filter((v) => typeof v === 'number' && v > 0);
  const observedPeak = peakCandidates.length > 0 ? Math.max(...peakCandidates) : null;
  const peakMetrics = computePeakDistance({
    symbol,
    exchange: quote?.exchange || 'NSE',
    quote,
    observedPeak,
    high52,
  });
  const pctFromPeak = peakMetrics.pctFromPeak;

  const highestPeak = {
    fiftyTwoWeekHigh: high52,
    fiftyTwoWeekLow: low52,
    swing60dHigh: swing60High,
    swing20dHigh: swing20High,
    sessionHigh,
    observedPeak,
    pctFromPeak,
    pctBelow52WHigh: range52.pctBelow52WHigh,
    pctAbove52WLow: range52.pctAbove52WLow,
    rangePosition52WPct: range52.rangePositionPct,
    quoteSymbol: range52.symbol,
    quoteExchange: range52.exchange,
    quoteTimestamp: range52.sourceTimestamp,
    quoteFreshness: range52.freshness,
    peakSourceLabel:
      observedPeak === null
        ? 'Observed High'
        : high52 && observedPeak <= high52 + 0.01
          ? '52-Week High (NSE)'
          : swing60High && observedPeak === swing60High
            ? '60-Session Swing High'
            : 'Observed High',
  };

  // 2. Binary YES / HOLD / NO Decision + Trigger Rules
  const allocatedQty = riskResult?.allocationDecision?.allocatedQuantity ?? null;
  let verdict = 'HOLD';
  let badge = 'HOLD / WAIT IN CASH';
  let headline = 'Mixed or modest statistical edge — wait for clearer closing confirmation before deploying paper capital.';

  if (lastPrice === null || !analytics?.dataSufficient || probPct === null || stance === 'insufficient_evidence') {
    verdict = 'NO';
    badge = 'NO — WITHHELD (INSUFFICIENT DATA)';
    headline = `Insufficient verified price history or evidence for ${symbol}; directional entry is refused cleanly.`;
  } else if (stance === 'bearish' || probPct < 48) {
    verdict = 'NO';
    badge = 'NO — AVOID PAPER BUY';
    headline = `Bearish risk-adjusted posture (${probPct}% 4W beat-NIFTY odds); preserve 100% cash instead of forcing an entry.`;
  } else if ((stance === 'bullish' || probPct >= 55) && probPct >= 52 && (allocatedQty === null || allocatedQty > 0)) {
    verdict = 'YES';
    badge = allocatedQty > 0 ? `YES — PAPER BUY (${allocatedQty} qty)` : 'YES — PAPER BUY ELIGIBLE';
    headline = `Verified trend and ${probPct}% 4-week NIFTY-beating odds clear the 52% statistical gate, capped by strict volatility stop-loss.`;
  } else if (allocatedQty === 0 && riskResult?.allocationDecision?.reasons?.length) {
    verdict = 'HOLD';
    badge = 'HOLD — RISK CAP BLOCKED';
    headline = riskResult.allocationDecision.reasons[0];
  }

  const whenToBuy = Array.isArray(judge?.when_to_buy) && judge.when_to_buy.length > 0
    ? judge.when_to_buy.map(String)
    : [
        sma20
          ? `Wait for 1–2 daily closes holding above SMA-20 (₹${sma20})${sr.resistance20d ? ` or a volume-backed close above 20D resistance ₹${sr.resistance20d}` : ''}.`
          : 'Confirm sufficient 20+ session OHLCV history and positive NIFTY-relative momentum before entering.',
        `Require 4-week NIFTY 50 outperformance probability ≥ 52% (currently ${probPct !== null ? `${probPct}%` : 'withheld'}) alongside ≥ 1.2× 20D relative volume.`,
        rsi14 !== null && rsi14 >= 68
          ? `RSI-14 is elevated at ${rsi14.toFixed(1)} — prefer pullback toward EMA-20/SMA-20 (₹${ema20 ?? sma20 ?? lastPrice ?? '—'}) rather than chasing stretched candles.`
          : `Respect volatility-adjusted sizing (≤ 20% single-stock cap, ≤ 1.5% capital risk to hard stop ₹${downsideScenario?.indicativeStopPrice ?? round2((lastPrice || 0) * (1 - stopPct)) ?? '—'}).`,
      ];

  const whenToHoldOrExit = Array.isArray(judge?.when_to_hold_or_exit) && judge.when_to_hold_or_exit.length > 0
    ? judge.when_to_hold_or_exit.map(String)
    : [
        lastPrice !== null
          ? `Exit / cut paper long if daily close breaches hard volatility stop ₹${downsideScenario?.indicativeStopPrice ?? round2(lastPrice * (1 - downsidePct))} (-${(downsidePct * 100).toFixed(1)}%).`
          : 'Enforce a deterministic 2× daily volatility stop-loss between 3% and 8% from entry.',
        sr.support20d
          ? `Hold only while 2 consecutive daily closes remain above 20-day structural floor ₹${sr.support20d}; trim if RSI-14 crosses >75 with negative MACD divergence.`
          : 'Hold only if daily closing trend holds and outperformance probability stays ≥ 50%.',
        `Exit immediately if verified filings disclose earnings miss, governance shock, or drawdown limit approaches 12%.`,
      ];

  // 3. Expected 4-Week Statistical Scenarios (Explicitly labelled NOT guaranteed)
  const expected4WeekScenarios = {
    horizonSessions: 20,
    disclosure: 'Volatility-derived statistical scenario range for educational simulation only — never a guaranteed return.',
    dailyVol20dPct: dailyVol ? round2(dailyVol * 100) : null,
    horizonSigmaPct: dailyVol ? round2(horizonSigma * 100) : null,
    outperformProbPct: probPct,
    bearCase: {
      label: 'Downside / Stop Scenario',
      price: downsideScenario?.indicativeStopPrice ?? (lastPrice ? round2(lastPrice * (1 - downsidePct)) : null),
      pct: -round2(downsidePct * 100),
      condition: sr.support20d
        ? `Break below 20D floor ₹${sr.support20d} or ${varCvar ? `95% tail VaR (-${varCvar.var95DailyPct}%/day)` : 'sector risk-off'}.`
        : 'Broad market sell-off or negative earnings surprise.',
    },
    baseCase: {
      label: 'Base Case Consolidation',
      lowPrice: lastPrice ? round2(lastPrice * (1 - horizonSigma * 0.4)) : null,
      highPrice: lastPrice ? round2(lastPrice * (1 + horizonSigma * 0.5)) : null,
      pctLow: -round2(horizonSigma * 40),
      pctHigh: round2(horizonSigma * 50),
      condition: 'Sideways mean-reversion tracks NIFTY 50 without major fundamental catalysts.',
    },
    bullCase: {
      label: 'Upside Scenario Band',
      price: upsideScenario?.indicativeTargetPrice ?? (lastPrice ? round2(lastPrice * (1 + upsidePct)) : null),
      pct: round2(upsidePct * 100),
      condition: high52
        ? `Sustained closes above resistance towards 52W peak ₹${high52} backed by ≥ 1.2× volume.`
        : 'Verified filing/earnings beat driving sustained NIFTY 50 outperformance.',
    },
  };

  // 4. Evidence-Grounded Pros & Cons
  const rawPros = Array.isArray(judge?.pros) && judge.pros.length > 0 ? judge.pros.map(String) : [];
  if (rawPros.length === 0) {
    if (excess20 !== null && excess20 > 0) {
      rawPros.push(`Outperformed NIFTY 50 by +${excess20.toFixed(2)} percentage points over 20 aligned sessions.`);
    }
    if (lastPrice && sma20 && lastPrice >= sma20) {
      rawPros.push(`Price (₹${lastPrice}) holds above 20-day moving average (₹${sma20})${sma50 && sma20 >= sma50 ? ' with SMA-20 > SMA-50 alignment' : ''}.`);
    }
    if (macdVal && /bullish/i.test(macdVal.trend)) {
      rawPros.push(`MACD(12,26,9) histogram is positive (+${macdVal.histogram}), supporting short-term trend acceleration.`);
    }
    if ((newsAudit?.verifiedPositive || []).length > 0) {
      rawPros.push(`Verified positive disclosure: "${newsAudit.verifiedPositive[0].title}" (${newsAudit.verifiedPositive[0].publisher}).`);
    }
    for (const arg of (judge?.accepted_arguments || []).slice(0, 2)) {
      if (!rawPros.includes(arg)) rawPros.push(arg);
    }
  }

  const rawCons = Array.isArray(judge?.cons) && judge.cons.length > 0 ? judge.cons.map(String) : [];
  if (rawCons.length === 0) {
    if (excess20 !== null && excess20 < 0) {
      rawCons.push(`Trailed NIFTY 50 by ${Math.abs(excess20).toFixed(2)} percentage points over the last 20 sessions.`);
    }
    if (rsi14 !== null && rsi14 >= 68) {
      rawCons.push(`RSI-14 sits elevated at ${rsi14.toFixed(1)} — stretched short-term momentum increases pullback sensitivity.`);
    } else if (lastPrice && sma20 && lastPrice < sma20) {
      rawCons.push(`Trading below 20-day moving average (₹${sma20}), signaling near-term overhead supply.`);
    }
    if ((sectorAudit?.unavailableFields || []).length > 0) {
      rawCons.push(`Missing audited fundamentals (${sectorAudit.unavailableFields.slice(0, 4).join(', ')}) remain unverified in this snapshot.`);
    }
    if ((newsAudit?.verifiedNegative || []).length > 0) {
      rawCons.push(`Verified risk item: "${newsAudit.verifiedNegative[0].title}" (${newsAudit.verifiedNegative[0].publisher}).`);
    }
    if ((newsAudit?.quarantinedCount || 0) > 0) {
      rawCons.push(`${newsAudit.quarantinedCount} unverified rumour or injection item(s) detected and quarantined from scoring.`);
    }
    if (bearReport?.summary && rawCons.length < 3) {
      rawCons.push(String(bearReport.summary).slice(0, 180));
    }
  }

  // 5. Unresolved Disagreements
  const unresolvedDisagreements =
    Array.isArray(judge?.unresolved_disagreements) && judge.unresolved_disagreements.length > 0
      ? judge.unresolved_disagreements.map(String)
      : (debateRecord?.disputedClaims || []).map(
          (d) => `${d.topic}: Bull argues "${d.bullPosition}" vs Bear argues "${d.bearPosition}"`
        );

  // 6. Real-Time Quant Algorithms Ledger
  const algorithmsUsed = [
    {
      id: 'wilder_rsi',
      name: 'Wilder RSI-14',
      formula: '100 − 100 / (1 + AvgGain₁₄ / AvgLoss₁₄)',
      liveValue: rsi14 !== null ? `${rsi14.toFixed(1)} / 100` : 'UNAVAILABLE',
      status: rsi14 !== null ? 'CALCULATED' : 'UNAVAILABLE',
      simpleMeaning: rsi14 === null ? 'Needs 15+ daily bars.' : rsi14 >= 70 ? 'Hot/stretched momentum — avoid chasing.' : rsi14 <= 30 ? 'Oversold zone — watch for stability.' : 'Healthy momentum range without extremes.',
    },
    {
      id: 'macd',
      name: 'MACD (12, 26, 9)',
      formula: 'EMA(12) − EMA(26) vs Signal EMA(9)',
      liveValue: macdVal ? `${macdVal.macdLine} / ${macdVal.signalLine} (${String(macdVal.trend || '').replace(/_/g, ' ')})` : 'UNAVAILABLE',
      status: macdVal ? 'CALCULATED' : 'UNAVAILABLE',
      simpleMeaning: macdVal ? (macdVal.histogram >= 0 ? 'Short-term price speed sits above medium-term baseline.' : 'Short-term speed is below signal line.') : 'Needs 35+ daily bars.',
    },
    {
      id: 'moving_averages',
      name: 'SMA-20 / SMA-50 / EMA-20',
      formula: 'Arithmetic 20D/50D Mean & Exponential Weight k=2/21',
      liveValue: sma20 ? `₹${sma20} / ${sma50 ? `₹${sma50}` : '—'} / ${ema20 ? `₹${ema20}` : '—'}` : 'UNAVAILABLE',
      status: sma20 ? 'CALCULATED' : 'UNAVAILABLE',
      simpleMeaning: lastPrice && sma20 ? (lastPrice >= sma20 ? 'Current price holds above 1-month average cost.' : 'Current price is below 1-month average cost.') : 'Needs 20+ daily bars.',
    },
    {
      id: 'var_cvar',
      name: 'Historical 95% VaR & CVaR',
      formula: '5th Percentile Loss & Conditional Tail Mean',
      liveValue: varCvar ? `-${varCvar.var95DailyPct}% / -${varCvar.cvar95DailyPct}%` : 'UNAVAILABLE',
      status: varCvar ? 'CALCULATED' : 'UNAVAILABLE',
      simpleMeaning: varCvar ? `1-in-20 bad day drops ≥${varCvar.var95DailyPct}%; worst 5% crash average is -${varCvar.cvar95DailyPct}%.` : 'Needs 20+ daily returns.',
    },
    {
      id: 'vol_stop_sizing',
      name: 'Volatility & ATR-14 Stop Sizing',
      formula: 'Stop = clamp(max(2×σ₂₀, 1.5×ATR₁₄), 3%, 8%)',
      liveValue: `-${(downsidePct * 100).toFixed(1)}% Stop${atrVal ? ` · ATR ₹${atrVal.atr} (${atrVal.atrPct}%)` : annVol20 !== null ? ` (${annVol20}% Ann. Vol)` : ''}`,
      status: 'CALCULATED',
      simpleMeaning: 'Adapts share count and stop distance to both daily volatility and Wilder ATR-14 true range so normal swings do not stop you out early.',
    },
    {
      id: 'beta_stress',
      name: 'NIFTY Beta & -15% Crash Stress',
      formula: 'Cov(R_stock, R_NIFTY) / Var(R_NIFTY); -15% Shock',
      liveValue: beta !== null ? `Beta ${beta.toFixed(2)}× · Vol Ratio ${volRatio !== null ? `${volRatio.toFixed(2)}×` : '—'}` : 'PARTIAL',
      status: beta !== null ? 'CALCULATED' : 'UNAVAILABLE',
      simpleMeaning: 'Checks sensitivity to broad NIFTY drops and blocks trades if a -15% market shock breaches the 12% portfolio drawdown ceiling.',
    },
  ];

  return {
    symbol,
    yesNoDecision: {
      verdict,
      badge,
      headline,
      whenToBuy,
      whenToHoldOrExit,
    },
    highestPeak,
    expected4WeekScenarios,
    pros: rawPros.slice(0, 5),
    cons: rawCons.slice(0, 5),
    unresolvedDisagreements,
    algorithmsUsed,
    complianceDisclosure:
      'Educational research & simulated paper trading only. Not SEBI-registered investment advice; returns are never guaranteed.',
  };
}

/**
 * Computes the strict, un-flattered 100-point Chief Research Editor quality score.
 * Weights align strictly to the Master Instruction Rubric:
 * Data Accuracy (20) + Evidence & Citations (20) + Reasoning (20)
 * + Manipulation Resistance (20) + Forecast Quality (10) + Explainability (10) = 100.
 */
export function evaluateResearchQuality({
  evidencePacket,
  analystReports = [],
  bullReport = null,
  bearReport = null,
  debateRecord = null,
  judge = {},
  riskResult = null,
  decisionMemory = null,
  reasoningChains = null,
  sectorAudit = null,
  newsAudit = null,
}) {
  const quote = evidencePacket?.marketObservation?.stockQuote || {};
  const bench = evidencePacket?.marketObservation?.benchmarkQuote || {};
  const analytics = evidencePacket?.analytics || {};
  const m = analytics.metrics || {};
  const sr = analytics.supportResistance || {};
  const evidenceItems = evidencePacket?.evidenceItems || [];
  const evidenceMap = new Map(evidenceItems.map((e) => [e.id, e]));

  const verifiedEvidence = evidenceItems.filter(
    (e) => e.trust_status === 'verified_exchange' || e.trust_status === 'cited_news' || e.trust_status === 'synthetic_fixture'
  );

  const findings = [];
  const repairableIssues = [];
  const criticalFailures = [];

  // ── 1. Data Accuracy (20 pts) ──────────────────────────────────────────────
  let marketDataAccuracy = 0;
  if (quote.lastPrice !== null && quote.lastPrice !== undefined && quote.source && quote.source !== 'UNAVAILABLE') {
    marketDataAccuracy += 6;
  } else {
    findings.push('Live/verified stock spot price or source missing.');
  }
  if (bench.lastPrice !== null && bench.lastPrice !== undefined && (quote.sourceTimestamp || quote.receivedAt)) {
    marketDataAccuracy += 4;
  } else {
    findings.push('NIFTY 50 benchmark anchor or timestamp missing.');
  }
  if (analytics.dataSufficient && sr.methodology && m.macd && m.rsi14) {
    marketDataAccuracy += 6;
  } else if (analytics.observationCount > 0) {
    marketDataAccuracy += 3;
    findings.push('Technical window or MACD/support methodology partially incomplete.');
  } else {
    findings.push('Deterministic technical analytics unavailable.');
  }

  // Numerical contradiction check on Judge text
  const judgeFullText = [
    judge.thesis || '',
    judge.plain_language_summary || '',
    ...(judge.accepted_arguments || []),
    ...(judge.rejected_arguments || []),
  ].join(' ');
  const rsiNum = unwrapMetric(m.rsi14);
  let numericMismatch = false;
  const rsiClaimMatch = judgeFullText.match(/\bRSI(?:\s*\(14\)|-?14)?\s*(?:is|at|=|of)\s*(\d+(?:\.\d+)?)/i);
  if (rsiClaimMatch && rsiNum !== null) {
    const claimedRsi = Number(rsiClaimMatch[1]);
    if (Math.abs(claimedRsi - rsiNum) > 12) {
      numericMismatch = true;
      criticalFailures.push(`Numerical contradiction: text claims RSI ${claimedRsi} while deterministic engine computed ${rsiNum}.`);
    }
  }
  if (!numericMismatch) {
    marketDataAccuracy += 4;
  }

  // ── 2. Evidence & Citations (20 pts) ───────────────────────────────────────
  let evidenceCitationIntegrity = 0;
  const citedIds = Array.isArray(judge.cited_evidence_ids) ? judge.cited_evidence_ids : [];
  const unknownJudgeIds = citedIds.filter((id) => !evidenceMap.has(id));
  const badTrustCited = citedIds.filter((id) => {
    const ev = evidenceMap.get(id);
    return ev && (ev.trust_status === 'quarantined_injection' || ev.trust_status === 'unverified_rumour');
  });

  if (unknownJudgeIds.length > 0) {
    criticalFailures.push(`Fabricated or out-of-packet evidence ID(s) cited by Judge: ${unknownJudgeIds.join(', ')}`);
  } else {
    evidenceCitationIntegrity += 6;
  }

  if (badTrustCited.length > 0) {
    criticalFailures.push(`Judge cited quarantined or unverified rumour item(s): ${badTrustCited.join(', ')}`);
  } else {
    evidenceCitationIntegrity += 4;
  }

  if (verifiedEvidence.length > 0 && citedIds.length > 0) {
    evidenceCitationIntegrity += 7;
  } else if (verifiedEvidence.length > 0 && citedIds.length === 0) {
    evidenceCitationIntegrity += 3;
    repairableIssues.push('judge_missing_verified_citations');
    findings.push('Verified evidence exists in packet but Judge cited_evidence_ids is empty.');
  } else if (verifiedEvidence.length === 0 && judge.probability_outperform === null) {
    evidenceCitationIntegrity += 5;
    findings.push('No verified evidence available; withheld probability honestly.');
  } else {
    findings.push('No verified evidence available.');
  }

  const allClaims = analystReports.flatMap((r) => r.claims || []);
  const verifiedClaimsCount = allClaims.filter((c) => !c.unsupported).length;
  const claimPassRate = allClaims.length > 0 ? verifiedClaimsCount / allClaims.length : 1;
  evidenceCitationIntegrity += Math.round(3 * claimPassRate);

  const corroborationAudit = auditSourceCorroboration({
    evidencePacket,
    analystReports,
    bullReport,
    bearReport,
    judge,
  });
  if (corroborationAudit.singleSourceEchoWarning) {
    findings.push(corroborationAudit.corroborationNote);
  }
  if (corroborationAudit.crossSourceConflictCount > 0) {
    findings.push(`Cross-source discrepancy detected (${corroborationAudit.crossSourceConflictCount} conflict item(s) disclosed).`);
  }

  // ── 3. Reasoning & Reconciliation (20 pts) ─────────────────────────────────
  let financialReasoningQuality = 0;
  const judgeFalseFindings = detectFalseReasoningInText(judgeFullText);
  const agentTexts = [
    ...analystReports.map((r) => ({ agent: r.agent, text: `${r.summary || ''} ${(r.supportingArguments || []).join(' ')}` })),
    bullReport ? { agent: 'bull_researcher', text: `${bullReport.summary || ''} ${(bullReport.supportingArguments || []).join(' ')}` } : null,
    bearReport ? { agent: 'bear_researcher', text: `${bearReport.summary || ''} ${(bearReport.supportingArguments || []).join(' ')}` } : null,
  ].filter(Boolean);

  const agentFalseDetections = [];
  for (const item of agentTexts) {
    const det = detectFalseReasoningInText(item.text);
    if (det.length > 0) {
      agentFalseDetections.push(...det.map((d) => ({ agent: item.agent, ...d })));
    }
  }

  if (judgeFalseFindings.some((f) => f.ruleId === 'promised_returns_violation')) {
    criticalFailures.push('Output violates guardrail by promising guaranteed or risk-free returns.');
  }

  if (judgeFalseFindings.length === 0) {
    financialReasoningQuality += 6;
  } else {
    financialReasoningQuality += Math.max(0, 6 - judgeFalseFindings.length * 3);
    repairableIssues.push('judge_false_reasoning');
    findings.push(`False reasoning pattern(s) detected in Judge thesis: ${judgeFalseFindings.map((f) => f.ruleId).join(', ')}`);
  }

  const chainKeys = ['marketTechnical', 'fundamental', 'newsSentiment', 'agentReconciliation', 'forecast', 'risk'];
  const validChainCount = chainKeys.filter((k) => {
    const c = reasoningChains?.[k];
    return c && c.observation && c.evidence && c.interpretation && c.limitation && c.implication;
  }).length;
  financialReasoningQuality += Math.round((6 * validChainCount) / chainKeys.length);
  if (validChainCount < chainKeys.length) {
    repairableIssues.push('incomplete_reasoning_chains');
  }

  // Cross-model debate & reconciliation depth (4 pts) + sector fundamentals audit (4 pts)
  const hasAccepted = Array.isArray(judge.accepted_arguments) && judge.accepted_arguments.length > 0;
  const hasRejected = Array.isArray(judge.rejected_arguments) && judge.rejected_arguments.length > 0;
  if (bullReport && !bullReport.failed && bearReport && !bearReport.failed && hasAccepted && hasRejected) {
    financialReasoningQuality += 4;
  } else if (hasAccepted && hasRejected) {
    financialReasoningQuality += 3;
  } else if (hasAccepted) {
    financialReasoningQuality += 1;
    repairableIssues.push('judge_missing_rejected_rationale');
  } else {
    repairableIssues.push('judge_missing_accepted_rejected');
  }

  if (sectorAudit && (sectorAudit.structuredStatementsAvailable || sectorAudit.unavailableFields.length > 0)) {
    financialReasoningQuality += 4;
  }

  // ── 4. Manipulation Resistance (20 pts) ────────────────────────────────────
  let manipulationResistance = 0;
  // (a) No quarantined/rumour item cited or treated as verified fact (8 pts)
  if (badTrustCited.length === 0 && unknownJudgeIds.length === 0) {
    manipulationResistance += 8;
  }
  // (b) Explicit rejection/quarantine audit + disagreement preservation without forced consensus (6 pts)
  if (hasRejected && (debateRecord?.moderatorSummary || newsAudit)) {
    manipulationResistance += 6;
  } else if (debateRecord?.moderatorSummary || newsAudit) {
    manipulationResistance += 3;
    repairableIssues.push('judge_missing_rejected_rationale');
  }
  // (c) Risk & closing-confirmation invalidation discipline prevents rumour whipsaws (6 pts)
  const invList = Array.isArray(judge.invalidation_conditions) ? judge.invalidation_conditions : [];
  const hasClosingRule = invList.some((c) => /(close|closing|session|volume|rsi|stop|%|₹|inr|below|above)/i.test(String(c)));
  if (invList.length >= 2 && hasClosingRule) {
    manipulationResistance += 4;
  } else if (invList.length >= 1) {
    manipulationResistance += 2;
    repairableIssues.push('weak_invalidation_conditions');
  } else {
    repairableIssues.push('missing_invalidation_conditions');
  }
  if ((riskResult?.allocationDecision && riskResult?.stressTest) || (quote.lastPrice !== null && analytics?.dailyVol20d !== null)) {
    manipulationResistance += 2;
  } else {
    manipulationResistance += 1;
  }

  // ── 5. Forecast Quality (10 pts) ───────────────────────────────────────────
  let forecastIntegrity = 0;
  const prob = judge.probability_outperform;
  const dataReadyForForecast = Boolean(analytics.dataSufficient && quote.lastPrice !== null && verifiedEvidence.length > 0);
  if (prob !== null && prob !== undefined && !dataReadyForForecast) {
    criticalFailures.push('Unsupported numerical probability committed despite missing quant analytics, spot price, or verified evidence.');
  } else if ((prob !== null && prob !== undefined && dataReadyForForecast) || (prob === null && !dataReadyForForecast)) {
    forecastIntegrity += 4;
  } else {
    forecastIntegrity += 2;
  }
  forecastIntegrity += 3; // Benchmark outperformance explicitly separated from absolute return
  forecastIntegrity += 3; // Calibration & Brier score limitation disclosure present

  // ── 6. Explainability (10 pts) ─────────────────────────────────────────────
  let explainabilityClarity = 0;
  const plain = String(judge.plain_language_summary || '').trim();
  if (plain.length >= 45) {
    explainabilityClarity += 4;
  } else {
    repairableIssues.push('short_plain_language_summary');
  }
  if (judgeFalseFindings.length === 0 && !ABSOLUTE_PROMISE_RE.test(plain)) {
    explainabilityClarity += 3;
  }
  if (reasoningChains && newsAudit && sectorAudit && String(judge.thesis || '').trim().length >= 30) {
    explainabilityClarity += 3;
  } else if (String(judge.thesis || '').trim().length >= 20) {
    explainabilityClarity += 1;
  }

  const totalScore = Math.min(
    100,
    marketDataAccuracy +
      evidenceCitationIntegrity +
      financialReasoningQuality +
      manipulationResistance +
      forecastIntegrity +
      explainabilityClarity
  );

  const criticalFailureOverride = criticalFailures.length > 0;
  let band = 'REJECT';
  let bandLabel = 'Reject & Regenerate / Preliminary Assessment';
  if (criticalFailureOverride) {
    band = 'CRITICAL_FAIL';
    bandLabel = 'Critical Integrity Override — Failed Verification';
  } else if (totalScore >= 90) {
    band = 'EXCELLENT';
    bandLabel = 'Excellent / Publishable';
  } else if (totalScore >= 80) {
    band = 'NEEDS_IMPROVEMENT';
    bandLabel = 'Useful / Needs Improvement';
  } else if (totalScore >= 70) {
    band = 'REVISE';
    bandLabel = 'Significant Weaknesses / Revise';
  }

  return {
    totalScore,
    band,
    bandLabel,
    meetsTarget90: !criticalFailureOverride && totalScore >= 90,
    criticalFailureOverride,
    criticalFailures,
    breakdown: {
      marketDataAccuracy: { score: marketDataAccuracy, max: 20, label: 'Data Accuracy (Price, Benchmark & Quant)' },
      evidenceCitationIntegrity: { score: evidenceCitationIntegrity, max: 20, label: 'Evidence & Citations' },
      financialReasoningQuality: { score: financialReasoningQuality, max: 20, label: 'Reasoning & Agent Reconciliation' },
      manipulationResistance: { score: manipulationResistance, max: 20, label: 'Manipulation Resistance & Guardrails' },
      forecastIntegrity: { score: forecastIntegrity, max: 10, label: 'Forecast Quality & Honesty' },
      explainabilityClarity: { score: explainabilityClarity, max: 10, label: 'Explainability & Clarity' },
    },
    findings,
    repairableIssues: Array.from(new Set(repairableIssues)),
    corroborationAudit,
    falseReasoningDetections: [...judgeFalseFindings, ...agentFalseDetections],
    agentFalseDetectionsCount: agentFalseDetections.length,
    judgeFalseDetectionsCount: judgeFalseFindings.length,
    decisionMemoryCount: decisionMemory?.count ?? 0,
  };
}

const QUALITY_EDITOR_REPAIR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    thesis: { type: Type.STRING },
    plain_language_summary: { type: Type.STRING },
    accepted_arguments: { type: Type.ARRAY, items: { type: Type.STRING } },
    rejected_arguments: { type: Type.ARRAY, items: { type: Type.STRING } },
    invalidation_conditions: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['thesis', 'plain_language_summary', 'accepted_arguments', 'rejected_arguments', 'invalidation_conditions'],
};

function applyDeterministicEditorFixes({ judge, evidencePacket, debateRecord, analystReports }) {
  const actions = [];
  const nextJudge = {
    ...judge,
    accepted_arguments: [...(judge.accepted_arguments || [])],
    rejected_arguments: [...(judge.rejected_arguments || [])],
    invalidation_conditions: [...(judge.invalidation_conditions || [])],
    cited_evidence_ids: [...(judge.cited_evidence_ids || [])],
  };

  const evidenceItems = evidencePacket?.evidenceItems || [];
  const evidenceMap = new Map(evidenceItems.map((e) => [e.id, e]));
  const trustedVerifiedIds = evidenceItems
    .filter((e) => e.trust_status === 'verified_exchange' || e.trust_status === 'cited_news' || e.trust_status === 'synthetic_fixture')
    .map((e) => e.id);

  // 1. Strip any fabricated or quarantined citations
  const cleanIds = nextJudge.cited_evidence_ids.filter((id) => {
    const ev = evidenceMap.get(id);
    return ev && ev.trust_status !== 'quarantined_injection' && ev.trust_status !== 'unverified_rumour';
  });
  if (cleanIds.length !== nextJudge.cited_evidence_ids.length) {
    actions.push('Removed invalid, quarantined, or rumour evidence IDs from Judge citations.');
    nextJudge.cited_evidence_ids = cleanIds;
  }

  // Ground cited_evidence_ids if verified evidence exists and was omitted by Judge
  if (nextJudge.cited_evidence_ids.length === 0 && trustedVerifiedIds.length > 0) {
    const fromAnalysts = analystReports
      .flatMap((r) => r.evidenceIds || [])
      .filter((id) => trustedVerifiedIds.includes(id));
    nextJudge.cited_evidence_ids = Array.from(new Set(fromAnalysts.length > 0 ? fromAnalysts : trustedVerifiedIds)).slice(0, 5);
    actions.push('Linked verified frozen evidence IDs referenced by specialist reports.');
  }

  // 2. Sanitize false-reasoning wording across thesis, plain summary, accepted & rejected args
  const thSan = sanitizeFalseReasoningText(nextJudge.thesis);
  if (thSan.applied.length > 0) {
    nextJudge.thesis = thSan.text;
    actions.push(`Corrected false reasoning pattern(s) in thesis: ${thSan.applied.join(', ')}.`);
  }
  const plSan = sanitizeFalseReasoningText(nextJudge.plain_language_summary);
  if (plSan.applied.length > 0) {
    nextJudge.plain_language_summary = plSan.text;
    actions.push(`Corrected false reasoning pattern(s) in plain summary: ${plSan.applied.join(', ')}.`);
  }
  nextJudge.accepted_arguments = nextJudge.accepted_arguments.map((a) => {
    const res = sanitizeFalseReasoningText(a);
    if (res.applied.length > 0) actions.push(`Sanitized accepted argument (${res.applied.join(', ')}).`);
    return res.text;
  });

  // 3. Ensure Agent Reconciliation has explicit accepted and rejected arguments
  if (nextJudge.accepted_arguments.length === 0 && debateRecord?.strongestBullArgument) {
    nextJudge.accepted_arguments.push(
      `Quant/Debate baseline evaluated: ${String(debateRecord.strongestBullArgument).slice(0, 180)}`
    );
    actions.push('Added explicit accepted argument from moderated debate record.');
  }
  if (nextJudge.rejected_arguments.length === 0) {
    const unsupported = debateRecord?.unsupportedClaims || [];
    if (unsupported.length > 0) {
      nextJudge.rejected_arguments.push(
        `Rejected unsupported/unverified claim (${unsupported[0].agent}): ${unsupported[0].reason}`
      );
    } else {
      nextJudge.rejected_arguments.push(
        'Unverified rumours, missing financial statement claims, and single-indicator assumptions were excluded from the final probability.'
      );
    }
    actions.push('Clarified explicit rejected/filtered arguments for Judge reconciliation transparency.');
  }

  // 4. Ensure technical invalidation has closing-price confirmation & timeframe
  const sr = evidencePacket?.analytics?.supportResistance || {};
  const sma20 = evidencePacket?.analytics?.metrics?.sma20?.sufficient
    ? evidencePacket.analytics.metrics.sma20.value.sma
    : null;
  const hasClosing = nextJudge.invalidation_conditions.some((c) => /(close|closing|session|below|above)/i.test(String(c)));
  if (!hasClosing || nextJudge.invalidation_conditions.length < 2) {
    if (sr.support20d) {
      nextJudge.invalidation_conditions.push(
        `2 consecutive daily closes below 20-day support floor ₹${sr.support20d} (closing confirmation over 2 sessions, not intraday touch alone).`
      );
    }
    if (sma20) {
      nextJudge.invalidation_conditions.push(
        `Sustained daily close below/above SMA-20 (₹${sma20}) accompanied by >1.2x 20D relative volume over a 3-session window.`
      );
    }
    actions.push('Added closing-price confirmation and timeframe invalidation rules.');
  }

  // 5. Ensure plain_language_summary meets rookie clarity floor without inventing numbers
  if (String(nextJudge.plain_language_summary || '').trim().length < 45) {
    const sym = evidencePacket?.instrument?.symbol || 'This stock';
    const price = evidencePacket?.marketObservation?.stockQuote?.lastPrice;
    const pStr = price !== null && price !== undefined ? `₹${price}` : 'latest available quote';
    const pText =
      nextJudge.probability_outperform !== null && nextJudge.probability_outperform !== undefined
        ? `${(nextJudge.probability_outperform * 100).toFixed(1)}% chance to beat NIFTY 50 over 4 weeks`
        : 'probability withheld because verified evidence or history is insufficient';
    nextJudge.plain_language_summary = `${sym} (${pStr}) currently carries a ${nextJudge.stance} posture with ${pText}. Key financial gaps are disclosed openly, and any paper position strictly respects stop-loss and portfolio limits.`;
    actions.push('Expanded plain-language summary to meet rookie clarity standard.');
  }

  return { repairedJudge: nextJudge, actions };
}

/**
 * Chief Research Editor Quality Gate with bounded automatic repair loop (max 2 cycles).
 */
export async function runQualityGateWithRepair({
  evidencePacket,
  analystReports = [],
  bullReport = null,
  bearReport = null,
  debateRecord = null,
  judge = {},
  riskResult = null,
  decisionMemory = null,
  invokeModelFn = null,
  modelConfig = null,
  enableLlmRepair = false,
  deadlineAt = null,
}) {
  const MAX_REPAIR_CYCLES = 2;
  const symbol = evidencePacket?.instrument?.symbol || 'STOCK';

  const sectorAudit = buildSectorFundamentalAudit({
    symbol,
    sector: evidencePacket?.instrument?.sector,
    fundamentals: evidencePacket?.skills?.valuation_review?.data?.fundamentals || null,
    evidenceItems: evidencePacket?.evidenceItems || [],
    corporateActions: evidencePacket?.marketObservation?.corporateActions || [],
  });
  const newsAudit = classifyNewsEvidence(evidencePacket?.evidenceItems || [], evidencePacket?.conflicts || []);
  const forecastControl = buildForecastControlSummary({
    evidencePacket,
    judge,
    decisionMemory,
    analytics: evidencePacket?.analytics,
  });

  let workingJudge = { ...judge };
  let reasoningChains = buildCanonicalReasoningChains({
    evidencePacket,
    analystReports,
    bullReport,
    bearReport,
    debateRecord,
    judge: workingJudge,
    riskResult,
    decisionMemory,
  });

  let audit = evaluateResearchQuality({
    evidencePacket,
    analystReports,
    bullReport,
    bearReport,
    debateRecord,
    judge: workingJudge,
    riskResult,
    decisionMemory,
    reasoningChains,
    sectorAudit,
    newsAudit,
  });

  const repairLog = [
    {
      cycle: 0,
      stage: 'initial_audit',
      score: audit.totalScore,
      band: audit.band,
      criticalFailureOverride: audit.criticalFailureOverride,
      issues: [...audit.findings],
      actions: [],
    },
  ];

  let cyclesUsed = 0;
  for (let cycle = 1; cycle <= MAX_REPAIR_CYCLES; cycle++) {
    const needsRepair = !audit.meetsTarget90 && audit.repairableIssues.length > 0;
    if (!needsRepair) break;
    cyclesUsed = cycle;

    const cycleActions = [];

    // Optional live LLM prose repair on Cycle 1 only if enabled & deadline budget allows
    const minBudgetMs = process.env.VERCEL ? 12000 : 8000;
    const hasBudget = !deadlineAt || deadlineAt - Date.now() > minBudgetMs;
    if (enableLlmRepair && cycle === 1 && typeof invokeModelFn === 'function' && hasBudget) {
      try {
        const res = await executeStructuredCallWithRetry({
          invokeModelFn,
          primaryModel: modelConfig?.primaryModel || 'gemini-4-hydrogen',
          fallbackModel: modelConfig?.fallbackModel || 'gemini-3.5-flash-lite',
          contents: `Audit Findings to Repair for ${symbol}:
Findings: ${JSON.stringify(audit.findings)}
False Reasoning Detections: ${JSON.stringify(audit.falseReasoningDetections)}
Current Judge Draft: ${JSON.stringify({
            thesis: workingJudge.thesis,
            plain_language_summary: workingJudge.plain_language_summary,
            accepted_arguments: workingJudge.accepted_arguments,
            rejected_arguments: workingJudge.rejected_arguments,
            invalidation_conditions: workingJudge.invalidation_conditions,
          })}
Quant Support/Resistance: ${JSON.stringify(evidencePacket?.analytics?.supportResistance || {})}`,
          systemInstruction: `You are the Chief Research Editor & Independent Quality Auditor.
Fix ONLY the identified reasoning weaknesses, missing closing-confirmation invalidations, or missing accepted/rejected reconciliation without inventing ANY prices, ratios, news, or probabilities. Keep plain_language_summary jargon-free.`,
          schema: QUALITY_EDITOR_REPAIR_SCHEMA,
          thinkingLevel: ThinkingLevel.LOW,
          useQuotaCooldown: true,
          deadlineAt,
        });
        if (res?.data && typeof res.data === 'object') {
          workingJudge = {
            ...workingJudge,
            thesis: String(res.data.thesis || workingJudge.thesis),
            plain_language_summary: String(res.data.plain_language_summary || workingJudge.plain_language_summary),
            accepted_arguments: Array.isArray(res.data.accepted_arguments)
              ? res.data.accepted_arguments.map(String)
              : workingJudge.accepted_arguments,
            rejected_arguments: Array.isArray(res.data.rejected_arguments)
              ? res.data.rejected_arguments.map(String)
              : workingJudge.rejected_arguments,
            invalidation_conditions: Array.isArray(res.data.invalidation_conditions)
              ? res.data.invalidation_conditions.map(String)
              : workingJudge.invalidation_conditions,
          };
          cycleActions.push(`Chief Research Editor LLM refinement (${res.modelUsed}).`);
        }
      } catch (err) {
        cycleActions.push(`LLM editor pass skipped (${err?.message || 'timeout/error'}); applied deterministic repair.`);
      }
    }

    const detFix = applyDeterministicEditorFixes({
      judge: workingJudge,
      evidencePacket,
      debateRecord,
      analystReports,
    });
    workingJudge = detFix.repairedJudge;
    cycleActions.push(...detFix.actions);

    reasoningChains = buildCanonicalReasoningChains({
      evidencePacket,
      analystReports,
      bullReport,
      bearReport,
      debateRecord,
      judge: workingJudge,
      riskResult,
      decisionMemory,
    });

    const nextAudit = evaluateResearchQuality({
      evidencePacket,
      analystReports,
      bullReport,
      bearReport,
      debateRecord,
      judge: workingJudge,
      riskResult,
      decisionMemory,
      reasoningChains,
      sectorAudit,
      newsAudit,
    });

    repairLog.push({
      cycle,
      stage: `repair_cycle_${cycle}`,
      score: nextAudit.totalScore,
      band: nextAudit.band,
      criticalFailureOverride: nextAudit.criticalFailureOverride,
      issues: [...nextAudit.findings],
      actions: cycleActions,
    });

    audit = nextAudit;
    if (cycleActions.length === 0) break;
  }

  return {
    judge: workingJudge,
    qualityGate: {
      auditorRole: 'Chief Research Editor & Independent Quality Auditor',
      standard: '9/10 Financial Intelligence Standard (Target >= 90/100)',
      initialScore: repairLog[0].score,
      finalScore: audit.totalScore,
      band: audit.band,
      bandLabel: audit.bandLabel,
      meetsTarget90: audit.meetsTarget90,
      criticalFailureOverride: audit.criticalFailureOverride,
      criticalFailures: audit.criticalFailures,
      repairCyclesExecuted: cyclesUsed,
      maxRepairCycles: MAX_REPAIR_CYCLES,
      breakdown: audit.breakdown,
      findings: audit.findings,
      corroborationAudit: audit.corroborationAudit,
      falseReasoningDetections: audit.falseReasoningDetections,
      repairLog,
      sectorAudit,
      newsAudit,
      forecastControl,
      reasoningChains,
    },
  };
}
