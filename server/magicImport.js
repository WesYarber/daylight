/**
 * Magic Import natural-language quick parser.
 * Parses multi-line schedules, pasted school emails, or quick shorthand like:
 *   "Soccer Practice Thu 4pm - 6pm @Alex @Brian"
 *   "Dentist 2026-12-10 9:30am - 10:30am @Mom"
 *   "Family Movie Night Fri all day"
 */

import { localDateStr } from './db.js';

const WEEKDAYS = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6
};

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

function to24Hour(hourStr, minStr, ampm) {
  let h = parseInt(hourStr, 10);
  const m = minStr ? parseInt(minStr, 10) : 0;
  if (ampm) {
    const lower = ampm.toLowerCase();
    if (lower === 'pm' && h < 12) h += 12;
    if (lower === 'am' && h === 12) h = 0;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addOneHour(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const nextH = Math.min(23, h + 1);
  return `${String(nextH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseMagicImportText(text, members = []) {
  const lines = text
    .split('\n')
    .map((l) => l.trim().replace(/^[-*•]\s*/, ''))
    .filter(Boolean);

  const today = new Date();
  const parsed = [];

  for (const rawLine of lines) {
    let line = rawLine;
    const matchedMemberIds = [];

    // Match @MemberName mentions
    for (const member of members) {
      const rx = new RegExp(`@${member.name}\\b`, 'i');
      if (rx.test(line)) {
        matchedMemberIds.push(member.id);
        line = line.replace(rx, '').trim();
      }
    }

    let dateStr = localDateStr(today);

    // 1. Explicit YYYY-MM-DD
    const isoMatch = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      dateStr = isoMatch[1];
      line = line.replace(isoMatch[0], '').trim();
    } else {
      // 2. Month Day (e.g., Dec 12 or June 8)
      const monthDayMatch = line.match(
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/i
      );
      if (monthDayMatch) {
        const monthIdx = MONTHS[monthDayMatch[1].toLowerCase()];
        const dayNum = parseInt(monthDayMatch[2], 10);
        const dt = new Date(today.getFullYear(), monthIdx, dayNum);
        dateStr = localDateStr(dt);
        line = line.replace(monthDayMatch[0], '').trim();
      } else if (/\btomorrow\b/i.test(line)) {
        const dt = new Date(today);
        dt.setDate(dt.getDate() + 1);
        dateStr = localDateStr(dt);
        line = line.replace(/\btomorrow\b/i, '').trim();
      } else if (/\btoday\b/i.test(line)) {
        dateStr = localDateStr(today);
        line = line.replace(/\btoday\b/i, '').trim();
      } else {
        // 3. Weekday name (next occurrence within current/upcoming 7 days)
        const wdMatch = line.match(
          /\b(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)\b/i
        );
        if (wdMatch) {
          const targetDay = WEEKDAYS[wdMatch[1].toLowerCase()];
          const dt = new Date(today);
          let diff = targetDay - dt.getDay();
          if (diff < 0) diff += 7;
          dt.setDate(dt.getDate() + diff);
          dateStr = localDateStr(dt);
          line = line.replace(wdMatch[0], '').trim();
        }
      }
    }

    // Parse time range or single time
    let timeStart = '';
    let timeEnd = '';
    let allDay = 0;

    if (/\ball\s*day\b/i.test(line)) {
      allDay = 1;
      line = line.replace(/\ball\s*day\b/i, '').trim();
    } else {
      const rangeMatch = line.match(
        /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
      );
      if (rangeMatch) {
        const [, h1, m1, ap1, h2, m2, ap2] = rangeMatch;
        timeStart = to24Hour(h1, m1, ap1 || ap2);
        timeEnd = to24Hour(h2, m2, ap2);
        line = line.replace(rangeMatch[0], '').trim();
      } else {
        const singleMatch = line.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
        if (singleMatch) {
          const [, h1, m1, ap1] = singleMatch;
          timeStart = to24Hour(h1, m1, ap1);
          timeEnd = addOneHour(timeStart);
          line = line.replace(singleMatch[0], '').trim();
        } else {
          allDay = 1;
        }
      }
    }

    const title = line.replace(/^[\s,:-]+|[\s,:-]+$/g, '').trim() || rawLine;
    parsed.push({
      title,
      date_start: dateStr,
      date_end: dateStr,
      time_start: timeStart,
      time_end: timeEnd,
      all_day: allDay,
      member_ids: matchedMemberIds.length ? matchedMemberIds : members.length ? [members[0].id] : []
    });
  }

  return parsed;
}
