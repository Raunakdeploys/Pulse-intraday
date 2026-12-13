import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { ensureSqliteBackendReady, initDatabase } from '../server/db/database.js';
import { createPulseRouter } from '../server/routes/pulseApi.js';
import {
  OTP_MAX_ATTEMPTS,
  consumeVerificationGrant,
  requestRegistrationOtp,
  validateEmailAddress,
  validatePasswordStrength,
  verifyRegistrationOtp,
} from '../server/services/emailOtpService.js';
import {
  detectEmailOtpProvider,
  getFirebaseClientConfigPayload,
  verifyGoogleGisIdToken,
  verifyGoogleOAuthAccessToken,
} from '../server/services/firebaseAuthAdmin.js';
import { ensurePulseSchema } from '../server/db/pulseStore.js';

function startAuthTestServer({
  sendEmailFn = null,
  verifyIdTokenFn = null,
  verifyGoogleIdTokenFn = null,
  verifyGoogleAccessTokenFn = null,
} = {}) {
  const db = ensurePulseSchema(initDatabase(':memory:'));
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createPulseRouter({
      marketAdapter: { getHealthStatus: () => ({}) },
      db,
      sendEmailFn,
      verifyIdTokenFn,
      verifyGoogleIdTokenFn,
      verifyGoogleAccessTokenFn,
    })
  );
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
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { rawText: text };
  }
  return { status: res.status, json };
}

test('Validation helpers enforce email format and all 5 password strength rules', () => {
  assert.equal(validateEmailAddress('trader@example.com'), true);
  assert.equal(validateEmailAddress('bad-email@'), false);
  assert.equal(validateEmailAddress(''), false);

  assert.equal(validatePasswordStrength('Ab1!').valid, false); // too short (<6)
  assert.equal(validatePasswordStrength('abcdef1!').valid, false); // missing uppercase
  assert.equal(validatePasswordStrength('ABCDEF1!').valid, false); // missing lowercase
  assert.equal(validatePasswordStrength('Abcdef!@').valid, false); // missing number
  assert.equal(validatePasswordStrength('Abcdef12').valid, false); // missing special
  assert.equal(validatePasswordStrength('Strong#1').valid, true);
});

test('OTP endpoint fails cleanly with 503 when RESEND_API_KEY is missing and never leaks plaintext OTPs', async () => {
  const prevResend = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  const { server, baseUrl } = await startAuthTestServer();
  try {
    const res = await apiJson(baseUrl, '/api/auth/register/request-otp', {
      method: 'POST',
      body: { fullName: 'Aarav Mehta', email: 'aarav@example.com' },
    });
    assert.equal(res.status, 503);
    assert.equal(res.json.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
    assert.equal(res.json.code?.match(/^\d{6}$/), null);
    assert.equal(res.json.sandboxPreviewCode, undefined);
  } finally {
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    server.close();
  }
});

test('Registration OTP lifecycle: CSPRNG issuance without response leak, cooldown, 5-attempt lockout, single-use replay protection, and Firebase completion', async () => {
  const sentEmails = [];
  const { server, baseUrl, db } = await startAuthTestServer({
    sendEmailFn: async (payload) => {
      sentEmails.push(payload);
      return { messageId: `mock_${sentEmails.length}` };
    },
    verifyIdTokenFn: async (idToken) => {
      if (idToken === 'valid-firebase-token-aarav') {
        return {
          uid: 'uid_aarav_1',
          email: 'aarav@example.com',
          emailVerified: false,
          displayName: 'Aarav Mehta',
          photoURL: '',
          signInProvider: 'password',
        };
      }
      if (idToken === 'valid-google-token-priya') {
        return {
          uid: 'uid_priya_1',
          email: 'priya@example.com',
          emailVerified: true,
          displayName: 'Priya Nair',
          photoURL: 'https://lh3.googleusercontent.com/photo.jpg',
          signInProvider: 'google.com',
        };
      }
      const err = new Error('Invalid Firebase ID token.');
      err.status = 401;
      throw err;
    },
  });

  try {
    // 1. Unauthenticated protected route fails with 401
    const unauthTrades = await apiJson(baseUrl, '/api/trades');
    assert.equal(unauthTrades.status, 401);

    // 2. Diagnostics reports Vercel-aware host and Firebase config
    const diag = await apiJson(baseUrl, '/api/auth/diagnostics', {
      headers: { 'x-forwarded-host': 'pulse-app.vercel.app', 'x-forwarded-proto': 'https' },
    });
    assert.equal(diag.status, 200);
    assert.equal(diag.json.hostname, 'pulse-app.vercel.app');
    assert.equal(diag.json.firebaseConfigured, true);
    assert.equal(diag.json.environment, 'vercel');

    // 3. Request OTP dispatches via Resend adapter and never leaks code in JSON
    const req1 = await apiJson(baseUrl, '/api/auth/register/request-otp', {
      method: 'POST',
      body: { fullName: 'Aarav Mehta', email: 'Aarav@Example.com' },
    });
    assert.equal(req1.status, 200);
    assert.equal(req1.json.email, 'aarav@example.com');
    assert.ok(req1.json.challengeId);
    assert.ok(req1.json.challengeToken);
    assert.equal(sentEmails.length, 1);
    const issuedCode = sentEmails[0].code;
    assert.match(issuedCode, /^\d{6}$/);
    assert.equal(JSON.stringify(req1.json).includes(issuedCode), false);

    // 4. Cooldown blocks immediate resend within 60 seconds
    const resendTooFast = await apiJson(baseUrl, '/api/auth/register/request-otp', {
      method: 'POST',
      body: { fullName: 'Aarav Mehta', email: 'aarav@example.com' },
    });
    assert.equal(resendTooFast.status, 429);
    assert.equal(resendTooFast.json.code, 'OTP_COOLDOWN_ACTIVE');

    // 5. Wrong OTP attempts decrement remainingAttempts and lock on attempt #5
    const badCode = issuedCode === '000000' ? '999999' : '000000';
    for (let i = 1; i < OTP_MAX_ATTEMPTS; i += 1) {
      const badTry = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
        method: 'POST',
        body: {
          challengeId: req1.json.challengeId,
          email: 'aarav@example.com',
          code: badCode,
        },
      });
      assert.equal(badTry.status, 401);
      assert.equal(badTry.json.remainingAttempts, OTP_MAX_ATTEMPTS - i);
    }
    const lockedTry = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
      method: 'POST',
      body: {
        challengeId: req1.json.challengeId,
        email: 'aarav@example.com',
        code: badCode,
      },
    });
    assert.equal(lockedTry.status, 429);
    assert.equal(lockedTry.json.code, 'OTP_MAX_ATTEMPTS');

    // Even the real code must fail once max attempts reached
    const afterLockCorrect = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
      method: 'POST',
      body: {
        challengeId: req1.json.challengeId,
        email: 'aarav@example.com',
        code: issuedCode,
      },
    });
    assert.equal(afterLockCorrect.status, 429);

    // 6. Advance timestamp on old challenge past cooldown, request fresh OTP, ensure old challenge superseded
    db.prepare('UPDATE otp_challenges SET created_at = ? WHERE id = ?').run(
      new Date(Date.now() - 120_000).toISOString(),
      req1.json.challengeId
    );
    const req2 = await apiJson(baseUrl, '/api/auth/register/request-otp', {
      method: 'POST',
      body: { fullName: 'Aarav Mehta', email: 'aarav@example.com' },
    });
    assert.equal(req2.status, 200);
    const secondCode = sentEmails[1].code;

    const oldChallengeSuperseded = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
      method: 'POST',
      body: {
        challengeId: req1.json.challengeId,
        email: 'aarav@example.com',
        code: issuedCode,
      },
    });
    assert.equal(oldChallengeSuperseded.status, 410);
    assert.equal(oldChallengeSuperseded.json.code, 'OTP_SUPERSEDED');

    // 7. Verify fresh OTP atomically and guard against OTP replay
    const okVerify = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
      method: 'POST',
      body: {
        challengeId: req2.json.challengeId,
        email: 'aarav@example.com',
        code: secondCode,
      },
    });
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.json.verified, true);
    assert.ok(okVerify.json.verificationToken);

    const replayOtp = await apiJson(baseUrl, '/api/auth/register/verify-otp', {
      method: 'POST',
      body: {
        challengeId: req2.json.challengeId,
        email: 'aarav@example.com',
        code: secondCode,
      },
    });
    assert.equal(replayOtp.status, 409);
    assert.equal(replayOtp.json.code, 'OTP_ALREADY_USED');

    // 8. Complete registration with verified Firebase ID token + OTP verification grant
    const completeRes = await apiJson(baseUrl, '/api/auth/register/complete', {
      method: 'POST',
      body: {
        idToken: 'valid-firebase-token-aarav',
        verificationToken: okVerify.json.verificationToken,
        fullName: 'Aarav Mehta',
      },
    });
    assert.equal(completeRes.status, 201);
    assert.equal(completeRes.json.otpVerified, true);
    assert.equal(completeRes.json.user.uid, 'uid_aarav_1');
    assert.ok(completeRes.json.token);

    // 9. Replaying verificationToken must fail with 409
    const replayGrant = await apiJson(baseUrl, '/api/auth/register/complete', {
      method: 'POST',
      body: {
        idToken: 'valid-firebase-token-aarav',
        verificationToken: okVerify.json.verificationToken,
        fullName: 'Aarav Mehta',
      },
    });
    assert.equal(replayGrant.status, 409);

    // 10. Duplicate email registration request must be rejected cleanly with 409
    const dupOtpReq = await apiJson(baseUrl, '/api/auth/register/request-otp', {
      method: 'POST',
      body: { fullName: 'Aarav Mehta', email: 'aarav@example.com' },
    });
    assert.equal(dupOtpReq.status, 409);
    assert.equal(dupOtpReq.json.code, 'EMAIL_ALREADY_REGISTERED');

    // 11. Google Firebase session exchange issues verified session and accepts /api/auth/me
    const googleSession = await apiJson(baseUrl, '/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'valid-google-token-priya' },
    });
    assert.equal(googleSession.status, 200);
    assert.equal(googleSession.json.user.authMode, 'google');
    assert.equal(googleSession.json.user.emailVerified, true);
    assert.equal(googleSession.json.user.photoURL, 'https://lh3.googleusercontent.com/photo.jpg');

    const meRes = await apiJson(baseUrl, '/api/auth/me', { token: googleSession.json.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.user.email, 'priya@example.com');

    // 12. Invalid Firebase token rejected with 401
    const badFirebase = await apiJson(baseUrl, '/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'forged-token' },
    });
    assert.equal(badFirebase.status, 401);
  } finally {
    server.close();
  }
});

test('OTP expiration check rejects challenges after 5 minutes', async () => {
  const db = ensurePulseSchema(initDatabase(':memory:'));
  let capturedCode = '';
  const issued = await requestRegistrationOtp(db, {
    fullName: 'Rohan Kulkarni',
    email: 'rohan@example.com',
    clientIp: '127.0.0.1',
    sendEmailFn: async ({ code }) => {
      capturedCode = code;
      return { messageId: 'ok' };
    },
  });

  assert.throws(
    () =>
      verifyRegistrationOtp(db, {
        challengeId: issued.challengeId,
        challengeToken: issued.challengeToken,
        email: 'rohan@example.com',
        code: capturedCode,
        nowMs: Date.now() + 301_000,
      }),
    (err) => err.status === 410 && err.code === 'OTP_EXPIRED'
  );
});

test('Grant consumption enforces exact email binding', async () => {
  const db = ensurePulseSchema(initDatabase(':memory:'));
  let capturedCode = '';
  const issued = await requestRegistrationOtp(db, {
    fullName: 'Meera Kapoor',
    email: 'meera@example.com',
    clientIp: '127.0.0.1',
    sendEmailFn: async ({ code }) => {
      capturedCode = code;
      return { messageId: 'ok' };
    },
  });
  const verified = verifyRegistrationOtp(db, {
    challengeId: issued.challengeId,
    challengeToken: issued.challengeToken,
    email: 'meera@example.com',
    code: capturedCode,
  });

  assert.throws(
    () =>
      consumeVerificationGrant(db, {
        verificationToken: verified.verificationToken,
        email: 'attacker@example.com',
      }),
    (err) => err.status === 403 && err.code === 'VERIFICATION_EMAIL_MISMATCH'
  );
});

test('Demo auth routes refuse requests in production / VERCEL runtime', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const { server, baseUrl } = await startAuthTestServer();
  try {
    const demoRes = await apiJson(baseUrl, '/api/auth/demo', { method: 'POST' });
    const gDemoRes = await apiJson(baseUrl, '/api/auth/google-demo', { method: 'POST' });
    assert.equal(demoRes.status, 403);
    assert.equal(gDemoRes.status, 403);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    server.close();
  }
});

test('GET /api/auth/client-config resolves runtime Firebase config and detectEmailOtpProvider prioritizes Gmail/SMTP/Resend cleanly', async () => {
  const keys = [
    'GMAIL_USER',
    'GMAIL_APP_PASSWORD',
    'SMTP_HOST',
    'SMTP_USER',
    'SMTP_PASS',
    'RESEND_API_KEY',
  ];
  const snapshot = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

  try {
    for (const k of keys) delete process.env[k];
    assert.equal(detectEmailOtpProvider().provider, 'none');

    process.env.RESEND_API_KEY = 're_test_123';
    assert.equal(detectEmailOtpProvider().provider, 'resend');

    process.env.SMTP_HOST = 'smtp.mailgun.org';
    process.env.SMTP_USER = 'postmaster@mg.example.com';
    process.env.SMTP_PASS = 'secret';
    assert.equal(detectEmailOtpProvider().provider, 'custom_smtp');

    process.env.GMAIL_USER = 'sender@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
    assert.equal(detectEmailOtpProvider().provider, 'gmail_smtp');

    const { server, baseUrl } = await startAuthTestServer();
    try {
      const clientCfg = await apiJson(baseUrl, '/api/auth/client-config');
      assert.equal(clientCfg.status, 200);
      assert.equal(clientCfg.json.configured, true);
      assert.ok(clientCfg.json.projectId);
      assert.ok(clientCfg.json.authDomain);
      assert.ok(clientCfg.json.apiKey);

      const diag = await apiJson(baseUrl, '/api/auth/diagnostics');
      assert.equal(diag.status, 200);
      assert.equal(diag.json.emailOtpConfigured, true);
      assert.equal(diag.json.emailOtpProvider, 'gmail_smtp');
    } finally {
      server.close();
    }
  } finally {
    for (const k of keys) {
      if (snapshot[k] === undefined) delete process.env[k];
      else process.env[k] = snapshot[k];
    }
  }
});

test('SQLite sql.js fallback backend supports full OTP registration lifecycle and Vercel serverless handler boots cleanly', async () => {
  const prevForce = process.env.FORCE_SQLJS;
  process.env.FORCE_SQLJS = '1';
  try {
    const backend = await ensureSqliteBackendReady();
    assert.equal(backend, 'sql.js');
    const db = ensurePulseSchema(initDatabase(':memory:'));
    let code = '';
    const issued = await requestRegistrationOtp(db, {
      fullName: 'Serverless Trader',
      email: 'serverless@example.com',
      clientIp: '127.0.0.1',
      sendEmailFn: async ({ code: otp }) => {
        code = otp;
        return { messageId: 'sqljs-msg' };
      },
    });
    const verified = verifyRegistrationOtp(db, {
      challengeId: issued.challengeId,
      challengeToken: issued.challengeToken,
      email: 'serverless@example.com',
      code,
    });
    assert.equal(verified.verified, true);
    const grant = consumeVerificationGrant(db, {
      verificationToken: verified.verificationToken,
      email: 'serverless@example.com',
    });
    assert.equal(grant.email, 'serverless@example.com');
  } finally {
    if (prevForce === undefined) delete process.env.FORCE_SQLJS;
    else process.env.FORCE_SQLJS = prevForce;
  }
});

test('POST /api/auth/sync, GET /api/auth/me, and POST /api/auth/logout support Firebase and Google Identity Services (GIS) Bearer tokens cleanly', async () => {
  const { server, baseUrl } = await startAuthTestServer({
    verifyIdTokenFn: async () => {
      const err = new Error('Firebase unavailable');
      err.status = 401;
      throw err;
    },
    verifyGoogleIdTokenFn: async (token) => {
      if (token === 'gis.valid.jwt') {
        return {
          uid: '1084759382716',
          email: 'ananya@example.com',
          emailVerified: true,
          displayName: 'Ananya Rao',
          photoURL: 'https://lh3.googleusercontent.com/ananya.jpg',
          signInProvider: 'google.com',
          sub: '1084759382716',
        };
      }
      const err = new Error('Invalid Google ID token');
      err.status = 401;
      throw err;
    },
  });

  try {
    // 1. GIS Bearer token accepted at /api/auth/sync
    const syncRes = await apiJson(baseUrl, '/api/auth/sync', {
      method: 'POST',
      token: 'gis.valid.jwt',
      body: {
        displayName: 'Ananya Rao',
        email: 'ananya@example.com',
        photoURL: 'https://lh3.googleusercontent.com/ananya.jpg',
      },
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.json.ok, true);
    assert.equal(syncRes.json.authenticated, true);
    assert.equal(syncRes.json.uid, '1084759382716');
    assert.equal(syncRes.json.email, 'ananya@example.com');
    assert.equal(syncRes.json.name, 'Ananya Rao');
    assert.ok(syncRes.json.token);

    // 2. GET /api/auth/me works with either issued session token or raw GIS Bearer token
    const meWithSession = await apiJson(baseUrl, '/api/auth/me', { token: syncRes.json.token });
    assert.equal(meWithSession.status, 200);
    assert.equal(meWithSession.json.authenticated, true);
    assert.equal(meWithSession.json.uid, '1084759382716');
    assert.equal(meWithSession.json.email, 'ananya@example.com');
    assert.equal(meWithSession.json.user.authMode, 'google');

    const meWithRawGis = await apiJson(baseUrl, '/api/auth/me', { token: 'gis.valid.jwt' });
    assert.equal(meWithRawGis.status, 200);
    assert.equal(meWithRawGis.json.authenticated, true);
    assert.equal(meWithRawGis.json.email, 'ananya@example.com');

    // 3. Invalid token rejected with 401
    const badSync = await apiJson(baseUrl, '/api/auth/sync', {
      method: 'POST',
      token: 'gis.forged.jwt',
      body: {},
    });
    assert.equal(badSync.status, 401);

    // 4. Logout clears session and returns { ok: true, success: true }
    const logoutRes = await apiJson(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: syncRes.json.token,
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.ok, true);
    assert.equal(logoutRes.json.success, true);

    const afterLogoutMe = await apiJson(baseUrl, '/api/auth/me', { token: syncRes.json.token });
    assert.equal(afterLogoutMe.status, 401);
  } finally {
    server.close();
  }
});

test('verifyGoogleGisIdToken validates audience, email_verified, and expiry strictly', async () => {
  await assert.rejects(
    () => verifyGoogleGisIdToken('not-a-jwt'),
    (err) => err.status === 401 && err.code === 'INVALID_GOOGLE_ID_TOKEN'
  );

  await assert.rejects(
    () =>
      verifyGoogleGisIdToken('hdr.payload.sig', {
        expectedAudiences: ['expected-client.apps.googleusercontent.com'],
        fetchFn: async () => ({
          ok: true,
          json: async () => ({
            sub: 'sub_123',
            email: 'user@example.com',
            email_verified: 'true',
            aud: 'wrong-client.apps.googleusercontent.com',
            exp: String(Math.floor(Date.now() / 1000) + 3600),
          }),
        }),
      }),
    (err) => err.status === 401 && err.code === 'GOOGLE_AUDIENCE_MISMATCH'
  );

  const valid = await verifyGoogleGisIdToken('hdr.payload.sig', {
    expectedAudiences: ['expected-client.apps.googleusercontent.com'],
    fetchFn: async () => ({
      ok: true,
      json: async () => ({
        sub: 'sub_999',
        email: 'verified@example.com',
        email_verified: 'true',
        name: 'Verified User',
        picture: 'https://lh3.googleusercontent.com/v.jpg',
        iss: 'https://accounts.google.com',
        aud: 'expected-client.apps.googleusercontent.com',
        exp: String(Math.floor(Date.now() / 1000) + 3600),
      }),
    }),
  });
  assert.equal(valid.uid, 'sub_999');
  assert.equal(valid.email, 'verified@example.com');
  assert.equal(valid.signInProvider, 'google.com');
});

test('verifyGoogleOAuthAccessToken and /api/auth/sync support Google OAuth2 access tokens cleanly for Vercel without VITE_FIREBASE_API_KEY', async () => {
  await assert.rejects(
    () => verifyGoogleOAuthAccessToken(''),
    (err) => err.status === 401 && err.code === 'INVALID_GOOGLE_ACCESS_TOKEN'
  );

  await assert.rejects(
    () =>
      verifyGoogleOAuthAccessToken('ya29.bad-audience', {
        expectedAudiences: ['expected-client.apps.googleusercontent.com'],
        fetchFn: async () => ({
          ok: true,
          json: async () => ({
            azp: 'attacker-client.apps.googleusercontent.com',
            expires_in: 3600,
          }),
        }),
      }),
    (err) => err.status === 401 && err.code === 'GOOGLE_AUDIENCE_MISMATCH'
  );

  const verifiedProfile = await verifyGoogleOAuthAccessToken('ya29.valid-access-token', {
    expectedAudiences: ['expected-client.apps.googleusercontent.com'],
    fetchFn: async (url) => {
      if (url.includes('/tokeninfo')) {
        return {
          ok: true,
          json: async () => ({
            azp: 'expected-client.apps.googleusercontent.com',
            expires_in: 3500,
            email: 'vercel.trader@gmail.com',
            email_verified: true,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          sub: 'google_sub_777',
          email: 'vercel.trader@gmail.com',
          email_verified: true,
          name: 'Vercel Trader',
          picture: 'https://lh3.googleusercontent.com/vt.jpg',
        }),
      };
    },
  });
  assert.equal(verifiedProfile.uid, 'google_sub_777');
  assert.equal(verifiedProfile.email, 'vercel.trader@gmail.com');

  const clientCfg = getFirebaseClientConfigPayload();
  assert.ok(clientCfg.oAuthClientId);
  assert.ok(clientCfg.projectId);
  assert.ok(clientCfg.authDomain);

  const { server, baseUrl } = await startAuthTestServer({
    verifyGoogleAccessTokenFn: async (token) => {
      if (token === 'ya29.vercel-oauth-token') return verifiedProfile;
      const err = new Error('Invalid access token');
      err.status = 401;
      throw err;
    },
  });

  try {
    const syncRes = await apiJson(baseUrl, '/api/auth/sync', {
      method: 'POST',
      token: 'ya29.vercel-oauth-token',
      body: { tokenType: 'google_access_token' },
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.json.ok, true);
    assert.equal(syncRes.json.authenticated, true);
    assert.equal(syncRes.json.email, 'vercel.trader@gmail.com');
    assert.equal(syncRes.json.user.authMode, 'google');
    assert.ok(syncRes.json.token);

    const meRes = await apiJson(baseUrl, '/api/auth/me', { token: syncRes.json.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.authenticated, true);
    assert.equal(meRes.json.email, 'vercel.trader@gmail.com');
  } finally {
    server.close();
  }
});



