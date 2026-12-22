//! Rewrites. Each one checks explicit preconditions, builds a candidate and lets the validator decide.
use crate::exec;
use crate::ir::*;
use crate::jql;
use crate::verify::{leaves, verify, verify_within, PathCost, Verdict, BRANCH_ITEMS, EDITS_OK, FRESH_INDEX, FUEL, NO_EDIT, TRIGGER_DATA};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
pub enum Profile {
    /// only shapes seen in real exports, no index-consistency assumption
    Strict,
    /// + condition in any single-item issue trigger, + issue-fields condition -> JQL, assumes JQL index = item fields
    Extended,
}

/// Component ids touched by a rewrite, in the order of the rule.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Diff {
    pub removed: Vec<String>,
    pub added: Vec<String>,
    pub changed: Vec<String>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Applied {
    pub rewrite: &'static str,
    pub site: String,
    pub diff: Diff,
    pub saves: PathCost,
    pub assumptions: Vec<&'static str>,
    pub verdict: Verdict,
}
/// A cheaper candidate that the validator did not prove.
#[derive(Clone, Debug, Serialize)]
pub struct Refused {
    pub rewrite: &'static str,
    pub site: String,
    pub touches: Vec<String>,
    pub proof: Verdict,
}
/// A rewrite that was not even tried, and why.
#[derive(Clone, Debug, Serialize)]
pub struct Skipped {
    pub rewrite: &'static str,
    pub site: String,
    pub touches: Vec<String>,
    pub reason: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Report {
    pub after: Value,
    pub applied: Vec<Applied>,
    pub refused: Vec<Refused>,
    pub skipped: Vec<Skipped>,
    pub blockers: Vec<(String, String)>,
    pub end_to_end: Option<Verdict>,
}

pub const LIFT: &str = "lift-condition";
pub const MERGE_JQL: &str = "merge-jql";
pub const PUSH: &str = "push-to-branch-jql";
pub const MERGE_EDITS: &str = "merge-edits";
pub const DROP: &str = "drop-redundant";
pub const FLATTEN: &str = "flatten-if";

/// Ids that a rewrite removed, added or changed (content or position in the tree).
pub fn diff(a: &Rule, b: &Rule) -> Diff {
    fn list(r: &Rule) -> Vec<(String, String)> {
        fn go(n: &Node, at: &str, out: &mut Vec<(String, String)>) {
            out.push((n.label(), format!("{at} {}", canon(n.own()))));
            for c in &n.conditions {
                go(c, &format!("{}.conditions", n.label()), out)
            }
            for c in &n.children {
                go(c, &format!("{}.children", n.label()), out)
            }
        }
        let mut v = vec![];
        go(&r.trigger, "trigger", &mut v);
        for c in &r.components {
            go(c, "root", &mut v)
        }
        v
    }
    let (x, y) = (list(a), list(b));
    let find = |l: &[(String, String)], id: &str| l.iter().find(|t| t.0 == id).map(|t| t.1.clone());
    let mut d = Diff::default();
    for (id, own) in &x {
        match find(&y, id) {
            None => d.removed.push(id.clone()),
            Some(o) if o != *own => d.changed.push(id.clone()),
            _ => {}
        }
    }
    for (id, _) in &y {
        if find(&x, id).is_none() {
            d.added.push(id.clone())
        }
    }
    d
}

/// Triggers for which a condition inside the trigger was observed in a real export.
const OBSERVED: [&str; 4] =
    ["jira.issue.field.changed", "jira.multiple.issue.event", "jira.issue.event.trigger:transitioned", "jira.issue.event.trigger:created"];
const EXTENDED: [&str; 5] = [
    "jira.issue.event.trigger:commented",
    "jira.issue.event.trigger:updated",
    "jira.issue.event.trigger:assigned",
    "jira.issue.event.trigger:moved",
    "jira.issue.event.trigger:comment_edited",
];

/// Was a condition ever seen inside this trigger type?
pub fn lifts(ty: &str) -> bool {
    OBSERVED.contains(&ty) || EXTENDED.contains(&ty)
}

type Path = Vec<usize>;
struct Cand {
    rewrite: &'static str,
    site: String,
    rule: Rule,
    assume: Vec<&'static str>,
}

fn seq_mut<'a>(r: &'a mut Rule, p: &[usize]) -> &'a mut Vec<Node> {
    let mut s = &mut r.components;
    for i in p {
        s = &mut s[*i].children;
    }
    s
}
fn seq<'a>(r: &'a Rule, p: &[usize]) -> &'a Vec<Node> {
    let mut s = &r.components;
    for i in p {
        s = &s[*i].children;
    }
    s
}
/// Every list of components that runs in sequence.
pub fn sequences(r: &Rule) -> Vec<Path> {
    fn go(s: &[Node], p: &Path, out: &mut Vec<Path>) {
        out.push(p.clone());
        for (i, n) in s.iter().enumerate() {
            let mut q = p.clone();
            q.push(i);
            match n.kind {
                Kind::Branch => go(&n.children, &q, out),
                Kind::IfElse => {
                    for (b, bl) in n.children.iter().enumerate() {
                        let mut k = q.clone();
                        k.push(b);
                        go(&bl.children, &k, out)
                    }
                }
                _ => {}
            }
        }
    }
    let mut out = vec![];
    go(&r.components, &vec![], &mut out);
    out
}
fn at(p: &[usize], i: usize) -> String {
    let mut s = String::from("components");
    for x in p {
        s += &format!("[{x}]");
    }
    s + &format!("[{i}]")
}
fn text(n: &Node) -> String {
    canon(n.value())
}
fn is_jql(n: &Node) -> bool {
    n.ty() == T_JQL && n.value().is_string()
}

/// issue-fields condition -> equivalent JQL, only for fields that can never be empty (or positive tests).
fn to_jql(n: &Node) -> Option<String> {
    if is_jql(n) {
        let s = n.value().as_str()?;
        return jql::composable(s).then(|| s.to_string());
    }
    if n.ty() != T_ISSUE {
        return None;
    }
    let v = n.value();
    let f = v["selectedField"]["value"].as_str()?;
    let c = v["compareValue"].as_object()?;
    if v["selectedField"]["type"] != "ID" || !matches!(f, "issuetype" | "status" | "project" | "priority") {
        return None;
    }
    if c.get("type")? != "ID" || !c.get("modifier").unwrap_or(&Value::Null).is_null() || !c.get("source").unwrap_or(&Value::Null).is_null()
    {
        return None;
    }
    let val = c.get("value")?.as_str()?;
    let num = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    match v["comparison"].as_str()? {
        "EQUALS" if num(val) => Some(format!("{f} = {val}")),
        "NOT_EQUAL" if num(val) && f != "priority" => Some(format!("{f} != {val}")), // `!=` drops empty priorities
        "ONE_OF" => {
            let l: Vec<String> = serde_json::from_str(val).ok()?;
            if l.is_empty() || !l.iter().all(|x| num(x)) {
                return None;
            }
            Some(format!("{f} in ({})", l.join(", ")))
        }
        _ => None,
    }
}
fn jql_node(from: &Node, s: String) -> Node {
    let mut n = from.clone();
    if from.ty() == T_JQL {
        n.set_value(json!(s));
        return n;
    }
    n.set("type", json!(T_JQL));
    n.set("schemaVersion", json!(1));
    n.set_value(json!(s));
    n
}

fn candidates(r: &Rule, pr: Profile, skipped: &mut Vec<Skipped>) -> Vec<Cand> {
    let mut out = vec![];
    let ext = pr == Profile::Extended;
    let mut no =
        |rw, site: String, touches: Vec<String>, why: &str| skipped.push(Skipped { rewrite: rw, site, touches, reason: why.into() });
    let seqs = sequences(r);

    // drop-redundant: drop a condition that is always true where it stands (duplicate, implied, or exhausted by earlier paths).
    // No syntactic guess: propose every inline / path condition and keep only what the validator proves.
    for p in &seqs {
        let s = seq(r, p);
        for (i, n) in s.iter().enumerate() {
            if n.kind == Kind::Condition {
                let mut q = r.clone();
                seq_mut(&mut q, p).remove(i);
                if !seq(&q, p).is_empty() {
                    out.push(Cand { rewrite: DROP, site: at(p, i), rule: q, assume: vec![NO_EDIT] })
                }
            }
            if n.kind == Kind::IfElse {
                let last = n.children.len() - 1;
                for (b, bl) in n.children.iter().enumerate() {
                    for c in 0..bl.conditions.len() {
                        if bl.conditions.len() == 1 && b != last {
                            continue;
                        } // an unconditional path is only legal as the final "else"
                        let mut q = r.clone();
                        seq_mut(&mut q, p)[i].children[b].conditions.remove(c);
                        out.push(Cand { rewrite: DROP, site: format!("{}.path{b}.cond{c}", at(p, i)), rule: q, assume: vec![NO_EDIT] });
                    }
                    if n.children.len() > 1 {
                        let mut q = r.clone();
                        seq_mut(&mut q, p)[i].children.remove(b);
                        out.push(Cand { rewrite: DROP, site: format!("{}.path{b}", at(p, i)), rule: q, assume: vec![NO_EDIT] })
                    }
                }
            }
        }
    }
    // flatten-if: an `if` with one path and nothing after it is just its conditions followed by its body.
    for p in &seqs {
        let s = seq(r, p);
        for (i, n) in s.iter().enumerate() {
            if n.kind == Kind::IfElse && n.children.len() == 1 {
                let b = &n.children[0];
                let site = at(p, i);
                if i + 1 != s.len() && !b.conditions.is_empty() {
                    no(FLATTEN, site, vec![n.label()], "components follow the if block; a false inline condition would stop them");
                    continue;
                }
                if b.conditions.len() > 1 {
                    no(FLATTEN, site, vec![n.label()], "a path with several conditions may be billed as one step, so this could cost more");
                    continue;
                }
                let mut q = r.clone();
                let sm = seq_mut(&mut q, p);
                let c = sm.remove(i);
                let parent = c.field("parentId").clone();
                let mut b = c.children.into_iter().next().unwrap();
                let mut ins: Vec<Node> = std::mem::take(&mut b.conditions);
                ins.append(&mut b.children);
                for x in ins.iter_mut() {
                    x.set_if_present("parentId", parent.clone());
                    x.set_if_present("conditionParentId", Value::Null);
                }
                for (k, x) in ins.into_iter().enumerate() {
                    sm.insert(i + k, x)
                }
                out.push(Cand { rewrite: FLATTEN, site, rule: q, assume: vec![] });
            }
        }
    }
    // merge-jql: consecutive conditions -> one JQL condition `(a) AND (b)`.
    let merge = |a: &Node, b: &Node| -> Result<Node, &'static str> {
        if !ext && !(is_jql(a) && is_jql(b)) {
            return Err("the format has no container for two field conditions; only JQL text can be AND-ed");
        }
        match (to_jql(a), to_jql(b)) {
            (Some(x), Some(y)) => Ok(jql_node(a, format!("({x}) AND ({y})"))),
            _ => Err("a condition is not expressible as plain JQL (smart value, ORDER BY, empty-sensitive !=, or other type)"),
        }
    };
    let assume2 = if ext { vec![NO_EDIT, FRESH_INDEX] } else { vec![NO_EDIT] };
    for p in &seqs {
        let s = seq(r, p);
        for i in 0..s.len() {
            if i + 1 < s.len() && s[i].kind == Kind::Condition && s[i + 1].kind == Kind::Condition {
                match merge(&s[i], &s[i + 1]) {
                    Ok(m) => {
                        let mut q = r.clone();
                        let sm = seq_mut(&mut q, p);
                        sm[i] = m;
                        sm.remove(i + 1);
                        out.push(Cand { rewrite: MERGE_JQL, site: at(p, i), rule: q, assume: assume2.clone() })
                    }
                    Err(e) => no(MERGE_JQL, at(p, i), vec![s[i].label(), s[i + 1].label()], e),
                }
            }
            if s[i].kind == Kind::IfElse {
                for (bi, b) in s[i].children.iter().enumerate() {
                    for c in 1..b.conditions.len() {
                        let site = format!("{}.path{bi}.cond{}", at(p, i), c - 1);
                        if b.value()["conditionMatchType"] != "ALL" {
                            no(MERGE_JQL, site, vec![b.label()], "path matches ANY");
                            continue;
                        }
                        match merge(&b.conditions[c - 1], &b.conditions[c]) {
                            Ok(m) => {
                                let mut q = r.clone();
                                let bm = &mut seq_mut(&mut q, p)[i].children[bi].conditions;
                                bm[c - 1] = m;
                                bm.remove(c);
                                out.push(Cand { rewrite: MERGE_JQL, site, rule: q, assume: assume2.clone() })
                            }
                            Err(e) => no(MERGE_JQL, site, vec![b.conditions[c - 1].label(), b.conditions[c].label()], e),
                        }
                    }
                }
            }
        }
    }
    // lift-condition: first component -> condition inside the trigger.
    if let Some(c) = r.components.first().filter(|c| c.kind == Kind::Condition) {
        let t = &r.trigger;
        let ty = t.ty();
        let site = at(&[], 0);
        let why = if !(OBSERVED.contains(&ty) || ext && EXTENDED.contains(&ty)) {
            Some("no real export shows a condition inside this trigger type")
        } else if ![T_JQL, T_ISSUE].contains(&c.ty()) {
            Some("only JQL and issue-fields conditions were observed inside a trigger")
        } else if !t.has_conditions_slot() {
            Some("this export has no `conditions` list on the trigger")
        } else if !t.conditions.is_empty() {
            Some("the trigger already has a condition; more than one was never observed")
        } else if text(c).contains("{{") {
            Some("smart values may not resolve before the run starts")
        } else if r.components.len() == 1 {
            Some("rule would become empty")
        } else {
            None
        };
        match why {
            Some(w) => no(LIFT, site, vec![c.label()], w),
            None => {
                let mut q = r.clone();
                let mut c = q.components.remove(0);
                c.set_if_present("parentId", Value::Null);
                c.set_if_present("conditionParentId", q.trigger.raw_id());
                q.trigger.conditions.push(c);
                out.push(Cand { rewrite: LIFT, site, rule: q, assume: vec![TRIGGER_DATA] });
            }
        }
    }
    // push-to-branch-jql: first condition of a JQL branch (or of a scheduled JQL rule) -> into the JQL.
    let mut mutated_before = vec![];
    {
        let mut m = false;
        for n in &r.components {
            mutated_before.push(m);
            let mut acts = false;
            n.walk(&mut |x| acts |= x.kind == Kind::Action && exec::action_steps(x.ty()) > 0);
            m |= acts;
        }
    }
    for p in &seqs {
        let s = seq(r, p);
        for (i, n) in s.iter().enumerate() {
            if n.kind == Kind::Branch && n.children.first().is_some_and(|c| c.kind == Kind::Condition) {
                let c = &n.children[0];
                let site = at(p, i);
                let v = n.value();
                let base = v["jql"].as_str().unwrap_or("");
                let j = if ext {
                    to_jql(c)
                } else if is_jql(c) {
                    c.value().as_str().filter(|s| jql::composable(s)).map(String::from)
                } else {
                    None
                };
                let top = p.first().copied().unwrap_or(i);
                let nested_mut = !p.is_empty() && s[..i].iter().any(|x| x.kind == Kind::Action && exec::action_steps(x.ty()) > 0);
                let why = if n.ty() != T_RELATED || v["relatedType"] != "jql" {
                    Some("the branch is not driven by JQL")
                } else if j.is_none() {
                    Some("the condition is not plain JQL")
                } else if !jql::wrappable(base) {
                    Some("branch JQL is empty or has ORDER BY")
                } else if v["processIssuesInBulk"] == Value::Bool(true) {
                    Some("bulk branch: {{issues}} would change")
                } else if mutated_before[top] || nested_mut {
                    Some("an earlier action may have changed what the JQL sees")
                } else if n.children.len() == 1 {
                    Some("branch would become empty")
                } else {
                    None
                };
                match why {
                    Some(w) => no(PUSH, site, vec![n.label(), c.label()], w),
                    None => {
                        let mut q = r.clone();
                        let b = &mut seq_mut(&mut q, p)[i];
                        let mut v = b.value().clone();
                        v["jql"] = json!(format!("({}) AND ({})", base.trim(), j.unwrap().trim()));
                        b.set_value(v);
                        b.children.remove(0);
                        out.push(Cand {
                            rewrite: PUSH,
                            site,
                            rule: q,
                            assume: if ext { vec![BRANCH_ITEMS, FRESH_INDEX] } else { vec![BRANCH_ITEMS] },
                        });
                    }
                }
            }
        }
    }
    if let (Some(base), Some(c)) = (exec::trigger_jql(&r.trigger), r.components.first().filter(|c| c.kind == Kind::Condition)) {
        let j = if ext {
            to_jql(c)
        } else if is_jql(c) {
            c.value().as_str().filter(|s| jql::composable(s)).map(String::from)
        } else {
            None
        };
        if let (Some(j), true, true) =
            (j, jql::wrappable(&base), r.components.len() > 1 && r.trigger.value()["processIssuesInBulk"] != Value::Bool(true))
        {
            let mut q = r.clone();
            let mut v = q.trigger.value().clone();
            v["jql"] = json!(format!("({}) AND ({})", base.trim(), j.trim()));
            q.trigger.set_value(v);
            q.components.remove(0);
            out.push(Cand { rewrite: PUSH, site: "trigger.jql".into(), rule: q, assume: vec![BRANCH_ITEMS] });
        } else {
            no(PUSH, "trigger.jql".into(), vec![c.label()], "scheduled JQL or first condition is not composable")
        }
    }
    // merge-edits: two edits with nothing but conditions between them -> one edit with both operation lists. When another
    // rule may listen, or a condition sits in between, the candidate is still built: its counterexample is worth showing.
    for p in &seqs {
        let s = seq(r, p);
        for i in 1..s.len() {
            let is_edit = |n: &Node| n.kind == Kind::Action && n.ty() == T_EDIT;
            let Some(h) = (0..i).rev().find(|h| s[*h].kind != Kind::Condition).filter(|h| is_edit(&s[*h]) && is_edit(&s[i])) else {
                continue;
            };
            let (a, b) = (&s[h], &s[i]);
            let (va, vb) = (a.value(), b.value());
            let ops = |v: &Value| v["operations"].as_array().cloned().unwrap_or_default();
            let (oa, ob) = (ops(va), ops(vb));
            let key = |o: &Value| (o["field"]["type"].clone(), o["field"]["value"].clone());
            let strip = |v: &Value| {
                let mut o = v.as_object().cloned().unwrap_or_default();
                o.shift_remove("operations");
                canon(&Value::Object(o))
            };
            let why = if !va["advancedFields"].is_null() || !vb["advancedFields"].is_null() {
                Some("advanced JSON fields are opaque")
            } else if oa.is_empty() || ob.is_empty() {
                Some("an edit has no plain operations")
            } else if strip(va) != strip(vb) || a.extra() != b.extra() {
                Some("the edits use different options")
            } else if oa.iter().chain(&ob).any(|o| o["field"]["type"] != oa[0]["field"]["type"]) {
                Some("fields named by id and by name may be the same field")
            } else if ob.iter().any(|o| oa.iter().any(|q| key(q) == key(o))) {
                Some("both edits write the same field")
            } else if canon(&json!(ob)).contains("{{") {
                Some("the second edit reads smart values that the first may change")
            } else {
                None
            };
            match why {
                Some(w) => no(MERGE_EDITS, at(p, i), vec![a.label(), b.label()], w),
                None => {
                    let mut q = r.clone();
                    let sm = seq_mut(&mut q, p);
                    let mut v = sm[h].value().clone();
                    v["operations"] = json!(oa.iter().chain(&ob).cloned().collect::<Vec<_>>());
                    sm[h].set_value(v);
                    sm.remove(i);
                    out.push(Cand {
                        rewrite: MERGE_EDITS,
                        site: at(p, i),
                        rule: q,
                        assume: if h + 1 == i { vec![EDITS_OK] } else { vec![EDITS_OK, NO_EDIT] },
                    });
                }
            }
        }
    }
    out
}

/// Greedy fixpoint. Order matters: simplify, then merge, then hoist.
pub fn optimize(v: &Value, pr: Profile) -> Result<Report, String> {
    optimize_in(v, pr, false, FUEL)
}
/// `budget` = decision-tree leaves this rule may consume. Deterministic, so the same input gives the same output anywhere.
pub fn optimize_in(v: &Value, pr: Profile, quiet_site: bool, budget: u64) -> Result<Report, String> {
    let mut cur = Rule::parse(v)?;
    let blockers = cur.blockers();
    let original = cur.clone();
    let mut rep = Report { after: v.clone(), applied: vec![], refused: vec![], skipped: vec![], blockers, end_to_end: None };
    if !rep.blockers.is_empty() {
        return Ok(rep);
    }
    let ctx = exec::Ctx { link: pr == Profile::Extended, quiet_site };
    let end = leaves().saturating_add(budget);
    loop {
        rep.refused.clear();
        rep.skipped.clear();
        let before = cur.print();
        let mut hit = false;
        for c in candidates(&cur, pr, &mut rep.skipped) {
            let after = c.rule.print();
            let d = diff(&cur, &c.rule);
            let vd = verify_within(&before, &after, ctx, end.saturating_sub(leaves()));
            if let Verdict::Proven { never_costs_more, saves, .. } = vd {
                if never_costs_more {
                    rep.applied.push(Applied { rewrite: c.rewrite, site: c.site, diff: d, saves, assumptions: c.assume, verdict: vd });
                    cur = c.rule;
                    hit = true;
                    break;
                }
                rep.skipped.push(Skipped {
                    rewrite: c.rewrite,
                    site: c.site,
                    touches: touches(d),
                    reason: "proven, but not cheaper in every case".into(),
                });
            } else if c.rewrite != DROP {
                rep.refused.push(Refused { rewrite: c.rewrite, site: c.site, touches: touches(d), proof: vd });
            } // guesses that fail are not news
        }
        if !hit || rep.applied.len() > 200 {
            break;
        }
    }
    if !rep.applied.is_empty() {
        let after = cur.print();
        let e = verify(&original.print(), &after, ctx);
        if e.proven() {
            rep.after = after
        } else {
            rep.applied.clear()
        }
        rep.end_to_end = Some(e);
    }
    rep.refused.sort_by_key(|r| !matches!(r.proof, Verdict::Refuted { .. }));
    Ok(rep)
}
fn touches(d: Diff) -> Vec<String> {
    d.removed.into_iter().chain(d.changed).chain(d.added).collect()
}
