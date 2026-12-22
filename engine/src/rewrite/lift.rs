//! rewrite/lift.rs - the first condition moves into the trigger.
use super::report::{Skipped, LIFT};
use super::sites::{at, skip, Cand};
use super::text::text;
use crate::ir::{Kind, Rule, EXTENDED, OBSERVED, T_ISSUE, T_JQL};
use crate::verify::TRIGGER_DATA;
use serde_json::Value;

/// lift-condition: first component -> condition inside the trigger.
pub(super) fn lift(r: &Rule, ext: bool, out: &mut Vec<Cand>, skipped: &mut Vec<Skipped>) {
    if let Some(c) = r.components.first().filter(|c| c.kind == Kind::Condition) {
        let t = &r.trigger;
        let ty = t.ty();
        let site = at(&[], 0);
        let why = if !(OBSERVED.contains(&ty) || ext && EXTENDED.contains(&ty)) {
            Some("no real export shows a condition inside this trigger type")
        } else if ![T_JQL, T_ISSUE].contains(&c.ty()) {
            Some("only JQL and issue-fields conditions were observed inside a trigger")
        } else if !t.has_conditions_slot() {
            Some("this export has no `conditions` list on the trigger")
        } else if !t.conditions.is_empty() {
            Some("the trigger already has a condition; more than one was never observed")
        } else if text(c).contains("{{") {
            Some("smart values may not resolve before the run starts")
        } else if r.components.len() == 1 {
            Some("rule would become empty")
        } else {
            None
        };
        match why {
            Some(w) => skip(skipped, LIFT, site, vec![c.label()], w),
            None => {
                let mut q = r.clone();
                let mut c = q.components.remove(0);
                c.set_if_present("parentId", Value::Null);
                c.set_if_present("conditionParentId", q.trigger.raw_id());
                q.trigger.conditions.push(c);
                out.push(Cand { rewrite: LIFT, site, rule: q, assume: vec![TRIGGER_DATA] });
            }
        }
    }
}
