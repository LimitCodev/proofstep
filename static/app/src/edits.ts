// Changes ProofStep makes to a rule, for the examples and for "Break it for me".
import tempting from '../../../fixtures/tempting-rewrite.json?raw';
import type { Node } from '../../../shared/contracts';
import type { RuleJson } from '../../../shared/envelope';

/** The tempting example: a rule, and the edit that breaks it. */
export const readTempting = () => JSON.parse(tempting) as Record<'original' | 'rewrite', RuleJson>;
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
