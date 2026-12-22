import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { answer, headline, paste } from './check-page';
import { calls, jsonFile, open, sample, tempting } from './helpers';
import { ready } from './results-page';

describe('Production review', () => {
  it('groups the risks of a file, sends nothing for it, and opens the rule', async () => {
    const { user } = await open(), s = sample();
    s.rules[0] = { ...s.rules[0], notifyOnError: 'NEVER' };
    await user.upload(screen.getByLabelText('Choose file'), jsonFile(s));
    await ready();
    const box = within(screen.getByRole('region', { name: 'Production review' }));
    expect(box.getByText('Nobody is told when the rule fails')).toBeTruthy();
    expect(JSON.stringify(calls('analyzeBatch'))).not.toContain('notifyOnError');
    await user.click(box.getAllByRole('button', { name: s.rules[0].name })[0]!);
    expect(screen.getByRole('heading', { level: 2, name: 'Before you turn it on' })).toBeTruthy();
  });

  it('names only the risks that the rewrite adds, and copies a note', async () => {
    const { user } = await open('Check a rewrite'), t = tempting();
    paste('Original', t.original); paste('Rewrite', { ...t.rewrite, components: [...t.rewrite.components, { ...t.rewrite.components.at(-1), id: '99', type: 'jira.issue.outgoing.webhook', value: { url: 'https://example.com/canary' } }] });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline('Not the same');
    expect(within(answer()!).getByText('New risks in the rewrite')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy review note' }));
    const text = write.mock.calls[0]![0];
    expect(text).toMatch(/^### ProofStep: Not the same/); expect(text).toContain('The rule sends a web request'); expect(text).not.toContain('canary');
    expect(await screen.findByText('Copied. Paste it in the change ticket.')).toBeTruthy();
  });

  it('says nothing about risks when the rewrite adds none', async () => {
    await open('Check a rewrite', 'Load a tempting example', 'Check');
    await headline('Not the same');
    expect(screen.queryByText('New risks in the rewrite')).toBeNull();
  });
});
