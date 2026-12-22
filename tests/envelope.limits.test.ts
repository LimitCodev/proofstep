// tests/envelope.limits.test.ts - masking stays fast, and scrubbing leaves nothing behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseExport } from '../shared/envelope';
import { Vault } from '../shared/vault';
import { rule } from './helpers/verdict';

test('text around marks and leads is read in linear time', () => {
  const shapes: ((n: number) => string)[] = [(n) => `Authorization:${' '.repeat(n)}~hidden:1~`, (n) => `Authorization:${'\\'.repeat(n)}~hidden:1~`, (n) => `Authorization${' '.repeat(n)}`,
    (n) => `password${'\\'.repeat(n)}=`, (n) => `password=${' '.repeat(n)}`, (n) => `${'authorization: ~hidden:1~{{'.repeat(n / 27)}}}`, (n) => `Bearer${' '.repeat(n)}~`, (n) => 'https://~hidden:1~'.repeat(n / 18), (n) => 'Bearer ~hidden:'.repeat(n / 15)];
  shapes.forEach((shape, i) => { const start = performance.now(); new Vault().mask({ b: shape(400_000) }); assert.ok(performance.now() - start < 1_500, `shape ${i}: ${Math.round(performance.now() - start)} ms`); });
});

test('masking time grows with the text, not with its square', () => {
  for (const c of ['a', '-', 'token', 'authorization: ', 'https://', '{{', '{{a.concat("', '{{"a"}}', "'", 'eyJa.', 'eyJ-', 'sk-', '\\\\', 'token\\\\']) {
    const start = performance.now();
    new Vault().mask({ body: c.repeat(400_000 / c.length) });
    assert.ok(performance.now() - start < 1500, `${JSON.stringify(c)} took ${Math.round(performance.now() - start)} ms`);
  }
});

test('a wrapper with two places for a rule is refused', () => {
  const r = rule({ url: 'u' });
  for (const root of [{ rules: [r], rule: r }, { rules: [r], ...r }, { rule: r, ...r }]) assert.equal(parseExport(JSON.stringify(root)).ok, false);
});

test('scrubbing goes over a text once and takes secrets literally', () => {
  const v = new Vault(), secrets = ["a$&b{{x$'y}}", 'hid', 'hidden', '~hidden:', ...Array.from({ length: 200 }, (_, i) => `~${i}`)];
  v.mask({ headers: secrets.map((value) => ({ name: 'X-Key', value })) });
  const out = v.scrub(secrets.join(' '));
  assert.ok(out.length < 60 * secrets.length); assert.ok(!out.includes('a$&b'));
});

test('scrubbing many secrets that overlap themselves stays small', () => {
  const v = new Vault(), start = performance.now();
  v.mask({ headers: Array.from({ length: 210 }, (_, i) => ({ name: 'X-Key', value: 'a'.repeat(i + 3) })) });
  assert.match(v.scrub(`b ${'a'.repeat(25_000)} c`), /^b ~hidden:\d+~ c$/);
  assert.ok(performance.now() - start < 2_000, `${Math.round(performance.now() - start)} ms`);
});

test('scrubbing leaves no piece of a secret that overlaps or sits inside another', () => {
  const v = new Vault();
  v.mask({ headers: ['abcdef', 'defghijk', 'inner', 'outer{{x.inner}}'].map((value) => ({ name: 'X-Key', value })) });
  const out = v.scrub('1 abcdefghijk 2 outer{{x.inner}} 3');
  assert.match(out, /^1 ~hidden:\d+~ 2 ~hidden:\d+~ 3$/);
});

test('masking twice is the same as masking once', () => {
  for (const s of ['Authorization: Bearer abc123def', '"Authorization": "Basic dXNlcjpwYXNz"', 'password = "hunter22"', String.raw`{\"Authorization\":\"canary\"}`, 'https://u:pw@h.example/x']) {
    const v = new Vault(), once = v.mask({ s }), twice = v.mask(once);
    assert.notDeepEqual(once, { s }); assert.deepEqual(twice, once); assert.deepEqual(v.unmask(twice), { s });
  }
});
