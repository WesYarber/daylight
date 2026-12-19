import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-auth-test-'));
process.env.DATA_DIR = tmpDir;
process.env.DAYLIGHT_NO_LISTEN = '1';

const { app } = await import('../server/index.js');
const { hashPasscode, verifyPasscode, createLoginRateLimiter } = await import('../server/auth.js');

let server;
let baseUrl;

const json = (method, body, cookie) => ({
  method,
  headers: {
    'Content-Type': 'application/json',
    ...(cookie ? { Cookie: cookie } : {})
  },
  body: body === undefined ? undefined : JSON.stringify(body)
});

function extractCookie(res) {
  const raw = res.headers.get('set-cookie') || '';
  return raw.split(';')[0] || '';
}

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('scrypt passcode hashing and login rate limiter work securely', () => {
  const hash = hashPasscode('my-secret-42');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPasscode('my-secret-42', hash), true);
  assert.equal(verifyPasscode('wrong-pass', hash), false);
  assert.throws(() => hashPasscode('123'));

  const lim = createLoginRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
  assert.equal(lim.isBlocked('1.2.3.4', 1000), false);
  lim.recordFailure('1.2.3.4', 1000);
  lim.recordFailure('1.2.3.4', 2000);
  lim.recordFailure('1.2.3.4', 3000);
  assert.equal(lim.isBlocked('1.2.3.4', 4000), true);
  assert.equal(lim.isBlocked('1.2.3.4', 70_000), false);
});

test('security gate: sensitive vs full scope, passcode login, 6-digit pairing, and revocation', async () => {
  // Disabled by default
  let st = await (await fetch(`${baseUrl}/api/auth/status`)).json();
  assert.equal(st.enabled, false);
  assert.equal(st.authenticated, true);

  // Enabling security requires a passcode first
  const noPass = await fetch(`${baseUrl}/api/auth/config`, json('PUT', { enabled: true }));
  assert.equal(noPass.status, 400);

  // Set passcode + enable in sensitive mode -> auto-pairs admin browser
  const enableRes = await fetch(
    `${baseUrl}/api/auth/config`,
    json('PUT', { enabled: true, scope: 'sensitive', passcode: 'family-2026', label: 'Mac Admin' })
  );
  assert.equal(enableRes.status, 200);
  const adminCookie = extractCookie(enableRes);
  assert.ok(adminCookie.startsWith('daylight_session='));

  // Hash never leaks in bootstrap or settings
  const bootText = await (await fetch(`${baseUrl}/api/bootstrap`)).text();
  assert.ok(!bootText.includes('authPasscodeHash'));
  assert.ok(!bootText.includes('scrypt$'));

  // Sensitive mode: unauthenticated device can still read bootstrap & health, but NOT cameras/home/settings-put
  assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/bootstrap`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/cameras`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/home/entities`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/settings`, json('PUT', { householdName: 'Evil' }))).status, 401);

  // Admin cookie accesses protected routes cleanly
  assert.equal((await fetch(`${baseUrl}/api/cameras`, { headers: { Cookie: adminCookie } })).status, 200);

  // Wrong passcode rejected
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, json('POST', { passcode: 'nope' }));
  assert.equal(badLogin.status, 401);

  // Correct passcode pairs a second device
  const loginRes = await fetch(
    `${baseUrl}/api/auth/login`,
    json('POST', { passcode: 'family-2026', deviceId: 'phone-1', label: 'My Phone' })
  );
  assert.equal(loginRes.status, 200);
  const phoneCookie = extractCookie(loginRes);
  assert.equal((await fetch(`${baseUrl}/api/cameras`, { headers: { Cookie: phoneCookie } })).status, 200);

  // 6-digit wall iPad pairing flow: request -> pending -> approve -> claim
  const reqRes = await (
    await fetch(
      `${baseUrl}/api/auth/pairing/request`,
      json('POST', { deviceId: 'kitchen-ipad', label: 'Kitchen iPad' })
    )
  ).json();
  assert.match(reqRes.code, /^\d{6}$/);

  const claimPending = await (
    await fetch(`${baseUrl}/api/auth/pairing/claim`, json('POST', { code: reqRes.code, secret: reqRes.secret }))
  ).json();
  assert.equal(claimPending.status, 'pending');

  const pendingList = await (
    await fetch(`${baseUrl}/api/auth/pairing/pending`, { headers: { Cookie: adminCookie } })
  ).json();
  assert.ok(pendingList.requests.some((r) => r.code === reqRes.code && r.label === 'Kitchen iPad'));

  const approveRes = await fetch(
    `${baseUrl}/api/auth/pairing/${reqRes.code}/approve`,
    json('POST', {}, adminCookie)
  );
  assert.equal(approveRes.status, 200);

  const claimApproved = await fetch(
    `${baseUrl}/api/auth/pairing/claim`,
    json('POST', { code: reqRes.code, secret: reqRes.secret })
  );
  const claimBody = await claimApproved.json();
  assert.equal(claimBody.status, 'approved');
  const ipadCookie = extractCookie(claimApproved);
  assert.ok(ipadCookie.startsWith('daylight_session='));
  assert.equal((await fetch(`${baseUrl}/api/cameras`, { headers: { Cookie: ipadCookie } })).status, 200);

  // Full mode blocks bootstrap too for unpaired browsers
  await fetch(`${baseUrl}/api/auth/config`, json('PUT', { scope: 'full' }, adminCookie));
  assert.equal((await fetch(`${baseUrl}/api/bootstrap`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/bootstrap`, { headers: { Cookie: ipadCookie } })).status, 200);

  // Revoking Kitchen iPad session invalidates its cookie immediately
  const sessList = await (
    await fetch(`${baseUrl}/api/auth/sessions`, { headers: { Cookie: adminCookie } })
  ).json();
  const ipadSess = sessList.sessions.find((s) => s.label === 'Kitchen iPad');
  assert.ok(ipadSess);
  await fetch(`${baseUrl}/api/auth/sessions/${ipadSess.id}`, {
    method: 'DELETE',
    headers: { Cookie: adminCookie }
  });
  assert.equal((await fetch(`${baseUrl}/api/cameras`, { headers: { Cookie: ipadCookie } })).status, 401);

  // Disable security cleanly
  await fetch(`${baseUrl}/api/auth/config`, json('PUT', { enabled: false }, adminCookie));
  assert.equal((await fetch(`${baseUrl}/api/cameras`)).status, 200);
});

test('already-connected displays are automatically authorized when security is enabled', async () => {
  // Security is currently disabled; register two existing displays beforehand
  const r1 = await fetch(
    `${baseUrl}/api/devices/existing-ipad-1/checkin`,
    json('POST', { suggestedName: 'Living Room iPad' })
  );
  assert.equal(r1.status, 200);
  const r2 = await fetch(
    `${baseUrl}/api/devices/existing-mac-1/checkin`,
    json('POST', { suggestedName: 'Desk Mac' })
  );
  assert.equal(r2.status, 200);

  // Admin enables security in full mode from Desk Mac
  const en = await fetch(
    `${baseUrl}/api/auth/config`,
    json('PUT', {
      enabled: true,
      scope: 'full',
      passcode: 'family-2026',
      deviceId: 'existing-mac-1',
      label: 'Desk Mac'
    })
  );
  assert.equal(en.status, 200);
  const enBody = await en.json();
  const adminCookie = extractCookie(en);
  assert.ok(enBody.autoAuthorizedCount >= 1);

  // Existing Living Room iPad checks in (even in `full` scope!) -> auto-receives 5-year session cookie
  const autoRes = await fetch(
    `${baseUrl}/api/devices/existing-ipad-1/checkin`,
    json('POST', { suggestedName: 'Living Room iPad' })
  );
  assert.equal(autoRes.status, 200);
  const autoBody = await autoRes.json();
  assert.equal(autoBody.autoAuthenticated, true);
  assert.equal(autoBody.autoPairPending, false);
  const ipadCookie = extractCookie(autoRes);
  assert.ok(ipadCookie.startsWith('daylight_session='));

  // That cookie immediately works on protected endpoints
  assert.equal((await fetch(`${baseUrl}/api/cameras`, { headers: { Cookie: ipadCookie } })).status, 200);

  // One-time auto-pair token was consumed: a second unauthenticated check-in does NOT mint another cookie
  const replayRes = await fetch(
    `${baseUrl}/api/devices/existing-ipad-1/checkin`,
    json('POST', { suggestedName: 'Living Room iPad' })
  );
  const replayBody = await replayRes.json();
  assert.ok(!replayBody.autoAuthenticated);
  assert.equal(extractCookie(replayRes), '');

  // Brand-new unknown device checking in does NOT get auto-authorized
  const strangerRes = await fetch(
    `${baseUrl}/api/devices/stranger-phone-99/checkin`,
    json('POST', { suggestedName: 'Guest Phone' })
  );
  assert.equal(strangerRes.status, 200);
  const strangerBody = await strangerRes.json();
  assert.ok(!strangerBody.autoAuthenticated);
  assert.equal(extractCookie(strangerRes), '');
  assert.equal((await fetch(`${baseUrl}/api/cameras`)).status, 401);

  // Admin can manually trust a known device via POST /api/auth/trust-device/:id
  const trustRes = await fetch(
    `${baseUrl}/api/auth/trust-device/stranger-phone-99`,
    json('POST', {}, adminCookie)
  );
  assert.equal(trustRes.status, 200);
  const trustCheckin = await fetch(
    `${baseUrl}/api/devices/stranger-phone-99/checkin`,
    json('POST', { suggestedName: 'Guest Phone' })
  );
  const trustBody = await trustCheckin.json();
  assert.equal(trustBody.autoAuthenticated, true);
  assert.ok(extractCookie(trustCheckin).startsWith('daylight_session='));

  // Cleanly turn security back off
  await fetch(`${baseUrl}/api/auth/config`, json('PUT', { enabled: false }, adminCookie));
});
