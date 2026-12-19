import type { DashboardWidgetConfig, DashboardWidgetType } from '../types';

export const WIDGET_GAP = 16;
export const MIN_WIDGET_W = 22; // percentage of canvas width
export const MAX_WIDGET_H = 780;

export const WIDGET_CATALOG: { id: DashboardWidgetType; label: string; desc: string }[] = [
  { id: 'schedule', label: "Today's Schedule", desc: "Today's calendar events" },
  { id: 'cameras', label: 'Cameras', desc: 'Live mini previews of your cameras' },
  { id: 'weather', label: 'Weather & Hourly', desc: 'Current temp, hourly & multi-day' },
  { id: 'chores', label: 'Chores', desc: 'Checkable household tasks' },
  { id: 'notes', label: 'Family Notes', desc: 'Pinned & recent sticky notes' },
  { id: 'countdowns', label: 'Countdowns', desc: 'Days until milestones & annual events' },
  { id: 'radar', label: 'Live Doppler Radar', desc: 'Theme-matched animated precipitation map' },
  { id: 'upcoming', label: 'Upcoming Week', desc: 'Next 7 days of events ahead' },
  { id: 'home-controls', label: 'Smart Home Controls', desc: 'Quick tiles for garage, vacuum, lights, EV & climate' },
  { id: 'thermostat', label: 'Thermostat', desc: 'Interactive Apple Home temperature dial' }
];

export const WIDGET_MIN_HEIGHT: Record<DashboardWidgetType, number> = {
  schedule: 185,
  cameras: 195,
  weather: 176,
  chores: 185,
  notes: 165,
  countdowns: 120,
  radar: 200,
  upcoming: 185,
  'home-controls': 170,
  thermostat: 280
};

export const WIDGET_DEFAULT_SIZE: Record<DashboardWidgetType, { w: number; h: number }> = {
  schedule: { w: 50, h: 340 },
  cameras: { w: 50, h: 340 },
  weather: { w: 50, h: 204 },
  chores: { w: 50, h: 320 },
  notes: { w: 50, h: 244 },
  countdowns: { w: 50, h: 128 },
  radar: { w: 50, h: 310 },
  upcoming: { w: 50, h: 260 },
  'home-controls': { w: 50, h: 280 },
  thermostat: { w: 50, h: 390 }
};

/**
 * Balanced, zero-gap default bento layout:
 * Left stack:  340 + 16 + 204 + 16 + 244 = 820px
 * Right stack: 340 + 16 + 320 + 16 + 128 = 820px
 */
export const DEFAULT_FREEFLOW_LAYOUT: DashboardWidgetConfig[] = [
  { id: 'schedule', x: 0, y: 0, w: 50, h: 340 },
  { id: 'cameras', x: 50, y: 0, w: 50, h: 340 },
  { id: 'weather', x: 0, y: 356, w: 50, h: 204 },
  { id: 'chores', x: 50, y: 356, w: 50, h: 320 },
  { id: 'notes', x: 0, y: 576, w: 50, h: 244 },
  { id: 'countdowns', x: 50, y: 692, w: 50, h: 128 }
];

const HORIZ_EPS = 0.4;

function horizOverlaps(a: DashboardWidgetConfig, b: DashboardWidgetConfig): boolean {
  return a.x < b.x + b.w - HORIZ_EPS && a.x + a.w > b.x + HORIZ_EPS;
}

function rectsOverlap(a: DashboardWidgetConfig, b: DashboardWidgetConfig): boolean {
  return (
    horizOverlaps(a, b) &&
    a.y < b.y + b.h + WIDGET_GAP - 1 &&
    a.y + a.h + WIDGET_GAP - 1 > b.y
  );
}

export function clampWidget(w: DashboardWidgetConfig): DashboardWidgetConfig {
  const minH = WIDGET_MIN_HEIGHT[w.id] ?? 150;
  const clampedW = Math.min(100, Math.max(MIN_WIDGET_W, Math.round(w.w * 2) / 2));
  const clampedX = Math.min(100 - clampedW, Math.max(0, Math.round(w.x * 2) / 2));
  const clampedH = Math.min(MAX_WIDGET_H, Math.max(minH, Math.round(w.h)));
  const clampedY = Math.max(0, Math.round(w.y));
  return { id: w.id, x: clampedX, y: clampedY, w: clampedW, h: clampedH };
}

/**
 * Finds the highest non-overlapping y >= 0 for `item` among `placed` widgets.
 * This lets smaller widgets naturally tuck into open vertical pockets — eliminating awkward gaps!
 */
function findHighestOpenY(
  item: DashboardWidgetConfig,
  placed: DashboardWidgetConfig[],
  minY = 0
): number {
  const blockers = placed
    .filter((b) => b.id !== item.id && horizOverlaps(item, b))
    .sort((a, b) => a.y - b.y);

  let candidateY = Math.max(0, minY);
  for (const b of blockers) {
    if (candidateY + item.h + WIDGET_GAP <= b.y) {
      // Fits cleanly above this blocker
      break;
    }
    if (candidateY < b.y + b.h + WIDGET_GAP) {
      candidateY = b.y + b.h + WIDGET_GAP;
    }
  }
  return Math.round(candidateY);
}

/**
 * Compacts all widgets straight upward with zero overlaps and zero vertical voids.
 */
export function compactLayout(items: DashboardWidgetConfig[]): DashboardWidgetConfig[] {
  const sorted = items
    .map(clampWidget)
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));

  const placed: DashboardWidgetConfig[] = [];
  for (const item of sorted) {
    const y = findHighestOpenY(item, placed);
    placed.push({ ...item, y });
  }
  return placed;
}

/**
 * Resolves collisions in real time while a single widget (`activeId`) is being dragged or resized:
 * - Keeps `active` pinned at its requested `(x, y, w, h)`
 * - Gently pushes colliding siblings below `active`
 * - Compacts all non-active siblings upward around `active` so gaps close immediately
 */
export function resolveLiveLayout(
  items: DashboardWidgetConfig[],
  activeWidget: DashboardWidgetConfig
): DashboardWidgetConfig[] {
  const pinned = clampWidget(activeWidget);
  const others = items
    .filter((i) => i.id !== pinned.id)
    .map(clampWidget)
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));

  const placed: DashboardWidgetConfig[] = [pinned];

  for (const item of others) {
    // If this sibling is overlapping the active widget and its center is below active's top,
    // push it below active; otherwise allow it to sit cleanly above active if it fits!
    let candidate = { ...item };
    if (rectsOverlap(candidate, pinned)) {
      const siblingMid = candidate.y + candidate.h / 2;
      const activeMid = pinned.y + pinned.h / 2;
      if (siblingMid < activeMid && pinned.y >= candidate.h + WIDGET_GAP) {
        // Try fitting above pinned first
        const aboveY = findHighestOpenY(candidate, placed.filter((p) => p.id !== pinned.id));
        if (aboveY + candidate.h + WIDGET_GAP <= pinned.y) {
          candidate.y = aboveY;
        } else {
          candidate.y = findHighestOpenY(candidate, placed, pinned.y + pinned.h + WIDGET_GAP);
        }
      } else {
        candidate.y = findHighestOpenY(candidate, placed, pinned.y + pinned.h + WIDGET_GAP);
      }
    } else {
      // Float smoothly upward to fill any space vacated by the dragged widget
      candidate.y = findHighestOpenY(candidate, placed);
    }
    placed.push(candidate);
  }

  return placed;
}

/**
 * Magnetic horizontal edge snapping (not a rigid grid — snaps gently within `thresholdPct`
 * to canvas edges, clean proportions, or sibling widget edges so cards sit flush).
 */
export function snapMoveX(
  rawX: number,
  w: number,
  others: DashboardWidgetConfig[],
  thresholdPct = 2.0
): number {
  const clamped = Math.min(100 - w, Math.max(0, rawX));
  const leftTargets = new Set<number>([0, 33.333, 50, 66.667, 100 - w]);
  const rightTargets = new Set<number>([100, 33.333, 50, 66.667]);

  for (const o of others) {
    leftTargets.add(o.x);
    leftTargets.add(o.x + o.w);
    rightTargets.add(o.x);
    rightTargets.add(o.x + o.w);
  }

  let bestX = clamped;
  let bestDist = thresholdPct;

  for (const t of leftTargets) {
    if (t < 0 || t + w > 100.01) continue;
    const d = Math.abs(clamped - t);
    if (d < bestDist) {
      bestDist = d;
      bestX = Math.min(100 - w, Math.max(0, t));
    }
  }

  for (const t of rightTargets) {
    const candidateLeft = t - w;
    if (candidateLeft < -0.01 || t > 100.01) continue;
    const d = Math.abs(clamped + w - t);
    if (d < bestDist) {
      bestDist = d;
      bestX = Math.min(100 - w, Math.max(0, candidateLeft));
    }
  }

  return Math.round(bestX * 2) / 2;
}

export function snapResizeRight(
  x: number,
  rawW: number,
  others: DashboardWidgetConfig[],
  thresholdPct = 2.0
): number {
  const clampedW = Math.min(100 - x, Math.max(MIN_WIDGET_W, rawW));
  const rawRight = x + clampedW;
  const targets = new Set<number>([33.333, 50, 66.667, 100]);
  for (const o of others) {
    targets.add(o.x);
    targets.add(o.x + o.w);
  }

  let bestRight = rawRight;
  let bestDist = thresholdPct;
  for (const t of targets) {
    if (t - x < MIN_WIDGET_W || t > 100.01) continue;
    const d = Math.abs(rawRight - t);
    if (d < bestDist) {
      bestDist = d;
      bestRight = Math.min(100, t);
    }
  }

  return Math.round((bestRight - x) * 2) / 2;
}

export function snapResizeLeft(
  rightEdge: number,
  rawX: number,
  others: DashboardWidgetConfig[],
  thresholdPct = 2.0
): { x: number; w: number } {
  const maxX = rightEdge - MIN_WIDGET_W;
  const clampedX = Math.min(maxX, Math.max(0, rawX));
  const targets = new Set<number>([0, 33.333, 50, 66.667]);
  for (const o of others) {
    targets.add(o.x);
    targets.add(o.x + o.w);
  }

  let bestX = clampedX;
  let bestDist = thresholdPct;
  for (const t of targets) {
    if (t < 0 || rightEdge - t < MIN_WIDGET_W) continue;
    const d = Math.abs(clampedX - t);
    if (d < bestDist) {
      bestDist = d;
      bestX = t;
    }
  }

  const finalX = Math.round(bestX * 2) / 2;
  const finalW = Math.round((rightEdge - finalX) * 2) / 2;
  return { x: finalX, w: Math.max(MIN_WIDGET_W, finalW) };
}

export function snapResizeBottom(
  y: number,
  rawH: number,
  id: DashboardWidgetType,
  others: DashboardWidgetConfig[],
  thresholdPx = 12
): number {
  const minH = WIDGET_MIN_HEIGHT[id] ?? 150;
  const clampedH = Math.min(MAX_WIDGET_H, Math.max(minH, rawH));
  const rawBottom = y + clampedH;

  let bestBottom = rawBottom;
  let bestDist = thresholdPx;
  for (const o of others) {
    const targetBottom = o.y + o.h;
    if (targetBottom - y < minH) continue;
    const d = Math.abs(rawBottom - targetBottom);
    if (d < bestDist) {
      bestDist = d;
      bestBottom = targetBottom;
    }
  }

  return Math.round(bestBottom - y);
}

/**
 * Finds the best gap-free spot to insert a newly added widget.
 */
export function placeNewWidget(
  existing: DashboardWidgetConfig[],
  id: DashboardWidgetType
): DashboardWidgetConfig[] {
  const def = WIDGET_DEFAULT_SIZE[id] || { w: 50, h: 240 };
  const candidatePositions = [0, 50];
  let bestX = 0;
  let bestY = Infinity;

  for (const cx of candidatePositions) {
    const probe: DashboardWidgetConfig = { id, x: cx, y: 0, w: def.w, h: def.h };
    const y = findHighestOpenY(probe, existing);
    if (y < bestY) {
      bestY = y;
      bestX = cx;
    }
  }

  return compactLayout([...existing, { id, x: bestX, y: bestY, w: def.w, h: def.h }]);
}

/**
 * Migrates legacy `{ id, span, size }` layouts cleanly into free-flow packed coordinates.
 */
export function normalizeDashboardLayout(raw: unknown): DashboardWidgetConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_FREEFLOW_LAYOUT;

  const validIds = new Set<DashboardWidgetType>([
    'schedule',
    'cameras',
    'weather',
    'chores',
    'notes',
    'countdowns',
    'radar',
    'upcoming',
    'home-controls',
    'thermostat'
  ]);

  const seen = new Set<string>();
  const filtered = raw.filter(
    (item): item is DashboardWidgetConfig =>
      Boolean(item && typeof item === 'object' && validIds.has(item.id) && !seen.has(item.id)) &&
      (seen.add(item.id), true)
  );
  if (filtered.length === 0) return DEFAULT_FREEFLOW_LAYOUT;

  const hasFreeCoords = filtered.every(
    (w) =>
      typeof w.x === 'number' &&
      typeof w.y === 'number' &&
      typeof w.w === 'number' &&
      typeof w.h === 'number' &&
      Number.isFinite(w.x) &&
      Number.isFinite(w.y) &&
      Number.isFinite(w.w) &&
      Number.isFinite(w.h)
  );

  if (hasFreeCoords) {
    return compactLayout(filtered);
  }

  // If migrating the exact default legacy layout, upgrade directly to the balanced bento defaults
  const defaultIds = DEFAULT_FREEFLOW_LAYOUT.map((w) => w.id).join(',');
  if (
    filtered.map((w) => w.id).join(',') === defaultIds &&
    filtered.every((w) => (w.span ?? 1) === 1)
  ) {
    return DEFAULT_FREEFLOW_LAYOUT;
  }

  // Migrate custom legacy span/size items cleanly using gap-free packing
  let acc: DashboardWidgetConfig[] = [];
  for (const item of filtered) {
    const def = WIDGET_DEFAULT_SIZE[item.id] || { w: 50, h: 240 };
    const w = item.span === 2 ? 100 : def.w;
    const h =
      item.size === 'lg'
        ? Math.round(def.h * 1.35)
        : item.size === 'sm'
        ? Math.min(def.h, 210)
        : def.h;

    if (w >= 90) {
      const probe: DashboardWidgetConfig = { id: item.id, x: 0, y: 0, w: 100, h };
      const y = findHighestOpenY(probe, acc);
      acc = [...acc, { id: item.id, x: 0, y, w: 100, h }];
    } else {
      const leftY = findHighestOpenY({ id: item.id, x: 0, y: 0, w, h }, acc);
      const rightY = findHighestOpenY({ id: item.id, x: 50, y: 0, w, h }, acc);
      const x = leftY <= rightY ? 0 : 50;
      acc = [...acc, { id: item.id, x, y: Math.min(leftY, rightY), w, h }];
    }
  }
  return compactLayout(acc);
}

/**
 * Converts percentage x/w into pixel left/width for a given canvas width,
 * preserving exact `WIDGET_GAP` spacing between adjacent widgets and flush outer edges.
 */
export function widgetRectPx(
  w: DashboardWidgetConfig,
  canvasWidth: number
): { left: number; top: number; width: number; height: number } {
  const effectiveSpan = canvasWidth + WIDGET_GAP;
  const left = Math.round((w.x / 100) * effectiveSpan);
  const width = Math.max(160, Math.round((w.w / 100) * effectiveSpan - WIDGET_GAP));
  return { left, top: Math.round(w.y), width, height: Math.round(w.h) };
}

export function totalCanvasHeight(items: DashboardWidgetConfig[]): number {
  let maxBottom = 400;
  for (const w of items) {
    const bottom = w.y + w.h;
    if (bottom > maxBottom) maxBottom = bottom;
  }
  return maxBottom + 24;
}
