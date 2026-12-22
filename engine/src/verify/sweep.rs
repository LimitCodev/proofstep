//! verify/sweep.rs - runs both versions in every case that matters.
use super::case::{explain, Case, Hidden};
use super::limits::{leaves, LEAVES, STATE_CAP};
use super::path_cost::{path_cost, PathCost};
use crate::exec::{Domains, Machine, Oracle, Prog, Sem};

pub(super) struct Pass {
    pub(super) states: usize,
    pub(super) never_more: bool,
    pub(super) saves: PathCost,
}

pub(super) enum Miss {
    Cap,
    Budget,
    Differ { len: usize, case: Result<Case, Hidden> },
}

pub(super) fn sweep(a: &Prog, b: &Prog, d: &Domains, sem: Sem, fuel: u64, quick: bool, renders: &mut usize) -> Result<Pass, Miss> {
    let mut or = Oracle::default();
    let mut n = 0;
    let mut nm = true;
    let mut saves = PathCost::default();
    let mut hidden: Option<(usize, Hidden)> = None;
    let mut best: Option<(usize, _)> = None;
    let mut after_first = 0;
    loop {
        let x = Machine::new(sem, d, &mut or, false).run(a);
        let y = Machine::new(sem, d, &mut or, false).run(b);
        n += 1;
        LEAVES.with(|c| c.set(c.get() + 1));
        if x.trace != y.trace {
            let len = or.stack.len();
            if quick {
                return Err(Miss::Differ { len, case: Err(Hidden::Moment) });
            }
            if best.as_ref().is_none_or(|w| len < w.0) {
                if *renders == 0 {
                    return Err(Miss::Differ { len, case: best.map(|b| b.1).ok_or(hidden.map_or(Hidden::Moment, |h| h.1)) });
                }
                *renders -= 1;
                match explain(a, b, d, sem, &or.stack) {
                    Ok(e) => best = Some((len, e)),
                    Err(why) => hidden = Some(hidden.unwrap_or((len, why))),
                }
            }
        } else {
            let (p, q) = (x.of_item(a.many), y.of_item(b.many));
            if q[0] > p[0] || q[1] > p[1] || (0..3).any(|k| y.billed(k) > x.billed(k) || y.billed_by_block(k) > x.billed_by_block(k)) {
                nm = false
            }
            let (p, q) = (path_cost(&x), path_cost(&y));
            let s = PathCost { base: p.base.saturating_sub(q.base), per_item: p.per_item.saturating_sub(q.per_item) };
            if s.base + s.per_item > saves.base + saves.per_item {
                saves = s
            }
        }
        if best.is_some() || hidden.is_some() {
            after_first += 1;
            if after_first > 2_000 {
                break;
            }
        } // smallest witness among those seen
        if n > STATE_CAP {
            if best.is_some() || hidden.is_some() {
                break;
            }
            return Err(Miss::Cap);
        }
        if leaves() > fuel {
            return Err(Miss::Budget);
        }
        if !or.advance() {
            break;
        }
    }
    match (best, hidden) {
        (Some((len, e)), _) => Err(Miss::Differ { len, case: Ok(e) }),
        (None, Some((len, why))) => Err(Miss::Differ { len, case: Err(why) }),
        _ => Ok(Pass { states: n, never_more: nm, saves }),
    }
}
