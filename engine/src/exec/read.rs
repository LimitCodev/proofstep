//! exec/read.rs - what a component sees when it reads a field.
use super::describe::seen_by;
use super::hash::{digest, mix};
use super::machine::{Machine, World};
use super::out::Fact;
use super::reader::Reader;
use super::test::{Null, OTHER, SEP};
use super::tpl::Tpl;

impl Machine<'_> {
    pub(super) fn ver(&self, w: &World, r: Reader) -> u64 {
        mix(w.scope, if self.sem.live[r as usize] { w.live } else { w.snap })
    }
    /// version for plain field reads: without havoc, an edit changes only the fields it writes
    pub(super) fn fver(&self, w: &World, r: Reader) -> u64 {
        mix(w.scope, if self.sem.live[r as usize] { w.flive } else { w.fsnap })
    }
    pub(super) fn tver(&self, w: &World, r: Reader, t: Tpl) -> u64 {
        match t {
            Tpl::Fixed => 1,
            Tpl::Volatile(id) => mix(id, mix(w.ctx, self.ver(w, r))),
            Tpl::None if r != Reader::Smart => self.ver(w, r),
            Tpl::None => 1,
            Tpl::Mutable => mix(w.ctx, self.ver(w, r)),
        }
    }
    pub(super) fn over<'b>(&self, w: &'b World, r: Reader, f: &str) -> Option<&'b Result<String, u64>> {
        if self.sem.havoc {
            return None;
        }
        let o = if self.sem.live[r as usize] { &w.over } else { &w.snap_over };
        let general = f.match_indices('/').nth(1).map_or(f, |(i, _)| &f[..i]); // `project/NAME/LUM` -> `project/NAME`
        o.iter().rev().find(|(k, _)| k == general).map(|x| &x.1)
    }
    pub(super) fn boolean(&mut self, key: u64, name: impl FnOnce() -> String) -> bool {
        self.or.get(key, 2, name, |p| (p == 0).to_string()) == 0
    }

    /// 0..lits = literal, lits = "other value", lits+1 = empty
    pub(super) fn val(&mut self, w: &World, r: Reader, field: &str, null: Null) -> Option<String> {
        let mut key = mix(digest(field), mix(self.fver(w, r), r as u64 + 11));
        let mut tag = "";
        match self.over(w, r, field) {
            // another name written to a field whose names may be aliases says nothing about this one
            Some(Ok(l)) if field.matches('/').count() == 2 && !field.ends_with(&format!("/{l}")) => {
                key = mix(key, digest(l));
                tag = ", after an edit";
            }
            Some(Ok(l)) => return Some(l.clone()),
            Some(Err(k)) => {
                key = mix(key, *k);
                tag = ", after an edit";
            }
            None => {}
        }
        let d = self.dom;
        let lits = d.of(field);
        let n = lits.len() + 1 + (null != Null::Impossible && !cfg!(feature = "bug_no_empty")) as usize;
        let sc = w.scope;
        let late = self.fver(w, r) != mix(w.scope, if sc == 1 { 7 } else { w.fsnap });
        let show = |p: usize| {
            if p < lits.len() {
                lits[p].clone()
            } else if p == lits.len() {
                OTHER.into()
            } else {
                "empty".into()
            }
        };
        let p = self.or.get(
            key,
            n,
            || {
                let (f, ns) = field.split_once('/').unwrap_or((field, ""));
                format!(
                    "{}{f}{}{}{tag}, {}{}",
                    if sc == 1 { "" } else { "branch item " },
                    SEP,
                    if late { "later" } else { "at first" },
                    seen_by(r),
                    if ns.starts_with("ID") { ", by id" } else { "" }
                )
            },
            show,
        );
        if self.text {
            let pick = (p <= lits.len()).then_some(p);
            self.out.facts.push(Fact { scope: w.scope, when: self.fver(w, r), field: field.into(), reader: r, lits: lits.to_vec(), pick });
        }
        if p == lits.len() + 1 {
            None
        } else {
            Some(show(p))
        }
    }
}
