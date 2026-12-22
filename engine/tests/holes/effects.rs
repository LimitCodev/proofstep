//! What an action reads and carries.
use crate::common::*;
use crate::helpers::*;
use engine::{rewrite::*, verify::*};
use serde_json::json;

#[test]
fn p1_unresolved_is_empty() {
    let (a, b) = drop_second(jql("resolution = Unresolved"), jql("resolution != \"Won't Do\""));
    not_proven(&a, &b);
    assert!(optimize(&a, Profile::Strict).unwrap().applied.iter().all(|x| x.rewrite != DROP));
    let (a, b) = drop_second(jql("resolution = Unresolved"), jql("resolution is not EMPTY"));
    not_proven(&a, &b);
    let (a, b) = drop_second(jql("resolution in (Unresolved, Fixed)"), jql("resolution != Done"));
    not_proven(&a, &b);
    let (a, b) = drop_second(field("resolution", "EQUALS", "NAME", "Unresolved"), field("resolution", "NOT_EQUAL", "NAME", "Done"));
    not_proven(&a, &b);
    let a = created(vec![jql("resolution = Unresolved"), comment("x")]);
    proven(&a, &set(&a, "/components/0/value", json!("resolution is EMPTY")));
}

#[test]
fn c2_envelope_is_part_of_the_effect() {
    let a = created(vec![webhook(), branch("project = P", vec![comment("x")])]);
    let a = set(&a, "/components/0/connectionId", json!("c1"));
    for p in ["/components/0", "/components/1", "/components/1/children/0", "/trigger"] {
        for (k, v) in [("connectionId", json!("c2")), ("schemaVersion", json!(9)), ("disabled", json!(true))] {
            not_proven(&a, &set(&a, &format!("{p}/{k}"), v))
        }
    }
}

#[test]
fn p2_copy_reads_the_item() {
    let (t, r, b) = (transition("Done"), refetch(), related("subtasks", vec![copy_status()]));
    let a = created(vec![t.clone(), r, b.clone()]);
    let v = verify(&a, &with(&a, vec![t, b]), false);
    assert!(matches!(v, Verdict::Unknown { .. }), "Jira may or may not show the new status: {v:?}");
}

#[test]
fn p2_actions_that_read_the_item_by_themselves() {
    let (t, r, c) = (transition("Done"), refetch(), act("jira.issue.clone", json!({})));
    let a = created(vec![t.clone(), r, c.clone()]);
    not_proven(&a, &with(&a, vec![t, c]));
    let (e, r, b) = (edit(&[("parent", "ID", "7")], false), refetch(), related("parent", vec![comment("x")]));
    let a = created(vec![e.clone(), r, b.clone()]);
    not_proven(&a, &with(&a, vec![e, b]));
    let (e, c) = (edit(&[("priority", "NAME", "High")], false), comment("{{webhookData.x.concat(issue.priority.name)}}"));
    let r = refetch();
    let a = created(vec![e.clone(), r, c.clone()]);
    not_proven(&a, &with(&a, vec![e, c]));
}
