//! verify/happy.rs - the steps of a run in which every condition holds.
use crate::exec::{Prog, X};

pub(super) fn happy(p: &Prog, n: u32) -> u32 {
    fn seq(b: &[X], n: u32, acted: &mut bool) -> u32 {
        b.iter()
            .map(|x| match x {
                X::Cond(_) => 1,
                X::Act { steps, acts, .. } => {
                    *acted |= *acts;
                    *steps
                }
                X::If(bs, _) => {
                    1 + bs.first().map_or(0, |(any, c, k)| if *any { c.len().min(1) as u32 } else { c.len() as u32 } + seq(k, n, acted))
                }
                X::Branch { body, .. } => 1 + n * seq(body, n, acted),
            })
            .sum()
    }
    let mut a = false;
    let s = 1 + seq(&p.body, n, &mut a);
    if a {
        s
    } else {
        0
    }
}
