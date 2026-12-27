import type { Outcome, Recording, Vec2 } from './types';
import { boundingRadius, dist, distToPolyline, polyGap } from './geometry';
import { bodyExtents, footprint } from './kinematics';

export interface Metrics {
  outcome: Outcome;
  reachedTarget: boolean;
  collisions: number;
  /** Mission clock at the end of the run, s. */
  time: number;
  /** True path length, m. */
  distance: number;
  /** Final distance from the robot centre to the target centre, m. */
  targetError: number;
  /** Distance from the surveyed reference route over all recorded samples, m. */
  meanDeviation: number;
  maxDeviation: number;
  /** Electrical energy drawn from the battery by the motor and electronics model, J. */
  energy: number;
  /** Where the mission clock went, s. */
  timeDriving: number;
  timeTurning: number;
  timeStopped: number;
  /** Smallest gap between body and obstacle, sampled every 0.1 s, m. */
  clearance: number;
}

const CLEARANCE_EVERY = 0.1;

export function tightestClearance(rec: Recording): { gap: number; t: number; label: string } {
  let best = { gap: Infinity, t: 0, label: 'any obstacle' };
  const reach = bodyExtents(rec.robot).pivotRadius;
  let due = 0;
  for (const f of rec.frames) {
    if (f.t < due) continue;
    due = f.t + CLEARANCE_EVERY - 1e-9;
    let body: Vec2[] | null = null;
    for (const o of rec.mission.obstacles) {
      // Skip pairs that cannot beat the best gap so far.
      if (dist(f, o.center) - boundingRadius(o.poly, o.center) - reach >= best.gap) continue;
      body ??= footprint(rec.robot, f);
      const { gap } = polyGap(body, o.poly);
      if (gap < best.gap) best = { gap, t: f.t, label: o.label };
    }
  }
  return best;
}

function timeBreakdown(rec: Recording) {
  const spent = { driving: 0, turning: 0, stopped: 0 };
  for (let i = 1; i < rec.frames.length; i++) {
    const f = rec.frames[i]!;
    const forward = Math.abs(f.vl + f.vr) / 2;
    const spin = Math.abs(f.vr - f.vl) / 2;
    const kind =
      forward + spin < 1e-6 || f.contactId ? 'stopped' : spin > forward ? 'turning' : 'driving';
    spent[kind] += f.t - rec.frames[i - 1]!.t;
  }
  return spent;
}

export function computeMetrics(rec: Recording): Metrics {
  const last = rec.frames.at(-1);
  if (!last || !rec.outcome) throw new Error('Metrics need a finished recording');
  const spent = timeBreakdown(rec);
  const deviations = rec.frames.map((f) => distToPolyline(f, rec.mission.referenceRoute));
  return {
    outcome: rec.outcome,
    reachedTarget: rec.outcome === 'success' || rec.outcome === 'contact',
    collisions: rec.events.filter((e) => e.type === 'collision').length,
    time: last.t,
    distance: last.travelled,
    targetError: dist(last, rec.mission.target),
    meanDeviation: deviations.reduce((a, b) => a + b, 0) / deviations.length,
    maxDeviation: deviations.reduce((a, b) => Math.max(a, b), 0),
    energy: last.energy,
    timeDriving: spent.driving,
    timeTurning: spent.turning,
    timeStopped: spent.stopped,
    clearance: tightestClearance(rec).gap,
  };
}

/** FNV-1a over every recorded frame and event: equal hashes mean equal runs. */
export function traceHash(rec: Recording): string {
  let h = 0x811c9dc5;
  const text = JSON.stringify([rec.frames, rec.events, rec.outcome]);
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
