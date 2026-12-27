import { useState } from 'react';
import { missingDrives } from '../sim/kinematics';
import { useLab, type PredictedOutcome } from '../state/store';
import { PREDICTION } from './labels';
import { diffRobots } from './params';

export function PredictPanel() {
  const prediction = useLab((s) => s.prediction);
  const setPrediction = useLab((s) => s.setPrediction);
  const run = useLab((s) => s.run);
  const [timeText, setTimeText] = useState(prediction?.time?.toString() ?? '');
  const last = useLab((s) => s.runs.findLast((r) => r.missionId === s.missionId));
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const missing = missingDrives(robot);
  const changes = last ? diffRobots(last.robot, robot) : [];
  const programChanged = last && JSON.stringify(last.program) !== JSON.stringify(program);

  return (
    <>
      <section>
        <h2>What will happen?</h2>
        <div className="choices" role="radiogroup" aria-label="Predicted outcome">
          {(Object.keys(PREDICTION) as PredictedOutcome[]).map((o) => (
            <button
              key={o}
              role="radio"
              aria-checked={prediction?.outcome === o}
              onClick={() => setPrediction({ reason: '', time: null, ...prediction, outcome: o })}
            >
              <strong>{PREDICTION[o].label}</strong>
            </button>
          ))}
        </div>
        <label className="reason">
          Why? Use the calculated motion if it helps.
          <textarea
            rows={3}
            maxLength={280}
            disabled={!prediction}
            placeholder={prediction ? 'The stopping distance is…' : 'Choose an outcome first'}
            value={prediction?.reason ?? ''}
            onChange={(e) => prediction && setPrediction({ ...prediction, reason: e.target.value })}
          />
        </label>
      </section>
      <section>
        <div className="estimate">
          <span>Finishes after (optional)</span>
          <span className="param">
            <input
              className="num"
              inputMode="decimal"
              aria-label="Estimated finish time in seconds"
              disabled={!prediction}
              value={timeText}
              onChange={(e) => {
                setTimeText(e.target.value);
                const t = Number(e.target.value);
                const time = e.target.value.trim() !== '' && t > 0 ? t : null;
                if (prediction) setPrediction({ ...prediction, time });
              }}
            />
            s
          </span>
        </div>
      </section>
      {last && (
        <section>
          <h2>Changed since run {last.n}</h2>
          {changes.length === 0 && !programChanged ? (
            <p className="muted">
              Nothing. The result will be identical, because the simulation is deterministic.
            </p>
          ) : (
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
          )}
        </section>
      )}
      <section className="actions">
        <button className="primary" disabled={!prediction || missing.length > 0} onClick={run}>
          Run experiment
        </button>
        {missing.length > 0 && <p className="warn">Fit the {missing.join(' and ')} first.</p>}
      </section>
    </>
  );
}
