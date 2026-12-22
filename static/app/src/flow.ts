// Batches, retries and the final file. The server is asked, but every doubt ends in "not checked", never in "same".
import { LIMITS, type Logic, type Proof, type RuleResult } from '../../../shared/contracts';
import { batch, fromLogic, toLogic, wrap, type Parsed, type RuleJson } from '../../../shared/envelope';
import { pair } from '../../../shared/same';
import type { Vault } from '../../../shared/vault';
import { call, CallFailed } from './api';
import { HIDDEN, readText } from './read';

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

const verifyAll = (pairs: { ref: number; before: Logic; after: Logic }[], on: Hooks<{ ref: number; proof: Proof }>, signal?: AbortSignal, retryMs?: number) =>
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

export interface FinalFile { text: string; kept: number[]; dropped: number[] }
/** Builds the file to import and proves it again from its own text. Rules that do not come out proven are left out. */
export async function buildFinal(
  parsed: Extract<Parsed, { ok: true }>, picks: { ref: number; rule: RuleJson; logic: Logic }[], vault: Vault,
  suffix: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal, retryMs?: number,
): Promise<FinalFile> {
  const dropped: number[] = [];
  let left = picks.map((p) => {
    const same = fromLogic(p.rule, vault.unmask(p.logic)), renamed = { ...same, name: `${String(p.rule.name ?? '')}${suffix}` };
    return { ref: p.ref, original: p.rule, final: pair(p.rule, renamed, vault).stop ? same : renamed }; // a rule that prints its own name keeps it
  });
  while (left.length) {
    const text = JSON.stringify(wrap(parsed, left.map((r) => r.final)), null, 2), again = readText(text);
    const bad = new Set<number>(), pairs: { ref: number; before: Logic; after: Logic }[] = [];
    if (!again.ok || again.source.rules.length !== left.length) {
      for (const r of left) if (HIDDEN.test(JSON.stringify(r.final))) bad.add(r.ref); // a secret that did not come back
      if (!bad.size) for (const r of left) bad.add(r.ref);
    }
    else left.forEach((r, i) => {
      const p = pair(r.original, again.source.rules[i]!, vault);
      if (p.stop) bad.add(r.ref); else pairs.push({ ref: r.ref, before: p.before, after: p.after });
    });
    let done = 0, failed: CallFailed | undefined;
    onProgress(0, pairs.length);
    await verifyAll(pairs, {
      result: (r) => { if (r.proof.verdict !== 'proven') bad.add(r.ref); onProgress(++done, pairs.length); },
      lost: (ref, why, code) => { if (why === 'failed') failed = new CallFailed(code as CallFailed['code']); else bad.add(ref); },
    }, signal, retryMs);
    if (failed) throw failed;
    if (signal?.aborted) throw new CallFailed('NO_REPLY');
    if (!bad.size && pairs.length === left.length) return { text, kept: left.map((r) => r.ref), dropped };
    dropped.push(...bad);
    left = left.filter((r) => !bad.has(r.ref)); // the text changed, so everything in it is proven once more
  }
  return { text: '', kept: [], dropped };
}
