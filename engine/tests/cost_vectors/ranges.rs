//! What is free, and ranges.
use crate::common::*;
use crate::helpers::*;
use engine::verify::PathCost;
use serde_json::json;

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
