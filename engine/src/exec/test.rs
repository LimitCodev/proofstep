//! exec/test.rs - conditions, once compiled.
use super::reader::Reader;
use super::tpl::Tpl;

/// Separates a variable's name from the detail shown only when two variables share a name.
pub const SEP: char = '\u{1}';
pub(super) const OTHER: &str = "any other value";

// ---------- compiled form ----------
#[derive(Clone, Debug)]
pub enum Test {
    /// value variable `key` (reader, field) is one of `lits`; `neg` flips. `sql_null`: empty never matches.
    Val {
        reader: Reader,
        field: String,
        lits: Vec<String>,
        neg: bool,
        null: Null,
    },
    Empty {
        reader: Reader,
        field: String,
        neg: bool,
    },
    /// uninterpreted predicate over the world
    Atom {
        reader: Reader,
        text: String,
        tpl: Tpl,
        label: String,
    },
    /// rendered smart value (or constant) compared with literals
    Str {
        text: String,
        lits: Vec<String>,
        neg: bool,
        tpl: Tpl,
    },
    /// equality between two rendered smart values
    Same {
        a: String,
        b: String,
        neg: bool,
        tpl: Tpl,
    },
    Const(bool),
    And(Vec<Test>),
    Or(Vec<Test>),
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Null {
    Impossible,
    NeverMatches,
    UnknownNeq,
}
