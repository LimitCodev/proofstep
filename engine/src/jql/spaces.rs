//! jql/spaces.rs - one spelling for the same text.

/// Collapses white space outside quotes; `"a  b"` and `"a b"` are different texts.
pub(super) fn squeeze(s: &str) -> String {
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
