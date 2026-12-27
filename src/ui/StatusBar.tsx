import { useMemo } from 'react';
import { validateAll } from '../sim/validation';
import { isReviewStage, useLab } from '../state/store';
import { Icon } from './icons';
import { useLayout } from './layout';

/** One line that always says what is on screen and whether the draft can run. */
export function StatusBar() {
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const mission = useLab((s) => s.mission);
  const stage = useLab((s) => s.stage);
  const status = useLab((s) => s.status);
  const run = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const { leftOpen, rightOpen, set } = useLayout();
  const issues = useMemo(() => validateAll(robot, program, mission), [robot, program, mission]);
  const errors = issues.filter((i) => i.level === 'error');
  const first = errors[0] ?? issues[0];
  const showing = !isReviewStage(stage)
    ? 'Editing the draft'
    : run
      ? `Viewing run ${run.n}`
      : status === 'idle'
        ? 'No run loaded'
        : 'Recording a run';
  return (
    <footer className="statusbar">
      <button aria-pressed={leftOpen} onClick={() => set({ leftOpen: !leftOpen })}>
        {leftOpen ? 'Hide' : 'Show'} left panel
      </button>
      <span>{showing}</span>
      <span className={`health ${errors.length > 0 ? 'bad' : issues.length > 0 ? 'warn' : 'good'}`}>
        <Icon
          name={errors.length > 0 ? 'error' : issues.length > 0 ? 'warning' : 'check'}
          size={15}
        />
        {first ? first.message : 'Ready to run'}
        {issues.length > 1 && ` (+${issues.length - 1} more)`}
      </span>
      <button aria-pressed={rightOpen} onClick={() => set({ rightOpen: !rightOpen })}>
        {rightOpen ? 'Hide' : 'Show'} right panel
      </button>
    </footer>
  );
}
