import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  Check,
  ChevronDown,
  ChevronUp,
  Home,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Pause,
  Play,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type { HomeControlMeta, HomeEntity } from '../../types';
import {
  getDisplayName,
  getRoutineIconKind,
  stripParentPrefix,
  type RoutineIconKind
} from './homeHelpers';
import { RobotVacuumSvg, RoutineBadgeIcon } from './HomeIcons';

export interface VacuumCardProps {
  e: HomeEntity;
  meta?: HomeControlMeta;
  routines: HomeEntity[];
  allMeta: Record<string, HomeControlMeta>;
  isDark: boolean;
  busyId: string | null;
  editing?: boolean;
  editChrome?: React.ReactNode;
  onManageRoutines?: () => void;
  onUpdateMeta?: (patch: Partial<HomeControlMeta>) => void;
  onCall: (
    e: HomeEntity,
    service: string,
    data?: Record<string, number | string | number[]>,
    optimistic?: Partial<HomeEntity>
  ) => void;
}

const ROUTINE_ACCENT: Record<RoutineIconKind, { bg: string; text: string }> = {
  vac_mop: { bg: 'rgba(14, 165, 233, 0.14)', text: '#0ea5e9' },
  mop: { bg: 'rgba(6, 182, 212, 0.14)', text: '#06b6d4' },
  night: { bg: 'rgba(99, 102, 241, 0.14)', text: '#6366f1' },
  intensive: { bg: 'rgba(249, 115, 22, 0.14)', text: '#f97316' },
  hard_surface: { bg: 'rgba(20, 184, 166, 0.14)', text: '#14b8a6' },
  rooms: { bg: 'rgba(16, 185, 129, 0.14)', text: '#10b981' },
  full_vac: { bg: 'rgba(56, 189, 248, 0.14)', text: '#0284c7' }
};

/**
 * Loads the Home Assistant Roborock map image, flood-fills the outer white margin
 * to transparent (keeping the white robot icon opaque!), rotates by 0/90/180/270 deg,
 * auto-crops snugly around the house walls, and detects the robot's position for stuck auto-zoom.
 */
const RoborockMapCanvas: React.FC<{
  entityId: string;
  updatedAt?: string | null;
  rotation?: 0 | 90 | 180 | 270;
  zoom?: number;
  focusRobot?: boolean;
  className?: string;
}> = ({ entityId, updatedAt, rotation = 0, zoom = 1, focusRobot = false, className }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [robotOrigin, setRobotOrigin] = useState<{ xPct: number; yPct: number }>({
    xPct: 50,
    yPct: 50
  });

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    const q = updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : '';
    img.src = `/api/home/image/${encodeURIComponent(entityId)}${q}`;

    img.onload = () => {
      if (cancelled || !canvasRef.current) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return;

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.drawImage(img, 0, 0);

      try {
        const imgData = octx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const total = w * h;
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const isOuterWhite = (idx: number) => {
          const p = idx * 4;
          return data[p] > 238 && data[p + 1] > 238 && data[p + 2] > 238;
        };

        const enqueue = (idx: number) => {
          if (visited[idx] || !isOuterWhite(idx)) return;
          visited[idx] = 1;
          queue[tail++] = idx;
        };

        for (let x = 0; x < w; x++) {
          enqueue(x);
          enqueue((h - 1) * w + x);
        }
        for (let y = 0; y < h; y++) {
          enqueue(y * w);
          enqueue(y * w + (w - 1));
        }

        while (head < tail) {
          const idx = queue[head++];
          data[idx * 4 + 3] = 0;
          const x = idx % w;
          const y = (idx - x) / w;
          if (x > 0) enqueue(idx - 1);
          if (x + 1 < w) enqueue(idx + 1);
          if (y > 0) enqueue(idx - w);
          if (y + 1 < h) enqueue(idx + w);
        }

        const rowCounts = new Int32Array(h);
        const colCounts = new Int32Array(w);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 20) {
              rowCounts[y]++;
              colCounts[x]++;
            }
          }
        }

        const minDensity = Math.max(6, Math.round(Math.min(w, h) * 0.01));
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;
        for (let x = 0; x < w; x++) {
          if (colCounts[x] >= minDensity) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
        for (let y = 0; y < h; y++) {
          if (rowCounts[y] >= minDensity) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }

        octx.putImageData(imgData, 0, 0);

        if (maxX <= minX || maxY <= minY) {
          minX = 0;
          minY = 0;
          maxX = w - 1;
          maxY = h - 1;
        }

        const padX = Math.round((maxX - minX) * 0.05);
        const padY = Math.round((maxY - minY) * 0.05);
        const sx = Math.max(0, minX - padX);
        const sy = Math.max(0, minY - padY);
        const sw = Math.min(w - sx, maxX - minX + 1 + padX * 2);
        const sh = Math.min(h - sy, maxY - minY + 1 + padY * 2);

        // Locate the enclosed bright-white robot icon inside the house for stuck auto-zoom
        let whiteSumX = 0;
        let whiteSumY = 0;
        let whiteCount = 0;
        for (let y = sy; y < sy + sh; y++) {
          for (let x = sx; x < sx + sw; x++) {
            const p = (y * w + x) * 4;
            if (data[p + 3] > 220 && data[p] > 242 && data[p + 1] > 242 && data[p + 2] > 242) {
              whiteSumX += x - sx;
              whiteSumY += y - sy;
              whiteCount++;
            }
          }
        }
        let u = 0.5;
        let v = 0.5;
        if (whiteCount >= 12 && whiteCount < sw * sh * 0.04) {
          u = Math.max(0.12, Math.min(0.88, whiteSumX / whiteCount / sw));
          v = Math.max(0.12, Math.min(0.88, whiteSumY / whiteCount / sh));
        }

        // Transform robot focal point to match rotation
        let ru = u;
        let rv = v;
        if (rotation === 90) {
          ru = 1 - v;
          rv = u;
        } else if (rotation === 180) {
          ru = 1 - u;
          rv = 1 - v;
        } else if (rotation === 270) {
          ru = v;
          rv = 1 - u;
        }
        setRobotOrigin({ xPct: Math.round(ru * 100), yPct: Math.round(rv * 100) });

        // Draw cropped & rotated floor plan onto output canvas
        const out = canvasRef.current;
        const swap = rotation === 90 || rotation === 270;
        out.width = swap ? sh : sw;
        out.height = swap ? sw : sh;
        const ctx = out.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, out.width, out.height);
          ctx.save();
          ctx.translate(out.width / 2, out.height / 2);
          ctx.rotate((rotation * Math.PI) / 180);
          ctx.drawImage(off, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
          ctx.restore();
        }
        setLoaded(true);
        setFailed(false);
      } catch {
        const out = canvasRef.current;
        out.width = w;
        out.height = h;
        out.getContext('2d')?.drawImage(img, 0, 0);
        setLoaded(true);
      }
    };

    img.onerror = () => {
      if (!cancelled) setFailed(true);
    };

    return () => {
      cancelled = true;
    };
  }, [entityId, updatedAt, rotation]);

  if (failed) return null;
  const origin = focusRobot ? `${robotOrigin.xPct}% ${robotOrigin.yPct}%` : '50% 50%';
  return (
    <canvas
      ref={canvasRef}
      className={`${className || ''} transition-all duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      style={{
        transform: zoom !== 1 ? `scale(${zoom})` : undefined,
        transformOrigin: origin
      }}
    />
  );
};

/** Sleek stylized Roborock Saros + Auto-Empty Dock vector render for docked state */
const RoborockDockRender: React.FC<{ isDark: boolean; charging?: boolean; battery?: number | null }> = ({
  isDark,
  charging,
  battery
}) => (
  <div className="flex items-center justify-center gap-5 px-4 py-3 w-full">
    <svg viewBox="0 0 180 120" className="w-[156px] h-[104px] shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="dockBodyGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isDark ? '#334155' : '#cbd5e1'} />
          <stop offset="100%" stopColor={isDark ? '#0f172a' : '#94a3b8'} />
        </linearGradient>
        <linearGradient id="vacDiscGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isDark ? '#475569' : '#e2e8f0'} />
          <stop offset="100%" stopColor={isDark ? '#1e293b' : '#94a3b8'} />
        </linearGradient>
        <radialGradient id="dockGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#14b8a6" stopOpacity={charging ? '0.45' : '0.18'} />
          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ambient floor glow */}
      <ellipse cx="90" cy="102" rx="68" ry="12" fill="url(#dockGlow)" />

      {/* Auto-Empty Dock Tower */}
      <rect
        x="52"
        y="12"
        width="76"
        height="72"
        rx="14"
        fill="url(#dockBodyGrad)"
        stroke={isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)'}
        strokeWidth="1.4"
      />
      {/* Subtle dock front trim & vertical status seam */}
      <rect
        x="60"
        y="20"
        width="60"
        height="34"
        rx="7"
        fill={isDark ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.42)'}
      />
      <line
        x1="90"
        y1="26"
        x2="90"
        y2="46"
        stroke={charging ? '#2dd4bf' : isDark ? '#64748b' : '#475569'}
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Dock base ramp */}
      <path
        d="M36 96 C36 82, 54 74, 90 74 C126 74, 144 82, 144 96 C144 102, 126 108, 90 108 C54 108, 36 102, 36 96 Z"
        fill={isDark ? '#1e293b' : '#cbd5e1'}
        stroke={isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.1)'}
        strokeWidth="1.2"
      />

      {/* Docked Robot Vacuum (perspective disc) */}
      <ellipse
        cx="90"
        cy="86"
        rx="42"
        ry="18"
        fill="url(#vacDiscGrad)"
        stroke={isDark ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.18)'}
        strokeWidth="1.5"
      />
      {/* Top metallic ring */}
      <ellipse
        cx="90"
        cy="83"
        rx="34"
        ry="13"
        fill="none"
        stroke={isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'}
        strokeWidth="1.1"
      />
      {/* LiDAR Turret */}
      <ellipse
        cx="90"
        cy="81"
        rx="10"
        ry="4.5"
        fill={isDark ? '#0f172a' : '#64748b'}
        stroke={charging ? '#2dd4bf' : 'rgba(255,255,255,0.3)'}
        strokeWidth="1.4"
      />
      {/* Status LED */}
      <circle cx="90" cy="94" r="2.6" fill={charging ? '#2dd4bf' : '#10b981'} />
    </svg>

    <div className="min-w-0 space-y-1.5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-teal-500">
        {charging ? 'Charging at Dock' : 'Docked & Ready'}
      </div>
      {battery != null && (
        <div className="text-[28px] font-light leading-none th-ink tabular-nums">
          {battery}
          <span className="text-[14px] th-ink-muted ml-0.5">%</span>
        </div>
      )}
    </div>
  </div>
);

export const VacuumCard: React.FC<VacuumCardProps> = ({
  e,
  meta,
  routines,
  allMeta,
  isDark,
  busyId,
  editing,
  editChrome,
  onManageRoutines,
  onUpdateMeta,
  onCall
}) => {
  const [expanded, setExpanded] = useState(true);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [recentlyTriggered, setRecentlyTriggered] = useState<string | null>(null);

  const visibleRoutines = routines.filter((r) => !allMeta[r.entity_id]?.hidden);
  const cleaning = e.state === 'cleaning';
  const returning = e.state === 'returning';
  const paused = e.state === 'paused';
  const docked = e.state === 'docked';
  const active = cleaning || returning;
  const isStuck =
    Boolean(e.vacuum_error) ||
    e.state === 'error' ||
    /stuck|trapped|error|blocked|cliff/i.test(e.status_detail || '');

  const mapRotation: 0 | 90 | 180 | 270 = meta?.mapRotation ?? 0;
  const baseZoom = meta?.mapZoom ?? 1;
  const zoomWhenStuck = meta?.zoomWhenStuck !== false;
  const showDockedRender = Boolean(meta?.showVacuumWhenDocked) && docked && !isStuck;
  const effectiveZoom = isStuck && zoomWhenStuck ? Math.max(baseZoom * 1.5, 1.65) : baseZoom;

  const title = getDisplayName(e, meta);
  const rawDetail = isStuck ? e.vacuum_error || e.status_detail || 'Needs attention' : e.status_detail || e.state;
  const statusLabel = !e.available
    ? 'Unavailable'
    : rawDetail.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

  const triggerRoutine = (r: HomeEntity) => {
    if (!r.available || editing) return;
    setRecentlyTriggered(r.entity_id);
    window.setTimeout(() => {
      setRecentlyTriggered((cur) => (cur === r.entity_id ? null : cur));
    }, 2400);
    onCall(r, 'press');
  };

  const cycleRotation = () => {
    const next = (((mapRotation + 90) % 360) as 0 | 90 | 180 | 270);
    onUpdateMeta?.({ mapRotation: next });
  };

  const adjustZoom = (delta: number) => {
    const next = Math.max(0.7, Math.min(2.5, Math.round((baseZoom + delta) * 10) / 10));
    onUpdateMeta?.({ mapZoom: next });
  };

  const ambientGlow = isStuck
    ? isDark
      ? 'radial-gradient(circle at 18% 18%, rgba(244, 63, 94, 0.24), transparent 62%)'
      : 'radial-gradient(circle at 18% 18%, rgba(244, 63, 94, 0.14), transparent 62%)'
    : active
      ? isDark
        ? 'radial-gradient(circle at 18% 18%, rgba(20, 184, 166, 0.22), transparent 62%)'
        : 'radial-gradient(circle at 18% 18%, rgba(20, 184, 166, 0.14), transparent 62%)'
      : paused
        ? isDark
          ? 'radial-gradient(circle at 18% 18%, rgba(245, 158, 11, 0.16), transparent 62%)'
          : 'radial-gradient(circle at 18% 18%, rgba(245, 158, 11, 0.11), transparent 62%)'
        : 'none';

  return (
    <>
      <div
        data-entity={e.entity_id}
        className={`relative h-full rounded-[28px] border p-5 flex flex-col gap-3.5 overflow-hidden transition-all ${
          e.available ? '' : 'opacity-55'
        } ${editing ? 'ring-2 ring-sky-400/50' : ''}`}
        style={{
          backgroundColor: 'var(--surface-bg)',
          backgroundImage: ambientGlow,
          borderColor: isStuck
            ? 'rgba(244, 63, 94, 0.5)'
            : active
              ? 'rgba(20, 184, 166, 0.42)'
              : paused
                ? 'rgba(245, 158, 11, 0.35)'
                : 'var(--border-color)',
          boxShadow: isDark
            ? '0 12px 32px -12px rgba(0,0,0,0.5)'
            : '0 10px 28px -12px rgba(15,23,42,0.12)'
        }}
      >
        {editChrome}

        {/* Top Vacuum Identity + Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-all ${
                isStuck
                  ? 'bg-rose-500 text-white shadow-md shadow-rose-500/30 animate-pulse'
                  : active
                    ? 'bg-teal-500 text-white shadow-md shadow-teal-500/25'
                    : paused
                      ? 'bg-amber-500/20 text-amber-500'
                      : 'th-control th-ink-secondary'
              }`}
            >
              <RobotVacuumSvg state={e.state} className={`w-6 h-6 ${cleaning ? 'animate-pulse' : ''}`} />
            </div>
            <div className="min-w-0">
              <div className="text-[16px] font-semibold th-ink truncate">{title}</div>
              <div className="flex items-center gap-2 text-[12px] th-ink-muted flex-wrap">
                <span className={`inline-flex items-center gap-1.5 ${isStuck ? 'text-rose-500 font-semibold' : ''}`}>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isStuck
                        ? 'bg-rose-500 animate-ping'
                        : cleaning
                          ? 'bg-teal-500 animate-pulse'
                          : returning
                            ? 'bg-sky-500 animate-pulse'
                            : paused
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                    }`}
                  />
                  {statusLabel}
                </span>
                {e.battery_level != null && (
                  <span className="inline-flex items-center gap-0.5 text-[11.5px] font-medium">
                    {e.charging ? (
                      <BatteryCharging className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Battery className="w-3.5 h-3.5" />
                    )}
                    {e.battery_level}%
                  </span>
                )}
                {busyId === e.entity_id && (
                  <span className="w-3 h-3 rounded-full border-2 border-teal-500 border-t-transparent animate-spin" />
                )}
              </div>
            </div>
          </div>

          {/* Direct Clean / Pause & Dock Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!e.available || editing}
              onClick={() =>
                cleaning
                  ? onCall(e, 'pause', undefined, { state: 'paused' })
                  : onCall(e, 'start', undefined, { state: 'cleaning' })
              }
              className={`px-3.5 py-2 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 disabled:opacity-50 ${
                cleaning ? 'bg-amber-500 text-white' : 'text-white'
              }`}
              style={!cleaning ? { backgroundColor: '#0d9488' } : undefined}
            >
              {cleaning ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {cleaning ? 'Pause' : paused ? 'Resume' : 'Clean'}
            </button>

            {e.available && !docked && (
              <button
                type="button"
                disabled={editing}
                onClick={() => onCall(e, 'return_to_base', undefined, { state: 'returning' })}
                className="px-3 py-2 rounded-full text-[12.5px] font-semibold th-control inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
              >
                <Home className="w-3.5 h-3.5" />
                Dock
              </button>
            )}
          </div>
        </div>

        {/* Visual Stage: Docked Render OR Live Floor Plan Map */}
        <div
          onClick={() => !editing && !showDockedRender && e.map_entity_id && setMapModalOpen(true)}
          className={`relative flex-1 min-h-[155px] rounded-2xl border overflow-hidden flex items-center justify-center ${
            !editing && !showDockedRender && e.map_entity_id ? 'cursor-pointer group' : ''
          }`}
          style={{
            backgroundColor: isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(241, 245, 249, 0.72)',
            backgroundImage: isDark
              ? 'radial-gradient(rgba(148,163,184,0.12) 1px, transparent 1px)'
              : 'radial-gradient(rgba(15,23,42,0.08) 1px, transparent 1px)',
            backgroundSize: '16px 16px',
            borderColor: isStuck ? 'rgba(244, 63, 94, 0.45)' : 'var(--border-color)'
          }}
        >
          {showDockedRender || !e.map_entity_id ? (
            <RoborockDockRender
              isDark={isDark}
              charging={e.charging}
              battery={e.battery_level}
            />
          ) : (
            <div className="w-full h-full p-2.5 flex items-center justify-center overflow-hidden">
              <RoborockMapCanvas
                entityId={e.map_entity_id}
                updatedAt={e.map_updated_at || e.last_changed}
                rotation={mapRotation}
                zoom={effectiveZoom}
                focusRobot={isStuck && zoomWhenStuck}
                className="max-w-full max-h-[210px] w-auto h-full object-contain drop-shadow-sm"
              />
            </div>
          )}

          {/* Top-Left Room / Stuck Alert Pill (only shown when active/stuck so stale last-clean rooms don't mislead while docked) */}
          {isStuck ? (
            <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 backdrop-blur-md bg-rose-500/90 text-white shadow">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                Stuck{e.current_room ? ` in ${e.current_room}` : ''}
                {zoomWhenStuck ? ' · Zoomed' : ''}
              </span>
            </div>
          ) : (
            !docked &&
            e.current_room && (
              <div
                className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 backdrop-blur-md border"
                style={{
                  backgroundColor: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.85)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--ink-primary)'
                }}
              >
                <MapPin className={`w-3 h-3 ${cleaning ? 'text-teal-400 animate-pulse' : 'text-teal-500'}`} />
                <span>{e.current_room}</span>
              </div>
            )
          )}

          {/* Top-Right Quick Map Controls */}
          {e.map_entity_id && !editing && (
            <div
              className="absolute top-2.5 right-2.5 flex items-center gap-1"
              onClick={(ev) => ev.stopPropagation()}
            >
              {showDockedRender ? (
                <button
                  type="button"
                  onClick={() => setMapModalOpen(true)}
                  className="px-2.5 h-7 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 backdrop-blur-md border cursor-pointer"
                  style={{
                    backgroundColor: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--ink-secondary)'
                  }}
                >
                  <MapIcon className="w-3 h-3" /> Map
                </button>
              ) : (
                <>
                  {onUpdateMeta && (
                    <button
                      type="button"
                      onClick={cycleRotation}
                      className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-md border opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
                      style={{
                        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--ink-secondary)'
                      }}
                      title={`Rotate map (${mapRotation}°)`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMapModalOpen(true)}
                    className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-md border opacity-75 group-hover:opacity-100 transition-opacity cursor-pointer"
                    style={{
                      backgroundColor: isDark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)',
                      borderColor: 'var(--border-color)',
                      color: 'var(--ink-secondary)'
                    }}
                    title="Expand floor map"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Bottom Telemetry / Progress Strip */}
          <div className="absolute bottom-2 inset-x-2.5 flex items-center justify-between gap-2 pointer-events-none">
            {cleaning && e.cleaning_progress != null && e.cleaning_progress > 0 ? (
              <div
                className="flex-1 px-2.5 py-1 rounded-full backdrop-blur-md border flex items-center gap-2"
                style={{
                  backgroundColor: isDark ? 'rgba(15, 23, 42, 0.8)' : 'rgba(255, 255, 255, 0.88)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div className="flex-1 h-1.5 rounded-full bg-teal-500/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-teal-500 transition-all"
                    style={{ width: `${Math.min(100, e.cleaning_progress)}%` }}
                  />
                </div>
                <span className="text-[10.5px] font-bold text-teal-500 tabular-nums">
                  {e.cleaning_progress}%
                </span>
              </div>
            ) : (
              e.cleaning_area != null && (
                <span
                  className="px-2 py-0.5 rounded-full text-[10.5px] font-medium backdrop-blur-md border th-ink-muted"
                  style={{
                    backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  Last clean: {e.cleaning_area} m²
                  {e.cleaning_time ? ` · ${e.cleaning_time} min` : ''}
                </span>
              )
            )}

            {!isStuck && e.alerts && e.alerts.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/20 text-amber-500 border border-amber-500/30 inline-flex items-center gap-1 backdrop-blur-md">
                <AlertTriangle className="w-3 h-3" />
                {e.alerts[0]}
              </span>
            )}
          </div>
        </div>

        {/* Nested Routines Tray */}
        {(visibleRoutines.length > 0 || editing) && (
          <div
            className="rounded-2xl p-3 border shrink-0"
            style={{
              backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider th-ink-muted cursor-pointer hover:opacity-80"
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-500" />
                <span>Routines</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                  style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }}
                >
                  {visibleRoutines.length}
                </span>
                {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {onManageRoutines && (
                <button
                  type="button"
                  onClick={onManageRoutines}
                  className="text-[11.5px] font-semibold th-ink-muted hover:th-ink inline-flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  Manage
                </button>
              )}
            </div>

            {expanded && (
              visibleRoutines.length === 0 ? (
                <div className="text-[12px] th-ink-muted py-1.5 text-center">
                  No routines shown. Tap Manage to add routines from Home Assistant.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {visibleRoutines.map((r) => {
                    const rMeta = allMeta[r.entity_id];
                    const rawLabel = rMeta?.label?.trim() || stripParentPrefix(r.name, e.name);
                    const kind = getRoutineIconKind(rawLabel);
                    const accent = ROUTINE_ACCENT[kind];
                    const isBusy = busyId === r.entity_id;
                    const justSent = recentlyTriggered === r.entity_id;

                    return (
                      <button
                        key={r.entity_id}
                        type="button"
                        data-entity={r.entity_id}
                        disabled={!r.available || editing}
                        onClick={() => triggerRoutine(r)}
                        className={`group flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 ${
                          justSent ? 'ring-2 ring-teal-500/50' : ''
                        }`}
                        style={{
                          backgroundColor: justSent
                            ? isDark
                              ? 'rgba(20, 184, 166, 0.16)'
                              : 'rgba(20, 184, 166, 0.1)'
                            : 'var(--surface-bg)',
                          borderColor: justSent ? 'rgba(20, 184, 166, 0.45)' : 'var(--border-color)'
                        }}
                      >
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
                          style={{
                            backgroundColor: justSent ? 'rgba(20,184,166,0.2)' : accent.bg,
                            color: justSent ? '#14b8a6' : accent.text
                          }}
                        >
                          {isBusy ? (
                            <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                          ) : justSent ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <RoutineBadgeIcon kind={kind} className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-semibold th-ink truncate" title={r.name}>
                            {rawLabel}
                          </div>
                          <div className="text-[10.5px] th-ink-muted">
                            {justSent ? 'Starting…' : '1-tap run'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* Expanded Floor Plan Lightbox with Rotate & Default Zoom Controls */}
      {mapModalOpen && e.map_entity_id && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/70 backdrop-blur-sm animate-fadeIn"
          onClick={() => setMapModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-[30px] border p-5 shadow-2xl flex flex-col gap-4"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <RobotVacuumSvg state={e.state} className="w-6 h-6 text-teal-500" />
                <div>
                  <div className="text-[16px] font-semibold th-ink">{title} · Floor Map</div>
                  <div className="text-[12px] th-ink-muted">
                    {statusLabel}
                    {e.current_room ? ` · ${e.current_room}` : ''}
                    {e.battery_level != null ? ` · ${e.battery_level}%` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {onUpdateMeta && (
                  <>
                    <button
                      type="button"
                      onClick={() => adjustZoom(-0.2)}
                      className="w-8 h-8 rounded-full th-control flex items-center justify-center cursor-pointer"
                      title="Zoom out default map"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-[11.5px] font-semibold th-ink-muted tabular-nums min-w-[36px] text-center">
                      {baseZoom.toFixed(1)}×
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustZoom(0.2)}
                      className="w-8 h-8 rounded-full th-control flex items-center justify-center cursor-pointer"
                      title="Zoom in default map"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={cycleRotation}
                      className="px-2.5 h-8 rounded-full th-control text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ml-1"
                      title="Rotate map 90°"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> {mapRotation}°
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setMapModalOpen(false)}
                  className="w-9 h-9 rounded-full th-control flex items-center justify-center cursor-pointer ml-1"
                  aria-label="Close map"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div
              className="rounded-2xl border p-4 flex items-center justify-center min-h-[340px] overflow-hidden"
              style={{
                backgroundColor: isDark ? 'rgba(15, 23, 42, 0.7)' : 'rgba(241, 245, 249, 0.8)',
                borderColor: 'var(--border-color)'
              }}
            >
              <RoborockMapCanvas
                entityId={e.map_entity_id}
                updatedAt={e.map_updated_at || e.last_changed}
                rotation={mapRotation}
                zoom={effectiveZoom}
                focusRobot={isStuck && zoomWhenStuck}
                className="max-w-full max-h-[62vh] w-auto h-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
