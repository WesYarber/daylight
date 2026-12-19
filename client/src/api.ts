import type {
  AuthPairingRequest,
  AuthSessionItem,
  AuthStatus,
  BabyMonitorStatus,
  CalDavAccount,
  CalDavCalendar,
  CalendarEvent,
  CalendarSource,
  CameraFeed,
  CountdownItem,
  CustomList,
  FamilyNote,
  FullWeatherForecast,
  IcalFeed,
  ListEntry,
  MealEntry,
  Member,
  PhotoItem,
  PhotoAlbum,
  DisplayDevice,
  DisplayProfile,
  HomeConfigResponse,
  HomeEntitiesResponse,
  HomeLayoutConfig,
  PresenceState,
  Recipe,
  RewardItem,
  RewardRedemption,
  SettingsMap,
  TaskItem,
  WeatherInfo
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  bootstrap: (date?: string) =>
    request<{ settings: SettingsMap; members: Member[]; today: string }>(
      `/api/bootstrap${date ? `?date=${encodeURIComponent(date)}` : ''}`
    ),
  weather: () => request<WeatherInfo>('/api/weather'),
  fullWeather: () => request<FullWeatherForecast>('/api/weather/full'),

  // Settings & Admin
  updateSettings: (data: Partial<SettingsMap> & { resolveLocation?: boolean }) =>
    request<SettingsMap>('/api/settings', { method: 'PUT', body: JSON.stringify(data) }),
  resetDemo: () => request<{ ok: boolean }>('/api/admin/reset-demo', { method: 'POST' }),
  clearDemo: () => request<{ ok: boolean }>('/api/admin/clear-demo', { method: 'POST' }),

  // Members
  createMember: (data: Partial<Member>) =>
    request<Member>('/api/members', { method: 'POST', body: JSON.stringify(data) }),
  updateMember: (id: number, data: Partial<Member>) =>
    request<Member>(`/api/members/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteMember: (id: number) =>
    request<{ ok: boolean }>(`/api/members/${id}`, { method: 'DELETE' }),

  // Events
  getEvents: (start: string, end: string) =>
    request<CalendarEvent[]>(
      `/api/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
    ),
  createEvent: (data: Partial<CalendarEvent>) =>
    request<CalendarEvent>('/api/events', { method: 'POST', body: JSON.stringify(data) }),
  updateEvent: (id: number, data: Partial<CalendarEvent>) =>
    request<CalendarEvent>(`/api/events/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteEvent: (id: number) =>
    request<{ ok: boolean }>(`/api/events/${id}`, { method: 'DELETE' }),

  // Magic Import & iCal
  parseMagicImport: (text: string) =>
    request<{ events: Partial<CalendarEvent>[] }>('/api/magic-import/parse', {
      method: 'POST',
      body: JSON.stringify({ text })
    }),
  commitMagicImport: (events: Partial<CalendarEvent>[]) =>
    request<{ count: number; events: CalendarEvent[] }>('/api/magic-import/commit', {
      method: 'POST',
      body: JSON.stringify({ events })
    }),
  importIcsText: (icsText: string, member_ids: number[]) =>
    request<{ imported: number }>('/api/ical/import-text', {
      method: 'POST',
      body: JSON.stringify({ icsText, member_ids })
    }),
  getIcalFeeds: () => request<IcalFeed[]>('/api/ical-feeds'),
  createIcalFeed: (data: {
    name: string;
    url: string;
    member_ids: number[];
    title_mask?: string;
    hide_free?: boolean;
    hide_all_day?: boolean;
    week_only?: boolean;
    color?: string;
  }) =>
    request<{ feed: IcalFeed; sync: { ok: boolean; count?: number; error?: string } }>('/api/ical-feeds', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateIcalFeed: (
    id: number,
    data: {
      name?: string;
      url?: string;
      member_ids?: number[];
      title_mask?: string;
      hide_free?: boolean;
      hide_all_day?: boolean;
      week_only?: boolean;
      color?: string;
    }
  ) =>
    request<{ feed: IcalFeed; sync: { ok: boolean; count?: number; error?: string } }>(
      `/api/ical-feeds/${id}`,
      { method: 'PUT', body: JSON.stringify(data) }
    ),
  syncIcalFeed: (id: number) =>
    request<{ ok: boolean; count?: number; error?: string }>(`/api/ical-feeds/${id}/sync`, {
      method: 'POST'
    }),
  deleteIcalFeed: (id: number) =>
    request<{ ok: boolean }>(`/api/ical-feeds/${id}`, { method: 'DELETE' }),

  // Tasks
  getTasks: (date: string) =>
    request<TaskItem[]>(`/api/tasks?date=${encodeURIComponent(date)}`),
  createTask: (data: {
    member_id?: number;
    member_ids?: number[];
    title: string;
    emoji: string;
    cadence: string;
    points: number;
  }) => request<TaskItem[]>('/api/tasks', { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (id: number, data: Partial<TaskItem>) =>
    request<TaskItem>(`/api/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  toggleTask: (id: number, date: string) =>
    request<{ task_id: number; completed: boolean; member: Member }>(`/api/tasks/${id}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ date })
    }),
  deleteTask: (id: number) =>
    request<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),

  // Rewards
  getRewards: () =>
    request<{ rewards: RewardItem[]; redemptions: RewardRedemption[] }>('/api/rewards'),
  createReward: (data: Partial<RewardItem>) =>
    request<RewardItem>('/api/rewards', { method: 'POST', body: JSON.stringify(data) }),
  deleteReward: (id: number) =>
    request<{ ok: boolean }>(`/api/rewards/${id}`, { method: 'DELETE' }),
  redeemReward: (id: number, member_id: number) =>
    request<{ ok: boolean; member: Member }>(`/api/rewards/${id}/redeem`, {
      method: 'POST',
      body: JSON.stringify({ member_id })
    }),

  // Lists
  getLists: () => request<CustomList[]>('/api/lists'),
  createList: (data: { title: string; color_key: string }) =>
    request<CustomList>('/api/lists', { method: 'POST', body: JSON.stringify(data) }),
  updateList: (id: number, data: { title?: string; color_key?: string }) =>
    request<CustomList>(`/api/lists/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteList: (id: number) =>
    request<{ ok: boolean }>(`/api/lists/${id}`, { method: 'DELETE' }),
  addListItem: (listId: number, data: { text: string; emoji?: string; section?: string }) =>
    request<ListEntry>(`/api/lists/${listId}/items`, { method: 'POST', body: JSON.stringify(data) }),
  updateListItem: (id: number, data: Partial<ListEntry>) =>
    request<ListEntry>(`/api/list-items/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteListItem: (id: number) =>
    request<{ ok: boolean }>(`/api/list-items/${id}`, { method: 'DELETE' }),
  clearCheckedItems: (listId: number) =>
    request<{ ok: boolean }>(`/api/lists/${listId}/clear-checked`, { method: 'POST' }),

  // Meals & Recipes
  getMeals: (start: string, end: string) =>
    request<MealEntry[]>(
      `/api/meals?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
    ),
  saveMeal: (data: Omit<MealEntry, 'id'>) =>
    request<MealEntry>('/api/meals', { method: 'PUT', body: JSON.stringify(data) }),
  deleteMeal: (id: number) =>
    request<{ ok: boolean }>(`/api/meals/${id}`, { method: 'DELETE' }),

  getRecipes: () => request<Recipe[]>('/api/recipes'),
  createRecipe: (data: Partial<Recipe>) =>
    request<Recipe>('/api/recipes', { method: 'POST', body: JSON.stringify(data) }),
  updateRecipe: (id: number, data: Partial<Recipe>) =>
    request<Recipe>(`/api/recipes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRecipe: (id: number) =>
    request<{ ok: boolean }>(`/api/recipes/${id}`, { method: 'DELETE' }),
  recipeToGrocery: (id: number) =>
    request<{ added: number; list_id: number; list_title: string }>(
      `/api/recipes/${id}/to-grocery`,
      { method: 'POST' }
    ),

  // Photos & Screensavers
  getPhotos: () => request<PhotoItem[]>('/api/photos'),
  uploadPhotos: (files: FileList | File[], category = 'photo', albumId?: number) => {
    const fd = new FormData();
    fd.append('category', category);
    if (albumId) fd.append('album_id', String(albumId));
    Array.from(files).forEach((f) => fd.append('photos', f));
    return request<PhotoItem[]>('/api/photos', { method: 'POST', body: fd });
  },
  updatePhoto: (id: number, data: Partial<PhotoItem>) =>
    request<PhotoItem>(`/api/photos/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deletePhoto: (id: number) =>
    request<{ ok: boolean }>(`/api/photos/${id}`, { method: 'DELETE' }),

  // Albums
  getAlbums: () => request<PhotoAlbum[]>('/api/albums'),
  createAlbum: (name: string, photoIds: number[] = []) =>
    request<PhotoAlbum>('/api/albums', {
      method: 'POST',
      body: JSON.stringify({ name, photo_ids: photoIds })
    }),
  renameAlbum: (id: number, name: string) =>
    request<PhotoAlbum>(`/api/albums/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteAlbum: (id: number) => request<{ ok: boolean }>(`/api/albums/${id}`, { method: 'DELETE' }),
  setAlbumPhotos: (id: number, photoIds: number[], mode: 'add' | 'remove' = 'add') =>
    request<PhotoAlbum>(`/api/albums/${id}/photos`, {
      method: 'POST',
      body: JSON.stringify({ photo_ids: photoIds, mode })
    }),

  // Display profiles
  getDevices: () => request<DisplayDevice[]>('/api/devices'),
  checkinDevice: (id: string, suggestedName: string) =>
    request<DisplayDevice>(`/api/devices/${encodeURIComponent(id)}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ suggestedName })
    }),
  updateDevice: (id: string, data: { name?: string; profile?: DisplayProfile }) =>
    request<DisplayDevice>(`/api/devices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteDevice: (id: string) =>
    request<{ ok: boolean }>(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Smart home (Home Assistant)
  getHomeConfig: () => request<HomeConfigResponse>('/api/home/config'),
  saveHomeConfig: (data: {
    url?: string;
    token?: string;
    clearToken?: boolean;
    entities?: string[];
    layout?: HomeLayoutConfig;
  }) =>
    request<HomeConfigResponse>('/api/home/config', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  testHome: () =>
    request<{ ok: boolean; location_name?: string; version?: string }>('/api/home/test', {
      method: 'POST'
    }),
  getHomeEntities: (
    scope: 'pinned' | 'controls' | 'presence' | 'wake' = 'pinned',
    deviceId?: string
  ) =>
    request<HomeEntitiesResponse>(
      `/api/home/entities?scope=${scope}${deviceId ? `&deviceId=${encodeURIComponent(deviceId)}` : ''}`
    ),
  callHomeService: (
    domain: string,
    service: string,
    entityId: string,
    data?: Record<string, number | string | number[]>
  ) =>
    request<{ ok: boolean }>('/api/home/service', {
      method: 'POST',
      body: JSON.stringify({ domain, service, entity_id: entityId, data })
    }),

  // Presence
  getPresence: () => request<PresenceState>('/api/presence'),
  clearPresenceReport: (who: string) =>
    request<{ ok: boolean }>(`/api/presence/report/${encodeURIComponent(who)}`, {
      method: 'DELETE'
    }),

  // Cameras
  getCameras: () => request<CameraFeed[]>('/api/cameras'),
  createCamera: (data: Partial<CameraFeed>) =>
    request<CameraFeed>('/api/cameras', { method: 'POST', body: JSON.stringify(data) }),
  updateCamera: (id: number, data: Partial<CameraFeed>) =>
    request<CameraFeed>(`/api/cameras/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCamera: (id: number) =>
    request<{ ok: boolean }>(`/api/cameras/${id}`, { method: 'DELETE' }),

  // Calendars registry
  getCalendars: () => request<CalendarSource[]>('/api/calendars'),
  createCalendar: (data: { name: string; color: string }) =>
    request<CalendarSource>('/api/calendars', { method: 'POST', body: JSON.stringify(data) }),
  updateCalendar: (id: number, data: { name?: string; color?: string; enabled?: boolean }) =>
    request<CalendarSource>(`/api/calendars/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCalendar: (id: number) =>
    request<{ ok: boolean; deleted_name?: string }>(`/api/calendars/${id}`, { method: 'DELETE' }),

  // Apple iCloud / CalDAV
  getCalDavAccounts: () => request<CalDavAccount[]>('/api/caldav/accounts'),
  createCalDavAccount: (data: {
    label?: string;
    server_url?: string;
    username: string;
    password: string;
  }) =>
    request<{
      account: CalDavAccount;
      sync: { ok: boolean; discovered?: number; total_events?: number; error?: string };
    }>('/api/caldav/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateCalDavAccount: (id: number, data: { label?: string; username?: string; password?: string }) =>
    request<{ ok: boolean; sync: { ok: boolean; total_events?: number; error?: string } }>(
      `/api/caldav/accounts/${id}`,
      { method: 'PUT', body: JSON.stringify(data) }
    ),
  syncCalDavAccount: (id: number) =>
    request<{ ok: boolean; discovered?: number; total_events?: number; error?: string }>(
      `/api/caldav/accounts/${id}/sync`,
      { method: 'POST' }
    ),
  deleteCalDavAccount: (id: number) =>
    request<{ ok: boolean }>(`/api/caldav/accounts/${id}`, { method: 'DELETE' }),
  updateCalDavCalendar: (
    id: number,
    data: { enabled?: boolean; color?: string; member_ids?: number[] }
  ) =>
    request<CalDavCalendar>(`/api/caldav/calendars/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),

  // Notes (Family Whiteboard)
  getNotes: () => request<FamilyNote[]>('/api/notes'),
  createNote: (data: {
    title?: string;
    body: string;
    color_key?: string;
    author?: string;
    pinned?: boolean;
    expires_hours?: number;
    expires_at?: string;
  }) => request<FamilyNote>('/api/notes', { method: 'POST', body: JSON.stringify(data) }),
  updateNote: (id: number, data: Partial<FamilyNote>) =>
    request<FamilyNote>(`/api/notes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteNote: (id: number) => request<{ ok: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),

  // Countdowns
  getCountdowns: () => request<CountdownItem[]>('/api/countdowns'),
  createCountdown: (data: {
    title: string;
    target_date: string;
    emoji?: string;
    color_key?: string;
    repeat_yearly?: boolean;
  }) => request<CountdownItem>('/api/countdowns', { method: 'POST', body: JSON.stringify(data) }),
  updateCountdown: (id: number, data: Partial<CountdownItem>) =>
    request<CountdownItem>(`/api/countdowns/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCountdown: (id: number) =>
    request<{ ok: boolean }>(`/api/countdowns/${id}`, { method: 'DELETE' }),

  // Doorbell Test
  testDoorbell: (kind: 'ring' | 'motion' = 'ring') =>
    request<{ ok: boolean; clients: number }>('/api/doorbell/test', {
      method: 'POST',
      body: JSON.stringify({ kind })
    }),

  // Baby Monitor
  getBabyMonitorStatus: () => request<BabyMonitorStatus>('/api/baby-monitor/status'),

  // Security (one-time device pairing & revocable sessions)
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  loginAuth: (data: { passcode: string; deviceId?: string; label?: string }) =>
    request<{ ok: boolean; authenticated: boolean; sessionId: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  logoutAuth: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  saveAuthConfig: (data: {
    enabled?: boolean;
    scope?: 'sensitive' | 'full';
    passcode?: string;
    deviceId?: string;
    label?: string;
    trustExisting?: boolean;
  }) =>
    request<{
      ok: boolean;
      enabled: boolean;
      scope: 'sensitive' | 'full';
      hasPasscode: boolean;
      autoAuthorizedCount?: number;
    }>('/api/auth/config', { method: 'PUT', body: JSON.stringify(data) }),
  trustDevice: (id: string) =>
    request<{ ok: boolean; device: DisplayDevice }>(
      `/api/auth/trust-device/${encodeURIComponent(id)}`,
      { method: 'POST' }
    ),
  getAuthSessions: () => request<{ sessions: AuthSessionItem[] }>('/api/auth/sessions'),
  revokeAuthSession: (id: string) =>
    request<{ ok: boolean }>(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  requestPairingCode: (data: { deviceId?: string; label?: string }) =>
    request<{ code: string; secret: string; expiresAt: number }>('/api/auth/pairing/request', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  claimPairingCode: (data: { code: string; secret: string }) =>
    request<{ status: 'pending' | 'approved' | 'denied' | 'expired'; authenticated?: boolean }>(
      '/api/auth/pairing/claim',
      { method: 'POST', body: JSON.stringify(data) }
    ),
  getPendingPairings: () => request<{ requests: AuthPairingRequest[] }>('/api/auth/pairing/pending'),
  approvePairing: (code: string, label?: string) =>
    request<{ ok: boolean }>(`/api/auth/pairing/${encodeURIComponent(code)}/approve`, {
      method: 'POST',
      body: JSON.stringify(label ? { label } : {})
    }),
  denyPairing: (code: string) =>
    request<{ ok: boolean }>(`/api/auth/pairing/${encodeURIComponent(code)}/deny`, {
      method: 'POST'
    })
};
