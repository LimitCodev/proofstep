import { useEffect, useRef, useState } from 'react';
import tempting from '../../../fixtures/tempting-rewrite.json?raw';
import type { Cost, Node } from '../../../shared/contracts';
import type { RuleJson } from '../../../shared/envelope';
import type { Vault } from '../../../shared/vault';
import { call, type CallFailed } from './api';
import { Panel } from './CheckPanel';
import { Failed, Verdict, type State } from './CheckVerdict';
import { check as T } from './copy/check';
import { VERDICT } from './copy/proof';
import { edits, fixTempting } from './edits';
import { checkPair } from './flow';
import { pretty } from './read';
import { emptySide, load, pickRule, useRule, type Sides } from './sides';
import { Button, StatusMark, Title } from './ui/basics';
import { Steps, useSteps } from './ui/steps';
import { steps } from './words/steps';
import { cost } from './words/summary';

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
