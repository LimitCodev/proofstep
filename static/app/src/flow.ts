// Batches and retries. The server is asked, but every doubt ends in "not checked", never in "same".
import { LIMITS, type Logic, type Proof, type RuleResult } from '../../../shared/contracts';
import { batch, toLogic, type RuleJson } from '../../../shared/envelope';
import { pair } from '../../../shared/same';
import type { Vault } from '../../../shared/vault';
import { call, CallFailed } from './api';

/** `refused`: the server answered that this rule is not valid, so asking again would not help. */
export type Lost = 'failed' | 'refused' | 'budget' | 'tooLarge';
const REFUSED = new Set<string>(['INVALID_INPUT', 'NOT_A_RULE', 'MORE_THAN_ONE_RULE', 'TOO_LARGE']);
interface Hooks<R> { result(r: R): void; lost(ref: number, why: Lost, code?: string): void }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends items in batches, a few at a time. Every item ends in exactly one hook, unless `signal` stops the run. */
export async function inBatches<I extends { ref: number }, R extends { ref: number }>(
  items: I[], send: (items: I[]) => Promise<{ results: R[]; deferred: number[] }>, on: Hooks<R>, signal?: AbortSignal, retryMs = 800,
): Promise<void> {
  const queue: I[][] = [];
  const add = (list: I[]) => {
    for (const b of batch(list, LIMITS.batchBytes)) 'items' in b ? queue.push(b.items) : on.lost(b.tooLarge.ref, 'tooLarge');
  };
  const once = async (group: I[]) => {
    try { return await send(group); } catch (e) {
      if (REFUSED.has((e as CallFailed).code)) throw e;
      await wait(retryMs);
      if (signal?.aborted) throw e;
      return send(group);
    }
  };
  const worker = async () => {
    for (let group = queue.shift(); group && !signal?.aborted; group = queue.shift()) {
      let reply;
      try { reply = await once(group); } catch (e) {
        if (signal?.aborted) return;
        const { code, ref } = e as CallFailed, bad = group.find((i) => i.ref === ref), why = REFUSED.has(code) ? 'refused' : 'failed';
        if (bad && group.length > 1) { on.lost(bad.ref, why, code); add(group.filter((i) => i !== bad)); } // one bad rule must not take the others down
        else for (const i of group) on.lost(i.ref, why, code);
        continue;
      }
      if (signal?.aborted) return;
      const later: I[] = [];
      for (const i of group) {
        const r = reply.results.find((x) => x.ref === i.ref);
        if (r) on.result(r);
        else if (!reply.deferred.includes(i.ref)) on.lost(i.ref, 'failed', 'NO_REPLY');
        else if (group.length === 1) on.lost(i.ref, 'budget');
        else later.push(i);
      }
      // No progress at all: one by one, so the loop always ends.
      if (later.length === group.length) for (const i of later) queue.push([i]); else add(later);
    }
  };
  add(items);
  await Promise.all(Array.from({ length: LIMITS.concurrency }, worker));
}

export const verifyAll = (pairs: { ref: number; before: Logic; after: Logic }[], on: Hooks<{ ref: number; proof: Proof }>, signal?: AbortSignal, retryMs?: number) =>
  inBatches(pairs, (p) => call('verifyBatch', { v: 1, pairs: p }), on, signal, retryMs);

export const analyzeAll = (rules: { ref: number; rule: RuleJson }[], vault: Vault, on: Hooks<RuleResult>, signal: AbortSignal, retryMs?: number) =>
  inBatches(rules.map(({ ref, rule }) => ({ ref, logic: vault.mask(toLogic(rule)) })), (items) => call('analyzeBatch', { v: 1, items }), on, signal, retryMs);

export interface Checked { proof: Proof; logics: Logic[] }
/** Two whole rules in, one answer out. Throws CallFailed when nobody answered. */
export async function checkPair(before: RuleJson, after: RuleJson, vault: Vault, retryMs?: number): Promise<Checked> {
  const p = pair(before, after, vault), logics = [p.before, p.after];
  if (p.stop) return { proof: p.stop, logics };
  return new Promise((yes, no) => {
    verifyAll([{ ref: 0, before: p.before, after: p.after }], {
      result: (r) => yes({ proof: r.proof, logics }),
      lost: (_, why, code) => why === 'budget'
        ? yes({ proof: { verdict: 'unknown', reason: 'OUT_OF_BUDGET', detail: '' }, logics })
        : no(new CallFailed(why === 'tooLarge' ? 'TOO_LARGE' : (code as CallFailed['code']) ?? 'NO_REPLY')),
    }, undefined, retryMs).catch(no);
  });
}
