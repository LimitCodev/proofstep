//! api/analyze.rs - looks for a shorter version of one rule.
use super::cost::cost;
use super::warnings::{opaque, warnings};
use crate::rewrite::{optimize_in, Profile, Report};
use crate::verify::Verdict;
use serde_json::{json, Map, Value};

/// `RuleResult` of contracts.ts without `ref`.
pub(super) fn analyze(l: &Value, quiet: bool, budget: u64) -> Result<Value, &'static str> {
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
