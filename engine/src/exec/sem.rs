//! exec/sem.rs - the readings of Jira that the checker tries.
use super::prog::{Prog, Role, X};
use super::tpl::Tpl;

#[derive(Clone, Copy, Debug)]
pub struct Sem {
    /// reader sees edits made earlier in the same run without a re-fetch
    pub live: [bool; 3],
    /// a false condition inside an if/else path stops the whole rule (true) or only that path (false)
    pub stop_rule: bool,
    /// after any mutating action, live data may have changed in any way (other rules, users, scripts)
    pub havoc: bool,
    /// JQL index and issue fields agree on issuetype/status/project/priority (extended profile only)
    pub link: bool,
}
impl Sem {
    pub fn all(havoc: bool, link: bool) -> Vec<Sem> {
        (0..16).map(|i| Sem { live: [i & 1 != 0, i & 2 != 0, i & 4 != 0], stop_rule: i & 8 != 0, havoc, link }).collect()
    }
    /// Only the variants that can matter for these programs. If nothing mutates before the last read, stale = live;
    /// if no condition sits inside a path, the stop semantics are the same.
    pub fn relevant(havoc: bool, link: bool, ps: &[&Prog]) -> Vec<Sem> {
        fn go(b: &[X], in_path: bool, f: &mut (bool, bool, bool)) {
            for x in b {
                match x {
                    // (mutates, read after mutation, condition in path)
                    X::Act { role, .. } => f.0 |= matches!(role, Role::Act | Role::Refetch),
                    X::Cond(_) => {
                        f.1 |= f.0;
                        f.2 |= in_path
                    }
                    X::If(bs, _) => {
                        f.1 |= f.0;
                        for (_, _, k) in bs {
                            go(k, true, f)
                        }
                    }
                    X::Branch { body, .. } => {
                        f.1 |= f.0;
                        go(body, false, f);
                        f.0 = true
                    }
                }
                if let X::Act { tpl: Tpl::Mutable | Tpl::Volatile(_), .. } = x {
                    f.1 |= f.0
                }
            }
        }
        let mut f = (false, false, false);
        for p in ps {
            let mut g = (false, false, false);
            go(&p.body, false, &mut g);
            f.1 |= g.1;
            f.2 |= g.2
        }
        if havoc && !f.1 {
            return vec![];
        } // identical to the quiet world
        #[cfg(feature = "bug_stale_only")]
        return Sem::all(false, link).into_iter().filter(|s| s.live == [false; 3]).collect();
        #[cfg(feature = "bug_path_stop")]
        return Sem::all(havoc, link).into_iter().filter(|s| !s.stop_rule).collect();
        #[allow(unreachable_code)]
        Sem::all(havoc, link).into_iter().filter(|s| (f.1 || s.live == [false; 3]) && (f.2 || !s.stop_rule)).collect()
    }
}
