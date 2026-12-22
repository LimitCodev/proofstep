//! rewrite/push.rs - the first condition of a JQL branch moves into its JQL.
use super::report::{Skipped, PUSH};
use super::sites::{at, seq, seq_mut, skip, Cand, Path};
use super::text::plain_jql;
use crate::exec;
use crate::ir::{Kind, Rule, T_RELATED};
use crate::jql;
use crate::verify::{BRANCH_ITEMS, FRESH_INDEX};
use serde_json::{json, Value};

/// push-to-branch-jql: first condition of a JQL branch (or of a scheduled JQL rule) -> into the JQL.
pub(super) fn push_to_branch(r: &Rule, seqs: &[Path], ext: bool, out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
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
    for p in seqs {
        let s = seq(r, p);
        for (i, n) in s.iter().enumerate() {
            if n.kind == Kind::Branch && n.children.first().is_some_and(|c| c.kind == Kind::Condition) {
                let c = &n.children[0];
                let site = at(p, i);
                let v = n.value();
                let base = v["jql"].as_str().unwrap_or("");
                let j = plain_jql(c, ext);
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
                    Some(w) => skip(skipped, PUSH, site, vec![n.label(), c.label()], w),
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
}
