import { objectivesFor } from '../learning/progress';
import {
  ARENA_LIMITS,
  MAX_OBSTACLES,
  OBSTACLE_STYLES,
  addObstacle,
  blankArena,
  editDetails,
  isBuiltIn,
  removeObstacle,
  resizeArena,
  updateObstacle,
  type EditableStyle,
} from '../sim/arena';
import { deg, rad } from '../sim/geometry';
import { MISSIONS } from '../sim/missions';
import type { Obstacle } from '../sim/types';
import { useLab } from '../state/store';
import { Row, Segmented } from './common';
import { LibrarySection } from './Library';
import { NumberInput } from './NumberInput';

export function MissionPanel() {
  const editing = useLab((s) => s.arenaEditing);
  const setArenaEditing = useLab((s) => s.setArenaEditing);
  return (
    <>
      <Segmented
        wide
        label="Design view"
        value={editing ? 'arena' : 'mission'}
        options={[
          { value: 'mission', label: 'Mission' },
          { value: 'arena', label: 'Arena editor' },
        ]}
        onChange={(v) => setArenaEditing(v === 'arena')}
      />
      {editing ? <ArenaEditor /> : <MissionChooser />}
    </>
  );
}

function MissionChooser() {
  const mission = useLab((s) => s.mission);
  const runs = useLab((s) => s.runs);
  const { loadMission, resetMission, setStage } = useLab.getState();
  const progress = (id: string) => {
    const list = objectivesFor(id, runs);
    return `${list.filter((o) => o.done).length} of ${list.length}`;
  };
  const list = isBuiltIn(mission) ? MISSIONS : [...MISSIONS, mission];
  return (
    <>
      <section>
        <h2>Choose a mission</h2>
        <div className="choices" role="radiogroup" aria-label="Mission">
          {list.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={m.id === mission.id}
              onClick={() => m.id !== mission.id && loadMission(m)}
            >
              <strong>
                {m.name}
                <small title="Learning objectives completed">{progress(m.id)}</small>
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
        <div className="actions">
          <button className="primary" onClick={() => setStage('construct')}>
            Construct the rover
          </button>
          <button onClick={resetMission}>Reload starter rover and program</button>
        </div>
      </section>
      <LibrarySection kind="robots" title="Saved rovers" />
    </>
  );
}

function ArenaEditor() {
  const mission = useLab((s) => s.mission);
  const selected = useLab((s) => s.selected);
  const { setArena, select } = useLab.getState();
  const items = mission.obstacles.filter((o) => o.style !== 'wall');
  const chosen = items.find((o) => o.id === selected);
  return (
    <>
      <section>
        <h2>Layout</h2>
        <p className="muted">
          Drag obstacles, the start pad or the beacon in the 3D view.
          {isBuiltIn(mission) && ' Your first change makes a copy, so the original stays as it is.'}
        </p>
        <div className="grid-2">
          <Num
            label="Width"
            unit="m"
            value={mission.bounds.width}
            range={ARENA_LIMITS.width}
            onCommit={(width) => setArena(resizeArena(mission, { ...mission.bounds, width }))}
          />
          <Num
            label="Depth"
            unit="m"
            value={mission.bounds.depth}
            range={ARENA_LIMITS.depth}
            onCommit={(depth) => setArena(resizeArena(mission, { ...mission.bounds, depth }))}
          />
          <Num
            label="Time limit"
            unit="s"
            value={mission.timeLimit}
            range={ARENA_LIMITS.timeLimit}
            onCommit={(timeLimit) => setArena(editDetails(mission, { timeLimit }))}
          />
          <Num
            label="Beacon radius"
            unit="m"
            value={mission.target.radius}
            range={ARENA_LIMITS.radius}
            onCommit={(radius) =>
              setArena(editDetails(mission, { target: { ...mission.target, radius } }))
            }
          />
          <Num
            label="Start heading"
            unit="°"
            value={Math.round(deg(mission.start.th))}
            range={[-180, 180]}
            onCommit={(d) =>
              setArena(editDetails(mission, { start: { ...mission.start, th: rad(d) } }))
            }
          />
        </div>
        {!isBuiltIn(mission) && (
          <label className="stacked">
            Arena name
            <input
              className="text"
              maxLength={60}
              value={mission.name}
              onChange={(e) => setArena(editDetails(mission, { name: e.target.value }), 'name')}
            />
          </label>
        )}
      </section>
      <section>
        <h2>Obstacles</h2>
        <div className="add-row">
          {(Object.keys(OBSTACLE_STYLES) as EditableStyle[]).map((style) => (
            <button
              key={style}
              disabled={items.length >= MAX_OBSTACLES}
              onClick={() => {
                const { mission: next, id } = addObstacle(mission, style);
                setArena(next);
                select(id);
              }}
            >
              Add {OBSTACLE_STYLES[style].label.toLowerCase()}
            </button>
          ))}
        </div>
        <ul className="parts">
          {items.map((o) => (
            <li key={o.id} className={o.id === selected ? 'active' : ''}>
              <button className="part-select" onClick={() => select(o.id)}>
                <strong>{o.label}</strong>
                <span>
                  {o.center.x.toFixed(2)}, {o.center.y.toFixed(2)} m
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {chosen && <ObstacleFields o={chosen} />}
      <LibrarySection kind="arenas" title="Saved arenas" />
      <section className="actions">
        <button onClick={() => setArena(blankArena(mission))}>Start with an empty arena</button>
      </section>
    </>
  );
}

function ObstacleFields({ o }: { o: Obstacle }) {
  const mission = useLab((s) => s.mission);
  const { setArena, select } = useLab.getState();
  const change = (c: Parameters<typeof updateObstacle>[2]) =>
    setArena(updateObstacle(mission, o.id, c));
  const round = o.style === 'pillar';
  return (
    <section>
      <h2>{o.label}</h2>
      <div className="grid-2">
        <Num
          label={round ? 'Diameter' : 'Length (x)'}
          unit="m"
          value={o.size.x}
          range={ARENA_LIMITS.size}
          onCommit={(x) => change({ size: { x, y: round ? x : o.size.y } })}
        />
        {!round && (
          <Num
            label="Width (y)"
            unit="m"
            value={o.size.y}
            range={ARENA_LIMITS.size}
            onCommit={(y) => change({ size: { x: o.size.x, y } })}
          />
        )}
        <Num
          label="Height"
          unit="m"
          value={o.height}
          range={ARENA_LIMITS.height}
          onCommit={(height) => change({ height })}
        />
        {!round && (
          <Num
            label="Rotation"
            unit="°"
            value={Math.round(deg(o.yaw))}
            range={[-180, 180]}
            onCommit={(yawDeg) => change({ yawDeg })}
          />
        )}
      </div>
      <div className="actions inline">
        <button
          onClick={() => {
            select(null);
            setArena(removeObstacle(mission, o.id));
          }}
        >
          Delete {o.label}
        </button>
      </div>
    </section>
  );
}

function Num(p: {
  label: string;
  unit: string;
  value: number;
  range: readonly [number, number];
  onCommit(v: number): void;
}) {
  return (
    <div className="stacked">
      {p.label}
      <span className="param">
        <NumberInput
          label={p.label}
          value={p.value}
          min={p.range[0]}
          max={p.range[1]}
          onCommit={p.onCommit}
        />
        {p.unit}
      </span>
    </div>
  );
}
