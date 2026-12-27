import { derive } from '../sim/kinematics';
import type { Run } from '../state/project';
import { predictionMatches } from './progress';

export interface PredictionReview {
  matched: boolean;
  estimates: { label: string; unit: string; predicted: number; measured: number }[];
  /** Why the numbers came out as they did, from this run's measurements. */
  explanation: string[];
}

export function reviewPrediction(run: Run): PredictionReview | null {
  const { prediction: p, metrics: m } = run;
  if (!p) return null;
  const matched = predictionMatches(p, m);
  const estimates = [];
  if (p.time !== null) {
    estimates.push({ label: 'Finish time', unit: 's', predicted: p.time, measured: m.time });
  }
  if (p.distance !== null) {
    estimates.push({
      label: 'Path length',
      unit: 'm',
      predicted: p.distance,
      measured: m.distance,
    });
  }
  const explanation: string[] = [];
  if (!matched) explanation.push(`The run ended differently because of this: ${run.finding}.`);
  const { speed } = derive(run.robot);
  if (p.time !== null && speed > 0) {
    const cruise = m.distance / speed;
    const ramps = Math.max(0, m.timeDriving - cruise);
    explanation.push(
      `At a steady ${speed.toFixed(2)} m/s, ${m.distance.toFixed(2)} m would take ${cruise.toFixed(1)} s. ` +
        `Speeding up and slowing down added ${ramps.toFixed(1)} s, turning ${m.timeTurning.toFixed(1)} s, and standing still ${m.timeStopped.toFixed(1)} s.`,
    );
  }
  if (p.distance !== null) {
    explanation.push(
      `The path strayed from the reference route by ${m.meanDeviation.toFixed(2)} m on average and ${m.maxDeviation.toFixed(2)} m at most.`,
    );
  }
  return { matched, estimates, explanation };
}

/** Plain counts over recorded predictions; no score is derived from them. */
export function predictionRecord(runs: Run[]) {
  const made = runs.filter((r) => r.prediction);
  const timed = made.filter((r) => r.prediction!.time !== null);
  const error =
    timed.reduce((sum, r) => sum + Math.abs(r.prediction!.time! - r.metrics.time), 0) /
    timed.length;
  return {
    made: made.length,
    correct: made.filter((r) => predictionMatches(r.prediction!, r.metrics)).length,
    timed: timed.length,
    meanTimeError: timed.length > 0 ? error : null,
  };
}
