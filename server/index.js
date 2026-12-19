import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db,
  UPLOADS_DIR,
  SCREENSAVERS_DIR,
  localDateStr,
  getSettingsMap,
  setSetting,
  seedDemoData,
  syncBundledScreensavers,
  clearAllData
} from './db.js';
import { parseIcs, fetchIcsFeed } from './ical.js';
import { discoverCalDavCalendars, fetchCalDavCalendarEvents } from './caldav.js';
import { getWeather, getFullForecast, geocodeLocation } from './weather.js';
import { parseMagicImportText } from './magicImport.js';
import { tunnelCameraUpgrade } from './wsProxy.js';
import {
  fetchSnapshot,
  getScryptedConfig,
  normalizeScryptedUrl,
  rememberMediaCoreId,
  setScryptedConfig,
  testScrypted,
  validDeviceId
} from './scrypted.js';
import { attachCameraLiveWebSocket } from './rtcWs.js';
import { createDoorbellWatch, matchDoorbell } from './doorbellWatch.js';
import { createBabyMonitorTracker } from './babyMonitor.js';
import {
  CONTROLLABLE_DOMAINS,
  PRESENCE_DOMAINS,
  callService,
  fetchEntityImage,
  fetchStates,
  getHaConfig,
  normalizeHaUrl,
  sanitizeHomeLayout,
  testHomeAssistant
} from './homeAssistant.js';
import {
  computeHouseholdPresence,
  createPresenceTracker,
  isWakeTransition,
  WAKE_DOMAINS,
  entityIsHome,
  parseJsonArray,
  reportIsHome
} from './presence.js';
import { createHaEventStream } from './haEvents.js';
import {
  AUTO_PAIR_TTL_MS,
  PAIRING_TTL_MS,
  buildClearSessionCookie,
  buildSessionCookie,
  createAuthManager,
  generatePairingCode,
  generateToken,
  isRequestHttps,
  sha256Hex
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const SERVER_STARTED_AT = Date.now();

function getPublicSettingsMap() {
  const map = getSettingsMap();
  const hasScrypted = Boolean(getScryptedConfig(db));
  delete map.scryptedPassword;
  const haConfigured = Boolean(map.haUrl && map.haToken);
  delete map.haToken;
  const authHasPasscode = Boolean(map.authPasscodeHash);
  delete map.authPasscodeHash;
  return {
    ...map,
    scryptedConfigured: hasScrypted ? 'true' : 'false',
    haConfigured: haConfigured ? 'true' : 'false',
    authEnabled: map.authEnabled === 'true' && authHasPasscode ? 'true' : 'false',
    authScope: map.authScope === 'full' ? 'full' : 'sensitive'
  };
}

// Initialize DB and seed demo data on first boot
seedDemoData();

const auth = createAuthManager({ db, getSettingsMap, setSetting });

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Security gate: enforces one-time paired device sessions when Security is enabled
app.use('/api', (req, res, next) => {
  const pathname = (req.originalUrl || req.url || '').split('?')[0];
  if (auth.isRequestAuthorized(req, pathname, req.method)) return next();
  res.status(401).json({ error: 'Authentication required', authRequired: true });
});

// ==================== HEALTH ====================
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1 AS ok').get();
    const members = db.prepare('SELECT COUNT(*) AS c FROM members').get().c;
    const events = db.prepare('SELECT COUNT(*) AS c FROM events').get().c;
    const cameras = db.prepare('SELECT COUNT(*) AS c FROM cameras').get().c;
    const enabledFeeds = db.prepare('SELECT COUNT(*) AS c FROM ical_feeds WHERE enabled = 1').get().c;
    const watchStatus = doorbellWatch.status();
    res.json({
      ok: true,
      db: 'ok',
      uptime_s: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
      counts: {
        members,
        events,
        cameras,
        enabled_feeds: enabledFeeds
      },
      doorbell_relay: {
        connected: watchStatus.connected,
        lastConnectedAt: watchStatus.lastConnectedAt,
        lastError: watchStatus.error,
        mode: 'scrypted-direct'
      },
      doorbell_watch: watchStatus
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      db: 'error',
      error: err?.message || 'Database check failed'
    });
  }
});

// Static media serving
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/screensavers', express.static(SCREENSAVERS_DIR));

// Multer setup for photo uploads
const photoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
    cb(null, safeName);
  }
});
const uploadPhoto = multer({
  storage: photoStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

// ==================== BOOTSTRAP / OVERVIEW ====================
app.get('/api/bootstrap', (req, res) => {
  syncBundledScreensavers();
  const date = req.query.date || localDateStr();
  const settings = getPublicSettingsMap();
  const members = db.prepare('SELECT * FROM members ORDER BY sort_order ASC, id ASC').all();
  const tasks = db.prepare('SELECT * FROM tasks WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
  const completions = db
    .prepare('SELECT task_id FROM task_completions WHERE completed_date = ?')
    .all(date)
    .map((r) => r.task_id);
  const completedSet = new Set(completions);

  const memberSummary = members.map((m) => {
    const mTasks = tasks.filter((t) => t.member_id === m.id);
    const done = mTasks.filter((t) => completedSet.has(t.id)).length;
    return {
      ...m,
      tasks_completed: done,
      tasks_total: mTasks.length
    };
  });

  res.json({
    settings,
    members: memberSummary,
    today: localDateStr()
  });
});

// ==================== WEATHER ====================
app.get('/api/weather', async (_req, res) => {
  const s = getSettingsMap();
  const data = await getWeather(
    s.weatherLat || '30.2672',
    s.weatherLon || '-97.7431',
    s.weatherUnit || 'F',
    s.weatherLocation || 'Austin, TX'
  );
  res.json(data);
});

app.get('/api/weather/full', async (_req, res) => {
  const s = getSettingsMap();
  const data = await getFullForecast(
    s.weatherLat || '30.2672',
    s.weatherLon || '-97.7431',
    s.weatherUnit || 'F',
    s.weatherLocation || 'Austin, TX'
  );
  res.json(data);
});

// ==================== SETTINGS ====================
app.get('/api/settings', (_req, res) => {
  res.json(getPublicSettingsMap());
});

app.put('/api/settings', async (req, res) => {
  const body = req.body || {};
  if (body.weatherLocation && body.resolveLocation) {
    const geo = await geocodeLocation(body.weatherLocation);
    if (geo) {
      setSetting('weatherLocation', geo.location);
      setSetting('weatherLat', geo.lat);
      setSetting('weatherLon', geo.lon);
    } else {
      setSetting('weatherLocation', body.weatherLocation);
    }
  }
  const allowed = [
    'householdName',
    'timeFormat',
    'weatherLocation',
    'weatherLat',
    'weatherLon',
    'weatherUnit',
    'theme',
    'screensaverIdleMinutes',
    'screensaverIntervalSeconds',
    'screensaverShowClock',
    'weekStartsOn',
    'eventColorMode',
    'hiddenTabs',
    'doorbellPopupEnabled',
    'doorbellMotionPopupEnabled',
    'doorbellMotionCooldownSec',
    'doorbellAutoDismissSec',
    'showDashboardCountdowns',
    'showSolarTester',
    'dashboardLayout',
    'screensaverSource',
    'homeEntities',
    'presenceEnabled',
    'presenceEntities',
    'presenceOverride',
    'presenceAwayDelayMin',
    'presenceWakeEntities',
    'presenceWakeHoldMin',
    'babyMonitorCameraId',
    'babyMonitorAutoPopup',
    'babyMonitorMotionSensitivity',
    'babyMonitorCrySensitivity',
    'babyMonitorMotionHoldSec'
  ];
  for (const key of allowed) {
    if (body[key] !== undefined && !(key === 'weatherLocation' && body.resolveLocation)) {
      setSetting(key, body[key]);
    }
  }
  if (body.babyMonitorCameraId !== undefined) {
    const nextCamId = Number(body.babyMonitorCameraId) || null;
    babyMonitorTracker.setCameraId(nextCamId);
    doorbellWatch.refresh().catch(() => undefined);
  }
  if (
    body.presenceEnabled !== undefined ||
    body.presenceEntities !== undefined ||
    body.presenceOverride !== undefined ||
    body.presenceAwayDelayMin !== undefined ||
    body.presenceWakeEntities !== undefined
  ) {
    refreshPresence({ immediate: body.presenceOverride === 'away' }).catch(() => undefined);
  }

  res.json(getPublicSettingsMap());
});

// ==================== SCRYPTED CONFIGURATION ====================
app.get('/api/scrypted', (_req, res) => {
  const cfg = getScryptedConfig(db);
  res.json({
    configured: Boolean(cfg),
    url: cfg?.url || '',
    username: cfg?.username || '',
    mediaCoreId: cfg?.mediaCoreId || '',
    watch: doorbellWatch.status()
  });
});

app.put('/api/scrypted', async (req, res) => {
  const body = req.body || {};
  const existing = getScryptedConfig(db);
  const url = normalizeScryptedUrl(body.url !== undefined ? body.url : existing?.url || '');
  const username = String(body.username !== undefined ? body.username : existing?.username || '').trim();
  const password = String(body.password !== undefined && body.password !== '' ? body.password : existing?.password || '').trim();
  const mediaCoreId =
    body.mediaCoreId !== undefined ? String(body.mediaCoreId).trim() : existing?.mediaCoreId || '';

  if (!url) return res.status(400).json({ error: 'Valid Scrypted URL is required' });
  if (!username) return res.status(400).json({ error: 'Scrypted username is required' });
  if (!password) return res.status(400).json({ error: 'Scrypted password or token is required' });

  setScryptedConfig(db, { url, username, password, mediaCoreId });
  await doorbellWatch.refresh().catch(() => undefined);
  const updated = getScryptedConfig(db);
  res.json({
    configured: Boolean(updated),
    url: updated?.url || '',
    username: updated?.username || '',
    mediaCoreId: updated?.mediaCoreId || '',
    watch: doorbellWatch.status()
  });
});

app.post('/api/scrypted/test', async (req, res) => {
  const body = req.body || {};
  const existing = getScryptedConfig(db);
  const url = normalizeScryptedUrl(body.url !== undefined ? body.url : existing?.url || '');
  const username = String(body.username !== undefined ? body.username : existing?.username || '').trim();
  const password = String(body.password !== undefined && body.password !== '' ? body.password : existing?.password || '').trim();
  if (!url || !username || !password) {
    return res.status(400).json({ ok: false, error: 'Scrypted URL, username, and password are required' });
  }
  const err = await testScrypted({ url, username, password });
  if (err) return res.status(502).json({ ok: false, error: err });
  res.json({ ok: true });
});

app.post('/api/admin/reset-demo', (_req, res) => {
  clearAllData();
  seedDemoData();
  res.json({ ok: true });
});

app.post('/api/admin/clear-demo', (_req, res) => {
  clearAllData();
  // Create one starter member & Grocery List so the app remains immediately usable
  db.prepare(
    'INSERT INTO members (name, initial, color_key, stars, sort_order) VALUES (?, ?, ?, 0, 0)'
  ).run('Family', 'F', 'blue');
  db.prepare('INSERT INTO lists (title, color_key, sort_order) VALUES (?, ?, 0)').run(
    'Grocery List',
    'yellow'
  );
  res.json({ ok: true });
});

// ==================== MEMBERS ====================
app.get('/api/members', (_req, res) => {
  const rows = db.prepare('SELECT * FROM members ORDER BY sort_order ASC, id ASC').all();
  res.json(rows);
});

app.post('/api/members', (req, res) => {
  const { name, initial, color_key = 'blue', avatar = '', stars = 0 } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name is required' });
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM members').get().m;
  const init = (initial || name.trim()[0]).toUpperCase().slice(0, 2);
  const info = db
    .prepare(
      'INSERT INTO members (name, initial, color_key, avatar, stars, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name.trim(), init, color_key, avatar, Number(stars) || 0, maxOrder + 1);
  const created = db.prepare('SELECT * FROM members WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(created);
});

app.put('/api/members/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Member not found' });
  const {
    name = existing.name,
    initial = existing.initial,
    color_key = existing.color_key,
    avatar = existing.avatar,
    stars = existing.stars,
    sort_order = existing.sort_order
  } = req.body;
  db.prepare(
    'UPDATE members SET name = ?, initial = ?, color_key = ?, avatar = ?, stars = ?, sort_order = ? WHERE id = ?'
  ).run(name.trim(), initial.toUpperCase().slice(0, 2), color_key, avatar, Number(stars), Number(sort_order), id);
  res.json(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
});

app.delete('/api/members/:id', (req, res) => {
  db.prepare('DELETE FROM members WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== EVENTS ====================
function deserializeEvent(row) {
  let member_ids = [];
  try {
    member_ids = JSON.parse(row.member_ids || '[]');
  } catch {
    member_ids = [];
  }
  return { ...row, all_day: Boolean(row.all_day), week_only: Boolean(row.week_only), member_ids };
}

app.get('/api/events', (req, res) => {
  const { start, end } = req.query;
  const calMap = new Map();
  const cals = db.prepare('SELECT * FROM calendars').all();
  for (const c of cals) calMap.set(c.name, c);

  let rows;
  if (start && end) {
    rows = db
      .prepare(
        `SELECT * FROM events
         WHERE date_start <= ? AND COALESCE(NULLIF(date_end, ''), date_start) >= ?
         ORDER BY date_start ASC, all_day DESC, time_start ASC, id ASC`
      )
      .all(String(end), String(start));
  } else {
    rows = db
      .prepare('SELECT * FROM events ORDER BY date_start ASC, all_day DESC, time_start ASC, id ASC')
      .all();
  }
  const filtered = rows
    .filter((r) => {
      if (!r.calendar_name) return true;
      const cal = calMap.get(r.calendar_name);
      return !cal || Boolean(cal.enabled);
    })
    .map((r) => {
      const cal = r.calendar_name ? calMap.get(r.calendar_name) : null;
      return deserializeEvent({
        ...r,
        calendar_color: cal?.color || r.calendar_color || ''
      });
    });
  res.json(filtered);
});

// ==================== CALENDARS REGISTRY ====================
app.get('/api/calendars', (_req, res) => {
  const rows = db.prepare('SELECT * FROM calendars ORDER BY name ASC').all();
  const feeds = db.prepare('SELECT * FROM ical_feeds ORDER BY id ASC').all();
  const caldavCals = db.prepare('SELECT * FROM caldav_calendars ORDER BY id ASC').all();

  const mapped = rows.map((c) => {
    const feed = feeds.find((f) => f.title_mask === c.name || f.name === c.name) || null;
    const caldav = caldavCals.find((cd) => cd.name === c.name) || null;
    return {
      ...c,
      enabled: Boolean(c.enabled),
      feed: feed
        ? {
            ...feed,
            enabled: Boolean(feed.enabled),
            hide_free: Boolean(feed.hide_free),
            hide_all_day: Boolean(feed.hide_all_day),
            week_only: Boolean(feed.week_only),
            member_ids: JSON.parse(feed.member_ids || '[]')
          }
        : null,
      caldav: caldav
        ? {
            ...caldav,
            enabled: Boolean(caldav.enabled),
            member_ids: JSON.parse(caldav.member_ids || '[]')
          }
        : null
    };
  });
  res.json(mapped);
});

app.post('/api/calendars', (req, res) => {
  const { name, color = '#3a88fe', source = 'local' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Calendar name is required' });
  try {
    const info = db
      .prepare('INSERT INTO calendars (name, color, enabled, source) VALUES (?, ?, 1, ?)')
      .run(name.trim(), color, source);
    const created = db.prepare('SELECT * FROM calendars WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ...created, enabled: Boolean(created.enabled), event_count: 0 });
  } catch (err) {
    if (String(err.message || '').includes('UNIQUE')) {
      return res.status(409).json({ error: 'A calendar with that name already exists' });
    }
    throw err;
  }
});

app.patch('/api/calendars/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM calendars WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Calendar not found' });
  const name = req.body.name !== undefined ? req.body.name.trim() : existing.name;
  const color = req.body.color !== undefined ? req.body.color : existing.color;
  const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : existing.enabled;
  db.prepare('UPDATE calendars SET name = ?, color = ?, enabled = ? WHERE id = ?').run(
    name,
    color,
    enabled,
    id
  );
  if (name !== existing.name) {
    db.prepare('UPDATE events SET calendar_name = ? WHERE calendar_name = ?').run(name, existing.name);
  }
  if (req.body.color !== undefined) {
    db.prepare('UPDATE events SET calendar_color = ? WHERE calendar_name = ?').run(color, name);
    db.prepare('UPDATE ical_feeds SET color = ? WHERE name = ? OR title_mask = ?').run(
      color,
      existing.name,
      existing.name
    );
    db.prepare('UPDATE caldav_calendars SET color = ? WHERE name = ?').run(color, existing.name);
  }
  if (req.body.enabled !== undefined) {
    db.prepare('UPDATE caldav_calendars SET enabled = ? WHERE name = ?').run(enabled, existing.name);
  }
  const updated = db.prepare('SELECT * FROM calendars WHERE id = ?').get(id);
  res.json({ ...updated, enabled: Boolean(updated.enabled) });
});

app.delete('/api/calendars/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM calendars WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Calendar not found' });
  db.prepare('DELETE FROM events WHERE calendar_name = ?').run(existing.name);
  // Also remove any linked iCal feed matching this calendar name
  const matchingFeeds = db
    .prepare('SELECT id FROM ical_feeds WHERE name = ? OR title_mask = ?')
    .all(existing.name, existing.name);
  for (const f of matchingFeeds) {
    db.prepare('DELETE FROM events WHERE feed_id = ?').run(f.id);
    db.prepare('DELETE FROM ical_feeds WHERE id = ?').run(f.id);
  }
  // If linked to an iCloud CalDAV calendar, disable it on the account so it won't reappear on next sync
  const matchingCaldav = db
    .prepare('SELECT id FROM caldav_calendars WHERE name = ?')
    .all(existing.name);
  for (const cd of matchingCaldav) {
    db.prepare('DELETE FROM events WHERE caldav_calendar_id = ?').run(cd.id);
    db.prepare('UPDATE caldav_calendars SET enabled = 0 WHERE id = ?').run(cd.id);
  }
  db.prepare('DELETE FROM calendars WHERE id = ?').run(id);
  res.json({ ok: true, deleted_name: existing.name });
});

app.post('/api/events', (req, res) => {
  const {
    title,
    date_start,
    date_end,
    time_start = '',
    time_end = '',
    all_day = false,
    member_ids = [],
    notes = '',
    location = '',
    calendar_name = '',
    calendar_color = ''
  } = req.body;
  if (!title?.trim() || !date_start) {
    return res.status(400).json({ error: 'Title and start date are required' });
  }
  let resolvedColor = calendar_color;
  if (calendar_name && !resolvedColor) {
    const cal = db.prepare('SELECT color FROM calendars WHERE name = ?').get(calendar_name);
    if (cal) resolvedColor = cal.color;
  }
  const info = db
    .prepare(
      `INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, member_ids, notes, location, source, calendar_name, calendar_color)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', ?, ?)`
    )
    .run(
      title.trim(),
      date_start,
      date_end || date_start,
      all_day ? '' : time_start,
      all_day ? '' : time_end,
      all_day ? 1 : 0,
      JSON.stringify(member_ids),
      notes,
      location,
      calendar_name,
      resolvedColor
    );
  const created = db.prepare('SELECT * FROM events WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(deserializeEvent(created));
});

app.put('/api/events/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Event not found' });
  const prev = deserializeEvent(existing);
  const {
    title = prev.title,
    date_start = prev.date_start,
    date_end = prev.date_end,
    time_start = prev.time_start,
    time_end = prev.time_end,
    all_day = prev.all_day,
    member_ids = prev.member_ids,
    notes = prev.notes,
    location = prev.location,
    calendar_name = prev.calendar_name || '',
    calendar_color = prev.calendar_color || ''
  } = req.body;

  let resolvedColor = calendar_color;
  if (calendar_name) {
    const cal = db.prepare('SELECT color FROM calendars WHERE name = ?').get(calendar_name);
    if (cal) resolvedColor = cal.color;
  } else {
    resolvedColor = '';
  }

  db.prepare(
    `UPDATE events
     SET title = ?, date_start = ?, date_end = ?, time_start = ?, time_end = ?, all_day = ?, member_ids = ?, notes = ?, location = ?, calendar_name = ?, calendar_color = ?
     WHERE id = ?`
  ).run(
    title.trim(),
    date_start,
    date_end || date_start,
    all_day ? '' : time_start,
    all_day ? '' : time_end,
    all_day ? 1 : 0,
    JSON.stringify(member_ids),
    notes,
    location,
    calendar_name,
    resolvedColor,
    id
  );
  res.json(deserializeEvent(db.prepare('SELECT * FROM events WHERE id = ?').get(id)));
});

app.delete('/api/events/:id', (req, res) => {
  db.prepare('DELETE FROM events WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== MAGIC IMPORT & ICAL SYNC ====================
app.post('/api/magic-import/parse', (req, res) => {
  const { text = '' } = req.body;
  const members = db.prepare('SELECT * FROM members ORDER BY sort_order ASC').all();
  const parsed = parseMagicImportText(text, members);
  res.json({ events: parsed });
});

app.post('/api/magic-import/commit', (req, res) => {
  const { events = [] } = req.body;
  const stmt = db.prepare(
    `INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, member_ids, notes, location, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'magic-import')`
  );
  const created = [];
  for (const e of events) {
    if (!e.title?.trim() || !e.date_start) continue;
    const info = stmt.run(
      e.title.trim(),
      e.date_start,
      e.date_end || e.date_start,
      e.all_day ? '' : e.time_start || '',
      e.all_day ? '' : e.time_end || '',
      e.all_day ? 1 : 0,
      JSON.stringify(e.member_ids || []),
      e.notes || '',
      e.location || ''
    );
    created.push(deserializeEvent(db.prepare('SELECT * FROM events WHERE id = ?').get(info.lastInsertRowid)));
  }
  res.status(201).json({ count: created.length, events: created });
});

app.post('/api/ical/import-text', (req, res) => {
  const { icsText = '', member_ids = [] } = req.body;
  const parsed = parseIcs(icsText);
  const stmt = db.prepare(
    `INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, member_ids, notes, location, source, external_uid)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ical-import', ?)`
  );
  let count = 0;
  for (const ev of parsed) {
    stmt.run(
      ev.title,
      ev.date_start,
      ev.date_end || ev.date_start,
      ev.time_start || '',
      ev.time_end || '',
      ev.all_day ? 1 : 0,
      JSON.stringify(member_ids),
      ev.notes || '',
      ev.location || '',
      ev.external_uid || ''
    );
    count++;
  }
  res.json({ imported: count });
});

app.get('/api/ical-feeds', (_req, res) => {
  const rows = db.prepare('SELECT * FROM ical_feeds ORDER BY id ASC').all();
  res.json(
    rows.map((r) => ({
      ...r,
      enabled: Boolean(r.enabled),
      hide_free: Boolean(r.hide_free),
      hide_all_day: Boolean(r.hide_all_day),
      week_only: Boolean(r.week_only),
      member_ids: JSON.parse(r.member_ids || '[]')
    }))
  );
});

async function syncSingleFeed(feed, fetcher = fetchIcsFeed) {
  try {
    const events = await fetcher(feed.url, {
      titleMask: feed.title_mask || '',
      hideFree: Boolean(feed.hide_free),
      hideAllDay: Boolean(feed.hide_all_day)
    });
    const calName = feed.title_mask || feed.name;
    const calColor = feed.color || '#3a88fe';
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM events WHERE feed_id = ?').run(feed.id);
      const stmt = db.prepare(
        `INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, week_only, member_ids, notes, location, source, external_uid, feed_id, calendar_name, calendar_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ical-feed', ?, ?, ?, ?)`
      );
      db.prepare(
        `INSERT OR IGNORE INTO calendars (name, color, enabled, source) VALUES (?, ?, 1, 'ical-feed')`
      ).run(calName, calColor);
      for (const ev of events) {
        stmt.run(
          ev.title,
          ev.date_start,
          ev.date_end || ev.date_start,
          ev.time_start || '',
          ev.time_end || '',
          ev.all_day ? 1 : 0,
          feed.week_only ? 1 : 0,
          feed.member_ids,
          ev.notes || '',
          ev.location || '',
          ev.external_uid || '',
          feed.id,
          calName,
          calColor
        );
      }
      db.prepare("UPDATE ical_feeds SET last_synced = ?, last_error = '' WHERE id = ?").run(now, feed.id);
      db.exec('COMMIT');
    } catch (txErr) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw txErr;
    }
    return { ok: true, count: events.length };
  } catch (err) {
    db.prepare('UPDATE ical_feeds SET last_error = ? WHERE id = ?').run(err.message || 'Sync failed', feed.id);
    return { ok: false, error: err.message };
  }
}

app.post('/api/ical-feeds', async (req, res) => {
  const {
    name,
    url,
    member_ids = [],
    title_mask = '',
    hide_free = false,
    hide_all_day = false,
    week_only = false,
    color = '#3a88fe'
  } = req.body;
  if (!name?.trim() || !url?.trim()) {
    return res.status(400).json({ error: 'Name and URL are required' });
  }
  const info = db
    .prepare(
      `INSERT INTO ical_feeds (name, url, member_ids, title_mask, hide_free, hide_all_day, week_only, color, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      name.trim(),
      url.trim(),
      JSON.stringify(member_ids),
      title_mask.trim(),
      hide_free ? 1 : 0,
      hide_all_day ? 1 : 0,
      week_only ? 1 : 0,
      color
    );
  const feed = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(info.lastInsertRowid);
  const syncResult = await syncSingleFeed(feed);
  const updated = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(feed.id);
  res.status(201).json({
    feed: {
      ...updated,
      enabled: Boolean(updated.enabled),
      hide_free: Boolean(updated.hide_free),
      hide_all_day: Boolean(updated.hide_all_day),
      week_only: Boolean(updated.week_only),
      member_ids: JSON.parse(updated.member_ids || '[]')
    },
    sync: syncResult
  });
});

app.put('/api/ical-feeds/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Feed not found' });

  const oldCalName = existing.title_mask || existing.name;
  const {
    name = existing.name,
    url = existing.url,
    member_ids = JSON.parse(existing.member_ids || '[]'),
    title_mask = existing.title_mask || '',
    hide_free = Boolean(existing.hide_free),
    hide_all_day = Boolean(existing.hide_all_day),
    week_only = Boolean(existing.week_only),
    color = existing.color || '#3a88fe'
  } = req.body;

  db.prepare(
    `UPDATE ical_feeds
     SET name = ?, url = ?, member_ids = ?, title_mask = ?, hide_free = ?, hide_all_day = ?, week_only = ?, color = ?
     WHERE id = ?`
  ).run(
    name.trim(),
    url.trim(),
    JSON.stringify(member_ids),
    title_mask.trim(),
    hide_free ? 1 : 0,
    hide_all_day ? 1 : 0,
    week_only ? 1 : 0,
    color,
    id
  );

  const newCalName = title_mask.trim() || name.trim();
  const calRow = db.prepare('SELECT * FROM calendars WHERE name = ?').get(oldCalName);
  if (calRow) {
    db.prepare('UPDATE calendars SET name = ?, color = ? WHERE id = ?').run(newCalName, color, calRow.id);
  } else {
    db.prepare(
      "INSERT OR IGNORE INTO calendars (name, color, enabled, source) VALUES (?, ?, 1, 'ical-feed')"
    ).run(newCalName, color);
  }

  const updatedFeed = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(id);
  const syncResult = await syncSingleFeed(updatedFeed);
  const finalFeed = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(id);
  res.json({
    feed: {
      ...finalFeed,
      enabled: Boolean(finalFeed.enabled),
      hide_free: Boolean(finalFeed.hide_free),
      hide_all_day: Boolean(finalFeed.hide_all_day),
      week_only: Boolean(finalFeed.week_only),
      member_ids: JSON.parse(finalFeed.member_ids || '[]')
    },
    sync: syncResult
  });
});

app.post('/api/ical-feeds/:id/sync', async (req, res) => {
  const feed = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(Number(req.params.id));
  if (!feed) return res.status(404).json({ error: 'Feed not found' });
  const result = await syncSingleFeed(feed);
  res.json(result);
});

app.delete('/api/ical-feeds/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM ical_feeds WHERE id = ?').get(id);
  db.prepare('DELETE FROM events WHERE feed_id = ?').run(id);
  db.prepare('DELETE FROM ical_feeds WHERE id = ?').run(id);
  if (existing) {
    const calName = existing.title_mask || existing.name;
    db.prepare('DELETE FROM calendars WHERE name = ?').run(calName);
  }
  res.json({ ok: true });
});

// ==================== APPLE ICLOUD / CALDAV SYNC ====================
async function syncCalDavCalendar(account, calRow, fetcher = fetchCalDavCalendarEvents) {
  try {
    const events = await fetcher({
      calendarUrl: calRow.href,
      username: account.username,
      password: account.password
    });

    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      // Replace both previous CalDAV events for this calendar AND any old one-time static hub imports with the same name!
      db.prepare('DELETE FROM events WHERE caldav_calendar_id = ?').run(calRow.id);
      db.prepare("DELETE FROM events WHERE source = 'hub-import' AND calendar_name = ?").run(calRow.name);

      // Ensure registry entry exists and reflects live icloud source
      const regRow = db.prepare('SELECT * FROM calendars WHERE name = ?').get(calRow.name);
      const activeColor = regRow?.color || calRow.color || '#3a88fe';
      if (regRow) {
        db.prepare("UPDATE calendars SET source = 'icloud', enabled = 1 WHERE id = ?").run(regRow.id);
      } else {
        db.prepare(
          "INSERT INTO calendars (name, color, enabled, source) VALUES (?, ?, 1, 'icloud')"
        ).run(calRow.name, activeColor);
      }

      const insertEv = db.prepare(`
        INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, week_only, member_ids, notes, location, source, external_uid, calendar_name, calendar_color, caldav_calendar_id)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'icloud', ?, ?, ?, ?)
      `);

      for (const ev of events) {
        insertEv.run(
          ev.title,
          ev.date_start,
          ev.date_end || ev.date_start,
          ev.time_start || '',
          ev.time_end || '',
          ev.all_day ? 1 : 0,
          calRow.member_ids || '[]',
          ev.notes || '',
          ev.location || '',
          ev.external_uid || '',
          calRow.name,
          activeColor,
          calRow.id
        );
      }

      db.prepare("UPDATE caldav_calendars SET last_synced = ?, last_error = '' WHERE id = ?").run(
        now,
        calRow.id
      );
      db.exec('COMMIT');
    } catch (txErr) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw txErr;
    }
    return { ok: true, count: events.length };
  } catch (err) {
    const msg = err?.message || 'iCloud sync failed';
    db.prepare('UPDATE caldav_calendars SET last_error = ? WHERE id = ?').run(msg, calRow.id);
    return { ok: false, error: msg };
  }
}

async function syncCalDavAccount(accountId) {
  const account = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(accountId);
  if (!account) throw new Error('Account not found');

  const members = db.prepare('SELECT * FROM members ORDER BY sort_order ASC').all();
  const defaultMemberIds = members[0] ? [members[0].id] : [];

  try {
    const discovered = await discoverCalDavCalendars({
      serverUrl: account.server_url,
      username: account.username,
      password: account.password
    });

    db.prepare('UPDATE caldav_accounts SET calendar_home_url = ?, last_error = "" WHERE id = ?').run(
      discovered.calendarHomeUrl,
      account.id
    );

    const existingStmt = db.prepare('SELECT * FROM caldav_calendars WHERE account_id = ? AND href = ?');
    const insertCalStmt = db.prepare(
      'INSERT INTO caldav_calendars (account_id, href, name, color, member_ids, enabled) VALUES (?, ?, ?, ?, ?, 1)'
    );

    for (const dcal of discovered.calendars) {
      const existing = existingStmt.get(account.id, dcal.href);
      if (!existing) {
        // Smart default member match by name (e.g. "Alex's Events" -> Alex)
        const matched = members.find((m) =>
          dcal.name.toLowerCase().includes(m.name.toLowerCase())
        );
        const mIds = matched ? [matched.id] : defaultMemberIds;
        insertCalStmt.run(account.id, dcal.href, dcal.name, dcal.color, JSON.stringify(mIds));
      } else {
        db.prepare('UPDATE caldav_calendars SET name = ? WHERE id = ?').run(dcal.name, existing.id);
      }
    }

    const enabledCals = db
      .prepare('SELECT * FROM caldav_calendars WHERE account_id = ? AND enabled = 1')
      .all(account.id);

    let totalEvents = 0;
    const errors = [];
    for (const cal of enabledCals) {
      const res = await syncCalDavCalendar(account, cal);
      if (res.ok) totalEvents += res.count;
      else errors.push(`${cal.name}: ${res.error}`);
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE caldav_accounts SET last_synced = ?, last_error = ? WHERE id = ?').run(
      now,
      errors.join('; '),
      account.id
    );
    return {
      ok: errors.length === 0,
      discovered: discovered.calendars.length,
      synced_calendars: enabledCals.length,
      total_events: totalEvents,
      error: errors.join('; ')
    };
  } catch (err) {
    const msg = err?.message || 'Could not connect to Apple iCloud';
    db.prepare('UPDATE caldav_accounts SET last_error = ? WHERE id = ?').run(msg, account.id);
    return { ok: false, error: msg };
  }
}

app.get('/api/caldav/accounts', (_req, res) => {
  const accounts = db.prepare('SELECT * FROM caldav_accounts ORDER BY id ASC').all();
  const cals = db.prepare('SELECT * FROM caldav_calendars ORDER BY name ASC').all();
  res.json(
    accounts.map((a) => ({
      id: a.id,
      label: a.label,
      server_url: a.server_url,
      username: a.username,
      last_synced: a.last_synced,
      last_error: a.last_error,
      enabled: Boolean(a.enabled),
      calendars: cals
        .filter((c) => c.account_id === a.id)
        .map((c) => ({
          ...c,
          enabled: Boolean(c.enabled),
          member_ids: JSON.parse(c.member_ids || '[]')
        }))
    }))
  );
});

app.post('/api/caldav/accounts', async (req, res) => {
  const {
    label = 'Apple iCloud',
    server_url = 'https://caldav.icloud.com/',
    username,
    password
  } = req.body;
  if (!username?.trim() || !password?.trim()) {
    return res.status(400).json({ error: 'Apple ID and app-specific password are required' });
  }

  // Test credentials & discover calendars BEFORE persisting so bad passwords fail cleanly!
  try {
    const discovered = await discoverCalDavCalendars({
      serverUrl: server_url,
      username: username.trim(),
      password: password.trim()
    });

    const info = db
      .prepare(
        'INSERT INTO caldav_accounts (label, server_url, username, password, calendar_home_url, enabled) VALUES (?, ?, ?, ?, ?, 1)'
      )
      .run(label.trim(), server_url.trim(), username.trim(), password.trim(), discovered.calendarHomeUrl);
    const accountId = Number(info.lastInsertRowid);
    const syncResult = await syncCalDavAccount(accountId);
    const account = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(accountId);
    const cals = db.prepare('SELECT * FROM caldav_calendars WHERE account_id = ? ORDER BY name ASC').all(accountId);
    res.status(201).json({
      account: {
        id: account.id,
        label: account.label,
        server_url: account.server_url,
        username: account.username,
        last_synced: account.last_synced,
        last_error: account.last_error,
        enabled: Boolean(account.enabled),
        calendars: cals.map((c) => ({
          ...c,
          enabled: Boolean(c.enabled),
          member_ids: JSON.parse(c.member_ids || '[]')
        }))
      },
      sync: syncResult
    });
  } catch (err) {
    res.status(401).json({ error: err?.message || 'Sign-in failed' });
  }
});

app.put('/api/caldav/accounts/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Account not found' });
  const {
    label = existing.label,
    username = existing.username,
    password = existing.password
  } = req.body;
  db.prepare('UPDATE caldav_accounts SET label = ?, username = ?, password = ? WHERE id = ?').run(
    label.trim(),
    username.trim(),
    password.trim() || existing.password,
    id
  );
  const syncResult = await syncCalDavAccount(id);
  res.json({ ok: syncResult.ok, sync: syncResult });
});

app.post('/api/caldav/accounts/:id/sync', async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Account not found' });
  const result = await syncCalDavAccount(id);
  res.json(result);
});

app.delete('/api/caldav/accounts/:id', (req, res) => {
  const id = Number(req.params.id);
  const cals = db.prepare('SELECT * FROM caldav_calendars WHERE account_id = ?').all(id);
  for (const c of cals) {
    db.prepare('DELETE FROM events WHERE caldav_calendar_id = ?').run(c.id);
    db.prepare("DELETE FROM calendars WHERE name = ? AND source = 'icloud'").run(c.name);
  }
  db.prepare('DELETE FROM caldav_accounts WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.patch('/api/caldav/calendars/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM caldav_calendars WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'iCloud calendar not found' });

  const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : existing.enabled;
  const color = req.body.color !== undefined ? req.body.color : existing.color;
  const memberIds =
    req.body.member_ids !== undefined ? JSON.stringify(req.body.member_ids) : existing.member_ids;

  db.prepare(
    'UPDATE caldav_calendars SET enabled = ?, color = ?, member_ids = ? WHERE id = ?'
  ).run(enabled, color, memberIds, id);

  const reg = db.prepare('SELECT * FROM calendars WHERE name = ?').get(existing.name);
  if (enabled) {
    if (reg) {
      db.prepare('UPDATE calendars SET color = ?, enabled = 1 WHERE id = ?').run(color, reg.id);
    } else {
      db.prepare("INSERT INTO calendars (name, color, enabled, source) VALUES (?, ?, 1, 'icloud')").run(
        existing.name,
        color
      );
    }
    const account = db.prepare('SELECT * FROM caldav_accounts WHERE id = ?').get(existing.account_id);
    const updated = db.prepare('SELECT * FROM caldav_calendars WHERE id = ?').get(id);
    if (account) await syncCalDavCalendar(account, updated);
  } else {
    db.prepare('DELETE FROM events WHERE caldav_calendar_id = ?').run(id);
    if (reg) db.prepare('DELETE FROM calendars WHERE id = ?').run(reg.id);
  }

  const finalRow = db.prepare('SELECT * FROM caldav_calendars WHERE id = ?').get(id);
  res.json({
    ...finalRow,
    enabled: Boolean(finalRow.enabled),
    member_ids: JSON.parse(finalRow.member_ids || '[]')
  });
});

// ==================== CAMERAS (SELF-HOSTED GO2RTC + DIRECT SCRYPTED) ====================
app.get('/api/cameras', (_req, res) => {
  const rows = db.prepare('SELECT * FROM cameras ORDER BY sort_order ASC, id ASC').all();
  res.json(rows.map((c) => ({ ...c, scrypted_id: c.scrypted_id || '', enabled: Boolean(c.enabled) })));
});

app.post('/api/cameras', (req, res) => {
  const {
    name,
    snapshot_url = '',
    stream_url = '',
    webrtc_ws_url = '',
    scrypted_id = '',
    provider = 'go2rtc'
  } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Camera name is required' });
  const rawScryptedId = String(scrypted_id ?? '').trim();
  const normalizedScryptedId = rawScryptedId ? validDeviceId(rawScryptedId) : '';
  if (rawScryptedId && !normalizedScryptedId) {
    return res.status(400).json({ error: 'Scrypted device ID must be numeric' });
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM cameras').get().m;
  const info = db
    .prepare(
      'INSERT INTO cameras (name, snapshot_url, stream_url, webrtc_ws_url, scrypted_id, provider, sort_order, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
    )
    .run(
      name.trim(),
      snapshot_url.trim(),
      stream_url.trim(),
      webrtc_ws_url.trim(),
      normalizedScryptedId,
      provider,
      maxOrder + 1
    );
  const created = db.prepare('SELECT * FROM cameras WHERE id = ?').get(info.lastInsertRowid);
  doorbellWatch.refresh().catch(() => undefined);
  res.status(201).json({ ...created, scrypted_id: created.scrypted_id || '', enabled: Boolean(created.enabled) });
});

app.put('/api/cameras/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM cameras WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Camera not found' });
  const {
    name = existing.name,
    snapshot_url = existing.snapshot_url,
    stream_url = existing.stream_url,
    webrtc_ws_url = existing.webrtc_ws_url || '',
    scrypted_id = existing.scrypted_id || '',
    provider = existing.provider,
    sort_order = existing.sort_order,
    enabled = existing.enabled
  } = req.body;
  const rawScryptedId = String(scrypted_id ?? '').trim();
  const normalizedScryptedId = rawScryptedId ? validDeviceId(rawScryptedId) : '';
  if (rawScryptedId && !normalizedScryptedId) {
    return res.status(400).json({ error: 'Scrypted device ID must be numeric' });
  }
  db.prepare(
    'UPDATE cameras SET name = ?, snapshot_url = ?, stream_url = ?, webrtc_ws_url = ?, scrypted_id = ?, provider = ?, sort_order = ?, enabled = ? WHERE id = ?'
  ).run(
    name.trim(),
    snapshot_url.trim(),
    stream_url.trim(),
    webrtc_ws_url.trim(),
    normalizedScryptedId,
    provider,
    Number(sort_order),
    enabled ? 1 : 0,
    id
  );
  const updated = db.prepare('SELECT * FROM cameras WHERE id = ?').get(id);
  doorbellWatch.refresh().catch(() => undefined);
  res.json({ ...updated, scrypted_id: updated.scrypted_id || '', enabled: Boolean(updated.enabled) });
});

app.delete('/api/cameras/:id', (req, res) => {
  db.prepare('DELETE FROM cameras WHERE id = ?').run(Number(req.params.id));
  doorbellWatch.refresh().catch(() => undefined);
  res.json({ ok: true });
});

app.get('/api/cameras/:id/snapshot', async (req, res) => {
  const cam = db.prepare('SELECT * FROM cameras WHERE id = ?').get(Number(req.params.id));
  if (!cam) {
    return res.status(404).json({ error: 'Camera not found' });
  }

  const deviceId = validDeviceId(cam.scrypted_id || '');
  if (deviceId) {
    const cfg = getScryptedConfig(db);
    if (!cfg) {
      return res.status(503).json({ error: 'Scrypted is not configured' });
    }
    const snap = await fetchSnapshot(cfg, deviceId, (id) => rememberMediaCoreId(db, id));
    if (!snap.ok) {
      return res.status(502).json({ error: snap.error });
    }
    res.setHeader('Content-Type', snap.type || 'image/jpeg');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.send(Buffer.from(snap.body));
  }

  if (!cam.snapshot_url) {
    return res.status(404).json({ error: 'Camera snapshot URL not configured' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const sep = cam.snapshot_url.includes('?') ? '&' : '?';
    const upstream = await fetch(`${cam.snapshot_url}${sep}_t=${Date.now()}`, {
      signal: controller.signal
    });
    if (!upstream.ok) return res.status(upstream.status).end();
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(buf);
  } catch {
    res.status(502).json({ error: 'Camera unreachable' });
  } finally {
    clearTimeout(timer);
  }
});

// ==================== TASKS (CHORES) ====================
app.get('/api/tasks', (req, res) => {
  const date = String(req.query.date || localDateStr());
  const tasks = db.prepare('SELECT * FROM tasks WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
  const completions = db
    .prepare('SELECT task_id FROM task_completions WHERE completed_date = ?')
    .all(date)
    .map((r) => r.task_id);
  const set = new Set(completions);
  res.json(
    tasks.map((t) => ({
      ...t,
      completed: set.has(t.id)
    }))
  );
});

app.post('/api/tasks', (req, res) => {
  const { member_id, member_ids, title, emoji = '✨', cadence = 'Daily', points = 5 } = req.body;
  const targets = Array.isArray(member_ids) && member_ids.length ? member_ids : member_id ? [member_id] : [];
  if (!title?.trim() || targets.length === 0) {
    return res.status(400).json({ error: 'Title and at least one member are required' });
  }
  const stmt = db.prepare(
    'INSERT INTO tasks (member_id, title, emoji, cadence, points, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const created = [];
  for (const mid of targets) {
    const maxOrder = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM tasks WHERE member_id = ?')
      .get(Number(mid)).m;
    const info = stmt.run(Number(mid), title.trim(), emoji, cadence, Number(points) || 0, maxOrder + 1);
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(info.lastInsertRowid);
    created.push({ ...row, completed: false });
  }
  res.status(201).json(created);
});

app.put('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Task not found' });
  const {
    member_id = existing.member_id,
    title = existing.title,
    emoji = existing.emoji,
    cadence = existing.cadence,
    points = existing.points
  } = req.body;
  db.prepare('UPDATE tasks SET member_id = ?, title = ?, emoji = ?, cadence = ?, points = ? WHERE id = ?').run(
    Number(member_id),
    title.trim(),
    emoji,
    cadence,
    Number(points),
    id
  );
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});

app.post('/api/tasks/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const date = String(req.body?.date || localDateStr());
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!task) return res.status(404).json({ error: 'Task not found' });

  const existing = db
    .prepare('SELECT id FROM task_completions WHERE task_id = ? AND completed_date = ?')
    .get(id, date);

  let completed;
  if (existing) {
    db.prepare('DELETE FROM task_completions WHERE id = ?').run(existing.id);
    db.prepare('UPDATE members SET stars = MAX(0, stars - ?) WHERE id = ?').run(task.points, task.member_id);
    completed = false;
  } else {
    db.prepare('INSERT INTO task_completions (task_id, completed_date) VALUES (?, ?)').run(id, date);
    db.prepare('UPDATE members SET stars = stars + ? WHERE id = ?').run(task.points, task.member_id);
    completed = true;
  }

  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(task.member_id);
  res.json({ task_id: id, completed, member });
});

app.delete('/api/tasks/:id', (req, res) => {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== REWARDS ====================
app.get('/api/rewards', (_req, res) => {
  const rewards = db.prepare('SELECT * FROM rewards ORDER BY cost ASC, id ASC').all();
  const redemptions = db
    .prepare(
      `SELECT rr.*, m.name as member_name, m.initial as member_initial, m.color_key as member_color
       FROM reward_redemptions rr
       JOIN members m ON m.id = rr.member_id
       ORDER BY rr.id DESC LIMIT 20`
    )
    .all();
  res.json({ rewards, redemptions });
});

app.post('/api/rewards', (req, res) => {
  const { title, emoji = '🎁', cost = 25, description = '' } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'Title is required' });
  const info = db
    .prepare('INSERT INTO rewards (title, emoji, cost, description) VALUES (?, ?, ?, ?)')
    .run(title.trim(), emoji, Math.max(1, Number(cost) || 10), description);
  res.status(201).json(db.prepare('SELECT * FROM rewards WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/rewards/:id', (req, res) => {
  db.prepare('DELETE FROM rewards WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/rewards/:id/redeem', (req, res) => {
  const rewardId = Number(req.params.id);
  const memberId = Number(req.body?.member_id);
  const reward = db.prepare('SELECT * FROM rewards WHERE id = ?').get(rewardId);
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!reward || !member) return res.status(404).json({ error: 'Reward or member not found' });
  if (member.stars < reward.cost) {
    return res.status(400).json({ error: `${member.name} needs ${reward.cost - member.stars} more stars` });
  }
  db.prepare('UPDATE members SET stars = stars - ? WHERE id = ?').run(reward.cost, memberId);
  db.prepare(
    'INSERT INTO reward_redemptions (reward_id, reward_title, member_id, cost) VALUES (?, ?, ?, ?)'
  ).run(reward.id, reward.title, memberId, reward.cost);
  res.json({ ok: true, member: db.prepare('SELECT * FROM members WHERE id = ?').get(memberId) });
});

// ==================== LISTS ====================
app.get('/api/lists', (_req, res) => {
  const lists = db.prepare('SELECT * FROM lists ORDER BY sort_order ASC, id ASC').all();
  const items = db
    .prepare('SELECT * FROM list_items ORDER BY checked ASC, sort_order ASC, id ASC')
    .all();
  res.json(
    lists.map((l) => ({
      ...l,
      items: items.filter((i) => i.list_id === l.id).map((i) => ({ ...i, checked: Boolean(i.checked) }))
    }))
  );
});

app.post('/api/lists', (req, res) => {
  const { title, color_key = 'yellow' } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'Title is required' });
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM lists').get().m;
  const info = db
    .prepare('INSERT INTO lists (title, color_key, sort_order) VALUES (?, ?, ?)')
    .run(title.trim(), color_key, maxOrder + 1);
  const created = db.prepare('SELECT * FROM lists WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, items: [] });
});

app.put('/api/lists/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM lists WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'List not found' });
  const { title = existing.title, color_key = existing.color_key } = req.body;
  db.prepare('UPDATE lists SET title = ?, color_key = ? WHERE id = ?').run(title.trim(), color_key, id);
  res.json(db.prepare('SELECT * FROM lists WHERE id = ?').get(id));
});

app.delete('/api/lists/:id', (req, res) => {
  db.prepare('DELETE FROM lists WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/lists/:id/items', (req, res) => {
  const listId = Number(req.params.id);
  const { text, emoji = '', section = '' } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: 'Item text is required' });
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM list_items WHERE list_id = ?')
    .get(listId).m;
  const info = db
    .prepare(
      'INSERT INTO list_items (list_id, text, emoji, checked, section, sort_order) VALUES (?, ?, ?, 0, ?, ?)'
    )
    .run(listId, text.trim(), emoji, section, maxOrder + 1);
  const item = db.prepare('SELECT * FROM list_items WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...item, checked: Boolean(item.checked) });
});

app.patch('/api/list-items/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM list_items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Item not found' });
  const text = req.body.text !== undefined ? req.body.text.trim() : existing.text;
  const emoji = req.body.emoji !== undefined ? req.body.emoji : existing.emoji;
  const checked = req.body.checked !== undefined ? (req.body.checked ? 1 : 0) : existing.checked;
  db.prepare('UPDATE list_items SET text = ?, emoji = ?, checked = ? WHERE id = ?').run(
    text,
    emoji,
    checked,
    id
  );
  const updated = db.prepare('SELECT * FROM list_items WHERE id = ?').get(id);
  res.json({ ...updated, checked: Boolean(updated.checked) });
});

app.delete('/api/list-items/:id', (req, res) => {
  db.prepare('DELETE FROM list_items WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/lists/:id/clear-checked', (req, res) => {
  db.prepare('DELETE FROM list_items WHERE list_id = ? AND checked = 1').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== RECIPES ====================
function deserializeRecipe(r) {
  return { ...r, ingredients: JSON.parse(r.ingredients || '[]') };
}

app.get('/api/recipes', (_req, res) => {
  const rows = db.prepare('SELECT * FROM recipes ORDER BY id DESC').all();
  res.json(rows.map(deserializeRecipe));
});

app.post('/api/recipes', (req, res) => {
  const {
    title,
    emoji = '🍽️',
    category = 'Dinner',
    prep_time = '30 min',
    servings = 4,
    ingredients = [],
    instructions = ''
  } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'Title is required' });
  const info = db
    .prepare(
      `INSERT INTO recipes (title, emoji, category, prep_time, servings, ingredients, instructions)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(title.trim(), emoji, category, prep_time, Number(servings) || 4, JSON.stringify(ingredients), instructions);
  res.status(201).json(deserializeRecipe(db.prepare('SELECT * FROM recipes WHERE id = ?').get(info.lastInsertRowid)));
});

app.put('/api/recipes/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Recipe not found' });
  const prev = deserializeRecipe(existing);
  const {
    title = prev.title,
    emoji = prev.emoji,
    category = prev.category,
    prep_time = prev.prep_time,
    servings = prev.servings,
    ingredients = prev.ingredients,
    instructions = prev.instructions
  } = req.body;
  db.prepare(
    `UPDATE recipes SET title = ?, emoji = ?, category = ?, prep_time = ?, servings = ?, ingredients = ?, instructions = ? WHERE id = ?`
  ).run(title.trim(), emoji, category, prep_time, Number(servings), JSON.stringify(ingredients), instructions, id);
  res.json(deserializeRecipe(db.prepare('SELECT * FROM recipes WHERE id = ?').get(id)));
});

app.delete('/api/recipes/:id', (req, res) => {
  db.prepare('DELETE FROM recipes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/recipes/:id/to-grocery', (req, res) => {
  const recipe = db.prepare('SELECT * FROM recipes WHERE id = ?').get(Number(req.params.id));
  if (!recipe) return res.status(404).json({ error: 'Recipe not found' });
  const ingredients = JSON.parse(recipe.ingredients || '[]');
  let groceryList = db
    .prepare("SELECT * FROM lists WHERE LOWER(title) LIKE '%grocery%' ORDER BY id ASC LIMIT 1")
    .get();
  if (!groceryList) {
    const info = db
      .prepare("INSERT INTO lists (title, color_key, sort_order) VALUES ('Grocery List', 'yellow', 0)")
      .run();
    groceryList = db.prepare('SELECT * FROM lists WHERE id = ?').get(info.lastInsertRowid);
  }
  const stmt = db.prepare(
    'INSERT INTO list_items (list_id, text, emoji, checked, section, sort_order) VALUES (?, ?, ?, 0, ?, ?)'
  );
  let order = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM list_items WHERE list_id = ?')
    .get(groceryList.id).m;
  for (const ing of ingredients) {
    if (!ing?.trim()) continue;
    order++;
    stmt.run(groceryList.id, ing.trim(), '', recipe.title, order);
  }
  res.json({ added: ingredients.length, list_id: groceryList.id, list_title: groceryList.title });
});

// ==================== MEALS ====================
app.get('/api/meals', (req, res) => {
  const { start, end } = req.query;
  let rows;
  if (start && end) {
    rows = db
      .prepare('SELECT * FROM meals WHERE meal_date >= ? AND meal_date <= ? ORDER BY meal_date ASC')
      .all(String(start), String(end));
  } else {
    rows = db.prepare('SELECT * FROM meals ORDER BY meal_date ASC').all();
  }
  res.json(rows);
});

app.put('/api/meals', (req, res) => {
  const { meal_date, meal_type, title, emoji = '🍽️', recipe_id = null, notes = '' } = req.body;
  if (!meal_date || !meal_type || !title?.trim()) {
    return res.status(400).json({ error: 'Date, meal type, and title are required' });
  }
  db.prepare(
    `INSERT INTO meals (meal_date, meal_type, title, emoji, recipe_id, notes)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(meal_date, meal_type) DO UPDATE SET
       title = excluded.title,
       emoji = excluded.emoji,
       recipe_id = excluded.recipe_id,
       notes = excluded.notes`
  ).run(meal_date, meal_type, title.trim(), emoji, recipe_id ? Number(recipe_id) : null, notes);
  const row = db
    .prepare('SELECT * FROM meals WHERE meal_date = ? AND meal_type = ?')
    .get(meal_date, meal_type);
  res.json(row);
});

app.delete('/api/meals/:id', (req, res) => {
  db.prepare('DELETE FROM meals WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== PHOTOS & SCREENSAVERS ====================
app.get('/api/photos', (_req, res) => {
  syncBundledScreensavers();
  const rows = db.prepare('SELECT * FROM photos ORDER BY id DESC').all();
  const links = db.prepare('SELECT album_id, photo_id FROM album_photos').all();
  const byPhoto = new Map();
  for (const l of links) {
    if (!byPhoto.has(l.photo_id)) byPhoto.set(l.photo_id, []);
    byPhoto.get(l.photo_id).push(l.album_id);
  }
  res.json(
    rows.map((p) => ({
      ...p,
      in_screensaver: Boolean(p.in_screensaver),
      album_ids: byPhoto.get(p.id) || []
    }))
  );
});

app.post('/api/photos', uploadPhoto.array('photos', 20), (req, res) => {
  const category = req.body?.category || 'photo';
  const stmt = db.prepare(
    'INSERT INTO photos (filename, url, title, category, in_screensaver) VALUES (?, ?, ?, ?, 1)'
  );
  const albumId = Number(req.body?.album_id || 0);
  const album = albumId ? db.prepare('SELECT id FROM albums WHERE id = ?').get(albumId) : null;
  const linkStmt = db.prepare(
    'INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order) VALUES (?, ?, ?)'
  );
  const created = [];
  for (const file of req.files || []) {
    const title = path
      .basename(file.originalname, path.extname(file.originalname))
      .replace(/[-_]+/g, ' ');
    const url = `/uploads/${file.filename}`;
    const info = stmt.run(file.filename, url, title, category);
    const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(info.lastInsertRowid);
    if (album) linkStmt.run(album.id, row.id, Date.now());
    created.push({
      ...row,
      in_screensaver: Boolean(row.in_screensaver),
      album_ids: album ? [album.id] : []
    });
  }
  res.status(201).json(created);
});

app.patch('/api/photos/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Photo not found' });
  const in_screensaver =
    req.body.in_screensaver !== undefined ? (req.body.in_screensaver ? 1 : 0) : existing.in_screensaver;
  const title = req.body.title !== undefined ? req.body.title : existing.title;
  db.prepare('UPDATE photos SET in_screensaver = ?, title = ? WHERE id = ?').run(in_screensaver, title, id);
  const updated = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  res.json({ ...updated, in_screensaver: Boolean(updated.in_screensaver) });
});

app.delete('/api/photos/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  if (existing && existing.url.startsWith('/uploads/')) {
    const full = path.join(UPLOADS_DIR, existing.filename);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }
  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  res.json({ ok: true });
});


// ==================== PHOTO ALBUMS ====================
function listAlbums() {
  const albums = db.prepare('SELECT * FROM albums ORDER BY name COLLATE NOCASE ASC, id ASC').all();
  const counts = db
    .prepare('SELECT album_id, COUNT(*) AS c FROM album_photos GROUP BY album_id')
    .all();
  const cover = db.prepare(`
    SELECT p.url FROM album_photos ap JOIN photos p ON p.id = ap.photo_id
    WHERE ap.album_id = ? ORDER BY ap.sort_order ASC, ap.photo_id ASC LIMIT 1
  `);
  const countMap = new Map(counts.map((r) => [r.album_id, r.c]));
  return albums.map((a) => ({
    ...a,
    photo_count: countMap.get(a.id) || 0,
    cover_url: cover.get(a.id)?.url || ''
  }));
}

function cleanAlbumName(raw) {
  return String(raw || '').trim().slice(0, 80);
}

function validPhotoIds(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return [];
  const exists = db.prepare('SELECT id FROM photos WHERE id = ?');
  return ids.filter((id) => exists.get(id));
}

app.get('/api/albums', (_req, res) => {
  res.json(listAlbums());
});

app.post('/api/albums', (req, res) => {
  const name = cleanAlbumName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'Album name is required' });
  const info = db.prepare('INSERT INTO albums (name) VALUES (?)').run(name);
  const albumId = Number(info.lastInsertRowid);
  const ids = validPhotoIds(req.body?.photo_ids);
  const link = db.prepare(
    'INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order) VALUES (?, ?, ?)'
  );
  ids.forEach((pid, i) => link.run(albumId, pid, i));
  res.status(201).json(listAlbums().find((a) => a.id === albumId));
});

app.patch('/api/albums/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM albums WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Album not found' });
  }
  const name = cleanAlbumName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'Album name is required' });
  db.prepare('UPDATE albums SET name = ? WHERE id = ?').run(name, id);
  res.json(listAlbums().find((a) => a.id === id));
});

app.delete('/api/albums/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM albums WHERE id = ?').run(id);
  // Any display that was showing this album falls back to the household default.
  const rows = db.prepare('SELECT id, profile FROM devices').all();
  const upd = db.prepare('UPDATE devices SET profile = ? WHERE id = ?');
  for (const r of rows) {
    const prof = parseProfile(r.profile);
    if (prof.screensaverSource === `album:${id}`) {
      delete prof.screensaverSource;
      upd.run(JSON.stringify(prof), r.id);
    }
  }
  if (getSettingsMap().screensaverSource === `album:${id}`) setSetting('screensaverSource', 'selected');
  res.json({ ok: true });
});

// Add (mode=add, default) or remove (mode=remove) a batch of photos.
app.post('/api/albums/:id/photos', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM albums WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Album not found' });
  }
  const ids = validPhotoIds(req.body?.photo_ids);
  if (req.body?.mode === 'remove') {
    const del = db.prepare('DELETE FROM album_photos WHERE album_id = ? AND photo_id = ?');
    ids.forEach((pid) => del.run(id, pid));
  } else {
    const base = Date.now();
    const link = db.prepare(
      'INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order) VALUES (?, ?, ?)'
    );
    ids.forEach((pid, i) => link.run(id, pid, base + i));
  }
  res.json(listAlbums().find((a) => a.id === id));
});

// ==================== DISPLAY PROFILES (PER DEVICE) ====================
const PROFILE_KEYS = {
  homeTab: (v) => typeof v === 'string' && /^[a-z]{2,12}$/.test(v),
  idleBehavior: (v) => ['household', 'screensaver', 'stay', 'return-home'].includes(v),
  idleMinutes: (v) => Number.isFinite(Number(v)) && Number(v) >= 1 && Number(v) <= 240,
  screensaverSource: (v) =>
    typeof v === 'string' && /^(household|selected|art|photos|all|album:\d+)$/.test(v),
  overlay: (v) => ['household', 'show', 'hide'].includes(v),
  awayBlackout: (v) => typeof v === 'boolean',
  nightBlackout: (v) => typeof v === 'boolean',
  nightStart: (v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v),
  nightEnd: (v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v),
  homeMode: (v) => ['household', 'custom'].includes(v),
  dashboardMode: (v) => ['household', 'custom'].includes(v),
  babyMonitorEnabled: (v) => typeof v === 'boolean',
  uiMode: (v) => ['auto', 'companion', 'wall'].includes(v)
};

function parseProfile(raw) {
  try {
    const p = JSON.parse(raw || '{}');
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}

function sanitizeProfile(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, ok] of Object.entries(PROFILE_KEYS)) {
    if (input[key] !== undefined && ok(input[key])) out[key] = input[key];
  }
  if (Array.isArray(input.homeEntities)) {
    out.homeEntities = input.homeEntities
      .filter((e) => typeof e === 'string' && /^[a-z_]+\.[\w-]+$/.test(e))
      .slice(0, 120);
  }
  if (input.homeLayout && typeof input.homeLayout === 'object') {
    out.homeLayout = sanitizeHomeLayout(input.homeLayout);
  }
  if (typeof input.dashboardLayout === 'string' && input.dashboardLayout.length <= 16000) {
    try {
      const parsed = JSON.parse(input.dashboardLayout);
      if (Array.isArray(parsed)) out.dashboardLayout = input.dashboardLayout;
    } catch {
      // ignore invalid JSON
    }
  }
  return out;
}

function deviceRow(r) {
  const raw = parseProfile(r.profile);
  const autoPairUntil = Number(raw._autoPairUntil || 0);
  const autoPairPending = Number.isFinite(autoPairUntil) && autoPairUntil > Date.now();
  const profile = { ...raw };
  delete profile._autoPairUntil;
  return { ...r, profile, autoPairPending };
}

function markDevicesForAutoPair(excludeDeviceId = '') {
  const until = Date.now() + AUTO_PAIR_TTL_MS;
  const activeDeviceIds = new Set(
    db
      .prepare("SELECT DISTINCT device_id FROM auth_sessions WHERE device_id != ''")
      .all()
      .map((r) => r.device_id)
  );
  if (excludeDeviceId) activeDeviceIds.add(excludeDeviceId);
  const rows = db.prepare('SELECT id, profile FROM devices').all();
  let count = 0;
  const upd = db.prepare('UPDATE devices SET profile = ? WHERE id = ?');
  for (const row of rows) {
    if (activeDeviceIds.has(row.id)) continue;
    const p = parseProfile(row.profile);
    p._autoPairUntil = until;
    upd.run(JSON.stringify(p), row.id);
    count += 1;
  }
  return count;
}

function validDeviceKey(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(id);
}

app.get('/api/devices', (_req, res) => {
  const rows = db.prepare('SELECT * FROM devices ORDER BY last_seen DESC').all();
  res.json(rows.map(deviceRow));
});

// Called by every display on load: registers it on first sight and returns its profile.
// If security is enabled and this already-known display was grandfathered for one-time
// auto-pairing, seamlessly issues its 5-year HttpOnly session cookie right here.
app.post('/api/devices/:id/checkin', (req, res) => {
  const id = req.params.id;
  if (!validDeviceKey(id)) return res.status(400).json({ error: 'Invalid device id' });
  const ua = String(req.get('user-agent') || '').slice(0, 300);
  const suggested = String(req.body?.suggestedName || '').trim().slice(0, 60);
  const existing = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  let autoAuthenticated = false;
  if (existing) {
    const existingProfile = parseProfile(existing.profile);
    const cfg = auth.getAuthConfig();
    if (
      cfg.enabled &&
      !auth.getSessionFromReq(req) &&
      Number(existingProfile._autoPairUntil) > Date.now()
    ) {
      delete existingProfile._autoPairUntil;
      db.prepare(
        'UPDATE devices SET last_seen = CURRENT_TIMESTAMP, user_agent = ?, profile = ? WHERE id = ?'
      ).run(ua, JSON.stringify(existingProfile), id);
      const { token } = auth.createSession({
        deviceId: id,
        label: existing.name || suggested || 'Display',
        userAgent: ua
      });
      res.setHeader('Set-Cookie', buildSessionCookie(token, isRequestHttps(req)));
      autoAuthenticated = true;
    } else {
      db.prepare('UPDATE devices SET last_seen = CURRENT_TIMESTAMP, user_agent = ? WHERE id = ?').run(ua, id);
    }
  } else {
    db.prepare('INSERT INTO devices (id, name, profile, user_agent) VALUES (?, ?, ?, ?)').run(
      id,
      suggested || 'New display',
      '{}',
      ua
    );
  }
  const row = deviceRow(db.prepare('SELECT * FROM devices WHERE id = ?').get(id));
  res.json(autoAuthenticated ? { ...row, autoAuthenticated: true } : row);
});

app.put('/api/devices/:id', (req, res) => {
  const id = req.params.id;
  if (!validDeviceKey(id)) return res.status(400).json({ error: 'Invalid device id' });
  const existing = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Display not found' });
  const name =
    req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 60) || existing.name : existing.name;
  const existingProfile = parseProfile(existing.profile);
  const profile =
    req.body?.profile !== undefined ? sanitizeProfile(req.body.profile) : { ...existingProfile };
  // Preserve server-managed auto-pair grant across normal display profile edits
  if (Number(existingProfile._autoPairUntil) > Date.now()) {
    profile._autoPairUntil = existingProfile._autoPairUntil;
  }
  db.prepare('UPDATE devices SET name = ?, profile = ? WHERE id = ?').run(name, JSON.stringify(profile), id);
  const row = deviceRow(db.prepare('SELECT * FROM devices WHERE id = ?').get(id));
  broadcastEvent('device', { id: row.id });
  res.json(row);
});

app.delete('/api/devices/:id', (req, res) => {
  db.prepare('DELETE FROM devices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== HOME ASSISTANT (SMART HOME CONTROLS) ====================
let haCache = { at: 0, states: null, error: null };
const HA_CACHE_MS = 4000;

function haConfig() {
  return getHaConfig(getSettingsMap);
}

async function getHaStates({ fresh = false } = {}) {
  const cfg = haConfig();
  if (!cfg) return { configured: false, states: [], error: null };
  if (!fresh && haCache.states && Date.now() - haCache.at < HA_CACHE_MS) {
    return { configured: true, states: haCache.states, error: null };
  }
  try {
    const states = await fetchStates(cfg);
    haCache = { at: Date.now(), states, error: null };
    return { configured: true, states, error: null };
  } catch (err) {
    haCache = { at: 0, states: null, error: err.message };
    return { configured: true, states: [], error: err.message };
  }
}

function parseHomeLayout(raw) {
  try {
    return sanitizeHomeLayout(JSON.parse(raw || '{}'));
  } catch {
    return sanitizeHomeLayout(null);
  }
}

app.get('/api/home/config', (_req, res) => {
  const s = getSettingsMap();
  res.json({
    url: s.haUrl || '',
    hasToken: Boolean(s.haToken),
    entities: parseJsonArray(s.homeEntities),
    layout: parseHomeLayout(s.homeLayout)
  });
});

app.put('/api/home/config', (req, res) => {
  const body = req.body || {};
  if (body.url !== undefined) setSetting('haUrl', normalizeHaUrl(body.url));
  // An empty token field means "keep the saved one"; clearToken removes it.
  if (body.clearToken) setSetting('haToken', '');
  else if (typeof body.token === 'string' && body.token.trim()) setSetting('haToken', body.token.trim());
  if (Array.isArray(body.entities)) {
    setSetting(
      'homeEntities',
      JSON.stringify(body.entities.filter((e) => typeof e === 'string' && /^[a-z_]+\.[\w-]+$/.test(e)))
    );
  }
  if (body.layout !== undefined) {
    setSetting('homeLayout', JSON.stringify(sanitizeHomeLayout(body.layout)));
  }
  haCache = { at: 0, states: null, error: null };
  if (body.url !== undefined || body.token || body.clearToken) haEvents.restart();
  const s = getSettingsMap();
  res.json({
    url: s.haUrl || '',
    hasToken: Boolean(s.haToken),
    entities: parseJsonArray(s.homeEntities),
    layout: parseHomeLayout(s.homeLayout)
  });
});

app.post('/api/home/test', async (_req, res) => {
  const cfg = haConfig();
  if (!cfg) return res.status(400).json({ ok: false, error: 'Add the Home Assistant URL and token first' });
  try {
    res.json(await testHomeAssistant(cfg));
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

// ?scope=pinned (default): the entities chosen for the Home tab, in chosen order.
// ?scope=controls: every controllable entity, for the picker.
// ?scope=presence: every entity usable as a presence signal.
// ?scope=wake: doors, locks, garage covers... that can wake the screens instantly.
app.get('/api/home/entities', async (req, res) => {
  const scope = String(req.query.scope || 'pinned');
  const { configured, states, error } = await getHaStates();
  if (!configured) return res.json({ configured: false, error: null, entities: [] });
  let entities;
  if (scope === 'controls') {
    entities = states.filter((e) => CONTROLLABLE_DOMAINS.includes(e.domain));
  } else if (scope === 'presence') {
    entities = states.filter((e) => PRESENCE_DOMAINS.includes(e.domain));
  } else if (scope === 'wake') {
    entities = states.filter((e) => WAKE_DOMAINS.includes(e.domain));
  } else {
    let pinned = parseJsonArray(getSettingsMap().homeEntities);
    const devId = String(req.query.deviceId || '').trim();
    if (devId && validDeviceKey(devId)) {
      const dev = db.prepare('SELECT profile FROM devices WHERE id = ?').get(devId);
      if (dev) {
        const prof = parseProfile(dev.profile);
        if (prof.homeMode === 'custom' && Array.isArray(prof.homeEntities)) {
          pinned = prof.homeEntities;
        }
      }
    }
    const byId = new Map(states.map((e) => [e.entity_id, e]));
    entities = pinned.map(
      (id) =>
        byId.get(id) || {
          entity_id: id,
          domain: id.split('.')[0],
          name: id,
          state: 'unavailable',
          available: false
        }
    );
  }
  entities.sort((a, b) => (scope === 'pinned' ? 0 : a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name)));
  res.json({ configured: true, error, entities });
});

app.get('/api/home/image/:entityId', async (req, res) => {
  const cfg = haConfig();
  if (!cfg) return res.status(400).json({ error: 'Home Assistant is not connected' });
  try {
    const { contentType, buffer } = await fetchEntityImage(cfg, req.params.entityId);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3');
    res.send(buffer);
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

app.post('/api/home/service', async (req, res) => {
  const cfg = haConfig();
  if (!cfg) return res.status(400).json({ error: 'Home Assistant is not connected' });
  const { domain, service, entity_id: entityId, data } = req.body || {};
  try {
    await callService(cfg, String(domain || ''), String(service || ''), String(entityId || ''), data);
    haCache = { at: 0, states: null, error: null };
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

// ==================== PRESENCE (AWAY BLACKOUT) ====================
const presenceTracker = createPresenceTracker({
  delayMs: 10 * 60 * 1000
});
let presenceSignals = [];

async function gatherPresenceSignals() {
  const s = getSettingsMap();
  const signals = [];
  const entityIds = parseJsonArray(s.presenceEntities);
  if (entityIds.length) {
    const { states, error } = await getHaStates();
    const byId = new Map(states.map((e) => [e.entity_id, e]));
    for (const id of entityIds) {
      const ent = byId.get(id);
      signals.push({
        id,
        source: 'home-assistant',
        label: ent?.name || id,
        state: ent ? ent.state : error ? 'unreachable' : 'missing',
        home: entityIsHome(ent)
      });
    }
  }
  const reports = db.prepare('SELECT * FROM presence_reports ORDER BY who').all();
  for (const r of reports) {
    signals.push({
      id: `report:${r.who}`,
      source: 'report',
      label: r.who,
      state: r.state,
      updated_at: r.updated_at,
      home: reportIsHome(r)
    });
  }
  return signals;
}

// Set by a wake trigger (door opened, lock unlocked...): counts as home until `until`.
let wakeHold = { until: 0, label: '', entity_id: '' };

async function refreshPresence({ immediate = false } = {}) {
  const s = getSettingsMap();
  presenceSignals = await gatherPresenceSignals();
  const result = computeHouseholdPresence({
    enabled: s.presenceEnabled === 'true',
    override: s.presenceOverride || 'auto',
    signals: presenceSignals,
    wake: wakeHold
  });
  const delayMin = Math.max(0, Math.min(240, Number(s.presenceAwayDelayMin ?? 10)));
  presenceTracker.setDelay(delayMin * 60 * 1000);
  const state = presenceTracker.update(result, {
    immediate: immediate || s.presenceOverride === 'away' || delayMin === 0
  });
  if (state.changed) broadcastEvent('presence', presenceSnapshot());
  return state;
}

function presenceSnapshot() {
  return {
    ...presenceTracker.current(),
    signals: presenceSignals,
    wake: wakeHold.until > Date.now() ? { ...wakeHold } : null,
    live: haEvents.status()
  };
}

// Every HA state change lands here within a second of HA seeing it.
function handleHaStateChanged(change) {
  const s = getSettingsMap();
  if (s.presenceEnabled !== 'true') return;
  const id = change.entity_id;
  if (parseJsonArray(s.presenceWakeEntities).includes(id) && isWakeTransition(id, change.old_state, change.new_state)) {
    const holdMin = Math.max(1, Math.min(120, Number(s.presenceWakeHoldMin ?? 15) || 15));
    wakeHold = { until: Date.now() + holdMin * 60 * 1000, label: change.name, entity_id: id };
    haCache = { at: 0, states: null, error: null };
    refreshPresence().catch(() => undefined);
  } else if (parseJsonArray(s.presenceEntities).includes(id) && change.old_state !== change.new_state) {
    haCache = { at: 0, states: null, error: null };
    refreshPresence().catch(() => undefined);
  }
}

const haEvents = createHaEventStream({
  getConfig: () => haConfig(),
  onStateChanged: handleHaStateChanged,
  log: (m) => console.log(`[ha-events] ${m}`)
});

app.get('/api/presence', async (_req, res) => {
  await refreshPresence();
  res.json(presenceSnapshot());
});

// For iPhone Shortcuts automations, Home Assistant rest_command, or anything
// else that knows when a person arrives or leaves:
//   POST /api/presence/report {"who":"Alex","state":"away"}
//   GET  /api/presence/report?who=Alex&state=home
async function handlePresenceReport(req, res) {
  const src = { ...(req.query || {}), ...(req.body || {}) };
  const who = String(src.who || '').trim().slice(0, 40);
  const raw = String(src.state || '').toLowerCase();
  const state = ['home', 'arrived', 'arrive', 'in'].includes(raw)
    ? 'home'
    : ['away', 'left', 'leave', 'out', 'not_home'].includes(raw)
      ? 'away'
      : '';
  if (!who || !state) {
    return res.status(400).json({ error: 'Send who=<name> and state=home|away' });
  }
  db.prepare(`
    INSERT INTO presence_reports (who, state, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(who) DO UPDATE SET state = excluded.state, updated_at = CURRENT_TIMESTAMP
  `).run(who, state);
  const snap = await refreshPresence();
  res.json({ ok: true, who, state, household: snap.status, away: snap.away });
}
app.post('/api/presence/report', handlePresenceReport);
app.get('/api/presence/report', handlePresenceReport);

app.delete('/api/presence/report/:who', async (req, res) => {
  db.prepare('DELETE FROM presence_reports WHERE who = ?').run(req.params.who);
  await refreshPresence();
  res.json({ ok: true });
});

// ==================== NOTES (FAMILY WHITEBOARD) ====================
app.get('/api/notes', (_req, res) => {
  const nowIso = new Date().toISOString();
  // Clean up expired notes automatically
  db.prepare("DELETE FROM notes WHERE expires_at != '' AND expires_at < ?").run(nowIso);
  const rows = db
    .prepare('SELECT * FROM notes ORDER BY pinned DESC, id DESC')
    .all();
  res.json(rows.map((n) => ({ ...n, pinned: Boolean(n.pinned) })));
});

app.post('/api/notes', (req, res) => {
  const {
    title = '',
    body,
    color_key = 'yellow',
    author = '',
    pinned = false,
    expires_hours = 0,
    expires_at = ''
  } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: 'Note text is required' });
  let expIso = expires_at;
  if (!expIso && Number(expires_hours) > 0) {
    expIso = new Date(Date.now() + Number(expires_hours) * 3600 * 1000).toISOString();
  }
  const info = db
    .prepare(
      'INSERT INTO notes (title, body, color_key, author, pinned, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(title.trim(), body.trim(), color_key, author.trim(), pinned ? 1 : 0, expIso);
  const created = db.prepare('SELECT * FROM notes WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, pinned: Boolean(created.pinned) });
});

app.put('/api/notes/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Note not found' });
  const {
    title = existing.title,
    body = existing.body,
    color_key = existing.color_key,
    author = existing.author,
    pinned = Boolean(existing.pinned),
    expires_at = existing.expires_at
  } = req.body;
  db.prepare(
    'UPDATE notes SET title = ?, body = ?, color_key = ?, author = ?, pinned = ?, expires_at = ? WHERE id = ?'
  ).run(title.trim(), body.trim(), color_key, author.trim(), pinned ? 1 : 0, expires_at, id);
  const updated = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  res.json({ ...updated, pinned: Boolean(updated.pinned) });
});

app.delete('/api/notes/:id', (req, res) => {
  db.prepare('DELETE FROM notes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== COUNTDOWNS ====================
app.get('/api/countdowns', (_req, res) => {
  const rows = db.prepare('SELECT * FROM countdowns ORDER BY target_date ASC, id ASC').all();
  res.json(rows.map((r) => ({ ...r, repeat_yearly: Boolean(r.repeat_yearly) })));
});

app.post('/api/countdowns', (req, res) => {
  const { title, target_date, emoji = '🎉', color_key = 'blue', repeat_yearly = false } = req.body;
  if (!title?.trim() || !target_date) {
    return res.status(400).json({ error: 'Title and date are required' });
  }
  const info = db
    .prepare(
      'INSERT INTO countdowns (title, target_date, emoji, color_key, repeat_yearly) VALUES (?, ?, ?, ?, ?)'
    )
    .run(title.trim(), target_date, emoji, color_key, repeat_yearly ? 1 : 0);
  const created = db.prepare('SELECT * FROM countdowns WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, repeat_yearly: Boolean(created.repeat_yearly) });
});

app.patch('/api/countdowns/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM countdowns WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Countdown not found' });
  const title = req.body.title !== undefined ? req.body.title.trim() : existing.title;
  const target_date = req.body.target_date !== undefined ? req.body.target_date : existing.target_date;
  const emoji = req.body.emoji !== undefined ? req.body.emoji : existing.emoji;
  const color_key = req.body.color_key !== undefined ? req.body.color_key : existing.color_key;
  const repeat_yearly =
    req.body.repeat_yearly !== undefined ? (req.body.repeat_yearly ? 1 : 0) : existing.repeat_yearly;
  db.prepare(
    'UPDATE countdowns SET title = ?, target_date = ?, emoji = ?, color_key = ?, repeat_yearly = ? WHERE id = ?'
  ).run(title, target_date, emoji, color_key, repeat_yearly, id);
  const updated = db.prepare('SELECT * FROM countdowns WHERE id = ?').get(id);
  res.json({ ...updated, repeat_yearly: Boolean(updated.repeat_yearly) });
});

app.delete('/api/countdowns/:id', (req, res) => {
  db.prepare('DELETE FROM countdowns WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ==================== LIVE DOORBELL SSE & DIRECT SCRYPTED WATCH ====================
const sseClients = new Set();

function broadcastDoorbell(payload) {
  broadcastEvent('doorbell', payload);
}

function broadcastEvent(name, payload) {
  const dataStr = `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(dataStr);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getBabyMonitorCameraRow() {
  const id = Number(getSettingsMap().babyMonitorCameraId || 0);
  if (!id) return null;
  const cam = db.prepare('SELECT * FROM cameras WHERE id = ?').get(id);
  return cam ? { ...cam, scrypted_id: cam.scrypted_id || '', enabled: Boolean(cam.enabled) } : null;
}

const babyMonitorTracker = createBabyMonitorTracker({
  onChange: ({ online, reason, at }) => {
    const camera = getBabyMonitorCameraRow();
    broadcastEvent('baby-monitor', {
      type: online ? 'online' : 'offline',
      online,
      reason,
      at,
      camera
    });
  }
});
babyMonitorTracker.setCameraId(Number(getSettingsMap().babyMonitorCameraId || 0) || null);

let lastBabyAudioAt = 0;

const doorbellWatch = createDoorbellWatch(
  db,
  (alert) => {
    const cam = db.prepare('SELECT * FROM cameras WHERE id = ?').get(alert.cameraId);
    broadcastDoorbell({
      kind: alert.kind,
      at: alert.at,
      camera: cam ? { ...cam, scrypted_id: cam.scrypted_id || '', enabled: Boolean(cam.enabled) } : null
    });
  },
  {
    getBabyCameraId: () => Number(getSettingsMap().babyMonitorCameraId || 0) || null,
    onOnlineChange: (cam, isOnline, meta) => {
      babyMonitorTracker.reportOnline(cam.id, isOnline, meta);
    },
    onAudioSensor: (cam) => {
      const nowMs = Date.now();
      if (nowMs - lastBabyAudioAt < 3000) return;
      lastBabyAudioAt = nowMs;
      const st = babyMonitorTracker.status();
      if (!st.online || Number(st.cameraId) !== Number(cam.id)) return;
      broadcastEvent('baby-monitor', {
        type: 'audio',
        online: true,
        at: new Date(nowMs).toISOString(),
        camera: getBabyMonitorCameraRow()
      });
    }
  }
);

app.get('/api/baby-monitor/status', (_req, res) => {
  const s = getSettingsMap();
  const camera = getBabyMonitorCameraRow();
  const st = babyMonitorTracker.status();
  res.json({
    camera,
    online: Boolean(camera && st.online),
    pendingOffline: st.pendingOffline,
    lastOnlineAt: st.lastOnlineAt,
    lastOfflineAt: st.lastOfflineAt,
    autoPopup: s.babyMonitorAutoPopup !== 'false',
    motionSensitivity: Math.max(1, Math.min(10, Number(s.babyMonitorMotionSensitivity || 5) || 5)),
    crySensitivity: Math.max(1, Math.min(10, Number(s.babyMonitorCrySensitivity || 6) || 6)),
    motionHoldSec: Math.max(1, Math.min(10, Number(s.babyMonitorMotionHoldSec || 3) || 3))
  });
});

app.get('/api/hub-events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.post('/api/doorbell', (req, res) => {
  const kind = req.body?.kind === 'motion' ? 'motion' : 'ring';
  const cameraName = req.body?.camera || req.body?.cameraName || '';
  const cameras = db.prepare('SELECT * FROM cameras ORDER BY sort_order ASC, id ASC').all();
  const matched = matchDoorbell(cameras, cameraName);
  const payload = {
    kind,
    at: new Date().toISOString(),
    camera: matched ? { ...matched, scrypted_id: matched.scrypted_id || '', enabled: Boolean(matched.enabled) } : null
  };
  broadcastDoorbell(payload);
  res.json({ ok: true, clients: sseClients.size, payload });
});

app.post('/api/doorbell/test', (req, res) => {
  const cameras = db.prepare('SELECT * FROM cameras ORDER BY sort_order ASC, id ASC').all();
  const preferred = matchDoorbell(cameras, req.body?.camera || 'Front Door');
  const kind = req.body?.kind === 'motion' ? 'motion' : 'ring';
  const payload = {
    kind,
    at: new Date().toISOString(),
    camera: preferred ? { ...preferred, scrypted_id: preferred.scrypted_id || '', enabled: Boolean(preferred.enabled) } : null,
    test: true
  };
  broadcastDoorbell(payload);
  res.json({ ok: true, clients: sseClients.size, payload });
});

// ==================== SECURITY (ONE-TIME DEVICE PAIRING) ====================
app.get('/api/auth/status', (req, res) => {
  const cfg = auth.getAuthConfig();
  const session = auth.getSessionFromReq(req);
  res.json({
    enabled: cfg.enabled,
    scope: cfg.scope,
    hasPasscode: cfg.hasPasscode,
    authenticated: !cfg.enabled || Boolean(session),
    session: session
      ? { id: session.id, label: session.label, device_id: session.device_id }
      : null
  });
});

app.post('/api/auth/login', (req, res) => {
  const cfg = auth.getAuthConfig();
  if (!cfg.hasPasscode) {
    return res.status(400).json({ error: 'No household passcode has been configured yet' });
  }
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (auth.limiter.isBlocked(ip)) {
    return res.status(429).json({ error: 'Too many passcode attempts. Please wait a few minutes.' });
  }
  const { passcode, deviceId, label } = req.body || {};
  if (!auth.verifyCurrentPasscode(passcode)) {
    auth.limiter.recordFailure(ip);
    return res.status(401).json({ error: 'Incorrect passcode' });
  }
  auth.limiter.clear(ip);
  const { id, token } = auth.createSession({
    deviceId: String(deviceId || ''),
    label: String(label || 'Device'),
    userAgent: req.get('user-agent') || ''
  });
  res.setHeader('Set-Cookie', buildSessionCookie(token, isRequestHttps(req)));
  res.json({ ok: true, authenticated: true, sessionId: id });
});

app.post('/api/auth/logout', (req, res) => {
  const session = auth.getSessionFromReq(req);
  if (session) auth.revokeSession(session.id);
  res.setHeader('Set-Cookie', buildClearSessionCookie(isRequestHttps(req)));
  res.json({ ok: true });
});

app.put('/api/auth/config', (req, res) => {
  const body = req.body || {};
  const existing = auth.getAuthConfig();
  try {
    if (typeof body.passcode === 'string' && body.passcode.trim().length > 0) {
      auth.setPasscode(body.passcode.trim());
    }
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  if (body.scope === 'sensitive' || body.scope === 'full') {
    setSetting('authScope', body.scope);
  }
  const afterPass = auth.getAuthConfig();
  let autoAuthorizedCount = 0;
  if (typeof body.enabled === 'boolean') {
    if (body.enabled && !afterPass.hasPasscode) {
      return res.status(400).json({ error: 'Set a household passcode (4+ characters) before enabling security' });
    }
    setSetting('authEnabled', body.enabled ? 'true' : 'false');
    // Auto-pair the current browser when enabling security so the user never locks themselves out
    if (body.enabled && !auth.getSessionFromReq(req)) {
      const { token } = auth.createSession({
        deviceId: String(body.deviceId || ''),
        label: String(body.label || 'Admin Browser'),
        userAgent: req.get('user-agent') || ''
      });
      res.setHeader('Set-Cookie', buildSessionCookie(token, isRequestHttps(req)));
    }
    // Automatically authorize previously connected displays/tablets/computers on their next check-in
    if (body.enabled && !existing.enabled && body.trustExisting !== false) {
      autoAuthorizedCount = markDevicesForAutoPair(String(body.deviceId || ''));
    }
    broadcastEvent('auth', { enabled: body.enabled });
  }
  const finalCfg = auth.getAuthConfig();
  res.json({
    ok: true,
    enabled: finalCfg.enabled,
    scope: finalCfg.scope,
    hasPasscode: finalCfg.hasPasscode,
    autoAuthorizedCount,
    authenticated: !finalCfg.enabled || Boolean(auth.getSessionFromReq(req)) || Boolean(body.enabled && !existing.enabled)
  });
});

app.post('/api/auth/trust-device/:id', (req, res) => {
  const id = req.params.id;
  if (!validDeviceKey(id)) return res.status(400).json({ error: 'Invalid device id' });
  const existing = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Display not found' });
  const p = parseProfile(existing.profile);
  p._autoPairUntil = Date.now() + AUTO_PAIR_TTL_MS;
  db.prepare('UPDATE devices SET profile = ? WHERE id = ?').run(JSON.stringify(p), id);
  const row = deviceRow(db.prepare('SELECT * FROM devices WHERE id = ?').get(id));
  broadcastEvent('auth', { trustDeviceId: id });
  res.json({ ok: true, device: row });
});

app.get('/api/auth/sessions', (req, res) => {
  const current = auth.getSessionFromReq(req);
  res.json({ sessions: auth.listSessions(current?.id || null) });
});

app.delete('/api/auth/sessions/:id', (req, res) => {
  auth.revokeSession(req.params.id);
  res.json({ ok: true });
});

app.post('/api/auth/pairing/request', (req, res) => {
  auth.cleanupExpiredPairings();
  const { deviceId, label } = req.body || {};
  let code = generatePairingCode();
  for (let i = 0; i < 6; i++) {
    const clash = db.prepare('SELECT code FROM auth_pairing_requests WHERE code = ?').get(code);
    if (!clash) break;
    code = generatePairingCode();
  }
  const secret = generateToken(24);
  const expiresAt = Date.now() + PAIRING_TTL_MS;
  db.prepare(
    'INSERT INTO auth_pairing_requests (code, secret_hash, device_id, label, user_agent, status, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    code,
    sha256Hex(secret),
    String(deviceId || '').slice(0, 64),
    String(label || 'New Display').trim().slice(0, 60) || 'New Display',
    String(req.get('user-agent') || '').slice(0, 300),
    'pending',
    expiresAt
  );
  res.json({ code, secret, expiresAt });
});

app.post('/api/auth/pairing/claim', (req, res) => {
  auth.cleanupExpiredPairings();
  const code = String(req.body?.code || '').replace(/\D/g, '');
  const secret = String(req.body?.secret || '');
  if (!code || !secret) return res.status(400).json({ status: 'expired' });
  const row = db.prepare('SELECT * FROM auth_pairing_requests WHERE code = ?').get(code);
  if (!row || row.expires_at < Date.now()) {
    return res.json({ status: 'expired' });
  }
  if (sha256Hex(secret) !== row.secret_hash) {
    return res.status(403).json({ error: 'Invalid pairing claim' });
  }
  if (row.status === 'pending') return res.json({ status: 'pending' });
  if (row.status === 'denied') {
    db.prepare('DELETE FROM auth_pairing_requests WHERE code = ?').run(code);
    return res.json({ status: 'denied' });
  }
  if (row.status === 'approved' && row.approved_session_token) {
    const token = row.approved_session_token;
    db.prepare('DELETE FROM auth_pairing_requests WHERE code = ?').run(code);
    res.setHeader('Set-Cookie', buildSessionCookie(token, isRequestHttps(req)));
    return res.json({ status: 'approved', authenticated: true });
  }
  res.json({ status: 'expired' });
});

app.get('/api/auth/pairing/pending', (_req, res) => {
  auth.cleanupExpiredPairings();
  const rows = db
    .prepare(
      "SELECT code, device_id, label, user_agent, expires_at, created_at FROM auth_pairing_requests WHERE status = 'pending' ORDER BY created_at DESC"
    )
    .all();
  res.json({ requests: rows });
});

app.post('/api/auth/pairing/:code/approve', (req, res) => {
  auth.cleanupExpiredPairings();
  const code = String(req.params.code || '').replace(/\D/g, '');
  const row = db.prepare('SELECT * FROM auth_pairing_requests WHERE code = ?').get(code);
  if (!row || row.status !== 'pending' || row.expires_at < Date.now()) {
    return res.status(404).json({ error: 'Pairing request not found or expired' });
  }
  const { id, token } = auth.createSession({
    deviceId: row.device_id,
    label: String(req.body?.label || row.label || 'Display'),
    userAgent: row.user_agent
  });
  db.prepare(
    "UPDATE auth_pairing_requests SET status = 'approved', approved_session_token = ? WHERE code = ?"
  ).run(token, code);
  res.json({ ok: true, sessionId: id });
});

app.post('/api/auth/pairing/:code/deny', (req, res) => {
  const code = String(req.params.code || '').replace(/\D/g, '');
  db.prepare("UPDATE auth_pairing_requests SET status = 'denied', approved_session_token = '' WHERE code = ?").run(code);
  res.json({ ok: true });
});

// ==================== PRODUCTION FRONTEND SERVE ====================
const clientDist = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      setHeaders(res, filePath) {
        const base = path.basename(filePath);
        if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    // Never serve index.html (200 text/html) for missing hashed CSS/JS/asset files:
    // returning 404 lets browsers & service workers detect stale builds and reload cleanly.
    if (req.path.startsWith('/assets/') || /\.[a-z0-9]{2,6}$/i.test(req.path)) {
      return res.status(404).type('text/plain').send('Not found');
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

if (process.env.DAYLIGHT_NO_LISTEN !== '1') {
  doorbellWatch.start().catch(() => undefined);

  // Presence: re-evaluate every minute so HA tracker changes and the away delay take effect.
  refreshPresence().catch(() => undefined);
  setInterval(() => refreshPresence().catch(() => undefined), 60 * 1000);
  // Live HA events: door/lock/garage wake triggers and instant tracker changes.
  haEvents.start();

  // Periodic iCal & Apple iCloud CalDAV background refresh (every 15 minutes)
  setInterval(async () => {
    const feeds = db.prepare('SELECT * FROM ical_feeds WHERE enabled = 1').all();
    for (const feed of feeds) {
      await syncSingleFeed(feed);
    }
    const accounts = db.prepare('SELECT id FROM caldav_accounts WHERE enabled = 1').all();
    for (const acct of accounts) {
      await syncCalDavAccount(acct.id);
    }
  }, 15 * 60 * 1000);

  const server = http.createServer(app);
  attachCameraLiveWebSocket(server, {
    getCameraById: (id) => db.prepare('SELECT * FROM cameras WHERE id = ?').get(id),
    getScryptedConfig: () => getScryptedConfig(db),
    fallbackUpgrade: tunnelCameraUpgrade,
    authorizeUpgrade: (req) => auth.isUpgradeAuthorized(req)
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Daylight API listening on http://0.0.0.0:${PORT}`);
  });
}

export { app, refreshPresence, handleHaStateChanged, syncSingleFeed, syncCalDavCalendar, broadcastDoorbell, doorbellWatch };
