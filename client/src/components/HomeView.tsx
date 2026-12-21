import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  EyeOff,
  GripVertical,
  House,
  Layers,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Volume1,
  Volume2
} from 'lucide-react';
import type { DisplayDevice, HomeControlMeta, HomeEntity, HomeLayoutConfig } from '../types';
import type { ResolvedTheme } from '../theme';
import { api } from '../api';
import {
  getDisplayName,
  getLightAccentRgb,
  groupVacuumRoutines,
  isEntityActive,
  isLightLike,
  prettyEntityState,
  resolveEntityIconKey,
  rgbCss
} from './home/homeHelpers';
import { HomeDeviceIcon } from './home/HomeIcons';
import { ThermostatDialCard } from './home/ThermostatDialCard';
import { VacuumCard } from './home/VacuumCard';
import { EvChargerCard } from './home/EvChargerCard';
import { CompactTile, evModel, thermostatModel, vacuumModel } from './home/CompactTile';
import { InlineBrightnessBar, LightDetailModal, LightingQuickBar } from './home/LightControls';
import { AddControlsModal, TileInspectorModal } from './home/HomeCustomizeModals';

interface HomeViewProps {
  onOpenSettings: () => void;
  activeTheme?: ResolvedTheme;
  device?: DisplayDevice | null;
  onDeviceUpdated?: (d: DisplayDevice) => void;
}

const POLL_MS = 5000;
const EMPTY_LAYOUT: HomeLayoutConfig = { meta: {}, groupByRoom: false };

function defaultColSpan(e: HomeEntity, meta?: HomeControlMeta): number {
  if (meta?.colSpan) return meta.colSpan;
  if (e.domain === 'climate' || e.domain === 'vacuum') return 6;
  if (e.domain === 'ev_charger') return 6;
  if (meta?.size === 'wide' || e.domain === 'alarm_control_panel') return 6;
  return 3;
}

// Tiles snap to a grid of rows as well as columns, so small tiles can stack
// beside a tall one instead of leaving a hole next to it.
const ROW_PX = 64;
const GAP_PX = 16;
const MIN_COLS = 2;
const MAX_ROWS = 10;
const rowsToPx = (rows: number) => rows * ROW_PX + (rows - 1) * GAP_PX;

function defaultRowSpan(e: HomeEntity, meta?: HomeControlMeta): number {
  if (meta?.rowSpan) return meta.rowSpan;
  if (meta?.height) {
    return Math.max(1, Math.min(MAX_ROWS, Math.round((meta.height + GAP_PX) / (ROW_PX + GAP_PX))));
  }
  if (e.domain === 'climate' || e.domain === 'vacuum') return 6;
  if (e.domain === 'ev_charger') return e.ev_kind === 'vehicle' ? 3 : 4;
  return 2;
}

/** Below these sizes a rich card switches to its compact gauge form. */
function needsCompact(e: HomeEntity, w: number, h: number): boolean {
  if (e.domain === 'climate') return h < 360 || w < 300;
  if (e.domain === 'vacuum') return h < 300 || w < 300;
  if (e.domain === 'ev_charger') return e.ev_kind === 'vehicle' ? h < 190 || w < 270 : h < 200 || w < 300;
  return false;
}

interface ResizeDraft {
  entityId: string;
  colSpan: number;
  rowSpan: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onOpenSettings,
  activeTheme,
  device,
  onDeviceUpdated
}) => {
  const isDark = Boolean(activeTheme?.isDark);
  const [entities, setEntities] = useState<HomeEntity[]>([]);
  const [allControls, setAllControls] = useState<HomeEntity[]>([]);
  const [allDevices, setAllDevices] = useState<DisplayDevice[]>([]);
  const [householdEntities, setHouseholdEntities] = useState<string[]>([]);
  const [householdLayout, setHouseholdLayout] = useState<HomeLayoutConfig>(EMPTY_LAYOUT);
  // 'household' or a specific DisplayDevice.id being edited/viewed
  const [scopeTarget, setScopeTarget] = useState<string>('household');
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [layout, setLayout] = useState<HomeLayoutConfig>(EMPTY_LAYOUT);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [gridCols, setGridCols] = useState<number>(12);
  const [gridWidth, setGridWidth] = useState<number>(1000);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Edit & modal states
  const [editing, setEditing] = useState(false);
  const [addModalTab, setAddModalTab] = useState<'browse' | 'hidden' | null>(null);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [lightDetailId, setLightDetailId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [resizeDraft, setResizeDraft] = useState<ResizeDraft | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const resizeDraftRef = useRef<ResizeDraft | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Sync default viewing scope with this display's profile when not actively editing another display
  const initializedScopeRef = useRef(false);
  useEffect(() => {
    if (!device) return;
    if (!initializedScopeRef.current) {
      initializedScopeRef.current = true;
      if (device.profile?.homeMode === 'custom') {
        setScopeTarget(device.id);
      }
    } else if (!editing) {
      setScopeTarget(device.profile?.homeMode === 'custom' ? device.id : 'household');
    }
  }, [device?.id, device?.profile?.homeMode, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetDevice = useMemo(() => {
    if (scopeTarget === 'household') return null;
    if (device && device.id === scopeTarget) return device;
    return allDevices.find((d) => d.id === scopeTarget) || null;
  }, [scopeTarget, device, allDevices]);

  const effectiveDeviceQueryId =
    scopeTarget !== 'household' && targetDevice?.profile?.homeMode === 'custom'
      ? targetDevice.id
      : undefined;

  // Garage doors and blinds move something physical: first tap arms, second tap (within 4s) acts.
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Optimistic overrides survive one poll so a tap does not visibly bounce back.
  const pendingRef = useRef<Map<string, { patch: Partial<HomeEntity>; until: number }>>(new Map());

  // Responsive column count for clean mobile/tablet/desktop layout
  useEffect(() => {
    const updateCols = () => {
      const w = gridRef.current?.clientWidth || window.innerWidth;
      setGridWidth(w);
      if (w < 640) setGridCols(2);
      else if (w < 920) setGridCols(6);
      else setGridCols(12);
    };
    updateCols();
    window.addEventListener('resize', updateCols);
    return () => window.removeEventListener('resize', updateCols);
  }, []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const [cfg, devs] = await Promise.all([
        api.getHomeConfig(),
        api.getDevices().catch(() => [] as DisplayDevice[])
      ]);
      setHouseholdEntities(cfg.entities || []);
      setHouseholdLayout(cfg.layout || EMPTY_LAYOUT);
      if (devs.length) setAllDevices(devs);
    } catch {
      // keep existing config
    }
  }, []);

  // Derive active pinnedIds & layout from the selected scope (household vs specific display)
  useEffect(() => {
    if (scopeTarget === 'household') {
      setPinnedIds(householdEntities);
      setLayout(householdLayout);
    } else if (targetDevice) {
      if (targetDevice.profile?.homeMode === 'custom') {
        setPinnedIds(targetDevice.profile.homeEntities || householdEntities);
        setLayout(targetDevice.profile.homeLayout || householdLayout);
      } else {
        setPinnedIds(householdEntities);
        setLayout(householdLayout);
      }
    }
  }, [scopeTarget, targetDevice, householdEntities, householdLayout]);

  const loadAllControls = useCallback(async () => {
    try {
      const res = await api.getHomeEntities('controls');
      setAllControls(res.entities || []);
    } catch {
      // ignore
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await api.getHomeEntities('pinned', effectiveDeviceQueryId);
      const now = Date.now();
      setConfigured(res.configured);
      setError(res.error);
      setEntities(
        res.entities.map((e) => {
          const p = pendingRef.current.get(e.entity_id);
          if (p && p.until > now) return { ...e, ...p.patch };
          pendingRef.current.delete(e.entity_id);
          return e;
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the server');
    }
  }, [effectiveDeviceQueryId]);

  useEffect(() => {
    load();
    loadConfig();
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load, loadConfig]);

  useEffect(() => {
    if (addModalTab || inspectingId || editing) {
      loadAllControls();
      api.getDevices().then(setAllDevices).catch(() => undefined);
    }
  }, [addModalTab, inspectingId, editing, loadAllControls]);

  const persistConfig = useCallback(
    async (nextEntities?: string[], nextLayout?: HomeLayoutConfig) => {
      const finalEntities = nextEntities !== undefined ? nextEntities : pinnedIds;
      const finalLayout = nextLayout !== undefined ? nextLayout : layoutRef.current;
      if (nextEntities !== undefined) setPinnedIds(nextEntities);
      if (nextLayout !== undefined) setLayout(nextLayout);

      try {
        if (scopeTarget !== 'household' && targetDevice) {
          const updatedProfile = {
            ...(targetDevice.profile || {}),
            homeMode: 'custom' as const,
            homeEntities: finalEntities,
            homeLayout: finalLayout
          };
          const savedDev = await api.updateDevice(targetDevice.id, { profile: updatedProfile });
          setAllDevices((prev) => prev.map((d) => (d.id === savedDev.id ? savedDev : d)));
          if (device && savedDev.id === device.id) onDeviceUpdated?.(savedDev);
          await load();
        } else {
          const payload: { entities?: string[]; layout?: HomeLayoutConfig } = {};
          if (nextEntities !== undefined) payload.entities = nextEntities;
          if (nextLayout !== undefined) payload.layout = nextLayout;
          const saved = await api.saveHomeConfig(payload);
          setHouseholdEntities(saved.entities);
          setPinnedIds(saved.entities);
          if (saved.layout) {
            setHouseholdLayout(saved.layout);
            setLayout(saved.layout);
          }
          await load();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save Home layout');
      }
    },
    [scopeTarget, targetDevice, device, onDeviceUpdated, pinnedIds, load]
  );

  const switchScopeTarget = async (nextScope: string) => {
    setScopeTarget(nextScope);
    if (nextScope !== 'household') {
      const dev =
        (device && device.id === nextScope ? device : allDevices.find((d) => d.id === nextScope)) ||
        null;
      if (dev && dev.profile?.homeMode !== 'custom') {
        // Fork household layout into this display so customization starts from a working slate
        try {
          const forked = await api.updateDevice(dev.id, {
            profile: {
              ...(dev.profile || {}),
              homeMode: 'custom',
              homeEntities: [...householdEntities],
              homeLayout: JSON.parse(JSON.stringify(householdLayout))
            }
          });
          setAllDevices((prev) => prev.map((d) => (d.id === forked.id ? forked : d)));
          if (device && forked.id === device.id) onDeviceUpdated?.(forked);
          flash(`Created custom Home layout for ${forked.name}`);
        } catch {
          // ignore
        }
      }
    }
  };

  const resetDeviceToShared = async () => {
    if (!targetDevice) return;
    const nextProf = { ...(targetDevice.profile || {}) };
    nextProf.homeMode = 'household';
    delete nextProf.homeEntities;
    delete nextProf.homeLayout;
    try {
      const savedDev = await api.updateDevice(targetDevice.id, { profile: nextProf });
      setAllDevices((prev) => prev.map((d) => (d.id === savedDev.id ? savedDev : d)));
      if (device && savedDev.id === device.id) onDeviceUpdated?.(savedDev);
      setScopeTarget('household');
      flash(`${savedDev.name} now uses Shared Household layout`);
    } catch {
      // ignore
    }
  };

  const call = useCallback(
    async (
      e: HomeEntity,
      service: string,
      data?: Record<string, number | string | number[]>,
      optimistic?: Partial<HomeEntity>
    ) => {
      setBusy(e.entity_id);
      if (optimistic) {
        pendingRef.current.set(e.entity_id, { patch: optimistic, until: Date.now() + 6000 });
        setEntities((prev) =>
          prev.map((x) => (x.entity_id === e.entity_id ? { ...x, ...optimistic } : x))
        );
      }
      try {
        await api.callHomeService(e.domain, service, e.entity_id, data);
        setError(null);
      } catch (err) {
        pendingRef.current.delete(e.entity_id);
        setError(err instanceof Error ? err.message : 'Command failed');
      } finally {
        setBusy(null);
        window.setTimeout(load, 700);
      }
    },
    [load]
  );

  const tap = (e: HomeEntity) => {
    if (!e.available || editing) return;
    switch (e.domain) {
      case 'light':
      case 'switch':
      case 'fan':
      case 'input_boolean':
        return call(e, 'toggle', undefined, { state: e.state === 'on' ? 'off' : 'on' });
      case 'scene':
      case 'script':
        return call(e, 'turn_on');
      case 'lock':
        return e.state === 'locked' ? undefined : call(e, 'lock', undefined, { state: 'locking' });
      case 'cover':
        if (armed !== e.entity_id) {
          setArmed(e.entity_id);
          if (armTimer.current) window.clearTimeout(armTimer.current);
          armTimer.current = window.setTimeout(() => setArmed(null), 4000);
          return undefined;
        }
        setArmed(null);
        return e.state === 'open' || e.state === 'opening'
          ? call(e, 'close_cover', undefined, { state: 'closing' })
          : call(e, 'open_cover', undefined, { state: 'opening' });
      case 'button':
        return call(e, 'press');
      case 'vacuum':
        return e.state === 'cleaning'
          ? call(e, 'pause', undefined, { state: 'paused' })
          : call(e, 'start', undefined, { state: 'cleaning' });
      case 'media_player':
        return call(e, 'media_play_pause');
      default:
        return undefined;
    }
  };

  // Start corner-drag resizing on any card in Customize mode
  const startCornerResize = (
    e: HomeEntity,
    cardEl: HTMLElement | null,
    startX: number,
    startY: number
  ) => {
    if (!cardEl) return;
    const gridWidth = gridRef.current?.clientWidth || cardEl.parentElement?.clientWidth || 1000;
    const colWidth = gridWidth / 12;
    const curMeta = layoutRef.current.meta[e.entity_id];
    const origCols = defaultColSpan(e, curMeta);
    const origRows = defaultRowSpan(e, curMeta);

    const initial: ResizeDraft = { entityId: e.entity_id, colSpan: origCols, rowSpan: origRows };
    resizeDraftRef.current = initial;
    setResizeDraft(initial);

    const update = (cx: number, cy: number) => {
      const dx = cx - startX;
      const dy = cy - startY;
      const rawCols = origCols + Math.round(dx / Math.max(40, colWidth));
      const nextCols = Math.max(MIN_COLS, Math.min(12, rawCols));
      const nextRows = Math.max(1, Math.min(MAX_ROWS, origRows + Math.round(dy / (ROW_PX + GAP_PX))));
      const next: ResizeDraft = { entityId: e.entity_id, colSpan: nextCols, rowSpan: nextRows };
      resizeDraftRef.current = next;
      setResizeDraft(next);
    };

    const onMouseMove = (ev: MouseEvent) => {
      ev.preventDefault();
      update(ev.clientX, ev.clientY);
    };
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 0) return;
      ev.preventDefault();
      update(ev.touches[0].clientX, ev.touches[0].clientY);
    };
    const onEnd = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      const final = resizeDraftRef.current;
      resizeDraftRef.current = null;
      setResizeDraft(null);
      if (final) {
        const prevLayout = layoutRef.current;
        const prevMeta = prevLayout.meta[final.entityId] || {};
        const updated: HomeControlMeta = {
          ...prevMeta,
          colSpan: final.colSpan,
          rowSpan: final.rowSpan
        };
        delete updated.size;
        delete updated.height;
        persistConfig(undefined, {
          ...prevLayout,
          meta: { ...prevLayout.meta, [final.entityId]: updated }
        });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  };

  const resetCardSize = (entityId: string) => {
    const prevMeta = layout.meta[entityId];
    if (!prevMeta) return;
    const nextMeta = { ...prevMeta };
    delete nextMeta.colSpan;
    delete nextMeta.height;
    delete nextMeta.rowSpan;
    delete nextMeta.size;
    const allMeta = { ...layout.meta };
    if (Object.keys(nextMeta).length === 0) delete allMeta[entityId];
    else allMeta[entityId] = nextMeta;
    persistConfig(undefined, { ...layout, meta: allMeta });
    flash('Reset card size to auto');
  };

  // Config mutators
  const togglePinnedEntity = (entityId: string) => {
    const exists = pinnedIds.includes(entityId);
    const nextIds = exists ? pinnedIds.filter((id) => id !== entityId) : [...pinnedIds, entityId];
    if (!exists && layout.meta[entityId]?.hidden) {
      const nextMeta = { ...layout.meta };
      const clean = { ...nextMeta[entityId] };
      delete clean.hidden;
      nextMeta[entityId] = clean;
      persistConfig(nextIds, { ...layout, meta: nextMeta });
    } else {
      persistConfig(nextIds);
    }
  };

  const hideEntity = (entityId: string) => {
    const nextMeta = {
      ...layout.meta,
      [entityId]: { ...(layout.meta[entityId] || {}), hidden: true }
    };
    persistConfig(undefined, { ...layout, meta: nextMeta });
    flash('Control hidden · restore anytime from Hidden');
  };

  const unhideEntity = (entityId: string) => {
    const nextMeta = { ...layout.meta };
    if (nextMeta[entityId]) {
      const copy = { ...nextMeta[entityId] };
      delete copy.hidden;
      if (Object.keys(copy).length === 0) delete nextMeta[entityId];
      else nextMeta[entityId] = copy;
    }
    persistConfig(undefined, { ...layout, meta: nextMeta });
    flash('Control restored');
  };

  const removeEntity = (entityId: string) => {
    const nextIds = pinnedIds.filter((id) => id !== entityId);
    const nextMeta = { ...layout.meta };
    delete nextMeta[entityId];
    persistConfig(nextIds, { ...layout, meta: nextMeta });
    flash('Control removed');
  };

  const saveEntityMeta = (entityId: string, next: HomeControlMeta) => {
    const nextMeta = { ...layout.meta };
    if (Object.keys(next).length === 0) delete nextMeta[entityId];
    else nextMeta[entityId] = next;
    persistConfig(undefined, { ...layout, meta: nextMeta });
    flash('Saved control settings');
  };

  const moveEntityRelative = (entityId: string, list: HomeEntity[], dir: -1 | 1) => {
    const idx = list.findIndex((e) => e.entity_id === entityId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    const otherId = list[targetIdx].entity_id;
    const next = [...pinnedIds];
    const posA = next.indexOf(entityId);
    const posB = next.indexOf(otherId);
    if (posA === -1 || posB === -1) return;
    [next[posA], next[posB]] = [next[posB], next[posA]];
    setEntities((prev) => {
      const byId = new Map(prev.map((x) => [x.entity_id, x]));
      return next.map((id) => byId.get(id)).filter((x): x is HomeEntity => Boolean(x));
    });
    persistConfig(next);
  };

  const dropReorder = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const next = pinnedIds.filter((id) => id !== sourceId);
    const targetIdx = next.indexOf(targetId);
    if (targetIdx === -1) return;
    next.splice(targetIdx, 0, sourceId);
    setEntities((prev) => {
      const byId = new Map(prev.map((x) => [x.entity_id, x]));
      return next.map((id) => byId.get(id)).filter((x): x is HomeEntity => Boolean(x));
    });
    persistConfig(next);
  };

  // Nest vacuum routines inside their vacuum & filter hidden top-level items
  const { visibleTopLevel, vacuumRoutines, hiddenCount } = useMemo(() => {
    const grouped = groupVacuumRoutines(entities);
    const hidden = pinnedIds.filter((id) => layout.meta[id]?.hidden).length;
    const visible = grouped.topLevel.filter((e) => !layout.meta[e.entity_id]?.hidden);
    return {
      visibleTopLevel: visible,
      vacuumRoutines: grouped.vacuumRoutines,
      hiddenCount: hidden
    };
  }, [entities, pinnedIds, layout.meta]);

  const lightEntities = useMemo(
    () => visibleTopLevel.filter((e) => isLightLike(e, layout.meta[e.entity_id])),
    [visibleTopLevel, layout.meta]
  );

  const roomGroups = useMemo(() => {
    if (!layout.groupByRoom) return null;
    const map = new Map<string, HomeEntity[]>();
    for (const e of visibleTopLevel) {
      const r = layout.meta[e.entity_id]?.room?.trim() || 'Other';
      const arr = map.get(r) || [];
      arr.push(e);
      map.set(r, arr);
    }
    return Array.from(map.entries());
  }, [visibleTopLevel, layout.groupByRoom, layout.meta]);

  const hasAnyRooms = useMemo(
    () => Object.values(layout.meta).some((m) => Boolean(m.room?.trim())),
    [layout.meta]
  );

  // Quick status summary pills for top bar
  const statusSummary = useMemo(() => {
    const pills: { key: string; label: string; dotColor: string; accentBg?: string }[] = [];
    const primaryClimate = visibleTopLevel.find((e) => e.domain === 'climate' && e.available);
    if (primaryClimate && primaryClimate.current_temperature != null) {
      const act = primaryClimate.hvac_action;
      pills.push({
        key: 'climate',
        label: `${primaryClimate.current_temperature}${primaryClimate.unit || '°'}${primaryClimate.humidity != null ? ` · ${primaryClimate.humidity}%` : ''}`,
        dotColor: act === 'heating' ? '#f97316' : act === 'cooling' ? '#0ea5e9' : '#10b981'
      });
    }
    if (lightEntities.length > 0) {
      const onCount = lightEntities.filter((l) => l.available && l.state === 'on').length;
      pills.push({
        key: 'lights',
        label: onCount > 0 ? `${onCount} light${onCount === 1 ? '' : 's'} on` : 'Lights off',
        dotColor: onCount > 0 ? '#f59e0b' : '#94a3b8'
      });
    }
    const garage = visibleTopLevel.find(
      (e) => e.domain === 'cover' && (e.device_class === 'garage' || /garage/i.test(e.name))
    );
    if (garage && garage.available) {
      const open = garage.state === 'open' || garage.state === 'opening';
      pills.push({
        key: 'garage',
        label: open ? 'Garage open' : 'Garage closed',
        dotColor: open ? '#f59e0b' : '#10b981',
        accentBg: open ? 'rgba(245, 158, 11, 0.14)' : undefined
      });
    }
    const ev = visibleTopLevel.find((e) => e.domain === 'ev_charger' && e.available);
    if (ev) {
      pills.push({
        key: 'ev',
        label: ev.charging
          ? `EV · ${ev.charge_rate_kw ?? 0} kW`
          : ev.vehicle_connected
            ? 'EV · Plugged in'
            : 'EV · Unplugged',
        dotColor: ev.charging ? '#10b981' : ev.vehicle_connected ? '#38bdf8' : '#94a3b8'
      });
    }
    const vac = visibleTopLevel.find((e) => e.domain === 'vacuum' && e.available);
    if (vac) {
      const cleaning = vac.state === 'cleaning' || vac.state === 'returning';
      pills.push({
        key: 'vacuum',
        label: `${getDisplayName(vac, layout.meta[vac.entity_id])} · ${vac.state}`,
        dotColor: cleaning ? '#14b8a6' : '#94a3b8'
      });
    }
    return pills;
  }, [visibleTopLevel, lightEntities, layout.meta]);

  if (configured === false) {
    return (
      <EmptyState
        title="Connect Home Assistant"
        body="Lights, thermostats, plugs, garage, EV charging and vacuums come through Home Assistant. Add its address and an access token in Settings → Smart Home."
        actionLabel="Open Settings"
        onAction={onOpenSettings}
      />
    );
  }

  if (configured && entities.length === 0 && !error && !addModalTab) {
    return (
      <EmptyState
        title="Pick your devices"
        body="Home Assistant is connected. Choose which lights, thermostats, garage doors, EV charger, plugs and vacuums appear here."
        actionLabel="Add Controls"
        onAction={() => setAddModalTab('browse')}
        secondaryLabel="Open Settings"
        onSecondary={onOpenSettings}
      />
    );
  }

  const inspectingEntity = inspectingId
    ? entities.find((e) => e.entity_id === inspectingId) ||
      allControls.find((e) => e.entity_id === inspectingId) ||
      null
    : null;

  const lightDetailEntity = lightDetailId
    ? entities.find((e) => e.entity_id === lightDetailId) || null
    : null;

  const renderEditChrome = (e: HomeEntity, siblingList: HomeEntity[], compact = false) => {
    if (!editing) return null;
    const idx = siblingList.findIndex((x) => x.entity_id === e.entity_id);
    if (compact) {
      // Small tiles get a floating icon-only toolbar so it doesn't eat their content.
      const btn = 'w-6 h-6 rounded-md flex items-center justify-center cursor-pointer disabled:opacity-30';
      return (
        <div
          className="absolute top-1.5 left-1.5 right-1.5 z-20 flex items-center justify-between gap-1 px-1 py-0.5 rounded-xl"
          style={{
            backgroundColor: isDark ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.9)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)'
          }}
          onClick={(ev) => ev.stopPropagation()}
        >
          <div className="flex items-center gap-0.5 th-ink-secondary">
            <button type="button" disabled={idx <= 0} onClick={() => moveEntityRelative(e.entity_id, siblingList, -1)} className={btn} title="Move earlier">
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button type="button" disabled={idx < 0 || idx >= siblingList.length - 1} onClick={() => moveEntityRelative(e.entity_id, siblingList, 1)} className={btn} title="Move later">
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-0.5 th-ink-secondary">
            <button type="button" onClick={() => setInspectingId(e.entity_id)} className={btn} title="Edit icon, name & options">
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => hideEntity(e.entity_id)} className={`${btn} hover:text-amber-500`} title="Hide from Home tab">
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      );
    }
    return (
      <div
        className="flex items-center justify-between gap-1.5 pb-2.5 mb-1 border-b shrink-0"
        style={{ borderColor: 'var(--border-color)' }}
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="flex items-center gap-1">
          <span
            className="p-1 rounded-lg th-ink-muted cursor-grab active:cursor-grabbing"
            title="Drag to reorder"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => moveEntityRelative(e.entity_id, siblingList, -1)}
            className="w-7 h-7 rounded-lg th-control flex items-center justify-center cursor-pointer disabled:opacity-30"
            title="Move earlier"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={idx < 0 || idx >= siblingList.length - 1}
            onClick={() => moveEntityRelative(e.entity_id, siblingList, 1)}
            className="w-7 h-7 rounded-lg th-control flex items-center justify-center cursor-pointer disabled:opacity-30"
            title="Move later"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setInspectingId(e.entity_id)}
            className="px-2.5 h-7 rounded-lg th-control text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            title="Edit icon, name & options"
          >
            <Pencil className="w-3 h-3" /> Edit
          </button>
          <button
            type="button"
            onClick={() => hideEntity(e.entity_id)}
            className="w-7 h-7 rounded-lg th-control hover:text-amber-500 flex items-center justify-center cursor-pointer"
            title="Hide from Home tab"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const renderCard = (e: HomeEntity, siblingList: HomeEntity[]) => {
    const meta = layout.meta[e.entity_id];
    const isResizingThis = resizeDraft?.entityId === e.entity_id;
    const rawCols = isResizingThis ? resizeDraft.colSpan : defaultColSpan(e, meta);
    const effectiveCols =
      gridCols === 2
        ? rawCols >= 4
          ? 2
          : 1
        : gridCols === 6
          ? Math.max(1, Math.min(6, Math.round(rawCols / 2)))
          : rawCols;
    const rows = isResizingThis ? resizeDraft.rowSpan : defaultRowSpan(e, meta);
    const colW = (gridWidth - (gridCols - 1) * GAP_PX) / gridCols;
    const box = { w: Math.round(effectiveCols * colW + (effectiveCols - 1) * GAP_PX), h: rowsToPx(rows) };
    const compact = needsCompact(e, box.w, box.h);
    const isDragOver = dragOverId === e.entity_id && draggedId !== e.entity_id;

    const smallChrome = compact || box.w < 280 || box.h < 150;
    const chrome = renderEditChrome(e, siblingList, smallChrome);

    const cardBody = compact ? (
      <CompactTile
        entityId={e.entity_id}
        model={
          e.domain === 'climate'
            ? thermostatModel(e, meta)
            : e.domain === 'vacuum'
              ? vacuumModel(e, meta, call)
              : evModel(e, meta)
        }
        box={box}
        isDark={isDark}
        available={e.available}
        editing={editing}
        editChrome={chrome}
        busy={busy === e.entity_id}
        onOpen={() => setExpandedId(e.entity_id)}
      />
    ) : (
      renderFullBody(e, meta, chrome, box)
    );

    return renderShell(e, effectiveCols, rows, isResizingThis, isDragOver, cardBody);
  };

  const renderFullBody = (
    e: HomeEntity,
    meta: HomeControlMeta | undefined,
    chrome: React.ReactNode,
    box: { w: number; h: number }
  ) => {
    const mini = box.h < 110;
    const roomy = box.h >= 180;
    {
      if (e.domain === 'climate') {
        return (
          <ThermostatDialCard
            e={e}
            meta={meta}
            isDark={isDark}
            busy={busy === e.entity_id}
            editing={editing}
            editChrome={chrome}
            onCall={call}
          />
        );
      }
      if (e.domain === 'vacuum') {
        return (
          <VacuumCard
            e={e}
            meta={meta}
            routines={vacuumRoutines[e.entity_id] || []}
            allMeta={layout.meta}
            isDark={isDark}
            busyId={busy}
            editing={editing}
            editChrome={chrome}
            onManageRoutines={() => setInspectingId(e.entity_id)}
            onUpdateMeta={(patch) =>
              saveEntityMeta(e.entity_id, { ...(layout.meta[e.entity_id] || {}), ...patch })
            }
            onCall={call}
          />
        );
      }
      if (e.domain === 'ev_charger') {
        return (
          <EvChargerCard
            e={e}
            meta={meta}
            isDark={isDark}
            editing={editing}
            editChrome={chrome}
            box={box}
          />
        );
      }

      // Standard accessory tile
      const iconKey = resolveEntityIconKey(e, meta);
      const lightLike = isLightLike(e, meta);
      const on = isEntityActive(e);
      const isGarage = e.domain === 'cover' && (e.device_class === 'garage' || iconKey === 'garage');
      const isLock = e.domain === 'lock';
      const lightRgb = lightLike ? getLightAccentRgb(e) : ([245, 158, 11] as [number, number, number]);

      let tileBg = 'var(--surface-bg)';
      let tileBorder = 'var(--border-color)';
      let iconBg = 'var(--control-bg)';
      let iconColor = 'var(--ink-secondary)';
      let iconShadow: string | undefined;

      if (lightLike && on) {
        tileBg = rgbCss(lightRgb, isDark ? 0.16 : 0.14);
        tileBorder = rgbCss(lightRgb, 0.45);
        iconBg = rgbCss(lightRgb);
        iconColor = '#ffffff';
        iconShadow = `0 6px 18px -4px ${rgbCss(lightRgb, 0.55)}`;
      } else if (isGarage) {
        if (on) {
          tileBg = isDark ? 'rgba(245, 158, 11, 0.16)' : 'rgba(251, 191, 36, 0.15)';
          tileBorder = 'rgba(245, 158, 11, 0.48)';
          iconBg = '#f59e0b';
          iconColor = '#ffffff';
          iconShadow = '0 6px 16px -4px rgba(245, 158, 11, 0.5)';
        } else {
          iconBg = isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.12)';
          iconColor = '#10b981';
        }
      } else if (isLock) {
        const unlocked = e.state === 'unlocked' || e.state === 'unlocking';
        if (unlocked) {
          tileBg = isDark ? 'rgba(244, 63, 94, 0.14)' : 'rgba(244, 63, 94, 0.08)';
          tileBorder = 'rgba(244, 63, 94, 0.42)';
          iconBg = '#f43f5e';
          iconColor = '#ffffff';
        } else {
          iconBg = isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.12)';
          iconColor = '#10b981';
        }
      } else if (on) {
        tileBg = isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(22, 119, 179, 0.1)';
        tileBorder = 'rgba(56, 189, 248, 0.42)';
        iconBg = 'var(--fab-blue)';
        iconColor = '#ffffff';
      }

      const isArmed = armed === e.entity_id;
      const tileShadow = isDark ? '0 8px 24px -12px rgba(0,0,0,0.45)' : '0 6px 20px -12px rgba(15,23,42,0.1)';

      if (mini) {
        // One-row tile: icon, name and state side by side.
        return (
          <div
            data-entity={e.entity_id}
            className={`relative h-full rounded-[20px] border px-3 flex items-center gap-3 select-none transition-all ${
              e.available ? (editing ? '' : 'cursor-pointer active:scale-[0.98]') : 'opacity-50'
            } ${editing ? 'ring-1 ring-sky-400/40' : ''} ${isArmed ? 'ring-2 ring-amber-500' : ''}`}
            style={{ backgroundColor: tileBg, borderColor: isArmed ? '#f59e0b' : tileBorder, boxShadow: tileShadow }}
            onClick={() => tap(e)}
          >
            {chrome}
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-all"
              style={{ backgroundColor: iconBg, color: iconColor, boxShadow: iconShadow }}
            >
              <HomeDeviceIcon iconKey={iconKey} state={e.state} active={on} className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold th-ink truncate" title={e.name}>
                {getDisplayName(e, meta)}
              </div>
              {isArmed ? (
                <div className="text-[11.5px] font-bold text-amber-500 animate-pulse truncate">
                  Tap again to {e.state === 'open' || e.state === 'opening' ? 'close' : 'open'}
                </div>
              ) : (
                <div className="text-[11.5px] th-ink-muted truncate">{prettyEntityState(e)}</div>
              )}
            </div>
            {busy === e.entity_id && (
              <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-500 border-t-transparent animate-spin shrink-0" />
            )}
          </div>
        );
      }

      return (
        <div
          data-entity={e.entity_id}
          className={`relative h-full rounded-[24px] border p-4 flex flex-col justify-between gap-3 select-none transition-all overflow-hidden ${
            e.available ? (editing ? '' : 'cursor-pointer active:scale-[0.98]') : 'opacity-50'
          } ${editing ? 'ring-1 ring-sky-400/40' : ''} ${isArmed ? 'ring-2 ring-amber-500' : ''}`}
          style={{
            backgroundColor: tileBg,
            borderColor: isArmed ? '#f59e0b' : tileBorder,
            boxShadow: isDark
              ? '0 8px 24px -12px rgba(0,0,0,0.45)'
              : '0 6px 20px -12px rgba(15,23,42,0.1)'
          }}
          onClick={() => tap(e)}
        >
          {chrome}

          <div className="flex items-start justify-between gap-2">
            <span
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-all"
              style={{ backgroundColor: iconBg, color: iconColor, boxShadow: iconShadow }}
            >
              <HomeDeviceIcon iconKey={iconKey} state={e.state} active={on} className="w-6 h-6" />
            </span>

            <div className="flex items-center gap-1.5">
              {busy === e.entity_id && (
                <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
              )}
              {lightLike && !editing && e.available && (
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setLightDetailId(e.entity_id);
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
                    color: 'var(--ink-secondary)'
                  }}
                  title="Light brightness & color controls"
                  aria-label="Open light controls"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold th-ink truncate" title={e.name}>
              {getDisplayName(e, meta)}
            </div>
            {isArmed ? (
              <div className="text-[12px] font-bold text-amber-500 animate-pulse">
                Tap again to {e.state === 'open' || e.state === 'opening' ? 'close' : 'open'}
              </div>
            ) : (
              <div className="text-[12px] th-ink-muted truncate">{prettyEntityState(e)}</div>
            )}
          </div>

          {e.domain === 'light' && e.dimmable && e.state === 'on' && !editing && roomy && (
            <InlineBrightnessBar
              value={e.brightness_pct ?? 100}
              accentRgb={lightRgb}
              isDark={isDark}
              onCommit={(v) => call(e, 'turn_on', { brightness_pct: v }, { brightness_pct: v })}
            />
          )}

          {e.domain === 'fan' && e.state === 'on' && e.percentage != null && !editing && roomy && (
            <InlineBrightnessBar
              value={e.percentage}
              accentRgb={[56, 189, 248]}
              isDark={isDark}
              onCommit={(v) => call(e, 'set_percentage', { percentage: v }, { percentage: v })}
            />
          )}

          {e.domain === 'media_player' && e.available && e.state !== 'off' && !editing && roomy && (
            <div className="flex gap-1.5" onClick={(ev) => ev.stopPropagation()}>
              <button
                type="button"
                onClick={() => call(e, 'volume_down')}
                className="flex-1 py-1.5 rounded-xl th-control flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                aria-label="Volume down"
              >
                <Volume1 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => call(e, 'volume_up')}
                className="flex-1 py-1.5 rounded-xl th-control flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                aria-label="Volume up"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
          )}

          {e.domain === 'alarm_control_panel' && e.available && !editing && roomy && (
            <div className="flex gap-2" onClick={(ev) => ev.stopPropagation()}>
              <button
                type="button"
                className="flex-1 px-3 py-1.5 rounded-xl text-[12px] font-semibold th-control cursor-pointer"
                onClick={() => call(e, 'alarm_arm_home')}
              >
                Arm Home
              </button>
              <button
                type="button"
                className="flex-1 px-3 py-1.5 rounded-xl text-[12px] font-semibold th-control cursor-pointer"
                onClick={() => call(e, 'alarm_arm_away')}
              >
                Arm Away
              </button>
            </div>
          )}
        </div>
      );
    }
  };

  const renderShell = (
    e: HomeEntity,
    effectiveCols: number,
    rows: number,
    isResizingThis: boolean,
    isDragOver: boolean,
    cardBody: React.ReactNode
  ) => {
    return (
      <div
        key={e.entity_id}
        draggable={editing && !resizeDraft}
        onDragStart={() => editing && !resizeDraft && setDraggedId(e.entity_id)}
        onDragOver={(ev) => {
          if (!editing || resizeDraft) return;
          ev.preventDefault();
          setDragOverId(e.entity_id);
        }}
        onDragLeave={() => setDragOverId((cur) => (cur === e.entity_id ? null : cur))}
        onDrop={(ev) => {
          ev.preventDefault();
          if (editing && draggedId && !resizeDraft) dropReorder(draggedId, e.entity_id);
          setDraggedId(null);
          setDragOverId(null);
        }}
        onDragEnd={() => {
          setDraggedId(null);
          setDragOverId(null);
        }}
        className={`relative min-w-0 transition-transform ${
          isDragOver ? 'ring-2 ring-sky-500 rounded-[28px] scale-[1.01]' : ''
        }`}
        style={{
          gridColumn: `span ${effectiveCols} / span ${effectiveCols}`,
          gridRow: `span ${rows} / span ${rows}`
        }}
      >
        {cardBody}

        {/* Live Size Badge while Corner-Resizing */}
        {isResizingThis && resizeDraft && (
          <div className="absolute bottom-3 left-3 z-30 px-2.5 py-0.5 rounded-full bg-slate-900/90 text-white text-[11px] font-semibold tabular-nums pointer-events-none shadow-lg">
            {resizeDraft.colSpan} × {resizeDraft.rowSpan}
          </div>
        )}

        {/* Bottom-Right Corner Resize Handle (active in Customize mode) */}
        {editing && (
          <div
            onMouseDown={(ev) => {
              ev.stopPropagation();
              ev.preventDefault();
              if (ev.button === 0) {
                startCornerResize(e, ev.currentTarget.parentElement, ev.clientX, ev.clientY);
              }
            }}
            onTouchStart={(ev) => {
              ev.stopPropagation();
              if (ev.touches.length === 1) {
                startCornerResize(
                  e,
                  ev.currentTarget.parentElement,
                  ev.touches[0].clientX,
                  ev.touches[0].clientY
                );
              }
            }}
            onDoubleClick={(ev) => {
              ev.stopPropagation();
              resetCardSize(e.entity_id);
            }}
            title="Drag corner to resize · Double-click to reset"
            className="absolute bottom-1 right-1 z-30 w-8 h-8 flex items-end justify-end p-1.5 cursor-nwse-resize select-none group/corner"
            style={{ touchAction: 'none' }}
          >
            <svg
              viewBox="0 0 16 16"
              className="w-4 h-4 text-sky-400 opacity-80 group-hover/corner:opacity-100 group-hover/corner:scale-110 transition-all"
              fill="none"
            >
              <path
                d="M13 4.5V10.5C13 11.88 11.88 13 10.5 13H4.5"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
        )}
      </div>
    );
  };

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
    gridAutoRows: `${ROW_PX}px`,
    gridAutoFlow: 'row dense'
  };

  const expandedEntity = expandedId ? entities.find((x) => x.entity_id === expandedId) : undefined;
  const expandedBox = expandedEntity
    ? {
        w: Math.min(560, Math.round(window.innerWidth * 0.92)),
        h:
          expandedEntity.domain === 'climate'
            ? 520
            : expandedEntity.domain === 'vacuum'
              ? 600
              : expandedEntity.ev_kind === 'vehicle'
                ? 230
                : 320
      }
    : null;

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5" style={{ backgroundColor: 'var(--canvas-bg)' }}>
      {expandedEntity && expandedBox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(2,6,23,0.55)', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)' }}
          onClick={() => setExpandedId(null)}
        >
          <div
            style={{ width: expandedBox.w, height: Math.min(expandedBox.h, window.innerHeight - 32) }}
            onClick={(ev) => ev.stopPropagation()}
          >
            {renderFullBody(expandedEntity, layout.meta[expandedEntity.entity_id], null, expandedBox)}
          </div>
        </div>
      )}
      {/* Top Status & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!editing && targetDevice?.profile?.homeMode === 'custom' && (
            <div
              className="px-3 py-1.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5"
              style={{
                backgroundColor: isDark ? 'rgba(56, 189, 248, 0.12)' : 'rgba(22, 119, 179, 0.08)',
                borderColor: 'rgba(56, 189, 248, 0.3)',
                color: 'var(--fab-blue)'
              }}
              title="This display is using its own custom Home layout"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{targetDevice.name}</span>
            </div>
          )}
          {statusSummary.map((pill) => (
            <div
              key={pill.key}
              className="px-3 py-1.5 rounded-full border text-[12px] font-semibold th-ink-secondary inline-flex items-center gap-2"
              style={{
                backgroundColor: pill.accentBg || 'var(--surface-bg)',
                borderColor: 'var(--border-color)'
              }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: pill.dotColor }}
              />
              <span className="capitalize">{pill.label}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {editing && (
            <>
              {(hasAnyRooms || layout.groupByRoom) && (
                <button
                  type="button"
                  onClick={() =>
                    persistConfig(undefined, { ...layout, groupByRoom: !layout.groupByRoom })
                  }
                  className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                    layout.groupByRoom ? 'text-white border-transparent' : 'th-control'
                  }`}
                  style={
                    layout.groupByRoom
                      ? { backgroundColor: 'var(--fab-blue)' }
                      : { borderColor: 'var(--border-color)' }
                  }
                >
                  <Layers className="w-3.5 h-3.5" />
                  Group by room
                </button>
              )}
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setAddModalTab('hidden')}
                  className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  Hidden ({hiddenCount})
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => setAddModalTab('browse')}
            className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold th-control inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditing((v) => !v);
              setArmed(null);
            }}
            className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              editing ? 'text-white shadow-sm' : 'th-control'
            }`}
            style={editing ? { backgroundColor: 'var(--fab-blue)' } : undefined}
          >
            {editing ? (
              <>
                <Check className="w-3.5 h-3.5 stroke-[2.5]" /> Done
              </>
            ) : (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5" /> Customize
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-8 h-8 rounded-full th-control flex items-center justify-center cursor-pointer"
            title="Smart Home & Presence Settings"
            aria-label="Open Smart Home Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Edit Mode Hint Banner + Per-Device Layout Switcher */}
      {editing && (
        <div
          className="px-4 py-3 rounded-2xl border flex flex-col gap-2.5 text-[12.5px]"
          style={{
            backgroundColor: isDark ? 'rgba(56, 189, 248, 0.1)' : 'rgba(22, 119, 179, 0.07)',
            borderColor: 'rgba(56, 189, 248, 0.3)'
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold th-ink inline-flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-sky-500" />
                Editing layout for:
              </span>
              <select
                value={scopeTarget}
                onChange={(ev) => switchScopeTarget(ev.target.value)}
                className="px-3 py-1 rounded-xl text-[12.5px] font-semibold th-input cursor-pointer"
              >
                <option value="household">Shared (All Displays)</option>
                {device && (
                  <option value={device.id}>
                    {device.name} (this display){device.profile?.homeMode === 'custom' ? ' · custom' : ''}
                  </option>
                )}
                {allDevices
                  .filter((d) => !device || d.id !== device.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                      {d.profile?.homeMode === 'custom' ? ' · custom' : ''}
                    </option>
                  ))}
              </select>
              {targetDevice?.profile?.homeMode === 'custom' && (
                <button
                  type="button"
                  onClick={resetDeviceToShared}
                  className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold th-control inline-flex items-center gap-1 cursor-pointer"
                  title="Revert this display back to the Shared Household layout"
                >
                  <RotateCcw className="w-3 h-3" /> Use Shared
                </button>
              )}
            </div>
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setAddModalTab('hidden')}
                className="font-semibold text-sky-600 hover:underline cursor-pointer"
              >
                View {hiddenCount} hidden
              </button>
            )}
          </div>
          <span className="th-ink-secondary text-[12px]">
            Drag corners to resize (double-click corner to reset), drag tiles or arrows to reorder, or tap <strong>Edit</strong> for icons &amp; map orientation.
          </span>
        </div>
      )}

      {/* Toast & Error */}
      {toast && (
        <div
          className="fixed bottom-6 right-6 z-40 px-4 py-2.5 rounded-full shadow-xl text-[13px] font-semibold text-white animate-fadeIn"
          style={{ backgroundColor: isDark ? '#1e293b' : '#0f172a' }}
        >
          {toast}
        </div>
      )}

      {error && (
        <div className="px-4 py-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-[13px] font-medium">
          {error}
        </div>
      )}

      {/* Quick Lighting Presets Bar */}
      {lightEntities.length > 0 && (
        <LightingQuickBar
          lights={lightEntities}
          isDark={isDark}
          editing={editing}
          onCall={call}
        />
      )}

      {/* Unified Resizable 12-Column Home Grid */}
      <div ref={gridRef}>
        {visibleTopLevel.length > 0 &&
          (roomGroups ? (
            <div className="space-y-5">
              {roomGroups.map(([roomName, items]) => (
                <div key={roomName} className="space-y-2.5">
                  <div className="text-[12px] font-bold uppercase tracking-wider th-ink-muted px-1">
                    {roomName}
                  </div>
                  <div
                    className="grid gap-4"
                    style={gridStyle}
                  >
                    {items.map((e) => renderCard(e, items))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              className="grid gap-4"
              style={gridStyle}
            >
              {visibleTopLevel.map((e) => renderCard(e, visibleTopLevel))}
            </div>
          ))}
      </div>

      {/* All Hidden State */}
      {visibleTopLevel.length === 0 && hiddenCount > 0 && (
        <div className="py-12 text-center space-y-3">
          <div className="text-[15px] font-semibold th-ink">All pinned controls are hidden</div>
          <button
            type="button"
            onClick={() => setAddModalTab('hidden')}
            className="px-4 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--fab-blue)' }}
          >
            Show Hidden Controls ({hiddenCount})
          </button>
        </div>
      )}

      {/* Modals */}
      {addModalTab && (
        <AddControlsModal
          allControls={allControls}
          pinnedIds={pinnedIds}
          layout={layout}
          initialTab={addModalTab}
          isDark={isDark}
          onToggleEntity={togglePinnedEntity}
          onUnhideEntity={unhideEntity}
          onRemoveEntity={removeEntity}
          onClose={() => setAddModalTab(null)}
        />
      )}

      {inspectingEntity && (
        <TileInspectorModal
          entity={inspectingEntity}
          meta={layout.meta[inspectingEntity.entity_id] || {}}
          allControls={allControls}
          pinnedIds={pinnedIds}
          allMeta={layout.meta}
          isDark={isDark}
          onSaveMeta={saveEntityMeta}
          onToggleEntity={togglePinnedEntity}
          onReorderIds={(nextIds) => persistConfig(nextIds)}
          onHideEntity={hideEntity}
          onRemoveEntity={removeEntity}
          onClose={() => setInspectingId(null)}
        />
      )}

      {lightDetailEntity && (
        <LightDetailModal
          entity={lightDetailEntity}
          meta={layout.meta[lightDetailEntity.entity_id]}
          isDark={isDark}
          onCall={call}
          onCustomize={() => setInspectingId(lightDetailEntity.entity_id)}
          onClose={() => setLightDetailId(null)}
        />
      )}
    </div>
  );
};

const EmptyState: React.FC<{
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}> = ({ title, body, actionLabel, onAction, secondaryLabel, onSecondary }) => (
  <div className="flex-1 flex items-center justify-center p-8" style={{ backgroundColor: 'var(--canvas-bg)' }}>
    <div className="max-w-md text-center">
      <div className="w-16 h-16 rounded-3xl th-control flex items-center justify-center mx-auto mb-4">
        <House className="w-8 h-8 th-ink-muted" />
      </div>
      <h2 className="font-editorial text-[26px] th-ink mb-2">{title}</h2>
      <p className="text-[14px] th-ink-secondary mb-5">{body}</p>
      <div className="flex items-center justify-center gap-2.5 flex-wrap">
        <button
          onClick={onAction}
          className="px-5 py-2.5 rounded-full text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          <Plus className="w-4 h-4" /> {actionLabel}
        </button>
        {secondaryLabel && onSecondary && (
          <button
            onClick={onSecondary}
            className="px-4 py-2.5 rounded-full th-control text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Settings className="w-4 h-4" /> {secondaryLabel}
          </button>
        )}
      </div>
    </div>
  </div>
);
