# Evidence: trying to catch the checker in a lie

The Rust checker in `engine/` answers proven, refuted or unknown. `evidence/` tries to contradict it. It has a second model of Jira Automation, written in TypeScript from the documented behaviour, that runs a rule on one concrete site and lists what happens. It shares no code with the engine. One of its readings, that an export may write a name under type ID, was taken from the engine's notes.

## What it does

1. Writes a random rule and one or two tempting edits of it: drop a condition, swap two steps, merge two edits, negate a check. Everything comes from a seed, so any case can be repeated.
2. Asks the engine about the pair, and asks it to shorten the rule.
3. Runs both rules on concrete sites, under several readings of what the documentation leaves open, and compares effects and audit log.

| Report | Meaning |
|---|---|
| FALSE PROVEN | The engine said "same result" and a site shows a difference |
| UNSOUND REWRITE | A shortened rule does something else |
| DEARER REWRITE | A shortened rule bills more steps in some run |
| WRONG COST | A run bills fewer or more steps than the range the engine gives |
| NOT SYMMETRIC, NOT DETERMINISTIC, SELF REFUTED | Swapping the rules, asking twice, or comparing a rule with itself gives a contradictory answer |

## Run it

```bash
for s in 31 32 33 34 35; do
  node --import tsx evidence/run.ts --pairs 1500 --seed $s --worlds 12 --workers 6
done
```

`npm test` runs 40 fixed pairs of the same check (`tests/evidence.test.ts`).

## Result of those five seeds, December 22, 2026

No contradiction in 7,500 pairs.

| | Count |
|---|---|
| Proven | 2,950 |
| Of those, executed by the interpreter | 2,672 |
| Of those, not executable by it, so not checked | 278 |
| Rules the engine shortened | 5,737 |
| Pairs of runs compared | 1,105,990 |
| Of those, with at least one effect | 390,918 |
| Pairs of runs set aside because an assumption printed with the proof did not hold | 32 |
| Runs whose billed steps were compared | 1,176,516 |
| Refuted | 2,788 |
| Of those, a difference was reproduced | 2,270 |
| Of those, not executable by the interpreter | 235 |
| Of those, **not reproduced** | 283 |

These are random rules, not real ones. The share of each answer says nothing about real sites.

## Can it catch a lie?

Five engines were broken on purpose and given to the same check with `--engine broken.wasm --pairs 900 --seed 11 --worlds 12 --workers 6`. The first four are features in `engine/Cargo.toml`. The last one replaces `x.trace != y.trace` with `x.trace.len() != y.trace.len()` in `engine/src/verify.rs`.

| Broken on purpose | False proven | Unsound rewrite | Dearer rewrite | Wrong cost |
|---|---|---|---|---|
| `bug_stale_only`: edits are never seen before a re-fetch | 1 | 0 | 0 | 0 |
| `bug_no_empty`: a field is never empty | 1 | 15 | 10 | 17 |
| `bug_path_stop`: a false condition stops only its path | 6 | 31 | 17 | 4 |
| Compares how many effects there are, not which | 40 | 12 | 0 | 0 |
| `bug_one_namespace`: a name under type ID is never the same value as an id | 0 | 0 | 0 | 0 |

Four of five were caught in 900 pairs. The last one needed `--pairs 3000 --seed 12`: 2 unsound rewrites and 1 wrong cost. So this check is weak on names and ids mixed under one type. A Rust test also covers that case (`name_disguised_as_id`).

## What it found

Wrong answers, all fixed, each with a Rust test:

- **Refuted when the answer is unknown.** `Set priority to High` and `Set priority to id 1` may be the same edit. The same happened with field conditions.
- **Cost range too narrow.** It left out the reading where a false condition stops only its path, and it did not say that a run is free when the only action is in a branch that finds no items.
- **A rewrite that could cost one step more.** In a branch or a scheduled search, dropping the first of two equal conditions makes items that stop there go further. Now the second one is dropped.

No false "proven" was found.

## What it does not cover

- **Real Jira.** Both models read the same public documentation. If it is wrong or incomplete, both can be wrong in the same way.
- **Some counterexamples may be impossible.** The engine treats some conditions as independent facts, so a refuted answer can describe an item where `NOT (team = Support)` and `team in (Support)` both hold. Part of the 283 cases above are like that, and part may be a search that was too short. They were not separated.
- **Cost with several items in a branch.** The engine picks its cheapest and dearest path for one item per branch, and only those runs are compared. If items take different paths, or there are none, the bill can fall outside the range. Scheduled searches are not compared either, because the documentation does not say how they are billed per item.
- **What the generator does not write:** smart value functions, lookup tables, "match any" paths, and most of the action types. Labels are only used in JQL, and components not at all.
- **Budget.** Each check may explore 300,000 cases here. The app allows 3,000,000.
