import { describe, expect, it } from 'vitest';
import { promptsFor } from '../src/learning/tutor';
import { objectivesFor } from '../src/learning/progress';
import { mountPoint, placeModule } from '../src/scene/assembly';
import { diagnose } from '../src/sim/diagnostics';
import { derive } from '../src/sim/kinematics';
import { computeMetrics, traceHash } from '../src/sim/metrics';
import { BASE_ROBOT, MISSIONS, getMission } from '../src/sim/missions';
import { runMission } from '../src/sim/simulation';
import type { Program, RobotConfig } from '../src/sim/types';
import type { Run } from '../src/state/store';

const corridor = getMission('corridor');

function experiment(id: string, robot: Partial<RobotConfig> = {}, program?: Program): Run {
  const m = getMission(id);
  const rec = runMission(m, { ...m.defaultRobot, ...robot }, program ?? m.defaultProgram);
  const d = diagnose(rec)[0]!;
  return {
    id: crypto.randomUUID(),
    n: 1,
    missionId: id,
    robot: rec.robot,
    program: rec.program,
    prediction: { outcome: 'contact', reason: '', time: null },
    metrics: computeMetrics(rec),
    finding: d.title,
    code: d.code,
    hash: traceHash(rec),
  };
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
    for (const module of ['left', 'right', 'sensor', 'payload'] as const) {
      const patch = placeModule(BASE_ROBOT, module, mountPoint(BASE_ROBOT, module));
      expect({ ...BASE_ROBOT, ...patch }).toEqual(BASE_ROBOT);
    }
  });

  it('removed parts have physical consequences', () => {
    expect(() => runMission(corridor, { ...BASE_ROBOT, leftDriveFitted: false }, [])).toThrow(
      /left drive/,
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
