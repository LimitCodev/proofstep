//! rewrite/merge_jql.rs - two conditions in a row become one.
use super::report::{Skipped, MERGE_JQL};
use super::sites::{at, seq, seq_mut, skip, Cand, Path};
use super::text::{is_jql, jql_node, to_jql};
use crate::ir::{Kind, Node, Rule};
use crate::verify::{FRESH_INDEX, NO_EDIT};

/// merge-jql: consecutive conditions -> one JQL condition `(a) AND (b)`.
pub(super) fn merge_jql(r: &Rule, seqs: &[Path], ext: bool, out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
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
    for p in seqs {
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
                    Err(e) => skip(skipped, MERGE_JQL, at(p, i), vec![s[i].label(), s[i + 1].label()], e),
                }
            }
            if s[i].kind == Kind::IfElse {
                for (bi, b) in s[i].children.iter().enumerate() {
                    for c in 1..b.conditions.len() {
                        let site = format!("{}.path{bi}.cond{}", at(p, i), c - 1);
                        if b.value()["conditionMatchType"] != "ALL" {
                            skip(skipped, MERGE_JQL, site, vec![b.label()], "path matches ANY");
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
                            Err(e) => skip(skipped, MERGE_JQL, site, vec![b.conditions[c - 1].label(), b.conditions[c].label()], e),
                        }
                    }
                }
            }
        }
    }
}
