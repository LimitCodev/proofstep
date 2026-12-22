//! jql/operand.rs - one value of a comparison.
use super::lex::Tok;
use super::parser::P;

impl P<'_> {
    pub(super) fn operand(&mut self) -> Option<(String, bool)> {
        // (text, is_plain_literal)
        let r = match self.t.get(self.i)?.0.clone() {
            Tok::Str(s) => {
                self.i += 1;
                (s, true)
            }
            Tok::Word(w) => {
                self.i += 1;
                if matches!(self.t.get(self.i), Some((Tok::L, ..))) {
                    // function call
                    let mut d = 0;
                    loop {
                        match self.t.get(self.i)?.0 {
                            Tok::L => d += 1,
                            Tok::R => d -= 1,
                            _ => {}
                        }
                        self.i += 1;
                        if d == 0 {
                            break;
                        }
                    }
                    (w, false)
                } else {
                    (w, true)
                }
            }
            _ => return None,
        };
        Some(r)
    }
}
