import { useState } from 'react';
import type { Diagnosis } from '../sim/diagnostics';
import type { Recording, SimEvent } from '../sim/types';
import { useLab } from '../state/store';
import { OUTCOME } from './labels';
import { BLOCK_NAMES } from './Telemetry';
import { reviewPrediction } from '../learning/prediction';
import { PREDICTION } from './labels';
import { download } from './common';
import { recordingToCsv } from '../state/project';

export function NoRecording({ what }: { what: string }) {
  const setStage = useLab((s) => s.setStage);
  const running = useLab((s) => s.status === 'running' || s.status === 'paused');
  return (
    <section>
      <h2>{running ? 'Experiment in progress' : 'Nothing recorded yet'}</h2>
      <p className="muted">
        {running
          ? `${what} becomes available when the run ends.`
          : `${what} works from a finished run. Make a prediction and run the experiment first.`}
      </p>
      {!running && (
        <div className="actions inline">
          <button className="primary" onClick={() => setStage('predict')}>
            Make a prediction
          </button>
        </div>
      )}
    </section>
  );
}

export function ForensicsPanel() {
  const recording = useLab((s) => s.recording);
  const diagnoses = useLab((s) => s.diagnoses);
  const status = useLab((s) => s.status);
  const [index, setIndex] = useState(0);
  if (!recording || status !== 'finished') return <NoRecording what="Forensic analysis" />;
  const current = diagnoses[index] ?? diagnoses[0];
  return (
    <>
      {diagnoses.length > 1 && (
        <div className="segmented wide" role="group" aria-label="Findings">
          {diagnoses.map((d, i) => (
            <button key={d.code + i} aria-pressed={d === current} onClick={() => setIndex(i)}>
              Finding {i + 1}
            </button>
          ))}
        </div>
      )}
      {current && <Finding d={current} />}
      <PredictionSection />
      <Reflection />
      <EventLog recording={recording} />
    </>
  );
}

function Finding({ d }: { d: Diagnosis }) {
  const seek = useLab((s) => s.seek);
  const applyCorrection = useLab((s) => s.applyCorrection);
  const setStage = useLab((s) => s.setStage);
  return (
    <article className={`finding ${d.severity}`}>
      <header>
        <h2>{d.title}</h2>
      </header>
      <h3>Evidence</h3>
      <table className="evidence">
        <tbody>
          {d.evidence.map((e) => (
            <tr key={e.label}>
              <th>{e.label}</th>
              <td>
                {e.value}
                {e.source === 'derived' && <small> derived</small>}
              </td>
              <td>
                {e.t !== undefined && (
                  <button className="time" onClick={() => seek(e.t!)} title="Show this moment">
                    {e.t.toFixed(2)} s
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Root cause</h3>
      <p>{d.rootCause}</p>
      <h3>Principle: {d.principle.name}</h3>
      <p>{d.principle.text}</p>
      {d.principle.formula && <code>{d.principle.formula}</code>}
      <h3>Corrective action</h3>
      <p>{d.corrective}</p>
      <h3>Follow-up experiment</h3>
      <p>{d.followUp}</p>
      <div className="actions inline">
        {d.patch ? (
          <button className="primary" onClick={() => applyCorrection(d.patch!)}>
            Apply correction and predict
          </button>
        ) : d.severity !== 'pass' ? (
          <button
            className="primary"
            onClick={() => {
              applyCorrection({}, 'program');
            }}
          >
            Edit this program
          </button>
        ) : null}
        <button onClick={() => setStage('optimize')}>Compare runs</button>
      </div>
    </article>
  );
}

function PredictionSection() {
  const run = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const review = run && reviewPrediction(run);
  if (!run || !review) return null;
  return (
    <section>
      <h2>Prediction against result</h2>
      <p>
        You predicted “{PREDICTION[run.prediction!.outcome].short}”. The run{' '}
        <strong className={review.matched ? 'good' : 'bad'}>
          {review.matched ? 'agreed' : 'disagreed'}
        </strong>
        .
      </p>
      {review.estimates.length > 0 && (
        <table className="data">
          <thead>
            <tr>
              <th />
              <th>Predicted</th>
              <th>Measured</th>
              <th>Error</th>
            </tr>
          </thead>
          <tbody>
            {review.estimates.map((e) => (
              <tr key={e.label}>
                <th>{e.label}</th>
                <td>
                  {e.predicted.toFixed(1)} {e.unit}
                </td>
                <td>
                  {e.measured.toFixed(1)} {e.unit}
                </td>
                <td>
                  {e.predicted >= e.measured ? '+' : '−'}
                  {Math.abs(e.predicted - e.measured).toFixed(1)} {e.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {review.explanation.map((t) => (
        <p key={t}>{t}</p>
      ))}
    </section>
  );
}

function Reflection() {
  const run = useLab((s) => s.runs.find((r) => r.id === s.activeRunId));
  const reflect = useLab((s) => s.reflect);
  if (!run) return null;
  return (
    <section>
      <label className="stacked">
        <h2>Your conclusion</h2>
        What did this run show, and what would you test next?
        <textarea
          rows={3}
          maxLength={600}
          value={run.reflection}
          onChange={(e) => reflect(run.id, e.target.value)}
        />
      </label>
    </section>
  );
}

function describe(e: SimEvent, rec: Recording): { text: string; tone?: string } | null {
  const name = (id: string) => rec.mission.obstacles.find((o) => o.id === id)?.label ?? id;
  switch (e.type) {
    case 'mission-start':
      return { text: 'Mission started' };
    case 'instruction':
      return { text: BLOCK_NAMES[e.kind] };
    case 'condition':
      return e.result
        ? { text: `Obstacle check true at ${e.distance!.toFixed(2)} m`, tone: 'warn' }
        : { text: 'Obstacle check false' };
    case 'detected':
      return { text: `${name(e.obstacleId)} detected at ${e.distance.toFixed(2)} m`, tone: 'warn' };
    case 'cleared':
      return { text: `${name(e.obstacleId)} left view` };
    case 'collision':
      return {
        text: `Collision with ${name(e.obstacleId)} at ${e.speed.toFixed(2)} m/s`,
        tone: 'bad',
      };
    case 'mission-end':
      return {
        text: `${OUTCOME[e.outcome].label} (${e.reason.replaceAll('-', ' ')})`,
        tone: OUTCOME[e.outcome].tone,
      };
  }
}

/** Repeated control-loop passes would bury the interesting events. */
function isRoutine(e: SimEvent, i: number, all: SimEvent[]): boolean {
  if (e.type === 'condition') return !e.result;
  const before = all.slice(0, i).findLast((x) => x.type === 'instruction');
  return e.type === 'instruction' && before?.type === 'instruction' && before.blockId === e.blockId;
}

function EventLog({ recording }: { recording: Recording }) {
  const seek = useLab((s) => s.seek);
  const cursor = useLab((s) => s.cursor);
  const [all, setAll] = useState(false);
  const events = all ? recording.events : recording.events.filter((e, i, l) => !isRoutine(e, i, l));
  const currentIndex = events.findLastIndex((e) => e.t <= cursor + 1e-9);
  return (
    <section>
      <h2>
        Event log
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Include repeats
        </label>
      </h2>
      <ol className="log">
        {events.map((e, i) => {
          const d = describe(e, recording)!;
          return (
            <li key={i}>
              <button aria-current={i === currentIndex} onClick={() => seek(e.t)}>
                <span>{e.t.toFixed(2)}</span>
                <span className={d.tone}>{d.text}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="actions inline">
        <button onClick={() => download('recording.csv', recordingToCsv(recording), 'text/csv')}>
          Export recording as CSV
        </button>
      </div>
    </section>
  );
}
