import { dist, deg, rad } from '../sim/geometry';
import { effectiveRange } from '../sim/kinematics';
import { batterySpec, sensorSpec } from '../sim/registry';
import { findBlock } from '../sim/diagnostics';
import { frameAt } from '../state/frames';
import { useLab } from '../state/store';
import type { Frame, RobotConfig } from '../sim/types';
import { Row } from './common';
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
  const pack = batterySpec(robot.battery);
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
          <Row label="Energy drawn (model)">
            {f.energy.toFixed(0)} J, {((f.energy / 3600 / pack.capacityWh) * 100).toFixed(2)}%
          </Row>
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
              <th>Encoder</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>
                <i className="swatch" style={{ background: 'var(--blue)' }} /> Left
              </th>
              <td>{f.cmdL.toFixed(2)}</td>
              <td>{f.vl.toFixed(2)} m/s</td>
              <td>{f.encL.toFixed(2)} m</td>
            </tr>
            <tr>
              <th>
                <i className="swatch" style={{ background: 'var(--teal)' }} /> Right
              </th>
              <td>{f.cmdR.toFixed(2)}</td>
              <td>{f.vr.toFixed(2)} m/s</td>
              <td>{f.encR.toFixed(2)} m</td>
            </tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Range sensor</h2>
        <BeamPlot f={f} robot={robot} />
        <dl className="rows">
          <Row label="Nearest">
            {obstacle ? `${obstacle.label}, ${f.nearest.d!.toFixed(2)} m` : 'Nothing in range'}
          </Row>
          <Row label="Active block">{block ? BLOCK_NAMES[block.kind] : 'None'}</Row>
        </dl>
      </section>
    </>
  );
}

/** Beams seen from above, forward up. Amber beams have a return. */
function BeamPlot({ f, robot }: { f: Frame; robot: RobotConfig }) {
  if (!robot.sensorFitted) return <p className="muted">No sensor is fitted.</p>;
  const { beams } = sensorSpec(robot.sensor);
  const range = effectiveRange(robot);
  const R = 112;
  const end = (i: number, d: number): [number, number] => {
    const a = rad(beams[i]! + robot.sensorYawDeg);
    return [-Math.sin(a) * d * R, -Math.cos(a) * d * R];
  };
  const hits = f.rays.filter((r) => r.d !== null).length;
  return (
    <svg
      className="beam-plot"
      viewBox={`-130 ${-R - 14} 260 ${robot.sensorYawDeg === 0 ? R + 24 : 2 * R + 28}`}
      role="img"
      aria-label={`${hits} of ${beams.length} beams have a return`}
    >
      {[0.5, 1].map((k) => (
        <g key={k}>
          <circle r={R * k} className="ring" />
          <text x={4} y={-R * k - 3}>
            {(range * k).toFixed(2)} m
          </text>
        </g>
      ))}
      {f.rays.map((r, i) => {
        const [x, y] = end(i, r.d === null ? 1 : r.d / range);
        return (
          <g key={beams[i]} className={r.d === null ? 'clear' : 'hit'}>
            <line x2={x} y2={y} />
            {r.d !== null && <circle cx={x} cy={y} r={4} />}
          </g>
        );
      })}
      <path d="M-6 6L0-8 6 6z" className="origin" />
    </svg>
  );
}

export const BLOCK_NAMES = {
  forward: 'Forward',
  reverse: 'Reverse',
  turn: 'Turn',
  stop: 'Stop',
  wait: 'Wait',
  ifObstacle: 'If obstacle',
  repeat: 'Repeat',
} as const;
