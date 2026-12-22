import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { toLogic } from '../../../shared/envelope';
import { edits } from '../src/edits';
import { answer, headline, paste } from './check-page';
import { invoke, open, real, sample, tempting } from './helpers';

describe('Check a rewrite', () => {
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
});
