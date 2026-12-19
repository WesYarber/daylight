import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import {
  canGoLive,
  RelaySignalingSession,
  RTC_INTERFACE,
  startLiveSession,
  withQuietConsole
} from '../server/scryptedRtc.js';
import {
  attachCameraLiveWebSocket,
  liveCameraId,
  parseMessage,
  SocketTransport
} from '../server/rtcWs.js';

test('RelaySignalingSession exposes prototype methods and forwards signaling calls and ICE', async () => {
  const calls = [];
  const transport = {
    async request(method, args) {
      calls.push({ method, args });
      if (method === 'getOptions') return { requiresOffer: false };
      if (method === 'createLocalDescription') return { type: 'offer', sdp: 'v=0' };
      return null;
    },
    notify() {}
  };
  const session = new RelaySignalingSession(transport);
  assert.equal(typeof Object.getPrototypeOf(session).getOptions, 'function');
  assert.equal(await session.offerIceCandidate({ candidate: 'early' }), false);

  const opts = await session.getOptions();
  assert.deepEqual(opts, { requiresOffer: false });

  const receivedIce = [];
  const desc = await session.createLocalDescription('offer', { audio: { direction: 'sendrecv' } }, async (c) => {
    receivedIce.push(c);
  });
  assert.deepEqual(desc, { type: 'offer', sdp: 'v=0' });
  assert.equal(await session.offerIceCandidate({ candidate: 'cand-1' }), true);
  assert.deepEqual(receivedIce, [{ candidate: 'cand-1' }]);

  await session.setRemoteDescription({ type: 'answer', sdp: 'v=0' }, {});
  await session.addIceCandidate({ candidate: 'remote-1' });
  assert.deepEqual(
    calls.map((c) => c.method),
    ['getOptions', 'createLocalDescription', 'setRemoteDescription', 'addIceCandidate']
  );
  assert.equal(calls[1].args[2], true);
});

test('withQuietConsole mutes overlapping concurrent calls and restores original console.log when all exit', async () => {
  const originalLog = console.log;
  const logged = [];
  console.log = (...args) => logged.push(args.join(' '));
  const sentinelLog = console.log;

  try {
    let releaseFirst;
    let releaseSecond;
    const p1 = withQuietConsole(async () => {
      console.log('secret-1');
      await new Promise((r) => {
        releaseFirst = r;
      });
    });
    const p2 = withQuietConsole(async () => {
      console.log('secret-2');
      await new Promise((r) => {
        releaseSecond = r;
      });
    });

    // Release first BEFORE second — second's exit must still restore sentinelLog, not the no-op!
    releaseFirst();
    await p1;
    console.log('still-muted-while-p2-runs');
    releaseSecond();
    await p2;

    assert.equal(console.log, sentinelLog);
    console.log('visible-after');
    assert.deepEqual(logged, ['visible-after']);
  } finally {
    console.log = originalLog;
  }
});

test('canGoLive and startLiveSession validate device capabilities and tear down mgmt before disconnect', async () => {
  assert.equal(canGoLive([RTC_INTERFACE, 'Camera']), true);
  assert.equal(canGoLive(['Camera']), false);
  assert.equal(canGoLive(null), false);

  const dummyTransport = { request: async () => null, notify() {} };
  const cfg = { url: 'http://192.0.2.10:11080', username: 'demo', password: 'pw' };

  // Connect failure
  const failedConnect = await startLiveSession(cfg, '12', dummyTransport, async () => {
    throw new Error('ECONNREFUSED');
  });
  assert.equal(failedConnect.ok, false);
  assert.match(failedConnect.error, /ECONNREFUSED/);

  // Missing device
  let disconnectedMissing = false;
  const missingDev = await startLiveSession(cfg, '99', dummyTransport, async () => ({
    systemManager: { getDeviceById: () => undefined },
    disconnect() {
      disconnectedMissing = true;
    }
  }));
  assert.equal(missingDev.ok, false);
  assert.equal(disconnectedMissing, true);

  // Device without RTCSignalingChannel
  let disconnectedNoRtc = false;
  const noRtc = await startLiveSession(cfg, '12', dummyTransport, async () => ({
    systemManager: { getDeviceById: () => ({ name: 'Porch', interfaces: ['Camera'] }) },
    disconnect() {
      disconnectedNoRtc = true;
    }
  }));
  assert.equal(noRtc.ok, false);
  assert.match(noRtc.error, /no signaling channel/);
  assert.equal(disconnectedNoRtc, true);

  // Happy path + ordered close (mgmt.close before client.disconnect, idempotent)
  const order = [];
  const okRes = await startLiveSession(cfg, '12', dummyTransport, async () => ({
    systemManager: {
      getDeviceById: () => ({
        name: 'Front Door',
        interfaces: [RTC_INTERFACE],
        async startRTCSignalingSession() {
          return {
            async close() {
              order.push('mgmt.close');
            }
          };
        }
      })
    },
    disconnect() {
      order.push('client.disconnect');
    }
  }));
  assert.equal(okRes.ok, true);
  await okRes.live.close();
  await okRes.live.close();
  assert.deepEqual(order, ['mgmt.close', 'client.disconnect']);
});

test('SocketTransport correlates calls/results, handles timeouts, and rejects pending calls on fail()', async () => {
  const sent = [];
  const fakeSocket = {
    send(data) {
      sent.push(JSON.parse(data));
    },
    close() {}
  };
  const transport = new SocketTransport(fakeSocket, 60);

  const p1 = transport.request('getOptions', []);
  assert.equal(transport.outstanding, 1);
  assert.deepEqual(sent[0], { t: 'call', id: 1, method: 'getOptions', args: [] });
  assert.equal(transport.settle(1, { requiresOffer: false }), true);
  assert.equal(transport.settle(999, null), false);
  assert.deepEqual(await p1, { requiresOffer: false });

  // Timeout path
  await assert.rejects(() => transport.request('createLocalDescription', ['offer']), /did not answer/);

  // Fail path rejects outstanding and subsequent requests
  const p2 = transport.request('setRemoteDescription', [{}]);
  transport.fail('socket closed');
  await assert.rejects(() => p2, /socket closed/);
  await assert.rejects(() => transport.request('getOptions', []), /viewer went away/);
});

test('parseMessage and liveCameraId validate wire frames and upgrade paths', () => {
  assert.deepEqual(parseMessage('{"t":"result","id":2,"value":{"ok":true}}'), {
    t: 'result',
    id: 2,
    value: { ok: true },
    error: undefined
  });
  assert.deepEqual(parseMessage('{"t":"ice","candidate":null}'), { t: 'ice', candidate: null });
  assert.deepEqual(parseMessage('{"t":"bye"}'), { t: 'bye' });
  assert.match(parseMessage('not json'), /not JSON/);
  assert.match(parseMessage('{"t":"result","id":"1"}'), /integer id/);
  assert.match(parseMessage('{"t":"ice"}'), /needs a candidate/);
  assert.match(parseMessage('{"t":"weird"}'), /unknown message/);

  assert.equal(liveCameraId('/api/cameras/9/live'), 9);
  assert.equal(liveCameraId('/api/cameras/12/live?x=1'), 12);
  assert.equal(liveCameraId('/api/cameras/0/live'), null);
  assert.equal(liveCameraId('/api/cameras/abc/live'), null);
  assert.equal(liveCameraId('/api/cameras/9/snapshot'), null);
});

test('attachCameraLiveWebSocket runs direct Scrypted signaling end-to-end and closes Ring session on bye/disconnect', async () => {
  const srv = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });

  const events = [];
  let sessionClosedCount = 0;

  attachCameraLiveWebSocket(srv, {
    getCameraById(id) {
      if (id === 9) return { id: 9, name: 'Front Door', scrypted_id: '12' };
      return null;
    },
    getScryptedConfig() {
      return { url: 'http://192.0.2.10:11080', username: 'demo', password: 'pw' };
    },
    async connect() {
      return {
        systemManager: {
          getDeviceById(devId) {
            assert.equal(devId, '12');
            return {
              name: 'Front Door',
              interfaces: [RTC_INTERFACE],
              async startRTCSignalingSession(session) {
                const opts = await session.getOptions();
                events.push(['getOptions', opts]);
                const offer = await session.createLocalDescription('offer', { audio: { direction: 'sendrecv' } }, async (c) => {
                  events.push(['ice', c]);
                });
                events.push(['offer', offer]);
                return {
                  async close() {
                    sessionClosedCount++;
                  }
                };
              }
            };
          }
        },
        disconnect() {
          events.push(['disconnect']);
        }
      };
    }
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();

  try {
    const received = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/cameras/9/live`);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        received.push(msg);
        if (msg.t === 'call' && msg.method === 'getOptions') {
          ws.send(JSON.stringify({ t: 'result', id: msg.id, value: { requiresOffer: false } }));
        } else if (msg.t === 'call' && msg.method === 'createLocalDescription') {
          ws.send(JSON.stringify({ t: 'result', id: msg.id, value: { type: 'offer', sdp: 'v=0' } }));
        } else if (msg.t === 'ready') {
          ws.send(JSON.stringify({ t: 'ice', candidate: { candidate: 'a=candidate:1' } }));
          setTimeout(() => {
            ws.send(JSON.stringify({ t: 'bye' }));
          }, 25);
        }
      });
      ws.on('close', () => resolve());
      ws.on('error', reject);
      setTimeout(() => reject(new Error('WS live test timed out')), 4000);
    });

    // Wait briefly for async close teardown
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(received.some((m) => m.t === 'ready' && m.camera === 9 && m.name === 'Front Door'));
    assert.ok(events.some((e) => e[0] === 'getOptions'));
    assert.ok(events.some((e) => e[0] === 'offer' && e[1].type === 'offer'));
    assert.ok(events.some((e) => e[0] === 'ice' && e[1]?.candidate === 'a=candidate:1'));
    assert.equal(sessionClosedCount, 1);
    assert.ok(events.some((e) => e[0] === 'disconnect'));
  } finally {
    srv.closeAllConnections?.();
    await new Promise((resolve) => srv.close(resolve));
  }
});
