import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answer, headline, paste, right } from './check-page';
import { calls, invoke, open, real, tempting } from './helpers';

describe('Check a rewrite', () => {
  it('shows a case where the tempting example differs, in plain words', async () => {
    const { user } = await open('Check a rewrite', 'Load a tempting example', 'Check');
    await headline('Not the same');
    const a = within(answer()!);
    expect(a.getByText("Priority isn't Highest")).toBeTruthy();
    expect(a.getByText('Work type is Incident')).toBeTruthy();
    expect(a.getByText('Set priority to Highest')).toBeTruthy();
    expect(a.getByText('Nothing happens')).toBeTruthy();
    expect(a.getAllByText('missing from the rewrite')).toHaveLength(2);
    expect(a.getByText('Changed it on purpose? This is one difference. There may be others.')).toBeTruthy();
    expect(answer()!.textContent).not.toMatch(/Jira announces|any other value|Re-fetch/);
    expect(screen.getByRole('status').textContent).toContain('Not the same');
    await user.click(screen.getByRole('button', { name: 'Load the fixed version' }));
    expect(answer()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline('Same result');
    expect(answer()!.textContent).toContain("This is a proof against our model of Jira Automation, not Atlassian's code.");
    expect(answer()!.textContent).not.toContain('Both sides hold the same rule');
    expect(await screen.findByText('Steps per run: 4 to 5 before, 3 to 4 after')).toBeTruthy();
  });

  it('clears the verdict when a text is edited', async () => {
    const { user } = await open('Check a rewrite', 'Load a tempting example', 'Load the fixed version', 'Check');
    await headline('Same result');
    await user.click(within(right()).getByRole('button', { name: 'Edit as JSON' }));
    expect(answer()).not.toBeNull(); // looking at the JSON is not an edit
    paste('Rewrite', tempting().rewrite);
    expect(answer()).toBeNull();
    expect(screen.queryByText('Same result')).toBeNull();
  });

  it('drops an answer that arrives after the rule changed', async () => {
    let release = () => {};
    const { user } = await open('Check a rewrite', 'Load a tempting example', 'Load the fixed version');
    invoke.mockImplementationOnce(async (n, p) => { const r = await real(n, p); await new Promise<void>((y) => { release = y; }); return r; });
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(calls('verifyBatch')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Load a tempting example' }));
    await waitFor(() => release());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Same result')).toBeNull();
    expect(answer()).toBeNull();
  });

  it('keeps the keyboard focus on Check, and asks once however often it is pressed', async () => {
    let release = () => {};
    const { user } = await open('Check a rewrite', 'Load a tempting example');
    invoke.mockImplementationOnce(async (n, p) => { await new Promise<void>((y) => { release = y; }); return real(n, p); });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Check' });
    await user.click(button);
    await waitFor(() => expect(calls('verifyBatch')).toHaveLength(1));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false); // a browser takes the focus away from a disabled button
    await user.keyboard('{Enter}');
    release();
    await headline('Not the same');
    expect(calls('verifyBatch')).toHaveLength(1);
    expect(document.activeElement).toBe(button);
  });

  it('retries once, then fails without a verdict and offers to try again', async () => {
    const { user } = await open('Check a rewrite', 'Load a tempting example');
    invoke.mockImplementation(async () => ({ ok: false, error: 'ENGINE_UNAVAILABLE' }));
    await user.click(screen.getByRole('button', { name: 'Check' }));
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(alert.textContent).toContain("We couldn't check these rules");
    expect(calls('verifyBatch')).toHaveLength(2);
    invoke.mockImplementation(real);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await headline('Not the same');
  });

  it('treats an answer without a proof as a failure, never as the same', async () => {
    invoke.mockImplementation(async () => ({ ok: true, data: { results: [], deferred: [] }, engine: 'x', ms: 1 }));
    await open('Check a rewrite', 'Load a tempting example', 'Check');
    expect((await screen.findByRole('alert')).textContent).toContain("We couldn't check these rules");
  });
});
