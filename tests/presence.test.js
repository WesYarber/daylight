import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHouseholdPresence,
  createPresenceTracker,
  entityIsHome,
  isWakeTransition,
  reportIsHome
} from '../server/presence.js';
import {
  enrichHomeSummaries,
  isServiceAllowed,
  normalizeHaUrl,
  sanitizeHomeLayout,
  sanitizeServiceData,
  summarizeEntity
} from '../server/homeAssistant.js';
import { createHaEventStream, haWebsocketUrl } from '../server/haEvents.js';

const sig = (label, home) => ({ id: label, label, home });

test('entityIsHome reads person/device_tracker zones and on/off sensors', () => {
  assert.equal(entityIsHome({ entity_id: 'person.alex', state: 'home', available: true }), true);
  assert.equal(entityIsHome({ entity_id: 'person.alex', state: 'not_home', available: true }), false);
  assert.equal(entityIsHome({ entity_id: 'device_tracker.p', state: 'Work', available: true }), false);
  assert.equal(entityIsHome({ entity_id: 'binary_sensor.occ', state: 'on', available: true }), true);
  assert.equal(entityIsHome({ entity_id: 'input_boolean.guest', state: 'off', available: true }), false);
  assert.equal(entityIsHome({ entity_id: 'person.alex', state: 'unavailable', available: false }), null);
  assert.equal(entityIsHome(undefined), null);
});

test('reportIsHome maps reports', () => {
  assert.equal(reportIsHome({ state: 'home' }), true);
  assert.equal(reportIsHome({ state: 'away' }), false);
  assert.equal(reportIsHome({ state: '?' }), null);
});

test('house is away only when every known signal is away', () => {
  const on = { enabled: true, override: 'auto' };
  assert.equal(computeHouseholdPresence({ ...on, signals: [sig('A', false), sig('B', false)] }).status, 'away');
  assert.equal(computeHouseholdPresence({ ...on, signals: [sig('A', false), sig('B', true)] }).status, 'home');
  // Unknown signals are ignored, not counted as away
  assert.equal(computeHouseholdPresence({ ...on, signals: [sig('A', false), sig('B', null)] }).status, 'away');
});

test('presence fails safe: no data, disabled, or all-unknown never reads as away', () => {
  assert.equal(computeHouseholdPresence({ enabled: true, override: 'auto', signals: [] }).status, 'unknown');
  assert.equal(
    computeHouseholdPresence({ enabled: true, override: 'auto', signals: [sig('A', null)] }).status,
    'unknown'
  );
  assert.equal(
    computeHouseholdPresence({ enabled: false, override: 'away', signals: [sig('A', false)] }).status,
    'disabled'
  );
});

test('manual override beats signals', () => {
  assert.equal(
    computeHouseholdPresence({ enabled: true, override: 'home', signals: [sig('A', false)] }).status,
    'home'
  );
  assert.equal(
    computeHouseholdPresence({ enabled: true, override: 'away', signals: [sig('A', true)] }).status,
    'away'
  );
});

test('tracker holds away back until the delay has passed, and resets when someone returns', () => {
  let t = 0;
  const tr = createPresenceTracker({ delayMs: 600_000, now: () => t });
  const away = { status: 'away', reason: '' };
  const home = { status: 'home', reason: '' };

  assert.equal(tr.update(away).away, false);
  t = 300_000;
  assert.equal(tr.update(away).away, false);
  t = 299_999 + 300_001;
  const r = tr.update(away);
  assert.equal(r.away, true);
  assert.equal(r.changed, true);

  t += 1000;
  const back = tr.update(home);
  assert.equal(back.away, false);
  assert.equal(back.changed, true);

  // A fresh away period starts the clock again
  t += 1000;
  assert.equal(tr.update(away).away, false);
});

test('tracker honours immediate (manual away) and live delay changes', () => {
  let t = 0;
  const tr = createPresenceTracker({ delayMs: 600_000, now: () => t });
  assert.equal(tr.update({ status: 'away', reason: '' }, { immediate: true }).away, true);

  const tr2 = createPresenceTracker({ delayMs: 600_000, now: () => t });
  tr2.update({ status: 'away', reason: '' });
  t = 60_000;
  tr2.setDelay(30_000);
  assert.equal(tr2.update({ status: 'away', reason: '' }).away, true);
});

test('Home Assistant service whitelist refuses dangerous calls', () => {
  assert.equal(isServiceAllowed('light', 'turn_on'), true);
  assert.equal(isServiceAllowed('climate', 'set_temperature'), true);
  assert.equal(isServiceAllowed('lock', 'lock'), true);
  assert.equal(isServiceAllowed('lock', 'unlock'), false);
  assert.equal(isServiceAllowed('alarm_control_panel', 'alarm_disarm'), false);
  assert.equal(isServiceAllowed('homeassistant', 'stop'), false);
  assert.equal(isServiceAllowed('__proto__', 'constructor'), false);
  assert.equal(isServiceAllowed('vacuum', 'start'), true);
  assert.equal(isServiceAllowed('vacuum', 'return_to_base'), true);
  assert.equal(isServiceAllowed('vacuum', 'send_command'), false);
  assert.equal(isServiceAllowed('button', 'press'), true);
});

test('stateless entities stay tappable while unknown', () => {
  assert.equal(summarizeEntity({ entity_id: 'button.full_vac', state: 'unknown' }).available, true);
  assert.equal(summarizeEntity({ entity_id: 'light.x', state: 'unknown' }).available, false);
  assert.equal(summarizeEntity({ entity_id: 'button.full_vac', state: 'unavailable' }).available, false);
});

test('sanitizeServiceData keeps only known numeric/mode/light keys and clamps ranges', () => {
  assert.deepEqual(
    sanitizeServiceData({ brightness_pct: '40', entity_id: 'x', evil: 1, hvac_mode: 'heat' }),
    { brightness_pct: 40, hvac_mode: 'heat' }
  );
  assert.deepEqual(sanitizeServiceData({ temperature: 'abc', hvac_mode: 'rm -rf /' }), {});
  assert.deepEqual(
    sanitizeServiceData({
      color_temp_kelvin: 2700,
      rgb_color: [300, -5, 128.4],
      hs_color: [210, 80],
      effect: 'Candle',
      transition: 2,
      fan_mode: 'auto',
      position: 50
    }),
    {
      color_temp_kelvin: 2700,
      rgb_color: [255, 0, 128],
      hs_color: [210, 80],
      effect: 'Candle',
      transition: 2,
      fan_mode: 'auto',
      position: 50
    }
  );
  assert.deepEqual(sanitizeServiceData({ rgb_color: [1, 2], hs_color: ['bad', 50] }), {});
});

test('summarizeEntity shapes rich lights, decoded names, covers, and thermostats', () => {
  const light = summarizeEntity({
    entity_id: 'light.kitchen',
    state: 'on',
    attributes: {
      friendly_name: 'Kitchen',
      brightness: 128,
      supported_color_modes: ['color_temp', 'rgb'],
      color_mode: 'color_temp',
      color_temp_kelvin: 2700,
      min_color_temp_kelvin: 2000,
      max_color_temp_kelvin: 6500,
      rgb_color: [255, 200, 120],
      effect_list: ['Rainbow', 'Warm']
    }
  });
  assert.equal(light.name, 'Kitchen');
  assert.equal(light.brightness_pct, 50);
  assert.equal(light.dimmable, true);
  assert.equal(light.supports_color_temp, true);
  assert.equal(light.supports_color, true);
  assert.equal(light.color_temp_kelvin, 2700);
  assert.deepEqual(light.rgb_color, [255, 200, 120]);
  assert.deepEqual(light.effect_list, ['Rainbow', 'Warm']);

  const tv = summarizeEntity({
    entity_id: 'media_player.oled',
    state: 'off',
    attributes: { friendly_name: '77&quot; OLED &amp; Bar' }
  });
  assert.equal(tv.name, '77" OLED & Bar');

  const garage = summarizeEntity({
    entity_id: 'cover.garage_door',
    state: 'closed',
    attributes: { friendly_name: 'Garage Door', device_class: 'garage' }
  });
  assert.equal(garage.device_class, 'garage');

  const t = summarizeEntity({
    entity_id: 'climate.hall',
    state: 'heat',
    attributes: { current_temperature: 68, temperature: 70, hvac_modes: ['off', 'heat'], hvac_action: 'heating' }
  });
  assert.equal(t.current_temperature, 68);
  assert.equal(t.target_temperature, 70);
  assert.deepEqual(t.hvac_modes, ['off', 'heat']);
  assert.equal(summarizeEntity({ entity_id: 'switch.x', state: 'unavailable' }).available, false);
});

test('sanitizeHomeLayout preserves valid tile metadata and drops bad entries', () => {
  const clean = sanitizeHomeLayout({
    groupByRoom: true,
    meta: {
      'cover.garage_door': { label: 'Main Garage', icon: 'garage', room: 'Garage', size: 'wide', colSpan: 6, height: 340 },
      'switch.lamp': { asLight: true, hidden: true, icon: 'bad icon!', colSpan: 99, height: 10, rowSpan: 0 },
      'sensor.car': { rowSpan: 2.4 },
      'not a valid id': { label: 'Drop me' }
    }
  });
  assert.equal(clean.groupByRoom, true);
  assert.deepEqual(clean.meta['cover.garage_door'], {
    label: 'Main Garage',
    icon: 'garage',
    room: 'Garage',
    size: 'wide',
    colSpan: 6,
    height: 340
  });
  assert.deepEqual(clean.meta['switch.lamp'], { asLight: true, hidden: true, colSpan: 12, rowSpan: 1, height: 110 });
  assert.deepEqual(clean.meta['sensor.car'], { rowSpan: 2 });
  assert.equal(clean.meta['not a valid id'], undefined);
});

test('enrichHomeSummaries attaches vacuum map/telemetry and synthesizes Tesla Wall Connector', () => {
  const raw = [
    { entity_id: 'vacuum.saros_10r', state: 'docked', attributes: { friendly_name: 'Saros 10R' } },
    { entity_id: 'sensor.saros_10r_battery', state: '100', attributes: {} },
    { entity_id: 'sensor.saros_10r_current_room', state: 'Dining room', attributes: {} },
    { entity_id: 'sensor.saros_10r_cleaning_area', state: '40.12', attributes: {} },
    { entity_id: 'sensor.saros_10r_vacuum_error', state: 'robot_trapped', attributes: {} },
    { entity_id: 'binary_sensor.saros_10r_charging', state: 'on', attributes: {} },
    {
      entity_id: 'image.saros_10r_home',
      state: '2026-12-18T08:03:43Z',
      attributes: { entity_picture: '/api/image_proxy/image.saros_10r_home?token=abc' }
    },
    { entity_id: 'sensor.tesla_wall_connector_status', state: 'charging', attributes: {} },
    { entity_id: 'binary_sensor.tesla_wall_connector_vehicle_connected', state: 'on', attributes: {} },
    { entity_id: 'binary_sensor.tesla_wall_connector_contactor_closed', state: 'on', attributes: {} },
    { entity_id: 'sensor.garage_tesla_wall_connector_total_power', state: '11.42', attributes: {} },
    { entity_id: 'sensor.garage_tesla_wall_connector_vehicle_current', state: '48.0', attributes: {} },
    { entity_id: 'sensor.tesla_wall_connector_grid_voltage', state: '240.2', attributes: {} },
    { entity_id: 'sensor.tesla_wall_connector_session_energy', state: '16.34', attributes: {} },
    { entity_id: 'sensor.tesla_wall_connector_energy', state: '17050.5', attributes: {} }
  ];
  const enriched = enrichHomeSummaries(raw, raw.map(summarizeEntity));
  const vac = enriched.find((e) => e.entity_id === 'vacuum.saros_10r');
  assert.equal(vac.battery_level, 100);
  assert.equal(vac.current_room, 'Dining room');
  assert.equal(vac.cleaning_area, 40.1);
  assert.equal(vac.charging, true);
  assert.equal(vac.vacuum_error, 'robot_trapped');
  assert.equal(vac.map_entity_id, 'image.saros_10r_home');

  const ev = enriched.find((e) => e.entity_id === 'ev_charger.tesla_wall_connector');
  assert.ok(ev);
  assert.equal(ev.state, 'charging');
  assert.equal(ev.charging, true);
  assert.equal(ev.vehicle_connected, true);
  assert.equal(ev.charge_rate_kw, 11.4);
  assert.equal(ev.current_a, 48);
  assert.equal(ev.voltage_v, 240);
  assert.equal(ev.session_kwh, 16.3);
});

test('normalizeHaUrl adds scheme and strips trailing slash', () => {
  assert.equal(normalizeHaUrl('192.0.2.10:8123/'), 'http://192.0.2.10:8123');
  assert.equal(normalizeHaUrl('https://ha.example/'), 'https://ha.example');
  assert.equal(normalizeHaUrl(''), '');
});

test('wake transitions fire only on the edge into an active state', () => {
  assert.equal(isWakeTransition('binary_sensor.door', 'off', 'on'), true);
  assert.equal(isWakeTransition('binary_sensor.door', 'on', 'on'), false);
  assert.equal(isWakeTransition('binary_sensor.door', 'on', 'off'), false);
  assert.equal(isWakeTransition('lock.front', 'locked', 'unlocked'), true);
  assert.equal(isWakeTransition('lock.front', 'unlocking', 'unlocked'), false);
  assert.equal(isWakeTransition('cover.garage', 'closed', 'opening'), true);
  assert.equal(isWakeTransition('cover.garage', 'opening', 'open'), false);
  assert.equal(isWakeTransition('binary_sensor.door', 'unavailable', 'on'), true);
  assert.equal(isWakeTransition('sensor.temp', '1', '2'), false);
});

test('a live wake hold counts as home until it expires', () => {
  const signals = [{ id: 'a', label: 'A', home: false }];
  const base = { enabled: true, override: 'auto', signals, now: 1000 };
  assert.equal(computeHouseholdPresence({ ...base, wake: { until: 2000, label: 'Garage' } }).status, 'home');
  assert.equal(computeHouseholdPresence({ ...base, wake: { until: 500, label: 'Garage' } }).status, 'away');
  assert.equal(computeHouseholdPresence({ ...base, override: 'away', wake: { until: 2000, label: 'G' } }).status, 'away');
});

test('HA event stream authenticates, subscribes, and forwards state changes', () => {
  const sockets = [];
  class FakeWS {
    constructor(url) { this.url = url; this.sent = []; sockets.push(this); }
    send(m) { this.sent.push(JSON.parse(m)); }
    close() { this.onclose && this.onclose(); }
    emit(m) { this.onmessage({ data: JSON.stringify(m) }); }
  }
  const changes = [];
  const stream = createHaEventStream({
    getConfig: () => ({ url: 'http://ha.local:8123', token: 'tok' }),
    onStateChanged: (c) => changes.push(c),
    WebSocketImpl: FakeWS
  });
  stream.start();
  const ws = sockets[0];
  assert.equal(ws.url, 'ws://ha.local:8123/api/websocket');
  ws.emit({ type: 'auth_required' });
  assert.deepEqual(ws.sent[0], { type: 'auth', access_token: 'tok' });
  ws.emit({ type: 'auth_ok' });
  assert.equal(ws.sent[1].type, 'subscribe_events');
  assert.equal(stream.status().connected, true);
  ws.emit({ type: 'event', event: { data: { entity_id: 'lock.front', old_state: { state: 'locked' }, new_state: { state: 'unlocked', attributes: { friendly_name: 'Front Door' } } } } });
  assert.deepEqual(changes[0], { entity_id: 'lock.front', old_state: 'locked', new_state: 'unlocked', name: 'Front Door' });
  // restart() replaces the socket; the old one closing late must not schedule a duplicate.
  stream.restart();
  assert.equal(sockets.length, 2);
  stream.stop();
  assert.equal(haWebsocketUrl('https://x.example/'), 'wss://x.example/api/websocket');
});
