//! verify/case.rs - turns a difference into a case a person can create.
use super::verdict::Given;
use crate::exec::{Choice, Domains, Fact, Machine, Oracle, Out, Prog, Sem, SEP};

pub(super) type Case = (Vec<Given>, Vec<String>, Vec<String>);
/// Why a difference inside the model is not a counterexample worth showing.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Hidden {
    /// same effects; an action reads a smart value at another moment
    Moment,
    /// needs one field to answer in two ways that may contradict each other (name and id, key and name, index and item)
    Clash,
}

/// Both runs in one state, with text.
pub(super) fn explain(a: &Prog, b: &Prog, d: &Domains, sem: Sem, stack: &[Choice]) -> Result<Case, Hidden> {
    let mut or = Oracle { stack: stack.to_vec() };
    let x = Machine::new(sem, d, &mut or, true).run(a);
    let y = Machine::new(sem, d, &mut or, true).run(b);
    // a variable counts only when some effect mentions it; a re-fetch is never an effect
    let effects = |o: &Out| {
        let all: String = o.fx.iter().filter(|f| f.0.is_none()).map(|f| f.1.as_str()).collect();
        let used = |v: &String| !v.is_empty() && all.contains(v.as_str());
        o.fx.iter().filter(|f| f.0.as_ref().is_none_or(used)).map(|f| f.1.clone()).collect::<Vec<_>>()
    };
    if effects(&x) == effects(&y) {
        return Err(Hidden::Moment);
    }
    let facts: Vec<&Fact> = x.facts.iter().chain(&y.facts).collect();
    if facts.iter().enumerate().any(|(i, f)| facts[..i].iter().any(|g| f.clashes(g))) {
        return Err(Hidden::Clash);
    }
    let (x, y) = if x.text != y.text { (x.text, y.text) } else { (x.raw, y.raw) };
    let label = |t: Vec<String>| {
        if t.is_empty() {
            vec!["Nothing happens".to_string()]
        } else {
            t
        }
    };
    let base = |c: &Choice| c.name.split(SEP).next().unwrap_or("").to_string();
    let given = or
        .stack
        .iter()
        .map(|c| {
            let b = base(c);
            let twice = or.stack.iter().filter(|o| base(o) == b).count() > 1;
            Given {
                name: if twice { c.name.replacen(SEP, " (", 1) + if c.name.contains(SEP) { ")" } else { "" } } else { b },
                value: c.shown.clone(),
            }
        })
        .collect();
    Ok((given, label(x), label(y)))
}
