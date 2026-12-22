// src/actions.ts - the tools Rovo and external MCP clients call. Text in, flat JSON out; Jira is never contacted.
import { createHash } from 'node:crypto';
import { LIMITS, type ActionError, type Cost, type ErrorCode, type ExplainCostOut, type Explained, type Node, type OptimizeRuleOut, type PathCost,
  type Proof, type VerifyRuleOut, type Witness } from '../shared/contracts';
import { fromLogic, isRule, pair, parseExport, sameEnvelope, toLogic, Vault, wrap, type Parsed, type RuleJson } from '../shared/envelope';
import { analyzeOne, explain, verify, version } from './adapt';
import { ANALYZE_BUDGET, ROUNDED, VERIFY_BUDGET } from './resolvers';
import { codeOf, guard, hasRoundedNumber, repeatsKey } from './validate';

const MAX_REPLY_BYTES = 100_000;
const MAX_LIST = 20;
const MAX_TEXT = 4_000;
const PAGE = 'the ProofStep page (under Apps in Jira)';
const HINT: Record<ErrorCode, string> = {
  INVALID_INPUT: 'Send the rule as a JSON string.',
  TOO_LARGE: `Rules over 60,000 characters only work in ${PAGE}. Open the export file there.`,
  NOT_A_RULE: 'Paste one rule from a Jira Automation export. It needs "trigger" and "components".',
  MORE_THAN_ONE_RULE: 'Send one rule at a time.',
  OUT_OF_BUDGET: 'Too many cases to check. Keep the original rule.',
  ENGINE_CRASH: 'This rule crashed the checker, so nothing was checked. Keep the original rule.',
  ENGINE_UNAVAILABLE: 'The checker is down, so nothing was checked. Try again later.',
  INTERNAL: 'Unexpected error, so nothing was checked. Try again.',
};
class Fail extends Error { constructor(readonly code: ErrorCode, readonly hint = HINT[code]) { super(code); } }

// ---------- input ----------
interface Input { text: string; parsed: Extract<Parsed, { ok: true }>; rule: RuleJson; repaired?: boolean }
function read(args: Record<string, unknown>, name: string): Input {
  let text = args[name], repaired = false;
  const fail = (code: ErrorCode, hint = HINT[code]) => new Fail(code, `${name}: ${hint}`);
  if (typeof text !== 'string' || !text.trim()) throw fail('INVALID_INPUT');
  if (text.length > LIMITS.actionChars) throw fail('TOO_LARGE');
  let parsed = parseExport(text);
  if (!parsed.ok && parsed.code === 'NOT_JSON') { // Rovo's chat box turns " into curly quotes while typing. Only for text that isn't JSON as it came.
    text = (text as string).replace(/[\u201c\u201d]/g, '"');
    parsed = parseExport(text as string);
    repaired = true;
  }
  if (!parsed.ok) throw fail('NOT_A_RULE', parsed.code === 'NOT_JSON'
    ? 'This is not complete JSON. It may have been cut while copying. Do not repair it: ask for the whole rule again.' : undefined);
  if (parsed.rules.length > 1) throw fail('MORE_THAN_ONE_RULE',
    `This file has ${parsed.rules.length} rules. Send one: call again with a single entry of "rules", or open the file in ${PAGE} under Check a rewrite, pick a rule, select Edit as JSON and copy the text.`);
  const rule = parsed.rules[0];
  if (!isRule(rule)) throw fail('NOT_A_RULE');
  try { guard(parsed.root, LIMITS.actionChars); } catch { throw fail('INVALID_INPUT', 'This JSON is nested too deeply or uses a reserved key. Send the rule exactly as Jira exported it.'); }
  if (repeatsKey(text as string, parsed.root)) throw fail('INVALID_INPUT', 'This JSON has the same key twice in one object. Send the rule exactly as Jira exported it.');
  return { text: text as string, parsed, rule, repaired };
}

/** Both sides are already here, so the engine compares the real strings. Masking adds nothing here and marks change on every run. */
class NoMask extends Vault { override mask<T>(v: T): T { return v; } }

/** What sits next to the rule, such as `connections`, can also change what it does. */
const besides = ({ root, shape }: Input['parsed']): RuleJson => ({ wrapper: Object.fromEntries(shape === 'rule' ? []
  : Object.entries(root).filter(([k, v]) => !['rule', 'rules', 'cloud'].includes(k) && !(Array.isArray(v) && !v.length))) }) as unknown as RuleJson;

/** Curly quotes inside a text and around it look the same, so a repaired rule may not be the one in Jira. */
const REPAIRED: Proof = { verdict: 'unknown', reason: ROUNDED.reason,
  detail: `the chat changed the quotes in this JSON, so we can't be sure it is the same rule. No difference was found. To prove it, use ${PAGE}` };

function prove(a: Input, b: Input): Proof {
  const p = pair(a.rule, b.rule, new NoMask());
  if (p.stop) return p.stop;
  const around = sameEnvelope(besides(a.parsed), besides(b.parsed));
  if (!around.same) return { verdict: 'unknown', reason: 'SCOPE_CHANGED', detail: 'what the files carry next to the rule, such as connections, is not the same' };
  if (hasRoundedNumber([a.parsed.root, b.parsed.root])) return ROUNDED;
  const proof = verify(p.before, p.after, { budget: VERIFY_BUDGET });
  return proof.verdict === 'proven' && (a.repaired || b.repaired) ? REPAIRED : proof;
}

// ---------- output ----------
/** Rule text goes back to a language model: no links, no tokens, nothing invisible, and short. */
const cleaner = (...rules: RuleJson[]) => {
  const vault = new Vault(), links: string[] = [];
  for (const r of rules) vault.mask(toLogic(r));   // learns secrets by their key; in an effect's text the key may be gone
  return (s: string, max = 300): string => {
    const whole = vault.scrub(s);                 // before cutting: half a secret would not be recognized
    const cut = whole.length > MAX_TEXT ? whole.slice(0, MAX_TEXT).replace(/\S*$/, '…') : whole; // never shows half a token
    const t = vault.hideTokens(cut)
      .replace(/\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"'<>]+/gi, (url) => `[link ${(links.includes(url) ? links.indexOf(url) : links.push(url) - 1) + 1}]`)
      .replace(/~hidden:\d+~/g, '(hidden value)') // after the links: a mark may be part of one
      .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
    return t.length > max ? `${t.slice(0, max)}…` : t;
  };
};
type Clean = ReturnType<typeof cleaner>;

function tidyWitness(w: Witness, clean: Clean): Witness {
  const list = (l: string[]) => [...l.slice(0, MAX_LIST).map((s) => clean(s)), ...(l.length > MAX_LIST ? [`and ${l.length - MAX_LIST} more`] : [])];
  const before = list(w.before), after = list(w.after);
  if (JSON.stringify(before) === JSON.stringify(after)) after.push('(differs from the original in a part that is hidden or shortened here)');
  return { given: w.given.slice(0, MAX_LIST).map((g) => ({ name: clean(g.name), value: clean(g.value) })), before, after, model: clean(w.model) };
}

const path = (c: PathCost): string => c.perItem ? `${c.base} + ${c.perItem} per item` : `${c.base}`;
function steps(c: Cost | null | undefined): string {
  if (!c) return 'not counted: part of this rule is not supported';
  const low = path(c.cheapest), high = path(c.dearest);
  return `${c.atLeast ? 'at least ' : ''}${low === high ? low : `${low} to ${high}`}${c.cheapest.perItem || c.dearest.perItem ? '' : ' per run'}`;
}
function countNodes(rule: RuleJson): number {
  let n = 0;
  const todo: unknown[] = [rule.trigger, ...rule.components];
  while (todo.length) {
    const x = todo.pop() as Node | null; n++;
    for (const kids of [x?.children, x?.conditions]) if (Array.isArray(kids)) todo.push(...kids);
  }
  return n;
}
const base = (rule: RuleJson, clean: Clean, ...seen: Explained[]) => {
  const unsupported = [...new Map(seen.flatMap((e) => e.opaque).map((o) => [`${o.id} ${o.type}`, { id: clean(o.id, 80), type: clean(o.type, 80) }])).values()];
  return { components_seen: countNodes(rule), unsupported: unsupported.slice(0, MAX_LIST), engine: version().engine };
};
const cost = (rule: RuleJson): Explained => explain(toLogic(rule), { budget: VERIFY_BUDGET });
/** Over what the engine compared, unmasked: marks change on every run. A fingerprint to compare, not a signature. */
const certificate = (before: RuleJson, after: RuleJson): string =>
  createHash('sha256').update(`${JSON.stringify(toLogic(before))}\0${JSON.stringify(toLogic(after))}\0${version().engine}`).digest('hex');

function action<T extends object>(name: string, run: (args: Record<string, unknown>) => T) {
  return (args: unknown): T | ActionError => {
    try {
      const out = run((args ?? {}) as Record<string, unknown>);
      if (Buffer.byteLength(JSON.stringify(out)) > MAX_REPLY_BYTES) throw new Fail('TOO_LARGE', `The answer is too long for a chat. Use ${PAGE} for this rule.`);
      console.info(JSON.stringify({ name, ok: true, ...('verdict' in out && { verdict: out.verdict }) })); // never the rule
      return out;
    } catch (e) {
      const error = e instanceof Fail ? e.code : codeOf(e);
      console.error(JSON.stringify({ name, error }));
      return { error, hint: e instanceof Fail ? e.hint : HINT[error] };
    }
  };
}

// ---------- tools ----------
export const verifyRule = action<VerifyRuleOut>('verify_rule', (args) => {
  const a = read(args, 'original_rule'), b = read(args, 'candidate_rule');
  const proof = prove(a, b), clean = cleaner(a.rule, b.rule), ca = cost(a.rule), cb = cost(b.rule);
  const common = { steps: { original: steps(ca.cost), candidate: steps(cb.cost) }, ...base(a.rule, clean, ca, cb) };
  if (proof.verdict === 'proven') return { verdict: 'proven', summary: `Same result in our model of Jira. Steps: ${common.steps.original} before, ${common.steps.candidate} after.`,
    ...common, assumptions: proof.assumptions, cases_checked: proof.cases, certificate: certificate(a.rule, b.rule) };
  if (proof.verdict === 'refuted') {
    const w = tidyWitness(proof.witness, clean);
    const when = w.given.map((g) => `${g.name} = ${g.value}`).join(', ');
    return { verdict: 'refuted', summary: clean(`Not the same.${when && ` When ${when}:`} the original does: ${w.before.join('; ')}. The candidate does: ${w.after.join('; ')}.`, 600),
      counterexample: w, ...common, assumptions: [] };
  }
  return { verdict: 'unknown', summary: `Can't tell: ${clean(proof.detail)}. Keep the original rule.`, reason: proof.reason, ...common, assumptions: [] };
});

export const explainCost = action<ExplainCostOut>('explain_cost', (args) => {
  const { rule } = read(args, 'rule'), runs = args.monthly_runs ?? undefined;
  if (runs !== undefined && !(Number.isSafeInteger(runs) && (runs as number) >= 0 && (runs as number) <= 1e9))
    throw new Fail('INVALID_INPUT', 'monthly_runs: send a whole number from 0 to 1000000000, or leave it out. Never guess it.');
  const e = cost(rule), clean = cleaner(rule), c = e.cost;
  const billed = (c?.byComponent ?? []).filter((x) => x.steps);
  const [trigger, ...rest] = billed;               // the trigger always comes first, and nobody can remove it
  const top = [...rest.filter((x) => x.perItem), ...rest.filter((x) => !x.perItem), ...(trigger ? [trigger] : [])].slice(0, 5);
  const each = !!c && (c.cheapest.perItem > 0 || c.dearest.perItem > 0);
  const total = (p: PathCost) => (p.base + p.perItem) * (runs as number);
  return {
    steps_per_run: steps(c),
    free_when: c?.free ? 'A condition stops the run before any action.' : null,
    top_components: top.map((x) => ({ id: clean(x.id, 80), type: clean(x.type, 80),
      why: x.perItem ? '1 step for every item the branch selects' : x === trigger ? '1 step to start a run that performs an action' : `1 step${x.note ? `, ${x.note}` : ' each time it is reached'}` })),
    ...(c && runs !== undefined && { monthly: { runs: runs as number, min_steps: c.free ? 0 : total(c.cheapest), max_steps: total(c.dearest), extra_steps_price_usd_per_1000: 0.5 as const } }),
    assumptions: !c ? [] : [
      `Steps counted with the pricing model of ${c.pricingModel}.`,
      ...(c.free ? ['Runs that perform no action are not billed.'] : []),
      ...(each && runs !== undefined ? ['Monthly numbers assume each branch selects 1 item. More items cost more.'] : []),
      ...(c.atLeast ? ['A component we do not know may bill more than 1 step.'] : []),
    ],
    ...base(rule, clean, e),
  };
});

export const optimizeRule = action<OptimizeRuleOut>('optimize_rule', (args) => {
  const input = read(args, 'rule'), { text, parsed, rule } = input, clean = cleaner(rule);
  const e = cost(rule), original = steps(e.cost), common = base(rule, clean, e);
  const keep = (summary: string, refused: OptimizeRuleOut['refused'] = []): OptimizeRuleOut =>
    ({ changed: false, summary, steps: { original, optimized: original }, rewrites: [], refused, next: 'Keep the original rule.', ...common, rule: text });
  if (input.repaired) return keep(`Not changed: the chat changed the quotes in this JSON. Open the export in ${PAGE}.`);
  if (hasRoundedNumber(parsed.root)) return keep(`Not changed: ${ROUNDED.detail}.`);

  const r = analyzeOne(0, toLogic(rule), { budget: ANALYZE_BUDGET });
  const refused = r.refused.slice(0, MAX_LIST).map((x) => ({ id: x.id, why: x.proof.verdict === 'refuted' ? 'It would change what the rule does.' : clean(x.proof.detail) }));
  if (r.outcome === 'not_analyzed') return keep(`Not changed: ${r.proof?.verdict === 'unknown' ? clean(r.proof.detail) : 'the rule is not supported'}.`, refused);
  if (r.outcome === 'already_minimal') return keep('Not changed: none of the rewrites we know saves steps here.', refused);
  if (r.outcome !== 'optimized' || !r.logic) return keep('Not changed: a shorter version exists, but it was not proven to do the same.', refused);

  // What gets checked is the text we hand back, read again from scratch, not the engine's own claim.
  const rewritten = JSON.stringify(wrap(parsed, [fromLogic(rule, r.logic)]));
  const again = parseExport(rewritten), out = again.ok ? again.rules[0] : undefined;
  const proof = again.ok && isRule(out) ? prove(input, { text: rewritten, parsed: again, rule: out }) : undefined;
  if (!isRule(out) || proof?.verdict !== 'proven') return keep('Not changed: the shorter version did not pass the final check.', refused);

  const optimized = steps(cost(out).cost);
  return {
    changed: true, summary: `Same result in our model of Jira. Steps: ${original} before, ${optimized} after.`, steps: { original, optimized },
    rewrites: r.rewrites.map((x) => ({ id: x.id, saves: steps({ cheapest: x.saves, dearest: x.saves } as Cost) })), refused,
    certificate: certificate(rule, out),
    next: `${rewritten.includes('~hidden:') ? 'Put the secrets back where ~hidden:n~ appears. ' : ''}A person imports it: System > Automation flows > More actions (…) > Import flows. It arrives turned off. Turn off the original before turning it on.`,
    ...common, rule: rewritten,
  };
});
