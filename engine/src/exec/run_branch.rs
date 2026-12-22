//! exec/run_branch.rs - one branch of a run.
use super::hash::mix;
use super::machine::{Machine, World};
use super::prog::{body_hash, X};
use super::reader::Reader;

impl Machine<'_> {
    pub(super) fn branch(&mut self, w: &mut World, x: &X) {
        let X::Branch { key, label, member, tpl, body } = x else { return };
        self.pay(1);
        let mut iw = w.clone();
        let k = mix(mix(*key, w.ctx), self.tver(w, Reader::Smart, *tpl));
        iw.scope = mix(w.scope, k);
        iw.snap = w.live;
        iw.fsnap = w.flive;
        iw.snap_over = vec![];
        iw.over = vec![]; // items are loaded when the branch starts
                          // after an earlier action the search index may lag: what the JQL saw is not what a condition inside sees
        let mut found = iw.clone();
        if self.sem.havoc && w.live != 7 {
            let lag = mix(w.live, 0x1a6);
            (found.live, found.snap, found.flive, found.fsnap) = (lag, lag, lag, lag);
        }
        let outer = std::mem::replace(&mut self.in_branch, true);
        if self.t(&found, member) {
            let (n, m) = (self.out.trace.len(), self.out.text.len());
            let f = self.out.fx.len();
            let _ = self.seq(&mut iw, body);
            if self.out.fx.len() > f {
                self.out.fx.insert(f, (None, format!("branch {key}")))
            }
            let tr: Vec<u64> = self.out.trace.drain(n..).collect();
            if !tr.is_empty() {
                let h = tr.iter().fold(mix(k, 5), |a, b| mix(a, *b));
                self.out.trace.push(h);
            }
            if self.text && self.out.text.len() > m {
                let (l, r) = (self.out.text.split_off(m), self.out.raw.split_off(m));
                self.say(&format!("{label}: {}", l.join("; ")), &format!("{key} {}", r.join("; ")))
            }
        }
        self.in_branch = outer;
        // the branch as a whole is one event for whatever runs after it (its body may have edited this very item)
        let e = mix(*key, body_hash(body));
        w.ctx = mix(w.ctx, e);
        w.live = mix(w.live, e);
        w.flive = mix(w.flive, e);
        w.over.clear();
    }
}
