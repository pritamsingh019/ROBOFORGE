import type { Outcome, Recording } from './types';
import { dist, distToPolyline } from './geometry';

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
}

export function computeMetrics(rec: Recording): Metrics {
  const last = rec.frames.at(-1);
  if (!last || !rec.outcome) throw new Error('Metrics need a finished recording');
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
