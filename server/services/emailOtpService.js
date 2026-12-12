import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { createId } from '../db/database.js';
import { getOtpSecret } from '../db/pulseStore.js';

export const OTP_TTL_SECONDS = 300; // 5 minutes
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;
export const GRANT_TTL_SECONDS = 600; // 10 minutes to complete password step
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateEmailAddress(email) {
  const clean = normalizeEmail(email);
  return Boolean(clean && clean.length <= 254 && EMAIL_REGEX.test(clean));
}

export function validatePasswordStrength(password) {
  const pw = typeof password === 'string' ? password : '';
  const checks = {
    minLength: pw.length >= 6,
    uppercase: /[A-Z]/.test(pw),
    lowercase: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  };
  const valid = Object.values(checks).every(Boolean);
  return { valid, checks };
}

function hmacSha256Hex(secret, value) {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

function signTokenPayload(payload, purpose = 'challenge') {
  const body = Buffer.from(JSON.stringify({ ...payload, p: purpose }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getOtpSecret()).update(body).digest('base64url');
  return `${purpose}_v1.${body}.${sig}`;
}

function verifyTokenPayload(token, expectedPurpose) {
  if (!token || typeof token !== 'string' || !token.startsWith(`${expectedPurpose}_v1.`)) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getOtpSecret()).update(body).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload?.p !== expectedPurpose) return null;
    if (typeof payload.exp === 'number' && Date.now() > payload.exp) return { ...payload, expired: true };
    return payload;
  } catch {
    return null;
  }
}

export function computeChallengeOtpHash({ challengeId, email, code }) {
  return hmacSha256Hex(
    getOtpSecret(),
    `${String(challengeId)}:${normalizeEmail(email)}:${String(code).trim()}`
  );
}

function safeHexEqual(aHex, bHex) {
  if (!aHex || !bHex || typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function checkRateLimitBucket(db, bucketKey, maxCount, windowMs) {
  const now = Date.now();
  const row = db.prepare('SELECT bucket_key, count, window_start FROM otp_rate_limits WHERE bucket_key = ?').get(bucketKey);
  if (!row || now - Number(row.window_start) >= windowMs) {
    db.prepare(
      'INSERT OR REPLACE INTO otp_rate_limits (bucket_key, count, window_start) VALUES (?, 1, ?)'
    ).run(bucketKey, now);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (Number(row.count) >= maxCount) {
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - Number(row.window_start))) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  db.prepare('UPDATE otp_rate_limits SET count = count + 1 WHERE bucket_key = ?').run(bucketKey);
  return { allowed: true, retryAfterSeconds: 0 };
}

function buildOtpEmailContent({ fullName, code }) {
  const safeName = String(fullName || 'Trader').replace(/[<>]/g, '').slice(0, 80);
  const subject = `${code} is your pulse intraday verification code`;
  const text = `Hello ${safeName}, your pulse intraday 6-digit verification code is ${code}. It expires in 5 minutes and can only be used once.`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:480px;margin:0 auto;padding:28px 24px;background:#fbfbfd;border:1px solid #e5e7eb;border-radius:16px;color:#1d1d1f;">
      <p style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#0071e3;margin:0 0 8px;">pulse intraday</p>
      <h1 style="font-size:20px;font-weight:600;margin:0 0 12px;">Verify your email address</h1>
      <p style="font-size:14px;line-height:1.55;color:#424245;margin:0 0 20px;">
        Hello ${safeName}, enter this 6-digit verification code to continue creating your account. This code expires in <strong>5 minutes</strong> and can only be used once.
      </p>
      <div style="background:#ffffff;border:1px solid #d1d5db;border-radius:12px;padding:18px;text-align:center;margin:0 0 20px;">
        <span style="font-size:32px;font-weight:700;letter-spacing:0.32em;color:#111827;font-variant-numeric:tabular-nums;">${code}</span>
      </div>
      <p style="font-size:12px;line-height:1.5;color:#6e6e73;margin:0;">
        Never share this code with anyone. If you did not request account registration, you can safely ignore this email.
      </p>
    </div>
  `;
  return { subject, text, html };
}

async function sendViaNodemailer({ host, port, secure, user, pass, from, to, subject, text, html }) {
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 12_000,
  });

  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
    });
    return { messageId: info?.messageId || null, provider: host === 'smtp.gmail.com' ? 'gmail_smtp' : 'custom_smtp' };
  } catch (smtpErr) {
    const msg = smtpErr?.message || 'SMTP connection error';
    const isAuthErr = smtpErr?.code === 'EAUTH' || /Invalid login|535|Username and Password not accepted/i.test(msg);
    const err = new Error(
      isAuthErr
        ? 'Email sender authentication failed. For Gmail, enable 2-Step Verification and generate a 16-character Google App Password (do not use your normal Gmail password) in GMAIL_APP_PASSWORD.'
        : `Email SMTP delivery failed (${msg}). Verify GMAIL_USER / GMAIL_APP_PASSWORD or SMTP_* environment variables.`
    );
    err.status = 502;
    err.code = 'EMAIL_DELIVERY_FAILED';
    throw err;
  }
}

export async function sendResendOtpEmail({ email, fullName, code, sendEmailFn = null }) {
  if (typeof sendEmailFn === 'function') {
    return sendEmailFn({ email, fullName, code, expiresMinutes: 5 });
  }

  const { subject, text, html } = buildOtpEmailContent({ fullName, code });

  // 1. Gmail SMTP via Nodemailer (works out of the box with any recipient Gmail using a free Google App Password)
  const gmailUser = String(process.env.GMAIL_USER || process.env.EMAIL_USER || '').trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || process.env.EMAIL_PASS || '').trim().replace(/\s+/g, '');
  if (gmailUser && gmailPass) {
    return sendViaNodemailer({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: gmailUser,
      pass: gmailPass,
      from: `pulse intraday <${gmailUser}>`,
      to: email,
      subject,
      text,
      html,
    });
  }

  // 2. Custom SMTP Server via Nodemailer
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  if (smtpHost && smtpUser && smtpPass) {
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    return sendViaNodemailer({
      host: smtpHost,
      port: Number.isFinite(smtpPort) ? smtpPort : 465,
      secure: smtpPort === 465,
      user: smtpUser,
      pass: smtpPass,
      from: String(process.env.SMTP_FROM || '').trim() || `pulse intraday <${smtpUser}>`,
      to: email,
      subject,
      text,
      html,
    });
  }

  // 3. Resend API (requires verified domain to deliver to arbitrary user Gmail accounts)
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'Email OTP delivery is not configured on the server. Add GMAIL_USER + GMAIL_APP_PASSWORD (recommended) or RESEND_API_KEY in Vercel Environment Variables and redeploy.'
    );
    err.status = 503;
    err.code = 'EMAIL_PROVIDER_NOT_CONFIGURED';
    throw err;
  }

  const fromEmail = String(process.env.RESEND_FROM_EMAIL || '').trim() || 'pulse intraday <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [email],
      subject,
      html,
      text,
    }),
  });

  const bodyText = await res.text();
  let parsed = {};
  try {
    parsed = bodyText ? JSON.parse(bodyText) : {};
  } catch {
    parsed = { message: bodyText };
  }

  if (!res.ok) {
    const providerMessage = parsed?.message || parsed?.error?.message || `Resend returned HTTP ${res.status}`;
    const isSandboxRestriction = /testing emails to your own email address|verify a domain/i.test(providerMessage);
    const err = new Error(
      isSandboxRestriction
        ? `Resend sandbox ("onboarding@resend.dev") only sends to your own Resend email unless you verify a domain. Either verify a domain in Resend or set GMAIL_USER + GMAIL_APP_PASSWORD in Vercel to send OTPs to any user's Gmail.`
        : `Email delivery failed: ${providerMessage}. Check RESEND_API_KEY or switch to GMAIL_USER + GMAIL_APP_PASSWORD.`
    );
    err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
    err.code = 'EMAIL_DELIVERY_FAILED';
    throw err;
  }

  return { messageId: parsed.id || null, provider: 'resend' };
}

export async function requestRegistrationOtp(db, { fullName, email, clientIp = 'unknown', sendEmailFn = null }) {
  const cleanName = String(fullName || '').trim();
  const cleanEmail = normalizeEmail(email);

  if (cleanName.length < 2 || cleanName.length > 100) {
    const err = new Error('Enter your full name (2 to 100 characters).');
    err.status = 400;
    err.code = 'INVALID_NAME';
    throw err;
  }
  if (!validateEmailAddress(cleanEmail)) {
    const err = new Error('Enter a valid email address.');
    err.status = 400;
    err.code = 'INVALID_EMAIL';
    throw err;
  }

  // Check if an account already exists in our server registration ledger
  const existingAccount = db
    .prepare('SELECT email, provider_id FROM registered_accounts WHERE email = ?')
    .get(cleanEmail);
  if (existingAccount) {
    const err = new Error(
      'An account with this email already exists. Please sign in or reset your password.'
    );
    err.status = 409;
    err.code = 'EMAIL_ALREADY_REGISTERED';
    throw err;
  }

  // Check active cooldown on latest challenge for this email (60s)
  const latestChallenge = db
    .prepare(
      'SELECT created_at, superseded_at, used_at FROM otp_challenges WHERE email = ? ORDER BY created_at DESC LIMIT 1'
    )
    .get(cleanEmail);
  if (latestChallenge && !latestChallenge.used_at) {
    const elapsedSec = Math.floor((Date.now() - Date.parse(latestChallenge.created_at)) / 1000);
    if (elapsedSec >= 0 && elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
      const retryAfter = OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
      const err = new Error(`Please wait ${retryAfter} seconds before requesting a new verification code.`);
      err.status = 429;
      err.code = 'OTP_COOLDOWN_ACTIVE';
      err.retryAfterSeconds = retryAfter;
      throw err;
    }
  }

  // Rate limits: max 8 per email/hour, max 20 per IP/hour
  const emailLimit = checkRateLimitBucket(db, `email:${cleanEmail}`, 8, 3600_000);
  if (!emailLimit.allowed) {
    const err = new Error(`Too many verification requests for this email. Try again in ${emailLimit.retryAfterSeconds}s.`);
    err.status = 429;
    err.code = 'RATE_LIMITED';
    err.retryAfterSeconds = emailLimit.retryAfterSeconds;
    throw err;
  }
  const ipLimit = checkRateLimitBucket(db, `ip:${clientIp}`, 20, 3600_000);
  if (!ipLimit.allowed) {
    const err = new Error(`Too many requests from this network. Try again in ${ipLimit.retryAfterSeconds}s.`);
    err.status = 429;
    err.code = 'RATE_LIMITED';
    err.retryAfterSeconds = ipLimit.retryAfterSeconds;
    throw err;
  }

  // Verify email provider config & deliver BEFORE finalizing challenge persistence
  const code = String(crypto.randomInt(100000, 1000000));
  const challengeId = createId('otp');
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAtMs = nowMs + OTP_TTL_SECONDS * 1000;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const codeHash = computeChallengeOtpHash({ challengeId, email: cleanEmail, code });

  // Deliver via Resend (never returns OTP in response; fails honestly if unconfigured)
  const delivery = await sendResendOtpEmail({
    email: cleanEmail,
    fullName: cleanName,
    code,
    sendEmailFn,
  });

  // Invalidate any prior non-used challenges atomically when storing the new challenge
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'UPDATE otp_challenges SET superseded_at = ? WHERE email = ? AND used_at IS NULL AND superseded_at IS NULL'
    ).run(createdAt, cleanEmail);

    db.prepare(`
      INSERT INTO otp_challenges (
        id, email, full_name, code_hash, expires_at, attempts, used_at, superseded_at, created_ip, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)
    `).run(challengeId, cleanEmail, cleanName, codeHash, expiresAt, String(clientIp || '').slice(0, 64), createdAt);
    db.exec('COMMIT');
  } catch (dbErr) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure
    }
    throw dbErr;
  }

  // Signed challengeToken holds ONLY HMAC hash (never plaintext OTP) for Vercel multi-container resilience
  const challengeToken = signTokenPayload(
    {
      cid: challengeId,
      email: cleanEmail,
      name: cleanName,
      hash: codeHash,
      exp: expiresAtMs,
      iat: nowMs,
    },
    'challenge'
  );

  return {
    challengeId,
    challengeToken,
    email: cleanEmail,
    expiresAt,
    expiresInSeconds: OTP_TTL_SECONDS,
    cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    maxAttempts: OTP_MAX_ATTEMPTS,
    deliveryMessageId: delivery?.messageId || null,
  };
}

export function verifyRegistrationOtp(db, { challengeId, challengeToken = null, email, code, nowMs = Date.now() }) {
  const cleanEmail = normalizeEmail(email);
  const cleanCode = String(code || '').trim();

  if (!validateEmailAddress(cleanEmail)) {
    const err = new Error('Enter a valid email address.');
    err.status = 400;
    err.code = 'INVALID_EMAIL';
    throw err;
  }
  if (!challengeId || !/^\d{6}$/.test(cleanCode)) {
    const err = new Error('Enter the 6-digit numeric verification code.');
    err.status = 400;
    err.code = 'INVALID_OTP_FORMAT';
    throw err;
  }

  let matchedFullName = '';
  let usedStatefulRow = false;

  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare('SELECT * FROM otp_challenges WHERE id = ? AND email = ?')
      .get(challengeId, cleanEmail);

    if (row) {
      usedStatefulRow = true;
      matchedFullName = row.full_name || '';

      if (row.superseded_at) {
        db.exec('COMMIT');
        const err = new Error('A newer verification code was sent. Please use the latest code.');
        err.status = 410;
        err.code = 'OTP_SUPERSEDED';
        throw err;
      }
      if (row.used_at) {
        db.exec('COMMIT');
        const err = new Error('This verification code has already been used.');
        err.status = 409;
        err.code = 'OTP_ALREADY_USED';
        throw err;
      }
      if (nowMs > Date.parse(row.expires_at)) {
        db.exec('COMMIT');
        const err = new Error('Verification code expired (5-minute limit). Request a new code.');
        err.status = 410;
        err.code = 'OTP_EXPIRED';
        throw err;
      }
      if (row.attempts >= OTP_MAX_ATTEMPTS) {
        db.exec('COMMIT');
        const err = new Error('Too many incorrect attempts (5 maximum). Request a new code.');
        err.status = 429;
        err.code = 'OTP_MAX_ATTEMPTS';
        throw err;
      }

      const candidateHash = computeChallengeOtpHash({ challengeId, email: cleanEmail, code: cleanCode });
      if (!safeHexEqual(row.code_hash, candidateHash)) {
        const nextAttempts = Number(row.attempts) + 1;
        db.prepare('UPDATE otp_challenges SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
        db.exec('COMMIT');
        const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
        const err = new Error(
          remaining > 0
            ? `Incorrect 6-digit verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts (5 maximum). Request a new code.'
        );
        err.status = remaining > 0 ? 401 : 429;
        err.code = remaining > 0 ? 'OTP_INVALID' : 'OTP_MAX_ATTEMPTS';
        err.remainingAttempts = remaining;
        throw err;
      }

      // Atomic compare-and-set to guarantee concurrent verify calls cannot succeed twice
      const nowIso = new Date(nowMs).toISOString();
      const upd = db
        .prepare('UPDATE otp_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL')
        .run(nowIso, row.id);
      if (!upd || upd.changes === 0) {
        db.exec('COMMIT');
        const err = new Error('This verification code has already been used.');
        err.status = 409;
        err.code = 'OTP_ALREADY_USED';
        throw err;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Already committed or rolled back
    }
    throw err;
  }

  // Ephemeral serverless cross-instance fallback if SQLite row wasn't present on this instance
  if (!usedStatefulRow) {
    const tokenData = verifyTokenPayload(challengeToken, 'challenge');
    if (!tokenData) {
      const err = new Error('Verification session not found. Request a new 6-digit code.');
      err.status = 404;
      err.code = 'OTP_NOT_FOUND';
      throw err;
    }
    if (tokenData.expired) {
      const err = new Error('Verification code expired (5-minute limit). Request a new code.');
      err.status = 410;
      err.code = 'OTP_EXPIRED';
      throw err;
    }
    if (tokenData.cid !== challengeId || tokenData.email !== cleanEmail) {
      const err = new Error('Verification session mismatch. Request a new code.');
      err.status = 400;
      err.code = 'OTP_SESSION_MISMATCH';
      throw err;
    }

    // Track per-instance attempts & used challenge IDs even in stateless fallback
    const statRow = db.prepare('SELECT attempts, used_at FROM otp_challenges WHERE id = ?').get(challengeId);
    if (statRow?.used_at) {
      const err = new Error('This verification code has already been used.');
      err.status = 409;
      err.code = 'OTP_ALREADY_USED';
      throw err;
    }

    const candidateHash = computeChallengeOtpHash({ challengeId, email: cleanEmail, code: cleanCode });
    if (!safeHexEqual(tokenData.hash, candidateHash)) {
      const prevAttempts = Number(statRow?.attempts || 0) + 1;
      db.prepare(`
        INSERT OR REPLACE INTO otp_challenges (
          id, email, full_name, code_hash, expires_at, attempts, used_at, superseded_at, created_ip, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 'serverless_fallback', ?)
      `).run(
        challengeId,
        cleanEmail,
        tokenData.name || '',
        tokenData.hash,
        new Date(tokenData.exp).toISOString(),
        prevAttempts,
        new Date(nowMs).toISOString()
      );
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - prevAttempts);
      const err = new Error(
        remaining > 0
          ? `Incorrect 6-digit verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many incorrect attempts (5 maximum). Request a new code.'
      );
      err.status = remaining > 0 ? 401 : 429;
      err.code = remaining > 0 ? 'OTP_INVALID' : 'OTP_MAX_ATTEMPTS';
      err.remainingAttempts = remaining;
      throw err;
    }

    matchedFullName = tokenData.name || '';
    db.prepare(`
      INSERT OR REPLACE INTO otp_challenges (
        id, email, full_name, code_hash, expires_at, attempts, used_at, superseded_at, created_ip, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, 'serverless_fallback', ?)
    `).run(
      challengeId,
      cleanEmail,
      matchedFullName,
      tokenData.hash,
      new Date(tokenData.exp).toISOString(),
      new Date(nowMs).toISOString(),
      new Date(nowMs).toISOString()
    );
  }

  // Mint single-use, email-bound verification grant token for Step 3 password completion
  const jti = crypto.randomBytes(12).toString('hex');
  const grantExpMs = nowMs + GRANT_TTL_SECONDS * 1000;
  const verificationToken = signTokenPayload(
    {
      jti,
      cid: challengeId,
      email: cleanEmail,
      name: matchedFullName,
      exp: grantExpMs,
      iat: nowMs,
    },
    'otpgrant'
  );
  const grantHash = hmacSha256Hex(getOtpSecret(), verificationToken);
  db.prepare(`
    INSERT INTO otp_verified_grants (token_hash, email, full_name, challenge_id, expires_at, consumed_at, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?)
  `).run(grantHash, cleanEmail, matchedFullName, challengeId, new Date(grantExpMs).toISOString(), new Date(nowMs).toISOString());

  return {
    verified: true,
    email: cleanEmail,
    fullName: matchedFullName,
    verificationToken,
    expiresInSeconds: GRANT_TTL_SECONDS,
  };
}

export function consumeVerificationGrant(db, { verificationToken, email }) {
  const cleanEmail = normalizeEmail(email);
  const payload = verifyTokenPayload(verificationToken, 'otpgrant');
  if (!payload) {
    const err = new Error('OTP verification proof is invalid. Please verify your email again.');
    err.status = 401;
    err.code = 'INVALID_VERIFICATION_GRANT';
    throw err;
  }
  if (payload.expired) {
    const err = new Error('Your OTP verification session expired. Please request a fresh code.');
    err.status = 410;
    err.code = 'VERIFICATION_GRANT_EXPIRED';
    throw err;
  }
  if (payload.email !== cleanEmail) {
    const err = new Error('Verified email does not match the registration email.');
    err.status = 403;
    err.code = 'VERIFICATION_EMAIL_MISMATCH';
    throw err;
  }

  const grantHash = hmacSha256Hex(getOtpSecret(), verificationToken);
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT * FROM otp_verified_grants WHERE token_hash = ?').get(grantHash);
    if (row) {
      if (row.consumed_at) {
        db.exec('COMMIT');
        const err = new Error('This registration verification proof has already been used.');
        err.status = 409;
        err.code = 'VERIFICATION_GRANT_REPLAYED';
        throw err;
      }
      db.prepare('UPDATE otp_verified_grants SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL').run(
        nowIso,
        grantHash
      );
    } else {
      db.prepare(`
        INSERT INTO otp_verified_grants (token_hash, email, full_name, challenge_id, expires_at, consumed_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        grantHash,
        cleanEmail,
        payload.name || '',
        payload.cid || '',
        new Date(payload.exp).toISOString(),
        nowIso,
        nowIso
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  }

  return {
    email: cleanEmail,
    fullName: payload.name || '',
    challengeId: payload.cid,
  };
}

export function upsertRegisteredAccount(
  db,
  { email, uid, displayName, providerId, otpVerified = false, emailVerified = false }
) {
  const cleanEmail = normalizeEmail(email);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO registered_accounts (
      email, uid, display_name, provider_id, otp_verified, email_verified, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      uid = COALESCE(excluded.uid, registered_accounts.uid),
      display_name = CASE WHEN excluded.display_name != '' THEN excluded.display_name ELSE registered_accounts.display_name END,
      provider_id = COALESCE(excluded.provider_id, registered_accounts.provider_id),
      otp_verified = MAX(registered_accounts.otp_verified, excluded.otp_verified),
      email_verified = MAX(registered_accounts.email_verified, excluded.email_verified),
      updated_at = excluded.updated_at
  `).run(
    cleanEmail,
    uid || null,
    String(displayName || '').trim(),
    providerId || 'password',
    otpVerified ? 1 : 0,
    emailVerified ? 1 : 0,
    now,
    now
  );
}
