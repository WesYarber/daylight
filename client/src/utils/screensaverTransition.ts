import type { PhotoItem, SettingsMap } from '../types';

export const SCREENSAVER_FADE_MS = 1200;
export const SWIPE_MIN_DISTANCE_PX = 48;

export interface ScreensaverCrossfadeState {
  currentIndex: number;
  basePhoto: PhotoItem | null;
  incomingPhoto: PhotoItem | null;
  incomingVisible: boolean;
}

export type ScreensaverKeyAction = 'next' | 'prev' | 'wake' | null;

export function isScreensaverArtOnly(settings: Partial<SettingsMap>): boolean {
  return settings.screensaverShowClock === 'false';
}

export function getSteppedPhotoIndex(currentIndex: number, total: number, delta: number): number {
  if (total <= 1) return 0;
  return (((currentIndex + delta) % total) + total) % total;
}

export function getNextPhotoIndex(currentIndex: number, total: number): number {
  return getSteppedPhotoIndex(currentIndex, total, 1);
}

export function getPrevPhotoIndex(currentIndex: number, total: number): number {
  return getSteppedPhotoIndex(currentIndex, total, -1);
}

/**
 * Classifies a touch gesture on the art screensaver.
 * Swipe left (dx <= -minDistance) moves forward (+1); swipe right (dx >= minDistance)
 * moves backward (-1). Requires horizontal dominance so vertical drags or taps return 0.
 */
export function classifyScreensaverSwipe(
  dx: number,
  dy: number,
  minDistance = SWIPE_MIN_DISTANCE_PX
): 1 | -1 | 0 {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < minDistance) return 0;
  if (absX <= absY * 1.2) return 0;
  return dx < 0 ? 1 : -1;
}

export function resolveScreensaverKeyAction(key: string): ScreensaverKeyAction {
  if (key === 'ArrowRight') return 'next';
  if (key === 'ArrowLeft') return 'prev';
  if (key === 'Escape' || key === ' ') return 'wake';
  return null;
}

export function createScreensaverState(photos: PhotoItem[]): ScreensaverCrossfadeState {
  if (!photos.length) {
    return {
      currentIndex: 0,
      basePhoto: null,
      incomingPhoto: null,
      incomingVisible: false
    };
  }
  return {
    currentIndex: 0,
    basePhoto: photos[0],
    incomingPhoto: null,
    incomingVisible: false
  };
}

export function beginCrossfade(
  state: ScreensaverCrossfadeState,
  nextPhoto: PhotoItem,
  nextIndex: number
): ScreensaverCrossfadeState {
  if (!state.basePhoto || state.basePhoto.id === nextPhoto.id) {
    return {
      currentIndex: nextIndex,
      basePhoto: nextPhoto,
      incomingPhoto: null,
      incomingVisible: false
    };
  }
  return {
    currentIndex: nextIndex,
    basePhoto: state.basePhoto,
    incomingPhoto: nextPhoto,
    incomingVisible: false
  };
}

export function revealCrossfade(state: ScreensaverCrossfadeState): ScreensaverCrossfadeState {
  if (!state.incomingPhoto) return state;
  return {
    ...state,
    incomingVisible: true
  };
}

export function completeCrossfade(state: ScreensaverCrossfadeState): ScreensaverCrossfadeState {
  if (!state.incomingPhoto) return state;
  return {
    currentIndex: state.currentIndex,
    basePhoto: state.incomingPhoto,
    incomingPhoto: null,
    incomingVisible: false
  };
}
