//! Attempts to fool the validator. Every pair here is wrong on purpose unless the name says `ok_`.
mod common;
use common::*;
use engine::{exec::Reason, rewrite::*, verify::*};
use serde_json::{json, Value};

fn v(a: &Value, b: &Value) -> Verdict {
    let r = verify(a, b, false);
    if let Verdict::Unknown { reason: Reason::UnsupportedComponent, detail, .. } = &r {
        panic!("test is vacuous: {detail}")
    }
    r
}
#[track_caller]
fn refuted(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(matches!(r, Verdict::Refuted { .. }), "{r:?}")
}
#[track_caller]
fn unproven(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(matches!(&r, Verdict::Unknown { .. }), "{r:?}")
}
#[track_caller]
fn proven(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(r.proven(), "{r:?}")
}

/// The demo: moving a condition in front of the edit that writes the field it reads.
#[test]
fn cheat_condition_before_edit() {
    let (e, c, m) = (edit(&[("priority", "NAME", "High")], false), field("priority", "EQUALS", "NAME", "High"), comment("escalated"));
    let a = created(vec![e.clone(), c.clone(), m.clone()]);
    let b = with(&a, vec![c, e, m]);
    let r = v(&a, &b);
    let Verdict::Refuted { witness } = r else { panic!("{r:?}") };
    assert_eq!(witness.given.len(), 1, "minimal state: {witness:?}");
    println!("{}", serde_json::to_string_pretty(&witness).unwrap());
}
#[test]
fn cheat_condition_before_transition() {
    let (t, c, m) = (transition("Done"), field("status", "EQUALS", "NAME", "Done"), comment("x"));
    let a = created(vec![t.clone(), c.clone(), m.clone()]);
    refuted(&a, &with(&a, vec![c, t, m]));
}
#[test]
fn duplicate_after_an_action_is_a_race_guard() {
    let (c, w, m) = (field("status", "EQUALS", "NAME", "Open"), webhook(), comment("x"));
    let a = created(vec![c.clone(), w.clone(), again(&c), m.clone()]);
    unproven(&a, &with(&a, vec![c, w, m]));
}
#[test]
fn duplicate_after_refetch_is_a_race_guard() {
    let (c, w, m) = (field("status", "EQUALS", "NAME", "Open"), refetch(), comment("x"));
    let a = created(vec![c.clone(), w.clone(), again(&c), m.clone()]);
    unproven(&a, &with(&a, vec![c, w, m]));
}
#[test]
fn ok_adjacent_duplicate() {
    let c = field("status", "EQUALS", "NAME", "Open");
    let m = comment("x");
    let a = created(vec![c.clone(), again(&c), m.clone()]);
    proven(&a, &with(&a, vec![c, m]))
}
#[test]
fn ok_implied() {
    let (c, d, m) = (field("status", "EQUALS", "NAME", "Open"), field("status", "NOT_EQUAL", "NAME", "Done"), comment("x"));
    let a = created(vec![c.clone(), d.clone(), m.clone()]);
    proven(&a, &with(&a, vec![c, m.clone()]));
    refuted(&a, &with(&a, vec![d, m]));
}
#[test]
fn name_and_id_are_not_assumed_different() {
    // status = "Done" (name) and status = 10001 (id) may be the same status: neither implies nor excludes the other
    let (c, d, m) = (field("status", "EQUALS", "NAME", "Done"), field("status", "NOT_EQUAL", "ID", "10001"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    assert!(!v(&a, &with(&a, vec![c, m])).proven());
}
#[test]
fn literals_that_differ_in_case_are_not_decided() {
    let (c, d, m) = (cmp("{{issue.x}}", "EQUALS", "Done"), cmp("{{issue.x}}", "NOT_EQUALS", "done"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    unproven(&a, &with(&a, vec![c, m]));
}
#[test]
fn numeric_spelling_is_not_decided() {
    let (c, d, m) = (cmp("{{issue.x}}", "EQUALS", "1"), cmp("{{issue.x}}", "NOT_EQUALS", "1.0"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    unproven(&a, &with(&a, vec![c, m]));
}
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
#[test]
fn unwrap_if_in_the_middle() {
    let c = jql("labels = x");
    let (m, n) = (comment("in"), comment("after"));
    let a = created(vec![iff(vec![path(vec![c.clone()], vec![m.clone()])]), n.clone()]);
    refuted(&a, &with(&a, vec![c, m, n]));
}
#[test]
fn ok_unwrap_last_if() {
    let c = jql("labels = x");
    let m = comment("in");
    let a = created(vec![iff(vec![path(vec![c.clone()], vec![m.clone()])])]);
    proven(&a, &with(&a, vec![c, m]))
}
#[test]
fn unwrap_inside_a_path_depends_on_unknown_stop_semantics() {
    // inner `if` is last in its path, but the outer container is followed by an action:
    // if a false inline condition stops the whole rule, "after" is lost.
    let (o, c, m, n) = (jql("labels = o"), jql("labels = x"), comment("in"), comment("after"));
    let a = created(vec![iff(vec![path(vec![o.clone()], vec![iff(vec![path(vec![c.clone()], vec![m.clone()])])])]), n.clone()]);
    refuted(&a, &with(&a, vec![iff(vec![path(vec![o], vec![c, m])]), n]));
}
#[test]
fn else_if_exhausted() {
    let (x, y) = (cmp("{{issue.a}}", "EQUALS", "u"), cmp("{{issue.a}}", "NOT_EQUALS", "u"));
    let (m, n) = (comment("1"), comment("2"));
    let a = created(vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![y], vec![n.clone()])])]);
    proven(&a, &with(&a, vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![], vec![n.clone()])])]));
    let z = cmp("{{issue.a}}", "EQUALS", "w");
    let b = with(&a, vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![z], vec![n.clone()])])]);
    refuted(&b, &with(&a, vec![iff(vec![path(vec![x], vec![m]), path(vec![], vec![n])])]));
}
#[test]
fn jql_not_equal_drops_empty() {
    // issue-fields `priority NOT_EQUAL 1` is not JQL `priority != 1` when priority is empty
    let a = created(vec![field("priority", "NOT_EQUAL", "ID", "1"), comment("x")]);
    let mut b = a.clone();
    b["components"][0] = {
        let mut n = jql("priority != 1");
        n["id"] = a["components"][0]["id"].clone();
        n
    };
    assert!(!verify(&a, &b, true).proven());
    let a = created(vec![field("status", "NOT_EQUAL", "ID", "1"), comment("x")]);
    let mut b = a.clone();
    b["components"][0] = jql("status != 1");
    assert!(verify(&a, &b, true).proven());
    assert!(!verify(&a, &b, false).proven(), "strict profile must not trust the index");
}
#[test]
fn jql_precedence() {
    let (c, d, m) = (jql("labels = a OR labels = b"), jql("labels = c"), comment("x"));
    let a = created(vec![c, d, m.clone()]);
    refuted(&a, &with(&a, vec![jql("labels = a OR labels = b AND labels = c"), m.clone()]));
    proven(&a, &with(&a, vec![jql("(labels = a OR labels = b) AND (labels = c)"), m]));
}
#[test]
fn branch_pushdown() {
    let (c, m) = (jql("labels = a"), comment("x"));
    let a = created(vec![branch("project = P", vec![c.clone(), m.clone()])]);
    proven(&a, &with(&a, vec![branch("(project = P) AND (labels = a)", vec![m.clone()])]));
    refuted(&a, &with(&a, vec![branch("project = P", vec![m.clone()])]));
    refuted(&a, &with(&a, vec![branch("(project = Q) AND (labels = a)", vec![m])]));
    let b = with(&a, vec![webhook(), a["components"][0].clone()]);
    let r = optimize(&b, Profile::Strict).unwrap();
    assert!(r.applied.is_empty());
    assert!(r.skipped.iter().any(|x| x.rewrite == PUSH));
}
#[test]
fn hoisting_a_condition_out_of_a_branch_is_not_free() {
    let (c, m, n) = (cmp("{{issue.a}}", "EQUALS", "1"), comment("x"), comment("after"));
    let a = created(vec![branch("project = P", vec![c.clone(), m.clone()]), n.clone()]);
    refuted(&a, &with(&a, vec![c, branch("project = P", vec![m]), n]));
}
#[test]
fn merge_edits() {
    // merging turns two "work item updated" events into one: legal only if no other rule reacts to rule-made edits
    let quiet = engine::exec::Ctx { link: false, quiet_site: true };
    let (x, y) = (edit(&[("priority", "ID", "1")], false), edit(&[("duedate", "ID", "2")], false));
    let xy = edit(&[("priority", "ID", "1"), ("duedate", "ID", "2")], false);
    let yx = edit(&[("duedate", "ID", "2"), ("priority", "ID", "1")], false);
    let a = created(vec![x.clone(), y.clone(), comment("z")]);
    let z = a["components"][2].clone();
    assert!(verify(&a, &with(&a, vec![xy.clone(), z.clone()]), quiet).proven());
    assert!(!verify(&a, &with(&a, vec![yx, z.clone()]), quiet).proven());
    refuted(&a, &with(&a, vec![xy, z])); // default: the site is not known to be quiet
    assert_eq!(optimize_in(&a, Profile::Strict, true, FUEL).unwrap().applied.iter().map(|x| x.rewrite).collect::<Vec<_>>(), [MERGE_EDITS]);
    assert!(optimize(&a, Profile::Strict).unwrap().applied.is_empty());
}
#[test]
fn metadata_and_trigger_are_frozen() {
    let a = created(vec![comment("x")]);
    let mut b = a.clone();
    let reason = |b: &Value| match v(&a, b) {
        Verdict::Unknown { reason, .. } => reason,
        x => panic!("{x:?}"),
    };
    b["futureField"] = json!(1);
    assert_eq!(reason(&b), Reason::ScopeChanged);
    let mut b = a.clone();
    b["trigger"]["value"]["eventKey"] = json!("other");
    assert_eq!(reason(&b), Reason::TriggerChanged);
}
#[test]
fn opaque_rules_are_left_alone() {
    let mut a = created(vec![jql("labels = a"), jql("labels = a"), comment("x")]);
    a["components"].as_array_mut().unwrap().push(json!({"component": "HOLOGRAM", "type": "future.thing", "weird": [1.0]}));
    let r = optimize(&a, Profile::Extended).unwrap();
    assert!(r.applied.is_empty() && !r.blockers.is_empty());
    assert_eq!(r.after.to_string(), a.to_string());
}
#[test]
fn r1_lifts_one_condition_and_keeps_unknown_fields() {
    let a = created(vec![jql("project = A"), jql("labels = x"), comment("m")]);
    let r = optimize(&a, Profile::Strict).unwrap();
    assert_eq!(r.applied.iter().map(|x| x.rewrite).collect::<Vec<_>>(), [MERGE_JQL, LIFT]);
    assert_eq!(r.after["trigger"]["conditions"][0]["value"], "(project = A) AND (labels = x)");
    assert_eq!(r.after["trigger"]["conditions"][0]["conditionParentId"], a["trigger"]["id"]);
    assert_eq!(r.after["futureField"], a["futureField"]);
    assert_eq!((cost(&a, false).unwrap().happy_1, cost(&r.after, false).unwrap().happy_1), (4, 2));
}
/// Found in the public corpus, not invented: `"type": "ID"` with a *name* as value.
#[test]
fn name_disguised_as_id() {
    let (c, d, m) =
        (field("issuetype", "ONE_OF", "ID", "[\"Epic\",\"Initiative\"]"), field("issuetype", "NOT_EQUAL", "ID", "10000"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    assert!(!v(&a, &with(&a, vec![c, m])).proven());
}
/// Items that stop early share a bill with items that act, so the repeated condition to drop is the second one.
#[test]
fn a_repeated_condition_is_dropped_where_no_item_costs_more() {
    let steps = |c: &Value| vec![c.clone(), jql("labels = b"), again(c), comment("x")];
    let a = jql("labels = a");
    let search = json!({"executionMode": "jql", "jql": "project = A", "onlyUpdatedIssues": false, "processIssuesInBulk": false});
    for r in [created(vec![branch("project = A", steps(&a))]), rule("jira.jql.scheduled", search, vec![], steps(&a))] {
        let v = |gone: usize| {
            let mut b = r.clone();
            let list = if r["components"][0]["children"].as_array().is_some_and(|l| !l.is_empty()) {
                "/components/0/children"
            } else {
                "/components"
            };
            b.pointer_mut(list).unwrap().as_array_mut().unwrap().remove(gone);
            verify(&r, &b, false)
        };
        assert!(matches!(v(0), Verdict::Proven { never_costs_more: false, .. }), "{:?}", v(0));
        assert!(matches!(v(2), Verdict::Proven { never_costs_more: true, .. }), "{:?}", v(2));
    }
}
