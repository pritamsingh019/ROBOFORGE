import { describe, expect, it } from 'vitest';
import {
  addObstacle,
  blankArena,
  isBuiltIn,
  moveItem,
  removeObstacle,
  resizeArena,
  updateObstacle,
} from '../src/sim/arena';
import { diagnose } from '../src/sim/diagnostics';
import { convexHull } from '../src/sim/geometry';
import { bodyExtents, bodyOutline, derive, driveModel } from '../src/sim/kinematics';
import { computeMetrics } from '../src/sim/metrics';
import { BASE_ROBOT, MISSIONS, box, getMission } from '../src/sim/missions';
import { BATTERIES, CHASSIS, MOTORS, SENSORS } from '../src/sim/registry';
import { DT, Simulation, runMission } from '../src/sim/simulation';
import { summarise, sweepPoint, sweepValues } from '../src/sim/sweep';
import type { Controller } from '../src/sim/interpreter';
import type { Mission, Program, RobotConfig, Sector } from '../src/sim/types';
import { blocking, validateMission, validateProgram, validateRobot } from '../src/sim/validation';

const open: Mission = {
  ...getMission('alignment'),
  start: { x: 0, y: 0, th: 0 },
  target: { x: 50, y: 50, radius: 0.1 },
  obstacles: [],
};
const forward = (distance: number): Program => [{ id: 'f', kind: 'forward', distance }];

describe('drive model', () => {
  it('has a closed form for full-speed energy: integral of power equals recorded energy', () => {
    const c: RobotConfig = { ...BASE_ROBOT };
    const rec = runMission(open, c, forward(4));
    const steady = rec.frames.filter((f) => f.t > 2 && f.t < 4);
    const [a, b] = [steady[0]!, steady.at(-1)!];
    expect((b.energy - a.energy) / (b.t - a.t)).toBeCloseTo(derive(c).cruisePower, 6);
  });

  it('never draws less energy than the mechanical work done', () => {
    const c = BASE_ROBOT;
    const { mass } = driveModel(c);
    const rec = runMission(open, c, forward(3));
    for (const f of rec.frames) {
      const kinetic = (mass * ((f.vl + f.vr) / 2) ** 2) / 2;
      expect(f.energy).toBeGreaterThanOrEqual(kinetic);
    }
  });

  it('settles at the predicted top speed when commanded beyond it', () => {
    const c: RobotConfig = {
      ...BASE_ROBOT,
      motor: 'torque',
      battery: 'compact',
      leftRpm: 300,
      rightRpm: 300,
    };
    const s = new Simulation(open, c, forward(10));
    while (s.time < 12) s.step();
    const { topSpeed } = derive(c);
    expect(s.recording.frames.at(-1)!.vl).toBeLessThanOrEqual(topSpeed + 1e-9);
    expect(s.recording.frames.at(-1)!.vl).toBeCloseTo(topSpeed, 2);
  });

  it('traction caps braking for a light rover with strong motors', () => {
    const light: RobotConfig = {
      ...BASE_ROBOT,
      motor: 'torque',
      wheelDiameter: 0.06,
      battery: 'compact',
      chassisLength: 0.24,
      chassisWidth: 0.16,
      sensorFitted: false,
      payloadFitted: false,
    };
    expect(driveModel(light).slips).toBe(true);
    expect(driveModel(light).brake).toBeCloseTo((0.6 + 0.015) * 9.81, 6);
  });

  it('higher battery voltage raises top speed', () => {
    const top = (battery: string) => derive({ ...BASE_ROBOT, battery }).topSpeed;
    expect(top('compact')).toBeLessThan(top('standard'));
    expect(top('standard')).toBeLessThan(top('large'));
  });
});

describe('registry and body shape', () => {
  it('ids are unique and every compatible combination runs', () => {
    for (const list of [CHASSIS, MOTORS, SENSORS, BATTERIES]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
    let ran = 0;
    for (const chassis of CHASSIS)
      for (const motor of MOTORS)
        for (const battery of BATTERIES)
          for (const sensor of SENSORS) {
            const c = {
              ...BASE_ROBOT,
              chassis: chassis.id,
              motor: motor.id,
              battery: battery.id,
              sensor: sensor.id,
            };
            if (blocking(validateRobot(c)).length > 0) {
              expect(battery.voltage).toBeGreaterThan(motor.maxVoltage);
              continue;
            }
            const rec = runMission(open, c, forward(0.3));
            expect(rec.frames.at(-1)!.x).toBeCloseTo(0.3, 1);
            expect(rec.frames[0]!.rays).toHaveLength(sensor.beams.length);
            ran++;
          }
    expect(ran).toBe(96);
  });

  it('the outline is convex, contains the wheels and depends on the chassis', () => {
    const plate = bodyExtents(BASE_ROBOT);
    const tapered = bodyExtents({ ...BASE_ROBOT, chassis: 'tapered' });
    expect(plate.halfWidth).toBeCloseTo(0.34 / 2 + 0.02, 12);
    expect(plate.pivotRadius).toBeCloseTo(Math.hypot(0.21, 0.14), 6);
    const nose = (o: { x: number; y: number }[]) =>
      Math.max(...o.filter((p) => p.x > 0.2).map((p) => p.y));
    expect(nose(bodyOutline({ ...BASE_ROBOT, chassis: 'tapered' }))).toBeLessThan(
      nose(bodyOutline(BASE_ROBOT)),
    );
    expect(tapered.pivotRadius).toBeLessThanOrEqual(plate.pivotRadius);
    const front = bodyExtents({ ...BASE_ROBOT, payloadMount: 'front' });
    expect(front.front - plate.front).toBeCloseTo(0.12, 12);
    expect(
      convexHull([
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ]),
    ).toHaveLength(3);
  });
});

describe('validation', () => {
  const errors = (c: Partial<RobotConfig>) =>
    blocking(validateRobot({ ...BASE_ROBOT, ...c })).map((i) => i.part);
  it('accepts the starter designs', () => {
    for (const m of MISSIONS) {
      expect(blocking(validateRobot(m.defaultRobot))).toEqual([]);
      expect(validateProgram(m.defaultProgram, m.defaultRobot)).toEqual([]);
      expect(validateMission(m, m.defaultRobot)).toEqual([]);
    }
  });
  it('rejects designs that cannot work, and the simulator refuses them too', () => {
    expect(errors({ batteryFitted: false })).toEqual(['battery']);
    expect(errors({ motor: 'speed', battery: 'large' })).toEqual(['battery']);
    expect(errors({ chassisWidth: 0.4 })).toEqual(['drivetrain']);
    expect(errors({ chassis: 'round', payloadMount: 'front' })).toEqual(['payload']);
    expect(() => runMission(open, { ...BASE_ROBOT, batteryFitted: false }, [])).toThrow(/battery/);
  });
  it('points at program blocks that cannot do anything', () => {
    const check = (sector: Sector, within: number | null = null): Program => [
      { id: 'i', kind: 'ifObstacle', sector, within, then: forward(1), else: [] },
    ];
    const ids = (p: Program, c = BASE_ROBOT) =>
      validateProgram(p, c).flatMap((i) => i.blockId ?? []);
    expect(ids(check('left'))).toEqual(['i']);
    expect(ids(check('left'), { ...BASE_ROBOT, sensor: 'scanner' })).toEqual([]);
    expect(ids(check('any', 1.5))).toEqual(['i']);
    expect(ids(check('any'), { ...BASE_ROBOT, sensorFitted: false })).toEqual(['i']);
    const after: Program = [
      { id: 'r', kind: 'repeat', count: null, body: forward(1) },
      { id: 'never', kind: 'stop' },
    ];
    expect(ids(after)).toEqual(['never']);
  });
});

describe('program semantics', () => {
  it('directional checks see only their own sector', () => {
    const m: Mission = {
      ...open,
      obstacles: [box('b', 'Left block', 'slab', [0, 0.7], [0.4, 0.4], 0.5)],
    };
    const c: RobotConfig = { ...BASE_ROBOT, sensor: 'scanner', sensorRange: 1.5, sensorX: 0 };
    const result = (sector: Sector, within: number | null = null) => {
      const e = runMission(m, c, [
        { id: 'i', kind: 'ifObstacle', sector, within, then: [], else: [] },
      ]).events.find((x) => x.type === 'condition');
      return e?.type === 'condition' && e.result;
    };
    expect(result('left')).toBe(true);
    expect(result('ahead')).toBe(false);
    expect(result('right')).toBe(false);
    expect(result('any')).toBe(true);
    expect(result('left', 0.3)).toBe(false);
    expect(result('left', 0.6)).toBe(true);
  });

  it('an endless loop runs until the mission ends', () => {
    const rec = runMission(open, BASE_ROBOT, [
      { id: 'r', kind: 'repeat', count: null, body: forward(0.5) },
    ]);
    expect(rec.outcome).toBe('timeout');
    expect(rec.frames.at(-1)!.t).toBeCloseTo(open.timeLimit, 1);
  });

  it('an endless loop that waits for a condition keeps checking and does not hang', () => {
    const rec = runMission({ ...open, timeLimit: 2 }, BASE_ROBOT, [
      {
        id: 'r',
        kind: 'repeat',
        count: null,
        body: [{ id: 'i', kind: 'ifObstacle', sector: 'any', within: null, then: [], else: [] }],
      },
    ]);
    expect(rec.outcome).toBe('timeout');
    expect(rec.events.filter((e) => e.type === 'condition').length).toBeGreaterThan(100);
  });

  it('another controller can drive the rover through the same interface', () => {
    const spin = (): Controller => ({
      activeBlockId: null,
      finished: false,
      tick: () => ({ l: -0.2, r: 0.2 }),
    });
    const s = new Simulation(open, BASE_ROBOT, [], spin);
    while (s.time < 3) s.step();
    const f = s.recording.frames.at(-1)!;
    expect(Math.abs(f.x)).toBeLessThan(1e-9);
    expect(f.th).toBeGreaterThan(1);
  });
});

describe('forensics for the newer features', () => {
  it('names both obstacles when a sidestep runs into something else', () => {
    const m = getMission('blocked');
    const [d] = diagnose(runMission(m, m.defaultRobot, m.defaultProgram));
    expect(d!.code).toBe('BYPASS_TOO_SHORT');
    expect(d!.rootCause).toMatch(/North wall instead/);
    expect(d!.corrective).toMatch(/other way/);
  });
  it('blames the distance limit in the program, not the sensor', () => {
    const m = getMission('corridor');
    const program = structuredClone(m.defaultProgram);
    const loop = program[0]!;
    if (loop.kind !== 'repeat' || loop.body[0]?.kind !== 'ifObstacle') throw new Error('fixture');
    loop.body[0].within = 0.25;
    const [d] = diagnose(runMission(m, { ...m.defaultRobot, sensorRange: 0.9 }, program));
    expect(d!.code).toBe('LATE_DETECTION');
    expect(d!.corrective).toMatch(/ignores anything beyond 0\.25 m/);
    expect(d!.patch).toBeUndefined();
  });
});

describe('sweeps', () => {
  const m = getMission('corridor');
  const values = [0.2, 0.3, 0.6, 0.9, 1.4];
  const points = values.map((v) =>
    sweepPoint(m, m.defaultRobot, m.defaultProgram, 'sensorRange', v),
  );

  it('every point equals a separately executed simulation', () => {
    for (const p of points) {
      const rec = runMission(m, { ...m.defaultRobot, sensorRange: p.value }, m.defaultProgram);
      expect(p.metrics).toEqual(computeMetrics(rec));
    }
  });
  it('summarises only what was tested', () => {
    const s = summarise(points);
    expect(s.tested).toBe(5);
    expect(s.windows).toEqual([{ from: 0.6, to: 0.9 }]);
    expect(s.passed).toContain(s.fastest);
    expect(summarise(points.slice(0, 2))).toMatchObject({ windows: [], fastest: null });
  });
  it('reports values that cannot be built instead of running them', () => {
    const p = sweepPoint(m, m.defaultRobot, m.defaultProgram, 'chassisWidth', 0.4);
    expect(p.metrics).toBeNull();
    expect(p.finding).toMatch(/overlap/);
  });
  it('spaces values evenly', () => {
    expect(sweepValues(0.1, 0.5, 5)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(sweepValues(1, 1, 5)).toEqual([1]);
  });
});

describe('arena editing', () => {
  const m = getMission('corridor');
  it('copies a built-in mission instead of changing it', () => {
    const before = structuredClone(m);
    const next = moveItem(m, 'slab-a', { x: 4.012, y: 2.48 });
    expect(isBuiltIn(next)).toBe(false);
    expect(next.obstacles.find((o) => o.id === 'slab-a')!.center).toEqual({ x: 4, y: 2.5 });
    expect(m).toEqual(before);
    expect(moveItem(next, 'slab-a', { x: 4, y: 3 }).id).toBe(next.id);
  });
  it('edits change the collision geometry used by the simulator', () => {
    const cleared = removeObstacle(removeObstacle(m, 'slab-a'), 'slab-b');
    const straight = moveItem(cleared, 'target', { x: 7, y: 1.6 });
    expect(runMission(straight, m.defaultRobot, forward(6.3)).outcome).toBe('success');
    const { mission: blocked, id } = addObstacle(straight, 'crate');
    const placed = moveItem(blocked, id, { x: 4, y: 1.6 });
    const hit = runMission(placed, m.defaultRobot, forward(6.3)).events.find(
      (e) => e.type === 'collision',
    );
    expect(hit).toMatchObject({ obstacleId: id });
    const low = updateObstacle(placed, id, { size: { x: 0.2, y: 0.2 }, center: { x: 4, y: 3 } });
    expect(runMission(low, m.defaultRobot, forward(6.3)).outcome).toBe('success');
  });
  it('keeps everything inside when the arena shrinks', () => {
    const small = resizeArena(m, { width: 4, depth: 3 });
    for (const o of small.obstacles.filter((x) => x.style !== 'wall')) {
      expect(o.center.x).toBeLessThanOrEqual(3.8);
      expect(o.center.y).toBeLessThanOrEqual(2.8);
    }
    expect(small.obstacles.filter((o) => o.style === 'wall')).toHaveLength(4);
    expect(validateMission(blankArena(m), BASE_ROBOT)).toEqual([]);
  });
  it('flags an arena whose start is blocked', () => {
    const bad = moveItem(m, 'crate-1', { x: m.start.x, y: m.start.y });
    expect(validateMission(bad, BASE_ROBOT)[0]!.message).toMatch(/overlaps the start/);
  });
});

describe('performance', () => {
  it('simulates much faster than real time', () => {
    const m = getMission('corridor');
    const t = performance.now();
    const rec = runMission(m, { ...m.defaultRobot, sensorRange: 0.75 }, m.defaultProgram);
    const wall = (performance.now() - t) / 1000;
    expect(rec.frames.at(-1)!.t / wall).toBeGreaterThan(20);
    expect(rec.frames.at(-1)!.tick * DT).toBeCloseTo(rec.frames.at(-1)!.t, 6);
  });
});
