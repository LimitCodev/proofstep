//! exec/names.rs - fields and values written by id or by name.
use super::residue::others;
use crate::jql;
use serde_json::Value;

/// Namespaces in which a literal for a field can be written. Two literals are known to be different values only
/// inside one namespace: exports do contain `"type":"ID","value":"Epic"`, which may be the same type as id 10000.
pub(super) const NS: [&str; 4] = ["NAME", "ID", "NAME#", "ID#"];
pub(super) fn ns_of(declared: &str, lit: &str) -> &'static str {
    let num = !lit.is_empty() && lit.bytes().all(|c| c.is_ascii_digit());
    if cfg!(feature = "bug_one_namespace") {
        return if declared == "ID" { "ID" } else { "NAME" };
    }
    match (declared == "ID", num) {
        (true, true) => "ID#",
        (true, false) => "ID",
        (false, true) => "NAME#",
        _ => "NAME",
    }
}
pub(super) fn field_ref(v: &Value) -> Option<String> {
    if others(v, &["type", "value"]) {
        return None;
    }
    let o = v.as_object()?;
    let t = o.get("type")?.as_str()?;
    let f = o.get("value")?.as_str()?;
    Some(if t == "ID" { f.to_string() } else { format!("{}:{}", t, f) })
}

/// Fields that hold one value, so that two different values exclude each other. `components` or `labels` do not.
pub(super) fn single_valued(field: &str, declared: &Value) -> bool {
    const SYS: [&str; 12] = [
        "issuetype",
        "status",
        "project",
        "statuscategory",
        "priority",
        "resolution",
        "assignee",
        "reporter",
        "creator",
        "duedate",
        "summary",
        "security",
    ];
    const CUSTOM: [&str; 9] =
        [":select", ":radiobuttons", ":float", ":textfield", ":datepicker", ":datetime", ":userpicker", ":url", ":vp-origin"];
    let t = declared.as_str().unwrap_or("");
    SYS.contains(&field) || CUSTOM.iter().any(|c| t.ends_with(c))
}

/// Texts that Jira might or might not treat as the same value.
pub(super) fn ambiguous(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
        || a.trim() == b.trim()
        || matches!((a.trim().parse::<f64>(), b.trim().parse::<f64>()), (Ok(x), Ok(y)) if x == y)
}

/// `{"type": "SET", "value": {"type": "NAME", "value": "High"}}` -> `High`
pub(super) fn simple_literal(v: &Value) -> Option<(&str, &str)> {
    if others(v, &["type", "value"]) {
        return None;
    }
    match (v["type"].as_str(), v["value"].as_str()) {
        (Some(ns @ ("ID" | "NAME")), Some(l)) if !l.contains("{{") && !jql::no_value("resolution", l) => Some((ns, l)),
        _ => None,
    }
}
