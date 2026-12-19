import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseIcs, fetchIcsFeed, isValidIcsCalendar } from '../server/ical.js';

const SAMPLE_ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Daylight Test//EN',
  'BEGIN:VEVENT',
  'UID:ev-timed-1',
  'SUMMARY:Band Rehearsal\\, Main',
  'DESCRIPTION:Line one\\nLine two',
  'LOCATION:Sanctuary',
  'DTSTART:20261220T183000',
  'DTEND:20261220T200000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:ev-allday-1',
  'SUMMARY:Family Trip',
  'DTSTART;VALUE=DATE:20261224',
  'DTEND;VALUE=DATE:20261227',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:ev-free-1',
  'SUMMARY:Tentative Hold',
  'TRANSP:TRANSPARENT',
  'DTSTART:20261221T090000',
  'DTEND:20261221T100000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:ev-ms-free',
  'SUMMARY:OOO Reminder',
  'X-MICROSOFT-CDO-BUSYSTATUS:FREE',
  'DTSTART:20261221T110000',
  'DTEND:20261221T120000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:ev-cancelled',
  'SUMMARY:Cancelled Meeting',
  'STATUS:CANCELLED',
  'DTSTART:20261221T140000',
  'DTEND:20261221T150000',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n');

test('isValidIcsCalendar accepts VCALENDAR payloads and rejects non-calendar text', () => {
  assert.equal(isValidIcsCalendar(SAMPLE_ICS), true);
  assert.equal(isValidIcsCalendar('begin:vcalendar\nend:vcalendar'), true);
  assert.equal(isValidIcsCalendar('<html><body>Sign in to Outlook</body></html>'), false);
  assert.equal(isValidIcsCalendar(''), false);
  assert.equal(isValidIcsCalendar(null), false);
});

test('parseIcs handles timed events, inclusive all-day spans, unescaping, and cancelled skipping', () => {
  const events = parseIcs(SAMPLE_ICS);
  assert.equal(events.length, 4);

  const timed = events.find((e) => e.external_uid === 'ev-timed-1');
  assert.ok(timed);
  assert.equal(timed.title, 'Band Rehearsal, Main');
  assert.equal(timed.notes, 'Line one\nLine two');
  assert.equal(timed.location, 'Sanctuary');
  assert.equal(timed.date_start, '2026-12-20');
  assert.equal(timed.time_start, '18:30');
  assert.equal(timed.time_end, '20:00');
  assert.equal(timed.all_day, 0);

  const allDay = events.find((e) => e.external_uid === 'ev-allday-1');
  assert.ok(allDay);
  assert.equal(allDay.date_start, '2026-12-24');
  assert.equal(allDay.date_end, '2026-12-26');
  assert.equal(allDay.all_day, 1);

  assert.equal(
    events.some((e) => e.external_uid === 'ev-cancelled'),
    false
  );
});

test('parseIcs respects hideFree, hideAllDay, and privacy titleMask', () => {
  const events = parseIcs(SAMPLE_ICS, {
    hideFree: true,
    hideAllDay: true,
    titleMask: 'Work Meeting'
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].external_uid, 'ev-timed-1');
  assert.equal(events[0].title, 'Work Meeting');
  assert.equal(events[0].notes, '');
  assert.equal(events[0].location, '');
});

test('parseIcs unfolds continuation lines and expands weekly RRULE with EXDATE', () => {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const nextWeek = new Date(today);
  nextWeek.setDate(nextWeek.getDate() + 7);
  const exY = nextWeek.getFullYear();
  const exM = String(nextWeek.getMonth() + 1).padStart(2, '0');
  const exD = String(nextWeek.getDate()).padStart(2, '0');

  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:rrule-1',
    'SUMMARY:Weekly ',
    ' Sync',
    `DTSTART:${yyyy}${mm}${dd}T100000`,
    `DTEND:${yyyy}${mm}${dd}T103000`,
    'RRULE:FREQ=WEEKLY;COUNT=3',
    `EXDATE:${exY}${exM}${exD}T100000`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const events = parseIcs(ics);
  assert.equal(events.length, 2);
  assert.equal(events[0].title, 'Weekly Sync');
  assert.equal(
    events.some((e) => e.date_start === `${exY}-${exM}-${exD}`),
    false
  );
});

test('fetchIcsFeed parses valid upstream ICS and refuses HTML or HTTP errors', async () => {
  let mode = 'valid';
  const server = http.createServer((_req, res) => {
    if (mode === 'valid') {
      res.writeHead(200, { 'Content-Type': 'text/calendar' });
      res.end(SAMPLE_ICS);
    } else if (mode === 'html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html><html><body>Login Required</body></html>');
    } else {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Service Unavailable');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/feed.ics`;

  try {
    const validEvents = await fetchIcsFeed(url);
    assert.equal(validEvents.length, 4);

    mode = 'html';
    await assert.rejects(
      () => fetchIcsFeed(url),
      /not valid iCalendar data/i
    );

    mode = 'error';
    await assert.rejects(
      () => fetchIcsFeed(url),
      /HTTP 503/
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
