import type { Mission, Program, RobotConfig } from './types';
import { diagnose, type DiagnosisCode } from './diagnostics';
import { computeMetrics, type Metrics } from './metrics';
import type { NumericKey } from './params';
import { runMission } from './simulation';
import { blocking, validateRobot } from './validation';

/** One tested value. `metrics` is null when the design could not be run. */
export interface SweepPoint {
  value: number;
  robot: RobotConfig;
  metrics: Metrics | null;
  code: DiagnosisCode | null;
  finding: string;
}

/** `both` sweeps the two motors together so the rover keeps driving straight. */
export type SweepKey = NumericKey | 'bothRpm';

export function sweepValues(min: number, max: number, count: number): number[] {
  if (count < 2 || min >= max) return [min];
  const values = Array.from({ length: count }, (_, i) =>
    Number((min + ((max - min) * i) / (count - 1)).toFixed(4)),
  );
  return [...new Set(values)];
}

export function withValue(robot: RobotConfig, key: SweepKey, value: number): RobotConfig {
  return key === 'bothRpm'
    ? { ...robot, leftRpm: value, rightRpm: value }
    : { ...robot, [key]: value };
}

/** Runs one full simulation; nothing in a sweep is interpolated. */
export function sweepPoint(
  mission: Mission,
  base: RobotConfig,
  program: Program,
  key: SweepKey,
  value: number,
): SweepPoint {
  const robot = withValue(base, key, value);
  const [problem] = blocking(validateRobot(robot));
  if (problem) return { value, robot, metrics: null, code: null, finding: problem.message };
  const rec = runMission(mission, robot, program);
  const d = diagnose(rec)[0]!;
  return { value, robot, metrics: computeMetrics(rec), code: d.code, finding: d.title };
}

export interface SweepSummary {
  tested: number;
  passed: SweepPoint[];
  /** Runs of neighbouring tested values that all passed. */
  windows: { from: number; to: number }[];
  fastest: SweepPoint | null;
  frugal: SweepPoint | null;
  safest: SweepPoint | null;
}

export function summarise(points: SweepPoint[]): SweepSummary {
  const ok = (p: SweepPoint) => p.metrics?.outcome === 'success';
  const passed = points.filter(ok);
  const windows: SweepSummary['windows'] = [];
  points.forEach((p, i) => {
    if (!ok(p)) return;
    if (i > 0 && ok(points[i - 1]!)) windows.at(-1)!.to = p.value;
    else windows.push({ from: p.value, to: p.value });
  });
  const least = (score: (m: Metrics) => number) =>
    passed.reduce<SweepPoint | null>(
      (a, b) => (a && score(a.metrics!) <= score(b.metrics!) ? a : b),
      null,
    );
  return {
    tested: points.length,
    passed,
    windows,
    fastest: least((m) => m.time),
    frugal: least((m) => m.energy),
    safest: least((m) => -m.clearance),
  };
}
