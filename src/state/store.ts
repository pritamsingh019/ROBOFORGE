import { create } from 'zustand';
import { moveItem } from '../sim/arena';
import { clamp } from '../sim/geometry';
import { diagnose, type Diagnosis } from '../sim/diagnostics';
import { traceHash } from '../sim/metrics';
import type { Part } from '../sim/params';
import { sensorSpec } from '../sim/registry';
import { DT, Simulation, runMission } from '../sim/simulation';
import type { Mission, Program, Recording, RobotConfig, Vec2 } from '../sim/types';
import { blocking, validateAll } from '../sim/validation';
import {
  LIBRARY_LIMIT,
  loadWorkspace,
  newProject,
  saveWorkspace,
  type Library,
  type Named,
} from './persistence';
import {
  MAX_RUNS,
  importProject,
  summariseRun,
  type Draft,
  type Prediction,
  type Project,
  type Run,
} from './project';

export type { Part } from '../sim/params';
export type { Prediction, PredictedOutcome, Project, Run } from './project';

export const STAGES = [
  'design',
  'construct',
  'program',
  'predict',
  'simulate',
  'investigate',
  'optimize',
] as const;
export type Stage = (typeof STAGES)[number];
export type CameraMode = 'rover' | 'orbit' | 'chase' | 'top';
type Status = 'idle' | 'running' | 'paused' | 'finished';

export interface Notice {
  text: string;
  tone: 'info' | 'bad';
}

interface State extends Draft {
  projects: Project[];
  projectId: string;
  library: Library;
  passedChecks: string[];
  runs: Run[];

  past: Draft[];
  future: Draft[];

  stage: Stage;
  prediction: Prediction | null;
  part: Part;
  camera: CameraMode;
  exploded: boolean;
  /** Arena editing: obstacle id, 'start' or 'target'. */
  arenaEditing: boolean;
  selected: string | null;
  notice: Notice | null;

  status: Status;
  recording: Recording | null;
  /** Run shown in the viewport; null while it is still executing. */
  activeRunId: string | null;
  diagnoses: Diagnosis[];
  /** Playback position on the mission clock, s. */
  cursor: number;
  replaying: boolean;
  speed: number;
  /** Second run for side-by-side comparison and the ghost trail. */
  baselineId: string | null;
  baseline: Recording | null;
  /** Fingerprint from the latest repeatability check. */
  verified: { id: string; hash: string } | null;

  createProject(name: string): void;
  openProject(id: string): void;
  renameProject(name: string): void;
  duplicateProject(): void;
  deleteProject(id: string): void;
  importFile(text: string): void;

  setStage(stage: Stage): void;
  loadMission(mission: Mission): void;
  resetMission(): void;
  setArena(mission: Mission, tag?: string): void;
  moveArenaItem(id: string, to: Vec2): void;
  setArenaEditing(on: boolean): void;
  select(id: string | null): void;
  patchRobot(patch: Partial<RobotConfig>): void;
  setProgram(program: Program): void;
  undo(): void;
  redo(): void;
  saveToLibrary(kind: keyof Library, name: string): void;
  loadFromLibrary(kind: keyof Library, index: number): void;
  removeFromLibrary(kind: keyof Library, index: number): void;

  setPrediction(p: Prediction | null): void;
  setPart(part: Part): void;
  setCamera(mode: CameraMode): void;
  setExploded(exploded: boolean): void;
  setSpeed(speed: number): void;
  notify(text: string, tone?: Notice['tone']): void;
  dismissNotice(): void;
  passCheck(id: string): void;

  run(): void;
  togglePause(): void;
  abort(): void;
  stepOnce(): void;
  toggleReplay(): void;
  seek(t: number): void;
  openRun(id: string, stage?: Stage): void;
  setBaseline(id: string | null): void;
  adoptRun(id: string): void;
  /** Starts a new draft from the reviewed run with one correction applied. */
  applyCorrection(patch: Partial<RobotConfig>, stage?: Stage): void;
  /** Loads the starting conditions of a guided experiment. */
  setUp(draft: Partial<Draft>, stage: Stage): void;
  reflect(id: string, text: string): void;
  verifyRun(id: string): void;
  clearRuns(): void;
  advance(seconds: number): void;
}

const IDLE = {
  status: 'idle' as Status,
  recording: null,
  activeRunId: null,
  diagnoses: [],
  cursor: 0,
  replaying: false,
  baselineId: null,
  baseline: null,
};

const MAX_UNDO = 100;
/** Edits of the same control within this time undo together, ms. */
const COALESCE_MS = 900;

/** The live simulation is mutable and advances outside React state. */
let sim: Simulation | null = null;
/** Display time owed to the simulation but smaller than one tick. */
let owed = 0;
let lastEdit = { tag: '', at: 0 };

export function isReviewStage(stage: Stage): boolean {
  return stage === 'simulate' || stage === 'investigate' || stage === 'optimize';
}

const { workspace, problem } = loadWorkspace();
const opened = workspace.projects.find((p) => p.id === workspace.activeId)!;

const draftOf = ({ mission, robot, program }: Draft): Draft => ({ mission, robot, program });

/** Keeps dependent values physically possible after an edit. */
function settle(robot: RobotConfig): RobotConfig {
  const [l, w] = [robot.chassisLength / 2, robot.chassisWidth / 2];
  return {
    ...robot,
    sensorX: clamp(robot.sensorX, -l, l),
    sensorY: clamp(robot.sensorY, -w, w),
    sensorRange: Math.min(robot.sensorRange, sensorSpec(robot.sensor).maxRange),
  };
}

export const useLab = create<State>()((set, get) => {
  /** Applies an undoable edit of the draft. */
  const edit = (change: Partial<Draft>, tag = '') => {
    const s = get();
    const now = Date.now();
    const joins =
      tag !== '' && tag === lastEdit.tag && now - lastEdit.at < COALESCE_MS && s.past.length > 0;
    lastEdit = { tag, at: now };
    set({
      ...change,
      future: [],
      ...(!joins && { past: [...s.past, draftOf(s)].slice(-MAX_UNDO) }),
    });
  };

  const travel = (from: 'past' | 'future', to: 'past' | 'future') => {
    const s = get();
    const draft = s[from].at(-1);
    if (!draft) return;
    lastEdit = { tag: '', at: 0 };
    const changes = { [from]: s[from].slice(0, -1), [to]: [...s[to], draftOf(s)] };
    set({ ...draft, ...changes, selected: null });
  };

  const show = (project: Project, projects: Project[]) => {
    sim = null;
    set({
      ...IDLE,
      ...draftOf(project),
      projects,
      projectId: project.id,
      runs: project.runs,
      past: [],
      future: [],
      prediction: null,
      selected: null,
      arenaEditing: false,
      stage: 'design',
      camera: 'rover',
    });
  };

  const finish = (recording: Recording) => {
    const s = get();
    const diagnoses = diagnose(recording);
    const run = summariseRun(recording, diagnoses, {
      n: Math.max(0, ...s.runs.map((r) => r.n)) + 1,
      prediction: s.prediction,
      reflection: '',
    });
    const previous = s.runs.findLast((r) => r.mission.id === run.mission.id) ?? null;
    set({
      status: 'finished',
      runs: [...s.runs, run].slice(-MAX_RUNS),
      activeRunId: run.id,
      diagnoses,
      cursor: recording.frames.at(-1)!.t,
      prediction: null,
    });
    get().setBaseline(previous?.id ?? null);
  };

  return {
    ...draftOf(opened),
    projects: workspace.projects,
    projectId: opened.id,
    library: workspace.library,
    passedChecks: workspace.passedChecks,
    runs: opened.runs,
    past: [],
    future: [],
    stage: 'design',
    prediction: null,
    part: 'chassis',
    camera: 'rover',
    exploded: false,
    arenaEditing: false,
    selected: null,
    notice: problem ? { text: problem, tone: 'bad' } : null,
    speed: 1,
    verified: null,
    ...IDLE,

    createProject: (name) => {
      const project = newProject(name, get().mission);
      show(project, [...currentProjects(get()), project]);
    },
    openProject: (id) => {
      const projects = currentProjects(get());
      const project = projects.find((p) => p.id === id);
      if (project) show(project, projects);
    },
    renameProject: (name) =>
      set((s) => ({
        projects: s.projects.map((p) => (p.id === s.projectId ? { ...p, name } : p)),
      })),
    duplicateProject: () => {
      const projects = currentProjects(get());
      const source = projects.find((p) => p.id === get().projectId)!;
      const copy = { ...source, id: crypto.randomUUID(), name: `${source.name} copy` };
      show(copy, [...projects, copy]);
    },
    deleteProject: (id) => {
      const rest = currentProjects(get()).filter((p) => p.id !== id);
      const projects = rest.length > 0 ? rest : [newProject('My first rover')];
      if (id === get().projectId) show(projects[0]!, projects);
      else set({ projects });
    },
    importFile: (contents) => {
      try {
        const { project, differing } = importProject(JSON.parse(contents));
        show(project, [...currentProjects(get()), project]);
        get().notify(
          `Imported “${project.name}” and re-simulated ${project.runs.length} ${project.runs.length === 1 ? 'run' : 'runs'}.` +
            (differing > 0 ? ` ${differing} gave a different result than the file recorded.` : ''),
        );
      } catch (error) {
        const reason =
          error instanceof SyntaxError ? 'It is not valid JSON.' : String((error as Error).message);
        get().notify(`The file was not imported. ${reason}`, 'bad');
      }
    },

    setStage: (stage) =>
      set((s) => {
        const close = stage === 'design' || stage === 'construct';
        const wasClose = s.stage === 'design' || s.stage === 'construct';
        return {
          stage,
          arenaEditing: false,
          selected: null,
          // The rover fills the view while it is being built, the arena afterwards.
          ...(close !== wasClose && { camera: close ? 'rover' : 'orbit' }),
        };
      }),
    loadMission: (mission) => {
      edit({ mission, robot: mission.defaultRobot, program: mission.defaultProgram });
      sim = null;
      set({ ...IDLE, prediction: null, selected: null });
    },
    resetMission: () => get().loadMission(get().mission),
    setArena: (mission, tag) => {
      edit({ mission }, tag);
      // A recording of the previous arena would no longer match the scene.
      if (get().status !== 'idle') {
        sim = null;
        set(IDLE);
      }
    },
    moveArenaItem: (id, to) => {
      const { mission } = get();
      const next = moveItem(mission, id, to);
      const at = (m: Mission) =>
        id === 'start'
          ? m.start
          : id === 'target'
            ? m.target
            : m.obstacles.find((o) => o.id === id)?.center;
      const [a, b] = [at(mission), at(next)];
      if (a && b && (a.x !== b.x || a.y !== b.y)) get().setArena(next, `move-${id}`);
    },
    setArenaEditing: (on) =>
      set({ arenaEditing: on, selected: null, camera: on ? 'orbit' : 'rover' }),
    select: (selected) => set({ selected }),
    patchRobot: (patch) =>
      edit({ robot: settle({ ...get().robot, ...patch }) }, Object.keys(patch).toSorted().join()),
    setProgram: (program) => edit({ program }),
    undo: () => travel('past', 'future'),
    redo: () => travel('future', 'past'),

    saveToLibrary: (kind, name) => {
      const s = get();
      const value = { robots: s.robot, programs: s.program, arenas: s.mission }[kind];
      const others = (s.library[kind] as Named<unknown>[]).filter((x) => x.name !== name);
      if (others.length >= LIBRARY_LIMIT) {
        s.notify(`The library holds ${LIBRARY_LIMIT} items. Delete one first.`, 'bad');
        return;
      }
      set({ library: { ...s.library, [kind]: [...others, { name, value }] } });
      s.notify(`Saved “${name}”. It is available in every project.`);
    },
    loadFromLibrary: (kind, index) => {
      const { library, setArena } = get();
      if (kind === 'robots') edit({ robot: library.robots[index]!.value });
      if (kind === 'programs') edit({ program: library.programs[index]!.value });
      if (kind === 'arenas') setArena(library.arenas[index]!.value);
    },
    removeFromLibrary: (kind, index) =>
      set((s) => ({
        library: { ...s.library, [kind]: s.library[kind].filter((_, i) => i !== index) },
      })),

    setPrediction: (prediction) => set({ prediction }),
    setPart: (part) => set({ part }),
    setCamera: (camera) => set({ camera }),
    setExploded: (exploded) => set({ exploded }),
    setSpeed: (speed) => set({ speed }),
    notify: (text, tone = 'info') => set({ notice: { text, tone } }),
    dismissNotice: () => set({ notice: null }),
    passCheck: (id) => set((s) => ({ passedChecks: [...new Set([...s.passedChecks, id])] })),

    run: () => {
      const s = get();
      const [issue] = blocking(validateAll(s.robot, s.program, s.mission));
      if (issue) {
        s.notify(issue.message, 'bad');
        return;
      }
      sim = new Simulation(s.mission, s.robot, s.program);
      owed = 0;
      s.setStage('simulate');
      set({ ...IDLE, status: 'running', recording: sim.recording });
    },
    togglePause: () =>
      set((s) => {
        if (s.status === 'running') return { status: 'paused' };
        if (s.status === 'paused') return { status: 'running' };
        return {};
      }),
    abort: () => {
      sim = null;
      set(IDLE);
    },
    stepOnce: () => {
      if (!sim || get().status !== 'paused') return;
      get().advance(0.1);
    },
    toggleReplay: () =>
      set((s) => {
        const end = s.recording?.frames.at(-1)?.t ?? 0;
        return { replaying: !s.replaying, cursor: s.cursor >= end ? 0 : s.cursor };
      }),
    seek: (t) => {
      if (get().status === 'finished') set({ cursor: t, replaying: false });
    },

    openRun: (id, stage) => {
      const run = get().runs.find((r) => r.id === id);
      if (!run) return;
      sim = null;
      const recording = runMission(run.mission, run.robot, run.program);
      const keep = get().baselineId !== id;
      set((s) => ({
        ...IDLE,
        ...(keep && { baselineId: s.baselineId, baseline: s.baseline }),
        status: 'finished' as const,
        recording,
        activeRunId: id,
        diagnoses: diagnose(recording),
        cursor: recording.frames.at(-1)!.t,
        verified: { id, hash: traceHash(recording) },
      }));
      if (stage) get().setStage(stage);
    },
    setBaseline: (id) => {
      const run = get().runs.find((r) => r.id === id);
      set({
        baselineId: run?.id ?? null,
        baseline: run ? runMission(run.mission, run.robot, run.program) : null,
      });
    },
    adoptRun: (id) => {
      const run = get().runs.find((r) => r.id === id);
      if (!run) return;
      edit(draftOf(run));
      get().setStage('design');
    },
    applyCorrection: (patch, stage = 'predict') => {
      const { recording } = get();
      if (!recording) return;
      edit({ ...draftOf(recording), robot: settle({ ...recording.robot, ...patch }) });
      get().setStage(stage);
    },
    setUp: (draft, stage) => {
      sim = null;
      set(IDLE);
      edit(draft);
      get().setStage(stage);
    },
    reflect: (id, reflection) =>
      set((s) => ({ runs: s.runs.map((r) => (r.id === id ? { ...r, reflection } : r)) })),
    verifyRun: (id) => {
      const run = get().runs.find((r) => r.id === id);
      if (!run) return;
      set({ verified: { id, hash: traceHash(runMission(run.mission, run.robot, run.program)) } });
    },
    clearRuns: () => {
      sim = null;
      set({ ...IDLE, runs: [] });
    },

    advance: (seconds) => {
      const s = get();
      if (sim && (s.status === 'running' || s.status === 'paused')) {
        owed += seconds;
        while (owed >= DT && !sim.done) {
          sim.step();
          owed -= DT;
        }
        set({ cursor: sim.time });
        if (sim.done) {
          const { recording } = sim;
          sim = null;
          finish(recording);
        }
      } else if (s.replaying && s.recording) {
        const end = s.recording.frames.at(-1)!.t;
        const cursor = Math.min(end, s.cursor + seconds);
        set({ cursor, replaying: cursor < end });
      }
    },
  };
});

/** The project list with the open project's latest edits folded in. */
export function currentProjects(s: State): Project[] {
  return s.projects.map((p) => (p.id === s.projectId ? { ...p, ...draftOf(s), runs: s.runs } : p));
}

export const currentProject = (s: State): Project =>
  currentProjects(s).find((p) => p.id === s.projectId)!;

/** Moves live runs and replays forward by elapsed display time. */
export function advanceLab(elapsed: number): void {
  const s = useLab.getState();
  if (s.status === 'running' || s.replaying) s.advance(Math.min(elapsed, 0.1) * s.speed);
}

const SAVED = [
  'mission',
  'robot',
  'program',
  'runs',
  'projects',
  'library',
  'passedChecks',
] as const;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function saveNow(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const s = useLab.getState();
  const ok = saveWorkspace({
    activeId: s.projectId,
    projects: currentProjects(s),
    library: s.library,
    passedChecks: s.passedChecks,
  });
  if (!ok) {
    s.notify('Browser storage is full or blocked. Export the project to keep your work.', 'bad');
  }
}

useLab.subscribe((s, prev) => {
  if (s.projectId === prev.projectId && SAVED.every((k) => s[k] === prev[k])) return;
  // Dragging a slider changes state many times a second; write once it settles.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => saveTimer !== undefined && saveNow());
}
