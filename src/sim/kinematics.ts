import type { Pose, RobotConfig, Vec2 } from './types';
import { toWorld } from './geometry';

/** Fixed properties of the rover platform. See docs/SIMULATION_MODEL.md. */
export const PLATFORM = {
  /** Peak torque per drive motor, N·m. */
  motorTorque: 0.18,
  /** Tyre/floor friction coefficient, caps acceleration. */
  friction: 0.6,
  gravity: 9.81,
  /** Motors, battery, electronics, kg. */
  drivetrainMass: 2.2,
  /** Chassis structure, kg per m² of deck. */
  deckDensity: 20,
  wheelWidth: 0.04,
  /** How far a front payload rack extends beyond the chassis. */
  frontRackDepth: 0.12,
  /** Pivot turns run at this fraction of the mean drive speed. */
  turnSpeedFactor: 0.5,
} as const;

/** Beam directions of the 5-beam range sensor relative to its yaw, degrees. */
export const BEAM_ANGLES_DEG = [-20, -10, 0, 10, 20] as const;

export function wheelSpeed(rpm: number, wheelDiameter: number): number {
  return ((rpm * 2 * Math.PI) / 60) * (wheelDiameter / 2);
}

export function totalMass(c: RobotConfig): number {
  return (
    PLATFORM.drivetrainMass +
    PLATFORM.deckDensity * c.chassisLength * c.chassisWidth +
    (c.payloadFitted ? c.payloadMass : 0)
  );
}

/** Acceleration limit: motor force 2T/r over total mass, capped by tyre grip. */
export function maxAcceleration(c: RobotConfig): number {
  const force = (2 * PLATFORM.motorTorque) / (c.wheelDiameter / 2);
  return Math.min(force / totalMass(c), PLATFORM.friction * PLATFORM.gravity);
}

export function brakingDistance(speed: number, accel: number): number {
  return (speed * speed) / (2 * accel);
}

/** Exact constant-twist (circular arc) integration of a differential drive. */
export function integrate(p: Pose, vl: number, vr: number, track: number, dt: number): Pose {
  const v = (vl + vr) / 2;
  const w = (vr - vl) / track;
  const th = p.th + w * dt;
  if (Math.abs(w) < 1e-9) {
    return { x: p.x + v * Math.cos(p.th) * dt, y: p.y + v * Math.sin(p.th) * dt, th };
  }
  const R = v / w;
  return {
    x: p.x + R * (Math.sin(th) - Math.sin(p.th)),
    y: p.y - R * (Math.cos(th) - Math.cos(p.th)),
    th,
  };
}

/** Body extents used for collision, relative to the axle midpoint. */
export function bodyExtents(c: RobotConfig) {
  const front =
    c.chassisLength / 2 +
    (c.payloadMount === 'front' && c.payloadFitted ? PLATFORM.frontRackDepth : 0);
  return {
    front,
    rear: c.chassisLength / 2,
    halfWidth: Math.max(c.chassisWidth, c.wheelbase + PLATFORM.wheelWidth) / 2,
  };
}

export function footprint(c: RobotConfig, pose: Pose): Vec2[] {
  const { front, rear, halfWidth: w } = bodyExtents(c);
  return [
    { x: -rear, y: -w },
    { x: front, y: -w },
    { x: front, y: w },
    { x: -rear, y: w },
  ].map((p) => toWorld(p, pose, pose.th));
}

/** Components a run cannot start without. */
export function missingDrives(c: RobotConfig): string[] {
  return [
    ...(c.leftDriveFitted ? [] : ['left drive module']),
    ...(c.rightDriveFitted ? [] : ['right drive module']),
  ];
}

/** Quantities the workbench shows before a run; all follow from the config. */
export function derive(c: RobotConfig) {
  const vl = wheelSpeed(c.leftRpm, c.wheelDiameter);
  const vr = wheelSpeed(c.rightRpm, c.wheelDiameter);
  const speed = (vl + vr) / 2;
  const yawRate = (vr - vl) / c.wheelbase;
  const accel = maxAcceleration(c);
  return {
    vl,
    vr,
    speed,
    yawRate,
    /** Signed turn radius of the forward command; null when straight. */
    turnRadius: Math.abs(yawRate) < 1e-9 ? null : speed / yawRate,
    accel,
    braking: brakingDistance(speed, accel),
    mass: totalMass(c),
    /** Free distance ahead of the bumper when an obstacle enters range; null without a sensor. */
    bumperMargin: c.sensorFitted ? c.sensorRange + c.sensorX - bodyExtents(c).front : null,
  };
}
