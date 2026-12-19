// Live Home Assistant state stream.
//
// Presence otherwise re-checks once a minute. For "a door just opened, light the
// screens", a minute is too slow, so this keeps one websocket open to HA and
// hands every state change to a callback the moment HA sees it. It reconnects
// with backoff and can be restarted when the HA URL or token changes.

export function haWebsocketUrl(httpUrl) {
  return `${String(httpUrl).replace(/^http/i, 'ws').replace(/\/+$/, '')}/api/websocket`;
}

export function createHaEventStream({
  getConfig,
  onStateChanged,
  WebSocketImpl = globalThis.WebSocket,
  log = () => undefined
}) {
  let ws = null;
  let stopped = true;
  let retryMs = 2000;
  let retryTimer = null;
  let connected = false;
  let lastError = null;

  function scheduleReconnect() {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 60000);
  }

  function connect() {
    if (stopped) return;
    const cfg = getConfig();
    if (!cfg || !WebSocketImpl) return; // not configured: wait for restart()
    let socket;
    try {
      socket = new WebSocketImpl(haWebsocketUrl(cfg.url));
    } catch (err) {
      lastError = err.message;
      scheduleReconnect();
      return;
    }
    ws = socket;
    socket.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch {
        return;
      }
      if (msg.type === 'auth_required') {
        socket.send(JSON.stringify({ type: 'auth', access_token: cfg.token }));
      } else if (msg.type === 'auth_ok') {
        connected = true;
        lastError = null;
        retryMs = 2000;
        socket.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'state_changed' }));
        log('connected');
      } else if (msg.type === 'auth_invalid') {
        lastError = 'Home Assistant rejected the access token';
        socket.close();
      } else if (msg.type === 'event' && msg.event && msg.event.data) {
        const d = msg.event.data;
        try {
          onStateChanged({
            entity_id: d.entity_id,
            old_state: d.old_state ? d.old_state.state : null,
            new_state: d.new_state ? d.new_state.state : null,
            name: (d.new_state && d.new_state.attributes && d.new_state.attributes.friendly_name) || d.entity_id
          });
        } catch (err) {
          log(`handler error: ${err.message}`);
        }
      }
    };
    socket.onerror = () => {
      lastError = lastError || 'Could not reach Home Assistant';
    };
    socket.onclose = () => {
      // A socket replaced by restart() closes late; it must not touch the new one.
      if (ws !== socket) return;
      ws = null;
      connected = false;
      scheduleReconnect();
    };
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      if (ws) ws.close();
      ws = null;
      connected = false;
    },
    restart() {
      if (stopped) return; // never started (tests, DAYLIGHT_NO_LISTEN): stay off
      this.stop();
      retryMs = 2000;
      this.start();
    },
    status() {
      return { connected, error: lastError };
    }
  };
}
