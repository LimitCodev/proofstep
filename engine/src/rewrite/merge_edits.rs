//! rewrite/merge_edits.rs - two edits become one.
use super::report::{Skipped, MERGE_EDITS};
use super::sites::{at, seq, seq_mut, skip, Cand, Path};
use crate::ir::{canon, Kind, Node, Rule, T_EDIT};
use crate::verify::{EDITS_OK, NO_EDIT};
use serde_json::{json, Value};

/// merge-edits: two edits with nothing but conditions between them -> one edit with both operation lists. When another
/// rule may listen, or a condition sits in between, the candidate is still built: its counterexample is worth showing.
pub(super) fn merge_edits(r: &Rule, seqs: &[Path], out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
    for p in seqs {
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
                Some(w) => skip(skipped, MERGE_EDITS, at(p, i), vec![a.label(), b.label()], w),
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
}
