import { pulseApi } from '@/lib/api';

const OAUTH_CTX_KEY = 'pulse_google_oauth_ctx_v1';

export function clearGsiCooldownCookie() {
  try {
    const hostname = window.location.hostname;
    const parts = hostname.split('.');
    const domains = [hostname];
    if (parts.length > 2) {
      domains.push(`.${parts.slice(-2).join('.')}`);
    }
    document.cookie = 'g_state=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    for (const d of domains) {
      document.cookie = `g_state=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=${d};`;
    }
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function disableGoogleAutoSelect() {
  clearGsiCooldownCookie();
  try {
    window.google?.accounts?.id?.disableAutoSelect?.();
  } catch {
    // Ignore if GIS is not loaded
  }
}

export function waitForGoogleIdentityServices(timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (window.google?.accounts?.id || window.google?.accounts?.oauth2) {
      resolve(window.google.accounts);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.id || window.google?.accounts?.oauth2) {
        window.clearInterval(timer);
        resolve(window.google.accounts);
      } else if (Date.now() - start >= timeoutMs) {
        window.clearInterval(timer);
        resolve(null);
      }
    }, 80);
  });
}

function saveOAuthContext(ctx) {
  try {
    window.sessionStorage.setItem(OAUTH_CTX_KEY, JSON.stringify(ctx));
  } catch {
    // Ignore storage restriction
  }
}

function takeOAuthContext() {
  try {
    const raw = window.sessionStorage.getItem(OAUTH_CTX_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(OAUTH_CTX_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatGoogleAuthError(errorCode, errorDesc, origin) {
  const code = String(errorCode || '').toLowerCase();
  const desc = String(errorDesc || '').trim();

  if (code === 'access_denied') {
    return (
      'Google Sign-In was cancelled or blocked (access_denied). ' +
      'If Google showed an unverified/testing app block, set your Google Cloud OAuth Audience to "In production" (or add your email under Test users).'
    );
  }
  if (code === 'redirect_uri_mismatch') {
    return `Google OAuth redirect URI mismatch for ${origin}/. Verify ${origin}/ is added under Authorized redirect URIs in Google Cloud Console.`;
  }
  if (code === 'origin_mismatch') {
    return `Origin ${origin} is not listed under Authorized JavaScript origins in Google Cloud Console.`;
  }
  return desc || `Google Sign-In failed (${errorCode || 'unknown_error'}).`;
}

function runGisTokenPopup(clientId) {
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2?.initTokenClient) {
      reject(new Error('Google Identity Services popup is unavailable.'));
      return;
    }

    let settled = false;
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      prompt: 'select_account',
      callback: async (tokenResponse) => {
        if (settled) return;
        if (tokenResponse?.error) {
          settled = true;
          reject(new Error(formatGoogleAuthError(tokenResponse.error, tokenResponse.error_description, window.location.origin)));
          return;
        }
        if (!tokenResponse?.access_token) {
          settled = true;
          reject(new Error('Google did not return an access token.'));
          return;
        }
        try {
          const session = await pulseApi.syncGoogleToken({ accessToken: tokenResponse.access_token });
          settled = true;
          resolve(session);
        } catch (err) {
          settled = true;
          reject(err);
        }
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        if (err?.type === 'popup_closed') {
          reject(new Error('Google Sign-In popup was closed before completing sign-in.'));
          return;
        }
        if (err?.type === 'popup_failed_to_open') {
          reject(new Error('Popup was blocked by the browser. Allow popups for this site and try again.'));
          return;
        }
        reject(new Error(err?.message || 'Google Sign-In popup error.'));
      },
    });

    client.requestAccessToken({ prompt: 'select_account' });
  });
}

export async function renderGoogleOneTapButton(container, clientId, { onSuccess, onError, onStartLoading } = {}) {
  if (!container || !clientId) return false;
  const accounts = await waitForGoogleIdentityServices(4500);
  if (!accounts?.id) return false;

  clearGsiCooldownCookie();
  accounts.id.initialize({
    client_id: clientId,
    auto_select: false,
    cancel_on_tap_outside: true,
    callback: async (response) => {
      if (!response?.credential) {
        onError?.(new Error('Google did not return a credential token.'));
        return;
      }
      onStartLoading?.();
      try {
        const session = await pulseApi.syncGoogleToken({ idToken: response.credential });
        onSuccess?.(session);
      } catch (err) {
        onError?.(err);
      }
    },
  });

  container.innerHTML = '';
  accounts.id.renderButton(container, {
    type: 'standard',
    shape: 'pill',
    theme: 'outline',
    text: 'continue_with',
    size: 'large',
    width: Math.min(360, Math.max(240, container.clientWidth || 320)),
  });
  return true;
}

export async function startGoogleSignIn({ returnTo = '/workspace/overview' } = {}) {
  clearGsiCooldownCookie();
  const cfg = await pulseApi.getAuthClientConfig();
  if (!cfg?.googleConfigured || !cfg?.googleClientId) {
    throw new Error('Google Sign-In client ID is not configured.');
  }

  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  const currentRedirect = `${window.location.origin}/`;
  const isRegisteredOrigin =
    Boolean(cfg.originMatchesRegisteredRedirect) ||
    (Array.isArray(cfg.registeredRedirectUris) &&
      cfg.registeredRedirectUris.some((u) => u.toLowerCase() === currentRedirect.toLowerCase()));

  // Top-level Vercel production (or any registered redirect origin):
  // Use full-page Google OAuth 2.0 redirect matching registered redirect_uri ("https://pulse-intraday.vercel.app/").
  if (!inIframe && isRegisteredOrigin) {
    const start = await pulseApi.startGoogleOAuth({
      origin: window.location.origin,
      redirectUri: currentRedirect,
    });
    saveOAuthContext({
      state: start.state,
      nonce: start.nonce,
      codeVerifier: start.codeVerifier,
      redirectUri: start.redirectUri,
      flowMode: start.flowMode,
      returnTo,
      createdAt: Date.now(),
    });
    window.location.assign(start.authUrl);
    return { redirecting: true };
  }

  // Inside an iframe (AI Studio Preview) or secondary origin:
  // Use GIS popup flow with the active client ID.
  const accounts = await waitForGoogleIdentityServices(4500);
  if (accounts?.oauth2?.initTokenClient) {
    const session = await runGisTokenPopup(cfg.googleClientId);
    return { redirecting: false, session };
  }

  if (!inIframe) {
    const start = await pulseApi.startGoogleOAuth({
      origin: window.location.origin,
      redirectUri: cfg.preferredRedirectUri || currentRedirect,
    });
    saveOAuthContext({
      state: start.state,
      nonce: start.nonce,
      codeVerifier: start.codeVerifier,
      redirectUri: start.redirectUri,
      flowMode: start.flowMode,
      returnTo,
      createdAt: Date.now(),
    });
    window.location.assign(start.authUrl);
    return { redirecting: true };
  }

  throw new Error(
    `Google Sign-In script could not load inside this preview frame. Open ${cfg.preferredRedirectUri || window.location.origin} directly to sign in with Google.`
  );
}

export async function consumeGoogleOAuthCallback() {
  const searchParams = new URLSearchParams(window.location.search || '');
  const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
  const hashParams = new URLSearchParams(rawHash);

  const errorCode = searchParams.get('error') || hashParams.get('error');
  const errorDesc = searchParams.get('error_description') || hashParams.get('error_description');
  const code = searchParams.get('code');
  const idToken = hashParams.get('id_token');
  const state = searchParams.get('state') || hashParams.get('state');

  if (!errorCode && !code && !idToken) {
    return null;
  }

  const ctx = takeOAuthContext();

  // Immediately strip sensitive tokens/codes from URL bar
  try {
    const cleanUrl = `${window.location.pathname}`;
    window.history.replaceState({}, document.title, cleanUrl || '/');
  } catch {
    // Ignore history error
  }

  if (errorCode) {
    throw new Error(formatGoogleAuthError(errorCode, errorDesc, window.location.origin));
  }

  if (!state) {
    throw new Error('Missing Google OAuth security state parameter.');
  }
  if (ctx?.state && ctx.state !== state) {
    throw new Error('Google OAuth state verification mismatch. Please try signing in again.');
  }

  if (code) {
    const session = await pulseApi.exchangeGoogleCode({
      code,
      state,
      codeVerifier: ctx?.codeVerifier || '',
      redirectUri: ctx?.redirectUri || `${window.location.origin}/`,
    });
    return {
      session,
      returnTo: ctx?.returnTo || '/workspace/overview',
    };
  }

  if (idToken) {
    const session = await pulseApi.verifyGoogleRedirectToken({
      idToken,
      state,
      nonce: ctx?.nonce || '',
    });
    return {
      session,
      returnTo: ctx?.returnTo || '/workspace/overview',
    };
  }

  return null;
}
