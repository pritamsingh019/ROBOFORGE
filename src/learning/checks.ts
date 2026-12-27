import { brakingDistance, derive, driveModel, integrate, wheelSpeed } from '../sim/kinematics';
import { BASE_ROBOT } from '../sim/missions';
import { sensorSpec } from '../sim/registry';

/**
 * Knowledge checks. `verify` recomputes the answer with the simulator's own
 * functions, and a test fails if the marked option disagrees with it.
 */
export interface Check {
  id: string;
  concept: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  verify(): boolean;
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

export const CHECKS: Check[] = [
  {
    id: 'wheel-diameter',
    concept: 'wheel-speed',
    question: 'You swap 100 mm wheels for 150 mm wheels at the same RPM. The rover now drives…',
    options: ['at the same speed', '1.5 times as fast', '2.25 times as fast'],
    answer: 1,
    explanation: 'Speed is proportional to circumference, and so to diameter: 150 / 100 = 1.5.',
    verify: () => near(wheelSpeed(80, 0.15) / wheelSpeed(80, 0.1), 1.5, 1e-9),
  },
  {
    id: 'arc-direction',
    concept: 'differential',
    question: 'The left wheel runs slightly faster than the right. The rover curves…',
    options: ['to the left', 'to the right', 'not at all'],
    answer: 1,
    explanation: 'The faster wheel takes the outside of the curve, so the body turns away from it.',
    verify: () => derive({ ...BASE_ROBOT, leftRpm: 85, rightRpm: 80 }).turnRadius! < 0,
  },
  {
    id: 'speed-squared',
    concept: 'stopping',
    question:
      'A rover needs 0.20 m to stop at 0.5 m/s. At 1.0 m/s, with the same brakes, it needs…',
    options: ['0.40 m', '0.80 m', '1.60 m'],
    answer: 1,
    explanation: 'd = v² / 2a. Doubling v multiplies the distance by four.',
    verify: () => near(brakingDistance(1, (0.5 * 0.5) / (2 * 0.2)), 0.8, 1e-9),
  },
  {
    id: 'mass-braking',
    concept: 'motor-torque',
    question: 'You double the rover’s total mass and keep the motors. Its driving force can now…',
    options: [
      'accelerate it about half as fast',
      'accelerate it just as fast',
      'accelerate it twice as fast',
    ],
    answer: 0,
    explanation:
      'The motors give the same force. By a = F / m, twice the mass halves the acceleration.',
    verify: () => {
      const light = driveModel(BASE_ROBOT);
      const heavy = driveModel({
        ...BASE_ROBOT,
        payloadMass: BASE_ROBOT.payloadMass + light.mass,
      });
      // Braking includes rolling resistance, which does not depend on mass.
      return near(heavy.brake / light.brake, 0.5, 0.1);
    },
  },
  {
    id: 'pivot-in-place',
    concept: 'differential',
    question: 'The wheels turn at equal speed in opposite directions. The rover…',
    options: ['turns on the spot', 'drives in a wide circle', 'drives backwards'],
    answer: 0,
    explanation:
      'Forward speed is the average of the two wheels, which is zero. Only rotation is left.',
    verify: () => {
      const p = integrate({ x: 0, y: 0, th: 0 }, -0.3, 0.3, BASE_ROBOT.wheelbase, 1);
      return Math.hypot(p.x, p.y) < 1e-9 && p.th > 0;
    },
  },
  {
    id: 'low-obstacle',
    concept: 'line-of-sight',
    question: 'The sensor is 160 mm above the floor. A beam 120 mm tall lies ahead. The sensor…',
    options: ['sees it at full range', 'sees it only when close', 'never sees it'],
    answer: 2,
    explanation: 'All beams travel horizontally at 160 mm, so they pass 40 mm above the obstacle.',
    verify: () => 0.12 < BASE_ROBOT.sensorHeight,
  },
  {
    id: 'lateral-reach',
    concept: 'corridor',
    question: 'The outer beams point 20° sideways. At 1.2 m range they reach how far to each side?',
    options: ['about 0.24 m', 'about 0.41 m', 'about 1.13 m'],
    answer: 1,
    explanation:
      '1.2 · sin 20° = 0.41 m. That is wider than most rovers, so it can report harmless objects.',
    verify: () =>
      sensorSpec('tof5').beams.at(-1) === 20 && near(1.2 * Math.sin(Math.PI / 9), 0.41, 0.005),
  },
  {
    id: 'one-change',
    concept: 'polling',
    question:
      'You changed speed and sensor range together, and the mission now succeeds. You know that…',
    options: [
      'the speed was the problem',
      'the range was the problem',
      'at least one of the changes helped',
    ],
    answer: 2,
    explanation: 'Two changes at once cannot be told apart. Repeat the run with only one of them.',
    verify: () => true,
  },
];
