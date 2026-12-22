//! api/warnings.rs - what the person should know before importing a rule.
use crate::ir::{Kind, Node, Rule, T_CMP, T_EDIT, T_ISSUE, T_JQL, T_TRANS};
use serde_json::{json, Value};

/// Component types whose role we know. Anything else is compared as a black box.
pub(super) fn known(n: &Node) -> bool {
    const PREFIX: [&str; 7] = ["jira.", "codebarrel.", "slack.", "msteams.", "rovo.", "confluence.", "outgoing."];
    match n.kind {
        Kind::Condition => [T_JQL, T_ISSUE, T_CMP].contains(&n.ty()),
        Kind::Action => PREFIX.iter().any(|p| n.ty().starts_with(p)),
        Kind::Opaque => false,
        _ => true,
    }
}
pub(super) fn opaque(l: &Value) -> Value {
    let mut out = vec![];
    if let Ok(r) = Rule::parse(l) {
        r.walk(&mut |n| {
            if !known(n) {
                out.push(json!({"id": n.label(), "type": n.ty()}))
            }
        })
    }
    json!(out)
}
pub(super) fn warnings(l: &Value, quiet: bool) -> Value {
    let Ok(r) = Rule::parse(l) else {
        return json!([]);
    };
    let mut w = vec![];
    let (mut conn, mut edits, mut odd) = (false, false, false);
    r.walk(&mut |n| {
        conn |= !n.field("connectionId").is_null();
        edits |= n.kind == Kind::Action && [T_EDIT, T_TRANS, "jira.issue.create", "jira.issue.assign"].contains(&n.ty());
        odd |= !known(n);
    });
    if r.trigger.ty() == "jira.incoming.webhook" {
        w.push("INCOMING_WEBHOOK")
    }
    if conn {
        w.push("HAS_CONNECTION")
    }
    if edits && !quiet {
        w.push("TRIGGERS_OTHER_RULES")
    }
    if odd {
        w.push("OPAQUE_COMPONENT")
    }
    json!(w)
}
