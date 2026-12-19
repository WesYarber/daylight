import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {
  attachCameraWebSocketProxy,
  buildWebSocketUpgradeRequest,
  matchCameraLivePath,
  parseWebSocketTarget
} from '../server/wsProxy.js';

test('parseWebSocketTarget validates ws/wss URLs and resolves default/explicit ports', () => {
  assert.deepEqual(parseWebSocketTarget('ws://home-server:8420/api/cameras/1/live?foo=1'), {
    protocol: 'ws:',
    isTls: false,
    host: 'home-server',
    port: 8420,
    path: '/api/cameras/1/live?foo=1',
    hostHeader: 'home-server:8420'
  });

  assert.deepEqual(parseWebSocketTarget('wss://cam.example.com/live'), {
    protocol: 'wss:',
    isTls: true,
    host: 'cam.example.com',
    port: 443,
    path: '/live',
    hostHeader: 'cam.example.com'
  });

  assert.equal(parseWebSocketTarget('http://home-server:8420/api/cameras/1/live'), null);
  assert.equal(parseWebSocketTarget('not-a-url'), null);
  assert.equal(parseWebSocketTarget(''), null);
});

test('matchCameraLivePath extracts numeric camera IDs only for /api/cameras/:id/live', () => {
  assert.equal(matchCameraLivePath('/api/cameras/9/live'), 9);
  assert.equal(matchCameraLivePath('/api/cameras/12/live?token=abc'), 12);
  assert.equal(matchCameraLivePath('/api/cameras/abc/live'), null);
  assert.equal(matchCameraLivePath('/api/cameras/9/snapshot'), null);
  assert.equal(matchCameraLivePath('/api/hub-events'), null);
});

test('buildWebSocketUpgradeRequest constructs RFC 6455 upgrade headers cleanly', () => {
  const target = parseWebSocketTarget('ws://home-server:8420/api/cameras/1/live');
  const reqStr = buildWebSocketUpgradeRequest(target, {
    'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    'sec-websocket-protocol': 'scrypted'
  });
  assert.match(reqStr, /^GET \/api\/cameras\/1\/live HTTP\/1\.1\r\n/);
  assert.match(reqStr, /Host: home-server:8420\r\n/);
  assert.match(reqStr, /Upgrade: websocket\r\n/);
  assert.match(reqStr, /Connection: Upgrade\r\n/);
  assert.match(reqStr, /Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n/);
  assert.match(reqStr, /Sec-WebSocket-Version: 13\r\n/);
  assert.match(reqStr, /Sec-WebSocket-Protocol: scrypted\r\n/);
  assert.ok(reqStr.endsWith('\r\n\r\n'));
});

test('attachCameraWebSocketProxy tunnels WebSocket upgrades end-to-end and rejects unknown cameras', async () => {
  // Mock upstream WebSocket server
  const upstreamServer = http.createServer();
  let seenUpstreamPath = '';
  const upstreamSockets = new Set();
  upstreamServer.on('upgrade', (req, socket) => {
    seenUpstreamPath = req.url || '';
    upstreamSockets.add(socket);
    socket.on('close', () => upstreamSockets.delete(socket));
    socket.on('error', () => {});
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: fake\r\n\r\n'
    );
    socket.on('data', (chunk) => {
      socket.write(Buffer.concat([Buffer.from('echo:'), chunk]));
    });
  });
  await new Promise((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstreamServer.address().port;

  // Proxy server
  const proxyServer = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  attachCameraWebSocketProxy(proxyServer, (id) => {
    if (id === 9) {
      return { id: 9, webrtc_ws_url: `ws://127.0.0.1:${upstreamPort}/api/cameras/1/live` };
    }
    return null;
  });
  await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyPort = proxyServer.address().port;

  try {
    // 1. Valid camera ID tunnels upgrade and bidirectional payload
    const tunneled = await new Promise((resolve, reject) => {
      const sock = net.connect(proxyPort, '127.0.0.1');
      let buf = '';
      let sentPayload = false;
      sock.once('connect', () => {
        sock.write(
          'GET /api/cameras/9/live HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: abc123==\r\nSec-WebSocket-Version: 13\r\n\r\n'
        );
      });
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (!sentPayload && buf.includes('101 Switching Protocols')) {
          sentPayload = true;
          sock.write('ping-frame');
        } else if (buf.includes('echo:ping-frame')) {
          sock.destroy();
          resolve(buf);
        }
      });
      sock.once('error', reject);
      setTimeout(() => {
        sock.destroy();
        reject(new Error('Tunnel timed out'));
      }, 4000);
    });
    assert.match(tunneled, /101 Switching Protocols/);
    assert.match(tunneled, /echo:ping-frame/);
    assert.equal(seenUpstreamPath, '/api/cameras/1/live');

    // 2. Missing camera ID gets HTTP 404
    const notFound = await new Promise((resolve, reject) => {
      const sock = net.connect(proxyPort, '127.0.0.1');
      let buf = '';
      sock.once('connect', () => {
        sock.write(
          'GET /api/cameras/999/live HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: abc123==\r\nSec-WebSocket-Version: 13\r\n\r\n'
        );
      });
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
      });
      sock.once('close', () => resolve(buf));
      sock.once('error', reject);
    });
    assert.match(notFound, /^HTTP\/1\.1 404/);
  } finally {
    for (const s of upstreamSockets) s.destroy();
    proxyServer.closeAllConnections?.();
    upstreamServer.closeAllConnections?.();
    await new Promise((resolve) => proxyServer.close(resolve));
    await new Promise((resolve) => upstreamServer.close(resolve));
  }
});
