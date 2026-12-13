import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SECRET_FILE = path.join(DATA_DIR, '.hmac_secret');

function loadOrCreateSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return Buffer.from(process.env.SESSION_SECRET, 'utf8');
  }
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 64) {
      return Buffer.from(existing, 'hex');
    }
  }
  const secret = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_FILE, secret.toString('hex'), { mode: 0o600 });
  return secret;
}

const HMAC_SECRET = loadOrCreateSecret();

// Unambiguous Base32 alphabet (no 0/O, 1/I/L)
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateHostId() {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `DUO-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function generateId(byteLength = 16) {
  return crypto.randomBytes(byteLength).toString('hex');
}

/**
 * Hash a password using Node's scrypt with a unique 16-byte random salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

/**
 * Constant-time password verification to prevent timing side-channel leaks.
 */
export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  if (expected.length !== 64) return false;
  const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Create an HMAC-SHA256 signed token containing sessionId and expiry.
 */
export function signSessionToken(sessionId, expiresAtMs) {
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, exp: expiresAtMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.sid !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function applySecurityHeaders(res, isHttps = false) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://www.gstatic.com https://apis.google.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "connect-src 'self' ws: wss: https://*.googleapis.com https://*.cloudfunctions.net https://*.firebaseio.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.gstatic.com https://*.metered.live https://*.metered.ca",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()');
  res.setHeader('Cache-Control', 'no-store');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

export function getClientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function hashIpForAudit(ip) {
  if (!ip || typeof ip !== 'string' || ip === 'unknown') return 'unknown';
  return crypto.createHmac('sha256', HMAC_SECRET).update(ip).digest('hex').slice(0, 16);
}

export class SlidingWindowRateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.hits = new Map();
    this.cleanupTimer = setInterval(() => this.cleanup(), Math.min(windowMs, 60_000));
    this.cleanupTimer.unref();
  }

  check(key) {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let timestamps = this.hits.get(key) || [];
    timestamps = timestamps.filter((t) => t > cutoff);
    if (timestamps.length >= this.maxRequests) {
      this.hits.set(key, timestamps);
      const retryAfterSec = Math.ceil((timestamps[0] + this.windowMs - now) / 1000);
      return { allowed: false, retryAfterSec: Math.max(1, retryAfterSec) };
    }
    timestamps.push(now);
    this.hits.set(key, timestamps);
    return { allowed: true, remaining: this.maxRequests - timestamps.length };
  }

  cleanup() {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) this.hits.delete(key);
      else this.hits.set(key, fresh);
    }
  }
}

export class LoginLockoutTracker {
  constructor(maxFailures = 5, lockDurationMs = 10 * 60 * 1000, maxEntries = 10_000) {
    this.maxFailures = maxFailures;
    this.lockDurationMs = lockDurationMs;
    this.maxEntries = maxEntries;
    this.records = new Map();
  }

  _pruneExpired(now = Date.now()) {
    for (const [k, rec] of this.records.entries()) {
      if (rec.lockedUntil && now >= rec.lockedUntil) {
        this.records.delete(k);
      }
    }
  }

  isLocked(identifier) {
    const now = Date.now();
    const rec = this.records.get(identifier);
    if (!rec) return { locked: false };
    if (rec.lockedUntil && now < rec.lockedUntil) {
      return {
        locked: true,
        retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000)
      };
    }
    if (rec.lockedUntil && now >= rec.lockedUntil) {
      this.records.delete(identifier);
    }
    return { locked: false };
  }

  recordFailure(identifier) {
    const now = Date.now();
    if (this.records.size >= this.maxEntries) {
      this._pruneExpired(now);
      if (this.records.size >= this.maxEntries) {
        const oldestKey = this.records.keys().next().value;
        if (oldestKey !== undefined) this.records.delete(oldestKey);
      }
    }
    const rec = this.records.get(identifier) || { count: 0, lockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= this.maxFailures) {
      rec.lockedUntil = now + this.lockDurationMs;
    }
    this.records.set(identifier, rec);
  }

  clear(identifier) {
    this.records.delete(identifier);
  }
}

export function sanitizeJsonValue(value, depth = 0) {
  if (depth > 8) throw new Error('Payload too deep');
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 200) throw new Error('Array too large');
    return value.map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = Object.create(null);
    const keys = Object.keys(value);
    if (keys.length > 50) throw new Error('Too many keys');
    for (const k of keys) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = sanitizeJsonValue(value[k], depth + 1);
    }
    return clean;
  }
  throw new Error('Unsupported JSON type');
}

export function readJsonBody(req, maxBytes = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        resolve(sanitizeJsonValue(parsed));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function validateUsername(username) {
  if (typeof username !== 'string') return null;
  const trimmed = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(trimmed)) return null;
  return trimmed;
}

export function validateDisplayName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 32) return null;
  if (/[\x00-\x1f\x7f<>]/.test(trimmed)) return null;
  return trimmed;
}

export function validatePassword(password) {
  if (typeof password !== 'string') return { valid: false, reason: 'Password is required' };
  if (password.length < 8 || password.length > 128) {
    return { valid: false, reason: 'Password must be 8 to 128 characters' };
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  if (!hasLetter || !hasNumberOrSymbol) {
    return { valid: false, reason: 'Password must include letters and at least one number or symbol' };
  }
  return { valid: true };
}

export function validateHostId(hostId) {
  if (typeof hostId !== 'string') return null;
  const normalized = hostId.trim().toUpperCase();
  if (!/^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

export function sanitizeChatText(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
  if (!cleaned || cleaned.length > 400) return null;
  return cleaned;
}

export function verifyCsrfOrigin(req) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const host = req.headers.host;
  const allowedHosts = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      try {
        return new URL(s).host;
      } catch {
        return s;
      }
    });
  const isHostAllowed = (candidateHost) =>
    allowedHosts.length > 0 ? allowedHosts.includes(candidateHost) : candidateHost === host;

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (!isHostAllowed(originHost)) return false;
    } catch {
      return false;
    }
  } else if (referer) {
    try {
      const refHost = new URL(referer).host;
      if (!isHostAllowed(refHost)) return false;
    } catch {
      return false;
    }
  }
  // Require custom header on state-changing API requests (cannot be forged cross-origin via HTML forms)
  return req.headers['x-requested-with'] === 'CoupleGoalClient';
}
