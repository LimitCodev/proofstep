//! verify/renamed.rs - the same rule with the names the other version uses.
use serde_json::Value;

/// `b` with the names of `a` in the edits and field conditions that differ only in how they name a field or a value:
/// `priority 1` and `priority High` may be the same. None when there is nothing to rename.
pub(super) fn renamed_like(a: &Value, b: &Value) -> Option<Value> {
    fn named<'a>(v: &'a mut Value, out: &mut Vec<&'a mut Value>) {
        if v.get("selectedField").is_some() {
            return out.push(v);
        }
        match v {
            Value::Object(o) => {
                for (k, x) in o.iter_mut() {
                    match k.as_str() {
                        "operations" if x.is_array() => out.extend(x.as_array_mut().into_iter().flatten()),
                        "destinationStatus" if x.is_object() => out.push(x),
                        _ => named(x, out),
                    }
                }
            }
            Value::Array(l) => l.iter_mut().for_each(|x| named(x, out)),
            _ => {}
        }
    }
    let alike = |p: &Value, q: &Value| {
        p == q || matches!((p["type"].as_str(), q["type"].as_str()), (Some("ID"), Some("NAME")) | (Some("NAME"), Some("ID")))
    };
    let maybe_same = |p: &Value, q: &Value| {
        let keys = [["field", "value"], ["selectedField", "compareValue"]].into_iter().find(|k| p[k[0]].is_object() && q[k[0]].is_object());
        let Some(keys) = keys else { return p.get("field").is_none() && q.get("field").is_none() && alike(p, q) };
        let rest = |v: &Value| {
            let mut v = v.clone();
            keys.iter().for_each(|k| v[k] = Value::Null);
            v
        };
        keys.iter().all(|k| alike(&p[k], &q[k])) && rest(p) == rest(q)
    };
    let (mut a, mut b) = (a.clone(), b.clone());
    let (mut x, mut y) = (vec![], vec![]);
    named(&mut a, &mut x);
    named(&mut b, &mut y);
    // first what only `a` says, each used once; then what both say
    let (shared, mut own): (Vec<Value>, Vec<Value>) = x.iter().map(|e| (**e).clone()).partition(|e| y.iter().any(|f| **f == *e));
    let mut names: Vec<(Value, Value)> = vec![];
    for e in y.into_iter().filter(|e| !x.contains(e)) {
        if !names.iter().any(|(old, _)| old == e) {
            let new = match own.iter().position(|f| maybe_same(f, e)) {
                Some(i) => {
                    let new = own[i].clone();
                    own.retain(|f| *f != new);
                    new
                }
                None => match shared.iter().find(|f| maybe_same(f, e)) {
                    Some(f) => f.clone(),
                    None => continue,
                },
            };
            names.push((e.clone(), new));
        }
        if let Some((_, new)) = names.iter().find(|(old, _)| old == e) {
            *e = new.clone()
        }
    }
    (!names.is_empty()).then_some(b)
}
