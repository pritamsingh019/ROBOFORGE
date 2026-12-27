import { STAGES, isReviewStage, useLab, type Stage } from '../state/store';
import { frameAt } from '../state/frames';
import { Console } from './Console';
import { AssemblyPanel, DerivedPanel, Inspector, MissionPanel } from './Design';
import { ForensicsPanel, NoRecording } from './Forensics';
import { ComparePanel, RunsPanel } from './Optimize';
import { PredictPanel } from './Predict';
import { ProgramEditor, ProgramTrace } from './ProgramPanel';
import { Telemetry } from './Telemetry';
import { Tutor } from './Tutor';
import { Viewport } from './Viewport';

const STAGE_LABEL: Record<Stage, string> = {
  design: 'Design',
  construct: 'Construct',
  program: 'Program',
  predict: 'Predict',
  simulate: 'Simulate',
  investigate: 'Investigate',
  optimize: 'Optimize',
};

export function App() {
  const stage = useLab((s) => s.stage);
  return (
    <div className="app">
      <header className="topbar">
        <h1>
          ROBOT<span>FORGE</span>
        </h1>
        <StageNav />
        <RunTag />
      </header>
      <aside className="panel left" key={`l-${stage}`} aria-label={STAGE_LABEL[stage]}>
        <LeftPanel stage={stage} />
      </aside>
      <Viewport />
      <aside className="panel right" key={`r-${stage}`} aria-label="Inspector">
        <RightPanel stage={stage} />
      </aside>
      <Console />
    </div>
  );
}

function StageNav() {
  const stage = useLab((s) => s.stage);
  const setStage = useLab((s) => s.setStage);
  return (
    <nav aria-label="Workflow">
      {STAGES.map((s) => (
        <button key={s} aria-current={s === stage ? 'step' : undefined} onClick={() => setStage(s)}>
          {STAGE_LABEL[s]}
        </button>
      ))}
    </nav>
  );
}

/** Says whether the viewport shows the editable draft or a recorded run. */
function RunTag() {
  const stage = useLab((s) => s.stage);
  const status = useLab((s) => s.status);
  const run = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const live = status === 'running' || status === 'paused';
  const text = !isReviewStage(stage)
    ? 'Editing draft'
    : live
      ? status === 'running'
        ? 'Recording'
        : 'Paused'
      : run
        ? `Viewing run ${run.n}`
        : 'No run loaded';
  return <span className={`run-tag${status === 'running' ? ' live' : ''}`}>{text}</span>;
}

function LeftPanel({ stage }: { stage: Stage }) {
  switch (stage) {
    case 'design':
      return <MissionPanel />;
    case 'construct':
      return <AssemblyPanel />;
    case 'program':
      return <ProgramEditor />;
    case 'predict':
      return <PredictPanel />;
    case 'simulate':
      return <RunningProgram />;
    case 'investigate':
      return <ForensicsPanel />;
    case 'optimize':
      return <RunsPanel />;
  }
}

function RightPanel({ stage }: { stage: Stage }) {
  if (stage === 'optimize') return <ComparePanel />;
  if (isReviewStage(stage)) return <Telemetry />;
  if (stage === 'design' || stage === 'construct') {
    return (
      <>
        <Inspector />
        <DerivedPanel />
        <Tutor />
      </>
    );
  }
  return (
    <>
      <DerivedPanel />
      <Tutor />
    </>
  );
}

function RunningProgram() {
  const recording = useLab((s) => s.recording);
  const blockId = useLab((s) =>
    s.recording ? frameAt(s.recording.frames, s.cursor).blockId : null,
  );
  if (!recording) return <NoRecording what="The program trace" />;
  return <ProgramTrace program={recording.program} activeId={blockId} />;
}
