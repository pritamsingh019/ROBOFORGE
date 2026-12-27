import type {
  EndReason,
  Frame,
  Mission,
  Obstacle,
  Outcome,
  Pose,
  Program,
  RayReading,
  Recording,
  RobotConfig,
  SimEvent,
  Vec2,
} from './types';
import {
  clamp,
  deg,
  dist,
  polyGap,
  polysOverlap,
  rad,
  raycast,
  toLocal,
  toWorld,
} from './geometry';
import {
  BEAM_ANGLES_DEG,
  footprint,
  integrate,
  maxAcceleration,
  missingDrives,
} from './kinematics';
import { Interpreter } from './interpreter';

/** Fixed simulation timestep, seconds. Never tied to the display rate. */
export const DT = 0.01;
/** Every n-th tick is recorded, plus every tick on which an event fires. */
export const RECORD_EVERY = 2;
/** Continuous blocked contact after which the mission is abandoned. */
const IMMOBILISED_AFTER = 3;
/** Unblocked motion needed before a new touch counts as a new collision. */
const CONTACT_RELEASE = 0.25;

type EventBody = SimEvent extends infer E
  ? E extends SimEvent
    ? Omit<E, 'frame' | 't'>
    : never
  : never;

const NO_RETURN: RayReading = { d: null, id: null };

export interface SenseOptions {
  /** Ignore obstacle height; used by forensics for counterfactual checks. */
  ignoreHeight?: boolean;
}

export function sensorPosition(c: RobotConfig, pose: Pose): Vec2 {
  return toWorld({ x: c.sensorX, y: c.sensorY }, pose, pose.th);
}

/** Deterministic raycast of all beams. Beams pass over obstacles lower than the sensor. */
export function sense(
  c: RobotConfig,
  pose: Pose,
  obstacles: Obstacle[],
  options: SenseOptions = {},
): RayReading[] {
  if (!c.sensorFitted) return BEAM_ANGLES_DEG.map(() => NO_RETURN);
  const origin = sensorPosition(c, pose);
  return BEAM_ANGLES_DEG.map((beam) => {
    const angle = pose.th + rad(c.sensorYawDeg + beam);
    let best: RayReading = NO_RETURN;
    for (const o of obstacles) {
      if (!options.ignoreHeight && o.height < c.sensorHeight) continue;
      const d = raycast(origin, angle, o.poly);
      if (d !== null && d <= c.sensorRange && (best.d === null || d < best.d)) {
        best = { d, id: o.id };
      }
    }
    return best;
  });
}

export function nearestReading(rays: RayReading[]): RayReading {
  return rays.reduce((a, b) => (b.d !== null && (a.d === null || b.d < a.d) ? b : a), NO_RETURN);
}

/**
 * One mission run. `step()` advances exactly one tick; the caller decides how
 * many ticks to run per displayed frame, which cannot affect the result.
 */
export class Simulation {
  readonly recording: Recording;
  private tick = 0;
  private pose: Pose;
  private vl = 0;
  private vr = 0;
  private cmd = { l: 0, r: 0 };
  private encL = 0;
  private encR = 0;
  private travelled = 0;
  private rays: RayReading[] = [];
  private visible = new Set<string>();
  private contactId: string | null = null;
  private blockedFor = 0;
  private freeFor = 0;
  private collisions = 0;
  private pending: EventBody[] = [];
  private readonly accel: number;
  private readonly interpreter: Interpreter;

  constructor(mission: Mission, robot: RobotConfig, program: Program) {
    const missing = missingDrives(robot);
    if (missing.length > 0) throw new Error(`Cannot simulate without the ${missing.join(' and ')}`);
    this.recording = structuredClone({
      mission,
      robot,
      program,
      frames: [],
      events: [],
      outcome: null,
    });
    this.pose = { ...mission.start };
    this.accel = maxAcceleration(robot);
    this.interpreter = new Interpreter(this.recording.program, this.recording.robot, (e) =>
      this.pending.push(e),
    );
    this.pending.push({ type: 'mission-start' });
    this.updateSensor();
    this.record();
  }

  get done(): boolean {
    return this.recording.outcome !== null;
  }

  get time(): number {
    return this.tick * DT;
  }

  step(): void {
    if (this.done) return;
    this.tick++;
    this.cmd = this.interpreter.tick({
      dt: DT,
      vl: this.vl,
      vr: this.vr,
      encL: this.encL,
      encR: this.encR,
      obstacle: nearestReading(this.rays).d,
      accel: this.accel,
    });
    this.drive();
    this.updateSensor();
    this.checkEnd();
    this.record();
  }

  runToEnd(): Recording {
    while (!this.done) this.step();
    return this.recording;
  }

  private drive(): void {
    const { robot, mission } = this.recording;
    const dv = this.accel * DT;
    this.vl += clamp(this.cmd.l - this.vl, -dv, dv);
    this.vr += clamp(this.cmd.r - this.vr, -dv, dv);
    // Encoders count wheel rotation, so they keep counting if a blocked robot slips.
    this.encL += this.vl * DT;
    this.encR += this.vr * DT;

    const next = integrate(this.pose, this.vl, this.vr, robot.wheelbase, DT);
    const body = footprint(robot, next);
    const hit = mission.obstacles.find((o) => polysOverlap(body, o.poly));
    if (hit) {
      this.onBlocked(hit);
      return;
    }
    this.freeFor += DT;
    if (this.freeFor > CONTACT_RELEASE) {
      this.contactId = null;
      this.blockedFor = 0;
    }
    this.travelled += dist(this.pose, next);
    this.pose = next;
  }

  /** The body is held at its last clear pose while an obstacle blocks it. */
  private onBlocked(o: Obstacle): void {
    this.blockedFor += DT;
    this.freeFor = 0;
    if (this.contactId === o.id) return;
    this.contactId = o.id;
    this.collisions++;
    const { point } = polyGap(footprint(this.recording.robot, this.pose), o.poly);
    const local = toLocal(point, this.pose, this.pose.th);
    this.pending.push({
      type: 'collision',
      obstacleId: o.id,
      speed: Math.abs(this.vl + this.vr) / 2,
      point,
      bearingDeg: deg(Math.atan2(local.y, local.x)),
    });
  }

  private updateSensor(): void {
    const { robot, mission } = this.recording;
    this.rays = sense(robot, this.pose, mission.obstacles);
    const now = new Map<string, number>();
    for (const r of this.rays) {
      if (r.id !== null && r.d !== null) now.set(r.id, Math.min(r.d, now.get(r.id) ?? Infinity));
    }
    for (const [obstacleId, distance] of now) {
      if (!this.visible.has(obstacleId))
        this.pending.push({ type: 'detected', obstacleId, distance });
    }
    for (const obstacleId of this.visible) {
      if (!now.has(obstacleId)) this.pending.push({ type: 'cleared', obstacleId });
    }
    this.visible = new Set(now.keys());
  }

  private checkEnd(): void {
    const { target, contactLimit, timeLimit } = this.recording.mission;
    const atRest = this.vl === 0 && this.vr === 0;
    if (dist(this.pose, target) <= target.radius) this.end('target-reached');
    else if (this.collisions >= contactLimit) this.end('contact-limit');
    else if (this.blockedFor >= IMMOBILISED_AFTER) this.end('immobilised');
    else if (this.interpreter.finished && atRest) this.end('program-ended');
    else if (this.time >= timeLimit) this.end('time-limit');
  }

  private end(reason: EndReason): void {
    const outcome = this.outcomeFor(reason);
    this.recording.outcome = outcome;
    this.pending.push({ type: 'mission-end', reason, outcome });
  }

  private outcomeFor(reason: EndReason): Outcome {
    switch (reason) {
      case 'target-reached':
        return this.collisions > 0 ? 'contact' : 'success';
      case 'contact-limit':
      case 'immobilised':
        return 'aborted';
      case 'program-ended':
        return 'short';
      case 'time-limit':
        return 'timeout';
    }
  }

  private record(): void {
    const { frames, events } = this.recording;
    if (this.pending.length === 0 && this.tick % RECORD_EVERY !== 0) return;
    const frame: Frame = {
      tick: this.tick,
      t: this.time,
      ...this.pose,
      vl: this.vl,
      vr: this.vr,
      encL: this.encL,
      encR: this.encR,
      cmdL: this.cmd.l,
      cmdR: this.cmd.r,
      rays: this.rays,
      nearest: nearestReading(this.rays),
      blockId: this.interpreter.activeBlockId,
      contactId: this.contactId,
      travelled: this.travelled,
    };
    frames.push(frame);
    for (const e of this.pending) {
      events.push({ ...e, frame: frames.length - 1, t: frame.t } as SimEvent);
    }
    this.pending = [];
  }
}

export function runMission(mission: Mission, robot: RobotConfig, program: Program): Recording {
  return new Simulation(mission, robot, program).runToEnd();
}
