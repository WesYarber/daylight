import React from 'react';
import { BatteryCharging, Clock, Gauge, PlugZap, Thermometer, Zap } from 'lucide-react';
import type { HomeControlMeta, HomeEntity } from '../../types';
import { getDisplayName } from './homeHelpers';

export interface EvChargerCardProps {
  e: HomeEntity;
  meta?: HomeControlMeta;
  isDark: boolean;
  editing?: boolean;
  editChrome?: React.ReactNode;
}

const WALL_CONNECTOR_STATUS: Record<string, string> = {
  not_connected: 'Unplugged',
  connected: 'Plugged In',
  ready: 'Plugged In · Ready',
  negotiating: 'Connecting…',
  waiting_car: 'Plugged In · Standby',
  charging: 'Charging',
  charging_reduced: 'Charging · Reduced',
  charging_finished: 'Charge Complete',
  booting: 'Starting Up',
  error: 'Charger Alert'
};

function formatEnergy(kwh: number | null | undefined): string {
  if (kwh == null || !Number.isFinite(kwh)) return '—';
  if (kwh >= 1000) return `${(kwh / 1000).toFixed(1)} MWh`;
  return `${kwh.toFixed(1)} kWh`;
}

/** Crisp minimalist EV + Wall Connector glyph */
export const EvChargerSvg: React.FC<{ charging?: boolean; connected?: boolean; className?: string }> = ({
  charging,
  connected,
  className = 'w-6 h-6'
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {/* Wall Connector monolith */}
    <rect
      x="3.5"
      y="3.5"
      width="9.5"
      height="17"
      rx="2.6"
      fill={charging ? 'currentColor' : 'none'}
      fillOpacity={charging ? '0.18' : '0'}
      stroke="currentColor"
      strokeWidth="1.75"
    />
    {/* Glowing vertical status bar on Wall Connector */}
    <line
      x1="8.25"
      y1="7"
      x2="8.25"
      y2="12.5"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      opacity={charging || connected ? '1' : '0.45'}
    />
    {/* Charging cord & plug nozzle */}
    <path
      d="M13 8.5h2.5a2 2 0 0 1 2 2v5.8a1.7 1.7 0 0 0 3.4 0V9.5l-1.3-1.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M18.6 6.2V8.2M20.8 6.8V8.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const EvChargerCard: React.FC<EvChargerCardProps> = ({
  e,
  meta,
  isDark,
  editing,
  editChrome
}) => {
  const title = getDisplayName(e, meta);
  const isVehicle = e.ev_kind === 'vehicle';
  const charging = Boolean(e.charging || e.state === 'charging');
  const connected = Boolean(e.vehicle_connected || charging || e.state === 'connected');

  const powerKw = e.charge_rate_kw ?? 0;
  const maxKw = 11.5; // Gen 3 Wall Connector 48A @ 240V
  const powerPct = Math.max(0, Math.min(100, Math.round((powerKw / maxKw) * 100)));

  const statusText = isVehicle
    ? charging
      ? 'Charging'
      : 'Parked'
    : WALL_CONNECTOR_STATUS[e.charger_status || ''] ||
      (charging ? 'Charging' : connected ? 'Plugged In' : 'Unplugged');

  const ambientGlow = charging
    ? isDark
      ? 'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.24), transparent 64%)'
      : 'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.15), transparent 64%)'
    : connected
      ? isDark
        ? 'radial-gradient(circle at 20% 20%, rgba(56, 189, 248, 0.14), transparent 64%)'
        : 'radial-gradient(circle at 20% 20%, rgba(14, 165, 233, 0.09), transparent 64%)'
      : 'none';

  const estSessionMiles =
    e.session_kwh != null && e.session_kwh > 0.2 ? Math.round(e.session_kwh * 3.5) : null;

  return (
    <div
      data-entity={e.entity_id}
      className={`relative h-full rounded-[28px] border p-5 flex flex-col justify-between gap-4 overflow-hidden transition-all ${
        e.available ? '' : 'opacity-55'
      } ${editing ? 'ring-2 ring-sky-400/50' : ''}`}
      style={{
        backgroundColor: 'var(--surface-bg)',
        backgroundImage: ambientGlow,
        borderColor: charging
          ? 'rgba(16, 185, 129, 0.45)'
          : connected
            ? 'rgba(56, 189, 248, 0.32)'
            : 'var(--border-color)',
        boxShadow: isDark
          ? '0 12px 32px -12px rgba(0,0,0,0.5)'
          : '0 10px 28px -12px rgba(15,23,42,0.12)'
      }}
    >
      {editChrome}

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-all ${
              charging
                ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                : connected
                  ? 'bg-sky-500/15 text-sky-500'
                  : 'th-control th-ink-muted'
            }`}
          >
            <EvChargerSvg charging={charging} connected={connected} className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="text-[15.5px] font-semibold th-ink truncate">{title}</div>
            <div className="flex items-center gap-1.5 text-[12px] th-ink-muted">
              <span
                className={`w-2 h-2 rounded-full ${
                  charging
                    ? 'bg-emerald-500 animate-pulse'
                    : connected
                      ? 'bg-sky-400'
                      : 'bg-slate-400'
                }`}
              />
              <span>{statusText}</span>
            </div>
          </div>
        </div>

        {/* Live Status Pill */}
        <div
          className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 ${
            charging
              ? 'bg-emerald-500/15 text-emerald-500'
              : connected
                ? 'bg-sky-500/15 text-sky-500'
                : 'th-control th-ink-muted'
          }`}
        >
          {charging ? <Zap className="w-3.5 h-3.5 fill-current" /> : <PlugZap className="w-3.5 h-3.5" />}
          <span>{charging ? `${powerKw.toFixed(1)} kW` : connected ? 'Connected' : 'Idle'}</span>
        </div>
      </div>

      {/* Main Visualization */}
      {isVehicle && e.battery_level != null ? (
        /* Vehicle Battery + Limit Bar Visualization */
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span className="text-[38px] font-light leading-none th-ink tabular-nums">
                {e.battery_level}%
              </span>
              {e.range_miles != null && (
                <span className="text-[13.5px] font-medium th-ink-muted tabular-nums">
                  {e.range_miles} {e.range_unit || 'mi'}
                </span>
              )}
            </div>
            {e.charge_limit != null && (
              <span className="text-[11.5px] font-semibold th-ink-muted">
                Limit {e.charge_limit}%
              </span>
            )}
          </div>

          <div
            className="relative h-5 rounded-full overflow-hidden border"
            style={{
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(4, Math.min(100, e.battery_level))}%`,
                background: charging
                  ? 'linear-gradient(90deg, #10b981, #34d399)'
                  : e.battery_level <= 20
                    ? 'linear-gradient(90deg, #f43f5e, #fb923c)'
                    : 'linear-gradient(90deg, #0ea5e9, #38bdf8)'
              }}
            />
            {e.charge_limit != null && (
              <div
                className="absolute inset-y-0 w-0.5 bg-white/90 shadow"
                style={{ left: `${Math.min(99, Math.max(1, e.charge_limit))}%` }}
                title={`Charge limit ${e.charge_limit}%`}
              />
            )}
          </div>

          {charging && (e.time_to_full || e.charge_rate_mph != null) && (
            <div className="flex flex-wrap items-center gap-3 text-[12px] text-emerald-500 font-medium">
              {e.charge_rate_mph != null && (
                <span className="inline-flex items-center gap-1">
                  <Gauge className="w-3.5 h-3.5" /> +{e.charge_rate_mph} mi/hr
                </span>
              )}
              {e.time_to_full && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {e.time_to_full} remaining
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Wall Connector Power Flow + Session Visualization */
        <div className="space-y-3">
          {/* Power Rate Bar */}
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span
                  className={`text-[34px] font-light leading-none ${
                    charging ? 'text-emerald-500' : 'th-ink'
                  }`}
                >
                  {powerKw.toFixed(1)}
                </span>
                <span className="text-[13px] font-semibold th-ink-muted">kW</span>
              </div>
              <div className="text-[12px] th-ink-muted tabular-nums">
                {e.current_a != null ? `${e.current_a} A` : '0 A'}
                {e.voltage_v != null ? ` · ${e.voltage_v} V` : ''}
              </div>
            </div>

            <div
              className="h-3 rounded-full overflow-hidden border"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${charging ? Math.max(6, powerPct) : connected ? 4 : 0}%`,
                  background: charging
                    ? 'linear-gradient(90deg, #10b981, #34d399)'
                    : 'rgba(56, 189, 248, 0.55)'
                }}
              />
            </div>
          </div>

          {/* Clean Metric Pills */}
          <div className="grid grid-cols-3 gap-2">
            <div
              className="rounded-2xl px-3 py-2 border"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider th-ink-muted flex items-center gap-1">
                <BatteryCharging className="w-3 h-3 text-emerald-500" /> Session
              </div>
              <div className="text-[14px] font-semibold th-ink tabular-nums mt-0.5">
                {formatEnergy(e.session_kwh)}
              </div>
              {estSessionMiles != null && (
                <div className="text-[10.5px] th-ink-muted">~{estSessionMiles} mi</div>
              )}
            </div>

            <div
              className="rounded-2xl px-3 py-2 border"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider th-ink-muted flex items-center gap-1">
                <Zap className="w-3 h-3 text-sky-500" /> Lifetime
              </div>
              <div className="text-[14px] font-semibold th-ink tabular-nums mt-0.5">
                {formatEnergy(e.lifetime_kwh)}
              </div>
              <div className="text-[10.5px] th-ink-muted">Delivered</div>
            </div>

            <div
              className="rounded-2xl px-3 py-2 border"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider th-ink-muted flex items-center gap-1">
                <Thermometer className="w-3 h-3 text-amber-500" /> Handle
              </div>
              <div className="text-[14px] font-semibold th-ink tabular-nums mt-0.5">
                {e.handle_temp != null ? `${e.handle_temp}${e.handle_temp_unit || '°F'}` : '—'}
              </div>
              <div className="text-[10.5px] th-ink-muted">Temp</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
