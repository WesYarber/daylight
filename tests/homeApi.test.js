// API tests for albums, display profiles, the Home Assistant bridge and presence,
// against an isolated DATA_DIR and a fake Home Assistant on a scratch port.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-home-test-'));
process.env.DATA_DIR = tmpDir;
process.env.DAYLIGHT_NO_LISTEN = '1';

const { db } = await import('../server/db.js');
const { app, handleHaStateChanged } = await import('../server/index.js');

const FAKE_TOKEN = 'test-token-not-real';
const haCalls = [];
const haStates = [
  { entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen', brightness: 255 } },
  { entity_id: 'climate.hall', state: 'heat', attributes: { friendly_name: 'Hall', temperature: 70, current_temperature: 68, hvac_modes: ['off', 'heat'] } },
  { entity_id: 'person.alex', state: 'not_home', attributes: { friendly_name: 'Alex' } },
  { entity_id: 'person.partner', state: 'home', attributes: { friendly_name: 'Partner' } },
  { entity_id: 'sensor.temp', state: '70', attributes: {} }
];

let server;
let haServer;
let baseUrl;
let haUrl;

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body)
});

test.before(async () => {
  haServer = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) {
      res.writeHead(401);
      return res.end('401: Unauthorized');
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/config') return res.end(JSON.stringify({ location_name: 'Home', version: '2026.12.0' }));
      if (req.url === '/api/states') return res.end(JSON.stringify(haStates));
      if (req.url.startsWith('/api/services/')) {
        haCalls.push({ url: req.url, body: JSON.parse(body || '{}') });
        return res.end('[]');
      }
      res.writeHead(404);
      res.end('{}');
    });
  });
  haServer.listen(0, '127.0.0.1');
  await new Promise((r) => haServer.once('listening', r));
  haUrl = `http://127.0.0.1:${haServer.address().port}`;

  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await new Promise((r) => haServer.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function insertPhoto(name) {
  const info = db
    .prepare("INSERT INTO photos (filename, url, title, category, in_screensaver) VALUES (?, ?, ?, 'photo', 1)")
    .run(name, `/uploads/${name}`, name);
  return Number(info.lastInsertRowid);
}

test('albums: create, add/remove photos, rename, list album_ids, delete', async () => {
  const p1 = insertPhoto('a.jpg');
  const p2 = insertPhoto('b.jpg');

  const created = await (await fetch(`${baseUrl}/api/albums`, json('POST', { name: ' Christmas ', photo_ids: [p1, 99999] }))).json();
  assert.equal(created.name, 'Christmas');
  assert.equal(created.photo_count, 1);

  let album = await (await fetch(`${baseUrl}/api/albums/${created.id}/photos`, json('POST', { photo_ids: [p2] }))).json();
  assert.equal(album.photo_count, 2);

  const photos = await (await fetch(`${baseUrl}/api/photos`)).json();
  assert.deepEqual(photos.find((p) => p.id === p1).album_ids, [created.id]);

  album = await (await fetch(`${baseUrl}/api/albums/${created.id}/photos`, json('POST', { photo_ids: [p1], mode: 'remove' }))).json();
  assert.equal(album.photo_count, 1);

  album = await (await fetch(`${baseUrl}/api/albums/${created.id}`, json('PATCH', { name: 'Holidays' }))).json();
  assert.equal(album.name, 'Holidays');

  const bad = await fetch(`${baseUrl}/api/albums`, json('POST', { name: '   ' }));
  assert.equal(bad.status, 400);

  // Deleting a photo drops its album membership (FK cascade)
  await fetch(`${baseUrl}/api/photos/${p2}`, { method: 'DELETE' });
  const afterPhotoDelete = await (await fetch(`${baseUrl}/api/albums`)).json();
  assert.equal(afterPhotoDelete.find((a) => a.id === created.id).photo_count, 0);

  await fetch(`${baseUrl}/api/albums/${created.id}`, { method: 'DELETE' });
  assert.equal((await (await fetch(`${baseUrl}/api/albums`)).json()).length, 0);
});

test('display profiles: check-in registers, PUT sanitizes, deleting an album resets displays using it', async () => {
  const id = 'kitchen-ipad-1234';
  const first = await (await fetch(`${baseUrl}/api/devices/${id}/checkin`, json('POST', { suggestedName: 'iPad' }))).json();
  assert.equal(first.name, 'iPad');
  assert.deepEqual(first.profile, {});

  const albumRes = await (await fetch(`${baseUrl}/api/albums`, json('POST', { name: 'Kids' }))).json();
  const updated = await (
    await fetch(
      `${baseUrl}/api/devices/${id}`,
      json('PUT', {
        name: 'Kitchen',
        profile: {
          homeTab: 'today',
          idleBehavior: 'stay',
          screensaverSource: `album:${albumRes.id}`,
          awayBlackout: true,
          idleMinutes: 9999,
          evil: '<script>'
        }
      })
    )
  ).json();
  assert.equal(updated.name, 'Kitchen');
  assert.deepEqual(updated.profile, {
    homeTab: 'today',
    idleBehavior: 'stay',
    screensaverSource: `album:${albumRes.id}`,
    awayBlackout: true
  });

  // Second check-in keeps the name/profile
  const again = await (await fetch(`${baseUrl}/api/devices/${id}/checkin`, json('POST', { suggestedName: 'Other' }))).json();
  assert.equal(again.name, 'Kitchen');

  await fetch(`${baseUrl}/api/albums/${albumRes.id}`, { method: 'DELETE' });
  const list = await (await fetch(`${baseUrl}/api/devices`)).json();
  assert.equal(list.find((d) => d.id === id).profile.screensaverSource, undefined);

  assert.equal((await fetch(`${baseUrl}/api/devices/bad id!/checkin`, json('POST', {}))).status, 400);
});

test('Home Assistant bridge: token never leaks, entities filter, whitelisted services pass through', async () => {
  const unconfigured = await (await fetch(`${baseUrl}/api/home/entities`)).json();
  assert.equal(unconfigured.configured, false);

  await fetch(`${baseUrl}/api/home/config`, json('PUT', { url: haUrl, token: FAKE_TOKEN, entities: ['light.kitchen', 'climate.hall', 'bad id'] }));

  const settings = await (await fetch(`${baseUrl}/api/settings`)).json();
  assert.equal(settings.haToken, undefined);
  assert.equal(settings.haConfigured, 'true');
  const boot = await (await fetch(`${baseUrl}/api/bootstrap`)).text();
  assert.ok(!boot.includes(FAKE_TOKEN));
  const cfg = await (await fetch(`${baseUrl}/api/home/config`)).json();
  assert.equal(cfg.hasToken, true);
  assert.ok(!JSON.stringify(cfg).includes(FAKE_TOKEN));
  assert.deepEqual(cfg.entities, ['light.kitchen', 'climate.hall']);

  // Saving with an empty token keeps the stored one
  await fetch(`${baseUrl}/api/home/config`, json('PUT', { url: haUrl, token: '' }));
  assert.equal((await (await fetch(`${baseUrl}/api/home/test`, json('POST'))).json()).ok, true);

  const pinned = await (await fetch(`${baseUrl}/api/home/entities`)).json();
  assert.deepEqual(pinned.entities.map((e) => e.entity_id), ['light.kitchen', 'climate.hall']);
  const controls = await (await fetch(`${baseUrl}/api/home/entities?scope=controls`)).json();
  assert.ok(!controls.entities.some((e) => e.domain === 'sensor' || e.domain === 'person'));
  const presence = await (await fetch(`${baseUrl}/api/home/entities?scope=presence`)).json();
  assert.deepEqual(presence.entities.map((e) => e.entity_id).sort(), ['person.alex', 'person.partner']);

  const ok = await fetch(`${baseUrl}/api/home/service`, json('POST', { domain: 'climate', service: 'set_temperature', entity_id: 'climate.hall', data: { temperature: 71, junk: 1 } }));
  assert.equal(ok.status, 200);
  assert.deepEqual(haCalls.at(-1), { url: '/api/services/climate/set_temperature', body: { entity_id: 'climate.hall', temperature: 71 } });

  // Rich lighting controls + custom layout metadata round-trip
  const lightOk = await fetch(
    `${baseUrl}/api/home/service`,
    json('POST', { domain: 'light', service: 'turn_on', entity_id: 'light.kitchen', data: { brightness_pct: 75, color_temp_kelvin: 2700, rgb_color: [255, 200, 120] } })
  );
  assert.equal(lightOk.status, 200);
  assert.deepEqual(haCalls.at(-1), {
    url: '/api/services/light/turn_on',
    body: { entity_id: 'light.kitchen', brightness_pct: 75, color_temp_kelvin: 2700, rgb_color: [255, 200, 120] }
  });

  const savedLayout = await (
    await fetch(
      `${baseUrl}/api/home/config`,
      json('PUT', {
        entities: ['climate.hall', 'light.kitchen'],
        layout: {
          groupByRoom: true,
          meta: {
            'light.kitchen': { label: 'Island Lights', icon: 'ceiling_light', room: 'Kitchen', hidden: false }
          }
        }
      })
    )
  ).json();
  assert.deepEqual(savedLayout.entities, ['climate.hall', 'light.kitchen']);
  assert.equal(savedLayout.layout.groupByRoom, true);
  assert.equal(savedLayout.layout.meta['light.kitchen'].label, 'Island Lights');

  // Per-device custom Home layout & entity list overrides household entities
  const devId = 'living-room-ipad';
  await fetch(`${baseUrl}/api/devices/${devId}/checkin`, json('POST', { suggestedName: 'Living Room iPad' }));
  const customDev = await (
    await fetch(
      `${baseUrl}/api/devices/${devId}`,
      json('PUT', {
        name: 'Living Room iPad',
        profile: {
          homeMode: 'custom',
          homeEntities: ['light.kitchen', 'bad id!'],
          homeLayout: {
            groupByRoom: false,
            meta: {
              'vacuum.saros_10r': { mapRotation: 90, mapZoom: 1.5, showVacuumWhenDocked: true, zoomWhenStuck: true }
            }
          },
          dashboardMode: 'custom',
          dashboardLayout: '[{"id":"home-controls","x":0,"y":0,"w":50,"h":280}]'
        }
      })
    )
  ).json();
  assert.equal(customDev.profile.homeMode, 'custom');
  assert.deepEqual(customDev.profile.homeEntities, ['light.kitchen']);
  assert.equal(customDev.profile.homeLayout.meta['vacuum.saros_10r'].mapRotation, 90);
  assert.equal(customDev.profile.homeLayout.meta['vacuum.saros_10r'].showVacuumWhenDocked, true);
  const devPinned = await (await fetch(`${baseUrl}/api/home/entities?scope=pinned&deviceId=${devId}`)).json();
  assert.deepEqual(devPinned.entities.map((e) => e.entity_id), ['light.kitchen']);

  const refused = await fetch(`${baseUrl}/api/home/service`, json('POST', { domain: 'lock', service: 'unlock', entity_id: 'lock.front' }));
  assert.equal(refused.status, 400);
  const crossDomain = await fetch(`${baseUrl}/api/home/service`, json('POST', { domain: 'light', service: 'turn_on', entity_id: 'lock.front' }));
  assert.equal(crossDomain.status, 400);
  assert.equal(haCalls.length, 2);

  await fetch(`${baseUrl}/api/home/config`, json('PUT', { token: 'wrong' }));
  const badTok = await fetch(`${baseUrl}/api/home/test`, json('POST'));
  assert.equal(badTok.status, 502);
  assert.match((await badTok.json()).error, /401/);
  await fetch(`${baseUrl}/api/home/config`, json('PUT', { token: FAKE_TOKEN }));
});

test('presence: HA trackers + reports decide home/away, with override and zero delay', async () => {
  await fetch(`${baseUrl}/api/settings`, json('PUT', { presenceEnabled: 'true', presenceEntities: JSON.stringify(['person.alex', 'person.partner']), presenceAwayDelayMin: '0', presenceOverride: 'auto' }));

  let p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.status, 'home'); // partner is home
  assert.equal(p.away, false);

  haStates.find((e) => e.entity_id === 'person.partner').state = 'not_home';
  await new Promise((r) => setTimeout(r, 4100)); // outlast the HA state cache
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.status, 'away');
  assert.equal(p.away, true);

  // A Shortcut reporting someone home flips it back
  const rep = await (await fetch(`${baseUrl}/api/presence/report?who=Guest&state=arrived`)).json();
  assert.equal(rep.state, 'home');
  assert.equal(rep.away, false);

  await fetch(`${baseUrl}/api/presence/report`, json('POST', { who: 'Guest', state: 'left' }));
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, true);
  assert.ok(p.signals.some((s) => s.id === 'report:Guest' && s.home === false));

  await fetch(`${baseUrl}/api/settings`, json('PUT', { presenceOverride: 'home' }));
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, false);

  assert.equal((await fetch(`${baseUrl}/api/presence/report`, json('POST', { who: 'X', state: 'maybe' }))).status, 400);
});

test('presence: a wake trigger (door opens) lights the screens at once, and only on the opening edge', async () => {
  await fetch(`${baseUrl}/api/settings`, json('PUT', {
    presenceEnabled: 'true',
    presenceOverride: 'auto',
    presenceAwayDelayMin: '0',
    presenceEntities: JSON.stringify(['person.alex']),
    presenceWakeEntities: JSON.stringify(['binary_sensor.front_door']),
    presenceWakeHoldMin: '15'
  }));
  await fetch(`${baseUrl}/api/presence/report/Guest`, { method: 'DELETE' });
  let p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, true);

  // An unrelated sensor does nothing; a closing door does nothing.
  handleHaStateChanged({ entity_id: 'binary_sensor.back_door', old_state: 'off', new_state: 'on', name: 'Back' });
  handleHaStateChanged({ entity_id: 'binary_sensor.front_door', old_state: 'on', new_state: 'off', name: 'Front Door' });
  await new Promise((r) => setTimeout(r, 100));
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, true);

  handleHaStateChanged({ entity_id: 'binary_sensor.front_door', old_state: 'off', new_state: 'on', name: 'Front Door' });
  await new Promise((r) => setTimeout(r, 100));
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, false);
  assert.match(p.reason, /Front Door/);
  assert.equal(p.wake.entity_id, 'binary_sensor.front_door');
  assert.ok(p.wake.until > Date.now() + 14 * 60 * 1000);

  // Force away still wins over a wake hold.
  await fetch(`${baseUrl}/api/settings`, json('PUT', { presenceOverride: 'away' }));
  p = await (await fetch(`${baseUrl}/api/presence`)).json();
  assert.equal(p.away, true);
  await fetch(`${baseUrl}/api/settings`, json('PUT', { presenceOverride: 'auto', presenceEnabled: 'false' }));
});
