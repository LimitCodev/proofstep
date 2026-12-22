// Fails when a code file git tracks has more than 100 lines.   node tools/check-size.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT = 100;
const CODE = /\.(ts|tsx|js|mjs|cjs|rs|css|py|sh)$/;
const GENERATED = 'generated from engine/ by npm run engine', PENDING = 'pending: to be split';
/** Files allowed over the limit, each with its reason. This list may only shrink: an entry that is not needed fails too. */
const EXCEPTIONS = {
  'src/engine/asm.js': GENERATED,
  'engine/src/api.rs': PENDING,
  'engine/src/exec.rs': PENDING,
  'engine/src/ir.rs': PENDING,
  'engine/src/jql.rs': PENDING,
  'engine/src/mutate.rs': PENDING,
  'engine/src/rewrite.rs': PENDING,
  'engine/src/verify.rs': PENDING,
  'engine/tests/cost_vectors.rs': PENDING,
  'engine/tests/false_proven.rs': PENDING,
  'engine/tests/holes.rs': PENDING,
  'engine/tests/validator.rs': PENDING,
  'engine/tests/verdicts.rs': PENDING,
  'shared/contracts.ts': PENDING,
  'shared/envelope.ts': PENDING,
  'src/actions.ts': PENDING,
  'static/app/src/Check.tsx': PENDING,
  'static/app/src/Results.tsx': PENDING,
  'static/app/src/copy.ts': PENDING,
  'static/app/src/flow.ts': PENDING,
  'static/app/src/ui.tsx': PENDING,
  'static/app/src/words.ts': PENDING,
  'static/app/tests/check.test.tsx': PENDING,
  'static/app/tests/results.test.tsx': PENDING,
  'tests/actions.test.ts': PENDING,
};

const lines = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

/** One message for each file that breaks the rule and for each exception nobody needs. */
export function sizeProblems(root, exceptions) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0');
  const files = tracked.filter((f) => CODE.test(f) && existsSync(join(root, f)));
  const long = new Map(files.map((f) => [f, lines(readFileSync(join(root, f), 'utf8'))]).filter(([, n]) => n > LIMIT));
  return [
    ...[...long].filter(([f]) => !exceptions[f]).map(([f, n]) => `${f}: ${n} lines, the limit is ${LIMIT}. Split it.`),
    ...Object.keys(exceptions).filter((f) => !long.has(f)).map((f) => `${f}: no longer over ${LIMIT} lines. Remove its exception from tools/check-size.mjs.`),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = sizeProblems(process.cwd(), EXCEPTIONS);
  console.log(problems.join('\n') || `file size: no file over ${LIMIT} lines apart from ${Object.keys(EXCEPTIONS).length} listed exceptions`);
  process.exitCode = problems.length ? 1 : 0;
}
