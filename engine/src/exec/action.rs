//! exec/action.rs - what each type of action does and costs.
use super::context::Cx;
use super::prog::Role;
use super::stop::Res;
use super::template::template;
use super::tpl::Tpl;
use crate::ir::{canon, Node, T_EDIT, T_LOG, T_REFETCH, T_TRANS};
use serde_json::Value;

/// Exempt from billing per Atlassian's page; Rovo/agents spend credits instead of steps.
pub fn action_steps(ty: &str) -> u32 {
    match ty {
        T_LOG | "jira.create.variable" | "jira.create.mapping-variable" | T_REFETCH | "jira.lookup.issues" => 0,
        t if t.starts_with("rovo.") => 0,
        _ => 1,
    }
}

pub(super) fn role_of(ty: &str) -> Role {
    match ty {
        T_LOG => Role::Log,
        T_REFETCH => Role::Refetch,
        _ if action_steps(ty) == 0 && !ty.starts_with("rovo.") => Role::Context,
        _ => Role::Act,
    }
}

/// Readable text of an action. May lose detail: the exact text decides, this one is shown.
pub(super) fn readable(n: &Node) -> String {
    let v = n.value();
    let q = |x: &Value| x.as_str().map_or_else(|| canon(x), |s| format!("{s:?}"));
    match n.ty() {
        "jira.issue.comment" if v["comment"].is_string() => {
            format!("Add comment {}", q(&v["comment"]))
        }
        T_TRANS => format!("Transition to {}", v["destinationStatus"]["value"].as_str().unwrap_or("another status")),
        T_LOG => format!("Log {}", q(v)),
        T_REFETCH => "Re-fetch work item data".into(),
        "jira.create.variable" => format!("Set variable {} to {}", v["name"]["value"].as_str().unwrap_or("?"), q(&v["query"]["value"])),
        "jira.issue.outgoing.webhook" => format!("Send web request to {}", v["url"].as_str().unwrap_or("a URL")),
        "jira.issue.assign" => "Assign work item".into(),
        "jira.issue.create" => "Create work item".into(),
        "jira.issue.outgoing.email" => "Send email".into(),
        t => format!("Run {t}"),
    }
}
/// Actions whose JSON says all they do. Any other one (clone, web request, e-mail, apps) may read the item by itself,
/// and so does `{"type": "COPY", "value": "trigger"}`.
pub(super) fn reads(n: &Node, text: &str, cx: &Cx) -> Res<Tpl> {
    const SELF_CONTAINED: [&str; 5] = ["jira.issue.comment", "jira.create.variable", T_EDIT, T_TRANS, T_LOG];
    fn copies(v: &Value) -> bool {
        const PLAIN: [&str; 7] = ["ID", "NAME", "FREE", "SMART", "SET", "ADD", "REMOVE"];
        match v {
            Value::Object(o) => o.get("type").and_then(Value::as_str).is_some_and(|t| !PLAIN.contains(&t)) || o.values().any(copies),
            Value::Array(a) => a.iter().any(copies),
            _ => false,
        }
    }
    Ok(match template(text, cx, n)? {
        Tpl::None | Tpl::Fixed if n.ty() != T_REFETCH && (copies(n.value()) || !SELF_CONTAINED.contains(&n.ty())) => Tpl::Mutable,
        t => t,
    })
}
