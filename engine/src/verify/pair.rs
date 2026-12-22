//! verify/pair.rs - compares two versions of a rule.
use super::check::{check, CLASH};
use super::limits::{leaves, FUEL};
use super::renamed::renamed_like;
use super::scope::{odd_one, scope_change};
use super::verdict::{unknown, Verdict};
use crate::exec::{compile_with, Base, Ctx, Cx, Prog, Reason, Stop};
use crate::ir::{canon, Node, Rule};
use serde_json::Value;

/// Compares two exported rules (raw JSON, re-parsed here so that printing bugs are caught too).
pub fn verify(a: &Value, b: &Value, ctx: impl Into<Ctx>) -> Verdict {
    verify_within(a, b, ctx.into(), FUEL)
}

/// Same with a budget in cases.
pub fn verify_within(a: &Value, b: &Value, ctx: Ctx, budget: u64) -> Verdict {
    let fuel = leaves().saturating_add(budget);
    let (ra, rb) = match (Rule::parse(a), Rule::parse(b)) {
        (Ok(x), Ok(y)) => (x, y),
        (Err(e), _) | (_, Err(e)) => return unknown(Reason::UnsupportedComponent, "", e),
    };
    if let Some(k) = scope_change(&ra, &rb) {
        return unknown(Reason::ScopeChanged, "", format!("the rules do not share the same {k}"));
    }
    let base = Base::of(&[&ra, &rb]);
    let build = |strict, erase| -> Result<(Prog, Prog), Stop> {
        let cx = Cx { link: ctx.link, strict, erase, events: !ctx.quiet_site, base: &base };
        Ok((compile_with(&ra, &cx)?, compile_with(&rb, &cx)?))
    };
    let run = |strict, erase| match build(strict, erase) {
        Err(e) => e.into(),
        Ok((x, y)) if x.trigger != y.trigger => {
            unknown(Reason::TriggerChanged, rb.trigger.label(), "the trigger listens to something else")
        }
        Ok((x, y)) if x.unseen != y.unseen => {
            let id = rb.trigger.conditions.first().or(ra.trigger.conditions.first()).map(Node::label).unwrap_or_default();
            unknown(Reason::UnsupportedValue, id, "we don't know how this condition behaves inside this trigger")
        }
        Ok((x, y)) => check(&x, &y, ctx.link, fuel, strict),
    };
    // 1. everything we do not interpret counts as a difference
    let strict = run(true, false);
    if matches!(&strict, Verdict::Proven { .. } | Verdict::Unknown { reason: Reason::TriggerChanged | Reason::OutOfBudget, .. }) {
        return strict;
    }
    // 2. without it: equal now means that only the part we do not interpret differs
    let lax = run(false, false);
    if lax.proven() {
        let (id, key) = odd_one(&ra, &rb, &base).unwrap_or_default();
        return unknown(Reason::UnsupportedValue, id, format!("we don't know what `{key}` changes"));
    }
    // 3. {{now}} in components with other ids is another instant, not another behaviour
    let volatile = [&ra, &rb].iter().any(|r| {
        let mut v = false;
        r.walk(&mut |n| {
            let t = canon(n.value()).to_lowercase();
            v |= t.contains("{{") && ["now", "random", "uuid"].iter().any(|w| t.contains(w))
        });
        v
    });
    let lax = if volatile && !matches!(lax, Verdict::Unknown { .. }) { run(false, true) } else { lax };
    if lax.proven() {
        return unknown(
            Reason::TimeDependent,
            "",
            "both versions read the current time, a random number or a new id, and may read different values",
        );
    }
    // 4. a counterexample must not depend on two names being different things
    if let Verdict::Refuted { .. } = lax {
        let renamed = renamed_like(a, b).map(|b| (a.clone(), b)).or_else(|| Some((renamed_like(b, a)?, b.clone())));
        if let Some((a, b)) = renamed {
            return match verify_within(&a, &b, ctx, fuel.saturating_sub(leaves())) {
                Verdict::Proven { .. } => unknown(Reason::UnsupportedValue, "", CLASH),
                v => v,
            };
        }
    }
    lax
}
