import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answer, headline, left, paste, right } from './check-page';
import { calls, invoke, jsonFile, open, sample, tempting } from './helpers';

describe('Check a rewrite', () => {
  it('does not call the server when the rules run in different places', async () => {
    const { user } = await open('Check a rewrite');
    const { original } = tempting();
    paste('Original', original);
    paste('Rewrite', { ...original, actor: { type: 'ACCOUNT_ID', value: 'someone-else' } });
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline("We can't tell");
    expect(answer()!.textContent).toContain('do not share the same actor');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('never sends secrets, names or authors, and says that a hidden URL changed', async () => {
    const { user } = await open('Check a rewrite');
    const { original } = tempting();
    const hook = (url: string) => ({ component: 'ACTION', type: 'jira.issue.outgoing.webhook', schemaVersion: 1, children: [], conditions: [],
      value: { url, method: 'POST', headers: [{ id: '1', name: 'X-Api-Key', value: 'canary-header' }], customBody: 'token=canary-body-1' } });
    const rule = (url: string) => ({ ...original, name: 'canary-name', authorAccountId: 'canary-author', actor: { type: 'ACCOUNT_ID', value: 'canary-actor' }, tags: ['canary-tag'], projects: [{ projectId: 'canary-project' }],
      components: [...original.components, hook(url)] });
    paste('Original', rule('https://example.invalid/canary-url-1'));
    paste('Rewrite', rule('https://example.invalid/canary-url-2'));
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline('Not the same');
    await screen.findByText(/steps per run in both/);
    expect(calls('verifyBatch')).toHaveLength(1);
    expect(calls('explain')).toHaveLength(2);
    expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/canary/i);
    expect(answer()!.textContent).toContain('The web request URL changed (hidden).');
    expect(answer()!.textContent).toContain('Send web request to (hidden value)');
    expect(answer()!.textContent).not.toMatch(/~hidden/);
  });

  it('fills both sides from one export, filters by name and proposes the copy', async () => {
    const { user } = await open('Check a rewrite');
    const s = sample(), r = s.rules[4];
    s.rules.push({ ...r, id: 1, name: `Copy of ${r.name}` });
    await user.upload(screen.getByLabelText('Choose a file for the original'), jsonFile(s));
    const pick = await screen.findByRole('combobox', { name: 'Original rule' });
    expect(within(right()).getByRole('combobox').querySelectorAll('option')).toHaveLength(s.rules.length + 1);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(within(left()).getByRole('alert').textContent).toBe(`Choose a rule. This file has ${s.rules.length}.`);
    await user.type(screen.getByRole('searchbox', { name: 'Filter original rules by name' }), 'triage');
    expect([...pick.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a rule', r.name, `Copy of ${r.name}`]);
    await user.selectOptions(pick, r.name);
    expect(within(right()).getByRole<HTMLSelectElement>('combobox').selectedOptions[0]!.textContent).toBe(`Copy of ${r.name}`);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline('Same result');
    await user.selectOptions(pick, 'Choose a rule');
    expect(answer()).toBeNull();
  });

  it('starts the rewrite from the original', async () => {
    const { user } = await open('Check a rewrite');
    paste('Original', tempting().original);
    await user.click(screen.getByRole('button', { name: 'Start from the original' }));
    expect(JSON.parse(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Rewrite rule as JSON' }).value)).toEqual(tempting().original);
  });

  it('says which side is missing or broken, and on which line', async () => {
    const { user } = await open('Check a rewrite');
    paste('Original', '{\n  "a": 1,\n  oops\n}');
    expect(within(left()).getByRole('alert').textContent).toBe("This isn't valid JSON (line 3).");
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(within(right()).getByRole('alert').textContent).toBe('Add the rewritten rule.');
    expect(invoke).not.toHaveBeenCalled();
  });
});
