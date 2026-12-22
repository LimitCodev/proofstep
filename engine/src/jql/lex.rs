//! jql/lex.rs - splits a JQL text into words, texts and signs.

#[derive(Clone, Debug, PartialEq)]
pub(super) enum Tok {
    Word(String),
    Str(String),
    Op(String),
    L,
    R,
    Comma,
}

pub(super) fn lex(s: &str) -> Option<Vec<(Tok, usize, usize)>> {
    let b: Vec<(usize, char)> = s.char_indices().collect();
    let mut i = 0;
    let mut out = vec![];
    while i < b.len() {
        let (p, c) = b[i];
        let end = |j: usize| b.get(j).map(|x| x.0).unwrap_or(s.len());
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '{' || c == '\\' {
            return None;
        } // smart value or escape outside quotes: caller treats the text as raw
        match c {
            '(' => {
                out.push((Tok::L, p, end(i + 1)));
                i += 1
            }
            ')' => {
                out.push((Tok::R, p, end(i + 1)));
                i += 1
            }
            ',' => {
                out.push((Tok::Comma, p, end(i + 1)));
                i += 1
            }
            '"' | '\'' => {
                let mut j = i + 1;
                let mut t = String::new();
                loop {
                    let ch = b.get(j)?.1;
                    if ch == '\\' {
                        let e = b.get(j + 1)?.1;
                        if !matches!(e, '\\' | '"' | '\'') {
                            return None; // \n, \u0041...: not decoded, so the text stays raw
                        }
                        t.push(e);
                        j += 2;
                        continue;
                    }
                    if ch == c {
                        break;
                    }
                    t.push(ch);
                    j += 1;
                }
                out.push((Tok::Str(t), p, end(j + 1)));
                i = j + 1;
            }
            '=' | '!' | '<' | '>' | '~' => {
                let mut j = i;
                while j < b.len() && "=!<>~".contains(b[j].1) {
                    j += 1
                }
                out.push((Tok::Op(s[p..end(j)].into()), p, end(j)));
                i = j;
            }
            _ => {
                let mut j = i;
                while j < b.len() && !b[j].1.is_whitespace() && !"()=!<>~,\"'\\".contains(b[j].1) {
                    j += 1
                }
                out.push((Tok::Word(s[p..end(j)].into()), p, end(j)));
                i = j;
            }
        }
    }
    Some(out)
}
