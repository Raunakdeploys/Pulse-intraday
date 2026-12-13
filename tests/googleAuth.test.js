import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { initDatabase } from '../server/db/database.js';
import { getAccountByEmail, getSessionByToken } from '../server/db/pulseStore.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';

const EXPECTED_CLIENT_ID = '522950068696-jf8bfcelm3k7c88d46hn0t8ogk4tn7j0.apps.googleusercontent.com';
const EXPECTED_REDIRECT_URI = 'https://pulse-intraday.vercel.app/';

function startAuthTestServer({ fetchFn = globalThis.fetch } = {}) {
  const db = initDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api', createPulseRouter({ marketAdapter: { getHealthStatus: () => ({}) }, db, fetchFn }));
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, db });
    });
  });
}

async function apiJson(baseUrl, path, { method = 'GET', token = '', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text };
  }
  return { status: res.status, json };
}

test('Client auth config exposes public OAuth client ID and Vercel redirect URI with zero secrets', async () => {
  const { server, baseUrl } = await startAuthTestServer();
  try {
    const res = await apiJson(baseUrl, '/api/auth/client-config', {
      headers: { 'x-forwarded-host': 'pulse-intraday.vercel.app', 'x-forwarded-proto': 'https' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.googleConfigured, true);
    assert.equal(res.json.googleClientId, EXPECTED_CLIENT_ID);
    assert.equal(res.json.preferredRedirectUri, EXPECTED_REDIRECT_URI);
    assert.equal(res.json.originMatchesRegisteredRedirect, true);
    assert.equal(JSON.stringify(res.json).includes('GOCSPX'), false);
  } finally {
    server.close();
  }
});

test('Google OIDC id_token redirect flow verifies state, nonce, audience, persists account & isolates user data', async () => {
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_SECRET;

  let capturedNonce = '';
  const mockFetch = async (url) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
      return new Response(
        JSON.stringify({
          aud: EXPECTED_CLIENT_ID,
          iss: 'https://accounts.google.com',
          sub: 'google-sub-1001',
          email: 'investor.one@gmail.com',
          email_verified: 'true',
          name: 'Investor One',
          picture: 'https://lh3.googleusercontent.com/a/avatar1',
          nonce: capturedNonce,
          exp: String(Math.floor(Date.now() / 1000) + 3600),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const { server, baseUrl, db } = await startAuthTestServer({ fetchFn: mockFetch });
  try {
    const start = await apiJson(baseUrl, '/api/auth/google/start', {
      method: 'POST',
      body: { origin: 'https://pulse-intraday.vercel.app', redirectUri: 'https://pulse-intraday.vercel.app/' },
    });
    assert.equal(start.status, 200);
    assert.equal(start.json.flowMode, 'id_token');
    assert.equal(start.json.redirectUri, EXPECTED_REDIRECT_URI);
    const authUrl = new URL(start.json.authUrl);
    assert.equal(authUrl.origin, 'https://accounts.google.com');
    assert.equal(authUrl.searchParams.get('client_id'), EXPECTED_CLIENT_ID);
    assert.equal(authUrl.searchParams.get('redirect_uri'), EXPECTED_REDIRECT_URI);
    assert.equal(authUrl.searchParams.get('response_type'), 'id_token');
    capturedNonce = start.json.nonce;

    const verify = await apiJson(baseUrl, '/api/auth/google/verify', {
      method: 'POST',
      body: {
        idToken: 'mock.jwt.token',
        state: start.json.state,
        nonce: start.json.nonce,
      },
    });
    assert.equal(verify.status, 200);
    assert.ok(verify.json.token.startsWith('pulse_v1.'));
    assert.equal(verify.json.user.email, 'investor.one@gmail.com');
    assert.equal(verify.json.user.authMode, 'google');
    assert.equal(verify.json.user.avatarUrl, 'https://lh3.googleusercontent.com/a/avatar1');

    // Persisted in registered_accounts table
    const accountRow = getAccountByEmail(db, 'investor.one@gmail.com');
    assert.ok(accountRow);
    assert.equal(accountRow.google_sub, 'google-sub-1001');
    assert.equal(accountRow.email_verified, 1);

    // Replay of consumed state fails with 409
    const replay = await apiJson(baseUrl, '/api/auth/google/verify', {
      method: 'POST',
      body: {
        idToken: 'mock.jwt.token',
        state: start.json.state,
        nonce: start.json.nonce,
      },
    });
    assert.equal(replay.status, 409);

    // Trades saved under this Google user work and survive serverless container re-hydration
    const tradeRes = await apiJson(baseUrl, '/api/trades', {
      method: 'POST',
      token: verify.json.token,
      body: {
        symbol: 'RELIANCE',
        side: 'LONG',
        setup: 'VWAP Pullback',
        quantity: 10,
        entry_price: 1300,
        stop_loss: 1285,
      },
    });
    assert.equal(tradeRes.status, 201);

    const freshDb = initDatabase(':memory:');
    // Ensure pulse schema on fresh container and re-hydrate token
    const { ensurePulseSchema } = await import('../server/db/pulseStore.js');
    ensurePulseSchema(freshDb);
    const rehydrated = getSessionByToken(freshDb, verify.json.token);
    assert.ok(rehydrated);
    assert.equal(rehydrated.email, 'investor.one@gmail.com');
    assert.equal(rehydrated.googleSub, 'google-sub-1001');

    // Logout revokes token cleanly
    const out = await apiJson(baseUrl, '/api/auth/logout', { method: 'POST', token: verify.json.token });
    assert.equal(out.status, 200);
    const meAfterLogout = await apiJson(baseUrl, '/api/auth/me', { token: verify.json.token });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    server.close();
  }
});

test('Google Authorization Code + PKCE flow exchanges code via GOOGLE_CLIENT_SECRET when configured', async () => {
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_SECRET = 'test_runtime_secret_only';

  const mockFetch = async (url, opts) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      assert.equal(opts.method, 'POST');
      assert.ok(String(opts.body).includes('code=auth_code_123'));
      assert.ok(String(opts.body).includes('client_secret=test_runtime_secret_only'));
      return new Response(
        JSON.stringify({ id_token: 'exchanged.id.token', access_token: 'exchanged_access' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (String(url).startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
      return new Response(
        JSON.stringify({
          aud: EXPECTED_CLIENT_ID,
          iss: 'https://accounts.google.com',
          sub: 'google-sub-code-2002',
          email: 'pro.trader@gmail.com',
          email_verified: true,
          name: 'Pro Trader',
          exp: String(Math.floor(Date.now() / 1000) + 3600),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const { server, baseUrl, db } = await startAuthTestServer({ fetchFn: mockFetch });
  try {
    const start = await apiJson(baseUrl, '/api/auth/google/start', {
      method: 'POST',
      body: { origin: 'https://pulse-intraday.vercel.app', redirectUri: 'https://pulse-intraday.vercel.app/' },
    });
    assert.equal(start.status, 200);
    assert.equal(start.json.flowMode, 'code');
    const authUrl = new URL(start.json.authUrl);
    assert.equal(authUrl.searchParams.get('response_type'), 'code');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');

    const exchange = await apiJson(baseUrl, '/api/auth/google/exchange', {
      method: 'POST',
      body: {
        code: 'auth_code_123',
        state: start.json.state,
        codeVerifier: start.json.codeVerifier,
        redirectUri: EXPECTED_REDIRECT_URI,
      },
    });
    assert.equal(exchange.status, 200);
    assert.equal(exchange.json.user.email, 'pro.trader@gmail.com');
    assert.equal(getAccountByEmail(db, 'pro.trader@gmail.com')?.login_count, 1);
  } finally {
    if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    server.close();
  }
});

test('Auth sync rejects wrong audience, registered email/password accounts work, and demo routes fail in Vercel prod', async () => {
  const prevVercel = process.env.VERCEL;
  const mockFetch = async (url) => {
    if (String(url).includes('bad_aud_token')) {
      return new Response(
        JSON.stringify({
          aud: '999999-wrong-client.apps.googleusercontent.com',
          email: 'attacker@gmail.com',
          email_verified: true,
          exp: String(Math.floor(Date.now() / 1000) + 3600),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (String(url).includes('good_access_token')) {
      return new Response(
        JSON.stringify({ aud: EXPECTED_CLIENT_ID, expires_in: 3600, sub: 'sub-999' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (String(url) === 'https://www.googleapis.com/oauth2/v3/userinfo') {
      return new Response(
        JSON.stringify({
          sub: 'sub-999',
          email: 'gis.user@gmail.com',
          email_verified: true,
          name: 'GIS User',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 400 });
  };

  const { server, baseUrl } = await startAuthTestServer({ fetchFn: mockFetch });
  try {
    const badSync = await apiJson(baseUrl, '/api/auth/sync', {
      method: 'POST',
      body: { idToken: 'bad_aud_token' },
    });
    assert.equal(badSync.status, 403);

    const goodSync = await apiJson(baseUrl, '/api/auth/sync', {
      method: 'POST',
      body: { accessToken: 'good_access_token' },
    });
    assert.equal(goodSync.status, 200);
    assert.equal(goodSync.json.user.email, 'gis.user@gmail.com');

    // Registered account signup & login
    const reg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { email: 'desk.user@pulse.in', password: 'StrongPassword123', displayName: 'Desk User' },
    });
    assert.equal(reg.status, 201);

    const badPass = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'desk.user@pulse.in', password: 'WrongPassword' },
    });
    assert.equal(badPass.status, 401);

    const goodLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'desk.user@pulse.in', password: 'StrongPassword123' },
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.json.user.displayName, 'Desk User');

    // Demo login disabled under Vercel production runtime
    process.env.VERCEL = '1';
    const prodDemo = await apiJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    assert.equal(prodDemo.status, 403);
    const prodGoogleDemo = await apiJson(baseUrl, '/api/auth/google-demo', { method: 'POST' });
    assert.equal(prodGoogleDemo.status, 403);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    server.close();
  }
});
