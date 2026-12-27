import { objectivesFor } from '../learning/progress';
import { derive, missingDrives } from '../sim/kinematics';
import { MISSIONS, getMission } from '../sim/missions';
import type { PayloadMount, RobotConfig } from '../sim/types';
import { useLab, type Part } from '../state/store';

type FittedKey = 'leftDriveFitted' | 'rightDriveFitted' | 'sensorFitted' | 'payloadFitted';
import { NumberInput } from './NumberInput';
import { PARTS, display, type ParamSpec } from './params';

export function MissionPanel() {
  const missionId = useLab((s) => s.missionId);
  const setMission = useLab((s) => s.setMission);
  const resetMission = useLab((s) => s.resetMission);
  const setStage = useLab((s) => s.setStage);
  const mission = getMission(missionId);
  const runs = useLab((s) => s.runs);
  const objectives = objectivesFor(missionId, runs);
  const progress = (id: string) => {
    const list = objectivesFor(id, runs);
    return `${list.filter((o) => o.done).length} of ${list.length}`;
  };
  return (
    <>
      <section>
        <h2>Mission</h2>
        <div className="choices" role="radiogroup" aria-label="Mission">
          {MISSIONS.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={m.id === missionId}
              onClick={() => m.id !== missionId && setMission(m.id)}
            >
              <strong>
                {m.name}
                <small>{progress(m.id)}</small>
              </strong>
              <span>{m.focus}</span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>Brief</h2>
        <p>{mission.brief}</p>
        <dl className="rows">
          <Row label="Objective">{mission.objective}</Row>
          <Row label="Arena">
            {mission.bounds.width} × {mission.bounds.depth} m
          </Row>
          <Row label="Target zone">{mission.target.radius} m radius</Row>
          <Row label="Time limit">{mission.timeLimit} s</Row>
        </dl>
      </section>
      <section>
        <h2>Learning objectives</h2>
        <ul className="objectives">
          {objectives.map((o) => (
            <li key={o.id} className={o.done ? 'done' : ''}>
              <i aria-hidden>{o.done ? '✓' : ''}</i>
              <span>
                {o.label}
                {o.done && <span className="sr"> (done)</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="actions">
        <button className="primary" onClick={() => setStage('construct')}>
          Construct rover
        </button>
        <button onClick={resetMission}>Reset to mission defaults</button>
      </section>
    </>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const COMPONENTS: { label: string; part: Part; fitted: FittedKey }[] = [
  { label: 'Left drive module', part: 'drivetrain', fitted: 'leftDriveFitted' },
  { label: 'Right drive module', part: 'drivetrain', fitted: 'rightDriveFitted' },
  { label: 'Range sensor', part: 'sensor', fitted: 'sensorFitted' },
  { label: 'Payload', part: 'payload', fitted: 'payloadFitted' },
];

export function AssemblyPanel() {
  const part = useLab((s) => s.part);
  const setPart = useLab((s) => s.setPart);
  const setStage = useLab((s) => s.setStage);
  const patch = useLab((s) => s.patchRobot);
  const robot = useLab((s) => s.robot);
  const summary: Record<FittedKey, string> = {
    leftDriveFitted: `${mm(robot.wheelDiameter)} wheel, ${robot.leftRpm} RPM`,
    rightDriveFitted: `${mm(robot.wheelDiameter)} wheel, ${robot.rightRpm} RPM`,
    sensorFitted: `${robot.sensorRange.toFixed(2)} m range, ${mm(robot.sensorHeight)} high`,
    payloadFitted: `${robot.payloadMass} kg, ${robot.payloadMount === 'deck' ? 'deck' : 'front rack'}`,
  };
  const fitAll = (on: boolean) =>
    patch(Object.fromEntries(COMPONENTS.map((c) => [c.fitted, on])) as Partial<RobotConfig>);
  const missing = missingDrives(robot);
  const mass = derive(robot).mass;
  const payload = robot.payloadFitted ? robot.payloadMass : 0;
  return (
    <>
      <section>
        <h2>Assembly</h2>
        <p className="muted">
          Drag parts in the 3D view: onto the chassis to fit them, along it to position them, or
          away to remove them.
        </p>
        <ul className="parts">
          <li className={part === 'chassis' ? 'active' : ''}>
            <button className="part-select" onClick={() => setPart('chassis')}>
              <strong>Chassis</strong>
              <span>
                {mm(robot.chassisLength)} × {mm(robot.chassisWidth)}
              </span>
            </button>
          </li>
          {COMPONENTS.map((c) => (
            <li key={c.fitted} className={c.part === part ? 'active' : ''}>
              <button className="part-select" onClick={() => setPart(c.part)}>
                <strong>{c.label}</strong>
                <span>{robot[c.fitted] ? summary[c.fitted] : 'On the bench'}</span>
              </button>
              <button
                aria-label={`${robot[c.fitted] ? 'Remove' : 'Fit'} ${c.label.toLowerCase()}`}
                onClick={() => {
                  setPart(c.part);
                  patch({ [c.fitted]: !robot[c.fitted] });
                }}
              >
                {robot[c.fitted] ? 'Remove' : 'Fit'}
              </button>
            </li>
          ))}
        </ul>
        <div className="actions inline">
          <button onClick={() => fitAll(false)}>Strip to chassis</button>
          <button onClick={() => fitAll(true)}>Fit everything</button>
        </div>
      </section>
      <section>
        <h2>Readiness</h2>
        <dl className="rows">
          <Row label="Drive">{missing.length > 0 ? `Needs ${missing.join(' and ')}` : 'Ready'}</Row>
          <Row label="Sensing">
            {robot.sensorFitted ? 'Ready' : 'None: the rover will drive blind'}
          </Row>
          <Row label="Mass">
            {(mass - payload).toFixed(1)} kg + {payload.toFixed(1)} kg payload
          </Row>
        </dl>
      </section>
      <section className="actions">
        <button
          className="primary"
          disabled={missing.length > 0}
          onClick={() => setStage('program')}
        >
          Write program
        </button>
      </section>
    </>
  );
}

const mm = (v: number) => `${Math.round(v * 1000)} mm`;

export function Inspector() {
  const part = useLab((s) => s.part);
  const spec = PARTS.find((p) => p.part === part)!;
  const mount = useLab((s) => s.robot.payloadMount);
  const patch = useLab((s) => s.patchRobot);
  return (
    <section>
      <h2>{spec.label}</h2>
      <p className="muted">{spec.note}</p>
      {spec.params.map((p) => (
        <ParamField key={p.key} spec={p} />
      ))}
      {part === 'payload' && (
        <div className="field">
          <span>Mount</span>
          <div className="segmented" role="group" aria-label="Payload mount">
            {(['deck', 'front'] as PayloadMount[]).map((m) => (
              <button key={m} aria-pressed={mount === m} onClick={() => patch({ payloadMount: m })}>
                {m === 'deck' ? 'Deck' : 'Front rack'}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ParamField({ spec }: { spec: ParamSpec }) {
  const value = useLab((s) => s.robot[spec.key]);
  const last = useLab((s) => s.runs.findLast((r) => r.missionId === s.missionId));
  const patch = useLab((s) => s.patchRobot);
  const scale = spec.scale ?? 1;
  const set = (v: number) => patch({ [spec.key]: Number(v.toFixed(4)) });
  const changed = last && last.robot[spec.key] !== value;
  return (
    <div className="field">
      <label htmlFor={spec.key}>{spec.label}</label>
      <span className="field-value">
        <NumberInput
          label={`${spec.label} value`}
          value={value * scale}
          min={spec.min * scale}
          max={spec.max * scale}
          onCommit={(v) => set(v / scale)}
        />
        <span className="unit">{spec.unit}</span>
      </span>
      <input
        id={spec.key}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        style={
          {
            '--fill': `${((value - spec.min) / (spec.max - spec.min)) * 100}%`,
          } as React.CSSProperties
        }
        onChange={(e) => set(Number(e.target.value))}
      />
      {changed && (
        <span className="field-note">
          Run {last.n} used {display(spec, last.robot[spec.key])} {spec.unit}
        </span>
      )}
    </div>
  );
}

/** Everything the kinematic model predicts from the configuration alone. */
export function DerivedPanel() {
  const robot = useLab((s) => s.robot);
  const d = derive(robot);
  const scaleMax = Math.max(d.braking, d.bumperMargin ?? 0, 0.5) * 1.1;
  const pct = (v: number) => `${(Math.max(0, v) / scaleMax) * 100}%`;
  return (
    <section>
      <h2>Calculated motion</h2>
      <dl className="rows">
        <Row label="Wheel speed, left">{d.vl.toFixed(3)} m/s</Row>
        <Row label="Wheel speed, right">{d.vr.toFixed(3)} m/s</Row>
        <Row label="Forward speed">{d.speed.toFixed(3)} m/s</Row>
        <Row label="Path">
          {d.turnRadius === null
            ? 'Straight'
            : `${Math.abs(d.turnRadius).toFixed(2)} m arc ${d.turnRadius > 0 ? 'left' : 'right'}`}
        </Row>
        <Row label="Acceleration limit">{d.accel.toFixed(2)} m/s²</Row>
      </dl>
      <div className="envelope">
        <div>
          <span>Stopping distance</span>
          <b>{d.braking.toFixed(2)} m</b>
          <i style={{ width: pct(d.braking), background: 'var(--blue)' }} />
        </div>
        <div>
          <span>Sensor reach past bumper</span>
          <b>{d.bumperMargin === null ? 'No sensor' : `${d.bumperMargin.toFixed(2)} m`}</b>
          <i style={{ width: pct(d.bumperMargin ?? 0), background: 'var(--teal)' }} />
        </div>
      </div>
    </section>
  );
}
