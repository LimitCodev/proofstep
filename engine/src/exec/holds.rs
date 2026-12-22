//! exec/holds.rs - does a test hold in this run?
use super::describe::seen_by;
use super::hash::{digest, mix};
use super::machine::{Machine, World};
use super::names::NS;
use super::reader::Reader;
use super::test::{Null, Test, OTHER, SEP};
use super::tpl::Tpl;
use crate::jql;

impl Machine<'_> {
    pub(super) fn t(&mut self, w: &World, t: &Test) -> bool {
        match t {
            Test::Const(b) => *b,
            Test::And(v) => v.iter().all(|x| self.t(w, x)),
            Test::Or(v) => v.iter().any(|x| self.t(w, x)),
            Test::Val { reader, field, lits, neg, null } => match self.val(w, *reader, field, *null) {
                Some(v) => lits.contains(&v) != *neg,
                None => {
                    *neg && *null == Null::UnknownNeq
                        && self.boolean(mix(digest(field), 77), || {
                            format!("\"not equal\" matches an empty {}", field.split('/').next().unwrap_or(field))
                        })
                }
            },
            Test::Empty { reader, field, neg } => {
                // tie emptiness to one namespace of the field when that variable exists; otherwise a free predicate
                let k = NS.iter().map(|ns| format!("{field}/{ns}")).find(|k| self.dom.vals.contains_key(k));
                let e = match k {
                    Some(k) => {
                        let null = if jql::NEVER_EMPTY.contains(&field.as_str()) { Null::Impossible } else { Null::NeverMatches };
                        self.val(w, *reader, &k, null).is_none()
                    }
                    None => {
                        let key = mix(digest(field), mix(self.ver(w, *reader), 90 + *reader as u64));
                        self.boolean(key, || format!("{field} is empty{SEP}{}", seen_by(*reader)))
                    }
                };
                e != *neg
            }
            Test::Atom { reader, text, tpl, label } => {
                let mut k = mix(digest(text), self.tver(w, *reader, *tpl));
                if *tpl != Tpl::None {
                    k = mix(k, self.ver(w, *reader))
                }
                self.boolean(k, || if w.scope == 1 { label.clone() } else { format!("branch item: {label}") })
            }
            Test::Str { text, lits, neg, tpl } => {
                let k = mix(digest(text), self.tver(w, Reader::Smart, *tpl));
                let d = self.dom;
                let all = d.of(&format!("str {text}"));
                let p = self.or.get(k, all.len() + 1, || text.clone(), |p| all.get(p).map(|s| format!("{s:?}")).unwrap_or(OTHER.into()));
                all.get(p).is_some_and(|v| lits.contains(v)) != *neg
            }
            Test::Same { a, b, neg, tpl } => {
                let k = mix(mix(digest(a), digest(b)), self.tver(w, Reader::Smart, *tpl));
                self.boolean(k, || format!("{a} equals {b}")) != *neg
            }
        }
    }
}
