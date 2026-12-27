import { useState } from 'react';
import { create } from 'zustand';
import { PARAMS, display, maxFor, type ParamSpec } from '../sim/params';
import { summarise, sweepPoint, sweepValues, type SweepKey, type SweepPoint } from '../sim/sweep';
import type { Metrics } from '../sim/metrics';
import type { RobotConfig } from '../sim/types';
import { blocking, validateAll } from '../sim/validation';
import { useLab } from '../state/store';
import { NumberInput } from './NumberInput';
import { OUTCOME } from './labels';

type SweepSpec = Omit<ParamSpec, 'key'> & { key: SweepKey };

const SPECS: SweepSpec[] = [
  { key: 'bothRpm', label: 'Both motor speeds', unit: 'RPM', min: 10, max: 300, step: 1 },
  ...PARAMS,
];
const specOf = (key: SweepKey) => SPECS.find((s) => s.key === key)!;
const shown = (key: SweepKey, v: number) => display(specOf(key) as ParamSpec, v);

interface SweepState {
  tab: 'runs' | 'sweep';
  key: SweepKey;
  points: SweepPoint[];
  /** Total points requested, or 0 when no sweep is in progress. */
  pending: number;
  /** What was swept, so stale results are never shown for another setup. */
  basis: { mission: string; key: SweepKey } | null;
}

export const useSweep = create<SweepState>()(() => ({
  tab: 'runs',
  key: 'sensorRange',
  points: [],
  pending: 0,
  basis: null,
}));

let ticket = 0;

function startSweep(key: SweepKey, values: number[]): void {
  const { mission, robot, program } = useLab.getState();
  const mine = ++ticket;
  useSweep.setState({ points: [], pending: values.length, basis: { mission: mission.name, key } });
  // One simulation per task keeps the page responsive and the sweep cancellable.
  const next = (i: number) => {
    if (mine !== ticket) return;
    const point = sweepPoint(mission, robot, program, key, values[i]!);
    const points = [...useSweep.getState().points, point];
    const done = points.length === values.length;
    useSweep.setState({ points, pending: done ? 0 : values.length });
    if (!done) setTimeout(() => next(i + 1), 0);
  };
  setTimeout(() => next(0), 0);
}

function cancelSweep(): void {
  ticket++;
  useSweep.setState({ pending: 0 });
}

/** A useful starting interval around the current value. */
function interval(key: SweepKey, c: RobotConfig): [number, number] {
  const spec = specOf(key);
  const now = key === 'bothRpm' ? (c.leftRpm + c.rightRpm) / 2 : c[key];
  const max = key === 'bothRpm' ? spec.max : maxFor(spec as ParamSpec, c);
  const span = (max - spec.min) * 0.35;
  const snap = (v: number) => Number((Math.round(v / spec.step) * spec.step).toFixed(4));
  return [Math.max(spec.min, snap(now - span)), Math.min(max, snap(now + span))];
}

export function SweepForm() {
  const key = useSweep((s) => s.key);
  const pending = useSweep((s) => s.pending);
  const done = useSweep((s) => s.points.length);
  const robot = useLab((s) => s.robot);
  const problem = useLab((s) => blocking(validateAll(s.robot, s.program, s.mission))[0]?.message);
  const [[from, to], setRange] = useState<[number, number]>(() => interval(key, robot));
  const [count, setCount] = useState(13);
  const spec = specOf(key);
  const scale = spec.scale ?? 1;
  const max = key === 'bothRpm' ? spec.max : maxFor(spec as ParamSpec, robot);
  return (
    <section>
      <h2>Parameter sweep</h2>
      <p className="muted">
        Runs the current draft once for each value and changes nothing else. Every point is a full
        simulation.
      </p>
      <label className="stacked">
        Parameter
        <select
          value={key}
          onChange={(e) => {
            const next = e.target.value as SweepKey;
            useSweep.setState({ key: next });
            setRange(interval(next, robot));
          }}
        >
          {SPECS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid-3">
        <div className="stacked">
          From
          <NumberInput
            label="Sweep from"
            value={from * scale}
            min={spec.min * scale}
            max={max * scale}
            onCommit={(v) => setRange([v / scale, to])}
          />
        </div>
        <div className="stacked">
          To ({spec.unit})
          <NumberInput
            label="Sweep to"
            value={to * scale}
            min={spec.min * scale}
            max={max * scale}
            onCommit={(v) => setRange([from, v / scale])}
          />
        </div>
        <div className="stacked">
          Runs
          <NumberInput
            label="Number of runs"
            value={count}
            min={2}
            max={41}
            onCommit={(v) => setCount(Math.round(v))}
          />
        </div>
      </div>
      <div className="actions">
        {pending > 0 ? (
          <button onClick={cancelSweep}>
            Cancel, {done} of {pending} done
          </button>
        ) : (
          <button
            className="primary"
            disabled={problem !== undefined || from >= to}
            onClick={() => startSweep(key, sweepValues(from, to, count))}
          >
            Run {count} simulations
          </button>
        )}
        {problem && <p className="bad">{problem}</p>}
        {from >= to && <p className="bad">“From” must be smaller than “To”.</p>}
      </div>
    </section>
  );
}

const MEASURES = {
  time: { label: 'Travel time', unit: 's', digits: 1 },
  energy: { label: 'Energy (model estimate)', unit: 'J', digits: 0 },
  clearance: { label: 'Smallest clearance', unit: 'm', digits: 2 },
  distance: { label: 'Path length', unit: 'm', digits: 2 },
  meanDeviation: { label: 'Mean route deviation', unit: 'm', digits: 2 },
} as const satisfies Partial<Record<keyof Metrics, object>>;
type Measure = keyof typeof MEASURES;

export function SweepResults() {
  const { points, basis, pending } = useSweep();
  const [measure, setMeasure] = useState<Measure>('time');
  const { patchRobot, notify } = useLab.getState();
  if (!basis || points.length === 0) {
    return (
      <section>
        <h2>Sweep results</h2>
        <p className="muted">
          {pending > 0 ? 'Running…' : 'Choose a parameter and an interval, then run the sweep.'}
        </p>
      </section>
    );
  }
  const spec = specOf(basis.key);
  const adopt = (p: SweepPoint) => {
    patchRobot(
      basis.key === 'bothRpm' ? { leftRpm: p.value, rightRpm: p.value } : { [basis.key]: p.value },
    );
    notify(`${spec.label} set to ${shown(basis.key, p.value)} ${spec.unit} in the draft.`);
  };
  const m = MEASURES[measure];
  return (
    <>
      <section>
        <h2>
          {spec.label}
          <small>{basis.mission}</small>
        </h2>
        <label className="stacked">
          Measure
          <select value={measure} onChange={(e) => setMeasure(e.target.value as Measure)}>
            {(Object.keys(MEASURES) as Measure[]).map((k) => (
              <option key={k} value={k}>
                {MEASURES[k].label}
              </option>
            ))}
          </select>
        </label>
        <Chart points={points} spec={spec} measure={measure} />
      </section>
      {pending === 0 && <Findings points={points} spec={spec} />}
      <section>
        <h2>Tested values</h2>
        <table className="data compact">
          <thead>
            <tr>
              <th>{spec.unit}</th>
              <th>Result</th>
              <th>{m.unit}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.value} title={p.finding}>
                <td>{shown(basis.key, p.value)}</td>
                <td className={`text ${p.metrics ? OUTCOME[p.metrics.outcome].tone : 'muted'}`}>
                  {p.metrics ? OUTCOME[p.metrics.outcome].label : 'Cannot run'}
                </td>
                <td>{p.metrics ? p.metrics[measure].toFixed(m.digits) : ''}</td>
                <td>
                  <button className="link" onClick={() => adopt(p)}>
                    Use
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

const W = 320;
const H = 190;
const PAD = { left: 40, right: 12, top: 12, bottom: 48 };

/** Passing runs are plotted by value; failed runs sit in their own lane. */
function Chart(p: { points: SweepPoint[]; spec: SweepSpec; measure: Measure }) {
  const { points, spec, measure } = p;
  const [hover, setHover] = useState<SweepPoint | null>(null);
  const m = MEASURES[measure];
  const values = points.map((q) => q.value);
  const [x0, x1] = [Math.min(...values), Math.max(...values)];
  const passed = points.filter((q) => q.metrics?.outcome === 'success');
  const ys = passed.map((q) => q.metrics![measure]);
  const top = ys.length > 0 ? niceCeil(Math.max(...ys)) : 1;
  const laneY = H - PAD.bottom + 16;
  const x = (v: number) =>
    PAD.left + (x1 === x0 ? 0.5 : (v - x0) / (x1 - x0)) * (W - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - (v / top) * (H - PAD.top - PAD.bottom);
  const segments = points.slice(1).flatMap((q, i) => {
    const before = points[i]!;
    const both = [before, q].every((r) => r.metrics?.outcome === 'success');
    return both ? [[before, q] as const] : [];
  });
  const tip = hover && {
    left: `${(x(hover.value) / W) * 100}%`,
    flip: hover.value > (x0 + x1) / 2,
  };
  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${m.label} against ${spec.label}. The table below lists every value.`}
      >
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line
              className="grid"
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(top * k)}
              y2={y(top * k)}
            />
            <text x={PAD.left - 6} y={y(top * k) + 4} textAnchor="end">
              {Number((top * k).toFixed(3))}
            </text>
          </g>
        ))}
        <text x={PAD.left - 6} y={laneY + 4} textAnchor="end">
          fail
        </text>
        {segments.map(([a, b]) => (
          <line
            key={a.value}
            className="trace"
            x1={x(a.value)}
            y1={y(a.metrics![measure])}
            x2={x(b.value)}
            y2={y(b.metrics![measure])}
          />
        ))}
        {points.map((q) => {
          const ok = q.metrics?.outcome === 'success';
          const cx = x(q.value);
          return (
            <g
              key={q.value}
              onPointerEnter={() => setHover(q)}
              onPointerLeave={() => setHover(null)}
            >
              <rect x={cx - 9} y={0} width={18} height={H - 20} className="hit" />
              {ok ? (
                <circle cx={cx} cy={y(q.metrics![measure])} r={4.5} className="pass" />
              ) : (
                <path className="fail" d={`M${cx - 4} ${laneY - 4}l8 8m0-8l-8 8`} />
              )}
            </g>
          );
        })}
        {[...new Set([x0, x1])].map((v, i) => (
          <text key={v} x={x(v)} y={H - 6} textAnchor={i === 0 ? 'start' : 'end'}>
            {shown(spec.key, v)} {spec.unit}
          </text>
        ))}
      </svg>
      {hover && tip && (
        <div className={`probe${tip.flip ? ' flip' : ''}`} style={{ left: tip.left }}>
          <div>
            <b>
              {shown(spec.key, hover.value)} {spec.unit}
            </b>
            <span>
              {hover.metrics?.outcome === 'success'
                ? `${m.label}: ${hover.metrics[measure].toFixed(m.digits)} ${m.unit}`
                : hover.finding}
            </span>
          </div>
        </div>
      )}
      <figcaption>
        {m.label} in {m.unit}. Crosses mark runs that did not complete the mission without contact.
      </figcaption>
    </figure>
  );
}

function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const base = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * base).find((k) => k >= v - 1e-9)!;
}

function Findings({ points, spec }: { points: SweepPoint[]; spec: SweepSpec }) {
  const s = summarise(points);
  const say = (v: number) => `${shown(spec.key, v)} ${spec.unit}`;
  const { fastest, frugal, safest } = s;
  if (!fastest || !frugal || !safest) {
    const reasons = [...new Set(points.map((p) => p.finding))];
    return (
      <section>
        <h2>What this shows</h2>
        <p>
          None of the {s.tested} tested values completed the mission. Changing this parameter alone
          is not enough within this interval.
        </p>
        <ul className="bullets">
          {reasons.slice(0, 3).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>
    );
  }
  const saved = (safest.metrics!.time - fastest.metrics!.time).toFixed(1);
  const lost = (safest.metrics!.clearance - fastest.metrics!.clearance).toFixed(2);
  // Differences that vanish at the shown precision are not a trade-off.
  const tradeOff = Number(saved) > 0 && Number(lost) > 0;
  return (
    <section>
      <h2>What this shows</h2>
      <p>
        {s.passed.length} of {s.tested} tested values completed the mission without contact:{' '}
        {s.windows
          .map((w) => (w.from === w.to ? say(w.from) : `${say(w.from)} to ${say(w.to)}`))
          .join(', ')}
        .
      </p>
      <dl className="rows">
        <div>
          <dt>Fastest</dt>
          <dd>
            {say(fastest.value)}: {fastest.metrics!.time.toFixed(1)} s
          </dd>
        </div>
        <div>
          <dt>Least energy (model)</dt>
          <dd>
            {say(frugal.value)}: {frugal.metrics!.energy.toFixed(0)} J
          </dd>
        </div>
        <div>
          <dt>Most clearance</dt>
          <dd>
            {say(safest.value)}: {safest.metrics!.clearance.toFixed(2)} m
          </dd>
        </div>
      </dl>
      <p>
        {tradeOff
          ? `There is a trade-off. Choosing ${say(fastest.value)} over ${say(safest.value)} saves ${saved} s and gives up ${lost} m of clearance.`
          : `No trade-off between speed and clearance showed up: ${say(safest.value)} keeps the most clearance and is as fast as any tested value.`}
      </p>
      <p className="muted">
        These are the best of the values tested, with everything else fixed. Values in between, and
        combinations with other parameters, are unknown.
      </p>
    </section>
  );
}
