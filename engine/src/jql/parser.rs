//! jql/parser.rs - AND, OR, NOT and brackets.
use super::lex::{lex, Tok};
use super::spaces::squeeze;
use super::tree::Jql;

pub(super) struct P<'a> {
    pub(super) t: Vec<(Tok, usize, usize)>,
    pub(super) i: usize,
    pub(super) s: &'a str,
}
impl P<'_> {
    pub(super) fn kw(&self, k: &str) -> bool {
        matches!(self.t.get(self.i), Some((Tok::Word(w), ..)) if w.eq_ignore_ascii_case(k))
    }
    pub(super) fn or(&mut self) -> Option<Jql> {
        let mut v = vec![self.and()?];
        while self.kw("or") {
            self.i += 1;
            v.push(self.and()?);
        }
        Some(if v.len() == 1 { v.pop()? } else { Jql::Or(v) })
    }
    pub(super) fn and(&mut self) -> Option<Jql> {
        let mut v = vec![self.un()?];
        while self.kw("and") {
            self.i += 1;
            v.push(self.un()?);
        }
        Some(if v.len() == 1 { v.pop()? } else { Jql::And(v) })
    }
    pub(super) fn raw(&self, from: usize) -> Jql {
        let a = self.t[from].1;
        let b = self.t[self.i - 1].2;
        Jql::Raw(squeeze(&self.s[a..b]))
    }
    pub(super) fn un(&mut self) -> Option<Jql> {
        let st = self.i;
        if self.kw("not") {
            self.i += 1;
            self.un()?;
            return Some(self.raw(st));
        } // NOT + empties is subtle: uninterpreted
        if matches!(self.t.get(self.i)?.0, Tok::L) {
            self.i += 1;
            let e = self.or()?;
            if !matches!(self.t.get(self.i)?.0, Tok::R) {
                return None;
            }
            self.i += 1;
            return Some(e);
        }
        self.clause()
    }
}

pub fn parse(s: &str) -> Jql {
    if s.trim().is_empty() {
        return Jql::True;
    }
    let whole = || Jql::Raw(squeeze(s));
    if s.contains("{{") {
        return whole(); // also inside quotes: "{{a}}" is not a literal
    }
    let Some(t) = lex(s) else { return whole() };
    let mut p = P { t, i: 0, s };
    match p.or() {
        Some(e) if p.i == p.t.len() => e,
        _ => whole(),
    }
}
