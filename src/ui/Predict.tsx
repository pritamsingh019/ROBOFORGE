import { useState } from 'react';
import { predictionRecord } from '../learning/prediction';
import { diffRobots } from '../sim/params';
import { blocking, validateAll } from '../sim/validation';
import { useLab, type PredictedOutcome, type Prediction } from '../state/store';
import { Row } from './common';
import { PREDICTION } from './labels';

export function PredictPanel() {
  const prediction = useLab((s) => s.prediction);
  const setPrediction = useLab((s) => s.setPrediction);
  const run = useLab((s) => s.run);
  const last = useLab((s) => s.runs.findLast((r) => r.mission.id === s.mission.id));
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const runs = useLab((s) => s.runs);
  const mission = useLab((s) => s.mission);
  const record = predictionRecord(runs);
  const problem = blocking(validateAll(robot, program, mission))[0];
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
              onClick={() =>
                setPrediction({
                  reason: '',
                  time: null,
                  distance: null,
                  ...prediction,
                  outcome: o,
                })
              }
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
        <h2>
          Estimates <small>optional</small>
        </h2>
        <Estimate field="time" label="Finishes after" unit="s" />
        <Estimate field="distance" label="Distance driven" unit="m" />
      </section>
      <section className="actions">
        <button className="primary" disabled={!prediction || !!problem} onClick={run}>
          Run and compare
        </button>
        {problem && <p className="bad">{problem.message}</p>}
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
      {record.made > 0 && (
        <section>
          <h2>Your predictions in this project</h2>
          <dl className="rows">
            <Row label="Outcome correct">
              {record.correct} of {record.made}
            </Row>
            {record.meanTimeError !== null && (
              <Row label="Average time error">
                {record.meanTimeError.toFixed(1)} s over {record.timed}{' '}
                {record.timed === 1 ? 'run' : 'runs'}
              </Row>
            )}
          </dl>
        </section>
      )}
    </>
  );
}

function Estimate(p: { field: 'time' | 'distance'; label: string; unit: string }) {
  const prediction = useLab((s) => s.prediction);
  const setPrediction = useLab((s) => s.setPrediction);
  const [text, setText] = useState(prediction?.[p.field]?.toString() ?? '');
  const n = Number(text);
  const value = text.trim() !== '' && n > 0 && n <= 1000 ? n : null;
  const invalid = text.trim() !== '' && value === null;
  return (
    <div className="estimate">
      <span>{p.label}</span>
      <span className="param">
        <input
          className="num"
          inputMode="decimal"
          aria-label={`${p.label}, ${p.unit}`}
          aria-invalid={invalid}
          disabled={!prediction}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            const next = e.target.value.trim() !== '' && v > 0 && v <= 1000 ? v : null;
            if (prediction) setPrediction({ ...prediction, [p.field]: next } as Prediction);
          }}
        />
        {p.unit}
      </span>
      {invalid && <span className="field-note bad">Enter a number above 0.</span>}
    </div>
  );
}
