import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import {
  currentSession,
  fetchSnapshot,
  forgetMediaCoreId,
  forgetSession,
  getScryptedConfig,
  normalizeScryptedUrl,
  parseLoginReply,
  probeBatches,
  rememberMediaCoreId,
  setScryptedConfig,
  clearScryptedConfig,
  snapshotPath,
  testScrypted,
  validDeviceId
} from '../server/scrypted.js';

function makeTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  return db;
}

test('normalizeScryptedUrl normalizes bare hosts to https and preserves explicit http origins', () => {
  assert.equal(normalizeScryptedUrl('http://192.0.2.10:11080/endpoint/foo'), 'http://192.0.2.10:11080');
  assert.equal(normalizeScryptedUrl('192.0.2.10:10443'), 'https://192.0.2.10:10443');
  assert.equal(normalizeScryptedUrl('https://scrypted.local:10443/'), 'https://scrypted.local:10443');
  assert.equal(normalizeScryptedUrl(''), null);
  assert.equal(normalizeScryptedUrl('not a url !!'), null);
});

test('validDeviceId and snapshotPath validate numeric Scrypted ids and build endpoint paths', () => {
  assert.equal(validDeviceId('12'), '12');
  assert.equal(validDeviceId(' 34 '), '34');
  assert.equal(validDeviceId(12), '12');
  assert.equal(validDeviceId('abc'), null);
  assert.equal(validDeviceId('12/evil'), null);
  assert.equal(validDeviceId(''), null);
  assert.equal(snapshotPath('2', '12'), '/endpoint/2/12/Camera');
});

test('parseLoginReply extracts bearer authorization and query token or returns error message', () => {
  assert.deepEqual(
    parseLoginReply({
      authorization: 'Bearer abc#def',
      queryToken: { scryptedToken: 'tok123' }
    }),
    { authorization: 'Bearer abc#def', queryToken: 'tok123' }
  );
  assert.equal(parseLoginReply({ error: 'Invalid password' }), 'Invalid password');
  assert.equal(parseLoginReply({}), 'Scrypted did not return a token');
  assert.equal(parseLoginReply(null), 'Scrypted sent an unreadable reply');
});

test('probeBatches generates sequential candidate ids in batches', () => {
  const batches = probeBatches(10, 4);
  assert.deepEqual(batches, [
    ['1', '2', '3', '4'],
    ['5', '6', '7', '8'],
    ['9', '10']
  ]);
});

test('getScryptedConfig, setScryptedConfig, rememberMediaCoreId, and clearScryptedConfig round-trip cleanly', () => {
  const db = makeTestDb();
  assert.equal(getScryptedConfig(db), null);

  setScryptedConfig(db, {
    url: 'http://192.0.2.10:11080',
    username: 'demo',
    password: 'secret-token'
  });
  assert.deepEqual(getScryptedConfig(db), {
    url: 'http://192.0.2.10:11080',
    username: 'demo',
    password: 'secret-token'
  });

  rememberMediaCoreId(db, '2');
  assert.deepEqual(getScryptedConfig(db), {
    url: 'http://192.0.2.10:11080',
    username: 'demo',
    password: 'secret-token',
    mediaCoreId: '2'
  });

  clearScryptedConfig(db);
  assert.equal(getScryptedConfig(db), null);
});

test('fetchSnapshot discovers MediaCore, retries once on 401 token expiry, re-probes on 404, and rejects non-images', async () => {
  forgetSession();
  forgetMediaCoreId();

  let loginCount = 0;
  let validToken = 'Bearer tok-1';
  let activeMediaCore = '3';
  let forceNonImage = false;
  let rejectAllLogins = false;
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  const srv = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/login') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        loginCount++;
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (rejectAllLogins || body.password !== 'good-pass') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid credentials' }));
          return;
        }
        validToken = `Bearer tok-${loginCount}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ authorization: validToken, queryToken: { scryptedToken: `q-${loginCount}` } }));
      });
      return;
    }

    if (req.headers.authorization !== validToken) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    if (req.url === `/endpoint/${activeMediaCore}/12/Camera`) {
      if (forceNonImage) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>offline</html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(jpegBytes);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const cfg = { url: baseUrl, username: 'demo', password: 'good-pass' };

  try {
    // 1. Probes MediaCore automatically (no mediaCoreId configured) and returns image directly
    let remembered = '';
    const first = await fetchSnapshot(cfg, '12', (id) => {
      remembered = id;
    }, { probeMax: 8 });
    assert.equal(first.ok, true);
    assert.equal(first.type, 'image/jpeg');
    assert.deepEqual(Buffer.from(first.body), jpegBytes);
    assert.equal(remembered, '3');
    assert.equal(loginCount, 1);
    assert.equal(currentSession()?.authorization, 'Bearer tok-1');

    // 2. Cached session + cached MediaCore reuses login without logging in again
    const second = await fetchSnapshot({ ...cfg, mediaCoreId: '3' }, '12');
    assert.equal(second.ok, true);
    assert.equal(loginCount, 1);

    // 3. Simulated Scrypted restart rotates token -> 401 triggers exactly one fresh login retry
    validToken = 'Bearer rotated-by-restart';
    const afterRestart = await fetchSnapshot({ ...cfg, mediaCoreId: '3' }, '12');
    assert.equal(afterRestart.ok, true);
    assert.equal(loginCount, 2);

    // 4. Simulated MediaCore renumbering -> 404 re-probes and discovers new id '5'
    activeMediaCore = '5';
    let renumbered = '';
    const afterRenumber = await fetchSnapshot({ ...cfg, mediaCoreId: '3' }, '12', (id) => {
      renumbered = id;
    }, { probeMax: 8 });
    assert.equal(afterRenumber.ok, true);
    assert.equal(renumbered, '5');

    // 5. Non-image 200 body is refused
    forceNonImage = true;
    const htmlReply = await fetchSnapshot({ ...cfg, mediaCoreId: '5' }, '12');
    assert.equal(htmlReply.ok, false);
    assert.match(htmlReply.error, /without an image/);
    forceNonImage = false;

    // 6. testScrypted reports null on success and readable error on bad password
    assert.equal(await testScrypted(cfg), null);
    assert.equal(await testScrypted({ ...cfg, password: 'wrong' }), 'Invalid credentials');

    // 7. Unknown device id returns clean error
    forgetMediaCoreId();
    const missing = await fetchSnapshot(cfg, '999', undefined, { probeMax: 6 });
    assert.equal(missing.ok, false);
    assert.match(missing.error, /device 999/);
  } finally {
    forgetSession();
    forgetMediaCoreId();
    srv.closeAllConnections?.();
    await new Promise((resolve) => srv.close(resolve));
  }
});
