//! jql/clause.rs - one comparison: `field = value`, `field in (…)`, `field is empty`.
use super::fields::{is_empty_word, no_value, norm_field, SINGLE};
use super::lex::Tok;
use super::parser::P;
use super::tree::Jql;

impl P<'_> {
    pub(super) fn clause(&mut self) -> Option<Jql> {
        let st = self.i;
        let f = match self.t.get(self.i)?.0.clone() {
            Tok::Word(w) | Tok::Str(w) => norm_field(&w),
            _ => return None,
        };
        self.i += 1;
        let (op, neg) = self.op()?;
        if op == "empty" {
            return Some(Jql::Empty { field: f, neg });
        }
        let mut lits = vec![];
        let mut plain = op != "other";
        if op == "list" {
            if matches!(self.t.get(self.i)?.0, Tok::L) {
                self.i += 1;
                loop {
                    let word = matches!(self.t.get(self.i)?.0, Tok::Word(_));
                    let (l, p) = self.operand()?;
                    if word && is_empty_word(&l) {
                        plain = false;
                    } // `in (High, EMPTY)` also matches empty fields
                    lits.push(l);
                    plain &= p;
                    match self.t.get(self.i)?.0 {
                        Tok::Comma => self.i += 1,
                        Tok::R => {
                            self.i += 1;
                            break;
                        }
                        _ => return None,
                    }
                }
            } else {
                let (l, _) = self.operand()?;
                lits.push(l);
                plain = false;
            } // `in func()`
        } else {
            let word = matches!(self.t.get(self.i)?.0, Tok::Word(_));
            let (l, p) = self.operand()?;
            plain &= p;
            if op == "in" && p && is_empty_word(&l) {
                if word {
                    return Some(Jql::Empty { field: f, neg });
                }
                plain = false;
            }
            lits.push(l);
        }
        // `resolution = Unresolved` means "is empty" (JRASERVER-38235); it is not a value called Unresolved
        if lits.iter().any(|l| no_value(&f, l)) {
            let one = plain && op == "in" && f == "resolution" && lits[0].eq_ignore_ascii_case("unresolved");
            return Some(if one { Jql::Empty { field: f, neg } } else { self.raw(st) });
        }
        let num = lits.iter().all(|l| !l.is_empty() && l.bytes().all(|c| c.is_ascii_digit()));
        let anynum = lits.iter().any(|l| l.bytes().all(|c| c.is_ascii_digit()));
        if plain && SINGLE.contains(&f.as_str()) && num == anynum {
            let ns = if num { "ID" } else { "NAME" };
            // project keys, names and ids are three namespaces; keep the text as written
            return Some(Jql::Val { field: f, ns, lits, neg });
        }
        Some(self.raw(st))
    }
}
