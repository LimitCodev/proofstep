// cli/main.ts - npm run --silent proofstep -- check before.json after.json [--json] [--allow-different]
import { existsSync, readFileSync } from 'node:fs';
import { version } from '../src/adapt';
import { BadFile, compare, exitCode, readFile } from './compare';
import { markdown } from './report';

const USAGE = `Usage: proofstep check <before.json> <after.json> [--json] [--allow-different]
Compares two Jira Automation exports, rule by rule. Nothing leaves this computer.
Exit code: 0 every rule does the same, 1 something changed, 2 we can't tell or the input is not valid.
--allow-different: a change that you expected ends with 0. "We can't tell" still ends with 2.`;

export function main(argv: string[]): { code: number; out: string; err?: string } {
  const flags = argv.filter((a) => a.startsWith('--')), [cmd, ...files] = argv.filter((a) => !a.startsWith('--'));
  if (flags.includes('--help')) return { code: 0, out: USAGE };
  if (cmd !== 'check' || files.length !== 2 || flags.some((f) => !['--json', '--allow-different'].includes(f))) return { code: 2, out: '', err: USAGE };
  try {
    const [a, b] = files.map((f) => { if (!existsSync(f)) throw new BadFile(`${f}: no such file`); return readFile(f, readFileSync(f, 'utf8')); });
    const rows = compare(a!, b!), code = exitCode(rows), engine = version().engine;
    return { code: code === 1 && flags.includes('--allow-different') ? 0 : code, out: flags.includes('--json') ? JSON.stringify({ exit_code: code, engine, rules: rows }, null, 2) : markdown(rows, engine) };
  } catch (e) {
    return { code: 2, out: '', err: e instanceof BadFile ? e.message : `The checker failed, so nothing was checked: ${(e as Error).name}` };
  }
}

if (require.main === module) {
  const { code, out, err } = main(process.argv.slice(2));
  if (out) console.log(out);
  if (err) console.error(err);
  process.exitCode = code;
}
