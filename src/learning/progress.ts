import type { Metrics } from '../sim/metrics';
import type { Prediction, Run } from '../state/store';

export function predictionMatches(p: Prediction, metrics: Metrics): boolean {
  if (metrics.collisions > 0) return p.outcome === 'contact';
  return p.outcome === (metrics.reachedTarget ? 'reach' : 'short');
}

export interface Objective {
  id: string;
  label: string;
  done: boolean;
}

/** One open-ended task per mission. Tests prove that each can be achieved. */
const CHALLENGES: Record<string, { label: string; met(run: Run): boolean }> = {
  corridor: {
    label: 'Challenge: show that too much sensor range also fails',
    met: (r) => r.code === 'OFF_PATH_TRIGGER',
  },
  debris: {
    label: 'Challenge: deliver the payload in under 17 s',
    met: (r) => r.metrics.outcome === 'success' && r.robot.payloadFitted && r.metrics.time < 17,
  },
  alignment: {
    label: 'Challenge: succeed with mismatched motors by reprogramming',
    met: (r) => r.metrics.outcome === 'success' && r.robot.leftRpm !== r.robot.rightRpm,
  },
};

/** Progress is read from finished runs; nothing is awarded for visiting a screen. */
export function objectivesFor(missionId: string, all: Run[]): Objective[] {
  const runs = all.filter((r) => r.missionId === missionId);
  const firstFailure = runs.findIndex((r) => r.metrics.outcome !== 'success');
  const challenge = CHALLENGES[missionId];
  return [
    { id: 'predict', label: 'Run with a prediction', done: runs.some((r) => r.prediction) },
    { id: 'fail', label: 'Record a failure to investigate', done: firstFailure >= 0 },
    {
      id: 'fix',
      label: 'Correct it and complete the mission',
      done:
        firstFailure >= 0 && runs.slice(firstFailure).some((r) => r.metrics.outcome === 'success'),
    },
    {
      id: 'calibrated',
      label: 'Predict an outcome correctly',
      done: runs.some((r) => r.prediction && predictionMatches(r.prediction, r.metrics)),
    },
    ...(challenge
      ? [{ id: 'challenge', label: challenge.label, done: runs.some(challenge.met) }]
      : []),
  ];
}
