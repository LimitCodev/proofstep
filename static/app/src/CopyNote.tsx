import { useState } from 'react';
import { risks as T } from './copy/risks';
import { rule } from './copy/rule';
import { Button } from './ui/basics';

export function CopyNote({ text }: { text: string }) {
  const [state, setState] = useState<{ of: string; ok: boolean } | null>(null), now = state?.of === text ? state : null; // another answer: not copied yet
  const copy = () => navigator.clipboard.writeText(text).then(() => setState({ of: text, ok: true }), () => setState({ of: text, ok: false }));
  return (
    <div className="grid justify-items-start gap-2">
      <div className="flex items-center gap-3"><Button onClick={copy}>{T.copy}</Button>{now && <span role="status">{now.ok ? T.copied : rule.copyFailed}</span>}</div>
      {now && !now.ok && <textarea readOnly aria-label={T.noteLabel} value={text} className="h-44 w-full rounded-sm border border-edge bg-input p-2 font-mono text-xs" onFocus={(e) => e.target.select()} />}
    </div>
  );
}
