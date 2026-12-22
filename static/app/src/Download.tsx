import type { Ref } from 'react';
import { results as T } from './copy/results';
import { Button, Notice, StatusMark, Technical } from './ui/basics';
import type { useDownload } from './useDownload';

type Props = { ref: Ref<HTMLElement>; name: (ref: number) => string } & Pick<ReturnType<typeof useDownload>, 'include' | 'prep' | 'prepare' | 'download'>;
export function Download({ ref, name, include, prep, prepare, download }: Props) {
  return (
    <section ref={ref} className="grid justify-items-start gap-4" aria-label={T.prepare}>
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
  );
}
