import { useState, type ReactNode } from 'react';
import { check as T } from './copy/check';
import { FILE_ERROR } from './copy/files';
import { readFile, readText, type Read, type Source } from './read';
import { emptySide, type Key, type Side } from './sides';
import { Button, FileButton, StatusMark } from './ui/basics';

export function Panel({ k, side, read, asked, onChange, onToggle, onSource, onPick, onCopy, steps }: {
  k: Key; side: Side; read: Read | null; asked: boolean; onChange: (s: Side) => void; onToggle: () => void; onSource: (s: Source) => void; onPick: (i: number | null) => void;
  onCopy?: () => void; steps: ReactNode;
}) {
  const name = T.side[k], [filter, setFilter] = useState(''), [over, setOver] = useState(false);
  const file = async (f: File) => { const r = await readFile(f); if (r.ok) onSource(r.source); else onChange({ ...emptySide, bad: r.code }); };
  const typed = (text: string) => {
    const r = text.trim() ? readText(text) : null; // a pasted export with several rules becomes a list to pick from
    if (r?.ok && r.source.rules.length > 1) onSource(r.source); else onChange({ ...side, text, json: true, bad: null });
  };
  const several = side.rules.length > 1, waiting = several && side.pick === null && !side.text;
  const showJson = !waiting && (side.json || !read?.ok);
  const problem = side.bad ? FILE_ERROR[side.bad]
    : read && !read.ok ? (read.code === 'NOT_JSON' ? T.badJson(read.line) : FILE_ERROR[read.code])
      : waiting && asked ? T.pick(side.rules.length) : !side.text.trim() && !waiting && asked ? T.missing[k] : '';
  const options = side.rules.map((r, i) => ({ i, label: String(r.name || T.unnamed) })).filter((o) => o.i === side.pick || o.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const box = 'w-full min-w-0 rounded-sm border border-edge bg-input px-2 py-1.5 placeholder:text-subtlest';
  return (
    <section aria-labelledby={`side-${k}`} className={`grid min-w-0 content-start gap-3 rounded-md ${over ? 'bg-hover' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void file(f); }}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border pb-2">
        <h2 id={`side-${k}`} className="text-base font-semibold">{name}</h2>
        <span className="ml-auto flex flex-wrap gap-x-4">
          {onCopy && <Button kind="link" onClick={onCopy}>{T.copyLeft}</Button>}
          {read?.ok && <Button kind="link" aria-expanded={showJson} onClick={onToggle}>{side.json ? T.hideJson : T.editJson}</Button>}
          {(side.text || several) && <Button kind="link" aria-label={`${T.clear} ${name.toLowerCase()}`} onClick={() => onChange(emptySide)}>{T.clear}</Button>}
        </span>
      </div>
      {several && (
        <div className="grid gap-2 md:grid-cols-[2fr_3fr]">
          <input type="search" className={box} value={filter} placeholder={T.filter} aria-label={T.filterFor(name)} onChange={(e) => setFilter(e.target.value)} />
          <select className={box} aria-label={T.ruleFor(name)} value={side.pick ?? ''} onChange={(e) => onPick(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">{T.chooseRule}</option>
            {options.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
          </select>
        </div>
      )}
      {showJson && (
        <textarea className={`${box} h-44 resize-y font-mono text-xs`} spellCheck={false} placeholder={T.paste} aria-label={T.json(name)}
          aria-invalid={!!problem} aria-describedby={problem ? `problem-${k}` : undefined} value={side.text} onChange={(e) => typed(e.target.value)} />
      )}
      {problem && <p id={`problem-${k}`} role="alert" className="flex gap-2"><StatusMark s="review" />{problem}</p>}
      {!side.text && !several && <FileButton label={T.chooseFile} name={T.file(name)} onFile={file} />}
      {steps}
    </section>
  );
}
