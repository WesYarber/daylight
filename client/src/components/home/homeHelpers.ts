import type { HomeControlMeta, HomeEntity } from '../../types';

export type RoutineIconKind =
  | 'vac_mop'
  | 'mop'
  | 'night'
  | 'intensive'
  | 'hard_surface'
  | 'rooms'
  | 'full_vac';

const LIGHT_NAME_RE = /\b(lamp|light|lights|bulb|sconce|chandelier|strip|led|tree|lantern|glow|neon)\b/i;

export function isEntityActive(e: HomeEntity): boolean {
  return [
    'on',
    'open',
    'opening',
    'playing',
    'heat',
    'cool',
    'heat_cool',
    'auto',
    'cleaning',
    'returning'
  ].includes(e.state);
}

export function isLightLike(e: HomeEntity, meta?: HomeControlMeta): boolean {
  if (e.domain === 'light') return true;
  if (meta?.asLight === true) return true;
  if (meta?.asLight === false) return false;
  if (e.domain === 'switch' || e.domain === 'input_boolean') {
    const label = meta?.label || e.name;
    if (LIGHT_NAME_RE.test(label) || LIGHT_NAME_RE.test(e.entity_id)) return true;
  }
  return false;
}

export function getDisplayName(e: HomeEntity, meta?: HomeControlMeta): string {
  const custom = meta?.label?.trim();
  return custom || e.name;
}

export function prettyEntityState(e: HomeEntity): string {
  if (!e.available) return 'Unavailable';
  if (e.domain === 'light' && e.state === 'on') {
    const parts: string[] = [];
    if (e.brightness_pct != null) parts.push(`${e.brightness_pct}%`);
    else parts.push('On');
    if (e.color_temp_kelvin != null && e.color_mode === 'color_temp') {
      parts.push(`${e.color_temp_kelvin}K`);
    }
    return parts.join(' · ');
  }
  if (e.domain === 'fan' && e.state === 'on' && e.percentage != null) {
    return `${e.percentage}%`;
  }
  if (e.domain === 'cover') {
    if (e.current_position != null && e.state === 'open' && e.current_position < 100) {
      return `Open · ${e.current_position}%`;
    }
    return e.state.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }
  if (e.domain === 'scene' || e.domain === 'script' || e.domain === 'button') return 'Tap to run';
  if (e.domain === 'vacuum') {
    const s = e.state.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    return e.battery_level != null ? `${s} · ${e.battery_level}%` : s;
  }
  if (e.domain === 'ev_charger') {
    if (e.charging) return e.charge_rate_kw != null ? `Charging · ${e.charge_rate_kw} kW` : 'Charging';
    if (e.vehicle_connected) return 'Plugged In';
    return e.battery_level != null ? `${e.battery_level}%` : 'Unplugged';
  }
  if (e.domain === 'media_player') {
    if (e.state === 'playing' && e.media_title) return e.media_title;
    return e.state.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }
  if (e.domain === 'alarm_control_panel') {
    return e.state.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }
  return e.state.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** Approximate warm-to-cool RGB color for a color temperature in Kelvin. */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const temp = Math.max(1000, Math.min(12000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b)))
  ];
}

export function rgbCss(rgb: [number, number, number], alpha = 1): string {
  return alpha >= 1
    ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
    : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/** Returns an RGB tuple representing a light's active hue/warmth for glowing accents. */
export function getLightAccentRgb(e: HomeEntity): [number, number, number] {
  if (e.rgb_color && e.rgb_color.length === 3 && e.color_mode !== 'color_temp') {
    return e.rgb_color;
  }
  if (e.color_temp_kelvin != null) {
    return kelvinToRgb(e.color_temp_kelvin);
  }
  return [245, 158, 11]; // Warm amber-gold default
}

/** Returns true if a button entity belongs to the given vacuum as a cleaning routine. */
export function isVacuumRoutineFor(button: HomeEntity, vacuum: HomeEntity): boolean {
  if (button.domain !== 'button' || vacuum.domain !== 'vacuum') return false;
  const vacSlug = vacuum.entity_id.slice('vacuum.'.length);
  const btnSlug = button.entity_id.slice('button.'.length);
  const matchesSlug = btnSlug.startsWith(`${vacSlug}_`);
  const matchesName =
    button.name.toLowerCase().startsWith(`${vacuum.name.toLowerCase()} `) &&
    button.name.length > vacuum.name.length + 1;
  if (!matchesSlug && !matchesName) return false;
  // Ignore diagnostic/maintenance buttons like "resolve_dock_error", "restart", "identify"
  if (/(resolve_dock_error|error|restart|update|identify|reset)/i.test(btnSlug)) {
    return false;
  }
  return true;
}

export function stripParentPrefix(childName: string, parentName: string): string {
  if (
    parentName &&
    childName.toLowerCase().startsWith(`${parentName.toLowerCase()} `) &&
    childName.length > parentName.length + 1
  ) {
    return childName.slice(parentName.length + 1).trim();
  }
  return childName;
}

export function getRoutineIconKind(name: string): RoutineIconKind {
  const n = name.toLowerCase();
  if (n.includes('night') || n.includes('quiet') || n.includes('sleep')) return 'night';
  if ((n.includes('vac') || n.includes('sweep')) && n.includes('mop')) return 'vac_mop';
  if (n.includes('mop') || n.includes('wash')) return 'mop';
  if (n.includes('intensive') || n.includes('deep') || n.includes('max') || n.includes('turbo'))
    return 'intensive';
  if (n.includes('hard') || n.includes('tile') || n.includes('wood') || n.includes('floor'))
    return 'hard_surface';
  if (n.includes('bedroom') || n.includes('kitchen') || n.includes('living') || n.includes('room'))
    return 'rooms';
  return 'full_vac';
}

export interface GroupedHomeEntities {
  topLevel: HomeEntity[];
  vacuumRoutines: Record<string, HomeEntity[]>;
  nestedIds: Set<string>;
}

/**
 * Nests routine button entities inside their parent vacuum entity so the
 * Home tab stays clean and Roborock routines live inside the Roborock card.
 */
export function groupVacuumRoutines(entities: HomeEntity[]): GroupedHomeEntities {
  const vacuums = entities.filter((e) => e.domain === 'vacuum');
  const vacuumRoutines: Record<string, HomeEntity[]> = {};
  const nestedIds = new Set<string>();

  for (const v of vacuums) {
    vacuumRoutines[v.entity_id] = [];
  }

  for (const e of entities) {
    if (e.domain !== 'button') continue;
    const parent = vacuums.find((v) => isVacuumRoutineFor(e, v));
    if (parent) {
      vacuumRoutines[parent.entity_id].push(e);
      nestedIds.add(e.entity_id);
    }
  }

  const topLevel = entities.filter((e) => !nestedIds.has(e.entity_id));
  return { topLevel, vacuumRoutines, nestedIds };
}

export function resolveEntityIconKey(e: HomeEntity, meta?: HomeControlMeta): string {
  if (meta?.icon) return meta.icon;
  const hay = `${e.entity_id} ${meta?.label || e.name}`.toLowerCase();

  if (e.domain === 'climate') return 'thermostat';
  if (e.domain === 'vacuum') return 'vacuum';
  if (e.domain === 'ev_charger') return 'ev_charger';
  if (e.domain === 'cover') {
    if (e.device_class === 'garage' || hay.includes('garage')) return 'garage';
    return 'blinds';
  }
  if (e.domain === 'lock') return 'lock';
  if (e.domain === 'alarm_control_panel') return 'shield';
  if (e.domain === 'fan') return 'fan';
  if (e.domain === 'scene') return 'sparkles';
  if (e.domain === 'script') return 'play';
  if (e.domain === 'button') return 'bolt';
  if (e.domain === 'ev_charger') {
    if (e.charging) return e.charge_rate_kw != null ? `Charging · ${e.charge_rate_kw} kW` : 'Charging';
    if (e.vehicle_connected) return 'Plugged In';
    return e.battery_level != null ? `${e.battery_level}%` : 'Unplugged';
  }
  if (e.domain === 'media_player') {
    if (hay.includes('homepod') || hay.includes('speaker') || hay.includes('sonos')) return 'speaker';
    return 'tv';
  }

  // Smart semantic icons for lights & switches
  if (hay.includes('tree') || hay.includes('christmas')) return 'tree';
  if (hay.includes('grow') || hay.includes('plant')) return 'grow_lamp';
  if (hay.includes('string') || hay.includes('fairy') || hay.includes('patio')) return 'string_lights';
  if (hay.includes('shelf') || hay.includes('strip') || hay.includes('led') || hay.includes('cabinet'))
    return 'light_strip';
  if (hay.includes('floor') && hay.includes('lamp')) return 'floor_lamp';
  if (hay.includes('lamp') || hay.includes('desk')) return 'table_lamp';
  if (hay.includes('ceiling') || hay.includes('chandelier') || hay.includes('kitchen')) return 'ceiling_light';
  if (hay.includes('fan')) return 'fan';
  if (hay.includes('keyboard')) return 'plug';
  if (e.domain === 'light' || meta?.asLight) return 'bulb';
  if (e.device_class === 'outlet' || hay.includes('plug') || hay.includes('outlet')) return 'plug';
  return 'power';
}
