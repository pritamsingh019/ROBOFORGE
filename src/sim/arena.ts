import type { Mission, Obstacle, ObstacleStyle, Vec2 } from './types';
import { clamp, deg } from './geometry';
import { MISSIONS, box, pillar, walls } from './missions';

/** Pure edits of an arena. A built-in mission becomes a custom copy when edited. */

export type EditableStyle = Exclude<ObstacleStyle, 'wall'>;

export const OBSTACLE_STYLES: Record<EditableStyle, { label: string; size: Vec2; height: number }> =
  {
    slab: { label: 'Slab', size: { x: 0.45, y: 1 }, height: 0.5 },
    crate: { label: 'Crate', size: { x: 0.5, y: 0.5 }, height: 0.42 },
    debris: { label: 'Low debris', size: { x: 0.6, y: 0.4 }, height: 0.14 },
    pillar: { label: 'Pillar', size: { x: 0.34, y: 0.34 }, height: 1.1 },
  };

export const ARENA_LIMITS = {
  width: [3, 12],
  depth: [3, 8],
  size: [0.1, 4],
  height: [0.03, 1.5],
  timeLimit: [10, 180],
  radius: [0.2, 1],
} as const;

export const MAX_OBSTACLES = 24;
const GRID = 0.05;
const snap = (v: number) => Number((Math.round(v / GRID) * GRID).toFixed(3));

export const isBuiltIn = (m: Mission): boolean => MISSIONS.some((x) => x.id === m.id);

function customise(m: Mission): Mission {
  if (!isBuiltIn(m)) return m;
  return {
    ...m,
    id: `custom-${crypto.randomUUID().slice(0, 8)}`,
    name: `${m.name} (edited)`,
    focus: 'Custom arena',
  };
}

/** Without a surveyed route, deviation is measured from the straight line. */
function edit(m: Mission, change: Partial<Mission>): Mission {
  const next = { ...customise(m), ...change };
  return {
    ...next,
    referenceRoute: [
      { x: next.start.x, y: next.start.y },
      { x: next.target.x, y: next.target.y },
    ],
  };
}

export interface ObstacleShape {
  style: EditableStyle;
  center: Vec2;
  size: Vec2;
  height: number;
  yawDeg: number;
}

export function buildObstacle(id: string, label: string, s: ObstacleShape): Obstacle {
  const { center, size, height } = s;
  return s.style === 'pillar'
    ? { ...pillar(id, label, center.x, center.y, size.x / 2), height }
    : box(id, label, s.style, [center.x, center.y], [size.x, size.y], height, s.yawDeg);
}

export function addObstacle(m: Mission, style: EditableStyle): { mission: Mission; id: string } {
  const id = `ob-${crypto.randomUUID().slice(0, 8)}`;
  const { label, size, height } = OBSTACLE_STYLES[style];
  const n = m.obstacles.filter((o) => o.style === style).length + 1;
  const center = { x: snap(m.bounds.width / 2), y: snap(m.bounds.depth / 2) };
  const o = buildObstacle(id, `${label} ${n}`, { style, center, size, height, yawDeg: 0 });
  return { mission: edit(m, { obstacles: [...m.obstacles, o] }), id };
}

export function updateObstacle(m: Mission, id: string, change: Partial<ObstacleShape>): Mission {
  return edit(m, {
    obstacles: m.obstacles.map((o) => {
      if (o.id !== id || o.style === 'wall') return o;
      const { style, center, size, height } = o;
      const s = { style, center, size, height, yawDeg: Math.round(deg(o.yaw)), ...change };
      return buildObstacle(id, o.label, s);
    }),
  });
}

export function removeObstacle(m: Mission, id: string): Mission {
  return edit(m, { obstacles: m.obstacles.filter((o) => o.id !== id || o.style === 'wall') });
}

/** Moves the start, the target or an obstacle, kept inside the arena. */
export function moveItem(m: Mission, id: string, to: Vec2): Mission {
  const { width, depth } = m.bounds;
  const p = { x: snap(clamp(to.x, 0.2, width - 0.2)), y: snap(clamp(to.y, 0.2, depth - 0.2)) };
  if (id === 'start') return edit(m, { start: { ...m.start, ...p } });
  if (id === 'target') return edit(m, { target: { ...m.target, ...p } });
  return updateObstacle(m, id, { center: p });
}

export function resizeArena(m: Mission, bounds: Mission['bounds']): Mission {
  const inside = m.obstacles.filter((o) => o.style !== 'wall');
  let next = edit(m, { bounds, obstacles: [...walls(bounds.width, bounds.depth), ...inside] });
  for (const o of inside) next = moveItem(next, o.id, o.center);
  next = moveItem(next, 'start', next.start);
  return moveItem(next, 'target', next.target);
}

export function editDetails(
  m: Mission,
  change: Partial<Pick<Mission, 'name' | 'brief' | 'timeLimit' | 'target' | 'start'>>,
): Mission {
  return edit(m, change);
}

/** An empty arena that keeps the current starter rover and program. */
export function blankArena(from: Mission): Mission {
  const bounds = { width: 7, depth: 5 };
  return edit(from, {
    id: `custom-${crypto.randomUUID().slice(0, 8)}`,
    name: 'New arena',
    brief: 'A custom arena.',
    focus: 'Custom arena',
    objective: 'Reach the beacon with zero contact.',
    bounds,
    start: { x: 0.7, y: 2.5, th: 0 },
    target: { x: 6.2, y: 2.5, radius: 0.4 },
    obstacles: walls(bounds.width, bounds.depth),
    timeLimit: 90,
  });
}
