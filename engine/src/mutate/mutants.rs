//! mutate/mutants.rs - broken versions of a rule, to test the checker.
use super::edit::{flip, relit};
use super::paths::paths;
use crate::ir::{Kind, Node, Rule};
use crate::rewrite::{seq_mut, sequences};
use serde_json::{json, Value};

pub struct Mutant {
    pub op: &'static str,
    pub site: String,
    pub rule: Value,
}

pub fn mutants(v: &Value) -> Vec<Mutant> {
    let Ok(r) = Rule::parse(v) else { return vec![] };
    let mut out = vec![];
    let mut add = |op, site: String, q: Rule| {
        let j = q.print();
        if j != *v {
            out.push(Mutant { op, site, rule: j })
        }
    };
    for p in sequences(&r) {
        let n = {
            let mut q = r.clone();
            seq_mut(&mut q, &p).len()
        };
        for i in 0..n {
            let s = |x: &str| format!("{p:?}[{i}]{x}");
            let mut q = r.clone();
            let node = seq_mut(&mut q, &p)[i].clone();
            let paid = node.kind == Kind::Action && crate::exec::action_steps(node.ty()) > 0;
            match node.kind {
                Kind::Condition => {
                    if n > 1 {
                        let mut q = r.clone();
                        seq_mut(&mut q, &p).remove(i);
                        add("drop-condition", s(""), q)
                    }
                    let mut q = r.clone();
                    if flip(&mut seq_mut(&mut q, &p)[i]) {
                        add("flip-comparator", s(""), q)
                    }
                    let mut q = r.clone();
                    if relit(&mut seq_mut(&mut q, &p)[i]) {
                        add("change-literal", s(""), q)
                    }
                }
                Kind::Action if paid && n > 1 => {
                    let mut q = r.clone();
                    seq_mut(&mut q, &p).remove(i);
                    add("drop-action", s(""), q)
                }
                Kind::IfElse => paths(&r, &p, i, &node, &mut add),
                Kind::Branch if node.value()["relatedType"] == "jql" => {
                    let mut q = r.clone();
                    let b = &mut seq_mut(&mut q, &p)[i];
                    let mut v = b.value().clone();
                    v["jql"] = json!(format!("({}) AND (status = 99999)", v["jql"].as_str().unwrap_or("")));
                    b.set_value(v);
                    add("narrow-branch-jql", s(""), q)
                }
                _ => {}
            }
            if i > 0 {
                let mut q = r.clone();
                let sm = seq_mut(&mut q, &p);
                let (a, b) = (sm[i - 1].clone(), sm[i].clone());
                let act = |x: &Node| matches!(x.kind, Kind::Action | Kind::Branch);
                let op = if act(&a) && b.kind == Kind::Condition {
                    "condition-before-action"
                } else if a.kind == Kind::Condition && act(&b) {
                    "action-before-condition"
                } else if act(&a) && act(&b) {
                    "swap-actions"
                } else {
                    continue;
                };
                sm.swap(i - 1, i);
                add(op, s(""), q);
            }
        }
    }
    // lift a condition that is NOT the first component into the trigger
    if let Some(i) = r.components.iter().position(|c| c.kind == Kind::Condition) {
        if i > 0 {
            let mut q = r.clone();
            let c = q.components.remove(i);
            q.trigger.conditions.push(c);
            add("lift-late-condition", format!("[{i}]"), q);
        }
    }
    out
}
