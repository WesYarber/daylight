/**
 * Lightweight RFC 5545 (.ics / iCalendar) parser with zero native dependencies.
 * Supports Google Calendar, Apple iCloud, Planning Center, and Outlook .ics URLs,
 * including free/busy filtering, title masking, and recurring RRULE expansion (basic weekly/daily).
 */

function unfoldLines(icsText) {
  return icsText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '');
}

function unescapeIcs(val = '') {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(rawVal, paramsStr = '') {
  const val = rawVal.trim();
  const isDateOnly = paramsStr.toUpperCase().includes('VALUE=DATE') || /^\d{8}$/.test(val);

  if (isDateOnly && val.length >= 8) {
    const y = val.slice(0, 4);
    const m = val.slice(4, 6);
    const d = val.slice(6, 8);
    return { date: `${y}-${m}-${d}`, time: '', allDay: true };
  }

  const match = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!match) return null;

  const [, y, m, d, hh, mm, ss = '00', zulu] = match;
  if (zulu === 'Z') {
    const dt = new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss));
    const ly = dt.getFullYear();
    const lm = String(dt.getMonth() + 1).padStart(2, '0');
    const ld = String(dt.getDate()).padStart(2, '0');
    const lhh = String(dt.getHours()).padStart(2, '0');
    const lmm = String(dt.getMinutes()).padStart(2, '0');
    return { date: `${ly}-${lm}-${ld}`, time: `${lhh}:${lmm}`, allDay: false };
  }

  return {
    date: `${y}-${m}-${d}`,
    time: `${hh}:${mm}`,
    allDay: false
  };
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function expandSimpleRrule(ev) {
  if (!ev.rrule) return [ev];
  const parts = Object.fromEntries(
    ev.rrule.split(';').map((kv) => kv.split('=').map((s) => s.trim().toUpperCase()))
  );
  const freq = parts.FREQ;
  const interval = Math.max(1, Number(parts.INTERVAL || 1));
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [ev];

  const today = new Date();
  const windowStart = new Date(today);
  windowStart.setDate(windowStart.getDate() - 45);
  const windowEnd = new Date(today);
  windowEnd.setDate(windowEnd.getDate() + 365);

  let untilDate = windowEnd;
  if (parts.UNTIL) {
    const parsed = parseIcsDate(parts.UNTIL, '');
    if (parsed) {
      const u = new Date(parsed.date + 'T23:59:59');
      if (u < untilDate) untilDate = u;
    }
  }
  const maxCount = parts.COUNT ? Math.min(Number(parts.COUNT), 200) : 200;
  const durationDays =
    ev.date_end && ev.date_end > ev.date_start
      ? Math.round(
          (new Date(ev.date_end + 'T12:00:00') - new Date(ev.date_start + 'T12:00:00')) / 86400000
        )
      : 0;

  const out = [];
  let generated = 0;
  let safety = 0;

  if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const [sy, sm, sd] = ev.date_start.split('-').map(Number);
    let step = 0;
    while (generated < maxCount && safety < 300) {
      safety++;
      const dt =
        freq === 'MONTHLY'
          ? new Date(sy, sm - 1 + step * interval, sd, 12, 0, 0)
          : new Date(sy + step * interval, sm - 1, sd, 12, 0, 0);
      step++;
      if (dt > untilDate) break;
      const dStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      if (dt >= windowStart && !ev.exdates?.has(dStr)) {
        out.push({
          ...ev,
          date_start: dStr,
          date_end: durationDays > 0 ? addDaysStr(dStr, durationDays) : dStr
        });
      }
      generated++;
    }
    return out.length ? out : [ev];
  }

  const stepDays = freq === 'WEEKLY' ? 7 * interval : interval;
  let cur = ev.date_start;

  const dayMap = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const byDays = parts.BYDAY
    ? parts.BYDAY.split(',')
        .map((d) => dayMap[d.slice(-2)])
        .filter((n) => n !== undefined)
    : null;

  if (freq === 'WEEKLY' && byDays && byDays.length > 0) {
    const startDt = new Date(ev.date_start + 'T12:00:00');
    const cursor = new Date(startDt > windowStart ? startDt : windowStart);
    cursor.setDate(cursor.getDate() - 7);
    while (cursor <= untilDate && generated < maxCount && safety < 900) {
      safety++;
      if (cursor >= startDt && byDays.includes(cursor.getDay())) {
        const weeksDiff = Math.floor((cursor - startDt) / (7 * 86400000));
        if (weeksDiff % interval === 0) {
          const dStr = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
          if (cursor >= windowStart && !ev.exdates?.has(dStr)) {
            out.push({
              ...ev,
              date_start: dStr,
              date_end: durationDays > 0 ? addDaysStr(dStr, durationDays) : dStr
            });
          }
          generated++;
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return out.length ? out : [ev];
  }

  while (generated < maxCount && safety < 900) {
    safety++;
    const dt = new Date(cur + 'T12:00:00');
    if (dt > untilDate) break;
    if (dt >= windowStart && !ev.exdates?.has(cur)) {
      out.push({
        ...ev,
        date_start: cur,
        date_end: durationDays > 0 ? addDaysStr(cur, durationDays) : cur
      });
    }
    generated++;
    cur = addDaysStr(cur, stepDays);
  }
  return out.length ? out : [ev];
}

export function parseIcs(icsText, options = {}) {
  const {
    titleMask = '',
    hideFree = false,
    hideAllDay = false
  } = options;

  const lines = unfoldLines(icsText).split('\n');
  const rawEvents = [];
  let current = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = { exdates: new Set() };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.title && current.date_start) {
        rawEvents.push(current);
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const [propName, ...paramParts] = left.split(';');
    const prop = propName.toUpperCase();
    const params = paramParts.join(';');

    if (prop === 'UID') {
      current.external_uid = value.trim();
    } else if (prop === 'SUMMARY') {
      current.title = unescapeIcs(value);
    } else if (prop === 'DESCRIPTION') {
      current.notes = unescapeIcs(value).slice(0, 1000);
    } else if (prop === 'LOCATION') {
      current.location = unescapeIcs(value);
    } else if (prop === 'TRANSP') {
      current.transp = value.trim().toUpperCase();
    } else if (prop === 'X-MICROSOFT-CDO-BUSYSTATUS') {
      current.busyStatus = value.trim().toUpperCase();
    } else if (prop === 'STATUS') {
      current.status = value.trim().toUpperCase();
    } else if (prop === 'RRULE') {
      current.rrule = value.trim();
    } else if (prop === 'EXDATE') {
      for (const part of value.split(',')) {
        const parsed = parseIcsDate(part, params);
        if (parsed) current.exdates.add(parsed.date);
      }
    } else if (prop === 'DTSTART') {
      const parsed = parseIcsDate(value, params);
      if (parsed) {
        current.date_start = parsed.date;
        current.time_start = parsed.time;
        current.all_day = parsed.allDay ? 1 : 0;
      }
    } else if (prop === 'DTEND') {
      const parsed = parseIcsDate(value, params);
      if (parsed) {
        // RFC 5545 exclusive end date for all-day events
        if (parsed.allDay && current.date_start && parsed.date > current.date_start) {
          current.date_end = addDaysStr(parsed.date, -1);
        } else {
          current.date_end = parsed.date;
        }
        current.time_end = parsed.time;
      }
    }
  }

  const finalEvents = [];
  for (const ev of rawEvents) {
    if (ev.status === 'CANCELLED') continue;
    const isFree = ev.transp === 'TRANSPARENT' || ev.busyStatus === 'FREE';
    if (hideFree && isFree) continue;
    if (hideAllDay && ev.all_day) continue;

    const expanded = expandSimpleRrule(ev);
    for (const item of expanded) {
      finalEvents.push({
        external_uid: item.external_uid || '',
        title: titleMask ? titleMask : item.title,
        date_start: item.date_start,
        date_end: item.date_end || item.date_start,
        time_start: item.time_start || '',
        time_end: item.time_end || '',
        all_day: item.all_day ? 1 : 0,
        notes: titleMask ? '' : item.notes || '',
        location: titleMask ? '' : item.location || ''
      });
    }
  }

  return finalEvents;
}

export function isValidIcsCalendar(text) {
  return typeof text === 'string' && /BEGIN:VCALENDAR/i.test(text);
}

export async function fetchIcsFeed(url, options = {}) {
  const normalizedUrl = url.replace(/^webcal:\/\//i, 'https://');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Daylight/1.0' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!isValidIcsCalendar(text)) {
      throw new Error('Upstream response is not valid iCalendar data');
    }
    return parseIcs(text, options);
  } finally {
    clearTimeout(timer);
  }
}
