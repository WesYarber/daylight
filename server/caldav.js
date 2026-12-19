/**
 * Pure-Node Apple iCloud / CalDAV (RFC 4791) client — zero native dependencies.
 * Handles:
 *  - Apple regional partition redirects (caldav.icloud.com -> pXX-caldav.icloud.com)
 *  - Principal & calendar-home-set discovery
 *  - Calendar listing (filtering out VTODO-only Reminders lists and inbox/outbox)
 *  - Time-ranged VEVENT REPORT sync into our RFC 5545 parseIcs() parser
 */
import { parseIcs } from './ical.js';

function authHeader(username, password) {
  const cleanPass = String(password || '').trim();
  const token = Buffer.from(`${String(username || '').trim()}:${cleanPass}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

function unescapeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function resolveHref(baseUrl, href) {
  if (!href) return '';
  try {
    return new URL(href.trim(), baseUrl).toString();
  } catch {
    return href.trim();
  }
}

function extractTag(xml, localName) {
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localName}>`, 'i');
  const m = xml.match(rx);
  return m ? m[1] : '';
}

function extractAllTags(xml, localName) {
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localName}>`, 'gi');
  const out = [];
  let m;
  while ((m = rx.exec(xml)) !== null) {
    out.push(m[1]);
  }
  return out;
}

function normalizeAppleColor(raw = '') {
  const clean = unescapeXml(raw).trim();
  const m = clean.match(/^#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/);
  if (m) return `#${m[1].toLowerCase()}`;
  return '#3a88fe';
}

async function davRequest(url, { method, depth, body, username, password, timeoutMs = 15000 }) {
  let currentUrl = url;
  const auth = authHeader(username, password);

  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        Authorization: auth,
        'User-Agent': 'Daylight/1.0'
      };
      if (depth !== undefined) headers.Depth = String(depth);
      if (body) headers['Content-Type'] = 'application/xml; charset=utf-8';

      const res = await fetch(currentUrl, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: controller.signal
      });

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) break;
        currentUrl = resolveHref(currentUrl, loc);
        continue;
      }

      const text = await res.text();
      if (res.status === 401 || res.status === 403) {
        throw new Error('Sign-in rejected — check your Apple ID and app-specific password');
      }
      if (!res.ok && res.status !== 207) {
        throw new Error(`CalDAV server returned HTTP ${res.status}`);
      }
      return { url: currentUrl, status: res.status, text };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects from CalDAV server');
}

/**
 * Authenticates against Apple iCloud (or any CalDAV server) and discovers all VEVENT calendars.
 */
export async function discoverCalDavCalendars({
  serverUrl = 'https://caldav.icloud.com/',
  username,
  password
}) {
  const base = serverUrl.trim() || 'https://caldav.icloud.com/';

  // Step 1: Discover current-user-principal
  const principalXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:">
  <D:prop>
    <D:current-user-principal/>
  </D:prop>
</D:propfind>`;

  const step1 = await davRequest(base, {
    method: 'PROPFIND',
    depth: 0,
    body: principalXml,
    username,
    password
  });

  const principalBlock = extractTag(step1.text, 'current-user-principal');
  const principalHref = unescapeXml(extractTag(principalBlock, 'href')).trim();
  if (!principalHref) {
    throw new Error('Could not discover iCloud user principal — verify credentials');
  }
  const principalUrl = resolveHref(step1.url, principalHref);

  // Step 2: Discover calendar-home-set
  const homeXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>`;

  const step2 = await davRequest(principalUrl, {
    method: 'PROPFIND',
    depth: 0,
    body: homeXml,
    username,
    password
  });

  const homeBlock = extractTag(step2.text, 'calendar-home-set');
  const homeHref = unescapeXml(extractTag(homeBlock, 'href')).trim();
  if (!homeHref) {
    throw new Error('Could not find iCloud calendar home');
  }
  const calendarHomeUrl = resolveHref(step2.url, homeHref);

  // Step 3: List all calendars inside calendar-home-set
  const listXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">
  <D:prop>
    <D:displayname/>
    <D:resourcetype/>
    <A:calendar-color/>
    <C:supported-calendar-component-set/>
  </D:prop>
</D:propfind>`;

  const step3 = await davRequest(calendarHomeUrl, {
    method: 'PROPFIND',
    depth: 1,
    body: listXml,
    username,
    password
  });

  const responses = extractAllTags(step3.text, 'response');
  const calendars = [];

  for (const resp of responses) {
    const hrefRaw = unescapeXml(extractTag(resp, 'href')).trim();
    if (!hrefRaw) continue;
    const fullHref = resolveHref(step3.url, hrefRaw);

    const resType = extractTag(resp, 'resourcetype');
    // Must be an actual calendar collection, not schedule inbox/outbox or root home
    const isCalendar = /<(?:[a-zA-Z0-9_-]+:)?calendar\b/i.test(resType);
    const isSchedule = /schedule-(?:inbox|outbox)/i.test(resType);
    if (!isCalendar || isSchedule) continue;

    // Skip Reminders (VTODO-only) lists
    const compSet = extractTag(resp, 'supported-calendar-component-set');
    if (compSet && !/name=["']VEVENT["']/i.test(compSet)) continue;

    const name = unescapeXml(extractTag(resp, 'displayname')).trim();
    if (!name) continue;

    const colorRaw = extractTag(resp, 'calendar-color');
    const color = normalizeAppleColor(colorRaw);

    calendars.push({
      href: fullHref,
      name,
      color
    });
  }

  return { calendarHomeUrl, calendars };
}

function toIcsUtcStamp(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}T000000Z`;
}

/**
 * Fetches VEVENT calendar-data from a single CalDAV calendar URL over a rolling window
 * (60 days past -> 365 days ahead) and parses via parseIcs().
 */
export async function fetchCalDavCalendarEvents({
  calendarUrl,
  username,
  password,
  daysBack = 60,
  daysAhead = 365
}) {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - daysBack);
  const end = new Date(now);
  end.setDate(end.getDate() + daysAhead);

  const reportXml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${toIcsUtcStamp(start)}" end="${toIcsUtcStamp(end)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`;

  const res = await davRequest(calendarUrl, {
    method: 'REPORT',
    depth: 1,
    body: reportXml,
    username,
    password,
    timeoutMs: 25000
  });

  const calDataBlocks = extractAllTags(res.text, 'calendar-data');
  const events = [];
  for (const rawBlock of calDataBlocks) {
    const icsText = unescapeXml(rawBlock);
    if (!icsText.includes('BEGIN:VEVENT')) continue;
    const parsed = parseIcs(icsText);
    events.push(...parsed);
  }
  return events;
}
