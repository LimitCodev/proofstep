//! verify/scope.rs - what sits around the steps and can also change the result.
use crate::exec::{residue, Base};
use crate::ir::{canon, Rule, NEUTRAL};
use serde_json::Value;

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
pub(super) fn odd_one(a: &Rule, b: &Rule, base: &Base) -> Option<(String, String)> {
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
