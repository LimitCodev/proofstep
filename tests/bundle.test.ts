// tests/bundle.test.ts - what `forge deploy` would upload: built with Atlassian's own bundler, then called like Forge calls it
import { test } from 'node:test'; import { strict as assert } from 'node:assert';
import { readFileSync, statSync } from 'node:fs'; import { join } from 'node:path';

test('the real Forge bundle loads and every exported function answers', { timeout: 60_000 }, async (t) => {
  t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {});
  t.after(() => { delete process.env.PROOFSTEP_ENGINE; });
  const { getNodeBundler } = await import('@forge/bundler');
  const warnings: string[] = [], empty = async () => ({ script: '', version: '0' });
  const logger = { warn: (m: string) => warnings.push(m), info() {}, debug() {}, error() {}, trace() {} };
  const bundler = getNodeBundler(logger as never, { getNodeRuntimeWrapper: empty, getNodeRuntimeLoader: empty } as never, { readConfig: async () => ({ app: {} }) } as never);
  const { outputDir } = await bundler.bundle({ entryPoints: [{ name: 'index', path: 'src/index' }], appDirectory: process.cwd() } as never);
  const file = join(outputDir, 'index.cjs'), bytes = statSync(file).size;
  t.diagnostic(`bundle: ${bytes} bytes`); assert.deepEqual(warnings, []); assert.ok(bytes < 6_000_000);

  const { original, fixed, rewrite } = JSON.parse(readFileSync('fixtures/tempting-rewrite.json', 'utf8')), text = JSON.stringify;
  for (const backend of ['wasm', 'asmjs']) {
    process.env.PROOFSTEP_ENGINE = backend;
    delete require.cache[require.resolve(file)];
    const app = require(file);
    assert.deepEqual(Object.keys(app).sort(), ['explainCost', 'optimizeRule', 'resolver', 'reviewRule', 'verifyRule']);
    const invoke = (functionKey: string, payload: unknown) => app.resolver({ call: { functionKey, payload }, context: {} }, {});
    const logic = { trigger: original.trigger, components: original.components, canOtherRuleTrigger: false };
    assert.equal((await invoke('health', { v: 1 })).data.backend, backend);
    assert.equal((await invoke('analyzeBatch', { v: 1, items: [{ ref: 1, logic }] })).data.results[0].outcome, 'optimized');
    assert.equal((await invoke('verifyBatch', { v: 1, pairs: [{ ref: 1, before: logic, after: logic }] })).data.results[0].proof.verdict, 'proven');
    assert.ok((await invoke('explain', { v: 1, logic })).data.cost);
    assert.equal((await invoke('explain', { v: 1, logic: {} })).error, 'NOT_A_RULE');
    assert.equal(app.verifyRule({ original_rule: text(original), candidate_rule: text(fixed) }).verdict, 'proven');
    assert.equal(app.verifyRule({ original_rule: text(original), candidate_rule: text(rewrite) }).verdict, 'refuted');
    assert.ok(app.explainCost({ rule: text(original) }).steps_per_run); assert.equal(app.optimizeRule({ rule: text(original) }).changed, true); assert.ok(app.reviewRule({ rule: text(original) }).checked_for.length);
  }
});
