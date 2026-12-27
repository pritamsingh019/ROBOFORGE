import { create } from 'zustand';
import { clamp } from '../sim/geometry';
import { diagnose, type Diagnosis, type DiagnosisCode } from '../sim/diagnostics';
import { computeMetrics, traceHash, type Metrics } from '../sim/metrics';
import { missingDrives } from '../sim/kinematics';
import { getMission, MISSIONS } from '../sim/missions';
import { DT, Simulation, runMission } from '../sim/simulation';
import type { Program, Recording, RobotConfig } from '../sim/types';
import { loadSaved, save } from './persistence';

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

export type Part = 'drivetrain' | 'chassis' | 'sensor' | 'payload';
export type PredictedOutcome = 'reach' | 'contact' | 'short';
export type CameraMode = 'orbit' | 'chase' | 'top';

export interface Prediction {
  outcome: PredictedOutcome;
  reason: string;
  /** Optional estimate of the mission clock at the end, s. */
  time: number | null;
}

/** A finished experiment. Frames are not stored: replaying the inputs recreates them. */
export interface Run {
  id: string;
  n: number;
  missionId: string;
  robot: RobotConfig;
  program: Program;
  prediction: Prediction | null;
  metrics: Metrics;
  finding: string;
  code: DiagnosisCode;
  hash: string;
}

type Status = 'idle' | 'running' | 'paused' | 'finished';

interface State {
  stage: Stage;
  missionId: string;
  robot: RobotConfig;
  program: Program;
  prediction: Prediction | null;
  part: Part;
  camera: CameraMode;
  /** Construct view: components separated or in place. */
  exploded: boolean;
  runs: Run[];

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

  setStage(stage: Stage): void;
  setMission(id: string): void;
  resetMission(): void;
  patchRobot(patch: Partial<RobotConfig>): void;
  setProgram(program: Program): void;
  setPrediction(p: Prediction | null): void;
  setPart(part: Part): void;
  setCamera(mode: CameraMode): void;
  setExploded(exploded: boolean): void;
  setSpeed(speed: number): void;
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
  applyCorrection(patch: Partial<RobotConfig>): void;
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

const MAX_RUNS = 40;

/** The live simulation is mutable and advances outside React state. */
let sim: Simulation | null = null;
/** Display time owed to the simulation but smaller than one tick. */
let owed = 0;

export function isReviewStage(stage: Stage): boolean {
  return stage === 'simulate' || stage === 'investigate' || stage === 'optimize';
}

const saved = loadSaved();
const firstMission = MISSIONS[0]!;

export const useLab = create<State>()((set, get) => {
  const finish = (recording: Recording) => {
    const s = get();
    const diagnoses = diagnose(recording);
    const n = Math.max(0, ...s.runs.map((r) => r.n)) + 1;
    const run: Run = {
      id: crypto.randomUUID(),
      n,
      missionId: recording.mission.id,
      robot: recording.robot,
      program: recording.program,
      prediction: s.prediction,
      metrics: computeMetrics(recording),
      finding: diagnoses[0]!.title,
      code: diagnoses[0]!.code,
      hash: traceHash(recording),
    };
    const previous = s.runs.findLast((r) => r.missionId === run.missionId) ?? null;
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
    stage: 'design',
    missionId: saved?.missionId ?? firstMission.id,
    robot: saved?.robot ?? firstMission.defaultRobot,
    program: saved?.program ?? firstMission.defaultProgram,
    prediction: null,
    part: 'drivetrain',
    camera: 'orbit',
    exploded: false,
    runs: saved?.runs ?? [],
    speed: 1,
    verified: null,
    ...IDLE,

    setStage: (stage) => set({ stage }),
    setMission: (id) => {
      const mission = getMission(id);
      sim = null;
      set({
        ...IDLE,
        missionId: id,
        robot: mission.defaultRobot,
        program: mission.defaultProgram,
        prediction: null,
        stage: 'design',
      });
    },
    resetMission: () => get().setMission(get().missionId),
    patchRobot: (patch) =>
      set((s) => {
        const robot = { ...s.robot, ...patch };
        // The sensor stays mounted on the chassis when the chassis shrinks.
        robot.sensorX = clamp(robot.sensorX, -robot.chassisLength / 2, robot.chassisLength / 2);
        robot.sensorY = clamp(robot.sensorY, -robot.chassisWidth / 2, robot.chassisWidth / 2);
        return { robot };
      }),
    setProgram: (program) => set({ program }),
    setPrediction: (prediction) => set({ prediction }),
    setPart: (part) => set({ part }),
    setCamera: (camera) => set({ camera }),
    setExploded: (exploded) => set({ exploded }),
    setSpeed: (speed) => set({ speed }),

    run: () => {
      const s = get();
      if (missingDrives(s.robot).length > 0) return;
      sim = new Simulation(getMission(s.missionId), s.robot, s.program);
      owed = 0;
      set({ ...IDLE, status: 'running', recording: sim.recording, stage: 'simulate' });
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
    seek: (t) =>
      set((s) => {
        if (s.status !== 'finished') return {};
        return {
          cursor: t,
          replaying: false,
          stage: isReviewStage(s.stage) ? s.stage : 'investigate',
        };
      }),

    openRun: (id, stage) => {
      const run = get().runs.find((r) => r.id === id);
      if (!run) return;
      sim = null;
      const recording = runMission(getMission(run.missionId), run.robot, run.program);
      set((s) => ({
        ...IDLE,
        baselineId: s.baselineId,
        baseline: s.baseline,
        // Reviewing another mission's run must not leave a mismatched draft behind.
        ...(s.missionId !== run.missionId && {
          missionId: run.missionId,
          robot: run.robot,
          program: run.program,
          baselineId: null,
          baseline: null,
        }),
        status: 'finished' as const,
        recording,
        activeRunId: id,
        diagnoses: diagnose(recording),
        cursor: recording.frames.at(-1)!.t,
        verified: { id, hash: traceHash(recording) },
        stage: stage ?? s.stage,
      }));
    },
    setBaseline: (id) => {
      const run = get().runs.find((r) => r.id === id);
      set({
        baselineId: run?.id ?? null,
        baseline: run ? runMission(getMission(run.missionId), run.robot, run.program) : null,
      });
    },
    adoptRun: (id) => {
      const run = get().runs.find((r) => r.id === id);
      if (run) set({ robot: run.robot, program: run.program, stage: 'design' });
    },
    applyCorrection: (patch) => {
      const { recording } = get();
      if (!recording) return;
      set({
        robot: { ...recording.robot, ...patch },
        program: recording.program,
        stage: 'predict',
      });
    },
    verifyRun: (id) => {
      const run = get().runs.find((r) => r.id === id);
      if (!run) return;
      const again = runMission(getMission(run.missionId), run.robot, run.program);
      set({ verified: { id, hash: traceHash(again) } });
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

/** Moves live runs and replays forward by elapsed display time. */
export function advanceLab(elapsed: number): void {
  const s = useLab.getState();
  if (s.status === 'running' || s.replaying) s.advance(Math.min(elapsed, 0.1) * s.speed);
}

useLab.subscribe((s, prev) => {
  if (
    s.missionId !== prev.missionId ||
    s.robot !== prev.robot ||
    s.program !== prev.program ||
    s.runs !== prev.runs
  ) {
    save({ missionId: s.missionId, robot: s.robot, program: s.program, runs: s.runs });
  }
});
