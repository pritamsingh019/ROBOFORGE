import * as THREE from 'three';
import { bodyExtents } from '../sim/kinematics';
import { clamp } from '../sim/geometry';
import type { Part } from '../sim/params';
import { chassisSpec } from '../sim/registry';
import type { RobotConfig } from '../sim/types';

/** Components that can be fitted, moved and removed by hand. */
export const MODULES = ['left', 'right', 'battery', 'sensor', 'payload'] as const;
export type Module = (typeof MODULES)[number];

export const MODULE_PART: Record<Module, Part> = {
  left: 'drivetrain',
  right: 'drivetrain',
  battery: 'battery',
  sensor: 'sensor',
  payload: 'payload',
};

const FITTED = {
  left: 'leftDriveFitted',
  right: 'rightDriveFitted',
  battery: 'batteryFitted',
  sensor: 'sensorFitted',
  payload: 'payloadFitted',
} as const;

/** How far from its mount a part still snaps on, m. */
const SNAP = 0.1;
const GRID = 0.01;
const WHEELBASE = { min: 0.2, max: 0.52 };

/** Heights of the rover body for a given wheel size. */
export function bodyLevels(c: RobotConfig) {
  const base = Math.max(c.wheelDiameter / 2 + 0.02, 0.06);
  return { base, deck: base + 0.075 };
}

/** The battery sits behind the payload, on the rear of the deck. */
export const batteryX = (c: RobotConfig): number => -c.chassisLength * 0.34;

export function isFitted(c: RobotConfig, module: Module): boolean {
  return c[FITTED[module]];
}

/** Mount position on the robot in its local scene axes (+X forward, −Z left). */
export function mountPoint(c: RobotConfig, module: Module): THREE.Vector3 {
  switch (module) {
    case 'left':
      return new THREE.Vector3(0, 0, -c.wheelbase / 2);
    case 'right':
      return new THREE.Vector3(0, 0, c.wheelbase / 2);
    case 'battery':
      return new THREE.Vector3(batteryX(c), 0, 0);
    case 'sensor':
      return new THREE.Vector3(c.sensorX, 0, -c.sensorY);
    case 'payload':
      return new THREE.Vector3(c.payloadMount === 'front' ? c.chassisLength / 2 + 0.06 : 0, 0, 0);
  }
}

/** Height of the mounting face: axle line for drives, just above the deck otherwise. */
export function mountHeight(c: RobotConfig, module: Module): number {
  return MODULE_PART[module] === 'drivetrain' ? c.wheelDiameter / 2 : bodyLevels(c).deck + 0.015;
}

/** Where a removed part rests beside the rover, clear of every chassis size. */
export function benchPoint(module: Module): THREE.Vector3 {
  switch (module) {
    case 'left':
      return new THREE.Vector3(0.05, 0, -0.5);
    case 'right':
      return new THREE.Vector3(0.05, 0, 0.5);
    case 'battery':
      return new THREE.Vector3(-0.32, 0, 0.5);
    case 'sensor':
      return new THREE.Vector3(0.46, 0, 0);
    case 'payload':
      return new THREE.Vector3(-0.56, 0, 0.05);
  }
}

/**
 * Configuration that results from releasing a module at `p` (local x, z).
 * Returns the fitted placement if it is near a valid mount, otherwise removal.
 */
export function placeModule(
  c: RobotConfig,
  module: Module,
  p: { x: number; z: number },
): Partial<RobotConfig> {
  const snap = (v: number) => Number((Math.round(v / GRID) * GRID).toFixed(3));
  switch (module) {
    case 'left':
    case 'right': {
      const outward = module === 'left' ? -p.z : p.z;
      const base = clamp(outward * 2, WHEELBASE.min, WHEELBASE.max);
      const near = Math.abs(p.x) <= SNAP && Math.abs(outward - base / 2) <= SNAP / 2;
      // Both modules share one axle line, so moving either sets the wheelbase.
      return near ? { [FITTED[module]]: true, wheelbase: snap(base) } : { [FITTED[module]]: false };
    }
    case 'battery':
      return { batteryFitted: Math.hypot(p.x - batteryX(c), p.z) <= SNAP * 1.5 };
    case 'sensor': {
      const x = clamp(p.x, -c.chassisLength / 2, c.chassisLength / 2);
      const y = clamp(-p.z, -c.chassisWidth / 2, c.chassisWidth / 2);
      const near = Math.hypot(p.x - x, -p.z - y) <= SNAP;
      return near
        ? { sensorFitted: true, sensorX: snap(x), sensorY: snap(y) }
        : { sensorFitted: false };
    }
    case 'payload': {
      const { halfWidth } = bodyExtents(c);
      if (Math.abs(p.z) > halfWidth + SNAP) return { payloadFitted: false };
      const nose = c.chassisLength / 2;
      if (Math.abs(p.x) <= nose - 0.03) return { payloadFitted: true, payloadMount: 'deck' };
      const rack = chassisSpec(c.chassis).frontRack;
      if (rack && p.x > 0 && p.x <= nose + 0.12 + SNAP)
        return { payloadFitted: true, payloadMount: 'front' };
      return { payloadFitted: false };
    }
  }
}
