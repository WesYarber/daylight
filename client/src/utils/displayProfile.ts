import type { DisplayProfile, PhotoItem, SettingsMap, TabId } from '../types';
import { isScreensaverArtOnly } from './screensaverTransition';

export const DEVICE_ID_KEY = 'daylightDeviceId';

export interface ResolvedDisplay {
  homeTab: TabId;
  /** screensaver: sleep after idle; stay: never sleep; return-home: never sleep but jump back to homeTab after idle */
  idleMode: 'screensaver' | 'stay' | 'return-home';
  idleMinutes: number;
  screensaverSource: string;
  artOnly: boolean;
  awayBlackout: boolean;
  nightBlackout: boolean;
  nightStart: string;
  nightEnd: string;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function randomId(): string {
  // iOS 12 Safari has no crypto.randomUUID; getRandomValues is enough here.
  const bytes = new Uint8Array(9);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A display's identity. `?device=kitchen` in the URL pins it (handy for a Home
 * Screen bookmark that survives cleared storage); otherwise a random id is made
 * once and kept in localStorage.
 */
export function getOrCreateDeviceId(storage: StorageLike | null, search: string): string {
  const fromUrl = new URLSearchParams(search).get('device');
  const valid = (v: string | null): v is string => !!v && /^[A-Za-z0-9_-]{4,64}$/.test(v);
  if (valid(fromUrl)) {
    try {
      storage?.setItem(DEVICE_ID_KEY, fromUrl);
    } catch {
      // private mode
    }
    return fromUrl;
  }
  try {
    const saved = storage?.getItem(DEVICE_ID_KEY) ?? null;
    if (valid(saved)) return saved;
  } catch {
    // ignore
  }
  const id = `d-${randomId()}`;
  try {
    storage?.setItem(DEVICE_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}

export function suggestDeviceName(ua: string): string {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  return 'Display';
}

/**
 * Returns true when the current client looks like a handheld phone rather than
 * a wall tablet or desktop monitor. Used when a display's `uiMode` is `auto`.
 */
export function isPhoneClient(ua: string, viewportWidth: number): boolean {
  const isPhoneUa =
    /iPhone|iPod/i.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
  if (isPhoneUa && viewportWidth < 920) return true;
  return viewportWidth > 0 && viewportWidth < 640;
}

export function resolveDisplay(settings: Partial<SettingsMap>, profile: DisplayProfile | null | undefined): ResolvedDisplay {
  const p = profile || {};
  const householdIdle = Number(settings.screensaverIdleMinutes || 0);
  let idleMode: ResolvedDisplay['idleMode'];
  let idleMinutes: number;
  switch (p.idleBehavior) {
    case 'screensaver':
      idleMode = 'screensaver';
      idleMinutes = Number(p.idleMinutes) || householdIdle || 5;
      break;
    case 'stay':
      idleMode = 'stay';
      idleMinutes = 0;
      break;
    case 'return-home':
      idleMode = 'return-home';
      idleMinutes = Number(p.idleMinutes) || householdIdle || 5;
      break;
    default:
      idleMode = householdIdle > 0 ? 'screensaver' : 'stay';
      idleMinutes = householdIdle;
  }
  const source =
    p.screensaverSource && p.screensaverSource !== 'household'
      ? p.screensaverSource
      : settings.screensaverSource || 'selected';
  const artOnly =
    p.overlay === 'hide' ? true : p.overlay === 'show' ? false : isScreensaverArtOnly(settings);
  return {
    homeTab: p.homeTab || 'calendar',
    idleMode,
    idleMinutes,
    screensaverSource: source,
    artOnly,
    awayBlackout: Boolean(p.awayBlackout),
    nightBlackout: Boolean(p.nightBlackout),
    nightStart: p.nightStart || '23:00',
    nightEnd: p.nightEnd || '06:00'
  };
}

/**
 * Picks the slideshow for a screensaver source:
 *   selected   - photos individually ticked "In Screensaver" (the original behaviour)
 *   art        - the bundled art collection
 *   photos     - uploaded photos only
 *   all        - everything
 *   album:<id> - one album
 * An empty pick (an emptied album, say) falls back to `selected`, then to
 * everything, so a screensaver never shows a blank gradient by surprise.
 */
export function selectScreensaverPhotos(photos: PhotoItem[], source: string): PhotoItem[] {
  const pick = (src: string): PhotoItem[] => {
    if (src === 'all') return photos;
    if (src === 'art') return photos.filter((p) => p.category === 'art');
    if (src === 'photos') return photos.filter((p) => p.category !== 'art');
    const m = /^album:(\d+)$/.exec(src);
    if (m) {
      const id = Number(m[1]);
      return photos.filter((p) => (p.album_ids || []).includes(id));
    }
    return photos.filter((p) => p.in_screensaver);
  };
  const first = pick(source);
  if (first.length) return first;
  const selected = pick('selected');
  return selected.length ? selected : photos;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** True if `now` falls in [start, end), where the window may wrap past midnight. */
export function isWithinWindow(now: Date, start: string, end: string): boolean {
  const n = now.getHours() * 60 + now.getMinutes();
  const s = minutesOf(start);
  const e = minutesOf(end);
  if (s === e) return false;
  return s < e ? n >= s && n < e : n >= s || n < e;
}

export function shouldBlackout(opts: {
  display: ResolvedDisplay;
  houseAway: boolean;
  now: Date;
  wokenUntil: number;
}): 'away' | 'night' | null {
  if (opts.now.getTime() < opts.wokenUntil) return null;
  if (opts.display.awayBlackout && opts.houseAway) return 'away';
  if (
    opts.display.nightBlackout &&
    isWithinWindow(opts.now, opts.display.nightStart, opts.display.nightEnd)
  ) {
    return 'night';
  }
  return null;
}

export const SCREENSAVER_SOURCE_LABELS: Record<string, string> = {
  household: 'Household default',
  selected: 'Hand-picked photos & art',
  art: 'Art collection',
  photos: 'Uploaded photos only',
  all: 'Everything'
};
