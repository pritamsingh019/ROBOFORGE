import type { Block, Mission, Program, RobotConfig, Sector, Vec2 } from '../sim/types';
import {
  ARENA_LIMITS,
  MAX_OBSTACLES,
  OBSTACLE_STYLES,
  buildObstacle,
  type EditableStyle,
} from '../sim/arena';
import { clamp, deg } from '../sim/geometry';
import { BASE_ROBOT, MISSIONS, walls } from '../sim/missions';
import { PARAMS } from '../sim/params';
import { batterySpec, chassisSpec, motorSpec, sensorSpec } from '../sim/registry';

/**
 * Validates data from files and browser storage before it reaches the
 * simulator. Everything is rebuilt field by field, so unknown content is
 * dropped. Problems throw with a message that can be shown to the user.
 */

type Json = Record<string, unknown>;

export function object(v: unknown, what: string): Json {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new Error(`${what} is missing or malformed.`);
  }
  return v as Json;
}

export function array(v: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(v)) throw new Error(`${what} is not a list.`);
  if (v.length > max) throw new Error(`${what} has more than ${max} entries.`);
  return v;
}

export function number(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} is not a number.`);
  return clamp(v, min, max);
}

export function text(v: unknown, max: number, fallback = ''): string {
  return typeof v === 'string' && v.trim() !== '' ? v.slice(0, max) : fallback;
}

const FLAGS = [
  'leftDriveFitted',
  'rightDriveFitted',
  'batteryFitted',
  'sensorFitted',
  'payloadFitted',
] as const;

/** Parts that older files do not mention take their standard value. */
export function parseRobot(v: unknown): RobotConfig {
  const data = { ...BASE_ROBOT, ...object(v, 'The rover') };
  const robot: RobotConfig = {
    ...BASE_ROBOT,
    chassis: chassisSpec(String(data.chassis)).id,
    motor: motorSpec(String(data.motor)).id,
    sensor: sensorSpec(String(data.sensor)).id,
    battery: batterySpec(String(data.battery)).id,
    payloadMount: data.payloadMount === 'front' ? 'front' : 'deck',
  };
  for (const p of PARAMS) robot[p.key] = number(data[p.key], p.label, p.min, p.max);
  for (const f of FLAGS) robot[f] = data[f] !== false;
  return robot;
}

const SECTORS: Sector[] = ['any', 'left', 'ahead', 'right'];
const MAX_BLOCKS = 200;

export function parseProgram(v: unknown): Program {
  let total = 0;
  const seen = new Set<string>();
  const list = (raw: unknown, depth: number): Block[] => {
    if (depth > 12) throw new Error('The program is nested too deeply.');
    return array(raw, 'The program', MAX_BLOCKS).map((item) => {
      if (++total > MAX_BLOCKS) throw new Error(`The program has more than ${MAX_BLOCKS} blocks.`);
      const b = object(item, 'A program block');
      let id = text(b.id, 40, crypto.randomUUID().slice(0, 8));
      if (seen.has(id)) id = crypto.randomUUID().slice(0, 8);
      seen.add(id);
      switch (b.kind) {
        case 'forward':
        case 'reverse':
          return { id, kind: b.kind, distance: number(b.distance, 'A distance', 0.05, 10) };
        case 'turn':
          return { id, kind: 'turn', angleDeg: number(b.angleDeg, 'An angle', -360, 360) };
        case 'stop':
          return { id, kind: 'stop' };
        case 'wait':
          return { id, kind: 'wait', seconds: number(b.seconds, 'A wait', 0, 30) };
        case 'repeat': {
          const count = b.count === null ? null : Math.round(number(b.count, 'A count', 1, 500));
          return { id, kind: 'repeat', count, body: list(b.body, depth + 1) };
        }
        case 'ifObstacle':
          return {
            id,
            kind: 'ifObstacle',
            sector: SECTORS.find((s) => s === b.sector) ?? 'any',
            within: b.within == null ? null : number(b.within, 'A distance', 0.05, 4),
            then: list(b.then, depth + 1),
            else: list(b.else, depth + 1),
          };
        default:
          throw new Error(`Unknown program block "${String(b.kind).slice(0, 30)}".`);
      }
    });
  };
  return list(v, 0);
}

function point(v: unknown, what: string, bounds: Mission['bounds']): Vec2 {
  const p = object(v, what);
  return { x: number(p.x, what, 0, bounds.width), y: number(p.y, what, 0, bounds.depth) };
}

/** Built-in missions resolve by id; custom ones are rebuilt from their shapes. */
export function parseMission(v: unknown): Mission {
  const m = object(v, 'The arena');
  const builtIn = MISSIONS.find((x) => x.id === m.id);
  if (builtIn) return builtIn;
  const size = object(m.bounds, 'The arena size');
  const bounds = {
    width: number(size.width, 'Arena width', ...ARENA_LIMITS.width),
    depth: number(size.depth, 'Arena depth', ...ARENA_LIMITS.depth),
  };
  const start = {
    ...point(m.start, 'The start', bounds),
    th: number(object(m.start, 'The start').th, 'The start heading', -7, 7),
  };
  const target = {
    ...point(m.target, 'The beacon', bounds),
    radius: number(
      object(m.target, 'The beacon').radius,
      'The beacon radius',
      ...ARENA_LIMITS.radius,
    ),
  };
  // Keep ids: recorded events refer to them, and so does the trace hash.
  const taken = new Set(walls(bounds.width, bounds.depth).map((w) => w.id));
  const obstacles = array(m.obstacles, 'The obstacle list', MAX_OBSTACLES + 4)
    .map((o) => object(o, 'An obstacle'))
    .filter((o) => o.style !== 'wall')
    .map((o, i) => {
      if (!Object.hasOwn(OBSTACLE_STYLES, String(o.style))) throw new Error('Unknown obstacle.');
      const dims = object(o.size, 'An obstacle size');
      const given = text(o.id, 60);
      const id = given && !taken.has(given) ? given : `ob-import-${i}`;
      taken.add(id);
      return buildObstacle(id, text(o.label, 40, `Obstacle ${i + 1}`), {
        style: o.style as EditableStyle,
        center: point(o.center, 'An obstacle position', bounds),
        size: {
          x: number(dims.x, 'An obstacle size', ...ARENA_LIMITS.size),
          y: number(dims.y, 'An obstacle size', ...ARENA_LIMITS.size),
        },
        height: number(o.height, 'An obstacle height', ...ARENA_LIMITS.height),
        yawDeg: Math.round(deg(number(o.yaw, 'An obstacle angle', -7, 7))),
      });
    });
  const id = text(m.id, 60);
  return {
    id: id.startsWith('custom-') ? id : `custom-${crypto.randomUUID().slice(0, 8)}`,
    name: text(m.name, 60, 'Custom arena'),
    brief: text(m.brief, 600, 'A custom arena.'),
    objective: 'Reach the beacon with zero contact.',
    focus: 'Custom arena',
    bounds,
    start,
    target,
    obstacles: [...walls(bounds.width, bounds.depth), ...obstacles],
    referenceRoute: [
      { x: start.x, y: start.y },
      { x: target.x, y: target.y },
    ],
    timeLimit: number(m.timeLimit, 'The time limit', ...ARENA_LIMITS.timeLimit),
    contactLimit: 3,
    defaultRobot: parseRobot(m.defaultRobot),
    defaultProgram: parseProgram(m.defaultProgram),
  };
}
