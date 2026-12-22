import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vault } from '../../../shared/vault';
import type { RuleJson } from '../../../shared/envelope';
import { buildFinal } from '../src/final';
import { readText } from '../src/read';
import { calls, invoke, open, real, sample } from './helpers';
import { ready, samples } from './results-page';

afterEach(() => { vi.restoreAllMocks(); });
function catchDownload() {
  const files: Blob[] = [];
  URL.createObjectURL = (b) => { files.push(b as Blob); return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return files;
}

describe('Download', () => {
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
});

it('drops a rewrite whose secrets did not come back', async () => {
  const r = readText(JSON.stringify(sample()));
  if (!r.ok) throw new Error();
  const rule = r.source.rules[4]!, vault = new Vault();
  const logic = { trigger: rule.trigger, components: [...rule.components, { component: 'ACTION', type: 'codebarrel.action.log', value: '~hidden:999~' }], canOtherRuleTrigger: null };
  expect(await buildFinal(r.source.parsed, [{ ref: 4, rule, logic }], vault, '', () => {})).toEqual({ text: '', kept: [], dropped: [4] });
});
