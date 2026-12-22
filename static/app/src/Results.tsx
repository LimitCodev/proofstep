import { useEffect, useMemo, useRef, useState } from 'react';
import type { Outcome, RuleResult } from '../../../shared/contracts';
import type { Vault } from '../../../shared/envelope';
import type { File_ } from './App';
import type { CallFailed } from './api';
import { check } from './copy/check';
import { OUTCOME, results as T } from './copy/results';
import { rule as R } from './copy/rule';
import { analyzeAll, buildFinal, type FinalFile } from './flow';
import { Rule } from './Rule';
import { Button, Notice, StatusMark, Technical, Title, type Status } from './ui';
import { cost } from './words/summary';

export const OUTCOME_MARK: Record<Outcome, Status> = { optimized: 'verified', kept: 'review', already_minimal: 'neutral', not_analyzed: 'unknown' };
const PAGE = 200, LONG = 20; // with more rules than LONG, the download is off the screen
type Show = keyof typeof T.showing;
type Prep = { k: 'idle' } | { k: 'working'; done: number; total: number } | { k: 'failed'; code: string } | { k: 'ready'; file: FinalFile };
const saved = (r?: RuleResult) => (r?.before && r.after ? [r.before.dearest.base - r.after.dearest.base, r.before.dearest.perItem - r.after.dearest.perItem] : [0, 0]) as [number, number];

export function Results({ file, vault, onBack, onCheck }: { file: File_; vault: Vault; onBack: () => void; onCheck: () => void }) {
  const { rules, parsed, broken } = file.source, total = rules.length;
  const [got, setGot] = useState<ReadonlyMap<number, RuleResult>>(new Map());
  const [lost, setLost] = useState<ReadonlyMap<number, string>>(new Map());
  const [phase, setPhase] = useState<'running' | 'done' | 'stopped'>('running');
  const [picks, setPicks] = useState<Readonly<Record<number, boolean>>>({});
  const [prep, setPrep] = useState<Prep>({ k: 'idle' });
  const [saveDone, setSaveDone] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [query, setQuery] = useState(''), [show, setShow] = useState<Show>('all'), [page, setPage] = useState(0);
  const job = useRef<AbortController>(null), building = useRef<AbortController>(null);
  const rows = useRef(new Map<number, HTMLButtonElement>()), cameFrom = useRef<number | null>(null), end = useRef<HTMLElement>(null);
  const name = (ref: number) => String(rules[ref]!.name || check.unnamed);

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
  useEffect(() => { void run(rules.map((_, i) => i)); return () => { job.current?.abort(); building.current?.abort(); }; }, []); // one run per file
  useEffect(() => { if (open === null && cameFrom.current !== null) rows.current.get(cameFrom.current)?.focus(); }, [open]);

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

  const order = useMemo(() => {
    const refs = rules.map((_, i) => i);
    if (phase === 'running') return refs; // rows must not jump while they fill in
    return refs.sort((x, y) => { const a = saved(got.get(x)), b = saved(got.get(y)); return b[0] - a[0] || b[1] - a[1] || x - y; });
  }, [phase, got, rules]);

  if (open !== null) return <Rule rule={rules[open]!} name={name(open)} result={got.get(open)!} vault={vault} onBack={() => setOpen(null)} />;

  const seen = got.size + lost.size, q = query.trim().toLowerCase();
  const list = order.filter((ref) => (show === 'all' || got.get(ref)?.outcome === show) && name(ref).toLowerCase().includes(q));
  const at = Math.min(page, Math.max(0, Math.ceil(list.length / PAGE) - 1)), visible = list.slice(at * PAGE, (at + 1) * PAGE);
  const tally = (['optimized', 'kept', 'already_minimal', 'not_analyzed'] as const).map((o) => [o, [...got.values()].filter((r) => r.outcome === o).length] as const).filter(([, x]) => x > 0);
  const missing = rules.map((_, i) => i).filter((i) => !got.has(i)), dead = phase === 'done' && got.size === 0;
  const tenth = Math.floor((seen / total) * 10) * 10; // announced every 10 %

  return (
    <div className="grid gap-6">
      <header className="grid justify-items-start gap-1">
        <Button kind="link" onClick={onBack}>{T.back}</Button>
        <Title focus={cameFrom.current === null}>{file.name}</Title>
        <p className="text-subtle">{T.count(total)}</p>
      </header>
      {file.sample && <p className="text-subtle">{T.sample}</p>}
      {broken > 0 && <Notice s="review"><p>{T.broken(broken)}</p></Notice>}

      <p role="status" className="sr-only">
        {phase === 'running' ? `${T.loading(total)}. ${tenth}%` : phase === 'done' && !dead ? tally.map(([o, x]) => T.tally(o, x)).join(', ') : ''}
        {prep.k === 'ready' && prep.file.kept.length > 0 ? ` ${T.ready(prep.file.kept.length)}` : ''}
      </p>

      {phase === 'running' && (
        <div className="late flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="font-semibold">{T.loading(total)}</p>
          <progress className="h-1.5 w-48" max={total} value={seen} aria-label={T.loading(total)} />
          <p className="text-subtle tabular-nums">{T.done(seen, total)}</p>
          <Button kind="link" onClick={() => { job.current?.abort(); setPhase('stopped'); }}>{T.cancel}</Button>
        </div>
      )}
      {dead && (
        <Notice s="error" alert>
          <h2 className="text-base font-semibold">{T.failed}</h2><p>{T.failedBody}</p>
          <div><Button onClick={() => run(missing)}>{T.tryAgain}</Button></div>
          <Technical code={[...new Set(lost.values())].join(', ')} />
        </Notice>
      )}
      {!dead && phase !== 'running' && missing.length > 0 && (
        <Notice s="review" alert={phase === 'done'}>
          <h2 className="font-semibold">{T.partial(got.size, total)}</h2><p>{phase === 'done' ? T.dropped(missing.length) : T.stopped}</p>
          <div><Button onClick={() => run(missing)}>{(phase === 'done' ? T.retry : T.resume)(missing.length)}</Button></div>
        </Notice>
      )}
      {phase === 'done' && !dead && !missing.length && !optimized.length && (
        <section className="grid justify-items-start gap-2">
          <h2 className="text-lg font-semibold">{T.nothing}</h2><p>{T.nothingBody(total)}</p>
          <Button kind="primary" onClick={onCheck}>{check.title}</Button>
        </section>
      )}

      {!dead && (
        <section className="grid gap-3" aria-label={T.table}>
          {phase !== 'running' && (
            <ul className="flex flex-wrap gap-x-6 gap-y-1">
              {tally.map(([o, x]) => <li key={o} className={`flex items-center gap-2 ${o === 'optimized' ? 'text-base font-semibold' : ''}`}><StatusMark s={OUTCOME_MARK[o]} />{T.tally(o, x)}</li>)}
              {total > LONG && optimized.length > 0 && <li className="ml-auto"><Button kind="link" onClick={() => { end.current?.scrollIntoView?.(); end.current?.querySelector('button')?.focus(); }}>{T.jump}</Button></li>}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <input type="search" className="w-60 max-w-full rounded-sm border border-edge bg-input px-2 py-1.5 placeholder:text-subtlest" placeholder={T.filter} aria-label={T.filter}
              value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="sr-only">{T.show}</legend>
              {(Object.keys(T.showing) as Show[]).map((s) => (
                <label key={s} className="flex cursor-pointer items-center gap-1.5"><input type="radio" name="show" className="accent-brand" checked={show === s} onChange={() => { setShow(s); setPage(0); }} />{T.showing[s]}</label>
              ))}
            </fieldset>
          </div>
          <table className="results w-full border-collapse text-left">
            <caption className="sr-only">{T.table}</caption>
            <thead><tr className="border-b border-edge">
              <th scope="col" className="w-8 py-2"><span className="sr-only">{T.include}</span></th>
              <th scope="col" className="py-2 pr-4 font-semibold">{T.rule}</th><th scope="col" className="py-2 pr-4 font-semibold">{T.steps}</th><th scope="col" className="py-2 font-semibold">{T.result}</th>
            </tr></thead>
            <tbody>
              {visible.map((ref) => {
                const r = got.get(ref), hook = r?.outcome === 'optimized' && r.warnings.includes('INCOMING_WEBHOOK');
                return (
                  <tr key={ref} className="border-b border-border align-top">
                    <td className="py-2.5">{r?.outcome === 'optimized' && <input type="checkbox" className="mt-0.5 size-4 accent-brand" aria-label={T.includeRule(name(ref))} checked={chosen(r)} onChange={(e) => pick(ref, e.target.checked)} />}</td>
                    <td className="py-2.5 pr-4 wrap-anywhere">
                      {r ? <button type="button" ref={(b) => { if (b) rows.current.set(ref, b); else rows.current.delete(ref); }} className="cursor-pointer rounded-sm text-left font-medium text-link hover:underline" onClick={() => { cameFrom.current = ref; setOpen(ref); }}>{name(ref)}</button> : name(ref)}
                      {hook && <p className="max-w-prose pt-1 text-subtle">{R.warning.INCOMING_WEBHOOK}</p>}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums md:min-w-56">{r?.outcome === 'optimized' ? T.change(cost(r.before), cost(r.after)) : cost(r?.before)}</td>
                    <td className="py-2.5">
                      {r ? <span className="flex gap-2 whitespace-nowrap"><span className="pt-0.5"><StatusMark s={OUTCOME_MARK[r.outcome]} /></span>{OUTCOME[r.outcome]}</span> : phase !== 'running' || lost.has(ref) ? <span className="text-subtle">{T.notChecked}</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!list.length && <p className="text-subtle">{T.none}</p>}
          {list.length > PAGE && (
            <nav aria-label={T.pages} className="flex items-center gap-4">
              <Button kind="link" disabled={at === 0} onClick={() => setPage(at - 1)}>{T.previousPage}</Button>
              <span className="tabular-nums">{T.page(at * PAGE + 1, at * PAGE + visible.length, list.length)}</span>
              <Button kind="link" disabled={(at + 1) * PAGE >= list.length} onClick={() => setPage(at + 1)}>{T.nextPage}</Button>
            </nav>
          )}
        </section>
      )}

      {phase !== 'running' && optimized.length > 0 && (
        <section ref={end} className="grid justify-items-start gap-4" aria-label={T.prepare}>
          <div className="flex flex-wrap items-center gap-4">
            {prep.k !== 'ready' && <Button kind="primary" disabled={!include.length} aria-disabled={prep.k === 'working'} onClick={prepare}>{T.prepare}</Button>}
            {prep.k === 'working' ? <p className="flex items-center gap-2 tabular-nums"><StatusMark s="running" />{T.preparing(prep.done, prep.total)}</p>
              : prep.k !== 'ready' && <p className="text-subtle">{T.selected(include.length)}</p>}
          </div>
          {prep.k === 'failed' && <Notice s="error" alert><p>{T.prepFailed}</p><Technical code={prep.code} /></Notice>}
          {prep.k === 'ready' && (
            <>
              {prep.file.dropped.length > 0 && <Notice s="review" alert><p>{T.leftOut(prep.file.dropped.length)}</p><ul className="list-disc pl-5">{prep.file.dropped.map((d) => <li key={d}>{name(d)}</li>)}</ul></Notice>}
              {prep.file.kept.length === 0 ? <p>{T.noneLeft}</p> : (
                <>
                  <p className="flex items-center gap-2 text-base"><StatusMark s="verified" />{T.ready(prep.file.kept.length)}</p>
                  <Button kind="primary" onClick={() => download(prep.file.text)}>{T.download(prep.file.kept.length)}</Button>
                  <div className="max-w-prose"><h2 className="text-base font-semibold">{T.before}</h2><ol className="grid list-decimal gap-1 pt-2 pl-5">{T.next.map((s) => <li key={s}>{s}</li>)}</ol></div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
