import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import tempting from '../../../fixtures/tempting-rewrite.json?raw';
import type { Cost, Logic, Node, Proof } from '../../../shared/contracts';
import { toLogic, type RuleJson, type Vault } from '../../../shared/envelope';
import { call, CallFailed } from './api';
import { check as T } from './copy/check';
import { FILE_ERROR } from './copy/files';
import { VERDICT } from './copy/proof';
import { checkPair, type Checked } from './flow';
import { pretty, readFile, readText, sameName, type FileError, type Read, type Source } from './read';
import { Button, FileButton, Notice, StatusMark, Technical, Title, type Status } from './ui/basics';
import { Assumptions, Counterexample } from './ui/proof';
import { Steps, useSteps } from './ui/steps';
import { steps } from './words/steps';
import { cost, why } from './words/summary';

/** `text` always holds one rule. `rules` is the export it was picked from, when there was more than one. */
export interface Side { text: string; rules: RuleJson[]; pick: number | null; guessed: boolean; json: boolean; bad: FileError | null }
export const emptySide: Side = { text: '', rules: [], pick: null, guessed: false, json: false, bad: null };
type Key = 'before' | 'after';
export type Sides = Record<Key, Side>;
const other = (k: Key): Key => (k === 'before' ? 'after' : 'before');

/** Puts a rule file on one side. An export with several rules fills an empty other side too. */
export function load(s: Sides, k: Key, src: Source): Sides {
  if (src.rules.length === 1) return { ...s, [k]: { ...emptySide, text: pretty(src.rules[0]) } };
  const side = { ...emptySide, rules: src.rules }, o = s[other(k)];
  return { ...s, [k]: side, [other(k)]: o.text || o.rules.length ? o : side };
}
/** Picks a rule. While nobody chose on the other side, it proposes the rule with the same name there. */
export function pickRule(s: Sides, k: Key, i: number | null): Sides {
  const side = s[k], r = i === null ? undefined : side.rules[i], o = s[other(k)];
  const next = { ...s, [k]: { ...side, pick: i, guessed: false, text: r ? pretty(r) : '', bad: null } };
  const j = r && o.rules.length && (o.guessed || (o.pick === null && !o.text)) ? sameName(o.rules, r) : null;
  return j === null ? next : { ...next, [other(k)]: { ...o, pick: j, guessed: true, text: pretty(o.rules[j]) } };
}

/** The rewrite that does save a step: it moves the first condition, which nothing before it can change, into the trigger. */
export function fixTempting(r: RuleJson): RuleJson {
  const [first, ...rest] = r.components;
  return { ...r, trigger: { ...r.trigger, conditions: [...(r.trigger.conditions ?? []), first!] }, components: rest };
}

export interface Edit { rule: RuleJson; gone?: Node; swapped?: [Node, Node] }
/** Every copy of the rule with one step removed, or with two neighbouring steps swapped. What they do is for the checker to say. */
export function edits(r: RuleJson): Edit[] {
  const inList = (list: Node[], put: (l: Node[]) => RuleJson): Edit[] => list.flatMap((n, i) => {
    const next = list[i + 1], cut = (count: number, ...by: Node[]) => put(list.toSpliced(i, count, ...by));
    // The paths of an If/Else are not steps: "Otherwise" must stay last. Only the steps inside them change.
    const isPath = n.type === 'jira.condition.if.block';
    return [
      ...(isPath ? [] : [{ rule: cut(1), gone: n }]),
      ...(isPath || !next || JSON.stringify(n) === JSON.stringify(next) ? [] : [{ rule: cut(2, next, n), swapped: [n, next] as [Node, Node] }]),
      ...inList(n.children ?? [], (children) => cut(1, { ...n, children })),
    ];
  });
  return inList(r.components, (components) => ({ ...r, components }));
}

type State = { k: 'idle' } | { k: 'checking' } | { k: 'failed'; code: string } | { k: 'done'; answer: Checked; identical: boolean; costs?: [string, string] };
const MARK: Record<Proof['verdict'], Status> = { proven: 'verified', refuted: 'contradicted', unknown: 'unknown' };

export function Check({ vault, sides, setSides, onBack }: { vault: Vault; sides: Sides; setSides: (s: Sides) => void; onBack: () => void }) {
  const [state, setState] = useState<State>({ k: 'idle' });
  const [asked, setAsked] = useState(false);
  const [example, setExample] = useState(false);
  const [broke, setBroke] = useState<{ from: string; to: string; turn: number; say: string } | null>(null);
  const run = useRef(0), verdict = useRef<HTMLElement>(null);
  useEffect(() => () => { run.current++; }, []);
  useEffect(() => { if (state.k === 'done' || state.k === 'failed') verdict.current?.scrollIntoView?.({ block: 'nearest' }); }, [state.k]);

  const before = useRule(sides.before, vault), after = useRule(sides.after, vault);
  const { a, b, marks } = useSteps(before.logic, after.logic);

  /** Every change goes through here: an old verdict must never sit next to a new rule, and late answers are dropped. */
  const change = (next: Sides) => { run.current++; setState({ k: 'idle' }); setAsked(false); setSides(next); };

  const go = async () => {
    if (state.k === 'checking') return; // the button is not `disabled`: that would throw the keyboard focus back to the top
    setAsked(true);
    if (!before.rule || !after.rule) return;
    const id = ++run.current, mine = () => run.current === id;
    setState({ k: 'checking' });
    try {
      const answer = await checkPair(before.rule, after.rule, vault);
      if (!mine()) return;
      const identical = JSON.stringify(before.rule) === JSON.stringify(after.rule);
      setState({ k: 'done', answer, identical });
      if (answer.proof.verdict === 'unknown') return;
      const [x, y] = await Promise.all(answer.logics.map((logic) => call('explain', { v: 1, logic }).then((e): Cost | null => e.cost, () => null)));
      if (mine() && x && y) setState({ k: 'done', answer, identical, costs: [cost(x), cost(y)] });
    } catch (e) { if (mine()) setState({ k: 'failed', code: (e as CallFailed).code ?? 'INTERNAL' }); }
  };

  const loadExample = (which: 'rewrite' | 'fixed') => {
    const f = JSON.parse(tempting) as Record<'original' | 'rewrite', RuleJson>;
    setExample(true);
    change({ before: { ...emptySide, text: pretty(f.original) }, after: { ...emptySide, text: pretty(which === 'fixed' ? fixTempting(f.original) : f.rewrite) } });
  };

  const breakIt = () => {
    const all = edits(before.rule!), from = sides.before.text, turn = broke?.from === from ? (broke.turn + 1) % all.length : 0, e = all[turn]!, to = pretty(e.rule);
    const name = (n: Node) => { const s = steps(vault.mask({ ...before.logic!, trigger: { ...before.logic!.trigger, conditions: [] }, components: [n] }))[1]!; return `"${`${s.lead} ${s.text}`.trim()}"`; };
    setBroke({ from, to, turn, say: e.gone ? T.removed(name(e.gone)) : T.swapped(name(e.swapped![0]), name(e.swapped![1])) });
    change({ ...sides, after: { ...emptySide, text: to } });
  };

  const note = broke && broke.to === sides.after.text ? `${broke.say} ${T.nowCheck}` : ''; // gone as soon as the rewrite is another one
  const say = state.k === 'checking' ? T.checking : state.k === 'done' ? `${VERDICT[state.answer.proof.verdict]}. ${state.answer.proof.verdict === 'refuted' ? T.differ : ''}` : note;
  return (
    <div className="grid gap-6">
      <header className="grid justify-items-start gap-1">
        <Button kind="link" onClick={onBack}>{T.back}</Button>
        <Title>{T.title}</Title>
        <p className="text-subtle">{T.lead}</p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <Panel k="before" side={sides.before} read={before.read} asked={asked} onChange={(s) => change({ ...sides, before: s })} onToggle={() => setSides({ ...sides, before: { ...sides.before, json: !sides.before.json } })}
          onSource={(s) => change(load(sides, 'before', s))} onPick={(i) => change(pickRule(sides, 'before', i))}
          steps={a && <Steps list={a} marks={marks?.a} label={T.side.before} />} />
        <Panel k="after" side={sides.after} read={after.read} asked={asked} onChange={(s) => change({ ...sides, after: s })} onToggle={() => setSides({ ...sides, after: { ...sides.after, json: !sides.after.json } })}
          onSource={(s) => change(load(sides, 'after', s))} onPick={(i) => change(pickRule(sides, 'after', i))}
          onCopy={before.rule ? () => change({ ...sides, after: { ...emptySide, text: sides.before.text, json: true } }) : undefined}
          steps={b && <Steps list={b} marks={marks?.b} label={T.side.after} />} />
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button kind="primary" onClick={go} aria-disabled={state.k === 'checking'}>{T.check}</Button>
        <Button kind="link" onClick={() => loadExample('rewrite')}>{T.tempting}</Button>
        {example && <Button kind="link" onClick={() => loadExample('fixed')}>{T.fixed}</Button>}
        {!!before.rule?.components.length && <Button kind="link" onClick={breakIt}>{T.breakIt}</Button>}
      </div>
      {note && <p className="max-w-prose wrap-anywhere">{note}</p>}

      <p role="status" className="sr-only">{say}</p>
      <section ref={verdict} aria-label={T.answer} hidden={state.k === 'idle'} className="border-t border-border pt-6">
        {state.k === 'checking' && <p className="late flex items-center gap-2"><StatusMark s="running" />{T.checking}</p>}
        {state.k === 'failed' && <Failed code={state.code} onRetry={go} />}
        {state.k === 'done' && <Verdict {...state} />}
      </section>
    </div>
  );
}

function useRule(side: Side, vault: Vault): { read: Read | null; rule: RuleJson | null; logic: Logic | null } {
  return useMemo(() => {
    const read = side.text.trim() ? readText(side.text) : null, rule = read?.ok ? read.source.rules[0]! : null;
    return { read, rule, logic: rule && vault.mask(toLogic(rule)) };
  }, [side.text, vault]);
}

function Panel({ k, side, read, asked, onChange, onToggle, onSource, onPick, onCopy, steps }: {
  k: Key; side: Side; read: Read | null; asked: boolean; onChange: (s: Side) => void; onToggle: () => void; onSource: (s: Source) => void; onPick: (i: number | null) => void;
  onCopy?: () => void; steps: ReactNode;
}) {
  const name = T.side[k], [filter, setFilter] = useState(''), [over, setOver] = useState(false);
  const file = async (f: File) => { const r = await readFile(f); if (r.ok) onSource(r.source); else onChange({ ...emptySide, bad: r.code }); };
  const typed = (text: string) => {
    const r = text.trim() ? readText(text) : null; // a pasted export with several rules becomes a list to pick from
    if (r?.ok && r.source.rules.length > 1) onSource(r.source); else onChange({ ...side, text, json: true, bad: null });
  };
  const several = side.rules.length > 1, waiting = several && side.pick === null && !side.text;
  const showJson = !waiting && (side.json || !read?.ok);
  const problem = side.bad ? FILE_ERROR[side.bad]
    : read && !read.ok ? (read.code === 'NOT_JSON' ? T.badJson(read.line) : FILE_ERROR[read.code])
      : waiting && asked ? T.pick(side.rules.length) : !side.text.trim() && !waiting && asked ? T.missing[k] : '';
  const options = side.rules.map((r, i) => ({ i, label: String(r.name || T.unnamed) })).filter((o) => o.i === side.pick || o.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const box = 'w-full min-w-0 rounded-sm border border-edge bg-input px-2 py-1.5 placeholder:text-subtlest';
  return (
    <section aria-labelledby={`side-${k}`} className={`grid min-w-0 content-start gap-3 rounded-md ${over ? 'bg-hover' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void file(f); }}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border pb-2">
        <h2 id={`side-${k}`} className="text-base font-semibold">{name}</h2>
        <span className="ml-auto flex flex-wrap gap-x-4">
          {onCopy && <Button kind="link" onClick={onCopy}>{T.copyLeft}</Button>}
          {read?.ok && <Button kind="link" aria-expanded={showJson} onClick={onToggle}>{side.json ? T.hideJson : T.editJson}</Button>}
          {(side.text || several) && <Button kind="link" aria-label={`${T.clear} ${name.toLowerCase()}`} onClick={() => onChange(emptySide)}>{T.clear}</Button>}
        </span>
      </div>
      {several && (
        <div className="grid gap-2 md:grid-cols-[2fr_3fr]">
          <input type="search" className={box} value={filter} placeholder={T.filter} aria-label={T.filterFor(name)} onChange={(e) => setFilter(e.target.value)} />
          <select className={box} aria-label={T.ruleFor(name)} value={side.pick ?? ''} onChange={(e) => onPick(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">{T.chooseRule}</option>
            {options.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
          </select>
        </div>
      )}
      {showJson && (
        <textarea className={`${box} h-44 resize-y font-mono text-xs`} spellCheck={false} placeholder={T.paste} aria-label={T.json(name)}
          aria-invalid={!!problem} aria-describedby={problem ? `problem-${k}` : undefined} value={side.text} onChange={(e) => typed(e.target.value)} />
      )}
      {problem && <p id={`problem-${k}`} role="alert" className="flex gap-2"><StatusMark s="review" />{problem}</p>}
      {!side.text && !several && <FileButton label={T.chooseFile} name={T.file(name)} onFile={file} />}
      {steps}
    </section>
  );
}

function Failed({ code, onRetry }: { code: string; onRetry: () => void }) {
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

function Verdict({ answer: { proof, logics }, identical, costs }: Extract<State, { k: 'done' }>) {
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
    </div>
  );
}
