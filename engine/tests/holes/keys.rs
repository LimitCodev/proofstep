//! No key of a rule is ignored.
use crate::common::*;
use crate::helpers::*;
use engine::verify::*;
use serde_json::{json, Value};

/// Walks every key of a rule, changes its value and expects anything but `Proven`.
#[test]
fn no_key_is_ignored() {
    fn walk(v: &Value, p: String, out: &mut Vec<String>) {
        match v {
            Value::Object(o) => {
                for (k, x) in o {
                    walk(x, format!("{p}/{k}"), out)
                }
            }
            Value::Array(a) => {
                for (i, x) in a.iter().enumerate() {
                    walk(x, format!("{p}/{i}"), out)
                }
            }
            _ => {}
        }
        out.push(p)
    }
    let mut wait = refetch();
    wait["value"] = json!({"delayMs": 5});
    let r = created(vec![
        field("status", "EQUALS", "NAME", "Open"),
        cmp("{{issue.a}}", "EQUALS", "u"),
        edit(&[("priority", "NAME", "High")], false),
        wait,
        iff(vec![path(vec![jql("labels = q")], vec![webhook()]), path(vec![], vec![log("else")])]),
        branch("project = P", vec![field("issuetype", "ONE_OF", "ID", "[\"1\",\"2\"]"), copy_status()]),
    ]);
    proven(&r, &r);
    let mut keys = vec![];
    for top in ["trigger", "components"] {
        walk(&r[top], format!("/{top}"), &mut keys)
    }
    let mut left = vec![];
    for k in keys.iter().filter(|k| !k.ends_with("/id")) {
        let x = r.pointer(k).unwrap();
        let y = match x {
            Value::String(s) => json!(format!("{s}X")),
            Value::Bool(b) => json!(!b),
            Value::Number(_) => json!(987),
            Value::Null => json!("new"),
            Value::Object(o) => {
                let mut o = o.clone();
                o.insert("unknownKey".into(), json!(1));
                Value::Object(o)
            }
            Value::Array(a) => {
                let mut a = a.clone();
                a.push(json!("new"));
                json!(a)
            }
        };
        let mut q = r.clone();
        *q.pointer_mut(k).unwrap() = y;
        if verify(&r, &q, false).proven() {
            left.push(k)
        }
    }
    assert!(left.is_empty(), "still ignored: {left:#?}");
}
