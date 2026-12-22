//! rewrite/flatten.rs - an If with one path becomes plain steps.
use super::report::{Skipped, FLATTEN};
use super::sites::{at, seq, seq_mut, skip, Cand, Path};
use crate::ir::{Kind, Node, Rule};
use serde_json::Value;

/// flatten-if: an `if` with one path and nothing after it is just its conditions followed by its body.
pub(super) fn flatten(r: &Rule, seqs: &[Path], out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
    for p in seqs {
        let s = seq(r, p);
        for (i, n) in s.iter().enumerate() {
            if n.kind == Kind::IfElse && n.children.len() == 1 {
                let b = &n.children[0];
                let site = at(p, i);
                if i + 1 != s.len() && !b.conditions.is_empty() {
                    skip(
                        skipped,
                        FLATTEN,
                        site,
                        vec![n.label()],
                        "components follow the if block; a false inline condition would stop them",
                    );
                    continue;
                }
                if b.conditions.len() > 1 {
                    skip(
                        skipped,
                        FLATTEN,
                        site,
                        vec![n.label()],
                        "a path with several conditions may be billed as one step, so this could cost more",
                    );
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
}
