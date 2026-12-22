// evidence/run.ts - tries to catch the engine in a lie. Usage:
//   nice node --import tsx evidence/run.ts [--pairs N] [--seed S] [--worlds W] [--workers K] [--engine file.wasm]
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type * as Minimise from './check/minimise';
import type * as Pair from './check/pair';
import type { Problem, Report } from './check/report';

interface Job { from: number; pairs: number; worlds: number; workers: number; k: number; wasm?: string }

function work(job: Job): Report {
  if (job.wasm) {                                  // before anything loads the committed engine
    const id = require.resolve('../src/engine/wasm-bytes');
    require.cache[id] = Object.assign(new (module.constructor as new (id: string) => NodeModule)(id), { loaded: true, exports: { __esModule: true, default: job.wasm } });
  }
  const { checkPair } = require('./check/pair') as typeof Pair, { minimise } = require('./check/minimise') as typeof Minimise;
  const out: Report = { counts: {}, problems: [], unconfirmed: [] };
  for (let i = job.k; i < job.pairs; i += job.workers) checkPair(job.from + i, job.worlds, out);
  if ((require('../src/engine') as { backend: string }).backend !== 'wasm') throw new Error('expected the Wasm engine');
  // Shrinking is slow, so only the first ones.
  let shrunk = 0;
  out.problems = out.problems.map((p) => (['FALSE PROVEN', 'UNSOUND REWRITE'].includes(p.kind) && p.world && shrunk++ < 2 ? minimise(p) : p));
  return out;
}

async function main(): Promise<void> {
  const { values: a } = parseArgs({ options: { pairs: { type: 'string', default: '6000' }, seed: { type: 'string', default: '1' }, worlds: { type: 'string', default: '16' }, workers: { type: 'string' }, engine: { type: 'string' } } });
  const half = Math.max(1, Math.floor(availableParallelism() / 2)), workers = Math.min(half, Number(a.workers ?? Math.min(6, half)));
  const base = { from: Number(a.seed) * 1_000_003, pairs: Number(a.pairs), worlds: Number(a.worlds), workers, wasm: a.engine && readFileSync(a.engine).toString('base64') };
  if (![base.from, base.pairs, base.worlds, workers].every(Number.isSafeInteger) || workers < 1) throw new Error('options must be whole numbers');
  const t = performance.now();
  const parts = await Promise.all(Array.from({ length: workers }, (_, k) => new Promise<Report>((yes, no) => { new Worker(__filename, { workerData: { ...base, k } satisfies Job }).once('message', yes).once('error', no); })));
  const counts: Record<string, number> = {}; for (const p of parts) for (const [k, n] of Object.entries(p.counts)) counts[k] = (counts[k] ?? 0) + n;
  const problems = parts.flatMap((p) => p.problems).sort((x, y) => x.seed - y.seed), kinds: Record<string, number> = {}; for (const p of problems) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  console.log(`engine: ${a.engine ?? 'committed Wasm'}   seed ${a.seed}, ${a.pairs} pairs, ${a.worlds} worlds each, ${workers} workers, ${((performance.now() - t) / 1000).toFixed(1)} s`);
  for (const [k, n] of Object.entries(counts).sort(([x], [y]) => x.localeCompare(y))) console.log(`  ${k.padEnd(40)} ${n}`);
  const unconfirmed = parts.flatMap((p) => p.unconfirmed).sort((x, y) => x - y); if (unconfirmed.length) console.log(`  refuted but not confirmed, pair seeds: ${unconfirmed.slice(0, 12).join(' ')}`);
  console.log(problems.length ? `PROBLEMS ${JSON.stringify(kinds)}` : 'No contradiction found.');
  const size = (p: Problem) => JSON.stringify([p.before, p.after]).length;
  for (const kind of Object.keys(kinds)) { const p = problems.filter((x) => x.kind === kind).sort((x, y) => size(x) - size(y))[0]; console.log(`\n${kind} (pair seed ${p.seed}): ${p.detail}\n${JSON.stringify({ quietSite: p.quietSite, reading: p.reading, world: p.world, before: p.before, after: p.after })}`); }
  process.exitCode = problems.length ? 1 : 0;
}
if (isMainThread) void main(); else parentPort!.postMessage(work(workerData as Job));
