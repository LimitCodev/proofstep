import { useState } from 'react';
import { FILE_ERROR } from './copy/files';
import { start as T } from './copy/start';
import { readFile, type FileError, type Source } from './read';
import { Button, FileButton, Notice, Title } from './ui/basics';

export function Start({ focus, onCheck, onSamples, onFile }: { focus: boolean; onCheck: () => void; onSamples: () => void; onFile: (name: string, s: Source) => void }) {
  const [error, setError] = useState<FileError | null>(null);
  const [over, setOver] = useState(false);
  const take = async (f: File) => {
    setError(null);
    const r = await readFile(f);
    if (r.ok) onFile(f.name, r.source); else setError(r.code);
  };
  return (
    <div className="grid gap-10">
      <header className="grid justify-items-start gap-4 md:pt-6">
        <Title focus={focus} className="max-w-prose text-2xl text-balance">{T.title}</Title>
        <div className="grid max-w-prose gap-1 text-base"><p className="font-medium">{T.tagline}</p><p className="text-subtle">{T.lead}</p></div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button kind="primary" onClick={onCheck}>{T.check}</Button>
          <Button onClick={onSamples}>{T.samples}</Button>
        </div>
      </header>

      <section className="grid max-w-prose gap-3" aria-labelledby="shorter">
        <h2 id="shorter" className="text-base font-semibold">{T.shorter}</h2>
        <div className={`grid gap-3 rounded-md border border-dashed border-edge p-5 ${over ? 'bg-hover' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void take(f); }}>
          <p>{T.drop}</p>
          <div className="flex flex-wrap items-center gap-3"><FileButton label={error ? T.another : T.choose} onFile={take} /><span className="text-subtle">{T.limits}</span></div>
          {error && (
            <Notice s="review" alert>
              <p>{FILE_ERROR[error]}</p>
              {error === 'NO_RULES' && <Button kind="link" onClick={onSamples}>{T.samples}</Button>}
            </Notice>
          )}
        </div>
        <details>
          <summary className="text-link">{T.how}</summary>
          <ol className="grid list-decimal gap-1 pt-2 pl-5">{T.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="pt-2 text-subtle">{T.admins}</p>
        </details>
      </section>
      <p className="max-w-prose text-subtle">{T.privacy}</p>
    </div>
  );
}
