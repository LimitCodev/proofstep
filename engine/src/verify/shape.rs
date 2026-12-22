//! verify/shape.rs - what a program is made of, to see where two of them differ.
use crate::exec::{Test, X};

pub(super) fn atoms(t: &Test, out: &mut Vec<String>) {
    if let Test::And(v) = t {
        for x in v {
            atoms(x, out)
        }
    } else {
        out.push(format!("{t:?}"))
    }
}
#[derive(Default, PartialEq)]
pub(super) struct Shape {
    pub(super) conds: Vec<Vec<String>>,
    pub(super) members: Vec<Vec<String>>,
    pub(super) acts: Vec<Vec<String>>,
    pub(super) writes: bool,
}
pub(super) fn go(b: &[X], s: &mut Shape) {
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
