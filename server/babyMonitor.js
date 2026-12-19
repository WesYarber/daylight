// Baby Monitor online/offline state tracker with offline grace debounce.
//
// Watches the designated baby-monitor camera's Online status (pushed live from
// Scrypted with zero video overhead). When the camera plugs into power and joins
// the network, it immediately signals displays to pop up; when unplugged, it waits
// briefly (default 20s) before dismissing so a quick Wi-Fi hiccup doesn't close it.

export const DEFAULT_OFFLINE_GRACE_MS = 20_000;

export function createBabyMonitorTracker({
  offlineGraceMs = DEFAULT_OFFLINE_GRACE_MS,
  onChange
} = {}) {
  let cameraId = null;
  let online = false;
  let lastOnlineAt = null;
  let lastOfflineAt = null;
  let offlineTimer = null;

  function clearOfflineTimer() {
    if (offlineTimer) {
      clearTimeout(offlineTimer);
      offlineTimer = null;
    }
  }

  function emit(nextOnline, reason) {
    const changed = online !== nextOnline;
    online = nextOnline;
    const now = new Date().toISOString();
    if (nextOnline) lastOnlineAt = now;
    else lastOfflineAt = now;
    if (changed && typeof onChange === 'function') {
      onChange({ cameraId, online: nextOnline, reason, at: now });
    }
  }

  return {
    setCameraId(id) {
      const normalized = id ? Number(id) : null;
      if (normalized !== cameraId) {
        clearOfflineTimer();
        cameraId = normalized;
        online = false;
      }
    },
    getCameraId() {
      return cameraId;
    },
    /**
     * Called when Scrypted reports initial online state on connect or a live change.
     * `initial = true` sets state immediately without firing a false popup if already offline,
     * and fires online immediately if the camera is already plugged in.
     */
    reportOnline(camId, isOnline, { initial = false } = {}) {
      if (!cameraId || Number(camId) !== Number(cameraId)) return;
      const next = Boolean(isOnline);
      if (next) {
        clearOfflineTimer();
        emit(true, initial ? 'initial-online' : 'connected');
        return;
      }
      // Offline transition
      if (initial && !online) return;
      if (!online) return;
      if (offlineGraceMs <= 0) {
        emit(false, 'disconnected');
        return;
      }
      if (!offlineTimer) {
        offlineTimer = setTimeout(() => {
          offlineTimer = null;
          emit(false, 'disconnected');
        }, offlineGraceMs);
        if (typeof offlineTimer.unref === 'function') offlineTimer.unref();
      }
    },
    status() {
      return {
        cameraId,
        online,
        pendingOffline: Boolean(offlineTimer),
        lastOnlineAt,
        lastOfflineAt
      };
    },
    stop() {
      clearOfflineTimer();
    }
  };
}
