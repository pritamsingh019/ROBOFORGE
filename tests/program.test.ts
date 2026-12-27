import { describe, expect, it } from 'vitest';
import type { Program } from '../src/sim/types';
import { insertBlock, locate, moveBlock, removeBlock, updateBlock } from '../src/state/program';

const program: Program = [
  { id: 'a', kind: 'stop' },
  { id: 'r', kind: 'repeat', count: 2, body: [{ id: 'b', kind: 'forward', distance: 1 }] },
  { id: 'c', kind: 'wait', seconds: 1 },
];
const root = (index: number) => ({ parentId: null, branch: 'body' as const, index });
const ids = (p: Program) => p.map((b) => b.id);

describe('program editing', () => {
  it('reorders within a list in both directions', () => {
    expect(ids(moveBlock(program, 'a', root(3)))).toEqual(['r', 'c', 'a']);
    expect(ids(moveBlock(program, 'c', root(0)))).toEqual(['c', 'a', 'r']);
  });

  it('moves blocks into and out of a branch', () => {
    const into = moveBlock(program, 'a', { parentId: 'r', branch: 'body', index: 1 });
    expect(ids(into)).toEqual(['r', 'c']);
    expect(locate(into, 'a')?.slot).toEqual({ parentId: 'r', branch: 'body', index: 1 });
    expect(ids(moveBlock(program, 'b', root(0)))).toEqual(['b', 'a', 'r', 'c']);
  });

  it('refuses to nest a block inside itself', () => {
    expect(moveBlock(program, 'r', { parentId: 'r', branch: 'body', index: 0 })).toBe(program);
  });

  it('inserts, updates and removes nested blocks without mutating the input', () => {
    const before = structuredClone(program);
    const added = insertBlock(
      program,
      { parentId: 'r', branch: 'body', index: 0 },
      { id: 'n', kind: 'stop' },
    );
    expect(locate(added, 'b')?.slot.index).toBe(1);
    expect(locate(updateBlock(program, 'b', { distance: 3 }), 'b')?.block).toMatchObject({
      distance: 3,
    });
    expect(locate(removeBlock(program, 'b'), 'b')).toBeNull();
    expect(program).toEqual(before);
  });
});
