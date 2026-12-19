import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Droplets,
  Fan,
  Flame,
  Minus,
  Plus,
  Power,
  RefreshCw,
  Snowflake,
  Thermometer,
  Wind
} from 'lucide-react';
import type { HomeControlMeta, HomeEntity } from '../../types';
import { getDisplayName } from './homeHelpers';

const START_DEG = 135; // bottom-left
const SWEEP_DEG = 270; // clockwise to bottom-right (405 deg)
const CX = 140;
const CY = 140;
const R = 104;

const HVAC_LABEL: Record<string, string> = {
  off: 'Off',
  heat: 'Heat',
  cool: 'Cool',
  heat_cool: 'Auto',
  auto: 'Auto',
  dry: 'Dry',
  fan_only: 'Fan'
};

function polarToXY(deg: number, radius = R): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return {
    x: CX + radius * Math.cos(rad),
    y: CY + radius * Math.sin(rad)
  };
}

function describeArc(startDeg: number, endDeg: number, radius = R): string {
  const clampedEnd = Math.max(startDeg + 0.5, endDeg);
  const start = polarToXY(startDeg, radius);
  const end = polarToXY(clampedEnd, radius);
  const largeArc = clampedEnd - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function pointerToDialDeg(clientX: number, clientY: number, rect: DOMRect): number {
  const x = ((clientX - rect.left) / rect.width) * 280 - CX;
  const y = ((clientY - rect.top) / rect.height) * 280 - CY;
  let deg = (Math.atan2(y, x) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  // Map degrees into [START_DEG, START_DEG + SWEEP_DEG] (135..405)
  if (deg < 90) deg += 360;
  // Dead zone at bottom (45..135): snap to nearest endpoint
  if (deg < START_DEG) {
    return deg < 90 ? START_DEG + SWEEP_DEG : START_DEG;
  }
  if (deg > START_DEG + SWEEP_DEG) {
    return deg - (START_DEG + SWEEP_DEG) < 45 ? START_DEG + SWEEP_DEG : START_DEG;
  }
  return deg;
}

export interface ThermostatDialCardProps {
  e: HomeEntity;
  meta?: HomeControlMeta;
  isDark: boolean;
  busy: boolean;
  editing?: boolean;
  editChrome?: React.ReactNode;
  onCall: (
    e: HomeEntity,
    service: string,
    data?: Record<string, number | string | number[]>,
    optimistic?: Partial<HomeEntity>
  ) => void;
}

export const ThermostatDialCard: React.FC<ThermostatDialCardProps> = ({
  e,
  meta,
  isDark,
  busy,
  editing,
  editChrome,
  onCall
}) => {
  const unit = e.unit || '°';
  const isCelsius = unit.includes('C');
  const step = isCelsius ? 0.5 : 1;
  const gap = isCelsius ? 1.5 : 3;
  const hardMin = e.min_temp ?? (isCelsius ? 10 : 45);
  const hardMax = e.max_temp ?? (isCelsius ? 35 : 95);

  // Comfortable visual range on the dial so handles aren't cramped
  const [scaleMin, scaleMax] = useMemo(() => {
    const defMin = isCelsius ? 12 : 50;
    const defMax = isCelsius ? 30 : 88;
    const vals = [
      e.current_temperature,
      e.target_temperature,
      e.target_temp_low,
      e.target_temp_high
    ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const lo = Math.max(hardMin, Math.min(defMin, ...vals.map((v) => v - 2)));
    const hi = Math.min(hardMax, Math.max(defMax, ...vals.map((v) => v + 2)));
    return [lo, Math.max(lo + 10, hi)];
  }, [e.current_temperature, e.target_temperature, e.target_temp_low, e.target_temp_high, hardMin, hardMax, isCelsius]);

  const isDual = e.target_temperature == null && e.target_temp_low != null && e.target_temp_high != null;
  const isSingle = e.target_temperature != null;
  const isOff = e.state === 'off';

  const [dragTarget, setDragTarget] = useState<'single' | 'low' | 'high' | null>(null);
  const [draftSingle, setDraftSingle] = useState<number | null>(null);
  const [draftLow, setDraftLow] = useState<number | null>(null);
  const [draftHigh, setDraftHigh] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    which: 'single' | 'low' | 'high';
    single: number | null;
    low: number | null;
    high: number | null;
  } | null>(null);

  const displaySingle = draftSingle ?? e.target_temperature ?? null;
  const displayLow = draftLow ?? e.target_temp_low ?? null;
  const displayHigh = draftHigh ?? e.target_temp_high ?? null;

  const snapTemp = useCallback(
    (raw: number) => {
      const clamped = Math.min(hardMax, Math.max(hardMin, raw));
      return Math.round(clamped / step) * step;
    },
    [hardMin, hardMax, step]
  );

  const tempToDeg = useCallback(
    (temp: number) => {
      const ratio = Math.max(0, Math.min(1, (temp - scaleMin) / (scaleMax - scaleMin)));
      return START_DEG + ratio * SWEEP_DEG;
    },
    [scaleMin, scaleMax]
  );

  const degToTemp = useCallback(
    (deg: number) => {
      const ratio = Math.max(0, Math.min(1, (deg - START_DEG) / SWEEP_DEG));
      return snapTemp(scaleMin + ratio * (scaleMax - scaleMin));
    },
    [scaleMin, scaleMax, snapTemp]
  );

  const commitDual = useCallback(
    (nextLow: number, nextHigh: number) => {
      onCall(
        e,
        'set_temperature',
        { target_temp_low: nextLow, target_temp_high: nextHigh },
        { target_temp_low: nextLow, target_temp_high: nextHigh }
      );
    },
    [e, onCall]
  );

  const commitSingle = useCallback(
    (next: number) => {
      onCall(e, 'set_temperature', { temperature: next }, { target_temperature: next });
    },
    [e, onCall]
  );

  const applyDragPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (!dragRef.current || !svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const deg = pointerToDialDeg(clientX, clientY, rect);
      const t = degToTemp(deg);
      const st = dragRef.current;

      if (st.which === 'single') {
        st.single = t;
        setDraftSingle(t);
      } else if (st.which === 'low') {
        const curHigh = st.high ?? e.target_temp_high ?? t + gap;
        const nextLow = Math.min(hardMax - gap, Math.max(hardMin, t));
        const nextHigh = curHigh - nextLow < gap ? Math.min(hardMax, nextLow + gap) : curHigh;
        st.low = nextLow;
        st.high = nextHigh;
        setDraftLow(nextLow);
        setDraftHigh(nextHigh);
      } else if (st.which === 'high') {
        const curLow = st.low ?? e.target_temp_low ?? t - gap;
        const nextHigh = Math.max(hardMin + gap, Math.min(hardMax, t));
        const nextLow = nextHigh - curLow < gap ? Math.max(hardMin, nextHigh - gap) : curLow;
        st.low = nextLow;
        st.high = nextHigh;
        setDraftLow(nextLow);
        setDraftHigh(nextHigh);
      }
    },
    [degToTemp, e.target_temp_high, e.target_temp_low, gap, hardMax, hardMin]
  );

  useEffect(() => {
    if (!dragTarget) return;
    const onMove = (ev: MouseEvent) => {
      ev.preventDefault();
      applyDragPoint(ev.clientX, ev.clientY);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 0) return;
      ev.preventDefault();
      applyDragPoint(ev.touches[0].clientX, ev.touches[0].clientY);
    };
    const onEnd = () => {
      const st = dragRef.current;
      dragRef.current = null;
      setDragTarget(null);
      if (st) {
        if (st.which === 'single' && st.single != null) {
          commitSingle(st.single);
        } else if ((st.which === 'low' || st.which === 'high') && st.low != null && st.high != null) {
          commitDual(st.low, st.high);
        }
      }
      setDraftSingle(null);
      setDraftLow(null);
      setDraftHigh(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [dragTarget, applyDragPoint, commitDual, commitSingle]);

  const startDrag = (which: 'single' | 'low' | 'high', clientX: number, clientY: number) => {
    if (!e.available || editing || isOff) return;
    dragRef.current = {
      which,
      single: displaySingle,
      low: displayLow,
      high: displayHigh
    };
    setDragTarget(which);
    applyDragPoint(clientX, clientY);
  };

  const handleDialPress = (clientX: number, clientY: number) => {
    if (!e.available || editing || isOff || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const rx = ((clientX - rect.left) / rect.width) * 280 - CX;
    const ry = ((clientY - rect.top) / rect.height) * 280 - CY;
    const dist = Math.hypot(rx, ry);
    // Ignore accidental taps inside the center readout disc
    if (dist < R - 26) return;
    const deg = pointerToDialDeg(clientX, clientY, rect);
    if (isSingle) {
      startDrag('single', clientX, clientY);
    } else if (isDual && displayLow != null && displayHigh != null) {
      const lowDeg = tempToDeg(displayLow);
      const highDeg = tempToDeg(displayHigh);
      const which = Math.abs(deg - lowDeg) <= Math.abs(deg - highDeg) ? 'low' : 'high';
      startDrag(which, clientX, clientY);
    }
  };

  const bumpSingle = (delta: number) => {
    if (!e.available || displaySingle == null) return;
    commitSingle(snapTemp(displaySingle + delta));
  };

  const bumpDual = (which: 'low' | 'high', delta: number) => {
    if (!e.available || displayLow == null || displayHigh == null) return;
    let nextLow = displayLow;
    let nextHigh = displayHigh;
    if (which === 'low') {
      nextLow = snapTemp(Math.min(hardMax - gap, Math.max(hardMin, displayLow + delta)));
      if (nextHigh - nextLow < gap) nextHigh = snapTemp(Math.min(hardMax, nextLow + gap));
    } else {
      nextHigh = snapTemp(Math.max(hardMin + gap, Math.min(hardMax, displayHigh + delta)));
      if (nextHigh - nextLow < gap) nextLow = snapTemp(Math.max(hardMin, nextHigh - gap));
    }
    commitDual(nextLow, nextHigh);
  };

  // Visual theme calculations
  const action = e.hvac_action || '';
  const isHeating = action === 'heating' || (!action && e.state === 'heat');
  const isCooling = action === 'cooling' || (!action && e.state === 'cool');
  const isAuto = e.state === 'auto' || e.state === 'heat_cool';

  const statusText = isOff
    ? 'Off'
    : action === 'heating'
      ? 'Heating'
      : action === 'cooling'
        ? 'Cooling'
        : isAuto
          ? 'Auto · Idle'
          : `${HVAC_LABEL[e.state] || e.state} · Idle`;

  const ambientGlow = isOff
    ? 'none'
    : isHeating
      ? isDark
        ? 'radial-gradient(circle at 50% 42%, rgba(249, 115, 22, 0.22), transparent 68%)'
        : 'radial-gradient(circle at 50% 42%, rgba(251, 146, 60, 0.16), transparent 68%)'
      : isCooling
        ? isDark
          ? 'radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.22), transparent 68%)'
          : 'radial-gradient(circle at 50% 42%, rgba(14, 165, 233, 0.15), transparent 68%)'
        : isAuto
          ? isDark
            ? 'radial-gradient(circle at 38% 44%, rgba(249, 115, 22, 0.13), transparent 55%), radial-gradient(circle at 64% 44%, rgba(56, 189, 248, 0.13), transparent 55%)'
            : 'radial-gradient(circle at 38% 44%, rgba(251, 146, 60, 0.11), transparent 55%), radial-gradient(circle at 64% 44%, rgba(56, 189, 248, 0.11), transparent 55%)'
          : 'none';

  const trackColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.07)';
  const dialFaceBg = isDark ? 'rgba(15, 23, 42, 0.52)' : 'rgba(255, 255, 255, 0.78)';
  const dialFaceStroke = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.06)';

  const gradId = `tstat-grad-${e.entity_id.replace(/[^a-z0-9]/gi, '')}`;
  const lowDeg = displayLow != null ? tempToDeg(displayLow) : START_DEG;
  const highDeg = displayHigh != null ? tempToDeg(displayHigh) : START_DEG + SWEEP_DEG;
  const lowPt = polarToXY(lowDeg, R);
  const highPt = polarToXY(highDeg, R);
  const singleDeg = displaySingle != null ? tempToDeg(displaySingle) : START_DEG + SWEEP_DEG / 2;
  const currentDeg =
    e.current_temperature != null ? tempToDeg(e.current_temperature) : null;

  const title = getDisplayName(e, meta);

  const modePillStyle = (m: string, selected: boolean) => {
    if (!selected) return undefined;
    if (m === 'heat') return { background: 'linear-gradient(135deg, #f97316, #ea580c)', color: '#fff' };
    if (m === 'cool') return { background: 'linear-gradient(135deg, #38bdf8, #0284c7)', color: '#fff' };
    if (m === 'auto' || m === 'heat_cool')
      return { background: 'linear-gradient(135deg, #f97316 0%, #6366f1 52%, #0ea5e9 100%)', color: '#fff' };
    return { backgroundColor: isDark ? '#475569' : '#334155', color: '#fff' };
  };

  const renderModeIcon = (m: string) => {
    if (m === 'heat') return <Flame className="w-3.5 h-3.5" />;
    if (m === 'cool') return <Snowflake className="w-3.5 h-3.5" />;
    if (m === 'auto' || m === 'heat_cool') return <RefreshCw className="w-3.5 h-3.5" />;
    if (m === 'fan_only') return <Wind className="w-3.5 h-3.5" />;
    return <Power className="w-3.5 h-3.5" />;
  };

  return (
    <div
      data-entity={e.entity_id}
      className={`relative h-full rounded-[28px] border p-5 flex flex-col justify-between gap-3 overflow-hidden transition-all ${
        e.available ? '' : 'opacity-55'
      } ${editing ? 'ring-2 ring-sky-400/50' : ''}`}
      style={{
        backgroundColor: 'var(--surface-bg)',
        backgroundImage: ambientGlow,
        borderColor: isHeating
          ? 'rgba(249, 115, 22, 0.35)'
          : isCooling
            ? 'rgba(14, 165, 233, 0.35)'
            : 'var(--border-color)',
        boxShadow: isDark
          ? '0 12px 32px -12px rgba(0,0,0,0.5)'
          : '0 10px 28px -12px rgba(15,23,42,0.12)'
      }}
    >
      {editChrome}

      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                isHeating
                  ? 'bg-orange-500/15 text-orange-500'
                  : isCooling
                    ? 'bg-sky-500/15 text-sky-500'
                    : isAuto
                      ? 'bg-indigo-500/15 text-indigo-500'
                      : 'th-control th-ink-muted'
              }`}
            >
              {isHeating ? (
                <Flame className="w-4 h-4" />
              ) : isCooling ? (
                <Snowflake className="w-4 h-4" />
              ) : (
                <Thermometer className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[15.5px] font-semibold th-ink truncate">{title}</div>
              <div className="text-[12px] th-ink-muted flex items-center gap-1.5">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    isHeating
                      ? 'bg-orange-500 animate-pulse'
                      : isCooling
                        ? 'bg-sky-500 animate-pulse'
                        : isOff
                          ? 'bg-slate-400'
                          : 'bg-emerald-500'
                  }`}
                />
                <span>{statusText}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {e.fan_modes && e.fan_modes.length > 0 && !editing && (
            <button
              type="button"
              onClick={() => {
                const idx = e.fan_modes!.indexOf(e.fan_mode || '');
                const next = e.fan_modes![(idx + 1) % e.fan_modes!.length];
                onCall(e, 'set_fan_mode', { fan_mode: next }, { fan_mode: next });
              }}
              className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold th-control flex items-center gap-1 cursor-pointer"
              title="Cycle thermostat fan mode"
            >
              <Fan className="w-3.5 h-3.5" />
              <span className="capitalize">{e.fan_mode || 'Fan'}</span>
            </button>
          )}
          {busy && (
            <span className="w-4 h-4 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
          )}
        </div>
      </div>

      {/* Apple Home Circular Dial */}
      <div className="relative flex flex-col items-center justify-center my-0.5 select-none">
        <div className="relative w-[236px] h-[236px] sm:w-[248px] sm:h-[248px]">
          <svg
            ref={svgRef}
            viewBox="0 0 280 280"
            className={`w-full h-full overflow-visible ${!editing && !isOff && e.available ? 'cursor-pointer' : ''}`}
            style={{ touchAction: 'none' }}
            onMouseDown={(ev) => {
              if (ev.button !== 0) return;
              handleDialPress(ev.clientX, ev.clientY);
            }}
            onTouchStart={(ev) => {
              if (ev.touches.length !== 1) return;
              handleDialPress(ev.touches[0].clientX, ev.touches[0].clientY);
            }}
          >
            <defs>
              <linearGradient
                id={`${gradId}-auto`}
                gradientUnits="userSpaceOnUse"
                x1={lowPt.x}
                y1={lowPt.y}
                x2={highPt.x}
                y2={highPt.y}
              >
                <stop offset="0%" stopColor="#f97316" />
                <stop offset="50%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id={`${gradId}-heat`} x1="15%" y1="85%" x2="85%" y2="15%">
                <stop offset="0%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#ea580c" />
              </linearGradient>
              <linearGradient id={`${gradId}-cool`} x1="15%" y1="15%" x2="85%" y2="85%">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#0284c7" />
              </linearGradient>
              <filter id={`${gradId}-shadow`} x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.28" />
              </filter>
            </defs>

            {/* Subtle frosted inner disc */}
            <circle cx={CX} cy={CY} r={R - 19} fill={dialFaceBg} stroke={dialFaceStroke} strokeWidth="1" />

            {/* Background 270-degree track */}
            <path
              d={describeArc(START_DEG, START_DEG + SWEEP_DEG)}
              fill="none"
              stroke={trackColor}
              strokeWidth="18"
              strokeLinecap="round"
            />

            {/* Active colored range arc */}
            {!isOff && isDual && displayLow != null && displayHigh != null && (
              <path
                d={describeArc(lowDeg, highDeg)}
                fill="none"
                stroke={`url(#${gradId}-auto)`}
                strokeWidth="18"
                strokeLinecap="round"
              />
            )}
            {!isOff && isSingle && displaySingle != null && e.state === 'heat' && (
              <path
                d={describeArc(START_DEG, singleDeg)}
                fill="none"
                stroke={`url(#${gradId}-heat)`}
                strokeWidth="18"
                strokeLinecap="round"
              />
            )}
            {!isOff && isSingle && displaySingle != null && e.state === 'cool' && (
              <path
                d={describeArc(singleDeg, START_DEG + SWEEP_DEG)}
                fill="none"
                stroke={`url(#${gradId}-cool)`}
                strokeWidth="18"
                strokeLinecap="round"
              />
            )}
            {!isOff && isSingle && displaySingle != null && e.state !== 'heat' && e.state !== 'cool' && (
              <path
                d={describeArc(START_DEG, singleDeg)}
                fill="none"
                stroke={`url(#${gradId}-auto)`}
                strokeWidth="18"
                strokeLinecap="round"
              />
            )}

            {/* Current ambient temperature marker on the ring */}
            {currentDeg != null && (() => {
              const p = polarToXY(currentDeg, R);
              return (
                <g>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="5.5"
                    fill={isDark ? '#f8fafc' : '#1e293b'}
                    stroke={isDark ? '#0f172a' : '#ffffff'}
                    strokeWidth="2"
                  />
                </g>
              );
            })()}

            {/* Draggable Thumb Handles */}
            {!isOff && isDual && displayLow != null && displayHigh != null && (
              <>
                {(() => {
                  const pLow = polarToXY(lowDeg, R);
                  const active = dragTarget === 'low';
                  return (
                    <g
                      filter={`url(#${gradId}-shadow)`}
                      onMouseDown={(ev) => {
                        ev.stopPropagation();
                        if (ev.button === 0) startDrag('low', ev.clientX, ev.clientY);
                      }}
                      onTouchStart={(ev) => {
                        ev.stopPropagation();
                        if (ev.touches.length === 1) startDrag('low', ev.touches[0].clientX, ev.touches[0].clientY);
                      }}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <circle cx={pLow.x} cy={pLow.y} r={active ? 15.5 : 13} fill="#ffffff" stroke="#f97316" strokeWidth="3.5" />
                      <circle cx={pLow.x} cy={pLow.y} r="4" fill="#f97316" />
                    </g>
                  );
                })()}
                {(() => {
                  const pHigh = polarToXY(highDeg, R);
                  const active = dragTarget === 'high';
                  return (
                    <g
                      filter={`url(#${gradId}-shadow)`}
                      onMouseDown={(ev) => {
                        ev.stopPropagation();
                        if (ev.button === 0) startDrag('high', ev.clientX, ev.clientY);
                      }}
                      onTouchStart={(ev) => {
                        ev.stopPropagation();
                        if (ev.touches.length === 1) startDrag('high', ev.touches[0].clientX, ev.touches[0].clientY);
                      }}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <circle cx={pHigh.x} cy={pHigh.y} r={active ? 15.5 : 13} fill="#ffffff" stroke="#0ea5e9" strokeWidth="3.5" />
                      <circle cx={pHigh.x} cy={pHigh.y} r="4" fill="#0ea5e9" />
                    </g>
                  );
                })()}
              </>
            )}

            {!isOff && isSingle && displaySingle != null && (() => {
              const p = polarToXY(singleDeg, R);
              const color = e.state === 'cool' ? '#0ea5e9' : '#f97316';
              const active = dragTarget === 'single';
              return (
                <g
                  filter={`url(#${gradId}-shadow)`}
                  onMouseDown={(ev) => {
                    ev.stopPropagation();
                    if (ev.button === 0) startDrag('single', ev.clientX, ev.clientY);
                  }}
                  onTouchStart={(ev) => {
                    ev.stopPropagation();
                    if (ev.touches.length === 1) startDrag('single', ev.touches[0].clientX, ev.touches[0].clientY);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <circle cx={p.x} cy={p.y} r={active ? 16 : 13.5} fill="#ffffff" stroke={color} strokeWidth="3.5" />
                  <circle cx={p.x} cy={p.y} r="4" fill={color} />
                </g>
              );
            })()}
          </svg>

          {/* Center Readout Overlay */}
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-8 text-center">
            {isOff ? (
              <>
                <span className="text-[11px] font-bold uppercase tracking-widest th-ink-muted mb-0.5">
                  System Off
                </span>
                <div className="text-[44px] leading-none font-light th-ink tabular-nums">
                  {e.current_temperature != null ? `${e.current_temperature}` : 'Off'}
                </div>
              </>
            ) : dragTarget === 'low' && displayLow != null ? (
              <>
                <span className="text-[11px] font-bold uppercase tracking-widest text-orange-500 mb-0.5">
                  Heat To
                </span>
                <div className="text-[52px] leading-none font-light text-orange-500 tabular-nums">
                  {displayLow}
                </div>
              </>
            ) : dragTarget === 'high' && displayHigh != null ? (
              <>
                <span className="text-[11px] font-bold uppercase tracking-widest text-sky-500 mb-0.5">
                  Cool To
                </span>
                <div className="text-[52px] leading-none font-light text-sky-500 tabular-nums">
                  {displayHigh}
                </div>
              </>
            ) : isDual && displayLow != null && displayHigh != null ? (
              <>
                <span className="text-[10.5px] font-bold uppercase tracking-widest th-ink-muted mb-1">
                  Keep Between
                </span>
                <div className="flex items-baseline justify-center gap-2 tabular-nums leading-none">
                  <span className="text-[40px] font-light text-orange-500">{displayLow}</span>
                  <span className="text-[20px] font-light th-ink-muted">–</span>
                  <span className="text-[40px] font-light text-sky-500">{displayHigh}</span>
                </div>
              </>
            ) : isSingle && displaySingle != null ? (
              <>
                <span
                  className={`text-[10.5px] font-bold uppercase tracking-widest mb-0.5 ${
                    e.state === 'cool' ? 'text-sky-500' : 'text-orange-500'
                  }`}
                >
                  {e.state === 'cool' ? 'Cool To' : 'Heat To'}
                </span>
                <div className="text-[52px] leading-none font-light th-ink tabular-nums">
                  {displaySingle}
                </div>
              </>
            ) : (
              <div className="text-[14px] th-ink-muted">No set point</div>
            )}

            {/* Ambient Room Temp + Humidity */}
            {(e.current_temperature != null || e.humidity != null) && (
              <div className="mt-2.5 inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium th-ink-secondary"
                style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' }}
              >
                {e.current_temperature != null && (
                  <span>Inside {e.current_temperature}{unit}</span>
                )}
                {e.humidity != null && (
                  <span className="inline-flex items-center gap-0.5">
                    <Droplets className="w-3 h-3 text-sky-400" />
                    {e.humidity}%
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Precision Stepper Controls tucked neatly below dial */}
        {!isOff && isDual && displayLow != null && displayHigh != null && (
          <div className="grid grid-cols-2 gap-2.5 w-full -mt-3">
            <div
              data-range="low"
              className="flex items-center justify-between px-2.5 py-1.5 rounded-2xl border"
              style={{
                backgroundColor: isDark ? 'rgba(249,115,22,0.09)' : 'rgba(249,115,22,0.06)',
                borderColor: 'rgba(249,115,22,0.22)'
              }}
            >
              <button
                type="button"
                disabled={editing}
                onClick={() => bumpDual('low', -step)}
                className="w-8 h-8 rounded-full flex items-center justify-center th-control cursor-pointer active:scale-95 transition-transform"
                aria-label="Lower heat set point"
              >
                <Minus className="w-4 h-4" />
              </button>
              <div className="text-center leading-tight">
                <div className="text-[10px] font-bold uppercase tracking-wider text-orange-500">Heat</div>
                <div className="text-[16px] font-semibold th-ink tabular-nums">{displayLow}°</div>
              </div>
              <button
                type="button"
                disabled={editing}
                onClick={() => bumpDual('low', step)}
                className="w-8 h-8 rounded-full flex items-center justify-center th-control cursor-pointer active:scale-95 transition-transform"
                aria-label="Raise heat set point"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div
              data-range="high"
              className="flex items-center justify-between px-2.5 py-1.5 rounded-2xl border"
              style={{
                backgroundColor: isDark ? 'rgba(14,165,233,0.09)' : 'rgba(14,165,233,0.06)',
                borderColor: 'rgba(14,165,233,0.22)'
              }}
            >
              <button
                type="button"
                disabled={editing}
                onClick={() => bumpDual('high', -step)}
                className="w-8 h-8 rounded-full flex items-center justify-center th-control cursor-pointer active:scale-95 transition-transform"
                aria-label="Lower cool set point"
              >
                <Minus className="w-4 h-4" />
              </button>
              <div className="text-center leading-tight">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-500">Cool</div>
                <div className="text-[16px] font-semibold th-ink tabular-nums">{displayHigh}°</div>
              </div>
              <button
                type="button"
                disabled={editing}
                onClick={() => bumpDual('high', step)}
                className="w-8 h-8 rounded-full flex items-center justify-center th-control cursor-pointer active:scale-95 transition-transform"
                aria-label="Raise cool set point"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {!isOff && isSingle && displaySingle != null && (
          <div className="flex items-center justify-center gap-4 -mt-3">
            <button
              type="button"
              disabled={editing}
              onClick={() => bumpSingle(-step)}
              className="w-11 h-11 rounded-full th-control flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              aria-label="Cooler"
            >
              <Minus className="w-5 h-5" />
            </button>
            <span className="text-[12px] font-semibold th-ink-muted">Drag dial or tap</span>
            <button
              type="button"
              disabled={editing}
              onClick={() => bumpSingle(step)}
              className="w-11 h-11 rounded-full th-control flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              aria-label="Warmer"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>

      {/* Apple Home Segmented Mode Control */}
      {(e.hvac_modes || []).length > 0 && (
        <div
          className="grid gap-1 p-1 rounded-2xl"
          style={{
            gridTemplateColumns: `repeat(${Math.min(5, (e.hvac_modes || []).length)}, minmax(0, 1fr))`,
            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.045)'
          }}
        >
          {(e.hvac_modes || []).map((m) => {
            const selected = e.state === m;
            return (
              <button
                key={m}
                type="button"
                disabled={editing}
                onClick={() => onCall(e, 'set_hvac_mode', { hvac_mode: m }, { state: m })}
                className={`py-2 px-2 rounded-xl text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  selected ? 'shadow-sm' : 'th-ink-secondary hover:opacity-90'
                }`}
                style={modePillStyle(m, selected)}
              >
                {renderModeIcon(m)}
                <span>{HVAC_LABEL[m] || m}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
