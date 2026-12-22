//! Small rules and checks shared by these tests.
use crate::common::*;
use engine::{
    exec::*,
    ir::Rule,
    verify::{cost, PathCost},
};
use serde_json::Value;

/// Billed steps for a chosen outcome: `yes` lists, per read variable in order, the pick index (0 = true / first literal).
pub fn billed(r: &Value, picks: &[usize], items: u32) -> u32 {
    let p = compile(&Rule::parse(r).unwrap(), false).unwrap();
    let d = Domains::collect(&[&p]).unwrap();
    let mut or = Oracle::default();
    let sem = Sem { live: [true; 3], stop_rule: true, havoc: true, link: false };
    loop {
        let o = Machine::new(sem, &d, &mut or, false).run(&p);
        if or.stack.iter().map(|c| c.pick).eq(picks.iter().copied()) {
            return o.billed(items);
        }
        assert!(or.advance(), "no such state: {picks:?}");
    }
}

pub fn ie() -> Value {
    created(vec![iff(vec![path(vec![jql("a = 1")], vec![comment("x")]), path(vec![jql("a = 2")], vec![comment("y")])])])
}

pub fn range(r: &Value) -> (PathCost, PathCost, bool) {
    let c = cost(r, false).unwrap();
    (c.cheapest, c.dearest, c.free)
}
