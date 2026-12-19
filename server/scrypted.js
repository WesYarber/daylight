// Direct Scrypted integration: log in, cache the short-lived bearer token,
// discover MediaCore/Snapshot endpoint once, and fetch camera snapshots.
//
// Landmine: Scrypted generates its authSalt on startup (and watchtower can
// restart it nightly), so every cached token dies on a Scrypted restart.
// Every snapshot request retries once through a fresh login on 401/403, and
// re-probes MediaCore once on 404.

import http from 'node:http';
import https from 'node:https';

export const SCRYPTED_SETTING_KEYS = [
  'scryptedUrl',
  'scryptedUsername',
  'scryptedPassword',
  'scryptedMediaCoreId'
];

export const TIMEOUT_MS = 12000;
export const MEDIA_CORE_PROBE_MAX = 64;
const PROBE_BATCH = 8;

/**
 * Normalize a pasted Scrypted address. Defaults a missing scheme to https://
 * (matching Scrypted's console), keeps explicit http:// (e.g. http://192.0.2.10:11080),
 * and strips any path/query down to the origin.
 */
export function normalizeScryptedUrl(raw) {
  let url = String(raw || '').trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) {
    if (!/^[\w.-]+(:\d+)?(\/|$)/.test(url)) return null;
    url = 'https://' + url;
  }
  try {
    const parsed = new URL(url);
    if (!parsed.hostname) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * A Scrypted device id is a short numeric string (e.g. "12", "34").
 */
export function validDeviceId(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const id = String(raw).trim();
  return /^\d{1,10}$/.test(id) ? id : null;
}

export function snapshotPath(mediaCoreId, deviceId) {
  return `/endpoint/${encodeURIComponent(mediaCoreId)}/${encodeURIComponent(deviceId)}/Camera`;
}

export function getScryptedConfig(db) {
  const map = {};
  if (db) {
    const placeholders = SCRYPTED_SETTING_KEYS.map(() => '?').join(', ');
    const rows = db
      .prepare(`SELECT key, value FROM settings WHERE key IN (${placeholders})`)
      .all(...SCRYPTED_SETTING_KEYS);
    for (const r of rows) map[r.key] = r.value;
  }

  const url = (map.scryptedUrl || process.env.SCRYPTED_URL || '').trim();
  const username = (map.scryptedUsername || process.env.SCRYPTED_USERNAME || '').trim();
  const password = (map.scryptedPassword || process.env.SCRYPTED_PASSWORD || '').trim();
  const mediaCoreId = (map.scryptedMediaCoreId || process.env.SCRYPTED_MEDIA_CORE_ID || '').trim();

  if (!(url && username && password)) return null;
  return mediaCoreId ? { url, username, password, mediaCoreId } : { url, username, password };
}

export function rememberMediaCoreId(db, id) {
  if (!db) return;
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('scryptedMediaCoreId', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(id));
}

export function setScryptedConfig(db, cfg) {
  if (!db) return;
  const write = (key, val) => {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(key, String(val));
  };
  write('scryptedUrl', cfg.url);
  write('scryptedUsername', cfg.username);
  write('scryptedPassword', cfg.password);
  if (cfg.mediaCoreId !== undefined && cfg.mediaCoreId !== null && String(cfg.mediaCoreId).trim()) {
    write('scryptedMediaCoreId', String(cfg.mediaCoreId).trim());
  }
  forgetSession();
  forgetMediaCoreId();
}

export function clearScryptedConfig(db) {
  const placeholders = SCRYPTED_SETTING_KEYS.map(() => '?').join(', ');
  db.prepare(`DELETE FROM settings WHERE key IN (${placeholders})`).run(...SCRYPTED_SETTING_KEYS);
  forgetSession();
  forgetMediaCoreId();
}

// ---- Session cache ----

let session = null;
let sessionKey = '';

export function forgetSession() {
  session = null;
  sessionKey = '';
}

export function currentSession() {
  return session;
}

function keyFor(cfg) {
  return `${cfg.url}\0${cfg.username}`;
}

/**
 * Node 24 HTTP/HTTPS request helper that allows Scrypted's self-signed TLS cert
 * on https:// URLs while behaving like a minimal Fetch Response.
 */
export function defaultScryptedRequest(url, init = {}, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(err);
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const req = transport.request(
      parsed,
      {
        method: init.method || 'GET',
        headers: init.headers || {},
        ...(isHttps ? { rejectUnauthorized: false } : {})
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          clearTimeout(timer);
          const buf = Buffer.concat(chunks);
          const status = res.statusCode || 0;
          const headersObj = res.headers || {};
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: {
              get(name) {
                const v = headersObj[String(name).toLowerCase()];
                return Array.isArray(v) ? v.join(', ') : v || null;
              }
            },
            async json() {
              return JSON.parse(buf.toString('utf8'));
            },
            async arrayBuffer() {
              return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
            }
          });
        });
        res.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      }
    );

    const timer = setTimeout(() => {
      const abortErr = new Error('Request timed out');
      abortErr.name = 'AbortError';
      req.destroy(abortErr);
    }, timeoutMs);

    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    if (init.body !== undefined) {
      req.write(init.body);
    }
    req.end();
  });
}

async function performRequest(url, init, opts = {}) {
  const requester = opts.requestFn || defaultScryptedRequest;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  return await requester(url, init, timeoutMs);
}

/**
 * Parse a Scrypted POST /login JSON reply. Scrypted returns HTTP 200 with an
 * `error` field for bad credentials rather than 4xx.
 */
export function parseLoginReply(body) {
  if (!body || typeof body !== 'object') return 'Scrypted sent an unreadable reply';
  if (typeof body.error === 'string' && body.error) return body.error;
  const authorization = typeof body.authorization === 'string' ? body.authorization : '';
  const qt = body.queryToken;
  const queryToken = qt && typeof qt === 'object' ? String(qt.scryptedToken || '') : '';
  if (!authorization) return 'Scrypted did not return a token';
  return { authorization, queryToken };
}

export async function login(cfg, opts = {}) {
  let body;
  try {
    const res = await performRequest(
      `${cfg.url}/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cfg.username, password: cfg.password })
      },
      opts
    );
    body = await res.json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `could not reach Scrypted (${msg})`;
  }
  const parsed = parseLoginReply(body);
  if (typeof parsed === 'string') return parsed;
  session = parsed;
  sessionKey = keyFor(cfg);
  return parsed;
}

async function ensureSession(cfg, opts = {}) {
  if (session && sessionKey === keyFor(cfg)) return session;
  return await login(cfg, opts);
}

// ---- MediaCore discovery ----

export function probeBatches(max = MEDIA_CORE_PROBE_MAX, size = PROBE_BATCH) {
  const out = [];
  for (let i = 1; i <= max; i += size) {
    const batch = [];
    for (let j = i; j < i + size && j <= max; j++) batch.push(String(j));
    out.push(batch);
  }
  return out;
}

let mediaCoreCache = '';
let mediaCoreKey = '';

export function forgetMediaCoreId() {
  mediaCoreCache = '';
  mediaCoreKey = '';
}

export async function discoverMediaCoreId(cfg, knownDeviceId, authorization, opts = {}) {
  const batches = probeBatches(opts.probeMax ?? MEDIA_CORE_PROBE_MAX, opts.probeBatch ?? PROBE_BATCH);
  for (const batch of batches) {
    const hits = await Promise.all(
      batch.map(async (id) => {
        try {
          const res = await performRequest(
            cfg.url + snapshotPath(id, knownDeviceId),
            { headers: { Authorization: authorization } },
            opts
          );
          if (!res.ok) return null;
          const type = res.headers.get('content-type') || '';
          if (!type.startsWith('image/')) return null;
          return { id, body: await res.arrayBuffer(), type };
        } catch {
          return null;
        }
      })
    );
    const found = hits.find((h) => h !== null);
    if (found) return found;
  }
  return null;
}

/**
 * Fetch one JPEG snapshot for a Scrypted device.
 * - Retries once with a fresh login on 401/403 (Scrypted restarts rotate authSalt).
 * - Re-probes MediaCore once on 404.
 * - Refuses non-image responses so a dead camera never renders HTML.
 */
export async function fetchSnapshot(cfg, deviceId, onMediaCoreId, opts = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await ensureSession(cfg, opts);
    if (typeof s === 'string') return { ok: false, error: s };
    if (mediaCoreKey !== keyFor(cfg)) forgetMediaCoreId();

    const mediaCore = mediaCoreCache || (attempt === 0 ? cfg.mediaCoreId || '' : '');
    if (!mediaCore) {
      const found = await discoverMediaCoreId(cfg, deviceId, s.authorization, opts);
      if (!found) {
        return {
          ok: false,
          error: `Scrypted gave no picture for device ${deviceId} — check the device id in Scrypted`
        };
      }
      mediaCoreCache = found.id;
      mediaCoreKey = keyFor(cfg);
      if (onMediaCoreId) onMediaCoreId(found.id);
      return { ok: true, body: found.body, type: found.type };
    }

    const url = cfg.url + snapshotPath(mediaCore, deviceId);
    let res;
    try {
      res = await performRequest(url, { headers: { Authorization: s.authorization } }, opts);
    } catch (err) {
      const why = err instanceof Error && err.name === 'AbortError' ? 'timed out' : 'unreachable';
      return { ok: false, error: `could not reach Scrypted (${why})` };
    }

    if (res.status === 401 || res.status === 403) {
      forgetSession();
      if (attempt === 0) continue;
      return { ok: false, error: 'Scrypted refused the calendar login' };
    }
    if (res.status === 404) {
      forgetMediaCoreId();
      if (attempt === 0) continue;
      return { ok: false, error: 'Scrypted does not know a device with that id' };
    }
    if (!res.ok) {
      return { ok: false, error: `Scrypted answered HTTP ${res.status}` };
    }
    const type = res.headers.get('content-type') || '';
    if (!type.startsWith('image/')) {
      return {
        ok: false,
        error: 'Scrypted answered without an image — camera may be offline'
      };
    }
    return { ok: true, body: await res.arrayBuffer(), type };
  }
  return { ok: false, error: 'Scrypted refused the calendar login' };
}

export async function testScrypted(cfg, opts = {}) {
  forgetSession();
  const s = await login(cfg, opts);
  return typeof s === 'string' ? s : null;
}
