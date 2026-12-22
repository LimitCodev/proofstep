//! exec/prog.rs - a compiled rule.
use super::hash::mix;
use super::test::Test;
use super::tpl::Tpl;

#[derive(Clone, Debug)]
pub enum Write {
    Lit(String, String),
    Unknown(String),
    All,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Role {
    Act,
    Log,
    Context,
    Refetch,
}

#[derive(Clone, Debug)]
pub enum X {
    Act { role: Role, steps: u32, acts: bool, eff: Vec<Eff>, tpl: Tpl, writes: Vec<Write>, event: bool, mark: Option<u64> },
    Cond(Test),
    If(Vec<Path>, Option<u64>),
    Branch { key: u64, label: String, member: Test, tpl: Tpl, body: Vec<X> },
}
/// (match ANY, conditions, body)
pub type Path = (bool, Vec<Test>, Vec<X>);
/// One observable effect: identity, exact text and readable text.
#[derive(Clone, Debug)]
pub struct Eff {
    pub h: u64,
    pub raw: String,
    pub nice: String,
    /// smart value that a free action defines
    pub var: String,
}

#[derive(Clone, Debug)]
pub struct Prog {
    /// one run covers every work item that the scheduled search finds
    pub many: bool,
    pub gate: Vec<Test>,
    pub body: Vec<X>,
    pub trigger: u64,
    /// trigger conditions whose meaning is not known
    pub unseen: Vec<String>,
}

/// Identity of a branch for its successors: its actions only, so removing a proven-redundant condition keeps it.
pub(super) fn body_hash(b: &[X]) -> u64 {
    b.iter().fold(9, |h, x| match x {
        X::Act { eff, .. } => eff.iter().fold(h, |a, e| mix(a, e.h)),
        X::If(bs, _) => bs.iter().fold(h, |a, b| mix(a, body_hash(&b.2))),
        X::Branch { body, .. } => mix(h, body_hash(body)),
        X::Cond(_) => h,
    })
}
