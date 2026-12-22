// Rule text is untrusted. Each case here once made two different rules look equal, or let a secret through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pair, parseExport, Vault, type RuleJson } from '../shared/envelope';
import { verify } from '../src/adapt';

const rule = (value: object): RuleJson => ({
  id: 1, name: 'r', projects: [], canOtherRuleTrigger: false,
  trigger: { id: 't', component: 'TRIGGER', type: 'jira.issue.event.trigger:created', value: {} },
  components: [{ id: '1', component: 'ACTION', type: 'jira.issue.outgoing.webhook', schemaVersion: 1, value: value as never, children: [], conditions: [] }],
});
const verdict = (a: RuleJson, b: RuleJson, vault?: Vault) => { const p = pair(a, b, vault); return (p.stop ?? verify(p.before, p.after)).verdict; };

test('a forged placeholder never stands for a real secret', () => {
  for (const n of [1, 2, 3]) {
    assert.equal(verdict(rule({ url: 'https://real.example' }), rule({ url: `~hidden:${n}~` })), 'refuted');
    assert.equal(verdict(rule({ url: 'u', body: 'token=abcdef123' }), rule({ url: 'u', body: `token=~hidden:${n}~` })), 'refuted');
  }
});

test('a placeholder from another session is not taken for ours, and ours still is', () => {
  const real = rule({ url: 'https://x.example' }), ours = new Vault(), theirs = new Vault();
  const masked = (v: Vault) => ({ ...real, ...v.mask({ trigger: real.trigger, components: real.components }) }) as RuleJson;
  const own = masked(ours), foreign = masked(theirs);
  assert.equal(verdict(real, own, ours), 'proven');
  assert.equal(verdict(real, foreign, ours), 'refuted');
});

test('smart values and ordinary text around a secret stay visible', () => {
  const v = new Vault(), body = 'Deploy {{issue.key}} to https://host.example/a@b with basic plan; contact a@b.example', m = v.mask({ body });
  assert.deepEqual(m, { body });
  assert.match(JSON.stringify(v.mask({ body: 'https://{{user.name}}:hunter@h.example' })), /\{\{user\.name\}\}/);
});

test('secrets under other key names and shapes are hidden and restored', () => {
  const cases: [object, string][] = [
    ...['clientSecret', 'client_secret', 'api_key', 'x-api-key', 'refresh_token', 'Authorization', 'privateKey', 'targetUrl', 'dbPassword', 'secret_key', 'secretKey', 'signingKey', 'tokenValue']
      .map((k): [object, string] => [{ [k]: 'canary-value' }, 'canary-value']),
    [{ body: 'Authorization: Basic dXNlcjpwYXNz' }, 'dXNlcjpwYXNz'],
    [{ body: 'Authorization: Basic dXNlcjpwYXNzd29yZA==' }, 'dXNlcjpwYXNzd29yZA'],
    [{ body: 'see https://user:hunter@host.example/x' }, 'hunter'],
    [{ body: '{"client_secret": "abc"}' }, 'abc'],
    ...['GenieKey 1234-abcd', 'ApiKey abcd', 'SSWS abcd', 'Digest username="u", response="abcd"', 'AWS4-HMAC-SHA256 Credential=K/x, Signature=abcd', 'abcd', 'abcd and more']
      .map((h): [object, string] => [{ body: `Authorization: ${h}` }, 'abcd']),
    ...['~hidden:1~ SSWS canary', '~hidden:1~canary', '"~hidden:1~" canary'].map((h): [object, string] => [{ body: `Authorization: ${h}` }, 'canary']),
    [{ body: 'https://user:p@ssw0rd@host.example/x?mail=a@b.example' }, 'ssw0rd'],
    [{ body: 'https://{{user.name}}:hunter@host.example' }, 'hunter'],
    [{ body: 'secret_key=canary, signingKey: canary, "encryption-key": "canary"' }, 'canary'],
    [{ headers: { 'X-Signature': 'canary' } }, 'canary'], [{ headers: [{ key: 'X-Signature', value: 'canary' }] }, 'canary'], [{ headers: ['X-Signature: canary'] }, 'canary'],
    [{ token: { value: 'canary' } }, 'canary'], [{ apiTokens: ['canary'] }, 'canary'], [{ webhookUrls: ['canary'] }, 'canary'],
    [{ body: String.raw`{\"password\":\"canary\"}` }, 'canary'], [{ body: String.raw`{\"Authorization\":\"canary\"}` }, 'canary'],
    ...['sk_live_', 'npm_', 'xapp-', 'AIza', 'AKIA'].map((p): [object, string] => [{ body: `use ${p}0123456789ABCDEF now` }, '0123456789ABCDEF']),
  ];
  for (const [value, secret] of cases) {
    const v = new Vault(), m = v.mask(value);
    assert.ok(!JSON.stringify(m).includes(secret), JSON.stringify(value));
    assert.deepEqual(v.unmask(m), value);
  }
});

test('headers that say nothing secret stay visible', () => {
  const headers = [{ id: 'h1', name: 'Accept', value: 'text/plain' }, { key: 'Content-Type', value: 'application/json' }, { Accept: 'text/plain' }];
  assert.deepEqual(new Vault().mask({ headers }), { headers });
  const m = JSON.stringify(new Vault().mask({ headers: [{ id: 'h2', name: 'X-Key', value: 'k', headerSecure: false }] }));
  assert.ok(m.includes('"h2"') && m.includes('X-Key'));
});

test('masking twice is the same as masking once', () => {
  for (const s of ['Authorization: Bearer abc123def', '"Authorization": "Basic dXNlcjpwYXNz"', 'password = "hunter22"', String.raw`{\"Authorization\":\"canary\"}`, 'https://u:pw@h.example/x']) {
    const v = new Vault(), once = v.mask({ s }), twice = v.mask(once);
    assert.notDeepEqual(once, { s }); assert.deepEqual(twice, once); assert.deepEqual(v.unmask(twice), { s });
  }
});

test('masking time grows with the text, not with its square', () => {
  for (const c of ['a', '-', 'token', 'authorization: ', 'https://', '{{', 'eyJa.', 'eyJ-', 'sk-', '\\\\', 'token\\\\']) {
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

test('a smart value with a brace inside is still a smart value', () => {
  const log = (name: string, value: string) => ({ ...rule({}), name, components: [{ component: 'ACTION', type: 'codebarrel.action.log', value }] }) as RuleJson;
  for (const v of ['{{rule.name}}', '{{rule.name.concat("{")}}', '{{rule.name.replace("{x}", "")}}', '{{rule.name.concat("}")}}'])
    assert.equal(verdict(log('A', v), log('B', v)), 'unknown', v);
  // Hidden inside a URL, the engine must still see that the text changes with the clock.
  const at = (id: string, url: string) => { const r = rule({ url }); return { ...r, components: [{ ...r.components[0]!, id }] } as RuleJson; };
  for (const v of ['{{now}}', '{{now.format("{yyyy}")}}', '{{now.format("yyyy}")}}'])
    assert.equal(verdict(at('1', `https://x.example/${v}`), at('2', `https://x.example/${v}`)), 'unknown', v);
  const v = new Vault(), body = { url: 'https://x.example/{{now.format("{yyyy}")}}', b: 'Authorization: Bearer abc{{x.concat("{")}}\nmore {{a.concat("{")}}' };
  assert.deepEqual(v.unmask(v.mask(body)), body); assert.equal(v.unmask(`see ${v.mask(body).url} now`), `see ${body.url} now`);
});
