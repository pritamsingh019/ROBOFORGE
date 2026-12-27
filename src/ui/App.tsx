import { useEffect } from 'react';
import { STAGES, isReviewStage, useLab, type Stage } from '../state/store';
import { frameAt } from '../state/frames';
import { AssemblyPanel } from './Construct';
import { MissionPanel } from './Design';
import { ForensicsPanel, NoRecording } from './Forensics';
import { DerivedPanel, Inspector, IssuesPanel } from './Inspector';
import { Icon } from './icons';
import { PANEL, useLayout } from './layout';
import { Learn } from './Learn';
import { ComparePanel, OptimizePanel } from './Optimize';
import { PredictPanel } from './Predict';
import { ProgramEditor, ProgramTrace } from './ProgramPanel';
import { StatusBar } from './StatusBar';
import { SweepResults, useSweep } from './Sweep';
import { Telemetry } from './Telemetry';
import { TimelineDock } from './Timeline';
import { TopBar } from './TopBar';
import { Viewport } from './Viewport';

export const STAGE_LABEL: Record<Stage, string> = {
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
  const { left, right, leftOpen, rightOpen, rightTab, set } = useLayout();
  useShortcuts();
  const columns = `72px ${leftOpen ? `${left}px` : '0px'} minmax(0, 1fr) ${rightOpen ? `${right}px` : '0px'}`;
  return (
    <div className="app" style={{ '--columns': columns } as React.CSSProperties}>
      <TopBar />
      <StageRail />
      {leftOpen && (
        <aside className="dock left" aria-label={STAGE_LABEL[stage]}>
          <header className="dock-head">
            <h1>{STAGE_LABEL[stage]}</h1>
          </header>
          <div className="dock-body" key={stage}>
            <LeftPanel stage={stage} />
          </div>
          <Resizer side="left" />
        </aside>
      )}
      <Viewport />
      {rightOpen && (
        <aside className="dock right" aria-label="Inspector and learning">
          <div className="dock-head tabs" role="tablist">
            {(['inspector', 'learn'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={rightTab === t}
                onClick={() => set({ rightTab: t })}
              >
                <Icon name={t} size={16} />
                {t === 'learn' ? 'Learn' : isReviewStage(stage) ? 'Data' : 'Inspector'}
              </button>
            ))}
          </div>
          <div className="dock-body" key={rightTab + stage} role="tabpanel">
            {rightTab === 'learn' ? <Learn /> : <RightPanel stage={stage} />}
          </div>
          <Resizer side="right" />
        </aside>
      )}
      {isReviewStage(stage) && <TimelineDock />}
      <StatusBar />
    </div>
  );
}

function StageRail() {
  const stage = useLab((s) => s.stage);
  const setStage = useLab((s) => s.setStage);
  return (
    <nav className="rail" aria-label="Workflow">
      {STAGES.map((s) => (
        <button key={s} aria-current={s === stage ? 'step' : undefined} onClick={() => setStage(s)}>
          <Icon name={s} size={22} />
          {STAGE_LABEL[s]}
        </button>
      ))}
    </nav>
  );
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
      return <OptimizePanel />;
  }
}

function RightPanel({ stage }: { stage: Stage }) {
  const sweeping = useSweep((s) => s.tab === 'sweep');
  if (stage === 'optimize') return sweeping ? <SweepResults /> : <ComparePanel />;
  if (isReviewStage(stage)) return <Telemetry />;
  const editing = stage === 'design' || stage === 'construct';
  return (
    <>
      {editing && <Inspector />}
      <DerivedPanel />
      <IssuesPanel />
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

function Resizer({ side }: { side: 'left' | 'right' }) {
  const width = useLayout((s) => s[side]);
  const set = useLayout((s) => s.set);
  const clampWidth = (w: number) => Math.round(Math.min(PANEL.max, Math.max(PANEL.min, w)));
  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} panel`}
      aria-valuemin={PANEL.min}
      aria-valuemax={PANEL.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const w = side === 'left' ? e.clientX - 72 : window.innerWidth - e.clientX;
        set({ [side]: clampWidth(w) });
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (step) set({ [side]: clampWidth(width + (side === 'left' ? step : -step)) });
      }}
    />
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches('input:not([type=range]), textarea, select');
      if (typing || !(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const s = useLab.getState();
      if (key === 'z') (e.shiftKey ? s.redo : s.undo)();
      else if (key === 'y') s.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
