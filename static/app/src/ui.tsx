import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Logic, Proof, Witness } from '../../../shared/contracts';
import { check } from './copy/check';
import { lanes, MODEL_LIMIT, proof as P } from './copy/proof';
import { words } from './copy/words';
import { compareSteps, type Mark } from './words/compare';
import { steps, type Step } from './words/steps';
import { story, type Effect } from './words/story';

export type Status = 'verified' | 'review' | 'contradicted' | 'unknown' | 'neutral' | 'error' | 'running';
const GLYPH: Partial<Record<Status, string>> = {
  verified: 'M4.5 8.2l2.3 2.3 4.7-5', review: 'M8 6v3.6M8 11.8v.1', contradicted: 'M5.3 5.3l5.4 5.4m0-5.4-5.4 5.4',
  unknown: 'M6.2 6.3a1.8 1.8 0 1 1 2.5 1.7c-.5.3-.7.6-.7 1.2M8 11.5v.1', error: 'M8 4v4.6M8 11.6v.1',
};
/** Each state has its own shape, so it reads without colour. The text next to it says the same, so it is hidden from screen readers. */
export function StatusMark({ s, big = false }: { s: Status; big?: boolean }) {
  return (
    <svg className={`shrink-0 ${big ? 'size-7' : 'size-4'} ${s === 'running' ? 'spin' : ''}`} viewBox="0 0 16 16" aria-hidden="true" fill="none">
      {s === 'verified' && <circle cx="8" cy="8" r="7.5" className="fill-verified" />}
      {s === 'review' && <path d="M8 .8 15.6 15H.4z" className="fill-review" />}
      {s === 'contradicted' && <path d="M5 .5h6L15.5 5v6L11 15.5H5L.5 11V5z" className="fill-contradicted" />}
      {s === 'error' && <circle cx="8" cy="8" r="7.5" className="fill-contradicted" />}
      {s === 'unknown' && <circle cx="8" cy="8" r="6.8" className="stroke-unknown" strokeWidth="2" strokeDasharray="3 2.3" />}
      {s === 'neutral' && <circle cx="8" cy="8" r="3" className="fill-unknown" />}
      {s === 'running' && <path d="M8 1.5A6.5 6.5 0 1 1 1.5 8" className="stroke-running" strokeWidth="2" strokeLinecap="round" />}
      {GLYPH[s] && <path d={GLYPH[s]} className={s === 'unknown' ? 'stroke-unknown' : 'stroke-inverse'} strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

const BUTTON = {
  primary: 'bg-brand text-inverse hover:bg-brand-hover px-3 py-1.5 font-medium',
  plain: 'border border-edge hover:bg-hover px-3 py-1.5 font-medium',
  link: 'text-link hover:underline underline-offset-2',
};
export function Button({ kind = 'plain', className = '', ...rest }: { kind?: keyof typeof BUTTON } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`cursor-pointer rounded-sm text-left disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60 ${BUTTON[kind]} ${className}`} {...rest} />;
}

/** Screen title. Takes the focus when the screen changes, so a screen reader starts at the top. */
export function Title({ children, focus = true, className = 'text-xl' }: { children: ReactNode; focus?: boolean; className?: string }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) h.current?.focus(); }, []); // only when the screen appears
  return <h1 ref={h} tabIndex={-1} className={`${className} font-semibold wrap-anywhere`}>{children}</h1>;
}

export function Notice({ s, children, alert = false }: { s: Status; children: ReactNode; alert?: boolean }) {
  const bg = s === 'error' ? 'bg-contradicted-bg' : s === 'review' ? 'bg-review-bg' : 'bg-sunken';
  return (
    <div role={alert ? 'alert' : undefined} className={`flex gap-3 rounded-sm ${bg} px-3 py-2.5`}>
      <span className="pt-0.5"><StatusMark s={s} /></span><div className="grid min-w-0 gap-1.5">{children}</div>
    </div>
  );
}

/** A native file input inside its label: clicking and the keyboard both work, and the label is the button. */
export function FileButton({ label, name, onFile }: { label: string; name?: string; onFile: (f: File) => void }) {
  return (
    <label className="inline-block w-fit cursor-pointer rounded-sm border border-edge px-3 py-1.5 font-medium hover:bg-hover has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
      {label}
      <input type="file" accept=".json,application/json" className="sr-only" aria-label={name ?? label}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );
}

// ---------- steps ----------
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

// ---------- the counterexample ----------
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

export function Technical({ code }: { code: string }) {
  return <details className="text-subtle"><summary>{check.technical}</summary><code className="font-mono text-xs">{code}</code></details>;
}
