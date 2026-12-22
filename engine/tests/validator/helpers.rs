//! Small rules and checks shared by these tests.
use engine::{exec::Reason, verify::*};
use serde_json::Value;

pub fn v(a: &Value, b: &Value) -> Verdict {
    let r = verify(a, b, false);
    if let Verdict::Unknown { reason: Reason::UnsupportedComponent, detail, .. } = &r {
        panic!("test is vacuous: {detail}")
    }
    r
}

#[track_caller]
pub fn refuted(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(matches!(r, Verdict::Refuted { .. }), "{r:?}")
}

#[track_caller]
pub fn unproven(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(matches!(&r, Verdict::Unknown { .. }), "{r:?}")
}

#[track_caller]
pub fn proven(a: &Value, b: &Value) {
    let r = v(a, b);
    assert!(r.proven(), "{r:?}")
}
