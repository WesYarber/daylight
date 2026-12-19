// Direct Scrypted WebRTC signaling bridge for Ring live video.
//
// The server holds the Scrypted RPC connection (keeping Scrypted credentials
// server-side) and relays signaling method calls over WebSocket to the browser's
// RTCPeerConnection. Media flows directly between the browser and Ring's cloud,
// and nothing streams until someone opens a live view or receives an alert.

import { connectScryptedClient } from '@scrypted/client';

export const RTC_INTERFACE = 'RTCSignalingChannel';

/**
 * MUST be a class: Scrypted's RPC proxies objects by walking their prototype,
 * so a plain object literal arrives with no methods.
 */
export class RelaySignalingSession {
  constructor(transport) {
    this.transport = transport;
    this.sendIceCandidate = undefined;
  }

  async getOptions() {
    return await this.transport.request('getOptions', []);
  }

  async createLocalDescription(type, setup, sendIceCandidate) {
    this.sendIceCandidate = sendIceCandidate;
    return await this.transport.request('createLocalDescription', [
      type,
      setup,
      Boolean(sendIceCandidate)
    ]);
  }

  async setRemoteDescription(description, setup) {
    await this.transport.request('setRemoteDescription', [description, setup]);
  }

  async addIceCandidate(candidate) {
    await this.transport.request('addIceCandidate', [candidate]);
  }

  async offerIceCandidate(candidate) {
    if (!this.sendIceCandidate) return false;
    await this.sendIceCandidate(candidate);
    return true;
  }
}

// Depth-counted console.log mute so concurrent connectScryptedClient calls
// never print the bearer token into container logs or restore early.
let muteDepth = 0;
let savedConsoleLog = null;

export async function withQuietConsole(fn) {
  if (muteDepth === 0) {
    savedConsoleLog = console.log;
    console.log = () => {};
  }
  muteDepth++;
  try {
    return await fn();
  } finally {
    muteDepth--;
    if (muteDepth === 0 && savedConsoleLog !== null) {
      console.log = savedConsoleLog;
      savedConsoleLog = null;
    }
  }
}

export async function connectReal(cfg) {
  return await withQuietConsole(
    async () =>
      await connectScryptedClient({
        baseUrl: cfg.url,
        pluginId: '@scrypted/core',
        username: cfg.username,
        password: cfg.password
      })
  );
}

export function canGoLive(interfaces) {
  return Array.isArray(interfaces) && interfaces.indexOf(RTC_INTERFACE) >= 0;
}

function disconnect(client) {
  try {
    if (client && typeof client.disconnect === 'function') client.disconnect();
  } catch {
    // Already disconnected
  }
}

function errText(err) {
  const t = err instanceof Error ? err.message : String(err);
  return t || 'no reason given';
}

/**
 * Open a live WebRTC signaling session against one Scrypted device.
 * Caller MUST invoke `live.close()` when the viewer disconnects so Ring stops streaming.
 */
export async function startLiveSession(cfg, deviceId, transport, connect = connectReal) {
  let client;
  try {
    client = await connect(cfg);
  } catch (err) {
    return { ok: false, error: `could not reach Scrypted (${errText(err)})` };
  }

  const device = client?.systemManager?.getDeviceById(deviceId);
  if (!device) {
    disconnect(client);
    return { ok: false, error: `Scrypted has no device ${deviceId}` };
  }
  if (!canGoLive(device.interfaces) || typeof device.startRTCSignalingSession !== 'function') {
    disconnect(client);
    return {
      ok: false,
      error: `${device.name || 'that camera'} cannot do live video — it has no signaling channel`
    };
  }

  const session = new RelaySignalingSession(transport);
  let mgmt;
  try {
    mgmt = await device.startRTCSignalingSession(session);
  } catch (err) {
    disconnect(client);
    return { ok: false, error: `the camera refused the call (${errText(err)})` };
  }

  let closed = false;
  return {
    ok: true,
    live: {
      session,
      async close() {
        if (closed) return;
        closed = true;
        // Tear down the WebRTC session before dropping the RPC link so Ring stops streaming.
        if (mgmt && typeof mgmt.close === 'function') {
          await mgmt.close().catch(() => undefined);
        }
        disconnect(client);
      }
    }
  };
}
