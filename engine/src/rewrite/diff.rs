//! rewrite/diff.rs - components added, removed and changed.
use super::report::Diff;
use crate::ir::{canon, Node, Rule};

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
