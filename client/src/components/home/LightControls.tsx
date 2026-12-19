import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Moon, Power, SlidersHorizontal, Sparkles, Sun, Sunset, X } from 'lucide-react';
import type { HomeControlMeta, HomeEntity } from '../../types';
import {
  getDisplayName,
  getLightAccentRgb,
  kelvinToRgb,
  resolveEntityIconKey,
  rgbCss
} from './homeHelpers';
import { HomeDeviceIcon } from './HomeIcons';

export type HomeCallFn = (
  e: HomeEntity,
  service: string,
  data?: Record<string, number | string | number[]>,
  optimistic?: Partial<HomeEntity>
) => void | Promise<void>;

// ==================== QUICK LIGHTING PRESET BAR ====================

interface LightingPreset {
  id: string;
  label: string;
  brightness: number;
  kelvin: number;
  icon: React.ComponentType<{ className?: string }>;
  tint: string;
}

const LIGHTING_PRESETS: LightingPreset[] = [
  { id: 'bright', label: 'Bright', brightness: 100, kelvin: 4500, icon: Sun, tint: '#f59e0b' },
  { id: 'warm', label: 'Warm', brightness: 75, kelvin: 2700, icon: Sunset, tint: '#fb923c' },
  { id: 'cozy', label: 'Cozy', brightness: 35, kelvin: 2200, icon: Flame, tint: '#ea580c' },
  { id: 'night', label: 'Night', brightness: 12, kelvin: 2000, icon: Moon, tint: '#6366f1' }
];

export const LightingQuickBar: React.FC<{
  lights: HomeEntity[];
  isDark: boolean;
  editing?: boolean;
  onCall: HomeCallFn;
}> = ({ lights, isDark, editing, onCall }) => {
  const available = lights.filter((l) => l.available);
  if (lights.length === 0) return null;

  const onCount = available.filter((l) => l.state === 'on').length;
  const hasDimmable = available.some((l) => l.domain === 'light' && l.dimmable);

  const applyPreset = (preset: LightingPreset) => {
    if (editing) return;
    for (const l of available) {
      if (l.domain === 'light') {
        const data: Record<string, number | string | number[]> = {};
        const opt: Partial<HomeEntity> = { state: 'on' };
        if (l.dimmable) {
          data.brightness_pct = preset.brightness;
          opt.brightness_pct = preset.brightness;
        }
        if (l.supports_color_temp) {
          const minK = l.min_color_temp_kelvin ?? 2000;
          const maxK = l.max_color_temp_kelvin ?? 6500;
          const k = Math.max(minK, Math.min(maxK, preset.kelvin));
          data.color_temp_kelvin = k;
          opt.color_temp_kelvin = k;
          opt.color_mode = 'color_temp';
        }
        onCall(l, 'turn_on', Object.keys(data).length ? data : undefined, opt);
      } else {
        // Smart plug lamp: turn on for bright/warm, turn off for night
        if (preset.id === 'night') {
          if (l.state === 'on') onCall(l, 'turn_off', undefined, { state: 'off' });
        } else if (l.state !== 'on') {
          onCall(l, 'turn_on', undefined, { state: 'on' });
        }
      }
    }
  };

  const setAll = (turnOn: boolean) => {
    if (editing) return;
    for (const l of available) {
      if (turnOn && l.state !== 'on') {
        onCall(l, 'turn_on', undefined, { state: 'on' });
      } else if (!turnOn && l.state === 'on') {
        onCall(l, 'turn_off', undefined, { state: 'off' });
      }
    }
  };

  return (
    <div
      className="rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      style={{
        backgroundColor:
          onCount > 0
            ? isDark
              ? 'rgba(245, 158, 11, 0.1)'
              : 'rgba(251, 191, 36, 0.1)'
            : 'var(--surface-bg)',
        borderColor: onCount > 0 ? 'rgba(245, 158, 11, 0.32)' : 'var(--border-color)'
      }}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`w-8 h-8 rounded-full flex items-center justify-center ${
            onCount > 0 ? 'bg-amber-400 text-white shadow-sm shadow-amber-400/30' : 'th-control th-ink-muted'
          }`}
        >
          <Sun className="w-4 h-4" />
        </span>
        <div>
          <div className="text-[13.5px] font-semibold th-ink leading-tight">Lighting</div>
          <div className="text-[11.5px] th-ink-muted">
            {available.length === 0
              ? 'All lights offline'
              : onCount === 0
                ? `All ${available.length} off`
                : `${onCount} of ${available.length} on`}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {hasDimmable &&
          LIGHTING_PRESETS.map((p) => {
            const Icon = p.icon;
            return (
              <button
                key={p.id}
                type="button"
                disabled={editing || available.length === 0}
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1.5 rounded-full text-[12px] font-semibold th-control inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{p.label}</span>
              </button>
            );
          })}

        <div className="flex items-center gap-1 ml-1">
          <button
            type="button"
            disabled={editing || available.length === 0 || onCount === available.length}
            onClick={() => setAll(true)}
            className="px-3 py-1.5 rounded-full text-[12px] font-semibold text-white cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
            style={{ backgroundColor: '#f59e0b' }}
          >
            All On
          </button>
          <button
            type="button"
            disabled={editing || onCount === 0}
            onClick={() => setAll(false)}
            className="px-3 py-1.5 rounded-full text-[12px] font-semibold th-control cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
          >
            All Off
          </button>
        </div>
      </div>
    </div>
  );
};

// ==================== INLINE SLEEK BRIGHTNESS BAR ====================

export const InlineBrightnessBar: React.FC<{
  value: number;
  accentRgb: [number, number, number];
  isDark: boolean;
  onCommit: (v: number) => void;
}> = ({ value, accentRgb, isDark, onCommit }) => {
  const [local, setLocal] = useState(value);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latestRef = useRef(value);

  useEffect(() => {
    if (!draggingRef.current) {
      setLocal(value);
      latestRef.current = value;
    }
  }, [value]);

  const calcPct = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return latestRef.current;
    const ratio = Math.max(0.01, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.max(1, Math.min(100, Math.round(ratio * 100)));
  };

  const startDrag = (clientX: number) => {
    draggingRef.current = true;
    const pct = calcPct(clientX);
    latestRef.current = pct;
    setLocal(pct);

    const onMove = (ev: MouseEvent) => {
      const p = calcPct(ev.clientX);
      latestRef.current = p;
      setLocal(p);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 0) return;
      ev.preventDefault();
      const p = calcPct(ev.touches[0].clientX);
      latestRef.current = p;
      setLocal(p);
    };
    const onEnd = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      onCommit(latestRef.current);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  };

  return (
    <div
      ref={trackRef}
      onClick={(ev) => ev.stopPropagation()}
      onMouseDown={(ev) => {
        ev.stopPropagation();
        if (ev.button === 0) startDrag(ev.clientX);
      }}
      onTouchStart={(ev) => {
        ev.stopPropagation();
        if (ev.touches.length === 1) startDrag(ev.touches[0].clientX);
      }}
      className="relative h-7 rounded-full overflow-hidden cursor-ew-resize select-none"
      style={{
        touchAction: 'none',
        backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)'
      }}
      role="slider"
      aria-label="Brightness"
      aria-valuemin={1}
      aria-valuemax={100}
      aria-valuenow={local}
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-75"
        style={{
          width: `${Math.max(10, local)}%`,
          backgroundColor: rgbCss(accentRgb, 0.9)
        }}
      />
      <div className="relative z-10 h-full px-2.5 flex items-center justify-between text-[11px] font-bold">
        <span className="text-white drop-shadow-sm">{local}%</span>
      </div>
    </div>
  );
};

// ==================== APPLE HOME LIGHT DETAIL MODAL ====================

const COLOR_SWATCHES: { label: string; rgb: [number, number, number] }[] = [
  { label: 'Warm Amber', rgb: [255, 190, 92] },
  { label: 'Sunset', rgb: [255, 130, 67] },
  { label: 'Coral', rgb: [251, 113, 133] },
  { label: 'Magenta', rgb: [232, 121, 249] },
  { label: 'Lavender', rgb: [167, 139, 250] },
  { label: 'Sky Blue', rgb: [56, 189, 248] },
  { label: 'Mint', rgb: [52, 211, 153] },
  { label: 'Pure White', rgb: [255, 250, 240] }
];

const KELVIN_PRESETS: { label: string; kelvin: number }[] = [
  { label: 'Candle', kelvin: 2000 },
  { label: 'Warm', kelvin: 2700 },
  { label: 'Neutral', kelvin: 4000 },
  { label: 'Daylight', kelvin: 6000 }
];

function rgbToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const LightDetailModal: React.FC<{
  entity: HomeEntity;
  meta?: HomeControlMeta;
  isDark: boolean;
  onCall: HomeCallFn;
  onCustomize?: () => void;
  onClose: () => void;
}> = ({ entity, meta, isDark, onCall, onCustomize, onClose }) => {
  const isOn = entity.state === 'on';
  const dimmable = entity.domain === 'light' && Boolean(entity.dimmable);
  const initialPct = isOn ? (entity.brightness_pct ?? 100) : 0;
  const [pct, setPct] = useState(initialPct);
  const minK = entity.min_color_temp_kelvin ?? 2000;
  const maxK = entity.max_color_temp_kelvin ?? 6500;
  const [kelvin, setKelvin] = useState(entity.color_temp_kelvin ?? 2700);

  const pillRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latestPctRef = useRef(initialPct);

  useEffect(() => {
    if (!draggingRef.current) {
      const next = entity.state === 'on' ? (entity.brightness_pct ?? 100) : 0;
      setPct(next);
      latestPctRef.current = next;
    }
  }, [entity.state, entity.brightness_pct]);

  useEffect(() => {
    if (entity.color_temp_kelvin != null) setKelvin(entity.color_temp_kelvin);
  }, [entity.color_temp_kelvin]);

  const accentRgb = getLightAccentRgb(entity);
  const iconKey = resolveEntityIconKey(entity, meta);
  const title = getDisplayName(entity, meta);

  const commitBrightness = useCallback(
    (nextPct: number) => {
      if (nextPct <= 0) {
        onCall(entity, 'turn_off', undefined, { state: 'off', brightness_pct: 0 });
      } else {
        onCall(
          entity,
          'turn_on',
          dimmable ? { brightness_pct: nextPct } : undefined,
          { state: 'on', brightness_pct: dimmable ? nextPct : undefined }
        );
      }
    },
    [entity, dimmable, onCall]
  );

  const calcVerticalPct = (clientY: number) => {
    const rect = pillRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return latestPctRef.current;
    const ratio = 1 - (clientY - rect.top) / rect.height;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  };

  const startVerticalDrag = (clientY: number) => {
    if (!dimmable) return;
    draggingRef.current = true;
    const p = calcVerticalPct(clientY);
    latestPctRef.current = p;
    setPct(p);

    const onMove = (ev: MouseEvent) => {
      const next = calcVerticalPct(ev.clientY);
      latestPctRef.current = next;
      setPct(next);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 0) return;
      ev.preventDefault();
      const next = calcVerticalPct(ev.touches[0].clientY);
      latestPctRef.current = next;
      setPct(next);
    };
    const onEnd = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      commitBrightness(latestPctRef.current);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  };

  const applyKelvin = (k: number) => {
    const clamped = Math.max(minK, Math.min(maxK, Math.round(k)));
    setKelvin(clamped);
    onCall(
      entity,
      'turn_on',
      { color_temp_kelvin: clamped },
      { state: 'on', color_temp_kelvin: clamped, color_mode: 'color_temp' }
    );
  };

  const applyRgb = (rgb: [number, number, number]) => {
    onCall(
      entity,
      'turn_on',
      { rgb_color: rgb },
      { state: 'on', rgb_color: rgb, color_mode: 'rgb' }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[32px] border p-6 shadow-2xl flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors"
              style={{
                backgroundColor: isOn ? rgbCss(accentRgb, 0.22) : 'var(--control-bg)',
                color: isOn ? rgbCss(accentRgb) : 'var(--ink-muted)'
              }}
            >
              <HomeDeviceIcon iconKey={iconKey} state={entity.state} active={isOn} className="w-6 h-6" />
            </span>
            <div className="min-w-0">
              <div className="text-[17px] font-semibold th-ink truncate">{title}</div>
              <div className="text-[12.5px] th-ink-muted">
                {!isOn
                  ? 'Off'
                  : dimmable
                    ? `${pct}% brightness${entity.color_temp_kelvin && entity.color_mode === 'color_temp' ? ` · ${entity.color_temp_kelvin}K` : ''}`
                    : 'On'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {onCustomize && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCustomize();
                }}
                className="w-9 h-9 rounded-full th-control flex items-center justify-center cursor-pointer"
                title="Customize icon & name"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full th-control flex items-center justify-center cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Apple Home Vertical Pill Dimmer or Large Toggle */}
        <div className="flex flex-col items-center gap-4 py-1">
          {dimmable ? (
            <>
              <div
                ref={pillRef}
                onMouseDown={(ev) => {
                  if (ev.button === 0) startVerticalDrag(ev.clientY);
                }}
                onTouchStart={(ev) => {
                  if (ev.touches.length === 1) startVerticalDrag(ev.touches[0].clientY);
                }}
                className="relative w-28 h-56 rounded-[36px] overflow-hidden cursor-ns-resize select-none border shadow-inner"
                style={{
                  touchAction: 'none',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.07)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div
                  className="absolute inset-x-0 bottom-0 transition-[height] duration-75"
                  style={{
                    height: `${pct}%`,
                    background: `linear-gradient(180deg, ${rgbCss(accentRgb, 0.95)}, ${rgbCss(accentRgb, 0.72)})`,
                    boxShadow: pct > 0 ? `0 -10px 30px ${rgbCss(accentRgb, 0.45)}` : 'none'
                  }}
                />
                <div className="relative z-10 h-full flex flex-col items-center justify-between py-4 pointer-events-none">
                  <span
                    className={`text-[18px] font-bold tabular-nums ${
                      pct > 72 ? 'text-white drop-shadow' : 'th-ink'
                    }`}
                  >
                    {pct === 0 ? 'Off' : `${pct}%`}
                  </span>
                  <div
                    className={`w-10 h-1.5 rounded-full ${
                      pct > 15 ? 'bg-white/60' : 'bg-slate-400/40'
                    }`}
                  />
                </div>
              </div>

              {/* Quick Brightness Presets */}
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                {[0, 25, 50, 75, 100].map((v) => {
                  const active = (v === 0 && !isOn) || (isOn && Math.abs(pct - v) <= 3);
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        setPct(v);
                        commitBrightness(v);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-all ${
                        active ? 'text-white shadow-sm' : 'th-control'
                      }`}
                      style={active ? { backgroundColor: v === 0 ? '#475569' : rgbCss(accentRgb) } : undefined}
                    >
                      {v === 0 ? 'Off' : `${v}%`}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() =>
                onCall(entity, 'toggle', undefined, { state: isOn ? 'off' : 'on' })
              }
              className="w-32 h-32 rounded-[36px] flex flex-col items-center justify-center gap-2 cursor-pointer transition-all active:scale-95 border shadow-md"
              style={{
                backgroundColor: isOn ? rgbCss(accentRgb, 0.92) : 'var(--control-bg)',
                borderColor: isOn ? rgbCss(accentRgb) : 'var(--border-color)',
                color: isOn ? '#ffffff' : 'var(--ink-primary)'
              }}
            >
              <Power className="w-9 h-9" />
              <span className="text-[14px] font-bold">{isOn ? 'Turn Off' : 'Turn On'}</span>
            </button>
          )}
        </div>

        {/* Color Temperature Controls */}
        {entity.supports_color_temp && (
          <div className="space-y-2.5 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <div className="flex items-center justify-between text-[12px] font-semibold th-ink-secondary">
              <span>Color Temperature</span>
              <span className="tabular-nums th-ink-muted">{kelvin}K</span>
            </div>
            <input
              type="range"
              min={minK}
              max={maxK}
              step={100}
              value={kelvin}
              onChange={(ev) => setKelvin(Number(ev.target.value))}
              onMouseUp={() => applyKelvin(kelvin)}
              onTouchEnd={() => applyKelvin(kelvin)}
              className="w-full h-3 rounded-full appearance-none cursor-pointer"
              style={{
                background: 'linear-gradient(90deg, #ff9329 0%, #ffd28a 40%, #fff7eb 65%, #cfe7ff 100%)'
              }}
            />
            <div className="grid grid-cols-4 gap-1.5">
              {KELVIN_PRESETS.map((kp) => {
                const rgb = kelvinToRgb(kp.kelvin);
                const selected =
                  entity.color_mode === 'color_temp' && Math.abs(kelvin - kp.kelvin) < 250;
                return (
                  <button
                    key={kp.label}
                    type="button"
                    onClick={() => applyKelvin(kp.kelvin)}
                    className={`py-1.5 px-2 rounded-xl text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                      selected ? 'ring-2 ring-amber-400' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--control-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-black/10 shrink-0"
                      style={{ backgroundColor: rgbCss(rgb) }}
                    />
                    <span className="th-ink">{kp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Color Picker Swatches */}
        {entity.supports_color && (
          <div className="space-y-2.5 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <div className="flex items-center justify-between text-[12px] font-semibold th-ink-secondary">
              <span>Color</span>
              <label className="inline-flex items-center gap-1.5 text-[11.5px] cursor-pointer th-ink-muted hover:th-ink">
                <span>Custom</span>
                <input
                  type="color"
                  value={rgbToHex(entity.rgb_color || accentRgb)}
                  onChange={(ev) => applyRgb(hexToRgb(ev.target.value))}
                  className="w-6 h-6 rounded-full cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            </div>
            <div className="grid grid-cols-8 gap-2">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.label}
                  type="button"
                  title={sw.label}
                  onClick={() => applyRgb(sw.rgb)}
                  className="w-9 h-9 rounded-full cursor-pointer border-2 border-white/70 shadow-sm hover:scale-110 active:scale-95 transition-transform"
                  style={{ backgroundColor: rgbCss(sw.rgb) }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Light Effects */}
        {entity.effect_list && entity.effect_list.length > 0 && (
          <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <div className="text-[12px] font-semibold th-ink-secondary flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Effects
            </div>
            <div className="flex flex-wrap gap-1.5">
              {entity.effect_list.map((eff) => {
                const selected = entity.effect === eff;
                return (
                  <button
                    key={eff}
                    type="button"
                    onClick={() =>
                      onCall(entity, 'turn_on', { effect: eff }, { state: 'on', effect: eff })
                    }
                    className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                      selected ? 'text-white' : 'th-control'
                    }`}
                    style={selected ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                  >
                    {eff}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
