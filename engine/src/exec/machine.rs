//! exec/machine.rs - runs a compiled rule once.
use super::domains::Domains;
use super::oracle::Oracle;
use super::out::Out;
use super::prog::{Eff, Prog, X};
use super::sem::Sem;

#[derive(Clone)]
pub(super) struct World {
    pub(super) scope: u64,
    pub(super) live: u64,
    pub(super) snap: u64,
    pub(super) flive: u64,
    pub(super) fsnap: u64,
    pub(super) ctx: u64,
    pub(super) over: Vec<(String, Result<String, u64>)>,
    pub(super) snap_over: Vec<(String, Result<String, u64>)>,
}

pub struct Machine<'a> {
    pub sem: Sem,
    pub dom: &'a Domains,
    pub or: &'a mut Oracle,
    pub out: Out,
    pub text: bool,
    pub(super) in_branch: bool,
}

pub(super) enum Flow {
    Go,
    StopPath,
    StopRule,
}

impl<'a> Machine<'a> {
    pub fn new(sem: Sem, dom: &'a Domains, or: &'a mut Oracle, text: bool) -> Self {
        Machine { sem, dom, or, out: Out::default(), text, in_branch: false }
    }

    pub(super) fn pay(&mut self, n: u32) {
        if self.in_branch {
            self.out.item_steps += n
        } else {
            self.out.steps += n
        }
    }
    pub(super) fn emit(&mut self, h: u64, e: &Eff) {
        self.out.trace.push(h);
        if self.text {
            self.out.fx.push((None, e.raw.clone()))
        }
        self.say(&e.nice, &e.raw)
    }
    pub(super) fn say(&mut self, nice: &str, raw: &str) {
        if self.text {
            self.out.text.push(nice.into());
            self.out.raw.push(raw.into())
        }
    }

    pub(super) fn seq(&mut self, w: &mut World, b: &[X]) -> Flow {
        for x in b {
            match x {
                X::Cond(t) => {
                    self.pay(1);
                    if !self.t(w, t) {
                        return if self.sem.stop_rule { Flow::StopRule } else { Flow::StopPath };
                    }
                }
                X::Act { .. } => self.act(w, x),
                X::If(blocks, mark) => {
                    if let Flow::StopRule = self.paths(w, blocks, *mark) {
                        return Flow::StopRule;
                    }
                }
                X::Branch { .. } => self.branch(w, x),
            }
        }
        Flow::Go
    }
    pub fn run(mut self, p: &Prog) -> Out {
        let mut w = World { scope: 1, live: 7, snap: 7, flive: 7, fsnap: 7, ctx: 7, over: vec![], snap_over: vec![] };
        let gate = p.gate.iter().all(|t| self.t(&w, t));
        if gate {
            self.out.ran = true;
            let _ = self.seq(&mut w, &p.body);
        }
        self.out
    }
}
