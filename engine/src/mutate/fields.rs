//! mutate/fields.rs - one change to each setting of a rule.
use super::mutants::Mutant;
use serde_json::{json, Value};

/// Differential test, key by key: every scalar changed, every key deleted, an unknown key added to every object.
/// `op` is the kind of change; `site` is `component type | path inside the component`.
pub fn fields(v: &Value) -> Vec<Mutant> {
    let mut out = vec![];
    let mut ptrs = vec![];
    fn go(v: &Value, ptr: String, ty: &str, inner: String, out: &mut Vec<(String, String)>) {
        let child = |k: &str| format!("{ptr}/{}", k.replace('~', "~0").replace('/', "~1"));
        match v {
            Value::Object(o) => {
                let node = o.get("component").is_some() && o.get("type").is_some_and(Value::is_string);
                let (ty, inner) = if node { (o["type"].as_str().unwrap_or(""), String::new()) } else { (ty, inner) };
                out.push((ptr.clone(), format!("{ty} | {inner}")));
                for (k, x) in o {
                    go(x, child(k), ty, format!("{inner}.{k}"), out)
                }
            }
            Value::Array(a) => {
                out.push((ptr.clone(), format!("{ty} | {inner}")));
                for (i, x) in a.iter().enumerate() {
                    go(x, child(&i.to_string()), ty, format!("{inner}[]"), out)
                }
            }
            _ => out.push((ptr, format!("{ty} | {inner}"))),
        }
    }
    go(&v["trigger"], "/trigger".into(), "", String::new(), &mut ptrs);
    go(&v["components"], "/components".into(), "", String::new(), &mut ptrs);
    for (p, site) in ptrs {
        let mut add = |op: &'static str, key: &str, f: &dyn Fn(&mut Value)| {
            let mut r = v.clone();
            f(r.pointer_mut(&p).unwrap());
            if r != *v {
                out.push(Mutant { op, site: format!("{site}{key}"), rule: r })
            }
        };
        match v.pointer(&p).unwrap() {
            Value::Object(o) => {
                add("add-key", "", &|x| x["zzUnknown"] = json!("zz"));
                let nothing = |x: &Value| x.is_null() || *x == json!([]) || *x == json!({}); // absent, null and empty are one thing
                for k in o.keys().filter(|k| !nothing(&o[*k])) {
                    add("delete-key", &format!(".{k}"), &|x| {
                        x.as_object_mut().unwrap().shift_remove(k);
                    });
                }
            }
            Value::Array(_) => add("push-item", "", &|x| x.as_array_mut().unwrap().push(json!("zz"))),
            Value::String(_) => add("change", "", &|x| *x = json!(format!("{}~", x.as_str().unwrap()))),
            Value::Number(_) => add("change", "", &|x| *x = json!(987654)),
            Value::Bool(b) => add("change", "", &|x| *x = json!(!b)),
            Value::Null => add("change", "", &|x| *x = json!("zz")),
        }
    }
    out
}
