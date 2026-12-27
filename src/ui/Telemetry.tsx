import { dist, deg } from '../sim/geometry';
import { BEAM_ANGLES_DEG } from '../sim/kinematics';
import { findBlock } from '../sim/diagnostics';
import { frameAt } from '../state/frames';
import { useLab } from '../state/store';
import { Row } from './Design';
import { OUTCOME } from './labels';

export function Telemetry() {
  const recording = useLab((s) => s.recording);
  const cursor = useLab((s) => s.cursor);
  const status = useLab((s) => s.status);
  if (!recording) {
    return (
      <section>
        <h2>Telemetry</h2>
        <p className="muted">No recording yet. Run an experiment to see live robot state.</p>
      </section>
    );
  }
  const f = frameAt(recording.frames, cursor);
  const { robot, mission } = recording;
  const block = findBlock(recording.program, f.blockId);
  const obstacle = mission.obstacles.find((o) => o.id === f.nearest.id);
  const atEnd = f === recording.frames.at(-1);
  // Ground speed comes from recorded displacement, so it is zero while wheels slip.
  const i = recording.frames.indexOf(f);
  const before = recording.frames[i - 1];
  const ground = before ? (f.travelled - before.travelled) / (f.t - before.t) : 0;
  const contacts = recording.events.filter((e) => e.type === 'collision' && e.t <= f.t).length;
  const state =
    atEnd && recording.outcome
      ? OUTCOME[recording.outcome].label
      : f.contactId
        ? 'In contact'
        : 'Under way';
  const heading = ((((deg(f.th) + 180) % 360) + 360) % 360) - 180;

  return (
    <>
      <section>
        <h2>{status === 'finished' ? 'State at cursor' : 'Live telemetry'}</h2>
        <dl className="rows">
          <Row label="Mission clock">{f.t.toFixed(2)} s</Row>
          <Row label="Mission state">{state}</Row>
          <Row label="Position x, y">
            {f.x.toFixed(2)}, {f.y.toFixed(2)} m
          </Row>
          <Row label="Heading">{(Math.round(heading * 10) / 10 + 0).toFixed(1)}°</Row>
          <Row label="Ground speed">{ground.toFixed(2)} m/s</Row>
          <Row label="Distance travelled">{f.travelled.toFixed(2)} m</Row>
          <Row label="To beacon">{dist(f, mission.target).toFixed(2)} m</Row>
          <Row label="Collisions">{contacts}</Row>
        </dl>
      </section>
      <section>
        <h2>Wheel speeds</h2>
        <table className="data">
          <thead>
            <tr>
              <th />
              <th>Command</th>
              <th>Actual</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>
                <i className="swatch" style={{ background: 'var(--blue)' }} /> Left
              </th>
              <td>{f.cmdL.toFixed(2)}</td>
              <td>{f.vl.toFixed(2)} m/s</td>
            </tr>
            <tr>
              <th>
                <i className="swatch" style={{ background: 'var(--teal)' }} /> Right
              </th>
              <td>{f.cmdR.toFixed(2)}</td>
              <td>{f.vr.toFixed(2)} m/s</td>
            </tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Range sensor</h2>
        <div className="beams" aria-label="Beam readings">
          {f.rays.map((r, i) => (
            <div key={i}>
              <span>
                {BEAM_ANGLES_DEG[i]! > 0 ? `+${BEAM_ANGLES_DEG[i]}` : BEAM_ANGLES_DEG[i]}°
              </span>
              <i>
                <b
                  className={r.d === null ? '' : 'hit'}
                  style={{ width: `${((r.d ?? robot.sensorRange) / robot.sensorRange) * 100}%` }}
                />
              </i>
              <span>{r.d === null ? 'clear' : `${r.d.toFixed(2)} m`}</span>
            </div>
          ))}
        </div>
        <dl className="rows">
          <Row label="Nearest">{obstacle?.label ?? 'Nothing in range'}</Row>
          <Row label="Active block">{block ? BLOCK_NAMES[block.kind] : 'None'}</Row>
        </dl>
      </section>
    </>
  );
}

export const BLOCK_NAMES = {
  forward: 'Move forward',
  reverse: 'Reverse',
  turn: 'Turn',
  stop: 'Stop',
  wait: 'Wait',
  ifObstacle: 'If obstacle',
  repeat: 'Repeat',
} as const;
