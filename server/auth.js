// One-time device pairing & revocable long-lived session security.
//
// Design goals:
//  - Disabled by default so fresh installs work immediately.
//  - Once enabled with a household passcode, each wall display or phone pairs ONCE
//    (either via passcode or 6-digit approval code from an already-paired device)
//    and gets an HttpOnly 5-year session cookie.
//  - Every session is stored hashed in SQLite (`auth_sessions`) so any lost/old
//    device can be revoked immediately from Settings -> Security.

import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'daylight_session';
export const SESSION_MAX_AGE_SEC = 5 * 365 * 24 * 60 * 60; // 5 years
export const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const AUTO_PAIR_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days for existing displays

export function sha256Hex(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

export function hashPasscode(passcode) {
  const clean = String(passcode || '');
  if (clean.length < 4) throw new Error('Passcode must be at least 4 characters');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasscode(passcode, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  try {
    const expected = Buffer.from(hex, 'hex');
    const actual = crypto.scryptSync(String(passcode || ''), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  const raw = String(cookieHeader || '');
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function buildSessionCookie(token, isHttps = false) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(isHttps = false) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function generatePairingCode() {
  const n = crypto.randomInt(100000, 1000000);
  return String(n);
}

export function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function isRequestHttps(req) {
  if (!req) return false;
  if (req.secure) return true;
  const xf = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return xf === 'https';
}

/** Routes that remain callable without a session even when security is in `full` mode. */
export function isAlwaysPublicApiPath(pathname, method = 'GET') {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'POST' && /^\/api\/devices\/[^/]+\/checkin$/.test(pathname)) return true;
  return (
    pathname === '/api/health' ||
    pathname === '/api/auth/status' ||
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/pairing/request' ||
    pathname === '/api/auth/pairing/claim' ||
    pathname === '/api/presence/report'
  );
}

/**
 * Routes protected when security is enabled in `sensitive` mode
 * (Smart Home controls, Cameras, Doorbell live streams, Settings/Admin, Device management).
 */
export function isSensitiveApiPath(pathname, method = 'GET') {
  const m = String(method || 'GET').toUpperCase();
  if (pathname.startsWith('/api/home/')) return true;
  if (pathname === '/api/cameras' || pathname.startsWith('/api/cameras/')) return true;
  if (pathname.startsWith('/api/baby-monitor')) return true;
  if (pathname === '/api/scrypted' || pathname.startsWith('/api/scrypted/')) return true;
  if (pathname.startsWith('/api/doorbell')) return true;
  if (pathname.startsWith('/api/admin/')) return true;
  if (pathname.startsWith('/api/caldav')) return true;
  if (pathname === '/api/settings' && m !== 'GET') return true;
  if (pathname.startsWith('/api/ical-feeds') && m !== 'GET') return true;
  if (pathname.startsWith('/api/devices')) {
    // Allow check-in so an unpaired display can still report its name for pairing approval
    if (m === 'POST' && /^\/api\/devices\/[^/]+\/checkin$/.test(pathname)) return false;
    return true;
  }
  if (pathname.startsWith('/api/presence/report/') && m === 'DELETE') return true;
  if (
    pathname === '/api/auth/config' ||
    pathname.startsWith('/api/auth/sessions') ||
    pathname.startsWith('/api/auth/trust-device/') ||
    pathname === '/api/auth/pairing/pending' ||
    /^\/api\/auth\/pairing\/[^/]+\/(approve|deny)$/.test(pathname)
  ) {
    return true;
  }
  return false;
}

/** Simple in-memory sliding-window rate limiter for passcode login attempts. */
export function createLoginRateLimiter({ maxAttempts = 10, windowMs = 10 * 60 * 1000 } = {}) {
  const buckets = new Map();
  return {
    isBlocked(key, now = Date.now()) {
      const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
      if (list.length === 0) buckets.delete(key);
      else buckets.set(key, list);
      return list.length >= maxAttempts;
    },
    recordFailure(key, now = Date.now()) {
      const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
      list.push(now);
      buckets.set(key, list);
    },
    clear(key) {
      buckets.delete(key);
    }
  };
}

/**
 * Auth controller backed by SQLite `db` + settings helpers.
 */
export function createAuthManager({ db, getSettingsMap, setSetting }) {
  const limiter = createLoginRateLimiter();

  function getAuthConfig() {
    const s = getSettingsMap();
    const hasPasscode = Boolean(s.authPasscodeHash);
    const enabled = s.authEnabled === 'true' && hasPasscode;
    const scope = s.authScope === 'full' ? 'full' : 'sensitive';
    return { enabled, scope, hasPasscode };
  }

  function createSession({ deviceId = '', label = 'Device', userAgent = '' } = {}) {
    const id = generateToken(12);
    const token = generateToken(32);
    const tokenHash = sha256Hex(token);
    db.prepare(
      'INSERT INTO auth_sessions (id, token_hash, device_id, label, user_agent) VALUES (?, ?, ?, ?, ?)'
    ).run(
      id,
      tokenHash,
      String(deviceId || '').slice(0, 64),
      String(label || 'Device').trim().slice(0, 60) || 'Device',
      String(userAgent || '').slice(0, 300)
    );
    return { id, token };
  }

  function getSessionFromReq(req) {
    const cookies = parseCookies(req?.headers?.cookie || '');
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const hash = sha256Hex(token);
    const row = db
      .prepare('SELECT id, device_id, label, user_agent, created_at, last_used_at FROM auth_sessions WHERE token_hash = ?')
      .get(hash);
    if (!row) return null;
    // Update last_used_at lazily (avoid writing on every poll if updated within last 5 minutes)
    const lastTs = Date.parse((row.last_used_at || '').replace(' ', 'T') + 'Z');
    if (!Number.isFinite(lastTs) || Date.now() - lastTs > 5 * 60 * 1000) {
      db.prepare('UPDATE auth_sessions SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(row.id);
    }
    return row;
  }

  function isRequestAuthorized(req, pathname, method = 'GET') {
    const cfg = getAuthConfig();
    if (!cfg.enabled) return true;
    if (isAlwaysPublicApiPath(pathname, method)) return true;
    if (cfg.scope === 'sensitive' && !isSensitiveApiPath(pathname, method)) return true;
    return Boolean(getSessionFromReq(req));
  }

  function isUpgradeAuthorized(req) {
    const cfg = getAuthConfig();
    if (!cfg.enabled) return true;
    return Boolean(getSessionFromReq(req));
  }

  function cleanupExpiredPairings(now = Date.now()) {
    db.prepare('DELETE FROM auth_pairing_requests WHERE expires_at < ?').run(now);
  }

  function listSessions(currentSessionId = null) {
    const rows = db
      .prepare('SELECT id, device_id, label, user_agent, created_at, last_used_at FROM auth_sessions ORDER BY last_used_at DESC')
      .all();
    return rows.map((r) => ({ ...r, current: r.id === currentSessionId }));
  }

  function revokeSession(sessionId) {
    db.prepare('DELETE FROM auth_sessions WHERE id = ?').run(String(sessionId || ''));
  }

  function setPasscode(passcode) {
    const hashed = hashPasscode(passcode);
    setSetting('authPasscodeHash', hashed);
  }

  function verifyCurrentPasscode(passcode) {
    const s = getSettingsMap();
    return verifyPasscode(passcode, s.authPasscodeHash);
  }

  return {
    limiter,
    getAuthConfig,
    createSession,
    getSessionFromReq,
    isRequestAuthorized,
    isUpgradeAuthorized,
    cleanupExpiredPairings,
    listSessions,
    revokeSession,
    setPasscode,
    verifyCurrentPasscode
  };
}
