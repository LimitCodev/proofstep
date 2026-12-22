import { describe, expect, it } from 'vitest';
import { inBatches } from '../src/flow';

describe('batches', () => {
  const items = (n: number) => Array.from({ length: n }, (_, ref) => ({ ref }));
  async function collect(n: number, send: Parameters<typeof inBatches<{ ref: number }, { ref: number }>>[1]) {
    const done: number[] = [], lost: [number, string][] = [];
    await inBatches(items(n), send, { result: (r) => done.push(r.ref), lost: (r, why) => lost.push([r, why]) }, undefined, 0);
    return { done, lost };
  }
  it('sends deferred rules again and gives up on one that is deferred alone', async () => {
    const { done, lost } = await collect(5, async (g) => ({ results: g.slice(0, 2).filter((x) => x.ref !== 4), deferred: g.filter((x, i) => i >= 2 || x.ref === 4).map((x) => x.ref) }));
    expect(done.sort()).toEqual([0, 1, 2, 3]);
    expect(lost).toEqual([[4, 'budget']]);
  });
  it('ends when the server defers everything', async () => {
    expect((await collect(3, async (g) => ({ results: [], deferred: g.map((x) => x.ref) }))).lost).toHaveLength(3);
  });
  it('marks as lost a rule the server forgot', async () => {
    expect((await collect(2, async () => ({ results: [{ ref: 0 }], deferred: [] }))).lost).toEqual([[1, 'failed']]);
  });
});
