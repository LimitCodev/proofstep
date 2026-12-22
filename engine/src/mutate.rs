//! Broken rewrites on purpose. Used to measure whether the validator notices.
use crate::ir::*;
use crate::rewrite::sequences;
use serde_json::{json, Value};

pub struct Mutant {
    pub op: &'static str,
    pub site: String,
    pub rule: Value,
}

fn seq_mut<'a>(r: &'a mut Rule, p: &[usize]) -> &'a mut Vec<Node> {
    let mut s = &mut r.components;
    for i in p {
        s = &mut s[*i].children;
    }
    s
}
fn flip(n: &mut Node) -> bool {
    let mut v = n.value().clone();
    match n.ty() {
        T_ISSUE => {
            let t = match v["comparison"].as_str() {
                Some("EQUALS") => "NOT_EQUAL",
                Some("NOT_EQUAL") => "EQUALS",
                Some("EMPTY") => "NOT_EMPTY",
                Some("NOT_EMPTY") => "EMPTY",
                Some("CONTAINS") => "NOT_CONTAIN",
                Some("NOT_CONTAIN") => "CONTAINS",
                _ => return false,
            };
            v["comparison"] = json!(t)
        }
        T_CMP => {
            let t = match v["operator"].as_str() {
                Some("EQUALS") => "NOT_EQUALS",
                Some("NOT_EQUALS") => "EQUALS",
                Some("GREATER_THAN") => "LESS_THAN",
                Some("LESS_THAN") => "GREATER_THAN",
                _ => return false,
            };
            v["operator"] = json!(t)
        }
        T_JQL => {
            let Some(s) = v.as_str() else { return false };
            v = json!(format!("NOT ({s})"))
        }
        _ => return false,
    }
    n.set_value(v);
    true
}
fn relit(n: &mut Node) -> bool {
    let mut v = n.value().clone();
    match n.ty() {
        T_ISSUE => {
            if !v["compareValue"]["value"].is_string() || v["comparison"] == "ONE_OF" || v["comparison"] == "NOT_EMPTY" {
                return false;
            }
            v["compareValue"]["value"] = json!("999999")
        }
        T_CMP => {
            if !v["second"].is_string() {
                return false;
            }
            v["second"] = json!("mutated-literal")
        }
        _ => return false,
    }
    n.set_value(v);
    true
}

pub fn mutants(v: &Value) -> Vec<Mutant> {
    let Ok(r) = Rule::parse(v) else { return vec![] };
    let mut out = vec![];
    let mut add = |op, site: String, q: Rule| {
        let j = q.print();
        if j != *v {
            out.push(Mutant { op, site, rule: j })
        }
    };
    for p in sequences(&r) {
        let n = {
            let mut q = r.clone();
            seq_mut(&mut q, &p).len()
        };
        for i in 0..n {
            let s = |x: &str| format!("{p:?}[{i}]{x}");
            let mut q = r.clone();
            let node = seq_mut(&mut q, &p)[i].clone();
            let paid = node.kind == Kind::Action && crate::exec::action_steps(node.ty()) > 0;
            match node.kind {
                Kind::Condition => {
                    if n > 1 {
                        let mut q = r.clone();
                        seq_mut(&mut q, &p).remove(i);
                        add("drop-condition", s(""), q)
                    }
                    let mut q = r.clone();
                    if flip(&mut seq_mut(&mut q, &p)[i]) {
                        add("flip-comparator", s(""), q)
                    }
                    let mut q = r.clone();
                    if relit(&mut seq_mut(&mut q, &p)[i]) {
                        add("change-literal", s(""), q)
                    }
                }
                Kind::Action if paid && n > 1 => {
                    let mut q = r.clone();
                    seq_mut(&mut q, &p).remove(i);
                    add("drop-action", s(""), q)
                }
                Kind::IfElse => {
                    #[allow(clippy::needless_range_loop)] // `b` also addresses the clone being edited
                    for b in 0..node.children.len() {
                        for c in 0..node.children[b].conditions.len() {
                            let mut q = r.clone();
                            seq_mut(&mut q, &p)[i].children[b].conditions.remove(c);
                            add("drop-path-condition", s(&format!(".{b}.{c}")), q);
                            let mut q = r.clone();
                            if flip(&mut seq_mut(&mut q, &p)[i].children[b].conditions[c]) {
                                add("flip-path-comparator", s(&format!(".{b}.{c}")), q)
                            }
                        }
                        if b > 0 {
                            let mut q = r.clone();
                            seq_mut(&mut q, &p)[i].children.swap(b - 1, b);
                            add("swap-paths", s(&format!(".{b}")), q)
                        }
                        if node.children[b].conditions.len() > 1 {
                            let mut q = r.clone();
                            seq_mut(&mut q, &p)[i].children[b].set_value(json!({"conditionMatchType": "ANY"}));
                            add("all-to-any", s(&format!(".{b}")), q)
                        }
                    }
                }
                Kind::Branch if node.value()["relatedType"] == "jql" => {
                    let mut q = r.clone();
                    let b = &mut seq_mut(&mut q, &p)[i];
                    let mut v = b.value().clone();
                    v["jql"] = json!(format!("({}) AND (status = 99999)", v["jql"].as_str().unwrap_or("")));
                    b.set_value(v);
                    add("narrow-branch-jql", s(""), q)
                }
                _ => {}
            }
            if i > 0 {
                let mut q = r.clone();
                let sm = seq_mut(&mut q, &p);
                let (a, b) = (sm[i - 1].clone(), sm[i].clone());
                let act = |x: &Node| matches!(x.kind, Kind::Action | Kind::Branch);
                let op = if act(&a) && b.kind == Kind::Condition {
                    "condition-before-action"
                } else if a.kind == Kind::Condition && act(&b) {
                    "action-before-condition"
                } else if act(&a) && act(&b) {
                    "swap-actions"
                } else {
                    continue;
                };
                sm.swap(i - 1, i);
                add(op, s(""), q);
            }
        }
    }
    // lift a condition that is NOT the first component into the trigger
    if let Some(i) = r.components.iter().position(|c| c.kind == Kind::Condition) {
        if i > 0 {
            let mut q = r.clone();
            let c = q.components.remove(i);
            q.trigger.conditions.push(c);
            add("lift-late-condition", format!("[{i}]"), q);
        }
    }
    out
}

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
