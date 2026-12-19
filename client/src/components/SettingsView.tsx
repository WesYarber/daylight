import React, { useEffect, useState } from 'react';
import {
  Check,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  CloudSun,
  Monitor,
  RotateCcw,
  Palette,
  Sun,
  PanelLeft,
  Calendar,
  AlertCircle,
  X,
  Link2,
  Cloud,
  BellRing,
  Activity,
  LayoutGrid
} from 'lucide-react';
import type {
  CalDavAccount,
  CalendarSource,
  ColorKey,
  Member,
  SettingsMap,
  TabId,
  ThemeId,
  WeatherInfo
} from '../types';
import { api } from '../api';
import {
  COLOR_KEYS,
  formatDecimalHour,
  getCalendarCardColors,
  getSwatch,
  THEME_LIST,
  type ResolvedTheme
} from '../theme';
import { isScreensaverArtOnly } from '../utils/screensaverTransition';

interface SettingsViewProps {
  members: Member[];
  settings: SettingsMap;
  weather: WeatherInfo | null;
  activeTheme: ResolvedTheme;
  hiddenTabs: TabId[];
  onToggleTabVisibility: (tab: TabId) => void;
  onChangeColorMode: (mode: 'member' | 'calendar') => void;
  onToggleSolarTester: () => void;
  onStartCustomizeToday: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onDataChanged: () => void;
  /** Display, smart-home and presence cards rendered above the rest. */
  topSections?: React.ReactNode;
}

const TOGGLEABLE_TABS: { id: TabId; label: string; desc: string }[] = [
  { id: 'today', label: 'Today', desc: 'Morning briefing dashboard' },
  { id: 'home', label: 'Home', desc: 'Lights, thermostat & plugs via Home Assistant' },
  { id: 'cameras', label: 'Cameras', desc: 'Live Ring & Porch camera feeds' },
  { id: 'weather', label: 'Weather', desc: 'Local forecast, NWS alerts & radar' },
  { id: 'notes', label: 'Notes', desc: 'Family fridge sticky-note board' },
  { id: 'tasks', label: 'Tasks', desc: 'Household chore board' },
  { id: 'lists', label: 'Lists', desc: 'Groceries & project checklists' },
  { id: 'rewards', label: 'Rewards', desc: 'Star points & prize shop (hides chore points when off)' },
  { id: 'meals', label: 'Meals', desc: 'Weekly meal planner (hides calendar meals when off)' },
  { id: 'recipes', label: 'Recipes', desc: 'Family recipe box' },
  { id: 'photos', label: 'Photos', desc: 'Screensaver art & photo gallery' }
];

const PRESET_CAL_COLORS = [
  '#3a88fe',
  '#cb30e0',
  '#63da38',
  '#2e9e6b',
  '#ffcc00',
  '#ff8d28',
  '#ff383c',
  '#00c0d8',
  '#a67a63',
  '#5c5c5c'
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  members,
  settings,
  weather,
  activeTheme,
  hiddenTabs,
  onToggleTabVisibility,
  onChangeColorMode,
  onToggleSolarTester,
  onStartCustomizeToday,
  onSelectTheme,
  onDataChanged,
  topSections
}) => {
  const [householdName, setHouseholdName] = useState(settings.householdName || 'Daylight');
  const [timeFormat, setTimeFormat] = useState<'12h' | '24h'>(settings.timeFormat || '12h');
  const [weatherLocation, setWeatherLocation] = useState(settings.weatherLocation || '');
  const [weatherUnit, setWeatherUnit] = useState<'F' | 'C'>(settings.weatherUnit || 'F');
  const [idleMinutes, setIdleMinutes] = useState(settings.screensaverIdleMinutes || '5');
  const [intervalSeconds, setIntervalSeconds] = useState(
    settings.screensaverIntervalSeconds || '15'
  );
  const [showClock, setShowClock] = useState(!isScreensaverArtOnly(settings));
  const [doorbellEnabled, setDoorbellEnabled] = useState(
    settings.doorbellPopupEnabled !== 'false'
  );
  const [doorbellMotionEnabled, setDoorbellMotionEnabled] = useState(
    settings.doorbellMotionPopupEnabled === 'true'
  );
  const [doorbellMotionCooldown, setDoorbellMotionCooldown] = useState(
    settings.doorbellMotionCooldownSec || '180'
  );
  const [doorbellAutoDismiss, setDoorbellAutoDismiss] = useState(
    settings.doorbellAutoDismissSec || '35'
  );
  const [savedToast, setSavedToast] = useState('');

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<ColorKey>('teal');

  // Unified Calendars + Apple iCloud state
  const [calendars, setCalendars] = useState<CalendarSource[]>([]);
  const [icloudAccounts, setIcloudAccounts] = useState<CalDavAccount[]>([]);
  const [calModalMode, setCalModalMode] = useState<'add' | 'edit' | 'icloud-manage' | null>(null);
  const [editingCal, setEditingCal] = useState<CalendarSource | null>(null);
  const [managingAccount, setManagingAccount] = useState<CalDavAccount | null>(null);
  const [addKind, setAddKind] = useState<'local' | 'ics' | 'icloud'>('local');
  const [calName, setCalName] = useState('');
  const [calColor, setCalColor] = useState('#3a88fe');
  const [calUrl, setCalUrl] = useState('');
  const [calTitleMask, setCalTitleMask] = useState('');
  const [calHideFree, setCalHideFree] = useState(false);
  const [calHideAllDay, setCalHideAllDay] = useState(false);
  const [calWeekOnly, setCalWeekOnly] = useState(false);
  const [calMemberIds, setCalMemberIds] = useState<number[]>([]);
  // Apple iCloud form fields
  const [appleId, setAppleId] = useState('');
  const [applePass, setApplePass] = useState('');
  const [icloudErr, setIcloudErr] = useState('');
  const [calSaving, setCalSaving] = useState(false);
  const [calSyncing, setCalSyncing] = useState(false);
  const [syncingAcctId, setSyncingAcctId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadCalendars = async () => {
    const [calData, acctData] = await Promise.all([api.getCalendars(), api.getCalDavAccounts()]);
    setCalendars(calData);
    setIcloudAccounts(acctData);
    if (managingAccount) {
      const updated = acctData.find((a) => a.id === managingAccount.id) || null;
      setManagingAccount(updated);
    }
  };

  useEffect(() => {
    loadCalendars();
  }, []);

  const flash = (msg: string) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(''), 3000);
  };

  const openAddCalendar = () => {
    setCalModalMode('add');
    setEditingCal(null);
    setManagingAccount(null);
    setAddKind('local');
    setCalName('');
    setCalColor('#3a88fe');
    setCalUrl('');
    setCalTitleMask('');
    setCalHideFree(false);
    setCalHideAllDay(false);
    setCalWeekOnly(false);
    setCalMemberIds(members[0] ? [members[0].id] : []);
    setAppleId('');
    setApplePass('');
    setIcloudErr('');
    setConfirmDelete(false);
  };

  const openEditCalendar = (cal: CalendarSource) => {
    setCalModalMode('edit');
    setEditingCal(cal);
    setManagingAccount(null);
    setAddKind(cal.feed ? 'ics' : cal.caldav ? 'icloud' : 'local');
    setCalName(cal.feed ? cal.feed.name : cal.name);
    setCalColor(cal.color || '#3a88fe');
    setCalUrl(cal.feed?.url || '');
    setCalTitleMask(cal.feed?.title_mask || '');
    setCalHideFree(Boolean(cal.feed?.hide_free));
    setCalHideAllDay(Boolean(cal.feed?.hide_all_day));
    setCalWeekOnly(Boolean(cal.feed?.week_only));
    setCalMemberIds(cal.feed?.member_ids || cal.caldav?.member_ids || []);
    setIcloudErr('');
    setConfirmDelete(false);
  };

  const openManageIcloud = (acct: CalDavAccount) => {
    setCalModalMode('icloud-manage');
    setManagingAccount(acct);
    setEditingCal(null);
    setAppleId(acct.username);
    setApplePass('');
    setIcloudErr('');
    setConfirmDelete(false);
  };

  const handleToggleCalendar = async (cal: CalendarSource, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.updateCalendar(cal.id, { enabled: !cal.enabled });
    await loadCalendars();
    onDataChanged();
  };

  const handleSaveCalendarModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setIcloudErr('');
    setCalSaving(true);
    try {
      if (calModalMode === 'add') {
        if (addKind === 'icloud') {
          if (!appleId.trim() || !applePass.trim()) return;
          const res = await api.createCalDavAccount({
            label: 'Apple iCloud',
            username: appleId.trim(),
            password: applePass.trim()
          });
          flash(
            `Connected Apple iCloud (${res.sync.discovered ?? 0} calendars synced!)`
          );
        } else if (addKind === 'ics') {
          if (!calName.trim() || !calUrl.trim()) return;
          const res = await api.createIcalFeed({
            name: calName.trim(),
            url: calUrl.trim(),
            color: calColor,
            member_ids: calMemberIds,
            title_mask: calTitleMask.trim(),
            hide_free: calHideFree,
            hide_all_day: calHideAllDay,
            week_only: calWeekOnly
          });
          flash(
            res.sync.ok
              ? `Added "${calTitleMask.trim() || calName.trim()}"`
              : `Added with sync issue: ${res.sync.error}`
          );
        } else {
          if (!calName.trim()) return;
          await api.createCalendar({ name: calName.trim(), color: calColor });
          flash(`Added "${calName.trim()}"`);
        }
      } else if (calModalMode === 'edit' && editingCal) {
        if (!calName.trim()) return;
        if (editingCal.feed) {
          const res = await api.updateIcalFeed(editingCal.feed.id, {
            name: calName.trim(),
            url: calUrl.trim(),
            color: calColor,
            member_ids: calMemberIds,
            title_mask: calTitleMask.trim(),
            hide_free: calHideFree,
            hide_all_day: calHideAllDay,
            week_only: calWeekOnly
          });
          flash(res.sync.ok ? 'Calendar updated & synced' : `Saved (sync issue: ${res.sync.error})`);
        } else if (editingCal.caldav) {
          await api.updateCalDavCalendar(editingCal.caldav.id, {
            color: calColor,
            member_ids: calMemberIds
          });
          flash('iCloud calendar updated');
        } else {
          await api.updateCalendar(editingCal.id, {
            name: calName.trim(),
            color: calColor
          });
          flash('Calendar updated');
        }
      } else if (calModalMode === 'icloud-manage' && managingAccount) {
        const res = await api.updateCalDavAccount(managingAccount.id, {
          username: appleId.trim(),
          password: applePass.trim()
        });
        if (!res.sync.ok) {
          setIcloudErr(res.sync.error || 'Sync failed');
          return;
        }
        flash('Apple iCloud updated & synced');
      }
      setCalModalMode(null);
      await loadCalendars();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save calendar';
      if (addKind === 'icloud' || calModalMode === 'icloud-manage') {
        setIcloudErr(msg);
      } else {
        flash(msg);
      }
    } finally {
      setCalSaving(false);
    }
  };

  const handleSyncIcloudAccount = async (acctId: number) => {
    setSyncingAcctId(acctId);
    try {
      const res = await api.syncCalDavAccount(acctId);
      await loadCalendars();
      onDataChanged();
      flash(res.ok ? 'Apple iCloud synced' : `Sync issue: ${res.error}`);
    } finally {
      setSyncingAcctId(null);
    }
  };

  const handleToggleIcloudSubcal = async (calId: number, enabled: boolean) => {
    await api.updateCalDavCalendar(calId, { enabled });
    await loadCalendars();
    onDataChanged();
  };

  const handleDeleteIcloudAccount = async () => {
    if (!managingAccount) return;
    await api.deleteCalDavAccount(managingAccount.id);
    setCalModalMode(null);
    await loadCalendars();
    onDataChanged();
    flash('Disconnected Apple iCloud');
  };

  const handleSyncEditingFeed = async () => {
    if (!editingCal?.feed) return;
    setCalSyncing(true);
    try {
      const res = await api.syncIcalFeed(editingCal.feed.id);
      await loadCalendars();
      onDataChanged();
      flash(res.ok ? 'Calendar synced' : `Sync issue: ${res.error}`);
    } finally {
      setCalSyncing(false);
    }
  };

  const handleDeleteEditingCalendar = async () => {
    if (!editingCal) return;
    await api.deleteCalendar(editingCal.id);
    setCalModalMode(null);
    await loadCalendars();
    onDataChanged();
    flash(`Removed "${editingCal.name}"`);
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateSettings({
      householdName,
      timeFormat,
      weatherLocation,
      weatherUnit,
      screensaverIdleMinutes: idleMinutes,
      screensaverIntervalSeconds: intervalSeconds,
      screensaverShowClock: String(showClock),
      doorbellPopupEnabled: String(doorbellEnabled),
      doorbellMotionPopupEnabled: String(doorbellMotionEnabled),
      doorbellMotionCooldownSec: doorbellMotionCooldown,
      doorbellAutoDismissSec: doorbellAutoDismiss,
      resolveLocation: true
    });
    flash('Settings saved!');
    onDataChanged();
  };

  useEffect(() => {
    setShowClock(!isScreensaverArtOnly(settings));
  }, [settings.screensaverShowClock]);

  const handleToggleArtOnly = async (artOnly: boolean) => {
    const nextShowClock = !artOnly;
    setShowClock(nextShowClock);
    await api.updateSettings({ screensaverShowClock: String(nextShowClock) });
    flash(artOnly ? 'Screensaver set to Art Only mode' : 'Clock & weather shown on screensaver');
    onDataChanged();
  };

  const handleToggleDoorbellRing = async (checked: boolean) => {
    setDoorbellEnabled(checked);
    await api.updateSettings({ doorbellPopupEnabled: String(checked) });
    flash(checked ? 'Doorbell ring pop-up enabled' : 'Doorbell ring pop-up paused');
    onDataChanged();
  };

  const handleToggleDoorbellMotion = async (checked: boolean) => {
    setDoorbellMotionEnabled(checked);
    await api.updateSettings({
      doorbellMotionPopupEnabled: String(checked),
      doorbellMotionCooldownSec: doorbellMotionCooldown
    });
    flash(
      checked
        ? 'Front Door motion pop-up enabled'
        : 'Front Door motion pop-up turned off'
    );
    onDataChanged();
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await api.createMember({
      name: newName.trim(),
      initial: newName.trim()[0].toUpperCase(),
      color_key: newColor
    });
    setNewName('');
    flash(`Added ${newName.trim()}`);
    onDataChanged();
  };

  const handleUpdateMemberColor = async (m: Member, color_key: ColorKey) => {
    await api.updateMember(m.id, { color_key });
    onDataChanged();
  };

  const handleDeleteMember = async (m: Member) => {
    if (members.length <= 1) return;
    await api.deleteMember(m.id);
    flash(`Removed ${m.name}`);
    onDataChanged();
  };

  const handleResetDemo = async () => {
    await api.resetDemo();
    await loadCalendars();
    onDataChanged();
    flash('Demo data restored');
  };

  const handleClearDemo = async () => {
    await api.clearDemo();
    await loadCalendars();
    onDataChanged();
    flash('Cleared demo data');
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-6 transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {savedToast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-[13px] font-semibold animate-fadeIn">
          <Check className="w-4 h-4 text-emerald-400" />
          {savedToast}
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-8 pb-10">
        <div>
          <h2 className="font-editorial text-[28px] th-ink">Settings</h2>
          <p className="text-[13.5px] th-ink-secondary">
            Customize themes, calendars, sidebar tabs, family profiles, and display preferences.
          </p>
        </div>

        {topSections}

        {/* ==================== APPEARANCE & THEMES ==================== */}
        <section
          className="rounded-3xl border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-amber-500" />
              <h3 className="font-editorial text-[21px] th-ink">Themes &amp; Solar Rhythm</h3>
            </div>
            {weather && (
              <div className="text-[12px] flex items-center gap-1.5 th-ink-muted">
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  Today: Sunrise {formatDecimalHour(weather.sunriseHour ?? 6.75, settings.timeFormat)}{' '}
                  • Sunset {formatDecimalHour(weather.sunsetHour ?? 18.25, settings.timeFormat)}
                </span>
              </div>
            )}
          </div>

          {/* Solar Rhythm Testing Slider Toggle */}
          <div
            className="rounded-2xl px-4 py-2.5 border flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div>
              <div className="text-[13px] font-semibold th-ink">
                Solar Time-of-Day Testing Slider
              </div>
              <div className="text-[11.5px] th-ink-muted">
                Hidden by default for a clean wall view. Turn on to scrub the sun position &amp;
                preview Solar Rhythm transitions in the top bar.
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleSolarTester}
              aria-label="Toggle Solar Time-of-Day Testing Slider"
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                settings.showSolarTester === 'true'
                  ? 'bg-amber-500 justify-end'
                  : 'bg-slate-400/40 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {THEME_LIST.map((t) => {
              const selected = settings.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTheme(t.id)}
                  className={`rounded-2xl p-3 text-left border transition-all cursor-pointer flex flex-col gap-2.5 ${
                    selected ? 'ring-2 ring-sky-500 shadow-sm' : 'hover:opacity-95'
                  }`}
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div
                    className="h-14 rounded-xl overflow-hidden flex border"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div
                      className="w-6 h-full flex flex-col items-center justify-center gap-1"
                      style={{ backgroundColor: t.previewColors[0] }}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full opacity-75"
                        style={{ backgroundColor: t.previewColors[2] }}
                      />
                    </div>
                    <div
                      className="flex-1 p-2 flex flex-col justify-between"
                      style={{
                        background:
                          t.id === 'solar-circadian'
                            ? 'linear-gradient(125deg, #1e1b4b 0%, #f4a261 45%, #7dd3fc 70%, #0f172a 100%)'
                            : t.previewColors[1]
                      }}
                    >
                      <div className="flex gap-1">
                        <span
                          className="h-2 w-8 rounded-full opacity-75"
                          style={{ backgroundColor: t.previewColors[2] }}
                        />
                        <span
                          className="h-2 w-5 rounded-full opacity-40"
                          style={{ backgroundColor: t.previewColors[2] }}
                        />
                      </div>
                      <div className="flex justify-end">
                        <span
                          className="w-3.5 h-3.5 rounded-full"
                          style={{ backgroundColor: t.previewColors[2] }}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[13px] font-semibold th-ink">{t.name}</span>
                      {selected && <Check className="w-4 h-4 text-sky-500 stroke-[2.5]" />}
                    </div>
                    <div className="text-[11px] mt-0.5 th-ink-muted">{t.tagline}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ==================== UNIFIED CALENDARS SECTION ==================== */}
        <section
          className="rounded-3xl border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-sky-500" />
              <h3 className="font-editorial text-[21px] th-ink">Calendars</h3>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Event Color Mode Toggle */}
              <div
                className="flex items-center p-1 rounded-full"
                style={{ backgroundColor: 'var(--control-bg)' }}
              >
                <button
                  type="button"
                  onClick={() => onChangeColorMode('calendar')}
                  className="px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor:
                      settings.eventColorMode === 'calendar' ? 'var(--fab-blue)' : 'transparent',
                    color:
                      settings.eventColorMode === 'calendar' ? '#ffffff' : 'var(--ink-secondary)'
                  }}
                >
                  By Calendar
                </button>
                <button
                  type="button"
                  onClick={() => onChangeColorMode('member')}
                  className="px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor:
                      settings.eventColorMode !== 'calendar' ? 'var(--fab-blue)' : 'transparent',
                    color:
                      settings.eventColorMode !== 'calendar' ? '#ffffff' : 'var(--ink-secondary)'
                  }}
                >
                  By Member
                </button>
              </div>

              <button
                type="button"
                onClick={openAddCalendar}
                className="px-3.5 py-1.5 rounded-full text-white text-[12.5px] font-semibold flex items-center gap-1.5 hover:opacity-95 cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                Add Calendar
              </button>
            </div>
          </div>

          <p className="text-[12.5px] th-ink-secondary">
            Click any calendar to edit its name, color, sync link, or remove it.
          </p>

          {/* Clean Colorized Calendar Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {calendars.map((cal) => {
              const tinted = getCalendarCardColors(cal.color, activeTheme);
              const syncError = cal.feed?.last_error || cal.caldav?.last_error || '';
              return (
                <div
                  key={cal.id}
                  onClick={() => openEditCalendar(cal)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditCalendar(cal);
                    }
                  }}
                  className="rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2.5 transition-all cursor-pointer hover:brightness-[0.96]"
                  style={{
                    backgroundColor: tinted.bg,
                    opacity: cal.enabled ? 1 : 0.48
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
                      style={{ backgroundColor: cal.color }}
                    />
                    <div className="min-w-0">
                      <div
                        className="text-[13.5px] font-semibold truncate"
                        style={{ color: tinted.ink }}
                      >
                        {cal.name}
                      </div>
                      {syncError && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{syncError}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleToggleCalendar(cal, e)}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                      cal.enabled ? 'justify-end' : 'justify-start'
                    }`}
                    style={{
                      backgroundColor: cal.enabled
                        ? cal.color
                        : activeTheme.isDark
                        ? 'rgba(255,255,255,0.18)'
                        : 'rgba(15,23,42,0.2)'
                    }}
                    title={cal.enabled ? 'Hide calendar' : 'Show calendar'}
                    aria-label={`Toggle ${cal.name}`}
                  >
                    <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Connected Apple iCloud Accounts (compact strip when connected) */}
          {icloudAccounts.length > 0 && (
            <div
              className="pt-3 border-t space-y-2"
              style={{ borderColor: 'var(--border-color)' }}
            >
              {icloudAccounts.map((acct) => (
                <div
                  key={acct.id}
                  className="rounded-2xl px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Cloud className="w-4 h-4 text-sky-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate th-ink">
                        {acct.label} · {acct.username}
                      </div>
                      {acct.last_error && (
                        <div className="text-[11px] font-semibold text-rose-500 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{acct.last_error}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSyncIcloudAccount(acct.id)}
                      disabled={syncingAcctId === acct.id}
                      className="px-3 py-1 rounded-full text-[12px] font-semibold flex items-center gap-1 cursor-pointer th-control"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${syncingAcctId === acct.id ? 'animate-spin' : ''}`}
                      />
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => openManageIcloud(acct)}
                      className="px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer th-control"
                    >
                      Manage
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ==================== SIDEBAR NAVIGATION EDITOR ==================== */}
        <section
          className="rounded-3xl border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <PanelLeft className="w-5 h-5 text-sky-500" />
              <h3 className="font-editorial text-[21px] th-ink">Sidebar Navigation &amp; Layout</h3>
            </div>
            <button
              type="button"
              onClick={onStartCustomizeToday}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer th-control"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-sky-500" />
              Customize Today Screen
            </button>
          </div>
          <p className="text-[12.5px] th-ink-secondary">
            Show or hide sections in the left sidebar. Hidden sections keep all their data safely
            saved so you can re-enable them anytime.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {TOGGLEABLE_TABS.map((item) => {
              const visible = !hiddenTabs.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onToggleTabVisibility(item.id)}
                  className="rounded-2xl p-3 border flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)',
                    opacity: visible ? 1 : 0.6
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold th-ink">{item.label}</div>
                    <div className="text-[11px] truncate th-ink-muted">{item.desc}</div>
                  </div>
                  <span
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                      visible ? 'bg-sky-600 justify-end' : 'bg-slate-400/40 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* ==================== FAMILY MEMBERS ==================== */}
        <section
          className="rounded-3xl border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-sky-500" />
            <h3 className="font-editorial text-[21px] th-ink">Family Members</h3>
          </div>

          <div className="space-y-2.5">
            {members.map((m) => {
              const sw = getSwatch(m.color_key, activeTheme);
              return (
                <div
                  key={m.id}
                  className="rounded-2xl p-3 border flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="w-9 h-9 rounded-full text-white font-bold text-[14px] flex items-center justify-center"
                      style={{ backgroundColor: sw.badge }}
                    >
                      {m.initial}
                    </span>
                    <div className="font-semibold text-[14.5px] th-ink">{m.name}</div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      {COLOR_KEYS.map((ck) => (
                        <button
                          key={ck}
                          type="button"
                          onClick={() => handleUpdateMemberColor(m, ck)}
                          className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                            m.color_key === ck ? 'ring-2 ring-offset-1 ring-sky-500 scale-110' : ''
                          }`}
                          style={{ backgroundColor: getSwatch(ck, activeTheme).card }}
                          title={getSwatch(ck, activeTheme).label}
                        />
                      ))}
                    </div>
                    {members.length > 1 && (
                      <button
                        onClick={() => handleDeleteMember(m)}
                        className="ml-2 p-1.5 rounded-lg hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer th-ink-muted"
                        title="Remove member"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleAddMember} className="flex flex-wrap items-center gap-2.5 pt-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Add family member name..."
              className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl text-[13.5px] th-input"
            />
            <div
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border"
              style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
            >
              {COLOR_KEYS.map((ck) => (
                <button
                  key={ck}
                  type="button"
                  onClick={() => setNewColor(ck)}
                  className={`w-5 h-5 rounded-full cursor-pointer ${
                    newColor === ck ? 'ring-2 ring-offset-1 ring-sky-500' : ''
                  }`}
                  style={{ backgroundColor: getSwatch(ck, activeTheme).card }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              <Plus className="w-4 h-4" /> Add Member
            </button>
          </form>
        </section>

        {/* ==================== GENERAL, WEATHER & SCREENSAVER ==================== */}
        <form
          onSubmit={handleSaveGeneral}
          className="rounded-3xl border p-5 space-y-5"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex items-center gap-2">
            <CloudSun className="w-5 h-5 text-sky-500" />
            <h3 className="font-editorial text-[21px] th-ink">
              Display, Weather &amp; Screensaver
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Household Name
              </label>
              <input
                type="text"
                value={householdName}
                onChange={(e) => setHouseholdName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Clock Format
              </label>
              <select
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value as '12h' | '24h')}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="12h">12-hour (11:20 AM)</option>
                <option value="24h">24-hour (23:20)</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Weather &amp; Sunrise/Sunset City
              </label>
              <input
                type="text"
                value={weatherLocation}
                onChange={(e) => setWeatherLocation(e.target.value)}
                placeholder="Austin, TX"
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Temperature Unit
              </label>
              <select
                value={weatherUnit}
                onChange={(e) => setWeatherUnit(e.target.value as 'F' | 'C')}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              >
                <option value="F">Fahrenheit (°F)</option>
                <option value="C">Celsius (°C)</option>
              </select>
            </div>
          </div>

          <div
            className="pt-3 border-t grid grid-cols-1 sm:grid-cols-3 gap-4"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <div>
              <label className="flex items-center gap-1.5 text-[12px] font-semibold mb-1 th-ink-secondary">
                <Monitor className="w-3.5 h-3.5" /> Auto-Sleep Idle (min)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={idleMinutes}
                onChange={(e) => setIdleMinutes(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
              <span className="text-[11px] th-ink-muted">Set 0 to disable auto-screensaver</span>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Art Slideshow Interval (sec)
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div className="flex items-center pt-5">
              <label className="flex items-start gap-2.5 text-[13.5px] font-medium cursor-pointer th-ink">
                <input
                  type="checkbox"
                  data-setting="screensaver-art-only"
                  checked={!showClock}
                  onChange={(e) => handleToggleArtOnly(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-sky-600"
                />
                <span>
                  Art only mode
                  <span className="block text-[11px] font-normal th-ink-muted">
                    Hide clock &amp; weather overlay on screensaver
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div
            className="pt-3 border-t space-y-3"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-bold th-ink flex items-center gap-1.5">
                  <BellRing className="w-4 h-4 text-amber-500" />
                  Front Door Camera Pop-Ups
                </div>
                <p className="text-[11.5px] th-ink-muted">
                  Automatically wakes the screen with live Ring video + two-way talk. Motion pop-up
                  filters to Front Door only so indoor cameras won&apos;t interrupt.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await api.testDoorbell('ring');
                  }}
                  className="px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer th-control"
                >
                  <BellRing className="w-3.5 h-3.5 text-amber-500" />
                  Test Ring
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.testDoorbell('motion');
                  }}
                  className="px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer th-control"
                >
                  <Activity className="w-3.5 h-3.5 text-emerald-500" />
                  Test Motion
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
              <label className="flex items-center gap-2 text-[13.5px] font-medium cursor-pointer th-ink">
                <input
                  type="checkbox"
                  checked={doorbellEnabled}
                  onChange={(e) => handleToggleDoorbellRing(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
                Pop up on doorbell ring
              </label>

              <label className="flex items-center gap-2 text-[13.5px] font-medium cursor-pointer th-ink">
                <input
                  type="checkbox"
                  checked={doorbellMotionEnabled}
                  onChange={(e) => handleToggleDoorbellMotion(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
                Pop up on Front Door motion
              </label>

              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold th-ink-secondary">Auto-close (sec)</span>
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={doorbellAutoDismiss}
                  onChange={(e) => setDoorbellAutoDismiss(e.target.value)}
                  className="w-16 px-2.5 py-1 rounded-xl text-[13px] th-input"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold th-ink-secondary">
                  Motion cooldown (sec)
                </span>
                <input
                  type="number"
                  min={15}
                  max={1800}
                  value={doorbellMotionCooldown}
                  onChange={(e) => setDoorbellMotionCooldown(e.target.value)}
                  className="w-20 px-2.5 py-1 rounded-xl text-[13px] th-input"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              Save Display Settings
            </button>
          </div>
        </form>

        {/* ==================== DATA MANAGEMENT ==================== */}
        <section
          className="rounded-3xl border p-5 flex flex-wrap items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div>
            <h3 className="font-editorial text-[20px] th-ink">Sample Data</h3>
            <p className="text-[12.5px] th-ink-secondary">
              Start clean with your own household data, or restore the sample demo anytime.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleResetDemo}
              className="px-4 py-2 rounded-xl border text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer th-control th-border"
            >
              <RotateCcw className="w-4 h-4" />
              Restore Demo Data
            </button>
            <button
              onClick={handleClearDemo}
              className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-[13px] font-semibold cursor-pointer"
            >
              Clear Data
            </button>
          </div>
        </section>
      </div>

      {/* ==================== ADD / EDIT CALENDAR MODAL ==================== */}
      {calModalMode && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setCalModalMode(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveCalendarModal}
            className="rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {calModalMode === 'add'
                  ? 'Add Calendar'
                  : calModalMode === 'icloud-manage'
                  ? 'Apple iCloud Account'
                  : 'Edit Calendar'}
              </h2>
              <button
                type="button"
                onClick={() => setCalModalMode(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Kind Switcher (Add mode only: Local | iCal .ics | Apple iCloud) */}
            {calModalMode === 'add' && (
              <div
                className="flex gap-1 p-1 rounded-xl"
                style={{ backgroundColor: 'var(--control-bg)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('local');
                    setIcloudErr('');
                  }}
                  className="flex-1 py-1.5 rounded-lg text-[12.5px] font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: addKind === 'local' ? 'var(--surface-bg)' : 'transparent',
                    color: 'var(--ink-primary)'
                  }}
                >
                  Local
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('ics');
                    setIcloudErr('');
                  }}
                  className="flex-1 py-1.5 rounded-lg text-[12.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: addKind === 'ics' ? 'var(--surface-bg)' : 'transparent',
                    color: 'var(--ink-primary)'
                  }}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  iCal (.ics)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('icloud');
                    setIcloudErr('');
                  }}
                  className="flex-1 py-1.5 rounded-lg text-[12.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: addKind === 'icloud' ? 'var(--surface-bg)' : 'transparent',
                    color: 'var(--ink-primary)'
                  }}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Apple iCloud
                </button>
              </div>
            )}

            {/* Sync Issue Banner (if present) */}
            {(icloudErr || editingCal?.feed?.last_error || editingCal?.caldav?.last_error) && (
              <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/25 text-rose-500 text-[12.5px] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Sync issue</div>
                  <div className="opacity-90">
                    {icloudErr || editingCal?.feed?.last_error || editingCal?.caldav?.last_error}
                  </div>
                </div>
              </div>
            )}

            {/* APPLE ICLOUD CONNECT OR MANAGE VIEW */}
            {(calModalMode === 'add' && addKind === 'icloud') ||
            calModalMode === 'icloud-manage' ? (
              <div className="space-y-3.5">
                <p className="text-[12.5px] leading-relaxed th-ink-secondary">
                  Connect directly to Apple iCloud using an{' '}
                  <a
                    href="https://account.apple.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-500 font-semibold hover:underline"
                  >
                    App-Specific Password
                  </a>{' '}
                  (Account → Sign-In &amp; Security → App-Specific Passwords). Discovers all your
                  iCloud calendars and auto-syncs every 15 minutes.
                </p>

                <div>
                  <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                    Apple ID Email
                  </label>
                  <input
                    type="email"
                    required
                    autoFocus
                    value={appleId}
                    onChange={(e) => setAppleId(e.target.value)}
                    placeholder="you@icloud.com or you@mac.com"
                    className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                    App-Specific Password{' '}
                    {calModalMode === 'icloud-manage' && (
                      <span className="font-normal opacity-70">(leave blank to keep current)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    required={calModalMode === 'add'}
                    value={applePass}
                    onChange={(e) => setApplePass(e.target.value)}
                    placeholder="xxxx-xxxx-xxxx-xxxx"
                    className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
                  />
                </div>

                {/* Discovered Calendars toggle list when managing connected iCloud account */}
                {calModalMode === 'icloud-manage' && managingAccount && (
                  <div
                    className="pt-3 border-t space-y-2"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div className="text-[12px] font-semibold th-ink-secondary">
                      Discovered iCloud Calendars
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {managingAccount.calendars.map((sc) => (
                        <div
                          key={sc.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl border"
                          style={{
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--border-color)'
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: sc.color }}
                            />
                            <span className="text-[13px] font-medium truncate th-ink">
                              {sc.name}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleIcloudSubcal(sc.id, !sc.enabled)}
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                              sc.enabled ? 'bg-sky-600 justify-end' : 'bg-slate-400/40 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                    Calendar Name
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    disabled={Boolean(editingCal?.caldav)}
                    value={calName}
                    onChange={(e) => setCalName(e.target.value)}
                    placeholder="Family, Birthdays, Kids Sports, Work..."
                    className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input disabled:opacity-65"
                  />
                </div>

                {/* Color Picker Swatches + Custom Color */}
                <div>
                  <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                    Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {PRESET_CAL_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setCalColor(hex)}
                        className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                          calColor.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-offset-2 ring-sky-500 scale-110'
                            : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <label
                      title="Custom color"
                      className="px-2.5 h-7 rounded-full border text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer relative overflow-hidden th-control th-border"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: calColor }}
                      />
                      <span>Custom</span>
                      <input
                        type="color"
                        value={calColor}
                        onChange={(e) => setCalColor(e.target.value)}
                        className="opacity-0 absolute inset-0 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Member assignment for live iCloud calendar */}
                {editingCal?.caldav && (
                  <div
                    className="pt-3 border-t space-y-2"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <label className="block text-[12px] font-semibold th-ink-secondary">
                      Assign to Family Members
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {members.map((m) => {
                        const active = calMemberIds.includes(m.id);
                        const sw = getSwatch(m.color_key, activeTheme);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setCalMemberIds((prev) =>
                                active ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                              )
                            }
                            className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                              active ? 'ring-2 ring-sky-500/60' : 'opacity-45'
                            }`}
                            style={{ backgroundColor: sw.card, color: sw.text }}
                          >
                            {m.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* iCal Feed Options */}
                {(addKind === 'ics' || Boolean(editingCal?.feed)) && (
                  <div
                    className="space-y-3 pt-3 border-t"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[12px] font-semibold th-ink-secondary">
                          iCal Feed URL (.ics or webcal://)
                        </label>
                        {editingCal?.feed && (
                          <button
                            type="button"
                            onClick={handleSyncEditingFeed}
                            disabled={calSyncing}
                            className="text-[11.5px] font-semibold text-sky-500 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${calSyncing ? 'animate-spin' : ''}`} />
                            {calSyncing ? 'Syncing…' : 'Sync now'}
                          </button>
                        )}
                      </div>
                      <input
                        type="url"
                        required
                        value={calUrl}
                        onChange={(e) => setCalUrl(e.target.value)}
                        placeholder="https://calendar.google.com/calendar/ical/..."
                        className="w-full px-3.5 py-2 rounded-xl text-[13px] th-input"
                      />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                        Assign to Family Members
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {members.map((m) => {
                          const active = calMemberIds.includes(m.id);
                          const sw = getSwatch(m.color_key, activeTheme);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setCalMemberIds((prev) =>
                                  active ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                                )
                              }
                              className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                                active ? 'ring-2 ring-sky-500/60' : 'opacity-45'
                              }`}
                              style={{ backgroundColor: sw.card, color: sw.text }}
                            >
                              {m.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                        Privacy Title Mask (optional)
                      </label>
                      <input
                        type="text"
                        value={calTitleMask}
                        onChange={(e) => setCalTitleMask(e.target.value)}
                        placeholder="e.g. Work Meeting (replaces event titles)"
                        className="w-full px-3.5 py-2 rounded-xl text-[13px] th-input"
                      />
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                      <label className="flex items-center gap-1.5 text-[12.5px] cursor-pointer th-ink">
                        <input
                          type="checkbox"
                          checked={calHideFree}
                          onChange={(e) => setCalHideFree(e.target.checked)}
                          className="accent-sky-600"
                        />
                        Hide &ldquo;free&rdquo; times
                      </label>
                      <label className="flex items-center gap-1.5 text-[12.5px] cursor-pointer th-ink">
                        <input
                          type="checkbox"
                          checked={calHideAllDay}
                          onChange={(e) => setCalHideAllDay(e.target.checked)}
                          className="accent-sky-600"
                        />
                        Hide all-day events
                      </label>
                      <label className="flex items-center gap-1.5 text-[12.5px] cursor-pointer th-ink">
                        <input
                          type="checkbox"
                          checked={calWeekOnly}
                          onChange={(e) => setCalWeekOnly(e.target.checked)}
                          className="accent-sky-600"
                        />
                        Week/Schedule view only
                      </label>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Footer Actions */}
            <div
              className="flex items-center justify-between pt-3 border-t"
              style={{ borderColor: 'var(--border-color)' }}
            >
              {(calModalMode === 'edit' && editingCal) ||
              (calModalMode === 'icloud-manage' && managingAccount) ? (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={
                        calModalMode === 'icloud-manage'
                          ? handleDeleteIcloudAccount
                          : handleDeleteEditingCalendar
                      }
                      className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-[12.5px] font-semibold cursor-pointer"
                    >
                      {calModalMode === 'icloud-manage' ? 'Disconnect' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1.5 rounded-xl text-[12.5px] font-semibold cursor-pointer th-control"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    {calModalMode === 'icloud-manage' ? 'Disconnect' : 'Delete'}
                  </button>
                )
              ) : (
                <div />
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCalModalMode(null)}
                  className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={calSaving}
                  className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  {calSaving
                    ? addKind === 'icloud'
                      ? 'Connecting…'
                      : 'Saving…'
                    : calModalMode === 'add'
                    ? addKind === 'icloud'
                      ? 'Connect iCloud'
                      : 'Add Calendar'
                    : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
