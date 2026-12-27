import type { Block, BlockKind, Program } from '../sim/types';

export type Branch = 'body' | 'then' | 'else';
/** An insertion point: before `index` in the root list or in a block's branch. */
export interface Slot {
  parentId: string | null;
  branch: Branch;
  index: number;
}

export function createBlock(kind: BlockKind): Block {
  const id = crypto.randomUUID().slice(0, 8);
  switch (kind) {
    case 'forward':
      return { id, kind, distance: 0.5 };
    case 'reverse':
      return { id, kind, distance: 0.3 };
    case 'turn':
      return { id, kind, angleDeg: 90 };
    case 'stop':
      return { id, kind };
    case 'wait':
      return { id, kind, seconds: 1 };
    case 'ifObstacle':
      return { id, kind, sector: 'any', within: null, then: [], else: [] };
    case 'repeat':
      return { id, kind, count: null, body: [] };
  }
}

function mapLists(
  list: Program,
  fn: (blocks: Block[], parentId: string | null, branch: Branch) => Block[],
  parentId: string | null = null,
  branch: Branch = 'body',
): Program {
  return fn(list, parentId, branch).map((b) => {
    if (b.kind === 'repeat') return { ...b, body: mapLists(b.body, fn, b.id, 'body') };
    if (b.kind === 'ifObstacle') {
      return {
        ...b,
        then: mapLists(b.then, fn, b.id, 'then'),
        else: mapLists(b.else, fn, b.id, 'else'),
      };
    }
    return b;
  });
}

export function insertBlock(program: Program, slot: Slot, block: Block): Program {
  return mapLists(program, (blocks, parentId, branch) =>
    parentId === slot.parentId && branch === slot.branch && !blocks.includes(block)
      ? blocks.toSpliced(slot.index, 0, block)
      : blocks,
  );
}

export function removeBlock(program: Program, id: string): Program {
  return mapLists(program, (blocks) => blocks.filter((b) => b.id !== id));
}

export function updateBlock(program: Program, id: string, change: Partial<Block>): Program {
  return mapLists(program, (blocks) =>
    blocks.map((b) => (b.id === id ? ({ ...b, ...change } as Block) : b)),
  );
}

export function locate(program: Program, id: string): { block: Block; slot: Slot } | null {
  let found: { block: Block; slot: Slot } | null = null;
  mapLists(program, (blocks, parentId, branch) => {
    const index = blocks.findIndex((b) => b.id === id);
    if (index >= 0) found = { block: blocks[index]!, slot: { parentId, branch, index } };
    return blocks;
  });
  return found;
}

export function moveBlock(program: Program, id: string, to: Slot): Program {
  const from = locate(program, id);
  if (!from) return program;
  // A block cannot be dropped inside itself.
  if (to.parentId && (to.parentId === id || locate([from.block], to.parentId))) return program;
  const sameList = from.slot.parentId === to.parentId && from.slot.branch === to.branch;
  const index = sameList && from.slot.index < to.index ? to.index - 1 : to.index;
  return insertBlock(removeBlock(program, id), { ...to, index }, from.block);
}
