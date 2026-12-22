//! exec/run_act.rs - one action of a run.
use super::hash::mix;
use super::machine::{Machine, World};
use super::names::NS;
use super::prog::{Role, Write, X};
use super::reader::Reader;
use super::tpl::Tpl;

impl Machine<'_> {
    pub(super) fn act(&mut self, w: &mut World, x: &X) {
        let X::Act { role, steps, acts, eff, tpl, writes, event, mark } = x else { return };
        self.pay(*steps);
        if let Some(m) = mark {
            self.out.trace.push(mix(*m, w.scope))
        }
        if *acts {
            if self.in_branch {
                self.out.item_acted = true
            } else {
                self.out.acted = true
            }
        }
        let argv = if matches!(tpl, Tpl::None | Tpl::Fixed) { 1 } else { self.tver(w, Reader::Smart, *tpl) };
        match role {
            Role::Log => {
                for e in eff {
                    self.emit(mix(mix(e.h, argv), w.scope), e)
                }
            }
            Role::Context => {
                for e in eff {
                    w.ctx = mix(w.ctx, mix(e.h, argv));
                    if self.text {
                        self.out.fx.push((Some(e.var.clone()), e.raw.clone()))
                    }
                    self.say(&e.nice, &e.raw)
                }
            }
            Role::Refetch => {
                for e in eff {
                    self.say(&e.nice, &e.raw)
                }
                if self.sem.havoc {
                    w.live = mix(w.live, 0x7efe7c4);
                    w.flive = w.live
                }
                w.snap = w.live;
                w.fsnap = w.flive;
                w.snap_over = w.over.clone();
            }
            Role::Act => {
                for x in eff {
                    let e = mix(mix(x.h, argv), w.scope);
                    self.emit(e, x);
                    w.ctx = mix(w.ctx, e);
                    if self.sem.havoc || !writes.is_empty() {
                        w.live = mix(w.live, e)
                    }
                    if self.sem.havoc {
                        w.flive = w.live
                    }
                }
                for wr in writes {
                    let (f, v) = match wr {
                        Write::Lit(f, l) => (f.clone(), Ok(l.clone())),
                        Write::Unknown(f) => (f.clone(), Err(w.live)),
                        Write::All => {
                            w.flive = mix(w.flive, w.live);
                            w.over.clear();
                            continue;
                        }
                    };
                    // the same field spelled in another namespace becomes unknown, not unchanged
                    let base = f.split('/').next().unwrap_or(&f).to_string();
                    for ns in NS {
                        w.over.push((format!("{base}/{ns}"), Err(w.live)))
                    }
                    if v.is_ok() {
                        w.over.push((f, v));
                    }
                }
                if *event {
                    self.out.trace.push(mix(3, w.scope));
                    if self.text {
                        self.out.fx.push((None, "event".into()))
                    }
                    self.say("Jira announces \"work item updated\"", "event")
                }
            }
        }
    }
}
