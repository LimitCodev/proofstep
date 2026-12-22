// One table with every text that once let a secret through, broke a mark or hid something from the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pair } from '../shared/same';
import { toLogic, type RuleJson } from '../shared/envelope';
import { Vault } from '../shared/vault';
import { verify } from '../src/adapt';

const S = 'c4nary1secret0';                       // the secret in every row
const TEXTS = [
  `Authorization: Bearer ${S}`, `"Authorization": "Basic ${S}"`, `password=${S}`, String.raw`{\"password\":\"${S}\"}`, String.raw`{\"Authorization\":\"${S}\"}`, String.raw`password=\${S}`, String.raw`password="\${S}`, String.raw`key=\${S}`, `Bearer ${S}`, `https://u:${S}@h.example/x`,
  ...['sk-', 'ghp_', 'sk_live_', 'npm_', 'xapp-', 'AIza', 'AKIA', 'eyJ'].flatMap((p) => [`use ${p}${S} now`, `{{${p}${S}}}`, `{{${p}${S}`, `{{x.concat("${p}${S}")}}`]),
  `eyJhbGciOiJIUzI1NiJ9.${S}.sig`, `{{eyJhbGciOiJIUzI1NiJ9.${S}.sig}}`,
  ...['~hidden:x-', '~hidden:1~', '~hidden:1~{{a}} '].flatMap((m) => ['Authorization: ', 'password=', 'Bearer ', 'https://'].map((lead) => `${lead}${m}${S}@h.example`)).filter((t) => !/^(password|Bearer).*\}\} /.test(t) && !/^https.*\}\} /.test(t)),
  `Authorization: ~hidden:1~{{a}} ${S} {{b}}`, `Authorization: {{a}} ${S} {{b}}`,
  `{{Authorization: }} ${S}`, `{{x.concat("Authorization: ")}} ${S}`, `{{authorization=}}${S}`, `https://{{user}}:${S}@h.example`, `{{https://}}password=${S}`,
  `{{x.concat("Bearer ${S}")}}`, `{{x.concat("{") Bearer ${S}`, `{{issue.key} Bearer ${S}`, `{{now password=${S}`, `Bearer ${S}{{x.concat("token=${S}")}}`, `{{a token=${S}}} token=${S} {{b token=${S}`,
];
const VALUES: object[] = [                        // the whole value is a secret because of its key
  ...[S, `https://h.example/{{x.concat("${S}")}}`, `https://h.example/{{${S}`, `https://h.example/{{x.concat("{${S}")}}`, `https://h.example/{{x{{${S}}}`].map((url) => ({ url })),
  { headers: { 'X-Sig': S } }, { headers: [{ key: 'X-Sig', value: S }] }, { headers: [{ name: 'X-Sig', value: S }] }, { headers: [`X-Sig: ${S}`] }, { token: { value: S } }, { tokens: [S] }, { webhookUrls: [S] },
];
const ROWS: object[] = [...TEXTS.map((body) => ({ body })), ...VALUES];

test('no row shows its secret, and every mark goes back to the same text, once or twice', () => {
  for (const row of ROWS) {
    const v = new Vault(), once = v.mask(row), name = `${JSON.stringify(row)} gave ${JSON.stringify(once)}`;
    assert.ok(!JSON.stringify(once).includes(S), name);
    assert.deepEqual(v.mask(once), once, name); assert.deepEqual(v.unmask(once), row, name);
  }
});

const rule = (id: string, value: object): RuleJson => ({ id: 1, name: 'r', projects: [], canOtherRuleTrigger: false,
  trigger: { id: 't', component: 'TRIGGER', type: 'jira.issue.event.trigger:created', value: {} },
  components: [{ id, component: 'ACTION', type: 'jira.issue.outgoing.webhook', schemaVersion: 1, value: value as never, children: [], conditions: [] }] });
const masked = (a: RuleJson, b: RuleJson) => { const p = pair(a, b); return (p.stop ?? verify(p.before, p.after)).verdict; };
const plain = (a: RuleJson, b: RuleJson) => verify(toLogic(a), toLogic(b)).verdict;

test('hiding never turns an answer into proven', () => {
  const clock = ['{{now}}', '{{now', '{{now.format("{{")}}', `{{password=${S}now`, `{{sk-${S}now}}`, `{{x.concat("token=${S} {{now}}")}}`, `{{ghp_${S}.random}}`, `{{Authorization: {{now}} ${S}`];
  for (const row of [...ROWS, ...clock.flatMap((c) => [{ body: c }, { url: `https://h.example/${c}` }])]) {
    const name = JSON.stringify(row), other = JSON.parse(name.replaceAll(S, 'an0ther1secret')) as object;
    if (masked(rule('1', row), rule('2', row)) === 'proven') assert.equal(plain(rule('1', row), rule('2', row)), 'proven', name);
    if (name.includes(S)) assert.notEqual(masked(rule('1', row), rule('1', other)), 'proven', name);
  }
});
