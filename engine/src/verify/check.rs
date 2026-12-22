//! verify/check.rs - one check: sweep, then explain.
use super::assumptions::assumptions;
use super::case::Hidden;
use super::limits::STATE_CAP;
use super::path_cost::PathCost;
use super::sweep::{sweep, Miss};
use super::verdict::{unknown, Verdict, Witness};
use crate::exec::{Domains, Prog, Reason, Sem};

pub(super) const CLASH: &str = "the two versions name a value in different ways, and we can't tell if it is the same one";
/// Differing cases one check may put into words while it looks for one that is worth showing.
pub(super) const RENDERS: usize = 1_000;

/// All readings of Jira for one pair of compiled rules. `fuel` is an absolute value of `leaves()`.
/// `quick`: stop at the first difference, whatever it is; only `proven` means something then.
pub(super) fn check(pa: &Prog, pb: &Prog, link: bool, fuel: u64, quick: bool) -> Verdict {
    let d = match Domains::collect(&[pa, pb]) {
        Ok(d) => d,
        Err(e) => return e.into(),
    };
    let (mut cases, mut models, mut nm, mut saves) = (0, 0, true, PathCost::default());
    // 1. quiet world: only this rule changes the item. A difference here is a real counterexample of the model.
    let mut renders = RENDERS;
    for havoc in [false, true] {
        let sems = Sem::relevant(havoc, link, &[pa, pb]);
        let count = sems.len();
        let mut best: Option<(usize, Result<Witness, Hidden>)> = None;
        for s in sems {
            match sweep(pa, pb, &d, s, fuel, quick, &mut renders) {
                Ok(p) => {
                    cases += p.states;
                    nm &= p.never_more;
                    models += 1;
                    if p.saves.base + p.saves.per_item > saves.base + saves.per_item {
                        saves = p.saves
                    }
                }
                Err(Miss::Cap) => return unknown(Reason::TooManyCases, "", format!("more than {STATE_CAP} cases to compare")),
                Err(Miss::Budget) => return unknown(Reason::OutOfBudget, "", "the analysis budget ran out"),
                Err(Miss::Differ { len, case }) => {
                    let w = case.map(|(given, before, after)| Witness { given, before, after, model: s.describe(count) });
                    let seen = w.is_ok();
                    if best.as_ref().is_none_or(|(l, b)| (seen && b.is_err()) || (seen == b.is_ok() && len < *l)) {
                        best = Some((len, w))
                    }
                    if havoc || quick || (seen && len <= 2) {
                        break;
                    }
                }
            }
        }
        match best {
            None => {}
            Some(_) if havoc => {
                return unknown(Reason::TimeDependent, "", "the same only if nobody else changes the work item between steps")
            }
            Some((_, Ok(w))) => return Verdict::Refuted { witness: w },
            Some((_, Err(Hidden::Moment))) => {
                return unknown(Reason::TimeDependent, "", "an action reads work item data at a different moment, and it may have changed")
            }
            Some((_, Err(Hidden::Clash))) => return unknown(Reason::UnsupportedValue, "", CLASH),
        }
    }
    Verdict::Proven { cases, models, assumptions: assumptions(pa, pb), never_costs_more: nm, saves }
}
