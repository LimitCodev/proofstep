//! exec/jql_test.rs - a JQL condition as tests.
use super::context::Cx;
use super::reader::Reader;
use super::stop::Res;
use super::template::template;
use super::test::{Null, Test};
use super::values::val_test;
use crate::ir::Node;
use crate::jql;
use crate::jql::Jql;

pub(super) fn jql_test(j: &Jql, cx: &Cx, n: &Node) -> Res<Test> {
    let r = if cx.link { Reader::Issue } else { Reader::Jql };
    let all = |v: &[Jql]| v.iter().map(|x| jql_test(x, cx, n)).collect::<Res<Vec<_>>>();
    Ok(match j {
        Jql::True => Test::Const(true),
        Jql::And(v) => Test::And(all(v)?),
        Jql::Or(v) => Test::Or(all(v)?),
        Jql::Val { field, ns, lits, neg } => {
            let null = if jql::NEVER_EMPTY.contains(&field.as_str()) { Null::Impossible } else { Null::NeverMatches };
            val_test(r, field, if *ns == "ID" { "ID#" } else { "NAME" }, lits.clone(), *neg, null)
        }
        Jql::Empty { field, neg } => Test::Empty { reader: r, field: field.clone(), neg: *neg },
        Jql::Raw(t) => Test::Atom { reader: Reader::Jql, text: format!("jql {t}"), tpl: template(t, cx, n)?, label: format!("JQL: {t}") },
    })
}

/// Membership predicate of a JQL branch/trigger. Splits a top-level `(A) AND (B)` even when A has smart values.
pub(super) fn member_test(j: &str, cx: &Cx, n: &Node) -> Res<Test> {
    if j.contains("{{") {
        if let Some((a, b)) = split_paren_and(j) {
            return Ok(Test::And(vec![member_test(a, cx, n)?, member_test(b, cx, n)?]));
        }
    }
    jql_test(&jql::parse(j), cx, n)
}
pub(super) fn split_paren_and(j: &str) -> Option<(&str, &str)> {
    let j = j.trim();
    if !j.starts_with('(') || !j.ends_with(')') {
        return None;
    }
    let (mut d, mut q, mut esc) = (0, None, false);
    for (i, c) in j.char_indices() {
        if esc {
            esc = false;
            continue;
        }
        match (q, c) {
            (_, '\\') => esc = true,
            (Some(x), c) if x == c => q = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => q = Some(c),
            (None, '(') => d += 1,
            (None, ')') => {
                d -= 1;
                if d == 0 {
                    let rest = j[i + 1..].strip_prefix(" AND (")?;
                    let b = &rest[..rest.len() - 1];
                    return if jql::wrappable(&j[1..i]) && jql::wrappable(b) { Some((&j[1..i], b)) } else { None };
                }
            }
            _ => {}
        }
    }
    None
}
