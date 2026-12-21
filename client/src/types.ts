export type TabId =
  | 'today'
  | 'calendar'
  | 'cameras'
  | 'weather'
  | 'notes'
  | 'lists'
  | 'tasks'
  | 'rewards'
  | 'meals'
  | 'recipes'
  | 'photos'
  | 'home'
  | 'settings';

export type CalendarMode = 'week' | 'schedule' | 'day' | 'month';

export type ThemeId =
  | 'daylight-classic'
  | 'warm-linen'
  | 'slate-dusk'
  | 'midnight-studio'
  | 'solar-circadian'
  | 'sage-botanical'
  | 'terracotta-hearth'
  | 'nordic-fjord';

export type ColorKey =
  | 'purple'
  | 'green'
  | 'blue'
  | 'coral'
  | 'yellow'
  | 'teal'
  | 'rose'
  | 'orange';

export interface Member {
  id: number;
  name: string;
  initial: string;
  color_key: ColorKey;
  avatar: string;
  stars: number;
  sort_order: number;
  tasks_completed?: number;
  tasks_total?: number;
}

export interface CalendarEvent {
  id: number;
  title: string;
  date_start: string;
  date_end: string;
  time_start: string;
  time_end: string;
  all_day: boolean;
  week_only?: boolean;
  calendar_name?: string;
  calendar_color?: string;
  member_ids: number[];
  notes: string;
  location: string;
  source: string;
  feed_id?: number | null;
}

export interface TaskItem {
  id: number;
  member_id: number;
  title: string;
  emoji: string;
  cadence: string;
  points: number;
  sort_order: number;
  completed: boolean;
}

export interface RewardItem {
  id: number;
  title: string;
  emoji: string;
  cost: number;
  description: string;
}

export interface RewardRedemption {
  id: number;
  reward_id: number | null;
  reward_title: string;
  member_id: number;
  member_name: string;
  member_initial: string;
  member_color: ColorKey;
  cost: number;
  redeemed_at: string;
}

export interface ListEntry {
  id: number;
  list_id: number;
  text: string;
  emoji: string;
  checked: boolean;
  section: string;
  sort_order: number;
}

export interface CustomList {
  id: number;
  title: string;
  color_key: ColorKey;
  sort_order: number;
  items: ListEntry[];
}

export interface Recipe {
  id: number;
  title: string;
  emoji: string;
  category: string;
  prep_time: string;
  servings: number;
  ingredients: string[];
  instructions: string;
}

export interface MealEntry {
  id: number;
  meal_date: string;
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  title: string;
  emoji: string;
  recipe_id: number | null;
  notes: string;
}

export interface PhotoItem {
  id: number;
  filename: string;
  url: string;
  title: string;
  category: string;
  in_screensaver: boolean;
  created_at: string;
  album_ids?: number[];
}

export interface PhotoAlbum {
  id: number;
  name: string;
  photo_count: number;
  cover_url: string;
  created_at: string;
}

export type IdleBehavior = 'household' | 'screensaver' | 'stay' | 'return-home';

/** Per-display overrides. Anything left out follows the household setting. */
export interface DisplayProfile {
  homeTab?: TabId;
  idleBehavior?: IdleBehavior;
  idleMinutes?: number;
  screensaverSource?: string;
  overlay?: 'household' | 'show' | 'hide';
  awayBlackout?: boolean;
  nightBlackout?: boolean;
  nightStart?: string;
  nightEnd?: string;
  homeMode?: 'household' | 'custom';
  homeEntities?: string[];
  homeLayout?: HomeLayoutConfig;
  dashboardMode?: 'household' | 'custom';
  dashboardLayout?: string;
  babyMonitorEnabled?: boolean;
  uiMode?: 'auto' | 'companion' | 'wall';
}

export interface DisplayDevice {
  id: string;
  name: string;
  profile: DisplayProfile;
  user_agent: string;
  last_seen: string;
  created_at: string;
  autoPairPending?: boolean;
  autoAuthenticated?: boolean;
}

export interface HomeEntity {
  entity_id: string;
  domain: string;
  name: string;
  state: string;
  available: boolean;
  last_changed?: string | null;
  brightness_pct?: number | null;
  dimmable?: boolean;
  supported_color_modes?: string[];
  color_mode?: string | null;
  supports_color_temp?: boolean;
  supports_color?: boolean;
  color_temp_kelvin?: number | null;
  min_color_temp_kelvin?: number | null;
  max_color_temp_kelvin?: number | null;
  rgb_color?: [number, number, number] | null;
  hs_color?: [number, number] | null;
  effect_list?: string[];
  effect?: string | null;
  current_temperature?: number | null;
  target_temperature?: number | null;
  target_temp_low?: number | null;
  target_temp_high?: number | null;
  hvac_modes?: string[];
  hvac_action?: string | null;
  fan_modes?: string[];
  fan_mode?: string | null;
  min_temp?: number | null;
  max_temp?: number | null;
  unit?: string | null;
  humidity?: number | null;
  current_position?: number | null;
  percentage?: number | null;
  battery_level?: number | null;
  // Enriched vacuum telemetry
  current_room?: string | null;
  status_detail?: string | null;
  cleaning_progress?: number | null;
  cleaning_area?: number | null;
  cleaning_time?: number | null;
  charging?: boolean;
  mop_attached?: boolean;
  vacuum_error?: string | null;
  dock_error?: string | null;
  alerts?: string[];
  map_entity_id?: string | null;
  map_updated_at?: string | null;
  // Enriched EV charger / vehicle telemetry
  ev_kind?: 'wall_connector' | 'vehicle';
  charger_status?: string | null;
  vehicle_connected?: boolean;
  charge_rate_kw?: number | null;
  charge_rate_mph?: number | null;
  current_a?: number | null;
  voltage_v?: number | null;
  session_kwh?: number | null;
  lifetime_kwh?: number | null;
  handle_temp?: number | null;
  handle_temp_unit?: string | null;
  charge_limit?: number | null;
  range_miles?: number | null;
  range_unit?: string | null;
  time_to_full?: string | null;
  media_title?: string;
  source?: string;
  device_class?: string | null;
}

export interface HomeControlMeta {
  label?: string;
  icon?: string;
  asLight?: boolean;
  hidden?: boolean;
  size?: 'sm' | 'wide';
  colSpan?: number;
  /** Height in grid rows (64px each, 16px gaps). */
  rowSpan?: number;
  /** Legacy pixel height; converted to rows when present. */
  height?: number;
  mapRotation?: 0 | 90 | 180 | 270;
  mapZoom?: number;
  showVacuumWhenDocked?: boolean;
  zoomWhenStuck?: boolean;
  room?: string;
}

export interface HomeLayoutConfig {
  meta: Record<string, HomeControlMeta>;
  groupByRoom?: boolean;
}

export interface HomeConfigResponse {
  url: string;
  hasToken: boolean;
  entities: string[];
  layout?: HomeLayoutConfig;
}

export interface HomeEntitiesResponse {
  configured: boolean;
  error: string | null;
  entities: HomeEntity[];
}

export interface PresenceSignal {
  id: string;
  source: 'home-assistant' | 'report';
  label: string;
  state: string;
  home: boolean | null;
  updated_at?: string;
}

export interface PresenceState {
  away: boolean;
  status: 'home' | 'away' | 'unknown' | 'disabled';
  reason: string;
  since: number;
  pendingAwayAt?: number | null;
  signals: PresenceSignal[];
  wake?: { until: number; label: string; entity_id: string } | null;
  live?: { connected: boolean; error: string | null };
}

export interface IcalFeed {
  id: number;
  name: string;
  url: string;
  member_ids: number[];
  title_mask?: string;
  hide_free?: boolean;
  hide_all_day?: boolean;
  week_only?: boolean;
  last_synced: string;
  last_error: string;
  enabled: boolean;
}

export interface CameraFeed {
  id: number;
  name: string;
  snapshot_url: string;
  stream_url: string;
  webrtc_ws_url?: string;
  scrypted_id?: string;
  provider: string;
  sort_order: number;
  enabled: boolean;
}

export interface CalDavCalendar {
  id: number;
  account_id: number;
  href: string;
  name: string;
  color: string;
  member_ids: number[];
  enabled: boolean;
  last_synced: string;
  last_error: string;
}

export interface CalDavAccount {
  id: number;
  label: string;
  server_url: string;
  username: string;
  last_synced: string;
  last_error: string;
  enabled: boolean;
  calendars: CalDavCalendar[];
}

export interface CalendarSource {
  id: number;
  name: string;
  color: string;
  enabled: boolean;
  source: string;
  feed?: IcalFeed | null;
  caldav?: CalDavCalendar | null;
}

export interface WeatherInfo {
  temp: number;
  high: number;
  low: number;
  unit: 'F' | 'C';
  condition: string;
  icon: string;
  location: string;
  sunrise?: string;
  sunset?: string;
  sunriseHour?: number;
  sunsetHour?: number;
  live: boolean;
}

export interface SettingsMap {
  householdName: string;
  timeFormat: '12h' | '24h';
  weatherLocation: string;
  weatherLat: string;
  weatherLon: string;
  weatherUnit: 'F' | 'C';
  theme: ThemeId;
  screensaverIdleMinutes: string;
  screensaverIntervalSeconds: string;
  screensaverShowClock: string;
  weekStartsOn: string;
  eventColorMode?: 'member' | 'calendar';
  hiddenTabs?: string;
  scryptedConfigured?: string;
  doorbellPopupEnabled?: string;
  doorbellMotionPopupEnabled?: string;
  doorbellMotionCooldownSec?: string;
  doorbellAutoDismissSec?: string;
  showDashboardCountdowns?: string;
  showSolarTester?: string;
  dashboardLayout?: string;
  screensaverSource?: string;
  haConfigured?: string;
  haUrl?: string;
  homeEntities?: string;
  presenceEnabled?: string;
  presenceEntities?: string;
  presenceOverride?: 'auto' | 'home' | 'away';
  presenceAwayDelayMin?: string;
  presenceWakeEntities?: string;
  presenceWakeHoldMin?: string;
  babyMonitorCameraId?: string;
  babyMonitorAutoPopup?: string;
  babyMonitorMotionSensitivity?: string;
  babyMonitorCrySensitivity?: string;
  babyMonitorMotionHoldSec?: string;
}

export type DashboardWidgetType =
  | 'schedule'
  | 'cameras'
  | 'weather'
  | 'chores'
  | 'notes'
  | 'countdowns'
  | 'radar'
  | 'upcoming'
  | 'home-controls'
  | 'thermostat';

export interface DashboardWidgetConfig {
  id: DashboardWidgetType;
  /** Left position as percentage of canvas width (0 to 100 - w) */
  x: number;
  /** Top position in pixels (>= 0) */
  y: number;
  /** Width as percentage of canvas width (20 to 100) */
  w: number;
  /** Height in pixels */
  h: number;
  /** Legacy fields kept optional for backward-compatible migration */
  span?: 1 | 2;
  size?: 'sm' | 'md' | 'lg';
}

export interface FullWeatherForecast {
  location: string;
  lat: number;
  lon: number;
  radarStation?: string;
  unit: 'F' | 'C';
  windUnit: string;
  current: {
    temp: number;
    feelsLike: number;
    humidity: number;
    windSpeed: number;
    condition: string;
    icon: string;
    high: number;
    low: number;
    uvMax: number;
    sunriseHour: number;
    sunsetHour: number;
  };
  hourly: {
    time: string;
    temp: number;
    precipProb: number;
    condition: string;
    icon: string;
  }[];
  daily: {
    date: string;
    high: number;
    low: number;
    precipProb: number;
    uvMax: number;
    sunrise: string;
    sunset: string;
    condition: string;
    icon: string;
  }[];
  alerts: {
    id: string;
    event: string;
    severity: string;
    headline: string;
    description: string;
    expires: string;
  }[];
  live: boolean;
}

export interface FamilyNote {
  id: number;
  title: string;
  body: string;
  color_key: ColorKey;
  author: string;
  pinned: boolean;
  expires_at: string;
  created_at: string;
}

export interface CountdownItem {
  id: number;
  title: string;
  target_date: string;
  emoji: string;
  color_key: ColorKey;
  repeat_yearly?: boolean;
}

export interface DoorbellEventPayload {
  kind: string;
  at: string;
  camera: CameraFeed | null;
  test?: boolean;
}

export interface AuthStatus {
  enabled: boolean;
  scope: 'sensitive' | 'full';
  hasPasscode: boolean;
  authenticated: boolean;
  session: { id: string; label: string; device_id: string } | null;
}

export interface AuthSessionItem {
  id: string;
  device_id: string;
  label: string;
  user_agent: string;
  created_at: string;
  last_used_at: string;
  current: boolean;
}

export interface AuthPairingRequest {
  code: string;
  device_id: string;
  label: string;
  user_agent: string;
  expires_at: number;
  created_at: string;
}

export interface BabyMonitorStatus {
  camera: CameraFeed | null;
  online: boolean;
  pendingOffline?: boolean;
  lastOnlineAt?: string | null;
  lastOfflineAt?: string | null;
  autoPopup: boolean;
  motionSensitivity: number;
  crySensitivity: number;
  motionHoldSec: number;
}
