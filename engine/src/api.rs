//! The contract with the app: `EngineIn` and `EngineOut` of contracts.ts. Safe and pure, so `cargo test` calls it directly.
use crate::exec::{action_steps, Ctx, Reason, Stop, PRICING_MODEL};
use crate::ir::*;
use crate::rewrite::{optimize_in, Profile, Report};
use crate::verify::{cost_within, verify_within, PathCost, Verdict, FUEL};
use serde_json::{json, Map, Value};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn dispatch(input: &[u8]) -> Vec<u8> {
    let out = match serde_json::from_slice::<Value>(input) {
        Ok(v) => handle(&v),
        Err(_) => Err("BAD_INPUT"),
    };
    match out {
        Ok(result) => json!({"ok": true, "version": VERSION, "result": result}),
        Err(error) => json!({"ok": false, "error": error}),
    }
    .to_string()
    .into_bytes()
}

fn handle(v: &Value) -> Result<Value, &'static str> {
    let budget = match &v["budget"] {
        Value::Null => FUEL,
        b => b.as_u64().ok_or("BAD_INPUT")?.min(10 * FUEL),
    };
    let quiet = match &v["quietSite"] {
        Value::Null => false,
        b => b.as_bool().ok_or("BAD_INPUT")?,
    };
    let rule = |k: &str| {
        if v[k].is_object() && Rule::parse(&v[k]).is_ok() {
            Ok(&v[k])
        } else {
            Err("NOT_A_RULE")
        }
    };
    match v["op"].as_str() {
        Some("version") => Ok(json!({"engine": VERSION, "pricingModel": PRICING_MODEL})),
        Some("verify") => Ok(json!(verify_within(rule("before")?, rule("after")?, Ctx { link: false, quiet_site: quiet }, budget))),
        Some("explain") => {
            let l = rule("logic")?;
            Ok(json!({"cost": cost(l, budget).map_err(|_| ()).ok(), "opaque": opaque(l)}))
        }
        Some("analyze") => analyze(rule("logic")?, quiet, budget),
        _ => Err("BAD_INPUT"),
    }
}

/// `RuleResult` of contracts.ts without `ref`.
fn analyze(l: &Value, quiet: bool, budget: u64) -> Result<Value, &'static str> {
    let mut out = Map::new();
    let before = cost(l, budget);
    let r: Report = optimize_in(l, Profile::Strict, quiet, budget).map_err(|_| "NOT_A_RULE")?;
    let mut set = |k: &str, v: Value| {
        out.insert(k.into(), v);
    };
    set("opaque", opaque(l));
    set("warnings", warnings(l, quiet));
    set("skipped", r.skipped.iter().map(|s| json!({"id": s.rewrite, "touches": s.touches, "why": s.reason})).collect());
    let before = match before {
        Ok(c) => c,
        Err(stop) => {
            set("outcome", json!("not_analyzed"));
            set("rewrites", json!([]));
            set("refused", json!([]));
            set("proof", json!(Verdict::from(stop)));
            return Ok(Value::Object(out));
        }
    };
    let refused: Vec<Value> = r.refused.iter().map(|x| json!({"id": x.rewrite, "touches": x.touches, "proof": x.proof})).collect();
    let optimized = !r.applied.is_empty();
    set(
        "outcome",
        json!(if optimized {
            "optimized"
        } else if refused.is_empty() {
            "already_minimal"
        } else {
            "kept"
        }),
    );
    set("after", if optimized { cost(&r.after, budget).unwrap_or_else(|_| before.clone()) } else { before.clone() });
    set("before", before);
    if optimized {
        set("logic", r.after.clone());
        set("proof", json!(r.end_to_end));
    } else if let Some(x) = r.refused.first() {
        set("proof", json!(x.proof));
    }
    set(
        "rewrites",
        r.applied
            .iter()
            .map(
                |a| json!({"id": a.rewrite, "removed": a.diff.removed, "added": a.diff.added, "changed": a.diff.changed, "saves": a.saves}),
            )
            .collect(),
    );
    set("refused", json!(refused));
    Ok(Value::Object(out))
}

/// `Cost` of contracts.ts.
fn cost(l: &Value, budget: u64) -> Result<Value, Stop> {
    let c = cost_within(l, false, budget)?;
    let rule = Rule::parse(l).map_err(|e| Stop::new(Reason::UnsupportedComponent, "", e))?;
    let mut parts = vec![];
    let mut at_least = false;
    parts.push(part(&rule.trigger, 1, false, None));
    for c in &rule.trigger.conditions {
        parts.push(part(c, 0, false, Some("inside the trigger: not billed")))
    }
    components(&rule.components, false, &mut parts, &mut at_least);
    let p = |x: PathCost| json!(x);
    Ok(
        json!({"pricingModel": PRICING_MODEL, "cheapest": p(c.cheapest), "dearest": p(c.dearest), "free": c.free, "byComponent": parts, "atLeast": at_least}),
    )
}
fn part(n: &Node, steps: u32, per_item: bool, note: Option<&str>) -> Value {
    let mut v = json!({"id": n.label(), "type": n.ty(), "steps": steps, "perItem": per_item});
    if let Some(t) = note {
        v["note"] = json!(t)
    }
    v
}
fn components(l: &[Node], per_item: bool, out: &mut Vec<Value>, at_least: &mut bool) {
    for n in l {
        match n.kind {
            Kind::Action => {
                let s = action_steps(n.ty());
                *at_least |= !known(n);
                out.push(part(
                    n,
                    s,
                    per_item,
                    if s > 0 {
                        None
                    } else if n.ty().starts_with("rovo.") {
                        Some("uses Rovo credits, not steps")
                    } else {
                        Some("not billed")
                    },
                ));
            }
            Kind::IfElse => {
                out.push(part(n, 1, per_item, None));
                for b in &n.children {
                    for c in &b.conditions {
                        out.push(part(c, 1, per_item, Some("only when this path is checked")))
                    }
                    components(&b.children, per_item, out, at_least);
                }
            }
            Kind::Branch => {
                out.push(part(n, 1, per_item, None));
                components(&n.children, true, out, at_least)
            }
            _ => out.push(part(n, 1, per_item, None)),
        }
    }
}
/// Component types whose role we know. Anything else is compared as a black box.
fn known(n: &Node) -> bool {
    const PREFIX: [&str; 7] = ["jira.", "codebarrel.", "slack.", "msteams.", "rovo.", "confluence.", "outgoing."];
    match n.kind {
        Kind::Condition => [T_JQL, T_ISSUE, T_CMP].contains(&n.ty()),
        Kind::Action => PREFIX.iter().any(|p| n.ty().starts_with(p)),
        Kind::Opaque => false,
        _ => true,
    }
}
fn opaque(l: &Value) -> Value {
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
fn warnings(l: &Value, quiet: bool) -> Value {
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
