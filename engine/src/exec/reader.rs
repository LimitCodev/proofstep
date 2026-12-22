//! exec/reader.rs - who reads the issue.

/// Who reads the issue. We do not know which readers see fresh data after an edit, so each one is
/// a parameter of the semantics and proofs must hold for all combinations.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reader {
    Jql = 0,
    Issue = 1,
    Smart = 2,
}
