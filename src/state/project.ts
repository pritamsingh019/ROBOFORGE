import type { Mission, Program, Recording, RobotConfig } from '../sim/types';
import { diagnose, type Diagnosis, type DiagnosisCode } from '../sim/diagnostics';
import { computeMetrics, traceHash, type Metrics } from '../sim/metrics';
import { runMission } from '../sim/simulation';
import { blocking, validateRobot } from '../sim/validation';
import { array, number, object, parseMission, parseProgram, parseRobot, text } from './parse';

export type PredictedOutcome = 'reach' | 'contact' | 'short';

export interface Prediction {
  outcome: PredictedOutcome;
  reason: string;
  /** Optional estimates for the end of the run. */
  time: number | null;
  distance: number | null;
}

/** A finished experiment. Frames are not stored: replaying the inputs recreates them. */
export interface Run {
  id: string;
  n: number;
  mission: Mission;
  robot: RobotConfig;
  program: Program;
  prediction: Prediction | null;
  metrics: Metrics;
  finding: string;
  code: DiagnosisCode;
  hash: string;
  /** What the learner concluded, in their own words. */
  reflection: string;
}

/** The editable part of a project, and the unit of undo. */
export interface Draft {
  mission: Mission;
  robot: RobotConfig;
  program: Program;
}

export interface Project extends Draft {
  id: string;
  name: string;
  runs: Run[];
}

export const MAX_RUNS = 40;

export function summariseRun(
  rec: Recording,
  diagnoses: Diagnosis[],
  meta: Pick<Run, 'n' | 'prediction' | 'reflection'>,
): Run {
  return {
    id: crypto.randomUUID(),
    ...meta,
    mission: rec.mission,
    robot: rec.robot,
    program: rec.program,
    metrics: computeMetrics(rec),
    finding: diagnoses[0]!.title,
    code: diagnoses[0]!.code,
    hash: traceHash(rec),
  };
}

export function parsePrediction(v: unknown): Prediction | null {
  if (v == null) return null;
  const p = object(v, 'A prediction');
  if (p.outcome !== 'reach' && p.outcome !== 'contact' && p.outcome !== 'short') {
    throw new Error('A prediction has an unknown outcome.');
  }
  const estimate = (x: unknown) => (x == null ? null : number(x, 'An estimate', 0, 1000));
  return {
    outcome: p.outcome,
    reason: text(p.reason, 280),
    time: estimate(p.time),
    distance: estimate(p.distance),
  };
}

export const FILE_FORMAT = 'robotforge-project';

/** Only inputs are exported; results are recomputed on import. */
export function exportProject(p: Project): string {
  const runs = p.runs.map(({ n, mission, robot, program, prediction, reflection, hash }) => ({
    n,
    mission,
    robot,
    program,
    prediction,
    reflection,
    hash,
  }));
  const { name, mission, robot, program } = p;
  return JSON.stringify(
    { format: FILE_FORMAT, version: 1, name, mission, robot, program, runs },
    null,
    1,
  );
}

/**
 * Rebuilds a project from exported data. Every run is simulated again, so
 * results shown for an imported project were always produced by this simulator.
 */
export function importProject(v: unknown): { project: Project; differing: number } {
  const data = object(v, 'The project');
  if (data.format !== FILE_FORMAT) throw new Error('This is not a ROBOTFORGE project file.');
  let differing = 0;
  const runs = array(data.runs, 'The run list', MAX_RUNS).flatMap((raw, i) => {
    const r = object(raw, 'A run');
    const robot = parseRobot(r.robot);
    if (blocking(validateRobot(robot)).length > 0) return [];
    const rec = runMission(parseMission(r.mission), robot, parseProgram(r.program));
    const run = summariseRun(rec, diagnose(rec), {
      n: Math.round(number(r.n ?? i + 1, 'A run number', 1, 1e6)),
      prediction: parsePrediction(r.prediction),
      reflection: text(r.reflection, 600),
    });
    if (r.hash !== undefined && r.hash !== run.hash) differing++;
    return [run];
  });
  const project = {
    id: crypto.randomUUID(),
    name: text(data.name, 60, 'Imported project'),
    mission: parseMission(data.mission),
    robot: parseRobot(data.robot),
    program: parseProgram(data.program),
    runs,
  };
  return { project, differing };
}

export function runsToCsv(runs: Run[]): string {
  const cell = (v: string | number) => {
    // A leading = + - @ would be run as a formula by spreadsheet programs.
    const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const columns: [string, (r: Run) => string | number][] = [
    ['run', (r) => r.n],
    ['mission', (r) => r.mission.name],
    ['outcome', (r) => r.metrics.outcome],
    ['finding', (r) => r.finding],
    ['predicted', (r) => r.prediction?.outcome ?? ''],
    ['predicted_time_s', (r) => r.prediction?.time ?? ''],
    ['collisions', (r) => r.metrics.collisions],
    ['time_s', (r) => r.metrics.time.toFixed(2)],
    ['distance_m', (r) => r.metrics.distance.toFixed(3)],
    ['target_error_m', (r) => r.metrics.targetError.toFixed(3)],
    ['mean_deviation_m', (r) => r.metrics.meanDeviation.toFixed(3)],
    ['max_deviation_m', (r) => r.metrics.maxDeviation.toFixed(3)],
    ['clearance_m', (r) => r.metrics.clearance.toFixed(3)],
    ['model_energy_J', (r) => r.metrics.energy.toFixed(1)],
    ...(
      [
        'chassis',
        'motor',
        'battery',
        'sensor',
        'wheelDiameter',
        'wheelbase',
        'leftRpm',
        'rightRpm',
        'chassisLength',
        'chassisWidth',
        'sensorRange',
        'sensorHeight',
        'payloadMass',
      ] as const
    ).map((k): [string, (r: Run) => string | number] => [k, (r) => r.robot[k]]),
    ['reflection', (r) => r.reflection],
    ['trace', (r) => r.hash],
  ];
  const lines = [columns.map(([h]) => h), ...runs.map((r) => columns.map(([, f]) => cell(f(r))))];
  return lines.map((l) => l.join(',')).join('\r\n');
}

/** Every recorded sample of one run. */
export function recordingToCsv(rec: Recording): string {
  const head =
    't_s,x_m,y_m,heading_rad,cmd_left_mps,cmd_right_mps,wheel_left_mps,wheel_right_mps,encoder_left_m,encoder_right_m,nearest_m,nearest_obstacle,block,contact,distance_m,model_energy_J';
  const lines = rec.frames.map((f) =>
    [
      f.t.toFixed(2),
      ...[f.x, f.y, f.th, f.cmdL, f.cmdR, f.vl, f.vr, f.encL, f.encR].map((v) => v.toFixed(4)),
      f.nearest.d?.toFixed(4) ?? '',
      f.nearest.id ?? '',
      f.blockId ?? '',
      f.contactId ?? '',
      f.travelled.toFixed(4),
      f.energy.toFixed(2),
    ].join(','),
  );
  return [head, ...lines].join('\r\n');
}
