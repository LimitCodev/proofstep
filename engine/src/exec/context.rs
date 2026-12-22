//! exec/context.rs - what a component needs to know about the rest of the rule while it is compiled.
use crate::ir::{canon, Rule, T_ISSUE};
use serde_json::Value;
use std::collections::HashMap;

/// What a node says that is not modelled is compared against the most common spelling in the two rules.
#[derive(Clone, Debug, Default)]
pub struct Base(HashMap<String, String>);
impl Base {
    pub fn of(rules: &[&Rule]) -> Base {
        let mut m: HashMap<String, String> = HashMap::new();
        let mut see = |k: String, v: String| {
            let e = m.entry(k).or_insert_with(|| v.clone());
            if v < *e {
                *e = v
            }
        };
        for r in rules {
            r.walk(&mut |n| {
                see(format!("version {}", n.ty()), canon(n.field("schemaVersion")));
                if n.ty() == T_ISSUE {
                    let v = n.value();
                    see(format!("field {}", canon(&v["selectedField"])), canon(&v["selectedFieldType"]));
                }
            })
        }
        Base(m)
    }
    pub(super) fn odd(&self, k: String, v: &Value) -> bool {
        self.0.get(&k).is_some_and(|x| *x != canon(v))
    }
}
/// Compilation settings. `strict` turns every uninterpreted key into something observable; `erase` forgets which
/// component asked for the time, so that copies with new ids can be told apart from real differences.
pub struct Cx<'a> {
    pub link: bool,
    pub strict: bool,
    pub erase: bool,
    pub events: bool,
    pub base: &'a Base,
}

/// Facts the caller knows about the site.
#[derive(Clone, Copy, Debug, Default)]
pub struct Ctx {
    /// extended profile: JQL index and item fields agree
    pub link: bool,
    /// no other enabled rule reacts to edits made by rules (computed from the whole export). Default: unknown = false
    pub quiet_site: bool,
}
impl From<bool> for Ctx {
    fn from(link: bool) -> Ctx {
        Ctx { link, quiet_site: false }
    }
}
