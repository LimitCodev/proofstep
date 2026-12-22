import { useState } from 'react';
import type { RuleResult } from '../../../shared/contracts';
import { fromLogic, toLogic, type RuleJson } from '../../../shared/envelope';
import { review } from '../../../shared/review';
import type { Vault } from '../../../shared/vault';
import { OUTCOME } from './copy/results';
import { risks } from './copy/risks';
import { rule as T } from './copy/rule';
import { pretty } from './read';
import { Button, OUTCOME_MARK, StatusMark, Title } from './ui/basics';
import { Assumptions, Counterexample } from './ui/proof';
import { Risks } from './ui/risks';
import { Steps, useSteps } from './ui/steps';
import { cost, why } from './words/summary';

export function Rule({ rule, name, result: r, vault, onBack }: { rule: RuleJson; name: string; result: RuleResult; vault: Vault; onBack: () => void }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'blocked'>('no');
  const before = vault.mask(toLogic(rule)), { a, b, marks } = useSteps(before, r.logic ?? null);
  const next = r.logic && pretty(fromLogic(rule, vault.unmask(r.logic)));
  const copy = () => navigator.clipboard.writeText(next!).then(() => setCopied('yes'), () => setCopied('blocked'));
  const unknown = r.proof?.verdict === 'unknown' ? why(r.proof, [before]) : null;
  const h2 = 'text-base font-semibold';
  return (
    <div className="grid gap-8">
      <header className="grid justify-items-start gap-1">
        <Button kind="link" onClick={onBack}>{T.back}</Button>
        <Title>{name}</Title>
        <p className="flex items-center gap-2 text-base"><StatusMark s={OUTCOME_MARK[r.outcome]} />{OUTCOME[r.outcome]}</p>
        {r.before && <p className="text-subtle tabular-nums">{T.perRun(cost(r.before), cost(r.after ?? r.before))}{r.before.free && `. ${T.free}.`}</p>}
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="min-w-0"><h2 className={`${h2} mb-3 border-b border-border pb-2`}>{b ? T.before : T.now}</h2><Steps list={a!} marks={marks?.a} label={b ? T.before : T.now} /></section>
        {b && <section className="min-w-0"><h2 className={`${h2} mb-3 border-b border-border pb-2`}>{T.after}</h2><Steps list={b} marks={marks?.b} label={T.after} /></section>}
      </div>

      {r.outcome === 'kept' && <p className="max-w-prose text-base">{T.kept}</p>}
      {r.outcome === 'already_minimal' && <p className="max-w-prose text-base">{T.minimal}</p>}
      {unknown && <p className="max-w-prose text-base">{unknown.text}</p>}

      {r.rewrites.length > 0 && (
        <section><h2 className={h2}>{T.changed}</h2>
          <ul className="grid list-disc gap-1 pt-2 pl-5">{r.rewrites.map((w, i) => <li key={i}>{T.rewrite[w.id] ?? w.id} <span className="ml-2 text-subtle tabular-nums">{T.saves(w.saves.base, w.saves.perItem)}</span></li>)}</ul>
        </section>
      )}
      {r.outcome === 'optimized' && r.proof?.verdict === 'proven' && (
        <section className="grid gap-2"><h2 className={h2}>{T.why}</h2><p className="max-w-prose">{T.cases(r.proof.cases)}</p><Assumptions proof={r.proof} /></section>
      )}
      {next && (
        <div className="grid justify-items-start gap-2">
          <div className="flex items-center gap-3"><Button onClick={copy}>{T.copy}</Button><span role="status">{copied === 'yes' ? T.copied : copied === 'blocked' ? T.copyFailed : ''}</span></div>
          {copied === 'blocked' && <textarea readOnly aria-label={T.json} value={next} className="h-44 w-full rounded-sm border border-edge bg-input p-2 font-mono text-xs" onFocus={(e) => e.target.select()} />}
        </div>
      )}
      {r.refused.length > 0 && (
        <section className="grid gap-4"><h2 className={h2}>{T.unused}</h2>
          {r.refused.map((f, i) => (
            <div key={i} className="grid gap-3">
              <h3 className="flex items-center gap-2"><StatusMark s={f.proof.verdict === 'refuted' ? 'contradicted' : 'unknown'} />{T.idea[f.id] ?? f.id}</h3>
              {f.proof.verdict === 'refuted' ? <Counterexample witness={f.proof.witness} logics={[before]} /> : <p className="text-subtle">{why(f.proof, [before]).text}</p>}
            </div>
          ))}
        </section>
      )}
      {r.warnings.length > 0 && <section><h2 className={h2}>{T.notes}</h2><ul className="grid max-w-prose list-disc gap-1 pt-2 pl-5">{r.warnings.map((w) => <li key={w}>{T.warning[w] ?? w}</li>)}</ul></section>}
      <section className="grid gap-3"><h2 className={h2}>{risks.title}</h2><Risks list={review(rule)} /></section>
    </div>
  );
}
