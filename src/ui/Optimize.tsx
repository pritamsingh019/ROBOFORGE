import { predictionMatches } from '../learning/progress';
import type { Metrics } from '../sim/metrics';
import { useLab, type Run } from '../state/store';
import { OUTCOME, PREDICTION } from './labels';
import { diffRobots } from './params';

export function RunsPanel() {
  const all = useLab((s) => s.runs);
  const missionId = useLab((s) => s.missionId);
  const activeId = useLab((s) => s.activeRunId);
  const baselineId = useLab((s) => s.baselineId);
  const { openRun, setBaseline, adoptRun, clearRuns, setStage } = useLab.getState();
  const runs = all.filter((r) => r.missionId === missionId).toReversed();
  if (runs.length === 0) {
    return (
      <section>
        <h2>Experiments</h2>
        <p className="muted">No finished runs for this mission yet.</p>
        <div className="actions inline">
          <button className="primary" onClick={() => setStage('predict')}>
            Make a prediction
          </button>
        </div>
      </section>
    );
  }
  return (
    <>
      <section>
        <h2>Experiments</h2>
        <ul className="runs">
          {runs.map((r) => {
            const o = OUTCOME[r.metrics.outcome];
            return (
              <li key={r.id} className={r.id === activeId ? 'active' : ''}>
                <button className="run-open" onClick={() => openRun(r.id)}>
                  <strong>
                    Run {r.n} <em className={o.tone}>{o.label}</em>
                  </strong>
                  <span>{r.finding}</span>
                  <span className="muted">
                    {r.prediction
                      ? `Predicted “${PREDICTION[r.prediction.outcome].short}”: ${predictionMatches(r.prediction, r.metrics) ? 'correct' : 'incorrect'}`
                      : 'No prediction made'}
                  </span>
                </button>
                <span className="run-tools">
                  <button
                    aria-pressed={r.id === baselineId}
                    disabled={r.id === activeId}
                    onClick={() => setBaseline(r.id === baselineId ? null : r.id)}
                  >
                    Compare
                  </button>
                  <button onClick={() => adoptRun(r.id)}>Edit from here</button>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="actions">
        <button className="primary" onClick={() => setStage('design')}>
          Refine design
        </button>
        <button onClick={() => confirm('Delete every saved run, for all missions?') && clearRuns()}>
          Delete all runs
        </button>
      </section>
    </>
  );
}

const METRICS: {
  label: string;
  value(m: Metrics): number;
  digits: number;
  unit: string;
}[] = [
  { label: 'Collisions', value: (m) => m.collisions, digits: 0, unit: '' },
  { label: 'Travel time', value: (m) => m.time, digits: 2, unit: 's' },
  { label: 'Path length', value: (m) => m.distance, digits: 2, unit: 'm' },
  { label: 'Final distance to beacon', value: (m) => m.targetError, digits: 2, unit: 'm' },
  { label: 'Mean route deviation', value: (m) => m.meanDeviation, digits: 3, unit: 'm' },
  { label: 'Max route deviation', value: (m) => m.maxDeviation, digits: 3, unit: 'm' },
];

export function ComparePanel() {
  const active = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const base = useLab((s) => s.runs.find((r) => r.id === s.baselineId));
  if (!active) {
    return (
      <section>
        <h2>Measured results</h2>
        <p className="muted">Select a run to see its measurements.</p>
      </section>
    );
  }
  const other = base && base.id !== active.id ? base : null;
  return (
    <>
      <section>
        <h2>Measured results</h2>
        <table className="data">
          <thead>
            <tr>
              <th />
              {other && <th>Run {other.n}</th>}
              <th>Run {active.n}</th>
              {other && <th>Change</th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Completed</th>
              {other && <td>{other.metrics.reachedTarget ? 'Yes' : 'No'}</td>}
              <td>{active.metrics.reachedTarget ? 'Yes' : 'No'}</td>
              {other && <td />}
            </tr>
            {METRICS.map((m) => {
              const a = m.value(active.metrics);
              const delta = other ? a - m.value(other.metrics) : 0;
              return (
                <tr key={m.label}>
                  <th>
                    {m.label}
                    {m.unit && <small> {m.unit}</small>}
                  </th>
                  {other && <td>{m.value(other.metrics).toFixed(m.digits)}</td>}
                  <td>{a.toFixed(m.digits)}</td>
                  {other && (
                    <td className="muted">
                      {Number(delta.toFixed(m.digits)) === 0
                        ? '0'
                        : `${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(m.digits)}`}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted">Deviation is measured from the dashed reference route.</p>
      </section>
      {other ? (
        <Differences from={other} to={active} />
      ) : (
        <section>
          <p className="muted">
            Choose Compare on another run to see the differences side by side.
          </p>
        </section>
      )}
      <Repeatability run={active} />
      {active.prediction?.reason && (
        <section>
          <h2>Your reasoning, run {active.n}</h2>
          <p>{active.prediction.reason}</p>
        </section>
      )}
    </>
  );
}

function Differences({ from, to }: { from: Run; to: Run }) {
  const changes = diffRobots(from.robot, to.robot);
  const programChanged = JSON.stringify(from.program) !== JSON.stringify(to.program);
  return (
    <section>
      <h2>What was changed</h2>
      <dl className="rows">
        {changes.map((c) => (
          <div key={c.label}>
            <dt>{c.label}</dt>
            <dd>
              {c.from} → {c.to}
            </dd>
          </div>
        ))}
        {programChanged && (
          <div>
            <dt>Program</dt>
            <dd>Edited</dd>
          </div>
        )}
      </dl>
      {changes.length === 0 && !programChanged && (
        <p className="muted">Nothing. Both runs used the same inputs.</p>
      )}
      {changes.length + Number(programChanged) > 1 && (
        <p className="muted">
          Several inputs changed together, so this pair cannot show which one caused the difference.
        </p>
      )}
    </section>
  );
}

function Repeatability({ run }: { run: Run }) {
  const verified = useLab((s) => s.verified);
  const verifyRun = useLab((s) => s.verifyRun);
  const result = verified?.id === run.id ? verified.hash : null;
  return (
    <section>
      <h2>Repeatability</h2>
      <dl className="rows">
        <div>
          <dt>Trace fingerprint</dt>
          <dd>{run.hash}</dd>
        </div>
        {result && (
          <div>
            <dt>Re-simulated</dt>
            <dd className={result === run.hash ? 'good' : 'bad'}>
              {result} {result === run.hash ? 'identical' : 'differs'}
            </dd>
          </div>
        )}
      </dl>
      <div className="actions inline">
        <button onClick={() => verifyRun(run.id)}>Re-simulate and check</button>
      </div>
    </section>
  );
}
