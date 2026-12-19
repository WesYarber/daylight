import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Minus, Pause, Play, Plus, Snowflake, Thermometer, Zap } from 'lucide-react';
import type { DisplayDevice, HomeControlMeta, HomeEntity, HomeLayoutConfig } from '../../types';
import { api } from '../../api';
import {
  getDisplayName,
  getLightAccentRgb,
  groupVacuumRoutines,
  isEntityActive,
  isLightLike,
  prettyEntityState,
  resolveEntityIconKey,
  rgbCss,
  stripParentPrefix
} from './homeHelpers';
import { HomeDeviceIcon } from './HomeIcons';
import { ThermostatDialCard } from './ThermostatDialCard';

const POLL_MS = 8000;
const EMPTY_LAYOUT: HomeLayoutConfig = { meta: {}, groupByRoom: false };

function useHomeWidgetState(device?: DisplayDevice | null) {
  const [entities, setEntities] = useState<HomeEntity[]>([]);
  const [layout, setLayout] = useState<HomeLayoutConfig>(EMPTY_LAYOUT);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pendingRef = useRef<Map<string, { patch: Partial<HomeEntity>; until: number }>>(new Map());

  const customDeviceId = device?.profile?.homeMode === 'custom' ? device.id : undefined;

  const load = useCallback(async () => {
    try {
      const [res, cfg] = await Promise.all([
        api.getHomeEntities('pinned', customDeviceId),
        api.getHomeConfig().catch(() => null)
      ]);
      const now = Date.now();
      setConfigured(res.configured);
      if (customDeviceId && device?.profile?.homeLayout) {
        setLayout(device.profile.homeLayout);
      } else if (cfg?.layout) {
        setLayout(cfg.layout);
      }
      setEntities(
        res.entities.map((e) => {
          const p = pendingRef.current.get(e.entity_id);
          if (p && p.until > now) return { ...e, ...p.patch };
          pendingRef.current.delete(e.entity_id);
          return e;
        })
      );
    } catch {
      // ignore offline
    }
  }, [customDeviceId, device?.profile?.homeLayout]);

  useEffect(() => {
    load();
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  const call = useCallback(
    async (
      e: HomeEntity,
      service: string,
      data?: Record<string, number | string | number[]>,
      optimistic?: Partial<HomeEntity>
    ) => {
      setBusy(e.entity_id);
      if (optimistic) {
        pendingRef.current.set(e.entity_id, { patch: optimistic, until: Date.now() + 6000 });
        setEntities((prev) =>
          prev.map((x) => (x.entity_id === e.entity_id ? { ...x, ...optimistic } : x))
        );
      }
      try {
        await api.callHomeService(e.domain, service, e.entity_id, data);
      } catch {
        pendingRef.current.delete(e.entity_id);
      } finally {
        setBusy(null);
        window.setTimeout(load, 700);
      }
    },
    [load]
  );

  return { entities, layout, configured, busy, call };
}

export const TodayHomeControlsWidget: React.FC<{
  isDark: boolean;
  device?: DisplayDevice | null;
  onOpenHome: () => void;
}> = ({ isDark, device, onOpenHome }) => {
  const { entities, layout, configured, busy, call } = useHomeWidgetState(device);
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef<number | null>(null);

  const { topLevel, vacuumRoutines } = useMemo(() => {
    const g = groupVacuumRoutines(entities);
    return {
      topLevel: g.topLevel.filter((e) => !layout.meta[e.entity_id]?.hidden),
      vacuumRoutines: g.vacuumRoutines
    };
  }, [entities, layout.meta]);

  if (configured === false || (configured && topLevel.length === 0)) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-4">
        <div className="text-[13px] th-ink-muted">
          {configured === false
            ? 'Connect Home Assistant in Settings to control your home here.'
            : 'Add smart home controls on the Home tab to see them here.'}
        </div>
        <button
          type="button"
          onClick={onOpenHome}
          className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold text-white cursor-pointer"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          Open Home
        </button>
      </div>
    );
  }

  const tapTile = (e: HomeEntity) => {
    if (!e.available) return;
    if (e.domain === 'light' || e.domain === 'switch' || e.domain === 'fan' || e.domain === 'input_boolean') {
      call(e, 'toggle', undefined, { state: e.state === 'on' ? 'off' : 'on' });
    } else if (e.domain === 'cover') {
      if (armed !== e.entity_id) {
        setArmed(e.entity_id);
        if (armTimer.current) window.clearTimeout(armTimer.current);
        armTimer.current = window.setTimeout(() => setArmed(null), 4000);
        return;
      }
      setArmed(null);
      call(
        e,
        e.state === 'open' || e.state === 'opening' ? 'close_cover' : 'open_cover',
        undefined,
        { state: e.state === 'open' || e.state === 'opening' ? 'closing' : 'opening' }
      );
    } else if (e.domain === 'lock' && e.state !== 'locked') {
      call(e, 'lock', undefined, { state: 'locking' });
    } else if (e.domain === 'scene' || e.domain === 'script') {
      call(e, 'turn_on');
    } else if (e.domain === 'button') {
      call(e, 'press');
    } else if (e.domain === 'media_player') {
      call(e, 'media_play_pause');
    } else if (e.domain === 'vacuum') {
      call(
        e,
        e.state === 'cleaning' ? 'pause' : 'start',
        undefined,
        { state: e.state === 'cleaning' ? 'paused' : 'cleaning' }
      );
    }
  };

  const bumpClimate = (e: HomeEntity, delta: number) => {
    if (!e.available) return;
    const isC = (e.unit || '').includes('C');
    const step = isC ? 0.5 : 1;
    const gap = isC ? 1.5 : 3;
    const min = e.min_temp ?? 45;
    const max = e.max_temp ?? 95;
    if (e.target_temperature != null) {
      const next = Math.min(max, Math.max(min, Math.round((e.target_temperature + delta * step) / step) * step));
      call(e, 'set_temperature', { temperature: next }, { target_temperature: next });
    } else if (e.target_temp_low != null && e.target_temp_high != null) {
      const nextLow = Math.min(max - gap, Math.max(min, e.target_temp_low + delta * step));
      const nextHigh = Math.min(max, Math.max(nextLow + gap, e.target_temp_high + delta * step));
      call(
        e,
        'set_temperature',
        { target_temp_low: nextLow, target_temp_high: nextHigh },
        { target_temp_low: nextLow, target_temp_high: nextHigh }
      );
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        {topLevel.map((e) => {
          const meta: HomeControlMeta | undefined = layout.meta[e.entity_id];
          const title = getDisplayName(e, meta);

          if (e.domain === 'climate') {
            const action = e.hvac_action || '';
            const heating = action === 'heating' || e.state === 'heat';
            const cooling = action === 'cooling' || e.state === 'cool';
            return (
              <div
                key={e.entity_id}
                className="col-span-2 rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: heating
                    ? 'rgba(249,115,22,0.35)'
                    : cooling
                      ? 'rgba(14,165,233,0.35)'
                      : 'var(--border-color)'
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      heating
                        ? 'bg-orange-500/15 text-orange-500'
                        : cooling
                          ? 'bg-sky-500/15 text-sky-500'
                          : 'th-control th-ink-secondary'
                    }`}
                  >
                    {heating ? (
                      <Flame className="w-4 h-4" />
                    ) : cooling ? (
                      <Snowflake className="w-4 h-4" />
                    ) : (
                      <Thermometer className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold th-ink truncate">{title}</div>
                    <div className="text-[11.5px] th-ink-muted tabular-nums">
                      {e.current_temperature != null ? `Inside ${e.current_temperature}°` : e.state}
                      {e.target_temperature != null
                        ? ` · Set ${e.target_temperature}°`
                        : e.target_temp_low != null && e.target_temp_high != null
                          ? ` · ${e.target_temp_low}–${e.target_temp_high}°`
                          : ''}
                    </div>
                  </div>
                </div>
                {e.state !== 'off' && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => bumpClimate(e, -1)}
                      className="w-8 h-8 rounded-full th-control flex items-center justify-center cursor-pointer active:scale-95"
                      aria-label="Cooler"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => bumpClimate(e, 1)}
                      className="w-8 h-8 rounded-full th-control flex items-center justify-center cursor-pointer active:scale-95"
                      aria-label="Warmer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          }

          if (e.domain === 'vacuum') {
            const cleaning = e.state === 'cleaning';
            const routines = (vacuumRoutines[e.entity_id] || []).filter(
              (r) => !layout.meta[r.entity_id]?.hidden
            );
            return (
              <div
                key={e.entity_id}
                className="col-span-2 rounded-2xl border p-3 space-y-2"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: cleaning ? 'rgba(20,184,166,0.4)' : 'var(--border-color)'
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        cleaning ? 'bg-teal-500 text-white' : 'th-control th-ink-secondary'
                      }`}
                    >
                      <HomeDeviceIcon iconKey="vacuum" state={e.state} active={cleaning} className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold th-ink truncate">{title}</div>
                      <div className="text-[11px] th-ink-muted truncate">
                        {e.current_room ? `${e.current_room} · ` : ''}
                        {e.state}
                        {e.battery_level != null ? ` · ${e.battery_level}%` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => tapTile(e)}
                    className="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                    style={{ backgroundColor: cleaning ? '#f59e0b' : '#0d9488' }}
                  >
                    {cleaning ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                    {cleaning ? 'Pause' : 'Clean'}
                  </button>
                </div>
                {routines.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {routines.slice(0, 4).map((r) => (
                      <button
                        key={r.entity_id}
                        type="button"
                        onClick={() => call(r, 'press')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold th-control cursor-pointer active:scale-95 truncate max-w-[160px]"
                      >
                        {layout.meta[r.entity_id]?.label || stripParentPrefix(r.name, e.name)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          if (e.domain === 'ev_charger') {
            const charging = Boolean(e.charging || e.state === 'charging');
            const connected = Boolean(e.vehicle_connected || charging);
            return (
              <div
                key={e.entity_id}
                className="col-span-2 rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: charging ? 'rgba(16,185,129,0.4)' : 'var(--border-color)'
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      charging
                        ? 'bg-emerald-500 text-white'
                        : connected
                          ? 'bg-sky-500/15 text-sky-500'
                          : 'th-control th-ink-muted'
                    }`}
                  >
                    <HomeDeviceIcon iconKey="ev_charger" state={e.state} active={charging} className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold th-ink truncate">{title}</div>
                    <div className="text-[11.5px] th-ink-muted tabular-nums">
                      {charging
                        ? `Charging · ${e.charge_rate_kw ?? 0} kW`
                        : connected
                          ? `Plugged in${e.session_kwh != null ? ` · ${e.session_kwh} kWh session` : ''}`
                          : 'Unplugged'}
                    </div>
                  </div>
                </div>
                {charging && <Zap className="w-4 h-4 text-emerald-500 fill-current shrink-0" />}
              </div>
            );
          }

          // Compact Tile (Garage, Lights, Switches, Media, Locks)
          const iconKey = resolveEntityIconKey(e, meta);
          const on = isEntityActive(e);
          const lightLike = isLightLike(e, meta);
          const lightRgb = lightLike ? getLightAccentRgb(e) : ([245, 158, 11] as [number, number, number]);
          const isArmed = armed === e.entity_id;

          return (
            <button
              key={e.entity_id}
              type="button"
              onClick={() => tapTile(e)}
              className={`rounded-2xl border p-2.5 flex items-center gap-2.5 text-left transition-all cursor-pointer active:scale-[0.98] ${
                isArmed ? 'ring-2 ring-amber-500' : ''
              }`}
              style={{
                backgroundColor:
                  lightLike && on
                    ? rgbCss(lightRgb, isDark ? 0.16 : 0.14)
                    : on
                      ? isDark
                        ? 'rgba(56, 189, 248, 0.12)'
                        : 'rgba(22, 119, 179, 0.08)'
                      : 'var(--surface-bg)',
                borderColor: isArmed
                  ? '#f59e0b'
                  : lightLike && on
                    ? rgbCss(lightRgb, 0.4)
                    : 'var(--border-color)'
              }}
            >
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor:
                    lightLike && on
                      ? rgbCss(lightRgb)
                      : on
                        ? 'var(--fab-blue)'
                        : 'var(--control-bg)',
                  color: on ? '#ffffff' : 'var(--ink-secondary)'
                }}
              >
                <HomeDeviceIcon iconKey={iconKey} state={e.state} active={on} className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold th-ink truncate">{title}</div>
                <div className={`text-[11px] truncate ${isArmed ? 'text-amber-500 font-bold' : 'th-ink-muted'}`}>
                  {isArmed
                    ? `Tap to ${e.state === 'open' ? 'close' : 'open'}`
                    : busy === e.entity_id
                      ? 'Sending…'
                      : prettyEntityState(e)}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const TodayThermostatWidget: React.FC<{
  isDark: boolean;
  device?: DisplayDevice | null;
  onOpenHome: () => void;
}> = ({ isDark, device, onOpenHome }) => {
  const { entities, layout, busy, call } = useHomeWidgetState(device);
  const climate = useMemo(
    () => entities.find((e) => e.domain === 'climate' && !layout.meta[e.entity_id]?.hidden) || null,
    [entities, layout.meta]
  );

  if (!climate) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-4">
        <div className="text-[13px] th-ink-muted">No thermostat pinned on the Home tab yet.</div>
        <button
          type="button"
          onClick={onOpenHome}
          className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold text-white cursor-pointer"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          Open Home
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto -mx-1">
      <ThermostatDialCard
        e={climate}
        meta={layout.meta[climate.entity_id]}
        isDark={isDark}
        busy={busy === climate.entity_id}
        onCall={call}
      />
    </div>
  );
};
