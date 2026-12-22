//! The 9 numeric examples of Atlassian's "How is my usage calculated" page (v1 to v9; table in
//! 14-extras/10-errores-y-huecos-hallados.md) and the exemptions it lists.
//! https://support.atlassian.com/cloud-automation/docs/how-is-my-usage-calculated/
mod common;
use common::*;
use engine::{
    exec::*,
    ir::Rule,
    verify::{cost, PathCost},
};
use serde_json::{json, Value};

/// Billed steps for a chosen outcome: `yes` lists, per read variable in order, the pick index (0 = true / first literal).
fn billed(r: &Value, picks: &[usize], items: u32) -> u32 {
    let p = compile(&Rule::parse(r).unwrap(), false).unwrap();
    let d = Domains::collect(&[&p]).unwrap();
    let mut or = Oracle::default();
    let sem = Sem { live: [true; 3], stop_rule: true, havoc: true, link: false };
    loop {
        let o = Machine::new(sem, &d, &mut or, false).run(&p);
        if or.stack.iter().map(|c| c.pick).eq(picks.iter().copied()) {
            return o.billed(items);
        }
        assert!(or.advance(), "no such state: {picks:?}");
    }
}
#[test]
fn v1_trigger_condition_action() {
    assert_eq!(billed(&created(vec![jql("a = 1"), comment("x")]), &[0], 0), 3)
}
#[test]
fn v2_condition_inside_trigger() {
    assert_eq!(billed(&rule("jira.issue.event.trigger:created", json!({}), vec![jql("a = 1")], vec![comment("x")]), &[0], 0), 2)
}
fn ie() -> Value {
    created(vec![iff(vec![path(vec![jql("a = 1")], vec![comment("x")]), path(vec![jql("a = 2")], vec![comment("y")])])])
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
#[test]
fn v7_rovo_is_not_a_step() {
    assert_eq!(billed(&created(vec![jql("a = 1"), rovo(), comment("x")]), &[0], 0), 3)
}
#[test]
fn run_without_actions_is_free() {
    assert_eq!(billed(&created(vec![jql("a = 1"), comment("x")]), &[1], 0), 0)
}
#[test]
fn exempt_components() {
    assert_eq!(
        billed(
            &created(vec![
                log("a"),
                var("v", "1"),
                refetch(),
                act("jira.lookup.issues", json!({})),
                act("jira.create.mapping-variable", json!({})),
                comment("x")
            ]),
            &[],
            0
        ),
        2
    )
}
#[test]
fn pushed_branch_condition_saves_three() {
    let r = created(vec![branch("(project = A) AND (a = 1)", vec![comment("x")])]); // 2 matching items
    assert_eq!(billed(&r, &[0, 0], 2), 4)
}

fn range(r: &Value) -> (PathCost, PathCost, bool) {
    let c = cost(r, false).unwrap();
    (c.cheapest, c.dearest, c.free)
}
/// We don't know whether a false condition inside a path stops the path or the whole rule, so the range covers both.
#[test]
fn range_covers_both_ways_to_stop_inside_a_path() {
    let steps = |base| PathCost { base, per_item: 0 };
    let r = created(vec![iff(vec![path(vec![], vec![jql("a = 1"), webhook()])]), comment("x")]);
    assert_eq!(range(&r), (steps(4), steps(5), true));
    let r = created(vec![iff(vec![path(vec![jql("priority = High")], vec![jql("priority = Low")])]), comment("x")]);
    assert_eq!(range(&r), (steps(4), steps(5), true));
}
#[test]
fn free_when_the_only_action_is_in_a_branch_without_items() {
    assert!(!range(&created(vec![comment("x")])).2);
    let mut b = branch("", vec![comment("x")]);
    b["value"]["relatedType"] = json!("subtasks");
    assert_eq!(range(&created(vec![b])), (PathCost { base: 2, per_item: 1 }, PathCost { base: 2, per_item: 1 }, true));
}
