import type { Finding } from '../../../../shared/review';
import { FINDING, type FindingCode, type Severity } from '../../../../shared/review-text';
import { risks as T } from '../copy/risks';
import { StatusMark, type Status } from './basics';

const MARK: Record<Severity, Status> = { high: 'error', medium: 'review', low: 'neutral' };
export function RiskTitle({ code, extra = '' }: { code: FindingCode; extra?: string }) {
  const f = FINDING[code];
  return <span className="inline-flex items-start gap-2"><span className="pt-0.5"><StatusMark s={MARK[f.severity]} /></span><span><b className="font-semibold">{T.severity[f.severity]}:</b> {f.title}{extra}</span></span>;
}

/** One entry for each kind of risk, most serious first. */
export function Risks({ list }: { list: Finding[] }) {
  if (!list.length) return <p className="text-subtle">{T.none} {T.limit}</p>;
  return (
    <>
      <ul className="grid max-w-prose gap-3">
        {[...new Set(list.map((f) => f.code))].map((code) => (
          <li key={code} className="grid gap-0.5"><RiskTitle code={code} extra={T.times(list.filter((f) => f.code === code).length)} /><span className="pl-6 text-subtle">{FINDING[code].why} {FINDING[code].fix}</span></li>
        ))}
      </ul>
      <p className="text-subtle">{T.limit}</p>
    </>
  );
}
