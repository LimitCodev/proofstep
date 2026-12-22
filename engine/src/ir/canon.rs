//! ir/canon.rs - one text for equal JSON, whatever the order of its keys.
use serde_json::Value;

/// Canonical text for a JSON value (keys sorted), used for uninterpreted equality.
pub fn canon(v: &Value) -> String {
    match v {
        Value::Object(o) => {
            let mut k: Vec<_> = o.keys().collect();
            k.sort();
            format!("{{{}}}", k.iter().map(|x| format!("{}:{}", Value::String((*x).clone()), canon(&o[*x]))).collect::<Vec<_>>().join(","))
        }
        Value::Array(a) => format!("[{}]", a.iter().map(canon).collect::<Vec<_>>().join(",")),
        _ => v.to_string(),
    }
}
