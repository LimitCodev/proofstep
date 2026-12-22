//! Nesting, triggers and unknown keys.
use crate::common::*;
use crate::helpers::*;
use serde_json::{json, Value};

#[test]
fn pointers_and_children_must_agree_with_nesting() {
    let a = created(vec![jql("labels = a"), comment("x")]);
    let mut b = a.clone();
    b["components"][1]["parentId"] = a["components"][0]["id"].clone();
    not_proven(&a, &b);
    let mut b = a.clone();
    b["trigger"]["children"] = json!([comment("y")]);
    not_proven(&a, &b);
}

#[test]
fn lifting_what_was_never_seen_in_a_trigger() {
    let (c, m) = (cmp("{{issue.x}}", "EQUALS", "1"), comment("x"));
    let a = created(vec![c.clone(), m.clone()]);
    let mut b = with(&a, vec![m]);
    b["trigger"]["conditions"] = json!([c]);
    not_proven(&a, &b);
}

#[test]
fn branch_pushdown_after_an_action() {
    let (w, m) = (transition("Done"), comment("x"));
    let a = created(vec![w.clone(), branch("project = P", vec![jql("labels = a"), m.clone()])]);
    let mut b = a["components"][1].clone();
    b["value"]["jql"] = json!("(project = P) AND (labels = a)");
    b["children"] = json!([m]);
    not_proven(&a, &with(&a, vec![w, b]));
}

#[test]
fn numbers_beyond_f64() {
    let f = |n: &str| {
        serde_json::from_str::<Value>(&format!(r#"{{"id":1,"trigger":{{"component":"TRIGGER","type":"t","value":{{}}}},"components":[{{"component":"ACTION","type":"x","value":{{"n":{n}}}}}]}}"#)).unwrap()
    };
    not_proven(&f("123456789012345678901"), &f("123456789012345678902"));
}
