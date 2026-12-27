import type { DiagnosisCode } from '../sim/diagnostics';

/** Reference explanations. Formulas are the ones the simulator evaluates. */
export interface Concept {
  id: string;
  title: string;
  text: string;
  formula: string;
  /** What this simulator leaves out. */
  limits: string;
  related: DiagnosisCode[];
}

export const CONCEPTS: Concept[] = [
  {
    id: 'wheel-speed',
    title: 'Wheel speed',
    text: 'A wheel covers its circumference once per turn. Ground speed therefore grows with both motor speed and wheel diameter.',
    formula: 'v = 2π · (RPM / 60) · r',
    limits: 'The wheel is assumed to roll without slipping, except while the rover is blocked.',
    related: [],
  },
  {
    id: 'differential',
    title: 'Differential drive',
    text: 'The rover has no steering. If one wheel is faster, the body follows a circle. Equal and opposite speeds turn it on the spot.',
    formula: 'ω = (v_R − v_L) / b     R = v / ω',
    limits: 'Sideways sliding is not modelled.',
    related: ['HEADING_DRIFT'],
  },
  {
    id: 'motor-torque',
    title: 'Motor torque and mass',
    text: 'A motor pushes hardest at rest and gives nothing at its no-load speed. The driver also caps torque. The same torque accelerates a heavy rover more slowly.',
    formula: 'T = min(T_limit, T_stall (1 − ω/ω₀))     a = 2T / (r m) − c g',
    limits: 'Each wheel carries half the mass. Weight transfer and motor heating are left out.',
    related: [],
  },
  {
    id: 'stopping',
    title: 'Stopping distance',
    text: 'Braking removes speed at a limited rate, so the rover covers ground before it rests. Twice the speed needs four times the distance.',
    formula: 'd = v² / 2a',
    limits: 'The braking rate is constant, limited by motor torque and tyre grip.',
    related: ['LATE_DETECTION'],
  },
  {
    id: 'line-of-sight',
    title: 'Line of sight',
    text: 'A range sensor measures along thin beams at one height. It sees nothing below its own plane, between beams, or beyond its range.',
    formula: 'visible if h_obstacle > h_mount and d ≤ range',
    limits: 'Readings have no noise, and every surface reflects.',
    related: ['SENSOR_OVERSHOOTS', 'BLIND_SPOT', 'SENSOR_MISSING'],
  },
  {
    id: 'corridor',
    title: 'Detection corridor',
    text: 'An angled beam reaches further sideways as its range grows. With too much range the rover avoids things it would never have touched.',
    formula: 'lateral reach = range · sin(beam angle)',
    limits: 'The program sees only distance and direction, not which object it is.',
    related: ['OFF_PATH_TRIGGER'],
  },
  {
    id: 'polling',
    title: 'Sense, decide, act',
    text: 'A reading changes nothing until the program looks at it. During a long movement the rover is committed, whatever the sensor sees.',
    formula: 'blind distance = longest movement between checks',
    limits: 'Each check takes no time. Real controllers add delay.',
    related: ['NOT_POLLED', 'BYPASS_TOO_SHORT', 'PROGRAM_ENDS_SHORT'],
  },
  {
    id: 'pivot',
    title: 'Turning envelope',
    text: 'A body that fits through a gap may still not have room to turn in it. The furthest corner from the axle sets the circle it sweeps.',
    formula: 'R = distance from axle centre to furthest corner',
    limits: 'The outline is the convex hull of the body, so small notches count as solid.',
    related: ['PIVOT_CLEARANCE'],
  },
  {
    id: 'energy',
    title: 'Electrical energy',
    text: 'Current rises with torque, and heat in the windings rises with current squared. Hard acceleration and stalling cost far more than steady driving.',
    formula: 'P = I² R + T ω     I = T / k_t',
    limits:
      'An estimate from the motor model plus 2.5 W for electronics. Gear losses and energy recovered in braking are left out.',
    related: [],
  },
];
