import { createHash, randomBytes, scrypt as scryptCb, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scryptCb);

// OWASP-aligned scrypt parameters matching CSE5531 Lecture 11
export const SCRYPT_PARAMS = Object.freeze({
  N: 32768,
  r: 8,
  p: 3,
  maxmem: 64 * 1024 * 1024
});

export function hashPasswordSync(password, saltHex = randomBytes(16).toString('hex')) {
  const salt = Buffer.from(saltHex, 'hex');
  const derived = scryptSync(String(password), salt, 32, SCRYPT_PARAMS);
  return {
    salt: saltHex,
    hash: derived.toString('hex')
  };
}

export async function hashPassword(password, saltHex = randomBytes(16).toString('hex')) {
  const salt = Buffer.from(saltHex, 'hex');
  const derived = await scryptAsync(String(password), salt, 32, SCRYPT_PARAMS);
  return {
    salt: saltHex,
    hash: derived.toString('hex')
  };
}

export async function verifyPassword(candidatePassword, storedSaltHex, storedHashHex) {
  if (typeof candidatePassword !== 'string' || !storedSaltHex || !storedHashHex) {
    return false;
  }
  const candidate = await hashPassword(candidatePassword, storedSaltHex);
  const a = Buffer.from(candidate.hash, 'hex');
  const b = Buffer.from(storedHashHex, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function parseCookies(cookieHeader = '') {
  const out = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Server-side session store.
 * Stores only SHA-256 digests of opaque 256-bit random tokens,
 * alongside actor identity, session-bound CSRF token, and expiry timestamp.
 */
export function createSessionStore({ ttlMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const records = new Map();

  function create(actor, previousToken = null) {
    if (previousToken) {
      records.delete(sha256Hex(previousToken));
    }
    const token = randomBytes(32).toString('hex');
    const csrfToken = randomBytes(32).toString('hex');
    const expiresAt = now() + ttlMs;
    records.set(sha256Hex(token), {
      actor: { ...actor },
      csrfToken,
      expiresAt
    });
    return { token, csrfToken, expiresAt };
  }

  function get(token) {
    if (!token || typeof token !== 'string') return null;
    const digest = sha256Hex(token);
    const record = records.get(digest);
    if (!record) return null;
    if (record.expiresAt <= now()) {
      records.delete(digest);
      return null;
    }
    return record;
  }

  function revoke(token) {
    if (!token || typeof token !== 'string') return;
    records.delete(sha256Hex(token));
  }

  function clear() {
    records.clear();
  }

  return { create, get, revoke, clear, ttlMs };
}

export function verifyCsrfToken(sessionRecord, headerValue) {
  if (!sessionRecord || typeof headerValue !== 'string' || !headerValue) {
    return false;
  }
  const expected = Buffer.from(sessionRecord.csrfToken, 'utf8');
  const provided = Buffer.from(headerValue, 'utf8');
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}

export function isAllowedOrigin(originHeader, hostHeader) {
  // Absent Origin is allowed for same-origin non-browser clients (e.g. curl/tests);
  // when Origin IS supplied by a browser, it must match the server Host.
  if (!originHeader) return true;
  if (!hostHeader) return false;
  try {
    const parsed = new URL(originHeader);
    return parsed.host === hostHeader;
  } catch {
    return false;
  }
}

/**
 * Simple in-memory login attempt budget to throttle brute-force attempts (L11 Slide 31).
 */
export function createLoginLimiter({ maxAttempts = 5, windowMs = 5 * 60 * 1000, now = () => Date.now() } = {}) {
  const buckets = new Map();

  function keyOf(ip, username) {
    return `${ip || 'local'}::${String(username || '').toLowerCase()}`;
  }

  function prune(key) {
    const cutoff = now() - windowMs;
    const list = (buckets.get(key) || []).filter((ts) => ts > cutoff);
    if (list.length === 0) buckets.delete(key);
    else buckets.set(key, list);
    return list;
  }

  function isLimited(ip, username) {
    return prune(keyOf(ip, username)).length >= maxAttempts;
  }

  function recordFailure(ip, username) {
    const key = keyOf(ip, username);
    const list = prune(key);
    list.push(now());
    buckets.set(key, list);
  }

  function reset(ip, username) {
    buckets.delete(keyOf(ip, username));
  }

  return { isLimited, recordFailure, reset };
}

// Pure RBAC & ownership authorization policies (L11 Slide 19)
export function canReadTicket(actor, ticket) {
  if (!actor || !ticket) return false;
  if (actor.role === 'staff') return true;
  return actor.role === 'student' && actor.id === ticket.reporter_id;
}

export function canCreateTicket(actor) {
  return Boolean(actor && (actor.role === 'student' || actor.role === 'staff'));
}

export function canUpdateTicket(actor) {
  return Boolean(actor && actor.role === 'staff');
}

export function canDeleteTicket(actor) {
  return Boolean(actor && actor.role === 'staff');
}
