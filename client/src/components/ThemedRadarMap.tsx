import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Minus, Pause, Play, Plus } from 'lucide-react';
import type { ResolvedTheme } from '../theme';

interface ThemedRadarMapProps {
  lat: number;
  lon: number;
  locationLabel?: string;
  activeTheme: ResolvedTheme;
  timeFormat?: '12h' | '24h';
  /** Compact mode for Today dashboard widget */
  compact?: boolean;
  /** External preset control when controlled by parent header */
  preset?: 'close' | 'local' | 'region' | 'us';
  presetVersion?: number;
  onPresetChange?: (preset: 'close' | 'local' | 'region' | 'us') => void;
}

interface RadarFrame {
  time: number;
  path: string;
}

const TILE_SIZE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 11;
const MAX_RADAR_ZOOM = 7; // RainViewer public API native cap; overzoomed smoothly with 512px HD tiles beyond z=7
const ESRI_BASE_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas';

function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * n * TILE_SIZE;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * TILE_SIZE;
  return { x, y };
}

function worldPxToLatLon(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const n = Math.pow(2, zoom) * TILE_SIZE;
  const lon = (x / n) * 360 - 180;
  const mercN = Math.PI - (2 * Math.PI * y) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercN) - Math.exp(-mercN)));
  return { lat: Math.max(-85, Math.min(85, lat)), lon: Math.max(-180, Math.min(180, lon)) };
}

function formatFrameTime(unixSec: number, timeFormat: '12h' | '24h'): string {
  const d = new Date(unixSec * 1000);
  if (timeFormat === '24h') {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const suf = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suf}`;
}

export const ThemedRadarMap: React.FC<ThemedRadarMapProps> = ({
  lat,
  lon,
  locationLabel,
  activeTheme,
  timeFormat = '12h',
  compact = false,
  preset = 'local',
  presetVersion = 0,
  onPresetChange
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 640, height: 380 });

  // Interactive viewport state
  const [zoom, setZoom] = useState<number>(
    preset === 'us' ? 4 : preset === 'region' ? 5 : preset === 'close' ? 9 : 7
  );
  const [center, setCenter] = useState<{ lat: number; lon: number }>({ lat, lon });
  const [panOffset, setPanOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const dragRef = useRef<{ startX: number; startY: number; active: boolean } | null>(null);

  // RainViewer live animated frames
  const [host, setHost] = useState('https://tilecache.rainviewer.com');
  const [frames, setFrames] = useState<RadarFrame[]>([]);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  // Sync preset changes from parent
  useEffect(() => {
    if (preset === 'us') {
      setZoom(4);
      setCenter({ lat: 38.5, lon: -96.5 });
    } else if (preset === 'region') {
      setZoom(5);
      setCenter({ lat, lon });
    } else if (preset === 'close') {
      setZoom(9);
      setCenter({ lat, lon });
    } else {
      setZoom(compact ? 6 : 7);
      setCenter({ lat, lon });
    }
  }, [preset, presetVersion, lat, lon, compact]);

  // Measure map viewport reactively
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setSize({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Fetch RainViewer HD Doppler frames (past 60 minutes, refreshes every 5 minutes)
  useEffect(() => {
    let active = true;
    const loadFrames = async () => {
      try {
        const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
        if (!res.ok) return;
        const json = await res.json();
        const past: RadarFrame[] = Array.isArray(json?.radar?.past) ? json.radar.past : [];
        const sliced = past.slice(compact ? -5 : -7);
        if (active && sliced.length > 0) {
          if (json.host) setHost(json.host);
          setFrames(sliced);
          setFrameIdx(sliced.length - 1);
        }
      } catch {
        // offline or transient failure
      }
    };
    loadFrames();
    const id = window.setInterval(loadFrames, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [compact]);

  // Smooth loop playback (pauses longer on the latest LIVE frame)
  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const isLatest = frameIdx === frames.length - 1;
    const timer = window.setTimeout(() => {
      setFrameIdx((idx) => (idx + 1) % frames.length);
    }, isLatest ? 1650 : 620);
    return () => window.clearTimeout(timer);
  }, [playing, frameIdx, frames.length]);

  // Compute visible slippy map tiles for basemap/labels (full native zoom up to z=11)
  // AND smoothly overzoomed 512px HD radar tiles (native zoom capped at z=7, zero "not supported" tiles!)
  const { tiles, radarTiles, radarZoom, homeScreenPos, centerWorld } = useMemo(() => {
    const cWorld = latLonToWorldPx(center.lat, center.lon, zoom);
    const viewOriginX = cWorld.x - size.width / 2 - panOffset.dx;
    const viewOriginY = cWorld.y - size.height / 2 - panOffset.dy;

    const minTileX = Math.floor(viewOriginX / TILE_SIZE);
    const maxTileX = Math.floor((viewOriginX + size.width) / TILE_SIZE);
    const minTileY = Math.floor(viewOriginY / TILE_SIZE);
    const maxTileY = Math.floor((viewOriginY + size.height) / TILE_SIZE);
    const maxIdx = Math.pow(2, zoom);

    const list: { key: string; x: number; y: number; left: number; top: number }[] = [];
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (ty < 0 || ty >= maxIdx) continue;
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const wrappedX = ((tx % maxIdx) + maxIdx) % maxIdx;
        list.push({
          key: `${zoom}-${tx}-${ty}`,
          x: wrappedX,
          y: ty,
          left: Math.round(tx * TILE_SIZE - viewOriginX),
          top: Math.round(ty * TILE_SIZE - viewOriginY)
        });
      }
    }

    // Overzoomed radar tile math (identical geographic projection, scaled cleanly when zoom > 7)
    const rZoom = Math.min(zoom, MAX_RADAR_ZOOM);
    const scale = Math.pow(2, zoom - rZoom);
    const rDisplayPx = TILE_SIZE * scale;
    const rOriginX = viewOriginX / scale;
    const rOriginY = viewOriginY / scale;
    const minRX = Math.floor(rOriginX / TILE_SIZE);
    const maxRX = Math.floor((rOriginX + size.width / scale) / TILE_SIZE);
    const minRY = Math.floor(rOriginY / TILE_SIZE);
    const maxRY = Math.floor((rOriginY + size.height / scale) / TILE_SIZE);
    const maxRIdx = Math.pow(2, rZoom);

    const rList: {
      key: string;
      x: number;
      y: number;
      left: number;
      top: number;
      sizePx: number;
    }[] = [];
    for (let ry = minRY; ry <= maxRY; ry++) {
      if (ry < 0 || ry >= maxRIdx) continue;
      for (let rx = minRX; rx <= maxRX; rx++) {
        const wrappedRX = ((rx % maxRIdx) + maxRIdx) % maxRIdx;
        rList.push({
          key: `${rZoom}-${rx}-${ry}`,
          x: wrappedRX,
          y: ry,
          left: Math.round(rx * rDisplayPx - viewOriginX),
          top: Math.round(ry * rDisplayPx - viewOriginY),
          sizePx: rDisplayPx
        });
      }
    }

    const homeWorld = latLonToWorldPx(lat, lon, zoom);
    const homePos = {
      left: homeWorld.x - viewOriginX,
      top: homeWorld.y - viewOriginY
    };

    return {
      tiles: list,
      radarTiles: rList,
      radarZoom: rZoom,
      homeScreenPos: homePos,
      centerWorld: cWorld
    };
  }, [center.lat, center.lon, zoom, size.width, size.height, panOffset.dx, panOffset.dy, lat, lon]);

  // Pointer drag-to-pan (desktop + iPad touch)
  const handlePointerDown = (e: React.PointerEvent) => {
    if (compact) return;
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, active: true };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current?.active) return;
      setPanOffset({
        dx: ev.clientX - dragRef.current.startX,
        dy: ev.clientY - dragRef.current.startY
      });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      dragRef.current = null;
      setPanOffset({ dx: 0, dy: 0 });
      if (Math.hypot(dx, dy) > 2) {
        const nextCenter = worldPxToLatLon(centerWorld.x - dx, centerWorld.y - dy, zoom);
        setCenter(nextCenter);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleZoom = (delta: number) => {
    setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + delta)));
  };

  const handleRecenter = () => {
    setCenter({ lat, lon });
    setZoom(preset === 'close' ? 9 : 7);
    onPresetChange?.(preset === 'close' ? 'close' : 'local');
  };

  // Theme-matched Esri Canvas basemap (keyless, clean borders/rivers/cities) + RainViewer HD radar
  const isDark = activeTheme.isDark;
  const baseLayer = isDark ? 'World_Dark_Gray_Base' : 'World_Light_Gray_Base';
  const refLayer = isDark ? 'World_Dark_Gray_Reference' : 'World_Light_Gray_Reference';
  // Scheme 8 = Dark Sky (luminous cyan/indigo/violet on dark), Scheme 2 = Universal Blue (Apple-Weather blues on light)
  const radarColorScheme = isDark ? 8 : 2;
  const currentFrame = frames[frameIdx] || null;
  const isLatestFrame = frames.length > 0 && frameIdx === frames.length - 1;

  // Harmonize basemap tone seamlessly into the active theme's palette
  const mapFilter = isDark
    ? 'brightness(0.68) contrast(1.18) saturate(0.85)'
    : activeTheme.id === 'warm-linen' || activeTheme.id === 'terracotta-hearth'
    ? 'sepia(0.16) brightness(0.99) contrast(1.04)'
    : activeTheme.id === 'sage-botanical'
    ? 'sepia(0.08) hue-rotate(45deg) saturate(0.85) brightness(0.99)'
    : 'contrast(1.04) brightness(0.99)';

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onDoubleClick={() => !compact && handleZoom(1)}
      data-themed-radar="true"
      data-radar-zoom={zoom}
      className={`relative w-full h-full overflow-hidden select-none ${
        compact ? '' : 'cursor-grab active:cursor-grabbing touch-none'
      }`}
      style={{
        backgroundColor: isDark ? '#111624' : '#e6ebf0'
      }}
    >
      {/* LAYER 1: Theme-Matched Esri Canvas Basemap (Land, State Borders, Rivers) */}
      <div className="absolute inset-0 pointer-events-none" style={{ filter: mapFilter }}>
        {tiles.map((t) => (
          <img
            key={`base-${baseLayer}-${t.key}`}
            src={`${ESRI_BASE_URL}/${baseLayer}/MapServer/tile/${zoom}/${t.y}/${t.x}`}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{
              left: `${t.left}px`,
              top: `${t.top}px`,
              width: `${TILE_SIZE}px`,
              height: `${TILE_SIZE}px`
            }}
          />
        ))}
      </div>

      {/* Subtle Midnight Navy / Theme Wash over Dark Basemap so it matches dark themes seamlessly */}
      {isDark && (
        <div
          className="absolute inset-0 pointer-events-none mix-blend-color"
          style={{ backgroundColor: '#1e3a5f', opacity: 0.45 }}
        />
      )}

      {/* LAYER 2: Preloaded RainViewer 512px HD Doppler Precipitation Frames (Overzooms Smoothly Past z=7) */}
      {frames.map((frame, idx) => {
        const visible = idx === frameIdx;
        return (
          <div
            key={`rv-${frame.time}`}
            className="absolute inset-0 pointer-events-none transition-opacity duration-300"
            style={{ opacity: visible ? (isDark ? 0.8 : 0.74) : 0 }}
          >
            {radarTiles.map((t) => (
              <img
                key={`rvtile-${frame.time}-${t.key}`}
                src={`${host}${frame.path}/512/${radarZoom}/${t.x}/${t.y}/${radarColorScheme}/1_1.png`}
                alt=""
                draggable={false}
                className="absolute max-w-none"
                style={{
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: `${t.sizePx}px`,
                  height: `${t.sizePx}px`
                }}
              />
            ))}
          </div>
        );
      })}

      {/* LAYER 3: Crisp City & State Labels Floating ABOVE the Radar Layer */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          opacity: isDark ? 0.92 : 0.88,
          filter: isDark ? 'brightness(1.25) contrast(1.1)' : 'contrast(1.05)'
        }}
      >
        {tiles.map((t) => (
          <img
            key={`lbl-${refLayer}-${t.key}`}
            src={`${ESRI_BASE_URL}/${refLayer}/MapServer/tile/${zoom}/${t.y}/${t.x}`}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{
              left: `${t.left}px`,
              top: `${t.top}px`,
              width: `${TILE_SIZE}px`,
              height: `${TILE_SIZE}px`
            }}
          />
        ))}
      </div>

      {/* Soft Edge Vignette Blending Map into Card */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          boxShadow: isDark
            ? 'inset 0 0 36px rgba(9, 13, 24, 0.55)'
            : 'inset 0 0 28px rgba(15, 23, 42, 0.08)'
        }}
      />

      {/* Home Location Pulsing Pin */}
      {homeScreenPos.left > -20 &&
        homeScreenPos.left < size.width + 20 &&
        homeScreenPos.top > -20 &&
        homeScreenPos.top < size.height + 20 && (
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center"
            style={{ left: `${homeScreenPos.left}px`, top: `${homeScreenPos.top}px` }}
            title={locationLabel || 'Home'}
          >
            <span className="w-6 h-6 rounded-full bg-sky-400/30 animate-ping absolute" />
            <span
              className="w-3 h-3 rounded-full border-2 border-white shadow-md relative"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            />
          </div>
        )}

      {/* Top-Right Zoom & Recenter Controls (Full Weather View) */}
      {!compact && (
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => handleZoom(1)}
            disabled={zoom >= MAX_ZOOM}
            title="Zoom in"
            className="w-8 h-8 rounded-xl backdrop-blur-md border flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
              color: 'var(--ink-primary)'
            }}
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-1)}
            disabled={zoom <= MIN_ZOOM}
            title="Zoom out"
            className="w-8 h-8 rounded-xl backdrop-blur-md border flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
              color: 'var(--ink-primary)'
            }}
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRecenter}
            title={`Center on ${locationLabel || 'Home'}`}
            className="w-8 h-8 rounded-xl backdrop-blur-md border flex items-center justify-center cursor-pointer transition-colors"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
              color: 'var(--fab-blue)'
            }}
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Badge (Today Widget) */}
      {compact && currentFrame && (
        <div
          className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none"
        >
          <span
            className="px-2.5 py-1 rounded-full backdrop-blur-md border text-[11px] font-semibold tabular-nums flex items-center gap-1.5"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.84)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
              color: 'var(--ink-primary)'
            }}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLatestFrame ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'
              }`}
            />
            {formatFrameTime(currentFrame.time, timeFormat)}
            {isLatestFrame ? ' · Live' : ''}
          </span>
        </div>
      )}

      {/* Floating Frosted Playback Scrubber & Intensity Legend (Full Weather View) */}
      {!compact && (
        <div className="absolute bottom-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex-1 min-w-[230px] px-3 py-2 rounded-2xl backdrop-blur-md border flex items-center gap-3 shadow-lg"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.76)' : 'rgba(255, 255, 255, 0.86)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)'
            }}
          >
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              title={playing ? 'Pause radar animation' : 'Play radar animation'}
              className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-white"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              {playing ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={Math.max(0, frames.length - 1)}
              value={frameIdx}
              onChange={(e) => {
                setPlaying(false);
                setFrameIdx(Number(e.target.value));
              }}
              aria-label="Radar timeline"
              className="flex-1 h-1.5 accent-sky-500 cursor-pointer"
            />

            <span className="text-[11.5px] font-semibold tabular-nums shrink-0 flex items-center gap-1.5 th-ink">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isLatestFrame ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'
                }`}
              />
              {currentFrame ? formatFrameTime(currentFrame.time, timeFormat) : 'Live'}
            </span>
          </div>

          {/* Subtle Precipitation Intensity Bar */}
          <div
            className="px-3 py-2 rounded-2xl backdrop-blur-md border flex items-center gap-2 text-[10.5px] font-semibold shadow-lg"
            style={{
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.76)' : 'rgba(255, 255, 255, 0.86)',
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
              color: 'var(--ink-secondary)'
            }}
          >
            <span>Light</span>
            <span
              className="w-16 h-1.5 rounded-full"
              style={{
                background: isDark
                  ? 'linear-gradient(90deg, #38bdf8, #3b82f6, #8b5cf6, #ec4899)'
                  : 'linear-gradient(90deg, #7dd3fc, #0284c7, #4f46e5, #db2777)'
              }}
            />
            <span>Heavy</span>
          </div>
        </div>
      )}
    </div>
  );
};
