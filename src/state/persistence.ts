import type { Program, RobotConfig } from '../sim/types';
import { MISSIONS } from '../sim/missions';
import type { Run } from './store';

/** Bump when the saved shape or the simulation's behaviour changes. */
const KEY = 'robotforge.workspace.v2';

interface Saved {
  missionId: string;
  robot: RobotConfig;
  program: Program;
  runs: Run[];
}

export function loadSaved(): Saved | null {
  try {
    const text = localStorage.getItem(KEY);
    if (!text) return null;
    const data = JSON.parse(text) as Saved;
    const knownMission = MISSIONS.some((m) => m.id === data.missionId);
    if (!knownMission || !data.robot || !Array.isArray(data.program) || !Array.isArray(data.runs)) {
      throw new Error('unexpected workspace shape');
    }
    return data;
  } catch (error) {
    console.warn('Saved workspace could not be read; starting from mission defaults.', error);
    return null;
  }
}

export function save(data: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    console.warn('Workspace was not saved.', error);
  }
}
