//! Small rules and checks shared by these tests.
use engine::{exec::Reason, verify::*};
use serde_json::{json, Value};

pub fn reason(a: &Value, b: &Value) -> Reason {
    match verify(a, b, false) {
        Verdict::Unknown { reason, .. } => reason,
        x => panic!("{x:?}"),
    }
}

pub fn renamed(v: &Value) -> Value {
    // what an import does: same rule, new component ids
    match v {
        Value::Object(o) => o
            .iter()
            .map(|(k, x)| (k.clone(), if k == "id" && x.is_string() { json!(format!("n{}", x.as_str().unwrap())) } else { renamed(x) }))
            .collect(),
        Value::Array(a) => a.iter().map(renamed).collect(),
        _ => v.clone(),
    }
}
