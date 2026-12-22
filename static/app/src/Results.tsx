import { useEffect, useRef, useState } from 'react';
import type { Vault } from '../../../shared/vault';
import { check } from './copy/check';
import { results as T } from './copy/results';
import { Download } from './Download';
import { FileRisks } from './FileRisks';
import type { File_ } from './read';
import { ResultsTable, type View } from './ResultsTable';
import { Rule } from './Rule';
import { Button, Notice, OUTCOME_MARK, StatusMark, Technical, Title } from './ui/basics';
import { useAnalysis } from './useAnalysis';
import { useDownload } from './useDownload';

const LONG = 20; // with more rules than this, the download is off the screen

export function Results({ file, vault, onBack, onCheck }: { file: File_; vault: Vault; onBack: () => void; onCheck: () => void }) {
  const { rules, broken } = file.source, total = rules.length;
  const { got, lost, phase, run, stop } = useAnalysis(rules, vault), final = useDownload(file, vault, got), { optimized, prep } = final;
  const [open, setOpen] = useState<number | null>(null);
  const [view, setView] = useState<View>({ query: '', show: 'all', page: 0 });
  const rows = useRef(new Map<number, HTMLButtonElement>()), cameFrom = useRef<number | null>(null), end = useRef<HTMLElement>(null);
  const name = (ref: number) => String(rules[ref]!.name || check.unnamed);
  useEffect(() => { if (open === null && cameFrom.current !== null) rows.current.get(cameFrom.current)?.focus(); }, [open]);

  if (open !== null) return <Rule rule={rules[open]!} name={name(open)} result={got.get(open)!} vault={vault} onBack={() => setOpen(null)} />;

  const seen = got.size + lost.size;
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
          <Button kind="link" onClick={stop}>{T.cancel}</Button>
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
          <ResultsTable rules={rules} name={name} got={got} lost={lost} phase={phase} view={view} setView={setView} chosen={final.chosen} pick={final.pick}
            rows={rows.current} onOpen={(ref) => { cameFrom.current = ref; setOpen(ref); }} />
        </section>
      )}

      {phase !== 'running' && optimized.length > 0 && <Download ref={end} name={name} {...final} />}
      {phase === 'done' && !dead && <FileRisks rules={rules} name={name} onOpen={(ref) => { if (got.has(ref)) { cameFrom.current = ref; setOpen(ref); } }} />}
    </div>
  );
}
