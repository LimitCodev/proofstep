import type { Proof } from '../../../shared/contracts';
import { check as T } from './copy/check';
import { VERDICT } from './copy/proof';
import { added, type Finding } from '../../../shared/review';
import { CopyNote } from './CopyNote';
import { risks as R } from './copy/risks';
import type { Checked } from './flow';
import { Button, Notice, StatusMark, Technical, type Status } from './ui/basics';
import { Assumptions, Counterexample } from './ui/proof';
import { Risks } from './ui/risks';
import { note } from './words/note';
import { why } from './words/summary';

export type State = { k: 'idle' } | { k: 'checking' } | { k: 'failed'; code: string } | { k: 'done'; answer: Checked; identical: boolean; risks: [Finding[], Finding[]]; costs?: [string, string] };
const MARK: Record<Proof['verdict'], Status> = { proven: 'verified', refuted: 'contradicted', unknown: 'unknown' };

export function Failed({ code, onRetry }: { code: string; onRetry: () => void }) {
  const mine = code === 'TOO_LARGE' ? T.tooLarge : code === 'INVALID_INPUT' || code === 'NOT_A_RULE' ? T.badInput : null; // trying again would not help
  return (
    <Notice s="error" alert>
      <h2 className="text-base font-semibold">{T.failed}</h2>
      <p>{mine ?? T.failedBody}</p>
      {!mine && <div><Button onClick={onRetry}>{T.retry}</Button></div>}
      <Technical code={code} />
    </Notice>
  );
}

export function Verdict({ answer: { proof, logics }, identical, risks, costs }: Extract<State, { k: 'done' }>) {
  const fresh = added(...risks);
  const reason = proof.verdict === 'unknown' ? why(proof, logics) : null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusMark s={MARK[proof.verdict]} big />
        <h2 className="text-xl font-semibold">{VERDICT[proof.verdict]}</h2>
        {costs && <p className="ml-auto text-subtle tabular-nums">{T.steps(...costs)}</p>}
      </div>
      {proof.verdict === 'proven' && (
        <>
          <p className="text-base">{T.proven(proof.cases)}</p>
          {identical && <Notice s="review"><p>{T.identical}</p></Notice>}
          <Assumptions proof={proof} />
        </>
      )}
      {proof.verdict === 'refuted' && (
        <>
          <h3 className="text-base">{T.differ}</h3>
          <Counterexample witness={proof.witness} logics={logics} />
          <div className="grid gap-1"><p className="font-semibold">{T.dont}</p><p className="text-subtle">{T.onPurpose}</p></div>
        </>
      )}
      {reason && (
        <div className="grid max-w-prose gap-2 text-base">
          <p>{reason.text}</p>
          <p className="font-semibold">{T.unproven}</p>
          {reason.note && <p className="text-sm text-subtle">{T.note(reason.note)}</p>}
        </div>
      )}
      {fresh.length > 0 && <section className="grid gap-3"><h3 className="text-base font-semibold">{R.added}</h3><Risks list={fresh} /></section>}
      <CopyNote text={note(proof, fresh, costs)} />
    </div>
  );
}
