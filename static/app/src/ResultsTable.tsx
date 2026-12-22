import { useMemo } from 'react';
import type { RuleResult } from '../../../shared/contracts';
import type { RuleJson } from '../../../shared/envelope';
import { OUTCOME, results as T } from './copy/results';
import { rule as R } from './copy/rule';
import { Button, OUTCOME_MARK, StatusMark } from './ui/basics';
import type { Got, Phase } from './useAnalysis';
import { cost } from './words/summary';

const PAGE = 200;
type Show = keyof typeof T.showing;
export interface View { query: string; show: Show; page: number }
const saved = (r?: RuleResult) => (r?.before && r.after ? [r.before.dearest.base - r.after.dearest.base, r.before.dearest.perItem - r.after.dearest.perItem] : [0, 0]) as [number, number];

export function ResultsTable({ rules, name, got, lost, phase, view, setView, chosen, pick, rows, onOpen }: {
  rules: RuleJson[]; name: (ref: number) => string; got: Got; lost: ReadonlyMap<number, string>; phase: Phase; view: View; setView: (v: View) => void;
  chosen: (r: RuleResult) => boolean; pick: (ref: number, on: boolean) => void; rows: Map<number, HTMLButtonElement>; onOpen: (ref: number) => void;
}) {
  const { query, show, page } = view;
  const order = useMemo(() => {
    const refs = rules.map((_, i) => i);
    if (phase === 'running') return refs; // rows must not jump while they fill in
    return refs.sort((x, y) => { const a = saved(got.get(x)), b = saved(got.get(y)); return b[0] - a[0] || b[1] - a[1] || x - y; });
  }, [phase, got, rules]);
  const q = query.trim().toLowerCase();
  const list = order.filter((ref) => (show === 'all' || got.get(ref)?.outcome === show) && name(ref).toLowerCase().includes(q));
  const at = Math.min(page, Math.max(0, Math.ceil(list.length / PAGE) - 1)), visible = list.slice(at * PAGE, (at + 1) * PAGE);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <input type="search" className="w-60 max-w-full rounded-sm border border-edge bg-input px-2 py-1.5 placeholder:text-subtlest" placeholder={T.filter} aria-label={T.filter}
          value={query} onChange={(e) => setView({ ...view, query: e.target.value, page: 0 })} />
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="sr-only">{T.show}</legend>
          {(Object.keys(T.showing) as Show[]).map((s) => (
            <label key={s} className="flex cursor-pointer items-center gap-1.5"><input type="radio" name="show" className="accent-brand" checked={show === s} onChange={() => setView({ ...view, show: s, page: 0 })} />{T.showing[s]}</label>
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
                  {r ? <button type="button" ref={(b) => { if (b) rows.set(ref, b); else rows.delete(ref); }} className="cursor-pointer rounded-sm text-left font-medium text-link hover:underline" onClick={() => onOpen(ref)}>{name(ref)}</button> : name(ref)}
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
          <Button kind="link" disabled={at === 0} onClick={() => setView({ ...view, page: at - 1 })}>{T.previousPage}</Button>
          <span className="tabular-nums">{T.page(at * PAGE + 1, at * PAGE + visible.length, list.length)}</span>
          <Button kind="link" disabled={(at + 1) * PAGE >= list.length} onClick={() => setView({ ...view, page: at + 1 })}>{T.nextPage}</Button>
        </nav>
      )}
    </>
  );
}
