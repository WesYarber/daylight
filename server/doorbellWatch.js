// Direct Scrypted doorbell & motion watcher.
//
// Holds one long-lived Scrypted RPC connection and subscribes to BinarySensor
// (doorbell ring) and MotionSensor (motion) on every enabled camera with a
// scrypted_id. Enforces rising-edge filtering, front-door motion filtering,
// per-camera cooldowns, reconnect backoff, and a 10-minute watchdog.

import { getScryptedConfig } from './scrypted.js';
import { connectReal } from './scryptedRtc.js';

export const WATCH_INTERFACES = [
  { iface: 'BinarySensor', kind: 'ring' },
  { iface: 'MotionSensor', kind: 'motion' }
];

export const RING_COOLDOWN_MS = 10_000;
export const RETRY_MS = [5_000, 15_000, 60_000, 300_000];
export const WATCHDOG_MS = 10 * 60_000;

/**
 * Reads live popup settings directly from the SQLite settings table so changes
 * take effect immediately without restarting the server.
 */
export function gateSettings(db) {
  const rows = db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN (
        'doorbellPopupEnabled',
        'doorbellMotionPopupEnabled',
        'doorbellMotionCooldownSec'
      )`
    )
    .all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  const cooldownSec = Math.max(15, Number(map.doorbellMotionCooldownSec || 180) || 180);
  return {
    ring: map.doorbellPopupEnabled !== 'false',
    motion: map.doorbellMotionPopupEnabled === 'true',
    motionCooldownMs: cooldownSec * 1000
  };
}

/**
 * Only unambiguous rising-edge truthy payloads count as an alert.
 */
export function eventValue(data) {
  if (data === null || data === undefined) return false;
  if (typeof data === 'boolean') return data;
  if (typeof data === 'number') return data !== 0;
  if (typeof data === 'object') {
    return data.value === undefined ? false : eventValue(data.value);
  }
  return data === 'true';
}

/**
 * Motion pop-ups filter to front-door / doorbell cameras so indoor cameras
 * (e.g. Living Room) never interrupt the wall display.
 */
export function isMotionPopupCamera(cameraName) {
  if (!cameraName) return true;
  const lower = String(cameraName).toLowerCase();
  return lower.includes('front door') || lower.includes('doorbell');
}

export class AlertGate {
  constructor() {
    this.last = new Map();
  }

  allow(cameraId, kind, value, settings, now, cameraName = '') {
    if (!value) return { fire: false, why: `${kind} ended` };
    if (kind === 'ring' && !settings.ring) {
      return { fire: false, why: 'doorbell popups are off' };
    }
    if (kind === 'motion') {
      if (!settings.motion) {
        return { fire: false, why: 'motion popups are off' };
      }
      if (cameraName && !isMotionPopupCamera(cameraName)) {
        return { fire: false, why: 'motion popups only alert for front door' };
      }
    }
    const cooldown = kind === 'ring' ? RING_COOLDOWN_MS : settings.motionCooldownMs;
    const key = `${cameraId}:${kind}`;
    const prev = this.last.get(key);
    if (prev !== undefined && now - prev < cooldown) {
      const left = Math.ceil((cooldown - (now - prev)) / 1000);
      return { fire: false, why: `within cooldown (${left}s left)` };
    }
    this.last.set(key, now);
    return { fire: true, why: 'alerted' };
  }

  reset() {
    this.last.clear();
  }
}

/**
 * Match a webhook camera name (e.g. POST /api/doorbell) against registered cameras:
 * exact case-insensitive -> substring -> any camera containing "door" -> first camera.
 */
export function matchDoorbell(cameras, name) {
  if (!Array.isArray(cameras) || cameras.length === 0) return null;
  const want = String(name || '').trim().toLowerCase();
  if (want) {
    const exact = cameras.find((c) => String(c.name || '').toLowerCase() === want);
    if (exact) return exact;
    const partial = cameras.find((c) => String(c.name || '').toLowerCase().includes(want));
    if (partial) return partial;
  }
  const doory = cameras.find((c) => String(c.name || '').toLowerCase().includes('door'));
  return doory || cameras[0];
}

function errText(err) {
  return err instanceof Error ? err.message : String(err);
}

export function createDoorbellWatch(db, fire, opts = {}) {
  const connect = opts.connect || connectReal;
  const now = opts.now || (() => Date.now());
  const retryEnabled = opts.retry !== false;
  const watchdogMs = opts.watchdogMs ?? WATCHDOG_MS;
  const retrySchedule = opts.retryMs || RETRY_MS;
  const onOnlineChange = opts.onOnlineChange || null;
  const onAudioSensor = opts.onAudioSensor || null;
  const getBabyCameraId = opts.getBabyCameraId || (() => null);

  const gate = new AlertGate();
  let client = null;
  let regs = [];
  let watching = [];
  let error = null;
  let lastConnectedAt = null;
  let lastEvent = null;
  let lastAlert = null;
  let running = false;
  let attempt = 0;
  let retryTimer = null;
  let watchdog = null;
  let queue = Promise.resolve();

  function scryptedCameras() {
    return db
      .prepare(
        "SELECT id, name, scrypted_id FROM cameras WHERE enabled = 1 AND scrypted_id <> '' ORDER BY sort_order ASC, id ASC"
      )
      .all();
  }

  function onEvent(cam, kind, data) {
    const value = eventValue(data);
    const at = now();
    const verdict = gate.allow(cam.id, kind, value, gateSettings(db), at, cam.name);
    lastEvent = {
      kind,
      camera: cam.name,
      value,
      at: new Date(at).toISOString(),
      fired: verdict.fire,
      why: verdict.why
    };
    if (!verdict.fire) return;
    const alert = {
      kind,
      cameraId: cam.id,
      cameraName: cam.name,
      deviceId: cam.scrypted_id,
      at: new Date(at).toISOString()
    };
    lastAlert = alert;
    try {
      fire(alert);
    } catch (err) {
      console.error('doorbell watch: alert handler threw:', err);
    }
  }

  function dropClient() {
    for (const r of regs) {
      try {
        Promise.resolve(r.removeListener()).catch(() => undefined);
      } catch {
        // link already gone
      }
    }
    regs = [];
    watching = [];
    if (client) {
      const c = client;
      client = null;
      try {
        c.onClose = undefined;
        if (typeof c.disconnect === 'function') c.disconnect();
      } catch {
        // already closed
      }
    }
  }

  function scheduleRetry() {
    if (!retryEnabled || !running || retryTimer) return;
    const wait = retrySchedule[Math.min(attempt, retrySchedule.length - 1)];
    attempt++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      enqueueRefresh().catch(() => undefined);
    }, wait);
    if (typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  async function doRefresh() {
    dropClient();
    if (!running) return;

    const cams = scryptedCameras();
    if (cams.length === 0) {
      error = null;
      return;
    }

    const cfg = getScryptedConfig(db);
    if (!cfg) {
      error = 'Scrypted login not configured yet';
      return;
    }

    let c;
    try {
      c = await connect(cfg);
    } catch (err) {
      error = `could not reach Scrypted (${errText(err)})`;
      scheduleRetry();
      return;
    }

    if (!running) {
      try {
        if (typeof c.disconnect === 'function') c.disconnect();
      } catch {
        // ok
      }
      return;
    }

    client = c;
    error = null;
    lastConnectedAt = new Date(now()).toISOString();
    attempt = 0;
    gate.reset();

    const missing = [];
    for (const cam of cams) {
      let dev;
      try {
        dev = c.systemManager.getDeviceById(cam.scrypted_id);
      } catch {
        dev = undefined;
      }
      if (!dev) {
        missing.push(`${cam.name} (device ${cam.scrypted_id})`);
        watching.push({ cameraId: cam.id, name: cam.name, deviceId: cam.scrypted_id, kinds: [] });
        continue;
      }
      const ifaces = Array.isArray(dev.interfaces) ? dev.interfaces : [];
      const kinds = [];
      for (const w of WATCH_INTERFACES) {
        if (ifaces.indexOf(w.iface) < 0) continue;
        try {
          regs.push(
            c.systemManager.listenDevice(cam.scrypted_id, w.iface, (_source, _details, data) =>
              onEvent(cam, w.kind, data)
            )
          );
          kinds.push(w.kind);
        } catch (err) {
          console.error(`doorbell watch: ${cam.name} refused ${w.iface}:`, errText(err));
        }
      }
      // Watch Online status (and AudioSensor for the designated baby monitor camera)
      if (onOnlineChange && ifaces.indexOf('Online') >= 0) {
        try {
          const initialOnline = dev.online !== undefined ? Boolean(dev.online) : true;
          onOnlineChange(cam, initialOnline, { initial: true });
          regs.push(
            c.systemManager.listenDevice(cam.scrypted_id, 'Online', (_source, _details, data) => {
              onOnlineChange(cam, eventValue(data), { initial: false });
            })
          );
          kinds.push('online');
        } catch (err) {
          console.error(`doorbell watch: ${cam.name} refused Online:`, errText(err));
        }
      }
      if (onAudioSensor && Number(getBabyCameraId()) === Number(cam.id) && ifaces.indexOf('AudioSensor') >= 0) {
        try {
          regs.push(
            c.systemManager.listenDevice(cam.scrypted_id, 'AudioSensor', (_source, _details, data) => {
              if (eventValue(data)) onAudioSensor(cam, true);
            })
          );
          kinds.push('audio');
        } catch (err) {
          console.error(`doorbell watch: ${cam.name} refused AudioSensor:`, errText(err));
        }
      }
      watching.push({ cameraId: cam.id, name: cam.name, deviceId: cam.scrypted_id, kinds });
    }

    if (missing.length > 0) {
      error = `Scrypted does not know ${missing.join(', ')}`;
    }

    c.onClose = () => {
      if (!running || client !== c) return;
      client = null;
      error = 'the Scrypted connection dropped — reconnecting';
      scheduleRetry();
    };
  }

  function enqueueRefresh() {
    queue = queue.catch(() => undefined).then(doRefresh);
    return queue;
  }

  return {
    start() {
      if (running) return enqueueRefresh();
      running = true;
      attempt = 0;
      if (retryEnabled && !watchdog) {
        watchdog = setInterval(() => {
          if (running && !client) enqueueRefresh().catch(() => undefined);
        }, watchdogMs);
        if (typeof watchdog.unref === 'function') watchdog.unref();
      }
      return enqueueRefresh();
    },
    refresh() {
      if (!running) return Promise.resolve();
      attempt = 0;
      return enqueueRefresh();
    },
    async stop() {
      running = false;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (watchdog) {
        clearInterval(watchdog);
        watchdog = null;
      }
      await queue.catch(() => undefined);
      dropClient();
    },
    status() {
      return {
        running,
        connected: Boolean(client),
        lastConnectedAt,
        error,
        watching: watching.slice(),
        lastEvent,
        lastAlert
      };
    }
  };
}
