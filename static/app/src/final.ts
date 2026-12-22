// The file to import. Every doubt leaves a rule out: it never goes in unproven.
import type { Logic } from '../../../shared/contracts';
import { fromLogic, wrap, type Parsed, type RuleJson } from '../../../shared/envelope';
import { pair } from '../../../shared/same';
import type { Vault } from '../../../shared/vault';
import { CallFailed } from './api';
import { verifyAll } from './flow';
import { HIDDEN, readText } from './read';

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
