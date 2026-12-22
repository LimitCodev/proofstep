//! A deliberately small JQL front end. Whatever it does not fully understand becomes `Raw(text)`,
//! an uninterpreted predicate. Known single-valued fields become value tests.
#[derive(Clone, Debug, PartialEq)]
pub enum Jql {
    True,
    And(Vec<Jql>),
    Or(Vec<Jql>),
    /// single-valued system field; `neg` follows JQL: an empty field matches neither `=` nor `!=`.
    Val {
        field: String,
        ns: &'static str,
        lits: Vec<String>,
        neg: bool,
    },
    Empty {
        field: String,
        neg: bool,
    },
    Raw(String),
}

#[derive(Clone, Debug, PartialEq)]
enum Tok {
    Word(String),
    Str(String),
    Op(String),
    L,
    R,
    Comma,
}

pub const NEVER_EMPTY: [&str; 4] = ["issuetype", "status", "project", "statuscategory"];
const SINGLE: [&str; 6] = ["issuetype", "status", "project", "statuscategory", "priority", "resolution"];

/// Collapses white space outside quotes; `"a  b"` and `"a b"` are different texts.
fn squeeze(s: &str) -> String {
    let (mut out, mut q, mut esc) = (String::new(), None, false);
    for c in s.trim().chars() {
        if esc {
            esc = false;
            out.push(c);
            continue;
        }
        match q {
            Some(_) if c == '\\' => esc = true,
            Some(x) if x == c => q = None,
            Some(_) => {}
            None if c == '"' || c == '\'' => q = Some(c),
            None if c.is_whitespace() => {
                if !out.ends_with(' ') {
                    out.push(' ')
                }
                continue;
            }
            None => {}
        }
        out.push(c);
    }
    out
}

pub fn norm_field(f: &str) -> String {
    let l = f.to_ascii_lowercase();
    match l.as_str() {
        "type" => "issuetype".into(),
        "due" => "duedate".into(),
        _ => l,
    }
}

fn lex(s: &str) -> Option<Vec<(Tok, usize, usize)>> {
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
        if c == '{' {
            return None;
        } // smart value: caller treats the text as raw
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
                        t.push(b.get(j + 1)?.1);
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
                while j < b.len() && !b[j].1.is_whitespace() && !"()=!<>~,\"'".contains(b[j].1) {
                    j += 1
                }
                out.push((Tok::Word(s[p..end(j)].into()), p, end(j)));
                i = j;
            }
        }
    }
    Some(out)
}

struct P<'a> {
    t: Vec<(Tok, usize, usize)>,
    i: usize,
    s: &'a str,
}
impl P<'_> {
    fn kw(&self, k: &str) -> bool {
        matches!(self.t.get(self.i), Some((Tok::Word(w), ..)) if w.eq_ignore_ascii_case(k))
    }
    fn or(&mut self) -> Option<Jql> {
        let mut v = vec![self.and()?];
        while self.kw("or") {
            self.i += 1;
            v.push(self.and()?);
        }
        Some(if v.len() == 1 { v.pop()? } else { Jql::Or(v) })
    }
    fn and(&mut self) -> Option<Jql> {
        let mut v = vec![self.un()?];
        while self.kw("and") {
            self.i += 1;
            v.push(self.un()?);
        }
        Some(if v.len() == 1 { v.pop()? } else { Jql::And(v) })
    }
    fn raw(&self, from: usize) -> Jql {
        let a = self.t[from].1;
        let b = self.t[self.i - 1].2;
        Jql::Raw(squeeze(&self.s[a..b]))
    }
    fn un(&mut self) -> Option<Jql> {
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
    fn operand(&mut self) -> Option<(String, bool)> {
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
    fn clause(&mut self) -> Option<Jql> {
        let st = self.i;
        let f = match self.t.get(self.i)?.0.clone() {
            Tok::Word(w) | Tok::Str(w) => norm_field(&w),
            _ => return None,
        };
        self.i += 1;
        let (op, neg): (&str, bool);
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
                return Some(Jql::Empty { field: f, neg: n });
            }
            _ => return None, // WAS / CHANGED and friends: caller falls back to raw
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

/// Literals that stand for "nothing" rather than for a value.
pub fn no_value(field: &str, l: &str) -> bool {
    l.trim().is_empty() || l == "-1" || (field == "resolution" && l.eq_ignore_ascii_case("unresolved"))
}
fn is_empty_word(l: &str) -> bool {
    l.eq_ignore_ascii_case("empty") || l.eq_ignore_ascii_case("null")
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

/// Text can be safely wrapped as `(text) AND (...)`: fully parsed, no smart values, no ORDER BY.
pub fn composable(s: &str) -> bool {
    if s.trim().is_empty() || s.contains("{{") {
        return false;
    }
    let Some(t) = lex(s) else { return false };
    let mut p = P { t, i: 0, s };
    p.or().is_some() && p.i == p.t.len()
}
/// Same, but the text may hold smart values: only checks balanced parentheses/quotes and no ORDER BY.
pub fn wrappable(s: &str) -> bool {
    let (mut d, mut q, mut esc) = (0i32, None, false);
    for c in s.chars() {
        if esc {
            esc = false;
            continue;
        }
        match (q, c) {
            (_, '\\') => esc = true,
            (Some(x), c) if x == c => q = None,
            (Some(_), _) => {}
            (None, '"') | (None, '\'') => q = Some(c),
            (None, '(') => d += 1,
            (None, ')') => {
                d -= 1;
                if d < 0 {
                    return false;
                }
            }
            _ => {}
        }
    }
    let low = s.to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ");
    d == 0 && q.is_none() && !low.contains("order by") && !s.trim().is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn values_and_raw() {
        assert_eq!(parse("type = 10001"), Jql::Val { field: "issuetype".into(), ns: "ID", lits: vec!["10001".into()], neg: false });
        assert!(matches!(parse("labels = x"), Jql::Raw(_)));
        assert!(matches!(parse("status changed to Done"), Jql::Raw(_)));
        assert!(matches!(parse("NOT status = Done"), Jql::Raw(_)));
        assert!(matches!(parse("project = A AND (status = X OR labels is empty)"), Jql::And(_)));
        assert!(matches!(parse("key = {{issue.key}}"), Jql::Raw(_)));
        assert!(!composable("project = A ORDER BY created"));
        assert!(!composable("a = b) OR (c = d"));
        assert!(composable("summary ~ \"x (y\" AND created > startOfDay(\"+8h\")"));
        assert!(wrappable("id in ({{a|0}},{{b|0}})"));
        assert!(!wrappable("a = 1) or (b = 2"));
    }
}
