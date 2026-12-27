/**
 * Domain types for the simulator. SI units throughout unless a field name says
 * otherwise (…Deg, …Rpm). Plane frame: +x forward from the start bay, +y to the
 * left, headings counter-clockwise from +x.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Pose extends Vec2 {
  /** Heading in radians, unwrapped. */
  th: number;
}

export type PayloadMount = 'deck' | 'front';

export interface RobotConfig {
  /** Component ids from the registry. */
  chassis: string;
  motor: string;
  sensor: string;
  battery: string;
  wheelDiameter: number;
  /** Lateral distance between wheel contact points. */
  wheelbase: number;
  leftRpm: number;
  rightRpm: number;
  chassisLength: number;
  chassisWidth: number;
  sensorRange: number;
  /** Sensor position in the robot frame, relative to the axle midpoint. */
  sensorX: number;
  sensorY: number;
  sensorHeight: number;
  sensorYawDeg: number;
  payloadMass: number;
  /** Which components are bolted on. The chassis is always present. */
  leftDriveFitted: boolean;
  rightDriveFitted: boolean;
  batteryFitted: boolean;
  sensorFitted: boolean;
  payloadFitted: boolean;
  payloadMount: PayloadMount;
}

export type Sector = 'any' | 'left' | 'ahead' | 'right';

export type Block =
  | { id: string; kind: 'forward'; distance: number }
  | { id: string; kind: 'reverse'; distance: number }
  | { id: string; kind: 'turn'; angleDeg: number }
  | { id: string; kind: 'stop' }
  | { id: string; kind: 'wait'; seconds: number }
  | {
      id: string;
      kind: 'ifObstacle';
      sector: Sector;
      /** Only returns closer than this count; null uses the full sensor range. */
      within: number | null;
      then: Block[];
      else: Block[];
    }
  /** `count: null` repeats until the mission ends. */
  | { id: string; kind: 'repeat'; count: number | null; body: Block[] };

export type BlockKind = Block['kind'];
export type Program = Block[];

export type ObstacleStyle = 'slab' | 'pillar' | 'debris' | 'crate' | 'wall';

export interface Obstacle {
  id: string;
  label: string;
  style: ObstacleStyle;
  /** Convex footprint, counter-clockwise. */
  poly: Vec2[];
  height: number;
  /** Construction parameters, kept for rendering. */
  center: Vec2;
  size: Vec2;
  yaw: number;
}

export interface Mission {
  id: string;
  name: string;
  brief: string;
  objective: string;
  /** What this mission is designed to teach. */
  focus: string;
  bounds: { width: number; depth: number };
  start: Pose;
  target: Vec2 & { radius: number };
  obstacles: Obstacle[];
  /** Surveyed reference route. Trajectory deviation is measured against it. */
  referenceRoute: Vec2[];
  timeLimit: number;
  contactLimit: number;
  defaultRobot: RobotConfig;
  defaultProgram: Program;
}

export type Outcome = 'success' | 'contact' | 'aborted' | 'short' | 'timeout';

export interface RayReading {
  /** Range in metres, or null when nothing is inside sensorRange. */
  d: number | null;
  id: string | null;
}

/** One recorded sample of the complete robot state. */
export interface Frame extends Pose {
  tick: number;
  t: number;
  /** Actual wheel surface speeds, m/s. */
  vl: number;
  vr: number;
  /** Accumulated wheel travel from the encoders, m. Includes slip. */
  encL: number;
  encR: number;
  /** Commanded wheel surface speeds, m/s. */
  cmdL: number;
  cmdR: number;
  rays: RayReading[];
  /** Closest ray return, or null when nothing is detected. */
  nearest: RayReading;
  blockId: string | null;
  /** Obstacle currently blocking the body. */
  contactId: string | null;
  /** True path length travelled so far. */
  travelled: number;
  /** Electrical energy drawn from the battery so far, J. */
  energy: number;
}

export type EndReason =
  'target-reached' | 'contact-limit' | 'immobilised' | 'program-ended' | 'time-limit';

interface EventBase {
  /** Index into Recording.frames of the state captured with this event. */
  frame: number;
  t: number;
}

export type SimEvent = EventBase &
  (
    | { type: 'mission-start' }
    | { type: 'instruction'; blockId: string; kind: BlockKind }
    | { type: 'condition'; blockId: string; result: boolean; distance: number | null }
    | { type: 'detected'; obstacleId: string; distance: number }
    | { type: 'cleared'; obstacleId: string }
    | {
        type: 'collision';
        obstacleId: string;
        /** Body speed at contact. */
        speed: number;
        /** Wheel surface speeds just before contact. */
        vl: number;
        vr: number;
        point: Vec2;
        /** Contact direction from the robot centre, robot frame, degrees. */
        bearingDeg: number;
      }
    | { type: 'mission-end'; reason: EndReason; outcome: Outcome }
  );

export interface Recording {
  mission: Mission;
  robot: RobotConfig;
  program: Program;
  frames: Frame[];
  events: SimEvent[];
  outcome: Outcome | null;
}
