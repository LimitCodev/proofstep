// tests/abi.test.ts - both builds of the engine must answer with the same bytes, and the fallback must really kick in
import { test, type TestContext } from 'node:test'; import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { OptimizeRuleOut } from '../shared/tool-contracts';
import { pair } from '../shared/same';
import { toLogic, type RuleJson } from '../shared/envelope';
import WASM_B64 from '../src/engine/wasm-bytes';

interface Abi { memory: { buffer: ArrayBuffer }; alloc(n: number): number; dealloc(p: number, n: number): void; engine_run(p: number, n: number): number }
const run = (e: Abi, input: unknown): Buffer => {
  const bytes = Buffer.from(JSON.stringify(input)), p = e.alloc(bytes.length);
  new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
  const q = e.engine_run(p, bytes.length) >>> 0, n = new DataView(e.memory.buffer).getUint32(q, true);
  const out = Buffer.from(new Uint8Array(e.memory.buffer, q + 4, n));        // Buffer.from copies
  e.dealloc(q, n + 4); e.dealloc(p, bytes.length);
  return out;
};
const fixture = (f: string) => JSON.parse(readFileSync(`fixtures/${f}.json`, 'utf8'));
const forget = (...files: string[]) => { for (const f of files) delete require.cache[require.resolve(f)]; };

test('Wasm and asm.js give identical bytes on every fixture', () => {
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(WASM_B64, 'base64'))).exports as unknown as Abi, asm = require('../src/engine/asm') as Abi;
  const sample: RuleJson[] = fixture('sample-export').rules, pairs = ['tempting-rewrite', 'two-repos-one-ticket'].map(fixture);
  const all = [...sample, ...pairs.flatMap((p) => [p.original, p.rewrite, p.fixed])];
  const inputs = [{ op: 'version' }, { op: 'nope' }, { op: 'analyze', logic: {} },
    ...all.flatMap((r) => [{ op: 'analyze', logic: toLogic(r) }, { op: 'explain', logic: toLogic(r) }, { op: 'analyze', logic: toLogic(r), quietSite: true, budget: 50 }]),
    ...pairs.flatMap((p) => [p.rewrite, p.fixed].map((x) => { const { before, after } = pair(p.original, x); return { op: 'verify', before, after }; }))];
  assert.equal(inputs.length, 3 + 14 * 3 + 4);
  for (const i of inputs) { const a = run(wasm, i); assert.ok(a.length > 10); assert.ok(a.equals(run(asm, i)), JSON.stringify(i).slice(0, 200)); }
});
test('without WebAssembly the engine falls back to asm.js, and a crash gives it fresh memory', (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(WebAssembly, 'Module', function () { throw new Error('blocked'); });
  forget('../src/engine/index', '../src/engine/asm');
  const e = require('../src/engine/index') as typeof import('../src/engine/index');
  assert.ok(e.engine<{ ok: boolean }>({ op: 'version' }).ok); assert.equal(e.backend, 'asmjs');
  const first = require('../src/engine/asm') as Abi;
  t.mock.method(TextDecoder.prototype, 'decode', () => { throw new RangeError('trap'); }, { times: 1 });
  assert.throws(() => e.engine({ op: 'version' }), e.EngineCrash);
  assert.ok(e.engine<{ ok: boolean }>({ op: 'version' }).ok); assert.notEqual(require('../src/engine/asm'), first);
});
/** The app loaded on top of an engine whose calls go through `wrap`. */
function appWith(t: TestContext, wrap: (real: Abi, p: number, n: number) => number, errors: string[] = []) {
  t.mock.method(console, 'error', (line: string) => { errors.push(line); }); t.mock.method(console, 'log', () => {});
  const Real = WebAssembly.Instance;
  t.mock.method(WebAssembly, 'Instance', function (m: WebAssembly.Module) {
    const x = new Real(m).exports as unknown as Abi;
    return { exports: { ...x, engine_run: (p: number, n: number) => wrap(x, p, n) } };
  });
  forget('../src/engine/index', '../src/adapt', '../src/validate', '../src/resolvers', '../src/actions');
  return { ...(require('../src/resolvers') as typeof import('../src/resolvers')).handlers(), ...(require('../src/actions') as typeof import('../src/actions')) };
}
test('one rule that crashes the engine does not change the answer of the others', (t) => {
  const errors: string[] = [], { analyzeBatch, verifyBatch, verifyRule } = appWith(t, (x, p, n) => {
    if (Buffer.from(x.memory.buffer, p, n).includes('BOOM')) throw new WebAssembly.RuntimeError('unreachable');
    return x.engine_run(p, n);
  }, errors);
  const rule = fixture('tempting-rewrite').original as RuleJson, ok = toLogic(rule);
  const boom = { ...ok, components: [{ ...ok.components[0]!, value: 'BOOM' }] };
  const a = analyzeBatch({ payload: { v: 1, items: [ok, boom, ok].map((logic, ref) => ({ ref, logic })) } });
  assert.ok(a.ok); assert.deepEqual(a.data.results.map((r) => r.outcome), ['optimized', 'not_analyzed', 'optimized']);
  const v = verifyBatch({ payload: { v: 1, pairs: [ok, boom, ok].map((x, ref) => ({ ref, before: x, after: x })) } });
  assert.ok(v.ok); assert.deepEqual(v.data.results.map((r) => r.proof.verdict), ['proven', 'unknown', 'proven']);
  assert.deepEqual(errors, ['analyze', 'verify'].map((name) => JSON.stringify({ name, error: 'ENGINE_CRASH' })), 'a crash inside a batch that answers is logged');
  const text = JSON.stringify({ ...rule, components: boom.components });
  assert.equal((verifyRule({ original_rule: text, candidate_rule: text }) as { error: string }).error, 'ENGINE_CRASH');
});
test('optimize_rule does not trust a rewrite the engine calls proven', (t) => {
  let sabotaged = 0;
  const { optimizeRule } = appWith(t, (x, p, n) => {
    const analyze = Buffer.from(x.memory.buffer, p, n).includes('"op":"analyze"'), q = x.engine_run(p, n) >>> 0;
    if (!analyze) return q;
    const size = new DataView(x.memory.buffer).getUint32(q, true), out = JSON.parse(Buffer.from(x.memory.buffer, q + 4, size).toString());
    out.result.logic.components.pop(); sabotaged++;
    const bytes = Buffer.from(JSON.stringify(out)), r = x.alloc(bytes.length + 4);
    new DataView(x.memory.buffer).setUint32(r, bytes.length, true); new Uint8Array(x.memory.buffer, r + 4, bytes.length).set(bytes);
    return r;
  });
  const rule = JSON.stringify(fixture('tempting-rewrite').original), out = optimizeRule({ rule }) as OptimizeRuleOut;
  assert.equal(sabotaged, 1); assert.deepEqual([out.changed, out.rule, out.certificate], [false, rule, undefined]); assert.match(out.summary, /final check/);
});
