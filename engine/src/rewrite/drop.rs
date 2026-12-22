//! rewrite/drop.rs - drops conditions that are always true where they stand.
use super::report::DROP;
use super::sites::{at, seq, seq_mut, Cand, Path};
use crate::ir::{Kind, Rule};
use crate::verify::NO_EDIT;

/// drop-redundant: drop a condition that is always true where it stands (duplicate, implied, or exhausted by earlier paths).
/// No syntactic guess: propose every inline / path condition and keep only what the validator proves.
pub(super) fn drop_redundant(r: &Rule, seqs: &[Path], out: &mut Vec<Cand>) {
    for p in seqs {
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
}
