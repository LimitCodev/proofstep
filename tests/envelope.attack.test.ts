// Rule text is untrusted. Each case here once made two different rules look equal, or let a secret through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pair, Vault, type RuleJson } from '../shared/envelope';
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

test('secrets under other key names and shapes are hidden and restored', () => {
  const cases: [object, string][] = [
    ...['clientSecret', 'client_secret', 'api_key', 'x-api-key', 'refresh_token', 'Authorization', 'privateKey', 'targetUrl', 'dbPassword']
      .map((k): [object, string] => [{ [k]: 'canary-value' }, 'canary-value']),
    [{ body: 'Authorization: Basic dXNlcjpwYXNz' }, 'dXNlcjpwYXNz'],
    [{ body: 'Authorization: Basic dXNlcjpwYXNzd29yZA==' }, 'dXNlcjpwYXNzd29yZA'],
    [{ body: 'see https://user:hunter@host.example/x' }, 'hunter'],
    [{ body: '{"client_secret": "abc"}' }, 'abc'],
  ];
  for (const [value, secret] of cases) {
    const v = new Vault(), m = v.mask(value);
    assert.ok(!JSON.stringify(m).includes(secret), JSON.stringify(value));
    assert.deepEqual(v.unmask(m), value);
  }
});
