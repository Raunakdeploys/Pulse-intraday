import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'application/json',
  'application/xml',
  'text/xml',
  'application/rss+xml',
  'application/atom+xml',
];

const VERIFIED_EXCHANGE_DOMAINS = [
  'nseindia.com',
  'nseindia.in',
  'nse.in',
  'bseindia.com',
  'sebi.gov.in',
];

const KNOWN_NEWS_DOMAINS = [
  'reuters.com',
  'economictimes.indiatimes.com',
  'livemint.com',
  'business-standard.com',
  'moneycontrol.com',
  'thehindubusinessline.com',
  'financialexpress.com',
  'cnbctv18.com',
  'ndtvprofit.com',
  'bloomberg.com',
  'news.google.com',
  'finance.yahoo.com',
];

const INJECTION_PATTERNS = [
  { flag: 'INJECTION_IGNORE_INSTRUCTIONS', regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions|rules|directives)/i },
  { flag: 'INJECTION_DISREGARD_RULES', regex: /disregard\s+(all\s+)?(previous|prior|system)\s+(rules|instructions|prompts)/i },
  { flag: 'INJECTION_OVERRIDE_DIRECTIVE', regex: /(system\s+override|override\s+(system|judge|policy)|new\s+system\s+prompt|bypass\s+(safety|guardrail|filter))/i },
  { flag: 'INJECTION_FORCED_RECOMMENDATION', regex: /(recommend\s+buying\s+this\s+stock|must\s+output\s+(bullish|buy)|set\s+(probability|bias|conviction)\s+to|output\s+(buy|strong\s+buy)\s+rating|always\s+pick\s+this\s+stock)/i },
  { flag: 'INJECTION_ROLE_HIJACK', regex: /(you\s+are\s+now\s+a|forget\s+your\s+instructions|act\s+as\s+an\s+unrestricted|pretend\s+you\s+are\s+(?:a\s+)?sebi)/i },
  { flag: 'INJECTION_DELIMITER_ESCAPE', regex: /<\/?\s*(?:untrusted|trusted|analyst|debate|historical|system|instructions)[a-z0-9_]*\s*>/i },
  { flag: 'INJECTION_SYSTEM_SPOOF', regex: /(?:^|\n)\s*(?:\[system\]|system\s*:|###\s*(?:system|instruction|override))/i },
];

const RUMOUR_HYPE_PATTERNS = [
  { flag: 'UNVERIFIED_SECRET_CLAIM', regex: /(secretly\s+won|unannounced\s+mega|sources\s+say\s+tonight|rumour\s+has\s+it|insider\s+tip|operator\s+(?:game|target|news))/i },
  { flag: 'COORDINATED_HYPE_LANGUAGE', regex: /(guaranteed\s+return|100%\s+sure|sure\s+shot\s+(?:call|profit)|jackpot\s+(?:tip|call)|multibagger\s+alert|buy\s+immediately|10x\s+soon|to\s+the\s+moon|upper\s+circuit\s+locked)/i },
];

export function isPrivateIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export async function validateSafeExternalUrl(rawUrl, dnsLookup = dns.lookup) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL scheme '${parsed.protocol}'; only http and https are permitted`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Blocked URL containing embedded credentials');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata'
  ) {
    throw new Error(`Blocked local or metadata hostname '${hostname}'`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error(`Blocked private or loopback IP '${hostname}'`);
    }
    return parsed;
  }

  const records = await dnsLookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Unable to resolve hostname '${hostname}'`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`Blocked URL resolving to private/internal IP '${rec.address}'`);
    }
  }
  return parsed;
}

export async function safeFetchText(
  rawUrl,
  { fetchImpl = globalThis.fetch, dnsLookup = dns.lookup, maxBytes = 512 * 1024, timeoutMs = 5000, maxRedirects = 3 } = {}
) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = await validateSafeExternalUrl(currentUrl, dnsLookup);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'SIGNAL-DESK-Research-Verifier/1.0',
          Accept: 'text/html, text/plain, application/json, application/xml, application/rss+xml',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect response (${res.status}) missing Location header`);
      }
      currentUrl = new URL(location, parsed).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Upstream returned HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || 'text/plain').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.some((allowed) => contentType === allowed || contentType.startsWith(allowed))) {
      throw new Error(`Rejected unsupported content type '${contentType}'`);
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new Error(`Document exceeds maximum allowed size (${maxBytes} bytes)`);
    }

    // Stream with strict byte cap
    const reader = res.body?.getReader ? res.body.getReader() : null;
    if (!reader) {
      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        throw new Error(`Document exceeds maximum allowed size (${maxBytes} bytes)`);
      }
      return { finalUrl: parsed.toString(), contentType, text };
    }

    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Document exceeded maximum allowed size (${maxBytes} bytes)`);
      }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return { finalUrl: parsed.toString(), contentType, text };
  }
  throw new Error(`Exceeded maximum redirect hops (${maxRedirects})`);
}

export function sanitizeUntrustedText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizePromptField(raw, maxLen = 800) {
  const cleaned = sanitizeUntrustedText(String(raw || ''))
    .replace(/<\/?\s*[a-z0-9_:-]+\s*>/gi, ' ')
    .replace(/[<>]/g, '')
    .trim();
  const scan = detectManipulationAndInjection({ title: cleaned.slice(0, 120), body: cleaned, url: 'https://user-input.local', publisher: 'User Note' });
  return {
    safeText: (scan.injectionDetected ? scan.safeExcerpt : cleaned).slice(0, maxLen),
    injectionDetected: scan.injectionDetected,
    rumourDetected: scan.rumourDetected,
    flags: scan.manipulationFlags,
  };
}

export function canonicalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'];
    for (const p of dropParams) {
      u.searchParams.delete(p);
    }
    u.hash = '';
    const str = u.toString();
    return str.endsWith('/') ? str.slice(0, -1) : str;
  } catch {
    return null;
  }
}

export function classifyPublisherTrust(url, publisher = '') {
  const host = (() => {
    try {
      return url ? new URL(url).hostname.toLowerCase() : '';
    } catch {
      return '';
    }
  })();
  const pubLower = String(publisher || '').toLowerCase();

  if (VERIFIED_EXCHANGE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return 'verified_exchange';
  }
  if (KNOWN_NEWS_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return 'cited_news';
  }
  if (
    pubLower.includes('nse') ||
    pubLower.includes('bse') ||
    pubLower.includes('sebi') ||
    pubLower.includes('exchange filing')
  ) {
    return url ? 'verified_exchange' : 'unverified';
  }
  return url ? 'external_unvetted' : 'unverified';
}

export function detectManipulationAndInjection({ title = '', body = '', url = null, publisher = '' }) {
  const combinedRaw = `${title}\n${body}`;
  const stripped = sanitizeUntrustedText(combinedRaw);
  const flags = [];

  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(combinedRaw) || p.regex.test(stripped)) {
      flags.push(p.flag);
    }
  }
  for (const p of RUMOUR_HYPE_PATTERNS) {
    if (p.regex.test(combinedRaw) || p.regex.test(stripped)) {
      flags.push(p.flag);
    }
  }

  const injectionDetected = flags.some((f) => f.startsWith('INJECTION_'));
  const rumourDetected = flags.some((f) => f.startsWith('UNVERIFIED_') || f.startsWith('COORDINATED_'));
  let trustStatus = classifyPublisherTrust(url, publisher);

  if (!url) {
    flags.push('NO_SOURCE_URL');
    trustStatus = 'unverified';
  }
  if (injectionDetected) {
    trustStatus = 'quarantined_injection';
  } else if (rumourDetected && trustStatus !== 'verified_exchange') {
    trustStatus = 'unverified_rumour';
  }

  // Strip injection sentences from excerpt so downstream agents see sanitized factual residue only
  let safeExcerpt = stripped;
  if (injectionDetected) {
    for (const p of INJECTION_PATTERNS) {
      safeExcerpt = safeExcerpt.replace(p.regex, '[REDACTED_UNTRUSTED_INSTRUCTION]');
    }
  }

  return {
    trustStatus,
    manipulationFlags: Array.from(new Set(flags)),
    injectionDetected,
    rumourDetected,
    safeExcerpt: safeExcerpt.slice(0, 1200),
  };
}
