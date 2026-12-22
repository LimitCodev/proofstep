//! exec/domains.rs - the values worth trying for each field.
use super::names::ambiguous;
use super::prog::{Prog, Write, X};
use super::stop::{Reason, Res, Stop};
use super::test::Test;
use std::collections::BTreeMap;

// ---------- abstract state ----------
#[derive(Default)]
pub struct Domains {
    pub vals: BTreeMap<String, Vec<String>>,
}
impl Domains {
    /// Finite domain of each value variable: every literal either rule compares with or writes.
    pub fn collect(progs: &[&Prog]) -> Res<Domains> {
        let mut d = Domains::default();
        for p in progs {
            for t in &p.gate {
                d.test(t)
            }
            d.seq(&p.body);
        }
        for (k, l) in &d.vals {
            for i in 0..l.len() {
                for j in 0..i {
                    if ambiguous(&l[i], &l[j]) {
                        return Err(Stop::new(
                            Reason::UnsupportedValue,
                            "",
                            format!("ambiguous literals for {k}: {:?} vs {:?}", l[i], l[j]),
                        ));
                    }
                }
            }
        }
        Ok(d)
    }
    pub(super) fn add(&mut self, k: String, l: &[String]) {
        let e = self.vals.entry(k).or_default();
        for x in l {
            if !e.contains(x) {
                e.push(x.clone())
            }
        }
    }
    pub(super) fn test(&mut self, t: &Test) {
        match t {
            Test::Val { field, lits, .. } => self.add(field.clone(), lits),
            Test::Str { text, lits, .. } => self.add(format!("str {text}"), lits),
            Test::And(v) | Test::Or(v) => {
                for x in v {
                    self.test(x)
                }
            }
            _ => {}
        }
    }
    pub(super) fn seq(&mut self, b: &[X]) {
        for x in b {
            match x {
                X::Cond(t) => self.test(t),
                X::If(bs, _) => {
                    for (_, c, k) in bs {
                        for t in c {
                            self.test(t)
                        }
                        self.seq(k)
                    }
                }
                X::Branch { member, body, .. } => {
                    self.test(member);
                    self.seq(body)
                }
                X::Act { writes, .. } => {
                    for w in writes {
                        if let Write::Lit(f, l) = w {
                            self.add(f.clone(), std::slice::from_ref(l))
                        }
                    }
                }
            }
        }
    }
    pub(super) fn of(&self, k: &str) -> &[String] {
        self.vals.get(k).map(|v| v.as_slice()).unwrap_or(&[])
    }
}
