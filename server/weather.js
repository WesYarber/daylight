/**
 * Weather + Solar + 7-Day/Hourly Forecast + Live NWS Alerts fetcher.
 * Uses Open-Meteo + US National Weather Service (both free, open, no API keys).
 */

let weatherCache = { key: '', fetchedAt: 0, data: null };
let fullCache = { key: '', fetchedAt: 0, data: null };

function wmoToCondition(code) {
  if (code === 0) return { label: 'Clear', icon: 'sun' };
  if (code <= 2) return { label: 'Partly Cloudy', icon: 'partly-cloudy' };
  if (code === 3) return { label: 'Overcast', icon: 'cloud' };
  if (code <= 48) return { label: 'Foggy', icon: 'cloud' };
  if (code <= 57) return { label: 'Drizzle', icon: 'rain' };
  if (code <= 67) return { label: 'Rain', icon: 'rain' };
  if (code <= 77) return { label: 'Snow', icon: 'snow' };
  if (code <= 82) return { label: 'Showers', icon: 'rain' };
  if (code >= 95) return { label: 'Thunderstorm', icon: 'storm' };
  return { label: 'Partly Cloudy', icon: 'partly-cloudy' };
}

function isoTimeToDecimalHour(isoStr, fallback) {
  if (!isoStr || typeof isoStr !== 'string') return fallback;
  const match = isoStr.match(/T(\d{2}):(\d{2})/);
  if (!match) return fallback;
  return Number(match[1]) + Number(match[2]) / 60;
}

export async function geocodeLocation(query) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json();
    const first = json.results?.[0];
    if (!first) return null;
    const label = [first.name, first.admin1].filter(Boolean).join(', ');
    return {
      location: label,
      lat: String(first.latitude),
      lon: String(first.longitude)
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getWeather(lat, lon, unit = 'F', locationName = '') {
  const cacheKey = `${lat},${lon},${unit}`;
  const now = Date.now();
  if (weatherCache.key === cacheKey && now - weatherCache.fetchedAt < 20 * 60 * 1000 && weatherCache.data) {
    return { ...weatherCache.data, location: locationName };
  }

  const tempUnit = unit === 'C' ? 'celsius' : 'fahrenheit';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&temperature_unit=${tempUnit}&timezone=auto&forecast_days=1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error('Weather API failed');
    const json = await res.json();
    const temp = Math.round(json.current?.temperature_2m ?? 72);
    const code = json.current?.weather_code ?? 1;
    const cond = wmoToCondition(code);
    const sunriseIso = json.daily?.sunrise?.[0] || '';
    const sunsetIso = json.daily?.sunset?.[0] || '';
    const data = {
      temp,
      high: Math.round(json.daily?.temperature_2m_max?.[0] ?? temp + 6),
      low: Math.round(json.daily?.temperature_2m_min?.[0] ?? temp - 8),
      unit,
      condition: cond.label,
      icon: cond.icon,
      location: locationName,
      sunrise: sunriseIso,
      sunset: sunsetIso,
      sunriseHour: isoTimeToDecimalHour(sunriseIso, 6.75),
      sunsetHour: isoTimeToDecimalHour(sunsetIso, 18.25),
      live: true
    };
    weatherCache = { key: cacheKey, fetchedAt: now, data };
    return data;
  } catch {
    return {
      temp: unit === 'C' ? 22 : 74,
      high: unit === 'C' ? 25 : 79,
      low: unit === 'C' ? 17 : 63,
      unit,
      condition: 'Partly Cloudy',
      icon: 'partly-cloudy',
      location: locationName,
      sunrise: '',
      sunset: '',
      sunriseHour: 6.75,
      sunsetHour: 18.25,
      live: false
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNwsAlerts(lat, lon) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://api.weather.gov/alerts/active?point=${encodeURIComponent(lat)},${encodeURIComponent(lon)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Daylight/1.0 (local-home-display)',
          Accept: 'application/geo+json'
        }
      }
    );
    if (!res.ok) return [];
    const json = await res.json();
    return (json.features || []).slice(0, 4).map((f) => ({
      id: f.id || f.properties?.id || String(Math.random()),
      event: f.properties?.event || 'Weather Alert',
      severity: f.properties?.severity || 'Moderate',
      headline: f.properties?.headline || f.properties?.event || '',
      description: (f.properties?.description || '').slice(0, 400),
      expires: f.properties?.expires || ''
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNwsMeta(lat, lon) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://api.weather.gov/points/${encodeURIComponent(lat)},${encodeURIComponent(lon)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Daylight/1.0 (local-home-display)',
          Accept: 'application/geo+json'
        }
      }
    );
    if (!res.ok) return { radarStation: 'KEWX' };
    const json = await res.json();
    return { radarStation: json.properties?.radarStation || 'KEWX' };
  } catch {
    return { radarStation: 'KEWX' };
  } finally {
    clearTimeout(timer);
  }
}

export async function getFullForecast(lat, lon, unit = 'F', locationName = '') {
  const cacheKey = `${lat},${lon},${unit}`;
  const now = Date.now();
  if (fullCache.key === cacheKey && now - fullCache.fetchedAt < 15 * 60 * 1000 && fullCache.data) {
    return { ...fullCache.data, location: locationName };
  }

  const tempUnit = unit === 'C' ? 'celsius' : 'fahrenheit';
  const windUnit = unit === 'C' ? 'kmh' : 'mph';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}&timezone=auto&forecast_days=7`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const [res, alerts, nwsMeta] = await Promise.all([
      fetch(url, { signal: controller.signal }),
      fetchNwsAlerts(lat, lon),
      fetchNwsMeta(lat, lon)
    ]);
    if (!res.ok) throw new Error('Full forecast fetch failed');
    const json = await res.json();

    const curCode = json.current?.weather_code ?? 0;
    const curCond = wmoToCondition(curCode);

    // Match Open-Meteo's local current time (not UTC!)
    const curLocalTime = json.current?.time ? String(json.current.time).slice(0, 13) : '';
    const dNow = new Date();
    const fallbackLocal = `${dNow.getFullYear()}-${String(dNow.getMonth() + 1).padStart(2, '0')}-${String(dNow.getDate()).padStart(2, '0')}T${String(dNow.getHours()).padStart(2, '0')}`;
    const nowHourLocal = curLocalTime || fallbackLocal;

    const hTimes = json.hourly?.time || [];
    let startIdx = hTimes.findIndex((t) => t >= nowHourLocal);
    if (startIdx < 0) startIdx = 0;

    const hourly = [];
    for (let i = startIdx; i < Math.min(hTimes.length, startIdx + 18); i++) {
      const cond = wmoToCondition(json.hourly?.weather_code?.[i] ?? 0);
      hourly.push({
        time: hTimes[i],
        temp: Math.round(json.hourly?.temperature_2m?.[i] ?? 0),
        precipProb: Math.round(json.hourly?.precipitation_probability?.[i] ?? 0),
        condition: cond.label,
        icon: cond.icon
      });
    }

    const dTimes = json.daily?.time || [];
    const daily = dTimes.map((date, idx) => {
      const cond = wmoToCondition(json.daily?.weather_code?.[idx] ?? 0);
      return {
        date,
        high: Math.round(json.daily?.temperature_2m_max?.[idx] ?? 0),
        low: Math.round(json.daily?.temperature_2m_min?.[idx] ?? 0),
        precipProb: Math.round(json.daily?.precipitation_probability_max?.[idx] ?? 0),
        uvMax: Math.round(json.daily?.uv_index_max?.[idx] ?? 0),
        sunrise: json.daily?.sunrise?.[idx] || '',
        sunset: json.daily?.sunset?.[idx] || '',
        condition: cond.label,
        icon: cond.icon
      };
    });

    const data = {
      location: locationName,
      lat: Number(lat),
      lon: Number(lon),
      radarStation: nwsMeta.radarStation || 'KEWX',
      unit,
      windUnit,
      current: {
        temp: Math.round(json.current?.temperature_2m ?? 0),
        feelsLike: Math.round(json.current?.apparent_temperature ?? 0),
        humidity: Math.round(json.current?.relative_humidity_2m ?? 0),
        windSpeed: Math.round(json.current?.wind_speed_10m ?? 0),
        condition: curCond.label,
        icon: curCond.icon,
        high: daily[0]?.high ?? 0,
        low: daily[0]?.low ?? 0,
        uvMax: daily[0]?.uvMax ?? 0,
        sunriseHour: isoTimeToDecimalHour(daily[0]?.sunrise, 6.75),
        sunsetHour: isoTimeToDecimalHour(daily[0]?.sunset, 18.25)
      },
      hourly,
      daily,
      alerts,
      live: true
    };
    fullCache = { key: cacheKey, fetchedAt: now, data };
    return data;
  } catch {
    return {
      location: locationName,
      lat: Number(lat),
      lon: Number(lon),
      unit,
      windUnit,
      current: {
        temp: 70,
        feelsLike: 70,
        humidity: 50,
        windSpeed: 6,
        condition: 'Partly Cloudy',
        icon: 'partly-cloudy',
        high: 75,
        low: 58,
        uvMax: 4,
        sunriseHour: 6.75,
        sunsetHour: 18.25
      },
      hourly: [],
      daily: [],
      alerts: [],
      live: false
    };
  } finally {
    clearTimeout(timer);
  }
}
