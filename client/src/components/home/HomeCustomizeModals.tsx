import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Lightbulb,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type { HomeControlMeta, HomeEntity, HomeLayoutConfig } from '../../types';
import {
  getDisplayName,
  isLightLike,
  isVacuumRoutineFor,
  prettyEntityState,
  resolveEntityIconKey,
  stripParentPrefix
} from './homeHelpers';
import { HomeDeviceIcon, ICON_CATALOG } from './HomeIcons';

type CategoryFilter = 'all' | 'lighting' | 'climate' | 'doors' | 'vacuum' | 'media' | 'scenes';

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'lighting', label: 'Lights & Plugs' },
  { id: 'climate', label: 'Climate' },
  { id: 'doors', label: 'Garage, EV & Locks' },
  { id: 'vacuum', label: 'Vacuum & Routines' },
  { id: 'media', label: 'Media & Security' },
  { id: 'scenes', label: 'Scenes & Helpers' }
];

const SUGGESTED_ROOMS = [
  'Living Room',
  'Kitchen',
  'Bedroom',
  'Office',
  'Garage',
  'Cleaning',
  'Outdoors'
];

function matchesCategory(e: HomeEntity, cat: CategoryFilter, vacuums: HomeEntity[], meta?: HomeControlMeta): boolean {
  if (cat === 'all') return true;
  if (cat === 'lighting') return e.domain === 'light' || e.domain === 'switch' || isLightLike(e, meta);
  if (cat === 'climate') return e.domain === 'climate' || e.domain === 'fan';
  if (cat === 'doors') return e.domain === 'cover' || e.domain === 'lock' || e.domain === 'ev_charger';
  if (cat === 'vacuum') {
    return e.domain === 'vacuum' || vacuums.some((v) => isVacuumRoutineFor(e, v));
  }
  if (cat === 'media') return e.domain === 'media_player' || e.domain === 'alarm_control_panel';
  if (cat === 'scenes') return e.domain === 'scene' || e.domain === 'script' || e.domain === 'input_boolean' || e.domain === 'button';
  return true;
}

// ==================== ADD & MANAGE CONTROLS MODAL ====================

export const AddControlsModal: React.FC<{
  allControls: HomeEntity[];
  pinnedIds: string[];
  layout: HomeLayoutConfig;
  initialTab?: 'browse' | 'hidden';
  isDark: boolean;
  onToggleEntity: (entityId: string) => void;
  onUnhideEntity: (entityId: string) => void;
  onRemoveEntity: (entityId: string) => void;
  onClose: () => void;
}> = ({
  allControls,
  pinnedIds,
  layout,
  initialTab = 'browse',
  isDark,
  onToggleEntity,
  onUnhideEntity,
  onRemoveEntity,
  onClose
}) => {
  const [tab, setTab] = useState<'browse' | 'hidden'>(initialTab);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [hideUnavailable, setHideUnavailable] = useState(true);

  const vacuums = useMemo(() => allControls.filter((e) => e.domain === 'vacuum'), [allControls]);

  const hiddenEntities = useMemo(() => {
    const byId = new Map(allControls.map((e) => [e.entity_id, e]));
    return pinnedIds
      .filter((id) => layout.meta[id]?.hidden)
      .map(
        (id) =>
          byId.get(id) || {
            entity_id: id,
            domain: id.split('.')[0],
            name: id,
            state: 'unavailable',
            available: false
          }
      );
  }, [allControls, pinnedIds, layout.meta]);

  const unavailableCount = useMemo(
    () => allControls.filter((e) => !e.available).length,
    [allControls]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allControls
      .filter((e) => {
        if (hideUnavailable && !e.available && !pinnedIds.includes(e.entity_id)) return false;
        if (!matchesCategory(e, category, vacuums, layout.meta[e.entity_id])) return false;
        if (q) {
          const name = getDisplayName(e, layout.meta[e.entity_id]).toLowerCase();
          if (!name.includes(q) && !e.entity_id.toLowerCase().includes(q) && !e.domain.includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        // Available first, then alphabetical
        if (a.available !== b.available) return a.available ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [allControls, hideUnavailable, pinnedIds, category, vacuums, query, layout.meta]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-[30px] border shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div>
            <h2 className="font-editorial text-[22px] leading-tight th-ink">Manage Home Controls</h2>
            <p className="text-[12px] th-ink-muted">
              Add devices from Home Assistant or restore hidden tiles
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full th-control flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-6 pt-3 pb-2 flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div
            className="inline-flex p-1 rounded-full"
            style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' }}
          >
            <button
              type="button"
              onClick={() => setTab('browse')}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors ${
                tab === 'browse' ? 'text-white shadow-sm' : 'th-ink-secondary'
              }`}
              style={tab === 'browse' ? { backgroundColor: 'var(--fab-blue)' } : undefined}
            >
              All Devices ({allControls.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('hidden')}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors ${
                tab === 'hidden' ? 'text-white shadow-sm' : 'th-ink-secondary'
              }`}
              style={tab === 'hidden' ? { backgroundColor: 'var(--fab-blue)' } : undefined}
            >
              Hidden ({hiddenEntities.length})
            </button>
          </div>

          {tab === 'browse' && unavailableCount > 0 && (
            <label className="flex items-center gap-2 text-[12px] th-ink-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideUnavailable}
                onChange={(ev) => setHideUnavailable(ev.target.checked)}
                className="accent-sky-600"
              />
              Hide offline ({unavailableCount})
            </label>
          )}
        </div>

        {tab === 'browse' ? (
          <>
            {/* Search + Category Pills */}
            <div className="px-6 pb-3 space-y-2.5 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 th-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(ev) => setQuery(ev.target.value)}
                  placeholder="Search lights, plugs, thermostat, routines…"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl text-[13.5px] th-input outline-none focus:ring-2 focus:ring-sky-500/35"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {CATEGORY_TABS.map((c) => {
                  const active = category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(c.id)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        active ? 'text-white' : 'th-control th-ink-secondary'
                      }`}
                      style={active ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Entity List */}
            <div className="flex-1 overflow-y-auto px-6 pb-5 space-y-2">
              {filtered.length === 0 ? (
                <div className="text-center py-10 text-[13.5px] th-ink-muted">
                  No matching Home Assistant controls found.
                </div>
              ) : (
                filtered.map((e) => {
                  const meta = layout.meta[e.entity_id];
                  const isPinned = pinnedIds.includes(e.entity_id);
                  const isHidden = isPinned && Boolean(meta?.hidden);
                  const parentVac = vacuums.find((v) => isVacuumRoutineFor(e, v));
                  const iconKey = resolveEntityIconKey(e, meta);

                  return (
                    <div
                      key={e.entity_id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border transition-colors ${
                        e.available ? '' : 'opacity-60'
                      }`}
                      style={{
                        backgroundColor: isPinned && !isHidden
                          ? isDark
                            ? 'rgba(56, 189, 248, 0.08)'
                            : 'rgba(22, 119, 179, 0.06)'
                          : 'var(--surface-subtle)',
                        borderColor:
                          isPinned && !isHidden ? 'rgba(56, 189, 248, 0.3)' : 'var(--border-color)'
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl th-control flex items-center justify-center shrink-0 th-ink-secondary">
                          <HomeDeviceIcon iconKey={iconKey} state={e.state} className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold th-ink truncate">
                            {getDisplayName(e, meta)}
                          </div>
                          <div className="text-[11.5px] th-ink-muted flex items-center gap-1.5 flex-wrap">
                            <span>{prettyEntityState(e)}</span>
                            <span>·</span>
                            <span className="font-mono text-[10.5px] opacity-80">{e.entity_id}</span>
                            {parentVac && (
                              <span className="px-1.5 py-0.2 rounded-full bg-teal-500/15 text-teal-600 font-semibold text-[10.5px]">
                                Nests in {parentVac.name}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isHidden ? (
                        <button
                          type="button"
                          onClick={() => onUnhideEntity(e.entity_id)}
                          className="px-3 py-1.5 rounded-full text-[12px] font-semibold bg-amber-500/15 text-amber-600 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" /> Restore
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleEntity(e.entity_id)}
                          className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-all ${
                            isPinned ? 'text-white' : 'th-control th-ink'
                          }`}
                          style={isPinned ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                        >
                          {isPinned ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Added
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" /> Add
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          /* Hidden Tab */
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
            {hiddenEntities.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <EyeOff className="w-9 h-9 mx-auto th-ink-muted opacity-60" />
                <div className="text-[14px] font-semibold th-ink">No hidden controls</div>
                <p className="text-[12.5px] th-ink-muted max-w-sm mx-auto">
                  When you hide a tile during Customize mode, it stays here with its custom icon and position so you can bring it back anytime.
                </p>
              </div>
            ) : (
              hiddenEntities.map((e) => {
                const meta = layout.meta[e.entity_id];
                const iconKey = resolveEntityIconKey(e, meta);
                return (
                  <div
                    key={e.entity_id}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border-color)'
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-xl th-control flex items-center justify-center shrink-0 th-ink-muted">
                        <HomeDeviceIcon iconKey={iconKey} state={e.state} className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold th-ink truncate">
                          {getDisplayName(e, meta)}
                        </div>
                        <div className="text-[11.5px] th-ink-muted truncate">{e.entity_id}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUnhideEntity(e.entity_id)}
                        className="px-3 py-1.5 rounded-full text-[12px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                        style={{ backgroundColor: 'var(--fab-blue)' }}
                      >
                        <Eye className="w-3.5 h-3.5" /> Show
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveEntity(e.entity_id)}
                        className="p-2 rounded-full th-control hover:text-rose-500 cursor-pointer"
                        title="Remove completely"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ==================== TILE INSPECTOR / CUSTOMIZE MODAL ====================

export const TileInspectorModal: React.FC<{
  entity: HomeEntity;
  meta: HomeControlMeta;
  allControls: HomeEntity[];
  pinnedIds: string[];
  allMeta: Record<string, HomeControlMeta>;
  isDark: boolean;
  onSaveMeta: (entityId: string, next: HomeControlMeta) => void;
  onToggleEntity: (entityId: string) => void;
  onReorderIds: (nextIds: string[]) => void;
  onHideEntity: (entityId: string) => void;
  onRemoveEntity: (entityId: string) => void;
  onClose: () => void;
}> = ({
  entity,
  meta,
  allControls,
  pinnedIds,
  allMeta,
  isDark,
  onSaveMeta,
  onToggleEntity,
  onReorderIds,
  onHideEntity,
  onRemoveEntity,
  onClose
}) => {
  const [label, setLabel] = useState(meta.label || '');
  const [icon, setIcon] = useState(meta.icon || '');
  const [room, setRoom] = useState(meta.room || '');
  const [asLight, setAsLight] = useState<boolean>(isLightLike(entity, meta));
  const [size, setSize] = useState<'sm' | 'wide'>(meta.size || 'sm');
  const [mapRotation, setMapRotation] = useState<0 | 90 | 180 | 270>(meta.mapRotation ?? 0);
  const [mapZoom, setMapZoom] = useState<number>(meta.mapZoom ?? 1);
  const [showVacuumWhenDocked, setShowVacuumWhenDocked] = useState<boolean>(
    Boolean(meta.showVacuumWhenDocked)
  );
  const [zoomWhenStuck, setZoomWhenStuck] = useState<boolean>(meta.zoomWhenStuck !== false);

  const isSwitchLike = entity.domain === 'switch' || entity.domain === 'input_boolean';
  const isVacuum = entity.domain === 'vacuum';
  const isClimate = entity.domain === 'climate';

  const effectiveIcon = icon || resolveEntityIconKey(entity, { ...meta, label, asLight });

  // Available routines if this is a vacuum
  const availableRoutines = useMemo(() => {
    if (!isVacuum) return [];
    const matching = allControls.filter((c) => isVacuumRoutineFor(c, entity));
    // Sort pinned ones in their pinned order first, then unpinned alphabetically
    return matching.sort((a, b) => {
      const ia = pinnedIds.indexOf(a.entity_id);
      const ib = pinnedIds.indexOf(b.entity_id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [isVacuum, allControls, entity, pinnedIds]);

  const moveRoutine = (routineId: string, dir: -1 | 1) => {
    const pinnedRoutines = availableRoutines
      .map((r) => r.entity_id)
      .filter((id) => pinnedIds.includes(id));
    const idx = pinnedRoutines.indexOf(routineId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= pinnedRoutines.length) return;
    const targetId = pinnedRoutines[swapIdx];
    const next = [...pinnedIds];
    const posA = next.indexOf(routineId);
    const posB = next.indexOf(targetId);
    if (posA === -1 || posB === -1) return;
    [next[posA], next[posB]] = [next[posB], next[posA]];
    onReorderIds(next);
  };

  const commit = () => {
    const next: HomeControlMeta = { ...meta };
    if (label.trim()) next.label = label.trim();
    else delete next.label;
    if (icon) next.icon = icon;
    else delete next.icon;
    if (room.trim()) next.room = room.trim();
    else delete next.room;
    if (isSwitchLike) next.asLight = asLight;
    if (!isClimate && !isVacuum) {
      if (size === 'wide') next.size = 'wide';
      else delete next.size;
    }
    if (isVacuum) {
      if (mapRotation !== 0) next.mapRotation = mapRotation;
      else delete next.mapRotation;
      if (Math.abs(mapZoom - 1) > 0.01) next.mapZoom = Math.round(mapZoom * 10) / 10;
      else delete next.mapZoom;
      if (showVacuumWhenDocked) next.showVacuumWhenDocked = true;
      else delete next.showVacuumWhenDocked;
      if (!zoomWhenStuck) next.zoomWhenStuck = false;
      else delete next.zoomWhenStuck;
    }
    onSaveMeta(entity.entity_id, next);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[30px] border shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        style={{
          backgroundColor: 'var(--surface-bg)',
          borderColor: 'var(--border-color)'
        }}
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl th-control flex items-center justify-center th-ink shrink-0">
              <HomeDeviceIcon iconKey={effectiveIcon} state={entity.state} active className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold th-ink truncate">
                {label.trim() || entity.name}
              </h3>
              <div className="text-[11.5px] th-ink-muted font-mono truncate">{entity.entity_id}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full th-control flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Custom Name */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[12px] font-semibold th-ink-secondary">Display Name</label>
              {label && (
                <button
                  type="button"
                  onClick={() => setLabel('')}
                  className="text-[11.5px] th-ink-muted hover:th-ink inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
            </div>
            <input
              value={label}
              onChange={(ev) => setLabel(ev.target.value)}
              placeholder={entity.name}
              className="w-full px-3.5 py-2.5 rounded-xl text-[13.5px] th-input"
            />
          </div>

          {/* Room / Section */}
          <div>
            <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
              Room / Section <span className="font-normal th-ink-muted">(optional)</span>
            </label>
            <input
              value={room}
              onChange={(ev) => setRoom(ev.target.value)}
              placeholder="e.g. Living Room, Garage, Kitchen…"
              className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input mb-2"
            />
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_ROOMS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoom(room === r ? '' : r)}
                  className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                    room === r ? 'text-white' : 'th-control th-ink-secondary'
                  }`}
                  style={room === r ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {/* Switch as Light Toggle */}
          {isSwitchLike && (
            <label
              className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border cursor-pointer"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-2.5">
                <Lightbulb className="w-4 h-4 text-amber-500" />
                <div>
                  <div className="text-[13px] font-semibold th-ink">Treat as Light</div>
                  <div className="text-[11.5px] th-ink-muted">
                    Warm illuminated tile + included in Lighting All On / Off
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={asLight}
                onChange={(ev) => setAsLight(ev.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          )}

          {/* Tile Size */}
          {!isClimate && !isVacuum && (
            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">Tile Size</label>
              <div className="grid grid-cols-2 gap-2">
                {(['sm', 'wide'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setSize(sz)}
                    className={`py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer border ${
                      size === sz ? 'text-white border-transparent' : 'th-control th-ink-secondary'
                    }`}
                    style={
                      size === sz
                        ? { backgroundColor: 'var(--fab-blue)' }
                        : { borderColor: 'var(--border-color)' }
                    }
                  >
                    {sz === 'sm' ? 'Compact Tile' : 'Wide Tile (2 cols)'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Custom Icon Picker */}
          {!isClimate && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[12px] font-semibold th-ink-secondary">Icon</label>
                {icon && (
                  <button
                    type="button"
                    onClick={() => setIcon('')}
                    className="text-[11.5px] th-ink-muted hover:th-ink cursor-pointer"
                  >
                    Auto-detect
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-2">
                {ICON_CATALOG.map((item) => {
                  const selected = effectiveIcon === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.label}
                      onClick={() => setIcon(item.key)}
                      className={`flex flex-col items-center justify-center gap-1 p-2 rounded-xl border cursor-pointer transition-all ${
                        selected ? 'ring-2 ring-sky-500' : ''
                      }`}
                      style={{
                        backgroundColor: selected
                          ? isDark
                            ? 'rgba(56, 189, 248, 0.16)'
                            : 'rgba(22, 119, 179, 0.1)'
                          : 'var(--surface-subtle)',
                        borderColor: selected ? 'rgba(56, 189, 248, 0.5)' : 'var(--border-color)'
                      }}
                    >
                      <HomeDeviceIcon iconKey={item.key} active className="w-5 h-5 th-ink" />
                      <span className="text-[9.5px] th-ink-muted truncate w-full text-center">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Vacuum Floor Map & Display Settings */}
          {isVacuum && (
            <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-color)' }}>
              <div className="text-[12.5px] font-bold th-ink">Floor Map &amp; Display</div>

              <div>
                <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                  Map Rotation
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {([0, 90, 180, 270] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setMapRotation(deg)}
                      className={`py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer border ${
                        mapRotation === deg ? 'text-white border-transparent' : 'th-control th-ink-secondary'
                      }`}
                      style={
                        mapRotation === deg
                          ? { backgroundColor: 'var(--fab-blue)' }
                          : { borderColor: 'var(--border-color)' }
                      }
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[12px] font-semibold th-ink-secondary">Default Map Zoom</label>
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-semibold th-ink tabular-nums">
                      {mapZoom.toFixed(1)}×
                    </span>
                    {Math.abs(mapZoom - 1) > 0.01 && (
                      <button
                        type="button"
                        onClick={() => setMapZoom(1)}
                        className="text-[11px] th-ink-muted hover:th-ink cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={2.5}
                  step={0.1}
                  value={mapZoom}
                  onChange={(ev) => setMapZoom(Number(ev.target.value))}
                  className="w-full accent-teal-500 cursor-pointer"
                />
              </div>

              <label
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border-color)' }}
              >
                <div>
                  <div className="text-[13px] font-semibold th-ink">Show vacuum render when docked</div>
                  <div className="text-[11px] th-ink-muted">
                    Shows the sleek docked vacuum graphic while resting, and switches to the live floor map when cleaning
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={showVacuumWhenDocked}
                  onChange={(ev) => setShowVacuumWhenDocked(ev.target.checked)}
                  className="w-4 h-4 accent-teal-600 shrink-0"
                />
              </label>

              <label
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border-color)' }}
              >
                <div>
                  <div className="text-[13px] font-semibold th-ink">Auto-zoom map when stuck</div>
                  <div className="text-[11px] th-ink-muted">
                    Zooms in around the robot&apos;s location automatically if an error or stuck alert occurs
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={zoomWhenStuck}
                  onChange={(ev) => setZoomWhenStuck(ev.target.checked)}
                  className="w-4 h-4 accent-teal-600 shrink-0"
                />
              </label>
            </div>
          )}

          {/* Vacuum Nested Routines Manager */}
          {isVacuum && availableRoutines.length > 0 && (
            <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-1.5 text-[12.5px] font-bold th-ink">
                <Sparkles className="w-4 h-4 text-teal-500" />
                Nested Routines
              </div>
              <p className="text-[11.5px] th-ink-muted -mt-1">
                Choose which routines appear inside {label.trim() || entity.name} and set their order.
              </p>
              <div className="space-y-1.5">
                {availableRoutines.map((r) => {
                  const pinned = pinnedIds.includes(r.entity_id);
                  const hidden = Boolean(allMeta[r.entity_id]?.hidden);
                  const shown = pinned && !hidden;
                  const shortLabel = stripParentPrefix(r.name, entity.name);
                  return (
                    <div
                      key={r.entity_id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border-color)'
                      }}
                    >
                      <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={shown}
                          onChange={() => {
                            if (hidden) {
                              const nextM = { ...allMeta[r.entity_id] };
                              delete nextM.hidden;
                              onSaveMeta(r.entity_id, nextM);
                            } else {
                              onToggleEntity(r.entity_id);
                            }
                          }}
                          className="w-4 h-4 accent-teal-600 shrink-0"
                        />
                        <span className="text-[13px] font-medium th-ink truncate">{shortLabel}</span>
                      </label>
                      {shown && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveRoutine(r.entity_id, -1)}
                            className="p-1.5 rounded-lg th-control cursor-pointer"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveRoutine(r.entity_id, 1)}
                            className="p-1.5 rounded-lg th-control cursor-pointer"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-6 py-4 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onHideEntity(entity.entity_id);
                onClose();
              }}
              className="px-3 py-2 rounded-xl text-[12.5px] font-semibold th-control inline-flex items-center gap-1.5 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" /> Hide
            </button>
            <button
              type="button"
              onClick={() => {
                onRemoveEntity(entity.entity_id);
                onClose();
              }}
              className="px-3 py-2 rounded-xl text-[12.5px] font-semibold th-control hover:text-rose-500 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove
            </button>
          </div>

          <button
            type="button"
            onClick={commit}
            className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--fab-blue)' }}
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
};
