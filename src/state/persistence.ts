import type { Mission, Program, RobotConfig } from '../sim/types';
import { MISSIONS } from '../sim/missions';
import { array, object, parseMission, parseProgram, parseRobot, text } from './parse';
import { FILE_FORMAT, importProject, type Project, type Run } from './project';

/** Bump when the saved shape or the simulation's behaviour changes. */
const KEY = 'robotforge.workspace.v3';
const OLD_KEY = 'robotforge.workspace.v2';

export interface Named<T> {
  name: string;
  value: T;
}

/** Items that can be reused in any project. */
export interface Library {
  robots: Named<RobotConfig>[];
  programs: Named<Program>[];
  arenas: Named<Mission>[];
}

export interface Workspace {
  activeId: string;
  projects: Project[];
  library: Library;
  passedChecks: string[];
}

export const LIBRARY_LIMIT = 50;

export function newProject(name: string, mission = MISSIONS[0]!): Project {
  return {
    id: crypto.randomUUID(),
    name,
    mission,
    robot: mission.defaultRobot,
    program: mission.defaultProgram,
    runs: [],
  };
}

function emptyWorkspace(): Workspace {
  const first = newProject('My first rover');
  return {
    activeId: first.id,
    projects: [first],
    library: { robots: [], programs: [], arenas: [] },
    passedChecks: [],
  };
}

const list = <T>(v: unknown, parse: (x: unknown) => T): Named<T>[] =>
  array(v, 'The library', LIBRARY_LIMIT).map((raw) => {
    const item = object(raw, 'A library item');
    return { name: text(item.name, 60, 'Unnamed'), value: parse(item.value) };
  });

function parseWorkspace(v: unknown): Workspace {
  const data = object(v, 'The workspace');
  const library = object(data.library, 'The library');
  const projects = array(data.projects, 'The project list', 1000).map((raw): Project => {
    const p = object(raw, 'A project');
    return {
      id: text(p.id, 60, crypto.randomUUID()),
      name: text(p.name, 60, 'Untitled'),
      mission: parseMission(p.mission),
      robot: parseRobot(p.robot),
      program: parseProgram(p.program),
      // Results were written by this version, so they are not simulated again.
      runs: array(p.runs, 'The run list', 1000).map((r) => {
        const run = object(r, 'A run') as unknown as Run;
        object(run.metrics, 'Run results');
        return {
          ...run,
          mission: parseMission(run.mission),
          robot: parseRobot(run.robot),
          program: parseProgram(run.program),
        };
      }),
    };
  });
  if (projects.length === 0) throw new Error('No projects were saved.');
  const active = projects.find((p) => p.id === data.activeId) ?? projects[0]!;
  return {
    activeId: active.id,
    projects,
    library: {
      robots: list(library.robots, parseRobot),
      programs: list(library.programs, parseProgram),
      arenas: list(library.arenas, parseMission),
    },
    passedChecks: array(data.passedChecks, 'Progress', 200).filter((x) => typeof x === 'string'),
  };
}

/** Earlier releases kept one unnamed workspace; its runs are simulated again. */
function migrate(v: unknown): Workspace {
  const old = object(v, 'The earlier workspace');
  const runs = array(old.runs, 'The run list', 40).map((raw) => {
    const r = object(raw, 'A run');
    return { ...r, mission: { id: r.missionId }, hash: undefined };
  });
  const { project } = importProject({
    ...old,
    format: FILE_FORMAT,
    name: 'My first rover',
    mission: { id: old.missionId },
    runs,
  });
  return { ...emptyWorkspace(), activeId: project.id, projects: [project] };
}

/** `problem` is set when saved data existed but could not be used. */
export function loadWorkspace(): { workspace: Workspace; problem: string | null } {
  try {
    const current = localStorage.getItem(KEY);
    if (current) return { workspace: parseWorkspace(JSON.parse(current)), problem: null };
    const old = localStorage.getItem(OLD_KEY);
    if (old) return { workspace: migrate(JSON.parse(old)), problem: null };
  } catch (error) {
    console.warn('Saved workspace could not be read.', error);
    keepUnreadable();
    return {
      workspace: emptyWorkspace(),
      problem:
        'Saved work could not be read, so a new project was started. The old data was kept in browser storage.',
    };
  }
  return { workspace: emptyWorkspace(), problem: null };
}

/** The next save would overwrite the unreadable data, so set it aside first. */
function keepUnreadable(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) localStorage.setItem(`${KEY}.unreadable`, raw);
  } catch (error) {
    console.warn('The unreadable workspace could not be set aside.', error);
  }
}

/** Returns false when the browser refused to store the workspace. */
export function saveWorkspace(w: Workspace): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(w));
    return true;
  } catch (error) {
    console.warn('Workspace was not saved.', error);
    return false;
  }
}
