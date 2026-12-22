//! exec/residue.rs - settings of a component that the checker does not understand.
use super::action::role_of;
use super::context::Base;
use super::prog::Role;
use crate::ir::{canon, Kind, Node, T_CMP, T_ISSUE, T_REFETCH};
use serde_json::Value;

pub(super) fn others(v: &Value, known: &[&str]) -> bool {
    v.as_object().is_some_and(|o| o.iter().any(|(k, x)| !x.is_null() && !known.contains(&k.as_str())))
}
/// Uninterpreted content of a node: unknown keys, an unusual schema version, values the model does not use.
pub fn residue(n: &Node, base: &Base) -> Vec<(String, String)> {
    let v = n.value();
    let mut out: Vec<_> = n.extra().into_iter().filter(|(k, _)| k != "schemaVersion" && k != "connectionId").collect();
    let free = n.kind == Kind::Action && (n.ty() == T_REFETCH || role_of(n.ty()) == Role::Context);
    if n.kind == Kind::Trigger
        || n.kind == Kind::Branch
        || (n.kind == Kind::Action && !free)
        || base.odd(format!("version {}", n.ty()), n.field("schemaVersion"))
    {
        out.push(("schemaVersion".into(), canon(n.field("schemaVersion"))));
    }
    let mut add = |k: &str, x: &Value| out.push((k.to_string(), canon(x)));
    match (n.kind, n.ty()) {
        (Kind::Condition, T_ISSUE) => {
            let cv = &v["compareValue"];
            let c = v["comparison"].as_str().unwrap_or("");
            if others(v, &["selectedField", "selectedFieldType", "comparison", "compareValue"])
                || others(&v["selectedField"], &["type", "value"])
                || others(cv, &["type", "value", "modifier", "source", "multiValue"])
            {
                add("value", v)
            }
            if base.odd(format!("field {}", canon(&v["selectedField"])), &v["selectedFieldType"]) {
                add("selectedFieldType", &v["selectedFieldType"])
            }
            if cv.is_object() && cv["multiValue"].as_bool().unwrap_or(false) != matches!(c, "ONE_OF" | "CONTAINS_ANY") {
                add("multiValue", &cv["multiValue"])
            }
            if matches!(c, "EMPTY" | "NOT_EMPTY") && !cv.is_null() {
                add("compareValue", cv)
            }
        }
        (Kind::Condition, T_CMP) if others(v, &["first", "second", "operator"]) => add("value", v),
        (Kind::IfElse, _) if !v.is_null() && *v != serde_json::json!({}) => add("value", v),
        (Kind::IfBlock, _) if others(v, &["conditionMatchType"]) || !(v.is_null() || v.is_object()) => add("value", v),
        (Kind::Action, T_REFETCH) if !v.is_null() && (others(v, &[]) || !v.is_object()) => add("value", v),
        _ => {}
    }
    // the connection of a container or of a free action is not part of any effect text
    if (free || matches!(n.kind, Kind::IfElse | Kind::IfBlock)) && !n.field("connectionId").is_null() {
        out.push(("connectionId".into(), canon(n.field("connectionId"))))
    }
    out
}
pub(super) fn residue_text(n: &Node, base: &Base) -> Option<String> {
    let r = residue(n, base);
    (!r.is_empty()).then(|| r.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(","))
}
pub(super) fn via(n: &Node) -> String {
    let c = n.field("connectionId");
    if c.is_null() {
        String::new()
    } else {
        format!(" via connection {}", canon(c))
    }
}
