import { beforeEach, describe, expect, it, vi } from 'vitest';
import { moveItem } from '../src/sim/arena';
import { diagnose } from '../src/sim/diagnostics';
import { BASE_ROBOT, getMission } from '../src/sim/missions';
import { runMission } from '../src/sim/simulation';
import { parseMission, parseProgram, parseRobot } from '../src/state/parse';
import {
  exportProject,
  importProject,
  recordingToCsv,
  runsToCsv,
  summariseRun,
  type Project,
} from '../src/state/project';

const corridor = getMission('corridor');

function project(): Project {
  const mission = moveItem(corridor, 'crate-1', { x: 1.5, y: 4.4 });
  const rec = runMission(mission, corridor.defaultRobot, corridor.defaultProgram);
  const run = summariseRun(rec, diagnose(rec), {
    n: 1,
    prediction: { outcome: 'contact', reason: 'too fast', time: 5, distance: null },
    reflection: '=1+1, "quoted"',
  });
  return {
    id: 'p',
    name: 'Test rig',
    mission,
    robot: corridor.defaultRobot,
    program: corridor.defaultProgram,
    runs: [run],
  };
}

describe('project files', () => {
  it('round-trips and reproduces the exact same results', () => {
    const p = project();
    const { project: q, differing } = importProject(JSON.parse(exportProject(p)));
    expect(differing).toBe(0);
    expect(q).toMatchObject({ name: p.name, robot: p.robot, program: p.program });
    expect(q.runs[0]!.hash).toBe(p.runs[0]!.hash);
    expect(q.runs[0]!.metrics).toEqual(p.runs[0]!.metrics);
    expect(q.runs[0]!.reflection).toBe(p.runs[0]!.reflection);
  });

  it('recomputes results instead of trusting the file', () => {
    const data = JSON.parse(exportProject(project()));
    data.runs[0].metrics = { outcome: 'success', time: 1 };
    data.runs[0].hash = 'forged';
    const { project: q, differing } = importProject(data);
    expect(q.runs[0]!.metrics.outcome).toBe('aborted');
    expect(differing).toBe(1);
  });

  it.each([
    ['not a project', {}],
    ['null', null],
    ['unknown block', { program: [{ kind: 'exec', code: 'alert(1)' }] }],
    ['non-numeric size', { robot: { ...BASE_ROBOT, wheelDiameter: 'big' } }],
    ['unknown part', { robot: { ...BASE_ROBOT, motor: 'warp' } }],
    ['too many runs', { runs: Array(500).fill({}) }],
  ])('rejects %s', (_, change) => {
    const base = JSON.parse(exportProject(project()));
    const data = change && Object.keys(change).length > 0 ? { ...base, ...change } : change;
    expect(() => importProject(data)).toThrow();
  });

  it('clamps values and drops unknown fields', () => {
    const r = parseRobot({ ...BASE_ROBOT, wheelDiameter: 99, extra: 1 });
    expect(r.wheelDiameter).toBe(0.2);
    expect(r).not.toHaveProperty('extra');
    let deep: unknown = [];
    for (let i = 0; i < 20; i++) deep = [{ kind: 'repeat', count: 2, body: deep }];
    expect(() => parseProgram(deep)).toThrow(/nested/);
    const twice = parseProgram([
      { id: 'a', kind: 'stop' },
      { id: 'a', kind: 'stop' },
    ]);
    expect(twice[0]!.id).not.toBe(twice[1]!.id);
    expect(parseMission({ id: 'corridor', name: 'changed' })).toBe(corridor);
  });

  it('writes CSV that spreadsheets cannot misread as formulas', () => {
    const p = project();
    const [head, row] = runsToCsv(p.runs).split('\r\n');
    expect(head!.startsWith('run,mission,outcome')).toBe(true);
    expect(row).toContain(`"'=1+1, ""quoted"""`);
    const rec = runMission(corridor, corridor.defaultRobot, corridor.defaultProgram);
    const lines = recordingToCsv(rec).split('\r\n');
    expect(lines).toHaveLength(rec.frames.length + 1);
    expect(new Set(lines.map((l) => l.split(',').length)).size).toBe(1);
  });
});

describe('workspace', () => {
  const data = new Map<string, string>();
  beforeEach(() => {
    data.clear();
    vi.resetModules();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    });
  });
  const lab = async () => (await import('../src/state/store')).useLab;
  const finish = (s: Awaited<ReturnType<typeof lab>>) => {
    s.getState().run();
    while (s.getState().status === 'running') s.getState().advance(5);
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));

  it('undoes and redoes, and merges one slider drag into one step', async () => {
    const s = await lab();
    const before = s.getState().robot;
    for (const v of [0.13, 0.14, 0.15]) s.getState().patchRobot({ wheelDiameter: v });
    s.getState().setProgram([]);
    expect(s.getState().past).toHaveLength(2);
    s.getState().undo();
    expect(s.getState().program).not.toEqual([]);
    expect(s.getState().robot.wheelDiameter).toBe(0.15);
    s.getState().undo();
    expect(s.getState().robot).toEqual(before);
    s.getState().redo();
    expect(s.getState().robot.wheelDiameter).toBe(0.15);
    s.getState().patchRobot({ leftRpm: 50 });
    expect(s.getState().future).toEqual([]);
  });

  it('records a run, applies its correction and succeeds', async () => {
    const s = await lab();
    finish(s);
    const first = s.getState().runs[0]!;
    expect(first.metrics.outcome).toBe('aborted');
    s.getState().applyCorrection(s.getState().diagnoses[0]!.patch!);
    finish(s);
    expect(s.getState().runs[1]!.metrics.outcome).toBe('success');
    expect(s.getState().baselineId).toBe(first.id);
  });

  it('refuses to run an incompatible design', async () => {
    const s = await lab();
    s.getState().patchRobot({ batteryFitted: false });
    s.getState().run();
    expect(s.getState().status).toBe('idle');
    expect(s.getState().notice).toMatchObject({ tone: 'bad' });
  });

  it('keeps projects apart and restores them after reopening', async () => {
    const s = await lab();
    finish(s);
    const firstId = s.getState().projectId;
    s.getState().createProject('Second');
    expect(s.getState().runs).toEqual([]);
    s.getState().patchRobot({ leftRpm: 42 });
    s.getState().saveToLibrary('robots', 'Slow one');
    await settle();

    vi.resetModules();
    const t = await lab();
    expect(t.getState().projects.map((p) => p.name)).toEqual(['My first rover', 'Second']);
    expect(t.getState().robot.leftRpm).toBe(42);
    t.getState().openProject(firstId);
    expect(t.getState().runs).toHaveLength(1);
    expect(t.getState().robot.leftRpm).toBe(110);
    t.getState().loadFromLibrary('robots', 0);
    expect(t.getState().robot.leftRpm).toBe(42);
    t.getState().deleteProject(firstId);
    expect(t.getState().projects).toHaveLength(1);
  });

  it('brings over work saved by the previous release', async () => {
    const old = Object.fromEntries(
      Object.entries(corridor.defaultRobot).filter(
        ([k]) => !['chassis', 'motor', 'sensor', 'battery', 'batteryFitted'].includes(k),
      ),
    );
    const program = [{ id: 'f', kind: 'forward', distance: 1 }];
    data.set(
      'robotforge.workspace.v2',
      JSON.stringify({
        missionId: 'debris',
        robot: old,
        program,
        runs: [{ n: 3, missionId: 'corridor', robot: old, program, hash: 'x', prediction: null }],
      }),
    );
    const s = (await lab()).getState();
    expect(s.mission.id).toBe('debris');
    expect(s.program).toEqual(program);
    expect(s.runs[0]).toMatchObject({ n: 3, code: 'PROGRAM_ENDS_SHORT' });
  });

  it('starts fresh but keeps the raw data when the saved workspace is damaged', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    data.set('robotforge.workspace.v3', '{broken');
    const s = await lab();
    expect(s.getState().notice).toMatchObject({ tone: 'bad' });
    expect(data.get('robotforge.workspace.v3.unreadable')).toBe('{broken');
  });

  it('reports a bad import and leaves the project alone', async () => {
    const s = await lab();
    const id = s.getState().projectId;
    s.getState().importFile('nonsense');
    expect(s.getState().notice!.text).toMatch(/not valid JSON/);
    expect(s.getState().projectId).toBe(id);
  });
});
