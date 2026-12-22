//! rewrite/text.rs - conditions written as JQL.
use crate::ir::{canon, Node, T_ISSUE, T_JQL};
use crate::jql;
use serde_json::{json, Value};

pub(super) fn text(n: &Node) -> String {
    canon(n.value())
}
pub(super) fn is_jql(n: &Node) -> bool {
    n.ty() == T_JQL && n.value().is_string()
}

/// issue-fields condition -> equivalent JQL, only for fields that can never be empty (or positive tests).
pub(super) fn to_jql(n: &Node) -> Option<String> {
    if is_jql(n) {
        let s = n.value().as_str()?;
        return jql::composable(s).then(|| s.to_string());
    }
    if n.ty() != T_ISSUE {
        return None;
    }
    let v = n.value();
    let f = v["selectedField"]["value"].as_str()?;
    let c = v["compareValue"].as_object()?;
    if v["selectedField"]["type"] != "ID" || !matches!(f, "issuetype" | "status" | "project" | "priority") {
        return None;
    }
    if c.get("type")? != "ID" || !c.get("modifier").unwrap_or(&Value::Null).is_null() || !c.get("source").unwrap_or(&Value::Null).is_null()
    {
        return None;
    }
    let val = c.get("value")?.as_str()?;
    let num = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    match v["comparison"].as_str()? {
        "EQUALS" if num(val) => Some(format!("{f} = {val}")),
        "NOT_EQUAL" if num(val) && f != "priority" => Some(format!("{f} != {val}")), // `!=` drops empty priorities
        "ONE_OF" => {
            let l: Vec<String> = serde_json::from_str(val).ok()?;
            if l.is_empty() || !l.iter().all(|x| num(x)) {
                return None;
            }
            Some(format!("{f} in ({})", l.join(", ")))
        }
        _ => None,
    }
}
pub(super) fn jql_node(from: &Node, s: String) -> Node {
    let mut n = from.clone();
    if from.ty() == T_JQL {
        n.set_value(json!(s));
        return n;
    }
    n.set("type", json!(T_JQL));
    n.set("schemaVersion", json!(1));
    n.set_value(json!(s));
    n
}

/// The condition as JQL that can be joined to another one.
pub(super) fn plain_jql(c: &Node, ext: bool) -> Option<String> {
    if ext {
        to_jql(c)
    } else if is_jql(c) {
        c.value().as_str().filter(|s| jql::composable(s)).map(String::from)
    } else {
        None
    }
}
