//! exec/run_paths.rs - one If/Else of a run.
use super::hash::mix;
use super::machine::{Flow, Machine, World};
use super::prog::Path;

impl Machine<'_> {
    pub(super) fn paths(&mut self, w: &mut World, blocks: &[Path], mark: Option<u64>) -> Flow {
        self.pay(1);
        if let Some(m) = mark {
            self.out.trace.push(mix(m, w.scope))
        }
        for (any, cs, body) in blocks {
            let mut ok = cs.is_empty() || !*any;
            for (i, c) in cs.iter().enumerate() {
                self.pay(1);
                if i > 0 {
                    *(if self.in_branch { &mut self.out.item_extra } else { &mut self.out.extra }) += 1
                }
                let r = self.t(w, c);
                if r == *any {
                    ok = r;
                    break;
                }
            }
            if ok {
                if let Flow::StopRule = self.seq(w, body) {
                    return Flow::StopRule;
                }
                break;
            }
        }
        Flow::Go
    }
}
