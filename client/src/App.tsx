import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthStatus,
  BabyMonitorStatus,
  CalendarMode,
  CameraFeed,
  DashboardWidgetConfig,
  DashboardWidgetType,
  DisplayDevice,
  DisplayProfile,
  DoorbellEventPayload,
  Member,
  PhotoItem,
  PresenceState,
  SettingsMap,
  TabId,
  ThemeId,
  WeatherInfo
} from './types';
import { api } from './api';
import { applyThemeCssVars, resolveTheme } from './theme';
import { addDays, toDateStr } from './utils/date';
import { shouldAcceptDoorbellEvent } from './utils/cameraPopup';
import { getStatusBarThemeColor, installStandaloneViewportFix } from './utils/pwaViewport';
import {
  getOrCreateDeviceId,
  isPhoneClient,
  resolveDisplay,
  shouldBlackout,
  suggestDeviceName
} from './utils/displayProfile';
import {
  DEFAULT_FREEFLOW_LAYOUT,
  normalizeDashboardLayout,
  placeNewWidget,
  WIDGET_CATALOG
} from './utils/dashboardLayout';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { TodayView } from './components/TodayView';
import { CalendarView } from './components/CalendarView';
import { CamerasView } from './components/CamerasView';
import { WeatherView } from './components/WeatherView';
import { NotesView } from './components/NotesView';
import { TasksView } from './components/TasksView';
import { ListsView } from './components/ListsView';
import { RewardsView } from './components/RewardsView';
import { MealsView } from './components/MealsView';
import { RecipesView } from './components/RecipesView';
import { PhotosView } from './components/PhotosView';
import { SettingsView } from './components/SettingsView';
import { SleepScreensaver } from './components/SleepScreensaver';
import { DoorbellPopup } from './components/DoorbellPopup';
import { HomeView } from './components/HomeView';
import { DisplaysSection, PresenceSection, SmartHomeSection } from './components/HomeSettings';
import { AuthGate } from './components/AuthGate';
import { SecuritySection } from './components/SecuritySettings';
import { BabyMonitorPopup } from './components/BabyMonitorPopup';
import { BabyMonitorSection } from './components/BabyMonitorSettings';
import { MobileCompanionShell } from './components/MobileCompanionShell';
import { Smartphone } from 'lucide-react';

const BLACKOUT_WAKE_MS = 10 * 60 * 1000;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

const DEFAULT_SETTINGS: SettingsMap = {
  householdName: 'Home Calendar',
  timeFormat: '12h',
  weatherLocation: 'Austin, TX',
  weatherLat: '30.2672',
  weatherLon: '-97.7431',
  weatherUnit: 'F',
  theme: 'daylight-classic',
  screensaverIdleMinutes: '5',
  screensaverIntervalSeconds: '15',
  screensaverShowClock: 'true',
  weekStartsOn: '0',
  eventColorMode: 'calendar',
  hiddenTabs: '[]',
  showSolarTester: 'false',
  dashboardLayout: ''
};

function currentDecimalHour(): number {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('calendar');
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('week');
  const [focusDate, setFocusDate] = useState<Date>(() => new Date());
  const [members, setMembers] = useState<Member[]>([]);
  const [settings, setSettings] = useState<SettingsMap>(DEFAULT_SETTINGS);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [magicImportOpen, setMagicImportOpen] = useState(false);
  const [todayEditing, setTodayEditing] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const deviceId = useMemo(
    () => getOrCreateDeviceId(safeLocalStorage(), typeof window !== 'undefined' ? window.location.search : ''),
    []
  );
  const [device, setDevice] = useState<DisplayDevice | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [localUiOverride, setLocalUiOverride] = useState<'companion' | 'wall' | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [presence, setPresence] = useState<PresenceState | null>(null);
  const [babyStatus, setBabyStatus] = useState<BabyMonitorStatus | null>(null);
  const [babyOpen, setBabyOpen] = useState(false);
  const [babyMinimized, setBabyMinimized] = useState(false);
  const [babyAudioPulseAt, setBabyAudioPulseAt] = useState(0);
  const babyDismissedRef = useRef(false);
  const deviceRef = useRef<DisplayDevice | null>(null);
  deviceRef.current = device;
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const [wokenUntil, setWokenUntil] = useState(0);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [settingsToast, setSettingsToast] = useState('');
  const [doorbellAlert, setDoorbellAlert] = useState<{
    eventId: number;
    camera: CameraFeed;
    kind: string;
    autoDismissSec: number;
    returnToSleep: boolean;
  } | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const display = useMemo(() => resolveDisplay(settings, device?.profile), [settings, device]);
  const displayRef = useRef(display);
  displayRef.current = display;
  const sleepingRef = useRef(sleeping);
  sleepingRef.current = sleeping;
  const alertSeqRef = useRef(0);
  const deviceIdRef = useRef(deviceId);
  const reloadDeviceRef = useRef<() => void>(() => undefined);

  // Solar Rhythm live / interactive simulator state
  const [solarHour, setSolarHour] = useState<number>(() => currentDecimalHour());
  const [solarManual, setSolarManual] = useState(false);
  const [solarPlaying, setSolarPlaying] = useState(false);

  const loadBootstrap = useCallback(async () => {
    try {
      const [boot, photoList] = await Promise.all([
        api.bootstrap(toDateStr(new Date())),
        api.getPhotos()
      ]);
      setMembers(boot.members);
      setSettings({ ...DEFAULT_SETTINGS, ...boot.settings });
      setPhotos(photoList);
    } catch (err) {
      console.error('Bootstrap failed:', err);
    }
  }, []);

  const loadWeather = useCallback(async () => {
    try {
      const w = await api.weather();
      setWeather(w);
    } catch {
      // ignore offline
    }
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      setAuthStatus(await api.getAuthStatus());
    } catch {
      // ignore offline
    }
  }, []);

  const loadBabyStatus = useCallback(async () => {
    try {
      const st = await api.getBabyMonitorStatus();
      setBabyStatus(st);
      if (
        st.camera &&
        st.online &&
        st.autoPopup &&
        deviceRef.current?.profile?.babyMonitorEnabled &&
        !babyDismissedRef.current
      ) {
        setSleeping(false);
        setBabyOpen(true);
      } else if (!st.online) {
        babyDismissedRef.current = false;
      }
    } catch {
      // ignore unauthorized or offline
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
    loadBabyStatus();
    loadBootstrap();
    loadWeather();
    const wTimer = setInterval(loadWeather, 15 * 60 * 1000);
    return () => clearInterval(wTimer);
  }, [loadAuthStatus, loadBabyStatus, loadBootstrap, loadWeather]);

  // If this display enables Baby Monitor while the camera is already online, pop it up cleanly
  useEffect(() => {
    if (
      device?.profile?.babyMonitorEnabled &&
      babyStatus?.camera &&
      babyStatus.online &&
      babyStatus.autoPopup &&
      !babyDismissedRef.current
    ) {
      setSleeping(false);
      setBabyOpen(true);
    }
  }, [device?.profile?.babyMonitorEnabled, babyStatus?.camera?.id, babyStatus?.online, babyStatus?.autoPopup]);

  // Register this display and pick up its profile; land on its home screen once.
  const loadDevice = useCallback(
    async (jumpHome: boolean) => {
      try {
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
        const d = await api.checkinDevice(deviceId, suggestDeviceName(ua));
        setDevice(d);
        if (d.autoAuthenticated) {
          loadAuthStatus();
          loadBootstrap();
          loadBabyStatus();
        }
        if (jumpHome && d.profile.homeTab) setActiveTab(d.profile.homeTab);
      } catch {
        // offline: household defaults apply
      }
    },
    [deviceId, loadAuthStatus, loadBabyStatus, loadBootstrap]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isPhone = useMemo(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    return isPhoneClient(ua, viewportWidth);
  }, [viewportWidth]);

  const useCompanionMode = useMemo(() => {
    if (localUiOverride === 'companion') return true;
    if (localUiOverride === 'wall') return false;
    const mode = device?.profile?.uiMode;
    if (mode === 'companion') return true;
    if (mode === 'wall') return false;
    return isPhone;
  }, [localUiOverride, device?.profile?.uiMode, isPhone]);

  reloadDeviceRef.current = () => loadDevice(false);

  useEffect(() => {
    loadDevice(true);
    const t = window.setInterval(() => loadDevice(false), 10 * 60 * 1000);
    return () => window.clearInterval(t);
  }, [loadDevice]);

  const loadPresence = useCallback(async () => {
    try {
      setPresence(await api.getPresence());
    } catch {
      // keep last known; unknown never blacks out
    }
  }, []);

  useEffect(() => {
    loadPresence();
    const t = window.setInterval(loadPresence, 2 * 60 * 1000);
    const clock = window.setInterval(() => setClockTick(Date.now()), 30 * 1000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(clock);
    };
  }, [loadPresence]);

  const blackout = shouldBlackout({
    display,
    houseAway: Boolean(presence?.away),
    now: new Date(clockTick),
    wokenUntil
  });

  // Going dark: drop the screensaver (no point animating behind black) and reset to home.
  useEffect(() => {
    if (!blackout) return;
    setSleeping(false);
    setPreviewSource(null);
    setActiveTab(displayRef.current.homeTab);
  }, [blackout]);

  const handleSaveDeviceProfile = async (patch: Partial<DisplayProfile>) => {
    if (!device) return;
    const profile = { ...device.profile, ...patch };
    setDevice({ ...device, profile });
    try {
      setDevice(await api.updateDevice(device.id, { profile }));
    } catch {
      // keep optimistic value
    }
  };

  const flashSettings = (msg: string) => {
    setSettingsToast(msg);
    window.setTimeout(() => setSettingsToast(''), 2400);
  };

  // Fix iOS/iPadOS Home Screen standalone 100dvh bottom-bar shortfall
  useEffect(() => installStandaloneViewportFix(), []);

  // Resilient Global Ring Doorbell SSE Listener — works on ANY tab, wakes Sleep Screensaver,
  // and auto-recovers after server restarts, Wi-Fi blips, or iPad PWA wakeups!
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let disposed = false;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let lastActivityAt = Date.now();

    const closeCurrent = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const scheduleReconnect = (delayMs: number) => {
      if (disposed || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delayMs);
    };

    const onHeartbeat = () => {
      lastActivityAt = Date.now();
    };

    const onDoorbell = (ev: MessageEvent) => {
      lastActivityAt = Date.now();
      try {
        const data = JSON.parse(ev.data) as DoorbellEventPayload;
        const curSettings = settingsRef.current;
        if (!shouldAcceptDoorbellEvent(data, curSettings) || !data.camera) return;
        const wasSleeping = sleepingRef.current;
        setSleeping(false);
        alertSeqRef.current += 1;
        setDoorbellAlert({
          eventId: alertSeqRef.current,
          camera: data.camera,
          kind: data.kind || 'ring',
          autoDismissSec: Number(curSettings.doorbellAutoDismissSec || 35),
          returnToSleep: wasSleeping
        });
      } catch {
        // ignore malformed payload
      }
    };

    const connect = () => {
      if (disposed) return;
      closeCurrent();
      lastActivityAt = Date.now();
      const next = new EventSource('/api/hub-events');
      es = next;
      next.addEventListener('connected', onHeartbeat as EventListener);
      next.addEventListener('ping', onHeartbeat as EventListener);
      next.addEventListener('doorbell', onDoorbell as EventListener);
      next.addEventListener('baby-monitor', ((ev: MessageEvent) => {
        lastActivityAt = Date.now();
        try {
          const data = JSON.parse(ev.data) as {
            type?: 'online' | 'offline' | 'audio';
            online?: boolean;
            camera?: CameraFeed | null;
          };
          if (data.type === 'audio') {
            setBabyAudioPulseAt(Date.now());
            return;
          }
          setBabyStatus((prev) =>
            prev
              ? { ...prev, online: Boolean(data.online), camera: data.camera ?? prev.camera }
              : prev
          );
          if (data.type === 'online' && data.camera) {
            babyDismissedRef.current = false;
            const curSettings = settingsRef.current;
            const autoPopup = curSettings.babyMonitorAutoPopup !== 'false';
            if (autoPopup && deviceRef.current?.profile?.babyMonitorEnabled) {
              setSleeping(false);
              setBabyMinimized(false);
              setBabyOpen(true);
            }
          } else if (data.type === 'offline') {
            babyDismissedRef.current = false;
            setBabyOpen(false);
            setBabyMinimized(false);
          }
        } catch {
          // ignore
        }
      }) as EventListener);
      next.addEventListener('presence', ((ev: MessageEvent) => {
        lastActivityAt = Date.now();
        try {
          setPresence(JSON.parse(ev.data) as PresenceState);
        } catch {
          // ignore
        }
      }) as EventListener);
      next.addEventListener('auth', (() => {
        lastActivityAt = Date.now();
        reloadDeviceRef.current?.();
        loadAuthStatus();
      }) as EventListener);
      next.addEventListener('device', ((ev: MessageEvent) => {
        try {
          const data = JSON.parse(ev.data) as { id: string };
          if (data.id === deviceIdRef.current) reloadDeviceRef.current();
        } catch {
          // ignore
        }
      }) as EventListener);
      next.onerror = () => {
        if (disposed) return;
        if (next.readyState === EventSource.CLOSED) {
          closeCurrent();
          scheduleReconnect(2000);
        }
      };
    };

    connect();

    // Watchdog: if no server ping arrives within 55s (e.g. silent mobile socket drop), force reconnect
    const watchdog = window.setInterval(() => {
      if (disposed) return;
      if (!es || es.readyState === EventSource.CLOSED || Date.now() - lastActivityAt > 55000) {
        connect();
      }
    }, 15000);

    const onWakeCheck = () => {
      if (disposed || document.visibilityState === 'hidden') return;
      if (!es || es.readyState !== EventSource.OPEN || Date.now() - lastActivityAt > 30000) {
        connect();
      }
    };

    document.addEventListener('visibilitychange', onWakeCheck);
    window.addEventListener('pageshow', onWakeCheck);
    window.addEventListener('online', onWakeCheck);

    return () => {
      disposed = true;
      window.clearInterval(watchdog);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', onWakeCheck);
      window.removeEventListener('pageshow', onWakeCheck);
      window.removeEventListener('online', onWakeCheck);
      closeCurrent();
    };
  }, []);

  // Keep live solar hour synced to real time when not scrubbing/playing
  useEffect(() => {
    if (solarManual || solarPlaying) return;
    setSolarHour(currentDecimalHour());
    const t = setInterval(() => setSolarHour(currentDecimalHour()), 30000);
    return () => clearInterval(t);
  }, [solarManual, solarPlaying]);

  // Smooth 24-hour timelapse preview animation when Play is active
  useEffect(() => {
    if (!solarPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      // 24 hours in ~14 seconds (~1.71 hours/sec)
      setSolarHour((h) => (h + dt * 1.7) % 24);
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [solarPlaying]);

  // Resolve active theme and apply CSS variables live
  const activeTheme = useMemo(
    () =>
      resolveTheme(
        settings.theme,
        solarHour,
        weather?.sunriseHour ?? 6.75,
        weather?.sunsetHour ?? 18.25
      ),
    [settings.theme, solarHour, weather?.sunriseHour, weather?.sunsetHour]
  );

  useEffect(() => {
    applyThemeCssVars(activeTheme);
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.content = getStatusBarThemeColor(activeTheme.canvasBg, sleeping);
    }
  }, [activeTheme, sleeping]);

  // Global auto-hide scrollbar reveal: show subtle scrollbar only while actively scrolling
  useEffect(() => {
    const timers = new WeakMap<Element, number>();
    const onScroll = (ev: Event) => {
      const target = ev.target;
      if (!(target instanceof Element)) return;
      target.classList.add('is-scrolling');
      const prev = timers.get(target);
      if (prev) window.clearTimeout(prev);
      const id = window.setTimeout(() => {
        target.classList.remove('is-scrolling');
        timers.delete(target);
      }, 900);
      timers.set(target, id);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // Idle behaviour, per display: sleep into the screensaver, return to the home
  // screen, or stay put. Paused while sleeping, blacked out, or showing a camera pop-up.
  useEffect(() => {
    const { idleMode, idleMinutes, homeTab } = display;
    // Don't auto-sleep a phone while using Phone Companion Controller mode unless explicitly requested
    if (useCompanionMode && device?.profile?.idleBehavior !== 'screensaver') return;
    if (idleMode === 'stay' || idleMinutes <= 0 || sleeping || doorbellAlert || blackout) return;

    const fire = () => {
      if (idleMode === 'screensaver') {
        setSleeping(true);
      } else {
        setActiveTab(homeTab);
        setFocusDate(new Date());
        setTodayEditing(false);
      }
    };
    let timer = window.setTimeout(fire, idleMinutes * 60 * 1000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(fire, idleMinutes * 60 * 1000);
    };

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [display, sleeping, doorbellAlert, blackout, useCompanionMode, device?.profile?.idleBehavior]);

  const hiddenTabs = useMemo<TabId[]>(() => {
    try {
      const parsed = JSON.parse(settings.hiddenTabs || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [settings.hiddenTabs]);

  const handleToggleTabVisibility = async (tab: TabId) => {
    const next = hiddenTabs.includes(tab)
      ? hiddenTabs.filter((t) => t !== tab)
      : [...hiddenTabs, tab];
    const encoded = JSON.stringify(next);
    setSettings((prev) => ({ ...prev, hiddenTabs: encoded }));
    if (next.includes(activeTab)) {
      setActiveTab('calendar');
    }
    try {
      await api.updateSettings({ hiddenTabs: encoded });
    } catch {
      // ignore
    }
  };

  const handleChangeColorMode = async (mode: 'member' | 'calendar') => {
    setSettings((prev) => ({ ...prev, eventColorMode: mode }));
    try {
      await api.updateSettings({ eventColorMode: mode });
    } catch {
      // ignore
    }
  };

  const handleToggleSolarTester = async () => {
    const nextVal = settings.showSolarTester === 'true' ? 'false' : 'true';
    const nextTheme =
      nextVal === 'true' && settings.theme !== 'solar-circadian'
        ? ('solar-circadian' as ThemeId)
        : settings.theme;
    setSettings((prev) => ({ ...prev, showSolarTester: nextVal, theme: nextTheme }));
    if (nextVal === 'false') {
      setSolarPlaying(false);
      setSolarManual(false);
      setSolarHour(currentDecimalHour());
    }
    try {
      await api.updateSettings({ showSolarTester: nextVal, theme: nextTheme });
    } catch {
      // ignore
    }
  };

  const todayScope: 'household' | 'device' =
    device?.profile?.dashboardMode === 'custom' ? 'device' : 'household';

  const effectiveTodaySettings = useMemo<SettingsMap>(() => {
    if (todayScope === 'device' && device?.profile?.dashboardLayout) {
      return { ...settings, dashboardLayout: device.profile.dashboardLayout };
    }
    return settings;
  }, [settings, todayScope, device?.profile?.dashboardLayout]);

  const handleSaveDashboardLayout = async (layout: DashboardWidgetConfig[]) => {
    const encoded = JSON.stringify(layout);
    if (todayScope === 'device' && device) {
      const nextProf = { ...device.profile, dashboardMode: 'custom' as const, dashboardLayout: encoded };
      setDevice({ ...device, profile: nextProf });
      try {
        const saved = await api.updateDevice(device.id, { profile: nextProf });
        setDevice(saved);
      } catch {
        // ignore
      }
      return;
    }
    setSettings((prev) => ({ ...prev, dashboardLayout: encoded }));
    try {
      await api.updateSettings({ dashboardLayout: encoded });
    } catch {
      // ignore
    }
  };

  const todayLayout = useMemo<DashboardWidgetConfig[]>(() => {
    if (effectiveTodaySettings.dashboardLayout) {
      try {
        return normalizeDashboardLayout(JSON.parse(effectiveTodaySettings.dashboardLayout));
      } catch {
        // fallback
      }
    }
    return DEFAULT_FREEFLOW_LAYOUT.filter(
      (w) => !(w.id === 'countdowns' && settings.showDashboardCountdowns === 'false')
    );
  }, [effectiveTodaySettings.dashboardLayout, settings.showDashboardCountdowns]);

  const handleToggleTodayScope = async () => {
    if (!device) return;
    const nextMode = todayScope === 'device' ? 'household' : 'custom';
    const nextProf: DisplayProfile = {
      ...device.profile,
      dashboardMode: nextMode,
      ...(nextMode === 'custom' && !device.profile.dashboardLayout
        ? { dashboardLayout: JSON.stringify(todayLayout) }
        : {})
    };
    setDevice({ ...device, profile: nextProf });
    try {
      const saved = await api.updateDevice(device.id, { profile: nextProf });
      setDevice(saved);
    } catch {
      // ignore
    }
  };

  const todayAvailableWidgets = useMemo<DashboardWidgetType[]>(
    () =>
      WIDGET_CATALOG.map((c) => c.id).filter((id) => !todayLayout.some((w) => w.id === id)),
    [todayLayout]
  );

  const handleAddTodayWidget = (id: DashboardWidgetType) => {
    if (todayLayout.some((w) => w.id === id)) return;
    handleSaveDashboardLayout(placeNewWidget(todayLayout, id));
  };

  const handleResetTodayLayout = () => {
    handleSaveDashboardLayout(DEFAULT_FREEFLOW_LAYOUT);
  };

  const handleSelectTheme = async (themeId: ThemeId) => {
    setSettings((prev) => ({ ...prev, theme: themeId }));
    if (themeId !== 'solar-circadian') {
      setSolarPlaying(false);
    }
    try {
      await api.updateSettings({ theme: themeId });
    } catch {
      // keep optimistic UI
    }
  };

  const handleChangeSolarHour = (hour: number) => {
    setSolarPlaying(false);
    setSolarManual(true);
    setSolarHour(hour);
  };

  const handleToggleSolarLive = () => {
    setSolarPlaying(false);
    setSolarManual(false);
    setSolarHour(currentDecimalHour());
  };

  const handleToggleSolarPlay = () => {
    setSolarManual(true);
    setSolarPlaying((p) => !p);
  };

  const handleDataChanged = () => {
    loadBootstrap();
    loadWeather();
    setRefreshTick((t) => t + 1);
  };

  const handlePrev = () => {
    if (activeTab === 'tasks') {
      setFocusDate((d) => addDays(d, -1));
    } else if (activeTab === 'meals') {
      setFocusDate((d) => addDays(d, -7));
    } else if (calendarMode === 'day') {
      setFocusDate((d) => addDays(d, -1));
    } else if (calendarMode === 'schedule') {
      setFocusDate((d) => addDays(d, -5));
    } else if (calendarMode === 'month') {
      setFocusDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
    } else {
      setFocusDate((d) => addDays(d, -7));
    }
  };

  const handleNext = () => {
    if (activeTab === 'tasks') {
      setFocusDate((d) => addDays(d, 1));
    } else if (activeTab === 'meals') {
      setFocusDate((d) => addDays(d, 7));
    } else if (calendarMode === 'day') {
      setFocusDate((d) => addDays(d, 1));
    } else if (calendarMode === 'schedule') {
      setFocusDate((d) => addDays(d, 5));
    } else if (calendarMode === 'month') {
      setFocusDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
    } else {
      setFocusDate((d) => addDays(d, 7));
    }
  };

  const handleToggleFilterMember = (id: number) => {
    setSelectedMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div
      className="pwa-safe-shell w-full flex overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {useCompanionMode ? (
        <MobileCompanionShell
          deviceId={deviceId}
          device={device}
          onDeviceUpdated={setDevice}
          onSwitchToWallMode={() => {
            setLocalUiOverride('wall');
            handleSaveDeviceProfile({ uiMode: 'wall' });
          }}
          members={members}
          settings={settings}
          weather={weather}
          presence={presence}
          activeTheme={activeTheme}
          hiddenTabs={hiddenTabs}
          authStatus={authStatus}
          babyStatus={babyStatus}
          babyOpen={babyOpen}
          onOpenBabyMonitor={() => {
            babyDismissedRef.current = false;
            setBabyMinimized(false);
            setBabyOpen(true);
          }}
          onAuthChanged={() => {
            loadAuthStatus();
            loadBootstrap();
            loadBabyStatus();
          }}
          onDataChanged={handleDataChanged}
          onReloadBootstrap={loadBootstrap}
          onReloadBabyStatus={loadBabyStatus}
          onReloadPresence={loadPresence}
          onToggleTabVisibility={handleToggleTabVisibility}
          onChangeColorMode={handleChangeColorMode}
          onToggleSolarTester={handleToggleSolarTester}
          onSelectTheme={handleSelectTheme}
          onStartScreensaver={(source) => {
            setPreviewSource(source || null);
            setSleeping(true);
          }}
          displaySource={display.screensaverSource}
          onSaveDeviceProfile={handleSaveDeviceProfile}
          flash={flashSettings}
        />
      ) : (
        <>
          <Sidebar
            activeTab={activeTab}
            hiddenTabs={hiddenTabs}
            householdName={settings.householdName}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              if (tab !== 'today') setTodayEditing(false);
            }}
            onEnterSleep={() => setSleeping(true)}
            homeTab={display.homeTab}
            babyMonitorAvailable={Boolean(babyStatus?.camera)}
            babyMonitorOnline={Boolean(babyStatus?.online)}
            babyMonitorOpen={babyOpen}
            onToggleBabyMonitor={() => {
              if (babyOpen && !babyMinimized) {
                setBabyOpen(false);
                babyDismissedRef.current = true;
              } else {
                babyDismissedRef.current = false;
                setBabyMinimized(false);
                setBabyOpen(true);
              }
            }}
          />

      <main
        className="flex-1 flex flex-col min-w-0 overflow-hidden transition-colors duration-300"
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        <Header
          activeTab={activeTab}
          calendarMode={calendarMode}
          onChangeCalendarMode={setCalendarMode}
          focusDate={focusDate}
          onPrev={handlePrev}
          onNext={handleNext}
          onToday={() => setFocusDate(new Date())}
          members={members}
          selectedMemberIds={selectedMemberIds}
          onToggleFilterMember={handleToggleFilterMember}
          onClearFilter={() => setSelectedMemberIds([])}
          weather={weather}
          settings={settings}
          activeTheme={activeTheme}
          solarHour={solarHour}
          solarManual={solarManual}
          solarPlaying={solarPlaying}
          onChangeSolarHour={handleChangeSolarHour}
          onToggleSolarLive={handleToggleSolarLive}
          onToggleSolarPlay={handleToggleSolarPlay}
          onOpenMagicImport={() => setMagicImportOpen(true)}
          todayEditing={todayEditing}
          todayAvailableWidgets={todayAvailableWidgets}
          todayScope={todayScope}
          todayDeviceName={device?.name}
          onToggleTodayScope={handleToggleTodayScope}
          onToggleTodayEditing={() => setTodayEditing((v) => !v)}
          onAddTodayWidget={handleAddTodayWidget}
          onResetTodayLayout={handleResetTodayLayout}
        />

        {activeTab === 'today' && (
          <TodayView
            members={members}
            settings={effectiveTodaySettings}
            activeTheme={activeTheme}
            device={device}
            editingLayout={todayEditing}
            onNavigateTab={setActiveTab}
            onOpenLiveCamera={(cam) => {
              alertSeqRef.current += 1;
              setDoorbellAlert({
                eventId: alertSeqRef.current,
                camera: cam,
                kind: 'live',
                autoDismissSec: 0,
                returnToSleep: false
              });
            }}
            onSaveLayout={handleSaveDashboardLayout}
            onDataChanged={handleDataChanged}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarView
            mode={calendarMode}
            focusDate={focusDate}
            onChangeFocusDate={setFocusDate}
            members={members}
            selectedMemberIds={selectedMemberIds}
            settings={settings}
            activeTheme={activeTheme}
            mealsEnabled={!hiddenTabs.includes('meals')}
            magicImportOpen={magicImportOpen}
            onCloseMagicImport={() => setMagicImportOpen(false)}
            refreshTick={refreshTick}
          />
        )}

        {activeTab === 'cameras' &&
          (authStatus?.enabled && !authStatus.authenticated ? (
            <AuthGate
              deviceId={deviceId}
              deviceLabel={device?.name || 'This display'}
              areaName="Cameras"
              onUnlocked={() => {
                loadAuthStatus();
                loadBootstrap();
              }}
            />
          ) : (
            <CamerasView />
          ))}

        {activeTab === 'home' &&
          (authStatus?.enabled && !authStatus.authenticated ? (
            <AuthGate
              deviceId={deviceId}
              deviceLabel={device?.name || 'This display'}
              areaName="Smart Home"
              onUnlocked={() => {
                loadAuthStatus();
                loadBootstrap();
              }}
            />
          ) : (
            <HomeView
              onOpenSettings={() => setActiveTab('settings')}
              activeTheme={activeTheme}
              device={device}
              onDeviceUpdated={setDevice}
            />
          ))}

        {activeTab === 'weather' && (
          <WeatherView settings={settings} activeTheme={activeTheme} />
        )}

        {activeTab === 'notes' && <NotesView members={members} activeTheme={activeTheme} />}

        {activeTab === 'tasks' && (
          <TasksView
            focusDate={focusDate}
            members={members}
            selectedMemberIds={selectedMemberIds}
            activeTheme={activeTheme}
            rewardsEnabled={!hiddenTabs.includes('rewards')}
            onDataChanged={handleDataChanged}
          />
        )}

        {activeTab === 'lists' && <ListsView activeTheme={activeTheme} />}

        {activeTab === 'rewards' && (
          <RewardsView
            members={members}
            activeTheme={activeTheme}
            onDataChanged={handleDataChanged}
          />
        )}

        {activeTab === 'meals' && (
          <MealsView
            focusDate={focusDate}
            weekStartsOn={Number(settings.weekStartsOn || 0)}
            activeTheme={activeTheme}
          />
        )}

        {activeTab === 'recipes' && <RecipesView />}

        {activeTab === 'photos' && (
          <PhotosView
            onStartScreensaver={(source) => {
              setPreviewSource(source || null);
              setSleeping(true);
            }}
            onPhotosChanged={loadBootstrap}
            displaySource={display.screensaverSource}
            displayName={device?.name || 'This display'}
            onSetDisplaySource={(source) => handleSaveDeviceProfile({ screensaverSource: source })}
          />
        )}

        {activeTab === 'settings' &&
          (authStatus?.enabled && !authStatus.authenticated ? (
            <AuthGate
              deviceId={deviceId}
              deviceLabel={device?.name || 'This display'}
              areaName="Settings"
              onUnlocked={() => {
                loadAuthStatus();
                loadBootstrap();
              }}
            />
          ) : (
            <SettingsView
              members={members}
              settings={settings}
              weather={weather}
              activeTheme={activeTheme}
              hiddenTabs={hiddenTabs}
              onToggleTabVisibility={handleToggleTabVisibility}
              onChangeColorMode={handleChangeColorMode}
              onToggleSolarTester={handleToggleSolarTester}
              onStartCustomizeToday={() => {
                setActiveTab('today');
                setTodayEditing(true);
              }}
              onSelectTheme={handleSelectTheme}
              onDataChanged={handleDataChanged}
              topSections={
                <>
                  <BabyMonitorSection
                    deviceId={deviceId}
                    settings={settings}
                    babyStatus={babyStatus}
                    onDeviceSaved={setDevice}
                    onSettingsChanged={() => {
                      loadBootstrap();
                      window.setTimeout(loadBabyStatus, 400);
                    }}
                    onOpenMonitor={() => {
                      babyDismissedRef.current = false;
                      setBabyMinimized(false);
                      setBabyOpen(true);
                    }}
                    flash={flashSettings}
                  />
                  <SecuritySection
                    deviceId={deviceId}
                    deviceLabel={device?.name || 'This display'}
                    authStatus={authStatus}
                    onAuthChanged={() => {
                      loadAuthStatus();
                      loadBootstrap();
                    }}
                    flash={flashSettings}
                  />
                  <DisplaysSection
                    deviceId={deviceId}
                    settings={settings}
                    onDeviceSaved={setDevice}
                    onSettingsChanged={loadBootstrap}
                    flash={flashSettings}
                  />
                  <SmartHomeSection flash={flashSettings} onSettingsChanged={loadBootstrap} />
                  <PresenceSection
                    settings={settings}
                    flash={flashSettings}
                    onSettingsChanged={() => {
                      loadBootstrap();
                      window.setTimeout(loadPresence, 400);
                    }}
                  />
                </>
              }
            />
          ))}
      </main>
      {isPhone && (
        <button
          type="button"
          onClick={() => {
            setLocalUiOverride('companion');
            handleSaveDeviceProfile({ uiMode: 'companion' });
          }}
          className="fixed bottom-4 right-4 z-[85] px-3 py-2 rounded-full text-white text-[12px] font-semibold shadow-lg inline-flex items-center gap-1.5 cursor-pointer"
          style={{ backgroundColor: 'var(--fab-blue)' }}
          title="Return to Phone Controller mode"
        >
          <Smartphone className="w-3.5 h-3.5" />
          Phone Mode
        </button>
      )}
        </>
      )}

      {sleeping && (
        <SleepScreensaver
          photos={photos}
          weather={weather}
          settings={settings}
          source={previewSource || display.screensaverSource}
          artOnly={display.artOnly}
          onWake={() => {
            setSleeping(false);
            setPreviewSource(null);
          }}
        />
      )}

      {authStatus?.enabled && authStatus.scope === 'full' && !authStatus.authenticated && (
        <AuthGate
          fullscreen
          deviceId={deviceId}
          deviceLabel={device?.name || 'This display'}
          onUnlocked={() => {
            loadAuthStatus();
            loadBootstrap();
          }}
        />
      )}

      {blackout && (
        <div
          data-blackout={blackout}
          className="pwa-overlay-fullscreen z-[110] bg-black cursor-pointer"
          onClick={() => setWokenUntil(Date.now() + BLACKOUT_WAKE_MS)}
        />
      )}

      {settingsToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-full bg-slate-900 text-white text-[13px] font-medium shadow-lg">
          {settingsToast}
        </div>
      )}

      {babyOpen &&
        babyStatus?.camera &&
        !(authStatus?.enabled && !authStatus.authenticated) && (
          <BabyMonitorPopup
            camera={babyStatus.camera}
            minimized={babyMinimized}
            motionSensitivity={
              Number(settings.babyMonitorMotionSensitivity || babyStatus.motionSensitivity || 5) || 5
            }
            crySensitivity={
              Number(settings.babyMonitorCrySensitivity || babyStatus.crySensitivity || 6) || 6
            }
            motionHoldSec={
              Number(settings.babyMonitorMotionHoldSec || babyStatus.motionHoldSec || 3) || 3
            }
            externalAudioPulseAt={babyAudioPulseAt}
            onToggleMinimize={() => setBabyMinimized((v) => !v)}
            onDismiss={() => {
              babyDismissedRef.current = true;
              setBabyOpen(false);
              setBabyMinimized(false);
            }}
            onUpdateTuning={async (patch) => {
              setSettings((prev) => ({ ...prev, ...patch }));
              try {
                await api.updateSettings(patch);
              } catch {
                // ignore
              }
            }}
          />
        )}

      {doorbellAlert && (
        <DoorbellPopup
          camera={doorbellAlert.camera}
          kind={doorbellAlert.kind}
          eventId={doorbellAlert.eventId}
          autoDismissSec={doorbellAlert.autoDismissSec}
          onDismiss={() => setDoorbellAlert(null)}
          onAutoDismiss={() => {
            const shouldReturn = doorbellAlert.returnToSleep;
            setDoorbellAlert(null);
            if (shouldReturn) setSleeping(true);
          }}
        />
      )}
    </div>
  );
}

export default App;
