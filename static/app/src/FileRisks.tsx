import { useMemo } from 'react';
import type { RuleJson } from '../../../shared/envelope';
import { review } from '../../../shared/review';
import { bySeverity, FINDING, type FindingCode } from '../../../shared/review-text';
import { risks as T } from './copy/risks';
import { Button } from './ui/basics';
import { RiskTitle } from './ui/risks';

/** The production review of a whole export. Runs here, on the whole rules: nothing is sent. */
export function FileRisks({ rules, name, onOpen }: { rules: RuleJson[]; name: (ref: number) => string; onOpen?: (ref: number) => void }) {
  const found = useMemo(() => {
    const by = new Map<FindingCode, number[]>();
    rules.forEach((r, i) => { for (const code of new Set(review(r).map((f) => f.code))) by.set(code, [...(by.get(code) ?? []), i]); });
    return [...by].sort(([a], [b]) => bySeverity(a, b));
  }, [rules]);
  if (!found.length) return null;
  return (
    <section className="grid gap-3 border-t border-border pt-6" aria-label={T.file}>
      <h2 className="text-base font-semibold">{T.file}</h2>
      <p>{T.fileLead(new Set(found.flatMap(([, refs]) => refs)).size, rules.length)}</p>
      {found.map(([code, refs]) => (
        <details key={code}>
          <summary className="cursor-pointer"><RiskTitle code={code} /> <span className="text-subtle tabular-nums">· {T.inRules(refs.length)}</span></summary>
          <p className="max-w-prose py-2 pl-6 text-subtle">{FINDING[code].why} {FINDING[code].fix}</p>
          <ul className="grid gap-1 pl-6">{refs.map((ref) => <li key={ref} className="wrap-anywhere">{onOpen ? <Button kind="link" onClick={() => onOpen(ref)}>{name(ref)}</Button> : name(ref)}</li>)}</ul>
        </details>
      ))}
      <p className="text-subtle">{T.limit}</p>
    </section>
  );
}
