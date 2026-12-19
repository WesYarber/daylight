import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronRight,
  CloudSun,
  Sun,
  Cloud,
  CloudRain,
  Snowflake,
  CloudLightning,
  GripVertical,
  House,
  Pin,
  Plus,
  Radar,
  Repeat,
  StickyNote,
  Thermometer,
  Timer,
  Trash2,
  Video,
  X
} from 'lucide-react';
import type {
  CalendarEvent,
  CameraFeed,
  ColorKey,
  CountdownItem,
  DashboardWidgetConfig,
  DashboardWidgetType,
  DisplayDevice,
  FamilyNote,
  FullWeatherForecast,
  Member,
  SettingsMap,
  TabId,
  TaskItem
} from '../types';
import { api } from '../api';
import { isScryptedLiveCamera } from '../utils/cameraPopup';
import {
  COLOR_KEYS,
  getCalendarCardColors,
  getEventBackground,
  getSwatch,
  type ResolvedTheme
} from '../theme';
import { addDays, formatClock, formatTimeRange, timeToMinutes, toDateStr } from '../utils/date';
import { ThemedRadarMap } from './ThemedRadarMap';
import { TodayHomeControlsWidget, TodayThermostatWidget } from './home/TodayHomeWidgets';
import {
  compactLayout,
  DEFAULT_FREEFLOW_LAYOUT,
  normalizeDashboardLayout,
  resolveLiveLayout,
  snapMoveX,
  snapResizeBottom,
  snapResizeLeft,
  snapResizeRight,
  totalCanvasHeight,
  WIDGET_GAP,
  widgetRectPx
} from '../utils/dashboardLayout';

interface TodayViewProps {
  members: Member[];
  settings: SettingsMap;
  activeTheme: ResolvedTheme;
  device?: DisplayDevice | null;
  editingLayout: boolean;
  onNavigateTab: (tab: TabId) => void;
  onOpenLiveCamera: (cam: CameraFeed) => void;
  onSaveLayout: (layout: DashboardWidgetConfig[]) => void;
  onDataChanged: () => void;
}

type InteractionMode = 'move' | 'resize-e' | 'resize-w' | 'resize-s' | 'resize-se';

interface ActiveInteraction {
  mode: InteractionMode;
  widgetId: DashboardWidgetType;
  startX: number;
  startY: number;
  orig: DashboardWidgetConfig;
  dx: number;
  dy: number;
  moved: boolean;
}

const MiniWxIcon: React.FC<{ icon: string; className?: string }> = ({
  icon,
  className = 'w-5 h-5'
}) => {
  switch (icon) {
    case 'sun':
      return <Sun className={`${className} text-amber-400 fill-amber-300`} />;
    case 'cloud':
      return <Cloud className={`${className} text-slate-400 fill-slate-300`} />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-400`} />;
    case 'snow':
      return <Snowflake className={`${className} text-sky-300`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-amber-400`} />;
    default:
      return <CloudSun className={`${className} text-amber-400`} />;
  }
};

const MiniCamPreview: React.FC<{ cam: CameraFeed; onClick: () => void }> = ({ cam, onClick }) => {
  const [src, setSrc] = useState('');
  const isRing = isScryptedLiveCamera(cam);

  useEffect(() => {
    let active = true;
    const poll = () => {
      const url = `/api/cameras/${cam.id}/snapshot?t=${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        if (active) setSrc(url);
      };
      img.src = url;
    };
    poll();
    const id = setInterval(poll, isRing ? 12000 : 3000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [cam.id, isRing]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative w-full h-full min-h-[76px] rounded-2xl overflow-hidden bg-neutral-950 text-left cursor-pointer border"
      style={{ borderColor: 'var(--border-color)' }}
    >
      {src ? (
        <img
          src={src}
          alt={cam.name}
          draggable={false}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-neutral-500 text-[11px]">
          Connecting…
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 py-1.5 flex items-center justify-between">
        <span className="text-[11.5px] font-semibold text-white truncate">{cam.name}</span>
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isRing ? 'bg-sky-400' : 'bg-emerald-400 animate-pulse'
          }`}
        />
      </div>
    </button>
  );
};

/**
 * Computes days until a countdown date. If repeatYearly is true and this year's
 * MM-DD has already passed, automatically rolls over to next year.
 */
function daysUntilCountdown(targetDate: string, repeatYearly?: boolean): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = targetDate.split('-').map(Number);
  if (!y || !m || !d) return -1;

  if (repeatYearly) {
    let next = new Date(today.getFullYear(), m - 1, d);
    if (next < today) {
      next = new Date(today.getFullYear() + 1, m - 1, d);
    }
    return Math.round((next.getTime() - today.getTime()) / 86400000);
  }

  const target = new Date(y, m - 1, d);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export const TodayView: React.FC<TodayViewProps> = ({
  members,
  settings,
  activeTheme,
  device,
  editingLayout,
  onNavigateTab,
  onOpenLiveCamera,
  onSaveLayout,
  onDataChanged
}) => {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const [notes, setNotes] = useState<FamilyNote[]>([]);
  const [forecast, setForecast] = useState<FullWeatherForecast | null>(null);
  const [countdowns, setCountdowns] = useState<CountdownItem[]>([]);

  // Canvas measurement for free-flow layout
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(1180);

  // Live drag / resize state
  const [liveLayout, setLiveLayout] = useState<DashboardWidgetConfig[] | null>(null);
  const [interaction, setInteraction] = useState<ActiveInteraction | null>(null);
  const interactionRef = useRef<ActiveInteraction | null>(null);
  const liveLayoutRef = useRef<DashboardWidgetConfig[] | null>(null);
  const justDraggedRef = useRef(false);

  // Countdown add/edit modal state
  const [countdownModalOpen, setCountdownModalOpen] = useState(false);
  const [editingCountdownId, setEditingCountdownId] = useState<number | null>(null);
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [cdEmoji, setCdEmoji] = useState('🎉');
  const [cdColor, setCdColor] = useState<ColorKey>('blue');
  const [cdRepeatYearly, setCdRepeatYearly] = useState(false);

  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const scheduleListRef = useRef<HTMLDivElement | null>(null);
  const scheduleManualUntilRef = useRef<number>(0);

  const today = now;
  const todayStr = toDateStr(today);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const tomorrowStr = toDateStr(addDays(today, 1));
  const nextWeekStr = toDateStr(addDays(today, 7));

  const isTodayEventPassed = (ev: CalendarEvent): boolean => {
    if (ev.all_day || !ev.time_start) return false;
    const endM = ev.time_end
      ? timeToMinutes(ev.time_end)
      : timeToMinutes(ev.time_start) + 60;
    return nowMinutes >= endM;
  };

  useEffect(() => {
    const el = scheduleListRef.current;
    if (!el || Date.now() < scheduleManualUntilRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (!scheduleListRef.current) return;
      const box = scheduleListRef.current;
      if (box.scrollHeight <= box.clientHeight + 2) return;
      const anchor = box.querySelector<HTMLElement>('[data-upcoming-anchor="true"]');
      if (anchor) {
        box.scrollTo({ top: Math.max(0, anchor.offsetTop - 10), behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [events, nowMinutes]);

  // Measure canvas container width reactively
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setCanvasWidth(el.clientWidth);
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const persistedLayout = useMemo<DashboardWidgetConfig[]>(() => {
    if (settings.dashboardLayout) {
      try {
        const parsed = JSON.parse(settings.dashboardLayout);
        return normalizeDashboardLayout(parsed);
      } catch {
        // fallback to default
      }
    }
    return DEFAULT_FREEFLOW_LAYOUT.filter(
      (w) => !(w.id === 'countdowns' && settings.showDashboardCountdowns === 'false')
    );
  }, [settings.dashboardLayout, settings.showDashboardCountdowns]);

  const activeLayout = liveLayout ?? persistedLayout;
  const isStackedMobile = canvasWidth < 700;

  const membersById = useMemo(() => {
    const map = new Map<number, Member>();
    members.forEach((m) => map.set(m.id, m));
    return map;
  }, [members]);

  const loadDashboard = async () => {
    const [evs, upc, tks, cams, nts, wx, cds] = await Promise.all([
      api.getEvents(todayStr, todayStr),
      api.getEvents(tomorrowStr, nextWeekStr),
      api.getTasks(todayStr),
      api.getCameras(),
      api.getNotes(),
      api.fullWeather(),
      api.getCountdowns()
    ]);
    setEvents(evs);
    setUpcomingEvents(upc.filter((e) => !e.week_only).slice(0, 14));
    setTasks(tks);
    setCameras(cams.slice(0, 4));
    setNotes(nts);
    setForecast(wx);
    setCountdowns(cds);
  };

  useEffect(() => {
    loadDashboard();
    const id = setInterval(loadDashboard, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [todayStr]);

  // ==================== DIRECT POINTER DRAG & RESIZE ENGINE ====================
  const startInteraction = useCallback(
    (e: React.PointerEvent, widget: DashboardWidgetConfig, mode: InteractionMode) => {
      if (!editingLayout || isStackedMobile) return;
      if (e.button !== 0) return;
      // Don't hijack clicks on buttons/inputs inside widget header
      if (mode === 'move' && (e.target as HTMLElement).closest('button, a, input, select, textarea')) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const start: ActiveInteraction = {
        mode,
        widgetId: widget.id,
        startX: e.clientX,
        startY: e.clientY,
        orig: { ...widget },
        dx: 0,
        dy: 0,
        moved: false
      };
      interactionRef.current = start;
      liveLayoutRef.current = persistedLayout;
      setInteraction(start);

      const effectiveSpan = canvasWidth + WIDGET_GAP;

      const onPointerMove = (ev: PointerEvent) => {
        const cur = interactionRef.current;
        if (!cur) return;
        const dx = ev.clientX - cur.startX;
        const dy = ev.clientY - cur.startY;
        const moved = cur.moved || Math.hypot(dx, dy) > 4;
        if (!moved) return;

        const base = persistedLayout;
        const others = base.filter((item) => item.id !== cur.widgetId);
        const dxPct = (dx / effectiveSpan) * 100;
        let nextWidget: DashboardWidgetConfig = { ...cur.orig };

        if (cur.mode === 'move') {
          const rawX = cur.orig.x + dxPct;
          const snappedX = snapMoveX(rawX, cur.orig.w, others);
          const rawY = Math.max(0, cur.orig.y + dy);
          nextWidget = { ...cur.orig, x: snappedX, y: Math.round(rawY) };
        } else if (cur.mode === 'resize-e') {
          const nextW = snapResizeRight(cur.orig.x, cur.orig.w + dxPct, others);
          nextWidget = { ...cur.orig, w: nextW };
        } else if (cur.mode === 'resize-w') {
          const rightEdge = cur.orig.x + cur.orig.w;
          const { x, w } = snapResizeLeft(rightEdge, cur.orig.x + dxPct, others);
          nextWidget = { ...cur.orig, x, w };
        } else if (cur.mode === 'resize-s') {
          const nextH = snapResizeBottom(cur.orig.y, cur.orig.h + dy, cur.orig.id, others);
          nextWidget = { ...cur.orig, h: nextH };
        } else if (cur.mode === 'resize-se') {
          const nextW = snapResizeRight(cur.orig.x, cur.orig.w + dxPct, others);
          const nextH = snapResizeBottom(cur.orig.y, cur.orig.h + dy, cur.orig.id, others);
          nextWidget = { ...cur.orig, w: nextW, h: nextH };
        }

        const resolved = resolveLiveLayout(base, nextWidget);
        liveLayoutRef.current = resolved;
        const updatedInteraction: ActiveInteraction = { ...cur, dx, dy, moved: true };
        interactionRef.current = updatedInteraction;
        setInteraction(updatedInteraction);
        setLiveLayout(resolved);
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);

        const cur = interactionRef.current;
        const finalRaw = liveLayoutRef.current;
        interactionRef.current = null;
        liveLayoutRef.current = null;
        setInteraction(null);
        setLiveLayout(null);

        if (cur?.moved && finalRaw) {
          justDraggedRef.current = true;
          window.setTimeout(() => {
            justDraggedRef.current = false;
          }, 180);
          // Final vertical gravity pass guarantees zero overlaps and zero awkward gaps!
          const packed = compactLayout(finalRaw);
          onSaveLayout(packed);
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [canvasWidth, editingLayout, isStackedMobile, onSaveLayout, persistedLayout]
  );

  // ==================== LAYOUT MUTATORS ====================
  const removeWidget = (id: DashboardWidgetType) => {
    const next = compactLayout(persistedLayout.filter((w) => w.id !== id));
    onSaveLayout(next);
  };

  const resetLayout = () => {
    onSaveLayout(DEFAULT_FREEFLOW_LAYOUT);
  };

  // ==================== ITEM HANDLERS ====================
  const handleToggleTask = async (task: TaskItem) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: !t.completed } : t))
    );
    await api.toggleTask(task.id, todayStr);
    onDataChanged();
  };

  const openAddCountdownModal = () => {
    setEditingCountdownId(null);
    setCdTitle('');
    setCdDate('');
    setCdEmoji('🎉');
    setCdColor('blue');
    setCdRepeatYearly(false);
    setCountdownModalOpen(true);
  };

  const openEditCountdownModal = (c: CountdownItem) => {
    setEditingCountdownId(c.id);
    setCdTitle(c.title);
    setCdDate(c.target_date);
    setCdEmoji(c.emoji || '🎉');
    setCdColor(c.color_key || 'blue');
    setCdRepeatYearly(Boolean(c.repeat_yearly));
    setCountdownModalOpen(true);
  };

  const handleSaveCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdTitle.trim() || !cdDate) return;
    if (editingCountdownId !== null) {
      await api.updateCountdown(editingCountdownId, {
        title: cdTitle.trim(),
        target_date: cdDate,
        emoji: cdEmoji.trim() || '🎉',
        color_key: cdColor,
        repeat_yearly: cdRepeatYearly
      });
    } else {
      await api.createCountdown({
        title: cdTitle.trim(),
        target_date: cdDate,
        emoji: cdEmoji.trim() || '🎉',
        color_key: cdColor,
        repeat_yearly: cdRepeatYearly
      });
    }
    setCountdownModalOpen(false);
    const cds = await api.getCountdowns();
    setCountdowns(cds);
  };

  const handleDeleteCountdown = async (id: number) => {
    await api.deleteCountdown(id);
    setCountdowns((prev) => prev.filter((c) => c.id !== id));
    setCountdownModalOpen(false);
  };

  const colorByCalendar = settings.eventColorMode === 'calendar';
  const sortedCountdowns = useMemo(() => {
    return countdowns
      .map((c) => ({ ...c, days: daysUntilCountdown(c.target_date, c.repeat_yearly) }))
      .filter((c) => c.days >= 0)
      .sort((a, b) => a.days - b.days);
  }, [countdowns]);

  const doneTasks = tasks.filter((t) => t.completed).length;
  const openTasks = tasks.filter((t) => !t.completed);

  const formatHourShort = (iso: string, i: number) => {
    if (i === 0) return 'Now';
    const m = iso.match(/T(\d{2})/);
    if (!m) return '';
    const hr = Number(m[1]);
    if (settings.timeFormat === '24h') return `${String(hr).padStart(2, '0')}:00`;
    const suf = hr >= 12 ? 'P' : 'A';
    return `${hr % 12 === 0 ? 12 : hr % 12}${suf}`;
  };

  const formatWeekdayShort = (dateStr: string) =>
    new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });

  // ==================== SHARED EVENT ROW ====================
  const renderEventRow = (ev: CalendarEvent, showDate = false, passed = false) => {
    const useCal = colorByCalendar && ev.calendar_color;
    const calStyle = useCal ? getCalendarCardColors(ev.calendar_color!, activeTheme) : null;
    const bg = calStyle
      ? calStyle.bg
      : getEventBackground(ev.member_ids, membersById, activeTheme);
    const ink = calStyle ? calStyle.ink : activeTheme.cardInk;
    const subInk = calStyle ? calStyle.subInk : activeTheme.cardSubInk;
    const assigned = ev.member_ids
      .map((id) => membersById.get(id))
      .filter((m): m is Member => Boolean(m));

    return (
      <div
        key={`${ev.id}-${ev.date_start}`}
        data-passed={passed ? 'true' : undefined}
        onClick={() => !justDraggedRef.current && onNavigateTab('calendar')}
        className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:brightness-[0.97] transition-all shrink-0 ${
          passed ? 'opacity-45 saturate-[0.75] hover:opacity-95' : ''
        }`}
        style={{ background: bg }}
      >
        <div className="min-w-0">
          <div className="font-semibold text-[13.5px] truncate" style={{ color: ink }}>
            {ev.title}
          </div>
          <div className="text-[11.5px] font-medium truncate" style={{ color: subInk }}>
            {showDate &&
              `${new Date(ev.date_start + 'T12:00:00').toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric'
              })} · `}
            {formatTimeRange(ev.time_start, ev.time_end, ev.all_day, settings.timeFormat)}
            {useCal && ev.calendar_name ? ` · ${ev.calendar_name}` : ''}
          </div>
        </div>
        {assigned.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            {assigned.map((m) => (
              <span
                key={m.id}
                className="w-5 h-5 rounded-full text-[9.5px] font-bold text-white flex items-center justify-center"
                style={{ backgroundColor: getSwatch(m.color_key, activeTheme).badge }}
              >
                {m.initial}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ==================== DRAGGABLE HEADER BAR ====================
  const renderWidgetHeader = (
    w: DashboardWidgetConfig,
    icon: React.ReactNode,
    title: string,
    rightAction?: React.ReactNode,
    badge?: React.ReactNode
  ) => (
    <div
      onPointerDown={(e) => startInteraction(e, w, 'move')}
      title={editingLayout && !isStackedMobile ? 'Drag to move widget' : undefined}
      className={`flex items-center justify-between gap-2 mb-3 shrink-0 select-none ${
        editingLayout && !isStackedMobile ? 'cursor-grab active:cursor-grabbing touch-none' : ''
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {editingLayout && !isStackedMobile && (
          <GripVertical className="w-4 h-4 shrink-0 opacity-80 th-ink-muted" />
        )}
        {icon}
        <h2 className="font-editorial text-[20px] leading-tight truncate th-ink">{title}</h2>
        {badge}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {rightAction}
        {editingLayout && (
          <button
            type="button"
            onClick={() => removeWidget(w.id)}
            title={`Remove ${title}`}
            aria-label={`Remove ${w.id} widget`}
            className="w-6 h-6 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  // ==================== WIDGET BODY RENDERER (ADAPTS TO EXACT PIXEL BOX!) ====================
  const renderWidgetBody = (w: DashboardWidgetConfig, pixelWidth: number, pixelHeight: number) => {
    switch (w.id) {
      case 'schedule':
        return (
          <>
            {renderWidgetHeader(
              w,
              <Calendar className="w-4.5 h-4.5 text-sky-500 shrink-0" />,
              "Today's Schedule",
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Full Calendar <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            {events.length > 0 ? (
              <div
                ref={scheduleListRef}
                onWheel={() => {
                  scheduleManualUntilRef.current = Date.now() + 45000;
                }}
                onTouchStart={() => {
                  scheduleManualUntilRef.current = Date.now() + 45000;
                }}
                className="flex-1 min-h-0 overflow-y-auto space-y-2 relative pr-0.5"
              >
                {(() => {
                  const firstUpcomingIdx = events.findIndex(
                    (e) => !e.all_day && e.time_start && !isTodayEventPassed(e)
                  );
                  const hasPassedTimed = events.some(
                    (e) => !e.all_day && e.time_start && isTodayEventPassed(e)
                  );
                  const nowDivider = (
                    <div
                      key="today-widget-now-line"
                      data-upcoming-anchor="true"
                      className="flex items-center gap-1.5 py-0.5 shrink-0 pointer-events-none select-none"
                    >
                      <span className="w-2 h-2 rounded-full bg-rose-500 ring-2 ring-rose-500/30 shrink-0" />
                      <div className="h-[1.5px] flex-1 bg-rose-500/85" />
                      <span className="text-[9.5px] font-bold text-rose-500 tabular-nums shrink-0">
                        {formatClock(now, settings.timeFormat)}
                      </span>
                    </div>
                  );

                  return (
                    <>
                      {events.map((ev, idx) => {
                        const passed = isTodayEventPassed(ev);
                        const insertLineBefore = hasPassedTimed && idx === firstUpcomingIdx;
                        const isAnchorOnly = !hasPassedTimed && idx === firstUpcomingIdx;
                        return (
                          <React.Fragment key={`${ev.id}-${ev.date_start}`}>
                            {insertLineBefore && nowDivider}
                            <div
                              data-upcoming-anchor={isAnchorOnly ? 'true' : undefined}
                              className="shrink-0"
                            >
                              {renderEventRow(ev, false, passed)}
                            </div>
                          </React.Fragment>
                        );
                      })}
                      {hasPassedTimed && firstUpcomingIdx === -1 && nowDivider}
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[13px] th-ink-muted text-center">
                Nothing scheduled for today — enjoy the open day!
              </div>
            )}
          </>
        );

      case 'cameras': {
        const gridCols =
          pixelWidth >= 780 && pixelHeight < 275
            ? 'grid-cols-4 grid-rows-1'
            : pixelWidth < 330
            ? 'grid-cols-1 auto-rows-fr'
            : 'grid-cols-2 grid-rows-2';
        return (
          <>
            {renderWidgetHeader(
              w,
              <Video className="w-4.5 h-4.5 text-sky-500 shrink-0" />,
              'Cameras',
              <button
                type="button"
                onClick={() => onNavigateTab('cameras')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                All Cameras <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <div className={`flex-1 min-h-0 grid gap-2.5 ${gridCols}`}>
              {cameras.map((cam) => (
                <MiniCamPreview
                  key={cam.id}
                  cam={cam}
                  onClick={() => !justDraggedRef.current && onOpenLiveCamera(cam)}
                />
              ))}
            </div>
          </>
        );
      }

      case 'weather': {
        const hourCount = Math.max(4, Math.min(14, Math.floor((pixelWidth - 36) / 68)));
        const showExtendedDaily = pixelHeight >= 285 && forecast && forecast.daily.length > 0;
        const dailyCount = Math.max(3, Math.min(7, Math.floor((pixelWidth - 36) / 96)));
        return (
          <>
            {renderWidgetHeader(
              w,
              <CloudSun className="w-4.5 h-4.5 text-amber-400 shrink-0" />,
              forecast ? `${forecast.current.temp}° ${forecast.current.condition}` : 'Weather',
              <button
                type="button"
                onClick={() => onNavigateTab('weather')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Radar &amp; 7-Day <ChevronRight className="w-3.5 h-3.5" />
              </button>,
              forecast ? (
                <span className="text-[11.5px] font-medium th-ink-muted hidden sm:inline truncate">
                  H:{forecast.current.high}° L:{forecast.current.low}°
                </span>
              ) : null
            )}
            {forecast ? (
              <div
                onClick={() => !justDraggedRef.current && onNavigateTab('weather')}
                className="flex-1 min-h-0 flex flex-col gap-2.5 cursor-pointer"
              >
                <div className="flex-1 min-h-[78px] flex gap-2">
                  {forecast.hourly.slice(0, hourCount).map((h, i) => (
                    <div
                      key={h.time}
                      className="flex-1 min-w-0 rounded-2xl py-2 px-1 border flex flex-col items-center justify-center gap-1"
                      style={{
                        backgroundColor: 'var(--surface-bg)',
                        borderColor: 'var(--border-color)'
                      }}
                    >
                      <span className="text-[10.5px] font-semibold th-ink-muted">
                        {formatHourShort(h.time, i)}
                      </span>
                      <MiniWxIcon icon={h.icon} className="w-4 h-4" />
                      <span className="text-[12.5px] font-bold tabular-nums th-ink">
                        {h.temp}°
                      </span>
                    </div>
                  ))}
                </div>

                {showExtendedDaily && (
                  <div className="flex gap-2 shrink-0">
                    {forecast.daily.slice(0, dailyCount).map((d) => (
                      <div
                        key={d.date}
                        className="flex-1 min-w-0 rounded-2xl py-2 px-2 border flex flex-col items-center justify-center gap-0.5"
                        style={{
                          backgroundColor: 'var(--surface-bg)',
                          borderColor: 'var(--border-color)'
                        }}
                      >
                        <span className="text-[10.5px] font-semibold th-ink-muted">
                          {formatWeekdayShort(d.date)}
                        </span>
                        <MiniWxIcon icon={d.icon} className="w-4 h-4" />
                        <span className="text-[11.5px] font-bold tabular-nums th-ink">
                          {d.high}°{' '}
                          <span className="font-normal th-ink-muted">{d.low}°</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[12.5px] th-ink-muted">
                Loading weather…
              </div>
            )}
          </>
        );
      }

      case 'chores': {
        const twoColChores = pixelWidth >= 660;
        return (
          <>
            {renderWidgetHeader(
              w,
              <Check className="w-4 h-4 text-emerald-500 stroke-[2.5] shrink-0" />,
              'Chores',
              <button
                type="button"
                onClick={() => onNavigateTab('tasks')}
                className="text-[11.5px] font-semibold cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                All →
              </button>,
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full th-control shrink-0">
                {doneTasks}/{tasks.length}
              </span>
            )}
            <div
              className={`flex-1 min-h-0 overflow-y-auto pr-0.5 ${
                twoColChores ? 'grid grid-cols-2 gap-1.5 content-start' : 'space-y-1.5'
              }`}
            >
              {openTasks.map((t) => {
                const m = membersById.get(t.member_id);
                const sw = getSwatch(m?.color_key, activeTheme);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => !justDraggedRef.current && handleToggleTask(t)}
                    className="w-full rounded-xl px-3 py-2 border flex items-center justify-between gap-2 text-left hover:brightness-[0.97] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    <span className="text-[12.5px] font-medium truncate th-ink">
                      {t.emoji} {t.title}
                    </span>
                    <span
                      className="w-5 h-5 rounded-full border-2 shrink-0"
                      style={{ borderColor: sw.badge }}
                    />
                  </button>
                );
              })}
              {openTasks.length === 0 && (
                <div className="py-6 text-center text-[12.5px] th-ink-muted col-span-full">
                  All chores done for today!
                </div>
              )}
            </div>
          </>
        );
      }

      case 'notes': {
        const noteCols =
          pixelWidth >= 760
            ? 'grid grid-cols-3 gap-2 content-start'
            : pixelWidth >= 500
            ? 'grid grid-cols-2 gap-2 content-start'
            : 'space-y-2';
        return (
          <>
            {renderWidgetHeader(
              w,
              <StickyNote className="w-4 h-4 text-amber-500 shrink-0" />,
              'Family Notes',
              <button
                type="button"
                onClick={() => onNavigateTab('notes')}
                className="text-[11.5px] font-semibold cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Board →
              </button>
            )}
            <div className={`flex-1 min-h-0 overflow-y-auto pr-0.5 ${noteCols}`}>
              {notes.map((n) => {
                const sw = getSwatch(n.color_key, activeTheme);
                return (
                  <div
                    key={n.id}
                    onClick={() => !justDraggedRef.current && onNavigateTab('notes')}
                    className="rounded-2xl px-3.5 py-2.5 cursor-pointer hover:brightness-[0.97]"
                    style={{ backgroundColor: sw.card }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      {n.title && (
                        <div
                          className="text-[12.5px] font-bold truncate"
                          style={{ color: sw.text }}
                        >
                          {n.title}
                        </div>
                      )}
                      {n.pinned && <Pin className="w-3 h-3 shrink-0" style={{ color: sw.subtext }} />}
                    </div>
                    <p
                      className="text-[12.5px] leading-snug line-clamp-3 mt-0.5"
                      style={{ color: sw.text }}
                    >
                      {n.body}
                    </p>
                  </div>
                );
              })}
              {notes.length === 0 && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('notes')}
                  className="w-full py-6 rounded-2xl border border-dashed text-[12px] th-ink-muted cursor-pointer col-span-full"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  + Leave a note for the family
                </button>
              )}
            </div>
          </>
        );
      }

      case 'countdowns':
        return (
          <>
            {renderWidgetHeader(
              w,
              <Timer className="w-4 h-4 text-amber-500 shrink-0" />,
              'Countdowns',
              <button
                type="button"
                onClick={openAddCountdownModal}
                className="text-[11.5px] font-semibold px-2.5 py-1 rounded-full th-control cursor-pointer flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              <div className="flex flex-wrap gap-2 content-start">
                {sortedCountdowns.map((c) => {
                  const sw = getSwatch(c.color_key, activeTheme);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => !editingLayout && openEditCountdownModal(c)}
                      title="Tap to edit countdown"
                      className="px-3 py-1.5 rounded-2xl flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer hover:brightness-[0.95] transition-all text-left"
                      style={{ backgroundColor: sw.card, color: sw.text }}
                    >
                      <span>{c.emoji}</span>
                      <span>{c.title}</span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                        style={{
                          backgroundColor: activeTheme.isDark
                            ? 'rgba(0,0,0,0.25)'
                            : 'rgba(255,255,255,0.75)'
                        }}
                      >
                        {c.days === 0 ? 'Today!' : c.days === 1 ? '1 day' : `${c.days}d`}
                      </span>
                    </button>
                  );
                })}
                {sortedCountdowns.length === 0 && (
                  <span className="text-[12px] th-ink-muted">
                    No upcoming countdowns — tap Add to pin a trip, birthday, or holiday.
                  </span>
                )}
              </div>
            </div>
          </>
        );

      case 'radar': {
        return (
          <>
            {renderWidgetHeader(
              w,
              <Radar className="w-4 h-4 text-sky-500 shrink-0" />,
              'Live Doppler Radar',
              <button
                type="button"
                onClick={() => onNavigateTab('weather')}
                className="text-[11.5px] font-semibold cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Full Weather →
              </button>
            )}
            <div
              onClick={() => !justDraggedRef.current && onNavigateTab('weather')}
              className="flex-1 min-h-0 rounded-2xl overflow-hidden cursor-pointer border"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <ThemedRadarMap
                lat={forecast?.lat ?? Number(settings.weatherLat || 30.2672)}
                lon={forecast?.lon ?? Number(settings.weatherLon || -97.7431)}
                locationLabel={forecast?.location || settings.weatherLocation}
                activeTheme={activeTheme}
                timeFormat={settings.timeFormat}
                compact
              />
            </div>
          </>
        );
      }

      case 'upcoming':
        return (
          <>
            {renderWidgetHeader(
              w,
              <CalendarClock className="w-4.5 h-4.5 text-sky-500 shrink-0" />,
              'Upcoming Week',
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Calendar <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            {upcomingEvents.length > 0 ? (
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
                {upcomingEvents.map((ev) => renderEventRow(ev, true))}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[13px] th-ink-muted text-center">
                Clear schedule ahead for the next 7 days.
              </div>
            )}
          </>
        );

      case 'home-controls':
        return (
          <>
            {renderWidgetHeader(
              w,
              <House className="w-4.5 h-4.5 text-amber-500 shrink-0" />,
              'Smart Home',
              <button
                type="button"
                onClick={() => onNavigateTab('home')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Home <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <TodayHomeControlsWidget
              isDark={activeTheme.isDark}
              device={device}
              onOpenHome={() => onNavigateTab('home')}
            />
          </>
        );

      case 'thermostat':
        return (
          <>
            {renderWidgetHeader(
              w,
              <Thermometer className="w-4.5 h-4.5 text-orange-500 shrink-0" />,
              'Thermostat',
              <button
                type="button"
                onClick={() => onNavigateTab('home')}
                className="text-[12px] font-semibold flex items-center gap-0.5 hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--fab-blue)' }}
              >
                Home <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <TodayThermostatWidget
              isDark={activeTheme.isDark}
              device={device}
              onOpenHome={() => onNavigateTab('home')}
            />
          </>
        );
    }
  };

  // Find snapped ghost slot while actively moving a widget
  const movingGhost =
    interaction?.moved && interaction.mode === 'move'
      ? activeLayout.find((w) => w.id === interaction.widgetId) || null
      : null;

  const canvasHeight = totalCanvasHeight(activeLayout);

  return (
    <div
      className="flex-1 overflow-y-auto p-4 transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div className="max-w-7xl mx-auto">
        {/* Free-Flow Gap-Compacting Widget Canvas — starts immediately at top with zero wasted vertical space */}
        {activeLayout.length > 0 ? (
          <div
            ref={canvasRef}
            className={`relative w-full ${isStackedMobile ? 'flex flex-col gap-4' : ''}`}
            style={isStackedMobile ? undefined : { height: `${canvasHeight}px` }}
          >
            {/* Soft Drop Target Ghost while Dragging */}
            {!isStackedMobile && movingGhost && (() => {
              const ghostRect = widgetRectPx(movingGhost, canvasWidth);
              return (
                <div
                  className="absolute rounded-3xl border-2 border-dashed pointer-events-none transition-all duration-150"
                  style={{
                    left: `${ghostRect.left}px`,
                    top: `${ghostRect.top}px`,
                    width: `${ghostRect.width}px`,
                    height: `${ghostRect.height}px`,
                    borderColor: 'var(--fab-blue)',
                    backgroundColor: 'rgba(14, 165, 233, 0.10)',
                    zIndex: 5
                  }}
                />
              );
            })()}

            {activeLayout.map((w) => {
              const rect = widgetRectPx(w, canvasWidth);
              const isActive = interaction?.moved && interaction.widgetId === w.id;
              const isMoving = isActive && interaction?.mode === 'move';
              const isResizing = isActive && interaction?.mode !== 'move';

              const origRect =
                isMoving && interaction ? widgetRectPx(interaction.orig, canvasWidth) : rect;
              const renderLeft = isMoving && interaction ? origRect.left + interaction.dx : rect.left;
              const renderTop =
                isMoving && interaction ? Math.max(0, origRect.top + interaction.dy) : rect.top;

              const positionStyle: React.CSSProperties = isStackedMobile
                ? { minHeight: `${Math.min(w.h, 320)}px` }
                : {
                    position: 'absolute',
                    left: `${renderLeft}px`,
                    top: `${renderTop}px`,
                    width: `${rect.width}px`,
                    height: `${rect.height}px`,
                    zIndex: isActive ? 40 : 10,
                    transition: isActive
                      ? 'box-shadow 150ms ease'
                      : 'left 220ms cubic-bezier(0.2, 0.85, 0.25, 1), top 220ms cubic-bezier(0.2, 0.85, 0.25, 1), width 220ms cubic-bezier(0.2, 0.85, 0.25, 1), height 220ms cubic-bezier(0.2, 0.85, 0.25, 1)'
                  };

              return (
                <section
                  key={w.id}
                  data-widget-id={w.id}
                  className={`group/widget rounded-3xl border p-4.5 flex flex-col min-w-0 overflow-hidden ${
                    isActive
                      ? 'shadow-2xl ring-2 ring-sky-500/70'
                      : editingLayout
                      ? 'ring-1 ring-sky-500/40'
                      : ''
                  }`}
                  style={{
                    ...positionStyle,
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: isActive ? 'var(--fab-blue)' : 'var(--border-color)'
                  }}
                >
                  {renderWidgetBody(w, isStackedMobile ? canvasWidth : rect.width, rect.height)}

                  {/* Live Size Pill while Resizing */}
                  {isResizing && (
                    <div className="absolute bottom-3 left-3 px-2 py-0.5 rounded-full bg-slate-900/85 text-white text-[10.5px] font-semibold tabular-nums pointer-events-none z-20">
                      {Math.round(w.w)}% × {Math.round(w.h)}px
                    </div>
                  )}

                  {/* Free-Resize Edge & Corner Handles (active only during Customize mode) */}
                  {editingLayout && !isStackedMobile && (
                    <>
                      {/* Left Edge Resize */}
                      <div
                        onPointerDown={(e) => startInteraction(e, w, 'resize-w')}
                        title="Drag to resize width"
                        className="absolute inset-y-4 left-0 w-2.5 cursor-ew-resize touch-none z-20 group/edge"
                      >
                        <div
                          className={`mx-auto my-auto h-10 w-1 rounded-full top-1/2 -translate-y-1/2 relative transition-opacity ${
                            editingLayout
                              ? 'opacity-40 group-hover/edge:opacity-100 bg-sky-400'
                              : 'opacity-0 group-hover/edge:opacity-80 bg-sky-400'
                          }`}
                        />
                      </div>

                      {/* Right Edge Resize */}
                      <div
                        onPointerDown={(e) => startInteraction(e, w, 'resize-e')}
                        title="Drag to resize width"
                        className="absolute inset-y-4 right-0 w-2.5 cursor-ew-resize touch-none z-20 group/edge"
                      >
                        <div
                          className={`mx-auto h-10 w-1 rounded-full top-1/2 -translate-y-1/2 relative transition-opacity ${
                            editingLayout
                              ? 'opacity-40 group-hover/edge:opacity-100 bg-sky-400'
                              : 'opacity-0 group-hover/edge:opacity-80 bg-sky-400'
                          }`}
                        />
                      </div>

                      {/* Bottom Edge Resize */}
                      <div
                        onPointerDown={(e) => startInteraction(e, w, 'resize-s')}
                        title="Drag to resize height"
                        className="absolute inset-x-5 bottom-0 h-2.5 cursor-ns-resize touch-none z-20 group/edge flex items-center justify-center"
                      >
                        <div
                          className={`w-12 h-1 rounded-full transition-opacity ${
                            editingLayout
                              ? 'opacity-40 group-hover/edge:opacity-100 bg-sky-400'
                              : 'opacity-0 group-hover/edge:opacity-80 bg-sky-400'
                          }`}
                        />
                      </div>

                      {/* Bottom-Right Corner Resize Handle (Width + Height simultaneously) */}
                      <div
                        onPointerDown={(e) => startInteraction(e, w, 'resize-se')}
                        data-resize-handle={w.id}
                        title="Drag corner to resize width & height"
                        className={`absolute bottom-1 right-1 w-7 h-7 cursor-nwse-resize touch-none z-30 flex items-end justify-end p-1.5 rounded-br-2xl transition-opacity ${
                          editingLayout
                            ? 'opacity-90 hover:opacity-100'
                            : 'opacity-0 group-hover/widget:opacity-75 hover:!opacity-100'
                        }`}
                      >
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 10 10"
                          fill="none"
                          className="th-ink-muted"
                        >
                          <path
                            d="M9 1L1 9M9 5L5 9"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                          />
                        </svg>
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div
            className="rounded-3xl border border-dashed p-12 text-center"
            style={{ borderColor: 'var(--border-color)', color: 'var(--ink-muted)' }}
          >
            <p className="text-[14px]">Your Today screen has no widgets yet.</p>
            <button
              type="button"
              onClick={resetLayout}
              className="mt-3 px-4 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              Restore Default Widgets
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit Countdown Modal (Name, Icon, Date, Color, Repeats Yearly, Delete) */}
      {countdownModalOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setCountdownModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveCountdown}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {editingCountdownId !== null ? 'Edit Countdown' : 'New Countdown'}
              </h2>
              <button
                type="button"
                onClick={() => setCountdownModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Name</label>
              <input
                type="text"
                required
                autoFocus
                value={cdTitle}
                onChange={(e) => setCdTitle(e.target.value)}
                placeholder="Birthday, Anniversary, Trip..."
                className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
              />
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={cdDate}
                  onChange={(e) => setCdDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Icon
                </label>
                <input
                  type="text"
                  value={cdEmoji}
                  onChange={(e) => setCdEmoji(e.target.value)}
                  className="w-16 px-2 py-2 rounded-xl text-center text-[18px] th-input"
                />
              </div>
            </div>

            {/* Quick Icon Choices */}
            <div className="flex flex-wrap gap-1.5">
              {['🎉', '🎂', '🎄', '✈️', '❤️', '💍', '🏖️', '🎓', '🎃', '🏠', '🍼', '🎁'].map(
                (em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setCdEmoji(em)}
                    className={`w-9 h-9 rounded-xl text-[17px] flex items-center justify-center cursor-pointer transition-all ${
                      cdEmoji === em ? 'ring-2 ring-sky-500 scale-105' : ''
                    }`}
                    style={{ backgroundColor: 'var(--control-bg)' }}
                  >
                    {em}
                  </button>
                )
              )}
            </div>

            {/* Color Picker */}
            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Color
              </label>
              <div className="flex flex-wrap gap-2">
                {COLOR_KEYS.map((ck) => {
                  const sw = getSwatch(ck, activeTheme);
                  const selected = cdColor === ck;
                  return (
                    <button
                      key={ck}
                      type="button"
                      onClick={() => setCdColor(ck)}
                      title={sw.label}
                      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                        selected ? 'ring-2 ring-offset-2 ring-sky-500 scale-110' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.card }}
                    >
                      {selected && <Check className="w-4 h-4 stroke-[3]" style={{ color: sw.text }} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Repeat Yearly Toggle */}
            <button
              type="button"
              onClick={() => setCdRepeatYearly((v) => !v)}
              className="w-full rounded-2xl p-3 border flex items-center justify-between gap-3 text-left cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div className="flex items-center gap-2.5">
                <Repeat className="w-4 h-4 text-sky-500 shrink-0" />
                <div>
                  <div className="text-[13px] font-semibold th-ink">Repeat every year</div>
                  <div className="text-[11px] th-ink-muted">
                    Automatically rolls over to next year after the date passes
                  </div>
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  cdRepeatYearly ? 'bg-sky-600 justify-end' : 'bg-slate-400/40 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-2">
              {editingCountdownId !== null ? (
                <button
                  type="button"
                  onClick={() => handleDeleteCountdown(editingCountdownId)}
                  className="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCountdownModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
