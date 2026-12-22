//! verify/assumptions.rs - what a proof assumes about Jira.
use super::limits::{BRANCH_ITEMS, EDITS_OK, NO_EDIT, TRIGGER_DATA};
use super::shape::{atoms, go, Shape};
use crate::exec::Prog;

/// What must be true of Jira for the two programs to match, from the places where they are not the same text.
pub(super) fn assumptions(a: &Prog, b: &Prog) -> Vec<&'static str> {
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
