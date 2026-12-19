import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X, Trash2, MapPin, Clock, Sparkles, Check, Upload } from 'lucide-react';
import type {
  CalendarEvent,
  CalendarMode,
  CalendarSource,
  MealEntry,
  Member,
  SettingsMap
} from '../types';
import { api } from '../api';
import { getCalendarCardColors, getEventBackground, getSwatch, type ResolvedTheme } from '../theme';
import {
  addDays,
  formatClock,
  formatTimeRange,
  startOfWeek,
  timeToMinutes,
  toDateStr
} from '../utils/date';

interface CalendarViewProps {
  mode: CalendarMode;
  focusDate: Date;
  onChangeFocusDate: (d: Date) => void;
  members: Member[];
  selectedMemberIds: number[];
  settings: SettingsMap;
  activeTheme: ResolvedTheme;
  mealsEnabled: boolean;
  magicImportOpen: boolean;
  onCloseMagicImport: () => void;
  refreshTick: number;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i); // Full 24h (12 AM – 11 PM) so red time line & auto-follow work at any hour
const SCHEDULE_HOUR_HEIGHT = 72;

export const CalendarView: React.FC<CalendarViewProps> = ({
  mode,
  focusDate,
  onChangeFocusDate,
  members,
  selectedMemberIds,
  settings,
  activeTheme,
  mealsEnabled,
  magicImportOpen,
  onCloseMagicImport,
  refreshTick
}) => {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [meals, setMeals] = useState<MealEntry[]>([]);
  const [calendars, setCalendars] = useState<CalendarSource[]>([]);
  const [editingEvent, setEditingEvent] = useState<Partial<CalendarEvent> | null>(null);
  const [saving, setSaving] = useState(false);

  // Magic import state
  const [magicText, setMagicText] = useState('');
  const [magicPreview, setMagicPreview] = useState<Partial<CalendarEvent>[]>([]);
  const [magicTab, setMagicTab] = useState<'text' | 'ics'>('text');
  const [icsMemberIds, setIcsMemberIds] = useState<number[]>([]);
  const [magicStatus, setMagicStatus] = useState('');

  // Live clock for red current-time line, event dimming & auto-follow scroll
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const scheduleScrollRef = useRef<HTMLDivElement | null>(null);
  const todayWeekListRef = useRef<HTMLDivElement | null>(null);
  const scheduleManualUntilRef = useRef<number>(0);
  const weekManualUntilRef = useRef<number>(0);
  const scheduleInitKeyRef = useRef<string>('');

  const todayStr = toDateStr(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const weekStartsOn = Number(settings.weekStartsOn || 0);
  const colorByCalendar = settings.eventColorMode === 'calendar';

  const isEventPassed = (ev: CalendarEvent, dateStr: string): boolean => {
    if (dateStr < todayStr) return true;
    if (dateStr > todayStr) return false;
    if (ev.all_day || !ev.time_start) return false;
    const endM = ev.time_end
      ? timeToMinutes(ev.time_end)
      : timeToMinutes(ev.time_start) + 60;
    return nowMinutes >= endM;
  };

  const getEventStyle = (ev: CalendarEvent) => {
    if (colorByCalendar && ev.calendar_color) {
      const cal = getCalendarCardColors(ev.calendar_color, activeTheme);
      return {
        bg: cal.bg,
        ink: cal.ink,
        subInk: cal.subInk,
        calAccent: cal.accent
      };
    }
    return {
      bg: getEventBackground(ev.member_ids, membersById, activeTheme),
      ink: activeTheme.cardInk,
      subInk: activeTheme.cardSubInk,
      calAccent: ''
    };
  };

  const membersById = useMemo(() => {
    const map = new Map<number, Member>();
    members.forEach((m) => map.set(m.id, m));
    return map;
  }, [members]);

  // Compute fetch range based on mode
  const { rangeStart, rangeEnd, weekDays, nextWeekDays, monthGridDays } = useMemo(() => {
    const wkStart = startOfWeek(focusDate, weekStartsOn);
    const wkDays = Array.from({ length: 7 }, (_, i) => addDays(wkStart, i));
    const nxtDays = Array.from({ length: 7 }, (_, i) => addDays(wkStart, 7 + i));

    if (mode === 'month') {
      const firstOfMonth = new Date(focusDate.getFullYear(), focusDate.getMonth(), 1);
      const gridStart = startOfWeek(firstOfMonth, weekStartsOn);
      const gridDays = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
      return {
        rangeStart: toDateStr(gridDays[0]),
        rangeEnd: toDateStr(gridDays[41]),
        weekDays: wkDays,
        nextWeekDays: nxtDays,
        monthGridDays: gridDays
      };
    }

    return {
      rangeStart: toDateStr(wkDays[0]),
      rangeEnd: toDateStr(nxtDays[6]),
      weekDays: wkDays,
      nextWeekDays: nxtDays,
      monthGridDays: [] as Date[]
    };
  }, [focusDate, mode, weekStartsOn]);

  const loadData = async () => {
    try {
      const [ev, ml, cals] = await Promise.all([
        api.getEvents(rangeStart, rangeEnd),
        api.getMeals(rangeStart, rangeEnd),
        api.getCalendars()
      ]);
      setEvents(ev);
      setMeals(ml);
      setCalendars(cals);
    } catch (err) {
      console.error('Failed loading calendar:', err);
    }
  };

  useEffect(() => {
    loadData();
  }, [rangeStart, rangeEnd, refreshTick]);

  // Auto-follow red time line in Schedule view (pauses 45s after manual user scrolling)
  useEffect(() => {
    if (mode !== 'schedule') return;
    const el = scheduleScrollRef.current;
    if (!el) return;

    const viewKey = `${mode}-${toDateStr(focusDate)}`;
    const isInitial = scheduleInitKeyRef.current !== viewKey;
    if (!isInitial && Date.now() < scheduleManualUntilRef.current) return;

    const days = Array.from({ length: 5 }, (_, i) => toDateStr(addDays(focusDate, i)));
    const hasToday = days.includes(todayStr);

    if (hasToday) {
      const nowTop = (nowMinutes / 60) * SCHEDULE_HOUR_HEIGHT;
      const targetTop = Math.max(0, nowTop - el.clientHeight * 0.34);
      el.scrollTo({ top: targetTop, behavior: isInitial ? 'auto' : 'smooth' });
    } else if (isInitial) {
      el.scrollTo({ top: 7.5 * SCHEDULE_HOUR_HEIGHT, behavior: 'auto' });
    }
    scheduleInitKeyRef.current = viewKey;
  }, [mode, focusDate, nowMinutes, todayStr]);

  // Auto-scroll Today's column in Week view to current/upcoming events as earlier ones pass
  useEffect(() => {
    if (mode !== 'week') return;
    const el = todayWeekListRef.current;
    if (!el) return;
    if (Date.now() < weekManualUntilRef.current) return;

    const raf = requestAnimationFrame(() => {
      if (!todayWeekListRef.current) return;
      const box = todayWeekListRef.current;
      if (box.scrollHeight <= box.clientHeight + 2) return;
      const anchor = box.querySelector<HTMLElement>('[data-upcoming-anchor="true"]');
      if (anchor) {
        const targetTop = Math.max(0, anchor.offsetTop - 10);
        box.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [mode, focusDate, nowMinutes, events]);

  const visibleEvents = useMemo(() => {
    let list = events;
    if (mode === 'month') {
      list = list.filter((e) => !e.week_only);
    }
    if (selectedMemberIds.length === 0) return list;
    return list.filter(
      (e) =>
        e.member_ids.length === 0 ||
        e.member_ids.some((id) => selectedMemberIds.includes(id))
    );
  }, [events, selectedMemberIds, mode]);

  const eventsForDate = (dateStr: string) =>
    visibleEvents.filter(
      (e) => e.date_start <= dateStr && (e.date_end || e.date_start) >= dateStr
    );

  const dinnerForDate = (dateStr: string) =>
    mealsEnabled ? meals.find((m) => m.meal_date === dateStr && m.meal_type === 'dinner') : undefined;

  const openNewEvent = (dateStr: string, startTime = '09:00', endTime = '10:00') => {
    setEditingEvent({
      title: '',
      date_start: dateStr,
      date_end: dateStr,
      time_start: startTime,
      time_end: endTime,
      all_day: false,
      member_ids: selectedMemberIds.length ? [...selectedMemberIds] : members[0] ? [members[0].id] : [],
      notes: '',
      location: ''
    });
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent?.title?.trim() || !editingEvent.date_start) return;
    setSaving(true);
    try {
      if (editingEvent.id) {
        await api.updateEvent(editingEvent.id, editingEvent);
      } else {
        await api.createEvent(editingEvent);
      }
      setEditingEvent(null);
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!editingEvent?.id) return;
    await api.deleteEvent(editingEvent.id);
    setEditingEvent(null);
    await loadData();
  };

  const handleParseMagic = async () => {
    if (!magicText.trim()) return;
    const res = await api.parseMagicImport(magicText);
    setMagicPreview(res.events);
  };

  const handleCommitMagic = async () => {
    if (!magicPreview.length) return;
    await api.commitMagicImport(magicPreview);
    setMagicText('');
    setMagicPreview([]);
    onCloseMagicImport();
    await loadData();
  };

  const handleIcsFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await api.importIcsText(
      text,
      icsMemberIds.length ? icsMemberIds : members[0] ? [members[0].id] : []
    );
    setMagicStatus(`Imported ${res.imported} events from ${file.name}!`);
    await loadData();
  };

  // ==================== SHARED EVENT CARD ====================
  const renderEventCard = (ev: CalendarEvent, compact = false, passed = false) => {
    const style = getEventStyle(ev);
    const assigned = ev.member_ids
      .map((id) => membersById.get(id))
      .filter((m): m is Member => Boolean(m));

    return (
      <button
        key={`${ev.id}-${ev.date_start}`}
        data-passed={passed ? 'true' : undefined}
        onClick={() => setEditingEvent({ ...ev })}
        title={ev.calendar_name ? `${ev.title} (${ev.calendar_name})` : ev.title}
        className={`w-full shrink-0 text-left rounded-[12px] transition-all active:scale-[0.985] hover:brightness-[0.97] cursor-pointer relative overflow-hidden ${
          compact ? 'px-2.5 py-1.5' : 'px-3 py-2 min-h-[58px]'
        } ${passed ? 'opacity-45 saturate-[0.75] hover:opacity-95' : ''}`}
        style={{
          background: style.bg
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div
              className={`font-semibold leading-tight truncate ${
                compact ? 'text-[12px]' : 'text-[13.5px]'
              }`}
              style={{ color: style.ink }}
            >
              {ev.title}
            </div>
            <div className="text-[11px] mt-0.5 font-medium truncate" style={{ color: style.subInk }}>
              {formatTimeRange(ev.time_start, ev.time_end, ev.all_day, settings.timeFormat)}
              {colorByCalendar && ev.calendar_name && !compact ? ` · ${ev.calendar_name}` : ''}
            </div>
          </div>
        </div>
        {assigned.length > 0 && (
          <div className="flex items-center justify-end gap-1 mt-1">
            {assigned.map((m) => (
              <span
                key={m.id}
                title={m.name}
                className="w-[18px] h-[18px] rounded-full text-[9.5px] font-bold text-white flex items-center justify-center shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
                style={{ backgroundColor: getSwatch(m.color_key, activeTheme).badge }}
              >
                {m.initial}
              </span>
            ))}
          </div>
        )}
      </button>
    );
  };

  // ==================== WEEK VIEW (Weekly 2x4 Grid) ====================
  const renderWeekView = () => {
    const nextWeekEvents = visibleEvents.filter(
      (e) =>
        e.date_start >= toDateStr(nextWeekDays[0]) &&
        e.date_start <= toDateStr(nextWeekDays[6])
    );

    const nextRangeLabel = `${nextWeekDays[0].toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric'
    })} - ${nextWeekDays[6].getDate()}`;

    return (
      <div
        className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 lg:grid-rows-2 overflow-y-auto transition-colors duration-300"
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        {weekDays.map((dayDate, idx) => {
          const dStr = toDateStr(dayDate);
          const isToday = dStr === todayStr;
          const dayEvs = eventsForDate(dStr);
          const weekdayLabel = dayDate.toLocaleDateString('en-US', { weekday: 'short' });
          const dayNum = dayDate.getDate();

          return (
            <div
              key={dStr}
              className={`flex flex-col p-3.5 border-b border-r min-h-[240px] ${
                idx === 3 ? 'lg:border-r-0' : ''
              }`}
              style={{ borderColor: 'var(--border-color)' }}
            >
              {/* Day Cell Header */}
              <div className="flex items-start justify-between mb-2.5">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-editorial text-[21px] leading-none"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {weekdayLabel}
                    </span>
                    {isToday ? (
                      <span
                        className="w-7 h-7 rounded-full text-white font-semibold text-[14px] flex items-center justify-center"
                        style={{ backgroundColor: 'var(--today-coral)' }}
                      >
                        {dayNum}
                      </span>
                    ) : (
                      <span
                        className="font-editorial text-[21px] leading-none"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        {dayNum}
                      </span>
                    )}
                  </div>
                  <div
                    className="text-[11px] mt-1 font-medium"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {dayEvs.length} {dayEvs.length === 1 ? 'event' : 'events'}
                  </div>
                </div>

                <button
                  onClick={() => openNewEvent(dStr)}
                  className="text-[11.5px] font-medium px-2 py-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  + Add event
                </button>
              </div>

              {/* Events Stack */}
              <div
                ref={isToday ? todayWeekListRef : undefined}
                onWheel={
                  isToday
                    ? () => {
                        weekManualUntilRef.current = Date.now() + 45000;
                      }
                    : undefined
                }
                onTouchStart={
                  isToday
                    ? () => {
                        weekManualUntilRef.current = Date.now() + 45000;
                      }
                    : undefined
                }
                className="flex-1 flex flex-col gap-2 overflow-y-auto relative pr-0.5"
              >
                {(() => {
                  const firstUpcomingTimedIdx = isToday
                    ? dayEvs.findIndex((e) => !e.all_day && e.time_start && !isEventPassed(e, dStr))
                    : -1;
                  const hasPassedTimed = isToday
                    ? dayEvs.some((e) => !e.all_day && e.time_start && isEventPassed(e, dStr))
                    : false;

                  const nowDivider = (
                    <div
                      key="week-now-line"
                      data-upcoming-anchor="true"
                      data-week-now-line="true"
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
                      {dayEvs.map((ev, evIdx) => {
                        const passed = isEventPassed(ev, dStr);
                        const insertLineBefore =
                          isToday && hasPassedTimed && evIdx === firstUpcomingTimedIdx;
                        const isAnchorOnly =
                          isToday && !hasPassedTimed && evIdx === firstUpcomingTimedIdx;
                        return (
                          <React.Fragment key={`${ev.id}-${ev.date_start}`}>
                            {insertLineBefore && nowDivider}
                            <div
                              data-upcoming-anchor={isAnchorOnly ? 'true' : undefined}
                              className="shrink-0"
                            >
                              {renderEventCard(ev, false, passed)}
                            </div>
                          </React.Fragment>
                        );
                      })}
                      {isToday && hasPassedTimed && firstUpcomingTimedIdx === -1 && nowDivider}
                    </>
                  );
                })()}
                {dayEvs.length === 0 && (
                  <div className="flex-1 flex items-center justify-center">
                    <button
                      onClick={() => openNewEvent(dStr)}
                      className="text-[12px] opacity-55 hover:opacity-90 transition-opacity cursor-pointer"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      No events scheduled
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* 8th Cell: Next Week Preview */}
        <div
          className="flex flex-col p-3.5 border-b min-h-[240px]"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex items-start justify-between mb-2.5">
            <button
              onClick={() => onChangeFocusDate(nextWeekDays[0])}
              className="text-left group cursor-pointer"
            >
              <div
                className="font-editorial text-[21px] leading-none group-hover:opacity-80 transition-opacity"
                style={{ color: 'var(--ink-primary)' }}
              >
                Next week
              </div>
              <div
                className="text-[11.5px] mt-1 font-medium"
                style={{ color: 'var(--ink-muted)' }}
              >
                {nextRangeLabel}
              </div>
            </button>
            <button
              onClick={() => onChangeFocusDate(nextWeekDays[0])}
              className="text-[11.5px] font-semibold px-2 py-1 rounded-lg hover:bg-black/5 cursor-pointer"
              style={{ color: 'var(--fab-blue)' }}
            >
              View →
            </button>
          </div>
          <div className="flex-1 flex flex-col gap-2 overflow-y-auto">
            {nextWeekEvents.slice(0, 4).map((ev) => (
              <div key={ev.id} className="space-y-0.5">
                <div
                  className="text-[10.5px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {new Date(ev.date_start + 'T12:00:00').toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric'
                  })}
                </div>
                {renderEventCard(ev, true)}
              </div>
            ))}
            {nextWeekEvents.length === 0 && (
              <div
                className="flex-1 flex items-center justify-center text-[12px]"
                style={{ color: 'var(--ink-muted)' }}
              >
                Clear schedule ahead
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ==================== SCHEDULE VIEW (24h Hourly Timeline + Live Red Time Line) ====================
  const renderScheduleView = () => {
    const startDate = focusDate;
    const days = Array.from({ length: 5 }, (_, i) => addDays(startDate, i));
    const hourHeight = SCHEDULE_HOUR_HEIGHT;
    const startHour = 0;
    const hasTodayInWindow = days.some((d) => toDateStr(d) === todayStr);
    const nowTop = ((nowMinutes - startHour * 60) / 60) * hourHeight;

    return (
      <div
        className="flex-1 flex flex-col overflow-hidden transition-colors duration-300"
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        {/* Sticky Day + Optional Dinner Header */}
        <div
          className="grid grid-cols-[58px_repeat(5,1fr)] border-b shrink-0"
          style={{
            backgroundColor: 'var(--canvas-bg)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="border-r" style={{ borderColor: 'var(--border-color)' }} />
          {days.map((d) => {
            const dStr = toDateStr(d);
            const isToday = dStr === todayStr;
            const dinner = dinnerForDate(dStr);
            return (
              <div
                key={dStr}
                className="px-2.5 py-2 border-r last:border-r-0"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <div className="flex items-center justify-center gap-1.5">
                  <span
                    className="font-editorial text-[19px]"
                    style={{ color: 'var(--ink-primary)' }}
                  >
                    {d.toLocaleDateString('en-US', { weekday: 'short' })}
                  </span>
                  {isToday ? (
                    <span
                      className="w-6 h-6 rounded-full text-white text-[13px] font-semibold flex items-center justify-center"
                      style={{ backgroundColor: 'var(--today-coral)' }}
                    >
                      {d.getDate()}
                    </span>
                  ) : (
                    <span
                      className="font-editorial text-[19px]"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {d.getDate()}
                    </span>
                  )}
                </div>
                {/* Dinner Banner Pill (only when Meals tab is enabled) */}
                {mealsEnabled &&
                  (dinner ? (
                    <div
                      className="mt-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold truncate flex items-center gap-1.5"
                      style={{
                        backgroundColor: 'var(--dinner-bg)',
                        color: 'var(--dinner-text)'
                      }}
                    >
                      <span>{dinner.emoji || '🍽️'}</span>
                      <span className="truncate">{dinner.title}</span>
                    </div>
                  ) : (
                    <div className="mt-1.5 h-[24px]" />
                  ))}
              </div>
            );
          })}
        </div>

        {/* Scrollable Hourly Grid */}
        <div
          ref={scheduleScrollRef}
          onWheel={() => {
            scheduleManualUntilRef.current = Date.now() + 45000;
          }}
          onTouchStart={() => {
            scheduleManualUntilRef.current = Date.now() + 45000;
          }}
          className="flex-1 overflow-y-auto pt-3 pb-10"
        >
          <div
            className="grid grid-cols-[58px_repeat(5,1fr)] relative"
            style={{ height: `${HOURS.length * hourHeight}px` }}
          >
            {/* Time Labels + Live Red Current-Time Pill */}
            <div className="border-r relative" style={{ borderColor: 'var(--border-color)' }}>
              {HOURS.map((hr, idx) => (
                <div
                  key={hr}
                  className="absolute right-2 text-[11px] font-medium -translate-y-2"
                  style={{ top: `${idx * hourHeight}px`, color: 'var(--ink-muted)' }}
                >
                  {hr === 0 ? '12 am' : hr === 12 ? '12 pm' : hr > 12 ? `${hr - 12} pm` : `${hr} am`}
                </div>
              ))}

              {hasTodayInWindow && (
                <div
                  className="absolute right-1 -translate-y-1/2 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9.5px] font-bold tabular-nums shadow-sm z-30 pointer-events-none"
                  style={{ top: `${nowTop}px` }}
                >
                  {formatClock(now, settings.timeFormat).replace(/\s?[AP]M/i, '')}
                </div>
              )}
            </div>

            {/* Day Columns */}
            {days.map((d) => {
              const dStr = toDateStr(d);
              const isToday = dStr === todayStr;
              const dayEvs = eventsForDate(dStr).filter((e) => !e.all_day && e.time_start);

              const laidOut = dayEvs.map((ev) => {
                const startM = Math.max(startHour * 60, timeToMinutes(ev.time_start));
                const rawEnd = ev.time_end ? timeToMinutes(ev.time_end) : startM + 60;
                const endM = Math.max(startM + 30, rawEnd);
                return { ev, startM, endM, col: 0, cols: 1 };
              });

              for (let i = 0; i < laidOut.length; i++) {
                const overlapping = laidOut.filter(
                  (o) => o.startM < laidOut[i].endM && o.endM > laidOut[i].startM
                );
                if (overlapping.length > 1) {
                  overlapping.forEach((o, idx) => {
                    o.col = idx;
                    o.cols = overlapping.length;
                  });
                }
              }

              return (
                <div
                  key={dStr}
                  className="relative border-r last:border-r-0"
                  style={{ borderColor: 'var(--border-color)' }}
                  onDoubleClick={() => openNewEvent(dStr)}
                >
                  {HOURS.map((hr, idx) => (
                    <div
                      key={hr}
                      onClick={() =>
                        openNewEvent(
                          dStr,
                          `${String(hr).padStart(2, '0')}:00`,
                          `${String(Math.min(23, hr + 1)).padStart(2, '0')}:00`
                        )
                      }
                      className="border-b hover:bg-sky-500/5 transition-colors cursor-pointer"
                      style={{
                        height: `${hourHeight}px`,
                        top: `${idx * hourHeight}px`,
                        borderColor: 'var(--border-color)'
                      }}
                    />
                  ))}

                  {laidOut.map(({ ev, startM, endM, col, cols }) => {
                    const top = ((startM - startHour * 60) / 60) * hourHeight + 2;
                    const height = Math.max(36, ((endM - startM) / 60) * hourHeight - 4);
                    // 3 clean layout tiers so badges are NEVER cut off at the bottom:
                    // < 52px (30-min): single horizontal row (title + inline badges)
                    // 52..92px (1-hr): horizontal split (title+time on left, badges cleanly aligned bottom-right)
                    // > 92px (1.5hr+): vertical stack with generous padding
                    const isTiny = height < 52;
                    const isMedium = height >= 52 && height < 92;
                    const widthPct = 100 / cols;
                    const leftPct = col * widthPct;
                    const style = getEventStyle(ev);
                    const passed = isEventPassed(ev, dStr);
                    const assigned = ev.member_ids
                      .map((id) => membersById.get(id))
                      .filter((m): m is Member => Boolean(m));

                    return (
                      <button
                        key={ev.id}
                        data-passed={passed ? 'true' : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingEvent({ ...ev });
                        }}
                        title={ev.calendar_name ? `${ev.title} (${ev.calendar_name})` : ev.title}
                        className={`absolute rounded-[12px] text-left shadow-[0_1px_3px_rgba(15,23,42,0.08)] hover:brightness-[0.97] transition-all overflow-hidden cursor-pointer flex ${
                          isTiny
                            ? 'px-2.5 py-1 items-center justify-between gap-1.5'
                            : isMedium
                            ? 'px-2.5 py-1.5 items-stretch justify-between gap-2'
                            : 'p-2.5 flex-col justify-between'
                        } ${passed ? 'opacity-45 saturate-[0.75] hover:opacity-95' : ''}`}
                        style={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left: `calc(${leftPct}% + 4px)`,
                          width: `calc(${widthPct}% - 8px)`,
                          background: style.bg
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={`font-semibold leading-tight ${
                              isTiny || isMedium ? 'text-[12.5px] truncate' : 'text-[13px] line-clamp-2'
                            }`}
                            style={{ color: style.ink }}
                          >
                            {ev.title}
                          </div>
                          {!isTiny && (
                            <div
                              className="text-[11px] mt-0.5 font-medium truncate"
                              style={{ color: style.subInk }}
                            >
                              {formatTimeRange(
                                ev.time_start,
                                ev.time_end,
                                false,
                                settings.timeFormat
                              )}
                            </div>
                          )}
                        </div>
                        {assigned.length > 0 && (
                          <div
                            className={`flex gap-1 shrink-0 ${
                              isTiny
                                ? 'items-center'
                                : isMedium
                                ? 'items-end pb-0.5'
                                : 'justify-end items-center'
                            }`}
                          >
                            {assigned.map((m) => (
                              <span
                                key={m.id}
                                title={m.name}
                                className="w-[19px] h-[19px] rounded-full text-[9.5px] font-bold text-white flex items-center justify-center shadow-[0_1px_2px_rgba(0,0,0,0.16)]"
                                style={{
                                  backgroundColor: getSwatch(m.color_key, activeTheme).badge
                                }}
                              >
                                {m.initial}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}

                  {/* Live Red Current-Time Line across Today's Column */}
                  {isToday && (
                    <div
                      data-current-time-line="true"
                      className="absolute inset-x-0 flex items-center pointer-events-none z-30 -translate-y-1/2"
                      style={{ top: `${nowTop}px` }}
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-rose-500/35 -ml-[5px] shrink-0" />
                      <div className="h-[2px] flex-1 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.55)]" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  // ==================== DAY VIEW ====================
  const renderDayView = () => {
    const dStr = toDateStr(focusDate);
    const dayEvs = eventsForDate(dStr);
    const dayMeals = meals.filter((m) => m.meal_date === dStr);

    return (
      <div
        className={`flex-1 grid grid-cols-1 ${
          mealsEnabled ? 'lg:grid-cols-[1fr_320px]' : ''
        } overflow-hidden`}
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        <div
          className={`p-5 overflow-y-auto ${mealsEnabled ? 'border-r' : ''}`}
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-editorial text-[28px]" style={{ color: 'var(--ink-primary)' }}>
                {focusDate.toLocaleDateString('en-US', {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric'
                })}
              </h2>
              <p className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>
                {dayEvs.length} {dayEvs.length === 1 ? 'event' : 'events'} scheduled
              </p>
            </div>
            <button
              onClick={() => openNewEvent(dStr)}
              className="px-4 py-2 rounded-full text-white text-[13px] font-semibold flex items-center gap-1.5 shadow-sm hover:opacity-95 cursor-pointer"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              <Plus className="w-4 h-4" />
              Add Event
            </button>
          </div>
          <div className="space-y-3 max-w-2xl">
            {dayEvs.map((ev) => (
              <div key={ev.id}>{renderEventCard(ev, false, isEventPassed(ev, dStr))}</div>
            ))}
            {dayEvs.length === 0 && (
              <div
                className="rounded-2xl border border-dashed p-10 text-center"
                style={{ borderColor: 'var(--border-color)', color: 'var(--ink-muted)' }}
              >
                Nothing on the calendar for this day yet.
              </div>
            )}
          </div>
        </div>

        {/* Today's Meals Summary Sidebar (only when Meals tab is enabled) */}
        {mealsEnabled && (
          <div className="p-5 overflow-y-auto" style={{ backgroundColor: 'var(--surface-subtle)' }}>
            <h3 className="font-editorial text-[20px] mb-3" style={{ color: 'var(--ink-primary)' }}>
              Today&apos;s Meals
            </h3>
            <div className="space-y-2.5">
              {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((slot) => {
                const meal = dayMeals.find((m) => m.meal_type === slot);
                return (
                  <div
                    key={slot}
                    className="rounded-xl p-3 border shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    <div
                      className="text-[11px] uppercase tracking-wider font-semibold"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {slot}
                    </div>
                    {meal ? (
                      <div
                        className="mt-1 text-[14px] font-semibold flex items-center gap-2"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        <span>{meal.emoji}</span>
                        <span>{meal.title}</span>
                      </div>
                    ) : (
                      <div className="mt-1 text-[13px] italic" style={{ color: 'var(--ink-muted)' }}>
                        Not planned
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==================== MONTH VIEW ====================
  const renderMonthView = () => {
    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const currentMonth = focusDate.getMonth();

    return (
      <div
        className="flex-1 flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        <div
          className="grid grid-cols-7 border-b"
          style={{ borderColor: 'var(--border-color)' }}
        >
          {weekdayNames.map((w) => (
            <div
              key={w}
              className="py-2 text-center text-[12px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ink-muted)' }}
            >
              {w}
            </div>
          ))}
        </div>
        <div className="flex-1 grid grid-cols-7 grid-rows-6 overflow-hidden">
          {monthGridDays.map((d) => {
            const dStr = toDateStr(d);
            const inMonth = d.getMonth() === currentMonth;
            const isToday = dStr === todayStr;
            const dayEvs = eventsForDate(dStr);
            return (
              <div
                key={dStr}
                onClick={() => openNewEvent(dStr)}
                className="border-b border-r p-1.5 flex flex-col overflow-hidden cursor-pointer hover:brightness-[0.98] transition-all"
                style={{
                  borderColor: 'var(--border-color)',
                  backgroundColor: inMonth ? 'var(--canvas-bg)' : 'var(--surface-subtle)'
                }}
              >
                <div className="flex justify-between items-center mb-1">
                  <span
                    className={`text-[12px] font-semibold w-6 h-6 rounded-full flex items-center justify-center ${
                      isToday ? 'text-white' : ''
                    }`}
                    style={
                      isToday
                        ? { backgroundColor: 'var(--today-coral)' }
                        : { color: inMonth ? 'var(--ink-primary)' : 'var(--ink-muted)' }
                    }
                  >
                    {d.getDate()}
                  </span>
                </div>
                <div className="space-y-1 overflow-y-auto">
                  {dayEvs.slice(0, 3).map((ev) => {
                    const st = getEventStyle(ev);
                    return (
                      <div
                        key={ev.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingEvent({ ...ev });
                        }}
                        title={ev.calendar_name ? `${ev.title} (${ev.calendar_name})` : ev.title}
                        className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold truncate"
                        style={{
                          background: st.bg,
                          color: st.ink
                        }}
                      >
                        {ev.title}
                      </div>
                    );
                  })}
                  {dayEvs.length > 3 && (
                    <div className="text-[10px] font-medium pl-1" style={{ color: 'var(--ink-muted)' }}>
                      +{dayEvs.length - 3} more
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative">
      {mode === 'week' && renderWeekView()}
      {mode === 'schedule' && renderScheduleView()}
      {mode === 'day' && renderDayView()}
      {mode === 'month' && renderMonthView()}

      {/* Floating Add Event FAB */}
      <button
        onClick={() => openNewEvent(todayStr)}
        title="Add Event"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* ==================== EVENT EDITOR MODAL ==================== */}
      {editingEvent && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setEditingEvent(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEvent}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px]" style={{ color: 'var(--ink-primary)' }}>
                {editingEvent.id ? 'Edit Event' : 'New Event'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Event Title
              </label>
              <input
                type="text"
                required
                autoFocus
                value={editingEvent.title || ''}
                onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                placeholder="Soccer Practice, Dinner w/ Grandma..."
                className="w-full px-3.5 py-2.5 rounded-xl focus:outline-none text-[14px] th-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Date</label>
                <input
                  type="date"
                  required
                  value={editingEvent.date_start || ''}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      date_start: e.target.value,
                      date_end: e.target.value
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-[13.5px] font-medium cursor-pointer th-ink">
                  <input
                    type="checkbox"
                    checked={Boolean(editingEvent.all_day)}
                    onChange={(e) => setEditingEvent({ ...editingEvent, all_day: e.target.checked })}
                    className="w-4 h-4 rounded accent-sky-600"
                  />
                  All day event
                </label>
              </div>
            </div>

            {!editingEvent.all_day && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center gap-1 text-[12px] font-semibold mb-1 th-ink-secondary">
                    <Clock className="w-3.5 h-3.5" /> Start
                  </label>
                  <input
                    type="time"
                    value={editingEvent.time_start || '09:00'}
                    onChange={(e) =>
                      setEditingEvent({ ...editingEvent, time_start: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1 text-[12px] font-semibold mb-1 th-ink-secondary">
                    <Clock className="w-3.5 h-3.5" /> End
                  </label>
                  <input
                    type="time"
                    value={editingEvent.time_end || '10:00'}
                    onChange={(e) => setEditingEvent({ ...editingEvent, time_end: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                  />
                </div>
              </div>
            )}

            {/* Calendar Assignment */}
            {calendars.length > 0 && (
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Calendar
                </label>
                <select
                  value={editingEvent.calendar_name || ''}
                  onChange={(e) => {
                    const selected = calendars.find((c) => c.name === e.target.value);
                    setEditingEvent({
                      ...editingEvent,
                      calendar_name: e.target.value,
                      calendar_color: selected?.color || ''
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                >
                  <option value="">None (use family member color)</option>
                  {calendars.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Family Member Assignment */}
            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Who&apos;s involved? (Multi-select creates diagonal color bands)
              </label>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const sw = getSwatch(m.color_key, activeTheme);
                  const active = (editingEvent.member_ids || []).includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        const prev = editingEvent.member_ids || [];
                        const next = active ? prev.filter((id) => id !== m.id) : [...prev, m.id];
                        setEditingEvent({ ...editingEvent, member_ids: next });
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold transition-all cursor-pointer ${
                        active ? 'ring-2 ring-sky-500/60' : 'opacity-45 hover:opacity-80'
                      }`}
                      style={{ backgroundColor: sw.card, color: sw.text }}
                    >
                      <span
                        className="w-4 h-4 rounded-full text-[9px] text-white flex items-center justify-center"
                        style={{ backgroundColor: sw.badge }}
                      >
                        {m.initial}
                      </span>
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1 text-[12px] font-semibold mb-1 th-ink-secondary">
                <MapPin className="w-3.5 h-3.5" /> Location (optional)
              </label>
              <input
                type="text"
                value={editingEvent.location || ''}
                onChange={(e) => setEditingEvent({ ...editingEvent, location: e.target.value })}
                placeholder="Park, School, Home..."
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Notes</label>
              <textarea
                rows={2}
                value={editingEvent.notes || ''}
                onChange={(e) => setEditingEvent({ ...editingEvent, notes: e.target.value })}
                placeholder="Bring cleats, water bottle..."
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {editingEvent.id ? (
                <button
                  type="button"
                  onClick={handleDeleteEvent}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  {saving ? 'Saving...' : 'Save Event'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MAGIC IMPORT MODAL ==================== */}
      {magicImportOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={onCloseMagicImport}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-3xl shadow-2xl w-full max-w-lg p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-sky-500" />
                <h2 className="font-editorial text-[24px] th-ink">Magic Import</h2>
              </div>
              <button
                onClick={onCloseMagicImport}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2 p-1 rounded-xl" style={{ backgroundColor: 'var(--control-bg)' }}>
              <button
                onClick={() => setMagicTab('text')}
                className="flex-1 py-1.5 rounded-lg text-[13px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: magicTab === 'text' ? 'var(--surface-bg)' : 'transparent',
                  color: 'var(--ink-primary)'
                }}
              >
                Quick Schedule Text
              </button>
              <button
                onClick={() => setMagicTab('ics')}
                className="flex-1 py-1.5 rounded-lg text-[13px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: magicTab === 'ics' ? 'var(--surface-bg)' : 'transparent',
                  color: 'var(--ink-primary)'
                }}
              >
                Import .ics File
              </button>
            </div>

            {magicTab === 'text' ? (
              <div className="space-y-3">
                <p className="text-[12.5px] th-ink-secondary">
                  Paste one event per line with days, times, and optional{' '}
                  <code className="px-1 rounded th-control">@Name</code> tags:
                </p>
                <textarea
                  rows={4}
                  value={magicText}
                  onChange={(e) => setMagicText(e.target.value)}
                  placeholder={`Soccer Practice Thu 4pm - 6pm @Alex @Brian\nDentist Appointment Fri 9:30am - 10:30am @Mom`}
                  className="w-full p-3 rounded-xl text-[13px] focus:outline-none th-input"
                />
                <button
                  onClick={handleParseMagic}
                  className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Parse Schedule
                </button>

                {magicPreview.length > 0 && (
                  <div
                    className="space-y-2 max-h-48 overflow-y-auto pt-2 border-t"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div className="text-[12px] font-semibold th-ink-secondary">
                      Ready to add ({magicPreview.length} events):
                    </div>
                    {magicPreview.map((ev, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between px-3 py-2 rounded-xl text-[12.5px]"
                        style={{
                          background: getEventBackground(ev.member_ids || [], membersById, activeTheme),
                          color: activeTheme.cardInk
                        }}
                      >
                        <div>
                          <span className="font-semibold">{ev.title}</span>
                          <span className="opacity-75 ml-2">
                            {ev.date_start} •{' '}
                            {formatTimeRange(
                              ev.time_start || '',
                              ev.time_end || '',
                              Boolean(ev.all_day),
                              settings.timeFormat
                            )}
                          </span>
                        </div>
                        <Check className="w-4 h-4 text-emerald-500" />
                      </div>
                    ))}
                    <button
                      onClick={handleCommitMagic}
                      className="w-full py-2.5 rounded-xl text-white text-[13.5px] font-semibold mt-2 cursor-pointer"
                      style={{ backgroundColor: 'var(--fab-blue)' }}
                    >
                      Add {magicPreview.length} Events to Calendar
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[12.5px] th-ink-secondary">
                  Import an <code className="px-1 rounded th-control">.ics</code> calendar file exported from Google, Apple, or Outlook.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const sw = getSwatch(m.color_key, activeTheme);
                    const active = icsMemberIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setIcsMemberIds((prev) =>
                            active ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                          active ? 'ring-2 ring-sky-500/60' : 'opacity-45'
                        }`}
                        style={{ backgroundColor: sw.card, color: sw.text }}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
                <label
                  className="flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-8 cursor-pointer hover:opacity-80 transition-opacity"
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  <Upload className="w-7 h-7 text-sky-500 mb-2" />
                  <span className="text-[13.5px] font-semibold th-ink">Choose an .ics file</span>
                  <input
                    type="file"
                    accept=".ics,text/calendar"
                    onChange={handleIcsFileUpload}
                    className="hidden"
                  />
                </label>
                {magicStatus && (
                  <div className="text-[13px] font-medium text-emerald-500 bg-emerald-500/10 px-3 py-2 rounded-xl">
                    {magicStatus}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
