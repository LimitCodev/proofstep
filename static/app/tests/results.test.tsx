import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RuleJson } from '../../../shared/envelope';
import { calls, invoke, jsonFile, open, real, sample } from './helpers';
import { ready, samples } from './results-page';

describe('Results', () => {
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
