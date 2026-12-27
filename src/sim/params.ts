import type { RobotConfig } from './types';
import { batterySpec, chassisSpec, motorSpec, sensorSpec } from './registry';

/** Editable parameters: their limits are enforced by the UI, imports and sweeps. */

export type Part = 'chassis' | 'drivetrain' | 'battery' | 'sensor' | 'payload';

export type NumericKey = {
  [K in keyof RobotConfig]: RobotConfig[K] extends number ? K : never;
}[keyof RobotConfig];

export interface ParamSpec {
  key: NumericKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** Stored value × scale = displayed value. */
  scale?: number;
}

const mm = (key: NumericKey, label: string, min: number, max: number, step: number): ParamSpec => ({
  key,
  label,
  unit: 'mm',
  min: min / 1000,
  max: max / 1000,
  step: step / 1000,
  scale: 1000,
});

export const PARTS: { part: Part; label: string; note: string; params: ParamSpec[] }[] = [
  {
    part: 'chassis',
    label: 'Chassis',
    note: 'Sets the collision outline and part of the mass.',
    params: [
      mm('chassisLength', 'Length', 240, 600, 10),
      mm('chassisWidth', 'Width', 180, 460, 10),
    ],
  },
  {
    part: 'drivetrain',
    label: 'Drive',
    note: 'Two driven wheels and passive casters. The speed difference between the wheels steers the rover.',
    params: [
      mm('wheelDiameter', 'Wheel diameter', 60, 200, 5),
      mm('wheelbase', 'Wheelbase', 200, 520, 10),
      { key: 'leftRpm', label: 'Left motor speed', unit: 'RPM', min: 10, max: 300, step: 1 },
      { key: 'rightRpm', label: 'Right motor speed', unit: 'RPM', min: 10, max: 300, step: 1 },
    ],
  },
  {
    part: 'battery',
    label: 'Battery',
    note: 'Voltage scales the speed and torque the motors can reach. Mass lengthens the stopping distance.',
    params: [],
  },
  {
    part: 'sensor',
    label: 'Sensor',
    note: 'Measures distance in one horizontal plane. Anything lower than the mount is invisible.',
    params: [
      { key: 'sensorRange', label: 'Range setting', unit: 'm', min: 0.1, max: 4, step: 0.05 },
      mm('sensorHeight', 'Mount height', 40, 350, 10),
      mm('sensorX', 'Forward offset', -300, 300, 10),
      mm('sensorY', 'Left offset', -230, 230, 10),
      { key: 'sensorYawDeg', label: 'Yaw', unit: '°', min: -90, max: 90, step: 5 },
    ],
  },
  {
    part: 'payload',
    label: 'Payload',
    note: 'Cargo mass lengthens the stopping distance. The front rack also extends the body by 120 mm.',
    params: [{ key: 'payloadMass', label: 'Mass', unit: 'kg', min: 0.5, max: 12, step: 0.5 }],
  },
];

export const PARAMS: ParamSpec[] = PARTS.flatMap((p) => p.params);

export function display(spec: ParamSpec, value: number): string {
  return String(Number((value * (spec.scale ?? 1)).toFixed(3)));
}

/** Upper limit for this rover; the fitted sensor may reach less than others. */
export function maxFor(spec: ParamSpec, c: RobotConfig): number {
  return spec.key === 'sensorRange' ? sensorSpec(c.sensor).maxRange : spec.max;
}

const COMPONENTS = [
  ['chassis', 'Chassis type', chassisSpec],
  ['motor', 'Motors', motorSpec],
  ['battery', 'Battery type', batterySpec],
  ['sensor', 'Sensor type', sensorSpec],
] as const;

const FITTED = [
  ['leftDriveFitted', 'Left drive module'],
  ['rightDriveFitted', 'Right drive module'],
  ['batteryFitted', 'Battery'],
  ['sensorFitted', 'Sensor'],
  ['payloadFitted', 'Payload'],
] as const;

export interface Change {
  label: string;
  from: string;
  to: string;
}

/** Human-readable list of configuration differences, b relative to a. */
export function diffRobots(a: RobotConfig, b: RobotConfig): Change[] {
  const changes: Change[] = PARAMS.filter((s) => a[s.key] !== b[s.key]).map((s) => ({
    label: s.label,
    from: `${display(s, a[s.key])} ${s.unit}`,
    to: `${display(s, b[s.key])} ${s.unit}`,
  }));
  for (const [key, label, spec] of COMPONENTS) {
    if (a[key] !== b[key]) {
      changes.push({ label, from: spec(a[key]).name, to: spec(b[key]).name });
    }
  }
  for (const [key, label] of FITTED) {
    if (a[key] !== b[key]) {
      const say = (on: boolean) => (on ? 'fitted' : 'removed');
      changes.push({ label, from: say(a[key]), to: say(b[key]) });
    }
  }
  if (a.payloadMount !== b.payloadMount) {
    changes.push({ label: 'Payload mount', from: a.payloadMount, to: b.payloadMount });
  }
  return changes;
}
