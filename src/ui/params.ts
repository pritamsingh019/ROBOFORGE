import { MAX_SENSOR_RANGE } from '../sim/diagnostics';
import type { RobotConfig } from '../sim/types';
import type { Part } from '../state/store';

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

export const PARTS: { part: Part; label: string; note: string; params: ParamSpec[] }[] = [
  {
    part: 'drivetrain',
    label: 'Drivetrain',
    note: 'Two driven wheels and passive casters. Speed difference between the wheels steers the rover.',
    params: [
      mm('wheelDiameter', 'Wheel diameter', 60, 200, 5),
      mm('wheelbase', 'Wheelbase', 200, 500, 10),
      { key: 'leftRpm', label: 'Left motor', unit: 'RPM', min: 10, max: 160, step: 1 },
      { key: 'rightRpm', label: 'Right motor', unit: 'RPM', min: 10, max: 160, step: 1 },
    ],
  },
  {
    part: 'chassis',
    label: 'Chassis',
    note: 'Sets the collision footprint and part of the mass. The wider of chassis or wheels counts.',
    params: [
      mm('chassisLength', 'Length', 240, 600, 10),
      mm('chassisWidth', 'Width', 180, 460, 10),
    ],
  },
  {
    part: 'sensor',
    label: 'Range sensor',
    note: 'Five beams across 40°, in one horizontal plane. Anything lower than the mount is invisible.',
    params: [
      {
        key: 'sensorRange',
        label: 'Range',
        unit: 'm',
        min: 0.1,
        max: MAX_SENSOR_RANGE,
        step: 0.05,
      },
      mm('sensorHeight', 'Mount height', 40, 350, 10),
      mm('sensorX', 'Forward offset', -300, 300, 10),
      mm('sensorY', 'Left offset', -230, 230, 10),
      { key: 'sensorYawDeg', label: 'Yaw', unit: '°', min: -90, max: 90, step: 5 },
    ],
  },
  {
    part: 'payload',
    label: 'Payload',
    note: 'Mass lengthens the stopping distance. The front rack also extends the body by 120 mm.',
    params: [{ key: 'payloadMass', label: 'Mass', unit: 'kg', min: 0.5, max: 12, step: 0.5 }],
  },
];

function mm(key: NumericKey, label: string, min: number, max: number, step: number): ParamSpec {
  return {
    key,
    label,
    unit: 'mm',
    min: min / 1000,
    max: max / 1000,
    step: step / 1000,
    scale: 1000,
  };
}

export function display(spec: ParamSpec, value: number): string {
  return String(Number((value * (spec.scale ?? 1)).toFixed(3)));
}

const FITTED = [
  ['leftDriveFitted', 'Left drive module'],
  ['rightDriveFitted', 'Right drive module'],
  ['sensorFitted', 'Range sensor'],
  ['payloadFitted', 'Payload'],
] as const;

/** Human-readable list of configuration differences, b relative to a. */
export function diffRobots(a: RobotConfig, b: RobotConfig) {
  const changes = PARTS.flatMap((p) => p.params)
    .filter((s) => a[s.key] !== b[s.key])
    .map((s) => ({
      label: s.label,
      from: `${display(s, a[s.key])} ${s.unit}`,
      to: `${display(s, b[s.key])} ${s.unit}`,
    }));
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
