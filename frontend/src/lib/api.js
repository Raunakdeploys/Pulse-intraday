const SESSION_KEY = 'pulse_intraday_session_token';
let memorySessionToken = '';

export function getStoredToken() {
  if (memorySessionToken) return memorySessionToken;
  try {
    return window.localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token, { persist = true } = {}) {
  if (!token) {
    memorySessionToken = '';
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    return;
  }
  if (!persist) {
    memorySessionToken = token;
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    return;
  }
  memorySessionToken = '';
  try {
    window.localStorage.setItem(SESSION_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export function isEphemeralMemorySession() {
  return Boolean(memorySessionToken);
}

async function request(url, options = {}) {
  const token = getStoredToken();
  const method = String(options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  let res;
  const maxAttempts = method === 'GET' ? 2 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await fetch(url, { ...options, headers });
      break;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      const netErr = new Error(
        'Unable to reach the Pulse Intraday server right now. Check your connection or retry in a few seconds.'
      );
      netErr.code = 'NETWORK_ERROR';
      netErr.cause = err;
      throw netErr;
    }
  }

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (res.status >= 502 && res.status <= 504) {
      const proxyErr = new Error(
        'Pulse Intraday server is momentarily restarting or busy. Please retry in a few seconds.'
      );
      proxyErr.status = res.status;
      proxyErr.code = 'SERVER_UNAVAILABLE';
      throw proxyErr;
    }
    throw new Error(`Unexpected response (${res.status})`);
  }
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.code = data.code;
    if (data.quota) error.quota = data.quota;
    throw error;
  }
  return data;
}

export const pulseApi = {
  getIntraday: (symbol = 'NIFTY 50') =>
    request(`/api/pulse/intraday?symbol=${encodeURIComponent(symbol)}`),
  getHealth: () => request('/api/health'),
  getAuthClientConfig: () => request('/api/auth/client-config'),
  getAuthDiagnostics: () => request('/api/auth/diagnostics'),
  startGoogleOAuth: (payload) =>
    request('/api/auth/google/start', { method: 'POST', body: JSON.stringify(payload) }),
  exchangeGoogleCode: (payload) =>
    request('/api/auth/google/exchange', { method: 'POST', body: JSON.stringify(payload) }),
  verifyGoogleRedirectToken: (payload) =>
    request('/api/auth/google/verify', { method: 'POST', body: JSON.stringify(payload) }),
  syncGoogleToken: (payload) =>
    request('/api/auth/sync', { method: 'POST', body: JSON.stringify(payload) }),
  registerAccount: (payload) =>
    request('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  loginAccount: (payload) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  enterGuestMode: (code) =>
    request('/api/auth/guest', { method: 'POST', body: JSON.stringify({ code }) }),
  getMe: () => request('/api/auth/me'),
  updatePreferences: (prefs) =>
    request('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(prefs) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  getTrades: () => request('/api/trades'),
  getTradeAutopsy: (trades = null) =>
    Array.isArray(trades)
      ? request('/api/trades/autopsy', { method: 'POST', body: JSON.stringify({ trades }) })
      : request('/api/trades/autopsy'),
  getPlanStatus: () => request('/api/plan'),
  createPlanCheckout: (billingCycle = 'annual') =>
    request('/api/plan/checkout', { method: 'POST', body: JSON.stringify({ billingCycle }) }),
  verifyPlanPayment: (payload) =>
    request('/api/plan/verify-payment', { method: 'POST', body: JSON.stringify(payload) }),
  activateProPass: (code) =>
    request('/api/plan/activate-pass', { method: 'POST', body: JSON.stringify({ code }) }),
  createTrade: (payload) =>
    request('/api/trades', { method: 'POST', body: JSON.stringify(payload) }),
  importTrades: (trades) =>
    request('/api/trades/import', { method: 'POST', body: JSON.stringify({ trades }) }),
  syncTrades: (payload) =>
    request('/api/trades/sync', { method: 'POST', body: JSON.stringify(payload) }),
  updateTrade: (id, payload) =>
    request(`/api/trades/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteTrade: (id) =>
    request(`/api/trades/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAlerts: () => request('/api/alerts'),
  createAlert: (payload) =>
    request('/api/alerts', { method: 'POST', body: JSON.stringify(payload) }),
  syncAlerts: (payload) =>
    request('/api/alerts/sync', { method: 'POST', body: JSON.stringify(payload) }),
  updateAlert: (id, payload) =>
    request(`/api/alerts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAlert: (id) =>
    request(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  analyze: (payload) =>
    request('/api/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  compareStocks: (payload) =>
    request('/api/compare', { method: 'POST', body: JSON.stringify(payload) }),
  searchInstruments: (q) => request(`/api/instruments/search?q=${encodeURIComponent(q || '')}`),

  // Multi-Agent v2 Research & Debate Desk APIs
  getInstrumentOverview: (symbol) =>
    request(`/api/instruments/${encodeURIComponent(symbol)}/overview`),
  getInstrumentMemory: (symbol, limit = 5) =>
    request(`/api/instruments/${encodeURIComponent(symbol)}/memory?limit=${limit}`),
  getFeed: () => request('/api/feed'),
  addFeedItem: (payload) =>
    request('/api/feed/items', { method: 'POST', body: JSON.stringify(payload) }),
  startResearchRun: (payload) =>
    request('/api/analysis/run', { method: 'POST', body: JSON.stringify(payload) }),
  resumeRun: (runId, payload = {}) =>
    request(`/api/runs/${encodeURIComponent(runId)}/resume`, { method: 'POST', body: JSON.stringify(payload) }),
  getRun: (runId) => request(`/api/runs/${encodeURIComponent(runId)}`),
  getRunStages: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/stages`),
  getRunEvidence: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/evidence`),
  getRunDebate: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/debate`),
  getRunForecast: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/forecast`),
  getRunRisk: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/risk`),
  getRunDecisionCard: (runId) => request(`/api/runs/${encodeURIComponent(runId)}/decision-card`),
  getForecastEvaluation: () => request('/api/forecasts/evaluation'),
  getPaperPortfolio: () => request('/api/portfolio/paper'),
  getShocks: () => request('/api/shocks'),
  runShock: (shockId, payload = {}) =>
    request(`/api/shocks/${encodeURIComponent(shockId)}/run`, { method: 'POST', body: JSON.stringify(payload) }),
  getAudit: (runId) => request(`/api/audit/${encodeURIComponent(runId)}`),

  // Zero-Friction Broker Parser & Anti-Loss Co-Pilot APIs
  parseBrokerTrades: (payload) =>
    request('/api/trades/parse-broker', { method: 'POST', body: JSON.stringify(payload) }),
  checkTip: (payload) =>
    request('/api/copilot/tip-check', { method: 'POST', body: JSON.stringify(payload) }),
  getTipChecks: () => request('/api/copilot/tip-checks'),
  runChallenge: (payload) =>
    request('/api/copilot/challenge', { method: 'POST', body: JSON.stringify(payload) }),
  recordChallengeDecision: (id, payloadOrDecision) => {
    const body =
      typeof payloadOrDecision === 'string' ? { decision: payloadOrDecision } : payloadOrDecision || {};
    return request(`/api/copilot/challenge/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  getCopilotDiagnostics: (capital = 500000) =>
    request(`/api/copilot/diagnostics?capital=${encodeURIComponent(capital)}`),
  generateMorningBrief: (lang = 'en') =>
    request('/api/copilot/brief', { method: 'POST', body: JSON.stringify({ lang }) }),
  syncCopilotState: (payload) =>
    request('/api/copilot/sync-state', { method: 'POST', body: JSON.stringify(payload) }),
  checkLiveAlerts: () =>
    request('/api/alerts/check-live', { method: 'POST' }),
};
