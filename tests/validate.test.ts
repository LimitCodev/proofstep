// tests/validate.test.ts - hostile payloads bounce, through the same call shape @forge/resolver receives in production
import { test } from 'node:test'; import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { Logic, Proof, RuleResult } from '../shared/contracts';
import { pair } from '../shared/same';
import { toLogic, type RuleJson } from '../shared/envelope';
import { resolver } from '../src/index';
import { handlers } from '../src/resolvers';

type Any = { ok: boolean; data?: any; error?: string; ref?: number; engine?: string };
const invoke = async (functionKey: string, payload?: unknown): Promise<Any> =>
  await resolver({ call: { functionKey, payload: payload as never }, context: {} } as never, { principal: { accountId: 'x' } } as never) as unknown as Any;
const fixture = (f: string) => JSON.parse(readFileSync(`fixtures/${f}.json`, 'utf8'));
const rules: RuleJson[] = fixture('sample-export').rules;
const good = toLogic(rules[2]!);
const items = (logic: unknown, ref: unknown = 7) => ({ v: 1, items: [{ ref, logic }] });
const nested = (levels: number) => { let x: unknown = 1; for (let i = 0; i < levels; i++) x = [x]; return x; };
const withValue = (value: unknown) => ({ ...good, components: [{ ...good.components[0]!, value }] });
const refused = async (fn: string, payload: unknown, error: string, ref?: number) =>
  assert.deepEqual(await invoke(fn, payload), ref === undefined ? { ok: false, error } : { ok: false, error, ref });

test('broken envelopes are INVALID_INPUT in the four resolvers', async () => {
  for (const [fn, ok] of [['analyzeBatch', items(good)], ['verifyBatch', { v: 1, pairs: [{ ref: 1, before: good, after: good }] }], ['explain', { v: 1, logic: good }], ['health', { v: 1 }]] as const) {
    assert.equal((await invoke(fn, ok)).ok, true, fn);
    for (const bad of [undefined, null, 'x', [], {}, { ...ok, v: 2 }, { ...ok, v: '1' }, { ...ok, accountId: 'x' }]) await refused(fn, bad, 'INVALID_INPUT');
  }
});
test('batch size, refs and unknown keys', async () => {
  const many = (n: number) => ({ v: 1, items: Array.from({ length: n }, (_, ref) => ({ ref, logic: { trigger: {}, components: [] } })) });
  assert.equal((await invoke('analyzeBatch', many(2_000))).ok, true);
  await refused('analyzeBatch', many(2_001), 'INVALID_INPUT');
  await refused('analyzeBatch', many(0), 'INVALID_INPUT');
  for (const ref of [-1, 1.5, '1', null, 2 ** 60]) await refused('analyzeBatch', items(good, ref), 'INVALID_INPUT');
  await refused('verifyBatch', { v: 1, pairs: [{ ref: 1, before: good, after: good }, { ref: 1, before: good, after: good }] }, 'INVALID_INPUT');
  await refused('analyzeBatch', { v: 1, items: [{ ref: 7, logic: good, extra: 1 }] }, 'INVALID_INPUT');
  await refused('analyzeBatch', items({ ...good, name: 'must not leave the browser' }), 'INVALID_INPUT', 7);
  await refused('analyzeBatch', items({ ...good, canOtherRuleTrigger: 'no' }), 'INVALID_INPUT', 7);
});
test('something that is not a rule is named by its ref', async () => {
  for (const x of [null, [], {}, { trigger: good.trigger }, { trigger: [], components: [] }, { trigger: good.trigger, components: {} }]) await refused('analyzeBatch', items(x), 'NOT_A_RULE', 7);
  await refused('verifyBatch', { v: 1, pairs: [{ ref: 3, before: good, after: {} }] }, 'NOT_A_RULE', 3);
  await refused('explain', { v: 1, logic: {} }, 'NOT_A_RULE');
});
test('hostile keys, nesting and size', async () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) await refused('analyzeBatch', items(withValue(JSON.parse(`{"a":[{"${key}":{}}]}`))), 'INVALID_INPUT', 7);
  await refused('analyzeBatch', items(withValue(nested(200_000))), 'INVALID_INPUT', 7);
  await refused('explain', { v: 1, logic: withValue(nested(200_000)) }, 'INVALID_INPUT');
  await refused('explain', nested(200_000), 'INVALID_INPUT');
  await refused('analyzeBatch', items(withValue('x'.repeat(400 * 1024))), 'INVALID_INPUT', 7);
  await refused('analyzeBatch', items(withValue(Array(400 * 1024).fill(0))), 'INVALID_INPUT', 7);
  // logic, components and node use three levels. The engine must be able to read the deepest rule we let in.
  await refused('explain', { v: 1, logic: withValue(nested(97)) }, 'INVALID_INPUT');
  assert.equal((await invoke('explain', { v: 1, logic: withValue(nested(96)) })).ok, true);
});
test('resolvers answer with the contract shapes', async () => {
  const all = await invoke('analyzeBatch', { v: 1, items: rules.map((r, ref) => ({ ref, logic: toLogic(r) })) });
  assert.deepEqual(all.data.results.map((r: RuleResult) => [r.ref, r.outcome]), rules.map((_, i) => [i, i === 7 ? 'already_minimal' : 'optimized']));
  assert.deepEqual(all.data.deferred, []); assert.match(all.engine!, /^\d+\.\d+\.\d+$/);
  const t = fixture('tempting-rewrite'), p = pair(t.original, t.rewrite), q = pair(t.original, t.fixed);
  const v = await invoke('verifyBatch', { v: 1, pairs: [{ ref: 4, before: p.before, after: p.after }, { ref: 5, before: q.before, after: q.after }] });
  assert.deepEqual(v.data.results.map((r: { ref: number; proof: Proof }) => [r.ref, r.proof.verdict]), [[4, 'refuted'], [5, 'proven']]);
  assert.deepEqual((await invoke('explain', { v: 1, logic: good })).data.cost.dearest, { base: 6, perItem: 0 });
  const h = (await invoke('health', { v: 1 })).data; assert.deepEqual([h.backend, h.node, h.arch, typeof h.firstCallMs], ['wasm', process.version, process.arch, 'number']);
});
test('numbers that JSON.parse rounds never give a verdict', async () => {
  const logic = (n: string): Logic => withValue(JSON.parse(n)) as Logic;
  const v = await invoke('verifyBatch', { v: 1, pairs: [{ ref: 1, before: logic('9007199254740993'), after: logic('9007199254740992') }, { ref: 2, before: good, after: good }] });
  assert.deepEqual(v.data.results.map((r: { proof: Proof }) => r.proof.verdict), ['unknown', 'proven']);
  assert.equal((await invoke('analyzeBatch', items(logic('9007199254740993')))).data.results[0].outcome, 'not_analyzed');
});
test('after 12 s the rest is deferred, and at least one item is always done', () => {
  const run = (tick: number, n: number) => {
    let clock = 0;
    const r = handlers(() => (clock += tick)).analyzeBatch({ payload: { v: 1, items: Array.from({ length: n }, (_, ref) => ({ ref, logic: good })) } });
    assert.ok(r.ok); return [r.data.results.map((x) => x.ref), r.data.deferred];
  };
  assert.deepEqual(run(5_000, 6), [[0, 1, 2], [3, 4, 5]]);
  assert.deepEqual(run(60_000, 2), [[0], [1]]);
  assert.deepEqual(run(0, 3), [[0, 1, 2], []]);
});
test('logs carry counts, never the rule', async (t) => {
  const lines: string[] = [];
  for (const k of ['log', 'error'] as const) t.mock.method(console, k, (...a: unknown[]) => { lines.push(a.join(' ')); });
  const secret = withValue('CANARY-7F3A');
  await invoke('analyzeBatch', items(secret)); await invoke('explain', { v: 1, logic: secret }); await invoke('explain', { v: 1, logic: { ...secret, name: 'CANARY-7F3A' } });
  assert.equal(lines.length, 3); assert.ok(!lines.join().includes('CANARY'));
});
