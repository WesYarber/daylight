import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DoorOpen, House, MapPin, Monitor, Moon, Trash2, Tv, Wifi } from 'lucide-react';
import type {
  DisplayDevice,
  DisplayProfile,
  HomeEntity,
  IdleBehavior,
  PhotoAlbum,
  PresenceState,
  SettingsMap,
  TabId
} from '../types';
import { api } from '../api';
import { SCREENSAVER_SOURCE_LABELS } from '../utils/displayProfile';

const card = {
  backgroundColor: 'var(--surface-subtle)',
  borderColor: 'var(--border-color)'
} as const;

const HOME_TAB_OPTIONS: { id: TabId; label: string }[] = [
  { id: 'calendar', label: 'Calendar' },
  { id: 'today', label: 'Today dashboard' },
  { id: 'home', label: 'Home controls' },
  { id: 'cameras', label: 'Cameras' },
  { id: 'weather', label: 'Weather' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'photos', label: 'Photos' }
];

function relTime(sqlTs: string): string {
  const t = Date.parse(sqlTs.replace(' ', 'T') + (sqlTs.includes('Z') ? '' : 'Z'));
  if (!Number.isFinite(t)) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

function SourceOptions({ albums, includeHousehold }: { albums: PhotoAlbum[]; includeHousehold: boolean }) {
  return (
    <>
      {includeHousehold && <option value="household">{SCREENSAVER_SOURCE_LABELS.household}</option>}
      <option value="selected">{SCREENSAVER_SOURCE_LABELS.selected}</option>
      <option value="art">{SCREENSAVER_SOURCE_LABELS.art}</option>
      <option value="photos">{SCREENSAVER_SOURCE_LABELS.photos}</option>
      <option value="all">{SCREENSAVER_SOURCE_LABELS.all}</option>
      {albums.length > 0 && (
        <optgroup label="Albums">
          {albums.map((a) => (
            <option key={a.id} value={`album:${a.id}`}>
              {a.name} ({a.photo_count})
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

// ==================== DISPLAYS ====================

interface DisplaysSectionProps {
  deviceId: string;
  settings: SettingsMap;
  onDeviceSaved: (d: DisplayDevice) => void;
  onSettingsChanged: () => void;
  flash: (msg: string) => void;
}

export const DisplaysSection: React.FC<DisplaysSectionProps> = ({
  deviceId,
  settings,
  onDeviceSaved,
  onSettingsChanged,
  flash
}) => {
  const [devices, setDevices] = useState<DisplayDevice[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [editingId, setEditingId] = useState<string>(deviceId);
  const [name, setName] = useState('');
  const [profile, setProfile] = useState<DisplayProfile>({});

  const load = useCallback(async () => {
    const [d, a] = await Promise.all([api.getDevices(), api.getAlbums()]);
    setDevices(d);
    setAlbums(a);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const editing = devices.find((d) => d.id === editingId) || null;

  useEffect(() => {
    if (editing) {
      setName(editing.name);
      setProfile(editing.profile || {});
    }
  }, [editing?.id, editing?.name, JSON.stringify(editing?.profile)]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof DisplayProfile>(key: K, value: DisplayProfile[K]) =>
    setProfile((p) => ({ ...p, [key]: value }));

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editing) return;
    const clean: DisplayProfile = { ...profile };
    if (clean.idleBehavior === 'household' || clean.idleBehavior === 'stay') delete clean.idleMinutes;
    if (clean.screensaverSource === 'household') delete clean.screensaverSource;
    if (clean.overlay === 'household') delete clean.overlay;
    const saved = await api.updateDevice(editing.id, { name, profile: clean });
    if (saved.id === deviceId) onDeviceSaved(saved);
    flash(`Saved ${saved.name}`);
    load();
  };

  const remove = async (d: DisplayDevice) => {
    if (!window.confirm(`Forget "${d.name}"? If it is still in use it will reappear with default settings.`)) return;
    await api.deleteDevice(d.id);
    if (editingId === d.id) setEditingId(deviceId);
    load();
  };

  const householdIdle = Number(settings.screensaverIdleMinutes || 0);
  const idle = profile.idleBehavior || 'household';

  return (
    <section className="rounded-3xl border p-5 space-y-4" style={card} data-section="displays">
      <div className="flex items-center gap-2">
        <Tv className="w-5 h-5 text-indigo-500" />
        <h3 className="font-editorial text-[21px] th-ink">Displays</h3>
      </div>
      <p className="text-[12.5px] th-ink-muted -mt-2">
        Each iPad, phone or browser gets its own settings. Anything left on “Household default” follows the
        Display &amp; Screensaver settings below.
      </p>

      <div className="flex flex-wrap gap-2">
        {devices.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setEditingId(d.id)}
            className={`px-3.5 py-2 rounded-2xl text-left cursor-pointer border ${
              editingId === d.id ? 'text-white' : 'th-control'
            }`}
            style={
              editingId === d.id
                ? { backgroundColor: 'var(--fab-blue)', borderColor: 'transparent' }
                : { borderColor: 'var(--border-color)' }
            }
          >
            <div className="text-[13px] font-semibold">
              {d.name}
              {d.id === deviceId && <span className="ml-1.5 text-[11px] opacity-80">(this one)</span>}
            </div>
            <div className="text-[11px] opacity-75">seen {relTime(d.last_seen)}</div>
          </button>
        ))}
      </div>

      {editing && (
        <form onSubmit={save} className="space-y-4 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Display name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Kitchen iPad"
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Interface mode</label>
              <select
                value={profile.uiMode || 'auto'}
                onChange={(e) => set('uiMode', e.target.value as DisplayProfile['uiMode'])}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="auto">Auto (Phone Controller on phones, Wall Display on tablets)</option>
                <option value="companion">Phone Controller (mobile-first remote)</option>
                <option value="wall">Wall Display (full calendar &amp; HUD)</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Home screen</label>
              <select
                value={profile.homeTab || 'calendar'}
                onChange={(e) => set('homeTab', e.target.value as TabId)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                {HOME_TAB_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">When nobody touches it</label>
              <select
                data-setting="idle-behavior"
                value={idle}
                onChange={(e) => set('idleBehavior', e.target.value as IdleBehavior)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="household">
                  Household default ({householdIdle > 0 ? `screensaver after ${householdIdle} min` : 'stay on'})
                </option>
                <option value="screensaver">Go to screensaver</option>
                <option value="stay">Stay on, never sleep</option>
                <option value="return-home">Stay on, return to home screen</option>
              </select>
            </div>
            {(idle === 'screensaver' || idle === 'return-home') && (
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">After (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={profile.idleMinutes ?? (householdIdle || 5)}
                  onChange={(e) => set('idleMinutes', Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
                />
              </div>
            )}

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Screensaver shows</label>
              <select
                value={profile.screensaverSource || 'household'}
                onChange={(e) => set('screensaverSource', e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <SourceOptions albums={albums} includeHousehold />
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Clock &amp; weather on screensaver</label>
              <select
                value={profile.overlay || 'household'}
                onChange={(e) => set('overlay', e.target.value as DisplayProfile['overlay'])}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="household">Household default</option>
                <option value="show">Show</option>
                <option value="hide">Hide (art only)</option>
              </select>
            </div>
          </div>

          <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-color)' }}>
            <label className="flex items-start gap-2.5 text-[13.5px] font-medium cursor-pointer th-ink">
              <input
                type="checkbox"
                data-setting="away-blackout"
                checked={Boolean(profile.awayBlackout)}
                onChange={(e) => set('awayBlackout', e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-sky-600"
              />
              <span>
                Black out when nobody is home
                <span className="block text-[11px] font-normal th-ink-muted">
                  Uses Presence below. A tap wakes it for 10 minutes; a doorbell ring still pops up.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-[13.5px] font-medium cursor-pointer th-ink">
              <input
                type="checkbox"
                data-setting="baby-monitor-enabled"
                checked={Boolean(profile.babyMonitorEnabled)}
                onChange={(e) => set('babyMonitorEnabled', e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-teal-600"
              />
              <span>
                Auto-open Baby Monitor on this display
                <span className="block text-[11px] font-normal th-ink-muted">
                  Automatically pops up the Baby Monitor (muted with visual cry/motion alerts) when the baby camera powers on.
                </span>
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-start gap-2.5 text-[13.5px] font-medium cursor-pointer th-ink">
                <input
                  type="checkbox"
                  checked={Boolean(profile.nightBlackout)}
                  onChange={(e) => set('nightBlackout', e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-sky-600"
                />
                <span className="flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5" /> Black out overnight
                </span>
              </label>
              {profile.nightBlackout && (
                <span className="flex items-center gap-1.5 text-[13px] th-ink-secondary">
                  from
                  <input
                    type="time"
                    value={profile.nightStart || '23:00'}
                    onChange={(e) => set('nightStart', e.target.value)}
                    className="px-2 py-1 rounded-lg th-input"
                  />
                  to
                  <input
                    type="time"
                    value={profile.nightEnd || '06:00'}
                    onChange={(e) => set('nightEnd', e.target.value)}
                    className="px-2 py-1 rounded-lg th-input"
                  />
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11.5px] th-ink-muted">
              Tip: a Home Screen bookmark ending in <code>?device={editing.id}</code> keeps this identity even if
              Safari clears its storage.
            </div>
            <div className="flex items-center gap-2">
              {editing.id !== deviceId && (
                <button
                  type="button"
                  onClick={() => remove(editing)}
                  className="px-3 py-2 rounded-xl text-[13px] font-semibold th-control cursor-pointer hover:text-rose-500 flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> Forget
                </button>
              )}
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Save {name || 'display'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="pt-3 border-t flex flex-wrap items-center gap-3" style={{ borderColor: 'var(--border-color)' }}>
        <label className="text-[12px] font-semibold th-ink-secondary">Household default slideshow</label>
        <select
          value={settings.screensaverSource || 'selected'}
          onChange={async (e) => {
            await api.updateSettings({ screensaverSource: e.target.value });
            onSettingsChanged();
            flash('Household slideshow updated');
          }}
          className="px-3.5 py-2 rounded-xl text-[13.5px] th-input"
        >
          <SourceOptions albums={albums} includeHousehold={false} />
        </select>
      </div>
    </section>
  );
};

// ==================== SMART HOME ====================

const DOMAIN_LABELS: Record<string, string> = {
  climate: 'Thermostats',
  light: 'Lights',
  switch: 'Switches & plugs',
  fan: 'Fans',
  lock: 'Locks',
  cover: 'Blinds & garage',
  scene: 'Scenes',
  script: 'Scripts',
  input_boolean: 'Helpers',
  media_player: 'Media',
  alarm_control_panel: 'Security',
  vacuum: 'Vacuums',
  ev_charger: 'EV & Charging',
  button: 'Buttons & routines'
};

export const SmartHomeSection: React.FC<{ flash: (m: string) => void; onSettingsChanged: () => void }> = ({
  flash,
  onSettingsChanged
}) => {
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [pinned, setPinned] = useState<string[]>([]);
  const [all, setAll] = useState<HomeEntity[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadEntities = useCallback(async () => {
    const res = await api.getHomeEntities('controls');
    setAll(res.entities);
    if (res.error) setStatus({ ok: false, text: res.error });
  }, []);

  useEffect(() => {
    api.getHomeConfig().then((c) => {
      setUrl(c.url);
      setHasToken(c.hasToken);
      setPinned(c.entities);
      if (c.url && c.hasToken) loadEntities();
    });
  }, [loadEntities]);

  const saveConnection = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    try {
      const c = await api.saveHomeConfig({ url, token });
      setHasToken(c.hasToken);
      setToken('');
      const t = await api.testHome();
      setStatus({ ok: true, text: `Connected to ${t.location_name || 'Home Assistant'} ${t.version || ''}`.trim() });
      await loadEntities();
      onSettingsChanged();
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : 'Could not connect' });
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (id: string) => {
    const next = pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id];
    setPinned(next);
    await api.saveHomeConfig({ entities: next });
  };

  const grouped = useMemo(() => {
    const g: Record<string, HomeEntity[]> = {};
    for (const e of all) (g[e.domain] = g[e.domain] || []).push(e);
    return Object.entries(g).sort(
      ([a], [b]) => Object.keys(DOMAIN_LABELS).indexOf(a) - Object.keys(DOMAIN_LABELS).indexOf(b)
    );
  }, [all]);

  return (
    <section className="rounded-3xl border p-5 space-y-4" style={card} data-section="smart-home">
      <div className="flex items-center gap-2">
        <House className="w-5 h-5 text-amber-500" />
        <h3 className="font-editorial text-[21px] th-ink">Smart Home (Home Assistant)</h3>
      </div>
      <p className="text-[12.5px] th-ink-muted -mt-2">
        The Home tab controls whatever Home Assistant can see. The token stays on the server; displays never get
        it. Create one in Home Assistant under your profile → Security → Long-lived access tokens.
      </p>

      <form onSubmit={saveConnection} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
        <div>
          <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Home Assistant address</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://192.168.1.20:8123"
            className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
          />
        </div>
        <div>
          <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Access token</label>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={hasToken ? '•••••• saved (leave blank to keep)' : 'Paste long-lived token'}
            autoComplete="off"
            className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
          />
        </div>
        <button
          type="submit"
          disabled={busy || !url}
          className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          {busy ? 'Testing…' : 'Save & Test'}
        </button>
      </form>
      {status && (
        <div className={`text-[12.5px] font-medium ${status.ok ? 'text-emerald-600' : 'text-rose-500'}`}>
          {status.text}
        </div>
      )}

      {grouped.length > 0 && (
        <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-color)' }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-[13px] font-bold th-ink">Show on the Home tab ({pinned.length})</div>
            <div className="text-[11.5px] th-ink-muted">
              Tip: tap <strong>Add</strong> or <strong>Customize</strong> directly on the Home tab to reorder, hide, rename or pick icons.
            </div>
          </div>
          {grouped.map(([domain, list]) => (
            <div key={domain}>
              <div className="text-[11.5px] font-semibold uppercase tracking-wide th-ink-muted mb-1.5">
                {DOMAIN_LABELS[domain] || domain}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((e) => {
                  const on = pinned.includes(e.entity_id);
                  return (
                    <button
                      key={e.entity_id}
                      type="button"
                      title={e.entity_id}
                      onClick={() => toggle(e.entity_id)}
                      className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer ${
                        on ? 'text-white' : 'th-control'
                      }`}
                      style={on ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                    >
                      {e.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

// ==================== PRESENCE ====================

export const PresenceSection: React.FC<{
  settings: SettingsMap;
  flash: (m: string) => void;
  onSettingsChanged: () => void;
}> = ({ settings, flash, onSettingsChanged }) => {
  const [presence, setPresence] = useState<PresenceState | null>(null);
  const [candidates, setCandidates] = useState<HomeEntity[]>([]);
  const [showSensors, setShowSensors] = useState(false);
  const [delay, setDelay] = useState(settings.presenceAwayDelayMin || '10');
  const [wakeCandidates, setWakeCandidates] = useState<HomeEntity[]>([]);
  const [hold, setHold] = useState(settings.presenceWakeHoldMin || '15');
  const wakeChosen = useMemo<string[]>(() => {
    try {
      return JSON.parse(settings.presenceWakeEntities || '[]');
    } catch {
      return [];
    }
  }, [settings.presenceWakeEntities]);
  const enabled = settings.presenceEnabled === 'true';
  const override = settings.presenceOverride || 'auto';
  const chosen = useMemo<string[]>(() => {
    try {
      return JSON.parse(settings.presenceEntities || '[]');
    } catch {
      return [];
    }
  }, [settings.presenceEntities]);

  const load = useCallback(async () => {
    setPresence(await api.getPresence());
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 15000);
    api
      .getHomeEntities('presence')
      .then((r) => setCandidates(r.entities))
      .catch(() => undefined);
    api
      .getHomeEntities('wake')
      .then((r) => setWakeCandidates(r.entities))
      .catch(() => undefined);
    return () => window.clearInterval(t);
  }, [load]);

  const update = async (data: Partial<SettingsMap>) => {
    await api.updateSettings(data);
    onSettingsChanged();
    window.setTimeout(load, 300);
  };

  const toggleEntity = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    update({ presenceEntities: JSON.stringify(next) });
  };

  const toggleWake = (id: string) => {
    const next = wakeChosen.includes(id) ? wakeChosen.filter((x) => x !== id) : [...wakeChosen, id];
    update({ presenceWakeEntities: JSON.stringify(next) });
  };

  // Doors, locks and garage doors make sense as "someone is walking in" triggers;
  // battery/connectivity binary sensors do not.
  const WAKE_CLASSES = ['door', 'garage_door', 'opening', 'window', 'motion', 'occupancy', 'presence', 'lock'];
  const visibleWake = wakeCandidates.filter(
    (e) =>
      wakeChosen.includes(e.entity_id) ||
      e.domain === 'lock' ||
      e.domain === 'cover' ||
      (e.domain === 'binary_sensor' && WAKE_CLASSES.includes(e.device_class || ''))
  );

  const visibleCandidates = candidates.filter(
    (e) =>
      chosen.includes(e.entity_id) ||
      e.domain === 'person' ||
      e.domain === 'device_tracker' ||
      (showSensors && (e.domain === 'input_boolean' || e.device_class === 'occupancy' || e.device_class === 'presence' || e.device_class === 'motion'))
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const statusText =
    presence?.status === 'disabled'
      ? 'Off'
      : presence?.away
        ? 'Away: displays that opt in are blacked out'
        : presence?.status === 'away' && presence.pendingAwayAt
          ? `Everyone left; blacking out at ${new Date(presence.pendingAwayAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : presence?.status === 'unknown'
            ? 'No signal yet (treated as home)'
            : 'Someone is home';

  return (
    <section className="rounded-3xl border p-5 space-y-4" style={card} data-section="presence">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-emerald-500" />
          <h3 className="font-editorial text-[21px] th-ink">Presence &amp; Away Mode</h3>
        </div>
        <label className="flex items-center gap-2 text-[13px] font-semibold th-ink cursor-pointer">
          <input
            type="checkbox"
            data-setting="presence-enabled"
            checked={enabled}
            onChange={(e) => update({ presenceEnabled: String(e.target.checked) })}
            className="w-4 h-4 accent-sky-600"
          />
          Detect when nobody is home
        </label>
      </div>

      <div
        className="px-4 py-3 rounded-2xl text-[13.5px] font-medium flex flex-wrap items-center justify-between gap-2"
        style={{ backgroundColor: 'var(--surface-bg)' }}
      >
        <span className={presence?.away ? 'text-slate-500' : 'text-emerald-600'}>{statusText}</span>
        <div className="flex gap-1">
          {(['auto', 'home', 'away'] as const).map((o) => (
            <button
              key={o}
              type="button"
              disabled={!enabled}
              onClick={() => {
                update({ presenceOverride: o });
                flash(o === 'auto' ? 'Presence back on automatic' : `Forced ${o}`);
              }}
              className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer disabled:opacity-40 ${
                override === o ? 'text-white' : 'th-control'
              }`}
              style={override === o ? { backgroundColor: 'var(--fab-blue)' } : undefined}
            >
              {o === 'auto' ? 'Automatic' : o === 'home' ? 'Force home' : 'Force away'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[13px] th-ink-secondary">
        Wait
        <input
          type="number"
          min={0}
          max={240}
          value={delay}
          onChange={(e) => setDelay(e.target.value)}
          onBlur={() => update({ presenceAwayDelayMin: delay })}
          className="w-20 px-2.5 py-1.5 rounded-lg th-input"
        />
        minutes after the last person leaves before blacking out.
      </div>

      <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }}>
        <div className="flex items-center justify-between">
          <div className="text-[13px] font-bold th-ink flex items-center gap-1.5">
            <Wifi className="w-4 h-4" /> Home Assistant trackers
          </div>
          <label className="text-[12px] th-ink-muted flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showSensors} onChange={(e) => setShowSensors(e.target.checked)} />
            show sensors &amp; helpers
          </label>
        </div>
        {candidates.length === 0 ? (
          <p className="text-[12px] th-ink-muted">
            Connect Home Assistant above to use phone tracking from the Home Assistant Companion app.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {visibleCandidates.map((e) => {
              const on = chosen.includes(e.entity_id);
              return (
                <button
                  key={e.entity_id}
                  type="button"
                  title={e.entity_id}
                  onClick={() => toggleEntity(e.entity_id)}
                  className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer ${
                    on ? 'text-white' : 'th-control'
                  }`}
                  style={on ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                >
                  {e.name} <span className="opacity-70">· {e.state.replace(/_/g, ' ')}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }} data-section="wake">
        <div className="text-[13px] font-bold th-ink flex items-center gap-1.5">
          <DoorOpen className="w-4 h-4" /> Wake the screens instantly
          {presence?.live && (
            <span className={`ml-1 text-[11px] font-medium ${presence.live.connected ? 'text-emerald-600' : 'text-amber-600'}`}>
              {presence.live.connected ? '· live' : '· not connected'}
            </span>
          )}
        </div>
        <p className="text-[12px] th-ink-muted">
          When one of these opens or unlocks, blacked-out screens light up right away instead of waiting for phones to
          check in. They stay on at least
          <input
            type="number"
            min={1}
            max={120}
            value={hold}
            onChange={(e) => setHold(e.target.value)}
            onBlur={() => update({ presenceWakeHoldMin: hold })}
            className="w-16 mx-1.5 px-2 py-1 rounded-lg th-input"
          />
          minutes.
        </p>
        {presence?.wake && (
          <p className="text-[12px] text-emerald-600 font-medium">
            Awake: {presence.wake.label} at{' '}
            {new Date(presence.wake.until - Number(hold || 15) * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </p>
        )}
        {visibleWake.length === 0 ? (
          <p className="text-[12px] th-ink-muted">No door sensors, locks or garage doors in Home Assistant yet.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {visibleWake.map((e) => {
              const on = wakeChosen.includes(e.entity_id);
              return (
                <button
                  key={e.entity_id}
                  type="button"
                  title={e.entity_id}
                  onClick={() => toggleWake(e.entity_id)}
                  className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer ${on ? 'text-white' : 'th-control'}`}
                  style={on ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                >
                  {e.name} <span className="opacity-70">· {e.state.replace(/_/g, ' ')}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-color)' }}>
        <div className="text-[13px] font-bold th-ink flex items-center gap-1.5">
          <Monitor className="w-4 h-4" /> iPhone Shortcuts (no app needed)
        </div>
        <p className="text-[12px] th-ink-muted">
          In Shortcuts → Automation, make “When I arrive home” and “When I leave home” automations with a{' '}
          <em>Get contents of URL</em> action pointing at:
        </p>
        <code className="block text-[11.5px] px-3 py-2 rounded-lg th-control break-all">
          {origin}/api/presence/report?who=YourName&amp;state=home
        </code>
        <code className="block text-[11.5px] px-3 py-2 rounded-lg th-control break-all">
          {origin}/api/presence/report?who=YourName&amp;state=away
        </code>
        {presence && presence.signals.length > 0 && (
          <div className="pt-2 space-y-1">
            {presence.signals.map((s) => (
              <div key={s.id} className="flex items-center justify-between text-[12.5px] th-ink">
                <span>
                  <span
                    className={`inline-block w-2 h-2 rounded-full mr-2 ${
                      s.home === true ? 'bg-emerald-500' : s.home === false ? 'bg-slate-400' : 'bg-amber-400'
                    }`}
                  />
                  {s.label}{' '}
                  <span className="th-ink-muted">
                    · {s.home === true ? 'home' : s.home === false ? 'away' : s.state}
                    {s.source === 'report' && s.updated_at ? ` · ${relTime(s.updated_at)}` : ''}
                  </span>
                </span>
                {s.source === 'report' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.clearPresenceReport(s.label);
                      load();
                    }}
                    className="p-1 rounded th-ink-muted hover:text-rose-500 cursor-pointer"
                    title="Forget this reporter"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
