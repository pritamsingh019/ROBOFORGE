import type { Outcome } from '../sim/types';
import type { PredictedOutcome } from '../state/store';

export const OUTCOME: Record<Outcome, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  success: { label: 'Mission complete', tone: 'good' },
  contact: { label: 'Reached with contact', tone: 'warn' },
  aborted: { label: 'Mission aborted', tone: 'bad' },
  short: { label: 'Stopped short', tone: 'warn' },
  timeout: { label: 'Out of time', tone: 'warn' },
};

export const PREDICTION: Record<PredictedOutcome, { label: string; short: string }> = {
  reach: { label: 'Reaches the beacon without contact', short: 'reaches the beacon' },
  contact: { label: 'Strikes an obstacle', short: 'strikes an obstacle' },
  short: { label: 'Misses the beacon, without contact', short: 'misses the beacon' },
};
