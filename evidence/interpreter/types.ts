// evidence/interpreter/types.ts - a concrete Jira site, the ways to read its documentation, and what one run does.
import type { AssumptionId } from '../../shared/contracts';

/** How Jira behaves where its documentation is silent. A proof must hold for every combination. */
export interface Reading {
  jql: 'at-once' | 'after-refetch' | 'lags';     // when a JQL condition sees edits; "lags": the search index stays old for the whole run
  fields: 'at-once' | 'after-refetch';           // the same for "work item fields" conditions
  smart: 'at-once' | 'after-refetch';            // the same for {{issue.*}}
  falseInPath: 'stops-path' | 'stops-rule';
  othersReact: boolean;                          // another rule may change the item after each effect
  branch: 'inline' | 'after-main';
  notEqualTakesEmpty: boolean;                   // field condition "does not equal" on an empty field
  notIsComplement: boolean;                      // JQL NOT (...): plain negation, or != pushed inside (which drops empties)
  ignoreCase: boolean;
  textDecidesKind: boolean;                      // {"type":"ID","value":"Epic"} occurs in exports: by its text it is a name
  branchHasTrigger: boolean;                     // a JQL branch may also return the item that started the rule
}
/** One selectable value. A rule may name it by id, by name or (projects) by key. */
export interface Option { id: string; name: string; key?: string }
export type Fields = Record<string, Option[]>;   // [] is an empty field
export interface Item { key: string; fields: Fields; index: Fields }   // `index`: what a stale search would still see
export interface World {
  seed: number;
  trigger: Item; items: Item[];
  options: Record<string, Option[]>;             // every value a field can take in this site
  customNames: Record<string, string>;           // "team" -> customfield_10080: two spellings may be one field
  forced?: Record<string, boolean>;              // truth of conditions this interpreter cannot read, by jqlText()
}
export interface Effect { item: string; what: string; detail: string }
/** `log`: each line starts with the number of effects before it. `items`: one list per branch.
 *  `broke`: assumptions that failed in this run: an earlier item changed whether a later one matches the JQL that selects them. */
export interface Outcome { effects: Effect[]; log: string[]; broke: AssumptionId[]; steps: { base: number; items: number[][]; blockwise: number } }
export type Result = Outcome | { unsupported: string };

export class Unsupported extends Error {}
export class StopFlow extends Error {}                  // a false condition: ends the rule, or the current branch item
export const no = (why: string): never => { throw new Unsupported(why); };
