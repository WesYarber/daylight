import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-api-test-'));
process.env.DATA_DIR = tmpDir;
process.env.DAYLIGHT_NO_LISTEN = '1';

const { db } = await import('../server/db.js');
const { app, syncSingleFeed, syncCalDavCalendar } = await import('../server/index.js');

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /api/health returns database and relay status', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.db, 'ok');
  assert.equal(typeof body.uptime_s, 'number');
  assert.ok(body.counts.members >= 1);
  assert.equal(typeof body.doorbell_relay.connected, 'boolean');
});

test('GET /api/bootstrap and CRUD endpoints for events, tasks, notes, and countdowns work', async () => {
  const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
  assert.equal(bootRes.status, 200);
  const boot = await bootRes.json();
  assert.ok(Array.isArray(boot.members));
  assert.ok(boot.members.length >= 1);
  const memberId = boot.members[0].id;

  // Create & fetch event
  const createEvRes = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Test Dinner',
      date_start: '2026-12-20',
      time_start: '18:00',
      time_end: '19:30',
      member_ids: [memberId]
    })
  });
  assert.equal(createEvRes.status, 201);
  const createdEv = await createEvRes.json();
  assert.equal(createdEv.title, 'Test Dinner');

  const listEvRes = await fetch(`${baseUrl}/api/events?start=2026-12-19&end=2026-12-21`);
  const listEv = await listEvRes.json();
  assert.ok(listEv.some((e) => e.id === createdEv.id));

  // Toggle task updates member stars cleanly
  const tasksRes = await fetch(`${baseUrl}/api/tasks?date=2026-12-20`);
  const tasks = await tasksRes.json();
  assert.ok(tasks.length >= 1);
  const targetTask = tasks[0];
  const beforeMember = db.prepare('SELECT stars FROM members WHERE id = ?').get(targetTask.member_id);

  const toggleOn = await fetch(`${baseUrl}/api/tasks/${targetTask.id}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: '2026-12-20' })
  });
  assert.equal(toggleOn.status, 200);
  const toggledOn = await toggleOn.json();
  assert.equal(toggledOn.completed, true);
  assert.equal(toggledOn.member.stars, beforeMember.stars + targetTask.points);

  const toggleOff = await fetch(`${baseUrl}/api/tasks/${targetTask.id}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: '2026-12-20' })
  });
  const toggledOff = await toggleOff.json();
  assert.equal(toggledOff.completed, false);
  assert.equal(toggledOff.member.stars, beforeMember.stars);

  // Countdown create + PATCH repeat_yearly
  const cdRes = await fetch(`${baseUrl}/api/countdowns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Anniversary',
      target_date: '2027-06-15',
      emoji: '💍',
      color_key: 'rose',
      repeat_yearly: false
    })
  });
  assert.equal(cdRes.status, 201);
  const cd = await cdRes.json();
  assert.equal(cd.repeat_yearly, false);

  const patchCdRes = await fetch(`${baseUrl}/api/countdowns/${cd.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repeat_yearly: true })
  });
  assert.equal(patchCdRes.status, 200);
  const patchedCd = await patchCdRes.json();
  assert.equal(patchedCd.repeat_yearly, true);
});

test('syncSingleFeed preserves existing events on upstream failure or mid-insert rollback', async () => {
  const info = db
    .prepare(
      `INSERT INTO ical_feeds (name, url, member_ids, color, enabled)
       VALUES ('Test Feed', 'https://example.invalid/feed.ics', '[1]', '#2e9e6b', 1)`
    )
    .run();
  const feed = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(info.lastInsertRowid);

  // Initial good sync seeds 2 events
  const first = await syncSingleFeed(feed, async () => [
    { title: 'Existing Event 1', date_start: '2026-12-20', date_end: '2026-12-20', all_day: 0 },
    { title: 'Existing Event 2', date_start: '2026-12-21', date_end: '2026-12-21', all_day: 1 }
  ]);
  assert.equal(first.ok, true);
  assert.equal(first.count, 2);

  // 1. Upstream returns non-ICS / throws -> existing events MUST stay intact
  const failedFetch = await syncSingleFeed(feed, async () => {
    throw new Error('Upstream response is not valid iCalendar data');
  });
  assert.equal(failedFetch.ok, false);
  const afterFail = db.prepare('SELECT title FROM events WHERE feed_id = ?').all(feed.id);
  assert.equal(afterFail.length, 2);
  const feedRow = db.prepare('SELECT last_error FROM ical_feeds WHERE id = ?').get(feed.id);
  assert.match(feedRow.last_error, /not valid iCalendar data/);

  // 2. Mid-insert constraint violation (null title) -> transaction MUST roll back so both prior events stay intact
  const failedInsert = await syncSingleFeed(feed, async () => [
    { title: 'New Valid Event', date_start: '2026-12-25', date_end: '2026-12-25', all_day: 0 },
    { title: null, date_start: '2026-12-26', date_end: '2026-12-26', all_day: 0 }
  ]);
  assert.equal(failedInsert.ok, false);
  const afterRollback = db
    .prepare('SELECT title FROM events WHERE feed_id = ? ORDER BY title ASC')
    .all(feed.id)
    .map((r) => r.title);
  assert.deepEqual(afterRollback, ['Existing Event 1', 'Existing Event 2']);
});

test('syncCalDavCalendar rolls back atomically if an insert fails', async () => {
  const acctInfo = db
    .prepare(
      `INSERT INTO caldav_accounts (label, server_url, username, password, enabled)
       VALUES ('Test iCloud', 'https://caldav.icloud.com/', 'user@example.com', 'pass', 1)`
    )
    .run();
  const calInfo = db
    .prepare(
      `INSERT INTO caldav_calendars (account_id, href, name, color, member_ids, enabled)
       VALUES (?, '/cal/home/', 'Home Cal', '#3a88fe', '[1]', 1)`
    )
    .run(acctInfo.lastInsertRowid);
  const account = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(acctInfo.lastInsertRowid);
  const calRow = db.prepare('SELECT * FROM caldav_calendars WHERE id = ?').get(calInfo.lastInsertRowid);

  // Seed one valid CalDAV event
  const okSync = await syncCalDavCalendar(account, calRow, async () => [
    { title: 'Original iCloud Event', date_start: '2026-12-22', date_end: '2026-12-22', all_day: 0 }
  ]);
  assert.equal(okSync.ok, true);

  // Second sync blows up on second item (NOT NULL violation on title) -> must preserve Original iCloud Event
  const badSync = await syncCalDavCalendar(account, calRow, async () => [
    { title: 'Partial Replacement', date_start: '2026-12-23', date_end: '2026-12-23', all_day: 0 },
    { title: null, date_start: '2026-12-24', date_end: '2026-12-24', all_day: 0 }
  ]);
  assert.equal(badSync.ok, false);
  const surviving = db
    .prepare('SELECT title FROM events WHERE caldav_calendar_id = ?')
    .all(calRow.id)
    .map((r) => r.title);
  assert.deepEqual(surviving, ['Original iCloud Event']);
});

test('POST /api/doorbell/test broadcasts an SSE doorbell event to connected clients', async () => {
  const controller = new AbortController();
  const sseRes = await fetch(`${baseUrl}/api/hub-events`, { signal: controller.signal });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();

  // Wait for initial connected event
  let chunk = await reader.read();
  let text = decoder.decode(chunk.value);
  assert.match(text, /event: connected/);

  const testRes = await fetch(`${baseUrl}/api/doorbell/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'ring' })
  });
  assert.equal(testRes.status, 200);
  const testJson = await testRes.json();
  assert.equal(testJson.ok, true);
  assert.ok(testJson.clients >= 1);

  chunk = await reader.read();
  text = decoder.decode(chunk.value);
  assert.match(text, /event: doorbell/);
  assert.match(text, /"kind":"ring"/);

  controller.abort();
});

test('POST /api/cameras validates scrypted_id, /api/scrypted never leaks password, and POST /api/doorbell broadcasts SSE', async () => {
  // Invalid scrypted_id rejected
  const badCam = await fetch(`${baseUrl}/api/cameras`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bad Cam', scrypted_id: 'not-numeric', provider: 'ring-scrypted' })
  });
  assert.equal(badCam.status, 400);

  // Valid scrypted_id camera created
  const goodCamRes = await fetch(`${baseUrl}/api/cameras`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Front Door', scrypted_id: '12', provider: 'ring-scrypted' })
  });
  assert.equal(goodCamRes.status, 201);
  const goodCam = await goodCamRes.json();
  assert.equal(goodCam.scrypted_id, '12');

  // Snapshot returns 503 when Scrypted credentials are not configured yet
  const unconfiguredSnap = await fetch(`${baseUrl}/api/cameras/${goodCam.id}/snapshot`);
  assert.equal(unconfiguredSnap.status, 503);

  // Saving Scrypted config via PUT /api/scrypted stores it without leaking password via /api/scrypted, /api/settings, or /api/bootstrap
  const saveScrypted = await fetch(`${baseUrl}/api/scrypted`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'http://192.0.2.10:11080',
      username: 'demo-user',
      password: 'top-secret-password',
      mediaCoreId: '2'
    })
  });
  assert.equal(saveScrypted.status, 200);
  const scryptedJson = await saveScrypted.json();
  assert.equal(scryptedJson.configured, true);
  assert.equal(scryptedJson.url, 'http://192.0.2.10:11080');
  assert.equal('password' in scryptedJson, false);

  const settingsRes = await fetch(`${baseUrl}/api/settings`);
  const settingsJson = await settingsRes.json();
  assert.equal(settingsJson.scryptedConfigured, 'true');
  assert.equal('scryptedPassword' in settingsJson, false);

  const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
  const bootJson = await bootRes.json();
  assert.equal('scryptedPassword' in bootJson.settings, false);

  // POST /api/doorbell matches camera and broadcasts SSE event
  const controller = new AbortController();
  const sseRes = await fetch(`${baseUrl}/api/hub-events`, { signal: controller.signal });
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  await reader.read(); // connected

  const ringRes = await fetch(`${baseUrl}/api/doorbell`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ camera: 'front door', kind: 'ring' })
  });
  assert.equal(ringRes.status, 200);
  const ringJson = await ringRes.json();
  assert.equal(ringJson.payload.camera.name, 'Front Door');
  assert.equal(ringJson.payload.camera.scrypted_id, '12');

  const chunk = await reader.read();
  const text = decoder.decode(chunk.value);
  assert.match(text, /event: doorbell/);
  assert.match(text, /"scrypted_id":"12"/);
  controller.abort();
});
