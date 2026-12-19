import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  AlertGate,
  createDoorbellWatch,
  eventValue,
  isMotionPopupCamera,
  matchDoorbell,
  RING_COOLDOWN_MS
} from '../server/doorbellWatch.js';

function makeWatchDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE cameras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      snapshot_url TEXT DEFAULT '',
      stream_url TEXT DEFAULT '',
      webrtc_ws_url TEXT DEFAULT '',
      scrypted_id TEXT DEFAULT '',
      provider TEXT DEFAULT 'go2rtc',
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1
    );
  `);
  const insSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  insSetting.run('scryptedUrl', 'http://192.0.2.10:11080');
  insSetting.run('scryptedUsername', 'demo');
  insSetting.run('scryptedPassword', 'pw');
  insSetting.run('doorbellPopupEnabled', 'true');
  insSetting.run('doorbellMotionPopupEnabled', 'false');
  insSetting.run('doorbellMotionCooldownSec', '180');
  return db;
}

test('eventValue detects rising-edge truthy sensor values and ignores false/null/undefined', () => {
  assert.equal(eventValue(true), true);
  assert.equal(eventValue(1), true);
  assert.equal(eventValue('true'), true);
  assert.equal(eventValue({ value: true }), true);
  assert.equal(eventValue(false), false);
  assert.equal(eventValue(0), false);
  assert.equal(eventValue('false'), false);
  assert.equal(eventValue(null), false);
  assert.equal(eventValue(undefined), false);
  assert.equal(eventValue({}), false);
});

test('AlertGate enforces rising edge, toggle settings, front-door motion filter, and cooldowns', () => {
  const gate = new AlertGate();
  const s = { ring: true, motion: true, motionCooldownMs: 180_000 };

  assert.equal(isMotionPopupCamera('Front Door'), true);
  assert.equal(isMotionPopupCamera('Ring Doorbell'), true);
  assert.equal(isMotionPopupCamera('Living Room'), false);

  // Falling edge ignored
  assert.equal(gate.allow(9, 'ring', false, s, 1000, 'Front Door').fire, false);

  // Rising edge ring fires, double-press within 10s blocked, after 10s fires again
  assert.equal(gate.allow(9, 'ring', true, s, 1000, 'Front Door').fire, true);
  assert.equal(gate.allow(9, 'ring', true, s, 1000 + RING_COOLDOWN_MS - 1, 'Front Door').fire, false);
  assert.equal(gate.allow(9, 'ring', true, s, 1000 + RING_COOLDOWN_MS, 'Front Door').fire, true);

  // Ring muted by setting
  assert.equal(gate.allow(9, 'ring', true, { ...s, ring: false }, 99_000, 'Front Door').fire, false);

  // Motion skipped for indoor camera (Living Room)
  assert.equal(gate.allow(12, 'motion', true, s, 1000, 'Living Room').fire, false);

  // Motion allowed for Front Door with cooldown
  assert.equal(gate.allow(9, 'motion', true, s, 1000, 'Front Door').fire, true);
  assert.equal(gate.allow(9, 'motion', true, s, 60_000, 'Front Door').fire, false);
  assert.equal(gate.allow(9, 'motion', true, s, 181_000, 'Front Door').fire, true);

  // Reset clears cooldowns
  gate.reset();
  assert.equal(gate.allow(9, 'motion', true, s, 182_000, 'Front Door').fire, true);
});

test('matchDoorbell matches exact name, substring, door fallback, and first camera', () => {
  const cams = [
    { id: 10, name: 'Back Porch' },
    { id: 9, name: 'Front Door' },
    { id: 12, name: 'Living Room' }
  ];
  assert.equal(matchDoorbell(cams, 'living room').id, 12);
  assert.equal(matchDoorbell(cams, 'porch').id, 10);
  assert.equal(matchDoorbell(cams, 'unknown').id, 9);
  assert.equal(matchDoorbell([{ id: 10, name: 'Back Porch' }], 'unknown').id, 10);
  assert.equal(matchDoorbell([], 'Front Door'), null);
});

test('createDoorbellWatch subscribes to Scrypted BinarySensor/MotionSensor, fires alerts, and cleans up on stop', async () => {
  const db = makeWatchDb();
  db.prepare(
    "INSERT INTO cameras (name, scrypted_id, provider, sort_order, enabled) VALUES ('Front Door', '12', 'ring-scrypted', 0, 1)"
  ).run();
  db.prepare(
    "INSERT INTO cameras (name, scrypted_id, provider, sort_order, enabled) VALUES ('Living Room', '34', 'ring-scrypted', 1, 1)"
  ).run();
  db.prepare(
    "INSERT INTO cameras (name, snapshot_url, provider, sort_order, enabled) VALUES ('Front Porch', 'http://home-server:1985/api/frame.jpeg?src=front_porch', 'go2rtc', 2, 1)"
  ).run();

  const listeners = new Map();
  let removedCount = 0;
  let disconnectCount = 0;
  let fakeClient = null;
  let nowMs = 1_700_000_000_000;
  const fired = [];

  const watch = createDoorbellWatch(db, (alert) => fired.push(alert), {
    retry: false,
    now: () => nowMs,
    async connect() {
      fakeClient = {
        systemManager: {
          getDeviceById(id) {
            if (id === '12') return { name: 'Front Door', interfaces: ['BinarySensor', 'MotionSensor'] };
            if (id === '34') return { name: 'Living Room', interfaces: ['MotionSensor'] };
            return undefined;
          },
          listenDevice(id, iface, cb) {
            listeners.set(`${id}:${iface}`, cb);
            return {
              removeListener() {
                removedCount++;
              }
            };
          }
        },
        disconnect() {
          disconnectCount++;
        },
        onClose: undefined
      };
      return fakeClient;
    }
  });

  await watch.start();
  const st = watch.status();
  assert.equal(st.running, true);
  assert.equal(st.connected, true);
  assert.equal(st.error, null);
  assert.equal(st.watching.length, 2);
  assert.deepEqual(st.watching[0].kinds, ['ring', 'motion']);
  assert.deepEqual(st.watching[1].kinds, ['motion']);

  // Trigger doorbell ring on Front Door
  listeners.get('12:BinarySensor')(null, null, true);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].kind, 'ring');
  assert.equal(fired[0].cameraName, 'Front Door');

  // Release button (false) does not double-fire
  listeners.get('12:BinarySensor')(null, null, false);
  assert.equal(fired.length, 1);

  // Motion while motion popup is off does not fire
  listeners.get('12:MotionSensor')(null, null, true);
  assert.equal(fired.length, 1);

  // Enable motion popup in DB -> Front Door fires, Living Room does not
  db.prepare("UPDATE settings SET value = 'true' WHERE key = 'doorbellMotionPopupEnabled'").run();
  nowMs += 5000;
  listeners.get('34:MotionSensor')(null, null, true);
  assert.equal(fired.length, 1);
  listeners.get('12:MotionSensor')(null, null, true);
  assert.equal(fired.length, 2);
  assert.equal(fired[1].kind, 'motion');

  // Simulated drop sets connected=false and error
  fakeClient.onClose();
  assert.equal(watch.status().connected, false);
  assert.match(watch.status().error, /dropped/);

  // Stop cleans up listeners and disconnects
  await watch.refresh();
  await watch.stop();
  assert.equal(watch.status().running, false);
  assert.equal(watch.status().connected, false);
  assert.ok(removedCount >= 3);
  assert.ok(disconnectCount >= 1);
});
