import type { Pose, RobotConfig, Vec2 } from './types';
import { convexHull, dist, toWorld } from './geometry';
import { batterySpec, chassisSpec, motorSpec, sensorSpec } from './registry';

/** Fixed properties of the rover platform. See docs/SIMULATION_MODEL.md. */
export const PLATFORM = {
  /** Tyre/floor friction coefficient, caps traction. */
  friction: 0.6,
  rollingResistance: 0.015,
  gravity: 9.81,
  /** Controller, wiring and frame hardware, kg. */
  electronicsMass: 0.8,
  /** Constant draw of controller and sensor, W. */
  electronicsPower: 2.5,
  wheelWidth: 0.04,
  /** How far a front payload rack extends beyond the chassis. */
  frontRackDepth: 0.12,
  /** Pivot turns run at this fraction of the mean drive speed. */
  turnSpeedFactor: 0.5,
} as const;

const ROLLING_DECEL = PLATFORM.rollingResistance * PLATFORM.gravity;

export function wheelSpeed(rpm: number, wheelDiameter: number): number {
  return ((rpm * 2 * Math.PI) / 60) * (wheelDiameter / 2);
}

export function toRpm(surfaceSpeed: number, wheelDiameter: number): number {
  return (surfaceSpeed / (wheelDiameter / 2)) * (60 / (2 * Math.PI));
}

export function massBreakdown(c: RobotConfig) {
  const motor = motorSpec(c.motor).mass;
  return {
    chassis: chassisSpec(c.chassis).density * c.chassisLength * c.chassisWidth,
    electronics: PLATFORM.electronicsMass,
    drives: (c.leftDriveFitted ? motor : 0) + (c.rightDriveFitted ? motor : 0),
    battery: c.batteryFitted ? batterySpec(c.battery).mass : 0,
    sensor: c.sensorFitted ? sensorSpec(c.sensor).mass : 0,
    payload: c.payloadFitted ? c.payloadMass : 0,
  };
}

export function totalMass(c: RobotConfig): number {
  return Object.values(massBreakdown(c)).reduce((a, b) => a + b, 0);
}

/**
 * Drive physics for one configuration, evaluated once per run. Each wheel
 * carries half the mass. Motors follow a linear torque–speed line that scales
 * with battery voltage, capped by the driver's torque limit.
 */
export function driveModel(c: RobotConfig) {
  const motor = motorSpec(c.motor);
  const r = c.wheelDiameter / 2;
  const mass = totalMass(c);
  const volts = batterySpec(c.battery).voltage / motor.ratedVoltage;
  const stall = motor.stallTorque * volts;
  const noLoad = ((motor.noLoadRpm * 2 * Math.PI) / 60) * volts;
  const traction = PLATFORM.friction * PLATFORM.gravity;
  const limit = Math.min(motor.torqueLimit, stall);
  // Ideal DC machine: torque constant equals back-EMF constant.
  const kt = motor.ratedVoltage / ((motor.noLoadRpm * 2 * Math.PI) / 60);
  const resistance = (motor.ratedVoltage * kt) / motor.stallTorque;

  /** Net acceleration available at a wheel surface speed, m/s². */
  const accelAt = (v: number): number => {
    const torque = Math.max(0, Math.min(limit, stall * (1 - Math.abs(v) / r / noLoad)));
    return Math.min((2 * torque) / (r * mass), traction) - ROLLING_DECEL;
  };
  const brake = Math.min((2 * limit) / (r * mass), traction) + ROLLING_DECEL;
  const loadTorque = (ROLLING_DECEL * mass * r) / 2;
  const topSpeed = limit > loadTorque ? noLoad * r * (1 - loadTorque / stall) : 0;

  return {
    mass,
    accelAt,
    /** Deceleration when braking, independent of speed. */
    brake,
    topSpeed,
    /** True if a blocked wheel would spin rather than stall the motor. */
    slips: (2 * limit) / (r * mass) > traction,
    /** Next wheel speed when commanded to `target` for `dt`. */
    ramp(v: number, target: number, dt: number): number {
      const speedingUp =
        Math.sign(target) === Math.sign(v || target) && Math.abs(target) > Math.abs(v);
      const change = (speedingUp ? Math.max(0, accelAt(v)) : brake) * dt;
      const next = v + Math.max(-change, Math.min(change, target - v));
      // Braking ends at rest; reversing starts on the next tick.
      return !speedingUp && v !== 0 && Math.sign(next) === -Math.sign(v) ? 0 : next;
    },
    /** Electrical power for one wheel with acceleration `a`, W. No regeneration. */
    power(v: number, a: number): number {
      if (v === 0 && a === 0) return 0;
      const torque = ((a + Math.sign(v || a) * ROLLING_DECEL) * mass * r) / 2;
      const current = torque / kt;
      return Math.max(0, current * current * resistance + torque * (v / r));
    },
    /** Power of a motor stalled at its torque limit, W. */
    stallPower: (limit / kt) ** 2 * resistance,
  };
}

export function brakingDistance(speed: number, decel: number): number {
  return (speed * speed) / (2 * decel);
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

const bodies = new WeakMap<RobotConfig, Vec2[]>();

/** Collision outline: convex hull of deck, wheels and front rack, robot frame. */
export function bodyOutline(c: RobotConfig): Vec2[] {
  const cached = bodies.get(c);
  if (cached) return cached;
  const r = c.wheelDiameter / 2;
  const w = c.wheelbase / 2 + PLATFORM.wheelWidth / 2;
  const points = [
    ...chassisSpec(c.chassis).outline(c.chassisLength, c.chassisWidth),
    ...[-r, r].flatMap((x) => [
      { x, y: -w },
      { x, y: w },
    ]),
  ];
  if (c.payloadFitted && c.payloadMount === 'front') {
    const x = c.chassisLength / 2 + PLATFORM.frontRackDepth;
    points.push({ x, y: -c.chassisWidth * 0.42 }, { x, y: c.chassisWidth * 0.42 });
  }
  const hull = convexHull(points);
  bodies.set(c, hull);
  return hull;
}

export function bodyExtents(c: RobotConfig) {
  const outline = bodyOutline(c);
  return {
    front: Math.max(...outline.map((p) => p.x)),
    rear: -Math.min(...outline.map((p) => p.x)),
    halfWidth: Math.max(...outline.map((p) => p.y)),
    /** Radius swept when turning on the spot. */
    pivotRadius: Math.max(...outline.map((p) => dist(p, { x: 0, y: 0 }))),
  };
}

export function footprint(c: RobotConfig, pose: Pose): Vec2[] {
  return bodyOutline(c).map((p) => toWorld(p, pose, pose.th));
}

export function effectiveRange(c: RobotConfig): number {
  return Math.min(c.sensorRange, sensorSpec(c.sensor).maxRange);
}

/** Quantities the workbench shows before a run; all follow from the config. */
export function derive(c: RobotConfig) {
  const drive = driveModel(c);
  const capped = (rpm: number) => Math.min(wheelSpeed(rpm, c.wheelDiameter), drive.topSpeed);
  const vl = capped(c.leftRpm);
  const vr = capped(c.rightRpm);
  const speed = (vl + vr) / 2;
  const yawRate = (vr - vl) / c.wheelbase;
  const body = bodyExtents(c);
  return {
    vl,
    vr,
    speed,
    topSpeed: drive.topSpeed,
    /** Signed turn radius of the forward command; null when straight. */
    turnRadius: Math.abs(yawRate) < 1e-9 ? null : speed / yawRate,
    accel: drive.accelAt(0),
    brake: drive.brake,
    braking: brakingDistance(speed, drive.brake),
    mass: drive.mass,
    pivotRadius: body.pivotRadius,
    /** Steady electrical power at the commanded speed, W. */
    cruisePower: drive.power(vl, 0) + drive.power(vr, 0) + PLATFORM.electronicsPower,
    /** Free distance ahead of the bumper when an obstacle enters range; null without a sensor. */
    bumperMargin: c.sensorFitted ? effectiveRange(c) + c.sensorX - body.front : null,
  };
}
