import type { Vec2 } from './types';

/**
 * Component registry. The simulator, validation, 3D model and UI all read the
 * same entries, so adding a component here makes it available everywhere.
 * Values are plausible for a rover of this size; they are not product data.
 */

interface Spec {
  id: string;
  name: string;
  summary: string;
}

export interface ChassisSpec extends Spec {
  /** Deck outline for a given size, counter-clockwise, robot frame. */
  outline(length: number, width: number): Vec2[];
  /** Structure mass per area of the bounding rectangle, kg/m². */
  density: number;
  frontRack: boolean;
}

export interface MotorSpec extends Spec {
  /** Torque at zero speed and speed at zero torque, at the rated voltage. */
  stallTorque: number;
  noLoadRpm: number;
  /** Torque cap enforced by the motor driver, N·m. */
  torqueLimit: number;
  ratedVoltage: number;
  maxVoltage: number;
  mass: number;
}

export interface SensorSpec extends Spec {
  /** Beam directions relative to the mount, degrees, right to left. */
  beams: readonly number[];
  maxRange: number;
  mass: number;
}

export interface BatterySpec extends Spec {
  voltage: number;
  capacityWh: number;
  mass: number;
}

const rect = (l: number, w: number): Vec2[] => [
  { x: -l / 2, y: -w / 2 },
  { x: l / 2, y: -w / 2 },
  { x: l / 2, y: w / 2 },
  { x: -l / 2, y: w / 2 },
];

const tapered = (l: number, w: number): Vec2[] => [
  { x: -l / 2, y: -w / 2 },
  { x: l * 0.18, y: -w / 2 },
  { x: l / 2, y: -w * 0.24 },
  { x: l / 2, y: w * 0.24 },
  { x: l * 0.18, y: w / 2 },
  { x: -l / 2, y: w / 2 },
];

const round = (l: number, w: number): Vec2[] =>
  Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * 2 * Math.PI;
    return { x: (l / 2) * Math.cos(a), y: (w / 2) * Math.sin(a) };
  });

const fan = (half: number, step: number): number[] =>
  Array.from({ length: Math.round((2 * half) / step) + 1 }, (_, i) => -half + i * step);

export const CHASSIS: ChassisSpec[] = [
  {
    id: 'plate',
    name: 'Plate',
    summary: 'Rectangular deck. Strong, simple, wide corners.',
    outline: rect,
    density: 20,
    frontRack: true,
  },
  {
    id: 'tapered',
    name: 'Tapered nose',
    summary: 'Cut front corners sweep a smaller circle when pivoting.',
    outline: tapered,
    density: 18.5,
    frontRack: true,
  },
  {
    id: 'round',
    name: 'Round',
    summary: 'No corners to catch in a pivot. Cannot carry a front rack.',
    outline: round,
    density: 17,
    frontRack: false,
  },
];

export const MOTORS: MotorSpec[] = [
  {
    id: 'standard',
    name: 'Standard gearmotor',
    summary: 'Balanced torque and speed.',
    stallTorque: 0.5,
    noLoadRpm: 220,
    torqueLimit: 0.18,
    ratedVoltage: 11.1,
    maxVoltage: 14.8,
    mass: 0.35,
  },
  {
    id: 'torque',
    name: 'High-torque gearmotor',
    summary: 'Stops heavy loads quickly, but low top speed.',
    stallTorque: 1.1,
    noLoadRpm: 110,
    torqueLimit: 0.4,
    ratedVoltage: 11.1,
    maxVoltage: 14.8,
    mass: 0.5,
  },
  {
    id: 'speed',
    name: 'High-speed gearmotor',
    summary: 'Fast and light, weak brakes. Limited to 11.1 V.',
    stallTorque: 0.32,
    noLoadRpm: 380,
    torqueLimit: 0.12,
    ratedVoltage: 11.1,
    maxVoltage: 11.1,
    mass: 0.28,
  },
];

export const SENSORS: SensorSpec[] = [
  {
    id: 'tof5',
    name: 'Five-beam range array',
    summary: 'Five beams across 40°. Good forward coverage.',
    beams: fan(20, 10),
    maxRange: 2,
    mass: 0.1,
  },
  {
    id: 'laser',
    name: 'Single-beam laser',
    summary: 'One long, narrow beam. Sees far, misses anything beside it.',
    beams: [0],
    maxRange: 4,
    mass: 0.05,
  },
  {
    id: 'wide',
    name: 'Wide-angle array',
    summary: 'Nine beams across 70°. Short range, wide view.',
    beams: fan(35, 8.75),
    maxRange: 1.2,
    mass: 0.12,
  },
  {
    id: 'scanner',
    name: 'Planar scanner',
    summary: 'Nineteen beams across 180°. Pair it with a direction in “If obstacle”.',
    beams: fan(90, 10),
    maxRange: 3,
    mass: 0.25,
  },
];

export const BATTERIES: BatterySpec[] = [
  {
    id: 'compact',
    name: '7.4 V compact pack',
    summary: 'Light. Lower voltage reduces top speed.',
    voltage: 7.4,
    capacityWh: 16,
    mass: 0.3,
  },
  {
    id: 'standard',
    name: '11.1 V standard pack',
    summary: 'Matches the rated voltage of every motor.',
    voltage: 11.1,
    capacityWh: 44,
    mass: 0.6,
  },
  {
    id: 'large',
    name: '14.8 V large pack',
    summary: 'Highest speed and capacity, and the heaviest.',
    voltage: 14.8,
    capacityWh: 80,
    mass: 1.1,
  },
];

function find<T extends Spec>(list: T[], id: string, what: string): T {
  const spec = list.find((s) => s.id === id);
  if (!spec) throw new Error(`Unknown ${what} "${id}"`);
  return spec;
}

export const chassisSpec = (id: string) => find(CHASSIS, id, 'chassis');
export const motorSpec = (id: string) => find(MOTORS, id, 'motor');
export const sensorSpec = (id: string) => find(SENSORS, id, 'sensor');
export const batterySpec = (id: string) => find(BATTERIES, id, 'battery');
