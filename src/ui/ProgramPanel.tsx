import { useState } from 'react';
import type { Block, BlockKind, Program } from '../sim/types';
import {
  createBlock,
  insertBlock,
  locate,
  moveBlock,
  removeBlock,
  updateBlock,
} from '../state/program';
import type { Branch, Slot } from '../state/program';
import { useLab } from '../state/store';
import { NumberInput } from './NumberInput';

const BLOCKS: Record<BlockKind, { label: string; group: 'motion' | 'logic'; hint: string }> = {
  forward: {
    label: 'Move forward',
    group: 'motion',
    hint: 'Drive until the encoders reach the distance',
  },
  reverse: { label: 'Reverse', group: 'motion', hint: 'Drive backwards for a distance' },
  turn: { label: 'Turn', group: 'motion', hint: 'Halt, then pivot on the spot' },
  stop: { label: 'Stop', group: 'motion', hint: 'Brake to rest' },
  wait: { label: 'Wait', group: 'motion', hint: 'Hold for a time' },
  ifObstacle: {
    label: 'If obstacle',
    group: 'logic',
    hint: 'Check the sensor once and choose a branch',
  },
  repeat: { label: 'Repeat', group: 'logic', hint: 'Run the enclosed sequence several times' },
};

const ROOT_END = (p: Program): Slot => ({ parentId: null, branch: 'body', index: p.length });
const sameSlot = (a: Slot, b: Slot) =>
  a.parentId === b.parentId && a.branch === b.branch && a.index === b.index;

interface Editing {
  target: Slot;
  setTarget(slot: Slot): void;
  drop(slot: Slot, data: DataTransfer): void;
}

export function ProgramEditor() {
  const program = useLab((s) => s.program);
  const setProgram = useLab((s) => s.setProgram);
  const setStage = useLab((s) => s.setStage);
  const [chosen, setTarget] = useState<Slot | null>(null);
  const target = chosen && slotExists(program, chosen) ? chosen : ROOT_END(program);

  const insert = (kind: BlockKind, slot: Slot) => {
    const block = createBlock(kind);
    setProgram(insertBlock(program, slot, block));
    const inside = block.kind === 'repeat' || block.kind === 'ifObstacle';
    setTarget(
      inside
        ? { parentId: block.id, branch: block.kind === 'repeat' ? 'body' : 'then', index: 0 }
        : { ...slot, index: slot.index + 1 },
    );
  };
  const drop = (slot: Slot, data: DataTransfer) => {
    const kind = data.getData('application/x-block-kind');
    const id = data.getData('application/x-block-id');
    if (kind in BLOCKS) insert(kind as BlockKind, slot);
    else if (id) setProgram(moveBlock(program, id, slot));
  };

  return (
    <>
      <section className="palette">
        <h2>Blocks</h2>
        <div>
          {(Object.keys(BLOCKS) as BlockKind[]).map((kind) => (
            <button
              key={kind}
              className={BLOCKS[kind].group}
              title={BLOCKS[kind].hint}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-block-kind', kind)}
              onClick={() => insert(kind, target)}
            >
              {BLOCKS[kind].label}
            </button>
          ))}
        </div>
        <p className="muted">Click to add at the marker, or drag into place.</p>
      </section>
      <section>
        <h2>Program</h2>
        <Sequence
          blocks={program}
          parentId={null}
          branch="body"
          activeId={null}
          editing={{ target, setTarget, drop }}
        />
      </section>
      <section className="actions">
        <button className="primary" onClick={() => setStage('predict')}>
          Make a prediction
        </button>
        {program.length > 0 && <button onClick={() => setProgram([])}>Clear program</button>}
      </section>
    </>
  );
}

function slotExists(program: Program, slot: Slot): boolean {
  if (slot.parentId === null) return slot.index <= program.length;
  const parent = locate(program, slot.parentId)?.block;
  if (parent?.kind === 'repeat') return slot.index <= parent.body.length;
  if (parent?.kind === 'ifObstacle' && slot.branch !== 'body') {
    return slot.index <= parent[slot.branch].length;
  }
  return false;
}

/** Read-only listing that marks the block executing at the playback position. */
export function ProgramTrace({ program, activeId }: { program: Program; activeId: string | null }) {
  return (
    <section>
      <h2>Program</h2>
      {program.length === 0 ? (
        <p className="muted">The program is empty.</p>
      ) : (
        <Sequence
          blocks={program}
          parentId={null}
          branch="body"
          activeId={activeId}
          editing={null}
        />
      )}
    </section>
  );
}

interface SequenceProps {
  blocks: Block[];
  parentId: string | null;
  branch: Branch;
  activeId: string | null;
  editing: Editing | null;
}

function Sequence({ blocks, parentId, branch, activeId, editing }: SequenceProps) {
  const slot = (index: number): Slot => ({ parentId, branch, index });
  return (
    <ol className="sequence">
      {blocks.map((b, i) => (
        <li key={b.id}>
          {editing && <DropSlot slot={slot(i)} editing={editing} />}
          <BlockView
            block={b}
            slot={slot(i)}
            siblings={blocks.length}
            activeId={activeId}
            editing={editing}
          />
        </li>
      ))}
      {editing && (
        <li>
          <DropSlot slot={slot(blocks.length)} editing={editing} last />
        </li>
      )}
      {!editing && blocks.length === 0 && <li className="muted empty">nothing</li>}
    </ol>
  );
}

function DropSlot({ slot, editing, last }: { slot: Slot; editing: Editing; last?: boolean }) {
  const [over, setOver] = useState(false);
  const isTarget = sameSlot(slot, editing.target);
  return (
    <button
      className={`slot${over ? ' over' : ''}${isTarget ? ' target' : ''}${last ? ' last' : ''}`}
      aria-label="Insert here"
      aria-pressed={isTarget}
      onClick={() => editing.setTarget(slot)}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        editing.drop(slot, e.dataTransfer);
      }}
    />
  );
}

interface BlockProps {
  block: Block;
  slot: Slot;
  siblings: number;
  activeId: string | null;
  editing: Editing | null;
}

function BlockView({ block, slot, siblings, activeId, editing }: BlockProps) {
  const program = useLab((s) => s.program);
  const setProgram = useLab((s) => s.setProgram);
  const { label, group } = BLOCKS[block.kind];
  const change = (c: Partial<Block>) => setProgram(updateBlock(program, block.id, c));
  const shift = (to: number) => setProgram(moveBlock(program, block.id, { ...slot, index: to }));
  const nested = (blocks: Block[], branch: Branch) => (
    <Sequence
      blocks={blocks}
      parentId={block.id}
      branch={branch}
      activeId={activeId}
      editing={editing}
    />
  );
  return (
    <div className={`block ${group}${activeId === block.id ? ' active' : ''}`}>
      <div
        className="block-head"
        draggable={editing !== null}
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData('application/x-block-id', block.id);
        }}
      >
        <span className="block-label">{label}</span>
        <BlockParams block={block} disabled={!editing} change={change} />
        {editing && (
          <span className="block-tools">
            <button
              aria-label={`Move ${label} up`}
              disabled={slot.index === 0}
              onClick={() => shift(slot.index - 1)}
            >
              ↑
            </button>
            <button
              aria-label={`Move ${label} down`}
              disabled={slot.index === siblings - 1}
              onClick={() => shift(slot.index + 2)}
            >
              ↓
            </button>
            <button
              aria-label={`Delete ${label}`}
              onClick={() => setProgram(removeBlock(program, block.id))}
            >
              ×
            </button>
          </span>
        )}
      </div>
      {block.kind === 'repeat' && nested(block.body, 'body')}
      {block.kind === 'ifObstacle' && (
        <>
          <span className="branch">then</span>
          {nested(block.then, 'then')}
          <span className="branch">otherwise</span>
          {nested(block.else, 'else')}
        </>
      )}
    </div>
  );
}

function BlockParams(p: { block: Block; disabled: boolean; change(c: Partial<Block>): void }) {
  const { block, disabled, change } = p;
  switch (block.kind) {
    case 'forward':
    case 'reverse':
      return (
        <span className="param">
          <NumberInput
            label="Distance in metres"
            value={block.distance}
            min={0.05}
            max={10}
            disabled={disabled}
            onCommit={(distance) => change({ distance })}
          />
          m
        </span>
      );
    case 'turn': {
      const left = block.angleDeg >= 0;
      return (
        <span className="param">
          <button
            className="toggle"
            disabled={disabled}
            title="Switch direction"
            onClick={() => change({ angleDeg: -block.angleDeg })}
          >
            {left ? 'left' : 'right'}
          </button>
          <NumberInput
            label="Angle in degrees"
            value={Math.abs(block.angleDeg)}
            min={1}
            max={360}
            disabled={disabled}
            onCommit={(a) => change({ angleDeg: left ? a : -a })}
          />
          °
        </span>
      );
    }
    case 'wait':
      return (
        <span className="param">
          <NumberInput
            label="Seconds"
            value={block.seconds}
            min={0}
            max={30}
            disabled={disabled}
            onCommit={(seconds) => change({ seconds })}
          />
          s
        </span>
      );
    case 'repeat':
      return (
        <span className="param">
          <NumberInput
            label="Repetitions"
            value={block.count}
            min={1}
            max={500}
            disabled={disabled}
            onCommit={(n) => change({ count: Math.round(n) })}
          />
          times
        </span>
      );
    default:
      return null;
  }
}
