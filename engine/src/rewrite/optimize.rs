//! rewrite/optimize.rs - tries every rewrite and keeps only what the checker proves.
use super::diff::diff;
use super::drop::drop_redundant;
use super::flatten::flatten;
use super::lift::lift;
use super::merge_edits::merge_edits;
use super::merge_jql::merge_jql;
use super::push::push_to_branch;
use super::push_trigger::push_to_trigger;
use super::report::{Applied, Diff, Profile, Refused, Report, Skipped, DROP};
use super::sites::{sequences, Cand};
use crate::exec;
use crate::ir::Rule;
use crate::verify::{leaves, verify, verify_within, Verdict, FUEL};
use serde_json::Value;

/// Every rewrite worth trying. The order matters: it decides which of two equal savings is kept.
pub(super) fn candidates(r: &Rule, pr: Profile, skipped: &mut Vec<Skipped>) -> Vec<Cand> {
    let (mut out, ext, seqs) = (vec![], pr == Profile::Extended, sequences(r));
    drop_redundant(r, &seqs, &mut out);
    flatten(r, &seqs, &mut out, skipped);
    merge_jql(r, &seqs, ext, &mut out, skipped);
    lift(r, ext, &mut out, skipped);
    push_to_branch(r, &seqs, ext, &mut out, skipped);
    push_to_trigger(r, ext, &mut out, skipped);
    merge_edits(r, &seqs, &mut out, skipped);
    out
}

/// Greedy fixpoint. Order matters: simplify, then merge, then hoist.
pub fn optimize(v: &Value, pr: Profile) -> Result<Report, String> {
    optimize_in(v, pr, false, FUEL)
}
/// `budget` = decision-tree leaves this rule may consume. Deterministic, so the same input gives the same output anywhere.
pub fn optimize_in(v: &Value, pr: Profile, quiet_site: bool, budget: u64) -> Result<Report, String> {
    let mut cur = Rule::parse(v)?;
    let blockers = cur.blockers();
    let original = cur.clone();
    let mut rep = Report { after: v.clone(), applied: vec![], refused: vec![], skipped: vec![], blockers, end_to_end: None };
    if !rep.blockers.is_empty() {
        return Ok(rep);
    }
    let ctx = exec::Ctx { link: pr == Profile::Extended, quiet_site };
    let end = leaves().saturating_add(budget);
    loop {
        rep.refused.clear();
        rep.skipped.clear();
        let before = cur.print();
        let mut hit = false;
        for c in candidates(&cur, pr, &mut rep.skipped) {
            let after = c.rule.print();
            let d = diff(&cur, &c.rule);
            let vd = verify_within(&before, &after, ctx, end.saturating_sub(leaves()));
            if let Verdict::Proven { never_costs_more, saves, .. } = vd {
                if never_costs_more {
                    rep.applied.push(Applied { rewrite: c.rewrite, site: c.site, diff: d, saves, assumptions: c.assume, verdict: vd });
                    cur = c.rule;
                    hit = true;
                    break;
                }
                rep.skipped.push(Skipped {
                    rewrite: c.rewrite,
                    site: c.site,
                    touches: touches(d),
                    reason: "proven, but not cheaper in every case".into(),
                });
            } else if c.rewrite != DROP {
                rep.refused.push(Refused { rewrite: c.rewrite, site: c.site, touches: touches(d), proof: vd });
            } // guesses that fail are not news
        }
        if !hit || rep.applied.len() > 200 {
            break;
        }
    }
    if !rep.applied.is_empty() {
        let after = cur.print();
        let e = verify(&original.print(), &after, ctx);
        if e.proven() {
            rep.after = after
        } else {
            rep.applied.clear()
        }
        rep.end_to_end = Some(e);
    }
    rep.refused.sort_by_key(|r| !matches!(r.proof, Verdict::Refuted { .. }));
    Ok(rep)
}
pub(super) fn touches(d: Diff) -> Vec<String> {
    d.removed.into_iter().chain(d.changed).chain(d.added).collect()
}
