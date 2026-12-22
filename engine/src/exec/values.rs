//! exec/values.rs - a test on the value of one field.
use super::reader::Reader;
use super::test::{Null, Test};

/// Two names of a project (key and name) or of a status category can be the same value: each gets its own variable,
/// so neither equality nor difference between them is assumed.
pub(super) fn val_test(reader: Reader, f: &str, ns: &str, lits: Vec<String>, neg: bool, null: Null) -> Test {
    let known = |l: &str| ["To Do", "In Progress", "Done"].contains(&l);
    let alias = |l: &String| !ns.ends_with('#') && (f == "project" || (f == "statuscategory" && !known(l)));
    let (own, rest): (Vec<_>, Vec<_>) = lits.into_iter().partition(alias);
    let mut v: Vec<Test> =
        own.into_iter().map(|l| Test::Val { reader, field: format!("{f}/{ns}/{l}"), lits: vec![l], neg, null }).collect();
    if v.is_empty() || !rest.is_empty() {
        v.push(Test::Val { reader, field: format!("{f}/{ns}"), lits: rest, neg, null })
    }
    if v.len() == 1 {
        v.remove(0)
    } else if neg {
        Test::And(v)
    } else {
        Test::Or(v)
    }
}
