// Home Assistant bridge.
//
// The wall displays never talk to Home Assistant directly: the long-lived token
// stays on this server, and browsers only see the trimmed entity summaries and a
// short whitelist of services below. Anything paired into HA (natively, through
// the HomeKit Device integration, or via Homebridge) shows up here.

export const CONTROLLABLE_DOMAINS = [
  'light',
  'switch',
  'fan',
  'climate',
  'lock',
  'cover',
  'scene',
  'script',
  'input_boolean',
  'media_player',
  'alarm_control_panel',
  'vacuum',
  'ev_charger',
  'button'
];

export const PRESENCE_DOMAINS = ['person', 'device_tracker', 'binary_sensor', 'input_boolean'];

// domain -> services a wall display may call. Anything else is refused, so a
// compromised tablet cannot, say, call `homeassistant.stop` or disarm via an
// arbitrary service name.
export const ALLOWED_SERVICES = {
  light: ['turn_on', 'turn_off', 'toggle'],
  switch: ['turn_on', 'turn_off', 'toggle'],
  fan: ['turn_on', 'turn_off', 'toggle', 'set_percentage'],
  climate: ['set_temperature', 'set_hvac_mode', 'set_fan_mode', 'turn_on', 'turn_off'],
  lock: ['lock'],
  cover: ['open_cover', 'close_cover', 'stop_cover', 'set_cover_position'],
  scene: ['turn_on'],
  script: ['turn_on'],
  input_boolean: ['turn_on', 'turn_off', 'toggle'],
  media_player: ['media_play_pause', 'turn_on', 'turn_off', 'volume_up', 'volume_down'],
  alarm_control_panel: ['alarm_arm_home', 'alarm_arm_away'],
  vacuum: ['start', 'pause', 'stop', 'return_to_base'],
  button: ['press']
};

// Service data keys a client may pass through; everything else is dropped.
const ALLOWED_DATA_KEYS = [
  'brightness_pct',
  'color_temp_kelvin',
  'rgb_color',
  'hs_color',
  'effect',
  'transition',
  'temperature',
  'target_temp_low',
  'target_temp_high',
  'hvac_mode',
  'fan_mode',
  'percentage',
  'position'
];

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function sanitizeHomeLayout(raw) {
  const out = { meta: {}, groupByRoom: false };
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.groupByRoom === 'boolean') out.groupByRoom = raw.groupByRoom;
  if (raw.meta && typeof raw.meta === 'object') {
    for (const [id, entry] of Object.entries(raw.meta)) {
      if (!/^[a-z_]+\.[\w-]+$/.test(id) || !entry || typeof entry !== 'object') continue;
      const clean = {};
      if (typeof entry.label === 'string' && entry.label.trim()) clean.label = entry.label.trim().slice(0, 60);
      if (typeof entry.icon === 'string' && /^[a-z0-9_-]{1,32}$/.test(entry.icon)) clean.icon = entry.icon;
      if (typeof entry.asLight === 'boolean') clean.asLight = entry.asLight;
      if (typeof entry.hidden === 'boolean') clean.hidden = entry.hidden;
      if (entry.size === 'sm' || entry.size === 'wide') clean.size = entry.size;
      if (typeof entry.colSpan === 'number' && Number.isFinite(entry.colSpan)) {
        clean.colSpan = Math.max(2, Math.min(12, Math.round(entry.colSpan)));
      }
      if (typeof entry.rowSpan === 'number' && Number.isFinite(entry.rowSpan)) {
        clean.rowSpan = Math.max(1, Math.min(10, Math.round(entry.rowSpan)));
      }
      if (typeof entry.height === 'number' && Number.isFinite(entry.height)) {
        clean.height = Math.max(110, Math.min(760, Math.round(entry.height)));
      }
      if ([0, 90, 180, 270].includes(entry.mapRotation)) clean.mapRotation = entry.mapRotation;
      if (typeof entry.mapZoom === 'number' && Number.isFinite(entry.mapZoom)) {
        clean.mapZoom = Math.max(0.6, Math.min(3.0, Math.round(entry.mapZoom * 100) / 100));
      }
      if (typeof entry.showVacuumWhenDocked === 'boolean') {
        clean.showVacuumWhenDocked = entry.showVacuumWhenDocked;
      }
      if (typeof entry.zoomWhenStuck === 'boolean') {
        clean.zoomWhenStuck = entry.zoomWhenStuck;
      }
      if (typeof entry.room === 'string' && entry.room.trim()) clean.room = entry.room.trim().slice(0, 40);
      if (Object.keys(clean).length > 0) out.meta[id] = clean;
    }
  }
  return out;
}

export function normalizeHaUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return `http://${s}`;
  return s;
}

export function getHaConfig(getSettingsMap) {
  const s = getSettingsMap();
  const url = normalizeHaUrl(s.haUrl);
  const token = String(s.haToken || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isServiceAllowed(domain, service) {
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_SERVICES, domain)) return false;
  return ALLOWED_SERVICES[domain].includes(service);
}

export function sanitizeServiceData(data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  for (const key of ALLOWED_DATA_KEYS) {
    if (data[key] === undefined) continue;
    if (key === 'hvac_mode') {
      if (typeof data[key] === 'string' && /^[a-z_]{1,20}$/.test(data[key])) out[key] = data[key];
      continue;
    }
    if (key === 'fan_mode') {
      if (typeof data[key] === 'string' && /^[a-zA-Z0-9_\- ]{1,32}$/.test(data[key])) out[key] = data[key];
      continue;
    }
    if (key === 'effect') {
      if (typeof data[key] === 'string') {
        const s = data[key].replace(/[\x00-\x1f]/g, '').trim().slice(0, 64);
        if (s) out[key] = s;
      }
      continue;
    }
    if (key === 'rgb_color') {
      if (Array.isArray(data[key]) && data[key].length === 3) {
        const nums = data[key].map((v) => Number(v));
        if (nums.every((n) => Number.isFinite(n))) {
          out[key] = nums.map((n) => Math.max(0, Math.min(255, Math.round(n))));
        }
      }
      continue;
    }
    if (key === 'hs_color') {
      if (Array.isArray(data[key]) && data[key].length === 2) {
        const h = Number(data[key][0]);
        const s = Number(data[key][1]);
        if (Number.isFinite(h) && Number.isFinite(s)) {
          out[key] = [
            Math.max(0, Math.min(360, Math.round(h))),
            Math.max(0, Math.min(100, Math.round(s)))
          ];
        }
      }
      continue;
    }
    const n = Number(data[key]);
    if (!Number.isFinite(n)) continue;
    if (key === 'brightness_pct' || key === 'percentage' || key === 'position') {
      out[key] = Math.max(0, Math.min(100, n));
    } else if (key === 'color_temp_kelvin') {
      out[key] = Math.max(1000, Math.min(12000, Math.round(n)));
    } else if (key === 'transition') {
      out[key] = Math.max(0, Math.min(60, n));
    } else {
      out[key] = n;
    }
  }
  return out;
}

/** Trim a raw HA state object down to what the wall display renders. */
export function summarizeEntity(st) {
  const entity_id = String(st.entity_id || '');
  const domain = entity_id.split('.')[0];
  const a = st.attributes || {};
  const summary = {
    entity_id,
    domain,
    name: decodeHtmlEntities(a.friendly_name || entity_id),
    state: st.state,
    // Stateless entities (buttons, scenes) report 'unknown' until first used.
    available:
      st.state !== 'unavailable' &&
      (st.state !== 'unknown' || ['button', 'scene', 'script'].includes(domain)),
    last_changed: st.last_changed || null
  };
  if (a.device_class) {
    summary.device_class = a.device_class;
  } else if (domain === 'binary_sensor') {
    summary.device_class = null;
  }
  if (domain === 'light') {
    summary.brightness_pct =
      typeof a.brightness === 'number' ? Math.round((a.brightness / 255) * 100) : null;
    const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
    summary.supported_color_modes = modes;
    summary.color_mode = a.color_mode || null;
    summary.dimmable = modes.some((m) => m !== 'onoff') || typeof a.brightness === 'number';
    summary.supports_color_temp =
      modes.includes('color_temp') ||
      typeof a.color_temp_kelvin === 'number' ||
      typeof a.min_color_temp_kelvin === 'number';
    summary.supports_color =
      modes.some((m) => ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'].includes(m)) ||
      Array.isArray(a.rgb_color) ||
      Array.isArray(a.hs_color);
    summary.color_temp_kelvin =
      typeof a.color_temp_kelvin === 'number'
        ? Math.round(a.color_temp_kelvin)
        : typeof a.color_temp === 'number' && a.color_temp > 0
          ? Math.round(1000000 / a.color_temp)
          : null;
    summary.min_color_temp_kelvin =
      typeof a.min_color_temp_kelvin === 'number'
        ? Math.round(a.min_color_temp_kelvin)
        : typeof a.max_mireds === 'number' && a.max_mireds > 0
          ? Math.round(1000000 / a.max_mireds)
          : 2000;
    summary.max_color_temp_kelvin =
      typeof a.max_color_temp_kelvin === 'number'
        ? Math.round(a.max_color_temp_kelvin)
        : typeof a.min_mireds === 'number' && a.min_mireds > 0
          ? Math.round(1000000 / a.min_mireds)
          : 6500;
    if (Array.isArray(a.rgb_color) && a.rgb_color.length === 3) summary.rgb_color = a.rgb_color;
    if (Array.isArray(a.hs_color) && a.hs_color.length === 2) summary.hs_color = a.hs_color;
    if (Array.isArray(a.effect_list) && a.effect_list.length > 0) summary.effect_list = a.effect_list;
    if (typeof a.effect === 'string' && a.effect) summary.effect = a.effect;
  }
  if (domain === 'climate') {
    summary.current_temperature = a.current_temperature ?? null;
    summary.target_temperature = a.temperature ?? null;
    summary.target_temp_low = a.target_temp_low ?? null;
    summary.target_temp_high = a.target_temp_high ?? null;
    summary.hvac_modes = Array.isArray(a.hvac_modes) ? a.hvac_modes : [];
    summary.hvac_action = a.hvac_action || null;
    summary.min_temp = a.min_temp ?? null;
    summary.max_temp = a.max_temp ?? null;
    summary.unit = a.temperature_unit || null;
    summary.humidity = a.current_humidity ?? null;
    if (Array.isArray(a.fan_modes) && a.fan_modes.length > 0) summary.fan_modes = a.fan_modes;
    if (typeof a.fan_mode === 'string') summary.fan_mode = a.fan_mode;
  }
  if (domain === 'cover') {
    if (typeof a.current_position === 'number') summary.current_position = a.current_position;
  }
  if (domain === 'fan') {
    summary.percentage = a.percentage ?? null;
  }
  if (domain === 'media_player') {
    summary.media_title = a.media_title || '';
    summary.source = a.source || '';
  }
  if (domain === 'vacuum') {
    summary.battery_level = a.battery_level ?? null;
  }
  if (domain === 'person' || domain === 'device_tracker') {
    summary.source_type = a.source_type || null;
  }
  return summary;
}

async function haFetch(cfg, pathname, init = {}, fetchImpl = fetch) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(`${cfg.url}${pathname}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
        ...(init.headers || {})
      }
    });
    if (res.status === 401) throw new Error('Home Assistant rejected the access token (401)');
    if (!res.ok) throw new Error(`Home Assistant returned HTTP ${res.status}`);
    return res.json();
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('Home Assistant did not answer within 8s');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function numState(st) {
  if (!st || st.state === 'unknown' || st.state === 'unavailable') return null;
  const n = Number(st.state);
  return Number.isFinite(n) ? n : null;
}

function validStrState(st) {
  if (!st || st.state === 'unknown' || st.state === 'unavailable') return null;
  const s = String(st.state || '').trim();
  return s || null;
}

/**
 * Enrich summarized HA states with sibling telemetry:
 *  - Vacuum cards get battery, live floor plan image entity, current room, progress, area, alerts
 *  - Tesla Wall Connector (and any EV car sensor group) is synthesized into a clean `ev_charger.*` entity
 */
export function enrichHomeSummaries(rawStates, summaries) {
  if (!Array.isArray(rawStates) || !Array.isArray(summaries)) return summaries;
  const byId = new Map(rawStates.map((st) => [String(st.entity_id || ''), st]));

  // 1. Enrich vacuum entities with sibling sensors & live map image
  for (const s of summaries) {
    if (s.domain !== 'vacuum') continue;
    const slug = s.entity_id.slice('vacuum.'.length);
    const bat = numState(byId.get(`sensor.${slug}_battery`));
    if (s.battery_level == null && bat != null) s.battery_level = Math.round(bat);

    const room = validStrState(byId.get(`sensor.${slug}_current_room`));
    if (room) s.current_room = room;

    const statusDetail = validStrState(byId.get(`sensor.${slug}_status`));
    if (statusDetail) s.status_detail = statusDetail;

    const progress = numState(byId.get(`sensor.${slug}_cleaning_progress`));
    if (progress != null) s.cleaning_progress = Math.round(progress);

    const area = numState(byId.get(`sensor.${slug}_cleaning_area`));
    if (area != null) s.cleaning_area = Math.round(area * 10) / 10;

    const cleanTime = numState(byId.get(`sensor.${slug}_cleaning_time`));
    if (cleanTime != null) s.cleaning_time = Math.round(cleanTime);

    const chargingSt = byId.get(`binary_sensor.${slug}_charging`);
    if (chargingSt) s.charging = chargingSt.state === 'on';

    const mopSt = byId.get(`binary_sensor.${slug}_mop_attached`);
    if (mopSt) s.mop_attached = mopSt.state === 'on';

    const vacErr = validStrState(byId.get(`sensor.${slug}_vacuum_error`));
    if (vacErr && vacErr.toLowerCase() !== 'none' && vacErr.toLowerCase() !== 'ok') {
      s.vacuum_error = vacErr;
    }
    const dockErr = validStrState(byId.get(`sensor.${slug}_dock_dock_error`));
    if (dockErr && dockErr.toLowerCase() !== 'none' && dockErr.toLowerCase() !== 'ok') {
      s.dock_error = dockErr;
    }

    const alerts = [];
    if (s.vacuum_error) alerts.push(s.vacuum_error.replace(/_/g, ' '));
    if (s.dock_error) alerts.push(`Dock: ${s.dock_error.replace(/_/g, ' ')}`);
    if (byId.get(`binary_sensor.${slug}_water_shortage`)?.state === 'on') alerts.push('Low water');
    if (byId.get(`binary_sensor.${slug}_dock_dirty_water_box`)?.state === 'on') alerts.push('Empty dirty water');
    if (byId.get(`binary_sensor.${slug}_dock_clean_water_box`)?.state === 'on') alerts.push('Refill clean water');
    if (alerts.length) s.alerts = alerts;

    const mapImg = rawStates.find(
      (st) =>
        typeof st.entity_id === 'string' &&
        st.entity_id.startsWith(`image.${slug}_`) &&
        st.attributes?.entity_picture
    );
    if (mapImg) {
      s.map_entity_id = mapImg.entity_id;
      s.map_updated_at = mapImg.state || mapImg.last_changed || null;
    }
  }

  // 2. Synthesize Tesla Wall Connector into a clean `ev_charger.tesla_wall_connector` entity
  const twcStatus = byId.get('sensor.tesla_wall_connector_status');
  if (twcStatus) {
    const connected = byId.get('binary_sensor.tesla_wall_connector_vehicle_connected')?.state === 'on';
    const contactor = byId.get('binary_sensor.tesla_wall_connector_contactor_closed')?.state === 'on';
    const findNum = (...ids) => {
      for (const id of ids) {
        const v = numState(byId.get(id));
        if (v != null) return v;
      }
      return null;
    };
    const powerKw = findNum(
      'sensor.garage_tesla_wall_connector_total_power',
      'sensor.tesla_wall_connector_total_power'
    );
    const currentA = findNum(
      'sensor.garage_tesla_wall_connector_vehicle_current',
      'sensor.tesla_wall_connector_vehicle_current'
    );
    const voltageV = findNum('sensor.tesla_wall_connector_grid_voltage');
    const sessionKwh = findNum('sensor.tesla_wall_connector_session_energy');
    const lifetimeKwh = findNum('sensor.tesla_wall_connector_energy');
    const handleTempSt = byId.get('sensor.tesla_wall_connector_handle_temperature');
    const handleTemp = numState(handleTempSt);

    const rawStatus = validStrState(twcStatus) || (connected ? 'connected' : 'not_connected');
    const isCharging =
      contactor ||
      rawStatus === 'charging' ||
      rawStatus === 'charging_reduced' ||
      (powerKw != null && powerKw > 0.2);

    summaries.push({
      entity_id: 'ev_charger.tesla_wall_connector',
      domain: 'ev_charger',
      name: 'Tesla Wall Connector',
      state: isCharging ? 'charging' : connected ? 'connected' : 'disconnected',
      available: twcStatus.state !== 'unavailable',
      last_changed: twcStatus.last_changed || null,
      ev_kind: 'wall_connector',
      charger_status: rawStatus,
      vehicle_connected: connected,
      charging: isCharging,
      charge_rate_kw: powerKw != null ? Math.round(powerKw * 10) / 10 : null,
      current_a: currentA != null ? Math.round(currentA * 10) / 10 : null,
      voltage_v: voltageV != null ? Math.round(voltageV) : null,
      session_kwh: sessionKwh != null ? Math.round(sessionKwh * 10) / 10 : null,
      lifetime_kwh: lifetimeKwh != null ? Math.round(lifetimeKwh) : null,
      handle_temp: handleTemp != null ? Math.round(handleTemp) : null,
      handle_temp_unit: handleTempSt?.attributes?.unit_of_measurement || '°F'
    });
  }

  // 3. Auto-detect any EV / Tesla vehicle integrations (Tesla Fleet, Tessie, Teslemetry, etc.)
  const vacuumSlugs = new Set(summaries.filter((s) => s.domain === 'vacuum').map((s) => s.entity_id.slice('vacuum.'.length)));
  const seenVehicles = new Set();
  for (const st of rawStates) {
    const id = String(st.entity_id || '');
    const m = id.match(/^sensor\.([\w-]+)_(?:battery_level|battery)$/);
    if (!m) continue;
    const prefix = m[1];
    if (seenVehicles.has(prefix) || vacuumSlugs.has(prefix) || prefix.includes('iphone') || prefix.includes('ipad')) continue;
    const chargeLimitSt =
      byId.get(`number.${prefix}_charge_limit`) || byId.get(`sensor.${prefix}_charge_limit`);
    const chargingSt =
      byId.get(`binary_sensor.${prefix}_charging`) || byId.get(`sensor.${prefix}_charging`);
    const timeToFullSt =
      byId.get(`sensor.${prefix}_time_to_full_charge`) ||
      byId.get(`sensor.${prefix}_charging_time_left`) ||
      byId.get(`sensor.${prefix}_charge_time_remaining`);
    const rangeSt =
      byId.get(`sensor.${prefix}_battery_range`) || byId.get(`sensor.${prefix}_range`);
    const powerSt =
      byId.get(`sensor.${prefix}_charger_power`) || byId.get(`sensor.${prefix}_charging_power`);
    const rateSt =
      byId.get(`sensor.${prefix}_charging_rate`) || byId.get(`sensor.${prefix}_charge_rate`);

    if (!chargeLimitSt && !timeToFullSt && !powerSt && !rateSt) continue;
    seenVehicles.add(prefix);

    const bat = numState(st);
    const limit = numState(chargeLimitSt);
    const powerKw = numState(powerSt);
    const range = numState(rangeSt);
    const isCharging =
      chargingSt?.state === 'on' ||
      chargingSt?.state === 'Charging' ||
      (powerKw != null && powerKw > 0.2);
    const friendlyBase = decodeHtmlEntities(st.attributes?.friendly_name || prefix)
      .replace(/\s*(battery level|battery)\s*$/i, '')
      .trim();

    summaries.push({
      entity_id: `ev_charger.${prefix}`,
      domain: 'ev_charger',
      name: friendlyBase || prefix,
      state: isCharging ? 'charging' : 'idle',
      available: st.state !== 'unavailable',
      last_changed: st.last_changed || null,
      ev_kind: 'vehicle',
      battery_level: bat != null ? Math.round(bat) : null,
      charge_limit: limit != null ? Math.round(limit) : null,
      range_miles: range != null ? Math.round(range) : null,
      range_unit: rangeSt?.attributes?.unit_of_measurement || 'mi',
      charging: isCharging,
      charge_rate_kw: powerKw != null ? Math.round(powerKw * 10) / 10 : null,
      charge_rate_mph: numState(rateSt) != null ? Math.round(numState(rateSt)) : null,
      time_to_full: validStrState(timeToFullSt)
    });
  }

  return summaries;
}

export async function fetchStates(cfg, fetchImpl = fetch) {
  const raw = await haFetch(cfg, '/api/states', {}, fetchImpl);
  if (!Array.isArray(raw)) return [];
  return enrichHomeSummaries(raw, raw.map(summarizeEntity));
}

export async function fetchEntityImage(cfg, entityId, fetchImpl = fetch) {
  const id = String(entityId || '').trim();
  if (!/^(image|camera)\.[\w-]+$/.test(id)) {
    throw Object.assign(new Error('Invalid image entity_id'), { status: 400 });
  }
  const st = await haFetch(cfg, `/api/states/${encodeURIComponent(id)}`, {}, fetchImpl);
  const pic = String(st?.attributes?.entity_picture || '');
  if (!/^\/api\/(image_proxy|camera_proxy)\//.test(pic)) {
    throw Object.assign(new Error('Entity has no proxyable image'), { status: 404 });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(`${cfg.url}${pic}`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${cfg.token}` }
    });
    if (!res.ok) throw Object.assign(new Error(`Image fetch returned HTTP ${res.status}`), { status: 502 });
    const contentType = res.headers.get('content-type') || 'image/png';
    const buffer = Buffer.from(await res.arrayBuffer());
    return { contentType, buffer };
  } finally {
    clearTimeout(timer);
  }
}

export async function testHomeAssistant(cfg, fetchImpl = fetch) {
  const info = await haFetch(cfg, '/api/config', {}, fetchImpl);
  return {
    ok: true,
    location_name: info.location_name || '',
    version: info.version || ''
  };
}

export async function callService(cfg, domain, service, entityId, data, fetchImpl = fetch) {
  if (!isServiceAllowed(domain, service)) {
    throw Object.assign(new Error(`${domain}.${service} is not allowed from a wall display`), {
      status: 400
    });
  }
  if (!entityId || String(entityId).split('.')[0] !== domain) {
    throw Object.assign(new Error('entity_id must belong to the service domain'), { status: 400 });
  }
  const body = { entity_id: entityId, ...sanitizeServiceData(data) };
  await haFetch(
    cfg,
    `/api/services/${domain}/${service}`,
    { method: 'POST', body: JSON.stringify(body) },
    fetchImpl
  );
  return { ok: true };
}
