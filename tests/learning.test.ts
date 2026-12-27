import { describe, expect, it } from 'vitest';
import { CHECKS } from '../src/learning/checks';
import { CONCEPTS } from '../src/learning/concepts';
import { EXPERIMENTS } from '../src/learning/experiments';
import { predictionRecord, reviewPrediction } from '../src/learning/prediction';
import { promptsFor } from '../src/learning/tutor';
import { EXAMPLES } from '../src/state/examples';
import { objectivesFor } from '../src/learning/progress';
import { mountPoint, placeModule } from '../src/scene/assembly';
import { diagnose } from '../src/sim/diagnostics';
import { derive } from '../src/sim/kinematics';
import { BASE_ROBOT, MISSIONS, getMission } from '../src/sim/missions';
import { runMission } from '../src/sim/simulation';
import type { Program, RobotConfig } from '../src/sim/types';
import { summariseRun, type Run } from '../src/state/project';

const corridor = getMission('corridor');

function experiment(id: string, robot: Partial<RobotConfig> = {}, program?: Program): Run {
  const m = getMission(id);
  const rec = runMission(m, { ...m.defaultRobot, ...robot }, program ?? m.defaultProgram);
  const prediction = { outcome: 'contact' as const, reason: '', time: null, distance: null };
  return summariseRun(rec, diagnose(rec), { n: 1, prediction, reflection: '' });
}

describe('assembly', () => {
  it('snaps parts to mounts and removes them when dragged away', () => {
    const place = (module: Parameters<typeof placeModule>[1], x: number, z: number) =>
      placeModule(BASE_ROBOT, module, { x, z });
    expect(place('sensor', 0.104, -0.052)).toEqual({
      sensorFitted: true,
      sensorX: 0.1,
      sensorY: 0.05,
    });
    expect(place('sensor', 0.6, 0)).toEqual({ sensorFitted: false });
    expect(place('left', 0.01, -0.2)).toEqual({ leftDriveFitted: true, wheelbase: 0.4 });
    expect(place('right', 0.4, 0.2)).toEqual({ rightDriveFitted: false });
    expect(place('payload', 0.28, 0)).toEqual({ payloadFitted: true, payloadMount: 'front' });
    expect(place('payload', -0.7, 0)).toEqual({ payloadFitted: false });
  });

  it('leaves the design unchanged when a part is dropped on its own mount', () => {
    for (const module of ['left', 'right', 'battery', 'sensor', 'payload'] as const) {
      const patch = placeModule(BASE_ROBOT, module, mountPoint(BASE_ROBOT, module));
      expect({ ...BASE_ROBOT, ...patch }).toEqual(BASE_ROBOT);
    }
  });

  it('removed parts have physical consequences', () => {
    expect(() => runMission(corridor, { ...BASE_ROBOT, leftDriveFitted: false }, [])).toThrow(
      /left drive/i,
    );
    expect(derive({ ...BASE_ROBOT, payloadFitted: false }).braking).toBeLessThan(
      derive(BASE_ROBOT).braking,
    );
    const blind = experiment('corridor', { sensorRange: 0.75, sensorFitted: false });
    expect(blind.code).toBe('SENSOR_MISSING');
  });
});

describe('progression', () => {
  const states = (runs: Run[], id: string) =>
    Object.fromEntries(objectivesFor(id, runs).map((o) => [o.id, o.done]));

  it('needs a failure before a success counts as a fix', () => {
    const fail = experiment('corridor');
    const pass = experiment('corridor', { sensorRange: 0.75 });
    expect(states([], 'corridor')).toMatchObject({ predict: false, fail: false, fix: false });
    expect(states([pass], 'corridor').fix).toBe(false);
    expect(states([fail, pass], 'corridor')).toMatchObject({
      fail: true,
      fix: true,
      calibrated: true,
    });
  });

  it('every challenge can be achieved', () => {
    const attempts: Run[] = [
      experiment('corridor', { sensorRange: 1.4 }),
      experiment('debris', { sensorHeight: 0.09, leftRpm: 150, rightRpm: 150 }),
      experiment('alignment', {}, [
        { id: 'aim', kind: 'turn', angleDeg: 19.5 },
        { id: 'go', kind: 'forward', distance: 6.2 },
      ]),
      experiment(
        'blocked',
        { sensor: 'scanner', sensorRange: 1.2 },
        EXAMPLES.find((e) => e.name === 'Choose the free side')!.build(),
      ),
    ];
    for (const mission of MISSIONS) {
      expect(states(attempts, mission.id).challenge, mission.id).toBe(true);
    }
  });
});

describe('tutor', () => {
  const ask = (
    mission = corridor,
    robot = mission.defaultRobot,
    program = mission.defaultProgram,
  ) => promptsFor({ mission, robot, program, last: undefined }).map((p) => p.id);

  it('raises the issue each mission is built around', () => {
    expect(ask()).toContain('stopping');
    expect(ask(getMission('debris'))).toContain('height');
    expect(ask(getMission('alignment'))).toContain('mismatch');
  });

  it('stops raising an issue once it is fixed', () => {
    const fixed = { ...corridor.defaultRobot, sensorRange: 0.75 };
    expect(ask(corridor, fixed)).not.toContain('stopping');
    expect(ask(corridor, { ...fixed, sensorRange: 1.9 })).toContain('over-range');
  });
});

describe('knowledge checks', () => {
  it.each(CHECKS.map((c) => [c.id, c] as const))('%s: simulator agrees with the answer', (_, c) => {
    expect(c.verify()).toBe(true);
    expect(c.options[c.answer]).toBeDefined();
    expect(CONCEPTS.some((x) => x.id === c.concept)).toBe(true);
  });
});

describe('guided experiments', () => {
  const solutions: Record<string, () => Run[]> = {
    'speed-stopping': () => [
      experiment('corridor'),
      experiment('corridor', { leftRpm: 50, rightRpm: 50 }),
    ],
    'mass-stopping': () => [
      experiment('corridor', { sensorRange: 0.45, payloadMass: 2 }),
      experiment('corridor', { sensorRange: 0.45, payloadMass: 8 }),
    ],
    compensate: () => [
      experiment('alignment'),
      experiment('alignment', {}, [
        { id: 'aim', kind: 'turn', angleDeg: 19 },
        { id: 'go', kind: 'forward', distance: 6.2 },
      ]),
    ],
    'look-first': () => [
      experiment('blocked', { sensor: 'scanner', sensorRange: 1.2 }),
      experiment('blocked', { sensor: 'scanner', sensorRange: 1.2 }, EXAMPLES[1]!.build()),
    ],
  };
  it.each(EXPERIMENTS.map((e) => [e.id, e] as const))('%s can be completed', (id, e) => {
    const runs = solutions[id]!();
    expect(e.steps.map((s) => s.done([]))).toEqual(e.steps.map(() => false));
    expect(e.steps.map((s) => s.done(runs))).toEqual(e.steps.map(() => true));
  });
});

describe('prediction review', () => {
  it('compares estimates with measurements and accounts for all of the time', () => {
    const run = experiment('corridor', { sensorRange: 0.75 });
    run.prediction = { outcome: 'reach', reason: '', time: 20, distance: 8 };
    const review = reviewPrediction(run)!;
    expect(review.matched).toBe(true);
    expect(review.estimates.map((e) => e.measured)).toEqual([
      run.metrics.time,
      run.metrics.distance,
    ]);
    const { timeDriving, timeTurning, timeStopped, time } = run.metrics;
    expect(timeDriving + timeTurning + timeStopped).toBeCloseTo(time, 6);
    const record = predictionRecord([run, experiment('corridor', { sensorRange: 0.75 })]);
    expect(record).toMatchObject({ made: 2, correct: 1, timed: 1 });
    expect(record.meanTimeError).toBeCloseTo(Math.abs(20 - time), 6);
  });
});
