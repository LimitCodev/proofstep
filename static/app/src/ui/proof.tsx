import { useId } from 'react';
import type { Logic, Proof, Witness } from '../../../../shared/contracts';
import { lanes, MODEL_LIMIT, proof as P } from '../copy/proof';
import { story, type Effect } from '../words/story';

function Lane({ name, list, tag, fork }: { name: string; list: Effect[]; tag: string; fork: boolean }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h4 id={id} className={`flex pb-2 font-semibold ${fork ? 'max-md:pt-4 md:relative md:pl-8 md:before:absolute md:before:inset-y-0 md:before:left-[7px] md:before:border-l-2 md:before:border-edge' : ''}`}>{name}</h4>
      <ol className="lane text-base">
        {list.length === 0 && (
          <li className="text-subtle">
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true"><path d="M1 8h14" className="stroke-edge" strokeWidth="2.5" /></svg>{lanes.nothing}
          </li>
        )}
        {list.map((e, i) => (
          <li key={i}>
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
              {e.alone ? <rect x="2.5" y="2.5" width="11" height="11" transform="rotate(45 8 8)" className="fill-contradicted" /> : <circle cx="8" cy="8" r="5" className="fill-surface stroke-edge" strokeWidth="2" />}
            </svg>
            <span className="mr-2 wrap-anywhere">{e.text}</span>
            {e.alone && <span className="inline-block rounded-sm bg-contradicted-bg px-1.5 text-xs text-contradicted-text">{tag}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One situation, two outcomes, side by side under the version they belong to. */
export function Counterexample({ witness, logics }: { witness: Witness; logics: Logic[] }) {
  const s = story(witness, logics);
  return (
    <div>
      <div className="rounded-md border border-edge px-4 py-3">
        <h4 className="font-semibold">{lanes.given}</h4>
        <ul className="flex flex-wrap gap-x-6 gap-y-1 pt-1 text-base">
          {s.given.length ? s.given.map((g, i) => <li key={i} className="wrap-anywhere">{g}</li>) : <li>{lanes.always}</li>}
        </ul>
      </div>
      <div className="fork" aria-hidden="true" />
      <div className="grid gap-x-6 md:grid-cols-2">
        <Lane name={lanes.before} list={s.before} tag={lanes.missing} fork />
        <Lane name={lanes.after} list={s.after} tag={lanes.extra} fork />
      </div>
      {s.hidden && <p className="pt-2">{s.hidden === 'url' ? lanes.hiddenUrl : lanes.hiddenValue}</p>}
      <details className="pt-2 text-subtle"><summary>{lanes.reading}</summary><p className="max-w-prose pt-1">{s.model}.</p></details>
    </div>
  );
}

export function Assumptions({ proof }: { proof: Extract<Proof, { verdict: 'proven' }> }) {
  return (
    <>
      <p className="max-w-prose">{MODEL_LIMIT}</p>
      <details>
        <summary className="text-link">{P.assumes}</summary>
        <ul className="grid max-w-prose list-disc gap-1 pt-2 pl-5 text-subtle">
          {proof.assumptions.map((a) => <li key={a}>{P.assumption[a] ?? a}</li>)}
          {P.fixed.map((t) => <li key={t}>{t}</li>)}
          {proof.models > 1 && <li>{P.models(proof.models)}</li>}
        </ul>
      </details>
    </>
  );
}
