import { batterySpec, chassisSpec, motorSpec, sensorSpec } from '../sim/registry';
import type { Part } from '../sim/params';
import type { RobotConfig } from '../sim/types';
import { blocking, validateRobot } from '../sim/validation';
import { useLab } from '../state/store';
import { Icon } from './icons';

type FittedKey =
  'leftDriveFitted' | 'rightDriveFitted' | 'batteryFitted' | 'sensorFitted' | 'payloadFitted';

const mm = (v: number) => `${Math.round(v * 1000)} mm`;

const COMPONENTS: {
  label: string;
  part: Part;
  fitted: FittedKey;
  detail(c: RobotConfig): string;
}[] = [
  {
    label: 'Left drive module',
    part: 'drivetrain',
    fitted: 'leftDriveFitted',
    detail: (c) => `${motorSpec(c.motor).name}, ${c.leftRpm} RPM`,
  },
  {
    label: 'Right drive module',
    part: 'drivetrain',
    fitted: 'rightDriveFitted',
    detail: (c) => `${motorSpec(c.motor).name}, ${c.rightRpm} RPM`,
  },
  {
    label: 'Battery',
    part: 'battery',
    fitted: 'batteryFitted',
    detail: (c) => batterySpec(c.battery).name,
  },
  {
    label: 'Sensor',
    part: 'sensor',
    fitted: 'sensorFitted',
    detail: (c) => `${sensorSpec(c.sensor).name}, ${mm(c.sensorHeight)} high`,
  },
  {
    label: 'Payload',
    part: 'payload',
    fitted: 'payloadFitted',
    detail: (c) =>
      `${c.payloadMass} kg on the ${c.payloadMount === 'deck' ? 'deck' : 'front rack'}`,
  },
];

export function AssemblyPanel() {
  const part = useLab((s) => s.part);
  const robot = useLab((s) => s.robot);
  const { setPart, setStage, patchRobot } = useLab.getState();
  const fitAll = (on: boolean) =>
    patchRobot(Object.fromEntries(COMPONENTS.map((c) => [c.fitted, on])) as Partial<RobotConfig>);
  const problem = blocking(validateRobot(robot))[0];
  const fitted = COMPONENTS.filter((c) => robot[c.fitted]).length;
  return (
    <>
      <section>
        <h2>
          Assembly
          <small>
            {fitted + 1} of {COMPONENTS.length + 1} fitted
          </small>
        </h2>
        <p className="muted">
          Drag parts in the 3D view: onto the chassis to fit them, along it to move them, or away to
          remove them.
        </p>
        <ul className="parts">
          <li className={part === 'chassis' ? 'active' : ''}>
            <Icon name="chassis" />
            <button className="part-select" onClick={() => setPart('chassis')}>
              <strong>Chassis</strong>
              <span>
                {chassisSpec(robot.chassis).name}, {mm(robot.chassisLength)} ×{' '}
                {mm(robot.chassisWidth)}
              </span>
            </button>
          </li>
          {COMPONENTS.map((c) => {
            const on = robot[c.fitted];
            return (
              <li
                key={c.fitted}
                className={`${c.part === part ? 'active' : ''}${on ? '' : ' absent'}`}
              >
                <Icon name={c.part} />
                <button className="part-select" onClick={() => setPart(c.part)}>
                  <strong>{c.label}</strong>
                  <span>{on ? c.detail(robot) : 'On the bench'}</span>
                </button>
                <button
                  aria-label={`${on ? 'Remove' : 'Fit'} ${c.label.toLowerCase()}`}
                  onClick={() => {
                    setPart(c.part);
                    patchRobot({ [c.fitted]: !on });
                  }}
                >
                  {on ? 'Remove' : 'Fit'}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="actions inline">
          <button onClick={() => fitAll(false)}>Strip to chassis</button>
          <button onClick={() => fitAll(true)}>Fit everything</button>
        </div>
      </section>
      <section className="actions">
        <button className="primary" disabled={!!problem} onClick={() => setStage('program')}>
          Write the program
        </button>
        {problem && <p className="bad">{problem.message}</p>}
      </section>
    </>
  );
}
