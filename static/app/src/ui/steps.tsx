import type { Logic } from '../../../../shared/contracts';
import { words } from '../copy/words';
import { compareSteps, type Mark } from '../words/compare';
import { steps, type Step } from '../words/steps';

const SIGN: Record<Mark, string> = { removed: '−', added: '+', moved: '↕', changed: '~' };
const INDENT = ['', 'ml-5', 'ml-10', 'ml-15', 'ml-20'];
export function Steps({ list, marks, label }: { list: Step[]; marks?: (Mark | undefined)[]; label: string }) {
  return (
    <ol aria-label={label} className="grid gap-px">
      {list.map((s, i) => {
        const m = marks?.[i], Tag = m === 'added' ? 'ins' : m === 'removed' ? 'del' : 'span';
        return (
          <li key={i} className={`border-l-3 py-1 pr-2 pl-2 ${INDENT[Math.min(s.depth, 4)]} ${m ? `${m === 'removed' ? 'border-edge' : 'border-running'} bg-sunken` : 'border-transparent'}`}>
            <Tag className="flex items-baseline gap-2">
              <span className="min-w-0 wrap-anywhere"><span className="font-semibold">{s.lead}</span>{s.text && ` ${s.text}`}</span>
              {m && <span className="ml-auto shrink-0 text-xs text-subtle"><span aria-hidden="true">{SIGN[m]} </span>{words.mark[m]}</span>}
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}
export function useSteps(before: Logic | null, after: Logic | null) {
  const a = before && steps(before), b = after && steps(after);
  return { a, b, marks: a && b ? compareSteps(a, b) : null };
}
