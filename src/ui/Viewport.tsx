import { predictionMatches } from '../learning/progress';
import { useEffect, useRef, useState } from 'react';
import { LabScene } from '../scene/LabScene';
import { advanceLab, isReviewStage, useLab, type CameraMode } from '../state/store';
import { IconButton } from './common';
import { Icon } from './icons';
import { OUTCOME, PREDICTION } from './labels';

const CAMERAS: { mode: CameraMode; label: string }[] = [
  { mode: 'rover', label: 'Rover' },
  { mode: 'orbit', label: 'Arena' },
  { mode: 'chase', label: 'Follow' },
  { mode: 'top', label: 'Plan' },
];

export function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let scene: LabScene | null = null;
    try {
      scene = new LabScene(host.current!);
    } catch (e) {
      console.error(e);
      setError(
        '3D view unavailable: this browser could not start WebGL. The simulation still runs.',
      );
    }
    let handle = 0;
    let previous = performance.now();
    const loop = (now: number) => {
      const dt = Math.max(0, now - previous) / 1000;
      previous = now;
      advanceLab(dt);
      scene?.update(useLab.getState(), now / 1000, Math.min(dt, 0.1));
      handle = requestAnimationFrame(loop);
    };
    handle = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(handle);
      scene?.dispose();
    };
  }, []);

  return (
    <main className="viewport" aria-label="Simulation environment">
      <div ref={host} className="viewport-canvas" />
      {error && <p className="viewport-error">{error}</p>}
      <Overlay />
      <Toast />
    </main>
  );
}

function Overlay() {
  const stage = useLab((s) => s.stage);
  const camera = useLab((s) => s.camera);
  const setCamera = useLab((s) => s.setCamera);
  const hasBaseline = useLab((s) => s.baseline !== null && s.status === 'finished');
  const mission = useLab((s) => (isReviewStage(s.stage) && s.recording?.mission) || s.mission);
  const editing = useLab((s) => s.arenaEditing);
  const review = isReviewStage(stage);
  const exploded = useLab((s) => s.exploded);
  const setExploded = useLab((s) => s.setExploded);

  return (
    <>
      <div className="view-title">
        <strong>{mission.name}</strong>
        <span>{mission.objective}</span>
      </div>
      {stage !== 'construct' && (
        <div className="segmented view-cameras" role="group" aria-label="Camera">
          {CAMERAS.map((c) => (
            <button key={c.mode} aria-pressed={camera === c.mode} onClick={() => setCamera(c.mode)}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      {stage === 'construct' && (
        <div className="segmented view-cameras" role="group" aria-label="Assembly view">
          <button aria-pressed={exploded} onClick={() => setExploded(true)}>
            Exploded
          </button>
          <button aria-pressed={!exploded} onClick={() => setExploded(false)}>
            Assembled
          </button>
        </div>
      )}
      <ul className="view-legend">
        {review ? (
          <>
            <Key color="var(--cyan)">Recorded path</Key>
            {hasBaseline && <Key color="#8b9bb0">Comparison run</Key>}
          </>
        ) : stage === 'construct' ? (
          <li>
            {exploded
              ? 'Click a component to inspect it'
              : 'Drag parts to fit, move or remove them'}
          </li>
        ) : editing ? (
          <li>Drag items to move them. They snap to 50 mm.</li>
        ) : camera === 'rover' ? (
          <li>Click a component to inspect it. Drag to orbit, scroll to zoom.</li>
        ) : (
          <>
            <Key color="var(--cyan)">Sensor coverage</Key>
            <Key color="var(--blue)">Stopping distance</Key>
          </>
        )}
        {camera !== 'rover' && stage !== 'construct' && <Key dashed>Reference route</Key>}
      </ul>
      {review && <Verdict />}
    </>
  );
}

function Key(p: { color?: string; dashed?: boolean; children: string }) {
  return (
    <li>
      <i className={p.dashed ? 'swatch dashed' : 'swatch'} style={{ background: p.color }} />
      {p.children}
    </li>
  );
}

function Verdict() {
  const run = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const stage = useLab((s) => s.stage);
  const setStage = useLab((s) => s.setStage);
  if (!run || stage !== 'simulate') return null;
  const o = OUTCOME[run.metrics.outcome];
  return (
    <div className={`verdict ${o.tone}`} role="status">
      <div>
        <strong>{o.label}</strong>
        <p>{run.finding}</p>
        {run.prediction && (
          <p className="muted">
            You predicted “{PREDICTION[run.prediction.outcome].short}”.{' '}
            {predictionMatches(run.prediction, run.metrics)
              ? 'The run agreed.'
              : 'The run disagreed.'}
          </p>
        )}
      </div>
      <button className="primary" onClick={() => setStage('investigate')}>
        Investigate
      </button>
    </div>
  );
}

function Toast() {
  const notice = useLab((s) => s.notice);
  const dismiss = useLab((s) => s.dismissNotice);
  useEffect(() => {
    // Problems stay until dismissed.
    if (!notice || notice.tone === 'bad') return;
    const timer = setTimeout(dismiss, 6000);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);
  return (
    <div className="toast-area" role="status">
      {notice && (
        <div className={`toast ${notice.tone}`}>
          <Icon name={notice.tone === 'bad' ? 'error' : 'check'} />
          <span>{notice.text}</span>
          <IconButton icon="close" label="Dismiss" onClick={dismiss} />
        </div>
      )}
    </div>
  );
}
