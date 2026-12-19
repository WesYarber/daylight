import React, { useEffect, useState } from 'react';
import {
  Sun,
  CloudSun,
  Cloud,
  CloudRain,
  Snowflake,
  CloudLightning,
  Wind,
  Droplets,
  Sunrise,
  Sunset,
  AlertTriangle,
  RefreshCw,
  Radar
} from 'lucide-react';
import type { FullWeatherForecast, SettingsMap } from '../types';
import { api } from '../api';
import { formatDecimalHour, type ResolvedTheme } from '../theme';
import { ThemedRadarMap } from './ThemedRadarMap';

interface WeatherViewProps {
  settings: SettingsMap;
  activeTheme: ResolvedTheme;
}

const WxIcon: React.FC<{ icon: string; className?: string }> = ({ icon, className = 'w-6 h-6' }) => {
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

export const WeatherView: React.FC<WeatherViewProps> = ({ settings, activeTheme }) => {
  const [data, setData] = useState<FullWeatherForecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [radarPreset, setRadarPreset] = useState<'close' | 'local' | 'region' | 'us'>('local');
  const [radarPresetVersion, setRadarPresetVersion] = useState(0);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.fullWeather();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  if (loading && !data) {
    return (
      <div
        className="flex-1 flex items-center justify-center gap-2 th-ink-muted"
        style={{ backgroundColor: 'var(--canvas-bg)' }}
      >
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>Loading local forecast &amp; radar…</span>
      </div>
    );
  }

  if (!data) return null;

  const { current, hourly, daily, alerts } = data;
  const weekMin = Math.min(...daily.map((d) => d.low), current.low);
  const weekMax = Math.max(...daily.map((d) => d.high), current.high);
  const weekSpan = Math.max(1, weekMax - weekMin);

  const formatHourLabel = (iso: string, idx: number) => {
    if (idx === 0) return 'Now';
    const match = iso.match(/T(\d{2})/);
    if (!match) return iso;
    const hr = Number(match[1]);
    if (settings.timeFormat === '24h') return `${String(hr).padStart(2, '0')}:00`;
    const suf = hr >= 12 ? 'PM' : 'AM';
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${h12} ${suf}`;
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-5 space-y-5 transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {/* Active National Weather Service Alerts (only rendered when active!) */}
      {alerts.length > 0 && (
        <div className="space-y-2 max-w-6xl mx-auto">
          {alerts.map((al) => (
            <div
              key={al.id}
              className="rounded-2xl px-4 py-3 bg-amber-500/15 border border-amber-500/35 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-bold text-[14px] text-amber-500">{al.event}</div>
                <div className="text-[12.5px] th-ink mt-0.5">{al.headline}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[1.05fr_1.35fr] gap-5">
        {/* LEFT COLUMN: Hero Current + 7-Day Forecast */}
        <div className="space-y-5 min-w-0">
          {/* Hero Current Weather Card */}
          <div
            className="rounded-3xl border p-6 flex flex-col justify-between gap-5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[12px] font-semibold uppercase tracking-wider th-ink-muted">
                  {data.location || 'Local Weather'}
                </div>
                <div className="mt-1 flex items-center gap-4">
                  <span className="text-[58px] leading-none font-light tracking-tight tabular-nums th-ink">
                    {current.temp}°
                  </span>
                  <div>
                    <div className="font-editorial text-[24px] leading-tight th-ink">
                      {current.condition}
                    </div>
                    <div className="text-[13px] mt-0.5 th-ink-secondary">
                      Feels like {current.feelsLike}° • H: {current.high}° L: {current.low}°
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-end gap-2">
                <WxIcon icon={current.icon} className="w-12 h-12" />
                <button
                  onClick={load}
                  title="Refresh weather"
                  className="p-1.5 rounded-full th-control cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Detail Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div
                className="rounded-2xl px-3 py-2.5 border"
                style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
              >
                <div className="text-[11px] flex items-center gap-1 th-ink-muted">
                  <Wind className="w-3.5 h-3.5" /> Wind
                </div>
                <div className="text-[14px] font-bold mt-0.5 th-ink">
                  {current.windSpeed} {data.windUnit}
                </div>
              </div>

              <div
                className="rounded-2xl px-3 py-2.5 border"
                style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
              >
                <div className="text-[11px] flex items-center gap-1 th-ink-muted">
                  <Droplets className="w-3.5 h-3.5" /> Humidity
                </div>
                <div className="text-[14px] font-bold mt-0.5 th-ink">{current.humidity}%</div>
              </div>

              <div
                className="rounded-2xl px-3 py-2.5 border"
                style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
              >
                <div className="text-[11px] flex items-center gap-1 th-ink-muted">
                  <Sunrise className="w-3.5 h-3.5 text-amber-400" /> Sunrise
                </div>
                <div className="text-[14px] font-bold mt-0.5 tabular-nums th-ink">
                  {formatDecimalHour(current.sunriseHour, settings.timeFormat)}
                </div>
              </div>

              <div
                className="rounded-2xl px-3 py-2.5 border"
                style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
              >
                <div className="text-[11px] flex items-center gap-1 th-ink-muted">
                  <Sunset className="w-3.5 h-3.5 text-orange-400" /> Sunset
                </div>
                <div className="text-[14px] font-bold mt-0.5 tabular-nums th-ink">
                  {formatDecimalHour(current.sunsetHour, settings.timeFormat)}
                </div>
              </div>
            </div>
          </div>

          {/* 7-Day Forecast */}
          <div
            className="rounded-3xl border p-5 space-y-3"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-color)'
            }}
          >
            <h3 className="font-editorial text-[21px] th-ink">7-Day Forecast</h3>
            <div className="divide-y" style={{ borderColor: 'var(--border-color)' }}>
              {daily.map((d, idx) => {
                const dt = new Date(d.date + 'T12:00:00');
                const label =
                  idx === 0
                    ? 'Today'
                    : dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                const leftPct = ((d.low - weekMin) / weekSpan) * 100;
                const widthPct = Math.max(8, ((d.high - d.low) / weekSpan) * 100);
                return (
                  <div
                    key={d.date}
                    className="py-2.5 flex items-center gap-3"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <span className="w-24 text-[13.5px] font-semibold shrink-0 th-ink">{label}</span>
                    <div className="w-16 flex items-center gap-1.5 shrink-0">
                      <WxIcon icon={d.icon} className="w-5 h-5" />
                      {d.precipProb >= 15 && (
                        <span className="text-[11px] font-bold text-sky-500 tabular-nums">
                          {d.precipProb}%
                        </span>
                      )}
                    </div>
                    <span className="w-8 text-right text-[13px] tabular-nums th-ink-muted shrink-0">
                      {d.low}°
                    </span>
                    <div
                      className="flex-1 h-2 rounded-full relative overflow-hidden"
                      style={{
                        backgroundColor: activeTheme.isDark
                          ? 'rgba(255,255,255,0.08)'
                          : 'rgba(15,23,42,0.08)'
                      }}
                    >
                      <div
                        className="absolute inset-y-0 rounded-full"
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          background: 'linear-gradient(90deg, #38bdf8, #f59e0b)'
                        }}
                      />
                    </div>
                    <span className="w-8 text-[13px] font-bold tabular-nums th-ink shrink-0">
                      {d.high}°
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Theme-Adaptive HD Doppler Radar + Hourly Strip */}
        <div className="space-y-5 flex flex-col min-w-0">
          {/* Theme-Matched Interactive HD Doppler Radar */}
          <div
            className="rounded-3xl border overflow-hidden flex flex-col flex-1 min-h-[420px]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Radar className="w-4 h-4 text-sky-500 shrink-0" />
                <h3 className="font-editorial text-[19px] truncate th-ink">Live Doppler Radar</h3>
              </div>
              <div
                className="flex items-center p-0.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--control-bg)' }}
              >
                {(
                  [
                    { id: 'close', label: 'Close' },
                    { id: 'local', label: 'Local' },
                    { id: 'region', label: 'Region' },
                    { id: 'us', label: 'US' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setRadarPreset(opt.id);
                      setRadarPresetVersion((v) => v + 1);
                    }}
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors"
                    style={{
                      backgroundColor:
                        radarPreset === opt.id ? 'var(--surface-bg)' : 'transparent',
                      color:
                        radarPreset === opt.id ? 'var(--ink-primary)' : 'var(--ink-secondary)'
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-h-[360px] relative">
              <ThemedRadarMap
                lat={data.lat}
                lon={data.lon}
                locationLabel={data.location}
                activeTheme={activeTheme}
                timeFormat={settings.timeFormat}
                preset={radarPreset}
                presetVersion={radarPresetVersion}
                onPresetChange={setRadarPreset}
              />
            </div>
          </div>

          {/* Hourly Forecast Strip */}
          <div
            className="rounded-3xl border p-4 space-y-3 min-w-0"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-color)'
            }}
          >
            <h3 className="font-editorial text-[19px] th-ink">Next 18 Hours</h3>
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {hourly.map((h, i) => (
                <div
                  key={h.time}
                  className="w-[70px] shrink-0 rounded-2xl py-2.5 px-2 border flex flex-col items-center gap-1.5"
                  style={{
                    backgroundColor: 'var(--surface-bg)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <span className="text-[11px] font-semibold th-ink-muted">
                    {formatHourLabel(h.time, i)}
                  </span>
                  <WxIcon icon={h.icon} className="w-5 h-5" />
                  <span className="text-[14px] font-bold tabular-nums th-ink">{h.temp}°</span>
                  <span
                    className={`text-[10.5px] font-semibold tabular-nums ${
                      h.precipProb >= 20 ? 'text-sky-500' : 'opacity-40 th-ink-muted'
                    }`}
                  >
                    {h.precipProb}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
