import { describe, expect, it } from 'vitest';
import type { Logic, Witness } from '../../../shared/contracts';
import { align, story, steps } from '../src/words';

const logic = (...jql: string[]): Logic => ({ trigger: { component: 'TRIGGER', type: 'jira.issue.event.trigger:created' }, canOtherRuleTrigger: null,
  components: jql.map((value) => ({ component: 'CONDITION', type: 'jira.jql.condition', value })) });
const witness = (name: string, value: string, before = ['Send email'], after = ['Nothing happens']): Witness => ({ given: [{ name, value }], before, after, model: 'm' });
const given = (jql: string, value = 'any other value') => story(witness('priority', value), [logic(jql)]).given[0];

describe('given', () => {
  it('names the values that "any other value" excludes', () => {
    expect(given('priority = High')).toBe("Priority isn't High");
    expect(given('project = A AND priority not in (High, "Very high" , Low)')).toBe("Priority isn't High or Very high or Low");
  });
  it('does not claim a list it could not read in full', () => {
    expect(given('priority >= High')).toBe('Priority has a value neither version mentions');
    expect(given('priority = High AND priority in (membersOf("x"))')).toBe('Priority has a value neither version mentions');
  });
  it('answers at once on hostile text', () => {
    const start = performance.now();
    for (const tail of ['a'.repeat(1900), 'a,'.repeat(900), ' '.repeat(1900), '""'.repeat(900), 'a '.repeat(900), 'priority in ('.repeat(140), 'a'.repeat(2_000_000)]) given(`priority in (${tail}`);
    for (const s of ['Run a.' + 'a.'.repeat(50_000), 'x.y ' + '{'.repeat(100_000), 'Add comment "' + '"'.repeat(100_000) + 'x', '~hidden:' + '1'.repeat(100_000), 'Set ' + 'a'.repeat(100_000)])
      story(witness(s, 'true', [s], [`${s}x`]), []);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

it('keeps smart values next to a hidden one and never shows the mark', () => {
  const s = story(witness('a', 'true', ['Send web request to ~hidden:123456789012345678901~{{issue.key}}'], ['Send web request to ~hidden:123456789012345678902~']), []);
  expect(s.before[0]!.text).toBe('Send web request to (hidden value){{issue.key}}');
  expect(s.hidden).toBe('url');
});

it('names only the setting that differs when two effects read the same', () => {
  const mail = (body: string) => `jira.issue.outgoing.email ${JSON.stringify({ body, subject: 'Hi' })}`;
  const s = story(witness('a', 'true', [mail('one')], [mail('two')]), []);
  expect([s.before[0]!.text, s.after[0]!.text]).toEqual(['Send email "Hi", with body: one', 'Send email "Hi", with body: two']);
});

it('reads unknown components as words', () => {
  expect(steps({ ...logic(), components: [{ component: 'ACTION', type: 'com.example.marketplace.page-oncall' }] })[1]!.text).toBe('Run Page oncall');
});

it('aligns the longest common run', () => {
  expect(align(['a', 'b', 'c'], ['b', 'c', 'a'])).toEqual({ a: [false, true, true], b: [true, true, false] });
});
