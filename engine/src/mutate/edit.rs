//! mutate/edit.rs - small changes to one condition.
use crate::ir::{Node, T_CMP, T_ISSUE, T_JQL};
use serde_json::json;

pub(super) fn flip(n: &mut Node) -> bool {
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
pub(super) fn relit(n: &mut Node) -> bool {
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
