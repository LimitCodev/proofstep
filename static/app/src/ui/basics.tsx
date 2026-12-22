import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Outcome } from '../../../../shared/contracts';
import { check } from '../copy/check';

export type Status = 'verified' | 'review' | 'contradicted' | 'unknown' | 'neutral' | 'error' | 'running';
export const OUTCOME_MARK: Record<Outcome, Status> = { optimized: 'verified', kept: 'review', already_minimal: 'neutral', not_analyzed: 'unknown' };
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

export function Technical({ code }: { code: string }) {
  return <details className="text-subtle"><summary>{check.technical}</summary><code className="font-mono text-xs">{code}</code></details>;
}
