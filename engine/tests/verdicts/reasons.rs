//! Typed reasons and visible differences.
use crate::common::*;
use crate::helpers::*;
use engine::{
    exec::{Ctx, Reason},
    verify::*,
};
use serde_json::{json, Value};

#[test]
fn now_with_other_ids_is_time_dependent() {
    for r in [
        created(vec![cmp("{{now}}", "GREATER_THAN", "{{issue.duedate}}"), comment("x")]),
        created(vec![act("jira.issue.comment", json!({"comment": "at {{now.format(\"HH:mm\")}}"}))]),
    ] {
        assert!(verify(&r, &r, false).proven());
        assert_eq!(reason(&r, &renamed(&r)), Reason::TimeDependent);
    }
    let plain = created(vec![jql("labels = a"), comment("x")]);
    assert!(verify(&plain, &renamed(&plain), false).proven(), "new ids alone change nothing");
}

#[test]
fn a_real_change_next_to_now_is_still_refuted() {
    let r = created(vec![jql("labels = a"), act("jira.issue.comment", json!({"comment": "{{now}}"}))]);
    let mut b = renamed(&r);
    b["components"].as_array_mut().unwrap().remove(0);
    let Verdict::Refuted { witness } = verify(&r, &b, false) else { panic!() };
    assert_ne!(witness.before, witness.after);
}

#[test]
fn typed_reasons() {
    let r = created(vec![jql("labels = a"), comment("x")]);
    let change = |p: &str, v: Value| {
        let mut b = r.clone();
        let (parent, key) = p.rsplit_once('/').unwrap();
        b.pointer_mut(parent).unwrap()[key] = v;
        b
    };
    assert_eq!(reason(&r, &change("/trigger/value/eventKey", json!("other"))), Reason::TriggerChanged);
    assert_eq!(reason(&r, &change("/trigger/connectionId", json!("c"))), Reason::TriggerChanged);
    assert_eq!(reason(&r, &change("/canOtherRuleTrigger", json!(true))), Reason::ScopeChanged);
    assert_eq!(reason(&r, &change("/actor", json!({"type": "ACCOUNT_ID", "value": "z"}))), Reason::ScopeChanged);
    assert_eq!(reason(&r, &change("/components/1/schemaVersion", json!(7))), Reason::UnsupportedValue);
    assert_eq!(reason(&r, &change("/components/1/component", json!("HOLOGRAM"))), Reason::UnsupportedComponent);
    assert!(verify(&r, &change("/name", json!("Another name")), false).proven());
    let many: Vec<Value> = (0..20).map(|i| iff(vec![path(vec![jql(&format!("labels = l{i}"))], vec![comment("x")])])).collect();
    let big = created(many);
    assert_eq!(reason(&big, &big), Reason::TooManyCases);
    let Verdict::Unknown { reason, .. } = verify_within(&big, &big, Ctx::default(), 100) else { panic!() };
    assert_eq!(reason, Reason::OutOfBudget);
}

#[test]
fn the_name_matters_when_the_rule_prints_it() {
    let r = created(vec![act("jira.issue.comment", json!({"comment": "by {{rule.name}}"}))]);
    let mut b = r.clone();
    b["name"] = json!("Another name");
    assert_eq!(reason(&r, &b), Reason::ScopeChanged);
}

#[test]
fn another_connection_is_a_visible_difference() {
    let r = created(vec![webhook()]);
    let mut b = r.clone();
    b["components"][0]["connectionId"] = json!("c-2");
    let Verdict::Refuted { witness } = verify(&r, &b, false) else { panic!() };
    assert_ne!(witness.before, witness.after);
}

#[test]
fn a_changed_variable_is_shown() {
    let c = act("jira.issue.comment", json!({"comment": "{{v}}"}));
    let a = created(vec![var("v", "1"), c.clone()]);
    let Verdict::Refuted { witness } = verify(&a, &with(&a, vec![var("v", "2"), c]), false) else { panic!() };
    assert_eq!(witness.before[0], "Set variable v to \"1\"");
    assert_eq!(witness.after[0], "Set variable v to \"2\"");
}
