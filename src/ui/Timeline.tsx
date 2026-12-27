import { useEffect, useRef, useState } from 'react';
import type { Frame, Recording, SimEvent } from '../sim/types';
import { findBlock } from '../sim/diagnostics';
import { frameAt } from '../state/frames';
import { useLab } from '../state/store';
import { effectiveRange } from '../sim/kinematics';
import { BLOCK_NAMES } from './Telemetry';
import { IconButton, Segmented } from './common';
import { Icon } from './icons';

const SPEEDS = ['0.5', '1', '2', '4', '8'] as const;

export function TimelineDock() {
  const status = useLab((s) => s.status);
  const replaying = useLab((s) => s.replaying);
  const speed = useLab((s) => s.speed);
  const cursor = useLab((s) => s.cursor);
  const recording = useLab((s) => s.recording);
  const { togglePause, stepOnce, toggleReplay, setSpeed, seek } = useLab.getState();
  const active = status === 'running' || status === 'paused';
  const finished = status === 'finished';
  const jump = (direction: 1 | -1) => {
    const times = recording!.events.filter((e) => marker(e)).map((e) => e.t);
    const next =
      direction > 0
        ? times.find((t) => t > cursor + 0.005)
        : times.findLast((t) => t < cursor - 0.005);
    seek(next ?? (direction > 0 ? recording!.frames.at(-1)!.t : 0));
  };
  return (
    <section className="timeline-dock" aria-label="Simulation timeline">
      <div className="transport">
        <output>
          {cursor.toFixed(2)}
          <small> s</small>
        </output>
        <div className="buttons">
          {active ? (
            <>
              <button className="primary" onClick={togglePause}>
                <Icon name={status === 'running' ? 'pause' : 'play'} size={16} />
                {status === 'running' ? 'Pause' : 'Resume'}
              </button>
              <IconButton
                icon="step"
                label="Advance 0.1 s"
                disabled={status !== 'paused'}
                onClick={stepOnce}
              />
            </>
          ) : (
            <>
              <button disabled={!finished} onClick={toggleReplay}>
                <Icon name={replaying ? 'pause' : 'replay'} size={16} />
                {replaying ? 'Pause' : 'Replay'}
              </button>
              <button disabled={!finished} onClick={() => jump(-1)}>
                Previous event
              </button>
              <button disabled={!finished} onClick={() => jump(1)}>
                Next event
              </button>
            </>
          )}
        </div>
        <Segmented
          label="Playback speed"
          value={String(speed)}
          options={SPEEDS.map((v) => ({ value: v as string, label: `${v}×` }))}
          onChange={(v) => setSpeed(Number(v))}
        />
      </div>
      <Timeline />
    </section>
  );
}

const LANES = { program: [0, 22], range: [30, 74], wheels: [82, 126] } as const;
const HEIGHT = 142;
const COLOR = {
  grid: '#2a3340',
  text: '#a3b1c2',
  left: '#4b8dff',
  right: '#1fb5a8',
  range: '#c3cfdd',
  block: { motion: '#28466f', turn: '#1f5159', halt: '#3a424e' },
};

/** Time axis end: the run's length once finished, otherwise growing in steps. */
function horizon(rec: Recording | null): number {
  const t = rec?.frames.at(-1)?.t ?? 0;
  if (rec?.outcome) return Math.max(t, 0.5);
  return Math.max(12, Math.ceil((t + 2) / 8) * 8);
}

function Timeline() {
  const recording = useLab((s) => s.recording);
  const cursor = useLab((s) => s.cursor);
  const finished = useLab((s) => s.status === 'finished');
  const seek = useLab((s) => s.seek);
  const canvas = useRef<HTMLCanvasElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  const end = horizon(recording);

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(1, e!.contentRect.width)));
    observer.observe(plot.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    draw(canvas.current!, recording, width, end);
  }, [recording, width, end, finished ? 0 : cursor]);

  const timeAt = (clientX: number) => {
    const box = plot.current!.getBoundingClientRect();
    return Math.min(end, Math.max(0, ((clientX - box.left) / box.width) * end));
  };
  const drag = (e: React.PointerEvent) => {
    if (!finished) return;
    setHover(timeAt(e.clientX));
    if (e.buttons & 1) seek(timeAt(e.clientX));
  };
  const probe = recording && hover !== null ? frameAt(recording.frames, hover) : null;
  const maxSpeed = recording ? speedScale(recording) : 0;

  return (
    <div className="timeline">
      <div className="lanes" aria-hidden>
        <span style={{ top: LANES.program[0] + 3 }}>Program</span>
        <span style={{ top: LANES.range[0] }}>
          Sensor range
          <small>{recording ? `0–${effectiveRange(recording.robot)} m` : 'm'}</small>
        </span>
        <span style={{ top: LANES.wheels[0] }}>
          Wheel speed
          <small>
            <i className="swatch" style={{ background: COLOR.left }} />L{' '}
            <i className="swatch" style={{ background: COLOR.right }} />R{' '}
            {maxSpeed > 0 && `±${maxSpeed.toFixed(1)} m/s`}
          </small>
        </span>
      </div>
      <div
        ref={plot}
        className={finished ? 'plot seekable' : 'plot'}
        role="slider"
        tabIndex={finished ? 0 : -1}
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={end}
        aria-valuenow={Number(cursor.toFixed(2))}
        aria-valuetext={`${cursor.toFixed(2)} seconds`}
        aria-disabled={!finished}
        onPointerDown={(e) => {
          if (!finished) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(timeAt(e.clientX));
        }}
        onPointerMove={drag}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
          if (!finished || !step) return;
          e.preventDefault();
          seek(Math.min(end, Math.max(0, cursor + step)));
        }}
      >
        <canvas ref={canvas} style={{ width, height: HEIGHT }} />
        {recording?.events.map((e, i) => {
          const mark = marker(e);
          return (
            mark && (
              <i
                key={i}
                className={`marker ${mark}`}
                style={{ left: `${(e.t / end) * 100}%` }}
                title={`${e.type} ${e.t.toFixed(2)} s`}
              />
            )
          );
        })}
        {recording && <div className="playhead" style={{ left: `${(cursor / end) * 100}%` }} />}
        {probe && (
          <div
            className={`probe${hover! > end * 0.8 ? ' flip' : ''}`}
            style={{ left: `${(hover! / end) * 100}%` }}
          >
            <Probe f={probe} rec={recording!} />
          </div>
        )}
        {!recording && (
          <p className="plot-empty">The flight recorder fills in as the rover drives.</p>
        )}
      </div>
    </div>
  );
}

function Probe({ f, rec }: { f: Frame; rec: Recording }) {
  const block = findBlock(rec.program, f.blockId);
  return (
    <div>
      <b>{f.t.toFixed(2)} s</b>
      <span>{block ? BLOCK_NAMES[block.kind] : 'No active block'}</span>
      <span>Range {f.nearest.d === null ? 'clear' : `${f.nearest.d.toFixed(2)} m`}</span>
      <span>
        L {f.vl.toFixed(2)} R {f.vr.toFixed(2)} m/s
      </span>
    </div>
  );
}

function marker(e: SimEvent): string | null {
  if (e.type === 'collision') return 'bad';
  if (e.type === 'condition' && e.result) return 'warn';
  if (e.type === 'mission-end' && e.outcome === 'success') return 'good';
  return null;
}

function speedScale(rec: Recording): number {
  const c = rec.robot;
  const peak = (Math.max(c.leftRpm, c.rightRpm) * Math.PI * c.wheelDiameter) / 60;
  return Math.ceil(peak * 10) / 10;
}

function draw(canvas: HTMLCanvasElement, rec: Recording | null, width: number, end: number): void {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = HEIGHT * ratio;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(ratio, ratio);
  g.font = '12px "IBM Plex Mono", monospace';
  const x = (t: number) => (t / end) * width;

  const step = [0.5, 1, 2, 5, 10, 20].find((s) => (s / end) * width > 56) ?? 30;
  g.lineWidth = 1;
  for (let t = 0; t <= end; t += step) {
    g.strokeStyle = COLOR.grid;
    g.beginPath();
    g.moveTo(x(t) + 0.5, 0);
    g.lineTo(x(t) + 0.5, HEIGHT - 14);
    g.stroke();
    g.fillStyle = COLOR.text;
    if (x(t) < width - 26) g.fillText(`${t} s`, x(t) + 3, HEIGHT - 3);
  }
  const zero = (LANES.wheels[0] + LANES.wheels[1]) / 2;
  for (const y of [LANES.range[1], zero]) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(width, y + 0.5);
    g.stroke();
  }
  if (!rec) return;
  const { frames } = rec;

  // Program lane: one bar per contiguous stretch of the same block.
  for (let i = 0; i < frames.length;) {
    const id = frames[i]!.blockId;
    let j = i;
    while (j < frames.length && frames[j]!.blockId === id) j++;
    const kind = findBlock(rec.program, id)?.kind;
    if (kind) {
      const x1 = x(frames[i]!.t);
      const w = x(frames[Math.min(j, frames.length - 1)]!.t) - x1;
      g.fillStyle =
        kind === 'turn'
          ? COLOR.block.turn
          : kind === 'stop' || kind === 'wait'
            ? COLOR.block.halt
            : COLOR.block.motion;
      g.fillRect(x1, LANES.program[0], Math.max(1, w - 1), LANES.program[1] - LANES.program[0]);
      const label = BLOCK_NAMES[kind];
      if (g.measureText(label).width + 8 < w) {
        g.fillStyle = '#e4ebf3';
        g.fillText(label, x1 + 5, 14);
      }
    }
    i = j;
  }

  const rangeY = (d: number) =>
    LANES.range[1] - (d / effectiveRange(rec.robot)) * (LANES.range[1] - LANES.range[0]);
  trace(g, frames, (f) => f.nearest.d, x, rangeY, COLOR.range);
  const scale = (LANES.wheels[1] - LANES.wheels[0]) / 2 / speedScale(rec);
  trace(
    g,
    frames,
    (f) => f.vl,
    x,
    (v) => zero - v * scale - 1,
    COLOR.left,
  );
  trace(
    g,
    frames,
    (f) => f.vr,
    x,
    (v) => zero - v * scale + 1,
    COLOR.right,
  );
}

function trace(
  g: CanvasRenderingContext2D,
  frames: Frame[],
  value: (f: Frame) => number | null,
  x: (t: number) => number,
  y: (v: number) => number,
  color: string,
): void {
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.beginPath();
  let pen = false;
  for (const f of frames) {
    const v = value(f);
    if (v === null) {
      pen = false;
      continue;
    }
    if (pen) g.lineTo(x(f.t), y(v));
    else g.moveTo(x(f.t), y(v));
    pen = true;
  }
  g.stroke();
}
