//! api/cost.rs - the steps of a rule, component by component.
use super::warnings::known;
use crate::exec::{action_steps, Reason, Stop, PRICING_MODEL};
use crate::ir::{Kind, Node, Rule};
use crate::verify::{cost_within, PathCost};
use serde_json::{json, Value};

/// `Cost` of contracts.ts.
pub(super) fn cost(l: &Value, budget: u64) -> Result<Value, Stop> {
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
pub(super) fn part(n: &Node, steps: u32, per_item: bool, note: Option<&str>) -> Value {
    let mut v = json!({"id": n.label(), "type": n.ty(), "steps": steps, "perItem": per_item});
    if let Some(t) = note {
        v["note"] = json!(t)
    }
    v
}
pub(super) fn components(l: &[Node], per_item: bool, out: &mut Vec<Value>, at_least: &mut bool) {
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
