import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vault } from '../../../shared/vault';
import type { RuleJson } from '../../../shared/envelope';
import { buildFinal, inBatches } from '../src/flow';
import { readText } from '../src/read';
import { calls, invoke, jsonFile, open, real, sample } from './helpers';

const samples = 'Try it with sample rules', ready = () => screen.findByRole('button', { name: 'Prepare download' });
afterEach(() => { vi.restoreAllMocks(); });
function catchDownload() {
  const files: Blob[] = [];
  URL.createObjectURL = (b) => { files.push(b as Blob); return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return files;
}

describe('Results', () => {
  it('offers the download only after the final file was proven again', async () => {
    const files = catchDownload(), { user } = await open(samples);
    await user.click(await ready());
    const button = await screen.findByRole('button', { name: /^Download \d+ rules$/ });
    expect(calls('verifyBatch').length).toBeGreaterThan(0);
    await user.click(button);
    const out = readText(await files[0]!.text()), s = sample();
    if (!out.ok) throw new Error('unreadable');
    expect(out.source.parsed.root.cloud).toEqual(s.cloud);
    expect(out.source.rules.every((r) => String(r.name).endsWith(' · fewer steps'))).toBe(true);
    expect(JSON.stringify(out.source.rules)).not.toContain('~hidden');
    const oncall = out.source.rules.find((r) => String(r.name).startsWith('Page on-call'))!;
    expect(JSON.stringify(oncall)).toContain('https://hooks.example.invalid/REDACTED');
    expect(oncall.actor).toEqual(s.rules.find((r: RuleJson) => r.name === 'Page on-call for incidents').actor);
  });

  it('leaves out a rule that is not proven in the final file, and checks the rest again', async () => {
    invoke.mockImplementation(async (n, p) => {
      const r = await real(n, p);
      if (n === 'verifyBatch') for (const x of r.data.results) if (x.ref === 0) x.proof = { verdict: 'unknown', reason: 'OUT_OF_BUDGET', detail: '' };
      return r;
    });
    const { user } = await open(samples);
    await user.click(await ready());
    expect((await screen.findByRole('alert')).textContent).toContain('One rule changed while we built the file, so we left it out.');
    const sent = calls('verifyBatch').map(([, p]) => p.pairs.map((x: any) => x.ref));
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0].filter((x: number) => x !== 0));
    expect(screen.getByRole('button', { name: `Download ${sent[1].length} rules` })).toBeTruthy();
  });

  it('offers nothing when the final check fails', async () => {
    invoke.mockImplementation(async (n, p) => (n === 'verifyBatch' ? { ok: false, error: 'INTERNAL' } : real(n, p)));
    const { user } = await open(samples);
    await user.click(await ready());
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain("We couldn't check the final file");
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
  });

  it('takes the download away when the selection changes, and starts webhook rules unticked', async () => {
    const { user } = await open(samples);
    await user.click(await ready());
    await screen.findByRole('button', { name: /^Download/ });
    const hook = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Include Broken main build reopens tickets' });
    expect(hook.checked).toBe(false);
    await user.click(hook);
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
  });

  it('sends no secrets, names or authors', async () => {
    const { user } = await open(), s = sample();
    s.rules = s.rules.map((r: RuleJson, i: number) => ({ ...r, name: `canary-name ${i}`, authorAccountId: 'canary-author', tags: ['canary-tag'], ...(i === 1 ? { trigger: { ...r.trigger, value: { ...(r.trigger.value as object), webhookToken: 'canary-token' } } } : {}) }));
    await user.upload(screen.getByLabelText('Choose file'), jsonFile(s));
    await user.click(await ready());
    await screen.findByRole('button', { name: /^Download/ });
    expect(calls('analyzeBatch').length).toBeGreaterThan(0);
    expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/canary/i);
  });

  it('shows a total failure without results, and recovers', async () => {
    invoke.mockImplementation(async () => { throw new Error('offline'); });
    const { user } = await open(samples);
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain("We couldn't check your rules");
    invoke.mockImplementation(real);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await ready();
  });

  it('offers a way down to the download when the list is long', async () => {
    const { user } = await open(), s = sample();
    await user.upload(screen.getByLabelText('Choose file'), jsonFile({ ...s, rules: [...s.rules, ...s.rules, ...s.rules] }));
    const prepare = await ready();
    await user.click(screen.getByRole('button', { name: 'Go to download' }));
    expect(document.activeElement).toBe(prepare);
  });

  it('opens a rule with its steps before and after, and returns the focus to its row', async () => {
    const { user } = await open(samples);
    await ready();
    await user.click(screen.getByRole('button', { name: 'Triage new customer bugs' }));
    expect(within(screen.getByRole('list', { name: 'Before' })).getAllByText('Removed').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('list', { name: 'After' })).getAllByText('Added').length).toBeGreaterThan(0);
    expect(screen.getByText('Joined 2 JQL conditions into one')).toBeTruthy();
    expect(screen.getByText('Merge two edits')).toBeTruthy();
    expect(screen.getAllByText('Jira tells other rules that the work item changed')).toHaveLength(3);
    expect(document.body.textContent).not.toMatch(/~hidden/);
    await user.click(screen.getByRole('button', { name: 'All rules' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Triage new customer bugs' }));
  });
});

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

it('drops a rewrite whose secrets did not come back', async () => {
  const r = readText(JSON.stringify(sample()));
  if (!r.ok) throw new Error();
  const rule = r.source.rules[4]!, vault = new Vault();
  const logic = { trigger: rule.trigger, components: [...rule.components, { component: 'ACTION', type: 'codebarrel.action.log', value: '~hidden:999~' }], canOtherRuleTrigger: null };
  expect(await buildFinal(r.source.parsed, [{ ref: 4, rule, logic }], vault, '', () => {})).toEqual({ text: '', kept: [], dropped: [4] });
});
