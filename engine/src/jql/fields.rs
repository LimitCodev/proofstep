//! jql/fields.rs - field names, and values that mean "empty".

pub const NEVER_EMPTY: [&str; 4] = ["issuetype", "status", "project", "statuscategory"];
pub(super) const SINGLE: [&str; 6] = ["issuetype", "status", "project", "statuscategory", "priority", "resolution"];

pub fn norm_field(f: &str) -> String {
    let l = f.to_ascii_lowercase();
    match l.as_str() {
        "type" => "issuetype".into(),
        "due" => "duedate".into(),
        _ => l,
    }
}

/// Literals that stand for "nothing" rather than for a value.
pub fn no_value(field: &str, l: &str) -> bool {
    l.trim().is_empty() || l == "-1" || (field == "resolution" && l.eq_ignore_ascii_case("unresolved"))
}
pub(super) fn is_empty_word(l: &str) -> bool {
    l.eq_ignore_ascii_case("empty") || l.eq_ignore_ascii_case("null")
}
