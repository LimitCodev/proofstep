//! exec/compile_action.rs - an action as a step.
use super::action::{action_steps, readable, reads, role_of};
use super::context::Cx;
use super::hash::digest;
use super::names::{field_ref, ns_of, simple_literal};
use super::prog::{Eff, Role, Write, X};
use super::residue::{others, residue_text, via};
use super::stop::Res;
use crate::ir::{canon, Node, T_EDIT, T_TRANS};
use serde_json::Value;

pub(super) fn compile_action(n: &Node, cx: &Cx) -> Res<X> {
    let ty = n.ty();
    let v = n.value();
    let steps = action_steps(ty);
    let role = role_of(ty);
    let text = canon(v);
    let tpl = reads(n, &text, cx)?;
    let tail = via(n);
    let rest = residue_text(n, cx.base);
    // free actions leave no trace of their own, so what we do not understand about them becomes a visible mark
    let mark = if matches!(role, Role::Context | Role::Refetch) && cx.strict {
        rest.as_ref().map(|r| digest(&format!("{ty} {text} {r}")))
    } else {
        None
    };
    let suffix = if cx.strict { format!("{tail}{}", rest.map(|r| format!(" [{r}]")).unwrap_or_default()) } else { tail };
    let mut writes = vec![];
    let mut eff: Vec<(String, String)> = vec![];
    let mut event = false;
    if ty == T_EDIT || ty == T_TRANS {
        let ops = v["operations"].as_array().cloned().unwrap_or_default();
        // everything of the edit except its operations is part of each effect
        let mut o = v.as_object().cloned().unwrap_or_default();
        o.shift_remove("operations");
        let options = canon(&Value::Object(o));
        for o in &ops {
            let f = field_ref(&o["field"]).unwrap_or_else(|| canon(&o["field"]));
            let lit = simple_literal(&o["value"]).filter(|_| o["type"] == "SET");
            let known = !others(o, &["field", "fieldType", "fieldId", "type", "value"]);
            writes.push(match lit {
                Some((ns, l)) if known => Write::Lit(format!("{f}/{}", ns_of(ns, l)), l.to_string()),
                _ => Write::Unknown(f.clone()),
            });
            if ty == T_EDIT {
                let name = f.trim_start_matches("NAME:");
                let nice = match lit {
                    Some((_, l)) => format!("Set {name} to {l}"),
                    None => format!("Edit {name}: {} {}", o["type"].as_str().unwrap_or("?"), canon(&o["value"])),
                };
                eff.push((format!("edit {} with {options}", canon(o)), nice));
            }
        }
        if ty == T_TRANS {
            writes.push(match simple_literal(&v["destinationStatus"]) {
                Some((ns, l)) => Write::Lit(format!("status/{}", ns_of(ns, l)), l.to_string()),
                None => Write::Unknown("status".into()),
            });
            eff.push((format!("transition {text}"), readable(n)));
        } else {
            if ops.is_empty() || !v["advancedFields"].is_null() {
                eff.push((format!("edit* {options}"), "Edit work item with advanced fields".into()));
            }
            event = cx.events || v["sendNotifications"] != Value::Bool(false);
        }
        if !v["advancedFields"].is_null() {
            writes.push(Write::All)
        }
    } else {
        eff.push((format!("{ty} {text}"), readable(n)));
    }
    let var = match ty {
        "jira.lookup.issues" => "lookupIssues".to_string(),
        _ => v["name"]["value"].as_str().or(v["name"].as_str()).unwrap_or("").trim().to_string(),
    };
    let eff = eff
        .into_iter()
        .map(|(raw, nice)| {
            let raw = raw + &suffix;
            Eff { h: digest(&raw), raw, nice, var: var.clone() }
        })
        .collect();
    Ok(X::Act { role, steps, acts: role == Role::Act, eff, tpl, writes, event, mark })
}
