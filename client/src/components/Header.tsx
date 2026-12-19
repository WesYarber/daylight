import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  Sun,
  Moon,
  Sunrise,
  Sunset,
  CloudSun,
  Cloud,
  CloudRain,
  Snowflake,
  CloudLightning,
  Sparkles,
  Check,
  Play,
  Pause,
  Radio,
  Plus,
  RotateCcw,
  Monitor
} from 'lucide-react';
import type {
  CalendarMode,
  DashboardWidgetType,
  Member,
  SettingsMap,
  TabId,
  WeatherInfo
} from '../types';
import { WIDGET_CATALOG } from '../utils/dashboardLayout';
import { formatClock, formatHeaderDate } from '../utils/date';
import { formatDecimalHour, getSwatch, type ResolvedTheme } from '../theme';

interface HeaderProps {
  activeTab: TabId;
  calendarMode: CalendarMode;
  onChangeCalendarMode: (mode: CalendarMode) => void;
  focusDate: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  members: Member[];
  selectedMemberIds: number[];
  onToggleFilterMember: (id: number) => void;
  onClearFilter: () => void;
  weather: WeatherInfo | null;
  settings: SettingsMap;
  activeTheme: ResolvedTheme;
  // Solar Simulator Controls
  solarHour: number;
  solarManual: boolean;
  solarPlaying: boolean;
  onChangeSolarHour: (hour: number) => void;
  onToggleSolarLive: () => void;
  onToggleSolarPlay: () => void;
  onOpenMagicImport: () => void;
  // Today Dashboard Customize Controls (lives inline in header so it wastes zero vertical space!)
  todayEditing: boolean;
  todayAvailableWidgets: DashboardWidgetType[];
  todayScope?: 'household' | 'device';
  todayDeviceName?: string;
  onToggleTodayScope?: () => void;
  onToggleTodayEditing: () => void;
  onAddTodayWidget: (id: DashboardWidgetType) => void;
  onResetTodayLayout: () => void;
}

const WeatherIcon: React.FC<{ icon?: string }> = ({ icon }) => {
  switch (icon) {
    case 'sun':
      return <Sun className="w-5 h-5 text-amber-400 fill-amber-300" />;
    case 'cloud':
      return <Cloud className="w-5 h-5 text-slate-400 fill-slate-300" />;
    case 'rain':
      return <CloudRain className="w-5 h-5 text-sky-500" />;
    case 'snow':
      return <Snowflake className="w-5 h-5 text-sky-400" />;
    case 'storm':
      return <CloudLightning className="w-5 h-5 text-amber-500" />;
    default:
      return <CloudSun className="w-5 h-5 text-amber-400" />;
  }
};

const CALENDAR_MODE_LABELS: Record<CalendarMode, string> = {
  week: 'Week',
  schedule: 'Schedule',
  day: 'Day',
  month: 'Month'
};

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  calendarMode,
  onChangeCalendarMode,
  focusDate,
  onPrev,
  onNext,
  onToday,
  members,
  selectedMemberIds,
  onToggleFilterMember,
  onClearFilter,
  weather,
  settings,
  activeTheme,
  solarHour,
  solarManual,
  solarPlaying,
  onChangeSolarHour,
  onToggleSolarLive,
  onToggleSolarPlay,
  onOpenMagicImport,
  todayEditing,
  todayAvailableWidgets,
  todayScope = 'household',
  todayDeviceName,
  onToggleTodayScope,
  onToggleTodayEditing,
  onAddTodayWidget,
  onResetTodayLayout
}) => {
  const [now, setNow] = useState(() => new Date());
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [addWidgetMenuOpen, setAddWidgetMenuOpen] = useState(false);
  const modeRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const addWidgetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (modeRef.current && !modeRef.current.contains(e.target as Node)) setModeMenuOpen(false);
      if (filterRef.current && !filterRef.current.contains(e.target as Node))
        setFilterMenuOpen(false);
      if (addWidgetRef.current && !addWidgetRef.current.contains(e.target as Node))
        setAddWidgetMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const showDateNav = activeTab === 'calendar' || activeTab === 'tasks' || activeTab === 'meals';
  const showMemberFilter = activeTab === 'calendar' || activeTab === 'tasks';
  const showProgressStrip = activeTab === 'calendar';
  const isSolar = settings.theme === 'solar-circadian' && settings.showSolarTester === 'true';
  const sunriseHour = weather?.sunriseHour ?? 6.75;
  const sunsetHour = weather?.sunsetHour ?? 18.25;

  const renderSolarPhaseIcon = () => {
    if (solarHour < sunriseHour - 0.6 || solarHour > sunsetHour + 1.0) {
      return <Moon className="w-4 h-4 text-indigo-300" />;
    }
    if (solarHour <= sunriseHour + 1.2) {
      return <Sunrise className="w-4 h-4 text-amber-500" />;
    }
    if (solarHour >= sunsetHour - 1.0) {
      return <Sunset className="w-4 h-4 text-orange-500" />;
    }
    return <Sun className="w-4 h-4 text-amber-400 fill-amber-300" />;
  };

  // Build dynamic sky gradient for the 24h solar slider aligned to today's actual sunrise/sunset
  const srPct = Math.round((sunriseHour / 24) * 100);
  const ssPct = Math.round((sunsetHour / 24) * 100);
  const solarTrackGradient = `linear-gradient(90deg,
    #0f172a 0%,
    #1e1b4b ${Math.max(4, srPct - 6)}%,
    #f4a261 ${srPct}%,
    #7dd3fc ${Math.min(50, srPct + 8)}%,
    #38bdf8 50%,
    #7dd3fc ${Math.max(50, ssPct - 8)}%,
    #fb923c ${ssPct}%,
    #312e81 ${Math.min(96, ssPct + 6)}%,
    #0f172a 100%)`;

  return (
    <header
      className="pwa-header-safe shrink-0 pl-5 pb-2.5 border-b transition-colors duration-300"
      style={{
        backgroundColor: 'var(--canvas-bg)',
        borderColor: 'var(--border-color)'
      }}
    >
      {/* Top Row: Household Name + Date + Live Clock + Weather | Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3.5 flex-wrap">
          {settings.householdName?.trim() && (
            <h1
              className="font-editorial text-[26px] leading-none font-normal tracking-[-0.015em]"
              style={{ color: 'var(--ink-primary)' }}
            >
              {settings.householdName}
            </h1>
          )}
          <span
            className="font-editorial text-[20px] leading-none font-normal"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {formatHeaderDate(now)}
          </span>
          <span
            className="text-[17px] font-medium tabular-nums"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {formatClock(now, settings.timeFormat)}
          </span>
          {weather && (
            <div
              className="flex items-center gap-1.5 text-[17px] font-medium"
              style={{ color: 'var(--ink-secondary)' }}
              title={`${weather.location || 'Local'} • ${weather.condition} (H: ${weather.high}° L: ${weather.low}°)`}
            >
              <WeatherIcon icon={weather.icon} />
              <span>{weather.temp}°</span>
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Today Dashboard Customize Controls — only visible while actively customizing from Settings */}
          {activeTab === 'today' && todayEditing && (
            <>
              {onToggleTodayScope && todayDeviceName && (
                <button
                  type="button"
                  onClick={onToggleTodayScope}
                  title="Switch between Shared Household layout and this display's custom layout"
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    todayScope === 'device' ? 'text-white' : 'th-control'
                  }`}
                  style={todayScope === 'device' ? { backgroundColor: '#6366f1' } : undefined}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>{todayScope === 'device' ? `${todayDeviceName} only` : 'Shared'}</span>
                </button>
              )}
              <div className="relative" ref={addWidgetRef}>
                <button
                  type="button"
                  disabled={todayAvailableWidgets.length === 0}
                  onClick={() => setAddWidgetMenuOpen((v) => !v)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-white text-[13px] font-semibold cursor-pointer disabled:opacity-40"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add Widget</span>
                </button>
                {addWidgetMenuOpen && todayAvailableWidgets.length > 0 && (
                  <div
                    className="absolute right-0 mt-1.5 w-64 rounded-2xl shadow-2xl border p-2 z-50 animate-fadeIn"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    {WIDGET_CATALOG.filter((c) => todayAvailableWidgets.includes(c.id)).map(
                      (item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onAddTodayWidget(item.id);
                            setAddWidgetMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-black/5 cursor-pointer"
                        >
                          <div className="text-[13px] font-semibold th-ink">{item.label}</div>
                          <div className="text-[11px] th-ink-muted">{item.desc}</div>
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onResetTodayLayout}
                title="Reset Today dashboard layout to default"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer th-control"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleTodayEditing();
                  setAddWidgetMenuOpen(false);
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer bg-emerald-500 text-white hover:bg-emerald-600"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Done</span>
              </button>
            </>
          )}

          {activeTab === 'calendar' && (
            <>
              {/* Magic Import Pill */}
              <button
                onClick={onOpenMagicImport}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer th-control"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                <span>Magic Import</span>
              </button>

              {/* Calendar Mode Dropdown */}
              <div className="relative" ref={modeRef}>
                <button
                  onClick={() => setModeMenuOpen((v) => !v)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer th-control"
                >
                  <span>{CALENDAR_MODE_LABELS[calendarMode]}</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                </button>
                {modeMenuOpen && (
                  <div
                    className="absolute right-0 mt-1.5 w-36 rounded-2xl shadow-xl border py-1.5 z-40"
                    style={{
                      backgroundColor: 'var(--surface-bg)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    {(['week', 'schedule', 'day', 'month'] as CalendarMode[]).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => {
                          onChangeCalendarMode(mode);
                          setModeMenuOpen(false);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[13px] flex items-center justify-between hover:opacity-80 cursor-pointer"
                        style={{
                          color: calendarMode === mode ? 'var(--fab-blue)' : 'var(--ink-primary)',
                          fontWeight: calendarMode === mode ? 600 : 500
                        }}
                      >
                        <span>{CALENDAR_MODE_LABELS[mode]}</span>
                        {calendarMode === mode && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Member Filter */}
          {showMemberFilter && (
            <div className="relative" ref={filterRef}>
              <button
                onClick={() => setFilterMenuOpen((v) => !v)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                  selectedMemberIds.length > 0 ? 'ring-2 ring-sky-500/40' : ''
                } th-control`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>
                  Filter{selectedMemberIds.length > 0 ? ` (${selectedMemberIds.length})` : ''}
                </span>
              </button>
              {filterMenuOpen && (
                <div
                  className="absolute right-0 mt-1.5 w-52 rounded-2xl shadow-xl border p-2 z-40"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div className="flex items-center justify-between px-2 py-1 mb-1">
                    <span
                      className="text-[11px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      Family Members
                    </span>
                    {selectedMemberIds.length > 0 && (
                      <button
                        onClick={onClearFilter}
                        className="text-[11px] text-sky-500 hover:underline cursor-pointer"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                  {members.map((m) => {
                    const sw = getSwatch(m.color_key, activeTheme);
                    const checked = selectedMemberIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        onClick={() => onToggleFilterMember(m.id)}
                        className="w-full flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-black/5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-5 h-5 rounded-full text-[10px] font-bold text-white flex items-center justify-center"
                            style={{ backgroundColor: sw.badge }}
                          >
                            {m.initial}
                          </span>
                          <span className="text-[13px]" style={{ color: 'var(--ink-primary)' }}>
                            {m.name}
                          </span>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-md border flex items-center justify-center ${
                            checked ? 'bg-sky-600 border-sky-600 text-white' : 'border-slate-400/50'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Date Navigation (< Today >) */}
          {showDateNav && (
            <div className="flex items-center gap-1">
              <button
                onClick={onPrev}
                title="Previous"
                className="w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer th-control"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={onToday}
                className="px-3.5 h-8 rounded-full text-[13px] font-medium transition-colors cursor-pointer th-control"
              >
                Today
              </button>
              <button
                onClick={onNext}
                title="Next"
                className="w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer th-control"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ==================== INTERACTIVE SOLAR RHYTHM TEST SLIDER ==================== */}
      {isSolar && (
        <div
          className="mt-2.5 px-3.5 py-2 rounded-2xl border flex flex-wrap items-center gap-3 transition-colors duration-300"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border-color)'
          }}
        >
          <div className="flex items-center gap-2 min-w-[165px]">
            {renderSolarPhaseIcon()}
            <div className="leading-tight">
              <div
                className="text-[12px] font-bold flex items-center gap-1.5"
                style={{ color: 'var(--ink-primary)' }}
              >
                <span>{activeTheme.solarPhase || 'Solar Rhythm'}</span>
                <span
                  className="text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md"
                  style={{
                    backgroundColor: 'var(--control-bg)',
                    color: 'var(--ink-secondary)'
                  }}
                >
                  {formatDecimalHour(solarHour, settings.timeFormat)}
                </span>
              </div>
              <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                Sunrise {formatDecimalHour(sunriseHour, settings.timeFormat)} • Sunset{' '}
                {formatDecimalHour(sunsetHour, settings.timeFormat)}
              </div>
            </div>
          </div>

          {/* 24-Hour Sun Position Scrub Slider */}
          <div className="flex-1 min-w-[200px] relative flex flex-col justify-center">
            <input
              type="range"
              aria-label="Solar time of day simulator"
              min={0}
              max={23.95}
              step={0.05}
              value={solarHour}
              onChange={(e) => onChangeSolarHour(parseFloat(e.target.value))}
              className="w-full solar-slider"
              style={{ background: solarTrackGradient }}
            />
            <div
              className="flex justify-between text-[9.5px] font-medium mt-0.5 px-0.5 select-none"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span>12 AM</span>
              <span>6 AM</span>
              <span>12 PM</span>
              <span>6 PM</span>
              <span>12 AM</span>
            </div>
          </div>

          {/* Timelapse Play + Live Sun Snap Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleSolarPlay}
              title={solarPlaying ? 'Pause 24h cycle' : 'Preview 24h sunrise-sunset cycle'}
              className="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer th-control"
            >
              {solarPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{solarPlaying ? 'Pause' : 'Preview Day'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleSolarLive}
              title="Sync to real current time of day"
              className={`px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                !solarManual
                  ? 'bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30'
                  : 'th-control'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{!solarManual ? 'Live Sun' : 'Reset Live'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Family Task Progress Strip */}
      {showProgressStrip && members.length > 0 && (
        <div className="mt-2.5 flex items-center gap-2.5 overflow-x-auto pb-0.5">
          {members.map((m) => {
            const sw = getSwatch(m.color_key, activeTheme);
            const total = m.tasks_total ?? 0;
            const done = m.tasks_completed ?? 0;
            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
            const isFiltered =
              selectedMemberIds.length > 0 && !selectedMemberIds.includes(m.id);
            const isActiveFilter = selectedMemberIds.includes(m.id);

            return (
              <button
                key={m.id}
                onClick={() => onToggleFilterMember(m.id)}
                title={`Filter by ${m.name} (${done}/${total} tasks done today)`}
                className={`relative flex-1 min-w-[128px] h-[28px] rounded-full overflow-hidden flex items-center px-1.5 gap-2 transition-all cursor-pointer ${
                  isFiltered ? 'opacity-40' : 'opacity-100'
                } ${isActiveFilter ? 'ring-2 ring-sky-500/60' : ''}`}
                style={{ backgroundColor: sw.pillBg }}
              >
                {/* Progress Fill Bar */}
                <span
                  className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, backgroundColor: sw.progressFill }}
                />
                {/* Foreground Content */}
                <span
                  className="relative z-10 w-[20px] h-[20px] rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: sw.badge }}
                >
                  {m.initial}
                </span>
                <span
                  className="relative z-10 text-[12px] font-semibold truncate"
                  style={{ color: sw.text }}
                >
                  {m.name}
                </span>
                <span
                  className="relative z-10 text-[11px] font-medium ml-auto pr-1.5 tabular-nums"
                  style={{ color: sw.subtext }}
                >
                  {done}/{total}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Subtle indicator when browsing a different month */}
      {showDateNav && activeTab === 'calendar' && calendarMode === 'month' && (
        <div className="mt-1 text-[12px] font-medium" style={{ color: 'var(--ink-muted)' }}>
          {focusDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </div>
      )}
    </header>
  );
};
