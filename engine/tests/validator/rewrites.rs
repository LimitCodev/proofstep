//! Rewrites and what they keep.
use crate::common::*;
use crate::helpers::*;
use engine::{exec::Reason, rewrite::*, verify::*};
use serde_json::{json, Value};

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
