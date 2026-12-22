// Asks about every rule of one file, once, and keeps what came back and what got lost.
import { useEffect, useRef, useState } from 'react';
import type { RuleResult } from '../../../shared/contracts';
import type { RuleJson } from '../../../shared/envelope';
import type { Vault } from '../../../shared/vault';
import { analyzeAll } from './flow';

export type Got = ReadonlyMap<number, RuleResult>;
export type Phase = 'running' | 'done' | 'stopped';

export function useAnalysis(rules: RuleJson[], vault: Vault) {
  const [got, setGot] = useState<Got>(new Map());
  const [lost, setLost] = useState<ReadonlyMap<number, string>>(new Map());
  const [phase, setPhase] = useState<Phase>('running');
  const job = useRef<AbortController>(null);

  const run = async (refs: number[]) => {
    const c = new AbortController();
    job.current = c;
    setPhase('running');
    setLost((l) => new Map([...l].filter(([ref]) => !refs.includes(ref))));
    const lose = (ref: number, code: string) => setLost((l) => new Map(l).set(ref, code)), keep = (r: RuleResult) => setGot((g) => new Map(g).set(r.ref, r));
    await analyzeAll(refs.map((ref) => ({ ref, rule: rules[ref]! })), vault, {
      result: keep,
      // Too big, too many cases or not valid is an answer about the rule. A dropped connection is not.
      lost: (ref, why, code) => (why === 'failed' ? lose(ref, code ?? 'NO_REPLY') : keep({
        ref, outcome: 'not_analyzed', rewrites: [], refused: [], skipped: [], opaque: [], warnings: [], proof: { verdict: 'unknown', reason: why === 'refused' ? 'UNSUPPORTED_COMPONENT' : 'OUT_OF_BUDGET', detail: '' },
      })),
    }, c.signal);
    if (!c.signal.aborted) setPhase('done');
  };
  useEffect(() => { void run(rules.map((_, i) => i)); return () => { job.current?.abort(); }; }, []); // one run per file
  const stop = () => { job.current?.abort(); setPhase('stopped'); };
  return { got, lost, phase, run, stop };
}
