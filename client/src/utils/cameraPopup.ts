import type { CameraFeed, DoorbellEventPayload, SettingsMap } from '../types';

export type CameraPopupKind = 'ring' | 'live' | 'motion';
export type CameraPopupIcon = 'bell' | 'video' | 'motion';

export interface CameraPopupHeaderMeta {
  mode: CameraPopupKind;
  badgeLabel: string;
  icon: CameraPopupIcon;
  animateBell: boolean;
}

export interface BrowserLocationLike {
  protocol: string;
  host: string;
  hostname: string;
}

/**
 * Resolves the header icon, badge label, and bell animation state for the
 * camera pop-up overlay. Only an actual doorbell ring (`kind === 'ring'`)
 * displays the animated ringing bell; manual Today-screen live views and
 * motion alerts use calm camera/activity indicators instead.
 */
export function getCameraPopupHeaderMeta(kind?: string): CameraPopupHeaderMeta {
  if (kind === 'ring') {
    return {
      mode: 'ring',
      badgeLabel: 'Doorbell Ring',
      icon: 'bell',
      animateBell: true
    };
  }
  if (kind === 'live') {
    return {
      mode: 'live',
      badgeLabel: 'Live View',
      icon: 'video',
      animateBell: false
    };
  }
  return {
    mode: 'motion',
    badgeLabel: 'Motion',
    icon: 'motion',
    animateBell: false
  };
}

/**
 * Returns true when a camera supports live Scrypted WebRTC streaming — either
 * directly via its Scrypted device ID or via a custom WebRTC WebSocket URL.
 */
export function isScryptedLiveCamera(
  camera: Pick<CameraFeed, 'scrypted_id' | 'webrtc_ws_url'>
): boolean {
  return Boolean(camera.scrypted_id?.trim() || camera.webrtc_ws_url?.trim());
}

/**
 * Routes Ring Scrypted WebRTC signaling through this server's same-origin
 * WebSocket handler (`/api/cameras/:id/live`) so live video works identically
 * whether the display connects via a local hostname, LAN IP, or HTTPS reverse proxy.
 */
export function resolveCameraLiveWsUrl(
  camera: Pick<CameraFeed, 'id' | 'scrypted_id' | 'webrtc_ws_url'>,
  loc: BrowserLocationLike | null = typeof window !== 'undefined' ? window.location : null
): string {
  const scryptedId = camera.scrypted_id?.trim() || '';
  const configured = camera.webrtc_ws_url?.trim() || '';
  if (!scryptedId && !configured) return '';
  if (loc && loc.host) {
    const wsProto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${loc.host}/api/cameras/${camera.id}/live`;
  }
  return configured || `/api/cameras/${camera.id}/live`;
}

/**
 * Adapts single-label LAN camera stream hostnames (e.g. `home-server` or `*.local`)
 * when the browser opened the app via another reachable hostname or LAN IP.
 */
export function resolveCameraStreamUrl(
  streamUrl?: string,
  loc: BrowserLocationLike | null = typeof window !== 'undefined' ? window.location : null
): string {
  const raw = streamUrl?.trim() || '';
  if (!raw || !loc?.hostname) return raw;
  try {
    const parsed = new URL(raw);
    const h = parsed.hostname.toLowerCase();
    const isLocalAlias = !h.includes('.') && h !== 'localhost';
    if (isLocalAlias && h !== loc.hostname.toLowerCase()) {
      parsed.hostname = loc.hostname;
      return parsed.toString();
    }
    return raw;
  } catch {
    return raw;
  }
}

/**
 * Decides whether an incoming SSE doorbell/motion event should trigger a live
 * camera pop-up (always works from any tab and wakes the screensaver).
 */
export function shouldAcceptDoorbellEvent(
  data: Partial<DoorbellEventPayload> | null | undefined,
  settings: Partial<SettingsMap>
): boolean {
  if (!data?.camera) return false;
  if (data.test) return true;
  if (data.kind === 'motion') {
    return settings.doorbellMotionPopupEnabled === 'true';
  }
  return settings.doorbellPopupEnabled !== 'false';
}
