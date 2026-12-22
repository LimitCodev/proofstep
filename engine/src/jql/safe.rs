//! jql/safe.rs - texts that can go between brackets and be joined with AND.
use super::lex::lex;
use super::parser::P;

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
