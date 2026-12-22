//! Reads that are easy to miss.
use crate::common::*;
use crate::helpers::*;
use serde_json::json;

#[test]
fn now_is_not_a_constant() {
    let (c, m) = (cmp("{{now}}", "GREATER_THAN", "{{issue.created}}"), comment("x"));
    let mut d = c.clone();
    d["id"] = json!("other");
    let a = created(vec![c.clone(), d, m.clone()]);
    assert!(!v(&a, &with(&a, vec![c, m])).proven());
}

#[test]
fn variable_redefinition() {
    let (c, x, m) = (cmp("{{v}}", "EQUALS", "1"), var("v", "{{issue.a}}"), comment("x"));
    let a = created(vec![c.clone(), x.clone(), again(&c), m.clone()]);
    assert!(!v(&a, &with(&a, vec![c.clone(), x.clone(), m.clone()])).proven());
    assert!(!v(&a, &with(&a, vec![x, c, m])).proven());
}

#[test]
fn webhook_response_changes_after_second_webhook() {
    let (c, w, m) = (cmp("{{webResponse.status}}", "EQUALS", "200"), webhook(), comment("x"));
    let a = created(vec![w.clone(), c.clone(), again(&w), again(&c), m.clone()]);
    assert!(!v(&a, &with(&a, vec![w.clone(), c, again(&w), m])).proven());
}

#[test]
fn swapping_actions_is_visible() {
    let a = created(vec![comment("x"), webhook()]);
    let c = a["components"].as_array().unwrap().clone();
    refuted(&a, &with(&a, vec![c[1].clone(), c[0].clone()]))
}

#[test]
fn action_that_reads_what_moved() {
    let (e, w) = (edit(&[("priority", "NAME", "High")], false), act("jira.issue.comment", json!({"comment": "{{issue.priority.name}}"})));
    let a = created(vec![e.clone(), w.clone()]);
    refuted(&a, &with(&a, vec![w, e]));
}
