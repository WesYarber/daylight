import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PhotoItem, SettingsMap, WeatherInfo } from '../types';
import { formatClock, formatHeaderDate } from '../utils/date';
import {
  beginCrossfade,
  classifyScreensaverSwipe,
  completeCrossfade,
  createScreensaverState,
  getSteppedPhotoIndex,
  isScreensaverArtOnly,
  resolveScreensaverKeyAction,
  revealCrossfade,
  SCREENSAVER_FADE_MS,
  type ScreensaverCrossfadeState
} from '../utils/screensaverTransition';
import { selectScreensaverPhotos } from '../utils/displayProfile';

interface SleepScreensaverProps {
  photos: PhotoItem[];
  weather: WeatherInfo | null;
  settings: SettingsMap;
  /** Slideshow source for this display; defaults to the household setting. */
  source?: string;
  /** Per-display overlay override; defaults to the household Art Only setting. */
  artOnly?: boolean;
  onWake: () => void;
}

interface TouchTracker {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
}

function preloadImage(url: string): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    const timeoutId = window.setTimeout(finish, 4000);
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = url;
  });
}

export const SleepScreensaver: React.FC<SleepScreensaverProps> = ({
  photos,
  weather,
  settings,
  source,
  artOnly: artOnlyProp,
  onWake
}) => {
  const effectiveSource = source || settings.screensaverSource || 'selected';
  const activePhotos = useMemo(
    () => selectScreensaverPhotos(photos, effectiveSource),
    [photos, effectiveSource]
  );
  const [fadeState, setFadeState] = useState<ScreensaverCrossfadeState>(() =>
    createScreensaverState(activePhotos)
  );
  const [now, setNow] = useState(() => new Date());
  const [slideshowResetKey, setSlideshowResetKey] = useState(0);

  const artOnly = artOnlyProp !== undefined ? artOnlyProp : isScreensaverArtOnly(settings);
  const showOverlay = !artOnly;

  const targetIndexRef = useRef(fadeState.currentIndex);
  const touchRef = useRef<TouchTracker | null>(null);
  const suppressClickUntilRef = useRef(0);

  const transitionTokenRef = useRef(0);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);

  const intervalSec = Math.max(5, Number(settings.screensaverIntervalSeconds || 15));

  const clearPendingTimers = useCallback(() => {
    if (raf1Ref.current !== null) {
      cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);

  // Re-initialize if the active screensaver photo list changes from empty/different set
  useEffect(() => {
    setFadeState((prev) => {
      if (activePhotos.length === 0) {
        targetIndexRef.current = 0;
        return createScreensaverState([]);
      }
      if (prev.basePhoto && activePhotos.some((p) => p.id === prev.basePhoto?.id)) {
        return prev;
      }
      targetIndexRef.current = 0;
      return createScreensaverState(activePhotos);
    });
  }, [activePhotos]);

  const stepPhoto = useCallback(
    (delta: 1 | -1, manual = false) => {
      if (activePhotos.length <= 1) return;
      const nextIdx = getSteppedPhotoIndex(targetIndexRef.current, activePhotos.length, delta);
      const nextPhoto = activePhotos[nextIdx];
      if (!nextPhoto) return;

      targetIndexRef.current = nextIdx;
      if (manual) {
        setSlideshowResetKey((k) => k + 1);
      }

      clearPendingTimers();
      const token = ++transitionTokenRef.current;

      preloadImage(nextPhoto.url).then(() => {
        if (transitionTokenRef.current !== token) return;
        setFadeState((prev) => beginCrossfade(completeCrossfade(prev), nextPhoto, nextIdx));

        // Wait two animation frames so the incoming layer paints at opacity 0 before fading to 1
        raf1Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = requestAnimationFrame(() => {
            if (transitionTokenRef.current !== token) return;
            setFadeState((prev) => revealCrossfade(prev));
            finishTimerRef.current = window.setTimeout(() => {
              if (transitionTokenRef.current !== token) return;
              setFadeState((prev) => completeCrossfade(prev));
            }, SCREENSAVER_FADE_MS + 60);
          });
        });
      });
    },
    [activePhotos, clearPendingTimers]
  );

  useEffect(() => {
    return () => {
      transitionTokenRef.current++;
      clearPendingTimers();
    };
  }, [clearPendingTimers]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (activePhotos.length <= 1) return;
    const t = setInterval(() => stepPhoto(1, false), intervalSec * 1000);
    return () => clearInterval(t);
  }, [activePhotos.length, intervalSec, stepPhoto, slideshowResetKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = resolveScreensaverKeyAction(e.key);
      if (action === 'wake') {
        e.preventDefault();
        onWake();
      } else if (action === 'next' && activePhotos.length > 1) {
        e.preventDefault();
        stepPhoto(1, true);
      } else if (action === 'prev' && activePhotos.length > 1) {
        e.preventDefault();
        stepPhoto(-1, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onWake, activePhotos.length, stepPhoto]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      lastX: t.clientX,
      lastY: t.clientY
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchRef.current || e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current.lastX = t.clientX;
    touchRef.current.lastY = t.clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const tracker = touchRef.current;
    touchRef.current = null;
    if (!tracker) return;
    const endTouch = e.changedTouches[0];
    const endX = endTouch ? endTouch.clientX : tracker.lastX;
    const endY = endTouch ? endTouch.clientY : tracker.lastY;
    const dir = classifyScreensaverSwipe(endX - tracker.startX, endY - tracker.startY);
    if (dir !== 0) {
      suppressClickUntilRef.current = Date.now() + 500;
      if (activePhotos.length > 1) {
        stepPhoto(dir, true);
      }
    }
  };

  const handleTouchCancel = () => {
    touchRef.current = null;
  };

  const handleClick = () => {
    if (Date.now() < suppressClickUntilRef.current) return;
    onWake();
  };

  const { basePhoto, incomingPhoto, incomingVisible } = fadeState;

  return (
    <div
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      data-screensaver="active"
      data-art-only={artOnly ? 'true' : 'false'}
      className="pwa-overlay-fullscreen z-[100] bg-neutral-950 overflow-hidden cursor-pointer select-none touch-none animate-fadeIn"
    >
      {/* Full-bleed vintage art / photo canvas with true double-buffered crossfade */}
      {basePhoto ? (
        <>
          <img
            key={`base-${basePhoto.id}`}
            src={basePhoto.url}
            alt={basePhoto.title}
            data-screensaver-layer="base"
            data-photo-id={basePhoto.id}
            className="absolute inset-0 z-[1] w-full h-full object-cover animate-kenburns opacity-100"
          />
          {incomingPhoto && (
            <img
              key={`incoming-${incomingPhoto.id}`}
              src={incomingPhoto.url}
              alt={incomingPhoto.title}
              data-screensaver-layer="incoming"
              data-photo-id={incomingPhoto.id}
              data-fade-visible={incomingVisible ? 'true' : 'false'}
              style={{ transitionDuration: `${SCREENSAVER_FADE_MS}ms` }}
              className={`absolute inset-0 z-[2] w-full h-full object-cover animate-kenburns transition-opacity ease-in-out ${
                incomingVisible ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </>
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-slate-900 via-stone-900 to-neutral-950" />
      )}

      {/* Subtle warm vignette so white overlay text stays legible without dulling the painting */}
      {showOverlay && (
        <div className="absolute inset-0 z-[3] bg-gradient-to-t from-black/50 via-transparent to-black/15 pointer-events-none" />
      )}

      {/* Minimal Clock & Date Overlay (toggleable via Art Only mode in Settings) */}
      {showOverlay && (
        <div
          className="absolute bottom-10 left-10 z-[4] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] pointer-events-none"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="text-[64px] leading-none font-light tracking-tight tabular-nums">
            {formatClock(now, settings.timeFormat)}
          </div>
          <div className="mt-2 flex items-center gap-3 text-[20px] font-editorial tracking-wide text-white/95">
            <span>{formatHeaderDate(now)}</span>
            {weather && (
              <>
                <span className="opacity-60">•</span>
                <span className="font-sans text-[18px] font-medium">
                  {weather.temp}° {weather.condition}
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
