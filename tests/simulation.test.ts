import { describe, expect, it } from 'vitest';
import { raycast, boxPoly, polysOverlap, deg } from '../src/sim/geometry';
import { derive, integrate, wheelSpeed } from '../src/sim/kinematics';
import { BASE_ROBOT, MISSIONS, box, getMission } from '../src/sim/missions';
import { computeMetrics, traceHash } from '../src/sim/metrics';
import { DT, Simulation, runMission } from '../src/sim/simulation';
import { diagnose } from '../src/sim/diagnostics';
import type { Mission, Program, RobotConfig } from '../src/sim/types';

const open: Mission = {
  ...getMission('alignment'),
  start: { x: 0, y: 0, th: 0 },
  target: { x: 50, y: 50, radius: 0.1 },
  obstacles: [],
};
const robot: RobotConfig = { ...BASE_ROBOT, leftRpm: 60, rightRpm: 60 };
const forward = (distance: number): Program => [{ id: 'f', kind: 'forward', distance }];
const end = (r: RobotConfig, p: Program, m = open) => runMission(m, r, p).frames.at(-1)!;
const events = (rec: ReturnType<typeof runMission>, type: string) =>
  rec.events.filter((e) => e.type === type);

describe('kinematics', () => {
  it('converts wheel rotation to ground speed', () => {
    expect(wheelSpeed(60, 0.1)).toBeCloseTo(Math.PI * 0.1, 10);
  });

  it('integrates arcs exactly regardless of timestep', () => {
    const once = integrate({ x: 0, y: 0, th: 0 }, 0.3, 0.5, 0.4, 2);
    let p = { x: 0, y: 0, th: 0 };
    for (let i = 0; i < 200; i++) p = integrate(p, 0.3, 0.5, 0.4, 0.01);
    expect(p.x).toBeCloseTo(once.x, 9);
    expect(p.y).toBeCloseTo(once.y, 9);
    expect(once.th).toBeCloseTo(1, 12);
  });

  it('needs more stopping distance with more payload or speed', () => {
    expect(derive({ ...robot, payloadMass: 8 }).braking).toBeGreaterThan(derive(robot).braking);
    const fast = derive({ ...robot, leftRpm: 120, rightRpm: 120 });
    expect(fast.braking / derive(robot).braking).toBeCloseTo(4, 6);
  });
});

describe('geometry', () => {
  const box = boxPoly({ x: 2, y: 0 }, { x: 1, y: 1 });
  it('raycasts to the nearest face and misses cleanly', () => {
    expect(raycast({ x: 0, y: 0 }, 0, box)).toBeCloseTo(1.5, 12);
    expect(raycast({ x: 0, y: 0 }, Math.PI, box)).toBeNull();
  });
  it('separates and overlaps convex polygons', () => {
    expect(polysOverlap(box, boxPoly({ x: 2.9, y: 0 }, { x: 1, y: 1 }))).toBe(true);
    expect(polysOverlap(box, boxPoly({ x: 3.1, y: 0 }, { x: 1, y: 1 }))).toBe(false);
    expect(polysOverlap(box, boxPoly({ x: 2.95, y: 0.95 }, { x: 1, y: 1 }, Math.PI / 4))).toBe(
      false,
    );
  });
});

describe('acceptance A–D: configuration and program drive motion', () => {
  it('A: wheel size changes calculated movement', () => {
    // A larger wheel is faster once settled, but the same motor accelerates it more slowly.
    const settled = (wheelDiameter: number) => {
      const s = new Simulation(open, { ...robot, wheelDiameter }, forward(20));
      while (s.time < 8) s.step();
      return s.recording.frames.at(-1)!;
    };
    const [large, small] = [settled(0.18), settled(0.1)];
    expect(large.vl / small.vl).toBeCloseTo(1.8, 6);
    expect(large.x).toBeGreaterThan(small.x * 1.4);
    expect(derive({ ...robot, wheelDiameter: 0.18 }).accel).toBeLessThan(
      derive({ ...robot, wheelDiameter: 0.1 }).accel,
    );
  });

  it('B: a left/right speed difference bends the trajectory the right way', () => {
    expect(Math.abs(end(robot, forward(3)).y)).toBeLessThan(1e-9);
    expect(end({ ...robot, rightRpm: 66 }, forward(3)).y).toBeGreaterThan(0.1);
    expect(end({ ...robot, leftRpm: 66 }, forward(3)).y).toBeLessThan(-0.1);
  });

  it('C: sensor range changes when an obstacle is detected', () => {
    const m = getMission('corridor');
    const firstSlab = (sensorRange: number) =>
      runMission(m, { ...m.defaultRobot, sensorRange }, m.defaultProgram).events.find(
        (e) => e.type === 'detected' && e.obstacleId === 'slab-a',
      )!.t;
    expect(firstSlab(1.0)).toBeLessThan(firstSlab(0.5));
  });

  it('D: drives and turns land on their commanded values', () => {
    const program: Program = [
      { id: 'a', kind: 'forward', distance: 1 },
      { id: 'b', kind: 'turn', angleDeg: 90 },
      { id: 'c', kind: 'forward', distance: 0.5 },
      { id: 'd', kind: 'turn', angleDeg: -45 },
      { id: 'e', kind: 'reverse', distance: 0.2 },
    ];
    const f = end(robot, program);
    expect(deg(f.th)).toBeCloseTo(45, 0);
    expect(f.x).toBeCloseTo(1 - 0.2 * Math.SQRT1_2, 2);
    expect(f.y).toBeCloseTo(0.5 - 0.2 * Math.SQRT1_2, 2);
    const order = runMission(open, robot, program).events.flatMap((e) =>
      e.type === 'instruction' ? [e.blockId] : [],
    );
    expect(order).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('D: repeat, wait, stop and both IF branches execute', () => {
    const f = end(robot, [{ id: 'r', kind: 'repeat', count: 4, body: forward(0.25) }]);
    expect(f.x).toBeCloseTo(1, 2);
    expect(end(robot, [{ id: 'w', kind: 'wait', seconds: 1.5 }]).t).toBeCloseTo(1.5 + DT, 5);

    const branch: Program = [
      {
        id: 'i',
        kind: 'ifObstacle',
        sector: 'any',
        within: null,
        then: [{ id: 's', kind: 'stop' }],
        else: forward(0.5),
      },
    ];
    expect(end(robot, branch).x).toBeCloseTo(0.5, 2);
    const blocked: Mission = {
      ...open,
      obstacles: [
        {
          ...box('b', 'Block', 'slab', [1, 0], [0.4, 1], 0.5),
        },
      ],
    };
    expect(end(robot, branch, blocked).x).toBe(0);
  });

  it('D: degenerate programs terminate', () => {
    const nest = (n: number): Program =>
      n === 0 ? [] : [{ id: `r${n}`, kind: 'repeat', count: 99, body: nest(n - 1) }];
    expect(runMission(open, robot, []).outcome).toBe('short');
    expect(runMission(open, robot, nest(6)).outcome).not.toBeNull();
  });
});

describe('acceptance E–I: failure, forensics, correction, reproducibility', () => {
  const m = getMission('corridor');
  const failing = runMission(m, m.defaultRobot, m.defaultProgram);

  it('E: the default corridor design hits Slab A, every time', () => {
    const hits = events(failing, 'collision');
    expect(hits[0]).toMatchObject({ obstacleId: 'slab-a' });
    expect(events(runMission(m, m.defaultRobot, m.defaultProgram), 'collision')).toEqual(hits);
  });

  it('E: the body never penetrates an obstacle', () => {
    expect(failing.outcome).toBe('aborted');
    expect(Math.max(...failing.frames.map((f) => f.x))).toBeLessThan(3.2 - 0.225 - 0.21 + 1e-9);
  });

  it('F: the recorder captures sensor and motor state at impact', () => {
    const hit = events(failing, 'collision')[0]!;
    const f = failing.frames[hit.frame]!;
    expect(f.t).toBe(hit.t);
    expect(hit).toMatchObject({ bearingDeg: expect.closeTo(0, 6) });
    expect(f.contactId).toBe('slab-a');
    expect(f.nearest.id).toBe('slab-a');
    expect(f.vl).toBeGreaterThan(0);
    expect(f.blockId).toBe('halt');
  });

  it('G: evidence points at the recorded samples behind the diagnosis', () => {
    const [d] = diagnose(failing);
    expect(d!.code).toBe('LATE_DETECTION');
    const hit = events(failing, 'collision')[0]!;
    expect(d!.evidence.find((e) => e.label === 'Impact')!.t).toBe(hit.t);
    const reacted = d!.evidence.find((e) => e.label === 'Program reacted')!;
    expect(
      failing.events.some((e) => e.type === 'condition' && e.result && e.t === reacted.t),
    ).toBe(true);
  });

  it.each(MISSIONS.filter((x) => x.id !== 'blocked').map((x) => [x.id, x] as const))(
    'G/H: %s fails by design and its recommended correction succeeds',
    (id, mission) => {
      const before = runMission(mission, mission.defaultRobot, mission.defaultProgram);
      expect(before.outcome).not.toBe('success');
      const [d] = diagnose(before);
      expect(d!.code).toBe(
        { corridor: 'LATE_DETECTION', debris: 'SENSOR_OVERSHOOTS', alignment: 'HEADING_DRIFT' }[id],
      );
      const after = runMission(
        mission,
        { ...mission.defaultRobot, ...d!.patch },
        mission.defaultProgram,
      );
      expect(after.outcome).toBe('success');
      expect(computeMetrics(after).collisions).toBe(0);
      expect(diagnose(after)[0]!.code).toBe('CLEAN_RUN');
    },
  );

  it('H: slowing down also fixes the corridor', () => {
    const slow = { ...m.defaultRobot, leftRpm: 45, rightRpm: 45 };
    expect(runMission(m, slow, m.defaultProgram).outcome).toBe('success');
  });

  it('I: identical inputs give an identical trace; different inputs do not', () => {
    expect(traceHash(runMission(m, m.defaultRobot, m.defaultProgram))).toBe(traceHash(failing));
    const other = runMission(m, { ...m.defaultRobot, sensorRange: 0.31 }, m.defaultProgram);
    expect(traceHash(other)).not.toBe(traceHash(failing));
  });
});

describe('diagnostic discrimination', () => {
  const m = getMission('corridor');

  it('blames the missing check when the program is open-loop', () => {
    const [d] = diagnose(runMission(m, m.defaultRobot, forward(6)));
    expect(d!.code).toBe('NOT_POLLED');
  });

  it('blames field of view when reversing into a wall', () => {
    const [d] = diagnose(runMission(m, robot, [{ id: 'r', kind: 'reverse', distance: 2 }]));
    expect(d!.code).toBe('BLIND_SPOT');
  });

  it('blames the manoeuvre when the sidestep is too short', () => {
    const program = structuredClone(m.defaultProgram);
    const loop = program[0]!;
    if (loop.kind !== 'repeat' || loop.body[0]?.kind !== 'ifObstacle') throw new Error('fixture');
    loop.body[0].then = [
      { id: 'h', kind: 'stop' },
      { id: 'l', kind: 'turn', angleDeg: 30 },
      { id: 's', kind: 'forward', distance: 2 },
    ];
    const [d] = diagnose(runMission(m, { ...m.defaultRobot, sensorRange: 0.9 }, program));
    expect(d!.code).toBe('BYPASS_TOO_SHORT');
  });

  it.each([1.1, 1.4, 1.9])('explains why a %s m range also fails the corridor', (sensorRange) => {
    const rec = runMission(m, { ...m.defaultRobot, sensorRange }, m.defaultProgram);
    const [d] = diagnose(rec);
    expect(d!.code).toBe('OFF_PATH_TRIGGER');
    expect(runMission(m, { ...rec.robot, ...d!.patch }, m.defaultProgram).outcome).toBe('success');
  });

  it('reports a program that simply ends early', () => {
    expect(diagnose(runMission(m, robot, forward(0.5)))[0]!.code).toBe('PROGRAM_ENDS_SHORT');
  });
});

describe('forensic claims against the simulated motion', () => {
  const m = getMission('corridor');

  it('the rover really decelerates over v²/2a', () => {
    const r: RobotConfig = { ...m.defaultRobot, sensorRange: 0.9 };
    const rec = runMission(m, r, m.defaultProgram);
    const at = events(rec, 'condition').find((e) => e.type === 'condition' && e.result)!;
    const from = rec.frames[at.frame]!;
    // The pivot can start between two recorded frames, so rest means no forward speed.
    const rest = rec.frames.slice(at.frame).find((f) => Math.abs(f.vl + f.vr) < 1e-9)!;
    const { braking, brake, accel } = derive(r);
    expect(rest.travelled - from.travelled).toBeGreaterThan(braking * 0.96);
    expect(rest.travelled - from.travelled).toBeLessThan(braking * 1.01);
    expect((from.vl - rest.vl) / (rest.t - from.t)).toBeCloseTo(brake, 1);
    for (let i = 1; i < rec.frames.length; i++) {
      const [a, b] = [rec.frames[i - 1]!, rec.frames[i]!];
      // Speeding up is bounded by the motor, slowing down (in either direction) by the brake.
      const change = (Math.abs(b.vl) - Math.abs(a.vl)) / (b.t - a.t);
      if (a.contactId || b.contactId) continue;
      expect(change).toBeLessThanOrEqual(accel + 1e-6);
      expect(change).toBeGreaterThanOrEqual(-brake - 1e-6);
    }
  });

  it('collision time is the first tick on which the body can no longer advance', () => {
    const rec = runMission(m, m.defaultRobot, m.defaultProgram);
    const hit = events(rec, 'collision')[0]!;
    const [before, at, after] = [-1, 0, 1].map((k) => rec.frames[hit.frame + k]!);
    expect(at!.travelled).toBeGreaterThan(before!.travelled - 1e-12);
    expect(after!.travelled).toBe(at!.travelled);
    const front = at!.x + r0(m.defaultRobot);
    expect(3.2 - 0.225 - front).toBeGreaterThanOrEqual(0);
    expect(3.2 - 0.225 - front).toBeLessThan(0.01);
  });

  it('does not blame a motor mismatch for an obstacle dead ahead', () => {
    const robot = { ...m.defaultRobot, leftRpm: 110, rightRpm: 104 };
    const [d] = diagnose(runMission(m, robot, forward(6)));
    expect(d!.code).toBe('NOT_POLLED');
  });
});

const r0 = (c: RobotConfig) => c.chassisLength / 2;
