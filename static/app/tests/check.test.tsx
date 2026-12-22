import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { toLogic } from '../../../shared/envelope';
import { edits } from '../src/Check';
import { calls, invoke, jsonFile, open, real, sample, tempting } from './helpers';

const left = () => screen.getByRole('region', { name: 'Original' }), right = () => screen.getByRole('region', { name: 'Rewrite' });
const answer = () => screen.queryByRole('region', { name: 'Answer' });
const paste = (side: 'Original' | 'Rewrite', v: unknown) => fireEvent.change(screen.getByRole('textbox', { name: `${side} rule as JSON` }), { target: { value: typeof v === 'string' ? v : JSON.stringify(v) } });
const headline = (name: string) => screen.findByRole('heading', { level: 2, name });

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

  it('makes one change to any original, says which, and leaves the verdict to Check', async () => {
    const { user } = await open('Check a rewrite'), { original } = tempting();
    expect(screen.queryByRole('button', { name: 'Break it for me' })).toBeNull();
    paste('Original', original);
    const again = () => user.click(screen.getByRole('button', { name: 'Break it for me' }));
    await again();
    const first = 'We removed this step from the rewrite: "Only if the work item matches project = LUM AND issuetype = Incident". Select Check to see if it matters.';
    expect(screen.getAllByText(first)).toHaveLength(2); // on the screen and for screen readers
    expect(answer()).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await headline('Not the same');
    await again();
    expect(answer()).toBeNull();
    expect(screen.queryByText(first)).toBeNull();
    expect(screen.getAllByText(/^We swapped two steps in the rewrite: "Only if .*", and "Then Set priority to Highest"/)).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Start from the original' }));
    expect(screen.queryByText(/^We swapped/)).toBeNull();
  });

  it('gets an answer for every change to every sample rule, and never edits the original', async () => {
    const seen = new Set<string>();
    for (const rule of sample().rules) {
      const text = JSON.stringify(rule), all = edits(rule);
      expect(all.length).toBeGreaterThan(0);
      for (const e of all) {
        expect(JSON.stringify(e.rule)).not.toBe(text);
        const r = await real('verifyBatch', { v: 1, pairs: [{ ref: 0, before: toLogic(rule), after: toLogic(e.rule) }] });
        expect(r.ok).toBe(true);
        seen.add(r.data.results[0].proof.verdict);
      }
      expect(JSON.stringify(rule)).toBe(text);
    }
    expect([...seen].sort()).toEqual(['proven', 'refuted', 'unknown']); // a change is not always a break
  });

  it('says which side is missing or broken, and on which line', async () => {
    const { user } = await open('Check a rewrite');
    paste('Original', '{\n  "a": 1,\n  oops\n}');
    expect(within(left()).getByRole('alert').textContent).toBe("This isn't valid JSON (line 3).");
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(within(right()).getByRole('alert').textContent).toBe('Add the rewritten rule.');
    expect(invoke).not.toHaveBeenCalled();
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

  it('moves the focus to the title of each screen', async () => {
    const { user } = await open('Check a rewrite');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Check a rewrite' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });
});

describe('Start', () => {
  it.each([
    ['{', "This file isn't valid JSON."], ['{"a":1}', "This file isn't an automation export."], ['{"rules":[]}', 'This export has no rules.'],
    [`{"trigger":{"type":"a"},"components":[],"components":[1]}`, 'has the same key twice'],
    [`{"trigger":{},"components":[${'['.repeat(20000)}${']'.repeat(20000)}]}`, 'nested too deeply'],
    [`"${'x'.repeat(5 * 1024 * 1024)}"`, 'This file is over 5 MB.'],
  ])('explains a bad file (%#)', async (text, message) => {
    const { user } = await open();
    await user.upload(screen.getByLabelText('Choose file'), jsonFile(text));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });
});
