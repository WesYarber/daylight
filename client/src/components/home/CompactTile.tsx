import React from 'react';
import { House, Pause, Play } from 'lucide-react';
import type { HomeControlMeta, HomeEntity } from '../../types';
import { getDisplayName, prettyEntityState } from './homeHelpers';
import { EvChargerSvg, WALL_CONNECTOR_STATUS } from './EvChargerCard';

/** Pixel size a tile is actually given on the grid. */
export interface TileBox {
  w: number;
  h: number;
}

export interface GaugeTick {
  at: number; // 0..1 along the arc
  color: string; // or 'ink' for the theme's text colour
}

export interface GaugeSpec {
  pct: number; // 0..1 filled
  color: string;
  center: React.ReactNode;
  ticks?: GaugeTick[];
}

/**
 * Apple-Watch-style gauge: a 270° arc open at the bottom, filled clockwise.
 * The number sits in the middle as HTML so it stays crisp at any size.
 */
export const RadialGauge: React.FC<{
  size: number;
  gauge: GaugeSpec;
  isDark: boolean;
}> = ({ size, gauge, isDark }) => {
  const r = 40;
  const stroke = 9;
  const C = 2 * Math.PI * r;
  const L = C * 0.75;
  const pct = Math.max(0, Math.min(1, gauge.pct));
  const track = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';
  const tickAt = (t: number) => {
    const a = ((135 + 270 * Math.max(0, Math.min(1, t))) * Math.PI) / 180;
    const p = (rr: number) => [50 + rr * Math.cos(a), 50 + rr * Math.sin(a)];
    const [x1, y1] = p(r - 7.5);
    const [x2, y2] = p(r + 7.5);
    return { x1, y1, x2, y2 };
  };
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <g transform="rotate(135 50 50)">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={track}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${L} ${C}`}
          />
          {pct > 0.005 && (
            <circle
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={gauge.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${L * pct} ${C}`}
              style={{ transition: 'stroke-dasharray 0.5s ease' }}
            />
          )}
        </g>
        {(gauge.ticks || []).map((t, i) => {
          const c = tickAt(t.at);
          return (
            <line
              key={i}
              {...c}
              stroke={isDark ? '#0b1220' : '#ffffff'}
              strokeWidth={5}
              strokeLinecap="round"
            />
          );
        })}
        {(gauge.ticks || []).map((t, i) => {
          const c = tickAt(t.at);
          return (
            <line
              key={`c${i}`}
              {...c}
              stroke={t.color === 'ink' ? (isDark ? '#f8fafc' : '#0f172a') : t.color}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
      <div
        className="absolute inset-0 flex items-center justify-center th-ink font-semibold tabular-nums leading-none"
        style={{ fontSize: Math.max(11, Math.round(size * 0.25)) }}
      >
        {gauge.center}
      </div>
    </div>
  );
};

/** Number with a smaller unit, for the middle of a gauge. */
export const GaugeValue: React.FC<{ value: React.ReactNode; unit?: string }> = ({ value, unit }) => (
  <span className="inline-flex items-baseline">
    <span>{value}</span>
    {unit && <span style={{ fontSize: '0.55em' }} className="th-ink-muted font-semibold ml-px">{unit}</span>}
  </span>
);

export interface CompactAction {
  label: string;
  icon: React.ReactNode;
  color: string;
  onClick: () => void;
}

export interface CompactModel {
  title: string;
  status: string;
  gauge: GaugeSpec;
  action?: CompactAction;
  borderColor?: string;
  glow?: string;
}

/**
 * The small form of a rich card (thermostat, vacuum, car, charger). It picks a
 * side-by-side layout for short or wide tiles and a stacked one for squares.
 */
export const CompactTile: React.FC<{
  model: CompactModel;
  box: TileBox;
  isDark: boolean;
  available: boolean;
  editing?: boolean;
  editChrome?: React.ReactNode;
  busy?: boolean;
  onOpen?: () => void;
  entityId: string;
}> = ({ model, box, isDark, available, editing, editChrome, busy, onOpen, entityId }) => {
  // The edit toolbar floats over the tile, so it doesn't change the layout.
  const innerH = box.h;
  const row = innerH < 120 || box.w >= innerH * 1.55;
  const pad = innerH < 90 ? 10 : 14;
  const showStatus = row ? innerH >= 64 : innerH >= 172;
  const textH = showStatus ? 38 : 20;
  const gaugeSize = row
    ? Math.max(36, Math.min(innerH - pad * 2, 112))
    : Math.max(44, Math.min(box.w - pad * 2, innerH - pad * 2 - textH - 6, 150));
  const actionFits = row ? box.w - gaugeSize - pad * 2 >= 150 : box.w >= 130;
  const action = !editing && available && actionFits ? model.action : undefined;

  const actionBtn = action && (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        action.onClick();
      }}
      className={`${row ? 'w-10 h-10' : 'absolute top-2.5 right-2.5 w-9 h-9'} rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition-transform`}
      style={{ backgroundColor: action.color, color: '#fff' }}
      title={action.label}
      aria-label={action.label}
    >
      {busy ? (
        <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
      ) : (
        action.icon
      )}
    </button>
  );

  return (
    <div
      data-entity={entityId}
      onClick={() => !editing && available && onOpen?.()}
      className={`relative h-full rounded-[24px] border overflow-hidden select-none transition-all flex flex-col ${
        available ? (editing ? 'ring-1 ring-sky-400/40' : 'cursor-pointer active:scale-[0.98]') : 'opacity-55'
      }`}
      style={{
        padding: pad,
        backgroundColor: 'var(--surface-bg)',
        backgroundImage: model.glow,
        borderColor: model.borderColor || 'var(--border-color)',
        boxShadow: isDark ? '0 8px 24px -12px rgba(0,0,0,0.45)' : '0 6px 20px -12px rgba(15,23,42,0.1)'
      }}
    >
      {editChrome}
      {row ? (
        <div className="flex-1 min-h-0 flex items-center gap-3">
          <RadialGauge size={gaugeSize} gauge={model.gauge} isDark={isDark} />
          <div className="min-w-0 flex-1">
            <div className="text-[14.5px] font-semibold th-ink truncate">{model.title}</div>
            {showStatus && <div className="text-[12px] th-ink-muted truncate">{model.status}</div>}
          </div>
          {actionBtn}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5">
          <RadialGauge size={gaugeSize} gauge={model.gauge} isDark={isDark} />
          <div className="w-full text-center min-w-0">
            <div className="text-[13.5px] font-semibold th-ink truncate">{model.title}</div>
            {showStatus && <div className="text-[11.5px] th-ink-muted truncate">{model.status}</div>}
          </div>
          {actionBtn}
        </div>
      )}
    </div>
  );
};

// ── Per-domain models ──────────────────────────────────────────────────────

const GREEN = '#10b981';
const SKY = '#38bdf8';
const RED = '#f43f5e';
const ORANGE = '#f97316';
const SLATE = '#94a3b8';

const HVAC_LABELS: Record<string, string> = {
  off: 'Off',
  heat: 'Heat',
  cool: 'Cool',
  heat_cool: 'Auto',
  auto: 'Auto',
  dry: 'Dry',
  fan_only: 'Fan'
};

function fmtTemp(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return String(Math.round(v * 2) / 2).replace(/\.0$/, '');
}

export function thermostatModel(e: HomeEntity, meta?: HomeControlMeta): CompactModel {
  const isC = (e.unit || '').includes('C');
  const lo = isC ? 12 : 50;
  const hi = isC ? 30 : 88;
  const pos = (v: number) => (v - lo) / (hi - lo);
  const cur = e.current_temperature;
  const action = e.hvac_action || '';
  const color =
    e.state === 'off' ? SLATE : action === 'heating' ? ORANGE : action === 'cooling' ? SKY : '#a78bfa';
  const ticks: GaugeTick[] = [];
  let target = '';
  if (e.target_temperature != null) {
    ticks.push({ at: pos(e.target_temperature), color: e.state === 'cool' ? SKY : ORANGE });
    target = `Set ${fmtTemp(e.target_temperature)}°`;
  } else if (e.target_temp_low != null && e.target_temp_high != null) {
    ticks.push({ at: pos(e.target_temp_low), color: ORANGE }, { at: pos(e.target_temp_high), color: SKY });
    target = `${fmtTemp(e.target_temp_low)}–${fmtTemp(e.target_temp_high)}°`;
  }
  const mode = HVAC_LABELS[e.state] || prettyEntityState(e);
  const doing = action === 'heating' ? 'Heating' : action === 'cooling' ? 'Cooling' : mode;
  return {
    title: getDisplayName(e, meta),
    status: e.state === 'off' ? 'Off' : [doing, target].filter(Boolean).join(' · '),
    gauge: {
      pct: cur != null ? pos(cur) : 0,
      color,
      ticks: e.state === 'off' ? [] : ticks,
      center: <GaugeValue value={fmtTemp(cur)} unit="°" />
    }
  };
}

export function vacuumModel(
  e: HomeEntity,
  meta: HomeControlMeta | undefined,
  onCall: (e: HomeEntity, service: string, data?: undefined, optimistic?: Partial<HomeEntity>) => void
): CompactModel {
  const cleaning = e.state === 'cleaning';
  const returning = e.state === 'returning';
  const err = e.state === 'error' || Boolean(e.vacuum_error);
  const battery = e.battery_level ?? null;
  const showProgress = cleaning && e.cleaning_progress != null;
  const value = showProgress ? e.cleaning_progress! : battery;
  const color = err ? RED : cleaning || returning ? SKY : e.charging ? GREEN : SLATE;
  let status = e.status_detail ? e.status_detail.replace(/_/g, ' ') : prettyEntityState(e);
  status = status.charAt(0).toUpperCase() + status.slice(1);
  if (cleaning && e.current_room) status = `Cleaning ${e.current_room}`;
  return {
    title: getDisplayName(e, meta),
    status,
    borderColor: cleaning ? 'rgba(56,189,248,0.42)' : err ? 'rgba(244,63,94,0.45)' : undefined,
    gauge: {
      pct: value != null ? value / 100 : 0,
      color,
      center: value != null ? <GaugeValue value={Math.round(value)} unit="%" /> : <House className="w-1/3 h-1/3" />
    },
    action: cleaning
      ? {
          label: 'Pause',
          icon: <Pause className="w-4 h-4 fill-current" />,
          color: '#0ea5e9',
          onClick: () => onCall(e, 'pause', undefined, { state: 'paused' })
        }
      : {
          label: 'Clean',
          icon: <Play className="w-4 h-4 fill-current ml-0.5" />,
          color: GREEN,
          onClick: () => onCall(e, 'start', undefined, { state: 'cleaning' })
        }
  };
}

export function evModel(e: HomeEntity, meta?: HomeControlMeta): CompactModel {
  const charging = Boolean(e.charging || e.state === 'charging');
  const title = getDisplayName(e, meta);
  if (e.ev_kind === 'vehicle') {
    const bat = e.battery_level;
    const low = bat != null && bat <= 20;
    return {
      title,
      status: charging
        ? [e.charge_rate_kw ? `${e.charge_rate_kw} kW` : 'Charging', e.time_to_full].filter(Boolean).join(' · ')
        : e.charge_limit != null
          ? `Limit ${e.charge_limit}%`
          : 'Parked',
      borderColor: charging ? 'rgba(16,185,129,0.45)' : undefined,
      gauge: {
        pct: bat != null ? bat / 100 : 0,
        color: charging ? GREEN : low ? RED : SKY,
        ticks: e.charge_limit != null ? [{ at: e.charge_limit / 100, color: 'ink' }] : [],
        center: bat != null ? <GaugeValue value={bat} unit="%" /> : '—'
      }
    };
  }
  const connected = Boolean(e.vehicle_connected || charging || e.state === 'connected');
  const kw = e.charge_rate_kw ?? 0;
  return {
    title,
    status:
      WALL_CONNECTOR_STATUS[e.charger_status || ''] ||
      (charging ? 'Charging' : connected ? 'Plugged In' : 'Unplugged'),
    borderColor: charging ? 'rgba(16,185,129,0.45)' : connected ? 'rgba(56,189,248,0.32)' : undefined,
    gauge: {
      pct: charging ? Math.max(0.04, kw / 11.5) : 0,
      color: GREEN,
      center: charging ? (
        <GaugeValue value={kw.toFixed(1)} unit="kW" />
      ) : (
        <span style={{ color: connected ? SKY : SLATE }} className="w-[42%] h-[42%] flex">
          <EvChargerSvg connected={connected} className="w-full h-full" />
        </span>
      )
    }
  };
}
