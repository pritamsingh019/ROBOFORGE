import type { Block, Frame, Obstacle, Recording, RobotConfig, SimEvent } from './types';
import { bodyExtents, brakingDistance, driveModel, footprint } from './kinematics';
import { deg, dist, polyGap, rad } from './geometry';
import { tightestClearance } from './metrics';
import { sensorSpec } from './registry';
import { runMission, sense } from './simulation';
import { inSector } from './validation';

/**
 * Forensic analysis of a finished recording. Every rule reads recorded frames
 * and events; anything recomputed from them is labelled "derived".
 */

export type DiagnosisCode =
  | 'LATE_DETECTION'
  | 'SENSOR_MISSING'
  | 'SENSOR_OVERSHOOTS'
  | 'BLIND_SPOT'
  | 'NOT_POLLED'
  | 'PIVOT_CLEARANCE'
  | 'BYPASS_TOO_SHORT'
  | 'OFF_PATH_TRIGGER'
  | 'HEADING_DRIFT'
  | 'PROGRAM_ENDS_SHORT'
  | 'TIME_LIMIT'
  | 'CLEAN_RUN';

export interface Evidence {
  label: string;
  value: string;
  source: 'recorded' | 'derived';
  /** Mission time of the supporting sample, when there is a single one. */
  t?: number;
}

export interface Diagnosis {
  code: DiagnosisCode;
  severity: 'critical' | 'warning' | 'pass';
  title: string;
  t: number;
  evidence: Evidence[];
  rootCause: string;
  principle: { name: string; text: string; formula?: string };
  corrective: string;
  /** Concrete parameter change implementing the corrective action, if one exists. */
  patch?: Partial<RobotConfig>;
  followUp: string;
}

type EventOf<T extends SimEvent['type']> = Extract<SimEvent, { type: T }>;

const m = (v: number, digits = 2) => `${v.toFixed(digits)} m`;
const mps = (v: number) => `${v.toFixed(2)} m/s`;
const sec = (v: number) => `${v.toFixed(2)} s`;
const roundUp = (v: number, step: number) => Number((Math.ceil(v / step - 1e-9) * step).toFixed(3));
const roundDown = (v: number, step: number) =>
  Number((Math.floor(v / step + 1e-9) * step).toFixed(3));

const SAFETY_MARGIN = 0.1;
/** Heading error attributed to wheel mismatch before it counts as a cause. */
const DRIFT_LIMIT_DEG = 5;

function ofType<T extends SimEvent['type']>(rec: Recording, type: T): EventOf<T>[] {
  return rec.events.filter((e): e is EventOf<T> => e.type === type);
}

export function findBlock(blocks: Block[], id: string | null): Block | null {
  for (const b of blocks) {
    if (b.id === id) return b;
    const nested =
      b.kind === 'repeat'
        ? findBlock(b.body, id)
        : b.kind === 'ifObstacle'
          ? (findBlock(b.then, id) ?? findBlock(b.else, id))
          : null;
    if (nested) return nested;
  }
  return null;
}

/** Collision types that can be the downstream result of a needless detour. */
const DETOUR_SYMPTOMS = new Set<DiagnosisCode>([
  'BYPASS_TOO_SHORT',
  'NOT_POLLED',
  'PIVOT_CLEARANCE',
]);

export function diagnose(rec: Recording): Diagnosis[] {
  if (!rec.outcome) throw new Error('Diagnosis needs a finished recording');
  const drift = headingDrift(rec);
  const offPath = offPathTrigger(rec);
  const collisions = ofType(rec, 'collision').map((c) => {
    const driftCaused =
      drift && drift.t <= c.t && !findDetection(rec, c)?.reacted && !hitWithoutDrift(rec, c);
    if (driftCaused) return withCollision(drift, rec, c);
    const direct = explainCollision(rec, c);
    // An unnecessary detour outranks the way it eventually ended.
    const detour = offPath && offPath.t < c.t && DETOUR_SYMPTOMS.has(direct.code);
    return detour ? withCollision(offPath, rec, c) : direct;
  });
  const seen = new Set<string>();
  const found = collisions.filter((d) => {
    const key = d.code + d.title;
    return !seen.has(key) && seen.add(key);
  });
  if (found.length > 0) return found;
  if (rec.outcome === 'success') return [cleanRun(rec)];
  if (drift) return [drift];
  if (offPath) return [offPath];
  return [rec.outcome === 'timeout' ? timeLimit(rec) : endsShort(rec)];
}

// --- Collisions -----------------------------------------------------------

interface Detection {
  first: Frame;
  /** Last IF OBSTACLE that evaluated true between detection and impact. */
  reacted: EventOf<'condition'> | null;
  polls: number;
}

function obstacleOf(rec: Recording, id: string): Obstacle {
  const o = rec.mission.obstacles.find((x) => x.id === id);
  if (!o) throw new Error(`Recording references unknown obstacle "${id}"`);
  return o;
}

/** Tracks the detection of the struck obstacle that preceded the collision. */
function findDetection(rec: Recording, c: EventOf<'collision'>): Detection | null {
  const detected = ofType(rec, 'detected').find((e) => e.obstacleId === c.obstacleId && e.t <= c.t);
  if (!detected) return null;
  const polls = ofType(rec, 'condition').filter((e) => e.t >= detected.t && e.t <= c.t);
  return {
    first: rec.frames[detected.frame]!,
    reacted: polls.findLast((e) => e.result) ?? null,
    polls: polls.length,
  };
}

function impactEvidence(rec: Recording, c: EventOf<'collision'>): Evidence[] {
  return [
    {
      label: 'Impact',
      value: `${obstacleOf(rec, c.obstacleId).label} at ${mps(c.speed)}, bearing ${c.bearingDeg.toFixed(0)}°`,
      source: 'recorded',
      t: c.t,
    },
    {
      label: 'Wheel speeds at impact',
      value: `L ${c.vl.toFixed(2)} / R ${c.vr.toFixed(2)} m/s`,
      source: 'recorded',
      t: c.t,
    },
  ];
}

function explainCollision(rec: Recording, c: EventOf<'collision'>): Diagnosis {
  const detection = findDetection(rec, c);
  if (!detection) return explainUndetected(rec, c);
  if (!detection.reacted) return notPolled(rec, c, detection);

  const drivenSince = ofType(rec, 'instruction').filter(
    (e) =>
      e.t > detection.reacted!.t && e.t <= c.t && (e.kind === 'forward' || e.kind === 'reverse'),
  );
  if (drivenSince.length > 0) return bypassTooShort(rec, c, detection.reacted);
  const block = findBlock(rec.program, rec.frames[c.frame]!.blockId);
  const pivoting = block?.kind === 'turn' && c.vl * c.vr <= 0;
  return pivoting
    ? pivotClearance(rec, c, detection.reacted)
    : lateDetection(rec, c, detection.first, detection.reacted);
}

/** Range needed to stop from `speed` and still pivot clear of the obstacle. */
function requiredRange(rec: Recording, speed: number): number {
  const r = rec.robot;
  const body = bodyExtents(r);
  const pivotAllowance = body.pivotRadius - body.front;
  return (
    brakingDistance(speed, driveModel(r).brake) +
    pollSpacing(rec) +
    pivotAllowance +
    Math.max(0, body.front - r.sensorX) +
    SAFETY_MARGIN
  );
}

/** Longest distance driven between sensor checks, excluding avoidance detours. */
function pollSpacing(rec: Recording): number {
  const checks = ofType(rec, 'condition');
  let longest = 0;
  for (let i = 1; i < checks.length; i++) {
    const previous = checks[i - 1]!;
    if (previous.result) continue;
    const from = rec.frames[previous.frame]!.travelled;
    longest = Math.max(longest, rec.frames[checks[i]!.frame]!.travelled - from);
  }
  return longest;
}

/** Prefers a longer range; falls back to slowing down if no sensor reaches that far. */
function stoppingFix(
  rec: Recording,
  speed: number,
  reacted: EventOf<'condition'>,
): { patch?: Partial<RobotConfig>; text: string } {
  const { robot } = rec;
  const check = findBlock(rec.program, reacted.blockId);
  const needed = roundUp(requiredRange(rec, speed), 0.05);
  if (check?.kind === 'ifObstacle' && check.within !== null && check.within < robot.sensorRange) {
    return {
      text: `The IF OBSTACLE block ignores anything beyond ${m(check.within)}. Raise its distance to at least ${m(needed)}, or reduce speed.`,
    };
  }
  const range = roundUp(Math.max(requiredRange(rec, speed), robot.sensorRange + 0.05), 0.05);
  const longest = sensorSpec(robot.sensor).maxRange;
  if (range <= longest) {
    return {
      patch: { sensorRange: range },
      text: `Increase sensor range from ${m(robot.sensorRange)} to at least ${m(range)}, or reduce speed or payload until the stopping distance fits the range you have.`,
    };
  }
  const factor = Math.sqrt(
    Math.max(
      0.05,
      (longest - requiredRange(rec, 0)) / brakingDistance(speed, driveModel(robot).brake),
    ),
  );
  return {
    patch: {
      sensorRange: longest,
      leftRpm: roundDown(robot.leftRpm * factor, 1),
      rightRpm: roundDown(robot.rightRpm * factor, 1),
    },
    text: `Stopping from ${mps(speed)} needs more than the ${m(longest)} maximum sensor range. Use maximum range and lower both motor speeds.`,
  };
}

/** Deceleration read from the recorded wheel speeds between reaction and impact. */
function measuredBraking(
  rec: Recording,
  from: EventOf<'condition'>,
  to: EventOf<'collision'>,
): Evidence[] {
  if (to.t <= from.t) return [];
  const [a, b] = [rec.frames[from.frame]!, rec.frames[to.frame]!];
  const slowed = (a.vl + a.vr - to.vl - to.vr) / 2;
  return [
    {
      label: 'Measured deceleration',
      value: `${(slowed / (to.t - from.t)).toFixed(2)} m/s² over ${m(b.travelled - a.travelled)}`,
      source: 'derived',
      t: from.t,
    },
  ];
}

function lateDetection(
  rec: Recording,
  c: EventOf<'collision'>,
  first: Frame,
  reacted: EventOf<'condition'>,
): Diagnosis {
  const o = obstacleOf(rec, c.obstacleId);
  const f = rec.frames[reacted.frame]!;
  const speed = (f.vl + f.vr) / 2;
  const accel = driveModel(rec.robot).brake;
  const braking = brakingDistance(speed, accel);
  const gap = polyGap(footprint(rec.robot, f), o.poly).gap;
  const fix = stoppingFix(rec, speed, reacted);
  return {
    code: 'LATE_DETECTION',
    severity: 'critical',
    title: `${o.label} detected too late to stop`,
    t: c.t,
    evidence: [
      {
        label: 'First detection',
        value: `${o.label}, configured range ${m(rec.robot.sensorRange)}`,
        source: 'recorded',
        t: first.t,
      },
      { label: 'Program reacted', value: `at ${mps(speed)}`, source: 'recorded', t: reacted.t },
      { label: 'Bumper gap at reaction', value: m(gap), source: 'derived', t: reacted.t },
      ...measuredBraking(rec, reacted, c),
      { label: 'Stopping distance needed', value: m(braking), source: 'derived' },
      ...impactEvidence(rec, c),
    ],
    rootCause: `The controller commanded a stop ${m(gap)} from ${o.label}, but at ${mps(speed)} this rover needs ${m(braking)} to stop. The obstacle was inside the braking envelope before the sensor could report it.`,
    principle: {
      name: 'Stopping distance',
      text: 'Braking distance grows with the square of speed and in proportion to mass. A sensor is only useful for avoidance if it sees further than the robot needs to stop.',
      formula: `d = v² / 2a = ${speed.toFixed(2)}² / (2 × ${accel.toFixed(2)}) = ${m(braking)}`,
    },
    corrective: fix.text,
    ...(fix.patch && { patch: fix.patch }),
    followUp:
      'Keep the original sensor range and halve both motor speeds instead. Predict the new stopping distance first: it should fall to a quarter.',
  };
}

function pivotClearance(
  rec: Recording,
  c: EventOf<'collision'>,
  reacted: EventOf<'condition'>,
): Diagnosis {
  const o = obstacleOf(rec, c.obstacleId);
  const f = rec.frames[c.frame]!;
  const body = bodyExtents(rec.robot);
  const radius = body.pivotRadius;
  const center = polyGap([f, f], o.poly).gap;
  const r = rec.frames[reacted.frame]!;
  const fix = stoppingFix(rec, (r.vl + r.vr) / 2, reacted);
  return {
    code: 'PIVOT_CLEARANCE',
    severity: 'critical',
    title: `Corner struck ${o.label} while pivoting`,
    t: c.t,
    evidence: [
      {
        label: 'Program reacted',
        value: 'Obstacle check returned true',
        source: 'recorded',
        t: reacted.t,
      },
      { label: 'Rover centre to obstacle', value: m(center), source: 'derived', t: c.t },
      { label: 'Swept pivot radius', value: m(radius), source: 'derived' },
      ...impactEvidence(rec, c),
    ],
    rootCause: `The rover stopped before contact, then turned on the spot with its centre ${m(center)} from ${o.label}. Its front corner sweeps a ${m(radius)} circle.`,
    principle: {
      name: 'Swept volume',
      text: 'A rectangular body needs more room to rotate than to sit still. Clearance has to be planned for the circle its furthest corner traces.',
      formula: `R = distance from axle centre to furthest corner = ${m(radius)}`,
    },
    corrective: fix.text,
    ...(fix.patch && { patch: fix.patch }),
    followUp:
      'Shorten the chassis or move a front payload to the deck, then rerun with the original range.',
  };
}

function bypassTooShort(
  rec: Recording,
  c: EventOf<'collision'>,
  reacted: EventOf<'condition'>,
): Diagnosis {
  const o = obstacleOf(rec, c.obstacleId);
  const a = rec.frames[reacted.frame]!;
  const b = rec.frames[c.frame]!;
  // What the sensor saw on the tick the check was evaluated.
  const seen = (rec.frames[reacted.frame - 1] ?? a).nearest.id;
  const other = seen !== null && seen !== c.obstacleId ? obstacleOf(rec, seen) : null;
  return {
    code: 'BYPASS_TOO_SHORT',
    severity: 'critical',
    title: `Avoidance manoeuvre did not clear ${o.label}`,
    t: c.t,
    evidence: [
      {
        label: 'Program reacted',
        value: other ? `Avoiding ${other.label}` : 'Obstacle check returned true',
        source: 'recorded',
        t: reacted.t,
      },
      {
        label: 'Displacement before impact',
        value: `${m(dist(a, b))} over ${sec(b.t - a.t)}`,
        source: 'derived',
      },
      { label: 'Body width', value: m(bodyExtents(rec.robot).halfWidth * 2), source: 'derived' },
      ...impactEvidence(rec, c),
    ],
    rootCause: other
      ? `The program began avoiding ${other.label}, and the manoeuvre carried the body into ${o.label} instead. The branch assumes that side is free without checking it.`
      : `The program detected an obstacle and began its avoidance branch, but the drive that followed carried the body into ${o.label}.`,
    principle: {
      name: 'Configuration-space clearance',
      text: 'A path is clear only if the obstacle, grown by the robot half-width, does not touch it. A sidestep has to cover the exposed obstacle width plus half the body width.',
    },
    corrective: other
      ? 'Turn the other way in the IF OBSTACLE branch, or check that side with a second IF OBSTACLE before turning.'
      : 'Adjust the turn angle or drive distance in the IF OBSTACLE branch so the sidestep clears the obstacle by more than half the body width.',
    followUp:
      'Change only the sidestep distance in 0.1 m steps and find the smallest value that clears.',
  };
}

function notPolled(rec: Recording, c: EventOf<'collision'>, d: Detection): Diagnosis {
  const o = obstacleOf(rec, c.obstacleId);
  const f = rec.frames[c.frame]!;
  const block = findBlock(rec.program, f.blockId);
  const blind = f.travelled - d.first.travelled;
  return {
    code: 'NOT_POLLED',
    severity: 'critical',
    title: `${o.label} was sensed but the program never checked`,
    t: c.t,
    evidence: [
      {
        label: 'First detection',
        value: `${o.label} in range`,
        source: 'recorded',
        t: d.first.t,
      },
      {
        label: 'Obstacle checks before impact',
        value: `${d.polls} evaluated, none true`,
        source: 'recorded',
      },
      { label: 'Driven while in view', value: m(blind), source: 'recorded' },
      {
        label: 'Active block',
        value: block?.kind.toUpperCase() ?? 'none',
        source: 'recorded',
        t: c.t,
      },
      ...impactEvidence(rec, c),
    ],
    rootCause: `The sensor reported ${o.label} ${sec(c.t - d.first.t)} before impact, but the program was committed to a motion and did not evaluate IF OBSTACLE while it was in view.`,
    principle: {
      name: 'Closed-loop control',
      text: 'A measurement changes nothing until the controller reads it. The longest uninterrupted motion sets how far the robot travels blind.',
    },
    corrective:
      'Break the drive into short steps inside a REPEAT and test IF OBSTACLE on every pass, so the checks happen more often than one stopping distance.',
    followUp:
      'Compare 0.5 m and 0.1 m drive steps with the same robot and note where each one reacts.',
  };
}

function sensorMissing(rec: Recording, c: EventOf<'collision'>): Diagnosis {
  const checks = ofType(rec, 'condition').filter((e) => e.t <= c.t).length;
  return {
    code: 'SENSOR_MISSING',
    severity: 'critical',
    title: 'The rover drove without a range sensor',
    t: c.t,
    evidence: [
      { label: 'Range sensor', value: 'Not fitted', source: 'recorded' },
      { label: 'Obstacle checks', value: `${checks} evaluated, none true`, source: 'recorded' },
      ...impactEvidence(rec, c),
    ],
    rootCause: `No sensor was fitted, so ${checks > 0 ? 'every IF OBSTACLE check returned false' : 'nothing could be measured'} and the rover drove into ${obstacleOf(rec, c.obstacleId).label}.`,
    principle: {
      name: 'Sense, plan, act',
      text: 'Control logic can only react to what is measured. A program that tests a sensor behaves as if the way is clear when that sensor is absent.',
    },
    corrective: 'Fit the range sensor in Construct.',
    patch: { sensorFitted: true },
    followUp: 'Fit the sensor facing backwards first and predict what the program will do.',
  };
}

function explainUndetected(rec: Recording, c: EventOf<'collision'>): Diagnosis {
  const o = obstacleOf(rec, c.obstacleId);
  const { robot } = rec;
  // Replay the sensor over the recorded poses with obstacle height ignored.
  if (!robot.sensorFitted) return sensorMissing(rec, c);
  const wouldSee = rec.frames
    .slice(0, c.frame + 1)
    .find((f) => sense(robot, f, [o], { ignoreHeight: true }).some((r) => r.id === o.id));

  if (o.height < robot.sensorHeight && wouldSee) {
    const height = Math.max(0.04, roundDown(o.height - 0.03, 0.01));
    return {
      code: 'SENSOR_OVERSHOOTS',
      severity: 'critical',
      title: `Sensor looked over ${o.label}`,
      t: c.t,
      evidence: [
        { label: 'Detections of this obstacle', value: 'None before impact', source: 'recorded' },
        { label: 'Sensor height', value: m(robot.sensorHeight), source: 'recorded' },
        { label: 'Obstacle height', value: m(o.height), source: 'recorded' },
        {
          label: 'Beam crossed obstacle footprint',
          value: 'In plan view, passing above it',
          source: 'derived',
          t: wouldSee.t,
        },
        ...impactEvidence(rec, c),
      ],
      rootCause: `The beams pointed at ${o.label} from ${sec(wouldSee.t)} onwards but passed ${m(robot.sensorHeight - o.height)} above it. No return was recorded, so the program had nothing to react to.`,
      principle: {
        name: 'Sensor line of sight',
        text: 'A planar range sensor measures one horizontal slice of the world. Anything entirely below that slice is invisible, whatever the range setting.',
      },
      corrective: `Lower the sensor mount from ${m(robot.sensorHeight)} to ${m(height)}, below the top of the lowest obstacle on the route.`,
      patch: { sensorHeight: height },
      followUp:
        'Double the sensor range without moving the mount. Predict first whether that helps, then run it.',
    };
  }

  const beams = sensorSpec(robot.sensor).beams;
  const inFan = Math.abs(c.bearingDeg - robot.sensorYawDeg) <= beams.at(-1)!;
  return {
    code: 'BLIND_SPOT',
    severity: 'critical',
    title: `${o.label} was outside the sensor's field of view`,
    t: c.t,
    evidence: [
      { label: 'Detections of this obstacle', value: 'None before impact', source: 'recorded' },
      {
        label: 'Contact bearing',
        value: `${c.bearingDeg.toFixed(0)}°`,
        source: 'recorded',
        t: c.t,
      },
      {
        label: 'Field of view',
        value: `${robot.sensorYawDeg + beams[0]!}° to ${robot.sensorYawDeg + beams.at(-1)!}°`,
        source: 'derived',
      },
      ...impactEvidence(rec, c),
    ],
    rootCause: `No beam intersected ${o.label} at any recorded pose before contact. ${inFan ? 'It fell between or beyond the beams within the configured range.' : 'Contact was outside the beam fan.'}`,
    principle: {
      name: 'Sensor coverage',
      text: 'A robot can only avoid what falls inside its field of view. The direction of motion, including sideways sweep and reversing, has to be covered.',
    },
    corrective:
      robot.sensorYawDeg !== 0
        ? 'Point the sensor along the direction of travel (yaw 0°).'
        : 'Reorder the program so the rover faces its direction of travel, or drive a route that keeps obstacles inside the fan.',
    ...(robot.sensorYawDeg !== 0 && { patch: { sensorYawDeg: 0 } }),
    followUp:
      'Change sensor yaw by 15° and see which obstacles appear or vanish from the event log.',
  };
}

/** Finds the first avoidance triggered only by returns outside the body's path. */
function offPathTrigger(rec: Recording): Diagnosis | null {
  const { robot } = rec;
  const { halfWidth } = bodyExtents(robot);
  const { beams } = sensorSpec(robot.sensor);
  for (const e of ofType(rec, 'condition')) {
    const block = findBlock(rec.program, e.blockId);
    if (!e.result || block?.kind !== 'ifObstacle') continue;
    // Checks aimed sideways are meant to see things beside the path.
    if (block.sector === 'left' || block.sector === 'right') continue;
    const f = rec.frames[e.frame - 1] ?? rec.frames[e.frame]!;
    const returns = f.rays.flatMap((r, i) => {
      const angle = beams[i]! + robot.sensorYawDeg;
      const counts =
        inSector(block.sector, angle) && (block.within ?? Infinity) >= (r.d ?? Infinity);
      return r.d !== null && r.id !== null && counts
        ? [{ id: r.id, angle, lateral: Math.abs(robot.sensorY + r.d * Math.sin(rad(angle))) }]
        : [];
    });
    if (returns.length === 0) continue;
    const closest = returns.reduce((a, b) => (b.lateral < a.lateral ? b : a));
    const lateral = closest.lateral;
    if (lateral <= halfWidth) continue;

    const o = obstacleOf(rec, closest.id);
    const speed = Math.max(...rec.frames.map((x) => (x.vl + x.vr) / 2));
    const range = roundUp(requiredRange(rec, speed), 0.05);
    const wide = Math.abs(closest.angle) > 25;
    const shorten = !wide && range < robot.sensorRange;
    return {
      code: 'OFF_PATH_TRIGGER',
      severity: 'critical',
      title: `Detoured around ${o.label}, which was not in the way`,
      t: e.t,
      evidence: [
        {
          label: 'Avoidance triggered',
          value: `${o.label} at ${m(e.distance ?? 0)}, beam ${closest.angle}°`,
          source: 'recorded',
          t: e.t,
        },
        {
          label: 'Closest return to path centreline',
          value: m(lateral),
          source: 'derived',
          t: e.t,
        },
        { label: 'Body half-width', value: m(halfWidth), source: 'derived' },
        { label: 'Configured sensor range', value: m(robot.sensorRange), source: 'recorded' },
        { label: 'Range needed to stop', value: m(range), source: 'derived' },
      ],
      rootCause: `At ${sec(e.t)} the only returns came from ${o.label}, ${m(lateral)} to the side of the centreline. The body needs ${m(halfWidth)}, so driving straight would have cleared it. The program treated it as blocking and left the planned route.`,
      principle: {
        name: 'Detection corridor',
        text: 'An angled beam covers more sideways distance the further it reaches. Too much coverage is as harmful as too little: the sensor starts reporting objects beside the path.',
        formula: `lateral reach = r · sin(${Math.abs(closest.angle)}°) = ${m(robot.sensorRange * Math.abs(Math.sin(rad(closest.angle))))}`,
      },
      corrective: wide
        ? 'Set the IF OBSTACLE block to look “ahead” only, so side beams do not trigger avoidance.'
        : shorten
          ? `Reduce sensor range from ${m(robot.sensorRange)} to about ${m(range)}: enough to stop at this speed, without watching the sides.`
          : 'Reduce speed so a shorter sensor range is sufficient, then shorten the range.',
      ...(shorten && { patch: { sensorRange: range } }),
      followUp:
        'Find the shortest and longest ranges that still pass. The gap between them is the operating window of this design.',
    };
  }
  return null;
}

// --- Drift and mission-level outcomes -------------------------------------

/** Heading change accumulated while the program was commanding straight drives. */
function headingDrift(rec: Recording): Diagnosis | null {
  const kinds = new Map<string | null, string | undefined>();
  const isDrive = (id: string | null) => {
    if (!kinds.has(id)) kinds.set(id, findBlock(rec.program, id)?.kind);
    return kinds.get(id) === 'forward';
  };
  let change = 0;
  let crossedAt: Frame | null = null;
  let sumL = 0;
  let sumR = 0;
  let n = 0;
  for (let i = 1; i < rec.frames.length; i++) {
    const f = rec.frames[i]!;
    if (!isDrive(f.blockId) || f.contactId) continue;
    change += f.th - rec.frames[i - 1]!.th;
    sumL += f.vl;
    sumR += f.vr;
    n++;
    if (!crossedAt && Math.abs(deg(change)) > DRIFT_LIMIT_DEG) crossedAt = f;
  }
  const { robot } = rec;
  if (!crossedAt || robot.leftRpm === robot.rightRpm) return null;
  const vl = sumL / n;
  const vr = sumR / n;
  const radius = (robot.wheelbase * (vl + vr)) / (2 * (vr - vl));
  const side = vl > vr ? 'right' : 'left';
  const last = rec.frames.at(-1)!;
  const rpm = Math.min(robot.leftRpm, robot.rightRpm);
  return {
    code: 'HEADING_DRIFT',
    severity: 'critical',
    title: `Unequal wheel speeds curved the path ${side}`,
    t: crossedAt.t,
    evidence: [
      {
        label: 'Mean wheel speed in FORWARD',
        value: `L ${vl.toFixed(3)} / R ${vr.toFixed(3)} m/s`,
        source: 'recorded',
      },
      {
        label: `Heading error passed ${DRIFT_LIMIT_DEG}°`,
        value: `after ${m(crossedAt.travelled)}`,
        source: 'recorded',
        t: crossedAt.t,
      },
      {
        label: 'Heading change in FORWARD',
        value: `${deg(change).toFixed(1)}°`,
        source: 'recorded',
      },
      { label: 'Turn radius', value: m(Math.abs(radius)), source: 'derived' },
      {
        label: 'Final distance to beacon',
        value: m(dist(last, rec.mission.target)),
        source: 'recorded',
        t: last.t,
      },
    ],
    rootCause: `Motors were set to ${robot.leftRpm} and ${robot.rightRpm} RPM. During FORWARD the faster wheel covers more ground, so the rover follows an arc of radius ${m(Math.abs(radius))} instead of a line.`,
    principle: {
      name: 'Differential-drive kinematics',
      text: 'Yaw rate is the wheel speed difference divided by the wheelbase. With no heading feedback, any mismatch integrates into a growing heading error.',
      formula: `ω = (v_R − v_L) / b,  R = b (v_L + v_R) / 2 (v_R − v_L) = ${m(radius)}`,
    },
    corrective: `Match the motor speeds, for example ${rpm} RPM on both sides.`,
    patch: { leftRpm: rpm, rightRpm: rpm },
    followUp:
      'Keep the mismatch and widen the wheelbase instead. Predict how the turn radius scales before running it.',
  };
}

/**
 * Counterfactual check: the same run with matched motors. If it strikes the
 * same obstacle anyway, the mismatch was present but was not the cause.
 */
function hitWithoutDrift(rec: Recording, c: EventOf<'collision'>): boolean {
  const mean = (rec.robot.leftRpm + rec.robot.rightRpm) / 2;
  const matched = runMission(
    rec.mission,
    { ...rec.robot, leftRpm: mean, rightRpm: mean },
    rec.program,
  );
  return matched.events.some((e) => e.type === 'collision' && e.obstacleId === c.obstacleId);
}

function withCollision(d: Diagnosis, rec: Recording, c: EventOf<'collision'>): Diagnosis {
  return { ...d, t: c.t, evidence: [...d.evidence, ...impactEvidence(rec, c)] };
}

function endsShort(rec: Recording): Diagnosis {
  const last = rec.frames.at(-1)!;
  const { target } = rec.mission;
  const miss = dist(last, target);
  const closest = rec.frames.reduce((a, b) => (dist(b, target) < dist(a, target) ? b : a));
  return {
    code: 'PROGRAM_ENDS_SHORT',
    severity: 'warning',
    title: 'Program finished before reaching the beacon',
    t: last.t,
    evidence: [
      { label: 'Program ended', value: sec(last.t), source: 'recorded', t: last.t },
      { label: 'Path travelled', value: m(last.travelled), source: 'recorded' },
      { label: 'Final distance to beacon', value: m(miss), source: 'recorded', t: last.t },
      {
        label: 'Closest approach',
        value: `${m(dist(closest, target))} (zone radius ${m(target.radius)})`,
        source: 'recorded',
        t: closest.t,
      },
    ],
    rootCause: `Every instruction ran, and the rover came to rest ${m(miss)} from the beacon centre. The commanded route does not end inside the target zone.`,
    principle: {
      name: 'Dead reckoning',
      text: 'Without position feedback a robot goes exactly where its commands add up to. The sum of drives and turns has to equal the displacement to the goal.',
    },
    corrective:
      'Compare the recorded trail with the reference route, then change drive distances, turn angles or the repeat count.',
    followUp:
      'Predict the final position from the program by hand, then check it against the recorded end pose.',
  };
}

function timeLimit(rec: Recording): Diagnosis {
  const last = rec.frames.at(-1)!;
  const mean = last.travelled / last.t;
  return {
    code: 'TIME_LIMIT',
    severity: 'warning',
    title: 'Mission clock expired',
    t: last.t,
    evidence: [
      { label: 'Time limit', value: sec(rec.mission.timeLimit), source: 'recorded', t: last.t },
      { label: 'Path travelled', value: m(last.travelled), source: 'recorded' },
      { label: 'Mean speed', value: mps(mean), source: 'derived' },
    ],
    rootCause: `The rover averaged ${mps(mean)} including turns, stops and waits, and was ${m(dist(last, rec.mission.target))} from the beacon when time ran out.`,
    principle: {
      name: 'Time budget',
      text: 'Mission time is path length over mean speed, plus every stop, wait and turn.',
      formula: 't = Σ (d / v) + t_turn + t_wait',
    },
    corrective: 'Raise motor speed, or remove waits and unneeded detours from the program.',
    followUp:
      'Increase motor speed by 25% and check that the stopping distance still fits the sensor range.',
  };
}

function cleanRun(rec: Recording): Diagnosis {
  const tightest = tightestClearance(rec);
  const last = rec.frames.at(-1)!;
  return {
    code: 'CLEAN_RUN',
    severity: 'pass',
    title: 'Beacon reached with no contact',
    t: last.t,
    evidence: [
      { label: 'Arrival', value: sec(last.t), source: 'recorded', t: last.t },
      { label: 'Collision events', value: '0', source: 'recorded' },
      {
        label: 'Tightest clearance',
        value: `${m(tightest.gap)} to ${tightest.label}`,
        source: 'derived',
        t: tightest.t,
      },
    ],
    rootCause:
      'No failure to explain. The tightest clearance shows how much margin this design has left.',
    principle: {
      name: 'Design margin',
      text: 'Passing once shows the design works at one operating point. The distance to failure shows how robust it is.',
    },
    corrective: 'None required.',
    followUp:
      'Raise speed or payload until the mission fails, then compare the two runs to find the limiting parameter.',
  };
}
