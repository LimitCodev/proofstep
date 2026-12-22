// The answer as plain Markdown, to paste in a change ticket or a pull request.
import type { Proof } from '../../../../shared/contracts';
import type { Finding } from '../../../../shared/review';
import { FINDING, REVIEW_LIMIT } from '../../../../shared/review-text';
import { MODEL_LIMIT, proof as P, VERDICT } from '../copy/proof';

const plain = (s: string) => s.replace(/~hidden:\d+~/g, '(hidden value)').replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|]/g, (c) => `\\${c}`);
export function note(proof: Proof, added: Finding[], costs?: [string, string]): string {
  const list = (title: string, items: string[]) => ['', `**${title}**`, ...items.map((x) => `- ${plain(x)}`)];
  return [`### ProofStep: ${VERDICT[proof.verdict]}`,
    ...(costs ? [`Steps per run: ${costs[0]} before, ${costs[1]} after.`] : []),
    ...(proof.verdict === 'proven' ? [`${proof.cases} cases checked, no difference found.`, ...list(P.assumes, proof.assumptions.map((a) => P.assumption[a]))] : []),
    ...(proof.verdict === 'refuted' ? [...list('Given', proof.witness.given.map((g) => `${g.name}: ${g.value}`)), ...list('Original', proof.witness.before), ...list('Rewrite', proof.witness.after)] : []),
    ...(proof.verdict === 'unknown' ? [`Treat the rewrite as unproven. ${plain(proof.detail)}`] : []),
    ...(added.length ? [...list('New risks in the rewrite', added.map((f) => `${FINDING[f.code].severity}: ${FINDING[f.code].title}. ${FINDING[f.code].fix}`)), REVIEW_LIMIT] : []),
    '', MODEL_LIMIT].join('\n');
}
