//! Translation validation: run both rules on every abstract state and compare observable effects.
use crate::exec::*;
use crate::ir::*;
use serde::Serialize;
use serde_json::Value;

/// Decision-tree leaves allowed per reading of Jira. Above it the answer is "unknown", never "proven".
pub const STATE_CAP: usize = 20_000;
/// Leaves one verification or one optimisation may consume when the caller sets no budget.
pub const FUEL: u64 = 3_000_000;

pub const NO_EDIT: &str = "no-concurrent-edit";
pub const TRIGGER_DATA: &str = "trigger-sees-same-data";
pub const BRANCH_ITEMS: &str = "branch-items-stable";
pub const EDITS_OK: &str = "edits-succeed";
/// Only the extended profile needs it; the app never turns that profile on.
pub const FRESH_INDEX: &str = "jql-index-fresh";

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Given {
    pub name: String,
    pub value: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Witness {
    pub given: Vec<Given>,
    pub before: Vec<String>,
    pub after: Vec<String>,
    pub model: String,
}
/// Billed steps of one path. `per_item` is multiplied by the items a branch selects.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct PathCost {
    pub base: u32,
    #[serde(rename = "perItem")]
    pub per_item: u32,
}

/// Serialises to `Proof` of contracts.ts.
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "verdict", rename_all = "lowercase")]
pub enum Verdict {
    /// `cases` = leaves of the decision tree summed over all `models` (readings of Jira).
    Proven {
        cases: usize,
        models: usize,
        assumptions: Vec<&'static str>,
        #[serde(skip)]
        never_costs_more: bool,
        #[serde(skip)]
        saves: PathCost,
    },
    Refuted {
        witness: Witness,
    },
    Unknown {
        reason: Reason,
        #[serde(rename = "componentId", skip_serializing_if = "String::is_empty")]
        component: String,
        detail: String,
    },
}
impl Verdict {
    pub fn proven(&self) -> bool {
        matches!(self, Verdict::Proven { .. })
    }
    pub fn name(&self) -> &'static str {
        match self {
            Verdict::Proven { .. } => "PROVEN",
            Verdict::Refuted { .. } => "REFUTED",
            Verdict::Unknown { .. } => "UNKNOWN",
        }
    }
}
impl From<Stop> for Verdict {
    fn from(s: Stop) -> Verdict {
        Verdict::Unknown { reason: s.reason, component: s.component, detail: s.detail }
    }
}
fn unknown(reason: Reason, component: impl Into<String>, detail: impl Into<String>) -> Verdict {
    Stop::new(reason, component, detail).into()
}

thread_local! { static LEAVES: std::cell::Cell<u64> = const { std::cell::Cell::new(0) }; }
/// Leaves explored so far on this thread; used as deterministic fuel instead of a clock.
pub fn leaves() -> u64 {
    LEAVES.with(|c| c.get())
}

struct Pass {
    states: usize,
    never_more: bool,
    saves: PathCost,
}
type Case = (Vec<Given>, Vec<String>, Vec<String>);
/// Why a difference inside the model is not a counterexample worth showing.
#[derive(Clone, Copy, PartialEq)]
enum Hidden {
    /// same effects; an action reads a smart value at another moment
    Moment,
    /// needs one field to answer in two ways that may contradict each other (name and id, key and name, index and item)
    Clash,
}
enum Miss {
    Cap,
    Budget,
    Differ { len: usize, case: Result<Case, Hidden> },
}

fn path_cost(o: &Out) -> PathCost {
    if o.billed(1) == 0 {
        PathCost::default()
    } else {
        PathCost { base: 1 + o.steps, per_item: o.item_steps }
    }
}

/// Both runs in one state, with text.
fn explain(a: &Prog, b: &Prog, d: &Domains, sem: Sem, stack: &[Choice]) -> Result<Case, Hidden> {
    let mut or = Oracle { stack: stack.to_vec() };
    let x = Machine::new(sem, d, &mut or, true).run(a);
    let y = Machine::new(sem, d, &mut or, true).run(b);
    // a variable counts only when some effect mentions it; a re-fetch is never an effect
    let effects = |o: &Out| {
        let all: String = o.fx.iter().filter(|f| f.0.is_none()).map(|f| f.1.as_str()).collect();
        let used = |v: &String| !v.is_empty() && all.contains(v.as_str());
        o.fx.iter().filter(|f| f.0.as_ref().is_none_or(used)).map(|f| f.1.clone()).collect::<Vec<_>>()
    };
    if effects(&x) == effects(&y) {
        return Err(Hidden::Moment);
    }
    let facts: Vec<&Fact> = x.facts.iter().chain(&y.facts).collect();
    if facts.iter().enumerate().any(|(i, f)| facts[..i].iter().any(|g| f.clashes(g))) {
        return Err(Hidden::Clash);
    }
    let (x, y) = if x.text != y.text { (x.text, y.text) } else { (x.raw, y.raw) };
    let label = |t: Vec<String>| {
        if t.is_empty() {
            vec!["Nothing happens".to_string()]
        } else {
            t
        }
    };
    let base = |c: &Choice| c.name.split(SEP).next().unwrap_or("").to_string();
    let given = or
        .stack
        .iter()
        .map(|c| {
            let b = base(c);
            let twice = or.stack.iter().filter(|o| base(o) == b).count() > 1;
            Given {
                name: if twice { c.name.replacen(SEP, " (", 1) + if c.name.contains(SEP) { ")" } else { "" } } else { b },
                value: c.shown.clone(),
            }
        })
        .collect();
    Ok((given, label(x), label(y)))
}

fn sweep(a: &Prog, b: &Prog, d: &Domains, sem: Sem, fuel: u64, quick: bool, renders: &mut usize) -> Result<Pass, Miss> {
    let mut or = Oracle::default();
    let mut n = 0;
    let mut nm = true;
    let mut saves = PathCost::default();
    let mut hidden: Option<(usize, Hidden)> = None;
    let mut best: Option<(usize, _)> = None;
    let mut after_first = 0;
    loop {
        let x = Machine::new(sem, d, &mut or, false).run(a);
        let y = Machine::new(sem, d, &mut or, false).run(b);
        n += 1;
        LEAVES.with(|c| c.set(c.get() + 1));
        if x.trace != y.trace {
            let len = or.stack.len();
            if quick {
                return Err(Miss::Differ { len, case: Err(Hidden::Moment) });
            }
            if best.as_ref().is_none_or(|w| len < w.0) {
                if *renders == 0 {
                    return Err(Miss::Differ { len, case: best.map(|b| b.1).ok_or(hidden.map_or(Hidden::Moment, |h| h.1)) });
                }
                *renders -= 1;
                match explain(a, b, d, sem, &or.stack) {
                    Ok(e) => best = Some((len, e)),
                    Err(why) => hidden = Some(hidden.unwrap_or((len, why))),
                }
            }
        } else {
            let (p, q) = (x.of_item(a.many), y.of_item(b.many));
            if q[0] > p[0] || q[1] > p[1] || (0..3).any(|k| y.billed(k) > x.billed(k) || y.billed_by_block(k) > x.billed_by_block(k)) {
                nm = false
            }
            let (p, q) = (path_cost(&x), path_cost(&y));
            let s = PathCost { base: p.base.saturating_sub(q.base), per_item: p.per_item.saturating_sub(q.per_item) };
            if s.base + s.per_item > saves.base + saves.per_item {
                saves = s
            }
        }
        if best.is_some() || hidden.is_some() {
            after_first += 1;
            if after_first > 2_000 {
                break;
            }
        } // smallest witness among those seen
        if n > STATE_CAP {
            if best.is_some() || hidden.is_some() {
                break;
            }
            return Err(Miss::Cap);
        }
        if leaves() > fuel {
            return Err(Miss::Budget);
        }
        if !or.advance() {
            break;
        }
    }
    match (best, hidden) {
        (Some((len, e)), _) => Err(Miss::Differ { len, case: Ok(e) }),
        (None, Some((len, why))) => Err(Miss::Differ { len, case: Err(why) }),
        _ => Ok(Pass { states: n, never_more: nm, saves }),
    }
}

const CLASH: &str = "the two versions name a value in different ways, and we can't tell if it is the same one";
/// Differing cases one check may put into words while it looks for one that is worth showing.
const RENDERS: usize = 1_000;

/// All readings of Jira for one pair of compiled rules. `fuel` is an absolute value of `leaves()`.
/// `quick`: stop at the first difference, whatever it is; only `proven` means something then.
fn check(pa: &Prog, pb: &Prog, link: bool, fuel: u64, quick: bool) -> Verdict {
    let d = match Domains::collect(&[pa, pb]) {
        Ok(d) => d,
        Err(e) => return e.into(),
    };
    let (mut cases, mut models, mut nm, mut saves) = (0, 0, true, PathCost::default());
    // 1. quiet world: only this rule changes the item. A difference here is a real counterexample of the model.
    let mut renders = RENDERS;
    for havoc in [false, true] {
        let sems = Sem::relevant(havoc, link, &[pa, pb]);
        let count = sems.len();
        let mut best: Option<(usize, Result<Witness, Hidden>)> = None;
        for s in sems {
            match sweep(pa, pb, &d, s, fuel, quick, &mut renders) {
                Ok(p) => {
                    cases += p.states;
                    nm &= p.never_more;
                    models += 1;
                    if p.saves.base + p.saves.per_item > saves.base + saves.per_item {
                        saves = p.saves
                    }
                }
                Err(Miss::Cap) => return unknown(Reason::TooManyCases, "", format!("more than {STATE_CAP} cases to compare")),
                Err(Miss::Budget) => return unknown(Reason::OutOfBudget, "", "the analysis budget ran out"),
                Err(Miss::Differ { len, case }) => {
                    let w = case.map(|(given, before, after)| Witness { given, before, after, model: s.describe(count) });
                    let seen = w.is_ok();
                    if best.as_ref().is_none_or(|(l, b)| (seen && b.is_err()) || (seen == b.is_ok() && len < *l)) {
                        best = Some((len, w))
                    }
                    if havoc || quick || (seen && len <= 2) {
                        break;
                    }
                }
            }
        }
        match best {
            None => {}
            Some(_) if havoc => {
                return unknown(Reason::TimeDependent, "", "the same only if nobody else changes the work item between steps")
            }
            Some((_, Ok(w))) => return Verdict::Refuted { witness: w },
            Some((_, Err(Hidden::Moment))) => {
                return unknown(Reason::TimeDependent, "", "an action reads work item data at a different moment, and it may have changed")
            }
            Some((_, Err(Hidden::Clash))) => return unknown(Reason::UnsupportedValue, "", CLASH),
        }
    }
    Verdict::Proven { cases, models, assumptions: assumptions(pa, pb), never_costs_more: nm, saves }
}

/// What must be true of Jira for the two programs to match, from the places where they are not the same text.
fn assumptions(a: &Prog, b: &Prog) -> Vec<&'static str> {
    fn atoms(t: &Test, out: &mut Vec<String>) {
        if let Test::And(v) = t {
            for x in v {
                atoms(x, out)
            }
        } else {
            out.push(format!("{t:?}"))
        }
    }
    #[derive(Default, PartialEq)]
    struct Shape {
        conds: Vec<Vec<String>>,
        members: Vec<Vec<String>>,
        acts: Vec<Vec<String>>,
        writes: bool,
    }
    fn go(b: &[X], s: &mut Shape) {
        for x in b {
            match x {
                X::Cond(t) => {
                    let mut v = vec![];
                    atoms(t, &mut v);
                    s.conds.push(v)
                }
                X::Act { eff, writes, .. } => {
                    s.writes |= !writes.is_empty();
                    s.acts.push(eff.iter().map(|e| e.raw.clone()).collect())
                }
                X::If(ps, _) => {
                    for (_, c, k) in ps {
                        for t in c {
                            let mut v = vec![];
                            atoms(t, &mut v);
                            s.conds.push(v)
                        }
                        go(k, s)
                    }
                }
                X::Branch { member, body, .. } => {
                    let mut v = vec![];
                    atoms(member, &mut v);
                    s.members.push(v);
                    go(body, s)
                }
            }
        }
    }
    let (mut x, mut y) = (Shape::default(), Shape::default());
    go(&a.body, &mut x);
    go(&b.body, &mut y);
    let gate = |p: &Prog| {
        let mut v = vec![];
        for t in &p.gate {
            atoms(t, &mut v)
        }
        v
    };
    let (ga, gb) = (gate(a), gate(b));
    let mut out = vec![];
    // conditions that left the sequence for the trigger or for a branch JQL are not "removed"
    let mut moved: Vec<String> = vec![];
    let mut only = |p: &[String], q: &[String]| {
        for t in p {
            if !q.contains(t) {
                moved.push(t.clone())
            }
        }
    };
    only(&ga, &gb);
    only(&gb, &ga);
    let members = x.members != y.members;
    for i in 0..x.members.len().max(y.members.len()) {
        let e = vec![];
        let (p, q) = (x.members.get(i).unwrap_or(&e), y.members.get(i).unwrap_or(&e));
        only(p, q);
        only(q, p)
    }
    let touched = |s: &Shape| s.conds.iter().filter(|c| c.iter().any(|t| moved.contains(t))).count();
    let merged = touched(&x) > 1 && touched(&y) == 0 || touched(&y) > 1 && touched(&x) == 0;
    let rest = |s: &Shape| s.conds.iter().filter(|c| !c.iter().any(|t| moved.contains(t))).cloned().collect::<Vec<_>>();
    let conds = merged || rest(&x) != rest(&y);
    if conds {
        out.push(NO_EDIT)
    }
    if ga != gb {
        out.push(TRIGGER_DATA)
    }
    if members {
        out.push(BRANCH_ITEMS)
    }
    if x.acts != y.acts || (conds && (x.writes || y.writes)) {
        out.push(EDITS_OK)
    }
    out
}

/// A key of the rule itself (not of a component) that changes where, as whom or how it runs.
pub fn scope_change(a: &Rule, b: &Rule) -> Option<String> {
    let null = Value::Null;
    let (x, y) = (a.rest(), b.rest());
    let sorted = |k: &str, v: &Value| match v {
        Value::Array(l) if k == "projects" || k == "ruleScopeARIs" => {
            let mut l: Vec<_> = l.iter().map(canon).collect();
            l.sort();
            l.join(",")
        }
        _ => canon(v),
    };
    let mut neutral_differs = false;
    for k in x.keys().chain(y.keys()) {
        let (p, q) = (x.get(k).unwrap_or(&null), y.get(k).unwrap_or(&null));
        if NEUTRAL.contains(&k.as_str()) {
            neutral_differs |= canon(p) != canon(q);
            continue;
        }
        if sorted(k, p) != sorted(k, q) {
            return Some(k.clone());
        }
    }
    let reads_rule = |r: &Rule| {
        let mut hit = false;
        r.walk(&mut |n| {
            let t = canon(n.value());
            hit |= t.split("{{").skip(1).any(|s| s.split("}}").next().unwrap_or("").contains("rule"))
        });
        hit
    };
    (neutral_differs && (reads_rule(a) || reads_rule(b))).then(|| "name or id, which the rule prints with {{rule}}".to_string())
}

/// First uninterpreted key that is not the same on both sides: (component id, key).
fn odd_one(a: &Rule, b: &Rule, base: &Base) -> Option<(String, String)> {
    let list = |r: &Rule| {
        let mut v = vec![];
        r.walk(&mut |n| {
            for (k, x) in residue(n, base) {
                v.push((n.label(), n.ty().to_string(), k, x))
            }
        });
        v
    };
    let (x, y) = (list(a), list(b));
    let miss = |p: &[(String, String, String, String)], q: &[(String, String, String, String)]| {
        p.iter().find(|t| !q.iter().any(|u| (&u.1, &u.2, &u.3) == (&t.1, &t.2, &t.3))).cloned()
    };
    miss(&y, &x).or_else(|| miss(&x, &y)).or_else(|| x.into_iter().chain(y).find(|t| t.2 != "schemaVersion")).map(|t| (t.0, t.2))
}

/// `b` with the names of `a` in the edits and field conditions that differ only in how they name a field or a value:
/// `priority 1` and `priority High` may be the same. None when there is nothing to rename.
fn renamed_like(a: &Value, b: &Value) -> Option<Value> {
    fn named<'a>(v: &'a mut Value, out: &mut Vec<&'a mut Value>) {
        if v.get("selectedField").is_some() {
            return out.push(v);
        }
        match v {
            Value::Object(o) => {
                for (k, x) in o.iter_mut() {
                    match k.as_str() {
                        "operations" if x.is_array() => out.extend(x.as_array_mut().into_iter().flatten()),
                        "destinationStatus" if x.is_object() => out.push(x),
                        _ => named(x, out),
                    }
                }
            }
            Value::Array(l) => l.iter_mut().for_each(|x| named(x, out)),
            _ => {}
        }
    }
    let alike = |p: &Value, q: &Value| {
        p == q || matches!((p["type"].as_str(), q["type"].as_str()), (Some("ID"), Some("NAME")) | (Some("NAME"), Some("ID")))
    };
    let maybe_same = |p: &Value, q: &Value| {
        let keys = [["field", "value"], ["selectedField", "compareValue"]].into_iter().find(|k| p[k[0]].is_object() && q[k[0]].is_object());
        let Some(keys) = keys else { return p.get("field").is_none() && q.get("field").is_none() && alike(p, q) };
        let rest = |v: &Value| {
            let mut v = v.clone();
            keys.iter().for_each(|k| v[k] = Value::Null);
            v
        };
        keys.iter().all(|k| alike(&p[k], &q[k])) && rest(p) == rest(q)
    };
    let (mut a, mut b) = (a.clone(), b.clone());
    let (mut x, mut y) = (vec![], vec![]);
    named(&mut a, &mut x);
    named(&mut b, &mut y);
    // first what only `a` says, each used once; then what both say
    let (shared, mut own): (Vec<Value>, Vec<Value>) = x.iter().map(|e| (**e).clone()).partition(|e| y.iter().any(|f| **f == *e));
    let mut names: Vec<(Value, Value)> = vec![];
    for e in y.into_iter().filter(|e| !x.contains(e)) {
        if !names.iter().any(|(old, _)| old == e) {
            let new = match own.iter().position(|f| maybe_same(f, e)) {
                Some(i) => {
                    let new = own[i].clone();
                    own.retain(|f| *f != new);
                    new
                }
                None => match shared.iter().find(|f| maybe_same(f, e)) {
                    Some(f) => f.clone(),
                    None => continue,
                },
            };
            names.push((e.clone(), new));
        }
        if let Some((_, new)) = names.iter().find(|(old, _)| old == e) {
            *e = new.clone()
        }
    }
    (!names.is_empty()).then_some(b)
}

/// Compares two exported rules (raw JSON, re-parsed here so that printing bugs are caught too).
pub fn verify(a: &Value, b: &Value, ctx: impl Into<Ctx>) -> Verdict {
    verify_within(a, b, ctx.into(), FUEL)
}

/// Same with a budget in cases.
pub fn verify_within(a: &Value, b: &Value, ctx: Ctx, budget: u64) -> Verdict {
    let fuel = leaves().saturating_add(budget);
    let (ra, rb) = match (Rule::parse(a), Rule::parse(b)) {
        (Ok(x), Ok(y)) => (x, y),
        (Err(e), _) | (_, Err(e)) => return unknown(Reason::UnsupportedComponent, "", e),
    };
    if let Some(k) = scope_change(&ra, &rb) {
        return unknown(Reason::ScopeChanged, "", format!("the rules do not share the same {k}"));
    }
    let base = Base::of(&[&ra, &rb]);
    let build = |strict, erase| -> Result<(Prog, Prog), Stop> {
        let cx = Cx { link: ctx.link, strict, erase, events: !ctx.quiet_site, base: &base };
        Ok((compile_with(&ra, &cx)?, compile_with(&rb, &cx)?))
    };
    let run = |strict, erase| match build(strict, erase) {
        Err(e) => e.into(),
        Ok((x, y)) if x.trigger != y.trigger => {
            unknown(Reason::TriggerChanged, rb.trigger.label(), "the trigger listens to something else")
        }
        Ok((x, y)) if x.unseen != y.unseen => {
            let id = rb.trigger.conditions.first().or(ra.trigger.conditions.first()).map(Node::label).unwrap_or_default();
            unknown(Reason::UnsupportedValue, id, "we don't know how this condition behaves inside this trigger")
        }
        Ok((x, y)) => check(&x, &y, ctx.link, fuel, strict),
    };
    // 1. everything we do not interpret counts as a difference
    let strict = run(true, false);
    if matches!(&strict, Verdict::Proven { .. } | Verdict::Unknown { reason: Reason::TriggerChanged | Reason::OutOfBudget, .. }) {
        return strict;
    }
    // 2. without it: equal now means that only the part we do not interpret differs
    let lax = run(false, false);
    if lax.proven() {
        let (id, key) = odd_one(&ra, &rb, &base).unwrap_or_default();
        return unknown(Reason::UnsupportedValue, id, format!("we don't know what `{key}` changes"));
    }
    // 3. {{now}} in components with other ids is another instant, not another behaviour
    let volatile = [&ra, &rb].iter().any(|r| {
        let mut v = false;
        r.walk(&mut |n| {
            let t = canon(n.value()).to_lowercase();
            v |= t.contains("{{") && ["now", "random", "uuid"].iter().any(|w| t.contains(w))
        });
        v
    });
    let lax = if volatile && !matches!(lax, Verdict::Unknown { .. }) { run(false, true) } else { lax };
    if lax.proven() {
        return unknown(
            Reason::TimeDependent,
            "",
            "both versions read the current time, a random number or a new id, and may read different values",
        );
    }
    // 4. a counterexample must not depend on two names being different things
    if let Verdict::Refuted { .. } = lax {
        let renamed = renamed_like(a, b).map(|b| (a.clone(), b)).or_else(|| Some((renamed_like(b, a)?, b.clone())));
        if let Some((a, b)) = renamed {
            return match verify_within(&a, &b, ctx, fuel.saturating_sub(leaves())) {
                Verdict::Proven { .. } => unknown(Reason::UnsupportedValue, "", CLASH),
                v => v,
            };
        }
    }
    lax
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Cost {
    /// billed steps of the longest single run (every branch with 1 / 10 items)
    pub worst_1: u32,
    pub worst_10: u32,
    /// mean over abstract states in which at least one action runs; each variable uniform on its domain
    pub mean_acting: f64,
    /// all inline conditions true, first if/else path taken, branches with 1 / 10 items
    pub happy_1: u32,
    pub happy_10: u32,
    pub states: usize,
    pub acting_states: usize,
    /// over runs that perform an action; `free` = some run performs none
    pub cheapest: PathCost,
    pub dearest: PathCost,
    pub free: bool,
}

pub fn cost(v: &Value, link: bool) -> Result<Cost, Stop> {
    cost_within(v, link, FUEL)
}
pub fn cost_within(v: &Value, link: bool, budget: u64) -> Result<Cost, Stop> {
    let r = Rule::parse(v).map_err(|e| Stop::new(Reason::UnsupportedComponent, "", e))?;
    let p = compile(&r, link)?;
    let d = Domains::collect(&[&p])?;
    // a false condition inside a path stops the path or the whole rule: the range covers both readings
    let both = Sem::relevant(false, link, &[&p]).iter().any(|s| s.stop_rule);
    let mut c = Cost::default();
    let (mut num, mut den) = (0.0, 0.0);
    for stop_rule in if both { &[true, false][..] } else { &[true] } {
        let sem = Sem { live: [true; 3], stop_rule: *stop_rule, havoc: true, link };
        let mut or = Oracle::default();
        let mut paths = 0;
        loop {
            let o = Machine::new(sem, &d, &mut or, false).run(&p);
            paths += 1;
            c.states += 1;
            let w = or.weight();
            c.worst_1 = c.worst_1.max(o.billed(1));
            c.worst_10 = c.worst_10.max(o.billed(10));
            // `billed(0)`: a branch may find no items
            c.free |= o.billed(0) == 0;
            if o.billed(1) > 0 {
                let k = path_cost(&o);
                let rank = |k: PathCost| (k.base + k.per_item, k.per_item);
                if c.acting_states == 0 || rank(k) < rank(c.cheapest) {
                    c.cheapest = k
                }
                if rank(k) > rank(c.dearest) {
                    c.dearest = k
                }
                c.acting_states += 1;
                num += w * o.billed(1) as f64;
                den += w
            }
            if paths > STATE_CAP {
                return Err(Stop::new(Reason::TooManyCases, "", format!("more than {STATE_CAP} paths")));
            }
            if c.states as u64 > budget {
                return Err(Stop::new(Reason::OutOfBudget, "", "the analysis budget ran out"));
            }
            if !or.advance() {
                break;
            }
        }
    }
    c.mean_acting = if den > 0.0 { num / den } else { 0.0 };
    c.happy_1 = happy(&p, 1);
    c.happy_10 = happy(&p, 10);
    Ok(c)
}

fn happy(p: &Prog, n: u32) -> u32 {
    fn seq(b: &[X], n: u32, acted: &mut bool) -> u32 {
        b.iter()
            .map(|x| match x {
                X::Cond(_) => 1,
                X::Act { steps, acts, .. } => {
                    *acted |= *acts;
                    *steps
                }
                X::If(bs, _) => {
                    1 + bs.first().map_or(0, |(any, c, k)| if *any { c.len().min(1) as u32 } else { c.len() as u32 } + seq(k, n, acted))
                }
                X::Branch { body, .. } => 1 + n * seq(body, n, acted),
            })
            .sum()
    }
    let mut a = false;
    let s = 1 + seq(&p.body, n, &mut a);
    if a {
        s
    } else {
        0
    }
}
