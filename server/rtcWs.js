// WebSocket wire protocol and upgrade handler for `/api/cameras/:id/live`.
//
// Speaks the browser protocol (`ready` / `call` / `result` / `ice` / `bye` / `error`)
// directly to `scryptedRtc.js` so Daylight needs no external hub.

import { WebSocketServer } from 'ws';
import { validDeviceId } from './scrypted.js';
import { startLiveSession } from './scryptedRtc.js';

export const CALL_TIMEOUT_MS = 20000;

export class SocketTransport {
  constructor(socket, timeoutMs = CALL_TIMEOUT_MS) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.dead = false;
  }

  request(method, args) {
    if (this.dead) return Promise.reject(new Error('the viewer went away'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`the viewer did not answer ${method} in time`));
      }, this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      this.send({ t: 'call', id, method, args });
    });
  }

  notify(event, data) {
    this.send({ t: event, ...(data && typeof data === 'object' ? data : {}) });
  }

  send(msg) {
    if (this.dead) return;
    try {
      this.socket.send(JSON.stringify(msg));
    } catch {
      // Closed socket is handled by fail() on close
    }
  }

  settle(id, value, error) {
    const entry = this.pending.get(id);
    if (!entry) return false;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (error) entry.reject(new Error(error));
    else entry.resolve(value);
    return true;
  }

  fail(why) {
    this.dead = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(why));
    }
    this.pending.clear();
  }

  get outstanding() {
    return this.pending.size;
  }
}

export function parseMessage(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw;
  if (typeof text !== 'string') return 'expected text';
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return 'not JSON';
  }
  if (!body || typeof body !== 'object') return 'not an object';
  if (body.t === 'result') {
    if (typeof body.id !== 'number' || !Number.isInteger(body.id)) {
      return 'result needs an integer id';
    }
    if (body.error !== undefined && typeof body.error !== 'string') {
      return 'bad error';
    }
    return { t: 'result', id: body.id, value: body.value, error: body.error };
  }
  if (body.t === 'ice') {
    // Preserve candidate: null (end-of-gathering signal)
    if (!('candidate' in body)) return 'ice needs a candidate';
    return { t: 'ice', candidate: body.candidate };
  }
  if (body.t === 'bye') return { t: 'bye' };
  return `unknown message ${String(body.t)}`;
}

export function liveCameraId(reqUrl) {
  if (!reqUrl || typeof reqUrl !== 'string') return null;
  const match = reqUrl.match(/^\/api\/cameras\/(\d+)\/live(?:$|\?)/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function rejectUpgrade(socket, statusCode, statusText) {
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
    );
  } catch {
    // ignore write error on closing socket
  }
  socket.destroy();
}

/**
 * Attaches the direct Scrypted WebRTC live WebSocket server on `/api/cameras/:id/live`.
 */
export function attachCameraLiveWebSocket(server, opts) {
  const {
    getCameraById,
    getScryptedConfig,
    startSession = startLiveSession,
    connect,
    callTimeoutMs = CALL_TIMEOUT_MS,
    fallbackUpgrade,
    authorizeUpgrade
  } = opts;

  const wss = new WebSocketServer({ noServer: true });

  const handleLiveConnection = async (ws, camera, deviceId) => {
    const transport = new SocketTransport(ws, callTimeoutMs);
    let closed = false;
    let live = null;
    const earlyIce = [];

    const teardown = () => {
      if (closed) return;
      closed = true;
      transport.fail('the viewer went away');
      const activeLive = live;
      live = null;
      if (activeLive) {
        activeLive.close().catch(() => undefined);
      }
      try {
        ws.close();
      } catch {
        // ignore
      }
    };

    ws.on('message', (data) => {
      if (closed) return;
      const msg = parseMessage(data);
      if (typeof msg === 'string') return;
      if (msg.t === 'result') {
        transport.settle(msg.id, msg.value, msg.error);
      } else if (msg.t === 'ice') {
        if (live) {
          live.session.offerIceCandidate(msg.candidate).catch(() => undefined);
        } else {
          earlyIce.push(msg.candidate);
        }
      } else if (msg.t === 'bye') {
        teardown();
      }
    });

    ws.on('close', teardown);
    ws.on('error', teardown);

    const cfg = getScryptedConfig();
    if (!cfg) {
      transport.send({ t: 'error', message: 'Scrypted is not configured on this server' });
      teardown();
      return;
    }

    const result = connect
      ? await startSession(cfg, deviceId, transport, connect)
      : await startSession(cfg, deviceId, transport);

    if (closed) {
      if (result.ok) {
        await result.live.close().catch(() => undefined);
      }
      return;
    }

    if (!result.ok) {
      transport.send({ t: 'error', message: result.error });
      teardown();
      return;
    }

    live = result.live;
    transport.send({ t: 'ready', camera: camera.id, name: camera.name });

    while (earlyIce.length > 0 && !closed && live) {
      const cand = earlyIce.shift();
      live.session.offerIceCandidate(cand).catch(() => undefined);
    }
  };

  server.on('upgrade', (req, socket, head) => {
    if (authorizeUpgrade && !authorizeUpgrade(req)) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }
    const cameraId = liveCameraId(req.url || '');
    if (cameraId === null) {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }

    const camera = getCameraById(cameraId);
    if (!camera) {
      rejectUpgrade(socket, 404, 'Camera Not Found');
      return;
    }

    const deviceId = validDeviceId(camera.scrypted_id || '');
    if (deviceId) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        handleLiveConnection(ws, camera, deviceId);
      });
      return;
    }

    if (fallbackUpgrade && camera.webrtc_ws_url) {
      fallbackUpgrade(req, socket, head, camera);
      return;
    }

    rejectUpgrade(socket, 404, 'Camera Live View Not Configured');
  });

  return wss;
}
