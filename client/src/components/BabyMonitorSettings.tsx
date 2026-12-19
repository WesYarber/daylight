import React, { useCallback, useEffect, useState } from 'react';
import { Baby, Monitor, Play, Radio } from 'lucide-react';
import type { BabyMonitorStatus, CameraFeed, DisplayDevice, SettingsMap } from '../types';
import { api } from '../api';

const card = {
  backgroundColor: 'var(--surface-subtle)',
  borderColor: 'var(--border-color)'
} as const;

export const BabyMonitorSection: React.FC<{
  deviceId: string;
  settings: SettingsMap;
  babyStatus: BabyMonitorStatus | null;
  onDeviceSaved: (d: DisplayDevice) => void;
  onSettingsChanged: () => void;
  onOpenMonitor: () => void;
  flash: (msg: string) => void;
}> = ({
  deviceId,
  settings,
  babyStatus,
  onDeviceSaved,
  onSettingsChanged,
  onOpenMonitor,
  flash
}) => {
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const [devices, setDevices] = useState<DisplayDevice[]>([]);

  const load = useCallback(async () => {
    try {
      const [cams, devs] = await Promise.all([api.getCameras(), api.getDevices()]);
      setCameras(cams);
      setDevices(devs);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const camId = settings.babyMonitorCameraId || '';
  const autoPopup = settings.babyMonitorAutoPopup !== 'false';
  const motionSens = Number(settings.babyMonitorMotionSensitivity || 5) || 5;
  const crySens = Number(settings.babyMonitorCrySensitivity || 6) || 6;
  const holdSec = Number(settings.babyMonitorMotionHoldSec || 3) || 3;

  const update = async (patch: Partial<SettingsMap>, msg?: string) => {
    await api.updateSettings(patch);
    onSettingsChanged();
    if (msg) flash(msg);
  };

  const toggleDisplayOptIn = async (d: DisplayDevice) => {
    const next = !Boolean(d.profile?.babyMonitorEnabled);
    const saved = await api.updateDevice(d.id, {
      profile: { ...(d.profile || {}), babyMonitorEnabled: next }
    });
    if (saved.id === deviceId) onDeviceSaved(saved);
    setDevices((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
    flash(`${saved.name}: Baby Monitor auto-popup ${next ? 'on' : 'off'}`);
  };

  return (
    <section className="rounded-3xl border p-5 space-y-4" style={card} data-section="baby-monitor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Baby className="w-5 h-5 text-teal-500" />
          <h3 className="font-editorial text-[21px] th-ink">Baby Monitor</h3>
          {babyStatus?.camera && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                babyStatus.online
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'th-control th-ink-muted'
              }`}
            >
              <Radio className={`w-3 h-3 ${babyStatus.online ? 'animate-pulse' : ''}`} />
              {babyStatus.online ? 'Camera Online' : 'Unplugged / Offline'}
            </span>
          )}
        </div>

        {babyStatus?.camera && (
          <button
            type="button"
            onClick={onOpenMonitor}
            className="px-3.5 py-1.5 rounded-full text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: '#0d9488' }}
          >
            <Play className="w-3.5 h-3.5 fill-current" /> Open Monitor
          </button>
        )}
      </div>

      <p className="text-[12.5px] th-ink-muted -mt-2">
        When your designated camera plugs into power and joins the network, opted-in displays automatically pop up
        the live Baby Monitor with muted visual alerts for crying and sustained movement. Detection runs only while active.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <div>
          <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
            Baby Monitor Camera
          </label>
          <select
            value={camId}
            onChange={(ev) =>
              update({ babyMonitorCameraId: ev.target.value }, 'Baby monitor camera updated')
            }
            className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
          >
            <option value="">None (disabled)</option>
            {cameras.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-[13px] font-semibold th-ink cursor-pointer"
          style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
        >
          <input
            type="checkbox"
            checked={autoPopup}
            onChange={(ev) =>
              update(
                { babyMonitorAutoPopup: String(ev.target.checked) },
                ev.target.checked ? 'Auto-open on power-up enabled' : 'Manual-only Baby Monitor mode'
              )
            }
            className="w-4 h-4 accent-teal-600"
          />
          Auto-open when camera connects
        </label>
      </div>

      {/* Per-display auto-popup opt-in */}
      {devices.length > 0 && (
        <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }}>
          <div className="text-[12.5px] font-bold th-ink flex items-center gap-1.5">
            <Monitor className="w-4 h-4 text-sky-500" />
            Displays that auto-open Baby Monitor
          </div>
          <div className="flex flex-wrap gap-1.5">
            {devices.map((d) => {
              const on = Boolean(d.profile?.babyMonitorEnabled);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => toggleDisplayOptIn(d)}
                  className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors ${
                    on ? 'text-white' : 'th-control th-ink-secondary'
                  }`}
                  style={on ? { backgroundColor: '#0d9488' } : undefined}
                >
                  {d.name}
                  {d.id === deviceId ? ' (this one)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Default Detection Sensitivity */}
      <div
        className="pt-3 border-t grid grid-cols-1 sm:grid-cols-3 gap-4"
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div>
          <div className="flex justify-between text-[12px] font-semibold th-ink-secondary mb-1">
            <span>Motion Sensitivity</span>
            <span className="tabular-nums th-ink">{motionSens}/10</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={motionSens}
            onChange={(ev) => update({ babyMonitorMotionSensitivity: ev.target.value })}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>
        <div>
          <div className="flex justify-between text-[12px] font-semibold th-ink-secondary mb-1">
            <span>Ignore Brief Rolls</span>
            <span className="tabular-nums th-ink">{holdSec}s</span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            value={holdSec}
            onChange={(ev) => update({ babyMonitorMotionHoldSec: ev.target.value })}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>
        <div>
          <div className="flex justify-between text-[12px] font-semibold th-ink-secondary mb-1">
            <span>Cry / Sound Sensitivity</span>
            <span className="tabular-nums th-ink">{crySens}/10</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={crySens}
            onChange={(ev) => update({ babyMonitorCrySensitivity: ev.target.value })}
            className="w-full accent-rose-500 cursor-pointer"
          />
        </div>
      </div>
    </section>
  );
};
