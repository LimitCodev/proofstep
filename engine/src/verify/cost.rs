//! verify/cost.rs - the steps a rule can spend.
use super::happy::happy;
use super::limits::{FUEL, STATE_CAP};
use super::path_cost::{path_cost, PathCost};
use crate::exec::{compile, Domains, Machine, Oracle, Reason, Sem, Stop};
use crate::ir::Rule;
use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Cost {
    /// billed steps of the longest single run (every branch with 1 / 10 items)
    pub worst_1: u32,
    pub worst_10: u32,
    /// mean over abstract states in which at least one action runs; each variable uniform on its domain
    pub mean_acting: f64,
    /// all inline conditions true, first if/else path taken, branches with 1 / 10 items
    pub happy_1: u32,
    pub happy_10: u32,
    pub states: usize,
    pub acting_states: usize,
    /// over runs that perform an action; `free` = some run performs none
    pub cheapest: PathCost,
    pub dearest: PathCost,
    pub free: bool,
}

pub fn cost(v: &Value, link: bool) -> Result<Cost, Stop> {
    cost_within(v, link, FUEL)
}
pub fn cost_within(v: &Value, link: bool, budget: u64) -> Result<Cost, Stop> {
    let r = Rule::parse(v).map_err(|e| Stop::new(Reason::UnsupportedComponent, "", e))?;
    let p = compile(&r, link)?;
    let d = Domains::collect(&[&p])?;
    // a false condition inside a path stops the path or the whole rule: the range covers both readings
    let both = Sem::relevant(false, link, &[&p]).iter().any(|s| s.stop_rule);
    let mut c = Cost::default();
    let (mut num, mut den) = (0.0, 0.0);
    for stop_rule in if both { &[true, false][..] } else { &[true] } {
        let sem = Sem { live: [true; 3], stop_rule: *stop_rule, havoc: true, link };
        let mut or = Oracle::default();
        let mut paths = 0;
        loop {
            let o = Machine::new(sem, &d, &mut or, false).run(&p);
            paths += 1;
            c.states += 1;
            let w = or.weight();
            c.worst_1 = c.worst_1.max(o.billed(1));
            c.worst_10 = c.worst_10.max(o.billed(10));
            // `billed(0)`: a branch may find no items
            c.free |= o.billed(0) == 0;
            if o.billed(1) > 0 {
                let k = path_cost(&o);
                let rank = |k: PathCost| (k.base + k.per_item, k.per_item);
                if c.acting_states == 0 || rank(k) < rank(c.cheapest) {
                    c.cheapest = k
                }
                if rank(k) > rank(c.dearest) {
                    c.dearest = k
                }
                c.acting_states += 1;
                num += w * o.billed(1) as f64;
                den += w
            }
            if paths > STATE_CAP {
                return Err(Stop::new(Reason::TooManyCases, "", format!("more than {STATE_CAP} paths")));
            }
            if c.states as u64 > budget {
                return Err(Stop::new(Reason::OutOfBudget, "", "the analysis budget ran out"));
            }
            if !or.advance() {
                break;
            }
        }
    }
    c.mean_acting = if den > 0.0 { num / den } else { 0.0 };
    c.happy_1 = happy(&p, 1);
    c.happy_10 = happy(&p, 10);
    Ok(c)
}
