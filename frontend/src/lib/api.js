import { auth } from '@/firebase/firebaseConfig';

const SESSION_KEY = 'pulse_intraday_session_token';

export function getStoredToken() {
  try {
    return window.localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) window.localStorage.setItem(SESSION_KEY, token);
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function resolveAuthToken(explicitToken = '') {
  if (explicitToken) return explicitToken;
  const stored = getStoredToken();
  if (stored) return stored;
  if (auth?.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return '';
    }
  }
  return '';
}

async function request(url, options = {}) {
  const { authToken: explicitToken = '', headers: optionHeaders = {}, ...fetchOptions } = options;
  const token = await resolveAuthToken(explicitToken);
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...optionHeaders,
  };

  const res = await fetch(url, { ...fetchOptions, headers });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Unexpected response (${res.status})`);
  }
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.code = data.code;
    throw error;
  }
  return data;
}

export const pulseApi = {
  getIntraday: (symbol = 'NIFTY 50') =>
    request(`/api/pulse/intraday?symbol=${encodeURIComponent(symbol)}`),
  getHealth: () => request('/api/health'),
  getAuthDiagnostics: () => request('/api/auth/diagnostics'),
  requestRegistrationOtp: (payload) =>
    request('/api/auth/register/request-otp', { method: 'POST', body: JSON.stringify(payload) }),
  verifyRegistrationOtp: (payload) =>
    request('/api/auth/register/verify-otp', { method: 'POST', body: JSON.stringify(payload) }),
  completeRegistration: (payload) =>
    request('/api/auth/register/complete', { method: 'POST', body: JSON.stringify(payload) }),
  exchangeFirebaseSession: (payload) =>
    request('/api/auth/firebase-session', { method: 'POST', body: JSON.stringify(payload) }),
  syncAuth: (payload = {}, authToken = '') =>
    request('/api/auth/sync', {
      method: 'POST',
      authToken,
      body: JSON.stringify(payload),
    }),
  getMe: () => request('/api/auth/me'),
  updatePreferences: (prefs) =>
    request('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(prefs) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  getTrades: () => request('/api/trades'),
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
};
