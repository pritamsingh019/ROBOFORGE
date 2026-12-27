import { missingDrives } from '../sim/kinematics';
import { useLab } from '../state/store';
import { Timeline } from './Timeline';

export function Console() {
  const status = useLab((s) => s.status);
  const replaying = useLab((s) => s.replaying);
  const speed = useLab((s) => s.speed);
  const cursor = useLab((s) => s.cursor);
  const { run, togglePause, abort, stepOnce, toggleReplay, setSpeed } = useLab.getState();
  const missing = useLab((s) => missingDrives(s.robot).length > 0);
  const active = status === 'running' || status === 'paused';

  return (
    <footer className="console" aria-label="Simulation control">
      <div className="transport">
        <output>
          {cursor.toFixed(2)}
          <small> s</small>
        </output>
        <div className="buttons">
          {active ? (
            <>
              <button className="primary" onClick={togglePause}>
                {status === 'running' ? 'Pause' : 'Resume'}
              </button>
              <button disabled={status !== 'paused'} onClick={stepOnce} title="Advance 0.1 s">
                Step
              </button>
              <button onClick={abort}>Abort</button>
            </>
          ) : (
            <>
              <button
                className="primary"
                onClick={run}
                disabled={missing}
                title={missing ? 'Fit both drive modules first' : undefined}
              >
                Run
              </button>
              <button disabled={status !== 'finished'} onClick={toggleReplay}>
                {replaying ? 'Pause replay' : 'Replay'}
              </button>
            </>
          )}
        </div>
        <div className="segmented" role="group" aria-label="Playback speed">
          {[0.5, 1, 2, 4].map((v) => (
            <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(v)}>
              {v}×
            </button>
          ))}
        </div>
      </div>
      <Timeline />
    </footer>
  );
}
