import net from 'node:net';
import tls from 'node:tls';

export function parseWebSocketTarget(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return null;
  }
  const isTls = parsed.protocol === 'wss:';
  const port = parsed.port ? Number(parsed.port) : isTls ? 443 : 80;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return null;
  }
  const path = `${parsed.pathname || '/'}${parsed.search || ''}`;
  const defaultPort = isTls ? 443 : 80;
  const hostHeader = port === defaultPort ? parsed.hostname : `${parsed.hostname}:${port}`;
  return {
    protocol: parsed.protocol,
    isTls,
    host: parsed.hostname,
    port,
    path,
    hostHeader
  };
}

export function buildWebSocketUpgradeRequest(target, headers = {}) {
  const lines = [
    `GET ${target.path} HTTP/1.1`,
    `Host: ${target.hostHeader}`,
    'Upgrade: websocket',
    'Connection: Upgrade'
  ];
  const forwardHeaders = [
    ['sec-websocket-key', 'Sec-WebSocket-Key'],
    ['sec-websocket-version', 'Sec-WebSocket-Version'],
    ['sec-websocket-protocol', 'Sec-WebSocket-Protocol'],
    ['sec-websocket-extensions', 'Sec-WebSocket-Extensions'],
    ['origin', 'Origin']
  ];
  let hasVersion = false;
  for (const [key, headerName] of forwardHeaders) {
    const val = headers[key];
    if (val === undefined || val === '') continue;
    if (key === 'sec-websocket-version') hasVersion = true;
    lines.push(`${headerName}: ${String(val).replace(/[\r\n]/g, '')}`);
  }
  if (!hasVersion) {
    lines.push('Sec-WebSocket-Version: 13');
  }
  return `${lines.join('\r\n')}\r\n\r\n`;
}

export function matchCameraLivePath(reqUrl) {
  if (!reqUrl || typeof reqUrl !== 'string') return null;
  const match = reqUrl.match(/^\/api\/cameras\/(\d+)\/live(?:$|\?)/);
  if (!match) return null;
  return Number(match[1]);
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

export function tunnelCameraUpgrade(req, clientSocket, head, camera) {
  const target = parseWebSocketTarget(camera?.webrtc_ws_url || '');
  if (!target) {
    rejectUpgrade(clientSocket, 404, 'Camera WebRTC Relay Not Configured');
    return;
  }

  const upstream = target.isTls
    ? tls.connect({ host: target.host, port: target.port, servername: target.host })
    : net.connect({ host: target.host, port: target.port });

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (!clientSocket.destroyed) clientSocket.destroy();
    if (!upstream.destroyed) upstream.destroy();
  };

  upstream.setTimeout(10000, () => {
    if (!closed && !clientSocket.destroyed) {
      rejectUpgrade(clientSocket, 504, 'Gateway Timeout');
    }
    cleanup();
  });

  const connectEvent = target.isTls ? 'secureConnect' : 'connect';
  upstream.once(connectEvent, () => {
    upstream.setTimeout(0);
    try {
      upstream.write(buildWebSocketUpgradeRequest(target, req.headers));
      if (head && head.length > 0) {
        upstream.write(head);
      }
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    } catch {
      cleanup();
    }
  });

  upstream.once('error', () => {
    if (!closed && !clientSocket.destroyed) {
      rejectUpgrade(clientSocket, 502, 'Bad Gateway');
    }
    cleanup();
  });

  upstream.once('close', cleanup);
  clientSocket.once('error', cleanup);
  clientSocket.once('close', cleanup);
}

/**
 * Attaches a zero-dependency same-origin WebSocket upgrade tunnel on
 * `/api/cameras/:id/live` so browsers on LAN IPs, hostnames, or HTTPS can
 * stream WebRTC signaling through this server without DNS or mixed-content issues.
 */
export function attachCameraWebSocketProxy(server, getCameraById) {
  server.on('upgrade', (req, clientSocket, head) => {
    const cameraId = matchCameraLivePath(req.url || '');
    if (cameraId === null) {
      rejectUpgrade(clientSocket, 404, 'Not Found');
      return;
    }

    const camera = getCameraById(cameraId);
    tunnelCameraUpgrade(req, clientSocket, head, camera);
  });
}
