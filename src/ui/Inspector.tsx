import { useMemo } from 'react';
import { derive, massBreakdown } from '../sim/kinematics';
import { PARTS, display, maxFor, type ParamSpec, type Part } from '../sim/params';
import { BATTERIES, CHASSIS, MOTORS, SENSORS } from '../sim/registry';
import { validateAll, validateRobot } from '../sim/validation';
import { useLab } from '../state/store';
import { Row, Segmented } from './common';
import { Icon } from './icons';
import { NumberInput } from './NumberInput';

type ComponentKey = 'chassis' | 'motor' | 'battery' | 'sensor';

/** Catalogue shown for each part, with the figures that matter when choosing. */
const CATALOGUE: Partial<
  Record<
    Part,
    { key: ComponentKey; items: { id: string; name: string; summary: string; facts: string }[] }
  >
> = {
  chassis: {
    key: 'chassis',
    items: CHASSIS.map((c) => ({ ...c, facts: `${c.density} kg/m²` })),
  },
  drivetrain: {
    key: 'motor',
    items: MOTORS.map((m) => ({
      ...m,
      facts: `${m.torqueLimit} N·m, ${m.noLoadRpm} RPM no-load, ${m.mass} kg each`,
    })),
  },
  battery: {
    key: 'battery',
    items: BATTERIES.map((b) => ({ ...b, facts: `${b.capacityWh} Wh, ${b.mass} kg` })),
  },
  sensor: {
    key: 'sensor',
    items: SENSORS.map((s) => ({
      ...s,
      facts: `${s.beams.length} ${s.beams.length === 1 ? 'beam' : 'beams'}, up to ${s.maxRange} m, ${s.mass} kg`,
    })),
  },
};

export function Inspector() {
  const part = useLab((s) => s.part);
  const robot = useLab((s) => s.robot);
  const { setPart, patchRobot } = useLab.getState();
  const spec = PARTS.find((p) => p.part === part)!;
  const catalogue = CATALOGUE[part];
  return (
    <>
      <div className="part-tabs" role="tablist" aria-label="Component">
        {PARTS.map((p) => (
          <button
            key={p.part}
            role="tab"
            aria-selected={p.part === part}
            onClick={() => setPart(p.part)}
          >
            <Icon name={p.part} size={20} />
            {p.label}
          </button>
        ))}
      </div>
      <section>
        <p className="muted">{spec.note}</p>
        {catalogue && (
          <div className="choices" role="radiogroup" aria-label={`${spec.label} type`}>
            {catalogue.items.map((item) => (
              <button
                key={item.id}
                role="radio"
                aria-checked={robot[catalogue.key] === item.id}
                onClick={() => patchRobot({ [catalogue.key]: item.id })}
              >
                <strong>{item.name}</strong>
                <span>{item.summary}</span>
                <span className="facts">{item.facts}</span>
              </button>
            ))}
          </div>
        )}
        {spec.params.map((p) => (
          <ParamField key={p.key} spec={p} />
        ))}
        {part === 'payload' && (
          <div className="field">
            <span>Mount</span>
            <Segmented
              label="Payload mount"
              value={robot.payloadMount}
              options={[
                { value: 'deck', label: 'Deck' },
                { value: 'front', label: 'Front rack' },
              ]}
              onChange={(payloadMount) => patchRobot({ payloadMount })}
            />
          </div>
        )}
      </section>
    </>
  );
}

function ParamField({ spec }: { spec: ParamSpec }) {
  const robot = useLab((s) => s.robot);
  const last = useLab((s) => s.runs.findLast((r) => r.mission.id === s.mission.id));
  const patch = useLab((s) => s.patchRobot);
  const value = robot[spec.key];
  const max = maxFor(spec, robot);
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
          max={max * scale}
          onCommit={(v) => set(v / scale)}
        />
        <span className="unit">{spec.unit}</span>
      </span>
      <input
        id={spec.key}
        type="range"
        min={spec.min}
        max={max}
        step={spec.step}
        value={value}
        style={
          { '--fill': `${((value - spec.min) / (max - spec.min)) * 100}%` } as React.CSSProperties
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

const MASS_LABEL: Record<keyof ReturnType<typeof massBreakdown>, string> = {
  chassis: 'Chassis',
  electronics: 'Electronics',
  drives: 'Drives',
  battery: 'Battery',
  sensor: 'Sensor',
  payload: 'Payload',
};

/** Everything the motion model predicts from the configuration alone. */
export function DerivedPanel() {
  const robot = useLab((s) => s.robot);
  const d = derive(robot);
  const masses = massBreakdown(robot);
  const scaleMax = Math.max(d.braking, d.bumperMargin ?? 0, 0.5) * 1.1;
  const pct = (v: number) => `${(Math.max(0, v) / scaleMax) * 100}%`;
  return (
    <section>
      <h2>Calculated behaviour</h2>
      <div className="envelope">
        <div>
          <span>Stopping distance</span>
          <b>{d.braking.toFixed(2)} m</b>
          <i style={{ width: pct(d.braking), background: 'var(--blue)' }} />
        </div>
        <div>
          <span>Sensor reach past the bumper</span>
          <b>{d.bumperMargin === null ? 'No sensor' : `${d.bumperMargin.toFixed(2)} m`}</b>
          <i style={{ width: pct(d.bumperMargin ?? 0), background: 'var(--teal)' }} />
        </div>
      </div>
      <dl className="rows">
        <Row label="Driving speed">{d.speed.toFixed(2)} m/s</Row>
        <Row label="Top speed at this load">{d.topSpeed.toFixed(2)} m/s</Row>
        <Row label="Path">
          {d.turnRadius === null
            ? 'Straight'
            : `${Math.abs(d.turnRadius).toFixed(2)} m arc ${d.turnRadius > 0 ? 'left' : 'right'}`}
        </Row>
        <Row label="Acceleration, braking">
          {d.accel.toFixed(2)}, {d.brake.toFixed(2)} m/s²
        </Row>
        <Row label="Pivot radius">{d.pivotRadius.toFixed(2)} m</Row>
        <Row label="Power when cruising">{d.cruisePower.toFixed(1)} W (model)</Row>
        <Row label="Total mass">{d.mass.toFixed(2)} kg</Row>
      </dl>
      <MassBar masses={masses} total={d.mass} />
    </section>
  );
}

function MassBar({ masses, total }: { masses: ReturnType<typeof massBreakdown>; total: number }) {
  const entries = (Object.keys(MASS_LABEL) as (keyof typeof masses)[])
    .map((k) => ({ label: MASS_LABEL[k], value: masses[k] }))
    .filter((e) => e.value > 0)
    .toSorted((a, b) => b.value - a.value);
  return (
    <ul className="mass" aria-label="Mass by component">
      {entries.map((e) => (
        <li key={e.label}>
          <span>{e.label}</span>
          <i>
            <b style={{ width: `${(e.value / total) * 100}%` }} />
          </i>
          <span>{e.value.toFixed(2)} kg</span>
        </li>
      ))}
    </ul>
  );
}

export function IssuesPanel() {
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const mission = useLab((s) => s.mission);
  const stage = useLab((s) => s.stage);
  const issues = useMemo(
    () =>
      stage === 'design' || stage === 'construct'
        ? validateRobot(robot)
        : validateAll(robot, program, mission),
    [robot, program, mission, stage],
  );
  return (
    <section>
      <h2>Design checks</h2>
      {issues.length === 0 ? (
        <p className="issue good">
          <Icon name="check" size={16} /> All parts are present and compatible.
        </p>
      ) : (
        <ul className="issues">
          {issues.map((i) => (
            <li
              key={i.part + i.message + (i.blockId ?? '')}
              className={`issue ${i.level === 'error' ? 'bad' : 'warn'}`}
            >
              <Icon name={i.level === 'error' ? 'error' : 'warning'} size={16} />
              <span>{i.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
