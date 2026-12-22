//! The examples of the page, v1 to v9.
use crate::common::*;
use crate::helpers::*;
use serde_json::json;

#[test]
fn v1_trigger_condition_action() {
    assert_eq!(billed(&created(vec![jql("a = 1"), comment("x")]), &[0], 0), 3)
}

#[test]
fn v2_condition_inside_trigger() {
    assert_eq!(billed(&rule("jira.issue.event.trigger:created", json!({}), vec![jql("a = 1")], vec![comment("x")]), &[0], 0), 2)
}

#[test]
fn v3_first_path() {
    assert_eq!(billed(&ie(), &[0], 0), 4)
}

#[test]
fn v4_second_path() {
    assert_eq!(billed(&ie(), &[1, 0], 0), 5)
}

#[test]
fn v5_branch_three_items_two_match() {
    // steps are additive per item: 1 trigger + 1 branch + 2 x (condition + action) + 1 x condition
    let r = created(vec![branch("project = A", vec![jql("a = 1"), comment("x")])]);
    let (hit, miss, none) = (
        billed(&r, &[0, 0], 1),
        billed(&with(&r, vec![webhook(), r["components"][0].clone()]), &[0, 1], 1),
        3, /* trigger+webhook+branch */
    );
    assert_eq!((hit - 2) * 2 + (miss - none) + 2, 7);
}

#[test]
fn v6_scheduled_loop_of_three() {
    let r = rule(
        "jira.jql.scheduled",
        json!({"executionMode": "nosearch", "jql": ""}),
        vec![],
        vec![branch("project = A", vec![comment("x")])],
    );
    assert_eq!(billed(&r, &[0], 3), 5)
}

#[test]
fn v8_filter_of_the_trigger_itself() {
    // "To status: Done" lives in the trigger's own value: nothing extra to pay
    let r =
        rule("jira.issue.event.trigger:transitioned", json!({"toStatus": [{"type": "NAME", "value": "Done"}]}), vec![], vec![comment("x")]);
    assert_eq!(billed(&r, &[], 0), 2)
}

#[test]
fn v9_same_filter_as_a_separate_condition() {
    let r = rule("jira.issue.event.trigger:transitioned", json!({}), vec![], vec![field("status", "EQUALS", "NAME", "Done"), comment("x")]);
    assert_eq!(billed(&r, &[0], 0), 3)
}
