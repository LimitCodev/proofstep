//! jql/tree.rs - what a JQL text says, as far as the checker needs to know.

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
