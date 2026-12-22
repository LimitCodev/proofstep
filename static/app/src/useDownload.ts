// Which rules go into the final file, and that file once it is proven.
import { useEffect, useRef, useState } from 'react';
import type { RuleResult } from '../../../shared/contracts';
import type { Vault } from '../../../shared/envelope';
import type { CallFailed } from './api';
import { results as T } from './copy/results';
import { buildFinal, type FinalFile } from './final';
import type { File_ } from './read';
import type { Got } from './useAnalysis';

type Prep = { k: 'idle' } | { k: 'working'; done: number; total: number } | { k: 'failed'; code: string } | { k: 'ready'; file: FinalFile };

export function useDownload(file: File_, vault: Vault, got: Got) {
  const { rules, parsed } = file.source;
  const [picks, setPicks] = useState<Readonly<Record<number, boolean>>>({});
  const [prep, setPrep] = useState<Prep>({ k: 'idle' });
  const [saveDone, setSaveDone] = useState(false);
  const building = useRef<AbortController>(null);
  useEffect(() => () => { building.current?.abort(); }, []);

  const optimized = [...got.values()].filter((r) => r.outcome === 'optimized');
  useEffect(() => {
    if (!optimized.length || saveDone || file.sample) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [optimized.length > 0, saveDone]);

  const chosen = (r: RuleResult) => r.outcome === 'optimized' && (picks[r.ref] ?? !r.warnings.includes('INCOMING_WEBHOOK'));
  const include = optimized.filter(chosen).sort((a, b) => a.ref - b.ref);
  /** The file on offer belongs to one selection: changing it takes the download away. */
  const pick = (ref: number, on: boolean) => { building.current?.abort(); setPrep({ k: 'idle' }); setPicks((p) => ({ ...p, [ref]: on })); };

  const prepare = async () => {
    if (prep.k === 'working') return; // not `disabled`, so that the keyboard focus stays on the button
    const c = new AbortController();
    building.current?.abort(); building.current = c;
    setPrep({ k: 'working', done: 0, total: include.length });
    try {
      const f = await buildFinal(parsed, include.map((r) => ({ ref: r.ref, rule: rules[r.ref]!, logic: r.logic! })), vault, T.suffix,
        (done, n) => { if (!c.signal.aborted) setPrep({ k: 'working', done, total: n }); }, c.signal);
      if (!c.signal.aborted) setPrep({ k: 'ready', file: f });
    } catch (e) { if (!c.signal.aborted) setPrep({ k: 'failed', code: (e as CallFailed).code ?? 'INTERNAL' }); }
  };
  const download = (text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a');
    a.href = url; a.download = T.fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setSaveDone(true);
  };
  return { optimized, chosen, include, pick, prep, prepare, download };
}
