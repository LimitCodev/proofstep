//! rewrite/push_trigger.rs - the first condition of a scheduled rule moves into the JQL of its trigger.
use super::report::{Skipped, PUSH};
use super::sites::{skip, Cand};
use super::text::plain_jql;
use crate::exec;
use crate::ir::{Kind, Rule};
use crate::jql;
use crate::verify::BRANCH_ITEMS;
use serde_json::{json, Value};

/// the same for a scheduled JQL rule
pub(super) fn push_to_trigger(r: &Rule, ext: bool, out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
    if let (Some(base), Some(c)) = (exec::trigger_jql(&r.trigger), r.components.first().filter(|c| c.kind == Kind::Condition)) {
        let j = plain_jql(c, ext);
        if let (Some(j), true, true) =
            (j, jql::wrappable(&base), r.components.len() > 1 && r.trigger.value()["processIssuesInBulk"] != Value::Bool(true))
        {
            let mut q = r.clone();
            let mut v = q.trigger.value().clone();
            v["jql"] = json!(format!("({}) AND ({})", base.trim(), j.trim()));
            q.trigger.set_value(v);
            q.components.remove(0);
            out.push(Cand { rewrite: PUSH, site: "trigger.jql".into(), rule: q, assume: vec![BRANCH_ITEMS] });
        } else {
            skip(skipped, PUSH, "trigger.jql".into(), vec![c.label()], "scheduled JQL or first condition is not composable")
        }
    }
}
