import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Baby,
  Calendar,
  CalendarPlus,
  Camera,
  Check,
  Home,
  Image,
  ListChecks,
  Monitor,
  Plus,
  Settings as SettingsIcon,
  StickyNote,
  Tv,
  Upload,
  Users,
  X
} from 'lucide-react';
import type {
  AuthStatus,
  BabyMonitorStatus,
  CalendarEvent,
  DisplayDevice,
  DisplayProfile,
  Member,
  PhotoAlbum,
  PresenceState,
  SettingsMap,
  TabId,
  ThemeId,
  WeatherInfo
} from '../types';
import type { ResolvedTheme } from '../theme';
import { api } from '../api';
import { HomeView } from './HomeView';
import { CamerasView } from './CamerasView';
import { PhotosView } from './PhotosView';
import { ListsView } from './ListsView';
import { NotesView } from './NotesView';
import { SettingsView } from './SettingsView';
import { AuthGate } from './AuthGate';
import { BabyMonitorSection } from './BabyMonitorSettings';
import { SecuritySection } from './SecuritySettings';
import { DisplaysSection, PresenceSection, SmartHomeSection } from './HomeSettings';
import { addDays, toDateStr } from '../utils/date';

type CompanionTab = 'home' | 'cameras' | 'photos' | 'family' | 'settings';
type FamilySubTab = 'lists' | 'agenda' | 'notes' | 'displays';

interface MobileCompanionShellProps {
  deviceId: string;
  device: DisplayDevice | null;
  onDeviceUpdated: (d: DisplayDevice) => void;
  onSwitchToWallMode: () => void;
  members: Member[];
  settings: SettingsMap;
  weather: WeatherInfo | null;
  presence: PresenceState | null;
  activeTheme: ResolvedTheme;
  hiddenTabs: TabId[];
  authStatus: AuthStatus | null;
  babyStatus: BabyMonitorStatus | null;
  babyOpen: boolean;
  onOpenBabyMonitor: () => void;
  onAuthChanged: () => void;
  onDataChanged: () => void;
  onReloadBootstrap: () => void;
  onReloadBabyStatus: () => void;
  onReloadPresence: () => void;
  onToggleTabVisibility: (tab: TabId) => void;
  onChangeColorMode: (mode: 'member' | 'calendar') => void;
  onToggleSolarTester: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onStartScreensaver: (source?: string) => void;
  displaySource: string;
  onSaveDeviceProfile: (patch: Partial<DisplayProfile>) => void;
  flash: (msg: string) => void;
}

function formatAgendaTime(ev: CalendarEvent): string {
  if (ev.all_day || !ev.time_start) return 'All day';
  const [hStr, mStr] = ev.time_start.split(':');
  const h = Number(hStr);
  const m = Number(mStr || 0);
  if (!Number.isFinite(h)) return ev.time_start;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function formatDayHeading(key: string, todayKey: string, tomorrowKey: string): string {
  if (key === todayKey) return 'Today';
  if (key === tomorrowKey) return 'Tomorrow';
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export const MobileCompanionShell: React.FC<MobileCompanionShellProps> = ({
  deviceId,
  device,
  onDeviceUpdated,
  onSwitchToWallMode,
  members,
  settings,
  weather,
  presence,
  activeTheme,
  hiddenTabs,
  authStatus,
  babyStatus,
  babyOpen,
  onOpenBabyMonitor,
  onAuthChanged,
  onDataChanged,
  onReloadBootstrap,
  onReloadBabyStatus,
  onReloadPresence,
  onToggleTabVisibility,
  onChangeColorMode,
  onToggleSolarTester,
  onSelectTheme,
  onStartScreensaver,
  displaySource,
  onSaveDeviceProfile,
  flash
}) => {
  const [tab, setTab] = useState<CompanionTab>('home');
  const [familySub, setFamilySub] = useState<FamilySubTab>('lists');
  const [uploading, setUploading] = useState(false);

  // Quick Note modal
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [notePinned, setNotePinned] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  // Quick Event modal
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => toDateStr(new Date()));
  const [eventTime, setEventTime] = useState('18:00');
  const [eventAllDay, setEventAllDay] = useState(false);
  const [eventMemberId, setEventMemberId] = useState<number>(0);
  const [savingEvent, setSavingEvent] = useState(false);

  // Mobile Agenda state
  const [agendaEvents, setAgendaEvents] = useState<CalendarEvent[]>([]);
  const [loadingAgenda, setLoadingAgenda] = useState(false);

  // Wall Displays Remote state
  const [allDevices, setAllDevices] = useState<DisplayDevice[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [savingRemoteId, setSavingRemoteId] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);

  const locked = Boolean(authStatus?.enabled && !authStatus.authenticated);

  const loadAgenda = useCallback(async () => {
    setLoadingAgenda(true);
    try {
      const start = new Date();
      const end = addDays(start, 7);
      const evs = await api.getEvents(toDateStr(start), toDateStr(end));
      setAgendaEvents(evs || []);
    } catch {
      // ignore
    } finally {
      setLoadingAgenda(false);
    }
  }, []);

  const loadRemoteDisplays = useCallback(async () => {
    try {
      const [devs, albs] = await Promise.all([api.getDevices(), api.getAlbums()]);
      setAllDevices(devs || []);
      setAlbums(albs || []);
    } catch {
      // ignore if locked
    }
  }, []);

  useEffect(() => {
    if (tab === 'family' && familySub === 'agenda') loadAgenda();
    if (tab === 'family' && familySub === 'displays' && !locked) loadRemoteDisplays();
  }, [tab, familySub, locked, loadAgenda, loadRemoteDisplays]);

  const handleQuickPhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadPhotos(files, 'photo');
      onReloadBootstrap();
      flash(
        uploaded.length === 1
          ? 'Photo uploaded to screensaver!'
          : `${uploaded.length} photos uploaded to screensaver!`
      );
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleCreateQuickNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim() && !noteTitle.trim()) return;
    setSavingNote(true);
    try {
      await api.createNote({
        title: noteTitle.trim(),
        body: noteBody.trim() || noteTitle.trim(),
        color_key: 'sunshine',
        author: device?.name || 'Phone',
        pinned: notePinned
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteModalOpen(false);
      flash('Note posted to wall displays!');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Could not post note');
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateQuickEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    setSavingEvent(true);
    try {
      const startTime = eventAllDay ? '' : eventTime || '09:00';
      let endTime = '';
      if (!eventAllDay && startTime) {
        const [h, m] = startTime.split(':').map(Number);
        const endH = Math.min(23, (h || 9) + 1);
        endTime = `${String(endH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
      }
      await api.createEvent({
        title: eventTitle.trim(),
        date_start: eventDate,
        date_end: eventDate,
        time_start: startTime,
        time_end: endTime,
        all_day: eventAllDay,
        member_ids: eventMemberId ? [eventMemberId] : []
      });
      setEventTitle('');
      setEventModalOpen(false);
      onDataChanged();
      if (tab === 'family' && familySub === 'agenda') loadAgenda();
      flash('Event added to family calendar!');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Could not add event');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleRemotePatch = async (target: DisplayDevice, patch: Partial<DisplayProfile>) => {
    setSavingRemoteId(target.id);
    const nextProfile = { ...target.profile, ...patch };
    setAllDevices((prev) =>
      prev.map((d) => (d.id === target.id ? { ...d, profile: nextProfile } : d))
    );
    try {
      const updated = await api.updateDevice(target.id, { profile: nextProfile });
      setAllDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      if (updated.id === deviceId) onDeviceUpdated(updated);
      flash(`Updated ${target.name}`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Could not update display');
    } finally {
      setSavingRemoteId(null);
    }
  };

  const handleForceHome = async () => {
    try {
      await api.updateSettings({ presenceOverride: 'home' });
      onReloadBootstrap();
      window.setTimeout(onReloadPresence, 300);
      flash('Forced Home — wall displays staying awake');
    } catch {
      flash('Could not update presence');
    }
  };

  const todayKey = toDateStr(new Date());
  const tomorrowKey = toDateStr(addDays(new Date(), 1));

  // Group agenda events by YYYY-MM-DD
  const agendaByDay: [string, CalendarEvent[]][] = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of agendaEvents) {
      const key = ev.date_start || todayKey;
      const list = map.get(key) || [];
      list.push(ev);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.time_start || '').localeCompare(b.time_start || ''));
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [agendaEvents, todayKey]);

  const memberById = React.useMemo(() => {
    const m = new Map<number, Member>();
    for (const mem of members) m.set(mem.id, mem);
    return m;
  }, [members]);

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
      data-ui-mode="companion"
    >
      {/* Hidden native camera-roll picker */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleQuickPhotoUpload(e.target.files)}
      />

      {/* Compact Mobile Top Bar */}
      <header
        className="shrink-0 flex items-center justify-between gap-2 px-4 pb-2.5 border-b"
        style={{
          paddingTop: 'max(env(safe-area-inset-top), 10px)',
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
      >
        <div className="min-w-0">
          <div className="font-editorial text-[19px] leading-tight th-ink truncate">
            {settings.householdName || 'Home Controller'}
          </div>
          <div className="flex items-center gap-2 text-[11.5px] th-ink-muted mt-0.5">
            {weather && (
              <span>
                {Math.round(weather.temp)}°{weather.unit} · {weather.condition}
              </span>
            )}
            {presence && presence.status !== 'disabled' && (
              <span className="inline-flex items-center gap-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    presence.away ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                />
                {presence.away ? 'Away' : 'Home'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {babyStatus?.camera && (
            <button
              type="button"
              onClick={onOpenBabyMonitor}
              className={`px-2.5 py-1.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                babyOpen || babyStatus.online
                  ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                  : 'th-control'
              }`}
              title="Open Baby Monitor"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  babyStatus.online ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                }`}
              />
              <Baby className="w-3.5 h-3.5" />
              <span>{babyStatus.online ? 'Live' : 'Baby'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSwitchToWallMode}
            className="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold th-control inline-flex items-center gap-1 cursor-pointer"
            title="Switch to Full Wall Display layout"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Wall</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Viewport */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* HOME CONTROLLER TAB */}
        {tab === 'home' && (
          <div className="flex-1 overflow-y-auto">
            {/* Quick Action Strip */}
            <div className="px-4 pt-3.5 pb-1 grid grid-cols-4 gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => photoInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border cursor-pointer active:scale-95 transition-transform"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center">
                  <Upload className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-semibold th-ink text-center leading-tight">
                  {uploading ? 'Uploading…' : 'Add Photo'}
                </span>
              </button>

              {babyStatus?.camera ? (
                <button
                  type="button"
                  onClick={onOpenBabyMonitor}
                  className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border cursor-pointer active:scale-95 transition-transform relative"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: babyStatus.online
                      ? 'rgba(16, 185, 129, 0.45)'
                      : 'var(--border-color)'
                  }}
                >
                  {babyStatus.online && (
                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                    <Baby className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-semibold th-ink text-center leading-tight">
                    Monitor
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTab('family');
                    setFamilySub('displays');
                  }}
                  className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border cursor-pointer active:scale-95 transition-transform"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
                    <Tv className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-semibold th-ink text-center leading-tight">
                    Displays
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setNoteModalOpen(true)}
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border cursor-pointer active:scale-95 transition-transform"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <StickyNote className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-semibold th-ink text-center leading-tight">
                  Post Note
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEventModalOpen(true)}
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border cursor-pointer active:scale-95 transition-transform"
                style={{
                  backgroundColor: 'var(--surface-bg)',
                  borderColor: 'var(--border-color)'
                }}
              >
                <div className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center">
                  <CalendarPlus className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-semibold th-ink text-center leading-tight">
                  Add Event
                </span>
              </button>
            </div>

            {/* Presence Away Quick Override */}
            {presence?.away && !locked && (
              <div className="px-4 pt-2">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10">
                  <div className="text-[12px] font-medium text-amber-500">
                    House marked <strong>Away</strong> · wall screens dimmed
                  </div>
                  <button
                    type="button"
                    onClick={handleForceHome}
                    className="px-3 py-1 rounded-full text-[11.5px] font-semibold bg-amber-500 text-white cursor-pointer shrink-0"
                  >
                    Force Home
                  </button>
                </div>
              </div>
            )}

            {/* Smart Home Controls */}
            {locked ? (
              <AuthGate
                deviceId={deviceId}
                deviceLabel={device?.name || 'This phone'}
                areaName="Smart Home"
                onUnlocked={onAuthChanged}
              />
            ) : (
              <HomeView
                onOpenSettings={() => setTab('settings')}
                activeTheme={activeTheme}
                device={device}
                onDeviceUpdated={onDeviceUpdated}
              />
            )}
          </div>
        )}

        {/* CAMERAS TAB */}
        {tab === 'cameras' &&
          (locked ? (
            <AuthGate
              deviceId={deviceId}
              deviceLabel={device?.name || 'This phone'}
              areaName="Cameras"
              onUnlocked={onAuthChanged}
            />
          ) : (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {babyStatus?.camera && (
                <div className="px-4 pt-3 pb-1 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenBabyMonitor}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: babyStatus.online
                        ? 'rgba(16, 185, 129, 0.45)'
                        : 'var(--border-color)'
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                        <Baby className="w-5 h-5" />
                      </div>
                      <div className="text-left min-w-0">
                        <div className="text-[14px] font-semibold th-ink truncate">
                          {babyStatus.camera.name}
                        </div>
                        <div className="text-[11.5px] th-ink-muted">
                          {babyStatus.online
                            ? 'Online · tap to watch & listen with motion/cry alerts'
                            : 'Offline · plug in camera to auto-start'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                        babyStatus.online
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : 'bg-slate-500/15 text-slate-400'
                      }`}
                    >
                      {babyStatus.online ? 'Live' : 'Standby'}
                    </span>
                  </button>
                </div>
              )}
              <CamerasView />
            </div>
          ))}

        {/* PHOTOS TAB */}
        {tab === 'photos' && (
          <PhotosView
            onStartScreensaver={onStartScreensaver}
            onPhotosChanged={onReloadBootstrap}
            displaySource={displaySource}
            displayName={device?.name || 'This phone'}
            onSetDisplaySource={(source) => onSaveDeviceProfile({ screensaverSource: source })}
          />
        )}

        {/* FAMILY TAB (Lists / Agenda / Notes / Wall Displays Remote) */}
        {tab === 'family' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Sub-tab Pill Switcher */}
            <div
              className="shrink-0 flex items-center gap-1.5 px-4 py-2.5 border-b overflow-x-auto"
              style={{
                backgroundColor: 'var(--surface-bg)',
                borderColor: 'var(--border-color)'
              }}
            >
              {(
                [
                  { id: 'lists', label: 'Lists', icon: ListChecks },
                  { id: 'agenda', label: 'Agenda', icon: Calendar },
                  { id: 'notes', label: 'Notes', icon: StickyNote },
                  { id: 'displays', label: 'Displays', icon: Tv }
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = familySub === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFamilySub(item.id)}
                    className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                      active ? 'text-white' : 'th-control'
                    }`}
                    style={active ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {familySub === 'lists' && <ListsView activeTheme={activeTheme} />}
            {familySub === 'notes' && <NotesView members={members} activeTheme={activeTheme} />}

            {/* Mobile Vertical Agenda */}
            {familySub === 'agenda' && (
              <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-editorial text-[20px] th-ink">Next 7 Days</h2>
                  <button
                    type="button"
                    onClick={() => setEventModalOpen(true)}
                    className="px-3.5 py-1.5 rounded-full text-white text-[12.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--fab-blue)' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Event
                  </button>
                </div>

                {loadingAgenda ? (
                  <div className="text-[13px] th-ink-muted py-6 text-center">Loading schedule…</div>
                ) : agendaByDay.length === 0 ? (
                  <div
                    className="rounded-2xl border p-6 text-center text-[13px] th-ink-muted"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    No upcoming events in the next 7 days.
                  </div>
                ) : (
                  agendaByDay.map(([dayKey, evs]) => (
                    <div key={dayKey} className="space-y-2">
                      <div className="text-[12px] font-bold uppercase tracking-wider th-ink-muted">
                        {formatDayHeading(dayKey, todayKey, tomorrowKey)}
                      </div>
                      <div className="space-y-2">
                        {evs.map((ev) => {
                          const firstMember = (ev.member_ids || [])
                            .map((mid) => memberById.get(mid))
                            .find(Boolean);
                          return (
                            <div
                              key={ev.id}
                              className="flex items-start gap-3 px-3.5 py-3 rounded-2xl border"
                              style={{
                                backgroundColor: 'var(--surface-bg)',
                                borderColor: 'var(--border-color)'
                              }}
                            >
                              <div className="text-[12px] font-semibold th-ink-muted w-16 shrink-0 pt-0.5">
                                {formatAgendaTime(ev)}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[14px] font-semibold th-ink leading-snug">
                                  {ev.title}
                                </div>
                                {(ev.location || firstMember) && (
                                  <div className="text-[11.5px] th-ink-muted mt-0.5 flex flex-wrap items-center gap-2">
                                    {firstMember && (
                                      <span className="inline-flex items-center gap-1">
                                        <span>{firstMember.avatar || '•'}</span>
                                        {firstMember.name}
                                      </span>
                                    )}
                                    {ev.location && <span className="truncate">{ev.location}</span>}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Wall Displays Remote Control */}
            {familySub === 'displays' &&
              (locked ? (
                <AuthGate
                  deviceId={deviceId}
                  deviceLabel={device?.name || 'This phone'}
                  areaName="Display Controls"
                  onUnlocked={onAuthChanged}
                />
              ) : (
                <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
                  <div>
                    <h2 className="font-editorial text-[20px] th-ink">Wall Display Remote</h2>
                    <p className="text-[12px] th-ink-muted">
                      Change screensaver albums, Baby Monitor auto-popup, or away blackout on any
                      tablet in the house.
                    </p>
                  </div>

                  {allDevices.map((d) => {
                    const busy = savingRemoteId === d.id;
                    return (
                      <div
                        key={d.id}
                        className="rounded-2xl border p-4 space-y-3"
                        style={{
                          backgroundColor: 'var(--surface-bg)',
                          borderColor: 'var(--border-color)'
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[14.5px] font-semibold th-ink truncate">
                              {d.name}
                              {d.id === deviceId && (
                                <span className="ml-1.5 text-[11px] font-normal th-ink-muted">
                                  (this phone)
                                </span>
                              )}
                            </div>
                          </div>
                          {busy && (
                            <span className="text-[11px] text-sky-500 font-semibold">Saving…</span>
                          )}
                        </div>

                        <div>
                          <label className="block text-[11.5px] font-semibold th-ink-muted mb-1">
                            Screensaver shows
                          </label>
                          <select
                            value={d.profile.screensaverSource || 'household'}
                            onChange={(e) =>
                              handleRemotePatch(d, { screensaverSource: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-xl text-[13px] th-input"
                          >
                            <option value="household">Household default</option>
                            <option value="selected">Selected photos</option>
                            <option value="art">Art gallery</option>
                            <option value="photos">Uploaded photos</option>
                            <option value="all">Everything</option>
                            {albums.map((a) => (
                              <option key={a.id} value={`album:${a.id}`}>
                                Album: {a.name} ({a.photo_count})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleRemotePatch(d, {
                                babyMonitorEnabled: !d.profile.babyMonitorEnabled
                              })
                            }
                            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                              d.profile.babyMonitorEnabled
                                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40'
                                : 'th-control border-transparent'
                            }`}
                          >
                            <Baby className="w-3.5 h-3.5" />
                            Baby Monitor {d.profile.babyMonitorEnabled ? 'On' : 'Off'}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleRemotePatch(d, { awayBlackout: !d.profile.awayBlackout })
                            }
                            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                              d.profile.awayBlackout
                                ? 'bg-sky-500/15 text-sky-500 border-sky-500/40'
                                : 'th-control border-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Away Blackout {d.profile.awayBlackout ? 'On' : 'Off'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' &&
          (locked ? (
            <AuthGate
              deviceId={deviceId}
              deviceLabel={device?.name || 'This phone'}
              areaName="Settings"
              onUnlocked={onAuthChanged}
            />
          ) : (
            <SettingsView
              members={members}
              settings={settings}
              weather={weather}
              activeTheme={activeTheme}
              hiddenTabs={hiddenTabs}
              onToggleTabVisibility={onToggleTabVisibility}
              onChangeColorMode={onChangeColorMode}
              onToggleSolarTester={onToggleSolarTester}
              onStartCustomizeToday={onSwitchToWallMode}
              onSelectTheme={onSelectTheme}
              onDataChanged={onDataChanged}
              topSections={
                <>
                  <BabyMonitorSection
                    deviceId={deviceId}
                    settings={settings}
                    babyStatus={babyStatus}
                    onDeviceSaved={onDeviceUpdated}
                    onSettingsChanged={() => {
                      onReloadBootstrap();
                      window.setTimeout(onReloadBabyStatus, 400);
                    }}
                    onOpenMonitor={onOpenBabyMonitor}
                    flash={flash}
                  />
                  <SecuritySection
                    deviceId={deviceId}
                    deviceLabel={device?.name || 'This phone'}
                    authStatus={authStatus}
                    onAuthChanged={onAuthChanged}
                    flash={flash}
                  />
                  <DisplaysSection
                    deviceId={deviceId}
                    settings={settings}
                    onDeviceSaved={onDeviceUpdated}
                    onSettingsChanged={onReloadBootstrap}
                    flash={flash}
                  />
                  <SmartHomeSection flash={flash} onSettingsChanged={onReloadBootstrap} />
                  <PresenceSection
                    settings={settings}
                    flash={flash}
                    onSettingsChanged={() => {
                      onReloadBootstrap();
                      window.setTimeout(onReloadPresence, 400);
                    }}
                  />
                </>
              }
            />
          ))}
      </div>

      {/* Fixed Thumb-Friendly Bottom Tab Bar */}
      <nav
        className="shrink-0 grid grid-cols-5 border-t px-1 pt-1.5"
        style={{
          paddingBottom: 'max(env(safe-area-inset-bottom), 8px)',
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
        aria-label="Mobile Controller Navigation"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'cameras', label: 'Cameras', icon: Camera },
            { id: 'photos', label: 'Photos', icon: Image },
            { id: 'family', label: 'Family', icon: Users },
            { id: 'settings', label: 'Settings', icon: SettingsIcon }
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl cursor-pointer transition-colors"
              style={{
                color: active ? 'var(--fab-blue)' : 'var(--ink-muted)'
              }}
            >
              <div
                className="px-3 py-1 rounded-full transition-colors"
                style={{
                  backgroundColor: active ? 'rgba(56, 189, 248, 0.14)' : 'transparent'
                }}
              >
                <Icon className="w-5 h-5" />
              </div>
              <span className="text-[10.5px] font-semibold">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quick Note Bottom Sheet */}
      {noteModalOpen && (
        <div
          className="fixed inset-0 z-[95] bg-black/50 flex items-end justify-center p-3"
          onClick={() => setNoteModalOpen(false)}
        >
          <form
            onSubmit={handleCreateQuickNote}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border p-5 space-y-3.5 shadow-2xl"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-editorial text-[20px] th-ink">Post Note to Wall</h3>
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="p-1.5 rounded-full th-control cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Title (optional)"
              className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
            />
            <textarea
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write a reminder or message for the kitchen display…"
              rows={3}
              required
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input resize-none"
            />
            <label className="flex items-center gap-2 text-[13px] th-ink cursor-pointer">
              <input
                type="checkbox"
                checked={notePinned}
                onChange={(e) => setNotePinned(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              Pin to Today dashboard
            </label>
            <button
              type="submit"
              disabled={savingNote || !noteBody.trim()}
              className="w-full py-2.5 rounded-xl text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              {savingNote ? 'Posting…' : 'Post Note'}
            </button>
          </form>
        </div>
      )}

      {/* Quick Event Bottom Sheet */}
      {eventModalOpen && (
        <div
          className="fixed inset-0 z-[95] bg-black/50 flex items-end justify-center p-3"
          onClick={() => setEventModalOpen(false)}
        >
          <form
            onSubmit={handleCreateQuickEvent}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border p-5 space-y-3.5 shadow-2xl"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-editorial text-[20px] th-ink">Quick Add Event</h3>
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="p-1.5 rounded-full th-control cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Event title (e.g., Pediatrician checkup)"
              required
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11.5px] font-semibold th-ink-muted mb-1">Date</label>
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                />
              </div>
              {!eventAllDay && (
                <div>
                  <label className="block text-[11.5px] font-semibold th-ink-muted mb-1">Time</label>
                  <input
                    type="time"
                    value={eventTime}
                    onChange={(e) => setEventTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[13px] th-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={eventAllDay}
                  onChange={(e) => setEventAllDay(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
                All day
              </label>
              {members.length > 0 && (
                <select
                  value={eventMemberId}
                  onChange={(e) => setEventMemberId(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xl text-[12.5px] th-input"
                >
                  <option value={0}>Everyone</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <button
              type="submit"
              disabled={savingEvent || !eventTitle.trim()}
              className="w-full py-2.5 rounded-xl text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              {savingEvent ? 'Adding…' : 'Add to Calendar'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
