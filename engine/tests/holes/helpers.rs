//! Small rules and checks shared by these tests.
use crate::common::*;
use engine::verify::*;
use serde_json::{json, Value};

#[track_caller]
pub fn not_proven(a: &Value, b: &Value) {
    let r = verify(a, b, false);
    assert!(!r.proven(), "{r:?}")
}

#[track_caller]
pub fn proven(a: &Value, b: &Value) {
    let r = verify(a, b, false);
    assert!(r.proven(), "{r:?}")
}

/// `conds` + a comment, against the same rule without the second condition.
pub fn drop_second(c: Value, d: Value) -> (Value, Value) {
    let m = comment("x");
    let a = created(vec![c.clone(), d, m.clone()]);
    let b = with(&a, vec![c, m]);
    (a, b)
}

pub fn copy_status() -> Value {
    act(
        "jira.issue.transition",
        json!({"operations": [], "advancedFields": null, "destinationStatus": {"type": "COPY", "value": "trigger"}}),
    )
}

pub fn related(kind: &str, k: Vec<Value>) -> Value {
    let mut b = branch("", k);
    b["value"]["relatedType"] = json!(kind);
    b
}

pub fn set(v: &Value, ptr: &str, x: Value) -> Value {
    let mut v = v.clone();
    let (p, k) = ptr.rsplit_once('/').unwrap();
    v.pointer_mut(p).unwrap()[k] = x;
    v
}
