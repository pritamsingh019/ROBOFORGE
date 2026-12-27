import type { Block, Mission, Program, RobotConfig } from '../sim/types';
import { getMission } from '../sim/missions';
import type { Draft, Run } from '../state/project';
import type { Stage } from '../state/store';

/**
 * Guided experiments: change one thing, predict, measure, explain. Steps are
 * ticked only when the project's recorded runs satisfy them.
 */

export interface GuidedExperiment {
  id: string;
  title: string;
  question: string;
  /** Starting conditions, and the stage where the learner continues. */
  setup(): { draft: Draft; stage: Stage };
  steps: { text: string; done(runs: Run[]): boolean }[];
  conclusion: string;
}

const draft = (mission: Mission, robot: Partial<RobotConfig> = {}, program?: Program): Draft => ({
  mission,
  robot: { ...mission.defaultRobot, ...robot },
  program: program ?? mission.defaultProgram,
});

const on = (runs: Run[], id: string) => runs.filter((r) => r.mission.id === id);
const drove = (r: Run) => (r.robot.leftRpm + r.robot.rightRpm) / 2;
const passed = (r: Run) => r.metrics.outcome === 'success';

const flat = (blocks: Block[]): Block[] =>
  blocks.flatMap((b) =>
    b.kind === 'repeat'
      ? [b, ...flat(b.body)]
      : b.kind === 'ifObstacle'
        ? [b, ...flat(b.then), ...flat(b.else)]
        : [b],
  );

export const EXPERIMENTS: GuidedExperiment[] = [
  {
    id: 'speed-stopping',
    title: 'Speed and stopping distance',
    question: 'If you cannot improve the sensor, can a slower rover pass the corridor?',
    setup: () => ({ draft: draft(getMission('corridor')), stage: 'predict' }),
    steps: [
      {
        text: 'Predict, then run Corridor Breach at 110 RPM or more with a range of 0.35 m or less.',
        done: (runs) =>
          on(runs, 'corridor').some(
            (r) => r.prediction && drove(r) >= 110 && r.robot.sensorRange <= 0.35 && !passed(r),
          ),
      },
      {
        text: 'Keep the range. Find a motor speed that completes the mission.',
        done: (runs) => on(runs, 'corridor').some((r) => r.robot.sensorRange <= 0.35 && passed(r)),
      },
    ],
    conclusion:
      'Stopping distance depends on speed squared. Halving speed leaves a quarter of the distance, so a short-range sensor can be enough.',
  },
  {
    id: 'mass-stopping',
    title: 'What cargo does to braking',
    question: 'Two rovers brake at the same speed with the same motors. Does cargo matter?',
    setup: () => ({
      draft: draft(getMission('corridor'), { sensorRange: 0.45, payloadMass: 2 }),
      stage: 'predict',
    }),
    steps: [
      {
        text: 'Run the corridor with 3 kg of cargo or less and a range of 0.45 m. It completes.',
        done: (runs) =>
          on(runs, 'corridor').some(
            (r) => r.robot.payloadMass <= 3 && r.robot.sensorRange === 0.45 && passed(r),
          ),
      },
      {
        text: 'Change only the payload mass until the same rover collides.',
        done: (runs) =>
          on(runs, 'corridor').some(
            (r) =>
              r.robot.payloadMass > 3 && r.robot.sensorRange === 0.45 && r.metrics.collisions > 0,
          ),
      },
    ],
    conclusion:
      'Torque is fixed, so the braking force is fixed. By a = F/m, a heavier rover decelerates more slowly and needs more room.',
  },
  {
    id: 'compensate',
    title: 'Fix a hardware fault in software',
    question: 'The motors do not match. Can the program make up for it?',
    setup: () => ({ draft: draft(getMission('alignment')), stage: 'predict' }),
    steps: [
      {
        text: 'Run Open-Loop Transit with mismatched motors and record the drift.',
        done: (runs) =>
          on(runs, 'alignment').some((r) => r.robot.leftRpm !== r.robot.rightRpm && !passed(r)),
      },
      {
        text: 'Keep the motors. Add a turn before or during the drive so the rover still arrives.',
        done: (runs) =>
          on(runs, 'alignment').some(
            (r) =>
              r.robot.leftRpm !== r.robot.rightRpm &&
              passed(r) &&
              flat(r.program).some((b) => b.kind === 'turn'),
          ),
      },
    ],
    conclusion:
      'A predictable error can be cancelled in advance. That works only while the fault stays the same, which is why real robots measure their heading and correct it.',
  },
  {
    id: 'look-first',
    title: 'Look before you turn',
    question: 'How should a rover decide which way to go around something?',
    setup: () => ({
      draft: draft(getMission('blocked'), { sensor: 'scanner', sensorRange: 1.2 }),
      stage: 'predict',
    }),
    steps: [
      {
        text: 'Run Blocked Side with the starter program and see where it gets stuck.',
        done: (runs) => on(runs, 'blocked').some((r) => !passed(r)),
      },
      {
        text: 'Change the program so that the rover arrives.',
        done: (runs) => on(runs, 'blocked').some(passed),
      },
    ],
    conclusion:
      'A fixed rule works only where its assumption holds. Checking a direction before committing to it replaces the assumption with a measurement.',
  },
];
