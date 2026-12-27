import type { Mission, Obstacle, ObstacleStyle, Program, RobotConfig } from './types';
import { boxPoly, rad } from './geometry';

const WALL = 0.12;

export const BASE_ROBOT: RobotConfig = {
  chassis: 'plate',
  motor: 'standard',
  sensor: 'tof5',
  battery: 'standard',
  wheelDiameter: 0.12,
  wheelbase: 0.34,
  leftRpm: 80,
  rightRpm: 80,
  chassisLength: 0.42,
  chassisWidth: 0.28,
  sensorRange: 0.9,
  sensorX: 0.19,
  sensorY: 0,
  sensorHeight: 0.16,
  sensorYawDeg: 0,
  payloadMass: 2,
  payloadMount: 'deck',
  leftDriveFitted: true,
  rightDriveFitted: true,
  batteryFitted: true,
  sensorFitted: true,
  payloadFitted: true,
};

export function box(
  id: string,
  label: string,
  style: ObstacleStyle,
  [x, y]: [number, number],
  [sx, sy]: [number, number],
  height: number,
  yawDeg = 0,
): Obstacle {
  const center = { x, y };
  const size = { x: sx, y: sy };
  const yaw = rad(yawDeg);
  return { id, label, style, poly: boxPoly(center, size, yaw), height, center, size, yaw };
}

/** Pillars collide as regular 16-gons, matching the rendered mesh. */
export function pillar(id: string, label: string, x: number, y: number, radius: number): Obstacle {
  const poly = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return { x: x + radius * Math.cos(a), y: y + radius * Math.sin(a) };
  });
  const size = { x: radius * 2, y: radius * 2 };
  return { id, label, style: 'pillar', poly, height: 1.1, center: { x, y }, size, yaw: 0 };
}

export function walls(w: number, d: number): Obstacle[] {
  const h = 0.4;
  return [
    box('wall-s', 'South wall', 'wall', [w / 2, -WALL / 2], [w + 2 * WALL, WALL], h),
    box('wall-n', 'North wall', 'wall', [w / 2, d + WALL / 2], [w + 2 * WALL, WALL], h),
    box('wall-w', 'West wall', 'wall', [-WALL / 2, d / 2], [WALL, d], h),
    box('wall-e', 'East wall', 'wall', [w + WALL / 2, d / 2], [WALL, d], h),
  ];
}

/** Sense, sidestep left, resume heading. The standard reactive bypass. */
function bypassProgram(sidestep: number): Program {
  return [
    {
      id: 'loop',
      kind: 'repeat',
      count: null,
      body: [
        {
          id: 'check',
          kind: 'ifObstacle',
          sector: 'any',
          within: null,
          then: [
            { id: 'halt', kind: 'stop' },
            { id: 'left', kind: 'turn', angleDeg: 90 },
            { id: 'side', kind: 'forward', distance: sidestep },
            { id: 'right', kind: 'turn', angleDeg: -90 },
          ],
          else: [{ id: 'advance', kind: 'forward', distance: 0.1 }],
        },
      ],
    },
  ];
}

export const MISSIONS: Mission[] = [
  {
    id: 'corridor',
    name: 'Corridor Breach',
    brief:
      'A partially collapsed service corridor blocks the direct route to a survivor beacon. The rover carries a 6 kg relief payload past two fallen slabs.',
    objective: 'Reach the beacon with zero contact.',
    focus: 'Stopping distance against sensing range',
    bounds: { width: 8, depth: 5 },
    start: { x: 0.7, y: 1.6, th: 0 },
    target: { x: 7.2, y: 3.3, radius: 0.4 },
    obstacles: [
      ...walls(8, 5),
      box('slab-a', 'Slab A', 'slab', [3.2, 1.6], [0.45, 1.0], 0.5),
      box('slab-b', 'Slab B', 'slab', [5.3, 2.5], [0.45, 0.9], 0.55),
      pillar('pillar-1', 'Pillar 1', 1.7, 4.2, 0.17),
      pillar('pillar-2', 'Pillar 2', 4.4, 0.7, 0.17),
      box('debris-1', 'Debris 1', 'debris', [6.6, 1.1], [0.55, 0.4], 0.16, 28),
      box('crate-1', 'Supply crate', 'crate', [0.5, 3.9], [0.5, 0.5], 0.42, 12),
      box('debris-2', 'Debris 2', 'debris', [3.4, 4.55], [0.7, 0.35], 0.2, -14),
    ],
    referenceRoute: [
      { x: 0.7, y: 1.6 },
      { x: 2.2, y: 1.6 },
      { x: 2.2, y: 2.45 },
      { x: 4.3, y: 2.45 },
      { x: 4.3, y: 3.3 },
      { x: 7.2, y: 3.3 },
    ],
    timeLimit: 90,
    contactLimit: 3,
    defaultRobot: {
      ...BASE_ROBOT,
      leftRpm: 110,
      rightRpm: 110,
      sensorRange: 0.3,
      payloadMass: 6,
    },
    defaultProgram: bypassProgram(0.85),
  },
  {
    id: 'debris',
    name: 'Low Debris Field',
    brief:
      'The ceiling has come down over a workshop floor. Structural beams lie flat across the route, well below eye level.',
    objective: 'Reach the beacon with zero contact.',
    focus: 'Sensor placement and line of sight',
    bounds: { width: 7, depth: 4.6 },
    start: { x: 0.7, y: 1.5, th: 0 },
    target: { x: 6.2, y: 3.3, radius: 0.4 },
    obstacles: [
      ...walls(7, 4.6),
      box('beam-a', 'Fallen beam A', 'debris', [2.7, 1.45], [0.25, 1.1], 0.12),
      box('crate-2', 'Crate stack', 'crate', [4.6, 2.4], [0.5, 0.8], 0.6),
      pillar('pillar-3', 'Pillar 3', 3.6, 0.6, 0.17),
      box('debris-3', 'Debris 3', 'debris', [5.8, 0.9], [0.6, 0.4], 0.14, 35),
      box('slab-c', 'Slab C', 'slab', [1.3, 3.9], [0.9, 0.35], 0.35, -10),
    ],
    referenceRoute: [
      { x: 0.7, y: 1.5 },
      { x: 1.8, y: 1.5 },
      { x: 1.8, y: 2.4 },
      { x: 3.6, y: 2.4 },
      { x: 3.6, y: 3.3 },
      { x: 6.2, y: 3.3 },
    ],
    timeLimit: 90,
    contactLimit: 3,
    defaultRobot: { ...BASE_ROBOT, sensorHeight: 0.26 },
    defaultProgram: bypassProgram(0.9),
  },
  {
    id: 'alignment',
    name: 'Open-Loop Transit',
    brief:
      'A clear bay with a narrow recovery zone at the far end. No obstacle handling is needed; the rover only has to hold its heading.',
    objective: 'Reach the beacon with zero contact.',
    focus: 'Differential-drive heading control',
    bounds: { width: 8, depth: 4 },
    start: { x: 0.7, y: 2, th: 0 },
    target: { x: 6.9, y: 2, radius: 0.35 },
    obstacles: [
      ...walls(8, 4),
      pillar('pillar-4', 'Pillar 4', 3.4, 3.4, 0.17),
      pillar('pillar-5', 'Pillar 5', 3.4, 0.6, 0.17),
      box('crate-3', 'Tool crate', 'crate', [5.6, 0.5], [0.5, 0.5], 0.42, 20),
    ],
    referenceRoute: [
      { x: 0.7, y: 2 },
      { x: 6.9, y: 2 },
    ],
    timeLimit: 60,
    contactLimit: 3,
    defaultRobot: { ...BASE_ROBOT, leftRpm: 80, rightRpm: 77 },
    defaultProgram: [
      { id: 'transit', kind: 'forward', distance: 6.2 },
      { id: 'park', kind: 'stop' },
    ],
  },
  {
    id: 'blocked',
    name: 'Blocked Side',
    brief:
      'A slab has fallen against the north wall. The starter program always avoids obstacles to the left, and here the left is a dead end.',
    objective: 'Reach the beacon with zero contact.',
    focus: 'Program logic and direction of avoidance',
    bounds: { width: 7, depth: 4.6 },
    start: { x: 0.7, y: 2.6, th: 0 },
    target: { x: 6.2, y: 1.4, radius: 0.4 },
    obstacles: [
      ...walls(7, 4.6),
      box('slab-d', 'Slab D', 'slab', [3.1, 3.3], [0.4, 2.55], 0.5),
      pillar('pillar-6', 'Pillar 6', 4.8, 2.7, 0.17),
      box('debris-4', 'Debris 4', 'debris', [4.4, 0.45], [0.7, 0.4], 0.2, 12),
      box('crate-4', 'Parts crate', 'crate', [1.1, 0.5], [0.5, 0.5], 0.42, 18),
    ],
    referenceRoute: [
      { x: 0.7, y: 2.6 },
      { x: 2.2, y: 2.6 },
      { x: 2.2, y: 1.4 },
      { x: 6.2, y: 1.4 },
    ],
    timeLimit: 90,
    contactLimit: 3,
    defaultRobot: { ...BASE_ROBOT, sensorRange: 0.8 },
    defaultProgram: bypassProgram(1.2),
  },
];

export function getMission(id: string): Mission {
  const mission = MISSIONS.find((m) => m.id === id);
  if (!mission) throw new Error(`Unknown mission "${id}"`);
  return mission;
}
