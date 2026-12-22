//! Small rules and checks shared by these tests.
use crate::common::*;
use engine::verify::verify;
use serde_json::Value;

pub fn ok(a: &Value, b: &Value) -> bool {
    verify(a, b, false).proven()
}

pub fn edit_at(r: &Value, ptr: &str, v: Value) -> Value {
    let mut r = r.clone();
    let (parent, key) = ptr.rsplit_once('/').unwrap();
    r.pointer_mut(parent).unwrap()[key] = v;
    r
}

/// The rule equals itself and stops being equal when the value at `ptr` changes.
#[track_caller]
pub fn differs(r: &Value, ptr: &str, v: Value) {
    assert!(ok(r, r), "not even equal to itself");
    assert!(!ok(r, &edit_at(r, ptr, v)), "change at {ptr} was ignored");
}

pub fn sample() -> Value {
    created(vec![
        field("priority", "EQUALS", "NAME", "High"),
        iff(vec![path(vec![jql("labels = a")], vec![edit(&[("duedate", "ID", "2")], false)])]),
        branch("project = P", vec![comment("x")]),
    ])
}
