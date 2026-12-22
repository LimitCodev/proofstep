//! jql/operator.rs - the sign of a comparison.
use super::lex::Tok;
use super::parser::P;

impl P<'_> {
    /// The comparison as (kind, negated), and moves past it. None for WAS, CHANGED and friends.
    pub(super) fn op(&mut self) -> Option<(&'static str, bool)> {
        let (op, neg): (&'static str, bool);
        match self.t.get(self.i)?.0.clone() {
            Tok::Op(o) => {
                self.i += 1;
                match o.as_str() {
                    "=" => (op, neg) = ("in", false),
                    "!=" => (op, neg) = ("in", true),
                    _ => (op, neg) = ("other", false),
                }
            }
            Tok::Word(w) if w.eq_ignore_ascii_case("in") => {
                self.i += 1;
                (op, neg) = ("list", false)
            }
            Tok::Word(w) if w.eq_ignore_ascii_case("not") => {
                self.i += 1;
                if !self.kw("in") {
                    return None;
                }
                self.i += 1;
                (op, neg) = ("list", true)
            }
            Tok::Word(w) if w.eq_ignore_ascii_case("is") => {
                self.i += 1;
                let mut n = false;
                if self.kw("not") {
                    n = true;
                    self.i += 1
                }
                if !(self.kw("empty") || self.kw("null")) {
                    return None;
                }
                self.i += 1;
                return Some(("empty", n));
            }
            _ => return None, // WAS / CHANGED and friends: caller falls back to raw
        }
        Some((op, neg))
    }
}
